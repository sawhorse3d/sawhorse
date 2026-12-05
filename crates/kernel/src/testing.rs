//! Shared invariants for the op-sequence fuzzer, the repro replays and cargo-fuzz.
//!
//! [`check_sequence`] runs a sequence of ops from an empty model and checks, after every
//! op:
//! - an accepted op leaves a model that validates (topology, watertight solids, sketch
//!   graph), whose solids have positive volume, and that tessellates for rendering;
//! - a refused op returns a typed refusal (never a validator "bug" error) and leaves the
//!   model bit-for-bit unchanged (same hash);
//! - nothing panics (in debug builds the per-mutation validator panics on corruption);
//! - (lane 5) the tree validates too: every component instance holds exactly its
//!   definition, each solid its definition's solid under the instance's placement;
//! - (lane 7) the cut list works out without panicking and agrees with a brute-force
//!   count of the world ([`check_cut_list`]);
//! - (lane 9) the nesting works out with both algorithms, deterministically, and keeps
//!   every layout invariant ([`check_nesting`]);
//!
//! and finally that replaying the same sequence again gives the same hash (determinism).
//! Failing sequences are written as JSON by [`write_repro`] and replayed forever after by
//! `tests/repro.rs`.

use glam::DVec3;
use std::panic::{AssertUnwindSafe, catch_unwind};

use crate::document::Document;
use crate::error::{KernelError, SectionError};
use crate::mesh::view_mesh;
use crate::model::{Model, Op};

/// What a clean run looked like (for fuzzer statistics).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RunSummary {
    pub accepted: usize,
    pub refused: usize,
    pub objects: usize,
    /// Lane 16b: the most of each thing the model held after any op (the sequence fuzzer's
    /// generators must stay well inside the model's limits, so a limit never hides a bug).
    pub peak: crate::limits::Counts,
}

fn panic_message(p: Box<dyn std::any::Any + Send>) -> String {
    if let Some(s) = p.downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = p.downcast_ref::<String>() {
        s.clone()
    } else {
        "non-string panic".to_string()
    }
}

/// Invariants of any committed model.
pub fn check_model(m: &Model) -> Result<(), String> {
    m.validate().map_err(|e| format!("validate: {e}"))?;
    for (i, o) in m.objects() {
        if !o.is_watertight() {
            return Err(format!("object {i} is not watertight"));
        }
        let v = o.volume();
        if v.is_nan() || v <= 0.0 {
            return Err(format!("object {i} has non-positive volume {v}"));
        }
        // Severance by connectivity (lane 4): a solid that came apart is split into one
        // object per piece, so every committed object is exactly one piece.
        let pieces = o.piece_count();
        if pieces != 1 {
            return Err(format!(
                "object {i} has {pieces} pieces (it should have been severed)"
            ));
        }
    }
    let mesh = view_mesh(m).map_err(|e| format!("view mesh: {e}"))?;
    if mesh.indices.len() % 3 != 0 || mesh.face_ids.len() * 3 != mesh.indices.len() {
        return Err("render mesh index/face-id mismatch".into());
    }
    check_edge_flags(m, &mesh)?;
    check_looks(m, &mesh)?;
    check_cut_list(m)?;
    check_nesting(m)?;
    check_sections(m)
}

/// Every section plane's cut (lane 12) of any committed model: it never fails, it is
/// deterministic, its caps are closed simple rings with the material on the left (outers
/// counter-clockwise, holes clockwise, holes inside their outer, no point twice, no two
/// edges of a cap crossing), its area is the caps' sum, its outline has an edge per ring
/// edge (less those lying on another plane's cut), Create Group from Slice succeeds exactly
/// when a cap is representable, each half a plane and its flip keep is a closed surface
/// (lane 12c: its vector area cancels), the two halves add up to the solids it reaches, and
/// (lane 19c) every solid's caps are the cross-section of its own triangles.
pub fn check_sections(m: &Model) -> Result<(), String> {
    use glam::DVec2;
    for (id, s) in m.sections() {
        let cut = m
            .section_cut(id)
            .map_err(|e| format!("section {id}: the cut failed: {e}"))?;
        let again = m.section_cut(id).map_err(|e| e.to_string())?;
        if again != cut {
            return Err(format!("section {id}: the cut is not deterministic"));
        }
        let mut area = 0.0;
        for c in &cut.caps {
            // Simple rings (lane 12c): a ring through one point twice is two rings chained
            // through a pinch, which the cap must have split.
            for r in std::iter::once(&c.outer).chain(&c.holes) {
                let mut seen = std::collections::BTreeSet::new();
                if !r
                    .iter()
                    .all(|p| seen.insert((p[0].to_bits(), p[1].to_bits())))
                {
                    return Err(format!("section {id}: a cap ring passes a point twice"));
                }
            }
            // Lane 19c: and no two edges of a cap's rings cross (a ring and a hole that touch
            // meet at a corner of both, never with one running past the other's corner).
            let edges: Vec<(usize, usize, DVec2, DVec2)> = std::iter::once(&c.outer)
                .chain(&c.holes)
                .enumerate()
                .flat_map(|(k, r)| {
                    (0..r.len()).map(move |i| {
                        (
                            k,
                            i,
                            DVec2::from_array(r[i]),
                            DVec2::from_array(r[(i + 1) % r.len()]),
                        )
                    })
                })
                .collect();
            for (x, &(k1, i1, a, b)) in edges.iter().enumerate() {
                for &(k2, i2, p, q) in &edges[x + 1..] {
                    let n = if k1 == 0 {
                        c.outer.len()
                    } else {
                        c.holes[k1 - 1].len()
                    };
                    let next = k1 == k2 && ((i1 + 1) % n == i2 || (i2 + 1) % n == i1);
                    if !next && crate::sketch::proper_cross(a, b, p, q) {
                        return Err(format!(
                            "section {id}: cap edges cross (ring {k1} edge {i1}, ring {k2} edge {i2})"
                        ));
                    }
                }
            }
            let outer: Vec<DVec2> = c.outer.iter().map(|p| DVec2::from_array(*p)).collect();
            if outer.len() < 3 || !outer.iter().all(|p| p.is_finite()) {
                return Err(format!("section {id}: a cap's outer ring is degenerate"));
            }
            let a = sawhorse_tessellate::signed_area(&outer);
            if a <= 0.0 {
                return Err(format!(
                    "section {id}: a cap's outer ring is clockwise ({a})"
                ));
            }
            let mut sum = a;
            for h in &c.holes {
                let ring: Vec<DVec2> = h.iter().map(|p| DVec2::from_array(*p)).collect();
                let ha = sawhorse_tessellate::signed_area(&ring);
                if ha >= 0.0 {
                    return Err(format!("section {id}: a cap's hole is counter-clockwise"));
                }
                sum += ha;
            }
            if (sum - c.area).abs() > 1e-12 * (1.0 + sum.abs()) || c.area <= 0.0 {
                return Err(format!(
                    "section {id}: a cap's area {} is not its rings' {sum}",
                    c.area
                ));
            }
            area += c.area;
        }
        if (area - cut.area).abs() > 1e-12 * (1.0 + area.abs()) {
            return Err(format!("section {id}: the total area is not the caps' sum"));
        }
        let ring_edges: usize = cut
            .caps
            .iter()
            .map(|c| c.outer.len() + c.holes.iter().map(Vec::len).sum::<usize>())
            .sum();
        if cut.outline.len() > ring_edges {
            return Err(format!("section {id}: more outline edges than ring edges"));
        }
        // Lane 18: Create Group from Slice draws every representable cap and refuses none
        // (`section::representable`, the one rule); it says the cut is too thin only when
        // there are caps and none is representable, and that the plane cuts nothing only
        // when there are none. Sliced from the model's own context, as the app offers it.
        let mut sliced = m.clone();
        sliced.context = None;
        let slice = sliced.slice_to_group(id, None);
        let thin = !cut.caps.is_empty() && cut.caps.iter().all(|c| !c.representable);
        match (&slice, cut.caps.is_empty(), thin) {
            (Ok(_), false, false) => {}
            (Err(KernelError::Section(SectionError::NothingToSlice)), true, _) => {}
            (Err(KernelError::Section(SectionError::SliceTooThin)), false, true) => {}
            // Fix pass of lane 23: refused as too large only when some representable cap
            // does not fit the section's own frame (from which the slice would have drawn it).
            (Err(KernelError::Section(SectionError::SliceTooLarge)), false, false)
                if cut.caps.iter().filter(|c| c.representable).any(|c| {
                    c.outer.iter().any(|p| {
                        !crate::tolerance::in_bounds(p[0]) || !crate::tolerance::in_bounds(p[1])
                    })
                }) => {}
            _ => {
                return Err(format!(
                    "section {id}: Create Group from Slice gave {slice:?} for {} caps, {} representable",
                    cut.caps.len(),
                    cut.caps.iter().filter(|c| c.representable).count()
                ));
            }
        }
        // The two halves: kept(plane) + kept(flipped) = the volume of what it reaches.
        let mut flipped = m.clone();
        let k = crate::ids::from_public::<crate::ids::SectionId>(id);
        flipped.sections[k].normal = -s.normal;
        let (pa, pb) = (
            m.kept_part(id).map_err(|e| e.to_string())?,
            flipped.kept_part(id).map_err(|e| e.to_string())?,
        );
        let (a, b) = (pa.volume, pb.volume);
        let reached_objects: Vec<_> = m
            .objects()
            .into_iter()
            .filter(|(o, x)| {
                m.is_visible(*o)
                    && s.parent
                        .is_none_or(|p| m.path_of(x.member.parent).contains(&p))
            })
            .collect();
        let reached: f64 = reached_objects.iter().map(|(_, x)| x.volume()).sum();
        // Two measures of the whole. (1) Over its triangles: the cone over every triangle of
        // every face (the tessellation `Object::volume` sums) from the solid's box centre.
        // Since lane 23b's second fix pass the halves are the same cones over the same
        // triangles, each clipped to its side (KeptPart::volume): a triangle's kept and
        // cut-away pieces tile it through the same crossings, and the two caps are one set of
        // chords walked opposite ways, so the halves make this whole to rounding, whatever the
        // faces' bends, and no bend enters the check below. Lane 23b had taken the halves
        // over each kept face ring's fan and this whole over each whole ring's, which a bent
        // ring round a hole spans across the hole: a 700 m ring wall with two corners nudged
        // up a micrometre read 0.47 m3 over its tessellated 265.7 m3, beyond the twice-bend-
        // times-area slack lane 23b had added here (fuzz seed 20281103); both are gone.
        //
        // (2) Over the STORED planes (the divergence theorem on each face's 2D polygon, about
        // the same box centre c), the measure the kept volume was until lane 23b, held to the
        // tessellated volume: it ties every face's stored plane to the solid's own corners.
        // How far apart the two may be, face by face, for a face whose corners lie within
        // `bend` of its plane (the validator allows PLANARITY): its triangles and their
        // projection onto the plane enclose at most bend x its area between them; and the
        // projections of neighbouring faces do not meet (each moves the shared edge along
        // its own normal), so the projected faces leave a strip along every edge, at most
        // bend wide, through which the field (x - c) / 3 the theorem integrates flows: at
        // most bend x the face's perimeter x its farthest corner's distance from c / 3. So
        // the faces' planes may read the solid off by the sum over its faces of
        // bend x (area + perimeter x reach / 3), and no more.
        //
        // To lane 23b this allowed PLANARITY x the solids' area (fuzz seed 20261802,
        // 2026-10-12: a copy squashed to a quarter and stretched to 12 m had faces 5e-7 off
        // their planes and missed the tessellated volume by 3.4 ppm), about the world origin:
        // it left out the strips, which about a point far from a solid weigh in its distance.
        // A sliver of a 700 m circle, 3.8 mm across, had side faces whose stored normals
        // tilt 2.5e-6 rad off their corners' within 1e-8 m of them, and 700 m out its
        // 1.84e-6 m3 read 3.17e-6 (fuzz seed 20281207, snapping off; about its own centre it
        // reads 1.842745e-6 of 1.842747e-6). About the box centre the strips still weigh in
        // the size of the solid where its faces are long and thin: lane 23b's second fix
        // pass's ring wall 50 m across and 0.2 mm wide, one corner nudged up a micrometre,
        // read 0.012742 m3 over its planes and 0.011888 tessellated, which the strips bound
        // (`section_props::bent_ring_walls_cut_into_halves_that_make_their_volume`); its
        // faces' area times PLANARITY did not. A face flat to rounding (bend 0) is allowed
        // nothing beyond the 1e-6 floor.
        let mut area = 0.0;
        let mut by_planes = 0.0;
        let mut by_triangles = 0.0;
        // The same two measures over the objects that tessellate as closed solids (an open
        // mesh has no tessellated volume to hold its plane integral to).
        let (mut solid_planes, mut solid_tess, mut solid_strips) = (0.0, 0.0, 0.0);
        for (_, x) in &reached_objects {
            let b = x.brep();
            let (planes0, mut strips) = (by_planes, 0.0);
            let apex = crate::section::cone_apex(b);
            for (_, f) in b.faces() {
                let loops: Vec<Vec<_>> = f.loops().map(|l| b.loop_vertices(l)).collect();
                let mut signed = 0.0;
                let (mut bend, mut perimeter, mut reach) = (0.0f64, 0.0, 0.0f64);
                for l in &loops {
                    let corners: Vec<DVec3> = l.iter().map(|v| b.vertices[*v].pos).collect();
                    let ring: Vec<_> = corners.iter().map(|p| f.plane.to_local(*p)).collect();
                    signed += sawhorse_tessellate::signed_area(&ring);
                    for (i, p) in corners.iter().enumerate() {
                        bend = bend.max(f.plane.signed_distance(*p).abs());
                        perimeter += p.distance(corners[(i + 1) % corners.len()]);
                        reach = reach.max(p.distance(apex));
                    }
                }
                strips += bend * (signed.abs() + perimeter * (reach + bend) / 3.0);
                for t in crate::section::face_triangles(b, f, &loops) {
                    let [p, q, r] = t.map(|v| b.vertices[v].pos - apex);
                    by_triangles += p.dot(q.cross(r)) / 6.0;
                }
                area += signed.abs();
                by_planes += f.plane.normal.dot(f.plane.origin - apex) * signed / 3.0;
            }
            if let Ok(t) = x.tri_solid() {
                solid_planes += by_planes - planes0;
                solid_tess += t.volume();
                solid_strips += strips;
            }
        }
        // Watertight: each kept half (its faces clipped to the kept side, and its cap) is
        // a closed surface, so its vector area cancels (see KeptPart). A cap that is
        // missing, folded or turned the wrong way leaves its whole area here. Since lane 19c
        // the cut is closed by construction (`section::clip_solid`): the faces are clipped
        // along their own triangles by one distance per vertex, and the cap is laid from
        // exactly the chords their kept parts leave open, so along the normal the halves
        // close to rounding, and across it to within how far a chord's end sits off the
        // plane: a corner the tie rule puts on it is up to LENGTH_EPS (ON_FACE) off, so allow
        // twice that times the cut's length. Before lane 19c this also allowed the farthest
        // any corner sat off its face's plane times the cut's length (faces were cut along
        // their stored planes, so a bent face met the cap along chords up to its bend apart);
        // no face's bend enters the cut now, and the allowance no longer has it.
        let bend = reached_objects
            .iter()
            .flat_map(|(_, x)| {
                let b = x.brep();
                b.faces()
                    .flat_map(move |(_, f)| {
                        f.loops()
                            .flat_map(move |l| b.loop_points(l))
                            .map(move |p| f.plane.signed_distance(p).abs())
                    })
                    .collect::<Vec<f64>>()
            })
            .fold(0.0, f64::max);
        for (half, p) in [("kept", &pa), ("cut-away", &pb)] {
            let open = p.vector_area.length();
            let allowed = 1e-9 * (1.0 + p.area) + 2.0 * crate::tolerance::LENGTH_EPS * p.cap_length;
            if open > allowed {
                return Err(format!(
                    "section {id}: the {half} half is not closed (vector area {open} of {} m2; faces bend {bend}, cap {} m around)",
                    p.area, p.cap_length
                ));
            }
        }
        // Lane 19c: the caps are the cross-section of the solids' own triangles, worked out
        // here without the cut ([`cross_section`]), for every solid the plane reaches whose
        // caps no other active plane clips. The kept part's only face along the plane is the
        // cap, so the kept triangles' vector area along the normal is the cap's area; the
        // two can differ by rounding and by the cap's corners moving within its arrangement's
        // tolerance (far below a nanometre) along its rings.
        for (oid, x) in &reached_objects {
            if m.active_sections_over(x.member.parent)
                .iter()
                .any(|&other| other != id)
            {
                continue;
            }
            let Some((indep, surface)) = cross_section(x, s.origin, s.normal) else {
                continue;
            };
            let caps: Vec<&crate::section::Cap> =
                cut.caps.iter().filter(|c| c.object == *oid).collect();
            let shown: f64 = caps.iter().map(|c| c.area).sum();
            let around: f64 = caps
                .iter()
                .flat_map(|c| std::iter::once(&c.outer).chain(&c.holes))
                .map(|r| {
                    (0..r.len())
                        .map(|i| {
                            DVec2::from_array(r[i])
                                .distance(DVec2::from_array(r[(i + 1) % r.len()]))
                        })
                        .sum::<f64>()
                })
                .sum();
            let allowed =
                1e-9 * (1.0 + surface) + 2.0 * crate::tolerance::LENGTH_EPS * around + 1e-15;
            if (shown - indep).abs() > allowed {
                return Err(format!(
                    "section {id}: solid {oid}'s caps cover {shown} m2, its triangles clipped to the plane {indep} m2 (allowed {allowed})"
                ));
            }
        }
        // A face lying in the plane to within the merge distance but not exactly (a tilt
        // of a micrometre) is kept by the tie rule while the cap is exactly in the plane:
        // the two then differ by up to its area times that distance. So a half may come out
        // a little below zero, never by more than the solids' area times POINT_MERGE.
        let slack = crate::tolerance::POINT_MERGE * area + 1e-12;
        if (a + b - by_triangles).abs() > 1e-6 * (1.0 + by_triangles.abs())
            || a < -slack
            || b < -slack
        {
            return Err(format!(
                "section {id}: the halves kept {a} + {b} do not make the whole {by_triangles} (over its planes {by_planes}, tessellated {reached})"
            ));
        }
        if (solid_planes - solid_tess).abs() > 1e-6 * (1.0 + solid_tess) + solid_strips {
            return Err(format!(
                "section {id}: the solids it reaches measure {solid_planes} over their faces' planes but {solid_tess} tessellated (their bends allow {solid_strips})"
            ));
        }
    }
    Ok(())
}

