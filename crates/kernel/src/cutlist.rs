//! The cut list (lane 7): the parts a model is built from, in lumber terms.
//!
//! **What a part is.** The model's tree is walked from the top. A group or component
//! instance that holds solids and no nested group or instance is a *part container*: its
//! solids together are one piece of wood (a glue-up counts once). Anything else is an
//! *assembly* and is walked into; a solid directly in an assembly (or at the top level) is
//! a part on its own. So:
//!
//! - a component definition with only solids is a part; its quantity is the number of its
//!   instances, multiplied through every component it is nested in ([`Model::part_counts`]
//!   rolls that up through the definitions; the world tree, where nested instances are
//!   materialised, gives the same count, which the fuzzer checks);
//! - a group with only solids is a part with quantity 1, named from the Outliner;
//! - a plain solid is a part with quantity 1, named from the Outliner ("Solid 3"); an
//!   unnamed one directly in a named assembly group reads by the group ("Carcass · solid",
//!   #137);
//! - a solid or solid-only group inside an assembly *component* is a member part of that
//!   definition: one piece per copy of the assembly.
//!
//! **Parts that are not solids (lane 15).** Most hand-made SketchUp furniture is not
//! watertight: a bench or a desk arrives as groups of open faces, which the importer keeps
//! as non-solid meshes. A group or instance holding such meshes is still a part container:
//! the meshes first get the heal [`crate::meshbuild::heal_check`] tries (tiny gaps closed,
//! inconsistent faces turned, isolated slivers dropped); if they still do not close, the
//! part is sized from the minimal oriented box around its faces exactly like a solid (T x W
//! x L, grain along the length unless set) and flagged `not_solid`. Board feet and the sheet
//! classification use that size; nesting places it like any other part. Loose faces outside
//! any group or component are never parts; the list counts them (`loose_faces`). Any part
//! can be dropped from the totals and the nesting ([`PartAttrs::include`]).
//!
//! Mirrored instances count in the same row and are reported as "handed". An instance
//! scaled so its size differs from its siblings gets its own row (same name, `scaled`).
//!
//! **Dimensions** are the minimal oriented bounding box of the part's solids, in the part's
//! own axes, as thickness <= width <= length. A part whose faces all lie along three
//! perpendicular directions (anything made of rectangles: boards, dados, rabbets, tenons) is
//! measured exactly along those directions. Anything else (a tapered leg, a moulding, a
//! round) is *shaped*: its box is the smallest found over candidate directions (the part's
//! own axes, its principal axes and its face normals, each with a minimum-area rectangle of
//! the 2D convex hull across it): the blank it comes out of. Only `+ - * /` and `sqrt` are
//! used, so native and WASM agree bit for bit.
//!
//! **Lumber terms.** Sizes are finished sizes, shown rounded to the nearest 1/16 in (or
//! 1/32 in, or 0.5 mm). Rounding is for display only: whether a part is sheet goods, its
//! board feet, its area and the sheet count all come from the exact sizes, so changing the
//! rounding (or the units, which only pick a rounding) never changes a total. Grain runs along the length unless a part says otherwise
//! ([`crate::model::Op::SetGrain`]). Material is the part's own (its first solid's) unless
//! the part names its stock ([`crate::model::Op::SetStock`]). A part is sheet goods when it
//! says so, when its material reads like sheet stock (ply, MDF, ...), or when its exact
//! thickness is 1/4 in or less (within [`SHEET_EPSILON`]); everything else is solid lumber in board feet (T x W x L / 144, inches).
//! Sheet goods report their area and a rough count of 4 x 8 ft sheets (true nesting, kerf
//! and edge banding are later work).
//!
//! Rows run in Outliner order of their first piece, solid lumber before sheet goods. The
//! whole list is deterministic and carries a hash ([`CutList::hash`]).

use std::collections::BTreeMap;

use glam::{DMat3, DVec2, DVec3};

use crate::hash::StableHasher;
use crate::ids::{DefId, NodeId, ObjectId, from_public, to_public};
use crate::meshbuild::LooseMesh;
use crate::model::Model;
use crate::nodes::{Item, Kids, MemberKind, NodeKind, Thing};
use crate::object::Object;
use crate::stock::{STOCK_EPSILON, StockDef, StockKind, StockLibrary};
use crate::transform::Xform;

/// Metres per inch.
pub const M_PER_IN: f64 = 0.0254;
/// A 4 x 8 ft sheet (metres): what the rough sheet count divides by.
pub const SHEET_SIZE: [f64; 2] = [48.0 * M_PER_IN, 96.0 * M_PER_IN];
/// Parts this thin or thinner are sheet goods (1/4 in), whatever their material.
pub const SHEET_MAX_THICKNESS: f64 = 0.25 * M_PER_IN;
/// Slack on [`SHEET_MAX_THICKNESS`] (metres, one micrometre): a 1/4 in panel drawn in
/// millimetres (6.35 mm) is still 1/4 in. Compared with the exact thickness, never the
/// rounded one, so the rounding cannot move a part between lumber and sheet goods.
pub const SHEET_EPSILON: f64 = 1e-6;
/// Grid (per inch) the exact sizes are snapped to before board feet and areas: 2^20 per
/// inch, about 24 nm, far below the kernel's tolerance. It only drops floating-point
/// noise, so a board drawn 3/4 in thick counts as exactly 3/4 in (and the bookshelf as
/// exactly 2,735.15625 in^3); it is not a rounding anyone sees.
const NOISE_PER_IN: f64 = 1_048_576.0;
/// Material names that read as sheet stock (lower case, matched anywhere in the name).
pub const SHEET_WORDS: [&str; 10] = [
    "ply",
    "mdf",
    "hdf",
    "osb",
    "particle",
    "melamine",
    "hardboard",
    "masonite",
    "baltic",
    "sheet",
];
/// A part this thin or thinner has no thickness: a flat face (the merge distance, 0.01 mm).
/// It is neither lumber nor sheet goods ([`Uncounted::Flat`]).
pub const NO_THICKNESS: f64 = crate::tolerance::POINT_MERGE;
/// The thickest lumber a yard sells, 16/4 (4 in): a part that is not a solid, sized from
/// its bounds thicker than this and than every board in the library, is not one board
/// ([`Uncounted::NotABoard`]).
pub const THICKEST_LUMBER: f64 = 4.0 * M_PER_IN;
/// Lane 20: a part thicker than any lumber ([`THICKEST_LUMBER`] and every board in the
/// library) whose width and length are both over this (12 in) is a whole piece of
/// furniture, solid or not (a coffee table drawn as one closed block, 16 x 24 x 48 in, once
/// counted 128 board feet): [`Uncounted::WholePiece`].
pub const BROADEST_BOARD: f64 = 12.0 * M_PER_IN;
/// Lane 20: a solid thicker than any lumber that fills less than this share of its box
/// (more than 30% of it empty: legs under a top, a lamp, a turned post's coves) is a whole
/// piece, not a blank: [`Uncounted::Hollow`]. Parts up to 4 in thick never take this test:
/// a cabriole leg, a gusset or a curved rail is bought as the blank its box is.
pub const SOLID_FILL: f64 = 0.7;
/// Lane 20: a lumber part wider than this (4 ft) and than every board in the library is
/// not a board (a 98 x 150 in floor counted 102 board feet): [`Uncounted::TooWide`]. Mark
/// it sheet goods if it is a sheet.
pub const WIDEST_BOARD: f64 = 48.0 * M_PER_IN;
/// Directions closer than this (1 - |cos|) are the same direction.
const PARALLEL: f64 = 1e-9;
/// Most face directions tried for a shaped part's box (largest faces first).
const MAX_CANDIDATES: usize = 48;

/// Which way the grain runs on a part.
#[derive(
    Debug,
    Clone,
    Copy,
    Default,
    PartialEq,
    Eq,
    PartialOrd,
    Ord,
    serde::Serialize,
    serde::Deserialize,
)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
#[serde(rename_all = "snake_case")]
pub enum Grain {
    /// Along the length (the default).
    #[default]
    Length,
    /// Across: along the width.
    Width,
    /// No grain to speak of (MDF, a painted part).
    None,
}

impl Grain {
    fn code(self) -> u64 {
        match self {
            Grain::Length => 0,
            Grain::Width => 1,
            Grain::None => 2,
        }
    }
}

/// How a bill-of-materials item is counted and bought.
///
/// JSON: `"each"`, `"pair"` or `"m"`. A unit a newer writer adds is kept as it was read
/// ([`BomUnit::Other`]), so this version opens the file and writes the unit back unchanged;
/// it never makes one itself ([`crate::model::Op::SetBom`] takes only the three it knows).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
pub enum BomUnit {
    /// One by one (a hinge, a pull).
    Each,
    /// Sold in pairs (a runner set, a left and right locking device).
    Pair,
    /// Metres (edge banding).
    M,
    /// A unit this version does not know, as read: 1 to 16 characters, no control characters.
    Other(String),
}

/// Longest unknown unit kept from a file (characters).
pub const MAX_BOM_UNIT_CHARS: usize = 16;

impl serde::Serialize for BomUnit {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(self.as_str())
    }
}

impl<'de> serde::Deserialize<'de> for BomUnit {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let t = String::deserialize(d)?;
        Ok(match t.as_str() {
            "each" => BomUnit::Each,
            "pair" => BomUnit::Pair,
            "m" => BomUnit::M,
            _ => BomUnit::Other(t),
        })
    }
}

impl BomUnit {
    pub fn as_str(&self) -> &str {
        match self {
            BomUnit::Each => "each",
            BomUnit::Pair => "pair",
            BomUnit::M => "m",
            BomUnit::Other(t) => t,
        }
    }

    /// A unit this version knows (each, pair, m).
    pub fn known(&self) -> bool {
        !matches!(self, BomUnit::Other(_))
    }

    fn hash_into(&self, h: &mut StableHasher) {
        match self {
            BomUnit::Each => h.u64(0),
            BomUnit::Pair => h.u64(1),
            BomUnit::M => h.u64(2),
            BomUnit::Other(t) => {
                h.u64(3);
                h.tag(t);
            }
        }
    }
}

/// Most bill-of-materials items one part carries.
pub const MAX_BOM_ITEMS: usize = 32;
/// Longest item description (characters).
pub const MAX_BOM_ITEM_CHARS: usize = 128;
/// Longest part number (characters).
pub const MAX_BOM_SKU_CHARS: usize = 64;
/// Most of one item one part takes (pieces, pairs or metres).
pub const MAX_BOM_QTY: f64 = 10_000.0;

/// One thing bought for a part, beyond its wood (the shopping list): a hinge, a runner pair, shelf pins,
/// a length of edge banding. It rides on the part, so the shopping list counts it once per
/// piece of the part: a copied cabinet doubles its hardware, a deleted one takes it away.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
pub struct BomItem {
    /// What it is, in words ("Blum CLIP top 110° hinge, full overlay"), 1 to 128 characters.
    pub item: String,
    /// The maker's part number, 1 to 64 characters; absent when none is known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sku: Option<String>,
    /// How many per piece of the part, in `unit`s: more than 0 and at most 10,000; a whole
    /// number for `each` and `pair`.
    pub qty: f64,
    pub unit: BomUnit,
    /// Bought once for the shop, however many parts carry it (a drilling template, a tool
    /// set): the shopping list takes the most any part asks for instead of adding them up.
    /// Written only when true.
    #[serde(default, skip_serializing_if = "is_false")]
    pub once: bool,
}

