//! Half-edge boundary representation with hole loops.
//!
//! - A [`Face`] is one outer [`Loop`] plus any number of hole loops, and a stored [`Plane`].
//!   The outer loop runs counter-clockwise seen from the face normal; holes run clockwise.
//! - Every [`HalfEdge`] belongs to exactly one loop, has `next`/`prev` within it, and an
//!   optional `twin` (the opposite direction on the neighbouring face).
//! - An [`Edge`] owns one half-edge (open boundary) or two twinned ones.
//! - A shell is watertight when every half-edge has a twin.
//!
//! Collections are slotmaps; iteration order is insertion order, so everything derived
//! from a B-rep (hashes, meshes, exports) is deterministic.
//!
//! Lane 16: a [`Brep`] is a shared handle to its data ([`BrepData`], copy on write). Copying
//! a model (every edit works on a copy; the undo ring keeps copies) no longer copies every
//! solid's B-rep: unchanged solids share theirs. The expensive checks of a B-rep (topology,
//! the global self-intersection test, the enclosed volume) are worked out once per B-rep
//! and kept with it ([`Brep::checks`]); any mutable access drops them, so a changed B-rep
//! is always checked again.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, OnceLock};

use glam::DVec3;
use slotmap::{Key, SlotMap};

use crate::error::BuildError;
use crate::ids::{EdgeId, FaceId, HalfEdgeId, LoopId, VertexId};
use crate::plane::Plane;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Vertex {
    pub pos: DVec3,
    /// Some half-edge leaving this vertex (null for an isolated vertex, which the
    /// validator rejects).
    pub out: HalfEdgeId,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HalfEdge {
    pub origin: VertexId,
    pub twin: Option<HalfEdgeId>,
    pub next: HalfEdgeId,
    pub prev: HalfEdgeId,
    pub lp: LoopId,
    pub edge: EdgeId,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Edge {
    pub he: HalfEdgeId,
    pub twin: Option<HalfEdgeId>,
    /// Drawn by the user (split_face / imprint), as opposed to made by the kernel (extrude
    /// side walls, push/pull rails). Coplanar merge never dissolves a user edge, so an
    /// imprint survives being pushed in and pulled back flush.
    pub user: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Loop {
    pub first: HalfEdgeId,
    pub face: FaceId,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Face {
    pub outer: LoopId,
    pub holes: Vec<LoopId>,
    pub plane: Plane,
    /// Persistent face id, unique within its object and never reused (see
    /// [`crate::object::Object`]). 0 only on a bare B-rep that no object owns yet.
    pub id: u64,
}

impl Face {
    /// Outer loop first, then holes.
    pub fn loops(&self) -> impl Iterator<Item = LoopId> + '_ {
        std::iter::once(self.outer).chain(self.holes.iter().copied())
    }
}

/// Input to [`Brep::from_polygons`]: vertex indices into a point list.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct PolyFace {
    pub outer: Vec<usize>,
    pub holes: Vec<Vec<usize>>,
    /// The face's stored plane; `None` fits one from the outer loop (Newell). Edits keep
    /// the original plane of a face they reshape, so its frame never drifts.
    pub plane: Option<Plane>,
    /// Persistent face id carried through edits; `None` for a face an edit just made (the
    /// owning object gives it a fresh id, see [`crate::object::assign_face_ids`]).
    pub id: Option<u64>,
}

impl PolyFace {
    pub fn new(outer: Vec<usize>, holes: Vec<Vec<usize>>) -> PolyFace {
        PolyFace {
            outer,
            holes,
            plane: None,
            id: None,
        }
    }

    /// Outer ring first, then holes.
    pub fn rings(&self) -> impl Iterator<Item = &Vec<usize>> {
        std::iter::once(&self.outer).chain(self.holes.iter())
    }
}

/// A B-rep as plain data: points, indexed faces with holes and planes, and the user-drawn
/// edges (as sorted index pairs). Every topology edit in the kernel is
/// `to_polys` -> edit the data -> `Brep::build` -> validate, which keeps the half-edge
/// surgery in one audited place (`build`).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Polys {
    pub points: Vec<DVec3>,
    pub faces: Vec<PolyFace>,
    pub user_edges: BTreeSet<(usize, usize)>,
}

impl Polys {
    /// Undirected edge key.
    pub fn key(a: usize, b: usize) -> (usize, usize) {
        (a.min(b), a.max(b))
    }

    pub fn is_user(&self, a: usize, b: usize) -> bool {
        self.user_edges.contains(&Self::key(a, b))
    }

    /// Plane of face `i` (stored, or fitted from its outer loop).
    pub fn plane(&self, i: usize) -> Option<Plane> {
        let f = &self.faces[i];
        f.plane.or_else(|| {
            let pts: Vec<DVec3> = f.outer.iter().map(|&k| self.points[k]).collect();
            Plane::fit(&pts).ok()
        })
    }

    /// Directed edge (a, b) -> (face index, ring index).
    pub fn directed_edges(&self) -> BTreeMap<(usize, usize), (usize, usize)> {
        let mut m = BTreeMap::new();
        for (fi, f) in self.faces.iter().enumerate() {
            for (ri, r) in f.rings().enumerate() {
                for k in 0..r.len() {
                    m.insert((r[k], r[(k + 1) % r.len()]), (fi, ri));
                }
            }
        }
        m
    }

    /// Drop points no face uses and renumber (keeps order). Returns old -> new index.
    pub fn compact(&mut self) -> Vec<Option<usize>> {
        let mut used = vec![false; self.points.len()];
        for f in &self.faces {
            for r in f.rings() {
                for &i in r {
                    used[i] = true;
                }
            }
        }
        let mut map = vec![None; self.points.len()];
        let mut pts = Vec::new();
        for (i, p) in self.points.iter().enumerate() {
            if used[i] {
                map[i] = Some(pts.len());
                pts.push(*p);
            }
        }
        for f in &mut self.faces {
            for r in std::iter::once(&mut f.outer).chain(f.holes.iter_mut()) {
                for i in r.iter_mut() {
                    *i = map[*i].expect("used point");
                }
            }
        }
        self.user_edges = self
            .user_edges
            .iter()
            .filter_map(|&(a, b)| Some(Self::key(map[a]?, map[b]?)))
            .collect();
        self.points = pts;
        map
    }
}

/// What the validator found for one B-rep, kept with it until it changes.
#[derive(Debug, Clone)]
pub struct BrepChecks {
    pub topology: Result<crate::validate::TopologyReport, crate::validate::TopologyError>,
    pub hit: Option<crate::intersect::SelfHit>,
    pub volume: Result<f64, String>,
}

#[derive(Debug, Clone, Default)]
pub struct BrepData {
    pub(crate) vertices: SlotMap<VertexId, Vertex>,
    pub(crate) half_edges: SlotMap<HalfEdgeId, HalfEdge>,
    pub(crate) edges: SlotMap<EdgeId, Edge>,
    pub(crate) loops: SlotMap<LoopId, Loop>,
    pub(crate) faces: SlotMap<FaceId, Face>,
    /// The checks, once worked out (dropped on any mutable access, see `DerefMut`).
    checks: OnceLock<BrepChecks>,
    /// #38: read from a saved file, or mapped whole from a B-rep that was (dropped on any
    /// mutable access, as the checks are). See [`Brep::mark_as_saved`].
    as_saved: bool,
}

/// A B-rep: a shared, copy-on-write handle to its [`BrepData`] (reads go through `Deref`,
/// writes through `DerefMut`, which unshares the data and forgets its checks).
#[derive(Debug, Clone, Default)]
pub struct Brep {
    inner: Arc<BrepData>,
}

impl std::ops::Deref for Brep {
    type Target = BrepData;
    fn deref(&self) -> &BrepData {
        &self.inner
    }
}

impl std::ops::DerefMut for Brep {
    fn deref_mut(&mut self) -> &mut BrepData {
        let d = Arc::make_mut(&mut self.inner);
        d.checks = OnceLock::new();
        d.as_saved = false;
        d
    }
}

impl From<BrepData> for Brep {
    fn from(mut d: BrepData) -> Brep {
        d.checks = OnceLock::new();
        d.as_saved = false;
        Brep { inner: Arc::new(d) }
    }
}

impl Brep {
    /// The checks of this B-rep, worked out by `run` the first time and kept until it
    /// changes. `run` must depend on the B-rep alone.
    pub(crate) fn checks(&self, run: impl FnOnce(&Brep) -> BrepChecks) -> &BrepChecks {
        self.inner.checks.get_or_init(|| run(self))
    }

    /// #38: whether this B-rep was read from a saved file, or mapped whole (moved, turned,
    /// scaled, mirrored) from one that was. Such a B-rep is let through check 5 when that is
    /// the check it fails (`Object::validate`), so a file saved before check 5 existed opens,
    /// and the solid it holds can be moved, copied and placed as before. Any change to the
    /// B-rep's data clears it (`DerefMut`), as it clears the checks.
    pub(crate) fn as_saved(&self) -> bool {
        self.inner.as_saved
    }

    /// Mark this B-rep as read from a saved file (see [`Brep::as_saved`]), forgetting any
    /// checks worked out before.
    pub(crate) fn mark_as_saved(&mut self) {
        let d = Arc::make_mut(&mut self.inner);
        d.checks = OnceLock::new();
        d.as_saved = true;
    }

    /// Whether two handles share one B-rep's data.
    pub fn shares_with(&self, other: &Brep) -> bool {
        Arc::ptr_eq(&self.inner, &other.inner)
    }

    /// Issue 201: whether two B-reps read from saved files (or mapped whole from one, see
    /// [`Brep::as_saved`]) hold the same data to the bit, ids included: either can stand for
    /// the other whatever is done next.
    pub(crate) fn same_as_saved(&self, other: &Brep) -> bool {
        let bits = |v: DVec3| v.to_array().map(f64::to_bits);
        let plane = |p: &Plane| [p.origin, p.normal, p.u, p.v].map(bits);
        self.as_saved()
            && other.as_saved()
            && self.vertices.iter().eq(other.vertices.iter())
            && self.half_edges.iter().eq(other.half_edges.iter())
            && self.edges.iter().eq(other.edges.iter())
            && self.loops.iter().eq(other.loops.iter())
            && self.faces.iter().eq(other.faces.iter())
            // (0.0 and -0.0 are equal, not the same.)
            && (self.vertices.values().map(|v| bits(v.pos)))
                .eq(other.vertices.values().map(|v| bits(v.pos)))
            && (self.faces.values().map(|f| plane(&f.plane)))
                .eq(other.faces.values().map(|f| plane(&f.plane)))
    }

    /// Bytes the B-rep's data takes (estimated): what the undo history is charged for it.
    pub fn approx_bytes(&self) -> usize {
        self.vertices.len() * 64
            + self.half_edges.len() * 64
            + self.edges.len() * 40
            + self.loops.len() * 32
            + self
                .faces
                .iter()
                .map(|(_, f)| 160 + f.holes.len() * 8)
                .sum::<usize>()
    }

    /// Build a B-rep from indexed polygons. Twins are paired by matching directed edges
    /// (a->b with b->a); a directed edge used twice is a typed error. Face planes are fitted
    /// from the outer loop.
    pub fn from_polygons(points: &[DVec3], faces: &[PolyFace]) -> Result<Brep, BuildError> {
        let b = Self::build(&Polys {
            points: points.to_vec(),
            faces: faces.to_vec(),
            user_edges: BTreeSet::new(),
        })?;
        b.debug_validate("from_polygons");
        Ok(b)
    }

    /// Build from plain data without validating (callers validate; speculative edits use
    /// this so a bad candidate is a value, not a debug panic). Vertex order follows
    /// `points`, face order follows `faces`.
    pub fn build(polys: &Polys) -> Result<Brep, BuildError> {
        let (points, faces) = (&polys.points, &polys.faces);
        let mut b = BrepData::default();
        let vids: Vec<VertexId> = points
            .iter()
            .map(|&pos| {
                b.vertices.insert(Vertex {
                    pos,
                    out: HalfEdgeId::null(),
                })
            })
            .collect();
        // Directed edge (from, to) -> half-edge, in a BTreeMap so pairing order is deterministic.
        let mut directed: BTreeMap<(usize, usize), HalfEdgeId> = BTreeMap::new();

        for (fi, pf) in faces.iter().enumerate() {
            let rings: Vec<&Vec<usize>> =
                std::iter::once(&pf.outer).chain(pf.holes.iter()).collect();
            for ring in &rings {
                if ring.len() < 3 {
                    return Err(BuildError::LoopTooShort { face: fi });
                }
                if ring.iter().any(|&i| i >= points.len()) {
                    return Err(BuildError::BadIndex { face: fi });
                }
                let distinct: BTreeSet<usize> = ring.iter().copied().collect();
                if distinct.len() != ring.len() {
                    return Err(BuildError::RepeatedVertex { face: fi });
                }
            }
            let plane = match pf.plane {
                Some(p) => p,
                None => {
                    let outer_pts: Vec<DVec3> = pf.outer.iter().map(|&i| points[i]).collect();
                    Plane::fit(&outer_pts).map_err(|_| BuildError::DegenerateFace { face: fi })?
                }
            };
            let fid = b.faces.insert(Face {
                outer: LoopId::null(),
                holes: Vec::new(),
                plane,
                id: pf.id.unwrap_or(0),
            });
            for (ri, ring) in rings.iter().enumerate() {
                let lid = b.loops.insert(Loop {
                    first: HalfEdgeId::null(),
                    face: fid,
                });
                let hes: Vec<HalfEdgeId> = ring
                    .iter()
                    .map(|&i| {
                        b.half_edges.insert(HalfEdge {
                            origin: vids[i],
                            twin: None,
                            next: HalfEdgeId::null(),
                            prev: HalfEdgeId::null(),
                            lp: lid,
                            edge: EdgeId::null(),
                        })
                    })
                    .collect();
                let n = hes.len();
                for k in 0..n {
                    let he = &mut b.half_edges[hes[k]];
                    he.next = hes[(k + 1) % n];
                    he.prev = hes[(k + n - 1) % n];
                    let key = (ring[k], ring[(k + 1) % n]);
                    if directed.insert(key, hes[k]).is_some() {
                        return Err(BuildError::DuplicateDirectedEdge {
                            from: key.0,
                            to: key.1,
                        });
                    }
                }
                b.loops[lid].first = hes[0];
                if ri == 0 {
                    b.faces[fid].outer = lid;
                } else {
                    b.faces[fid].holes.push(lid);
                }
            }
        }

        // Pair twins and create edges.
        for (&(from, to), &he) in &directed {
            if !b.half_edges[he].edge.is_null() {
                continue;
            }
            let twin = directed.get(&(to, from)).copied();
            let user = polys.user_edges.contains(&Polys::key(from, to));
            let eid = b.edges.insert(Edge { he, twin, user });
            b.half_edges[he].edge = eid;
            b.half_edges[he].twin = twin;
            if let Some(t) = twin {
                b.half_edges[t].edge = eid;
                b.half_edges[t].twin = Some(he);
            }
        }
        let outs: Vec<(VertexId, HalfEdgeId)> =
            b.half_edges.iter().map(|(id, h)| (h.origin, id)).collect();
        for (v, he) in outs {
            if b.vertices[v].out.is_null() {
                b.vertices[v].out = he;
            }
        }
        Ok(Brep::from(b))
    }

    /// Plain-data copy: points in vertex order, faces in face order with their stored
    /// planes, user edges.
    pub fn to_polys(&self) -> Polys {
        let vindex: BTreeMap<VertexId, usize> = self
            .vertices
            .keys()
            .enumerate()
            .map(|(i, k)| (k, i))
            .collect();
        let ring =
            |l: LoopId| -> Vec<usize> { self.loop_vertices(l).iter().map(|v| vindex[v]).collect() };
        let faces = self
            .faces
            .values()
            .map(|f| PolyFace {
                outer: ring(f.outer),
                holes: f.holes.iter().map(|&h| ring(h)).collect(),
                plane: Some(f.plane),
                id: (f.id != 0).then_some(f.id),
            })
            .collect();
        let user_edges = self
            .edges
            .values()
            .filter(|e| e.user)
            .map(|e| {
                let h = &self.half_edges[e.he];
                Polys::key(vindex[&h.origin], vindex[&self.dest(e.he)])
            })
            .collect();
        Polys {
            points: self.vertices.values().map(|v| v.pos).collect(),
            faces,
            user_edges,
        }
    }

    // ---- queries -------------------------------------------------------------------

    pub fn vertex_count(&self) -> usize {
        self.vertices.len()
    }
    pub fn edge_count(&self) -> usize {
        self.edges.len()
    }
    pub fn face_count(&self) -> usize {
        self.faces.len()
    }
    pub fn loop_count(&self) -> usize {
        self.loops.len()
    }
    pub fn half_edge_count(&self) -> usize {
        self.half_edges.len()
    }

    pub fn vertex(&self, id: VertexId) -> Option<&Vertex> {
        self.vertices.get(id)
    }
    pub fn half_edge(&self, id: HalfEdgeId) -> Option<&HalfEdge> {
        self.half_edges.get(id)
    }
    pub fn edge(&self, id: EdgeId) -> Option<&Edge> {
        self.edges.get(id)
    }
    pub fn face(&self, id: FaceId) -> Option<&Face> {
        self.faces.get(id)
    }
    pub fn lp(&self, id: LoopId) -> Option<&Loop> {
        self.loops.get(id)
    }

    pub fn vertices(&self) -> impl Iterator<Item = (VertexId, &Vertex)> {
        self.vertices.iter()
    }
    pub fn edges(&self) -> impl Iterator<Item = (EdgeId, &Edge)> {
        self.edges.iter()
    }
    pub fn faces(&self) -> impl Iterator<Item = (FaceId, &Face)> {
        self.faces.iter()
    }
    pub fn face_ids(&self) -> Vec<FaceId> {
        self.faces.keys().collect()
    }

    /// Ordinal (position in face order) of the face with persistent id `id`.
    pub fn face_ordinal(&self, id: u64) -> Option<usize> {
        if id == 0 {
            return None;
        }
        self.faces.values().position(|f| f.id == id)
    }

    /// Persistent ids of the faces, in face order.
    pub fn persistent_face_ids(&self) -> Vec<u64> {
        self.faces.values().map(|f| f.id).collect()
    }

    /// Destination vertex of a half-edge (origin of its `next`).
    pub fn dest(&self, he: HalfEdgeId) -> VertexId {
        self.half_edges[self.half_edges[he].next].origin
    }

    /// Half-edges of a loop in order. Stops after `half_edge_count` steps, so a corrupt
    /// (non-closing) loop cannot hang; the validator reports it.
    pub fn half_edges_of_loop(&self, lp: LoopId) -> Vec<HalfEdgeId> {
        let mut out = Vec::new();
        let Some(l) = self.loops.get(lp) else {
            return out;
        };
        let mut he = l.first;
        for _ in 0..=self.half_edges.len() {
            if !self.half_edges.contains_key(he) {
                break;
            }
            out.push(he);
            he = self.half_edges[he].next;
            if he == l.first {
                break;
            }
        }
        out
    }

    pub fn loop_vertices(&self, lp: LoopId) -> Vec<VertexId> {
        self.half_edges_of_loop(lp)
            .into_iter()
            .map(|h| self.half_edges[h].origin)
            .collect()
    }

    pub fn loop_points(&self, lp: LoopId) -> Vec<DVec3> {
        self.loop_vertices(lp)
            .into_iter()
            .map(|v| self.vertices[v].pos)
            .collect()
    }

    /// Both end points of an edge.
    pub fn edge_points(&self, e: EdgeId) -> (DVec3, DVec3) {
        let he = self.edges[e].he;
        (
            self.vertices[self.half_edges[he].origin].pos,
            self.vertices[self.dest(he)].pos,
        )
    }

    /// Faces that use vertex `v` (sorted, deduplicated).
    pub fn faces_around_vertex(&self, v: VertexId) -> BTreeSet<FaceId> {
        self.half_edges
            .values()
            .filter(|h| h.origin == v)
            .map(|h| self.loops[h.lp].face)
            .collect()
    }

    /// The persistent ids of the faces at every vertex, ascending: what names a corner
    /// across edits (see [`crate::sheets::ModelAnchor`]). One pass over the half-edges.
    pub fn corner_face_ids(&self) -> BTreeMap<VertexId, Vec<u64>> {
        let mut out: BTreeMap<VertexId, Vec<u64>> = BTreeMap::new();
        for h in self.half_edges.values() {
            out.entry(h.origin)
                .or_default()
                .push(self.faces[self.loops[h.lp].face].id);
        }
        for ids in out.values_mut() {
            ids.sort_unstable();
            ids.dedup();
        }
        out
    }

    /// All vertices of a face (outer and holes), sorted.
    pub fn face_vertices(&self, f: FaceId) -> BTreeSet<VertexId> {
        self.faces[f]
            .loops()
            .flat_map(|l| self.loop_vertices(l))
            .collect()
    }

    // ---- mutations (each one re-validates in debug builds) -----------------------------

    /// Move vertices by `delta` and refit the planes of every face touching them.
    pub fn translate_vertices(&mut self, ids: &BTreeSet<VertexId>, delta: DVec3) {
        let mut touched: BTreeSet<FaceId> = BTreeSet::new();
        for &v in ids {
            self.vertices[v].pos += delta;
            touched.extend(self.faces_around_vertex(v));
        }
        for f in touched {
            self.refit_plane(f);
        }
        self.debug_validate("translate_vertices");
    }

    /// Refit a face's plane from its outer loop, keeping the stored frame's orientation.
    pub fn refit_plane(&mut self, f: FaceId) {
        let pts = self.loop_points(self.faces[f].outer);
        if let Ok(p) = Plane::fit(&pts) {
            self.faces[f].plane = p;
        }
    }

    /// In debug builds, run the full validator and panic on any violation, naming the
    /// mutation. Release builds rely on validate-before-commit in `Model::apply`.
    #[inline]
    pub(crate) fn debug_validate(&self, what: &str) {
        #[cfg(debug_assertions)]
        if let Err(e) = crate::validate::validate(self) {
            panic!("B-rep invalid after {what}: {e}");
        }
        let _ = what;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn unit_cube() -> (Vec<DVec3>, Vec<PolyFace>) {
        let p = |x: f64, y: f64, z: f64| DVec3::new(x, y, z);
        let pts = vec![
            p(0., 0., 0.),
            p(1., 0., 0.),
            p(1., 1., 0.),
            p(0., 1., 0.),
            p(0., 0., 1.),
            p(1., 0., 1.),
            p(1., 1., 1.),
            p(0., 1., 1.),
        ];
        let f = |v: [usize; 4]| PolyFace::new(v.to_vec(), vec![]);
        let faces = vec![
            f([0, 3, 2, 1]),
            f([4, 5, 6, 7]),
            f([0, 1, 5, 4]),
            f([2, 3, 7, 6]),
            f([1, 2, 6, 5]),
            f([3, 0, 4, 7]),
        ];
        (pts, faces)
    }

    #[test]
    fn cube_counts_and_twins() {
        let (pts, faces) = unit_cube();
        let b = Brep::from_polygons(&pts, &faces).unwrap();
        assert_eq!(
            (
                b.vertex_count(),
                b.edge_count(),
                b.face_count(),
                b.half_edge_count()
            ),
            (8, 12, 6, 24)
        );
        assert!(b.half_edges.values().all(|h| h.twin.is_some()));
        // Normals point outward.
        let top = b.faces().find(|(_, f)| f.plane.normal.z > 0.5).unwrap().1;
        assert!((top.plane.signed_distance(DVec3::new(0.5, 0.5, 1.0))).abs() < 1e-12);
    }

    #[test]
    fn inconsistent_orientation_is_typed() {
        let (pts, mut faces) = unit_cube();
        faces[1].outer.reverse();
        assert!(matches!(
            Brep::from_polygons(&pts, &faces),
            Err(BuildError::DuplicateDirectedEdge { .. })
        ));
    }

    #[test]
    fn bad_input_is_typed() {
        let (pts, mut faces) = unit_cube();
        faces[0].outer = vec![0, 1];
        assert_eq!(
            Brep::from_polygons(&pts, &faces).unwrap_err(),
            BuildError::LoopTooShort { face: 0 }
        );
        let (pts, mut faces) = unit_cube();
        faces[0].outer[0] = 99;
        assert_eq!(
            Brep::from_polygons(&pts, &faces).unwrap_err(),
            BuildError::BadIndex { face: 0 }
        );
    }
}
