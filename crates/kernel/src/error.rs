//! Typed kernel errors (ADR-0001). A refused operation leaves the model untouched.

use crate::boolean::BooleanError;
use crate::plane::PlaneError;
use crate::validate::TopologyError;
use sawhorse_tessellate::TessellateError;

/// Errors from the sketch tier. Only genuinely degenerate input is refused: intersecting,
/// touching and overlapping strokes are resolved by the insertion rules (see `sketch`).
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum SketchError {
    #[error("no sketch #{0}")]
    NoSuchSketch(u64),
    #[error("no region #{0} in this sketch")]
    NoSuchRegion(u64),
    #[error("region #{0} is already a solid")]
    RegionConsumed(u64),
    #[error("that shape is too small (under 0.01 mm)")]
    Degenerate,
    #[error("a coordinate is not finite or is beyond 10 km")]
    OutOfBounds,
    #[error("region #{0} touches itself at a point; a solid made from it would not be manifold")]
    PinchedRegion(u64),
    #[error("every edge of that region also bounds another region; nothing to erase")]
    NothingToErase,
    #[error("a point is off the sketch's plane")]
    OffPlane,
    /// Lane 23: a curve named by an op is not there.
    #[error("no curve #{0} there")]
    NoSuchCurve(u64),
    /// Lane 23: a stroke said to be a circle, an arc or a polygon is not one.
    #[error("that stroke is not a {kind}: {why}")]
    NotACurve {
        kind: &'static str,
        why: &'static str,
    },
    #[error("bad sketch plane: {0}")]
    Plane(#[from] PlaneError),
}

/// Errors from building a B-rep out of polygons.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum BuildError {
    #[error("face {face}: a loop needs at least 3 vertices")]
    LoopTooShort { face: usize },
    #[error("face {face}: vertex index out of range")]
    BadIndex { face: usize },
    #[error("face {face}: a loop repeats a vertex")]
    RepeatedVertex { face: usize },
    #[error("directed edge {from}->{to} appears twice (non-manifold or inconsistently oriented)")]
    DuplicateDirectedEdge { from: usize, to: usize },
    #[error("face {face} has zero area")]
    DegenerateFace { face: usize },
}

/// Errors from push/pull (which includes extruding a sketch region).
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum PushError {
    /// A push/pull shorter than MIN_EXTRUDE.
    #[error("distance must be at least 0.01 mm")]
    ZeroDistance,
    /// Lane 53 (#66): an extrude of MIN_EXTRUDE or less (its walls would be no taller than
    /// the merge distance, which no plane accepts).
    #[error("an extrude must be more than 0.01 mm")]
    ExtrudeTooShort,
    /// Lane 53 (#66): a push/pull or extrude at the minimum (up to
    /// [`crate::tolerance::MIN_EXTRUDE_SLACK`] over it) whose corners, as placed here, come
    /// within the merge distance of each other or of a face, while twice the minimum goes
    /// through.
    #[error(
        "too short here: at this distance two corners, or a corner and a face, would be 0.01 mm or less apart; use a longer distance"
    )]
    TooShortHere,
    #[error("distance is not finite or is beyond 10 km")]
    OutOfBounds,
    #[error("no object #{0}")]
    NoSuchObject(u64),
    #[error("no face #{0} on this object")]
    NoSuchFace(u64),
    #[error("could not build the solid: {0}")]
    Build(#[from] BuildError),
    /// The boolean path (push through, into or flush with another part) could not produce
    /// a valid solid; nothing changed.
    #[error("push/pull through the solid: {0}")]
    Boolean(#[from] BooleanError),
}

/// Errors from drawing on an object's face (split_face, imprint). Refusals of bad input;
/// the face is left as it was.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum FaceEditError {
    #[error("no object #{0}")]
    NoSuchObject(u64),
    #[error("no face #{0} on this object")]
    NoSuchFace(u64),
    #[error("a path needs at least {0} points")]
    TooFewPoints(usize),
    #[error("a coordinate is not finite or is beyond 10 km")]
    OutOfBounds,
    #[error("a point is off the face's plane")]
    NotOnPlane,
    #[error("that shape is too small (under 0.01 mm)")]
    Degenerate,
    #[error("a cut must start and end on the face's boundary")]
    NotOnBoundary,
    #[error("the path must run strictly inside the face")]
    NotInside,
    #[error("the path crosses the face's boundary")]
    CrossesBoundary,
    #[error("the path crosses itself")]
    SelfIntersecting,
    #[error("that cut joins two different loops, so it does not split the face")]
    DoesNotSplit,
    #[error("there is no edge there")]
    NoSuchEdge,
    /// Erasing an edge or face of a solid is allowed only where it joins two coplanar
    /// faces (a line drawn on a face, an imprint): anything else would open the solid.
    #[error(
        "erasing that would open the solid (only lines drawn on a face can be erased; delete the whole solid instead)"
    )]
    WouldOpenSolid,
    #[error("erasing that would leave a face touching itself at a point")]
    WouldPinch,
    /// A stroke on a face ends inside it. Faces of a solid cannot carry loose lines; the
    /// draw tools keep such a stroke as a preview until it reaches an edge or closes.
    #[error("a line on a face must start and end on its edges, or close into a loop")]
    Dangling,
    #[error("could not rebuild the face: {0}")]
    Build(#[from] BuildError),
    /// The new lines would come within 0.01 mm of another face of the solid (on a sliver
    /// thinner than that, say), so the solid would touch itself.
    #[error("that would put a corner or line within 0.01 mm of another face of the solid")]
    TooClose,
}