/// The cross-section of solid `x` by the plane through `origin` with unit normal `normal`
/// (the side it points to kept), worked out without the cut (lane 19c): the solid's own
/// triangles (`Object::tri_solid`, the ones its volume is measured by), each clipped to the kept
/// side by its three corners' signed distances (the documented tie rule, restated: a corner
/// within LENGTH_EPS of the plane is on it, distance zero, and zero counts as kept), and the
/// vector area of what is kept (Newell, over its 3D corners and the crossings of its edges)
/// along the normal, summed. The kept part is a closed surface whose only face along the
/// plane is the cap, facing `-normal`, so the sum is the cap's area. It shares no code with
/// the cut. Returns the area and the solid's surface area; `None` for a solid that does not
/// triangulate (a committed solid always does).
pub fn cross_section(
    x: &crate::object::Object,
    origin: glam::DVec3,
    normal: glam::DVec3,
) -> Option<(f64, f64)> {
    let t = x.tri_solid().ok()?;
    let dist: Vec<f64> = t
        .positions
        .iter()
        .map(|p| {
            let d = (*p - origin).dot(normal);
            if d.abs() <= crate::tolerance::LENGTH_EPS {
                0.0
            } else {
                d
            }
        })
        .collect();
    let (mut area, mut surface) = (0.0, 0.0);
    for tri in &t.triangles {
        let c = tri.map(|i| i as usize);
        let p = c.map(|i| t.positions[i]);
        surface += 0.5 * (p[1] - p[0]).cross(p[2] - p[0]).length();
        let mut ring: Vec<glam::DVec3> = Vec::with_capacity(4);
        for k in 0..3 {
            let (a, b) = (c[k], c[(k + 1) % 3]);
            let (da, db) = (dist[a], dist[b]);
            if da >= 0.0 {
                ring.push(t.positions[a]);
            }
            // An edge from a corner above the plane to one below it crosses it once.
            if (da > 0.0 && db < 0.0) || (da < 0.0 && db > 0.0) {
                let (pa, pb) = (t.positions[a], t.positions[b]);
                ring.push(pa + (pb - pa) * (da / (da - db)));
            }
        }
        // About the ring's first corner (lane 22): the same vector area, with rounding
        // that scales with the triangle, not with its distance from the world origin (a
        // solid 7 km out lost 4e-9 m2 to products of its coordinates).
        let mut va = glam::DVec3::ZERO;
        for i in 1..ring.len().saturating_sub(1) {
            va += (ring[i] - ring[0]).cross(ring[i + 1] - ring[0]) * 0.5;
        }
        area += va.dot(normal);
    }
    Some((area, surface))
}

/// Soft, smooth and hidden edges (lane 15) of any committed model: every flag is 1 to 7
/// and sits on an edge that is there (a pair of faces that meet, a mesh's vertex pair); the
/// view carries one flag per edge segment and, only when an edge is smooth, a unit normal
/// per render vertex.
pub fn check_edge_flags(m: &Model, mesh: &crate::mesh::ViewMesh) -> Result<(), String> {
    use crate::edges::{ALL, SMOOTH};
    for (i, o) in m.objects() {
        let live: std::collections::BTreeSet<(u64, u64)> = o
            .brep()
            .edges()
            .filter_map(|(e, _)| o.edge_key(e))
            .collect();
        for (k, &f) in o.edge_flags() {
            if f == 0 || f & !ALL != 0 {
                return Err(format!("object {i}: edge flags {f} on {k:?}"));
            }
            if !live.contains(k) {
                return Err(format!(
                    "object {i}: a flag on faces {k:?} that do not meet"
                ));
            }
        }
    }
    for (i, lm) in m.meshes() {
        let mut live: std::collections::BTreeSet<(u32, u32)> =
            lm.edge_faces().into_keys().collect();
        live.extend(lm.lines.iter().map(|l| crate::edges::pair(l[0], l[1])));
        for (k, &f) in &lm.edge_flags {
            if f == 0 || f & !ALL != 0 || !live.contains(k) {
                return Err(format!("mesh {i}: edge flags {f} on {k:?}"));
            }
        }
    }
    if mesh.edge_flags.len() != mesh.edge_owner.len() {
        return Err("view mesh: not one edge flag per edge segment".into());
    }
    let smooth = mesh.edge_flags.iter().any(|f| f & SMOOTH != 0);
    if mesh.normals.is_empty() == smooth {
        return Err(format!(
            "view mesh: normals {} but smooth edges {smooth}",
            mesh.normals.len()
        ));
    }
    if !mesh.normals.is_empty() {
        if mesh.normals.len() != mesh.positions.len() {
            return Err("view mesh: not one normal per render vertex".into());
        }
        for n in mesh.normals.chunks(3) {
            let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            if !(0.999..=1.001).contains(&l) {
                return Err(format!("view mesh: a normal of length {l}"));
            }
        }
    }
    Ok(())
}

