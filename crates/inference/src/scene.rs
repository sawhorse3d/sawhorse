//! The read-only picture of a model that picking and inference query: triangles of every
//! visible face and sketch region (f64, exact, not the f32 view mesh), every edge, the arcs
//! and circles found among them, and guide lines, with a BVH over triangles and one over
//! edges. Built from the model after each edit; never mutates anything.
//!
//! Section planes (lane 12): with the style's section cuts on, what an active plane cuts
//! away is left out (triangles and edges clipped to the kept side, as the viewport draws
//! them), and each cut adds its caps (surfaces that select their solid) and its outline
//! (edges of that solid), so the cut's corners and edges snap like any other.

use std::collections::BTreeMap;
use std::ops::Range;
use std::rc::Rc;

use glam::{DVec2, DVec3};
use sawhorse_kernel::ids::to_public;
use sawhorse_kernel::model::Model;
use sawhorse_kernel::object::Object;
use sawhorse_kernel::plane::Plane;
use sawhorse_tessellate::triangulate;

use crate::bvh::{Bvh, NONE, Orders};
use crate::geom::Aabb;

/// What an edge, vertex or guide belongs to.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "snake_case")]
pub enum OwnerKind {
    Object,
    Sketch,
    Guide,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
)]
pub struct Owner {
    pub kind: OwnerKind,
    pub id: u64,
}

/// A pickable surface: an object face (persistent id), a sketch region, or (lane 12) the
/// cap a section plane cuts through a solid.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SurfaceRef {
    Face { object: u64, face: u64 },
    Region { sketch: u64, region: u64 },
    Cap { object: u64, section: u64 },
}

/// The kept side of a plane: points with `(p - origin) . normal >= 0`.
type Keep = (DVec3, DVec3);

fn kept(p: DVec3, planes: &[Keep]) -> bool {
    planes.iter().all(|(o, n)| (p - *o).dot(*n) >= 0.0)
}

/// The part of polygon `ring` on the kept side of every plane (Sutherland-Hodgman).
fn clip_polygon(ring: &[DVec3], planes: &[Keep]) -> Vec<DVec3> {
    let mut out = ring.to_vec();
    for (o, n) in planes {
        let pts = std::mem::take(&mut out);
        for i in 0..pts.len() {
            let (p, q) = (pts[i], pts[(i + 1) % pts.len()]);
            let (dp, dq) = ((p - *o).dot(*n), (q - *o).dot(*n));
            if dp >= 0.0 {
                out.push(p);
            }
            if (dp >= 0.0) != (dq >= 0.0) {
                out.push(p + (q - p) * (dp / (dp - dq)));
            }
        }
    }
    out
}

/// The part of segment `a`-`b` on the kept side of every plane.
fn clip_segment(a: DVec3, b: DVec3, planes: &[Keep]) -> Option<(DVec3, DVec3)> {
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (o, n) in planes {
        let (da, db) = ((a - *o).dot(*n), (b - *o).dot(*n));
        if da < 0.0 && db < 0.0 {
            return None;
        }
        if da < 0.0 || db < 0.0 {
            let t = da / (da - db);
            if da < 0.0 {
                t0 = t0.max(t);
            } else {
                t1 = t1.min(t);
            }
        }
    }
    (t1 - t0 > 1e-12).then(|| (a.lerp(b, t0), a.lerp(b, t1)))
}

/// A surface with its plane frame (what a tool draws on).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Surface {
    pub at: SurfaceRef,
    pub plane: Plane,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tri {
    pub p: [DVec3; 3],
    /// Index into [`Scene::surfaces`].
    pub surface: usize,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Seg {
    pub a: DVec3,
    pub b: DVec3,
    pub owner: Owner,
    /// Drawn by the user (sketch strokes, lines drawn on faces): erasable.
    pub drawn: bool,
    /// The surfaces on either side (indices into [`Scene::surfaces`]; object edges only).
    pub faces: [Option<usize>; 2],
    /// Soft (1), smooth (2) and hidden (4) flags (lane 15): a soft or hidden edge is not
    /// picked unless the query asks for it; a hidden one is not inferred on either.
    pub flags: u8,
    /// Lane 23: the curve it is a segment of (index into [`Scene::curves`]; [`NO_CURVE`]
    /// for none: a plain `u32`, so the segment stays the size it was on the picking path).
    pub curve: u32,
}

/// [`Seg::curve`] of a segment that is in no curve.
pub const NO_CURVE: u32 = u32::MAX;

/// A curve in the scene (lane 23): a sketch's curve or a solid's rim, its id there, and its
/// circle (for a circle, an arc or a polygon that still reads as one).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SceneCurve {
    pub owner: Owner,
    pub id: u64,
    pub kind: sawhorse_kernel::curve::CurveKind,
    pub closed: bool,
    pub centre: Option<DVec3>,
    pub normal: DVec3,
    pub radius: Option<f64>,
}

/// A run of equal segments turning by equal angles (an arc, a circle, a regular polygon):
/// its centre is an inference point.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Arc {
    pub centre: DVec3,
    pub normal: DVec3,
    pub radius: f64,
    pub owner: Owner,
    /// The full circle (closed ring), not just an arc.
    pub closed: bool,
}

/// An infinite guide line (Tape measure) or a guide point.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GuideLine {
    pub id: u64,
    pub point: DVec3,
    /// Unit direction; zero for a guide point.
    pub dir: DVec3,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Scene {
    pub tris: Vec<Tri>,
    pub surfaces: Vec<Surface>,
    pub segs: Vec<Seg>,
    pub arcs: Vec<Arc>,
    /// Lane 23: the curves (sketch curves and solids' rims) segments name.
    pub curves: Vec<SceneCurve>,
    pub guides: Vec<GuideLine>,
    /// Dimension lines (id, the two ends of the drawn line): pickable, never snapped to.
    pub dims: Vec<(u64, DVec3, DVec3)>,
    pub tri_bvh: Bvh,
    pub seg_bvh: Bvh,
    pub bounds: Option<Aabb>,
}

/// Turning angle (radians) at most this for a run of segments to count as an arc: six or
/// more segments per full turn, so squares and triangles are not circles.
const ARC_MAX_TURN: f64 = std::f64::consts::FRAC_PI_3 + 1e-9;
/// Equal lengths and angles within this relative tolerance.
const ARC_TOL: f64 = 1e-6;
/// Arc centres closer than this, with radii as close, are one arc ([`Scene::dedup_arcs`]).
const ARC_SAME: f64 = 1e-7;
/// Lane 108: the cell of the grid [`Scene::dedup_arcs`] finds near centres in, ten times
/// [`ARC_SAME`], so two centres within it lie in the same or neighbouring cells.
const ARC_CELL: f64 = 1e-6;

/// Lane 108 (#156): what a scene kept of one visible solid or sketch, so the next scene can
/// copy it instead of working it out again: what it was made from, and where its
/// triangles, surfaces, segments and curves lie in the scene that holds it.
#[derive(Debug, Clone)]
struct Kept {
    from: Source,
    /// The section planes that clipped it, bit for bit (origin, normal).
    clip: Vec<[u64; 6]>,
    tris: Range<usize>,
    surfaces: Range<usize>,
    segs: Range<usize>,
    curves: Range<usize>,
    /// Its arcs as found, before [`Scene::dedup_arcs`] merges equal ones across the scene.
    arcs: Vec<Arc>,
}

/// Everything a solid's or a sketch's share of the scene is read from, besides its section
/// planes and whether it is shown (worked out again for every scene). The B-rep and the
/// sketch graph are held, not copied: they are copy-on-write, so while held their data
/// cannot change or be freed, and "shares its data with" is "is the same".
#[derive(Debug, Clone)]
enum Source {
    Object {
        id: u64,
        brep: sawhorse_kernel::brep::Brep,
        curves: BTreeMap<u64, sawhorse_kernel::curve::RimCurve>,
        flags: BTreeMap<(u64, u64), u8>,
    },
    Sketch {
        id: u64,
        sketch: sawhorse_kernel::sketch::Sketch,
    },
}

impl Source {
    fn key(&self) -> (bool, u64) {
        match self {
            Source::Object { id, .. } => (false, *id),
            Source::Sketch { id, .. } => (true, *id),
        }
    }

    fn object(id: u64, o: &Object) -> Source {
        Source::Object {
            id,
            brep: o.brep().clone(),
            curves: o.curves().clone(),
            flags: o.edge_flags().clone(),
        }
    }

    /// Whether solid `id` now reads as it did when this was kept.
    fn is_object(&self, id: u64, o: &Object) -> bool {
        matches!(self, Source::Object { id: i, brep, curves, flags }
            if *i == id
                && brep.shares_with(o.brep())
                && curves == o.curves()
                && flags == o.edge_flags())
    }

    fn is_sketch(&self, id: u64, sk: &sawhorse_kernel::sketch::Sketch) -> bool {
        matches!(self, Source::Sketch { id: i, sketch } if *i == id && sketch.shares_with(sk))
    }
}

/// The bits of section planes, for comparing them exactly.
fn clip_bits(clip: &[Keep]) -> Vec<[u64; 6]> {
    clip.iter()
        .map(|(o, n)| {
            [
                o.x.to_bits(),
                o.y.to_bits(),
                o.z.to_bits(),
                n.x.to_bits(),
                n.y.to_bits(),
                n.z.to_bits(),
            ]
        })
        .collect()
}

/// Whether active section planes cut what the scene holds (lane 12): unless the style
/// turns the cuts off.
fn cuts_on(model: &Model) -> bool {
    model.style().is_none_or(|st| st.section_cuts)
}

/// The kept sides of the active section planes over `parent` (none when cuts are off).
fn planes_over(
    model: &Model,
    cuts: bool,
    parent: Option<sawhorse_kernel::ids::NodeId>,
) -> Vec<Keep> {
    if !cuts {
        return Vec::new();
    }
    model
        .active_sections_over(parent)
        .into_iter()
        .filter_map(|id| model.section(id))
        .map(|x| (x.origin, x.normal))
        .collect()
}

/// The group or instance sketch `sid` is in.
fn sketch_parent(model: &Model, sid: u64) -> Option<sawhorse_kernel::ids::NodeId> {
    model
        .sketch_parent(sid)
        .map(sawhorse_kernel::ids::from_public)
}