/// Errors from moving, rotating, scaling, copying and arraying (lane 4). Refusals of bad
/// input or of a result that would not be a valid solid; nothing changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum TransformError {
    #[error("nothing is selected to transform")]
    NothingSelected,
    #[error("no object #{0}")]
    NoSuchObject(u64),
    #[error("the transform is not finite or is beyond 10 km")]
    BadTransform,
    #[error("that would flatten the solid (a scale of zero)")]
    Singular,
    #[error("that would move geometry beyond 10 km")]
    OutOfBounds,
    #[error("an array needs 1 to {max} copies", max = crate::model::MAX_ARRAY)]
    BadCount,
    #[error("there is no point of the solid there")]
    NoSuchVertex,
    #[error("nothing to move")]
    NothingToMove,
    /// Lane 22: a sketch point or edge named by a move is not in the sketch.
    #[error("there is no sketch point there")]
    NoSuchSketchPoint,
    #[error("there is no sketch edge there")]
    NoSuchSketchEdge,
    /// Lane 23 (ADR-0013): a point of a curve moved on its own would bend the curve
    /// (SketchUp bends it; Sawhorse says why not and how).
    #[error(
        "that point is on a curve: moving it alone would bend the curve. Select the whole curve, or use Edit > Explode Curve first"
    )]
    CurvePoint,
    /// Part of a sketch shape moves only within its plane (the move is projected into it):
    /// this one went straight off the plane, so nothing would move.
    #[error(
        "part of a sketch shape moves only along its plane; select the whole shape to lift it off"
    )]
    LeavesSketchPlane,
    /// Moving part of a solid would bend a face out of its plane (autofold is off).
    #[error("that would bend face #{face} out of its plane (hold Alt to fold it)")]
    WouldBend { face: u64 },
    #[error("that would make the solid pass through itself")]
    SelfIntersects,
    #[error("that would turn the solid inside out")]
    InsideOut,
    #[error("that would shrink an edge to nothing")]
    CollapsesEdge,
    #[error("that would bend a face out of its plane")]
    NotPlanar,
    #[error("that would fold the solid onto itself")]
    FoldsOntoItself,
    #[error("that would not leave a valid solid ({0})")]
    InvalidResult(String),
}

/// Errors from Follow Me (lane 4). Nothing changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum SweepError {
    #[error("a path point is not finite or is beyond 10 km")]
    OutOfBounds,
    #[error("the path needs at least one segment (or three corners to close)")]
    PathTooShort,
    #[error("the path doubles back on itself")]
    PathFoldsBack,
    #[error("the profile lies along the path; it must face along the path's first segment")]
    ProfileAlongPath,
    #[error("the sweep would have a flat or zero-size wall")]
    Degenerate,
    #[error("the path turns too tightly for this profile: the sweep would pass through itself")]
    SelfIntersects,
    #[error("the sweep would cut the whole solid away")]
    RemovesEverything,
    #[error("that region cannot be swept: {0}")]
    BadProfile(String),
}