/// The nesting (lane 9) of any committed model: with both algorithms, everything and the
/// drawn pieces only, it never panics, it is deterministic, and it keeps every invariant
/// of [`check_nesting_of`].
pub fn check_nesting(m: &Model) -> Result<(), String> {
    use crate::cutlist::CutOptions;
    use crate::nesting::NestOptions;
    use crate::stock::NestAlgorithm;
    let runs = [
        (false, Some(NestAlgorithm::Guillotine)),
        (false, Some(NestAlgorithm::Maxrects)),
        (true, None),
    ];
    for (visible_only, algorithm) in runs {
        let opts = NestOptions {
            visible_only,
            algorithm,
        };
        let n = catch_unwind(AssertUnwindSafe(|| m.nest(&opts)))
            .map_err(|p| format!("nesting panicked: {}", panic_message(p)))?;
        if m.nest(&opts).hash != n.hash {
            return Err("nesting: not deterministic".into());
        }
        let list = m.cut_list(&CutOptions {
            visible_only,
            ..CutOptions::default()
        });
        check_nesting_of(&list, &n).map_err(|e| format!("nesting ({opts:?}): {e}"))?;
    }
    Ok(())
}

/// #56, for the checker: whether a part's stock is said, by the part or by its material's
/// default (a wider test than the kernel's, which ignores a default of the wrong kind or
/// thickness, so the checks that rest on it are looser there, never wrongly strict).
fn stock_said(row: &crate::cutlist::CutRow, n: &crate::nesting::Nesting) -> bool {
    row.stock_set
        || row
            .material
            .as_deref()
            .is_some_and(|m| n.library.default_for(m).is_some())
}

/// #49, #56, for the checker: how many strips board `b` glues the part from, worked out
/// apart from the kernel: the least count, trying each, whose filler the board holds, at
/// most `MAX_GLUE_STRIPS`; `None` when it cannot, or when the narrowest strip (after a
/// filler under the minimum is made equal with the strip before it) is under the kerf or
/// `MIN_GLUE_FILLER`. Lane 42's fix pass: each count's filler is worked out as the kernel
/// works it out, so the two agree to the last bit on a boundary.
fn glue_count(
    row: &crate::cutlist::CutRow,
    b: &crate::stock::StockDef,
    trim: f64,
    joint: f64,
    kerf: f64,
    min_strip: Option<f64>,
) -> Option<usize> {
    use crate::cutlist::Grain;
    use crate::nesting::{EPS, MAX_GLUE_STRIPS, MIN_GLUE_FILLER, glue_minimum};
    let (w, l) = (row.size[1], row.size[2]);
    let (bl, bh) = (b.length - 2.0 * trim, b.width);
    // Written as what must hold, so a NaN length or width glues nothing.
    let glues = b.kind == crate::stock::StockKind::Board
        && !row.sheet
        && row.grain != Grain::Width
        && l > EPS
        && l <= bl + EPS
        && w > bh + EPS
        && bh > joint + EPS;
    if !glues {
        return None;
    }
    let (k, filler) = (2..=MAX_GLUE_STRIPS)
        .map(|k| (k, w + (k - 1) as f64 * joint - (k - 1) as f64 * bh))
        .find(|&(_, filler)| filler <= bh + EPS)?;
    let narrowest = if filler < glue_minimum(bh, min_strip) {
        0.5 * (bh + filler)
    } else {
        filler
    };
    (narrowest >= kerf.max(MIN_GLUE_FILLER) - EPS).then_some(k)
}