fn is_false(b: &bool) -> bool {
    !*b
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

impl BomItem {
    /// Why this item cannot be kept, or `None`. A unit this version does not know is kept (as a
    /// file from a newer version has it); [`Self::problem_to_set`] refuses one.
    pub fn problem(&self) -> Option<String> {
        let item = self.item.trim();
        if item.is_empty() || item != self.item {
            return Some("an item needs a description, with no space at either end".into());
        }
        if self.item.chars().any(char::is_control)
            || self
                .sku
                .as_deref()
                .is_some_and(|s| s.chars().any(char::is_control))
        {
            return Some(format!(
                "{:?}: a description or part number may not hold control characters (tabs, line breaks)",
                self.item
            ));
        }
        if let BomUnit::Other(t) = &self.unit
            && (t.is_empty()
                || t.chars().count() > MAX_BOM_UNIT_CHARS
                || t.chars().any(char::is_control))
        {
            return Some(format!(
                "{:?}: a unit must be 1 to {MAX_BOM_UNIT_CHARS} characters",
                self.item
            ));
        }
        if self.item.chars().count() > MAX_BOM_ITEM_CHARS {
            return Some(format!(
                "an item's description is over {MAX_BOM_ITEM_CHARS} characters"
            ));
        }
        if let Some(s) = &self.sku
            && (s.trim().is_empty() || s.trim() != s || s.chars().count() > MAX_BOM_SKU_CHARS)
        {
            return Some(format!(
                "{:?}: a part number must be 1 to {MAX_BOM_SKU_CHARS} characters, with no space at either end",
                self.item
            ));
        }
        if !(self.qty.is_finite() && self.qty > 0.0 && self.qty <= MAX_BOM_QTY) {
            return Some(format!(
                "{:?}: the quantity must be more than 0 and at most {MAX_BOM_QTY}",
                self.item
            ));
        }
        if matches!(self.unit, BomUnit::Each | BomUnit::Pair) && self.qty.fract() != 0.0 {
            return Some(format!(
                "{:?}: a quantity counted each or in pairs must be a whole number",
                self.item
            ));
        }
        None
    }

    /// Why this item cannot be set by an edit, or `None`: [`Self::problem`], and a unit this
    /// version does not know (it only writes the units it knows).
    pub fn problem_to_set(&self) -> Option<String> {
        self.problem().or_else(|| {
            (!self.unit.known()).then(|| {
                format!(
                    "{:?}: the unit must be \"each\", \"pair\" or \"m\", not {:?}",
                    self.item,
                    self.unit.as_str()
                )
            })
        })
    }

    fn hash_into(&self, h: &mut StableHasher) {
        h.tag(&self.item);
        match &self.sku {
            Some(s) => h.tag(s),
            None => h.u64(u64::MAX),
        }
        h.u64(self.qty.to_bits());
        self.unit.hash_into(h);
        // Hashed only when set, so an item without it hashes as it did before.
        if self.once {
            h.tag("once");
        }
    }
}

/// Why a part's bill-of-materials list cannot be kept (read from a file), or `None`.
pub fn bom_problem(bom: &[BomItem]) -> Option<String> {
    bom_count(bom).or_else(|| bom.iter().find_map(BomItem::problem))
}

/// Why a part's bill-of-materials list cannot be set by an edit, or `None`: as
/// [`bom_problem`], and only units this version knows.
pub fn bom_problem_to_set(bom: &[BomItem]) -> Option<String> {
    bom_count(bom).or_else(|| bom.iter().find_map(BomItem::problem_to_set))
}

fn bom_count(bom: &[BomItem]) -> Option<String> {
    (bom.len() > MAX_BOM_ITEMS).then(|| {
        format!(
            "a part carries at most {MAX_BOM_ITEMS} items, not {}",
            bom.len()
        )
    })
}

/// Longest keep-together key (characters).
pub const MAX_TOGETHER_KEY_CHARS: usize = 64;
/// Highest keep-together index.
pub const MAX_TOGETHER_INDEX: u32 = 9_999;

/// Which way the parts of a keep-together block follow one another on the sheet, against
/// their grain ([`Together::stack`]).
#[derive(
    Debug,
    Clone,
    Copy,
    Default,
    PartialEq,
    Eq,
    PartialOrd,
    Ord,
    serde::Serialize,
    serde::Deserialize,
)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
#[serde(rename_all = "snake_case")]
pub enum Stack {
    /// End to end along the grain (the default): drawer fronts with their grain running up
    /// the cabinet, each one crosscut off the next, so the grain runs on from one to the next.
    #[default]
    Along,
    /// Side by side across the grain: drawer fronts with their grain running across the
    /// cabinet, each one ripped off the next.
    Across,
}

impl Stack {
    pub(crate) fn code(self) -> u64 {
        match self {
            Stack::Along => 0,
            Stack::Across => 1,
        }
    }
}

fn is_along(s: &Stack) -> bool {
    *s == Stack::Along
}

/// Keep together (grain-matched fronts): parts that share a `key` are nested as one rigid
/// block, in `index` order, a kerf apart, their grain lined up, never split between sheets.
/// The parts of one block are those with the key in the same group or component (copies of
/// a cabinet are blocks of their own). See [`crate::nesting`].
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
pub struct Together {
    /// Which block, 1 to 64 characters, no control characters and no space at either end.
    pub key: String,
    /// Its place in the block, from 0 (at most 9,999): the block runs from the lowest index
    /// to the highest. Two parts of one block with the same index are reported, not nested.
    pub index: u32,
    /// Which way the block runs against the grain; written only when `across`.
    #[serde(default, skip_serializing_if = "is_along")]
    pub stack: Stack,
}

impl Together {
    /// Why this cannot be kept, or `None`.
    pub fn problem(&self) -> Option<String> {
        let k = &self.key;
        if k.trim().is_empty() || k.trim() != k || k.chars().count() > MAX_TOGETHER_KEY_CHARS {
            return Some(format!(
                "a key must be 1 to {MAX_TOGETHER_KEY_CHARS} characters, with no space at either end"
            ));
        }
        if k.chars().any(char::is_control) {
            return Some("a key may not hold control characters (tabs, line breaks)".into());
        }
        if self.index > MAX_TOGETHER_INDEX {
            return Some(format!(
                "an index must be 0 to {MAX_TOGETHER_INDEX}, not {}",
                self.index
            ));
        }
        None
    }

    pub(crate) fn hash_into(&self, h: &mut StableHasher) {
        h.tag("together");
        h.tag(&self.key);
        h.u64(u64::from(self.index));
        h.u64(self.stack.code());
    }
}

/// What a person said about a part, beyond its geometry: grain and stock. Stored on a
/// component definition, a group, or a solid (and carried into a definition's members).
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
pub struct PartAttrs {
    /// Grain direction; absent: along the length.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grain: Option<Grain>,
    /// The stock it is cut from, in words ("White oak", "3/4 Baltic birch ply"); replaces
    /// the material name in the cut list. Absent: the material's name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stock: Option<String>,
    /// Sheet goods (true) or solid lumber (false); absent: decided from the stock or
    /// material name and the thickness.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet: Option<bool>,
    /// Lane 15: `Some(false)` drops the part from the totals, the outputs' counts and the
    /// nesting (it stays listed, marked, so it can be taken back); absent: included.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include: Option<bool>,
    /// The shopping list: what is bought for each piece of the part beyond its wood (hardware, edge
    /// banding); empty: nothing. Written only when not empty.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bom: Vec<BomItem>,
    /// Keep together: nested as one block with the other parts of its key (grain-matched
    /// fronts). Absent: nested on its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub together: Option<Together>,
}

impl PartAttrs {
    pub fn is_default(&self) -> bool {
        *self == PartAttrs::default()
    }

    /// Hash (callers write it only when not the default, so older documents keep their
    /// hashes).
    pub(crate) fn hash_into(&self, h: &mut StableHasher) {
        h.tag("part");
        h.u64(self.grain.map_or(u64::MAX, Grain::code));
        match &self.stock {
            Some(s) => h.tag(s),
            None => h.u64(u64::MAX),
        }
        h.u64(self.sheet.map_or(u64::MAX, u64::from));
        // Lane 15, hashed only when said, so every older document keeps its hash.
        if let Some(i) = self.include {
            h.tag("include");
            h.u64(u64::from(i));
        }
        // The shopping list's items, hashed only when there are any, for the same reason.
        if !self.bom.is_empty() {
            h.tag("bom");
            h.usize(self.bom.len());
            for b in &self.bom {
                b.hash_into(h);
            }
        }
        // Keep together, hashed only when said, for the same reason.
        if let Some(t) = &self.together {
            t.hash_into(h);
        }
    }

    /// Whether the part counts (not dropped with [`crate::model::Op::SetInclude`]).
    pub fn included(&self) -> bool {
        self.include != Some(false)
    }
}

/// What a grain or stock op names: a component (its definition), a group or a solid.
/// JSON: `{"definition": 2}`, `{"node": 5}` (an instance means its definition), `{"object": 3}`.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
#[serde(rename_all = "snake_case")]
pub enum PartRef {
    Definition(u64),
    Node(u64),
    Object(u64),
}

/// How finished sizes are rounded.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Rounding {
    /// The nearest 1/16 in (the default).
    #[default]
    Sixteenth,
    /// The nearest 1/32 in.
    ThirtySecond,
    /// The nearest 0.5 mm (metric units).
    HalfMm,
}

impl Rounding {
    /// Rounding steps per inch.
    pub fn per_inch(self) -> f64 {
        match self {
            Rounding::Sixteenth => 16.0,
            Rounding::ThirtySecond => 32.0,
            Rounding::HalfMm => 50.8,
        }
    }

    /// One step, metres.
    pub fn step(self) -> f64 {
        match self {
            Rounding::Sixteenth => M_PER_IN / 16.0,
            Rounding::ThirtySecond => M_PER_IN / 32.0,
            Rounding::HalfMm => 0.0005,
        }
    }

    /// `x` metres in whole steps (nearest; halves away from zero).
    pub fn steps(self, x: f64) -> i64 {
        (x / self.step()).round() as i64
    }

    fn code(self) -> u64 {
        match self {
            Rounding::Sixteenth => 16,
            Rounding::ThirtySecond => 32,
            Rounding::HalfMm => 5,
        }
    }
}

/// What the cut list is asked for.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct CutOptions {
    #[serde(default)]
    pub rounding: Rounding,
    /// Count only what is drawn (hidden items, hidden tags and hidden groups left out).
    #[serde(default)]
    pub visible_only: bool,
}

/// Which part a row is.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "snake_case")]
pub enum PartKey {
    /// A solid-only component definition.
    Definition(u64),
    /// A solid-only group in the world (not inside a component).
    Node(u64),
    /// A plain solid in the world (not inside a component).
    Object(u64),
    /// A solid, or solid-only group, that is a member of an assembly component.
    Member { definition: u64, slot: u32 },
}