/// Lane 108 (#156): how often [`SceneCache`] made a scene, and how many solids and sketches
/// it copied from the last one ("kept") or worked out ("made").
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SceneStats {
    /// Scenes made.
    pub builds: u64,
    /// Solids and sketches copied from the scene before.
    pub kept: u64,
    /// Solids and sketches worked out from the model.
    pub made: u64,
    /// Nodes of the two trees ([`Scene::tri_bvh`], [`Scene::seg_bvh`]) copied from the
    /// scene before ([`Bvh::rebuild`]), and made.
    pub nodes_kept: u64,
    pub nodes_made: u64,
    /// Scenes made whole because of [`KEEP_LIMIT`]: the scene before was over it, or the
    /// one being made from it passed it partway.
    pub whole_over_limit: u64,
    /// Scenes over [`KEEP_LIMIT`], which keep nothing for the next one.
    pub kept_nothing: u64,
}

/// Lane 108, pass 2 (#156): a [`SceneCache`] keeps the means to make the next scene from
/// the last one only while that scene is smaller than this, in bytes
/// ([`Scene::size_estimate`]: its lists and trees). Keeping costs
/// memory while the next scene is made (the old scene is held until each of its lists is
/// copied) and between scenes (each part's place in it, the trees' axis orders, a handle
/// on each B-rep and sketch). Over this the cache does what it did before lane 108: the
/// scene is let go at the edit and made whole, and nothing is held for the next one, so
/// the largest model that works is where it was. Under it again, keeping comes back by
/// itself. Chosen from measurement (CHANGELOG.md, lane 108). The weight depends on the
/// target (`usize` fields make a segment larger on a 64-bit native build than in the
/// 32-bit WebAssembly build people run), so the count of parts where keeping ends does
/// too: for the lane's 24-sided prisms, kept at 32,800 and made whole at 33,000 in the
/// WebAssembly build, and natively under the limit at 31,000 and over it at 32,000.
pub const KEEP_LIMIT: usize = 1 << 30;

/// What a scene is made from besides the model: the scene before (owned, so each of its
/// lists can be let go as soon as it is copied), what it kept of each solid and sketch,
/// and its trees' axis orders.
struct Prev {
    scene: Scene,
    kept: Vec<Kept>,
    orders: [Orders; 2],
}

/// One visible solid or sketch in a scene being made from the one before: kept (copied
/// from it), or worked out on its own (its numbers counted from zero).
enum Part {
    Kept(Kept),
    Made(Box<Scene>, Source, Vec<[u64; 6]>),
}

/// How a scene was made: solids and sketches copied and worked out, tree nodes copied and
/// made, and its trees' axis orders (for the next).
struct Made {
    copied: u64,
    made: u64,
    nodes_kept: u64,
    nodes_made: u64,
    orders: [Orders; 2],
    /// It keeps what the next scene is made from (it came out under the limit).
    keeps: bool,
}

/// Lane 108 (#156): the scene of a model that changes. It keeps the last scene; after a
/// change ([`SceneCache::changed`]) the next [`SceneCache::scene`] makes a new one, copying
/// every solid and sketch that reads as it did (the same B-rep or sketch data, curves,
/// edge flags, section planes and id) and working out only the rest. The scene it gives is
/// always the one [`Scene::build`] would make of the model at that moment, the same in
/// every value and every order.
///
/// Lane 108, pass 2: only while the scene is no larger than [`KEEP_LIMIT`]; over it, see
/// there.
#[derive(Debug, Clone)]
pub struct SceneCache {
    scene: Option<Rc<Scene>>,
    kept: Vec<Kept>,
    /// The axis orders the scene's trees started from ([`Bvh::rebuild`]).
    orders: [Orders; 2],
    /// `scene` came out under the limit, and `kept` and `orders` are what the next one is
    /// made from; otherwise they are empty.
    keeping: bool,
    stale: bool,
    /// [`KEEP_LIMIT`], or a test's own.
    limit: usize,
    stats: SceneStats,
}

impl Default for SceneCache {
    fn default() -> SceneCache {
        SceneCache::with_limit(KEEP_LIMIT)
    }
}

impl SceneCache {
    /// A cache that keeps scenes up to `limit` bytes instead of [`KEEP_LIMIT`] (for the
    /// tests: 0 never keeps, a small limit is crossed back and forth).
    #[doc(hidden)]
    pub fn with_limit(limit: usize) -> SceneCache {
        SceneCache {
            scene: None,
            kept: Vec::new(),
            orders: Default::default(),
            keeping: false,
            stale: false,
            limit,
            stats: SceneStats::default(),
        }
    }

    /// Set this cache's limit (for the tests, see [`SceneCache::with_limit`]); it applies
    /// from the next scene made.
    #[doc(hidden)]
    pub fn set_limit(&mut self, limit: usize) {
        self.limit = limit;
    }

    /// The scene of `model`, which must be the model the cache was last asked about unless
    /// [`SceneCache::changed`] was called since.
    pub fn scene(&mut self, model: &Model) -> Rc<Scene> {
        if !self.stale
            && let Some(s) = &self.scene
        {
            return s.clone();
        }
        let kept = std::mem::take(&mut self.kept);
        let orders = std::mem::take(&mut self.orders);
        let old = self.scene.take();
        let (s, kept, made) = if self.keeping
            && let Some(rc) = old.clone()
        {
            drop(old);
            // The scene before, owned (nothing else holds it once its answers are given;
            // a copy if something does).
            let prev = Prev {
                scene: Rc::try_unwrap(rc).unwrap_or_else(|rc| (*rc).clone()),
                kept,
                orders,
            };
            match Scene::assemble_from(model, prev, self.limit) {
                Some(r) => r,
                None => {
                    // Over the limit partway: everything of the old scene is gone by now.
                    self.stats.whole_over_limit += 1;
                    Scene::assemble(model, true, self.limit)
                }
            }
        } else {
            // The first scene, or the one before was over the limit (it was let go at the
            // edit, and nothing of it was kept): made whole, as before lane 108.
            if self.stats.builds > 0 {
                self.stats.whole_over_limit += 1;
            }
            drop((old, kept, orders));
            Scene::assemble(model, true, self.limit)
        };
        let s = Rc::new(s);
        self.scene = Some(s.clone());
        self.keeping = made.keeps;
        if made.keeps {
            self.kept = kept;
            self.orders = made.orders;
        } else {
            self.stats.kept_nothing += 1;
        }
        self.stale = false;
        self.stats.builds += 1;
        self.stats.kept += made.copied;
        self.stats.made += made.made;
        self.stats.nodes_kept += made.nodes_kept;
        self.stats.nodes_made += made.nodes_made;
        s
    }

    /// The model changed (any edit, an undo or a redo): the next scene is made again,
    /// from what it can keep of this one. A scene over the limit keeps nothing and is let
    /// go now, as every scene was before lane 108.
    pub fn changed(&mut self) {
        self.stale = true;
        if !self.keeping {
            self.scene = None;
        }
    }

    pub fn stats(&self) -> SceneStats {
        self.stats
    }

    /// Solids and sketches held for the next scene (one per visible solid and sketch of the
    /// last scene made).
    pub fn held(&self) -> usize {
        self.kept.len()
    }

    /// Bytes the cache holds (estimated from its lists' capacities): the last scene, and
    /// what it keeps of each solid and sketch. The B-reps and sketch graphs it holds are
    /// the model's own (shared, not copied), so they are not counted.
    pub fn heap_bytes(&self) -> usize {
        let kept: usize = self
            .kept
            .iter()
            .map(|k| {
                let from = match &k.from {
                    Source::Object { curves, flags, .. } => {
                        curves.len() * (8 + std::mem::size_of::<sawhorse_kernel::curve::RimCurve>())
                            + flags.len() * 24
                    }
                    Source::Sketch { .. } => 0,
                };
                k.arcs.capacity() * std::mem::size_of::<Arc>() + k.clip.capacity() * 48 + from
            })
            .sum();
        self.scene.as_ref().map_or(0, |s| s.heap_bytes())
            + self.orders.iter().map(Orders::heap_bytes).sum::<usize>()
            + self.kept.capacity() * std::mem::size_of::<Kept>()
            + kept
    }
}

impl Scene {
    /// Everything visible in `model`.
    pub fn build(model: &Model) -> Scene {
        Scene::assemble(model, false, 0).0
    }

    /// Bytes this scene comes to once its trees are made: its lists as long as they are,
    /// and two trees over its triangles and segments ([`Bvh::bytes_for`]). What
    /// [`KEEP_LIMIT`] is weighed against, cheap enough to ask after every part. It counts
    /// list lengths, not the capacities the lists hold, so it is lower than the memory in
    /// use (0.68 to 0.96 of [`Scene::heap_bytes`] in the models measured for lane 108), and
    /// it depends on the target: `usize` fields make a segment larger on a 64-bit native
    /// build than on 32-bit WebAssembly.
    pub fn size_estimate(&self) -> usize {
        Scene::estimate(
            [
                self.tris.len(),
                self.surfaces.len(),
                self.segs.len(),
                self.curves.len(),
            ],
            self.arcs.len(),
        )
    }

    /// [`Scene::size_estimate`] of a scene with these many triangles, surfaces, segments
    /// and curves, and `arcs` arcs.
    /// Never wraps (on 32-bit WebAssembly too): past `usize::MAX` it is `usize::MAX`.
    fn estimate(n: [usize; 4], arcs: usize) -> usize {
        use std::mem::size_of;
        [
            n[0].saturating_mul(size_of::<Tri>()),
            n[1].saturating_mul(size_of::<Surface>()),
            n[2].saturating_mul(size_of::<Seg>()),
            n[3].saturating_mul(size_of::<SceneCurve>()),
            arcs.saturating_mul(size_of::<Arc>()),
            Bvh::bytes_for(n[0]),
            Bvh::bytes_for(n[2]),
        ]
        .into_iter()
        .fold(0usize, usize::saturating_add)
    }

    /// Bytes the scene's lists hold (their capacity), for memory accounting (lane 108).
    pub fn heap_bytes(&self) -> usize {
        use std::mem::size_of;
        self.tris.capacity() * size_of::<Tri>()
            + self.surfaces.capacity() * size_of::<Surface>()
            + self.segs.capacity() * size_of::<Seg>()
            + self.arcs.capacity() * size_of::<Arc>()
            + self.curves.capacity() * size_of::<SceneCurve>()
            + self.guides.capacity() * size_of::<GuideLine>()
            + self.dims.capacity() * size_of::<(u64, DVec3, DVec3)>()
            + self.tri_bvh.heap_bytes()
            + self.seg_bvh.heap_bytes()
    }

