//! Global 3D self-intersection test for a solid (ADR-0001: the validator rejects a solid
//! whose boundary crosses or touches itself anywhere except where faces share edges and
//! vertices).
//!
//! The per-face checks in [`crate::validate`] see one face at a time; push/pull can drive
//! a face through, or onto, another part of the same solid, which only a global test
//! catches. Five checks, each over B-rep features (not tessellation artefacts):
//!
//! 1. **Edge through face** (exact): an edge must not meet a face it does not belong to.
//!    When the edge shares one end with the face, the first `POINT_MERGE` of it is
//!    exempt, so an edge leaving a shared vertex is fine but one folding back through the
//!    face is caught. Tests are exact (Shewchuk orient3d/orient2d via `robust`) against the
//!    face's triangles.
//! 2. **Vertex on face** (tolerance): a vertex must stay more than `POINT_MERGE` from every
//!    face it does not belong to.
//! 3. **Edge on edge** (tolerance): edges that share no vertex must stay more than
//!    `POINT_MERGE` apart.
//! 4. **Face on face**: two faces in one plane must not overlap in area (a zero-thickness
//!    fin can share every vertex and edge with its twin, so 1 to 3 cannot see it).
//! 5. **Faces across a shared line** (#38): two faces in different planes that share two
//!    corners meet along the line between them; where that line is an edge of neither, no
//!    edge crosses a face (each one there leaves a shared corner off the other's plane), so
//!    1 to 3 cannot see the faces cross along it. Any stretch of it inside both faces and
//!    more than `POINT_MERGE` from all their edges is a crossing (a corner moved with
//!    autofold through the solid, in front of its other side, once folded a face through it).
//!    A solid read from a saved file, or moved, copied or placed whole from one, is let
//!    through when check 5 is the check it fails ([`self_intersection_as_saved`],
//!    `Brep::as_saved`): a file saved before check 5 existed opens as it was saved, and an
//!    edit that reshapes that solid is checked in full.
//!
//! An edge with both ends on a face that is not one of the face's edges (a chord) is tested
//! along its interior in check 1.
//!
//! Exact predicates alone would flag the 1e-16 m wobble of a vertex inserted on an edge
//! (an f64 point is rarely exactly on a tilted line); working on B-rep features with the
//! merge distance for contact makes the test exact where it matters (penetration) and
//! tolerant where the kernel already is (coincidence).
//!
//! Lane 16: checks 1, 2 and 4 find the faces near each edge, vertex or face through a grid
//! of face boxes ([`FaceGrid`]) instead of trying every face, once a solid has more than a
//! few dozen faces; candidates are tried in face order, so the first contact found (and
//! reported) is the same as trying every face. Check 3 was already a sweep.

use std::collections::BTreeSet;

use glam::{DVec2, DVec3};

use crate::brep::Brep;
use crate::sketch::point_segment_distance;
use crate::tolerance::{PLANARITY, POINT_MERGE};
use crate::validate::point_in_ring;

fn c3(p: DVec3) -> robust::Coord3D<f64> {
    robust::Coord3D {
        x: p.x,
        y: p.y,
        z: p.z,
    }
}

fn o3(a: DVec3, b: DVec3, c: DVec3, d: DVec3) -> f64 {
    robust::orient3d(c3(a), c3(b), c3(c), c3(d))
}

fn o2(a: DVec2, b: DVec2, c: DVec2) -> f64 {
    robust::orient2d(
        robust::Coord { x: a.x, y: a.y },
        robust::Coord { x: b.x, y: b.y },
        robust::Coord { x: c.x, y: c.y },
    )
}

/// Exact projection to 2D by dropping the axis the normal points along most.
fn projector(a: DVec3, b: DVec3, c: DVec3) -> impl Fn(DVec3) -> DVec2 {
    let n = (b - a).cross(c - a).abs();
    let drop = if n.x >= n.y && n.x >= n.z {
        0
    } else if n.y >= n.z {
        1
    } else {
        2
    };
    move |p: DVec3| match drop {
        0 => DVec2::new(p.y, p.z),
        1 => DVec2::new(p.z, p.x),
        _ => DVec2::new(p.x, p.y),
    }
}

fn on_seg2(a: DVec2, b: DVec2, p: DVec2) -> bool {
    p.x >= a.x.min(b.x) && p.x <= a.x.max(b.x) && p.y >= a.y.min(b.y) && p.y <= a.y.max(b.y)
}

/// Closed 2D segments intersect.
fn seg_seg2(a: DVec2, b: DVec2, c: DVec2, d: DVec2) -> bool {
    let (d1, d2, d3, d4) = (o2(a, b, c), o2(a, b, d), o2(c, d, a), o2(c, d, b));
    if ((d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0))
        && ((d3 > 0.0 && d4 < 0.0) || (d3 < 0.0 && d4 > 0.0))
    {
        return true;
    }
    (d1 == 0.0 && on_seg2(a, b, c))
        || (d2 == 0.0 && on_seg2(a, b, d))
        || (d3 == 0.0 && on_seg2(c, d, a))
        || (d4 == 0.0 && on_seg2(c, d, b))
}

/// Closed 2D point in closed triangle.
fn point_in_tri2(p: DVec2, a: DVec2, b: DVec2, c: DVec2) -> bool {
    let (s1, s2, s3) = (o2(a, b, p), o2(b, c, p), o2(c, a, p));
    let neg = s1 < 0.0 || s2 < 0.0 || s3 < 0.0;
    let pos = s1 > 0.0 || s2 > 0.0 || s3 > 0.0;
    !(neg && pos)
}

/// Closed segment pq meets closed triangle abc (exact). Degenerate triangles never match.
pub(crate) fn seg_tri(p: DVec3, q: DVec3, a: DVec3, b: DVec3, c: DVec3) -> bool {
    let sp = o3(a, b, c, p);
    let sq = o3(a, b, c, q);
    if (sp > 0.0 && sq > 0.0) || (sp < 0.0 && sq < 0.0) {
        return false;
    }
    if sp == 0.0 && sq == 0.0 {
        let f = projector(a, b, c);
        let (p2, q2, a2, b2, c2) = (f(p), f(q), f(a), f(b), f(c));
        if o2(a2, b2, c2) == 0.0 {
            return false;
        }
        return point_in_tri2(p2, a2, b2, c2)
            || point_in_tri2(q2, a2, b2, c2)
            || seg_seg2(p2, q2, a2, b2)
            || seg_seg2(p2, q2, b2, c2)
            || seg_seg2(p2, q2, c2, a2);
    }
    let (s1, s2, s3) = (o3(p, q, a, b), o3(p, q, b, c), o3(p, q, c, a));
    if s1 == 0.0 && s2 == 0.0 && s3 == 0.0 {
        return false;
    }
    let neg = s1 < 0.0 || s2 < 0.0 || s3 < 0.0;
    let pos = s1 > 0.0 || s2 > 0.0 || s3 > 0.0;
    !(neg && pos)
}