/// The minimal box around a part, in lumber order.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct PartBox {
    /// Thickness, width and length directions (unit, world).
    pub axes: [[f64; 3]; 3],
    /// Thickness <= width <= length, metres (exact, not rounded).
    pub size: [f64; 3],
    /// The box's centre (world).
    pub center: [f64; 3],
    /// Not every face lies along the box's directions: cut from this box, then shaped.
    pub shaped: bool,
}

/// Why a listed part counts in no total and is not nested (lane 15 verification: real
/// furniture gave 553 board feet for a bench and a sheet of plywood for a flat face).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Uncounted {
    /// No thickness (at most [`NO_THICKNESS`]): a flat face, such as a label or a decal
    /// drawn on the model, not a piece of wood.
    Flat,
    /// Not a solid, and its bounds are thicker than any board ([`THICKEST_LUMBER`] and
    /// every board in the library): almost always several parts drawn as one piece of
    /// faces (a whole bench, a desk). Its size is that of the whole, not of a board.
    NotABoard,
    /// Lane 20: thicker than any board and over [`BROADEST_BOARD`] (12 in) both ways, solid
    /// or not: a whole piece of furniture drawn as one block (a coffee table, a carcass).
    WholePiece,
    /// Lane 20: a solid thicker than any board that fills less than [`SOLID_FILL`] of its
    /// box (more than 30% of it empty): a whole piece (a lamp, a stool), not a blank.
    Hollow,
    /// Lane 20: lumber wider than [`WIDEST_BOARD`] (4 ft) and than every board in the
    /// library: no board is that wide (a floor, a glued-up slab, a sheet not marked as one).
    TooWide,
}

impl Uncounted {
    fn code(self) -> u64 {
        match self {
            Uncounted::Flat => 1,
            Uncounted::NotABoard => 2,
            Uncounted::WholePiece => 3,
            Uncounted::Hollow => 4,
            Uncounted::TooWide => 5,
        }
    }
}

/// Where faces outside any part are (lane 15 fixes): the group or instance that holds
/// them, so the pane can say where they are and open it.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct LoosePlace {
    /// The group or instance (`None`: the model's top level).
    pub node: Option<u64>,
    /// Its Outliner name ("the model" at the top level).
    pub name: String,
    pub faces: usize,
}

/// One piece of a part in the model.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Occurrence {
    /// What selecting it selects: the instance or group, or the solid.
    pub item: Item,
    /// Drawn (not hidden itself, by a tag or by a hidden group around it).
    pub visible: bool,
    /// A mirrored copy (a left and a right).
    pub handed: bool,
    /// Its box in the world (grain arrows are drawn along it).
    #[serde(flatten)]
    pub bbox: PartBox,
    /// The group or instance it is directly in (`None`: the top level): parts kept together
    /// ([`PartAttrs::together`]) form one block per holder, so each copy of a cabinet is a
    /// block of its own. Not written, not hashed (it follows from the items, which are).
    #[serde(skip)]
    pub holder: Option<u64>,
}

/// One line of the cut list.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct CutRow {
    pub key: PartKey,
    /// What the grain and stock ops name for this part.
    pub target: PartRef,
    pub name: String,
    /// Pieces counted (all of them, or the drawn ones with `visible_only`).
    pub qty: usize,
    /// Pieces in the model, drawn or not.
    pub total: usize,
    /// Pieces hidden (counted in `qty` unless `visible_only`).
    pub hidden: usize,
    /// Mirrored pieces among `total`.
    pub handed: usize,
    /// Thickness, width, length, metres, exact.
    pub size: [f64; 3],
    /// The same, rounded (finished sizes).
    pub rounded: [f64; 3],
    /// The rounded sizes in rounding steps (sixteenths, thirty-seconds or half millimetres).
    pub steps: [i64; 3],
    pub shaped: bool,
    /// A copy scaled to a size its siblings do not have (it gets a row of its own).
    pub scaled: bool,
    /// Lane 15: the part's geometry is not a watertight solid, even after the heal
    /// ([`crate::meshbuild::heal_check`]): its size is the minimal box around its faces,
    /// flagged "not solid (sizes from bounds)" everywhere the part is written.
    pub not_solid: bool,
    /// Lane 15: counted in the totals and nested (false: dropped by the person, still listed).
    pub included: bool,
    /// Lane 15 fixes: listed but counted nowhere and not nested, and why (no board feet, no
    /// area, no sheet). `None` for every ordinary part.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uncounted: Option<Uncounted>,
    /// Lane 15: the nominal (rough) thickness board feet are counted on, metres: the board
    /// the part comes from in the stock library (one its stock or material names, else the
    /// thinnest board at least as thick: 4/4 for a 3/4 in part). A part thicker than every
    /// board, and sheet goods, use their own thickness.
    pub nominal_thickness: f64,
    /// That board's nominal ("4/4"), when a board gave it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nominal: Option<String>,
    pub grain: Grain,
    /// The grain was set on this part (not the default).
    pub grain_set: bool,
    /// The stock it is cut from (or its material's name); `None`: not said.
    pub material: Option<String>,
    /// `material` is the part's own stock text, not its material's name.
    pub stock_set: bool,
    pub sheet: bool,
    /// Sheet or lumber was said explicitly.
    pub sheet_set: bool,
    /// Board feet for the counted pieces (0 for sheet goods), from the exact sizes (the
    /// rounding is display only).
    pub board_feet: f64,
    /// Area of the counted pieces (sheet goods; 0 for lumber), m², from the exact sizes.
    pub area_m2: f64,
    /// What is bought for each piece beyond its wood ([`PartAttrs::bom`]), per piece: the
    /// shopping list multiplies it by `qty`. Left out when empty.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub bom: Vec<BomItem>,
    /// Pieces placed under a transform that stretches or squashes them: their hardware is
    /// still the original's, which the shopping list says. Left out when 0; not hashed (it
    /// follows from the placements, which are).
    #[serde(skip_serializing_if = "is_zero")]
    pub stretched: usize,
    /// Keep together ([`PartAttrs::together`]); left out when not said.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub together: Option<Together>,
    /// Every piece, counted or not.
    pub occurrences: Vec<Occurrence>,
}

/// Board feet of one material.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct LumberTotal {
    pub material: Option<String>,
    pub board_feet: f64,
}

/// Sheet goods of one material and thickness.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct SheetTotal {
    pub material: Option<String>,
    /// Thickness, metres (rounded for display), and in rounding steps. Sheets are grouped by
    /// their exact thickness, so the rounding never merges or splits a group.
    pub thickness: f64,
    pub steps: i64,
    pub area_m2: f64,
    /// Rough count of 4 x 8 ft sheets: the area divided by a sheet's, rounded up.
    pub sheets: u32,
    /// A piece is larger than a sheet in one direction.
    pub oversize: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct CutTotals {
    /// Rows.
    pub parts: usize,
    /// Pieces counted (rows dropped from the list left out).
    pub pieces: usize,
    /// Lane 15: rows dropped (`include` off), listed but not counted.
    pub excluded: usize,
    /// Lane 15: rows whose geometry is not a solid (sized from their bounds).
    pub not_solid: usize,
    /// Lane 15: faces of non-solid geometry outside any part (loose faces at the top level
    /// or beside nested groups), never parts: "312 faces outside parts".
    pub loose_faces: usize,
    /// Lane 15 fixes: of those, the faces directly in the open context: what Make parts from
    /// loose faces (`group_loose` with no meshes named) acts on. Not hashed: it follows the
    /// open context, not the model.
    pub loose_here: usize,
    /// Lane 15 fixes: where the rest are, one entry per group, instance or the top level,
    /// in Outliner order. Not hashed.
    pub loose_places: Vec<LoosePlace>,
    /// Lane 15 fixes: rows listed but counted nowhere ([`CutRow::uncounted`]).
    pub uncounted: usize,
    /// Pieces hidden among those in the model.
    pub hidden: usize,
    pub board_feet: f64,
    pub lumber: Vec<LumberTotal>,
    pub sheets: Vec<SheetTotal>,
    /// Sheets of every kind together.
    pub sheet_count: u32,
}

/// The cut list ([`Model::cut_list`]).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct CutList {
    pub rounding: Rounding,
    pub visible_only: bool,
    pub rows: Vec<CutRow>,
    pub totals: CutTotals,
    /// Width and length of the sheet the rough count assumes, metres.
    pub sheet_size: [f64; 2],
    /// Deterministic hash of everything above (hex).
    pub hash: String,
}

// ---- boxes -------------------------------------------------------------------------------

/// Points and face directions (unit normal, area) of some solids under a map.
struct Shape {
    points: Vec<DVec3>,
    normals: Vec<(DVec3, f64)>,
}

impl Shape {
    fn of(solids: &[&Object], x: &Xform) -> Shape {
        let a = x.to_affine();
        let identity = *x == Xform::IDENTITY;
        // Normals map by the inverse transpose.
        let nm = a.matrix3.inverse().transpose();
        let mut points = Vec::new();
        let mut normals = Vec::new();
        for o in solids {
            let b = o.brep();
            for (_, v) in b.vertices() {
                points.push(if identity {
                    v.pos
                } else {
                    a.transform_point3(v.pos)
                });
            }
            for (_, f) in b.faces() {
                let ring = b.loop_points(f.outer);
                // Newell area of the outer ring (holes only shrink it; weights need not be
                // exact, only ordered).
                let mut n = DVec3::ZERO;
                for k in 0..ring.len() {
                    let (p, q) = (ring[k], ring[(k + 1) % ring.len()]);
                    n += p.cross(q);
                }
                let area = 0.5 * n.length();
                let dir = if identity {
                    f.plane.normal
                } else {
                    nm * f.plane.normal
                };
                let len = dir.length();
                if len > 0.0 && len.is_finite() {
                    normals.push((dir / len, area));
                }
            }
        }
        Shape { points, normals }
    }

    /// Solids and non-solid meshes together (lane 15): a mesh adds its points and its
    /// faces' directions, so an open box is measured like the closed one would be.
    fn of_parts(solids: &[&Object], meshes: &[&LooseMesh], x: &Xform) -> Shape {
        let mut s = Shape::of(solids, x);
        let a = x.to_affine();
        let identity = *x == Xform::IDENTITY;
        let nm = a.matrix3.inverse().transpose();
        for m in meshes {
            for p in &m.positions {
                s.points
                    .push(if identity { *p } else { a.transform_point3(*p) });
            }
            for f in &m.faces {
                let Some(outer) = f.first() else { continue };
                let ring: Vec<DVec3> = outer
                    .iter()
                    .filter_map(|&k| m.positions.get(k as usize).copied())
                    .collect();
                let mut n = DVec3::ZERO;
                for k in 0..ring.len() {
                    n += ring[k].cross(ring[(k + 1) % ring.len()]);
                }
                let area = 0.5 * n.length();
                let dir = if identity { n } else { nm * n };
                let len = dir.length();
                if area > 0.0 && len > 0.0 && len.is_finite() {
                    s.normals.push((dir / len, area));
                }
            }
        }
        s
    }
}

/// Whether some non-solid meshes make a closed shell once healed (lane 15): a part made of
/// meshes that heal is sized like a solid and not flagged.
fn meshes_heal(meshes: &[&LooseMesh]) -> bool {
    meshes
        .iter()
        .filter(|m| !m.faces.is_empty())
        .all(|m| crate::meshbuild::heal_check(&m.positions, &m.faces).closed)
}