/// Every invariant of a nesting of `list`: each counted piece is placed or reported exactly
/// once (pieces in = placed + unplaced), as its own item; a placement is the part's width
/// and length, turned only when the grain allows, inside the usable area of its stock, of
/// a thickness the stock covers; no two placements overlap and every two are a kerf apart;
/// no cut crosses a part; areas, efficiency and totals add up; a guillotine or board layout
/// comes apart in straight cuts, which is checked by making the cuts (not taken from the
/// nesting's own flag); a part reported too large or grain-bound really is, and with a saw
/// set (`overflow`) fits none of the saw's sheets either; a piece is its library stock, its
/// usable area that stock inside its trim, and on the saw exactly when it is one of the
/// saw's sheets. Kept together ([`check_blocks`]): each block placed whole on one piece, in
/// order, a kerf apart, lined up, running the way it says against the grain, or every part
/// of it reported; one reported too large as a block really is.
pub fn check_nesting_of(
    list: &crate::cutlist::CutList,
    n: &crate::nesting::Nesting,
) -> Result<(), String> {
    use crate::cutlist::Grain;
    use crate::nesting::{
        CutDir, EPS, MAX_GLUE_STRIPS, MIN_GLUE_FILLER, UnplacedReason, effective_trim, glue_minimum,
    };
    use crate::stock::{
        NestAlgorithm, SHEET_THICKNESS_SLACK, STOCK_EPSILON, SawOverflow, StockDef, StockGrain,
        StockKind,
    };
    use std::collections::BTreeSet;
    // Scrap and test cuts: checked against the list as the nester saw it (sheet parts free to
    // turn, none kept together). Thickness, fit, overlap and spacing are checked as ever.
    let mixed;
    let list = if n.settings.mix {
        mixed = crate::nesting::mix_list(list);
        &mixed
    } else {
        list
    };
    // The saw's settings for a stock it cuts (`overflow`): a sheet of the saw's footprint
    // that is not the router's, with both set.
    let saw_of = |s: &StockDef| -> Option<SawOverflow> {
        let (fp, o) = (n.settings.sheet_size?, n.settings.overflow?);
        (s.kind == StockKind::Sheet && o.sheet_size.matches(s) && !fp.matches(s)).then_some(o)
    };
    // A stock of a part's thickness: a sheet within 1/16 in, a board at least as thick.
    let covers = |s: &StockDef, t: f64| match s.kind {
        StockKind::Sheet => (s.thickness - t).abs() <= SHEET_THICKNESS_SLACK + STOCK_EPSILON,
        StockKind::Board => s.thickness >= t - STOCK_EPSILON,
    };
    // Whether a part fits a stock inside `trim`: (the way its grain allows, either way).
    let sits = |row: &crate::cutlist::CutRow, s: &StockDef, trim: f64| -> (bool, bool) {
        let (uw, uh) = match s.kind {
            StockKind::Sheet => (s.length - 2.0 * trim, s.width - 2.0 * trim),
            StockKind::Board => (s.length - 2.0 * trim, s.width),
        };
        let holds = |dx: f64, dy: f64| dx <= uw + EPS && dy <= uh + EPS;
        let (w, l) = (row.size[1], row.size[2]);
        let free = s.grain == StockGrain::None || row.grain == Grain::None;
        let allowed = if free {
            holds(l, w) || holds(w, l)
        } else if row.grain == Grain::Width {
            holds(w, l)
        } else {
            holds(l, w)
        };
        (allowed, holds(l, w) || holds(w, l))
    };
    let counted = |row: &crate::cutlist::CutRow| -> Vec<crate::nodes::Item> {
        row.occurrences
            .iter()
            .filter(|o| !list.visible_only || o.visible)
            .map(|o| o.item)
            .collect()
    };
    let mut want = BTreeSet::new();
    for (ri, row) in list.rows.iter().enumerate() {
        // A row dropped from the list is never nested (lane 15).
        if !row.included {
            continue;
        }
        for c in 1..=counted(row).len() {
            want.insert((ri, c));
        }
    }
    let mut seen = BTreeSet::new();
    // #49: the strips of each glued part, (row, copy) -> (strip, of, width, piece's stock).
    type Strips = Vec<(usize, usize, f64, String)>;
    let mut strips: std::collections::BTreeMap<(usize, usize), Strips> =
        std::collections::BTreeMap::new();
    let kerf = n.settings.kerf;
    let close = |a: f64, b: f64| (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0);
    let mut placed = 0;
    for (pi, p) in n.pieces.iter().enumerate() {
        let bad = |what: String| Err(format!("piece {} ({}): {what}", p.index, p.stock));
        if p.index != pi + 1 || p.placements.is_empty() {
            return bad("numbered wrong or empty".into());
        }
        // A piece is its library stock, whole.
        let Some((_, stock)) = n.library.find(&p.stock) else {
            return bad("names a stock the library does not have".into());
        };
        if !(stock.name == p.stock
            && stock.kind == p.kind
            && stock.length == p.length
            && stock.width == p.width
            && stock.thickness == p.thickness
            && stock.grain == p.grain)
        {
            return bad("is not its library stock".into());
        }
        // The saw's sheets (`overflow`), and only they, are on the saw: with its kerf and
        // trim, and always coming apart in straight cuts. Every other piece has the
        // settings'.
        let saw = saw_of(stock);
        if p.saw != saw.is_some() {
            return bad(if p.saw {
                "on the saw but not one of the saw's sheets".into()
            } else {
                "one of the saw's sheets but not on the saw".into()
            });
        }
        let (kerf, trim) = match saw {
            Some(o) => (o.kerf, effective_trim(o.trim, o.kerf)),
            None => (kerf, effective_trim(n.settings.trim, kerf)),
        };
        if !(p.kerf == kerf && p.trim == trim) {
            return bad(if p.saw {
                "kerf or trim is not the saw's".into()
            } else {
                "kerf or trim is not the settings'".into()
            });
        }
        if p.saw && !p.guillotine {
            return bad("a saw's sheet does not come apart in straight cuts".into());
        }
        // The usable area is the stock inside its trim: every edge of a sheet, the two ends
        // of a board.
        let inside = match p.kind {
            StockKind::Sheet => [trim, trim, p.length - trim, p.width - trim],
            StockKind::Board => [trim, 0.0, p.length - trim, p.width],
        };
        if p.usable
            .iter()
            .zip(inside)
            .any(|(a, b)| !a.is_finite() || (a - b).abs() > EPS)
        {
            return bad("its usable area is not the stock inside its trim".into());
        }
        let [x0, y0, x1, y1] = p.usable;
        for (k, q) in p.placements.iter().enumerate() {
            let row = list
                .rows
                .get(q.row)
                .ok_or_else(|| format!("piece {}: no row {}", p.index, q.row))?;
            if let Some(st) = q.strip {
                // A strip: the part's length along the board, a strip's width across it.
                if p.kind != StockKind::Board || row.sheet {
                    return bad(format!("{} is a strip off a sheet", q.tag));
                }
                // A strip has a width: positive, and not NaN.
                if q.turned || q.dx != row.size[2] || q.dy.is_nan() || q.dy <= 0.0 {
                    return bad(format!("{} is not a strip of its part", q.tag));
                }
                strips.entry((q.row, q.copy)).or_default().push((
                    st.n,
                    st.of,
                    q.dy,
                    p.stock.clone(),
                ));
            } else if !seen.insert((q.row, q.copy)) {
                return bad(format!("{} placed twice", q.tag));
            }
            if row.uncounted.is_some() {
                return bad(format!("{} is counted nowhere but placed", q.tag));
            }
            if counted(row).get(q.copy.wrapping_sub(1)) != Some(&q.item) {
                return bad(format!("{} is not its row's piece", q.tag));
            }
            let (w, l) = (row.size[1], row.size[2]);
            let dims_ok = if q.strip.is_some() {
                true
            } else if q.turned {
                q.dx == w && q.dy == l
            } else {
                q.dx == l && q.dy == w
            };
            if !dims_ok || !(q.x.is_finite() && q.y.is_finite()) {
                return bad(format!("{} is not its part's width and length", q.tag));
            }
            let along_grain = p.grain == StockGrain::Length && row.grain != Grain::None && w != l;
            if along_grain && q.turned != (row.grain == Grain::Width) {
                return bad(format!("{}'s grain is across the stock's", q.tag));
            }
            if q.x < x0 - EPS || q.y < y0 - EPS || q.x + q.dx > x1 + EPS || q.y + q.dy > y1 + EPS {
                return bad(format!("{} is outside the usable area", q.tag));
            }
            let t = row.size[0];
            let thick_ok = match p.kind {
                StockKind::Sheet => {
                    (p.thickness - t).abs() <= SHEET_THICKNESS_SLACK + STOCK_EPSILON
                }
                StockKind::Board => p.thickness >= t - STOCK_EPSILON,
            };
            if !thick_ok {
                return bad(format!("{} is not this stock's thickness", q.tag));
            }
            for r in &p.placements[k + 1..] {
                let apart = q.x + q.dx + kerf <= r.x + EPS
                    || r.x + r.dx + kerf <= q.x + EPS
                    || q.y + q.dy + kerf <= r.y + EPS
                    || r.y + r.dy + kerf <= q.y + EPS;
                if !apart {
                    return bad(format!(
                        "{} and {} overlap or are closer than the kerf",
                        q.tag, r.tag
                    ));
                }
            }
        }
        // No cut crosses a part.
        for c in &p.cuts {
            if c.n == 0 || !(c.at.is_finite() && c.from <= c.to + EPS) {
                return bad(format!("cut {} is malformed", c.n));
            }
            for q in &p.placements {
                let (span_lo, span_hi, lo, hi) = match c.dir {
                    CutDir::Rip => (q.x, q.x + q.dx, q.y, q.y + q.dy),
                    CutDir::Crosscut => (q.y, q.y + q.dy, q.x, q.x + q.dx),
                };
                let on_line = span_hi > c.from + EPS && span_lo < c.to - EPS;
                let crosses = hi > c.at + EPS && lo < c.at + kerf - EPS;
                if on_line && crosses {
                    return bad(format!("cut {} crosses {}", c.n, q.tag));
                }
            }
        }
        if p.cuts
            .iter()
            .enumerate()
            .any(|(k, c)| c.n as usize != k + 1)
        {
            return bad("cuts are not numbered in order".into());
        }
        let area: f64 = p.placements.iter().map(|q| q.dx * q.dy).sum();
        if !close(area, p.parts_area)
            || !close(p.stock_area, p.length * p.width)
            || !close(p.waste_area, p.stock_area - p.parts_area)
            || !close(p.efficiency, p.parts_area / p.stock_area)
            || p.efficiency > 1.0 + 1e-9
        {
            return bad("areas or efficiency do not add up".into());
        }
        if !p.guillotine && (n.algorithm == NestAlgorithm::Guillotine || p.kind == StockKind::Board)
        {
            return bad("a guillotine or board layout does not come apart in straight cuts".into());
        }
        // A piece said to come apart does: its cuts, made in order, leave every part an
        // offcut of its own size. (Parts of no size have no offcut to be; a model's cut list
        // never counts one.)
        if p.guillotine
            && p.placements
                .iter()
                .all(|q| q.dx > CUT_SLACK && q.dy > CUT_SLACK)
            && let Err(e) = cuts_free_every_part(p)
        {
            return bad(e);
        }
        placed += p
            .placements
            .iter()
            .filter(|q| q.strip.is_none_or(|s| s.n == 1))
            .count();
    }
    // #49: every glued part is strips 1..=of, each once, all off one stock: full-width
    // strips of that board and one filler no wider, their widths the part's width plus a
    // joint loss per joint; and listed among the glue-ups with exactly those widths. #56: a
    // filler under the minimum (the smaller of 1 1/2 in and a quarter of the board) and the
    // full strip before it are two equal strips instead, so no strip is under the minimum.
    let joint = n.settings.joint_loss;
    for (&(row_i, copy), v) in &mut strips {
        let row = &list.rows[row_i];
        v.sort_by_key(|s| s.0);
        let of = v[0].1;
        let numbers: Vec<usize> = v.iter().map(|s| s.0).collect();
        if of < 2 || v.iter().any(|s| s.1 != of) || numbers != (1..=of).collect::<Vec<_>>() {
            return Err(format!(
                "part {} {copy}: strips {numbers:?} of {of}",
                row_i + 1
            ));
        }
        if v.iter().any(|s| s.3 != v[0].3) {
            return Err(format!(
                "part {} {copy}: strips off different stock",
                row_i + 1
            ));
        }
        let board = n
            .library
            .find(&v[0].3)
            .ok_or_else(|| format!("part {} {copy}: strips name a missing stock", row_i + 1))?
            .1;
        let filler = row.size[1] + (of - 1) as f64 * joint - (of - 1) as f64 * board.width;
        let min = glue_minimum(board.width, n.settings.min_strip);
        let mut want = vec![board.width; of - 1];
        want.push(filler);
        if filler < min {
            let half = 0.5 * (board.width + filler);
            want[of - 2] = half;
            want[of - 1] = half;
        }
        let as_planned = v.iter().zip(&want).all(|(s, w)| close(s.2, *w));
        let narrowest = v.iter().map(|s| s.2).fold(f64::INFINITY, f64::min);
        let total: f64 = v.iter().map(|s| s.2).sum();
        // Lane 42: never more than MAX_GLUE_STRIPS strips, never a strip narrower than the
        // kerf or MIN_GLUE_FILLER; #56: nor than the minimum.
        if !as_planned
            || !(filler > joint - EPS && filler <= board.width + EPS)
            || narrowest < kerf.max(MIN_GLUE_FILLER) - EPS
            || narrowest < min - EPS
            || of > MAX_GLUE_STRIPS
            || !close(total, row.size[1] + (of - 1) as f64 * joint)
            || row.size[1] <= board.width + EPS
        {
            return Err(format!(
                "part {} {copy}: strips {:?} do not glue up to {} on {}",
                row_i + 1,
                v.iter().map(|s| s.2).collect::<Vec<_>>(),
                row.size[1],
                board.name
            ));
        }
        let listed = n
            .glue_ups
            .iter()
            .filter(|g| g.row == row_i && g.copy == copy)
            .collect::<Vec<_>>();
        if listed.len() != 1
            || listed[0].stock != board.name
            || listed[0].widths != v.iter().map(|s| s.2).collect::<Vec<_>>()
        {
            return Err(format!(
                "part {} {copy}: glue-up not listed as placed",
                row_i + 1
            ));
        }
        // #56: a part whose stock is not said is glued from a board of its thickness that
        // takes the fewest strips.
        let trim = effective_trim(n.settings.trim, kerf);
        if !stock_said(row, n)
            && n.library.stocks.iter().any(|b| {
                b.kind == StockKind::Board
                    && b.thickness == board.thickness
                    && glue_count(row, b, trim, joint, kerf, n.settings.min_strip)
                        .is_some_and(|k| k < of)
            })
        {
            return Err(format!(
                "part {} {copy}: glued from {of} strips of {} where another board takes fewer",
                row_i + 1,
                board.name
            ));
        }
        if !seen.insert((row_i, copy)) {
            return Err(format!(
                "part {} {copy}: placed whole and as strips",
                row_i + 1
            ));
        }
    }
    if n.glue_ups.len() != strips.len() {
        return Err("a glue-up is listed with no strips placed".into());
    }
    for u in &n.unplaced {
        let row = list
            .rows
            .get(u.row)
            .ok_or_else(|| format!("unplaced: no row {}", u.row))?;
        if !seen.insert((u.row, u.copy)) {
            return Err(format!(
                "{} is placed and reported, or reported twice",
                u.tag
            ));
        }
        if counted(row).get(u.copy.wrapping_sub(1)) != Some(&u.item) {
            return Err(format!("unplaced {} is not its row's piece", u.tag));
        }
        // Lane 15 fixes: a flat face or an open piece thicker than any board is reported
        // as exactly that, and nothing else is.
        let says = row.uncounted.map(UnplacedReason::from);
        let reason_uncounted = u.reason.is_uncounted();
        if says.is_some() != reason_uncounted || says.is_some_and(|r| r != u.reason) {
            return Err(format!(
                "unplaced {} reported {:?}, its row says {:?}",
                u.tag, u.reason, row.uncounted
            ));
        }
        if let (Some(name), UnplacedReason::TooLarge | UnplacedReason::Grain) = (&u.stock, u.reason)
        {
            let s = n
                .library
                .find(name)
                .ok_or_else(|| format!("unplaced {} names a missing stock", u.tag))?
                .1;
            // Inside the trim the stock is cut with: the saw's on a saw's sheet.
            let trim = saw_of(s).map_or(effective_trim(n.settings.trim, kerf), |o| {
                effective_trim(o.trim, o.kerf)
            });
            let (fits_allowed, fits_any) = sits(row, s, trim);
            // #49: a board part too wide but not too long, grain along, is glued up.
            let joint = n.settings.joint_loss;
            // Lane 42: and only when the least count that covers it, found by trying each,
            // is at most MAX_GLUE_STRIPS with a filler no narrower than the kerf or 1 mm.
            // The fix pass: a part of no length (1 nm or less) is never glued, and each
            // count's filler is worked out as the kernel works it out, so the two agree to
            // the last bit on a boundary. #56: the refusals are on the narrowest strip, after
            // a filler under the minimum is made equal with the strip before it.
            let glues_on = |b: &crate::stock::StockDef| {
                glue_count(row, b, trim, joint, kerf, n.settings.min_strip).is_some()
            };
            // #56: a part whose stock is not said (by the part or its material's default) is
            // too large only when no board of that thickness glues it.
            let said = stock_said(row, n);
            let gluable = glues_on(s)
                || (!said
                    && n.library.stocks.iter().any(|b| {
                        b.kind == StockKind::Board && b.thickness == s.thickness && glues_on(b)
                    }));
            let ok = !gluable
                && match u.reason {
                    UnplacedReason::TooLarge => !fits_any,
                    _ => fits_any && !fits_allowed,
                };
            if !ok {
                return Err(format!("{} reported {:?} but it is not", u.tag, u.reason));
            }
            // With a saw set (`overflow`): a sheet part reported against the router's sheet
            // fits none of the saw's sheets of its thickness either, or it would be on one.
            // When the router's sheet is one the part named, or its material's default, only
            // a saw's sheet of that sheet's thickness and grain would have done.
            let said = row.material.as_deref().and_then(|m| {
                let named = n.library.find(m).filter(|_| row.stock_set);
                let default = || {
                    let d = n.library.find(n.library.default_for(m)?)?;
                    ((d.1.kind == StockKind::Sheet) == row.sheet && covers(d.1, row.size[0]))
                        .then_some(d)
                };
                named.or_else(default).map(|(_, d)| d)
            });
            let alike = |c: &StockDef| {
                said.is_none_or(|d| {
                    c.grain == d.grain && (c.thickness - d.thickness).abs() <= STOCK_EPSILON
                })
            };
            if row.sheet
                && s.kind == StockKind::Sheet
                && n.settings.sheet_size.is_some_and(|fp| fp.matches(s))
                && let Some(c) = n.library.stocks.iter().find(|c| {
                    saw_of(c).is_some_and(|o| {
                        covers(c, row.size[0])
                            && alike(c)
                            && sits(row, c, effective_trim(o.trim, o.kerf)).0
                    })
                })
            {
                return Err(format!(
                    "{} reported {:?} on {} but the saw's {} takes it",
                    u.tag, u.reason, s.name, c.name
                ));
            }
        }
        // A sheet part with no stock: no sheet of its thickness, of the footprint asked for
        // (any, when none is) or of the saw's.
        if u.reason == UnplacedReason::NoStock
            && row.sheet
            && let Some(c) = n.library.stocks.iter().find(|c| {
                c.kind == StockKind::Sheet
                    && covers(c, row.size[0])
                    && (n.settings.sheet_size.is_none_or(|fp| fp.matches(c)) || saw_of(c).is_some())
            })
        {
            return Err(format!(
                "{} reported no stock but {} is a sheet of its thickness",
                u.tag, c.name
            ));
        }
    }
    if seen != want {
        return Err(format!(
            "pieces in {} but placed or reported {}",
            want.len(),
            seen.len()
        ));
    }
    check_blocks(list, n)?;
    let t = &n.totals;
    let sheets = n
        .pieces
        .iter()
        .filter(|p| p.kind == StockKind::Sheet)
        .count();
    let boards = n.pieces.len() - sheets;
    if t.parts_in != want.len()
        || t.placed != placed
        || t.unplaced != n.unplaced.len()
        || t.parts_in != t.placed + t.unplaced
        || t.sheets != sheets
        || t.boards != boards
        || t.groups.iter().map(|g| g.count).sum::<usize>() != n.pieces.len()
        || t.groups.iter().map(|g| g.parts).sum::<usize>() != placed
        || !close(t.parts_area, n.pieces.iter().map(|p| p.parts_area).sum())
        || !close(t.stock_area, n.pieces.iter().map(|p| p.stock_area).sum())
        || t.efficiency > 1.0 + 1e-9
    {
        return Err("totals do not add up".into());
    }
    Ok(())
}

