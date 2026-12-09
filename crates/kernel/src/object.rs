//! The solid tier: a manifold, watertight half-edge solid (ADR-0001).
//!
//! Born by extruding a sketch region (push/pull of a flat region); changed by general
//! push/pull ([`crate::push`]), drawing on faces ([`crate::faceops`]: split_face,
//! imprint) and booleans ([`crate::boolean`]). Every edit rebuilds the B-rep from plain
//! data and must validate (topology, watertight, no self-intersection) before commit.

use std::collections::{BTreeMap, BTreeSet};

use glam::{DVec2, DVec3};
use slotmap::Key;

use sawhorse_tessellate::{TessellateError, signed_area, triangulate};

use crate::boolean::{BoolOp, BooleanError, TriSolid};
use crate::brep::{Brep, PolyFace, Polys};
use crate::error::{FaceEditError, PushError};
use crate::ids::{FaceId, SketchId, VertexId};
use crate::plane::Plane;
use crate::tolerance::{MIN_EXTRUDE, at_min_distance, in_bounds};
use crate::validate::{TopologyError, TopologyReport, Violation, validate};

/// **A face's triangles** (lane 19c), in the face's own turn: the tessellator's, in the face's
/// own frame (`loops` are its loops' vertices, outer first), with **no triangle standing off
/// the face** where a flip of its diagonal lays it down. These are the triangles the solid
/// is measured, exported, combined and section-cut by ([`Object::tri_solid`],
/// `section::clip_solid`), so all of them see one surface.
///
/// Why the flips. A face is planar only to within its tolerance, and the tessellator works
/// in the face's plane: where corners lie nearly in a line there (a corner moved a fraction
/// of a micrometre along a box edge that a stroke drawn on the face beside it had split),
/// it can clip an ear a nanometre wide in the face's frame whose corners lie tens of
/// nanometres apart across it. That triangle stands across its face instead of lying in it,
/// and can lie folded flat over the face beyond the edge: the solid's triangles then cover a
/// sliver of that face twice, or once the wrong way. The section cut closes each half by
/// laying its cap on the chords its kept triangles leave open, and the cap is material where
/// those chords wind round once; such a sliver lying in a section plane makes them wind -1
/// or 2 times there, and the half is open by the sliver (lane 19c's resumed 100,000-case
/// property run, seed 2026102001: a sliver of a box's side face 74 nm by 20 cm folded over
/// its end face, the cut-away half open by 3.1e-9 m2). So a triangle leaning more than 60
/// degrees off its face (the cosine between its normal and the face's at most [`STANDING`])
/// has its diagonals flipped, one at a time, wherever the flip is legal (both new triangles
/// strictly counter-clockwise in the face's frame, by the robust orientation) and leaves the
/// two triangles it replaces leaning less than they did. A face flat to rounding has every
/// triangle lying in it, so it keeps the tessellator's triangles exactly.
pub(crate) fn face_triangles(
    b: &Brep,
    f: &crate::brep::Face,
    loops: &[Vec<VertexId>],
) -> Result<Vec<[VertexId; 3]>, TessellateError> {
    let flat: Vec<VertexId> = loops.iter().flatten().copied().collect();
    let pos: Vec<DVec3> = flat.iter().map(|v| b.vertices[*v].pos).collect();
    let pts: Vec<DVec2> = pos.iter().map(|p| f.plane.to_local(*p)).collect();
    let mut rings: Vec<Vec<DVec2>> = Vec::with_capacity(loops.len());
    let mut at = 0;
    for l in loops {
        rings.push(pts[at..at + l.len()].to_vec());
        at += l.len();
    }
    let mut tris = triangulate(&rings[0], &rings[1..])?;
    if tris
        .iter()
        .any(|t| lean(&pos, *t, f.plane.normal).is_some_and(|c| c <= STANDING))
    {
        // The face's own edges, which no flip may take away.
        let mut boundary: BTreeSet<(u32, u32)> = BTreeSet::new();
        let mut at = 0;
        for l in loops {
            let n = l.len();
            for i in 0..n {
                boundary.insert(undirected((at + i) as u32, (at + (i + 1) % n) as u32));
            }
            at += n;
        }
        lay_down(&pos, &pts, f.plane.normal, &boundary, &mut tris);
    }
    Ok(tris
        .into_iter()
        .map(|t| t.map(|i| flat[i as usize]))
        .collect())
}

/// A triangle of a face whose normal is this or less in cosine from the face's stands off it
/// (60 degrees; [`face_triangles`]). A triangle of a face flat to rounding is at 1.
pub(crate) const STANDING: f64 = 0.5;

fn undirected(p: u32, q: u32) -> (u32, u32) {
    if p < q { (p, q) } else { (q, p) }
}

/// How a triangle lies on its face: the cosine between its normal and the face's (1 in the
/// face, 0 standing across it, below 0 turned over); `None` when it has no area.
pub(crate) fn lean(pos: &[DVec3], t: [u32; 3], normal: DVec3) -> Option<f64> {
    let [a, b, c] = t.map(|i| pos[i as usize]);
    let n = (b - a).cross(c - a);
    let l = n.length();
    (l > 0.0).then(|| n.dot(normal) / l)
}