/// Errors from the Offset tool (lane 4). Nothing changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum OffsetError {
    #[error("offset distance must be at least 0.01 mm")]
    ZeroDistance,
    /// Lane 53 (#66): an offset at the minimum (up to
    /// [`crate::tolerance::MIN_EXTRUDE_SLACK`] over it) whose loop, as placed here, comes
    /// within the merge distance of the edges it starts from, while twice the minimum goes
    /// through.
    #[error(
        "too short here: the offset would come 0.01 mm or less from the edges it starts from; use a longer distance"
    )]
    TooShortHere,
    #[error("a distance or point is not finite or is beyond 10 km")]
    OutOfBounds,
    #[error("the offset shrinks the shape to nothing; try a smaller distance")]
    Vanishes,
    #[error("the edges are not all on one plane")]
    NotPlanar,
    #[error("an offset needs at least two points")]
    TooFewPoints,
}

/// Errors from document-level commands (undo, redo, groups, tags, deleting objects).
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum DocumentError {
    #[error("nothing to undo")]
    NothingToUndo,
    #[error("nothing to redo")]
    NothingToRedo,
    #[error("undo and redo act on a document, not on a bare model")]
    NotAModelOp,
    #[error("no object #{0}")]
    NoSuchObject(u64),
    #[error("no group #{0}")]
    NoSuchGroup(u64),
    #[error("a group needs at least one object")]
    EmptyGroup,
    #[error("a name must be 1 to 64 characters")]
    BadName,
    #[error("a batch needs at least one op")]
    EmptyBatch,
    #[error("a guide or dimension needs finite points (and a direction or two distinct points)")]
    BadAnnotation,
    #[error("no guide or dimension #{0}")]
    NoSuchAnnotation(u64),
    #[error("there are no guides to delete")]
    NoGuides,
    #[error("undo, redo and batches cannot be nested inside a batch")]
    NotInBatch,
    #[error("the import data is invalid: {0}")]
    BadImport(String),
    #[error("the file has nothing Sawhorse can import")]
    NothingImported,
    #[error("no imported mesh #{0}")]
    NoSuchMesh(u64),
    #[error("no material named {0:?}")]
    NoSuchMaterial(String),
    #[error("the file cannot be opened: {0}")]
    BadSnapshot(String),
    /// Lane 15: soft, smooth and hidden edges.
    #[error("{0}")]
    EdgeFlags(String),
    /// The shopping list: a part's bill-of-materials items that cannot be kept.
    #[error("hardware list: {0}")]
    BadBom(String),
    /// Keep together (grain-matched fronts): a key or index that cannot be kept, or a target
    /// that is never nested.
    #[error("keep together: {0}")]
    BadTogether(String),
    /// #149: a guarded replay ([`crate::document::Document::replay_guarded`]) met a step
    /// whose result differs from what the rule before #149 gave: what was drawn in one copy
    /// inside a group or nested component the definition lost is kept now, and was removed
    /// then.
    #[error(
        "an older version set it aside, and one of its steps gives a different result in this version"
    )]
    OlderRule,
}

/// Errors from groups, components, the editing context, tags and scenes (lane 5). Nothing
/// changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum StructureError {
    #[error("no group or component #{0}")]
    NoSuchNode(u64),
    #[error("no component definition #{0}")]
    NoSuchDefinition(u64),
    /// Only what is directly inside the open group or component can be edited.
    #[error(
        "that is inside a group or component that is not open: double-click it to edit inside it"
    )]
    OutsideContext,
    #[error("that is locked: unlock it first")]
    Locked,
    #[error("you are already editing the whole model")]
    NothingToLeave,
    #[error("select at least one solid, group or component")]
    NothingSelected,
    #[error("that is not a component")]
    NotAnInstance,
    #[error("this component is already unique: it is its definition's only copy")]
    AlreadyUnique,
    #[error("you are editing inside it: leave it first (Esc)")]
    OnContextPath,
    #[error("a tag named {0:?} already exists")]
    TagExists(String),
    #[error("no tag named {0:?}")]
    NoSuchTag(String),
    #[error("\"Untagged\" is the default; pick another name for a tag")]
    ReservedTag,
    #[error("a scene named {0:?} already exists")]
    SceneExists(String),
    #[error("no scene named {0:?}")]
    NoSuchScene(String),
    #[error("a scene needs a finite camera")]
    BadScene,
    #[error("a component cannot contain itself")]
    Cycle,
    /// An edit inside a component would leave one of its other copies an invalid solid
    /// (a copy scaled so that the change folds it, or moved past 10 km).
    #[error("that would leave another copy of this component invalid ({0})")]
    InstanceInvalid(String),
    #[error("the import's groups and components do not fit together: {0}")]
    BadStructure(String),
    /// Lane 15: Group loose faces found nothing to group.
    #[error("there are no loose faces here to make into parts")]
    NoLooseFaces,
    /// #117: `move_into` a group that is the item or inside it.
    #[error("a group cannot go into itself or into something inside it")]
    IntoItself,
    /// #117: `move_into` a component instance, or a group inside one.
    #[error("that is a component: a part put into it would be in every copy")]
    IntoComponent,
    /// #117: `move_into` with the open context inside a component instance.
    #[error(
        "things inside a component cannot be moved between groups: open the model or a group outside it"
    )]
    InComponent,
    /// #117: `move_into` an item to where it already is.
    #[error("that is already there")]
    AlreadyThere,
}