/// Kept together: every block of `list` (the parts of one key in one holder, in index order)
/// is placed whole on one piece, each part saying its place, a kerf apart to 1 nm, lined up
/// on its near edge, all their grain one way, running along it (`along`) or across it
/// (`across`); or every part of it is reported, saying its place, a part's own reason or the
/// block's. A block reported too large is larger than the stock named, as one piece, the way
/// its grain lets it lie, and with a saw set no saw's sheet like it takes it. A part placed
/// or reported as in a block is one. Part of [`check_nesting_of`]; on its own, for a test to
/// see that this check, and not another, catches a block that is not one.
pub fn check_blocks(
    list: &crate::cutlist::CutList,
    n: &crate::nesting::Nesting,
) -> Result<(), String> {
    use crate::cutlist::{Grain, Stack, Together};
    use crate::nesting::{EPS, InBlock, UnplacedReason, effective_trim};
    use crate::stock::{STOCK_EPSILON, StockGrain, StockKind};
    use std::collections::BTreeMap;
    type Member<'a> = (usize, usize, &'a Together);
    // Where each whole part is: (piece index, placement); a strip is never in a block.
    let at: BTreeMap<(usize, usize), (usize, &crate::nesting::Placement)> = n
        .pieces
        .iter()
        .enumerate()
        .flat_map(|(pi, p)| p.placements.iter().map(move |q| (pi, q)))
        .filter(|(_, q)| q.strip.is_none())
        .map(|(pi, q)| ((q.row, q.copy), (pi, q)))
        .collect();
    let mut blocks: BTreeMap<(String, Option<u64>), Vec<Member>> = BTreeMap::new();
    for (ri, row) in list.rows.iter().enumerate() {
        let Some(t) = row.together.as_ref().filter(|_| row.included) else {
            continue;
        };
        let counted = row
            .occurrences
            .iter()
            .filter(|o| !list.visible_only || o.visible);
        for (ci, o) in counted.enumerate() {
            blocks
                .entry((t.key.clone(), o.holder))
                .or_default()
                .push((ri, ci + 1, t));
        }
    }
    let reported: BTreeMap<(usize, usize), &crate::nesting::Unplaced> =
        n.unplaced.iter().map(|u| ((u.row, u.copy), u)).collect();
    let mut members = 0;
    for ((key, _), mut ms) in blocks {
        ms.sort_by_key(|&(r, c, t)| (t.index, r, c));
        let of = ms.len();
        members += of;
        let says = |k: usize, t: &Together| InBlock {
            key: key.clone(),
            index: t.index,
            n: k + 1,
            of,
            stack: t.stack,
        };
        let placed: Vec<_> = ms.iter().filter_map(|&(r, c, _)| at.get(&(r, c))).collect();
        if !placed.is_empty() && placed.len() != of {
            return Err(format!(
                "block {key:?} split: {} of {of} parts placed",
                placed.len()
            ));
        }
        if placed.is_empty() {
            let us: Vec<_> = ms
                .iter()
                .map(|&(r, c, _)| reported.get(&(r, c)).copied())
                .collect::<Option<_>>()
                .ok_or_else(|| format!("block {key:?}: a part neither placed nor reported"))?;
            for (k, (u, &(_, _, t))) in us.iter().zip(&ms).enumerate() {
                if u.together.as_ref() != Some(&says(k, t)) {
                    return Err(format!("{} does not say its place in block {key:?}", u.tag));
                }
            }
            let large: Vec<_> = us
                .iter()
                .filter(|u| u.reason == UnplacedReason::TogetherTooLarge)
                .collect();
            if large.is_empty() {
                continue;
            }
            // Too large as a block: all of it, against one stock, which it does not fit.
            let name = large[0].stock.clone().unwrap_or_default();
            if large.len() != of || large.iter().any(|u| u.stock.as_deref() != Some(&name)) {
                return Err(format!("block {key:?} is too large only in part"));
            }
            let (_, s) = n
                .library
                .find(&name)
                .ok_or_else(|| format!("block {key:?} is too large for a missing stock"))?;
            let fits = |s: &crate::stock::StockDef| {
                let saw = n
                    .settings
                    .sheet_size
                    .zip(n.settings.overflow)
                    .filter(|(fp, o)| {
                        s.kind == StockKind::Sheet && o.sheet_size.matches(s) && !fp.matches(s)
                    })
                    .map(|(_, o)| o);
                let (kerf, trim) = match saw {
                    Some(o) => (o.kerf, effective_trim(o.trim, o.kerf)),
                    None => (
                        n.settings.kerf,
                        effective_trim(n.settings.trim, n.settings.kerf),
                    ),
                };
                let (uw, uh) = match s.kind {
                    StockKind::Sheet => (s.length - 2.0 * trim, s.width - 2.0 * trim),
                    StockKind::Board => (s.length - 2.0 * trim, s.width),
                };
                let lies: Vec<(f64, f64)> = ms
                    .iter()
                    .map(|&(r, _, _)| {
                        let row = &list.rows[r];
                        let (w, l) = (row.size[1], row.size[2]);
                        let grained = s.grain != StockGrain::None && row.grain != Grain::None;
                        if grained && row.grain == Grain::Width {
                            (w, l)
                        } else {
                            (l, w)
                        }
                    })
                    .collect();
                let free = ms.iter().all(|&(r, _, _)| {
                    s.grain == StockGrain::None || list.rows[r].grain == Grain::None
                });
                let gaps = (of - 1) as f64 * kerf;
                let (dx, dy) = match ms[0].2.stack {
                    Stack::Along => (
                        lies.iter().map(|l| l.0).sum::<f64>() + gaps,
                        lies.iter().map(|l| l.1).fold(0.0, f64::max),
                    ),
                    Stack::Across => (
                        lies.iter().map(|l| l.0).fold(0.0, f64::max),
                        lies.iter().map(|l| l.1).sum::<f64>() + gaps,
                    ),
                };
                // 1 nm per part of slack: the kernel adds the offsets one by one.
                let e = EPS * (of as f64 + 1.0);
                let holds = |a: f64, b: f64| a <= uw + e && b <= uh + e;
                holds(dx, dy) || (free && holds(dy, dx))
            };
            if fits(s) {
                return Err(format!(
                    "block {key:?} reported too large for {name} but fits it"
                ));
            }
            if let (Some(fp), Some(o)) = (n.settings.sheet_size, n.settings.overflow)
                && s.kind == StockKind::Sheet
                && fp.matches(s)
                && let Some(c) = n.library.stocks.iter().find(|c| {
                    c.kind == StockKind::Sheet
                        && o.sheet_size.matches(c)
                        && !fp.matches(c)
                        && c.grain == s.grain
                        && (c.thickness - s.thickness).abs() <= STOCK_EPSILON
                        && fits(c)
                })
            {
                return Err(format!(
                    "block {key:?} reported too large for {name} but the saw's {} takes it",
                    c.name
                ));
            }
            continue;
        }
        let piece = placed[0].0;
        let kerf = n.pieces[piece].kerf;
        // Each part in order, its grain's way on the stock: along x or not.
        let mut grain_x = None;
        let mut axis_x = None;
        let mut last: Option<&crate::nesting::Placement> = None;
        for (k, &(r, c, t)) in ms.iter().enumerate() {
            let (pi, q) = at[&(r, c)];
            if pi != piece {
                return Err(format!("block {key:?} split between pieces"));
            }
            if q.together.as_ref() != Some(&says(k, t)) {
                return Err(format!("{} does not say its place in block {key:?}", q.tag));
            }
            if t.stack != ms[0].2.stack {
                return Err(format!("block {key:?} placed though it runs two ways"));
            }
            // On stock with no grain, or for a part with none, its length is its grain (the
            // way the kernel lays it in the block).
            let grained =
                n.pieces[piece].grain != StockGrain::None && list.rows[r].grain != Grain::None;
            let gx = if grained && list.rows[r].grain == Grain::Width {
                q.turned
            } else {
                !q.turned
            };
            if *grain_x.get_or_insert(gx) != gx {
                return Err(format!("block {key:?}: grain not lined up at {}", q.tag));
            }
            if let Some(p) = last {
                let near = |a: f64, b: f64| (a - b).abs() <= EPS;
                let x_next = near(q.x, p.x + p.dx + kerf) && near(q.y, p.y);
                let y_next = near(q.y, p.y + p.dy + kerf) && near(q.x, p.x);
                if x_next == y_next {
                    return Err(format!(
                        "block {key:?}: {} is not a kerf on from {}",
                        q.tag, p.tag
                    ));
                }
                if *axis_x.get_or_insert(x_next) != x_next {
                    return Err(format!("block {key:?} turns a corner at {}", q.tag));
                }
            }
            last = Some(q);
        }
        if let (Some(gx), Some(ax)) = (grain_x, axis_x) {
            let along = ms[0].2.stack == Stack::Along;
            if (gx == ax) != along {
                return Err(format!(
                    "block {key:?} runs {} its grain, not {:?}",
                    if gx == ax { "along" } else { "across" },
                    ms[0].2.stack
                ));
            }
        }
    }
    // Nothing else says it is in a block.
    let said = at.values().filter(|(_, q)| q.together.is_some()).count()
        + n.unplaced.iter().filter(|u| u.together.is_some()).count();
    if said != members {
        return Err(format!(
            "{said} parts say they are in a block, {members} are"
        ));
    }
    Ok(())
}