/// Flip the diagonals of the triangles standing off their face ([`face_triangles`]). Each
/// flip replaces two triangles by two whose least lean is greater than theirs, so the leans
/// of the face, sorted, rise with every flip and no triangulation comes back: it ends, and
/// the bound on the passes is only a guard.
fn lay_down(
    pos: &[DVec3],
    pts: &[DVec2],
    normal: DVec3,
    boundary: &BTreeSet<(u32, u32)>,
    tris: &mut [[u32; 3]],
) {
    let leans = |t: [u32; 3]| lean(pos, t, normal).unwrap_or(1.0);
    let ccw = |t: [u32; 3]| {
        let [a, b, c] = t.map(|x| pts[x as usize]);
        crate::sketch::orient(a, b, c) > 0.0
    };
    for _ in 0..4 * tris.len() + 16 {
        let mut flipped = false;
        'standing: for i in 0..tris.len() {
            if leans(tris[i]) > STANDING {
                continue;
            }
            for k in 0..3 {
                let (p, q, r) = (tris[i][k], tris[i][(k + 1) % 3], tris[i][(k + 2) % 3]);
                if boundary.contains(&undirected(p, q)) {
                    continue;
                }
                // The triangle across the diagonal walks it the other way: (q, p, s).
                let Some((j, m)) = (0..tris.len()).filter(|&j| j != i).find_map(|j| {
                    (0..3)
                        .find(|&m| tris[j][m] == q && tris[j][(m + 1) % 3] == p)
                        .map(|m| (j, m))
                }) else {
                    continue;
                };
                let s = tris[j][(m + 2) % 3];
                // The quad p, s, q, r (counter-clockwise) cut the other way, along s-r.
                let (n1, n2) = ([p, s, r], [s, q, r]);
                if !ccw(n1) || !ccw(n2) {
                    continue;
                }
                let (Some(l1), Some(l2)) = (lean(pos, n1, normal), lean(pos, n2, normal)) else {
                    continue;
                };
                if l1.min(l2) > leans(tris[i]).min(leans(tris[j])) {
                    tris[i] = n1;
                    tris[j] = n2;
                    flipped = true;
                    break 'standing;
                }
            }
        }
        if !flipped {
            return;
        }
    }
}

/// Where a solid came from, so collapsing it can return its footprint to that sketch.
#[derive(Debug, Clone, PartialEq)]
pub struct Provenance {
    pub sketch: SketchId,
}

#[derive(Debug, Clone)]
pub struct Object {
    pub(crate) brep: Brep,
    pub(crate) watertight: bool,
    pub(crate) source: Option<Provenance>,
    /// Tag (layer) name; `None` is untagged. Hidden tags hide the object in the view.
    pub(crate) tag: Option<String>,
    /// Display name (the Outliner, export file object names); `None` is unnamed.
    pub(crate) name: Option<String>,
    /// Material name (a key of the model's material table); `None` is the default look.
    pub(crate) material: Option<String>,
    /// Next persistent face id to hand out. Face ids start at 1 and are never reused, so an
    /// id the UI holds either names the same face (possibly reshaped) or no face at all.
    pub(crate) next_face_id: u64,
    /// Display number ("Solid 3"), handed out by the model when the object is created and
    /// never reused within a document's history. The UI names solids by it instead of by
    /// public id (which carries slot-reuse bits). Not part of the model hash: it is a pure
    /// function of the op history, like the ids.
    pub(crate) number: u64,
    /// Where it sits in the model's tree (its group or component instance), and whether it
    /// is hidden or locked (see [`crate::nodes`]).
    pub(crate) member: crate::nodes::Membership,
    /// What was said about it as a part of a cut list: grain and stock (lane 7). Carried
    /// into a component definition's template with the solid, like its material.
    pub(crate) part: crate::cutlist::PartAttrs,
    /// Paint of single faces, by persistent face id (lane 10): their own material and how
    /// a texture sits on them. Only faces with something said are listed. Pieces of a
    /// split face take their parent's paint; faces that disappear take theirs with them.
    pub(crate) paint: BTreeMap<u64, crate::looks::FacePaint>,
    /// Soft, smooth and hidden edges (lane 15), by the pair of persistent face ids each lies
    /// between (see [`crate::edges`]). Only flagged edges are listed.
    pub(crate) edge_flags: BTreeMap<(u64, u64), u8>,
    /// Curves on the solid (lane 23): the rims pushed circles, arcs and polygons leave, by
    /// id, each edge keyed by its face-id pair like the flags (see [`crate::curve`]).
    pub(crate) curves: BTreeMap<u64, crate::curve::RimCurve>,
}

/// Give every face of `p` a persistent id: a face keeps the id it carries unless an
/// earlier face already took it (the first piece of a split keeps the id, the second
/// gets a new one); faces without one get `*next`, `*next + 1`, ... in face order.
/// Returns the lineage of the faces that lost a duplicate id, as (new id, the id it
/// carried), so paint follows a split onto both pieces.
pub fn assign_face_ids(p: &mut Polys, next: &mut u64) -> Vec<(u64, u64)> {
    let mut used = BTreeSet::new();
    let mut from: Vec<Option<u64>> = vec![None; p.faces.len()];
    for (k, f) in p.faces.iter_mut().enumerate() {
        match f.id {
            Some(id) if id != 0 && used.insert(id) => {
                *next = (*next).max(id + 1);
            }
            Some(id) if id != 0 => {
                from[k] = Some(id);
                f.id = None;
            }
            _ => f.id = None,
        }
    }
    let mut lineage = Vec::new();
    for (k, f) in p.faces.iter_mut().enumerate() {
        if f.id.is_none() {
            f.id = Some(*next);
            used.insert(*next);
            if let Some(old) = from[k] {
                lineage.push((*next, old));
            }
            *next += 1;
        }
    }
    lineage
}

#[derive(Debug, Clone, PartialEq)]
pub enum PushOutcome {
    /// The face moved.
    Moved,
    /// The face met the opposite face: the solid has zero volume and should be removed.
    /// `footprint`: the flat rings (outer, then holes) it collapsed onto, world coordinates.
    Collapsed { footprint: Vec<Vec<DVec3>> },
}