/// Distance between segments ab and cd.
fn seg_seg_distance(a: DVec3, b: DVec3, c: DVec3, d: DVec3) -> f64 {
    let (u, v, w) = (b - a, d - c, a - c);
    let (uu, uv, vv, uw, vw) = (u.dot(u), u.dot(v), v.dot(v), u.dot(w), v.dot(w));
    let den = uu * vv - uv * uv;
    let mut s = if den > 1e-300 {
        ((uv * vw - vv * uw) / den).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let mut t = if vv > 0.0 { (uv * s + vw) / vv } else { 0.0 };
    if t < 0.0 {
        t = 0.0;
        s = if uu > 0.0 {
            (-uw / uu).clamp(0.0, 1.0)
        } else {
            0.0
        };
    } else if t > 1.0 {
        t = 1.0;
        s = if uu > 0.0 {
            ((uv - uw) / uu).clamp(0.0, 1.0)
        } else {
            0.0
        };
    }
    (a + u * s).distance(c + v * t)
}

/// What touched what (vertex / edge ends are vertex ordinals, faces are face ordinals).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SelfHit {
    EdgeThroughFace {
        edge: (usize, usize),
        face: usize,
    },
    VertexOnFace {
        vertex: usize,
        face: usize,
    },
    EdgesTouch {
        a: (usize, usize),
        b: (usize, usize),
    },
    /// Two faces lie in one plane and overlap (a zero-thickness fin, or a double cover).
    FacesOverlap {
        a: usize,
        b: usize,
    },
    /// #38: two faces in different planes cross (or touch) along the line between two
    /// corners they share that is an edge of neither (check 5).
    FacesCross {
        a: usize,
        b: usize,
    },
}

struct FaceData {
    verts: BTreeSet<usize>,
    /// The face's own edges (sorted vertex pairs).
    edges: BTreeSet<(usize, usize)>,
    tris: Vec<[DVec3; 3]>,
    rings2: Vec<Vec<DVec2>>,
    /// Rings as vertex ordinals.
    rings3: Vec<Vec<usize>>,
    plane: crate::plane::Plane,
    lo: DVec3,
    hi: DVec3,
}

fn overlap(alo: DVec3, ahi: DVec3, blo: DVec3, bhi: DVec3, pad: f64) -> bool {
    alo.x <= bhi.x + pad
        && blo.x <= ahi.x + pad
        && alo.y <= bhi.y + pad
        && blo.y <= ahi.y + pad
        && alo.z <= bhi.z + pad
        && blo.z <= ahi.z + pad
}

/// Face boxes binned in a uniform grid: the faces whose boxes may meet a query box, in face
/// order. Faces spanning many cells are kept in a list every query tries.
struct FaceGrid {
    cell: f64,
    origin: DVec3,
    bins: std::collections::HashMap<(i64, i64, i64), Vec<u32>>,
    big: Vec<u32>,
    n: usize,
}

/// Below this many faces every face is tried (the grid costs more than it saves).
const GRID_MIN_FACES: usize = 64;
/// A face covering more cells than this goes in the always-tried list.
const GRID_MAX_CELLS: i64 = 64;

impl FaceGrid {
    fn new(boxes: &[(DVec3, DVec3)]) -> Option<FaceGrid> {
        if boxes.len() < GRID_MIN_FACES {
            return None;
        }
        let lo = boxes
            .iter()
            .fold(DVec3::splat(f64::INFINITY), |m, b| m.min(b.0));
        // A cell about the size of a typical face: the median of their largest sides.
        let mut sides: Vec<f64> = boxes
            .iter()
            .map(|b| (b.1 - b.0).max_element())
            .filter(|x| x.is_finite())
            .collect();
        if sides.len() != boxes.len() || !lo.is_finite() {
            return None;
        }
        let mid = sides.len() / 2;
        sides.select_nth_unstable_by(mid, f64::total_cmp);
        let cell = (sides[mid] * 2.0).max(POINT_MERGE * 1e3);
        let mut g = FaceGrid {
            cell,
            origin: lo - DVec3::splat(cell),
            bins: std::collections::HashMap::new(),
            big: Vec::new(),
            n: boxes.len(),
        };
        for (i, b) in boxes.iter().enumerate() {
            let (a, z) = (g.at(b.0), g.at(b.1));
            let cells = (z.0 - a.0 + 1) * (z.1 - a.1 + 1) * (z.2 - a.2 + 1);
            if cells > GRID_MAX_CELLS {
                g.big.push(i as u32);
                continue;
            }
            for x in a.0..=z.0 {
                for y in a.1..=z.1 {
                    for w in a.2..=z.2 {
                        g.bins.entry((x, y, w)).or_default().push(i as u32);
                    }
                }
            }
        }
        Some(g)
    }

    fn at(&self, p: DVec3) -> (i64, i64, i64) {
        let q = (p - self.origin) / self.cell;
        (q.x.floor() as i64, q.y.floor() as i64, q.z.floor() as i64)
    }

    /// Faces whose cells meet the box `lo..hi` (grown by `pad`), ascending, each once.
    fn near(&self, lo: DVec3, hi: DVec3, pad: f64) -> Vec<usize> {
        let (a, z) = (
            self.at(lo - DVec3::splat(pad)),
            self.at(hi + DVec3::splat(pad)),
        );
        let cells = (z.0 - a.0 + 1)
            .saturating_mul(z.1 - a.1 + 1)
            .saturating_mul(z.2 - a.2 + 1);
        // A query box bigger than the grid is worth: every face.
        if cells > 4096 {
            return (0..self.n).collect();
        }
        let mut out: Vec<u32> = self.big.clone();
        for x in a.0..=z.0 {
            for y in a.1..=z.1 {
                for w in a.2..=z.2 {
                    if let Some(v) = self.bins.get(&(x, y, w)) {
                        out.extend_from_slice(v);
                    }
                }
            }
        }
        out.sort_unstable();
        out.dedup();
        out.into_iter().map(|i| i as usize).collect()
    }
}

/// The first self-contact of the solid's boundary, or `None`.
pub fn self_intersection_detail(b: &Brep) -> Option<SelfHit> {
    detail(b, true)
}

/// [`self_intersection_detail`] without check 5: what is reported for a solid read from a
/// saved file (or mapped whole from one, `Brep::as_saved`) when check 5 is the check it
/// fails. A file saved before check 5 existed can hold such a solid, and it opens as it was
/// saved; an edit that reshapes that solid checks it in full.
pub fn self_intersection_as_saved(b: &Brep) -> Option<SelfHit> {
    detail_with(b, true, false)
}

/// [`self_intersection_detail`], with the face grid or (`grid` false, tests) every face.
fn detail(b: &Brep, grid: bool) -> Option<SelfHit> {
    detail_with(b, grid, true)
}