/// Slack when making a piece's cuts ([`cuts_free_every_part`]): a part may sit 1 nm past
/// its free rectangle and a cut 1 nm into a kerf, so twice that and floating-point noise.
const CUT_SLACK: f64 = 4.0 * crate::nesting::EPS;

/// Make a piece's cuts in order on its stock, each across every offcut its kerf passes
/// through, and say whether every part ends as an offcut of exactly its own size. That is
/// what `guillotine: true` promises, checked from the cut list alone: a cut that stops
/// inside an offcut holding a part, a part left joined to another or to waste, or cut into,
/// fails.
pub(crate) fn cuts_free_every_part(p: &crate::nesting::StockPiece) -> Result<(), String> {
    use crate::nesting::{CutDir, Placement};
    let e = CUT_SLACK;
    // Offcuts as x0, y0, x1, y1.
    let within = |q: &Placement, r: &[f64; 4]| {
        q.x >= r[0] - e && q.y >= r[1] - e && q.x + q.dx <= r[2] + e && q.y + q.dy <= r[3] + e
    };
    let mut offcuts = vec![[0.0, 0.0, p.length, p.width]];
    for c in &p.cuts {
        let mut next = Vec::with_capacity(offcuts.len() + 1);
        for r in offcuts {
            // The offcut across the cut (lo..hi) and along it (a0..a1).
            let (lo, hi, a0, a1) = match c.dir {
                CutDir::Rip => (r[1], r[3], r[0], r[2]),
                CutDir::Crosscut => (r[0], r[2], r[1], r[3]),
            };
            let (near, far) = (c.at, c.at + p.kerf);
            if !(far > lo + e && near < hi - e && c.to > a0 + e && c.from < a1 - e) {
                next.push(r);
                continue;
            }
            // A saw cut runs from edge to edge of what it cuts.
            if (c.from > a0 + e || c.to < a1 - e) && p.placements.iter().any(|q| within(q, &r)) {
                return Err(format!("cut {} stops inside the offcut it cuts", c.n));
            }
            let side = |from: f64, to: f64| match c.dir {
                CutDir::Rip => [r[0], from, r[2], to],
                CutDir::Crosscut => [from, r[1], to, r[3]],
            };
            if near > lo + e {
                next.push(side(lo, near));
            }
            if far < hi - e {
                next.push(side(far, hi));
            }
        }
        offcuts = next;
    }
    for q in &p.placements {
        let mut own = offcuts.iter().filter(|r| within(q, r));
        let is_it = |r: &[f64; 4]| {
            [q.x, q.y, q.x + q.dx, q.y + q.dy]
                .iter()
                .zip(r)
                .all(|(a, b)| (a - b).abs() <= e)
        };
        if !(own.next().is_some_and(is_it) && own.next().is_none()) {
            return Err(format!("the cuts do not free {}", q.tag));
        }
    }
    Ok(())
}

/// Materials and paint (lane 10) of any committed model: every face can be sampled and
/// shows what the view mesh draws; texture coordinates are finite, one pair per vertex,
/// and present exactly on faces whose material has an image the model holds.
pub fn check_looks(m: &Model, mesh: &crate::mesh::ViewMesh) -> Result<(), String> {
    if mesh.uvs.len() * 3 != mesh.positions.len() * 2 {
        return Err("view mesh texture coordinates are not two per vertex".into());
    }
    if mesh.uvs.iter().any(|u| !u.is_finite()) {
        return Err("a texture coordinate is not finite".into());
    }
    if mesh.edge_normals.len() != mesh.edges.len() {
        return Err("view mesh edge normals are not six per edge".into());
    }
    for (id, o) in m.objects() {
        for f in o.brep().persistent_face_ids() {
            let s = m
                .sample(id, f)
                .map_err(|e| format!("sampling face {f} of object {id}: {e}"))?;
            if s.as_deref() != m.face_material(id, f) {
                return Err("a sample differs from what the face shows".into());
            }
            if let Some(name) = &s
                && !m.materials().contains_key(name)
            {
                return Err(format!(
                    "face {f} of object {id} shows an undefined material"
                ));
            }
            let textured = m.face_texture(id, f).is_some();
            let uvs = crate::mesh::face_uvs(m, id, f, &Default::default());
            if textured != uvs.is_some() {
                return Err("a face's texture and its coordinates disagree".into());
            }
            if uvs.is_some_and(|u| u.iter().any(|x| !x.is_finite())) {
                return Err("a face's texture coordinates are not finite".into());
            }
        }
    }
    for p in &mesh.parts {
        if p.material
            .as_deref()
            .is_some_and(|n| !m.materials().contains_key(n))
        {
            return Err("the view mesh names an undefined material".into());
        }
    }
    Ok(())
}

/// The placement determinant of the innermost component instance around node `n` (or `n`
/// itself), if there is one.
fn instance_det(m: &Model, mut at: Option<u64>) -> Option<f64> {
    use crate::nodes::NodeKind;
    while let Some(n) = at {
        let node = m.node(n)?;
        if matches!(node.kind, NodeKind::Instance(_)) {
            return Some(node.xform.determinant());
        }
        at = node.member.parent();
    }
    None
}

/// The cut list (lane 7) of any committed model: it never panics, it is deterministic, and
/// it agrees with a brute-force reading of the world: every solid is in exactly one piece;
/// a component part's quantity is the number of its instances in the world (and the
/// roll-up through definitions); a piece is drawn exactly when the model draws it; handed
/// pieces are the mirrored instances; sizes are finite and in lumber order; Visible only
/// counts exactly the drawn pieces.
pub fn check_cut_list(m: &Model) -> Result<(), String> {
    use crate::cutlist::{CutOptions, PartKey, Rounding};
    use crate::nodes::{Item, NodeKind};
    use std::collections::{BTreeMap, BTreeSet};
    let run = |o: CutOptions| {
        catch_unwind(AssertUnwindSafe(|| m.cut_list(&o)))
            .map_err(|p| format!("cut list panicked: {}", panic_message(p)))
    };
    let all = run(CutOptions::default())?;
    if run(CutOptions::default())?.hash != all.hash {
        return Err("cut list: not deterministic".into());
    }
    let visible = run(CutOptions {
        visible_only: true,
        ..Default::default()
    })?;
    run(CutOptions {
        rounding: Rounding::HalfMm,
        visible_only: false,
    })?;
    let g = m.graph();
    let counts = m.part_counts();
    let mut seen = BTreeSet::new();
    let mut per_def: BTreeMap<u64, usize> = BTreeMap::new();
    for row in &all.rows {
        let bad = |what: &str| Err(format!("cut list row {:?}: {what}", row.name));
        if row.total != row.occurrences.len() || row.qty != row.total {
            return bad("quantity is not its pieces");
        }
        let shown = row.occurrences.iter().filter(|o| o.visible).count();
        if row.hidden != row.total - shown {
            return bad("hidden count is wrong");
        }
        let ordered = row.size.iter().all(|s| s.is_finite() && *s >= 0.0)
            && row.size[0] <= row.size[1]
            && row.size[1] <= row.size[2]
            && row.steps[0] <= row.steps[1]
            && row.steps[1] <= row.steps[2];
        if !ordered {
            return bad("sizes are not finite thickness <= width <= length");
        }
        if !(row.board_feet.is_finite() && row.board_feet >= 0.0 && row.area_m2 >= 0.0)
            || (row.sheet && row.board_feet != 0.0)
        {
            return bad("board feet or area is wrong");
        }
        let mut handed = 0;
        for o in &row.occurrences {
            let (drawn, det) = match o.item {
                Item::Object(id) => {
                    if !seen.insert(id) {
                        return bad("a solid is in two pieces");
                    }
                    let obj = m
                        .object(id)
                        .ok_or_else(|| "cut list names a missing solid".to_string())?;
                    let det = match row.key {
                        PartKey::Member { .. } => instance_det(m, obj.membership().parent()),
                        _ => None,
                    };
                    (m.is_visible(id), det)
                }
                Item::Node(n) => {
                    let node = m
                        .node(n)
                        .ok_or_else(|| "cut list names a missing node".to_string())?;
                    let solids: Vec<u64> = g
                        .objects
                        .iter()
                        .filter(|o| o.parent == Some(n))
                        .map(|o| o.id)
                        .collect();
                    // Lane 15: non-solid meshes with faces make a part too (flagged unless
                    // they heal closed).
                    let meshes: Vec<&crate::meshbuild::LooseMesh> = m
                        .meshes()
                        .into_iter()
                        .map(|(_, x)| x)
                        .filter(|x| x.member.parent() == Some(n) && !x.faces.is_empty())
                        .collect();
                    if (solids.is_empty() && meshes.is_empty())
                        || g.nodes.iter().any(|x| x.parent == Some(n))
                    {
                        return bad("a piece's group or instance is not a part container");
                    }
                    let open = meshes
                        .iter()
                        .any(|x| !crate::meshbuild::heal_check(&x.positions, &x.faces).closed);
                    if open && !row.not_solid {
                        return bad("a piece of open meshes is not flagged not solid");
                    }
                    for id in solids {
                        if !seen.insert(id) {
                            return bad("a solid is in two pieces");
                        }
                    }
                    let det = match (row.key, node.kind) {
                        (PartKey::Definition(d), NodeKind::Instance(e)) => {
                            if m.definition_id(e) != d {
                                return bad("an instance of another definition");
                            }
                            *per_def.entry(d).or_default() += 1;
                            Some(node.xform.determinant())
                        }
                        (PartKey::Member { .. }, NodeKind::Group) => {
                            instance_det(m, node.member.parent())
                        }
                        (PartKey::Node(_), NodeKind::Group) => None,
                        _ => return bad("a piece of the wrong kind"),
                    };
                    (m.node_visible(n), det)
                }
            };
            if drawn != o.visible {
                return bad("a piece's visibility is not the model's");
            }
            if det.is_some_and(|d| d < 0.0) {
                handed += 1;
            }
        }
        if handed != row.handed {
            return bad("handed count is not the mirrored instances");
        }
    }
    // Lane 15: faces outside parts are the meshes' faces whose container is the model or an
    // assembly (a group or instance holding groups or instances).
    let loose: usize = m
        .meshes()
        .into_iter()
        .map(|(_, x)| x)
        .filter(|x| match x.member.parent() {
            None => true,
            Some(p) => g.nodes.iter().any(|y| y.parent == Some(p)),
        })
        .map(|x| x.faces.len())
        .sum();
    if loose != all.totals.loose_faces {
        return Err(format!(
            "cut list: {} faces outside parts, the model has {loose}",
            all.totals.loose_faces
        ));
    }
    // Lane 15 fixes: the loose faces are split between the open context (what group_loose
    // acts on) and the places that hold the rest, each place once.
    let here: usize = m
        .meshes()
        .into_iter()
        .map(|(_, x)| x)
        .filter(|x| {
            x.member.parent() == m.context()
                && match x.member.parent() {
                    None => true,
                    Some(p) => g.nodes.iter().any(|y| y.parent == Some(p)),
                }
        })
        .map(|x| x.faces.len())
        .sum();
    let t = &all.totals;
    let placed: usize = t.loose_places.iter().map(|p| p.faces).sum();
    if here != t.loose_here || t.loose_here + placed != t.loose_faces {
        return Err(format!(
            "cut list: {} faces outside parts here (model {here}), {placed} elsewhere, {} in all",
            t.loose_here, t.loose_faces
        ));
    }
    let mut nodes_seen = BTreeSet::new();
    if t.loose_places
        .iter()
        .any(|p| p.faces == 0 || p.node == m.context() || !nodes_seen.insert(p.node))
    {
        return Err("cut list: a place of loose faces is empty, here, or listed twice".into());
    }
    // Rows counted nowhere carry nothing into the totals, and say why truthfully.
    for row in &all.rows {
        let Some(u) = row.uncounted else { continue };
        if row.board_feet != 0.0 || row.area_m2 != 0.0 || row.sheet {
            return Err(format!(
                "cut list: {} is uncounted but carries a total",
                row.name
            ));
        }
        let ok = match u {
            crate::cutlist::Uncounted::Flat => row.size[0] <= crate::cutlist::NO_THICKNESS,
            crate::cutlist::Uncounted::NotABoard => {
                row.not_solid && row.size[0] > crate::cutlist::THICKEST_LUMBER
            }
            crate::cutlist::Uncounted::WholePiece => {
                row.size[0] > crate::cutlist::THICKEST_LUMBER
                    && row.size[1] > crate::cutlist::BROADEST_BOARD
            }
            crate::cutlist::Uncounted::Hollow => {
                !row.not_solid && row.size[0] > crate::cutlist::THICKEST_LUMBER
            }
            crate::cutlist::Uncounted::TooWide => row.size[1] > crate::cutlist::WIDEST_BOARD,
        };
        if !ok {
            return Err(format!("cut list: {} is {u:?} but it is not", row.name));
        }
    }
    if t.uncounted != all.rows.iter().filter(|r| r.uncounted.is_some()).count() {
        return Err("cut list: the uncounted total is not its rows".into());
    }
    let solids: BTreeSet<u64> = m.object_ids().into_iter().collect();
    if seen != solids {
        return Err(format!(
            "cut list: pieces cover {} solids, the model has {}",
            seen.len(),
            solids.len()
        ));
    }
    // Brute force: every instance of a part definition in the world is one piece, and the
    // roll-up through definitions says the same.
    for (d, n) in &per_def {
        let world = m
            .nodes()
            .iter()
            .filter(|(_, x)| matches!(x.kind, NodeKind::Instance(e) if m.definition_id(e) == *d))
            .count();
        if world != *n || counts.get(d) != Some(n) {
            return Err(format!(
                "cut list: definition {d} has {n} pieces, {world} instances in the world, roll-up {:?}",
                counts.get(d)
            ));
        }
    }
    let drawn: usize = all
        .rows
        .iter()
        .filter(|r| r.included)
        .map(|r| r.total - r.hidden)
        .sum();
    let counted: usize = all.rows.iter().filter(|r| r.included).map(|r| r.qty).sum();
    if all.totals.pieces != counted
        || all.totals.excluded != all.rows.iter().filter(|r| !r.included).count()
    {
        return Err("cut list: the totals count a dropped part".into());
    }
    if visible.totals.pieces != drawn || visible.rows.iter().any(|r| r.qty == 0 || r.hidden != 0) {
        return Err("cut list: Visible only does not count exactly the drawn pieces".into());
    }
    Ok(())
}