impl Object {
    /// Extrude a planar region (outer ring + hole rings, in `plane`'s 2D frame) by
    /// `distance` along the plane normal (negative goes the other way).
    ///
    /// Face order is deterministic: base (on the plane), cap (offset), then side walls ring
    /// by ring, edge by edge.
    pub fn extrude(
        plane: &Plane,
        outer: &[DVec2],
        holes: &[Vec<DVec2>],
        distance: f64,
    ) -> Result<Object, PushError> {
        if !in_bounds(distance) {
            return Err(PushError::OutOfBounds);
        }
        if distance.abs() < MIN_EXTRUDE {
            return Err(PushError::ExtrudeTooShort);
        }
        // Normalise winding: outer counter-clockwise, holes clockwise.
        let mut rings: Vec<Vec<DVec2>> = Vec::with_capacity(1 + holes.len());
        let mut o = outer.to_vec();
        if signed_area(&o) < 0.0 {
            o.reverse();
        }
        rings.push(o);
        for h in holes {
            let mut h = h.clone();
            if signed_area(&h) > 0.0 {
                h.reverse();
            }
            rings.push(h);
        }
        let offset = plane.normal * distance;
        let mut points: Vec<DVec3> = Vec::new();
        let mut base_idx: Vec<Vec<usize>> = Vec::new();
        for r in &rings {
            base_idx.push((points.len()..points.len() + r.len()).collect());
            points.extend(r.iter().map(|&q| plane.to_world(q)));
        }
        let n_base = points.len();
        let cap_idx: Vec<Vec<usize>> = base_idx
            .iter()
            .map(|r| r.iter().map(|&i| i + n_base).collect())
            .collect();
        for i in 0..n_base {
            points.push(points[i] + offset);
        }
        if points
            .iter()
            .any(|p| !in_bounds(p.x) || !in_bounds(p.y) || !in_bounds(p.z))
        {
            return Err(PushError::OutOfBounds);
        }
        // Exactly the minimum is refused too (lane 53, #66): its walls are exactly the merge
        // distance tall, which the validator refuses on any plane (a vertex on the base) or
        // the rounding of the placed corners does (a zero-length wall), wherever it is. (After
        // the bounds, as main checked them: a shape beyond 10 km says so at any distance.)
        if distance.abs() == MIN_EXTRUDE {
            return Err(PushError::ExtrudeTooShort);
        }

        let rev = |r: &Vec<usize>| r.iter().rev().copied().collect::<Vec<_>>();
        let mut faces = Vec::new();
        // Built for distance > 0; mirrored below when negative.
        faces.push(PolyFace::new(
            rev(&base_idx[0]),
            base_idx[1..].iter().map(rev).collect(),
        ));
        faces.push(PolyFace::new(cap_idx[0].clone(), cap_idx[1..].to_vec()));
        for (b, c) in base_idx.iter().zip(&cap_idx) {
            let n = b.len();
            for k in 0..n {
                let j = (k + 1) % n;
                faces.push(PolyFace::new(vec![b[k], b[j], c[j], c[k]], vec![]));
            }
        }
        if distance < 0.0 {
            for f in &mut faces {
                f.outer.reverse();
                for h in &mut f.holes {
                    h.reverse();
                }
            }
        }
        // Every face's plane as built, not fitted to its points (lane 23): the base lies in
        // the sketch's plane, the cap in it moved by the distance, each wall across its edge
        // and the extrusion. A Newell fit of a sliver region 1.5e-5 m wide and a kilometre
        // long, 9 km out on a tilted plane, tilted its normal by 1e-8 rad and its own points
        // read 5.6e-5 m off it.
        // (Origins at the outer ring's centroid, as a fitted plane has them, so the frames
        // and the triangles of ordinary faces are what they were.)
        let up = plane.normal * distance.signum();
        let at = |f: &PolyFace, n: DVec3| {
            let c = f.outer.iter().map(|&i| points[i]).sum::<DVec3>() / f.outer.len() as f64;
            Plane::new(c, n).ok()
        };
        faces[0].plane = at(&faces[0], -up);
        faces[1].plane = at(&faces[1], up);
        let mut w = 2;
        for b in &base_idx {
            let n = b.len();
            for k in 0..n {
                let (p, q) = (points[b[k]], points[b[(k + 1) % n]]);
                faces[w].plane = at(&faces[w], (q - p).cross(plane.normal));
                w += 1;
            }
        }
        for (k, f) in faces.iter_mut().enumerate() {
            f.id = Some(k as u64 + 1);
        }
        // Within a nanometre over the minimum the placed corners can still round to a wall
        // no longer than the merge distance (lane 53, #66): built without the debug check, so
        // a solid the validator will refuse is a value here, not a debug panic. Whether that
        // refusal is the minimum's (too short here) is decided with every other op's, by
        // `Model::applied` and, in a batch, `Model::apply_in_batch`. Anything longer builds as
        // it always did.
        let near_min = at_min_distance(distance);
        let brep = if near_min {
            Brep::build(&Polys {
                points: points.clone(),
                faces: faces.clone(),
                user_edges: Default::default(),
            })
            .map_err(PushError::Build)?
        } else {
            Brep::from_polygons(&points, &faces)?
        };
        let mut obj = Object {
            brep,
            watertight: false,
            source: None,
            tag: None,
            name: None,
            material: None,
            next_face_id: faces.len() as u64 + 1,
            number: 0,
            member: Default::default(),
            part: Default::default(),
            paint: Default::default(),
            edge_flags: Default::default(),
            curves: Default::default(),
        };
        obj.watertight = validate(&obj.brep).map(|r| r.watertight).unwrap_or(false);
        Ok(obj)
    }

    pub fn brep(&self) -> &Brep {
        &self.brep
    }

    pub fn is_watertight(&self) -> bool {
        self.watertight
    }

    pub fn source(&self) -> Option<&Provenance> {
        self.source.as_ref()
    }

    pub fn tag(&self) -> Option<&str> {
        self.tag.as_deref()
    }