    /// The scene of `model`, every visible solid and sketch worked out in place, in order
    /// (the build itself). When `keep`, what each part added is kept for the next scene,
    /// and the trees' axis orders, until the scene passes `limit` bytes
    /// ([`Scene::size_estimate`], asked after every part and before the trees): from there
    /// nothing is kept, and what was is let go at once. Returns the scene, what it keeps,
    /// and how it was made.
    fn assemble(model: &Model, keep: bool, limit: usize) -> (Scene, Vec<Kept>, Made) {
        let mut keep = keep;
        let mut s = Scene::default();
        let mut kept = Vec::new();
        let mut made = 0u64;
        // Active section planes cut (lane 12), unless the style turns the cuts off.
        let cuts = cuts_on(model);
        for (oid, o) in model.objects() {
            if !model.is_visible(oid) {
                continue;
            }
            let clip = planes_over(model, cuts, o.membership().parent);
            let at = s.mark();
            s.add_object(oid, o, &clip);
            if keep {
                kept.push(s.kept_since(at, Source::object(oid, o), clip_bits(&clip)));
                // Weighed with the arcs as found, before `dedup_arcs` merges equal ones: a
                // scene with many equal arcs can stop keeping although its final weight is
                // under the limit (it is then made whole next time; no answer changes).
                if s.size_estimate() >= limit {
                    keep = false;
                    kept = Vec::new();
                }
            }
            made += 1;
        }
        for (sid, sk) in model.sketches() {
            if !model.is_sketch_visible(sid) {
                continue;
            }
            let clip = planes_over(model, cuts, sketch_parent(model, sid));
            let at = s.mark();
            s.add_sketch(sid, sk, &clip);
            if keep {
                let from = Source::Sketch {
                    id: sid,
                    sketch: sk.clone(),
                };
                kept.push(s.kept_since(at, from, clip_bits(&clip)));
                if s.size_estimate() >= limit {
                    keep = false;
                    kept = Vec::new();
                }
            }
            made += 1;
        }
        s.add_the_rest(model, cuts);
        s.dedup_arcs();
        if keep && s.size_estimate() >= limit {
            keep = false;
            kept = Vec::new();
        }
        let orders = s.index(keep);
        let nodes_made = (s.tri_bvh.node_count() + s.seg_bvh.node_count()) as u64;
        let m = Made {
            copied: 0,
            made,
            nodes_kept: 0,
            nodes_made,
            orders,
            keeps: keep,
        };
        (s, kept, m)
    }