/// [`detail`], with check 5 (`five`) or without it.
fn detail_with(b: &Brep, grid: bool, five: bool) -> Option<SelfHit> {
    let vindex: std::collections::BTreeMap<_, usize> =
        b.vertices().enumerate().map(|(i, (k, _))| (k, i)).collect();
    let pos: Vec<DVec3> = b.vertices().map(|(_, v)| v.pos).collect();
    let mut faces: Vec<FaceData> = Vec::new();
    for (_, f) in b.faces() {
        let loops: Vec<Vec<usize>> = f
            .loops()
            .map(|l| b.loop_vertices(l).iter().map(|v| vindex[v]).collect())
            .collect();
        let flat: Vec<usize> = loops.iter().flatten().copied().collect();
        let rings2: Vec<Vec<DVec2>> = loops
            .iter()
            .map(|l| l.iter().map(|&i| f.plane.to_local(pos[i])).collect())
            .collect();
        let tris = sawhorse_tessellate::triangulate(&rings2[0], &rings2[1..])
            .map(|ts| {
                ts.into_iter()
                    .map(|t| t.map(|k| pos[flat[k as usize]]))
                    .collect()
            })
            .unwrap_or_default();
        let lo = flat
            .iter()
            .fold(DVec3::splat(f64::INFINITY), |m, &i| m.min(pos[i]));
        let hi = flat
            .iter()
            .fold(DVec3::splat(f64::NEG_INFINITY), |m, &i| m.max(pos[i]));
        let own_edges = loops
            .iter()
            .flat_map(|l| {
                (0..l.len()).map(move |k| {
                    (
                        l[k].min(l[(k + 1) % l.len()]),
                        l[k].max(l[(k + 1) % l.len()]),
                    )
                })
            })
            .collect();
        faces.push(FaceData {
            verts: flat.iter().copied().collect(),
            edges: own_edges,
            rings3: loops.clone(),
            tris,
            rings2,
            plane: f.plane,
            lo,
            hi,
        });
    }
    let edges: Vec<(usize, usize)> = b
        .edges()
        .map(|(e, _)| {
            let he = b.edge(e).expect("edge").he;
            let h = b.half_edge(he).expect("half-edge");
            (vindex[&h.origin], vindex[&b.dest(he)])
        })
        .collect();

    let boxes: Vec<(DVec3, DVec3)> = faces.iter().map(|f| (f.lo, f.hi)).collect();
    let grid = if grid { FaceGrid::new(&boxes) } else { None };
    let all: Vec<usize> = (0..faces.len()).collect();
    let near = |lo: DVec3, hi: DVec3, pad: f64| -> std::borrow::Cow<'_, [usize]> {
        match &grid {
            Some(g) => std::borrow::Cow::Owned(g.near(lo, hi, pad)),
            None => std::borrow::Cow::Borrowed(&all),
        }
    };

    // 1. Edges through faces they do not belong to.
    for &(i, j) in &edges {
        let (p, q) = (pos[i], pos[j]);
        let (lo, hi) = (p.min(q), p.max(q));
        for &fi in near(lo, hi, POINT_MERGE).iter() {
            let f = &faces[fi];
            if !overlap(lo, hi, f.lo, f.hi, 0.0) {
                continue;
            }
            let (si, sj) = (f.verts.contains(&i), f.verts.contains(&j));
            let (a, z) = match (si, sj) {
                // One of the face's own edges.
                (true, true) if f.edges.contains(&(i.min(j), i.max(j))) => continue,
                // Both ends on the face but not its edge: a chord. Only its interior counts.
                (true, true) => {
                    let len = p.distance(q);
                    if len <= 2.0 * POINT_MERGE {
                        continue;
                    }
                    let step = (q - p) * (POINT_MERGE / len);
                    (p + step, q - step)
                }
                (false, false) => (p, q),
                (true, false) | (false, true) => {
                    let (from, to) = if si { (p, q) } else { (q, p) };
                    let len = from.distance(to);
                    if len <= 2.0 * POINT_MERGE {
                        continue;
                    }
                    // A straight edge from a point of the face's plane meets that plane only
                    // there: unless it lies in the plane, it cannot pass through the face.
                    // (Lane 23: the old test alone, from a point POINT_MERGE along, failed
                    // valid solids. Two edges leaving a sliver's tip 1.3e-8 rad apart, 4 km
                    // out: that point lies 1.3e-13 m off the other edge's wall, under the
                    // 1e-12 m its coordinates round to, so it fell on the wrong side.)
                    if f.plane.signed_distance(to).abs() > PLANARITY {
                        continue;
                    }
                    (from + (to - from) * (POINT_MERGE / len), to)
                }
            };
            if f.tris.iter().any(|t| seg_tri(a, z, t[0], t[1], t[2])) {
                return Some(SelfHit::EdgeThroughFace {
                    edge: (i, j),
                    face: fi,
                });
            }
        }
    }

    // 2. Vertices touching faces they do not belong to.
    for (vi, &v) in pos.iter().enumerate() {
        for &fi in near(v, v, POINT_MERGE * 2.0).iter() {
            let f = &faces[fi];
            if f.verts.contains(&vi) || !overlap(v, v, f.lo, f.hi, POINT_MERGE) {
                continue;
            }
            let h = f.plane.signed_distance(v);
            if h.abs() > POINT_MERGE {
                continue;
            }
            let q = f.plane.to_local(v);
            let inside = point_in_ring(q, &f.rings2[0])
                && !f.rings2[1..].iter().any(|r| point_in_ring(q, r));
            let edge_d = f
                .rings2
                .iter()
                .flat_map(|r| (0..r.len()).map(move |k| (r[k], r[(k + 1) % r.len()])))
                .map(|(a, b)| point_segment_distance(q, a, b))
                .fold(f64::INFINITY, f64::min);
            let d = if inside {
                h.abs()
            } else {
                (h * h + edge_d * edge_d).sqrt()
            };
            if d <= POINT_MERGE {
                return Some(SelfHit::VertexOnFace {
                    vertex: vi,
                    face: fi,
                });
            }
        }
    }

    // 4. Faces in one plane must not overlap (their own vertices and edges can all be
    //    shared, so checks 1 to 3 cannot see a zero-thickness fin).
    for a in 0..faces.len() {
        for &b in near(faces[a].lo, faces[a].hi, POINT_MERGE * 2.0).iter() {
            if b <= a {
                continue;
            }
            let (fa, fb) = (&faces[a], &faces[b]);
            if !overlap(fa.lo, fa.hi, fb.lo, fb.hi, POINT_MERGE)
                || fa.plane.normal.dot(fb.plane.normal).abs() < 1.0 - 1e-9
                || fb
                    .verts
                    .iter()
                    .any(|&v| fa.plane.signed_distance(pos[v]).abs() > POINT_MERGE)
            {
                continue;
            }
            let contours = |f: &FaceData| -> Vec<Vec<[f64; 2]>> {
                f.rings3
                    .iter()
                    .map(|r| {
                        r.iter()
                            .map(|&v| fa.plane.to_local(pos[v]).to_array())
                            .collect()
                    })
                    .collect()
            };
            let shared = sawhorse_tessellate::overlay::intersection(&contours(fa), &contours(fb));
            if sawhorse_tessellate::overlay::area(&shared) > crate::tolerance::AREA_EPS {
                return Some(SelfHit::FacesOverlap { a, b });
            }
        }
    }

    // 5. #38: faces in different planes crossing along the line between two corners they
    //    share. That line is where their planes meet; when it is an edge of neither face,
    //    every edge near it starts at one of the two corners and leaves the other face's
    //    plane there, so checks 1 to 3 cannot see the faces cross along it. Where both faces
    //    cover a stretch of it longer than the merge distance either way, they meet there
    //    through their insides. Only faces sharing two corners can, so the pairs are found
    //    through each corner's faces (a few per corner), not by trying every face near each.
    //    All the corners two such faces share lie on that line, so the stretch from the first
    //    to the last is tested once (a pair sharing thousands of corners along one edge is
    //    one test, not one per two corners).
    // A file saved before check 5 opens as saved (`five` false, see
    // `self_intersection_as_saved`).
    if five {
        let mut of_vertex: Vec<Vec<usize>> = vec![Vec::new(); pos.len()];
        for (fi, f) in faces.iter().enumerate() {
            for &v in &f.verts {
                of_vertex[v].push(fi);
            }
        }
        for (a, fa) in faces.iter().enumerate() {
            // A face sharing two of fa's corners shares one besides fa's busiest, which is passed
            // over (a cone's apex can hold thousands of faces, each sharing only it).
            let busiest = fa.verts.iter().copied().max_by_key(|&v| of_vertex[v].len());
            let mut others: Vec<usize> = fa
                .verts
                .iter()
                .filter(|&&v| Some(v) != busiest)
                .flat_map(|&v| of_vertex[v].iter().copied())
                .filter(|&b| b > a)
                .collect();
            others.sort_unstable();
            others.dedup();
            for b in others {
                let fb = &faces[b];
                if fa.plane.normal.dot(fb.plane.normal).abs() >= 1.0 - 1e-9 {
                    continue;
                }
                let (few, many) = if fa.verts.len() <= fb.verts.len() {
                    (fa, fb)
                } else {
                    (fb, fa)
                };
                let corners: Vec<usize> = few
                    .verts
                    .iter()
                    .copied()
                    .filter(|v| many.verts.contains(v))
                    .collect();
                if corners.len() < 2 {
                    continue;
                }
                // Two corners that are an edge of either face: where it is an edge of one, check 1
                // sees it as a chord through the other.
                if corners.len() == 2 {
                    let key = (corners[0], corners[1]);
                    if fa.edges.contains(&key) || fb.edges.contains(&key) {
                        continue;
                    }
                }
                let dir = fa.plane.normal.cross(fb.plane.normal);
                let along = |x: &usize, y: &usize| pos[*x].dot(dir).total_cmp(&pos[*y].dot(dir));
                let first = corners.iter().copied().min_by(along).expect("two corners");
                let last = corners.iter().copied().max_by(along).expect("two corners");
                if covered_by_both(pos[first], pos[last], fa, fb) {
                    return Some(SelfHit::FacesCross { a, b });
                }
            }
        }
    }

    // 3. Edges sharing no vertex must keep their distance.
    let lo_x = |k: usize| pos[edges[k].0].x.min(pos[edges[k].1].x);
    let mut order: Vec<usize> = (0..edges.len()).collect();
    order.sort_by(|&a, &b| lo_x(a).total_cmp(&lo_x(b)));
    for (n, &x) in order.iter().enumerate() {
        let (a, b) = edges[x];
        let (pa, pb) = (pos[a], pos[b]);
        let hi_x = pa.x.max(pb.x) + POINT_MERGE;
        for &y in &order[n + 1..] {
            if lo_x(y) > hi_x {
                break;
            }
            let (c, d) = edges[y];
            if a == c || a == d || b == c || b == d {
                continue;
            }
            let (pc, pd) = (pos[c], pos[d]);
            if !overlap(pa.min(pb), pa.max(pb), pc.min(pd), pc.max(pd), POINT_MERGE) {
                continue;
            }
            if seg_seg_distance(pa, pb, pc, pd) <= POINT_MERGE {
                return Some(SelfHit::EdgesTouch {
                    a: (a, b),
                    b: (c, d),
                });
            }
        }
    }
    None
}