/// Whether a placement keeps every distance (a rotation, a mirror, a move): its columns are
/// orthonormal.
fn rigid(x: &Xform) -> bool {
    let m = x.to_affine().matrix3;
    let (c0, c1, c2) = (m.x_axis, m.y_axis, m.z_axis);
    const EPS: f64 = 1e-9;
    (c0.length_squared() - 1.0).abs() <= EPS
        && (c1.length_squared() - 1.0).abs() <= EPS
        && (c2.length_squared() - 1.0).abs() <= EPS
        && c0.dot(c1).abs() <= EPS
        && c0.dot(c2).abs() <= EPS
        && c1.dot(c2).abs() <= EPS
}

/// `v` or `-v`, whichever has its largest component positive (first of x, y, z on a tie).
fn canonical(v: DVec3) -> DVec3 {
    let a = v.abs();
    let k = if a.x >= a.y && a.x >= a.z {
        v.x
    } else if a.y >= a.z {
        v.y
    } else {
        v.z
    };
    if k < 0.0 { -v } else { v }
}

fn parallel(a: DVec3, b: DVec3) -> bool {
    1.0 - a.dot(b).abs() <= PARALLEL
}

/// Face directions, merged (either sense), with their total area, largest first.
fn directions(normals: &[(DVec3, f64)]) -> Vec<(DVec3, f64)> {
    let mut out: Vec<(DVec3, f64)> = Vec::new();
    for &(n, area) in normals {
        match out.iter_mut().find(|(d, _)| parallel(*d, n)) {
            Some((_, a)) => *a += area,
            None => out.push((canonical(n), area)),
        }
    }
    // Stable: equal areas keep their face order.
    out.sort_by(|a, b| b.1.total_cmp(&a.1));
    out
}

fn extent(points: &[DVec3], axis: DVec3) -> (f64, f64) {
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for p in points {
        let d = p.dot(axis);
        lo = lo.min(d);
        hi = hi.max(d);
    }
    (lo, hi)
}

/// Two unit vectors completing `n` to a right-handed frame.
fn basis(n: DVec3) -> (DVec3, DVec3) {
    let a = n.abs();
    let helper = if a.x <= a.y && a.x <= a.z {
        DVec3::X
    } else if a.y <= a.z {
        DVec3::Y
    } else {
        DVec3::Z
    };
    let u = n.cross(helper).normalize();
    (u, n.cross(u))
}

/// Convex hull of 2D points (Andrew's monotone chain), counter-clockwise, no repeats.
fn hull(points: &mut [DVec2]) -> Vec<DVec2> {
    points.sort_by(|a, b| a.x.total_cmp(&b.x).then(a.y.total_cmp(&b.y)));
    let cross = |o: DVec2, a: DVec2, b: DVec2| (a - o).perp_dot(b - o);
    let mut lower: Vec<DVec2> = Vec::new();
    for &p in points.iter() {
        while lower.len() >= 2 && cross(lower[lower.len() - 2], lower[lower.len() - 1], p) <= 0.0 {
            lower.pop();
        }
        lower.push(p);
    }
    let mut upper: Vec<DVec2> = Vec::new();
    for &p in points.iter().rev() {
        while upper.len() >= 2 && cross(upper[upper.len() - 2], upper[upper.len() - 1], p) <= 0.0 {
            upper.pop();
        }
        upper.push(p);
    }
    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

/// The box across direction `n`: the minimum-area rectangle around the points projected on
/// the plane across `n` (rotating calipers over the hull's edges), and the extent along
/// `n`. Returns (axes, lows, highs, volume).
fn box_across(points: &[DVec3], n: DVec3) -> ([DVec3; 3], [f64; 3], [f64; 3], f64) {
    let (u, v) = basis(n);
    let mut flat: Vec<DVec2> = points
        .iter()
        .map(|p| DVec2::new(p.dot(u), p.dot(v)))
        .collect();
    let h = hull(&mut flat);
    let (nlo, nhi) = extent(points, n);
    let depth = nhi - nlo;
    // Start with the plane's own axes, then each hull edge's direction.
    let mut best: Option<(DVec2, f64, f64, f64, f64, f64)> = None;
    let mut consider = |e: DVec2| {
        let p = e.perp();
        let (mut alo, mut ahi, mut blo, mut bhi) = (
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
        );
        for q in &h {
            let (a, b) = (q.dot(e), q.dot(p));
            alo = alo.min(a);
            ahi = ahi.max(a);
            blo = blo.min(b);
            bhi = bhi.max(b);
        }
        let area = (ahi - alo) * (bhi - blo);
        if best.is_none_or(|b| area < b.5 * (1.0 - 1e-12)) {
            best = Some((e, alo, ahi, blo, bhi, area));
        }
    };
    consider(DVec2::X);
    for k in 0..h.len() {
        let e = h[(k + 1) % h.len()] - h[k];
        let len = e.length();
        if len > 0.0 {
            consider(e / len);
        }
    }
    let (e, alo, ahi, blo, bhi, area) = best.expect("the first candidate");
    let p = e.perp();
    let a3 = u * e.x + v * e.y;
    let b3 = u * p.x + v * p.y;
    ([a3, b3, n], [alo, blo, nlo], [ahi, bhi, nhi], area * depth)
}

/// Eigenvectors of a symmetric 3x3 matrix (cyclic Jacobi; sqrt and arithmetic only).
fn eigenvectors(m: DMat3) -> [DVec3; 3] {
    let mut a = [
        [m.x_axis.x, m.y_axis.x, m.z_axis.x],
        [m.x_axis.y, m.y_axis.y, m.z_axis.y],
        [m.x_axis.z, m.y_axis.z, m.z_axis.z],
    ];
    let mut v = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    for _ in 0..32 {
        let off = a[0][1] * a[0][1] + a[0][2] * a[0][2] + a[1][2] * a[1][2];
        if off <= 1e-300 {
            break;
        }
        for (p, q) in [(0, 1), (0, 2), (1, 2)] {
            if a[p][q] == 0.0 {
                continue;
            }
            let theta = (a[q][q] - a[p][p]) / (2.0 * a[p][q]);
            let t = theta.signum() / (theta.abs() + (theta * theta + 1.0).sqrt());
            let c = 1.0 / (t * t + 1.0).sqrt();
            let s = t * c;
            for row in &mut a {
                let (x, y) = (row[p], row[q]);
                row[p] = c * x - s * y;
                row[q] = s * x + c * y;
            }
            let (rp, rq) = (a[p], a[q]);
            for k in 0..3 {
                a[p][k] = c * rp[k] - s * rq[k];
                a[q][k] = s * rp[k] + c * rq[k];
            }
            for row in &mut v {
                let (x, y) = (row[p], row[q]);
                row[p] = c * x - s * y;
                row[q] = s * x + c * y;
            }
        }
    }
    [0, 1, 2].map(|k| DVec3::new(v[0][k], v[1][k], v[2][k]))
}

/// Principal axes of the points (unit; any that degenerate are dropped).
fn principal_axes(points: &[DVec3]) -> Vec<DVec3> {
    if points.is_empty() {
        return Vec::new();
    }
    let mean = points.iter().fold(DVec3::ZERO, |s, p| s + *p) / points.len() as f64;
    let mut c = DMat3::ZERO;
    for p in points {
        let d = *p - mean;
        c += DMat3::from_cols(d * d.x, d * d.y, d * d.z);
    }
    eigenvectors(c)
        .into_iter()
        .filter_map(|e| {
            let l = e.length();
            (l > 0.0 && l.is_finite()).then(|| e / l)
        })
        .collect()
}

/// The minimal oriented box of a shape: exact along three perpendicular face directions
/// when the shape is rectilinear, else the smallest over the candidates. `own`: the part's
/// own axes, tried first (so ties keep them).
fn min_box(shape: &Shape, own: [DVec3; 3]) -> Option<PartBox> {
    let pts = &shape.points;
    if pts.is_empty() {
        return None;
    }
    let dirs = directions(&shape.normals);
    let rectilinear = dirs.len() <= 3
        && dirs
            .iter()
            .enumerate()
            .all(|(i, a)| dirs[i + 1..].iter().all(|b| a.0.dot(b.0).abs() <= PARALLEL));
    let axes: [DVec3; 3] = if rectilinear && dirs.len() >= 2 {
        // Prefer the part's own axis where a direction is one of them (exact: no noise).
        let snap = |d: DVec3| {
            own.iter()
                .copied()
                .find(|a| parallel(*a, d))
                .map_or(d, canonical)
        };
        let a = snap(dirs[0].0);
        let b = snap(dirs[1].0);
        let c = if dirs.len() == 3 {
            snap(dirs[2].0)
        } else {
            canonical(a.cross(b).normalize())
        };
        [a, b, c]
    } else {
        let mut cands: Vec<DVec3> = own.to_vec();
        for a in principal_axes(pts) {
            if !cands.iter().any(|c| parallel(*c, a)) {
                cands.push(a);
            }
        }
        for (d, _) in dirs.iter().take(MAX_CANDIDATES) {
            if !cands.iter().any(|c| parallel(*c, *d)) {
                cands.push(*d);
            }
        }
        let mut best: Option<([DVec3; 3], f64)> = None;
        for n in cands {
            let (axes, _, _, vol) = box_across(pts, n);
            if best.is_none_or(|b| vol < b.1 * (1.0 - 1e-9)) {
                best = Some((axes, vol));
            }
        }
        let (axes, _) = best?;
        axes.map(canonical)
    };
    let mut parts: Vec<(f64, f64, DVec3)> = axes
        .iter()
        .map(|&a| {
            let (lo, hi) = extent(pts, a);
            (hi - lo, 0.5 * (lo + hi), a)
        })
        .collect();
    let center = parts
        .iter()
        .fold(DVec3::ZERO, |s, (_, mid, a)| s + *a * *mid);
    // Thickness <= width <= length (stable: equal sizes keep their order).
    parts.sort_by(|a, b| a.0.total_cmp(&b.0));
    let shaped = !dirs
        .iter()
        .all(|(d, _)| parts.iter().any(|(_, _, a)| parallel(*a, *d)));
    Some(PartBox {
        axes: [parts[0].2, parts[1].2, parts[2].2].map(|a| a.to_array()),
        size: [parts[0].0, parts[1].0, parts[2].0],
        center: center.to_array(),
        shaped,
    })
}

/// Unit columns of a placement's linear part (the part's own axes in the world).
fn own_axes(x: &Xform) -> [DVec3; 3] {
    let m = x.to_affine().matrix3;
    [m.x_axis, m.y_axis, m.z_axis].map(|c| {
        let l = c.length();
        if l > 0.0 { canonical(c / l) } else { DVec3::X }
    })
}

/// The scale of a similarity (rotation, mirror, uniform scale), or `None`.
fn similarity(x: &Xform) -> Option<f64> {
    let m = x.to_affine().matrix3;
    let g = m.transpose() * m;
    let s2 = g.x_axis.x;
    let close = |a: f64, b: f64| (a - b).abs() <= 1e-12 * s2.abs().max(1.0);
    let ok = close(g.y_axis.y, s2)
        && close(g.z_axis.z, s2)
        && close(g.x_axis.y, 0.0)
        && close(g.x_axis.z, 0.0)
        && close(g.y_axis.z, 0.0);
    (ok && s2 > 0.0).then(|| s2.sqrt())
}

/// A box in part coordinates, placed in the world by `x`. Similarities map the box; any
/// other map (a non-uniform scale or a shear) is measured again in the world.
fn place(local: &PartBox, x: &Xform, solids: &[&Object], meshes: &[&LooseMesh]) -> Option<PartBox> {
    if *x == Xform::IDENTITY {
        return Some(*local);
    }
    match similarity(x) {
        Some(s) => {
            let a = x.to_affine();
            let axes = local.axes.map(|v| {
                let w = a.matrix3 * DVec3::from_array(v);
                canonical(w / w.length()).to_array()
            });
            Some(PartBox {
                axes,
                size: local.size.map(|v| v * s),
                center: a
                    .transform_point3(DVec3::from_array(local.center))
                    .to_array(),
                shaped: local.shaped,
            })
        }
        None => min_box(&Shape::of_parts(solids, meshes, x), own_axes(x)),
    }
}

// ---- the model's parts ---------------------------------------------------------------------

/// Faces outside any part, and where they are.
#[derive(Default)]
struct Loose {
    all: usize,
    here: usize,
    places: Vec<LoosePlace>,
}

/// One piece found in the world walk.
struct Piece {
    key: PartKey,
    item: Item,
    visible: bool,
    handed: bool,
    /// Placed under a transform that stretches or squashes it (not rigid).
    stretched: bool,
    bbox: PartBox,
    /// Every piece of geometry in it is a solid, or meshes that heal closed (lane 15).
    solid: bool,
}

fn is_sheet_word(s: &str) -> bool {
    let l = s.to_lowercase();
    SHEET_WORDS.iter().any(|w| l.contains(w))
}

fn qbits(x: f64) -> i64 {
    (x / 1e-7).round() as i64
}

/// Exact metres as inches, snapped to [`NOISE_PER_IN`] (floating-point noise only).
fn exact_inches(x: f64) -> f64 {
    (x / M_PER_IN * NOISE_PER_IN).round() / NOISE_PER_IN
}

/// The board a lumber part's board feet are counted on (lane 15): the library board its
/// stock text names, else its material's default board, when thick enough; else the
/// thinnest board at least as thick as the part (library order on a tie). `None`: no board
/// is that thick.
fn nominal_board<'a>(
    lib: &'a StockLibrary,
    material: Option<&str>,
    stock_set: bool,
    thickness: f64,
) -> Option<&'a StockDef> {
    let thick_enough =
        |s: &&StockDef| s.kind == StockKind::Board && s.thickness >= thickness - STOCK_EPSILON;
    if let Some(m) = material {
        let named = if stock_set { lib.find(m) } else { None }
            .map(|(_, s)| s)
            .or_else(|| lib.default_for(m).and_then(|n| lib.find(n)).map(|(_, s)| s));
        if let Some(s) = named.filter(thick_enough) {
            return Some(s);
        }
    }
    lib.stocks
        .iter()
        .filter(thick_enough)
        .min_by(|a, b| a.thickness.total_cmp(&b.thickness))
}