    /// Lane 108 (#156): the scene of `model` made from the scene before. Each visible solid
    /// and sketch, in order, is kept (copied from the old scene) when it reads as it did
    /// (the same id, B-rep or sketch data, curves, edge flags and section planes), else
    /// worked out on its own. Then each list is put together in order (the kept pieces'
    /// surface and curve numbers moved to where they now start), and the old list let go
    /// before the next. Guides, dimensions and section caps are worked out again, the arcs
    /// merged, and the trees rebuilt from the old ones ([`Bvh::rebuild`]).
    ///
    /// Lane 108, pass 2: the new scene's size is known before any list is put together
    /// (what is kept, and each part worked out so far). Once it reaches `limit` this stops
    /// and returns `None`, having let go of the old scene and everything it kept, so the
    /// caller makes the scene whole as before lane 108. A scene that comes out over the
    /// limit anyway (its guides, dimensions and caps) keeps nothing for the next one.
    fn assemble_from(model: &Model, prev: Prev, limit: usize) -> Option<(Scene, Vec<Kept>, Made)> {
        let Prev {
            scene: mut old,
            kept,
            orders,
        } = prev;
        let mut held: BTreeMap<(bool, u64), Kept> =
            kept.into_iter().map(|k| (k.from.key(), k)).collect();
        let cuts = cuts_on(model);
        // What can be kept is decided first: when nothing can, the old scene goes at once.
        enum Plan<'m> {
            Keep(Kept),
            Object(u64, &'m Object, Vec<Keep>),
            Sketch(u64, &'m sawhorse_kernel::sketch::Sketch, Vec<Keep>),
        }
        let mut plan = Vec::new();
        for (oid, o) in model.objects() {
            if !model.is_visible(oid) {
                continue;
            }
            let clip = planes_over(model, cuts, o.membership().parent);
            match held.remove(&(false, oid)) {
                Some(k) if k.clip == clip_bits(&clip) && k.from.is_object(oid, o) => {
                    plan.push(Plan::Keep(k));
                }
                _ => plan.push(Plan::Object(oid, o, clip)),
            }
        }
        for (sid, sk) in model.sketches() {
            if !model.is_sketch_visible(sid) {
                continue;
            }
            let clip = planes_over(model, cuts, sketch_parent(model, sid));
            match held.remove(&(true, sid)) {
                Some(k) if k.clip == clip_bits(&clip) && k.from.is_sketch(sid, sk) => {
                    plan.push(Plan::Keep(k));
                }
                _ => plan.push(Plan::Sketch(sid, sk, clip)),
            }
        }
        drop(held);
        if !plan.iter().any(|p| matches!(p, Plan::Keep(_))) {
            old = Scene::default();
        }
        // The new scene's lists so far: everything kept, then each part as it is worked out.
        // Arcs are counted as found, before `dedup_arcs` merges equal ones, so a scene with
        // many equal arcs can stop here although its final weight is under the limit (it is
        // then made whole: no answer changes).
        let mut n = [0usize; 4];
        let mut arcs = 0;
        for p in &plan {
            if let Plan::Keep(k) = p {
                n[0] += k.tris.len();
                n[1] += k.surfaces.len();
                n[2] += k.segs.len();
                n[3] += k.curves.len();
                arcs += k.arcs.len();
            }
        }
        if Scene::estimate(n, arcs) >= limit {
            return None;
        }
        let mut parts: Vec<Part> = Vec::with_capacity(plan.len());
        for p in plan {
            let part = match p {
                Plan::Keep(k) => Part::Kept(k),
                Plan::Object(oid, o, clip) => {
                    let mut t = Scene::default();
                    t.add_object(oid, o, &clip);
                    Part::Made(Box::new(t), Source::object(oid, o), clip_bits(&clip))
                }
                Plan::Sketch(sid, sk, clip) => {
                    let mut t = Scene::default();
                    t.add_sketch(sid, sk, &clip);
                    let from = Source::Sketch {
                        id: sid,
                        sketch: sk.clone(),
                    };
                    Part::Made(Box::new(t), from, clip_bits(&clip))
                }
            };
            if let Part::Made(t, ..) = &part {
                n[0] += t.tris.len();
                n[1] += t.surfaces.len();
                n[2] += t.segs.len();
                n[3] += t.curves.len();
                arcs += t.arcs.len();
                if Scene::estimate(n, arcs) >= limit {
                    return None;
                }
            }
            parts.push(part);
        }
        // Where each part's lists start in the new scene, and in its source.
        let len = |p: &Part| -> [usize; 4] {
            match p {
                Part::Kept(k) => [k.tris.len(), k.surfaces.len(), k.segs.len(), k.curves.len()],
                Part::Made(t, ..) => [t.tris.len(), t.surfaces.len(), t.segs.len(), t.curves.len()],
            }
        };
        let from = |p: &Part| -> [usize; 4] {
            match p {
                Part::Kept(k) => [k.tris.start, k.surfaces.start, k.segs.start, k.curves.start],
                Part::Made(..) => [0; 4],
            }
        };
        let mut at = Vec::with_capacity(parts.len());
        let mut total = [0usize; 4];
        for p in &parts {
            at.push(total);
            let l = len(p);
            for k in 0..4 {
                total[k] += l[k];
            }
        }
        let mut s = Scene::default();
        let mut tri_map = vec![NONE; old.tris.len()];
        let mut seg_map = vec![NONE; old.segs.len()];
        // Triangles (their surface numbers moved), then the old ones go.
        s.tris.reserve_exact(total[0]);
        for (p, at) in parts.iter().zip(&at) {
            let (src, f) = match p {
                Part::Kept(k) => {
                    for (n, o) in k.tris.clone().enumerate() {
                        tri_map[o] = (at[0] + n) as u32;
                    }
                    (&old.tris[k.tris.clone()], from(p))
                }
                Part::Made(t, ..) => (&t.tris[..], [0; 4]),
            };
            s.tris.extend(src.iter().map(|t| Tri {
                p: t.p,
                surface: t.surface - f[1] + at[1],
            }));
        }
        old.tris = Vec::new();
        s.surfaces.reserve_exact(total[1]);
        for p in &parts {
            match p {
                Part::Kept(k) => s
                    .surfaces
                    .extend_from_slice(&old.surfaces[k.surfaces.clone()]),
                Part::Made(t, ..) => s.surfaces.extend_from_slice(&t.surfaces),
            }
        }
        old.surfaces = Vec::new();
        // Segments (their surface and curve numbers moved), then the old ones go.
        s.segs.reserve_exact(total[2]);
        for (p, at) in parts.iter().zip(&at) {
            let (src, f) = match p {
                Part::Kept(k) => {
                    for (n, o) in k.segs.clone().enumerate() {
                        seg_map[o] = (at[2] + n) as u32;
                    }
                    (&old.segs[k.segs.clone()], from(p))
                }
                Part::Made(t, ..) => (&t.segs[..], [0; 4]),
            };
            let (c_from, c_to) = (f[3] as u32, at[3] as u32);
            s.segs.extend(src.iter().map(|g| Seg {
                faces: g.faces.map(|x| x.map(|x| x - f[1] + at[1])),
                curve: if g.curve == NO_CURVE {
                    NO_CURVE
                } else {
                    g.curve - c_from + c_to
                },
                ..*g
            }));
        }
        old.segs = Vec::new();
        s.curves.reserve_exact(total[3]);
        for p in &parts {
            match p {
                Part::Kept(k) => s.curves.extend_from_slice(&old.curves[k.curves.clone()]),
                Part::Made(t, ..) => s.curves.extend_from_slice(&t.curves),
            }
        }
        old.curves = Vec::new();
        // The arcs as found, in order, and what this scene keeps of each part.
        let mut kept = Vec::with_capacity(parts.len());
        let (mut copied, mut made) = (0u64, 0u64);
        for (p, at) in parts.into_iter().zip(at) {
            let l = len(&p);
            let range = |k: usize| at[k]..at[k] + l[k];
            let (from, clip, arcs) = match p {
                Part::Kept(k) => {
                    copied += 1;
                    (k.from, k.clip, k.arcs)
                }
                Part::Made(t, from, clip) => {
                    made += 1;
                    (from, clip, t.arcs)
                }
            };
            s.arcs.extend_from_slice(&arcs);
            kept.push(Kept {
                from,
                clip,
                tris: range(0),
                surfaces: range(1),
                segs: range(2),
                curves: range(3),
                arcs,
            });
        }
        s.add_the_rest(model, cuts);
        s.dedup_arcs();
        let (tri_bvh, seg_bvh) = (
            std::mem::take(&mut old.tri_bvh),
            std::mem::take(&mut old.seg_bvh),
        );
        drop(old);
        let (orders, nodes_kept) = s.index_from(tri_bvh, seg_bvh, orders, &tri_map, &seg_map);
        let nodes_made = (s.tri_bvh.node_count() + s.seg_bvh.node_count()) as u64 - nodes_kept;
        let keeps = s.size_estimate() < limit;
        let m = Made {
            copied,
            made,
            nodes_kept,
            nodes_made,
            orders,
            keeps,
        };
        Some((s, kept, m))
    }

    /// Guides, dimensions, and the caps and outlines of active cuts (lane 12), after every
    /// solid and sketch.
    fn add_the_rest(&mut self, model: &Model, cuts: bool) {
        let s = self;
        for (id, g) in model.guides() {
            s.guides.push(GuideLine {
                id,
                point: g.point,
                dir: g.dir,
            });
        }
        for (id, d) in model.dimensions() {
            s.dims.push((id, d.a + d.offset, d.b + d.offset));
        }
        if cuts {
            for (id, x) in model.sections() {
                if !x.active {
                    continue;
                }
                let Ok(cut) = model.section_cut(id) else {
                    continue;
                };
                let frame = sawhorse_kernel::plane::Plane::new(x.origin, -x.normal)
                    .unwrap_or(sawhorse_kernel::plane::Plane::GROUND);
                for c in &cut.caps {
                    let outer: Vec<DVec3> = c.outer.iter().map(|p| cut.to_world(*p)).collect();
                    let holes: Vec<Vec<DVec3>> = c
                        .holes
                        .iter()
                        .map(|h| h.iter().map(|p| cut.to_world(*p)).collect())
                        .collect();
                    let surface = s.surfaces.len();
                    s.add_surface(
                        SurfaceRef::Cap {
                            object: c.object,
                            section: id,
                        },
                        frame,
                        &outer,
                        &holes,
                    );
                    for ring in std::iter::once(&outer).chain(holes.iter()) {
                        for k in 0..ring.len() {
                            s.segs.push(Seg {
                                a: ring[k],
                                b: ring[(k + 1) % ring.len()],
                                owner: Owner {
                                    kind: OwnerKind::Object,
                                    id: c.object,
                                },
                                drawn: false,
                                faces: [Some(surface), None],
                                flags: 0,
                                curve: NO_CURVE,
                            });
                        }
                    }
                }
            }
        }
    }

    /// Where each list ends now (see [`Scene::kept_since`]).
    fn mark(&self) -> [usize; 5] {
        [
            self.tris.len(),
            self.surfaces.len(),
            self.segs.len(),
            self.curves.len(),
            self.arcs.len(),
        ]
    }

    /// What was added since `at`, kept for the next scene.
    fn kept_since(&self, at: [usize; 5], from: Source, clip: Vec<[u64; 6]>) -> Kept {
        Kept {
            from,
            clip,
            tris: at[0]..self.tris.len(),
            surfaces: at[1]..self.surfaces.len(),
            segs: at[2]..self.segs.len(),
            curves: at[3]..self.curves.len(),
            arcs: self.arcs[at[4]..].to_vec(),
        }
    }

    /// One visible solid's faces, arcs, rims and edges, clipped by `clip`.
    fn add_object(&mut self, oid: u64, o: &Object, clip: &[Keep]) {
        let s = self;
        let b = o.brep();
        let owner = Owner {
            kind: OwnerKind::Object,
            id: oid,
        };
        let mut surface_of = std::collections::BTreeMap::new();
        for (fid, f) in b.faces() {
            surface_of.insert(fid, s.surfaces.len());
            let outer = b.loop_points(f.outer);
            let holes: Vec<Vec<DVec3>> = f.holes.iter().map(|&h| b.loop_points(h)).collect();
            s.add_clipped_surface(
                SurfaceRef::Face {
                    object: oid,
                    face: f.id,
                },
                f.plane,
                &outer,
                &holes,
                clip,
            );
            for ring in std::iter::once(&outer).chain(holes.iter()) {
                s.find_arcs(ring, true, owner);
            }
        }
        // Lane 23: the solid's rims (their centres are inference points).
        let mut rim: std::collections::BTreeMap<u64, u32> = Default::default();
        let on_rim = if o.curves().is_empty() {
            Default::default()
        } else {
            for &cid in o.curves().keys() {
                if let Some(info) = o.curve_info(cid) {
                    rim.insert(cid, s.curves.len() as u32);
                    s.add_curve(owner, cid, &info);
                }
            }
            o.edge_curves()
        };
        for (e, edge) in b.edges() {
            let (a, bb) = b.edge_points(e);
            let Some((a, bb)) = clip_segment(a, bb, clip) else {
                continue;
            };
            let curve = on_rim
                .get(&e)
                .and_then(|c| rim.get(c))
                .copied()
                .unwrap_or(NO_CURVE);
            let side = |h: Option<sawhorse_kernel::ids::HalfEdgeId>| {
                let he = b.half_edge(h?)?;
                let face = b.lp(he.lp)?.face;
                surface_of.get(&face).copied()
            };
            s.segs.push(Seg {
                a,
                b: bb,
                owner,
                drawn: edge.user,
                faces: [side(Some(edge.he)), side(edge.twin)],
                flags: o.flags_of(e),
                curve,
            });
        }
    }

    /// One visible sketch's regions, curves, strokes and the arcs among them, clipped by
    /// `clip`.
    fn add_sketch(&mut self, sid: u64, sk: &sawhorse_kernel::sketch::Sketch, clip: &[Keep]) {
        let s = self;
        let plane = *sk.plane();
        let owner = Owner {
            kind: OwnerKind::Sketch,
            id: sid,
        };
        for (rid, r) in sk.regions() {
            let (o, h) = sk.region_rings(r);
            let outer: Vec<DVec3> = o.iter().map(|&q| plane.to_world(q)).collect();
            let holes: Vec<Vec<DVec3>> = h
                .iter()
                .map(|ring| ring.iter().map(|&q| plane.to_world(q)).collect())
                .collect();
            s.add_clipped_surface(
                SurfaceRef::Region {
                    sketch: sid,
                    region: to_public(rid),
                },
                plane,
                &outer,
                &holes,
                clip,
            );
        }
        // Lane 23: the sketch's curves (their centres are inference points).
        let mut index: std::collections::BTreeMap<u64, u32> = Default::default();
        for (cid, _) in sk.curves() {
            if let Some(info) = sk.curve_info(cid) {
                index.insert(cid, s.curves.len() as u32);
                s.add_curve(owner, cid, &info);
            }
        }
        let on_curve = sk.edge_curves();
        // Arcs among sketch strokes: chains through vertices with exactly two edges.
        let mut adj: std::collections::BTreeMap<_, Vec<_>> = std::collections::BTreeMap::new();
        for (_, [a, b]) in sk.edges() {
            adj.entry(a).or_default().push(b);
            adj.entry(b).or_default().push(a);
            if let (Some(p), Some(q)) = (sk.vertex(a), sk.vertex(b))
                && let Some((p, q)) = clip_segment(plane.to_world(p), plane.to_world(q), clip)
            {
                let curve = on_curve
                    .get(&(a.min(b), a.max(b)))
                    .and_then(|c| index.get(c))
                    .copied()
                    .unwrap_or(NO_CURVE);
                s.segs.push(Seg {
                    a: p,
                    b: q,
                    owner,
                    drawn: true,
                    faces: [None, None],
                    flags: 0,
                    curve,
                });
            }
        }
        let mut seen = std::collections::BTreeSet::new();
        for (&v, ns) in &adj {
            if seen.contains(&v) || ns.len() == 2 {
                continue;
            }
            // Walk every chain starting at a junction or an end.
            for &n0 in ns {
                let mut chain = vec![v, n0];
                let (mut prev, mut cur) = (v, n0);
                while adj.get(&cur).is_some_and(|x| x.len() == 2) && !seen.contains(&cur) {
                    seen.insert(cur);
                    let x = &adj[&cur];
                    let next = if x[0] == prev { x[1] } else { x[0] };
                    chain.push(next);
                    prev = cur;
                    cur = next;
                    if cur == v {
                        break;
                    }
                }
                let pts: Vec<DVec3> = chain
                    .iter()
                    .filter_map(|&k| sk.vertex(k).map(|q| plane.to_world(q)))
                    .collect();
                s.find_arcs(&pts, false, owner);
            }
        }
        // Closed loops of degree-2 vertices (a lone circle).
        for (&v, ns) in &adj {
            if seen.contains(&v) || ns.len() != 2 {
                continue;
            }
            let mut ring = vec![v];
            let (mut prev, mut cur) = (v, ns[0]);
            seen.insert(v);
            while cur != v && adj.get(&cur).is_some_and(|x| x.len() == 2) && seen.insert(cur) {
                ring.push(cur);
                let x = &adj[&cur];
                let next = if x[0] == prev { x[1] } else { x[0] };
                prev = cur;
                cur = next;
            }
            let pts: Vec<DVec3> = ring
                .iter()
                .filter_map(|&k| sk.vertex(k).map(|q| plane.to_world(q)))
                .collect();
            s.find_arcs(&pts, cur == v, owner);
        }
    }

    /// Lane 23: a curve, and its centre as an arc centre when it is round.
    fn add_curve(&mut self, owner: Owner, id: u64, info: &sawhorse_kernel::curve::CurveInfo) {
        let centre = info.centre.map(DVec3::from_array);
        let normal = DVec3::from_array(info.normal);
        self.curves.push(SceneCurve {
            owner,
            id,
            kind: info.kind,
            closed: info.closed,
            centre,
            normal,
            radius: info.radius,
        });
        if let (Some(centre), Some(radius)) = (centre, info.radius) {
            self.arcs.push(Arc {
                centre,
                normal,
                radius,
                owner,
                closed: info.closed,
            });
        }
    }

    /// Lane 23: the curve segment `i` belongs to, if any.
    pub fn curve_of(&self, i: usize) -> Option<&SceneCurve> {
        self.segs
            .get(i)
            .and_then(|s| self.curves.get(s.curve as usize))
    }

    /// Add guide lines (and points, with a zero direction) after building.
    pub fn with_guides(mut self, guides: Vec<GuideLine>) -> Scene {
        self.guides = guides;
        self
    }

    /// A surface with its triangles clipped to the kept side of `clip` (section planes).
    #[allow(clippy::too_many_arguments)]
    fn add_clipped_surface(
        &mut self,
        at: SurfaceRef,
        plane: Plane,
        outer: &[DVec3],
        holes: &[Vec<DVec3>],
        clip: &[Keep],
    ) {
        if clip.is_empty() {
            return self.add_surface(at, plane, outer, holes);
        }
        let first = self.tris.len();
        self.add_surface(at, plane, outer, holes);
        let tris = self.tris.split_off(first);
        for t in tris {
            if t.p.iter().all(|p| kept(*p, clip)) {
                self.tris.push(t);
                continue;
            }
            let poly = clip_polygon(&t.p, clip);
            for k in 1..poly.len().saturating_sub(1) {
                self.tris.push(Tri {
                    p: [poly[0], poly[k], poly[k + 1]],
                    surface: t.surface,
                });
            }
        }
    }

    fn add_surface(&mut self, at: SurfaceRef, plane: Plane, outer: &[DVec3], holes: &[Vec<DVec3>]) {
        let to2 = |ring: &[DVec3]| {
            ring.iter()
                .map(|&p| plane.to_local(p))
                .collect::<Vec<DVec2>>()
        };
        let h2: Vec<Vec<DVec2>> = holes.iter().map(|h| to2(h)).collect();
        // Every face gets a surface (edges refer to them by index), triangles when it
        // tessellates.
        let surface = self.surfaces.len();
        self.surfaces.push(Surface { at, plane });
        let Ok(tris) = triangulate(&to2(outer), &h2) else {
            return;
        };
        let flat: Vec<DVec3> = outer
            .iter()
            .chain(holes.iter().flatten())
            .copied()
            .collect();
        for t in tris {
            self.tris.push(Tri {
                p: t.map(|i| flat[i as usize]),
                surface,
            });
        }
    }

    /// Find runs of at least three equal segments turning by equal small angles in `pts`
    /// (a ring when `closed`), and record their centres.
    fn find_arcs(&mut self, pts: &[DVec3], closed: bool, owner: Owner) {
        let n = pts.len();
        if n < 4 {
            return;
        }
        let m = if closed { n } else { n - 1 }; // segments
        let seg = |i: usize| pts[(i + 1) % n] - pts[i % n];
        // Turning at the vertex between segment i and i + 1.
        let turn = |i: usize| -> Option<(f64, DVec3)> {
            let (u, v) = (seg(i), seg(i + 1));
            let c = u.cross(v);
            let ang = c.length().atan2(u.dot(v));
            (c.length() > 1e-15).then(|| (ang, c.normalize()))
        };
        let same = |i: usize, j: usize| -> bool {
            let (li, lj) = (seg(i).length(), seg(j).length());
            if (li - lj).abs() > ARC_TOL * li.max(lj) {
                return false;
            }
            match (turn(i), turn(j)) {
                (Some((a, na)), Some((b, nb))) => {
                    a <= ARC_MAX_TURN
                        && (a - b).abs() <= ARC_TOL * a.max(b).max(1e-3)
                        && na.dot(nb) > 1.0 - 1e-9
                }
                _ => false,
            }
        };
        let turns = if closed { m } else { m - 1 };
        let mut i = 0;
        while i < turns {
            let mut j = i;
            while j + 1 < turns && same(j, j + 1) {
                j += 1;
            }
            // Turns i..=j are equal: segments i..=j+1 (j - i + 2 of them).
            let segs = j - i + 2;
            if segs >= 3
                && turn(i).is_some_and(|(a, _)| a <= ARC_MAX_TURN)
                && let Some(c) = circumcentre(pts[i % n], pts[(i + 1) % n], pts[(i + 2) % n])
            {
                let normal = turn(i).map(|(_, nn)| nn).unwrap_or(DVec3::Z);
                self.arcs.push(Arc {
                    centre: c,
                    normal,
                    radius: c.distance(pts[i % n]),
                    owner,
                    closed: closed && segs >= m,
                });
            }
            i = j + 1;
        }
    }

    /// Merge arcs with the same centre and radius (within [`ARC_SAME`]) into the first of
    /// them, closed if any was.
    ///
    /// Lane 108 (#156): the same answer as [`Scene::dedup_arcs_reference`] (each arc merged
    /// into the first earlier kept arc it matches, else kept), found through a grid of
    /// [`ARC_CELL`] cells instead of against every arc kept so far: a match lies in the
    /// arc's own cell or a neighbouring one, and the lowest matching index wins, as the
    /// reference's first match does.
    fn dedup_arcs(&mut self) {
        let cell = |c: DVec3| -> [i64; 3] {
            // `as` saturates (and takes NaN to 0): far or odd centres only share cells.
            [
                (c.x / ARC_CELL).floor() as i64,
                (c.y / ARC_CELL).floor() as i64,
                (c.z / ARC_CELL).floor() as i64,
            ]
        };
        let mut grid: std::collections::HashMap<[i64; 3], Vec<usize>> = Default::default();
        let mut out: Vec<Arc> = Vec::new();
        for a in self.arcs.drain(..) {
            let k = cell(a.centre);
            let mut first: Option<usize> = None;
            for dx in -1i64..=1 {
                for dy in -1i64..=1 {
                    for dz in -1i64..=1 {
                        let n = [
                            k[0].saturating_add(dx),
                            k[1].saturating_add(dy),
                            k[2].saturating_add(dz),
                        ];
                        let Some(list) = grid.get(&n) else {
                            continue;
                        };
                        // Each list is in ascending order: its first match is its lowest.
                        if let Some(&i) = list.iter().find(|&&i| same_arc(&out[i], &a))
                            && first.is_none_or(|f| i < f)
                        {
                            first = Some(i);
                        }
                    }
                }
            }
            match first {
                Some(i) => out[i].closed |= a.closed,
                None => {
                    grid.entry(k).or_default().push(out.len());
                    out.push(a);
                }
            }
        }
        self.arcs = out;
    }

    /// The merge before lane 108, against every arc kept so far. Kept so the tests can show
    /// [`Scene::dedup_arcs`] gives the same.
    #[cfg(test)]
    fn dedup_arcs_reference(arcs: Vec<Arc>) -> Vec<Arc> {
        let mut out: Vec<Arc> = Vec::new();
        for a in arcs {
            if let Some(o) = out.iter_mut().find(|o| same_arc(o, &a)) {
                o.closed |= a.closed;
            } else {
                out.push(a);
            }
        }
        out
    }

    /// [`Scene::dedup_arcs`] on `arcs` alone (for the tests).
    #[cfg(test)]
    fn dedup_arcs_of(arcs: Vec<Arc>) -> Vec<Arc> {
        let mut s = Scene {
            arcs,
            ..Scene::default()
        };
        s.dedup_arcs();
        s.arcs
    }

    /// The trees over the triangles and segments, and the bounds; their axis orders kept
    /// when `keep` (for [`Scene::index_from`] next time).
    fn index(&mut self, keep: bool) -> [Orders; 2] {
        let tb: Vec<Aabb> = self.tris.iter().map(|t| Aabb::of(&t.p)).collect();
        let sb: Vec<Aabb> = self.segs.iter().map(|s| Aabb::of(&[s.a, s.b])).collect();
        let orders = if keep {
            let (t, to) = Bvh::build_keeping(tb);
            self.tri_bvh = t;
            let (g, go) = Bvh::build_keeping(sb);
            self.seg_bvh = g;
            [to, go]
        } else {
            self.tri_bvh = Bvh::build_owned(tb);
            self.seg_bvh = Bvh::build_owned(sb);
            Default::default()
        };
        self.set_bounds();
        orders
    }

    /// Lane 108: [`Scene::index`] from the trees of the scene before (each the same tree,
    /// rebuilt copying what it can: [`Bvh::rebuild`]; the old tree let go once the new one
    /// is made), where its triangles and segments are now, and its axis orders. Returns the
    /// new axis orders and the nodes copied.
    fn index_from(
        &mut self,
        tri_bvh: Bvh,
        seg_bvh: Bvh,
        orders: [Orders; 2],
        tri_map: &[u32],
        seg_map: &[u32],
    ) -> ([Orders; 2], u64) {
        let [tri_orders, seg_orders] = orders;
        let tb: Vec<Aabb> = self.tris.iter().map(|t| Aabb::of(&t.p)).collect();
        let (t, to, tc) = Bvh::rebuild(tb, &tri_bvh, &tri_orders, tri_map);
        drop((tri_bvh, tri_orders));
        self.tri_bvh = t;
        let sb: Vec<Aabb> = self.segs.iter().map(|s| Aabb::of(&[s.a, s.b])).collect();
        let (g, go, gc) = Bvh::rebuild(sb, &seg_bvh, &seg_orders, seg_map);
        drop((seg_bvh, seg_orders));
        self.seg_bvh = g;
        self.set_bounds();
        ([to, go], (tc + gc) as u64)
    }

    /// The box around every triangle and segment (`None`: an empty scene).
    fn set_bounds(&mut self) {
        self.bounds = self
            .tri_bvh
            .boxes()
            .iter()
            .chain(self.seg_bvh.boxes().iter())
            .copied()
            .reduce(Aabb::union);
    }
}

/// Two arcs are one: centres and radii within [`ARC_SAME`].
fn same_arc(o: &Arc, a: &Arc) -> bool {
    o.centre.distance(a.centre) <= ARC_SAME && (o.radius - a.radius).abs() <= ARC_SAME
}

/// Centre of the circle through three points (`None` when they are collinear).
pub fn circumcentre(a: DVec3, b: DVec3, c: DVec3) -> Option<DVec3> {
    let (ab, ac) = (b - a, c - a);
    let n = ab.cross(ac);
    let d = 2.0 * n.length_squared();
    if d <= 1e-30 {
        return None;
    }
    Some(a + (ac.length_squared() * n.cross(ab) + ab.length_squared() * ac.cross(n)) / d)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sawhorse_kernel::model::Op;

    #[test]
    fn circumcentre_of_a_right_triangle_is_the_hypotenuse_midpoint() {
        let c = circumcentre(
            DVec3::ZERO,
            DVec3::new(2.0, 0.0, 0.0),
            DVec3::new(0.0, 2.0, 0.0),
        )
        .unwrap();
        assert!((c - DVec3::new(1.0, 1.0, 0.0)).length() < 1e-12);
        assert!(circumcentre(DVec3::ZERO, DVec3::X, DVec3::X * 2.0).is_none());
    }

    #[test]
    fn a_box_scene_has_its_faces_edges_and_no_arcs() {
        let mut m = Model::with_ground_sketch();
        m.apply(&Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        })
        .unwrap();
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 1.0,
        })
        .unwrap();
        let s = Scene::build(&m);
        assert_eq!(s.surfaces.len(), 6);
        assert_eq!(s.tris.len(), 12);
        assert_eq!(s.segs.len(), 12);
        assert!(s.arcs.is_empty(), "a square is not a circle");
    }

    #[test]
    fn circles_in_sketches_and_on_solids_have_centres() {
        let mut m = Model::with_ground_sketch();
        let pts: Vec<[f64; 2]> = (0..24)
            .map(|k| {
                let a = std::f64::consts::TAU * k as f64 / 24.0;
                [2.0 + 0.5 * a.cos(), 1.0 + 0.5 * a.sin()]
            })
            .collect();
        m.apply(&Op::AddPolyline {
            sketch: 1,
            points: pts,
            closed: true,
        })
        .unwrap();
        let s = Scene::build(&m);
        assert_eq!(s.arcs.len(), 1);
        assert!((s.arcs[0].centre - DVec3::new(2.0, 1.0, 0.0)).length() < 1e-9);
        assert!((s.arcs[0].radius - 0.5).abs() < 1e-9);
        assert!(s.arcs[0].closed);
        // Extruded: the cap and base circles both have centres.
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.3,
        })
        .unwrap();
        let s = Scene::build(&m);
        let mut zs: Vec<f64> = s.arcs.iter().map(|a| a.centre.z).collect();
        zs.sort_by(f64::total_cmp);
        assert_eq!(zs.len(), 2);
        assert!(zs[0].abs() < 1e-9 && (zs[1] - 0.3).abs() < 1e-9);
    }

    /// A small fixed-seed generator (splitmix64).
    struct Mix(u64);
    impl Mix {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            z ^ (z >> 31)
        }
        fn unit(&mut self) -> f64 {
            (self.next() >> 11) as f64 / (1u64 << 53) as f64
        }
        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
    }

    /// Lane 108: the grid merge of arcs gives exactly what the merge against every arc
    /// gave: the same arcs, in the same order, closed the same, for centres and radii that
    /// match within, on and just past the tolerance, around cell borders, at every scale,
    /// and odd ones (infinite, NaN).
    #[test]
    fn the_grid_merge_of_arcs_matches_the_reference() {
        let mut r = Mix(156);
        let mut merged = 0;
        for case in 0..400 {
            let n = 1 + r.below(300) as usize;
            let scale = [1e-3, 1.0, 1e3, 1e7, 1e12][case % 5];
            let mut arcs: Vec<Arc> = Vec::new();
            for _ in 0..n {
                let base = if !arcs.is_empty() && r.below(2) == 0 {
                    // Near an earlier one: within, on or just past the tolerance.
                    let o = arcs[r.below(arcs.len() as u64) as usize];
                    let d = [0.0, 0.3e-7, 0.99e-7, 1e-7, 1.01e-7, 2e-7, 1e-6, 1.5e-6]
                        [r.below(8) as usize];
                    let v = DVec3::new(r.unit() - 0.5, r.unit() - 0.5, r.unit() - 0.5);
                    let dir = if v.length() > 1e-3 {
                        v / v.length()
                    } else {
                        DVec3::X
                    };
                    Arc {
                        centre: o.centre + dir * d,
                        radius: o.radius + [0.0, 0.5e-7, 1e-7, 1.2e-7][r.below(4) as usize],
                        closed: r.below(2) == 0,
                        ..o
                    }
                } else {
                    // A cell border, a grid point or anywhere.
                    let c = |r: &mut Mix| match r.below(3) {
                        0 => (r.below(20) as f64 - 10.0) * ARC_CELL,
                        1 => (r.below(20) as f64 - 10.0) * 0.25,
                        _ => (r.unit() - 0.5) * scale,
                    };
                    Arc {
                        centre: DVec3::new(c(&mut r), c(&mut r), c(&mut r)),
                        normal: DVec3::Z,
                        radius: [0.5, 1.0, r.unit()][r.below(3) as usize],
                        owner: Owner {
                            kind: OwnerKind::Object,
                            id: r.below(5),
                        },
                        closed: r.below(2) == 0,
                    }
                };
                arcs.push(base);
            }
            if case % 50 == 0 {
                arcs.push(Arc {
                    centre: DVec3::new(f64::NAN, 0.0, 0.0),
                    ..arcs[0]
                });
                arcs.push(Arc {
                    centre: DVec3::splat(f64::INFINITY),
                    ..arcs[0]
                });
                arcs.push(Arc {
                    centre: DVec3::splat(f64::INFINITY),
                    ..arcs[0]
                });
            }
            let want = Scene::dedup_arcs_reference(arcs.clone());
            let got = Scene::dedup_arcs_of(arcs.clone());
            assert_eq!(format!("{got:?}"), format!("{want:?}"), "case {case}");
            merged += arcs.len() - want.len();
        }
        assert!(merged > 1000, "the cases merge arcs ({merged})");
    }

    /// Lane 108: a scene's trees are the reference build's.
    #[test]
    fn a_scenes_trees_are_the_reference_trees() {
        let mut m = Model::with_ground_sketch();
        for k in 0..30 {
            let x = (k % 6) as f64 * 0.7;
            let y = (k / 6) as f64 * 0.7;
            let out = m
                .apply(&Op::AddPolyline {
                    sketch: 1,
                    points: (0..(5 + k % 9))
                        .map(|i| {
                            let a = std::f64::consts::TAU * i as f64 / (5 + k % 9) as f64;
                            [x + 0.25 * a.cos(), y + 0.25 * a.sin()]
                        })
                        .collect(),
                    closed: true,
                })
                .unwrap();
            let region = serde_json::to_value(out).unwrap()["regions"][0]
                .as_u64()
                .unwrap();
            if k % 3 != 0 {
                m.apply(&Op::Extrude {
                    sketch: 1,
                    region,
                    distance: 0.1 + 0.01 * k as f64,
                })
                .unwrap();
            }
        }
        let s = Scene::build(&m);
        assert!(s.tris.len() > 300, "{}", s.tris.len());
        let tb: Vec<Aabb> = s.tris.iter().map(|t| Aabb::of(&t.p)).collect();
        let sb: Vec<Aabb> = s.segs.iter().map(|g| Aabb::of(&[g.a, g.b])).collect();
        assert_eq!(s.tri_bvh, Bvh::build_reference(&tb));
        assert_eq!(s.seg_bvh, Bvh::build_reference(&sb));
    }

    /// Lane 108: the cache copies what did not change and gives the fresh scene; asked
    /// again without a change it makes nothing.
    #[test]
    fn the_cache_copies_what_did_not_change() {
        let mut m = Model::with_ground_sketch();
        m.apply(&Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        })
        .unwrap();
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 1.0,
        })
        .unwrap();
        m.apply(&Op::Array {
            objects: vec![1],
            xform: sawhorse_kernel::transform::Xform::translation(DVec3::new(2.0, 0.0, 0.0)),
            count: 9,
            nodes: vec![],
        })
        .unwrap();
        let mut c = SceneCache::default();
        let s = c.scene(&m);
        assert_eq!(*s, Scene::build(&m));
        let st = c.stats();
        assert_eq!((st.builds, st.kept, st.made, st.nodes_kept), (1, 0, 11, 0));
        let again = c.scene(&m);
        assert!(Rc::ptr_eq(&s, &again), "no change: the same scene");
        let ids = m.object_ids();
        let face = m
            .object(ids[4])
            .unwrap()
            .brep()
            .faces()
            .last()
            .unwrap()
            .1
            .id;
        m.apply(&Op::PushPull {
            object: ids[4],
            face,
            distance: 0.5,
        })
        .unwrap();
        c.changed();
        let s = c.scene(&m);
        assert_eq!(*s, Scene::build(&m));
        assert_eq!(c.stats().made, 12, "the pushed box alone");
        assert_eq!(c.stats().kept, 10, "nine boxes and the ground sketch");
        let st = c.stats();
        assert!(st.nodes_kept > 0, "parts of the trees copied: {st:?}");
        assert_eq!(c.held(), 11);
    }

    /// Boxes in a row: `n` of them, 2 m apart, on a ground sketch.
    fn row(n: u32) -> Model {
        let mut m = Model::with_ground_sketch();
        m.apply(&Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        })
        .unwrap();
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 1.0,
        })
        .unwrap();
        if n > 1 {
            m.apply(&Op::Array {
                objects: vec![1],
                xform: sawhorse_kernel::transform::Xform::translation(DVec3::new(2.0, 0.0, 0.0)),
                count: n - 1,
                nodes: vec![],
            })
            .unwrap();
        }
        m
    }

    /// Move solid `id` 1 cm along x.
    fn nudge(m: &mut Model, id: u64) {
        m.apply(&Op::Transform {
            objects: vec![id],
            xform: sawhorse_kernel::transform::Xform::translation(DVec3::new(0.01, 0.0, 0.0)),
            nodes: vec![],
        })
        .unwrap();
    }

    /// Lane 108, pass 2: a scene over the limit keeps nothing, from its first scene on
    /// (the cache then holds the scene alone), and is let go at the next change, before
    /// the next scene is made; every scene is the fresh one.
    #[test]
    fn over_the_limit_nothing_is_kept_and_the_scene_goes_at_the_edit() {
        let mut m = row(20);
        let mut c = SceneCache::with_limit(0);
        let s = c.scene(&m);
        assert_eq!(*s, Scene::build(&m));
        assert_eq!(c.held(), 0, "no part kept");
        assert_eq!(
            c.heap_bytes(),
            s.heap_bytes(),
            "the scene alone: no axis orders"
        );
        drop(s);
        let st = c.stats();
        assert_eq!((st.builds, st.whole_over_limit, st.kept_nothing), (1, 0, 1));
        let id = m.object_ids()[3];
        nudge(&mut m, id);
        c.changed();
        assert_eq!(c.heap_bytes(), 0, "let go at the edit");
        let s = c.scene(&m);
        assert_eq!(*s, Scene::build(&m));
        let st = c.stats();
        assert_eq!(
            (st.builds, st.whole_over_limit, st.kept_nothing, st.kept),
            (2, 1, 2, 0)
        );
    }

    /// Lane 108, pass 2: a model that crosses the limit both ways. Under it parts are
    /// copied; the first scene over it (by one edit, from the keeping path) stops partway
    /// and is made whole, keeping nothing; the next is whole too; once under again the
    /// scene is whole once more but keeps, and the edit after it copies again.
    #[test]
    fn crossing_the_limit_both_ways() {
        let small = Scene::build(&row(10)).size_estimate();
        let large = Scene::build(&row(40)).size_estimate();
        let limit = (small + large) / 2;
        let mut m = row(10);
        let mut c = SceneCache::with_limit(limit);
        let check = |c: &mut SceneCache, m: &Model| assert_eq!(*c.scene(m), Scene::build(m));
        check(&mut c, &m);
        let id = m.object_ids()[2];
        nudge(&mut m, id);
        c.changed();
        check(&mut c, &m);
        let st = c.stats();
        assert_eq!(
            (st.kept, st.made, st.whole_over_limit),
            (10, 12, 0),
            "{st:?}"
        );
        // Over: 30 more boxes in one op.
        let ids = m.object_ids();
        m.apply(&Op::Array {
            objects: ids,
            xform: sawhorse_kernel::transform::Xform::translation(DVec3::new(0.0, 2.0, 0.0)),
            count: 3,
            nodes: vec![],
        })
        .unwrap();
        c.changed();
        check(&mut c, &m);
        let st = c.stats();
        assert_eq!((st.whole_over_limit, st.kept_nothing), (1, 1), "{st:?}");
        assert_eq!(c.held(), 0);
        let id = m.object_ids()[5];
        nudge(&mut m, id);
        c.changed();
        assert_eq!(c.heap_bytes(), 0);
        check(&mut c, &m);
        let st = c.stats();
        assert_eq!((st.whole_over_limit, st.kept_nothing), (2, 2), "{st:?}");
        // Under again: delete the copies.
        for id in m.object_ids().into_iter().skip(10) {
            m.apply(&Op::DeleteObject { object: id }).unwrap();
        }
        c.changed();
        check(&mut c, &m);
        let st = c.stats();
        assert_eq!((st.whole_over_limit, st.kept_nothing), (3, 2), "{st:?}");
        assert_eq!(c.held(), 11, "keeping again");
        let before = st.kept;
        let id = m.object_ids()[1];
        nudge(&mut m, id);
        c.changed();
        check(&mut c, &m);
        assert_eq!(c.stats().kept - before, 10, "and copying again");
        assert_eq!(c.stats().whole_over_limit, 3);
    }

    /// Lane 108, pass 2: a first scene that reaches the limit partway lets go at once of
    /// what it gathered for the next one (each part's place and its B-rep handle), and
    /// keeps no axis orders; one under the limit keeps a place for every part.
    #[test]
    fn a_first_scene_over_the_limit_lets_go_of_what_it_gathered() {
        let m = row(30);
        let whole = Scene::build(&m).size_estimate();
        let (s, kept, made) = Scene::assemble(&m, true, whole / 3);
        assert_eq!(s, Scene::build(&m));
        assert!(kept.is_empty(), "{} parts still held", kept.len());
        assert!(!made.keeps);
        assert_eq!(made.orders.iter().map(Orders::heap_bytes).sum::<usize>(), 0);
        let (_, kept, made) = Scene::assemble(&m, true, whole + 1);
        assert_eq!(kept.len(), 31, "30 boxes and the ground sketch");
        assert!(made.keeps);
        assert!(made.orders.iter().map(Orders::heap_bytes).sum::<usize>() > 0);
    }

    /// Lane 108, pass 3: counts near `usize::MAX` weigh `usize::MAX` (no wrap to a small
    /// weight that would keep), which is at or over every limit.
    #[test]
    fn a_huge_scene_weighs_the_most_and_is_over_every_limit() {
        let m = usize::MAX;
        for n in [
            [m, 0, 0, 0],
            [0, m, 0, 0],
            [0, 0, m, 0],
            [0, 0, 0, m],
            [m / 3; 4],
        ] {
            assert_eq!(Scene::estimate(n, 0), usize::MAX, "{n:?}");
        }
        assert_eq!(Scene::estimate([0; 4], m), usize::MAX);
        assert_eq!(Scene::estimate([m / 2, 1, m / 2, 1], m / 2), usize::MAX);
        for limit in [0, 1, KEEP_LIMIT, usize::MAX - 1, usize::MAX] {
            assert!(Scene::estimate([m; 4], m) >= limit);
        }
    }

    /// `n` 24-sided prisms in a row, 1 m apart, each drawn as a polygon and pulled up 0.5 m
    /// (two arcs each, at the caps), on a ground sketch.
    fn prisms(n: u32) -> Model {
        let mut m = Model::with_ground_sketch();
        let pts: Vec<[f64; 2]> = (0..24)
            .map(|k| {
                let a = std::f64::consts::TAU * k as f64 / 24.0;
                [0.5 + 0.3 * a.cos(), 0.5 + 0.3 * a.sin()]
            })
            .collect();
        m.apply(&Op::AddPolyline {
            sketch: 1,
            points: pts,
            closed: true,
        })
        .unwrap();
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.5,
        })
        .unwrap();
        if n > 1 {
            m.apply(&Op::Array {
                objects: m.object_ids(),
                xform: sawhorse_kernel::transform::Xform::translation(DVec3::new(1.0, 0.0, 0.0)),
                count: n - 1,
                nodes: vec![],
            })
            .unwrap();
        }
        m
    }

    /// Ten section planes across a row of boxes: their caps are added after every part.
    fn with_caps(m: &mut Model) {
        for k in 0..10 {
            m.apply(&Op::AddSection {
                origin: [0.5, 0.2 + k as f64 * 0.07, 0.5],
                normal: [0.0, 1.0, 0.0],
                name: None,
                active: true,
                hidden: false,
            })
            .unwrap();
        }
    }

    /// Lane 108, pass 4: what is added after the parts (here section caps) counts. A
    /// scene made from the one before whose parts are under the limit but whose caps take
    /// it to the limit keeps nothing (it is finished, then let go: not stopped partway);
    /// one byte more of limit and it keeps. The same for a first scene.
    #[test]
    fn caps_added_after_the_parts_count_against_the_limit() {
        let mut m = row(20);
        let parts_only = Scene::build(&m).size_estimate();
        with_caps(&mut m);
        let full = Scene::build(&m).size_estimate();
        assert!(
            full > parts_only,
            "the caps add weight: {parts_only} -> {full}"
        );
        for (limit, keeps) in [(full, false), (full + 1, true)] {
            let mut m = row(20);
            let mut c = SceneCache::with_limit(usize::MAX);
            let _ = c.scene(&m);
            with_caps(&mut m);
            c.set_limit(limit);
            c.changed();
            let before = c.stats();
            assert_eq!(*c.scene(&m), Scene::build(&m));
            let st = c.stats();
            assert_eq!(c.held() > 0, keeps, "limit {limit}, weight {full}");
            assert_eq!(st.kept_nothing - before.kept_nothing, u64::from(!keeps));
            assert_eq!(
                st.whole_over_limit, before.whole_over_limit,
                "not stopped partway"
            );
            // A first scene of the same model.
            let mut first = SceneCache::with_limit(limit);
            assert_eq!(*first.scene(&m), Scene::build(&m));
            assert_eq!(first.held() > 0, keeps, "first scene, limit {limit}");
        }
    }

    /// Lane 108, pass 4: while a scene is made from the one before, the parts worked out
    /// count with everything they add, their arcs included. The moved prism is the last
    /// part worked out, and with the limit at the scene's weight exactly, the scene stops
    /// there and is made whole; one byte more and it keeps.
    #[test]
    fn a_part_worked_out_counts_with_its_arcs() {
        let mut m = prisms(8);
        let mut c = SceneCache::with_limit(usize::MAX);
        let _ = c.scene(&m);
        let id = *m.object_ids().last().unwrap();
        nudge(&mut m, id);
        let fresh = Scene::build(&m);
        assert!(
            fresh.arcs.len() >= 16,
            "two arcs a prism: {}",
            fresh.arcs.len()
        );
        let w = fresh.size_estimate();
        for (limit, keeps) in [(w, false), (w + 1, true)] {
            let mut c2 = c.clone();
            c2.set_limit(limit);
            c2.changed();
            let before = c2.stats();
            assert_eq!(*c2.scene(&m), fresh);
            let st = c2.stats();
            assert_eq!(c2.held() > 0, keeps, "limit {limit}, weight {w}");
            assert_eq!(
                st.whole_over_limit - before.whole_over_limit,
                u64::from(!keeps),
                "stopped at the last part worked out"
            );
        }
    }

    /// Lane 108, pass 4: when what is kept alone reaches the limit (here the limit is
    /// lowered to exactly that weight and the edit adds only a guide, so no part is worked
    /// out), the scene stops before anything is copied and is made whole.
    #[test]
    fn what_is_kept_alone_can_reach_the_limit() {
        let mut m = row(12);
        let mut c = SceneCache::with_limit(usize::MAX);
        let kept_weight = c.scene(&m).size_estimate();
        m.apply(&Op::AddGuide {
            point: [0.0, 0.0, 0.0],
            dir: Some([0.0, 0.0, 1.0]),
        })
        .unwrap();
        for (limit, whole) in [(kept_weight, true), (kept_weight + 1, false)] {
            let mut c2 = c.clone();
            c2.set_limit(limit);
            c2.changed();
            let before = c2.stats();
            assert_eq!(*c2.scene(&m), Scene::build(&m));
            let st = c2.stats();
            assert_eq!(
                st.whole_over_limit - before.whole_over_limit,
                u64::from(whole),
                "limit {limit}, kept {kept_weight}"
            );
            assert_eq!(st.made - before.made, if whole { 13 } else { 0 });
        }
    }

    /// Lane 108, pass 4: a first scene is weighed after every part with its arcs as found,
    /// before equal ones are merged. Two prisms in the same place have equal arcs; with the
    /// limit at the weight counted before the merge, the first scene stops keeping although
    /// the merged scene weighs less (the cost: it is made whole next time).
    #[test]
    fn a_first_scene_counts_arcs_before_they_are_merged() {
        let mut m = prisms(3);
        m.apply(&Op::Copy {
            objects: m.object_ids(),
            xform: sawhorse_kernel::transform::Xform::translation(DVec3::ZERO),
            nodes: vec![],
        })
        .unwrap();
        let (s, kept, _) = Scene::assemble(&m, true, usize::MAX);
        let found: usize = kept.iter().map(|k| k.arcs.len()).sum();
        assert!(
            found > s.arcs.len(),
            "equal arcs merged: {found} -> {}",
            s.arcs.len()
        );
        let n = [s.tris.len(), s.surfaces.len(), s.segs.len(), s.curves.len()];
        let gathered = Scene::estimate(n, found);
        assert!(gathered > s.size_estimate());
        let (_, kept, made) = Scene::assemble(&m, true, gathered);
        assert!(
            !made.keeps && kept.is_empty(),
            "at the gathered weight: kept nothing"
        );
        let (_, kept, made) = Scene::assemble(&m, true, gathered + 1);
        assert!(made.keeps && !kept.is_empty(), "one byte more: kept");
    }

    /// The weight of a first scene as gathered (before equal arcs are merged), and the
    /// same before its sketches: its lists, and the arcs as each part found them.
    fn gathered(m: &Model) -> (usize, usize) {
        let (s, kept, _) = Scene::assemble(m, true, usize::MAX);
        let found: usize = kept.iter().map(|k| k.arcs.len()).sum();
        let n = [s.tris.len(), s.surfaces.len(), s.segs.len(), s.curves.len()];
        let all = Scene::estimate(n, found);
        let sketches: Vec<&Kept> = kept
            .iter()
            .filter(|k| matches!(k.from, Source::Sketch { .. }))
            .collect();
        let less = |f: fn(&Kept) -> usize| sketches.iter().map(|k| f(k)).sum::<usize>();
        let objects = Scene::estimate(
            [
                n[0] - less(|k| k.tris.len()),
                n[1] - less(|k| k.surfaces.len()),
                n[2] - less(|k| k.segs.len()),
                n[3] - less(|k| k.curves.len()),
            ],
            found - less(|k| k.arcs.len()),
        );
        (all, objects)
    }

    /// A first scene at limit `limit`: whether it keeps.
    fn first_keeps(m: &Model, limit: usize) -> bool {
        let (s, kept, made) = Scene::assemble(m, true, limit);
        assert_eq!(s, Scene::build(m));
        assert_eq!(made.keeps, !kept.is_empty());
        made.keeps
    }

    /// Lane 108, pass 6: with no sketch at all (24-sided prisms imported, each twice in the
    /// same place, so their arcs are equal and merge), the check after each solid alone
    /// decides: at the weight as gathered the first scene keeps nothing, although the
    /// merged scene weighs less; one byte more and it keeps.
    #[test]
    fn a_first_scene_without_sketches_stops_at_its_last_solid() {
        let mut m = Model::new();
        let n = 24;
        let mut positions = Vec::new();
        for z in [0.0, 0.4] {
            for k in 0..n {
                let a = std::f64::consts::TAU * k as f64 / n as f64;
                positions.push([0.3 * a.cos(), 0.3 * a.sin(), z]);
            }
        }
        let mut faces: Vec<Vec<Vec<u32>>> = vec![
            vec![(0..n as u32).rev().collect()],
            vec![(0..n as u32).map(|k| n as u32 + k).collect()],
        ];
        for k in 0..n as u32 {
            let j = (k + 1) % n as u32;
            faces.push(vec![vec![k, j, n as u32 + j, n as u32 + k]]);
        }
        let items: Vec<serde_json::Value> = (0..6)
            .map(|k| {
                let dx = (k % 3) as f64 * 1.0;
                let pts: Vec<[f64; 3]> =
                    positions.iter().map(|p| [p[0] + dx, p[1], p[2]]).collect();
                serde_json::json!({"name": "p", "positions": pts, "faces": faces})
            })
            .collect();
        let op: Op = serde_json::from_value(serde_json::json!({"op": "import", "items": items}))
            .expect("an import op");
        m.apply(&op).expect("the prisms come in");
        assert_eq!(m.object_ids().len(), 6);
        assert!(
            m.sketches().is_empty(),
            "no sketch to weigh after the solids"
        );
        let s = Scene::build(&m);
        let (all, objects) = gathered(&m);
        assert_eq!(all, objects);
        assert!(
            all > s.size_estimate(),
            "equal arcs merged: {all} -> {}",
            s.size_estimate()
        );
        assert!(
            !first_keeps(&m, all),
            "at the weight as gathered: nothing kept"
        );
        assert!(first_keeps(&m, all + 1), "one byte more: kept");
    }

    /// Lane 108, pass 6: a sketch with strokes drawn after the solids adds weight after the
    /// last solid, so the check after each sketch alone decides: the weight before the
    /// sketch is under the limit, the weight with it (as gathered, before equal arcs merge)
    /// is the limit, and the first scene keeps nothing; one byte more and it keeps.
    #[test]
    fn a_first_scene_stops_at_a_sketch_drawn_after_its_solids() {
        let mut m = prisms(3);
        m.apply(&Op::Copy {
            objects: m.object_ids(),
            xform: sawhorse_kernel::transform::Xform::translation(DVec3::ZERO),
            nodes: vec![],
        })
        .unwrap();
        m.apply(&Op::AddPolyline {
            sketch: 1,
            points: vec![[-2.0, -2.0], [-1.0, -2.0], [-1.0, -1.0], [-2.5, -0.5]],
            closed: false,
        })
        .unwrap();
        let s = Scene::build(&m);
        let (all, objects) = gathered(&m);
        assert!(objects < all, "the sketch adds weight: {objects} -> {all}");
        assert!(all > s.size_estimate(), "equal arcs merged");
        assert!(
            !first_keeps(&m, all),
            "at the weight with the sketch: nothing kept"
        );
        assert!(first_keeps(&m, all + 1), "one byte more: kept");
    }

    /// Lane 108, pass 6: what is kept counts with its curves. Circles drawn as curves and
    /// pulled up have rims (curves on the solids); one is moved, the rest are kept, and with
    /// the limit at the scene's weight as gathered the scene stops at the part worked out
    /// and is made whole; one byte more and it keeps.
    #[test]
    fn what_is_kept_counts_with_its_curves() {
        let mut m = Model::with_ground_sketch();
        for k in 0..5 {
            let c = [k as f64 * 1.0, 0.0, 0.0];
            let pts: Vec<[f64; 3]> = (0..24)
                .map(|i| {
                    let a = std::f64::consts::TAU * i as f64 / 24.0;
                    [c[0] + 0.3 * a.cos(), c[1] + 0.3 * a.sin(), 0.0]
                })
                .collect();
            let op: Op = serde_json::from_value(serde_json::json!({
                "op": "draw",
                "target": {"on": "sketch", "sketch": 1},
                "points": pts,
                "closed": true,
                "curve": {"kind": "circle", "centre": c},
            }))
            .expect("a draw op");
            let out = serde_json::to_value(m.apply(&op).unwrap()).unwrap();
            let region = out["regions"][0].as_u64().expect("a region");
            m.apply(&Op::Extrude {
                sketch: 1,
                region,
                distance: 0.5,
            })
            .unwrap();
        }
        let mut c = SceneCache::with_limit(usize::MAX);
        let _ = c.scene(&m);
        let held_curves: usize = c.kept.iter().map(|k| k.curves.len()).sum();
        assert!(
            held_curves >= 8,
            "the kept parts have rims: {held_curves} curves"
        );
        let id = *m.object_ids().last().unwrap();
        nudge(&mut m, id);
        let fresh = Scene::build(&m);
        // Weighed as gathered: a rim's centre and its cap's ring give equal arcs, merged
        // only at the end.
        let (w, _) = gathered(&m);
        for (limit, keeps) in [(w, false), (w + 1, true)] {
            let mut c2 = c.clone();
            c2.set_limit(limit);
            c2.changed();
            let before = c2.stats();
            assert_eq!(*c2.scene(&m), fresh);
            let st = c2.stats();
            assert_eq!(c2.held() > 0, keeps, "limit {limit}, weight {w}");
            assert_eq!(
                st.whole_over_limit - before.whole_over_limit,
                u64::from(!keeps),
                "stopped at the part worked out"
            );
        }
    }

    /// The weight worked out by hand: each list's length times its element's size, and a
    /// tree over the triangles and one over the segments.
    fn hand_weight(n: [usize; 4], arcs: usize) -> usize {
        use core::mem::size_of;
        n[0] * size_of::<Tri>()
            + n[1] * size_of::<Surface>()
            + n[2] * size_of::<Seg>()
            + n[3] * size_of::<SceneCurve>()
            + arcs * size_of::<Arc>()
            + Bvh::bytes_for(n[0])
            + Bvh::bytes_for(n[2])
    }

    /// Lane 108 follow-up: the weight is the hand sum, term by term. Each of the five lists
    /// alone, every pair of them, and all together, at small counts that differ from one
    /// list to the next (so no term can stand in for another, nor one tree's count for the
    /// other's), and a small built scene with every list in use, from its own lengths.
    #[test]
    fn the_weight_is_the_hand_sum() {
        let counts = [1usize, 2, 3, 5, 7, 12, 100];
        for list in 0..5 {
            for &k in &counts {
                let mut n = [0usize; 4];
                let mut arcs = 0;
                if list < 4 {
                    n[list] = k;
                } else {
                    arcs = k;
                }
                assert_eq!(
                    Scene::estimate(n, arcs),
                    hand_weight(n, arcs),
                    "{n:?}, {arcs}"
                );
            }
        }
        let distinct = [3usize, 5, 7, 11, 13];
        for a in 0..5 {
            for b in a + 1..5 {
                let pick = |k: usize| if k == a || k == b { distinct[k] } else { 0 };
                let (n, arcs) = ([pick(0), pick(1), pick(2), pick(3)], pick(4));
                assert_eq!(
                    Scene::estimate(n, arcs),
                    hand_weight(n, arcs),
                    "{n:?}, {arcs}"
                );
            }
        }
        for (n, arcs) in [([3, 5, 7, 11], 13), ([40, 9, 25, 2], 6), ([1, 1, 2, 1], 1)] {
            assert_eq!(
                Scene::estimate(n, arcs),
                hand_weight(n, arcs),
                "{n:?}, {arcs}"
            );
        }
        // A built scene with triangles, surfaces, segments, curves and arcs.
        let mut m = row(2);
        let pts: Vec<[f64; 3]> = (0..24)
            .map(|i| {
                let a = std::f64::consts::TAU * i as f64 / 24.0;
                [5.0 + 0.3 * a.cos(), 0.3 * a.sin(), 0.0]
            })
            .collect();
        let op: Op = serde_json::from_value(serde_json::json!({
            "op": "draw",
            "target": {"on": "sketch", "sketch": 1},
            "points": pts,
            "closed": true,
            "curve": {"kind": "circle", "centre": [5.0, 0.0, 0.0]},
        }))
        .expect("a draw op");
        m.apply(&op).unwrap();
        let s = Scene::build(&m);
        let n = [s.tris.len(), s.surfaces.len(), s.segs.len(), s.curves.len()];
        assert!(
            n.iter().all(|&k| k > 0) && !s.arcs.is_empty(),
            "{n:?}, {}",
            s.arcs.len()
        );
        assert_ne!(n[0], n[2], "the two trees are over different counts");
        assert_eq!(s.size_estimate(), hand_weight(n, s.arcs.len()));
    }
}