/// Check 5 (#38): whether the segment from `p` to `q`, on the line where the planes of faces
/// `fa` and `fb` meet, has a stretch inside both faces and more than the merge distance from
/// every edge of either, holes' included. Each edge rules out the part of the segment within
/// the merge distance of it, in its face's plane (one interval: the distance is convex along
/// the segment). No edge crosses what is left, so along each clear stretch each face is there
/// throughout or not at all, and the stretch's middle decides.
fn covered_by_both(p: DVec3, q: DVec3, fa: &FaceData, fb: &FaceData) -> bool {
    if p.distance(q) <= 2.0 * POINT_MERGE {
        return false;
    }
    let mut near: Vec<(f64, f64)> = Vec::new();
    for f in [fa, fb] {
        let (p2, q2) = (f.plane.to_local(p), f.plane.to_local(q));
        for r in &f.rings2 {
            for k in 0..r.len() {
                near.extend(within(p2, q2 - p2, r[k], r[(k + 1) % r.len()], POINT_MERGE));
            }
        }
    }
    near.sort_by(|x, y| x.0.total_cmp(&y.0));
    let inside = |f: &FaceData, t: f64| {
        let m = f.plane.to_local(p + (q - p) * t);
        point_in_ring(m, &f.rings2[0]) && !f.rings2[1..].iter().any(|r| point_in_ring(m, r))
    };
    let mut from = 0.0_f64;
    for (lo, hi) in near.into_iter().chain([(1.0, 1.0)]) {
        let to = lo.min(1.0);
        if to > from {
            let t = (from + to) / 2.0;
            if inside(fa, t) && inside(fb, t) {
                return true;
            }
        }
        from = from.max(hi);
        if from >= 1.0 {
            break;
        }
    }
    false
}

/// Where `o + t d` is within `r` of the segment `a`..`b`, as `(t0, t1)`, if anywhere: within
/// `r` of either end, or of the segment's middle (within `r` of its line, the nearest point
/// between `a` and `b`). The distance is convex in t, so the union is one interval.
fn within(o: DVec2, d: DVec2, a: DVec2, b: DVec2, r: f64) -> Option<(f64, f64)> {
    fn grow(out: &mut Option<(f64, f64)>, lo: f64, hi: f64) {
        if lo <= hi {
            *out = Some(out.map_or((lo, hi), |(x, y)| (x.min(lo), y.max(hi))));
        }
    }
    // Where `v0 + t v1` is between `lo` and `hi`.
    fn band(v0: f64, v1: f64, lo: f64, hi: f64) -> Option<(f64, f64)> {
        if v1 == 0.0 {
            return (lo <= v0 && v0 <= hi).then_some((f64::NEG_INFINITY, f64::INFINITY));
        }
        let (x, y) = ((lo - v0) / v1, (hi - v0) / v1);
        Some((x.min(y), x.max(y)))
    }
    let dd = d.length_squared();
    let mut out = None;
    for c in [a, b] {
        // |o - c + t d|^2 <= r^2.
        let w = o - c;
        let (h, k) = (w.dot(d) / dd, (w.length_squared() - r * r) / dd);
        let disc = h * h - k;
        if disc >= 0.0 {
            grow(&mut out, -h - disc.sqrt(), -h + disc.sqrt());
        }
    }
    let e = b - a;
    let ee = e.length_squared();
    if ee > 0.0 {
        let n = e.perp() / ee.sqrt();
        let side = band((o - a).dot(n), d.dot(n), -r, r);
        let foot = band((o - a).dot(e) / ee, d.dot(e) / ee, 0.0, 1.0);
        if let (Some(x), Some(y)) = (side, foot) {
            grow(&mut out, x.0.max(y.0), x.1.min(y.1));
        }
    }
    out
}