/// Sheet goods by thickness alone: the exact thickness, 1/4 in or less.
pub fn thin_enough_for_sheet(thickness: f64) -> bool {
    thickness <= SHEET_MAX_THICKNESS + SHEET_EPSILON
}

impl Model {
    /// Set what is said about a part ([`crate::model::Op::SetGrain`],
    /// [`crate::model::Op::SetStock`]). A component instance stands for its definition;
    /// a group or solid inside a component reaches every copy through propagation.
    pub(crate) fn set_part(
        &mut self,
        part: PartRef,
        f: impl FnOnce(&mut PartAttrs),
    ) -> Result<crate::model::OpOutcome, crate::error::KernelError> {
        use crate::error::{DocumentError, StructureError};
        match part {
            PartRef::Definition(id) => {
                let d = self
                    .defs
                    .get_mut(from_public::<DefId>(id))
                    .ok_or(StructureError::NoSuchDefinition(id))?;
                f(&mut d.part);
            }
            PartRef::Node(id) => {
                let n = self.node_key(id)?;
                match self.nodes[n].kind {
                    NodeKind::Instance(d) => f(&mut self.defs[d].part),
                    NodeKind::Group => {
                        f(&mut self.nodes[n].part);
                        self.mark(self.nodes[n].member.parent);
                    }
                }
            }
            PartRef::Object(id) => {
                let o = self
                    .objects
                    .get_mut(from_public::<ObjectId>(id))
                    .ok_or(DocumentError::NoSuchObject(id))?;
                f(&mut o.part);
                let p = o.member.parent;
                self.mark(p);
            }
        }
        Ok(crate::model::OpOutcome::PartSet)
    }

    /// The group or instance an item is directly in (`None`: the top level, or not found).
    fn holder_of(&self, item: Item) -> Option<u64> {
        let parent = match item {
            Item::Object(id) => self.objects.get(from_public::<ObjectId>(id))?.member.parent,
            Item::Node(id) => self.nodes.get(from_public::<NodeId>(id))?.member.parent,
        };
        parent.map(to_public)
    }

    /// Whether a part target holds other parts (an assembly: a component with a nested group
    /// or component, or a group holding a group or component). The cut list lists an
    /// assembly's pieces, never the assembly, so what is said on it is counted nowhere.
    pub(crate) fn holds_parts(&self, part: PartRef) -> Result<bool, crate::error::KernelError> {
        use crate::error::{DocumentError, StructureError};
        let def_holds = |d: DefId| {
            self.defs[d]
                .members
                .values()
                .any(|m| matches!(m.kind, MemberKind::Group(..) | MemberKind::Instance(..)))
        };
        Ok(match part {
            PartRef::Definition(id) => {
                let d = from_public::<DefId>(id);
                if !self.defs.contains_key(d) {
                    return Err(StructureError::NoSuchDefinition(id).into());
                }
                def_holds(d)
            }
            PartRef::Node(id) => {
                let n = self.node_key(id)?;
                match self.nodes[n].kind {
                    NodeKind::Instance(d) => def_holds(d),
                    NodeKind::Group => self.nodes.values().any(|c| c.member.parent == Some(n)),
                }
            }
            PartRef::Object(id) => {
                if !self.objects.contains_key(from_public::<ObjectId>(id)) {
                    return Err(DocumentError::NoSuchObject(id).into());
                }
                false
            }
        })
    }

    /// How many pieces of each component definition the model holds: every top-level
    /// instance counts its definition once and everything nested in it, multiplied through
    /// (a Drawer used three times with two Drawer sides each: six sides). Rolled up through
    /// the definitions, not read from the world, so it is an independent count.
    pub fn part_counts(&self) -> BTreeMap<u64, usize> {
        fn expand(m: &Model, d: DefId, mult: usize, out: &mut BTreeMap<u64, usize>, depth: u32) {
            if depth > 64 {
                return;
            }
            *out.entry(to_public(d)).or_default() += mult;
            if let Some(def) = m.defs.get(d) {
                for mem in def.members.values() {
                    if let MemberKind::Instance(e, _) = mem.kind {
                        expand(m, e, mult, out, depth + 1);
                    }
                }
            }
        }
        let mut out = BTreeMap::new();
        for n in self.nodes.values() {
            if let NodeKind::Instance(d) = n.kind
                && n.member.slot.is_none()
            {
                expand(self, d, 1, &mut out, 0);
            }
        }
        out
    }

    /// A group or instance holding solids (or, since lane 15, non-solid meshes with faces)
    /// and no group or instance: one piece of wood.
    fn is_part_container(&self, kids: &Kids, n: NodeId) -> bool {
        let things = kids.things.get(&Some(n)).map_or(&[][..], |v| v.as_slice());
        !things.iter().any(|t| matches!(t, Thing::Node(_)))
            && things.iter().any(|t| match t {
                Thing::Object(_) => true,
                Thing::Mesh(k) => !self.meshes[*k].faces.is_empty(),
                Thing::Node(_) => false,
            })
    }

    fn meshes_in(&self, kids: &Kids, n: NodeId) -> Vec<&LooseMesh> {
        kids.things
            .get(&Some(n))
            .into_iter()
            .flatten()
            .filter_map(|t| match t {
                Thing::Mesh(k) => Some(&self.meshes[*k]),
                _ => None,
            })
            .collect()
    }

    fn solids_in(&self, kids: &Kids, n: NodeId) -> Vec<&Object> {
        kids.things
            .get(&Some(n))
            .into_iter()
            .flatten()
            .filter_map(|t| match t {
                Thing::Object(k) => Some(&self.objects[*k]),
                _ => None,
            })
            .collect()
    }

    /// The definition whose member a thing inside an instance is.
    fn member_def(&self, parent: Option<NodeId>) -> Option<(DefId, NodeId)> {
        let i = self.instance_of(parent?)?;
        match self.nodes[i].kind {
            NodeKind::Instance(d) => Some((d, i)),
            NodeKind::Group => None,
        }
    }

    fn template_solids(&self, d: DefId) -> Vec<&Object> {
        self.defs[d]
            .members
            .values()
            .filter_map(|m| match &m.kind {
                MemberKind::Solid(o) => Some(&**o),
                _ => None,
            })
            .collect()
    }

    /// The material of the first painted mesh directly in `n`, else what is around it.
    fn mesh_material_in(&self, n: NodeId) -> Option<String> {
        self.mesh_order
            .iter()
            .map(|&k| &self.meshes[k])
            .filter(|m| m.member.parent == Some(n))
            .find_map(|m| m.material.clone())
            .or_else(|| self.container_material(Some(n)).map(str::to_string))
    }

    fn template_meshes(&self, d: DefId) -> Vec<&LooseMesh> {
        self.defs[d]
            .members
            .values()
            .filter_map(|m| match &m.kind {
                MemberKind::Mesh(o) => Some(&**o),
                _ => None,
            })
            .collect()
    }

    /// Lane 20: the enclosed volume of a piece made only of solids (cubic metres, in the
    /// world: a copy's placement scales its definition's), or `None` when any of it is faces
    /// (a mesh, healed or not: no volume is read from faces). Overlapping solids in one part
    /// add up, so a glue-up never reads emptier than it is.
    fn piece_volume(&self, kids: &Kids, p: &Piece) -> Option<f64> {
        let sum = |solids: &[&Object]| solids.iter().map(|o| o.volume().abs()).sum::<f64>();
        let faces = |meshes: &[&LooseMesh]| meshes.iter().any(|m| !m.faces.is_empty());
        match p.item {
            Item::Object(oid) => {
                let o = &self.objects[from_public::<ObjectId>(oid)];
                match (o.member.slot, self.member_def(o.member.parent)) {
                    (Some(slot), Some((d, i))) => {
                        let template = match self.defs[d].members.get(&slot).map(|m| &m.kind) {
                            Some(MemberKind::Solid(g)) => &**g,
                            _ => o,
                        };
                        Some(template.volume().abs() * self.nodes[i].xform.determinant().abs())
                    }
                    _ => Some(o.volume().abs()),
                }
            }
            Item::Node(nid) => {
                let n = from_public::<NodeId>(nid);
                match self.nodes[n].kind {
                    NodeKind::Instance(d) => (!faces(&self.template_meshes(d))).then(|| {
                        sum(&self.template_solids(d)) * self.nodes[n].xform.determinant().abs()
                    }),
                    NodeKind::Group => {
                        (!faces(&self.meshes_in(kids, n))).then(|| sum(&self.solids_in(kids, n)))
                    }
                }
            }
        }
    }