    /// Display number ("Solid 3"): stable for the object's life, never reused.
    pub fn number(&self) -> u64 {
        self.number
    }

    /// Axis-aligned bounds (min, max) of the solid's vertices, metres.
    pub fn bounds(&self) -> (DVec3, DVec3) {
        let mut lo = DVec3::splat(f64::INFINITY);
        let mut hi = DVec3::splat(f64::NEG_INFINITY);
        for (_, v) in self.brep.vertices() {
            lo = lo.min(v.pos);
            hi = hi.max(v.pos);
        }
        (lo, hi)
    }

    pub fn name(&self) -> Option<&str> {
        self.name.as_deref()
    }

    pub fn material(&self) -> Option<&str> {
        self.material.as_deref()
    }

    /// Carry provenance, tag, name, material, display number and place in the tree over
    /// from the object this one replaces.
    pub(crate) fn copy_meta(&mut self, from: &Object) {
        self.source = from.source.clone();
        self.tag = from.tag.clone();
        self.name = from.name.clone();
        self.material = from.material.clone();
        self.number = from.number;
        self.member = from.member.clone();
        self.part = from.part.clone();
        // Paint this object already took from a split (its lineage) stays; the rest is the
        // original's.
        let own = std::mem::take(&mut self.paint);
        self.paint = from.paint.clone();
        self.paint.extend(own);
        // Edge flags (lane 15) the same way: the original's, then any this one already has.
        let own = std::mem::take(&mut self.edge_flags);
        self.edge_flags = from.edge_flags.clone();
        self.edge_flags.extend(own);
        // Curves (lane 23) likewise: the original's, then any of this one's own.
        let own = std::mem::take(&mut self.curves);
        self.curves = from.curves.clone();
        for (k, c) in own {
            self.curves.entry(k).or_insert(c);
        }
        self.settle_paint(&[]);
    }

    /// Faces painted (lane 10): their own material and texture position, by face id.
    pub fn face_paint(&self) -> &BTreeMap<u64, crate::looks::FacePaint> {
        &self.paint
    }

    /// After an edit: new faces that came from a painted face take its paint (`lineage`:
    /// (new id, the id it came from)), and the paint of faces that are gone goes too.
    pub(crate) fn settle_paint(&mut self, lineage: &[(u64, u64)]) {
        // Edge flags (lane 15) stay only where their two faces still meet.
        self.settle_edges();
        if self.paint.is_empty() {
            return;
        }
        for &(new, old) in lineage {
            if let Some(p) = self.paint.get(&old).cloned() {
                self.paint.insert(new, p);
            }
        }
        let live: BTreeSet<u64> = self.brep.persistent_face_ids().into_iter().collect();
        self.paint.retain(|id, _| live.contains(id));
    }

    /// Painted faces on `plane` and the paint of the first: what a stroke or an imprint on
    /// that plane passes to the faces it makes.
    fn paint_on_plane(&self, plane: &Plane) -> Option<crate::looks::FacePaint> {
        self.brep
            .faces()
            .filter(|(_, f)| {
                f.plane.normal.dot(plane.normal) > 1.0 - 1e-9
                    && plane.signed_distance(f.plane.origin).abs() <= crate::tolerance::PLANARITY
            })
            .find_map(|(_, f)| self.paint.get(&f.id).cloned())
    }

    /// Faces an edit made on `plane` (not in `before`) take `paint`.
    fn give_paint_on_plane(
        &mut self,
        before: &BTreeSet<u64>,
        plane: &Plane,
        paint: Option<crate::looks::FacePaint>,
    ) {
        let Some(p) = paint else { return };
        let fresh: Vec<u64> = self
            .brep
            .faces()
            .filter(|(_, f)| {
                !before.contains(&f.id)
                    && f.plane.normal.dot(plane.normal) > 1.0 - 1e-9
                    && plane.signed_distance(f.plane.origin).abs() <= crate::tolerance::PLANARITY
            })
            .map(|(_, f)| f.id)
            .collect();
        for id in fresh {
            self.paint.entry(id).or_insert_with(|| p.clone());
        }
    }

    /// Grain and stock said about this solid as a part (lane 7).
    pub fn part(&self) -> &crate::cutlist::PartAttrs {
        &self.part
    }

    /// Its group or component instance, slot and hidden / locked flags.
    pub fn membership(&self) -> &crate::nodes::Membership {
        &self.member
    }

    /// Faces in deterministic order (index = the face ordinal).
    pub fn face_ids(&self) -> Vec<FaceId> {
        self.brep.face_ids()
    }

    /// Ordinal of the face with persistent id `id` (what ops and the UI address).
    pub fn face_ordinal(&self, id: u64) -> Option<usize> {
        self.brep.face_ordinal(id)
    }

    /// Persistent id of the face at ordinal `ordinal`.
    pub fn face_id_at(&self, ordinal: usize) -> Option<u64> {
        self.brep.faces.values().nth(ordinal).map(|f| f.id)
    }

    /// The next persistent face id this object will hand out.
    pub fn next_face_id(&self) -> u64 {
        self.next_face_id
    }

    /// Rebuild from plain data, giving new faces fresh persistent ids (never reusing one
    /// this object handed out). Keeps provenance and tag. Not validated.
    pub(crate) fn rebuilt(&self, mut p: Polys) -> Result<Object, crate::error::BuildError> {
        let mut next = self.next_face_id;
        let lineage = assign_face_ids(&mut p, &mut next);
        let brep = Brep::build(&p)?;
        let mut o = Object::from_brep(brep);
        o.next_face_id = o.next_face_id.max(next);
        o.copy_meta(self);
        o.settle_paint(&lineage);
        Ok(o)
    }