/// Run `ops` (any commands, undo and redo included) on an empty document and check
/// every invariant after each one. `Err` describes the first violation, naming the op.
///
/// Beyond [`check_model`]: a refused command changes nothing (state hash, op log, undo
/// depth); after an accepted edit, undo restores the previous state exactly and redo
/// returns to the new one; at the end, replaying the document's own log reproduces its
/// state and log hashes, and a second run from scratch lands on the same state.
pub fn check_sequence(ops: &[Op]) -> Result<RunSummary, String> {
    let mut d = Document::new();
    let mut summary = RunSummary::default();
    for (i, op) in ops.iter().enumerate() {
        let before = d.hash();
        let (log, depth) = (d.log().len(), d.depth());
        let attempt = catch_unwind(AssertUnwindSafe(|| {
            let mut next = d.clone();
            let r = next.apply(op);
            (next, r)
        }));
        match attempt {
            Err(p) => return Err(format!("op {i} {op:?} panicked: {}", panic_message(p))),
            Ok((next, Ok(_))) => {
                check_model(next.model()).map_err(|e| format!("op {i} {op:?}: {e}"))?;
                // Navigation (opening and closing groups) is not an undo step.
                if !matches!(op, Op::Undo | Op::Redo) && !op.is_navigation() {
                    let mut probe = next.clone();
                    probe
                        .undo()
                        .map_err(|e| format!("op {i} {op:?}: undo failed: {e}"))?;
                    if probe.hash() != before {
                        return Err(format!("op {i} {op:?}: undo did not restore the state"));
                    }
                    probe
                        .redo()
                        .map_err(|e| format!("op {i} {op:?}: redo failed: {e}"))?;
                    if probe.hash() != next.hash() {
                        return Err(format!("op {i} {op:?}: redo did not return to the state"));
                    }
                }
                summary.peak.raise(&crate::limits::Counts::of(next.model()));
                d = next;
                summary.accepted += 1;
            }
            Ok((next, Err(e))) => {
                if e.is_bug() {
                    return Err(format!("op {i} {op:?}: validator rejected the result: {e}"));
                }
                if next.hash() != before
                    || d.hash() != before
                    || next.log().len() != log
                    || next.depth() != depth
                {
                    return Err(format!(
                        "op {i} {op:?}: refused ({e}) but the document changed"
                    ));
                }
                summary.refused += 1;
            }
        }
    }
    // The log is the history: replaying it lands on the same state and the same log.
    let replayed =
        Document::replay(d.log()).map_err(|(i, e)| format!("log replay refused entry {i}: {e}"))?;
    if replayed.hash() != d.hash() || replayed.log_hash() != d.log_hash() {
        return Err(format!(
            "log replay diverged: {} vs {}",
            replayed.hash_hex(),
            d.hash_hex()
        ));
    }
    // Determinism: a second run of the raw commands lands on the same document.
    let mut again = Document::new();
    for op in ops {
        let _ = again.apply(op);
    }
    if again.hash() != d.hash() {
        return Err(format!(
            "non-deterministic: {} vs {}",
            again.hash_hex(),
            d.hash_hex()
        ));
    }
    check_saved(&d)?;
    summary.objects = d.model().objects().len();
    Ok(summary)
}

/// Lane 28: the model, saved as a `.shz` saves it (its snapshot, through JSON as
/// `scene.json` holds it) and opened again, is the same model: the same hash and the same
/// ids, and saving what opened writes the same snapshot. Save reads its own file back and
/// refuses one that differs, so a model this fails on is a model that cannot be saved.
pub fn check_saved(d: &Document) -> Result<(), String> {
    let snap = d.model().snapshot();
    let json = serde_json::to_string(&snap).map_err(|e| format!("save: to JSON: {e}"))?;
    let back: crate::snapshot::Snapshot =
        serde_json::from_str(&json).map_err(|e| format!("save: from JSON: {e}"))?;
    let opened = Document::open(back).map_err(|e| format!("save: the file does not open: {e}"))?;
    let ids = |m: &Model| {
        (
            m.object_ids(),
            m.nodes().iter().map(|(id, _)| *id).collect::<Vec<_>>(),
            m.definitions()
                .iter()
                .map(|(id, _)| *id)
                .collect::<Vec<_>>(),
            m.sketches().iter().map(|(id, _)| *id).collect::<Vec<_>>(),
            m.meshes().iter().map(|(id, _)| *id).collect::<Vec<_>>(),
        )
    };
    if ids(opened.model()) != ids(d.model()) {
        return Err(format!(
            "save: the file opens with other ids: {:?} vs {:?}",
            ids(opened.model()),
            ids(d.model())
        ));
    }
    if opened.hash() != d.hash() {
        return Err(format!(
            "save: the file opens as another model: {} vs {}",
            opened.hash_hex(),
            d.hash_hex()
        ));
    }
    let again = opened.model().snapshot();
    if again != snap {
        return Err(format!(
            "save: saving the opened file writes another snapshot ({})",
            json_difference(
                &serde_json::to_value(&snap).unwrap_or_default(),
                &serde_json::to_value(&again).unwrap_or_default(),
                String::new()
            )
            .unwrap_or_default()
        ));
    }
    Ok(())
}

/// Where two JSON values first differ, as a path and the two values (for test messages).
fn json_difference(a: &serde_json::Value, b: &serde_json::Value, at: String) -> Option<String> {
    use serde_json::Value;
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            let keys: std::collections::BTreeSet<&String> = x.keys().chain(y.keys()).collect();
            keys.into_iter().find_map(|k| {
                let n = Value::Null;
                json_difference(
                    x.get(k).unwrap_or(&n),
                    y.get(k).unwrap_or(&n),
                    format!("{at}.{k}"),
                )
            })
        }
        (Value::Array(x), Value::Array(y)) if x.len() == y.len() => x
            .iter()
            .zip(y)
            .enumerate()
            .find_map(|(i, (p, q))| json_difference(p, q, format!("{at}[{i}]"))),
        _ if a == b => None,
        _ => {
            let short = |v: &Value| v.to_string().chars().take(200).collect::<String>();
            Some(format!("{at}: {} then {}", short(a), short(b)))
        }
    }
}

/// A repro file: the failing sequence plus context.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Repro {
    pub name: String,
    pub error: String,
    /// Boolean plane snapping as the run that found it had it (`Some(false)`: a
    /// `FUZZ_PLANE_SNAP=0` run). Absent means on, the default; the replay test sets it
    /// for the file and puts it back afterwards, so a find made with snapping off fails
    /// the same way when it is replayed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plane_snap: Option<bool>,
    pub ops: Vec<Op>,
}

impl Repro {
    /// Replay through [`check_sequence`] with the repro's plane snapping, restoring the
    /// thread's setting afterwards whatever happens.
    pub fn check(&self) -> Result<RunSummary, String> {
        let was = crate::snap::plane_snapping();
        crate::snap::set_plane_snapping(self.plane_snap.unwrap_or(true));
        let r = catch_unwind(AssertUnwindSafe(|| check_sequence(&self.ops)));
        crate::snap::set_plane_snapping(was);
        r.unwrap_or_else(|p| Err(format!("panicked: {}", panic_message(p))))
    }
}

/// Where the fuzzer writes a failing sequence before anyone has looked at it: a
/// subdirectory of the repro directory that git ignores (`tests/repro/pending/`). The
/// replay test reads only the repro directory itself, so a pending find never breaks
/// `replay_all_repros` for everyone else; promoting it (rename, fix, move up a level,
/// commit) is the step that makes it a regression case (`tests/repro/README.md`).
#[cfg(not(target_arch = "wasm32"))]
pub fn pending_dir(repro_dir: &std::path::Path) -> std::path::PathBuf {
    repro_dir.join("pending")
}