/// Errors from the stock library and the nesting settings (lane 9). Nothing changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum StockError {
    #[error("a stock or material name must be 1 to 64 characters")]
    BadName,
    #[error("that stock cannot be used: {0}")]
    BadStock(&'static str),
    #[error("a stock named {0:?} already exists")]
    Exists(String),
    #[error("no stock named {0:?}")]
    NoSuchStock(String),
    #[error("a library holds at most 200 stocks")]
    TooMany,
    #[error("{0}")]
    BadSettings(&'static str),
}

/// Section planes (lane 12). Refusals of bad input; nothing changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum SectionError {
    #[error("no section plane #{0}")]
    NoSuchSection(u64),
    #[error("a section plane needs a finite point and a direction")]
    BadPlane,
    #[error("the section plane cuts nothing here, so there is no slice to make")]
    NothingToSlice,
    /// Lane 18: the plane cuts material, but every cap is thinner than the model can draw
    /// (with points closer than 0.01 mm merged, none keeps three corners and some area).
    #[error("the section cut here is thinner than 0.01 mm; nothing to slice")]
    SliceTooThin,
    /// Fix pass of lane 23: the caps reach further apart along the plane than a sketch can
    /// hold (20 km either way across, from wherever its origin is put).
    #[error("the section cut here is more than 20 km across; a slice cannot hold it")]
    SliceTooLarge,
    #[error(
        "a slice cannot be made inside a component (it would not reach the other copies): close the component first"
    )]
    SliceInComponent,
    #[error("a scene names section plane #{0}, which does not exist")]
    SceneSection(u64),
}

/// Drawing sheets (lane 12). Refusals of bad input; nothing changed.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum SheetError {
    #[error("no sheet #{0}")]
    NoSuchSheet(u64),
    #[error("no item #{1} on sheet #{0}")]
    NoSuchItem(u64, u64),
    #[error("{0}")]
    Bad(String),
    #[error("a document holds at most 200 sheets")]
    TooManySheets,
    #[error("a sheet holds at most 2,000 items")]
    TooManyItems,
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum KernelError {
    #[error(transparent)]
    Sketch(#[from] SketchError),
    #[error(transparent)]
    Push(#[from] PushError),
    #[error(transparent)]
    FaceEdit(#[from] FaceEditError),
    #[error(transparent)]
    Document(#[from] DocumentError),
    #[error(transparent)]
    Transform(#[from] TransformError),
    #[error(transparent)]
    Offset(#[from] OffsetError),
    #[error(transparent)]
    Sweep(#[from] SweepError),
    #[error(transparent)]
    Boolean(#[from] BooleanError),
    #[error(transparent)]
    Structure(#[from] StructureError),
    #[error(transparent)]
    Stock(#[from] StockError),
    #[error(transparent)]
    Tessellate(#[from] TessellateError),
    #[error(transparent)]
    Looks(crate::looks::LooksError),
    #[error(transparent)]
    Section(#[from] SectionError),
    #[error(transparent)]
    Sheet(#[from] SheetError),
    /// Lane 16: over a resource limit (crate::limits); a refusal, not a bug.
    #[error(transparent)]
    Limit(#[from] crate::limits::LimitError),
    /// The validator rejected the result of an operation. Always a kernel bug: the
    /// transaction was rolled back, and the op sequence belongs in tests/repro/.
    #[error("kernel bug, operation rolled back: {0}")]
    Topology(#[from] TopologyError),
}

impl KernelError {
    /// True for validator failures (bugs), false for refusals of bad input.
    pub fn is_bug(&self) -> bool {
        matches!(self, KernelError::Topology(_))
    }
}