    /// The B-rep's own checks: topology, self-intersection and volume. #38: for a B-rep read
    /// from a saved file or mapped whole from one ([`Brep::as_saved`]), a crossing that only
    /// check 5 finds, or (#179) a chord that only check 1's test in the face's plane finds, is
    /// let through ([`crate::intersect::self_intersection_as_saved`]), so a file saved before
    /// those checks existed opens as it was saved.
    fn brep_checks(&self) -> crate::brep::BrepChecks {
        use crate::intersect::SelfHit;
        let hit = match crate::intersect::self_intersection(&self.brep) {
            Some(SelfHit::FacesCross { .. } | SelfHit::EdgeThroughFace { .. })
                if self.brep.as_saved() =>
            {
                crate::intersect::self_intersection_as_saved(&self.brep)
            }
            hit => hit,
        };
        crate::brep::BrepChecks {
            topology: validate(&self.brep),
            hit,
            volume: self
                .tri_solid()
                .map(|t| t.volume())
                .map_err(|e| e.to_string()),
        }
    }

    /// #38: mark this solid as read from a saved file ([`Brep::as_saved`]).
    pub(crate) fn mark_as_saved(&mut self) {
        self.brep.mark_as_saved();
    }

    /// Validate topology plus the object rules: watertight, and the stored flag agrees.
    pub fn validate(&self) -> Result<TopologyReport, TopologyError> {
        // The B-rep's own checks are worked out once per B-rep (lane 16): an edit validates
        // the solids it changed; the others share theirs from before.
        let c = self.brep.checks(|_| self.brep_checks());
        let report = c.topology.clone()?;
        let mut v = Vec::new();
        let mut ids = std::collections::BTreeSet::new();
        for (_, f) in self.brep.faces() {
            if f.id == 0 || f.id >= self.next_face_id || !ids.insert(f.id) {
                v.push(Violation::DanglingKey(
                    "face ids must be non-zero, unique and below the object's counter",
                ));
                break;
            }
        }
        if !report.watertight || !self.watertight {
            v.push(Violation::DanglingKey("object is not watertight"));
        }
        if report.shells.iter().any(|s| !s.closed) {
            v.push(Violation::DanglingKey("object has an open shell"));
        }
        if let Some(hit) = c.hit {
            v.push(Violation::SelfIntersectingSolid(hit));
        }
        if let Err(e) = self.check_curves() {
            v.push(Violation::CurveInvalid(e));
        }
        // Every face can be locally consistent while the whole solid is inside out (a face
        // pushed backwards through itself): the enclosed volume must be positive.
        match &c.volume {
            Ok(volume) => {
                let volume = *volume;
                if volume.is_nan() || volume <= 0.0 {
                    v.push(Violation::NonPositiveVolume(volume));
                }
            }
            Err(e) => v.push(Violation::Untessellatable(e.clone())),
        }
        if v.is_empty() {
            Ok(report)
        } else {
            Err(TopologyError {
                violations: v,
                report,
            })
        }
    }

    /// Push/pull face `face` (ordinal) by `distance` metres along its outward normal
    /// (negative pushes inward). Any planar face of a watertight solid; see [`crate::push`]
    /// for the collapse / topological / boolean paths. On `Moved` the solid is replaced;
    /// on `Collapsed` it is left as it was (the caller removes it). Face ids survive: the
    /// pushed face keeps its id on both paths (on the boolean path the swept prism's cap
    /// inherits it), faces the push reshapes keep theirs, new walls get fresh ones.
    pub fn push_pull(&mut self, face: usize, distance: f64) -> Result<PushOutcome, PushError> {
        let (outcome, next) = crate::push::push_pull(self, face, distance)?;
        if let Some(mut next) = next {
            next.copy_meta(self);
            *self = next;
        }
        Ok(outcome)
    }

    /// Push/pull leaving the face's old boundary as a seam (Ctrl in the UI; outward pulls
    /// only, see [`crate::push::push_pull_with`]).
    pub fn push_pull_new_face(
        &mut self,
        face_id: u64,
        distance: f64,
    ) -> Result<PushOutcome, PushError> {
        let fi = self
            .face_ordinal(face_id)
            .ok_or(PushError::NoSuchFace(face_id))?;
        let (outcome, next) = crate::push::push_pull_with(self, fi, distance, true)?;
        if let Some(mut next) = next {
            next.copy_meta(self);
            *self = next;
        }
        Ok(outcome)
    }

    /// Push/pull the face with persistent id `face_id` (see [`Object::push_pull`]).
    pub fn push_pull_id(&mut self, face_id: u64, distance: f64) -> Result<PushOutcome, PushError> {
        let fi = self
            .face_ordinal(face_id)
            .ok_or(PushError::NoSuchFace(face_id))?;
        self.push_pull(fi, distance)
    }

    /// A solid from an already-built B-rep (watertight flag from the validator). Faces
    /// without an id (a bare B-rep) get fresh ones after the largest id present.
    pub(crate) fn from_brep(mut brep: Brep) -> Object {
        let watertight = validate(&brep).map(|r| r.watertight).unwrap_or(false);
        let mut next = brep.faces.values().map(|f| f.id + 1).max().unwrap_or(1);
        for f in brep.faces.values_mut() {
            if f.id == 0 {
                f.id = next;
                next += 1;
            }
        }
        Object {
            brep,
            watertight,
            source: None,
            tag: None,
            name: None,
            material: None,
            next_face_id: next,
            number: 0,
            member: Default::default(),
            part: Default::default(),
            paint: Default::default(),
            edge_flags: Default::default(),
            curves: Default::default(),
        }
    }