/// Write a failing sequence to `dir/<name>.json` (overwriting: when proptest shrinks, the
/// last write is the minimal case).
#[cfg(not(target_arch = "wasm32"))]
pub fn write_repro(
    dir: &std::path::Path,
    name: &str,
    error: &str,
    ops: &[Op],
) -> std::io::Result<std::path::PathBuf> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join(format!("{name}.json"));
    let repro = Repro {
        name: name.to_string(),
        error: error.to_string(),
        plane_snap: (!crate::snap::plane_snapping()).then_some(false),
        ops: ops.to_vec(),
    };
    let json = serde_json::to_string_pretty(&repro).map_err(std::io::Error::other)?;
    std::fs::write(&path, json + "\n")?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_sequence_passes() {
        let ops = vec![
            Op::NewSketch {
                origin: [0.0; 3],
                normal: [0.0, 0.0, 1.0],
            },
            Op::AddRectangle {
                sketch: 1,
                x: 0.0,
                y: 0.0,
                w: 1.0,
                h: 1.0,
            },
            Op::AddRectangle {
                sketch: 1,
                x: 0.5,
                y: 0.5,
                w: 1.0,
                h: 1.0,
            }, // crossing: splits into three regions
            Op::Extrude {
                sketch: 1,
                region: 1,
                distance: 0.5,
            },
            Op::PushPull {
                object: 1,
                face: 2, // the cap (persistent id 2)
                distance: 0.25,
            },
        ];
        let s = check_sequence(&ops).unwrap();
        assert_eq!((s.accepted, s.refused, s.objects), (5, 0, 1));
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn repro_round_trip() {
        let dir = std::env::temp_dir().join(format!("sawhorse-repro-{}", std::process::id()));
        let ops = vec![Op::NewSketch {
            origin: [0.0; 3],
            normal: [0.0, 0.0, 1.0],
        }];
        let path = write_repro(&dir, "pending-test", "example", &ops).unwrap();
        let back: Repro = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(back.ops, ops);
        assert_eq!(back.error, "example");
        std::fs::remove_dir_all(&dir).ok();
    }
}

// ---- boolean differential cases (tests/booleans/cases.json) ----------------------------
//
// The same case file drives the Rust test (`tests/booleans.rs`, hand-computed expectations)
// and the Node harness (`scripts/boolean-diff.mjs`), which runs each case through the WASM
// kernel and through npm `manifold-3d` (the C++ Manifold) on the very same operand meshes.

/// One operand: a box or a prism (outer ring, optional holes, between two heights), with
/// an optional loop imprinted on its top face (user-drawn edges to carry through).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct SolidSpec {
    #[serde(rename = "box", default, skip_serializing_if = "Option::is_none")]
    pub cuboid: Option<[f64; 6]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prism: Option<PrismSpec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub imprint_top: Option<Vec<[f64; 2]>>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct PrismSpec {
    pub outer: Vec<[f64; 2]>,
    #[serde(default)]
    pub holes: Vec<Vec<[f64; 2]>>,
    pub z0: f64,
    pub z1: f64,
}

/// Expected outcome. `refused`: the kernel refuses (typed); `volume`, `area`, `shells` and
/// `genus` then describe what a mesh engine reports.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Expect {
    #[serde(default)]
    pub empty: bool,
    #[serde(default)]
    pub refused: bool,
    pub volume: Option<f64>,
    pub area: Option<f64>,
    pub shells: Option<usize>,
    pub genus: Option<i64>,
    pub faces: Option<usize>,
    pub holes: Option<usize>,
    pub user_edges: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct BoolCase {
    pub name: String,
    pub op: crate::boolean::BoolOp,
    pub a: SolidSpec,
    pub b: SolidSpec,
    pub expect: Expect,
}

/// What the kernel produced for a case.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
pub struct CaseResult {
    pub empty: bool,
    pub refused: Option<String>,
    pub volume: f64,
    pub area: f64,
    pub shells: usize,
    pub genus: i64,
    pub faces: usize,
    pub holes: usize,
    pub user_edges: usize,
}

/// Build an operand through the ordinary ops (sketch, polyline, extrude, imprint).
pub fn build_solid(s: &SolidSpec) -> Result<crate::object::Object, String> {
    let (outer, holes, z0, z1) = match (&s.cuboid, &s.prism) {
        (Some(b), None) => (
            vec![[b[0], b[1]], [b[3], b[1]], [b[3], b[4]], [b[0], b[4]]],
            Vec::new(),
            b[2],
            b[5],
        ),
        (None, Some(p)) => (p.outer.clone(), p.holes.clone(), p.z0, p.z1),
        _ => return Err("an operand is exactly one of box / prism".into()),
    };
    let mut m = Model::new();
    let e = |e: crate::error::KernelError| e.to_string();
    m.apply(&Op::NewSketch {
        origin: [0.0, 0.0, z0],
        normal: [0.0, 0.0, 1.0],
    })
    .map_err(e)?;
    for ring in std::iter::once(&outer).chain(holes.iter()) {
        m.apply(&Op::AddPolyline {
            sketch: 1,
            points: ring.clone(),
            closed: true,
        })
        .map_err(e)?;
    }
    let s1 = m.sketch(1).ok_or("sketch")?;
    let region = s1
        .regions()
        .max_by(|a, b| s1.region_area(a.1).total_cmp(&s1.region_area(b.1)))
        .map(|(id, _)| crate::ids::to_public(id))
        .ok_or("no region")?;
    m.apply(&Op::Extrude {
        sketch: 1,
        region,
        distance: z1 - z0,
    })
    .map_err(e)?;
    if let Some(pts) = &s.imprint_top {
        m.apply(&Op::Imprint {
            object: 1,
            face: 2, // the top (persistent id 2)
            points: pts.iter().map(|p| [p[0], p[1], z1]).collect(),
        })
        .map_err(e)?;
    }
    m.object(1).cloned().ok_or_else(|| "no object".into())
}

/// Run a case through `Object::combine` (the push/pull boolean pipeline).
pub fn run_boolean_case(c: &BoolCase) -> Result<CaseResult, String> {
    let a = build_solid(&c.a)?;
    let b = build_solid(&c.b)?;
    match a.combine(&b, c.op) {
        Ok(None) => Ok(CaseResult {
            empty: true,
            ..Default::default()
        }),
        Ok(Some(o)) => {
            let r = o.validate().map_err(|e| e.to_string())?;
            Ok(CaseResult {
                empty: false,
                refused: None,
                volume: o.volume(),
                area: o.surface_area(),
                shells: r.shells.len(),
                genus: r.shells.iter().map(|s| s.genus.unwrap_or(0)).sum(),
                faces: r.faces,
                holes: r.holes,
                user_edges: o.brep().edges().filter(|(_, e)| e.user).count(),
            })
        }
        Err(e) => Ok(CaseResult {
            refused: Some(e.to_string()),
            ..Default::default()
        }),
    }
}

/// Check a result against a case's expectations; `Err` lists every mismatch.
pub fn check_case(c: &BoolCase, r: &CaseResult) -> Result<(), String> {
    let x = &c.expect;
    let mut bad = Vec::new();
    let near = |a: f64, b: f64| (a - b).abs() <= 1e-9 * b.abs().max(1.0);
    if x.refused != r.refused.is_some() {
        bad.push(format!(
            "refused: expected {}, got {:?}",
            x.refused, r.refused
        ));
    }
    if x.refused {
        return if bad.is_empty() {
            Ok(())
        } else {
            Err(bad.join("; "))
        };
    }
    if x.empty != r.empty {
        bad.push(format!("empty: expected {}, got {}", x.empty, r.empty));
    }
    if let Some(v) = x.volume
        && !near(r.volume, v)
    {
        bad.push(format!("volume {} (expected {v})", r.volume));
    }
    if let Some(v) = x.area
        && !near(r.area, v)
    {
        bad.push(format!("area {} (expected {v})", r.area));
    }
    for (what, got, want) in [
        ("shells", r.shells as i64, x.shells.map(|v| v as i64)),
        ("genus", r.genus, x.genus),
        ("faces", r.faces as i64, x.faces.map(|v| v as i64)),
        ("holes", r.holes as i64, x.holes.map(|v| v as i64)),
        (
            "user edges",
            r.user_edges as i64,
            x.user_edges.map(|v| v as i64),
        ),
    ] {
        if let Some(w) = want
            && got != w
        {
            bad.push(format!("{what} {got} (expected {w})"));
        }
    }
    if bad.is_empty() {
        Ok(())
    } else {
        Err(bad.join("; "))
    }
}

/// A small PNG (8-bit RGB, uncompressed deflate) of `w` x `h` pixels: a checker of `rgb`
/// and a darker shade of it, so a texture's orientation shows. For tests and fixtures.
pub fn tiny_png(w: u32, h: u32, rgb: [u8; 3]) -> Vec<u8> {
    let dark = rgb.map(|c| c / 2);
    let mut raw = Vec::new();
    for y in 0..h {
        raw.push(0u8);
        for x in 0..w {
            raw.extend(if (x + y) % 2 == 0 { rgb } else { dark });
        }
    }
    png_from_raw(w, h, &raw)
}

/// PNG bytes from filtered scanlines (`raw`: each row a filter byte then RGB triples).
pub fn png_from_raw(w: u32, h: u32, raw: &[u8]) -> Vec<u8> {
    fn crc32(d: &[u8]) -> u32 {
        let mut c = 0xFFFF_FFFFu32;
        for &b in d {
            c ^= u32::from(b);
            for _ in 0..8 {
                c = if c & 1 != 0 {
                    0xEDB8_8320 ^ (c >> 1)
                } else {
                    c >> 1
                };
            }
        }
        !c
    }
    fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
        out.extend((data.len() as u32).to_be_bytes());
        let mut c = kind.to_vec();
        c.extend_from_slice(data);
        out.extend_from_slice(&c);
        out.extend(crc32(&c).to_be_bytes());
    }
    let mut z = vec![0x78, 0x01];
    let blocks: Vec<&[u8]> = raw.chunks(65535).collect();
    for (i, b) in blocks.iter().enumerate() {
        z.push(u8::from(i + 1 == blocks.len()));
        let n = b.len() as u16;
        z.extend(n.to_le_bytes());
        z.extend((!n).to_le_bytes());
        z.extend_from_slice(b);
    }
    let (mut a, mut s2) = (1u32, 0u32);
    for &b in raw {
        a = (a + u32::from(b)) % 65521;
        s2 = (s2 + a) % 65521;
    }
    z.extend(((s2 << 16) | a).to_be_bytes());
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = Vec::new();
    ihdr.extend(w.to_be_bytes());
    ihdr.extend(h.to_be_bytes());
    ihdr.extend([8, 2, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}

/// Lane 70: what `f` returns, and how much the sketch's searches looked at on this thread
/// while it ran: every vertex, edge and curve point, a scan counting the whole sketch and a
/// lookup or a grid what it entered and read (the count in `sketch.rs`). A measure for tests
/// of how an op's work grows, the same on every run and machine for the same ops, so it
/// needs no clock; not a feature, and nothing in the kernel reads it. Counted per thread,
/// so tests running beside each other on other threads never add to it.
pub fn sketch_visits<R>(f: impl FnOnce() -> R) -> (R, u64) {
    let before = crate::sketch::visits();
    let out = f();
    (out, crate::sketch::visits().wrapping_sub(before))
}

/// #142: what `f` returns, and how many times the tree's child lists (one pass over every
/// node, solid, mesh and sketch of the model) were built on this thread while it ran (the
/// count in `nodes.rs`). A measure for tests of how an op's work grows with the groups it
/// meets, the same on every run and machine for the same ops, so it needs no clock; not a
/// feature, and nothing in the kernel reads it. Counted per thread, so tests running
/// beside each other on other threads never add to it.
pub fn kids_builds<R>(f: impl FnOnce() -> R) -> (R, u64) {
    let before = crate::nodes::kids_builds();
    let out = f();
    (out, crate::nodes::kids_builds().wrapping_sub(before))
}