    /// A container's Outliner name: a group's or instance's own name, else its definition's
    /// ("Group" for an unnamed group), or "the model" at the top level.
    fn container_name(&self, c: Option<NodeId>) -> String {
        let Some(n) = c else {
            return "the model".into();
        };
        let node = &self.nodes[n];
        if let Some(name) = node.name.clone().filter(|s| !s.trim().is_empty()) {
            return name;
        }
        match node.kind {
            NodeKind::Instance(d) => self.defs[d].name.clone(),
            _ => "Group".into(),
        }
    }

    /// Every piece, in Outliner order (each container's groups and instances by id, then
    /// its solids in creation order), and the faces of non-solid meshes outside any part.
    fn pieces(&self) -> (Vec<Piece>, Loose) {
        let kids = self.kids();
        let mut cache: BTreeMap<PartKey, Option<(PartBox, bool)>> = BTreeMap::new();
        let mut out = Vec::new();
        let mut loose = Loose::default();
        // Depth first, in Outliner order.
        fn walk(
            m: &Model,
            kids: &Kids,
            c: Option<NodeId>,
            cache: &mut BTreeMap<PartKey, Option<(PartBox, bool)>>,
            out: &mut Vec<Piece>,
            loose: &mut Loose,
        ) {
            let things = kids.things.get(&c).cloned().unwrap_or_default();
            for t in things {
                match t {
                    // Faces outside any part: counted, never a part (lane 15), and where
                    // they are (lane 15 fixes).
                    Thing::Mesh(k) => {
                        let faces = m.meshes[k].faces.len();
                        if faces == 0 {
                            continue;
                        }
                        loose.all += faces;
                        if c == m.context {
                            loose.here += faces;
                        } else {
                            let node = c.map(to_public);
                            match loose.places.iter_mut().find(|p| p.node == node) {
                                Some(p) => p.faces += faces,
                                None => loose.places.push(LoosePlace {
                                    node,
                                    name: m.container_name(c),
                                    faces,
                                }),
                            }
                        }
                    }
                    Thing::Object(k) => {
                        if let Some(p) = m.solid_piece(k, cache) {
                            out.push(p);
                        }
                    }
                    Thing::Node(n) => {
                        if m.is_part_container(kids, n) {
                            if let Some(p) = m.node_piece(kids, n, cache) {
                                out.push(p);
                            }
                        } else {
                            walk(m, kids, Some(n), cache, out, loose);
                        }
                    }
                }
            }
        }
        walk(self, &kids, None, &mut cache, &mut out, &mut loose);
        (out, loose)
    }

    fn solid_piece(
        &self,
        k: ObjectId,
        cache: &mut BTreeMap<PartKey, Option<(PartBox, bool)>>,
    ) -> Option<Piece> {
        let o = &self.objects[k];
        let item = Item::Object(to_public(k));
        let visible = self.member_shown(&o.member, o.tag());
        match (o.member.slot, self.member_def(o.member.parent)) {
            (Some(slot), Some((d, i))) => {
                let key = PartKey::Member {
                    definition: to_public(d),
                    slot,
                };
                let x = self.nodes[i].xform;
                let template = match self.defs[d].members.get(&slot).map(|m| &m.kind) {
                    Some(MemberKind::Solid(g)) => &**g,
                    _ => o,
                };
                let local = *cache.entry(key).or_insert_with(|| {
                    min_box(
                        &Shape::of(&[template], &Xform::IDENTITY),
                        own_axes(&Xform::IDENTITY),
                    )
                    .map(|b| (b, true))
                });
                let bbox = place(&local?.0, &x, &[template], &[])?;
                Some(Piece {
                    key,
                    item,
                    visible,
                    handed: x.determinant() < 0.0,
                    stretched: !rigid(&x),
                    bbox,
                    solid: true,
                })
            }
            _ => {
                let bbox = min_box(
                    &Shape::of(&[o], &Xform::IDENTITY),
                    own_axes(&Xform::IDENTITY),
                )?;
                Some(Piece {
                    key: PartKey::Object(to_public(k)),
                    item,
                    visible,
                    handed: false,
                    stretched: false,
                    bbox,
                    solid: true,
                })
            }
        }
    }

    fn node_piece(
        &self,
        kids: &Kids,
        n: NodeId,
        cache: &mut BTreeMap<PartKey, Option<(PartBox, bool)>>,
    ) -> Option<Piece> {
        let node = &self.nodes[n];
        let item = Item::Node(to_public(n));
        let visible = self.node_shown(n);
        match node.kind {
            NodeKind::Instance(d) => {
                let key = PartKey::Definition(to_public(d));
                let solids = self.template_solids(d);
                let meshes = self.template_meshes(d);
                let local = *cache.entry(key).or_insert_with(|| {
                    min_box(
                        &Shape::of_parts(&solids, &meshes, &Xform::IDENTITY),
                        own_axes(&Xform::IDENTITY),
                    )
                    .map(|b| (b, meshes_heal(&meshes)))
                });
                let (local, template_heals) = local?;
                // The heal is a distance (HEAL_GAP), so it is decided on the definition once
                // only for a placement that keeps distances; a stretched or squashed copy
                // has gaps of its own and is checked where it is (lane 15: a 0.05 mm gap
                // in the definition is 0.11 mm in a copy stretched 2.25 times).
                let solid = if rigid(&node.xform) {
                    template_heals
                } else {
                    template_heals && meshes_heal(&self.meshes_in(kids, n))
                };
                let bbox = place(&local, &node.xform, &solids, &meshes)?;
                Some(Piece {
                    key,
                    item,
                    visible,
                    handed: node.xform.determinant() < 0.0,
                    stretched: !rigid(&node.xform),
                    bbox,
                    solid,
                })
            }
            NodeKind::Group => {
                let solids = self.solids_in(kids, n);
                let meshes = self.meshes_in(kids, n);
                let bbox = min_box(
                    &Shape::of_parts(&solids, &meshes, &Xform::IDENTITY),
                    own_axes(&node.xform),
                )?;
                let solid = meshes_heal(&meshes);
                let (key, handed, stretched) =
                    match (node.member.slot, self.member_def(node.member.parent)) {
                        (Some(slot), Some((d, i))) => (
                            PartKey::Member {
                                definition: to_public(d),
                                slot,
                            },
                            self.nodes[i].xform.determinant() < 0.0,
                            !rigid(&self.nodes[i].xform),
                        ),
                        _ => (PartKey::Node(to_public(n)), false, false),
                    };
                Some(Piece {
                    key,
                    item,
                    visible,
                    handed,
                    stretched,
                    bbox,
                    solid,
                })
            }
        }
    }

    /// Name, attributes and material of a part, read from its first piece. The material is
    /// the one covering most of its first solid's faces (face paint, else the solid's, else
    /// what is around it; lane 10): for a part painted as a whole, its paint.
    fn part_info(&self, key: PartKey, first: Item) -> (String, PartAttrs, Option<String>, PartRef) {
        let kids_material = |n: NodeId| {
            let first = self
                .object_order
                .iter()
                .find(|&&o| self.objects[o].member.parent == Some(n))
                .map(|&o| &self.objects[o]);
            first
                .and_then(|o| self.majority_material(&[o], None))
                .or_else(|| self.mesh_material_in(n))
        };
        match key {
            PartKey::Definition(id) => {
                let d = from_public::<DefId>(id);
                let def = &self.defs[d];
                // The first copy's own paint stands for the faces that inherit it.
                let around = self
                    .instances_of(d)
                    .first()
                    .and_then(|&i| self.container_material(Some(i)));
                let material = self
                    .template_solids(d)
                    .first()
                    .and_then(|o| self.majority_material(&[o], around))
                    .or_else(|| {
                        self.template_meshes(d)
                            .iter()
                            .find_map(|m| m.material.clone())
                            .or(around.map(str::to_string))
                    });
                (
                    def.name.clone(),
                    def.part.clone(),
                    material,
                    PartRef::Definition(id),
                )
            }
            PartKey::Node(id) => {
                let n = from_public::<NodeId>(id);
                let node = &self.nodes[n];
                let material = kids_material(n);
                (
                    node.name.clone().unwrap_or_else(|| "Group".into()),
                    node.part.clone(),
                    material,
                    PartRef::Node(id),
                )
            }
            PartKey::Object(_) | PartKey::Member { .. } => match first {
                Item::Object(oid) => {
                    let o = &self.objects[from_public::<ObjectId>(oid)];
                    let name = match (o.name(), key) {
                        (Some(n), _) => n.to_string(),
                        (None, PartKey::Member { definition, .. }) => format!(
                            "{} · solid",
                            self.defs[from_public::<DefId>(definition)].name
                        ),
                        // Directly in a group that is walked into (an assembly group, #137):
                        // by the group's name, as in an assembly component. A group with no
                        // name leaves the Outliner's number.
                        (None, PartKey::Object(_)) => match o
                            .member
                            .parent
                            .map(|p| &self.nodes[p])
                            .filter(|g| matches!(g.kind, NodeKind::Group))
                            .and_then(|g| g.name.as_deref())
                            .filter(|s| !s.trim().is_empty())
                        {
                            Some(group) => format!("{group} · solid"),
                            None => format!("Solid {}", o.number()),
                        },
                        _ => format!("Solid {}", o.number()),
                    };
                    (
                        name,
                        o.part.clone(),
                        self.majority_material(&[o], None),
                        PartRef::Object(oid),
                    )
                }
                Item::Node(nid) => {
                    let n = from_public::<NodeId>(nid);
                    let node = &self.nodes[n];
                    let material = kids_material(n);
                    (
                        node.name.clone().unwrap_or_else(|| "Group".into()),
                        node.part.clone(),
                        material,
                        PartRef::Node(nid),
                    )
                }
            },
        }
    }