    /// `self op other` through the boolean engine, re-polygonised (see
    /// [`crate::boolean::combine`]). `Ok(None)`: the result is empty.
    pub fn combine(&self, other: &Object, op: BoolOp) -> Result<Option<Object>, BooleanError> {
        let engine = crate::boolean::default_engine()?;
        let res = crate::boolean::combine_parts(
            &self.brep.to_polys(),
            &other.brep.to_polys(),
            op,
            engine.as_ref(),
        )?;
        // A result the cancelling of sheets did not save is refused as before it (see
        // `Combined::build`).
        res.build(|p| {
            let o = self
                .rebuilt(p)
                .map_err(|e| BooleanError::InvalidResult(e.to_string()))?;
            o.validate()
                .map_err(|e| BooleanError::InvalidResult(e.to_string()))?;
            Ok(o)
        })
    }

    /// Total face area in square metres.
    pub fn surface_area(&self) -> f64 {
        self.brep
            .faces()
            .map(|(_, f)| {
                f.loops()
                    .map(|l| {
                        let pts: Vec<DVec2> = self
                            .brep
                            .loop_points(l)
                            .iter()
                            .map(|&p| f.plane.to_local(p))
                            .collect();
                        signed_area(&pts)
                    })
                    .sum::<f64>()
            })
            .sum()
    }

    /// Split face `face` (ordinal) along `path` (world points on the face's plane): ends on
    /// the boundary, interior strictly inside. Returns the two faces' persistent ids (the
    /// first piece keeps the face's id, the second gets a new one). See
    /// [`crate::faceops::split_face`].
    pub fn split_face(&mut self, face: usize, path: &[DVec3]) -> Result<[u64; 2], FaceEditError> {
        let mut p = self.brep.to_polys();
        if face >= p.faces.len() {
            return Err(FaceEditError::NoSuchFace(face as u64));
        }
        let (a, b) = crate::faceops::split_face(&mut p, face, path)?;
        let lineage = assign_face_ids(&mut p, &mut self.next_face_id);
        let ids = [p.faces[a].id, p.faces[b].id].map(|i| i.unwrap_or(0));
        self.brep = Brep::build(&p)?;
        self.refuse_self_contact("split_face")?;
        self.settle_paint(&lineage);
        Ok(ids)
    }

    /// Imprint the closed loop `points` (strictly inside face `face`) as a coplanar
    /// sub-face; the face gains the twin hole. Returns the sub-face's persistent id (new).
    /// See [`crate::faceops::imprint`].
    pub fn imprint(&mut self, face: usize, points: &[DVec3]) -> Result<u64, FaceEditError> {
        let mut p = self.brep.to_polys();
        if face >= p.faces.len() {
            return Err(FaceEditError::NoSuchFace(face as u64));
        }
        let before: BTreeSet<u64> = self.brep.persistent_face_ids().into_iter().collect();
        let plane = p.plane(face);
        let host = plane.and_then(|pl| self.paint_on_plane(&pl));
        let sub = crate::faceops::imprint(&mut p, face, points)?;
        let lineage = assign_face_ids(&mut p, &mut self.next_face_id);
        let id = p.faces[sub].id.unwrap_or(0);
        self.brep = Brep::build(&p)?;
        self.refuse_self_contact("imprint")?;
        self.settle_paint(&lineage);
        if let Some(pl) = plane {
            self.give_paint_on_plane(&before, &pl, host);
        }
        Ok(id)
    }

    /// Draw stroke `points` on the plane of face `face` (ordinal): cuts where it runs from
    /// edge to edge, an imprint when it closes inside one face (see [`crate::draw`]).
    /// Returns the persistent ids of the faces it cut or made, sorted, and for a closed
    /// stroke the id of the face it now encloses (the strip of a dado, an imprint).
    pub fn draw(
        &mut self,
        face: usize,
        points: &[DVec3],
        closed: bool,
    ) -> Result<(Vec<u64>, Option<u64>), FaceEditError> {
        let mut p = self.brep.to_polys();
        if face >= p.faces.len() {
            return Err(FaceEditError::NoSuchFace(face as u64));
        }
        let plane = p.plane(face).ok_or(FaceEditError::Degenerate)?;
        let before: BTreeSet<u64> = self.brep.persistent_face_ids().into_iter().collect();
        // A painted face on the stroke's plane passes its paint to the pieces made there.
        let host = self.paint_on_plane(&plane);
        let touched = crate::draw::draw_on_faces(&mut p, face, points, closed)?;
        let inside = if closed {
            let ring: Vec<DVec2> = points.iter().map(|&q| plane.to_local(q)).collect();
            sawhorse_tessellate::interior_point(&ring, &[])
                .and_then(|q| crate::draw::face_containing(&p, &plane, q))
        } else {
            None
        };
        let lineage = assign_face_ids(&mut p, &mut self.next_face_id);
        let mut ids: Vec<u64> = touched
            .iter()
            .filter_map(|&i| p.faces.get(i).and_then(|f| f.id))
            .collect();
        ids.sort_unstable();
        ids.dedup();
        let inside = inside.and_then(|i| p.faces.get(i).and_then(|f| f.id));
        self.brep = Brep::build(&p)?;
        self.refuse_self_contact("draw")?;
        self.settle_paint(&lineage);
        self.give_paint_on_plane(&before, &plane, host);
        Ok((ids, inside))
    }

    /// Erase the edge between `a` and `b` (a line drawn on a face): its two coplanar faces
    /// merge. Returns the merged face's persistent id. See [`crate::faceops::erase_edge`].
    pub fn erase_edge(&mut self, a: DVec3, b: DVec3) -> Result<u64, FaceEditError> {
        let mut p = self.brep.to_polys();
        let fi = crate::faceops::erase_edge(&mut p, a, b)?;
        self.finish_face_edit(p, fi, "erase_edge")
    }