/// True when the solid's boundary touches or crosses itself (see the module docs).
pub fn self_intersection(b: &Brep) -> Option<SelfHit> {
    self_intersection_detail(b)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brep::{PolyFace, Polys};

    fn v(x: f64, y: f64, z: f64) -> DVec3 {
        DVec3::new(x, y, z)
    }

    #[test]
    fn a_wedge_whose_tip_is_a_hair_wide_far_out_is_no_contact() {
        // Lane 23's property-test find: a 9 km 67-gon and its copy turned 1e-7 degrees bound
        // slivers whose tips are 1.3e-8 rad wide, 4 km out. Pulled 0.5 m, the edge leaving
        // the tip lies 1.3e-13 m off the other side's wall a merge distance along, under the
        // rounding of its coordinates; the test from that point called it a crossing.
        let plane = crate::plane::Plane::GROUND;
        let ring = vec![
            DVec2::new(4621.267741633579, 7722.945322876298),
            DVec2::new(3877.773704468734, 8121.752957147295),
            DVec2::new(3877.7736960486855, 8121.752949299573),
        ];
        let ring = if sawhorse_tessellate::signed_area(&ring) > 0.0 {
            ring
        } else {
            ring.into_iter().rev().collect()
        };
        let o = crate::object::Object::extrude(&plane, &ring, &[], 0.5).unwrap();
        assert_eq!(self_intersection(o.brep()), None);
        o.validate().unwrap();
        // An edge folding back flat over a face it starts on is still caught: a cube with a
        // corner pulled across its top face's plane is refused elsewhere; here the plain
        // cube stays clean.
        let cube = Brep::from_polygons(
            &cube_polys(v(0.0, 0.0, 0.0), 1.0).points,
            &cube_polys(v(0.0, 0.0, 0.0), 1.0).faces,
        )
        .unwrap();
        assert_eq!(self_intersection(&cube), None);
    }

    fn cube_polys(o: DVec3, s: f64) -> Polys {
        let p = |x: f64, y: f64, z: f64| o + v(x, y, z) * s;
        let points = vec![
            p(0., 0., 0.),
            p(1., 0., 0.),
            p(1., 1., 0.),
            p(0., 1., 0.),
            p(0., 0., 1.),
            p(1., 0., 1.),
            p(1., 1., 1.),
            p(0., 1., 1.),
        ];
        let f = |r: [usize; 4]| PolyFace::new(r.to_vec(), vec![]);
        Polys {
            points,
            faces: vec![
                f([0, 3, 2, 1]),
                f([4, 5, 6, 7]),
                f([0, 1, 5, 4]),
                f([2, 3, 7, 6]),
                f([1, 2, 6, 5]),
                f([3, 0, 4, 7]),
            ],
            user_edges: Default::default(),
        }
    }

    fn two(a: Polys, b: Polys) -> Brep {
        let n = a.points.len();
        let mut p = a;
        p.points.extend(b.points);
        for mut f in b.faces {
            f.outer.iter_mut().for_each(|i| *i += n);
            p.faces.push(f);
        }
        Brep::build(&p).unwrap()
    }

    /// Many cubes in one B-rep (each its own shell).
    fn cubes(at: &[(DVec3, f64)]) -> Brep {
        let mut p = cube_polys(at[0].0, at[0].1);
        for &(o, s) in &at[1..] {
            let b = cube_polys(o, s);
            let n = p.points.len();
            p.points.extend(b.points);
            for mut f in b.faces {
                f.outer.iter_mut().for_each(|i| *i += n);
                p.faces.push(f);
            }
        }
        Brep::build(&p).unwrap()
    }

    #[test]
    fn lane_16_the_face_grid_finds_what_trying_every_face_finds() {
        // Twenty cubes in a row (120 faces: the grid is used): apart, then one pair overlapping,
        // then one pair touching; and random scatters. The grid and the full scan must report
        // the same first contact every time.
        let row: Vec<(DVec3, f64)> = (0..20)
            .map(|i| (v(i as f64 * 2.0, 0.0, 0.0), 1.0))
            .collect();
        let b = cubes(&row);
        assert_eq!(detail(&b, true), None);
        assert_eq!(detail(&b, false), None);
        let mut overlap = row.clone();
        overlap[13].0 = v(24.5, 0.3, 0.2);
        let b = cubes(&overlap);
        assert!(detail(&b, false).is_some());
        assert_eq!(detail(&b, true), detail(&b, false));
        let mut touch = row.clone();
        touch[7].0 = v(13.0, 0.0, 0.0);
        let b = cubes(&touch);
        assert!(detail(&b, false).is_some());
        assert_eq!(detail(&b, true), detail(&b, false));
        let mut seed = 0x2026_1013_u64;
        let mut rnd = || {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 33) as f64 / (1u64 << 31) as f64
        };
        for _ in 0..40 {
            let at: Vec<(DVec3, f64)> = (0..16)
                .map(|_| (v(rnd() * 12.0, rnd() * 12.0, rnd() * 3.0), 0.5 + rnd()))
                .collect();
            let b = cubes(&at);
            assert_eq!(detail(&b, true), detail(&b, false), "{at:?}");
        }
    }

    #[test]
    fn a_cube_does_not_intersect_itself() {
        assert_eq!(
            self_intersection_detail(&Brep::build(&cube_polys(DVec3::ZERO, 1.0)).unwrap()),
            None
        );
    }

    #[test]
    fn overlapping_and_touching_shells_are_caught() {
        let overlap = two(cube_polys(DVec3::ZERO, 2.0), cube_polys(DVec3::ONE, 2.0));
        assert!(matches!(
            self_intersection_detail(&overlap),
            Some(SelfHit::EdgeThroughFace { .. })
        ));
        let touching_face = two(
            cube_polys(DVec3::ZERO, 1.0),
            cube_polys(v(1.0, 0.0, 0.0), 1.0),
        );
        assert!(self_intersection_detail(&touching_face).is_some());
        let touching_edge = two(
            cube_polys(DVec3::ZERO, 1.0),
            cube_polys(v(1.0, 1.0, 0.0), 1.0),
        );
        assert!(self_intersection_detail(&touching_edge).is_some());
        let nearly = two(
            cube_polys(DVec3::ZERO, 1.0),
            cube_polys(v(1.0 + 5e-6, 0.3, 0.3), 1.0),
        );
        assert!(
            self_intersection_detail(&nearly).is_some(),
            "closer than the merge distance counts as touching"
        );
        let apart = two(
            cube_polys(DVec3::ZERO, 1.0),
            cube_polys(v(1.5, 0.0, 0.0), 1.0),
        );
        assert_eq!(self_intersection_detail(&apart), None);
        let nested = two(cube_polys(DVec3::ZERO, 3.0), cube_polys(DVec3::ONE, 1.0));
        assert_eq!(
            self_intersection_detail(&nested),
            None,
            "containment is not a boundary contact"
        );
    }

    #[test]
    fn a_zero_thickness_fin_is_caught() {
        // The wedge a near-coincident boolean once produced (fuzz, 2026-10-11): the +x wall
        // (face 2) still covers a triangle that face 5 covers again, facing -x. Every vertex
        // of face 5 is a vertex of face 2, so checks 1 to 3 as first written missed it; the
        // chord rule (edge 4-6 runs across face 2) catches it, and the coplanar-overlap
        // check is the backstop for fins whose edges are all shared.
        let p = |x: f64, y: f64, z: f64| v(x, y, z);
        let points = vec![
            p(0.25, 0.0, 0.0),
            p(0.25, 0.25, 0.0),
            p(0.35, 0.25, 0.0),
            p(0.35, 0.0, 0.0),
            p(0.35, 0.0, 0.0875),
            p(0.25, 0.0, 0.0375),
            p(0.35, 0.25, 0.0875),
            p(0.35, 0.25, 0.1),
            p(0.25, 0.25, 0.0375),
        ];
        let f = |r: &[usize]| PolyFace::new(r.to_vec(), vec![]);
        let polys = Polys {
            points,
            faces: vec![
                f(&[0, 1, 2, 3]),
                f(&[0, 3, 4, 5]),
                f(&[3, 2, 6, 7, 4]),
                f(&[1, 8, 6, 2]),
                f(&[0, 5, 8, 1]),
                f(&[4, 7, 6]),
                f(&[5, 4, 6, 8]),
            ],
            user_edges: Default::default(),
        };
        let b = Brep::build(&polys).expect("the fin is a closed half-edge structure");
        assert!(crate::validate::validate(&b).unwrap().watertight);
        assert!(matches!(
            self_intersection_detail(&b),
            Some(
                SelfHit::EdgeThroughFace {
                    edge: (4, 6),
                    face: 2
                } | SelfHit::FacesOverlap { .. }
            )
        ));
    }

    /// #38: a board 1.75 x 0.25 x 1.75 m with its top back corner moved with autofold to
    /// (1.25, -0.5, 0.5), in front of its own front face. Face 2 (the folded slope, on the
    /// plane x + z = 1.75) and face 3 (the front, y = 1e-6) share two corners, (1.75, 0, 0) and
    /// (0, 0, 1.75), and no edge: the segment between them is a diagonal of both, and the slope
    /// passes through the front along it. No edge crosses a face (each edge involved leaves a
    /// shared corner off the other face's plane), so checks 1 to 4 saw nothing; a section
    /// through it then found a cross-section winding round part of the plane the wrong way.
    fn folded_board(corner: DVec3) -> Polys {
        let points = vec![
            v(0.0, 0.250001, 0.0),
            v(1.75, 0.250001, 0.0),
            v(1.75, 1e-6, 0.0),
            v(0.0, 1e-6, 0.0),
            v(0.0, 0.250001, 1.75),
            v(0.0, 1e-6, 1.75),
            corner,
            v(1.75, 1e-6, 1.75),
        ];
        let f = |r: &[usize]| PolyFace::new(r.to_vec(), vec![]);
        Polys {
            points,
            faces: vec![
                f(&[0, 1, 2, 3]),
                f(&[2, 1, 4, 5, 6]),
                f(&[6, 5, 7]),
                f(&[3, 2, 7, 5]),
                f(&[6, 7, 2]),
                f(&[4, 1, 0]),
                f(&[0, 3, 5, 4]),
            ],
            user_edges: Default::default(),
        }
    }

    #[test]
    fn faces_crossing_along_a_line_between_two_corners_they_share_are_caught() {
        let b = Brep::build(&folded_board(v(1.25, -0.499999, 0.5))).unwrap();
        assert!(crate::validate::validate(&b).unwrap().watertight);
        assert_eq!(
            self_intersection(&b),
            Some(SelfHit::FacesCross { a: 1, b: 3 })
        );
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 1, b: 3 }));
        // The same board with its corner where it was (a plain box, face 2 then a rectangle
        // on its own plane sharing the two corners with nothing) is clean.
        let plain = Brep::from_polygons(
            &cube_polys(v(0.0, 0.0, 0.0), 1.0).points,
            &cube_polys(v(0.0, 0.0, 0.0), 1.0).faces,
        )
        .unwrap();
        assert_eq!(self_intersection(&plain), None);
    }

    #[test]
    fn faces_sharing_two_corners_whose_diagonal_runs_outside_one_of_them_are_not_a_crossing() {
        // The fold the other way: the corner pulled back behind the front face (y = 0.1), so
        // the slope is notched there and the line between the two shared corners runs outside
        // it, through the notch: the two faces meet only at those corners.
        let b = Brep::build(&folded_board(v(1.25, 0.1, 0.5))).unwrap();
        assert_eq!(detail(&b, false), None);
        assert_eq!(self_intersection(&b), None);
    }

    /// A box (0..1)^3 whose top front edge (y = 0, z = 1) is split by `k` vertices that the
    /// top and the front both hold: two faces in different planes sharing k + 2 corners on one
    /// line, every stretch between them an edge of both.
    fn split_edge_box(k: usize) -> Polys {
        let mut points = vec![
            v(0., 0., 0.),
            v(1., 0., 0.),
            v(1., 1., 0.),
            v(0., 1., 0.),
            v(0., 0., 1.),
            v(1., 0., 1.),
            v(1., 1., 1.),
            v(0., 1., 1.),
        ];
        let mid: Vec<usize> = (0..k)
            .map(|i| {
                points.push(v((i + 1) as f64 / (k + 1) as f64, 0.0, 1.0));
                8 + i
            })
            .collect();
        let mut top = vec![4];
        top.extend(&mid);
        top.extend([5, 6, 7]);
        let mut front = vec![0, 1, 5];
        front.extend(mid.iter().rev());
        front.push(4);
        let f = |r: Vec<usize>| PolyFace::new(r, vec![]);
        Polys {
            points,
            faces: vec![
                f(vec![0, 3, 2, 1]),
                f(top),
                f(front),
                f(vec![2, 3, 7, 6]),
                f(vec![1, 2, 6, 5]),
                f(vec![3, 0, 4, 7]),
            ],
            user_edges: Default::default(),
        }
    }

    #[test]
    fn faces_sharing_many_corners_along_one_edge_are_checked_once_not_per_pair_of_corners() {
        // Check 5 once tried every pair of shared corners, each walking both faces' rings:
        // with 1,000 vertices split along one edge (an import can hold that) the check took
        // 2.1 s in release and with 3,000, 55 s; main takes 2 to 14 ms. The pair is now checked
        // once, along the stretch from the first shared corner to the last.
        let b = Brep::build(&split_edge_box(2000)).unwrap();
        let t = std::time::Instant::now();
        assert_eq!(self_intersection(&b), None);
        assert!(t.elapsed().as_secs() < 5, "{:?}", t.elapsed());
    }

    /// A face for [`covered_by_both`] alone: its plane and its ring (3D, wound about the
    /// plane's normal); the other fields are not read there.
    fn face_data(plane: crate::plane::Plane, ring: &[DVec3]) -> FaceData {
        face_data_with_holes(plane, ring, &[])
    }

    /// [`face_data`] with holes (3D rings in the face's plane).
    fn face_data_with_holes(
        plane: crate::plane::Plane,
        ring: &[DVec3],
        holes: &[&[DVec3]],
    ) -> FaceData {
        let flat = |r: &[DVec3]| r.iter().map(|p| plane.to_local(*p)).collect::<Vec<_>>();
        FaceData {
            verts: BTreeSet::new(),
            edges: BTreeSet::new(),
            tris: Vec::new(),
            rings2: std::iter::once(flat(ring))
                .chain(holes.iter().map(|h| flat(h)))
                .collect(),
            rings3: Vec::new(),
            plane,
            lo: DVec3::ZERO,
            hi: DVec3::ZERO,
        }
    }

    /// Upright (the plane y = 0), covering the line from (0, 0, 0) to (4, 0, 0) whole, with
    /// corners at both ends.
    fn wall_across() -> FaceData {
        wall_along(4.0)
    }

    /// [`wall_across`] for the line from (0, 0, 0) to (`len`, 0, 0).
    fn wall_along(len: f64) -> FaceData {
        let upright = crate::plane::Plane::new(DVec3::ZERO, DVec3::new(0.0, -1.0, 0.0)).unwrap();
        let r = [
            v(0.0, 0.0, -1.0),
            v(len, 0.0, -1.0),
            v(len, 0.0, 0.0),
            v(len, 0.0, 1.0),
            v(0.0, 0.0, 1.0),
            v(0.0, 0.0, 0.0),
        ];
        let flat: Vec<DVec2> = r.iter().map(|x| upright.to_local(*x)).collect();
        let ring: Vec<DVec3> = if sawhorse_tessellate::signed_area(&flat) > 0.0 {
            r.to_vec()
        } else {
            r.iter().rev().copied().collect()
        };
        face_data(upright, &ring)
    }

    #[test]
    fn check_5_counts_a_faces_holes_in_either_order() {
        let ground = crate::plane::Plane::GROUND;
        let (p, q) = (v(0.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        let outer = [
            v(-1.0, -1.0, 0.0),
            v(5.0, -1.0, 0.0),
            v(5.0, 1.0, 0.0),
            v(-1.0, 1.0, 0.0),
        ];
        let hole = |x0: f64, x1: f64| {
            vec![
                v(x0, -0.5, 0.0),
                v(x0, 0.5, 0.0),
                v(x1, 0.5, 0.0),
                v(x1, -0.5, 0.0),
            ]
        };
        let across = wall_across();
        // A hole over the line's middle: the stretches either side of it still cross.
        let middle = hole(1.0, 3.0);
        let holed = face_data_with_holes(ground, &outer, &[&middle]);
        assert!(covered_by_both(p, q, &holed, &across));
        assert!(covered_by_both(p, q, &across, &holed));
        // A hole over the whole line: the ground face is not there, so no crossing.
        let whole = hole(-0.5, 4.5);
        let open = face_data_with_holes(ground, &outer, &[&whole]);
        assert!(!covered_by_both(p, q, &open, &across));
        assert!(!covered_by_both(p, q, &across, &open));
    }

    #[test]
    fn check_5_does_not_count_a_line_within_the_merge_distance_of_an_edge() {
        let ground = crate::plane::Plane::GROUND;
        let (p, q) = (v(0.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        let across = wall_across();
        // The ground face reaches only half the merge distance past the line, all along it: a
        // sliver too thin to count as the faces crossing.
        let sliver = face_data(
            ground,
            &[
                v(0.0, -1.0, 0.0),
                v(4.0, -1.0, 0.0),
                v(4.0, POINT_MERGE / 2.0, 0.0),
                v(0.0, POINT_MERGE / 2.0, 0.0),
            ],
        );
        assert!(!covered_by_both(p, q, &sliver, &across));
        assert!(!covered_by_both(p, q, &across, &sliver));
        // A line 2.5 merge distances long under a spike whose tip comes within 0.6 of one of
        // the line's middle: the spike's sides rise steeply away from the line, so only the
        // tip itself is near it, but it is within the merge distance of all the line that the
        // ends leave.
        let len = 2.5 * POINT_MERGE;
        let tip = v(1.25 * POINT_MERGE, 0.6 * POINT_MERGE, 0.0);
        let spiked = face_data(
            ground,
            &[
                v(-1.0, -1.0, 0.0),
                v(1.0, -1.0, 0.0),
                v(1.0, 1.0, 0.0),
                v(tip.x + 0.01, 1.0, 0.0),
                tip,
                v(tip.x - 0.01, 1.0, 0.0),
                v(-1.0, 1.0, 0.0),
            ],
        );
        let short = wall_along(len);
        assert!(!covered_by_both(p, v(len, 0.0, 0.0), &spiked, &short));
        assert!(!covered_by_both(p, v(len, 0.0, 0.0), &short, &spiked));
    }

    #[test]
    fn check_5_finds_a_pair_whose_busiest_corner_is_not_shared() {
        // The folded board with the moved corner's two small faces each split in two (their
        // far edges, along the front's top and side, take a corner each): the moved corner is
        // now the slope's busiest, held by five faces, and the front does not hold it. The
        // pair is found through the slope's other corners.
        let mut p = folded_board(v(1.25, -0.499999, 0.5));
        p.points.push(v(0.875, 1e-6, 1.75));
        p.points.push(v(1.75, 1e-6, 0.875));
        let f = |r: &[usize]| PolyFace::new(r.to_vec(), vec![]);
        p.faces = vec![
            f(&[0, 1, 2, 3]),
            f(&[2, 1, 4, 5, 6]),
            f(&[6, 5, 8]),
            f(&[6, 8, 7]),
            f(&[3, 2, 9, 7, 8, 5]),
            f(&[6, 7, 9]),
            f(&[6, 9, 2]),
            f(&[4, 1, 0]),
            f(&[0, 3, 5, 4]),
        ];
        let b = Brep::build(&p).unwrap();
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 1, b: 4 }));
    }

    #[test]
    fn check_5_finds_a_clear_stretch_even_where_an_edge_comes_near_the_lines_middle() {
        // A dent in the face's far side reaching down to half the merge distance from the
        // line's middle: there the line is too close to an edge to count, but either side of
        // it the line runs inside both faces, well clear of their edges.
        let ground = crate::plane::Plane::GROUND;
        let (p, q) = (v(0.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        let dented = face_data(
            ground,
            &[
                v(0.0, -1.0, 0.0),
                v(4.0, -1.0, 0.0),
                v(4.0, 1.0, 0.0),
                v(2.1, 1.0, 0.0),
                v(2.0, POINT_MERGE / 2.0, 0.0),
                v(1.9, 1.0, 0.0),
                v(0.0, 1.0, 0.0),
            ],
        );
        let across = wall_across();
        assert!(covered_by_both(p, q, &dented, &across));
        assert!(covered_by_both(p, q, &across, &dented));
    }

    #[test]
    fn check_5_needs_a_stretch_inside_both_faces_and_clear_of_their_edges() {
        let ground = crate::plane::Plane::GROUND;
        let upright = crate::plane::Plane::new(DVec3::ZERO, DVec3::new(0.0, -1.0, 0.0)).unwrap();
        let (p, q) = (v(0.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        // On the ground, a face with a notch from above down across the line between x = 1.5
        // and 2.5: the line's middle is outside it, its two ends' stretches inside.
        let notched = face_data(
            ground,
            &[
                v(0.0, -1.0, 0.0),
                v(4.0, -1.0, 0.0),
                v(4.0, 0.0, 0.0),
                v(4.0, 1.0, 0.0),
                v(2.5, 1.0, 0.0),
                v(2.5, -0.5, 0.0),
                v(1.5, -0.5, 0.0),
                v(1.5, 1.0, 0.0),
                v(0.0, 1.0, 0.0),
                v(0.0, 0.0, 0.0),
            ],
        );
        // Upright through the line, covering it whole.
        let wall = |r: &[DVec3]| {
            let flat: Vec<DVec2> = r.iter().map(|x| upright.to_local(*x)).collect();
            let ring: Vec<DVec3> = if sawhorse_tessellate::signed_area(&flat) > 0.0 {
                r.to_vec()
            } else {
                r.iter().rev().copied().collect()
            };
            face_data(upright, &ring)
        };
        let across = wall(&[
            v(0.0, 0.0, -1.0),
            v(4.0, 0.0, -1.0),
            v(4.0, 0.0, 0.0),
            v(4.0, 0.0, 1.0),
            v(0.0, 0.0, 1.0),
            v(0.0, 0.0, 0.0),
        ]);
        assert!(
            covered_by_both(p, q, &notched, &across),
            "the stretches beside the notch cross"
        );
        assert!(covered_by_both(p, q, &across, &notched), "either order");
        // Upright but only above the line (its bottom edge runs along it, and on past both
        // ends): the line is on its boundary, not inside it, so no crossing here.
        let above = wall(&[
            v(-1.0, 0.0, 0.0),
            v(5.0, 0.0, 0.0),
            v(5.0, 0.0, 1.0),
            v(-1.0, 0.0, 1.0),
        ]);
        assert!(
            !covered_by_both(p, q, &notched, &above),
            "along an edge is not through the face"
        );
        assert!(!covered_by_both(p, q, &above, &notched), "either order");
        // A line shorter than twice the merge distance is never a crossing.
        assert!(!covered_by_both(
            p,
            p + DVec3::X * POINT_MERGE,
            &notched,
            &across
        ));
    }

    #[test]
    fn check_5_tests_the_line_from_the_first_shared_corner_to_the_last() {
        // Two faces sharing three corners on one line, p, m and q (m a corner of both rings
        // that touches the line). Between p and m the first face is notched away from the
        // line; between m and q both faces cover it, crossing there only. The stretch tested
        // runs from the first corner along the line to the last, not between two of them.
        let (p, m, q) = (v(0.0, 0.0, 0.0), v(2.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        let th: f64 = 0.5;
        let (s, c) = (th.sin(), th.cos());
        let poly = Polys {
            points: vec![
                p,
                m,
                q,
                v(1.0, 0.0, 0.5),
                v(3.0, 0.0, -1.0),
                v(4.0, 0.0, 1.0),
                v(0.0, 0.0, 1.0),
                v(1.0, s, -c),
                v(3.0, s, -c),
                v(2.0, -s, c),
            ],
            faces: vec![
                PolyFace::new(vec![0, 3, 1, 4, 2, 5, 6], vec![]),
                PolyFace::new(vec![0, 7, 1, 8, 2, 9], vec![]),
            ],
            user_edges: Default::default(),
        };
        let b = Brep::build(&poly).unwrap();
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 0, b: 1 }));
        assert_eq!(self_intersection_as_saved(&b), None);
    }

    #[test]
    fn check_5_tests_three_shared_corners_even_when_two_of_them_are_an_edge() {
        // Faces sharing p, m and q on one line. Between p and m the first face's edge runs
        // along the line and the second face is notched away from it (so check 1 sees no
        // chord through it); between m and q both faces cover the line and cross there.
        // The skip for two shared corners that are an edge is for two corners only.
        let (p, m, q) = (v(0.0, 0.0, 0.0), v(2.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        let th: f64 = 0.5;
        let (s, c) = (th.sin(), th.cos());
        // A point of the second face's plane, `u` along its upright direction.
        let w = |x: f64, u: f64| v(x, -s * u, c * u);
        let poly = Polys {
            points: vec![
                p,
                m,
                q,
                v(3.0, 0.0, -1.0),
                v(4.0, 0.0, 1.0),
                v(0.0, 0.0, 1.0),
                w(1.0, 0.5),
                w(3.0, -1.0),
                w(4.0, 1.0),
                w(0.0, 1.0),
            ],
            faces: vec![
                PolyFace::new(vec![0, 1, 3, 2, 4, 5], vec![]),
                PolyFace::new(vec![0, 6, 1, 7, 2, 8, 9], vec![]),
            ],
            user_edges: Default::default(),
        };
        let b = Brep::build(&poly).unwrap();
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 0, b: 1 }));
    }

    #[test]
    fn check_5_is_not_ruled_out_by_an_edge_beyond_the_line_on_its_extension() {
        // The upright face's notch has its floor on the line's extension, past q: that edge
        // is far from the stretch from p to q, so it rules out none of it (its line, taken
        // whole, would rule out all of it).
        let ground = crate::plane::Plane::GROUND;
        let upright = crate::plane::Plane::new(DVec3::ZERO, DVec3::new(0.0, -1.0, 0.0)).unwrap();
        let (p, q) = (v(0.0, 0.0, 0.0), v(4.0, 0.0, 0.0));
        let r = [
            v(0.0, 0.0, -1.0),
            v(7.0, 0.0, -1.0),
            v(7.0, 0.0, 0.0),
            v(5.0, 0.0, 0.0),
            v(5.0, 0.0, 1.0),
            v(0.0, 0.0, 1.0),
            v(0.0, 0.0, 0.0),
        ];
        let flat: Vec<DVec2> = r.iter().map(|x| upright.to_local(*x)).collect();
        let ring: Vec<DVec3> = if sawhorse_tessellate::signed_area(&flat) > 0.0 {
            r.to_vec()
        } else {
            r.iter().rev().copied().collect()
        };
        let notched = face_data(upright, &ring);
        let floor = face_data(
            ground,
            &[
                v(-1.0, -1.0, 0.0),
                v(5.0, -1.0, 0.0),
                v(5.0, 1.0, 0.0),
                v(-1.0, 1.0, 0.0),
            ],
        );
        assert!(covered_by_both(p, q, &notched, &floor));
        assert!(covered_by_both(p, q, &floor, &notched));
    }

    #[test]
    fn check_5_tests_faces_with_many_corners() {
        // The folded board with 70 corners along the front's bottom edge (the bottom holds
        // them too), the front listed first: a face of 74 corners is tested like any other.
        let mut poly = folded_board(v(1.25, -0.499999, 0.5));
        let extra: Vec<usize> = (1..=70)
            .map(|i| {
                poly.points.push(v(1.75 * i as f64 / 71.0, 1e-6, 0.0));
                poly.points.len() - 1
            })
            .collect();
        let f = |r: Vec<usize>| PolyFace::new(r, vec![]);
        let mut front = vec![3];
        front.extend(&extra);
        front.extend([2, 7, 5]);
        let mut bottom = vec![0, 1, 2];
        bottom.extend(extra.iter().rev());
        bottom.push(3);
        poly.faces = vec![
            f(front),
            f(bottom),
            f(vec![2, 1, 4, 5, 6]),
            f(vec![6, 5, 7]),
            f(vec![6, 7, 2]),
            f(vec![4, 1, 0]),
            f(vec![0, 3, 5, 4]),
        ];
        let b = Brep::build(&poly).unwrap();
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 0, b: 2 }));
        assert_eq!(
            self_intersection(&b),
            Some(SelfHit::FacesCross { a: 0, b: 2 })
        );
    }

    #[test]
    fn segment_triangle_cases() {
        let (o, x, y) = (DVec3::ZERO, v(1., 0., 0.), v(0., 1., 0.));
        assert!(seg_tri(v(0.2, 0.2, -1.), v(0.2, 0.2, 1.), o, x, y));
        assert!(!seg_tri(v(0.8, 0.8, -1.), v(0.8, 0.8, 1.), o, x, y));
        assert!(seg_tri(v(0.2, 0.2, 0.), v(2., 2., 0.), o, x, y), "coplanar");
        assert!(!seg_tri(v(2., 2., 0.), v(3., 2., 0.), o, x, y));
        assert!(
            seg_tri(v(0.5, 0.5, -1.), v(0.5, 0.5, 0.), o, x, y),
            "touches the edge"
        );
        assert!(!seg_tri(o, x, o, x, v(2., 0., 0.)), "degenerate triangle");
    }
}