    /// The cut list (see the module docs).
    pub fn cut_list(&self, opts: &CutOptions) -> CutList {
        let (pieces, loose) = self.pieces();
        let library = self.stock.clone().unwrap_or_default();
        // Rows: one per part and size (a scaled copy gets its own), in order of first piece.
        let mut order: Vec<(PartKey, [i64; 3])> = Vec::new();
        let mut groups: BTreeMap<(PartKey, [i64; 3]), Vec<usize>> = BTreeMap::new();
        for (i, p) in pieces.iter().enumerate() {
            let k = (p.key, p.bbox.size.map(qbits));
            groups
                .entry(k)
                .or_insert_with(|| {
                    order.push(k);
                    Vec::new()
                })
                .push(i);
        }
        let mut sizes_per_key: BTreeMap<PartKey, usize> = BTreeMap::new();
        for (k, _) in &order {
            *sizes_per_key.entry(*k).or_default() += 1;
        }
        let r = opts.rounding;
        // The tree again, only when a thick solid's volume is asked for (lane 20).
        let mut kids: Option<Kids> = None;
        let widest_board = library
            .stocks
            .iter()
            .filter(|s| s.kind == StockKind::Board)
            .map(|s| s.width)
            .fold(WIDEST_BOARD, f64::max);
        let mut rows = Vec::new();
        for k in &order {
            let idx = &groups[k];
            let first = &pieces[idx[0]];
            let (name, attrs, material, target) = self.part_info(first.key, first.item);
            let size = first.bbox.size;
            let steps = size.map(|s| r.steps(s));
            let rounded = steps.map(|s| s as f64 * r.step());
            let total = idx.len();
            let visible = idx.iter().filter(|&&i| pieces[i].visible).count();
            let qty = if opts.visible_only { visible } else { total };
            let handed = idx.iter().filter(|&&i| pieces[i].handed).count();
            let stock = attrs.stock.clone().filter(|s| !s.trim().is_empty());
            let stock_set = stock.is_some();
            // A material linked to stock (lane 10) reads as its species and says lumber or
            // sheet goods, unless the part names its own stock.
            let (material, linked_sheet) = match stock {
                Some(s) => (Some(s), None),
                None => self.stock_reading(material),
            };
            // Classification, board feet and area from the exact sizes: the rounding (and
            // the units, which pick it) is display only and never changes a total.
            // Lane 15 fixes: a flat face is not wood at all, and a piece of open faces
            // thicker than any board is the whole of something (a bench), not a board.
            let not_solid = idx.iter().any(|&i| !pieces[i].solid);
            let flat = size[0] <= NO_THICKNESS;
            let sheet = !flat
                && attrs.sheet.or(linked_sheet).unwrap_or_else(|| {
                    material.as_deref().is_some_and(is_sheet_word) || thin_enough_for_sheet(size[0])
                });
            let inches = size.map(exact_inches);
            // Lane 15: board feet are bought on the nominal rough thickness (a 3/4 in part
            // comes from 4/4, one inch), times the finished width and length.
            let board = (!sheet)
                .then(|| nominal_board(&library, material.as_deref(), stock_set, size[0]))
                .flatten();
            let (nominal_in, nominal) = match board {
                Some(b) => (b.nominal_inches(), b.nominal.clone()),
                None => (inches[0], None),
            };
            // Lane 20: thicker than any lumber (4 in, and no board in the library this thick),
            // whatever the part says it is.
            // For lumber this is exactly "no board for it" (`board` is `None`).
            let beyond_lumber = size[0] > THICKEST_LUMBER + STOCK_EPSILON
                && !library
                    .stocks
                    .iter()
                    .any(|s| s.kind == StockKind::Board && s.thickness >= size[0] - STOCK_EPSILON);
            let uncounted = if flat {
                Some(Uncounted::Flat)
            } else if not_solid && !sheet && beyond_lumber {
                Some(Uncounted::NotABoard)
            } else if beyond_lumber && size[1] > BROADEST_BOARD + STOCK_EPSILON {
                Some(Uncounted::WholePiece)
            } else if beyond_lumber
                && !not_solid
                && self
                    .piece_volume(kids.get_or_insert_with(|| self.kids()), first)
                    .is_some_and(|v| v < SOLID_FILL * size[0] * size[1] * size[2])
            {
                Some(Uncounted::Hollow)
            } else if !sheet && size[1] > widest_board + STOCK_EPSILON {
                Some(Uncounted::TooWide)
            } else {
                None
            };
            // A part counted nowhere is not sheet goods either (it adds no sheet).
            let sheet = sheet && uncounted.is_none();
            let board_feet = if sheet || uncounted.is_some() {
                0.0
            } else {
                // In f64 (a 10 km solid once overflowed an i64 step product; found by the
                // fuzzer).
                nominal_in * inches[1] * inches[2] / 144.0 * qty as f64
            };
            let area_m2 = if sheet && uncounted.is_none() {
                inches[1] * inches[2] * (M_PER_IN * M_PER_IN) * qty as f64
            } else {
                0.0
            };
            rows.push(CutRow {
                key: first.key,
                target,
                name,
                qty,
                total,
                hidden: if opts.visible_only {
                    0
                } else {
                    total - visible
                },
                handed,
                size,
                rounded,
                steps,
                shaped: idx.iter().any(|&i| pieces[i].bbox.shaped),
                scaled: sizes_per_key[&first.key] > 1,
                not_solid,
                included: attrs.included(),
                uncounted,
                nominal_thickness: nominal_in * M_PER_IN,
                nominal,
                grain: attrs.grain.unwrap_or_default(),
                grain_set: attrs.grain.is_some(),
                material,
                stock_set,
                sheet,
                sheet_set: attrs.sheet.is_some(),
                board_feet,
                area_m2,
                bom: attrs.bom.clone(),
                stretched: idx.iter().filter(|&&i| pieces[i].stretched).count(),
                together: attrs.together.clone(),
                occurrences: idx
                    .iter()
                    .map(|&i| Occurrence {
                        item: pieces[i].item,
                        visible: pieces[i].visible,
                        handed: pieces[i].handed,
                        bbox: pieces[i].bbox,
                        holder: self.holder_of(pieces[i].item),
                    })
                    .collect(),
            });
        }
        if opts.visible_only {
            rows.retain(|r| r.qty > 0);
        }
        // Solid lumber first, then sheet goods (each in Outliner order): the order a shop
        // works through them, and the sheets sit together for the rough sheet count.
        rows.sort_by_key(|r| r.sheet);
        let mut totals = totals(&rows, r);
        totals.loose_faces = loose.all;
        totals.loose_here = loose.here;
        totals.loose_places = loose.places;
        let mut list = CutList {
            rounding: r,
            visible_only: opts.visible_only,
            rows,
            totals,
            sheet_size: SHEET_SIZE,
            hash: String::new(),
        };
        list.hash = format!("{:016x}", list.hash_value());
        list
    }
}

fn totals(rows: &[CutRow], r: Rounding) -> CutTotals {
    let mut lumber: BTreeMap<Option<String>, f64> = BTreeMap::new();
    // Grouped by material and exact thickness (0.1 um), never by the rounded thickness: a
    // coarser rounding must not merge two stocks (and so change the sheet count).
    let mut sheets: BTreeMap<(Option<String>, i64), (f64, bool, i64)> = BTreeMap::new();
    // Rows the person dropped stay listed but count nowhere (lane 15), and so do flat faces
    // and open pieces thicker than any board (lane 15 fixes).
    let counted = || rows.iter().filter(|r| r.included && r.uncounted.is_none());
    for row in counted() {
        if row.sheet {
            let e = sheets
                .entry((row.material.clone(), qbits(row.size[0])))
                .or_insert((0.0, false, row.steps[0]));
            e.0 += row.area_m2;
            let over = row.size[1] > SHEET_SIZE[0] + SHEET_EPSILON
                || row.size[2] > SHEET_SIZE[1] + SHEET_EPSILON;
            e.1 |= over && row.qty > 0;
        } else {
            *lumber.entry(row.material.clone()).or_default() += row.board_feet;
        }
    }
    let sheet_area = SHEET_SIZE[0] * SHEET_SIZE[1];
    let sheets: Vec<SheetTotal> = sheets
        .into_iter()
        .map(|((material, _), (area, oversize, steps))| SheetTotal {
            material,
            thickness: steps as f64 * r.step(),
            steps,
            area_m2: area,
            sheets: if area <= 0.0 {
                0
            } else {
                (area / sheet_area - 1e-9).ceil().max(1.0) as u32
            },
            oversize,
        })
        .collect();
    CutTotals {
        parts: rows.len(),
        pieces: rows.iter().filter(|r| r.included).map(|r| r.qty).sum(),
        excluded: rows.iter().filter(|r| !r.included).count(),
        not_solid: rows.iter().filter(|r| r.not_solid).count(),
        loose_faces: 0,
        loose_here: 0,
        loose_places: Vec::new(),
        uncounted: rows.iter().filter(|r| r.uncounted.is_some()).count(),
        hidden: rows
            .iter()
            .map(|r| r.total - r.occurrences.iter().filter(|o| o.visible).count())
            .sum(),
        // Added up from 0.0: an f64 `sum` over nothing is -0.0, which a model with no
        // lumber showed as "board_feet": -0.0 (lane 30).
        board_feet: counted().fold(0.0, |s, r| s + r.board_feet),
        lumber: lumber
            .into_iter()
            .map(|(material, board_feet)| LumberTotal {
                material,
                board_feet,
            })
            .collect(),
        sheet_count: sheets.iter().map(|s| s.sheets).sum(),
        sheets,
    }
}