    /// Erase face `face` (ordinal) into a coplanar neighbour across drawn lines. Returns
    /// the absorbing face's persistent id. See [`crate::faceops::erase_face`].
    pub fn erase_face(&mut self, face: usize) -> Result<u64, FaceEditError> {
        let mut p = self.brep.to_polys();
        let fi = crate::faceops::erase_face(&mut p, face)?;
        self.finish_face_edit(p, fi, "erase_face")
    }

    fn finish_face_edit(
        &mut self,
        mut p: Polys,
        fi: usize,
        what: &str,
    ) -> Result<u64, FaceEditError> {
        let lineage = assign_face_ids(&mut p, &mut self.next_face_id);
        let id = p.faces.get(fi).and_then(|f| f.id).unwrap_or(0);
        self.brep = Brep::build(&p)?;
        self.refuse_self_contact(what)?;
        self.settle_paint(&lineage);
        Ok(id)
    }

    /// A face edit that brings a new corner or edge within the merge distance of another
    /// face (a loop drawn on a sliver a few micrometres thick) would leave the solid
    /// touching itself: refused, typed, instead of reaching the validator as a bug.
    ///
    /// Lane 53 (#66): the same for a new corner within the merge distance of another along
    /// an edge (a zero-length edge: an inward offset of exactly the minimum lays its loop
    /// that close to the face's own edges), checked before the debug build's validator would
    /// stop on it. `what` names the edit for that validator.
    fn refuse_self_contact(&self, what: &str) -> Result<(), FaceEditError> {
        let b = &self.brep;
        if b.edges().any(|(e, _)| {
            let (p, q) = b.edge_points(e);
            p.distance(q) < crate::tolerance::POINT_MERGE
        }) {
            return Err(FaceEditError::TooClose);
        }
        b.debug_validate(what);
        match crate::intersect::self_intersection(&self.brep) {
            Some(_) => Err(FaceEditError::TooClose),
            None => Ok(()),
        }
    }

    /// Indexed triangle solid (shared vertices in slotmap order, face ordinal per triangle),
    /// the form booleans and exporters consume.
    pub fn tri_solid(&self) -> Result<TriSolid, TessellateError> {
        let b = &self.brep;
        let vindex: std::collections::BTreeMap<VertexId, u32> = b
            .vertices
            .keys()
            .enumerate()
            .map(|(i, k)| (k, i as u32))
            .collect();
        let positions: Vec<DVec3> = b.vertices.values().map(|v| v.pos).collect();
        let mut triangles = Vec::new();
        let mut face_ids = Vec::new();
        for (fi, (_, f)) in b.faces.iter().enumerate() {
            let loops: Vec<Vec<VertexId>> = f.loops().map(|l| b.loop_vertices(l)).collect();
            for t in face_triangles(b, f, &loops)? {
                triangles.push(t.map(|v| vindex[&v]));
                face_ids.push(fi as u32);
            }
        }
        Ok(TriSolid {
            positions,
            triangles,
            face_ids,
        })
    }

    /// Enclosed volume in cubic metres.
    pub fn volume(&self) -> f64 {
        self.tri_solid().map(|s| s.volume()).unwrap_or(0.0)
    }

    /// True when both objects have the same topology (vertex/face order) and every vertex
    /// is within `tol`. Used by the inverse-operation invariants.
    pub fn same_shape(&self, other: &Object, tol: f64) -> bool {
        let (a, b) = (&self.brep, &other.brep);
        if a.vertex_count() != b.vertex_count()
            || a.face_count() != b.face_count()
            || a.edge_count() != b.edge_count()
        {
            return false;
        }
        let close = a
            .vertices
            .values()
            .zip(b.vertices.values())
            .all(|(p, q)| p.pos.distance(q.pos) <= tol);
        let topo = a.faces.values().zip(b.faces.values()).all(|(f, g)| {
            let fl: Vec<Vec<VertexId>> = f.loops().map(|l| a.loop_vertices(l)).collect();
            let gl: Vec<Vec<VertexId>> = g.loops().map(|l| b.loop_vertices(l)).collect();
            fl.len() == gl.len()
                && fl.iter().zip(&gl).all(|(x, y)| {
                    x.len() == y.len()
                        && x.iter()
                            .zip(y)
                            .all(|(p, q)| p.data().as_ffi() == q.data().as_ffi())
                })
        });
        close && topo
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(w: f64, h: f64) -> Vec<DVec2> {
        vec![
            DVec2::ZERO,
            DVec2::new(w, 0.0),
            DVec2::new(w, h),
            DVec2::new(0.0, h),
        ]
    }

    #[test]
    fn extrude_makes_a_watertight_box() {
        let o = Object::extrude(&Plane::GROUND, &rect(2.0, 3.0), &[], 4.0).unwrap();
        let r = o.validate().unwrap();
        assert!(r.watertight);
        assert_eq!((r.vertices, r.edges, r.faces), (8, 12, 6));
        assert_eq!(r.shells[0].genus, Some(0));
        assert!((o.volume() - 24.0).abs() < 1e-9);
    }

    #[test]
    fn negative_extrude_points_down_and_stays_outward() {
        let o = Object::extrude(&Plane::GROUND, &rect(1.0, 1.0), &[], -0.5).unwrap();
        o.validate().unwrap();
        assert!(
            (o.volume() - 0.5).abs() < 1e-12,
            "outward orientation gives positive volume"
        );
        assert!(o.brep.vertices().all(|(_, v)| v.pos.z <= 1e-12));
    }

    #[test]
    fn extrude_with_hole_is_genus_one() {
        let mut hole = vec![
            DVec2::ONE,
            DVec2::new(3.0, 1.0),
            DVec2::new(3.0, 3.0),
            DVec2::new(1.0, 3.0),
        ];
        hole.reverse();
        let o = Object::extrude(&Plane::GROUND, &rect(4.0, 4.0), &[hole], 1.0).unwrap();
        let r = o.validate().unwrap();
        assert_eq!(r.holes, 2);
        assert_eq!(r.shells[0].euler, 0);
        assert_eq!(r.shells[0].genus, Some(1));
        assert!((o.volume() - 12.0).abs() < 1e-9);
    }

    #[test]
    fn typed_refusals() {
        assert_eq!(
            Object::extrude(&Plane::GROUND, &rect(1.0, 1.0), &[], 1e-7).unwrap_err(),
            PushError::ExtrudeTooShort
        );
        // Lane 53 (#66): exactly the minimum, either way, is too short too.
        for d in [MIN_EXTRUDE, -MIN_EXTRUDE] {
            assert_eq!(
                Object::extrude(&Plane::GROUND, &rect(1.0, 1.0), &[], d).unwrap_err(),
                PushError::ExtrudeTooShort
            );
        }
        assert_eq!(
            Object::extrude(&Plane::GROUND, &rect(1.0, 1.0), &[], f64::INFINITY).unwrap_err(),
            PushError::OutOfBounds
        );
    }

    /// #38: the issue's board with its top back corner folded through the front face (its
    /// slope crosses the front along a line between two corners they share).
    fn folded_board() -> Object {
        let v = DVec3::new;
        let points = vec![
            v(0.0, 0.250001, 0.0),
            v(1.75, 0.250001, 0.0),
            v(1.75, 1e-6, 0.0),
            v(0.0, 1e-6, 0.0),
            v(0.0, 0.250001, 1.75),
            v(0.0, 1e-6, 1.75),
            v(1.25, -0.499999, 0.5),
            v(1.75, 1e-6, 1.75),
        ];
        let faces = [
            vec![0, 1, 2, 3],
            vec![2, 1, 4, 5, 6],
            vec![6, 5, 7],
            vec![3, 2, 7, 5],
            vec![6, 7, 2],
            vec![4, 1, 0],
            vec![0, 3, 5, 4],
        ]
        .into_iter()
        .map(|r| PolyFace::new(r, vec![]))
        .collect();
        let p = Polys {
            points,
            faces,
            user_edges: Default::default(),
        };
        Object::from_brep(Brep::build(&p).unwrap())
    }

    fn crosses(o: &Object) -> Option<crate::intersect::SelfHit> {
        o.validate().err().and_then(|e| {
            e.violations.into_iter().find_map(|v| match v {
                Violation::SelfIntersectingSolid(h) => Some(h),
                _ => None,
            })
        })
    }

    #[test]
    fn a_fold_only_check_5_finds_is_let_through_only_for_a_solid_read_from_a_file() {
        let mut o = folded_board();
        assert!(matches!(
            crosses(&o),
            Some(crate::intersect::SelfHit::FacesCross { .. })
        ));
        o.mark_as_saved();
        o.validate().unwrap();
        // Mapped whole (moved, turned, mirrored, scaled): still a file's solid.
        for x in [
            crate::transform::Xform::translation(DVec3::new(1.0, 2.0, 3.0)),
            crate::transform::Xform::rotation(DVec3::ZERO, DVec3::Z, 0.7),
            crate::transform::Xform::scaling(DVec3::ZERO, DVec3::new(-1.0, 1.0, 1.0)),
            crate::transform::Xform::scaling(DVec3::ZERO, DVec3::new(2.0, 1.0, 0.5)),
        ] {
            let m = o.mapped(&x).unwrap();
            assert!(m.brep.as_saved());
            m.validate().unwrap();
        }
        // The same faces rebuilt (as every reshaping edit does): checked in full.
        let rebuilt = o.rebuilt(o.brep.to_polys()).unwrap();
        assert!(!rebuilt.brep.as_saved());
        assert!(crosses(&rebuilt).is_some());
        // A solid that was never read from a file is not let through when mapped.
        let fresh = folded_board()
            .mapped(&crate::transform::Xform::translation(DVec3::X))
            .unwrap();
        assert!(crosses(&fresh).is_some());
    }

    #[test]
    fn a_file_s_solid_is_refused_for_any_crossing_other_checks_find() {
        // Two boxes overlapping in one solid: checks 1 to 4 find it, mark or not.
        let a = Object::extrude(&Plane::GROUND, &rect(1.0, 1.0), &[], 1.0).unwrap();
        let mut p = a.brep.to_polys();
        let n = p.points.len();
        let more: Vec<DVec3> = p.points.iter().map(|q| *q + DVec3::splat(0.5)).collect();
        p.points.extend(more);
        let faces: Vec<PolyFace> = p
            .faces
            .iter()
            .map(|f| PolyFace::new(f.outer.iter().map(|i| i + n).collect(), vec![]))
            .collect();
        p.faces.extend(faces);
        let mut o = Object::from_brep(Brep::build(&p).unwrap());
        let hit = crosses(&o).expect("the boxes cross");
        assert!(!matches!(hit, crate::intersect::SelfHit::FacesCross { .. }));
        o.mark_as_saved();
        assert_eq!(crosses(&o), Some(hit));
    }

    #[test]
    fn a_changed_b_rep_forgets_its_checks_and_its_file_mark() {
        let mut o = Object::extrude(&Plane::GROUND, &rect(1.0, 1.0), &[], 1.0).unwrap();
        o.mark_as_saved();
        o.validate().unwrap();
        // The top pulled down through the bottom, in place: the B-rep's data changes.
        let top: BTreeSet<VertexId> = o
            .brep
            .vertices()
            .filter(|(_, v)| v.pos.z > 0.5)
            .map(|(k, _)| k)
            .collect();
        o.brep.translate_vertices(&top, DVec3::new(0.0, 0.0, -2.0));
        assert!(!o.brep.as_saved());
        assert!(
            o.validate().is_err(),
            "the checks from before the change were kept"
        );
    }
}