impl CutList {
    fn hash_value(&self) -> u64 {
        let mut h = StableHasher::default();
        h.tag("sawhorse-cut-list-v1");
        h.u64(self.rounding.code());
        h.u64(u64::from(self.visible_only));
        h.usize(self.rows.len());
        let key = |h: &mut StableHasher, k: &PartKey| match *k {
            PartKey::Definition(d) => {
                h.u64(1);
                h.u64(d);
            }
            PartKey::Node(n) => {
                h.u64(2);
                h.u64(n);
            }
            PartKey::Object(o) => {
                h.u64(3);
                h.u64(o);
            }
            PartKey::Member { definition, slot } => {
                h.u64(4);
                h.u64(definition);
                h.u64(u64::from(slot));
            }
        };
        for r in &self.rows {
            key(&mut h, &r.key);
            h.tag(&r.name);
            for v in [r.qty, r.total, r.hidden, r.handed] {
                h.usize(v);
            }
            for s in r.steps {
                h.u64(s as u64);
            }
            // Exact sizes at 0.1 micrometre: platform noise below that never shows.
            for s in r.size {
                h.u64(qbits(s) as u64);
            }
            // Lane 15's two flags take bits that are 0 in every older list, so older hashes
            // stand.
            h.u64(
                u64::from(r.shaped)
                    | u64::from(r.scaled) << 1
                    | u64::from(r.sheet) << 2
                    | u64::from(r.not_solid) << 3
                    | u64::from(!r.included) << 4
                    | r.uncounted.map_or(0, Uncounted::code) << 5,
            );
            h.u64(
                r.grain.code()
                    | u64::from(r.grain_set) << 2
                    | u64::from(r.stock_set) << 3
                    | u64::from(r.sheet_set) << 4,
            );
            match &r.material {
                Some(m) => h.tag(m),
                None => h.u64(u64::MAX),
            }
            // The shopping list's items, only when there are any: every older list keeps its hash.
            if !r.bom.is_empty() {
                h.tag("bom");
                h.usize(r.bom.len());
                for b in &r.bom {
                    b.hash_into(&mut h);
                }
            }
            // Keep together, only when said: every older list keeps its hash.
            if let Some(t) = &r.together {
                t.hash_into(&mut h);
            }
            h.usize(r.occurrences.len());
            for o in &r.occurrences {
                match o.item {
                    Item::Object(id) => h.u64(id << 1),
                    Item::Node(id) => h.u64(id << 1 | 1),
                }
                h.u64(u64::from(o.visible) | u64::from(o.handed) << 1);
            }
        }
        // Totals follow from the rows; the counts are hashed as a check.
        h.u64(u64::from(self.totals.sheet_count));
        h.usize(self.totals.pieces);
        if self.totals.loose_faces > 0 {
            h.tag("loose-faces");
            h.usize(self.totals.loose_faces);
        }
        h.finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cuboid(lo: DVec3, hi: DVec3) -> Shape {
        let mut points = Vec::new();
        for x in [lo.x, hi.x] {
            for y in [lo.y, hi.y] {
                for z in [lo.z, hi.z] {
                    points.push(DVec3::new(x, y, z));
                }
            }
        }
        let s = hi - lo;
        let normals = vec![
            (DVec3::X, s.y * s.z),
            (-DVec3::X, s.y * s.z),
            (DVec3::Y, s.x * s.z),
            (-DVec3::Y, s.x * s.z),
            (DVec3::Z, s.x * s.y),
            (-DVec3::Z, s.x * s.y),
        ];
        Shape { points, normals }
    }

    const OWN: [DVec3; 3] = [DVec3::X, DVec3::Y, DVec3::Z];

    #[test]
    fn a_board_is_measured_exactly_in_lumber_order() {
        let b = min_box(
            &cuboid(
                DVec3::ZERO,
                DVec3::new(0.75 * M_PER_IN, 11.25 * M_PER_IN, 71.25 * M_PER_IN),
            ),
            OWN,
        )
        .unwrap();
        assert_eq!(
            b.size,
            [0.75 * M_PER_IN, 11.25 * M_PER_IN, 71.25 * M_PER_IN]
        );
        assert_eq!(b.axes, [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]);
        assert!(!b.shaped);
    }

    #[test]
    fn a_rotated_board_finds_its_own_directions() {
        // A 1 x 2 x 4 board turned 30 degrees about blue.
        let (c, s) = (3f64.sqrt() / 2.0, 0.5);
        let rot = |p: DVec3| DVec3::new(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
        let base = cuboid(DVec3::ZERO, DVec3::new(4.0, 2.0, 1.0));
        let shape = Shape {
            points: base.points.iter().map(|p| rot(*p)).collect(),
            normals: base.normals.iter().map(|(n, a)| (rot(*n), *a)).collect(),
        };
        let b = min_box(&shape, OWN).unwrap();
        for (got, want) in b.size.iter().zip([1.0, 2.0, 4.0]) {
            assert!((got - want).abs() < 1e-12, "{:?}", b.size);
        }
        assert!(!b.shaped);
    }

    #[test]
    fn a_tapered_leg_is_shaped_and_comes_out_of_its_base_square() {
        // 2 x 2 at the foot, 1.2 x 1.2 at the top, 28 tall.
        let foot = [(0.0, 0.0), (2.0, 0.0), (2.0, 2.0), (0.0, 2.0)];
        let top = [(0.4, 0.4), (1.6, 0.4), (1.6, 1.6), (0.4, 1.6)];
        let mut points: Vec<DVec3> = foot.iter().map(|&(x, y)| DVec3::new(x, y, 0.0)).collect();
        points.extend(top.iter().map(|&(x, y)| DVec3::new(x, y, 28.0)));
        let slant = |n: DVec3| n.normalize();
        let normals = vec![
            (-DVec3::Z, 4.0),
            (DVec3::Z, 1.44),
            (slant(DVec3::new(0.0, -28.0, 0.4)), 45.0),
            (slant(DVec3::new(28.0, 0.0, 0.4)), 45.0),
            (slant(DVec3::new(0.0, 28.0, 0.4)), 45.0),
            (slant(DVec3::new(-28.0, 0.0, 0.4)), 45.0),
        ];
        let b = min_box(&Shape { points, normals }, OWN).unwrap();
        assert!(b.shaped);
        for (got, want) in b.size.iter().zip([2.0, 2.0, 28.0]) {
            assert!((got - want).abs() < 1e-12, "{:?}", b.size);
        }
    }

    #[test]
    fn a_hexagon_prism_gets_its_smallest_box() {
        // A regular hexagon of circumradius 1, 5 long: the box is sqrt(3) x 2 x 5.
        let mut points = Vec::new();
        let mut normals = Vec::new();
        let r3 = 3f64.sqrt() / 2.0;
        let ring = [
            (1.0, 0.0),
            (0.5, r3),
            (-0.5, r3),
            (-1.0, 0.0),
            (-0.5, -r3),
            (0.5, -r3),
        ];
        for z in [0.0, 5.0] {
            points.extend(ring.iter().map(|&(x, y)| DVec3::new(x, y, z)));
        }
        for k in 0..6 {
            let (a, b) = (ring[k], ring[(k + 1) % 6]);
            let mid = DVec3::new(a.0 + b.0, a.1 + b.1, 0.0).normalize();
            normals.push((mid, 5.0));
        }
        normals.push((DVec3::Z, 2.6));
        normals.push((-DVec3::Z, 2.6));
        let b = min_box(&Shape { points, normals }, OWN).unwrap();
        assert!(b.shaped);
        for (got, want) in b.size.iter().zip([2.0 * r3, 2.0, 5.0]) {
            assert!((got - want).abs() < 1e-9, "{:?}", b.size);
        }
    }

    #[test]
    fn rounding_and_board_feet() {
        let r = Rounding::Sixteenth;
        assert_eq!(r.steps(11.25 * M_PER_IN), 180);
        assert_eq!(r.steps(0.7501 * M_PER_IN), 12);
        assert_eq!(
            r.steps(0.72 * M_PER_IN),
            12,
            "11.52 sixteenths rounds to 12"
        );
        assert_eq!(
            Rounding::ThirtySecond.steps(0.7344 * M_PER_IN),
            24,
            "23.5 thirty-seconds rounds up"
        );
        assert_eq!(
            Rounding::HalfMm.steps(0.01905),
            38,
            "19.05 mm is 38 half-millimetres"
        );
        assert!(
            is_sheet_word("3/4 Baltic birch ply")
                && is_sheet_word("MDF")
                && !is_sheet_word("White oak")
        );
    }

    #[test]
    fn principal_axes_are_unit_and_perpendicular() {
        let pts: Vec<DVec3> = (0..20)
            .map(|k| {
                let t = k as f64;
                DVec3::new(t, 0.5 * t + (t * 0.7).sin(), 0.1 * (t * 1.3).cos())
            })
            .collect();
        let ax = principal_axes(&pts);
        assert_eq!(ax.len(), 3);
        for i in 0..3 {
            assert!((ax[i].length() - 1.0).abs() < 1e-12);
            for j in i + 1..3 {
                assert!(ax[i].dot(ax[j]).abs() < 1e-9);
            }
        }
    }

    fn item(item: &str, sku: Option<&str>, qty: f64, unit: BomUnit) -> BomItem {
        BomItem {
            item: item.into(),
            sku: sku.map(str::to_string),
            qty,
            unit,
            once: false,
        }
    }

    #[test]
    fn a_bom_item_is_checked_before_it_is_kept() {
        let good = [
            item("Shelf pin, 5 mm", None, 4.0, BomUnit::Each),
            item(
                "Blum TANDEM 563H runners",
                Some("563H5330B"),
                1.0,
                BomUnit::Pair,
            ),
            item("Edge banding", None, 2.35, BomUnit::M),
            item(
                &"x".repeat(MAX_BOM_ITEM_CHARS),
                Some(&"9".repeat(MAX_BOM_SKU_CHARS)),
                MAX_BOM_QTY,
                BomUnit::Each,
            ),
        ];
        for g in &good {
            assert_eq!(g.problem(), None, "{g:?}");
        }
        assert_eq!(bom_problem(&good), None);
        let bad = [
            item("", None, 1.0, BomUnit::Each),
            item("   ", None, 1.0, BomUnit::Each),
            item(" Hinge", None, 1.0, BomUnit::Each),
            item(
                &"x".repeat(MAX_BOM_ITEM_CHARS + 1),
                None,
                1.0,
                BomUnit::Each,
            ),
            item("Hinge", Some(""), 1.0, BomUnit::Each),
            item("Hinge", Some("71B3550 "), 1.0, BomUnit::Each),
            item(
                "Hinge",
                Some(&"9".repeat(MAX_BOM_SKU_CHARS + 1)),
                1.0,
                BomUnit::Each,
            ),
            item("Hinge", None, 0.0, BomUnit::Each),
            item("Hinge", None, -2.0, BomUnit::Each),
            item("Hinge", None, f64::NAN, BomUnit::Each),
            item("Hinge", None, f64::INFINITY, BomUnit::M),
            item("Hinge", None, MAX_BOM_QTY + 1.0, BomUnit::Each),
            item("Hinge", None, 1.5, BomUnit::Each),
            item("Runners", None, 0.5, BomUnit::Pair),
        ];
        for b in &bad {
            assert!(b.problem().is_some(), "{b:?} was kept");
        }
        let many = vec![item("Shelf pin", None, 1.0, BomUnit::Each); MAX_BOM_ITEMS + 1];
        assert!(bom_problem(&many).unwrap().contains("at most 32"));
        assert_eq!(bom_problem(&many[..MAX_BOM_ITEMS]), None);
    }

    #[test]
    fn a_bom_is_written_only_when_there_is_one() {
        let empty = PartAttrs::default();
        assert!(empty.is_default());
        assert_eq!(serde_json::to_string(&empty).unwrap(), "{}");
        // An empty list, and a file without one, read as nothing said.
        let read: PartAttrs = serde_json::from_str(r#"{"bom":[]}"#).unwrap();
        assert!(read.is_default());
        // A field a newer writer adds is ignored, and nothing else is lost.
        let read: PartAttrs = serde_json::from_str(r#"{"grain":"width","bom":[{"item":"Shelf pin","qty":4,"unit":"each","colour":"brass"}],"later":1}"#).unwrap();
        assert_eq!(read.grain, Some(Grain::Width));
        assert_eq!(read.bom, vec![item("Shelf pin", None, 4.0, BomUnit::Each)]);
        let json = serde_json::to_string(&read).unwrap();
        assert_eq!(
            json,
            r#"{"grain":"width","bom":[{"item":"Shelf pin","qty":4.0,"unit":"each"}]}"#
        );
        // A tool bought once for the shop says so; an ordinary item writes nothing for it.
        let tool: BomItem = serde_json::from_str(
            r#"{"item":"Blum drilling template","sku":"T65.1000.02","qty":1,"unit":"each","once":true}"#,
        )
        .unwrap();
        assert!(tool.once && tool.problem().is_none());
        assert!(
            serde_json::to_string(&tool)
                .unwrap()
                .ends_with(r#""once":true}"#)
        );
        let mut t1 = StableHasher::default();
        let mut t2 = StableHasher::default();
        tool.hash_into(&mut t1);
        BomItem {
            once: false,
            ..tool.clone()
        }
        .hash_into(&mut t2);
        assert_ne!(t1.finish(), t2.finish());
        // The hash of attributes without a list is what it was before lists existed.
        let mut a = StableHasher::default();
        let mut b = StableHasher::default();
        let plain = PartAttrs {
            grain: Some(Grain::Width),
            ..PartAttrs::default()
        };
        plain.hash_into(&mut a);
        PartAttrs {
            bom: Vec::new(),
            ..plain.clone()
        }
        .hash_into(&mut b);
        assert_eq!(a.finish(), b.finish());
        let mut c = StableHasher::default();
        PartAttrs {
            bom: vec![item("Shelf pin", None, 4.0, BomUnit::Each)],
            ..plain
        }
        .hash_into(&mut c);
        assert_ne!(a.finish(), c.finish());
    }
}
