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
//!    face's triangles. An edge with both ends on the face that is not one of the face's
//!    edges (a chord) is tested from `POINT_MERGE` in from each end. #179: turned off the
//!    axes, those two points are rounded a hair off the face's plane, and where both fall on
//!    one side of every triangle's plane the exact test passes the chord. So a chord it
//!    passes is tested again after checks 2 to 5, in the face's own plane: a stretch of it
//!    inside the face (in its outer ring and in no hole) and more than `POINT_MERGE` from
//!    every edge of the face is a contact ([`covered`], as check 5 judges its line). It runs
//!    only once every other check has found nothing, so a solid refused before is reported
//!    as before. An edge with one end or none on the face, lying in its plane, has
//!    the same rounding in the exact test; where it passes such an edge that meets the face,
//!    the edge's far end lies on or near the face (check 2) or the edge crosses one of the
//!    face's edges (check 3).
//! 2. **Vertex on face** (tolerance): a vertex must stay more than `POINT_MERGE` from every
//!    face it does not belong to.
//! 3. **Edge on edge** (tolerance): edges that share no vertex must stay more than
//!    `POINT_MERGE` apart.
//! 4. **Face on face**: two faces in one plane must not overlap in area (a zero-thickness
//!    fin can share every vertex and edge with its twin, so 1 to 3 cannot see it). In one
//!    plane means: the planes parallel (`|na . nb| >= 1 - PLANES_PARALLEL`) and every corner
//!    of the second face within `POINT_MERGE` of the first's plane.
//! 5. **Faces across a shared line** (#38): two faces in different planes that share two
//!    corners meet along the line between them; where that line is an edge of neither, no
//!    edge crosses a face (each one there leaves a shared corner off the other's plane), so
//!    1 to 3 cannot see the faces cross along it. Any stretch of it inside both faces and
//!    more than `POINT_MERGE` from all their edges is a crossing (a corner moved with
//!    autofold through the solid, in front of its other side, once folded a face through it).
//!    Every pair check 4 does not take as lying in one plane is tried, at any angle between
//!    their planes (#165: pairs within the parallel limit, but wider than `POINT_MERGE` off
//!    one plane, were tried by neither check).
//!
//! A solid read from a saved file, or moved, copied or placed whole from one, is let through
//! when check 5 or check 1's test of a chord in the face's plane is the check it fails
//! ([`self_intersection_as_saved`], `Brep::as_saved`): a file saved before either existed
//! opens as it was saved, and an edit that reshapes that solid is checked in full.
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
//!
//! #164: the grid's cell is set per axis, so a solid with many long narrow faces (a prism of
//! thousands of sides) keeps each query small. A query over more cells than are occupied walks the
//! occupied cells, and one that gathers more cell entries than there are faces tries every face.
//! Check 4 tries two faces whose corners all lie on their planes only when they share two corners
//! or more, found through the corners as check 5 finds them, with or without the grid: such faces
//! in one plane that share at most one corner are left to checks 1 to 3, which find them when they
//! overlap. Their corners may lie a picometre off those planes, so where checks 2 and 3 see a
//! corner or an edge pass just past the merge distance, the faces there are put to check 4's
//! question too ([`NearMisses`]). A face with a corner off its plane is tried against every
//! face near it, as before #164 (see check 4 in `detail_with`). A fan's triangles, all in one
//! plane and all reaching the centre, are tried a few at a time, not every pair. A prism turned
//! off the axes still puts its sides in a few cells, and a pyramid's checks 1 and 2 still try a
//! quarter of its faces per edge and corner: both stay slow at tens of thousands of sides.

use std::collections::BTreeSet;

use glam::{DVec2, DVec3};

use crate::brep::Brep;
use crate::sketch::point_segment_distance;
use crate::tolerance::{
    LONG_EDGE, NEAR_PARALLEL, PLANARITY, PLANES_PARALLEL, POINT_MERGE, SNAP_FLOOR,
};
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

/// The distance between segments `ab` and `cd` where they cross at so small an angle (up to
/// [`NEAR_PARALLEL`]) that [`seg_seg_distance`] can lose the crossing to rounding, or `None` at
/// any other angle or where their lines cross past an end. Read only for near misses (#164).
/// Rounding slides the crossing along `ab` too, by far more than `POINT_MERGE` on edges
/// kilometres long, so `cd` is measured from that point and not from its own crossing. The
/// crossing comes from the cross product of the two directions, not from products of lengths
/// that nearly cancel: out sideways by 1.1e-11 m at most, measured from 1e-9 to 1e-3 rad on
/// edges up to 28 km (#181).
#[cold]
#[inline(never)]
fn crossing_gap_near_parallel(a: DVec3, b: DVec3, c: DVec3, d: DVec3) -> Option<f64> {
    let (u, v, w) = (b - a, d - c, c - a);
    let n = u.cross(v);
    let nn = n.length_squared();
    let limit = NEAR_PARALLEL * NEAR_PARALLEL * u.length_squared() * v.length_squared();
    if nn == 0.0 || nn > limit {
        return None;
    }
    let (s, t) = (w.cross(v).dot(n) / nn, w.cross(u).dot(n) / nn);
    if !(0.0..=1.0).contains(&s) || !(0.0..=1.0).contains(&t) {
        return None;
    }
    let p = a + u * s;
    let t = ((p - c).dot(v) / v.length_squared()).clamp(0.0, 1.0);
    Some(p.distance(c + v * t))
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

/// Face boxes binned in a grid of boxes, with a cell size per axis: the faces whose boxes may
/// meet a query box, in face order. Faces spanning many cells are kept in a list every query
/// tries.
struct FaceGrid {
    cell: DVec3,
    origin: DVec3,
    bins: std::collections::HashMap<(i64, i64, i64), Vec<u32>>,
    big: Vec<u32>,
    faces: usize,
}

/// Below this many faces every face is tried (the grid costs more than it saves).
const GRID_MIN_FACES: usize = 64;
/// A face covering more cells than this goes in the always-tried list.
const GRID_MAX_CELLS: i64 = 64;
/// The smallest cell along any axis.
const GRID_MIN_CELL: f64 = POINT_MERGE * 1e3;

#[cfg(test)]
thread_local! {
    /// Tests: how many pairs check 4 has tried on this thread (#164).
    static CHECK_4_PAIRS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// Tests: how many faces have been looked at to find check 4's pairs on this thread: in
    /// the grid, and in `sharing_two_corners`, whose list check 5 also walks (#164).
    static CHECK_4_LOOKED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// Tests: how many pairs of faces have had their overlap in area worked out for a near
    /// miss (#164).
    static NEAR_MISS_PAIRS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// Tests: how many cell entries grid queries have gathered on this thread (#164).
    static GRID_GATHERED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// Tests: how many grid queries walked the occupied cells on this thread (#164).
    static GRID_WALKS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Twice the median of `xs` (reordered), or `None` when there are none.
fn twice_median(xs: &mut [f64]) -> Option<f64> {
    if xs.is_empty() {
        return None;
    }
    let mid = xs.len() / 2;
    xs.select_nth_unstable_by(mid, f64::total_cmp);
    Some(xs[mid] * 2.0)
}

impl FaceGrid {
    /// `boxes` and `normals`: each face's box and its plane's normal.
    fn new(boxes: &[(DVec3, DVec3)], normals: &[DVec3]) -> Option<FaceGrid> {
        if boxes.len() < GRID_MIN_FACES {
            return None;
        }
        let lo = boxes
            .iter()
            .fold(DVec3::splat(f64::INFINITY), |m, b| m.min(b.0));
        let mut sides: Vec<f64> = boxes
            .iter()
            .map(|b| (b.1 - b.0).max_element())
            .filter(|x| x.is_finite())
            .collect();
        if sides.len() != boxes.len() || !lo.is_finite() {
            return None;
        }
        // #164: a cell per axis, twice the median extent along it of the faces not square to
        // it. One cell for all three axes, from the faces' largest sides, was twice the height
        // of a prism with many narrow sides: they fell in a few cells, and each query tried
        // about a quarter of them. A face square to an axis (its normal along it) has no
        // extent along it and says nothing of how faces spread there: two thirds of a comb's
        // faces can be square to the axis its teeth are spaced along, and with them that axis's
        // cell would sit at the floor and a tooth's end 0.64 m wide would span 65 cells. An
        // axis every face is square to (no closed solid is flat) takes the one cell from the
        // largest sides.
        let one = twice_median(&mut sides).expect("64 faces or more");
        let mut cell = DVec3::ZERO;
        for k in 0..3 {
            let mut ext: Vec<f64> = boxes
                .iter()
                .zip(normals)
                .filter(|(_, n)| !planes_parallel(**n, DVec3::AXES[k]))
                .map(|(b, _)| b.1[k] - b.0[k])
                .collect();
            cell[k] = twice_median(&mut ext).unwrap_or(one).max(GRID_MIN_CELL);
        }
        let mut g = FaceGrid {
            cell,
            origin: lo - cell,
            bins: std::collections::HashMap::new(),
            big: Vec::new(),
            faces: boxes.len(),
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

    /// The cells from `a` to `z` that the box `lo..hi`, grown by `pad`, meets, and whether a
    /// query over them walks the occupied cells instead (#164: over more cells than are
    /// occupied; it once handed back every face past 4,096 cells, and thin cells reach that
    /// count more often): the same faces either way.
    #[allow(clippy::type_complexity)]
    fn cells(&self, lo: DVec3, hi: DVec3, pad: f64) -> ((i64, i64, i64), (i64, i64, i64), bool) {
        let (a, z) = (
            self.at(lo - DVec3::splat(pad)),
            self.at(hi + DVec3::splat(pad)),
        );
        let cells = (z.0 - a.0 + 1)
            .saturating_mul(z.1 - a.1 + 1)
            .saturating_mul(z.2 - a.2 + 1);
        (a, z, cells > self.bins.len() as i64)
    }

    /// Faces whose cells meet the box `lo..hi` (grown by `pad`), ascending, each once.
    fn near(&self, lo: DVec3, hi: DVec3, pad: f64) -> Vec<usize> {
        let (a, z, walk_occupied) = self.cells(lo, hi, pad);
        self.in_cells(a, z, walk_occupied)
    }

    /// The faces in the cells from `a` to `z` and the always-tried list, ascending, each once:
    /// found by walking the occupied cells (`walk_occupied`) or the cells from `a` to `z`.
    /// Once more entries are gathered than there are faces (a face sits in up to
    /// [`GRID_MAX_CELLS`] cells), every face instead: more than meet the query, never fewer.
    fn in_cells(&self, a: (i64, i64, i64), z: (i64, i64, i64), walk_occupied: bool) -> Vec<usize> {
        #[cfg(test)]
        GRID_WALKS.with(|c| c.set(c.get() + usize::from(walk_occupied)));
        let mut out: Vec<u32> = self.big.clone();
        let mut gather = |v: &[u32]| {
            #[cfg(test)]
            GRID_GATHERED.with(|c| c.set(c.get() + v.len()));
            out.extend_from_slice(v);
            out.len() <= self.faces
        };
        let within = if walk_occupied {
            self.bins.iter().all(|(&(x, y, w), v)| {
                !((a.0..=z.0).contains(&x) && (a.1..=z.1).contains(&y) && (a.2..=z.2).contains(&w))
                    || gather(v)
            })
        } else {
            (a.0..=z.0).all(|x| {
                (a.1..=z.1).all(|y| {
                    (a.2..=z.2).all(|w| self.bins.get(&(x, y, w)).is_none_or(|v| gather(v)))
                })
            })
        };
        if !within {
            return (0..self.faces).collect();
        }
        out.sort_unstable();
        out.dedup();
        out.into_iter().map(|i| i as usize).collect()
    }
}

/// Whether planes with unit normals `a` and `b` are parallel, either way round, as check 4
/// and the grid's cells test it: `|a . b| >= 1 - PLANES_PARALLEL`. Check 5 (#165) uses it
/// only through [`in_one_plane`] and to choose how [`line_ends`] orders the shared corners.
fn planes_parallel(a: DVec3, b: DVec3) -> bool {
    a.dot(b).abs() >= 1.0 - PLANES_PARALLEL
}

/// How far apart checks 2 and 3 still note a corner and a face, or two edges, that they pass
/// (past `POINT_MERGE`, so no contact): the faces there are put to check 4's question
/// ([`NearMisses`]). For two faces on their planes, twice `SNAP_FLOOR` and rounding would do; a
/// wider reach refuses nothing more, since what counts as a contact is as it was and check 4
/// decides the rest.
const NEAR_MISS: f64 = POINT_MERGE + PLANARITY;

/// The first self-contact of the solid's boundary, or `None`.
pub fn self_intersection_detail(b: &Brep) -> Option<SelfHit> {
    detail(b, true)
}

/// [`self_intersection_detail`] without check 5 and without check 1's test of a chord in the
/// face's plane (#179): what is reported for a solid read from a saved file (or mapped whole
/// from one, `Brep::as_saved`) when one of those is the check it fails. A file saved before
/// either existed can hold such a solid, and it opens as it was saved; an edit that reshapes
/// that solid checks it in full.
pub fn self_intersection_as_saved(b: &Brep) -> Option<SelfHit> {
    detail_with(b, true, false)
}

/// [`self_intersection_detail`], with the face grid or (`grid` false, tests) every face.
fn detail(b: &Brep, grid: bool) -> Option<SelfHit> {
    detail_with(b, grid, true)
}

/// [`detail`], with every check (`every`), or without check 5 and the chords' test in the
/// face's plane (as a saved file is read, [`self_intersection_as_saved`]).
fn detail_with(brep: &Brep, grid: bool, every: bool) -> Option<SelfHit> {
    let (vindex, pos, faces) = face_data_of(brep);
    let edges: Vec<(usize, usize)> = brep
        .edges()
        .map(|(e, _)| {
            let he = brep.edge(e).expect("edge").he;
            let h = brep.half_edge(he).expect("half-edge");
            (vindex[&h.origin], vindex[&brep.dest(he)])
        })
        .collect();

    let boxes: Vec<(DVec3, DVec3)> = faces.iter().map(|f| (f.lo, f.hi)).collect();
    let normals: Vec<DVec3> = faces.iter().map(|f| f.plane.normal).collect();
    let grid = if grid {
        FaceGrid::new(&boxes, &normals)
    } else {
        None
    };
    let all: Vec<usize> = (0..faces.len()).collect();
    let near = |lo: DVec3, hi: DVec3, pad: f64| -> std::borrow::Cow<'_, [usize]> {
        match &grid {
            Some(g) => std::borrow::Cow::Owned(g.near(lo, hi, pad)),
            None => std::borrow::Cow::Borrowed(&all),
        }
    };

    // 1. Edges through faces they do not belong to. The chords the exact test passes are
    //    kept for a second test after the other checks (#179, below).
    let mut chords: Vec<(usize, usize, usize)> = Vec::new();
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
            if si && sj {
                chords.push((i, j, fi));
            }
        }
    }

    // 2. Vertices touching faces they do not belong to. A corner just past the merge distance
    //    is kept for check 4's question at the end (`NearMisses`).
    let mut near_corners: Vec<(usize, usize)> = Vec::new();
    for (vi, &v) in pos.iter().enumerate() {
        for &fi in near(v, v, POINT_MERGE * 2.0).iter() {
            let f = &faces[fi];
            if f.verts.contains(&vi) || !overlap(v, v, f.lo, f.hi, NEAR_MISS) {
                continue;
            }
            let h = f.plane.signed_distance(v);
            if h.abs() > NEAR_MISS {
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
            // A contact only within `POINT_MERGE` of the face's box too: a face's corners can be
            // off its plane, and a corner near the plane past them is not on the face.
            if d > NEAR_MISS {
                continue;
            }
            if d <= POINT_MERGE && overlap(v, v, f.lo, f.hi, POINT_MERGE) {
                return Some(SelfHit::VertexOnFace {
                    vertex: vi,
                    face: fi,
                });
            }
            near_corners.push((vi, fi));
        }
    }

    // Which faces have every corner on their plane (`on_its_plane`), and the pairs of faces
    // sharing two corners or more, in face order, for checks 4 and 5 (`sharing_two_corners`).
    let flat: Vec<bool> = faces.iter().map(|f| on_its_plane(f, &pos)).collect();
    let mut two: Vec<(usize, usize)> = Vec::with_capacity(2 * faces.len());
    if every || flat.contains(&true) {
        let mut of_vertex: Vec<Vec<usize>> = vec![Vec::new(); pos.len()];
        for (fi, f) in faces.iter().enumerate() {
            for &v in &f.verts {
                of_vertex[v].push(fi);
            }
        }
        let mut others = Vec::new();
        for (a, fa) in faces.iter().enumerate() {
            if every || flat[a] {
                sharing_two_corners(a, fa, &of_vertex, &mut others, &mut two);
            }
        }
    }

    // 4. Faces in one plane must not overlap (their own vertices and edges can all be shared, so
    //    checks 1 to 3 cannot see a zero-thickness fin). #164: two faces whose corners all lie on
    //    their planes, within `SNAP_FLOOR` (rounding noise, the floor a boolean's snap uses for
    //    its operands' corners), are tried only when they share two corners or more, found
    //    through their corners as check 5 finds them (`sharing_two_corners`). Two such faces in
    //    one plane that share at most one corner and overlap are found by checks 1 to 3, or by
    //    this check's question put to what checks 2 and 3 just pass (`NearMisses`). A pair with a
    //    face whose corners are off its plane, as a bowed face's may be up to `PLANARITY`, is
    //    tried as before #164, every face near the other: with the bow, such faces a little past
    //    the merge distance apart pass checks 1 to 3, and a boolean, snapping the corners onto
    //    the plane, would bring them within it (pinned by
    //    `issue_164_a_solid_the_check_passes_can_still_be_combined`). Each such pair is judged as
    //    it is met: a solid whose faces are all off their planes can have half its faces squared
    //    of them, too many to keep.
    let overlapping = |&(a, b): &(usize, usize)| {
        #[cfg(test)]
        CHECK_4_PAIRS.with(|c| c.set(c.get() + 1));
        overlap_in_one_plane(&faces[a], &faces[b], &pos)
    };
    let mut first = two
        .iter()
        .copied()
        .filter(|&(a, b)| flat[a] && flat[b])
        .find(overlapping);
    for (a, fa) in faces.iter().enumerate().filter(|&(a, _)| !flat[a]) {
        for &b in near(fa.lo, fa.hi, POINT_MERGE * 2.0).iter() {
            #[cfg(test)]
            CHECK_4_LOOKED.with(|c| c.set(c.get() + 1));
            let pair = (a.min(b), a.max(b));
            // Two faces off their planes are met from both sides: tried from the first.
            if b == a || (!flat[b] && b < a) || first.is_some_and(|f| pair >= f) {
                continue;
            }
            if overlapping(&pair) {
                first = Some(pair);
            }
        }
    }
    if let Some((a, b)) = first {
        return Some(SelfHit::FacesOverlap { a, b });
    }

    // 5. #38: faces in different planes crossing along the line between two corners they
    //    share (#165: every pair check 4 does not take as lying in one plane, nearly parallel
    //    ones included, see `cross_along_shared_line`). That line is where their planes meet;
    //    when it is an edge of neither face,
    //    every edge near it starts at one of the two corners and leaves the other face's
    //    plane there, so checks 1 to 3 cannot see the faces cross along it. Where both faces
    //    cover a stretch of it longer than the merge distance either way, they meet there
    //    through their insides. Only faces sharing two corners can, so the pairs are found
    //    through each corner's faces (a few per corner), not by trying every face near each.
    //    All the corners two such faces share lie on that line, so the stretch from the first
    //    to the last is tested once (a pair sharing thousands of corners along one edge is
    //    one test, not one per two corners).
    // A file saved before check 5 opens as saved (`every` false, see
    // `self_intersection_as_saved`).
    if every {
        for &(a, b) in &two {
            if cross_along_shared_line(&faces[a], &faces[b], &pos) {
                return Some(SelfHit::FacesCross { a, b });
            }
        }
    }

    // 3. Edges sharing no vertex must keep their distance. Each edge's least x is kept beside it:
    //    the sweep reads it for every edge it looks at. The faces at two edges just past the
    //    merge distance, as at check 2's corners, are put to check 4's question (#164); a pair
    //    it refuses is reported only once this check has found nothing. Where either edge is
    //    long, the distance can have lost their crossing to rounding, so it is worked out a
    //    second way (`LONG_EDGE`, `NEAR_PARALLEL`).
    let mut misses: Option<NearMisses> = None;
    let lo_x = |k: usize| pos[edges[k].0].x.min(pos[edges[k].1].x);
    let mut order: Vec<(f64, usize)> = (0..edges.len()).map(|k| (lo_x(k), k)).collect();
    order.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (n, &(_, x)) in order.iter().enumerate() {
        let (a, b) = edges[x];
        let (pa, pb) = (pos[a], pos[b]);
        let hi_x = pa.x.max(pb.x) + NEAR_MISS;
        let long = pa.distance_squared(pb) > LONG_EDGE * LONG_EDGE;
        for &(lo, y) in &order[n + 1..] {
            if lo > hi_x {
                break;
            }
            let (c, d) = edges[y];
            if a == c || a == d || b == c || b == d {
                continue;
            }
            let (pc, pd) = (pos[c], pos[d]);
            if !overlap(pa.min(pb), pa.max(pb), pc.min(pd), pc.max(pd), NEAR_MISS) {
                continue;
            }
            let gap = seg_seg_distance(pa, pb, pc, pd);
            let long = long || pc.distance_squared(pd) > LONG_EDGE * LONG_EDGE;
            if gap > NEAR_MISS && !long {
                continue;
            }
            // A contact only where their boxes are within `POINT_MERGE` too, as in check 2: the
            // distance can round down to it from a few doubles past.
            if gap <= POINT_MERGE
                && overlap(pa.min(pb), pa.max(pb), pc.min(pd), pc.max(pd), POINT_MERGE)
            {
                return Some(SelfHit::EdgesTouch {
                    a: (a, b),
                    b: (c, d),
                });
            }
            let lost =
                long && crossing_gap_near_parallel(pa, pb, pc, pd).is_some_and(|g| g <= NEAR_MISS);
            if gap <= NEAR_MISS || lost {
                misses
                    .get_or_insert_with(|| NearMisses::new(brep, &faces, &pos))
                    .edges(x, y, lost);
            }
        }
    }
    if !near_corners.is_empty() {
        misses
            .get_or_insert_with(|| NearMisses::new(brep, &faces, &pos))
            .corners(&near_corners);
    }
    if let Some((a, b)) = misses.and_then(|m| m.first) {
        return Some(SelfHit::FacesOverlap { a, b });
    }

    // 1, the chords again (#179). Both ends of a chord are corners of the face, so all of it
    //    lies within `PLANARITY` of the face's plane; turned off the axes, the exact test's two
    //    points are rounded a hair off it and, both on one side of every triangle's plane, are
    //    passed. In the face's own plane, a stretch of the chord inside the face and more than
    //    the merge distance from all its edges is a contact (`covered`, as check 5 judges its
    //    line). Run last, so a solid one of the checks above finds is reported as before; not
    //    for a saved file (`every` false), which opens as it was saved.
    if every {
        for (i, j, fi) in chords {
            if covered(pos[i], pos[j], &[&faces[fi]]) {
                return Some(SelfHit::EdgeThroughFace {
                    edge: (i, j),
                    face: fi,
                });
            }
        }
    }
    None
}

/// The solid's corners (each one's ordinal, and the positions in that order) and its faces as
/// the checks read them.
#[allow(clippy::type_complexity)]
fn face_data_of(
    b: &Brep,
) -> (
    std::collections::BTreeMap<crate::ids::VertexId, usize>,
    Vec<DVec3>,
    Vec<FaceData>,
) {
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
    (vindex, pos, faces)
}

/// The pairs `(a, b)` of face `a` (`fa`) and each face `b` after it sharing two of its corners
/// or more, `b` ascending, pushed to `two` (`others` is room to work in). They are found
/// through `a`'s corners other than its busiest: a face sharing two corners shares one of
/// those. The busiest is passed over because a cone's apex, or a fan's centre, can hold
/// thousands of faces, each sharing only it with the rest (#164). Check 5 tries these pairs,
/// check 4 those whose faces both lie on their planes.
fn sharing_two_corners(
    a: usize,
    fa: &FaceData,
    of_vertex: &[Vec<usize>],
    others: &mut Vec<usize>,
    two: &mut Vec<(usize, usize)>,
) {
    let busiest = fa.verts.iter().copied().max_by_key(|&v| of_vertex[v].len());
    others.clear();
    others.extend(
        fa.verts
            .iter()
            .filter(|&&v| Some(v) != busiest)
            .flat_map(|&v| of_vertex[v].iter().copied())
            .filter(|&b| b > a),
    );
    others.sort_unstable();
    // A face listed twice shares two of these corners; once, it shares two when it holds the
    // busiest too (each corner's faces are listed in face order).
    let mut k = 0;
    while k < others.len() {
        let b = others[k];
        let mut n = 1;
        while k + n < others.len() && others[k + n] == b {
            n += 1;
        }
        #[cfg(test)]
        CHECK_4_LOOKED.with(|c| c.set(c.get() + 1));
        if n > 1 || busiest.is_some_and(|c| of_vertex[c].binary_search(&b).is_ok()) {
            two.push((a, b));
        }
        k += n;
    }
}

/// Whether every corner of `f` is within `SNAP_FLOOR` of its plane (#164, check 4): off it
/// by no more than rounding noise, the floor a boolean's snap uses for its operands'
/// corners (`crate::snap`).
fn on_its_plane(f: &FaceData, pos: &[DVec3]) -> bool {
    f.verts
        .iter()
        .all(|&v| f.plane.signed_distance(pos[v]).abs() <= SNAP_FLOOR)
}

/// Whether check 4 takes faces `fa` and `fb` (`fa` first in face order) as lying in one plane,
/// and so judges them by whether they overlap in area: their planes are parallel
/// ([`planes_parallel`]) and every corner of `fb` is within `POINT_MERGE` of `fa`'s plane.
/// #165: check 5 passes over these pairs and no others.
fn in_one_plane(fa: &FaceData, fb: &FaceData, pos: &[DVec3]) -> bool {
    planes_parallel(fa.plane.normal, fb.plane.normal)
        && !fb
            .verts
            .iter()
            .any(|&v| fa.plane.signed_distance(pos[v]).abs() > POINT_MERGE)
}

/// Check 4's question of faces `fa` and `fb` (`fa` first in face order): whether they lie in one
/// plane ([`in_one_plane`]) and overlap in area.
fn overlap_in_one_plane(fa: &FaceData, fb: &FaceData, pos: &[DVec3]) -> bool {
    overlap(fa.lo, fa.hi, fb.lo, fb.hi, POINT_MERGE)
        && in_one_plane(fa, fb, pos)
        && overlap_in_area(fa, fb, pos)
}

/// Check 4's question put to the faces at each near miss (#164): a corner and a face, or two
/// edges, that checks 2 and 3 pass just past the merge distance (up to [`NEAR_MISS`]). Two faces
/// on their planes that check 4 finds `POINT_MERGE` apart can have corners and edges a picometre
/// or two further apart than that; a boolean, snapping the corners onto the planes, then makes
/// them touch.
///
/// Two fans whose centres nearly meet put every edge of one near every edge of the other, so a
/// pair is judged as it is met and the edges are not kept. Most pairs are turned away by their
/// planes ([`could_be_missed`]); the rest are kept in `tried`, so that each has its overlap in
/// area worked out once at most (twice where check 3 lost a crossing to rounding), or once
/// more each time `tried` has filled up and been emptied.
struct NearMisses<'a> {
    faces: &'a [FaceData],
    pos: &'a [DVec3],
    /// The faces on the two sides of each edge, in `Brep::edges` order.
    sides: Vec<[usize; 2]>,
    tried: std::collections::HashSet<(usize, usize, bool)>,
    /// The first pair in face order, so far, that check 4 refuses.
    first: Option<(usize, usize)>,
}

impl<'a> NearMisses<'a> {
    /// A face with more corners than this is looked up in `tried` before its corners are read.
    const MANY_CORNERS: usize = 64;
    /// `tried` is emptied at this many pairs (about 30 MB), so its memory has a bound.
    const TRIED_MAX: usize = 900_000;

    #[cold]
    #[inline(never)]
    fn new(b: &Brep, faces: &'a [FaceData], pos: &'a [DVec3]) -> Self {
        let ordinal: std::collections::BTreeMap<_, usize> =
            b.faces().enumerate().map(|(i, (k, _))| (k, i)).collect();
        let face = |he| {
            let lp = b.half_edge(he).expect("half-edge").lp;
            ordinal[&b.lp(lp).expect("loop").face]
        };
        let sides = b
            .edges()
            .map(|(_, e)| [face(e.he), face(e.twin.unwrap_or(e.he))])
            .collect();
        NearMisses {
            faces,
            pos,
            sides,
            tried: Default::default(),
            first: None,
        }
    }

    /// The edges `x` and `y`, by their place in `Brep::edges`. `lost`: check 3 lost their
    /// crossing to rounding ([`crossing_gap_near_parallel`]), however near the faces are.
    #[cold]
    #[inline(never)]
    fn edges(&mut self, x: usize, y: usize, lost: bool) {
        for a in self.sides[x] {
            for b in self.sides[y] {
                self.ask(a, b, lost);
            }
        }
    }

    /// Pairs of a corner and a face.
    fn corners(&mut self, near: &[(usize, usize)]) {
        let mut of_vertex: Vec<Vec<usize>> = vec![Vec::new(); self.pos.len()];
        for (fi, f) in self.faces.iter().enumerate() {
            for &v in &f.verts {
                of_vertex[v].push(fi);
            }
        }
        for &(v, f) in near {
            for &g in &of_vertex[v] {
                self.ask(f, g, false);
            }
        }
    }

    fn ask(&mut self, a: usize, b: usize, lost: bool) {
        let pair = (a.min(b), a.max(b));
        if a == b || self.first.is_some_and(|f| pair >= f) {
            return;
        }
        let (fa, fb) = (&self.faces[pair.0], &self.faces[pair.1]);
        if !planes_parallel(fa.plane.normal, fb.plane.normal) {
            return;
        }
        let many = fb.verts.len() > Self::MANY_CORNERS;
        let key = (pair.0, pair.1, lost);
        if self.tried.len() >= Self::TRIED_MAX {
            self.tried.clear();
        }
        if many && !self.tried.insert(key) {
            return;
        }
        if !in_one_plane(fa, fb, self.pos) || !(lost || could_be_missed(fa, fb, self.pos)) {
            return;
        }
        if !many && !self.tried.insert(key) {
            return;
        }
        #[cfg(test)]
        NEAR_MISS_PAIRS.with(|c| c.set(c.get() + 1));
        if overlap_in_one_plane(fa, fb, self.pos) {
            self.first = Some(pair);
        }
    }
}

/// Whether faces `fa` and `fb` in one plane ([`in_one_plane`], `fa` first in face order) are so
/// near the merge distance apart that checks 1 to 3 may pass an overlap of the two: with every
/// corner of `fb` nearer `fa`'s plane than `POINT_MERGE - PLANARITY`, corners and edges off
/// their planes by `SNAP_FLOOR` are still within `POINT_MERGE` where the faces overlap.
fn could_be_missed(fa: &FaceData, fb: &FaceData, pos: &[DVec3]) -> bool {
    fb.verts
        .iter()
        .any(|&v| fa.plane.signed_distance(pos[v]).abs() >= POINT_MERGE - PLANARITY)
}

/// Check 4 for faces `fa` and `fb` that lie in one plane ([`in_one_plane`]): whether they
/// overlap by more than `AREA_EPS`, both drawn in `fa`'s plane.
fn overlap_in_area(fa: &FaceData, fb: &FaceData, pos: &[DVec3]) -> bool {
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
    sawhorse_tessellate::overlay::area(&shared) > crate::tolerance::AREA_EPS
}

/// Check 5 for faces `fa` and `fb` (`fa` first in face order): whether they share two corners
/// or more and cross (or touch) along the line from the first to the last, where that line is
/// not an edge of either ([`covered_by_both`]).
///
/// #165: a pair is passed over only when check 4 takes it ([`in_one_plane`]), which judges it
/// by overlap. Every other pair is judged by how far the two faces reach past the line, along
/// it and beside it, whatever the angle between their planes. Before, check 5 passed over every
/// pair whose planes were parallel as [`planes_parallel`] tests it (an angle under about
/// 4.5e-5 rad), and check 4 took only those within `POINT_MERGE` of one plane: faces about 2 m
/// across crossing at 1.1e-5 to 4.4e-5 rad, their corners 14 to 62 um through each other,
/// were found by neither.
fn cross_along_shared_line(fa: &FaceData, fb: &FaceData, pos: &[DVec3]) -> bool {
    if in_one_plane(fa, fb, pos) {
        return false;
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
        return false;
    }
    // Two corners that are an edge of either face: where it is an edge of one, check 1 sees it
    // as a chord through the other.
    if corners.len() == 2 {
        let key = (corners[0], corners[1]);
        if fa.edges.contains(&key) || fb.edges.contains(&key) {
            return false;
        }
    }
    let (first, last) = line_ends(fa, fb, &corners, pos);
    covered_by_both(pos[first], pos[last], fa, fb)
}

/// The first and the last of `corners` (two or more, shared by faces `fa` and `fb`) along the
/// line where the faces' planes meet.
///
/// Where the planes are not parallel ([`planes_parallel`]), as before #165: the corners in
/// order along the cross product of the normals. Where they are, that product is tiny and its
/// direction is noise: a shared corner may lie off the line the fitted planes meet along by its
/// faces' flatness over the sine of the angle, centimetres at these angles. The corners
/// themselves lie on the line, so the ends are found from them alone: the corner farthest from
/// the first one listed is an end, and the corner farthest from that end is the other.
fn line_ends(fa: &FaceData, fb: &FaceData, corners: &[usize], pos: &[DVec3]) -> (usize, usize) {
    if planes_parallel(fa.plane.normal, fb.plane.normal) {
        let farthest = |from: DVec3| {
            corners
                .iter()
                .copied()
                .max_by(|x, y| {
                    pos[*x]
                        .distance_squared(from)
                        .total_cmp(&pos[*y].distance_squared(from))
                })
                .expect("two corners")
        };
        let first = farthest(pos[corners[0]]);
        return (first, farthest(pos[first]));
    }
    let dir = fa.plane.normal.cross(fb.plane.normal);
    let along = |x: &usize, y: &usize| pos[*x].dot(dir).total_cmp(&pos[*y].dot(dir));
    let first = corners.iter().copied().min_by(along).expect("two corners");
    let last = corners.iter().copied().max_by(along).expect("two corners");
    (first, last)
}

/// Check 5 (#38): whether the segment from `p` to `q`, on the line where the planes of faces
/// `fa` and `fb` meet, has a stretch inside both faces and more than the merge distance from
/// every edge of either, holes' included ([`covered`]).
fn covered_by_both(p: DVec3, q: DVec3, fa: &FaceData, fb: &FaceData) -> bool {
    covered(p, q, &[fa, fb])
}

/// Whether the segment from `p` to `q`, lying in the plane of each face of `fs`, has a stretch
/// inside every one of them and more than the merge distance from every edge of each, holes'
/// included: check 5's line in two faces (#38), check 1's chord in one (#179). Each edge rules
/// out the part of the segment within the merge distance of it, in its face's plane (one
/// interval: the distance is convex along the segment). No edge crosses what is left, so along
/// each clear stretch each face is there throughout or not at all, and the stretch's middle
/// decides.
fn covered(p: DVec3, q: DVec3, fs: &[&FaceData]) -> bool {
    if p.distance(q) <= 2.0 * POINT_MERGE {
        return false;
    }
    let mut near: Vec<(f64, f64)> = Vec::new();
    for f in fs {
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
            if fs.iter().all(|f| inside(f, t)) {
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
    use crate::boolean::BoolOp;
    use crate::brep::{PolyFace, Polys};
    use crate::object::Object;
    use crate::tolerance::{LENGTH_EPS, MAX_COORD};

    fn v(x: f64, y: f64, z: f64) -> DVec3 {
        DVec3::new(x, y, z)
    }

    /// Numbers in [0, 1) from `seed`: the step of lane 16's generator in this file, with the
    /// top 53 bits for the fraction (#164's tests).
    fn lcg(mut seed: u64) -> impl FnMut() -> f64 {
        move || {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 11) as f64 / (1u64 << 53) as f64
        }
    }

    /// What `near` hands back for `lo..hi`, how many cell entries it gathered and whether it
    /// walked the occupied cells.
    fn near_counting(g: &FaceGrid, lo: DVec3, hi: DVec3) -> (Vec<usize>, usize, bool) {
        GRID_GATHERED.with(|c| c.set(0));
        GRID_WALKS.with(|c| c.set(0));
        let out = g.near(lo, hi, 0.0);
        (
            out,
            GRID_GATHERED.with(|c| c.get()),
            GRID_WALKS.with(|c| c.get()) == 1,
        )
    }

    #[test]
    fn issue_164_a_grid_query_gathers_about_as_many_entries_as_there_are_faces_at_most() {
        // A face sits in up to GRID_MAX_CELLS cells, so a query over the whole grid could
        // gather that many entries per face before sorting them, where `main` handed back each
        // face once. Past as many entries as faces, the query hands back every face (more than
        // meet it, never fewer, in order): the gathering stops within one cell of that.
        // 160 faces 0.1 wide set a cell of 0.2; 140 faces 0.5 wide each span 27 to 64 cells.
        let n = 300;
        let boxes: Vec<(DVec3, DVec3)> = (0..n)
            .map(|i| {
                let k = i as f64;
                let lo = v(k * 0.37 % 10.0, k * 0.61 % 10.0, k * 0.83 % 10.0);
                (lo, lo + DVec3::splat(if i < 160 { 0.1 } else { 0.5 }))
            })
            .collect();
        let normals = vec![DVec3::new(0.6, 0.0, 0.8); n];
        let g = FaceGrid::new(&boxes, &normals).unwrap();
        assert!(g.big.is_empty());
        let entries: usize = g.bins.values().map(Vec::len).sum();
        assert!(
            entries > 4 * n,
            "{entries} entries: each face in several cells"
        );
        let largest = g.bins.values().map(Vec::len).max().unwrap();
        let (all, gathered, walked) = near_counting(&g, v(-5.0, -5.0, -5.0), v(20.0, 20.0, 20.0));
        assert_eq!(all, (0..n).collect::<Vec<_>>());
        assert!(
            walked,
            "a query over more cells than are occupied walks the occupied ones"
        );
        assert!(
            gathered <= n + largest,
            "{gathered} gathered, {n} faces, {largest} in the largest cell"
        );
        // A query of one point walks its own cell, never the occupied ones.
        let p = boxes[7].0 + DVec3::splat(0.05);
        let (some, gathered, walked) = near_counting(&g, p, p);
        assert!(!walked);
        assert!(some.contains(&7));
        assert!(some.len() < n);
        assert_eq!(gathered, g.bins[&g.at(p)].len());
    }

    /// The first contact `detail` finds, and how many pairs check 4 tried for it.
    fn detail_counting(b: &Brep, grid: bool) -> (Option<SelfHit>, usize) {
        CHECK_4_PAIRS.with(|c| c.set(0));
        CHECK_4_LOOKED.with(|c| c.set(0));
        let hit = detail(b, grid);
        (hit, CHECK_4_PAIRS.with(|c| c.get()))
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
        Brep::build(&joined(a, b)).unwrap()
    }

    /// Many cubes in one B-rep (each its own shell).
    fn cubes(at: &[(DVec3, f64)]) -> Brep {
        let p = at[1..]
            .iter()
            .fold(cube_polys(at[0].0, at[0].1), |p, &(o, s)| {
                joined(p, cube_polys(o, s))
            });
        Brep::build(&p).unwrap()
    }

    /// `q`'s points and faces added to `p`'s (each keeps its own shell).
    fn joined(mut p: Polys, q: Polys) -> Polys {
        let n = p.points.len();
        p.points.extend(q.points);
        for mut f in q.faces {
            f.outer.iter_mut().for_each(|i| *i += n);
            f.holes
                .iter_mut()
                .for_each(|h| h.iter_mut().for_each(|i| *i += n));
            p.faces.push(f);
        }
        p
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

    /// A prism of `n` sides round a circle of radius `r`, `h` tall along `axis`, its base
    /// centred on `at`.
    fn prism_polys(n: usize, r: f64, h: f64, axis: DVec3, at: DVec3) -> Polys {
        let w = axis.normalize();
        let u = w.any_orthonormal_vector();
        let s = w.cross(u);
        let mut points: Vec<DVec3> = (0..n)
            .map(|i| {
                let t = std::f64::consts::TAU * i as f64 / n as f64;
                at + (u * t.cos() + s * t.sin()) * r
            })
            .collect();
        let top: Vec<DVec3> = points.iter().map(|p| *p + w * h).collect();
        points.extend(top);
        let mut faces = vec![
            PolyFace::new((0..n).rev().collect(), vec![]),
            PolyFace::new((n..2 * n).collect(), vec![]),
        ];
        faces.extend((0..n).map(|i| {
            let j = (i + 1) % n;
            PolyFace::new(vec![i, j, n + j, n + i], vec![])
        }));
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    /// A pyramid of `n` sides round a circle of radius `r` on the ground, its apex `h` up.
    fn pyramid_polys(n: usize, r: f64, h: f64) -> Polys {
        let mut points: Vec<DVec3> = (0..n)
            .map(|i| {
                let t = std::f64::consts::TAU * i as f64 / n as f64;
                v(r * t.cos(), r * t.sin(), 0.0)
            })
            .collect();
        points.push(v(0.0, 0.0, h));
        let mut faces = vec![PolyFace::new((0..n).rev().collect(), vec![])];
        faces.extend((0..n).map(|i| PolyFace::new(vec![i, (i + 1) % n, n], vec![])));
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    /// A comb `teeth` teeth long along x, each `w` wide with a gap of `w`, `len` long in y
    /// from a back `len / 2` deep, `t` thick in z. Each side of a tooth is two faces (a corner
    /// halfway along it, as an import can hold), so about two thirds of the faces are square
    /// to x.
    fn comb_polys(teeth: usize, w: f64, len: f64, t: f64) -> Polys {
        let back = len / 2.0;
        let top = back + len;
        let x = |k: usize| k as f64 * 2.0 * w;
        let end = x(teeth - 1) + w;
        let mut ring = vec![DVec2::new(0.0, 0.0), DVec2::new(end, 0.0)];
        for k in (0..teeth).rev() {
            let (left, right) = (x(k), x(k) + w);
            let from = if k == teeth - 1 { 0.0 } else { back };
            if k < teeth - 1 {
                ring.push(DVec2::new(right, back));
            }
            ring.push(DVec2::new(right, (from + top) / 2.0));
            ring.push(DVec2::new(right, top));
            ring.push(DVec2::new(left, top));
            let to = if k == 0 { 0.0 } else { back };
            ring.push(DVec2::new(left, (top + to) / 2.0));
            if k > 0 {
                ring.push(DVec2::new(left, back));
            }
        }
        let n = ring.len();
        let mut points: Vec<DVec3> = ring.iter().map(|p| v(p.x, p.y, 0.0)).collect();
        points.extend(ring.iter().map(|p| v(p.x, p.y, t)));
        let mut faces = vec![
            PolyFace::new((0..n).rev().collect(), vec![]),
            PolyFace::new((n..2 * n).collect(), vec![]),
        ];
        faces.extend((0..n).map(|i| {
            let j = (i + 1) % n;
            PolyFace::new(vec![i, j, n + j, n + i], vec![])
        }));
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    /// Each face's box and plane normal, as `detail` hands them to the grids.
    fn boxes_and_normals(b: &Brep) -> (Vec<(DVec3, DVec3)>, Vec<DVec3>) {
        b.faces()
            .map(|(_, f)| {
                let pts: Vec<DVec3> = f
                    .loops()
                    .flat_map(|l| b.loop_vertices(l))
                    .map(|k| b.vertex(k).expect("vertex").pos)
                    .collect();
                let lo = pts
                    .iter()
                    .fold(DVec3::splat(f64::INFINITY), |m, p| m.min(*p));
                let hi = pts
                    .iter()
                    .fold(DVec3::splat(f64::NEG_INFINITY), |m, p| m.max(*p));
                ((lo, hi), f.plane.normal)
            })
            .unzip()
    }

    /// The most faces one query of the grid hands back, over a query by each face's box.
    fn widest_query(g: &FaceGrid, boxes: &[(DVec3, DVec3)]) -> usize {
        boxes
            .iter()
            .map(|b| g.near(b.0, b.1, POINT_MERGE * 2.0).len())
            .max()
            .expect("at least one face to query")
    }

    #[test]
    fn issue_164_a_prism_with_narrow_sides_keeps_each_grid_query_small() {
        // One cell for all three axes, twice the median of the faces' largest sides, was twice
        // the prism's height: its 2,000 sides fell in a few cells and a query by a side's box
        // handed back up to about half of them (1,004 on the code before #164). A cell per
        // axis follows the sides' narrow extent across x and y.
        let b = Brep::build(&prism_polys(2000, 1.0, 0.5, DVec3::Z, DVec3::ZERO)).unwrap();
        let (boxes, normals) = boxes_and_normals(&b);
        let g = FaceGrid::new(&boxes, &normals).expect("2,002 faces use the grid");
        assert!(
            g.big.len() <= 2,
            "only the two ends span many cells: {}",
            g.big.len()
        );
        let widest = widest_query(&g, &boxes[2..]);
        assert!(widest <= 40, "a side's query handed back {widest} faces");
        assert_eq!(g.cell.z, 1.0, "along the axis: twice the height");
        assert_eq!(g.cell.x, POINT_MERGE * 1e3);
        assert_eq!(g.cell.y, POINT_MERGE * 1e3);
    }

    #[test]
    fn issue_164_a_comb_whose_faces_are_mostly_square_to_x_keeps_a_cell_its_teeth_fit() {
        // Two thirds of the comb's faces are square to x, so the median of every face's extent
        // along x is zero; a cell from it would sit at the floor (1 cm) and each tooth's end,
        // 0.64 m wide, would span 65 cells, into the list every query tries. Faces
        // square to an axis say nothing of how faces spread along it and are left out of its
        // median.
        let b = Brep::build(&comb_polys(100, 0.64, 1.0, 0.5)).unwrap();
        assert!(crate::validate::validate(&b).unwrap().watertight);
        assert_eq!(detail(&b, false), None, "the comb is a clean solid");
        let (boxes, normals) = boxes_and_normals(&b);
        assert!(
            normals.iter().all(|n| n.x.abs() == 1.0 || n.x == 0.0),
            "every face square to x or along it"
        );
        let square_to_x = normals.iter().filter(|n| n.x.abs() > 0.5).count();
        assert!(
            square_to_x * 3 >= boxes.len() * 2 - 6,
            "{square_to_x} of {}",
            boxes.len()
        );
        let g = FaceGrid::new(&boxes, &normals).expect("the grid");
        assert!(g.cell.x >= 0.64, "{}", g.cell.x);
        // The back, the top and the underside run the comb's whole length.
        assert!(
            g.big.len() <= 3,
            "{} faces in the list every query tries",
            g.big.len()
        );
        let widest = widest_query(&g, &boxes[3..]);
        assert!(widest <= 40, "a query handed back {widest} faces");
    }

    #[test]
    fn issue_164_an_axis_every_face_is_square_to_takes_the_cell_from_the_largest_sides() {
        // Cubes: two faces in six are square to each axis; each axis takes the median of the
        // four that are not (1 m, the cell 2 m). An axis every face is square to has no such
        // median: no closed solid is flat, so this is reached only by hand, with boxes, and
        // that axis takes one cell from the faces' largest sides, as before #164.
        let row: Vec<(DVec3, f64)> = (0..20)
            .map(|i| (v(i as f64 * 2.0, 0.0, 0.0), 1.0))
            .collect();
        let b = cubes(&row);
        let (boxes, normals) = boxes_and_normals(&b);
        let g = FaceGrid::new(&boxes, &normals).unwrap();
        assert_eq!(g.cell, DVec3::splat(2.0));
        let flat: Vec<(DVec3, DVec3)> = (0..64)
            .map(|i| (v(i as f64, 0.0, 0.0), v(i as f64 + 0.5, 0.25, 0.0)))
            .collect();
        let up = vec![DVec3::Z; 64];
        let g = FaceGrid::new(&flat, &up).unwrap();
        assert_eq!(
            g.cell.z, 1.0,
            "the median of the largest sides (0.5), twice"
        );
        assert_eq!(g.cell.x, 1.0);
        assert_eq!(g.cell.y, 0.5);
    }

    #[test]
    fn issue_164_planes_are_parallel_within_the_limit_either_way_round_and_not_past_it() {
        // One minus the cosine at most PLANES_PARALLEL (1e-9): planes about 4.47e-5 radians
        // apart or less. 4e-5 is inside, 5e-5 past it, either sign, either order.
        let turned = |t: f64| DVec3::new(t.cos(), t.sin(), 0.0);
        for (t, parallel) in [(0.0, true), (4e-5, true), (5e-5, false), (3e-4, false)] {
            for n in [turned(t), -turned(t), turned(-t)] {
                assert_eq!(planes_parallel(DVec3::X, n), parallel, "{t} {n}");
                assert_eq!(planes_parallel(n, DVec3::X), parallel, "{t} {n}");
            }
        }
    }

    /// The grid's cell along x for faces given as (extent along x, normal), 0.25 along y and z.
    fn cell_x(faces: &[(f64, DVec3)]) -> f64 {
        let boxes: Vec<(DVec3, DVec3)> = faces
            .iter()
            .enumerate()
            .map(|(i, &(e, _))| (v(i as f64, 0.0, 0.0), v(i as f64 + e, 0.25, 0.25)))
            .collect();
        let normals: Vec<DVec3> = faces.iter().map(|f| f.1).collect();
        FaceGrid::new(&boxes, &normals).unwrap().cell.x
    }

    /// `n` copies of (extent, normal), then `m` copies of another.
    fn faces_of(n: usize, a: (f64, DVec3), m: usize, b: (f64, DVec3)) -> Vec<(f64, DVec3)> {
        std::iter::repeat_n(a, n)
            .chain(std::iter::repeat_n(b, m))
            .collect()
    }

    #[test]
    fn issue_164_the_cell_along_an_axis_is_twice_the_median_extent_of_the_faces_not_square_to_it() {
        let z = DVec3::Z;
        // The median, not the smallest or the mean: 30 faces 1/8 wide, 70 faces 1/4.
        assert_eq!(cell_x(&faces_of(30, (0.125, z), 70, (0.25, z))), 0.5);
        // A face square to x either way round is left out: 60 facing -x (no extent along x)
        // and 40 facing z, 1/4 wide.
        assert_eq!(cell_x(&faces_of(60, (0.0, -DVec3::X), 40, (0.25, z))), 0.5);
        assert_eq!(cell_x(&faces_of(60, (0.0, DVec3::X), 40, (0.25, z))), 0.5);
        // A face slanted to x is not square to it: 60 with a normal 0.6 along x, 1/4 wide, and
        // 40 facing z, 1/8 wide; the median of all 100 is 1/4.
        let slant = DVec3::new(0.6, 0.8, 0.0);
        assert_eq!(cell_x(&faces_of(60, (0.25, slant), 40, (0.125, z))), 0.5);
        assert_eq!(cell_x(&faces_of(60, (0.25, -slant), 40, (0.125, z))), 0.5);
        // At the parallel test's limit: a normal 1 - PLANES_PARALLEL along x is square to it,
        // either sign, and so is one a double past it; one a double short of it is not.
        let at = 1.0 - PLANES_PARALLEL;
        let past = f64::from_bits(at.to_bits() + 1);
        let short = f64::from_bits(at.to_bits() - 1);
        for nx in [at, -at, past, -past] {
            let n = DVec3::new(nx, 0.0, 0.0);
            assert_eq!(
                cell_x(&faces_of(60, (0.25, n), 40, (0.125, z))),
                0.25,
                "{nx}: square to x, so the 40 faces 1/8 wide set the cell"
            );
        }
        for nx in [short, -short] {
            let n = DVec3::new(nx, 0.0, 0.0);
            assert_eq!(
                cell_x(&faces_of(60, (0.25, n), 40, (0.125, z))),
                0.5,
                "{nx}: not square to x, so its 60 faces 1/4 wide count"
            );
        }
    }

    #[test]
    fn issue_164_a_grid_query_hands_back_every_face_whose_box_meets_it_in_order() {
        // `near` may hand back more faces than meet the query, never fewer, ascending and each
        // once: the checks try faces in that order, so the first contact reported is the one
        // trying every face finds. Random boxes, thin and long along each axis, and queries
        // from a point to past the whole grid (over the cells worth walking, the occupied
        // cells are walked instead).
        let mut rnd = lcg(0x2026_1203_u64);
        for round in 0..200 {
            let n = 64 + (rnd() * 300.0) as usize;
            let mut boxes = Vec::with_capacity(n);
            let mut normals = Vec::with_capacity(n);
            for _ in 0..n {
                let lo = v(rnd() * 10.0, rnd() * 10.0, rnd() * 10.0);
                let axis = (rnd() * 4.0) as usize;
                let mut size = v(rnd(), rnd(), rnd()) * 0.05;
                if axis < 3 {
                    size[axis] = rnd() * 8.0;
                    size[(axis + 1) % 3] = 0.0;
                }
                boxes.push((lo, lo + size));
                let mut nrm = v(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
                if axis < 3 {
                    nrm = DVec3::ZERO;
                    nrm[(axis + 1) % 3] = 1.0;
                }
                normals.push(nrm);
            }
            let g = FaceGrid::new(&boxes, &normals).unwrap();
            for _ in 0..20 {
                let a = v(rnd() * 12.0 - 1.0, rnd() * 12.0 - 1.0, rnd() * 12.0 - 1.0);
                let span = [0.0, 0.01, 0.5, 4.0, 20.0][(rnd() * 5.0) as usize];
                let z = a + v(rnd(), rnd(), rnd()) * span;
                let pad = POINT_MERGE * 2.0;
                let got = g.near(a, z, pad);
                assert!(got.windows(2).all(|w| w[0] < w[1]), "round {round}: order");
                for (i, b) in boxes.iter().enumerate() {
                    if overlap(a, z, b.0, b.1, pad) {
                        assert!(got.binary_search(&i).is_ok(), "round {round}: face {i}");
                    }
                }
            }
        }
    }

    #[test]
    fn issue_164_walking_the_occupied_cells_hands_back_what_walking_the_querys_cells_does() {
        // A large query walks the occupied cells instead of its own; the two must hand back the
        // same list exactly, not only every face whose box meets the query (most faces sit in
        // several cells, so a cell left out would rarely lose a face from that test).
        let mut rnd = lcg(0x0164_0303_u64);
        for round in 0..100 {
            let n = 64 + (rnd() * 200.0) as usize;
            let boxes: Vec<(DVec3, DVec3)> = (0..n)
                .map(|_| {
                    let lo = v(rnd() * 10.0, rnd() * 10.0, rnd() * 10.0);
                    (lo, lo + v(rnd(), rnd(), rnd()) * 0.3)
                })
                .collect();
            let normals = vec![DVec3::Z; n];
            let g = FaceGrid::new(&boxes, &normals).unwrap();
            for _ in 0..20 {
                let a = g.at(v(
                    rnd() * 12.0 - 1.0,
                    rnd() * 12.0 - 1.0,
                    rnd() * 12.0 - 1.0,
                ));
                let z = g.at(v(
                    rnd() * 12.0 - 1.0,
                    rnd() * 12.0 - 1.0,
                    rnd() * 12.0 - 1.0,
                ));
                let (a, z) = (
                    (a.0.min(z.0), a.1.min(z.1), a.2.min(z.2)),
                    (a.0.max(z.0), a.1.max(z.1), a.2.max(z.2)),
                );
                assert_eq!(
                    g.in_cells(a, z, true),
                    g.in_cells(a, z, false),
                    "round {round}"
                );
            }
        }
    }

    /// A turned leg 0.7 m long, as `tests/intersect_perf.rs` builds it: `n` sides, `k` rings of
    /// quads, its radius rising and falling along it, and an end of `n` corners at each end.
    fn turned_leg(n: usize, k: usize) -> Polys {
        let r = |j: usize| {
            let t = j as f64 / k as f64;
            0.02 + 0.008 * (t * 9.0 * std::f64::consts::PI).sin().abs() + 0.01 * t
        };
        let mut points = Vec::new();
        for j in 0..=k {
            let z = 0.7 * j as f64 / k as f64;
            for i in 0..n {
                let a = std::f64::consts::TAU * i as f64 / n as f64;
                points.push(v(r(j) * a.cos(), r(j) * a.sin(), z));
            }
        }
        let at = |j: usize, i: usize| j * n + i % n;
        let mut faces = vec![
            PolyFace::new((0..n).rev().map(|i| at(0, i)).collect(), vec![]),
            PolyFace::new((0..n).map(|i| at(k, i)).collect(), vec![]),
        ];
        for j in 0..k {
            for i in 0..n {
                let quad = vec![at(j, i), at(j, i + 1), at(j + 1, i + 1), at(j + 1, i)];
                faces.push(PolyFace::new(quad, vec![]));
            }
        }
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    /// A sphere of radius 1 in triangles: `n` round, `m` bands from pole to pole (`2 n (m - 1)`
    /// triangles).
    fn sphere_polys(n: usize, m: usize) -> Polys {
        let mut points = vec![DVec3::Z, -DVec3::Z];
        for j in 1..m {
            let (s, c) = (std::f64::consts::PI * j as f64 / m as f64).sin_cos();
            for i in 0..n {
                let t = std::f64::consts::TAU * i as f64 / n as f64;
                points.push(v(s * t.cos(), s * t.sin(), c));
            }
        }
        let at = |j: usize, i: usize| 2 + (j - 1) * n + i % n;
        let mut faces = Vec::new();
        for i in 0..n {
            faces.push(PolyFace::new(vec![0, at(1, i), at(1, i + 1)], vec![]));
            faces.push(PolyFace::new(
                vec![1, at(m - 1, i + 1), at(m - 1, i)],
                vec![],
            ));
            for j in 1..m - 1 {
                let (up, lo) = (j, j + 1);
                faces.push(PolyFace::new(
                    vec![at(lo, i), at(lo, i + 1), at(up, i + 1)],
                    vec![],
                ));
                faces.push(PolyFace::new(
                    vec![at(lo, i), at(up, i + 1), at(up, i)],
                    vec![],
                ));
            }
        }
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    #[test]
    fn issue_164_round_and_wide_solids_pass() {
        // Solids nothing is wrong with, whose faces check 4 used to sort through bins (#177):
        // spheres, a sphere whose poles are crowded, turned legs, pyramids, a prism of narrow
        // sides and a comb. Each passes, with the grid and without, and as saved.
        let solids = [
            sphere_polys(51, 25),
            sphere_polys(75, 35),
            sphere_polys(200, 60),
            sphere_polys(512, 6),
            turned_leg(48, 39),
            turned_leg(128, 199),
            pyramid_polys(200, 1.0, 0.5),
            pyramid_polys(2000, 1.0, 0.5),
            prism_polys(2000, 1.0, 0.5, DVec3::Z, DVec3::ZERO),
            comb_polys(100, 0.64, 1.0, 0.5),
        ];
        for (i, p) in solids.iter().enumerate() {
            let b = Brep::build(p).unwrap();
            assert_eq!(detail(&b, true), None, "solid {i}");
            assert_eq!(detail_with(&b, true, false), None, "solid {i}");
        }
        // Trying every face (no grid), on those small enough.
        for i in [0, 4, 6, 9] {
            let b = Brep::build(&solids[i]).unwrap();
            assert_eq!(detail(&b, false), None, "solid {i}");
        }
    }

    #[test]
    fn issue_164_a_fin_inside_a_pyramid_is_found_by_check_4() {
        // A sheet (a fin of no thickness) inside a pyramid: its two faces share every corner,
        // so only check 4 finds them. It finds them with the grid and without, and as a saved
        // file is read (check 4 runs then too).
        for n in [200usize, 400] {
            let p = joined(
                pyramid_polys(n, 1.0, 0.5),
                sheet_polys(v(0.0, 0.0, 0.1), v(0.1, 0.0, 0.1), v(0.0, 0.1, 0.15)),
            );
            let b = Brep::build(&p).unwrap();
            let faces = n + 1;
            let want = Some(SelfHit::FacesOverlap {
                a: faces,
                b: faces + 1,
            });
            assert_eq!(detail(&b, false), want, "pyramid {n}");
            assert_eq!(detail(&b, true), want, "pyramid {n}");
            assert_eq!(detail_with(&b, true, false), want, "pyramid {n}, as saved");
            assert_eq!(
                self_intersection_as_saved(&b),
                want,
                "pyramid {n}, as saved"
            );
        }
    }

    /// Faces of random boxes, some a fifth of a cell, some spanning several and six in the
    /// always-tried list, and random queries round them, from `seed`.
    fn random_grid(seed: u64) -> (FaceGrid, Vec<(DVec3, DVec3)>, impl FnMut() -> f64) {
        let mut rnd = lcg(seed);
        let n = 300;
        let boxes: Vec<(DVec3, DVec3)> = (0..n)
            .map(|i| {
                let lo = v(rnd() * 10.0, rnd() * 10.0, rnd() * 10.0);
                (
                    lo,
                    lo + DVec3::splat([0.1, 0.5, 8.0][(i >= 160) as usize + (i >= 294) as usize]),
                )
            })
            .collect();
        let normals = vec![DVec3::new(0.6, 0.0, 0.8); n];
        (FaceGrid::new(&boxes, &normals).unwrap(), boxes, rnd)
    }

    #[test]
    fn a_grid_query_finds_every_face_within_its_pad_on_both_sides() {
        // Every face whose box meets the query's box grown by `pad`, on either side, is handed
        // back, with pads up to a few cells: the high corner taken without its pad fails.
        let (g, boxes, mut rnd) = random_grid(0x0177_0123);
        for round in 0..500 {
            let lo = v(rnd() * 10.0, rnd() * 10.0, rnd() * 10.0);
            let hi = lo + v(rnd(), rnd(), rnd()) * 0.2;
            let pad = rnd() * g.cell.max_element() * 3.0;
            let out = g.near(lo, hi, pad);
            for (i, b) in boxes.iter().enumerate() {
                if overlap(lo, hi, b.0, b.1, pad) {
                    assert!(out.binary_search(&i).is_ok(), "round {round}: face {i}");
                }
            }
        }
    }

    /// A cylinder of `n` sides, radius 1 and 0.5 tall, each end a fan of `n` triangles round a
    /// centre corner (`3 n` faces), as `intersect_perf` builds it.
    fn fan_ended_cylinder(n: usize) -> Polys {
        let mut points: Vec<DVec3> = Vec::new();
        for z in [0.0, 0.5] {
            for i in 0..n {
                let t = std::f64::consts::TAU * i as f64 / n as f64;
                points.push(v(t.cos(), t.sin(), z));
            }
        }
        points.push(v(0.0, 0.0, 0.0));
        points.push(v(0.0, 0.0, 0.5));
        let (low, high) = (2 * n, 2 * n + 1);
        let mut faces = Vec::new();
        for i in 0..n {
            let j = (i + 1) % n;
            faces.push(PolyFace::new(vec![i, j, n + j, n + i], vec![]));
            faces.push(PolyFace::new(vec![low, j, i], vec![]));
            faces.push(PolyFace::new(vec![high, n + i, n + j], vec![]));
        }
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    #[test]
    fn issue_164_check_4_tries_a_few_pairs_a_face_on_fans_and_pyramids() {
        // Faces on their planes, as these are, are tried by check 4 only when they share two
        // corners, found as check 5 finds them: a few per face, with the grid or without. A
        // fan's triangles all lie in one plane and all reach the centre, so trying the faces
        // near each tried every pair; a pyramid's base tries every side.
        for n in [200, 2000] {
            let b = Brep::build(&fan_ended_cylinder(n)).unwrap();
            let faces = 3 * n;
            let (hit, with_grid) = detail_counting(&b, true);
            assert_eq!(hit, None, "fan {n}");
            let (hit, every) = detail_counting(&b, false);
            assert_eq!(hit, None, "fan {n}");
            assert_eq!(with_grid, every, "fan {n}");
            assert!(
                every <= 3 * faces,
                "fan {n}: {every} pairs for {faces} faces"
            );
            // The faces looked at to find them: the centre, which every triangle of a fan
            // shares, is passed over.
            let looked = CHECK_4_LOOKED.with(|c| c.get());
            assert!(looked <= 3 * faces, "fan {n}: looked at {looked}");
            let b = Brep::build(&pyramid_polys(n, 1.0, 0.5)).unwrap();
            let (hit, with_grid) = detail_counting(&b, true);
            assert_eq!(hit, None, "pyramid {n}");
            assert_eq!(detail_counting(&b, false), (None, with_grid), "pyramid {n}");
            assert!(with_grid <= 3 * (n + 1), "pyramid {n}: {with_grid} pairs");
            let looked = CHECK_4_LOOKED.with(|c| c.get());
            assert!(looked <= 6 * (n + 1), "pyramid {n}: looked at {looked}");
        }
    }

    #[test]
    fn issue_164_check_4_tries_exactly_the_pairs_sharing_two_corners() {
        // Every face here lies on its plane, so check 4 tries each pair of faces sharing two
        // corners or more, once, and no pair sharing one: which pairs it tries does not hang on
        // the order of the faces. A fan-ended cylinder's sides share one corner with the fan
        // triangles beside their neighbours. A pyramid of 200 sides: its base shares two corners
        // with each of the 200, so every face found through its corners is tried, not a first
        // few.
        for p in [
            fan_ended_cylinder(50),
            pyramid_polys(50, 1.0, 0.5),
            pyramid_polys(200, 1.0, 0.5),
        ] {
            let b = Brep::build(&p).unwrap();
            let (_, _, faces) = face_data_of(&b);
            let two = (0..faces.len())
                .flat_map(|i| (i + 1..faces.len()).map(move |j| (i, j)))
                .filter(|&(i, j)| faces[i].verts.intersection(&faces[j].verts).count() >= 2)
                .count();
            let one = (0..faces.len())
                .flat_map(|i| (i + 1..faces.len()).map(move |j| (i, j)))
                .filter(|&(i, j)| faces[i].verts.intersection(&faces[j].verts).count() == 1)
                .count();
            assert!(two > 0 && one > 0, "{} faces", faces.len());
            assert_eq!(
                detail_counting(&b, true),
                (None, two),
                "{} faces",
                faces.len()
            );
            assert_eq!(
                detail_counting(&b, false),
                (None, two),
                "{} faces",
                faces.len()
            );
        }
    }

    /// A slab under the ring `ring` (counter-clockwise from above): its top corners at the
    /// heights `top`, its bottom flat at `bottom`. Faces: bottom, top, then a side per edge.
    fn slab_polys(ring: &[DVec2], top: &[f64], bottom: f64) -> Polys {
        let n = ring.len();
        let mut points: Vec<DVec3> = ring.iter().map(|p| v(p.x, p.y, bottom)).collect();
        points.extend(ring.iter().zip(top).map(|(p, &z)| v(p.x, p.y, z)));
        let mut faces = vec![
            PolyFace::new((0..n).rev().collect(), vec![]),
            PolyFace::new((n..2 * n).collect(), vec![]),
        ];
        faces.extend((0..n).map(|i| {
            let j = (i + 1) % n;
            PolyFace::new(vec![i, j, n + j, n + i], vec![])
        }));
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    /// Strip A of the review of #181 along x, its top corners at `top`: eight corners, or ten
    /// with `ten` (a corner added at the middle of each end, on the plane z = 0).
    fn bowed_strip(e: f64, ten: bool) -> (Vec<DVec2>, Vec<f64>) {
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let mut ring = vec![p(0.0, 0.0), p(0.035, 0.0), p(0.065, 0.0), p(0.1, 0.0)];
        let mut top = vec![e, -e, -e, e];
        if ten {
            ring.push(p(0.1, 0.01));
            top.push(0.0);
        }
        ring.extend([p(0.1, 0.02), p(0.065, 0.02), p(0.035, 0.02), p(0.0, 0.02)]);
        top.extend([e, -e, -e, e]);
        if ten {
            ring.push(p(0.0, 0.01));
            top.push(0.0);
        }
        (ring, top)
    }

    /// Strip B of the review of #181, across A's middle along y.
    fn across_strip() -> [DVec2; 4] {
        let p = |x: f64, y: f64| DVec2::new(x, y);
        [p(0.04, -0.01), p(0.06, -0.01), p(0.06, 0.03), p(0.04, 0.03)]
    }

    #[test]
    fn issue_164_bowed_strips_are_tried_by_check_4_as_before() {
        // Strip A runs along x, its top a little bowed: its four end corners 0.9 um up and the
        // four corners round the crossing 0.9 um down, all within PLANARITY of the plane fitted
        // to them (z = 0). Strip B runs along y over its middle, its underside flat 9.9 um up.
        // They share no corner, and no corner of either lies over the other. Check 4 takes the
        // pair (A's top and B's underside) as lying in one plane and overlapping: B's corners
        // are 9.9 um off A's plane. But A's edges pass under B's 10.8 um down, past the merge
        // distance, so checks 1 to 3 find nothing. A's top is not on its plane, so check 4
        // tries it against every face near it, as before #164, and reports the pair. (Tried only
        // when sharing two corners, the solid passed, and a boolean, flattening A's top, made it
        // one with A's edges within the merge distance of B's: review of #181.)
        let h = 0.99e-5;
        let (a_ring, a_top) = bowed_strip(0.9e-6, false);
        let b = two(
            slab_polys(&a_ring, &a_top, -0.01),
            slab_polys(&across_strip(), &[h + 0.01; 4], h),
        );
        let (_, pos, faces) = face_data_of(&b);
        // A's top is face 1 and B's underside face 10 (A has a bottom, a top and eight sides).
        let (fa, fb) = (&faces[1], &faces[10]);
        assert!(fa.plane.normal.z > 0.0 && fb.plane.normal.z < 0.0);
        assert!(in_one_plane(fa, fb, &pos));
        assert!(overlap_in_area(fa, fb, &pos));
        let ring_edges = |f: &FaceData| -> Vec<(DVec3, DVec3)> {
            let r = &f.rings3[0];
            (0..r.len())
                .map(|k| (pos[r[k]], pos[r[(k + 1) % r.len()]]))
                .collect()
        };
        let nearest = ring_edges(fa)
            .iter()
            .flat_map(|&(p, q)| ring_edges(fb).into_iter().map(move |(r, s)| (p, q, r, s)))
            .map(|(p, q, r, s)| seg_seg_distance(p, q, r, s))
            .fold(f64::INFINITY, f64::min);
        assert!(
            nearest > POINT_MERGE && nearest <= POINT_MERGE + PLANARITY,
            "{nearest}"
        );
        assert!(!on_its_plane(fa, &pos) && on_its_plane(fb, &pos));
        let want = Some(SelfHit::FacesOverlap { a: 1, b: 10 });
        assert_eq!(self_intersection_detail(&b), want);
        assert_eq!(detail(&b, false), want);
        assert_eq!(self_intersection_as_saved(&b), want);
    }

    #[test]
    fn issue_164_flat_strips_are_found_by_check_3_not_check_4() {
        // The strips with A's top flat at z = 0, so both faces are on their planes and share
        // no corner: check 4 no longer tries them. B's edges pass 9.9 um over A's, and check 3
        // finds them (`EdgesTouch`; before #164's narrowing check 4 came first, with
        // `FacesOverlap`). Lifted 10.1 um, nothing is found, as before.
        let (a_ring, flat) = bowed_strip(0.0, false);
        for (h, want) in [
            (
                0.99e-5,
                Some(SelfHit::EdgesTouch {
                    a: (9, 10),
                    b: (16, 19),
                }),
            ),
            (1.01e-5, None),
        ] {
            let b = two(
                slab_polys(&a_ring, &flat, -0.01),
                slab_polys(&across_strip(), &[h + 0.01; 4], h),
            );
            assert_eq!(self_intersection_detail(&b), want, "{h}");
            assert_eq!(detail(&b, false), want, "{h}");
            assert_eq!(self_intersection_as_saved(&b), want, "{h}");
        }
    }

    #[test]
    fn issue_164_a_solid_the_check_passes_can_still_be_combined() {
        // The two strips crossing like a plus, strip A's top bowed 0.9 um, strip B's underside
        // flat and lifted 9.5 to 10.1 um (review of #181). A boolean snaps a face's corners onto
        // its plane, so A's top flattens and its edges come within the merge distance of B's.
        // Lifted up to 10 um, check 4 refuses the pair, as before #164's narrowing. Lifted
        // 10.1 um the solid passes, as it did before, and a union and a difference with a box
        // crossing A must each give a valid solid.
        let (a_ring, a_top) = bowed_strip(0.9e-6, false);
        let cutter =
            Object::from_brep(Brep::build(&cube_polys(v(0.01, 0.005, -0.005), 0.01)).unwrap());
        let refused = Some(SelfHit::FacesOverlap { a: 1, b: 10 });
        for (h, want) in [
            (0.95e-5, refused),
            (0.99e-5, refused),
            (1.0e-5, refused),
            (1.01e-5, None),
        ] {
            let b = two(
                slab_polys(&a_ring, &a_top, -0.01),
                slab_polys(&across_strip(), &[h + 0.01; 4], h),
            );
            assert_eq!(self_intersection_detail(&b), want, "lifted {h}");
            assert_eq!(detail(&b, false), want, "lifted {h}");
            assert_eq!(self_intersection_as_saved(&b), want, "lifted {h}");
            if want.is_some() {
                continue;
            }
            let mut solid = Object::from_brep(b);
            solid.mark_as_saved();
            assert!(solid.validate().is_ok(), "lifted {h}");
            for op in [BoolOp::Union, BoolOp::Difference] {
                let got = solid.combine(&cutter, op);
                assert!(
                    matches!(got, Ok(Some(_))),
                    "lifted {h}, {op:?}: {:?}",
                    got.err()
                );
            }
        }
    }

    #[test]
    fn issue_164_faces_on_their_planes_just_past_the_merge_distance_are_still_found() {
        // The second review of #181. Strip A's top bowed 0.5 or 0.9 pm, so on its plane, and
        // strip B lifted POINT_MERGE exactly: B's corners are POINT_MERGE off A's plane, so
        // the two are in one plane as check 4 measures it, but A's edges pass that and the bow
        // under B's, and check 3 does not see them. Passed, the solid's union and difference
        // with a box crossing either strip were refused. Bowed the other way, A's edges are
        // nearer and check 3 finds them; with B a picometre higher nothing does, as before.
        let above = POINT_MERGE + SNAP_FLOOR;
        for (e, h, want) in [
            (0.5e-12, POINT_MERGE, "FacesOverlap"),
            (0.9e-12, POINT_MERGE, "FacesOverlap"),
            (-0.5e-12, POINT_MERGE, "EdgesTouch"),
            (0.5e-12, above, "None"),
            (0.9e-12, above, "None"),
        ] {
            // As built, with each strip's faces listed last first (the faces of an edge the other
            // way round), and both with the lift along x, the way check 3 sweeps.
            for (last_first, along_x) in
                [(false, false), (true, false), (false, true), (true, true)]
            {
                let place = |mut q: Polys| {
                    if last_first {
                        q.faces.reverse();
                    }
                    if along_x {
                        q.points.iter_mut().for_each(|p| *p = v(p.z, p.x, p.y));
                    }
                    q
                };
                let (a_ring, a_top) = bowed_strip(e, false);
                let b = two(
                    place(slab_polys(&a_ring, &a_top, -0.01)),
                    place(slab_polys(&across_strip(), &[h + 0.01; 4], h)),
                );
                // A's top and B's underside.
                let (top, under) = if last_first { (8, 15) } else { (1, 10) };
                let case = format!("{e} {h} {last_first} {along_x}");
                let (_, pos, faces) = face_data_of(&b);
                let (fa, fb) = (&faces[top], &faces[under]);
                assert!(on_its_plane(fa, &pos) && on_its_plane(fb, &pos), "{case}");
                assert_eq!(in_one_plane(fa, fb, &pos), want != "None", "{case}");
                for got in [
                    self_intersection_detail(&b),
                    detail(&b, false),
                    self_intersection_as_saved(&b),
                ] {
                    let kind = match got {
                        Some(SelfHit::FacesOverlap { a, b }) if (a, b) == (top, under) => {
                            "FacesOverlap"
                        }
                        Some(SelfHit::EdgesTouch { .. }) => "EdgesTouch",
                        None => "None",
                        _ => "another",
                    };
                    assert_eq!(kind, want, "{case}: {got:?}");
                }
            }
        }
    }

    #[test]
    fn issue_164_the_first_pair_in_face_order_is_reported_from_near_misses() {
        // The strips above twice, the pair later in face order 1 m to the left, so check 3,
        // sweeping along x, meets it first, and then to the right. Either way the first pair in
        // face order is reported, as trying every face reports it.
        for dx in [-1.0, 1.0] {
            let pair = |x: f64| {
                let (ring, top) = bowed_strip(0.5e-12, false);
                let mut q = joined(
                    slab_polys(&ring, &top, -0.01),
                    slab_polys(&across_strip(), &[POINT_MERGE + 0.01; 4], POINT_MERGE),
                );
                q.points.iter_mut().for_each(|p| p.x += x);
                q
            };
            let b = two(pair(0.0), pair(dx));
            let (_, pos, faces) = face_data_of(&b);
            // The second pair is faces 17 and 26: the first two slabs have ten and six faces.
            assert!(overlap_in_one_plane(&faces[17], &faces[26], &pos));
            let want = Some(SelfHit::FacesOverlap { a: 1, b: 10 });
            assert_eq!(self_intersection_detail(&b), want, "{dx}");
            assert_eq!(detail(&b, false), want, "{dx}");
            assert_eq!(self_intersection_as_saved(&b), want, "{dx}");
        }
    }

    #[test]
    fn issue_164_a_face_inside_another_just_past_the_merge_distance_is_still_found() {
        // Only check 2 can see these: a small square's top under a big square's underside, no
        // edges near. Three of the big one's corners are POINT_MERGE up and one 2 pm lower, so
        // each is 0.5 pm off the plane fitted to them, and that plane is POINT_MERGE and nearly
        // 0.5 pm up over the small square. Its corners are that far from the big face, but the
        // big one's corners are within POINT_MERGE of the small one's plane: check 4's pair.
        let sq = |x: f64, y: f64, s: f64| {
            [(0.0, 0.0), (s, 0.0), (s, s), (0.0, s)].map(|(a, b)| DVec2::new(x + a, y + b))
        };
        let mut big = slab_polys(&sq(0.0, 0.0, 0.1), &[0.01; 4], POINT_MERGE);
        big.points[3].z -= 2.0 * SNAP_FLOOR;
        // The small one's faces as built, and last first, so its top is the last of the three
        // faces round each of its corners.
        for (last_first, top) in [(false, 1), (true, 4)] {
            let mut small = slab_polys(&sq(0.095, 0.002, 0.003), &[0.0; 4], -0.01);
            if last_first {
                small.faces.reverse();
            }
            let b = two(small, big.clone());
            let (_, pos, faces) = face_data_of(&b);
            // The big one's underside is face 6.
            assert!(on_its_plane(&faces[top], &pos) && on_its_plane(&faces[6], &pos));
            let off = |v: &usize| faces[6].plane.signed_distance(pos[*v]).abs();
            assert!(faces[top].verts.iter().all(|v| off(v) > POINT_MERGE));
            let want = Some(SelfHit::FacesOverlap { a: top, b: 6 });
            assert_eq!(self_intersection_detail(&b), want);
            assert_eq!(detail(&b, false), want);
            assert_eq!(self_intersection_as_saved(&b), want);
        }
    }

    #[test]
    fn issue_164_a_corner_near_a_faces_plane_but_outside_its_box_is_no_contact() {
        // Check 2 measures a corner from the face's fitted plane, once the corner is within
        // POINT_MERGE of the box of the face's corners. A slab's top, a little tilted and
        // twisted by `e`, with a separate spike's tip over one of its corners, `d` off the
        // plane and so `d + e` off the corner itself, past the merge distance: no contact, as
        // before #164, and the solid can be combined. (Seen by the near misses' wider reach,
        // the tip must not become a contact.)
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let ring = [p(0.0, 0.0), p(0.1, 0.0), p(0.1, 0.1), p(0.0, 0.1)];
        for (e, d) in [
            (9e-7, 9.5e-6),
            (5e-7, 9.8e-6),
            (1e-7, 9.95e-6),
            (1e-9, 9.9995e-6),
        ] {
            let top: Vec<f64> = (ring.iter().zip([e, -e, e, -e]))
                .map(|(q, w)| 0.001 * q.x - 0.001 * q.y + w)
                .collect();
            let tip = v(0.1, 0.0, 1e-4) + v(-0.001, 0.001, 1.0).normalize() * d;
            let mut points = vec![tip];
            points.extend((0..3).map(|k| {
                let a = f64::from(k) * std::f64::consts::TAU / 3.0;
                tip + v(0.005 * a.cos(), 0.005 * a.sin(), 0.02)
            }));
            let f = |r: [usize; 3]| PolyFace::new(r.to_vec(), vec![]);
            let spike = Polys {
                points,
                faces: vec![f([0, 2, 1]), f([0, 3, 2]), f([0, 1, 3]), f([1, 2, 3])],
                user_edges: Default::default(),
            };
            let b = two(slab_polys(&ring, &top, -0.01), spike);
            let (_, pos, faces) = face_data_of(&b);
            assert!(faces[1].plane.signed_distance(pos[8]) < POINT_MERGE, "{e}");
            assert!(pos[8].distance(pos[5]) > POINT_MERGE, "{e}");
            assert_eq!(self_intersection_detail(&b), None, "{e}");
            assert_eq!(detail(&b, false), None, "{e}");
            assert_eq!(self_intersection_as_saved(&b), None, "{e}");
            let mut solid = Object::from_brep(b);
            solid.mark_as_saved();
            assert!(solid.validate().is_ok(), "{e}");
            let cutter =
                Object::from_brep(Brep::build(&cube_polys(v(-0.005, 0.04, -0.005), 0.01)).unwrap());
            for op in [BoolOp::Union, BoolOp::Difference] {
                assert!(
                    matches!(solid.combine(&cutter, op), Ok(Some(_))),
                    "{e} {op:?}"
                );
            }
        }
    }

    #[test]
    fn issue_164_a_crossing_is_looked_at_again_only_up_to_the_angle_limit() {
        let end = |angle: f64| v(100.0 * angle.cos(), 100.0 * angle.sin(), 5e-6);
        let gap = |angle: f64| {
            let e = end(angle);
            crossing_gap_near_parallel(
                v(-100.0, 0.0, 0.0),
                v(100.0, 0.0, 0.0),
                v(-e.x, -e.y, e.z),
                e,
            )
        };
        for sign in [1.0, -1.0] {
            let at = gap(sign * NEAR_PARALLEL * 0.999).unwrap();
            assert!((at - 5e-6).abs() < 1e-9, "{at}");
            assert_eq!(gap(sign * NEAR_PARALLEL * 1.001), None);
        }
        assert_eq!(gap(0.0), None);
        // Lines that cross past the end of one.
        let (a, b) = (v(1.0, 0.0, 0.0), v(100.0, 0.0, 0.0));
        let e = end(NEAR_PARALLEL / 2.0);
        assert_eq!(
            crossing_gap_near_parallel(a, b, v(-e.x, -e.y, e.z), e),
            None
        );
    }

    #[test]
    fn issue_164_bars_kilometres_long_crossing_at_a_hair_are_still_found() {
        // Two bars, one over the other, crossing at so small an angle that only their sides
        // cross: 11 to 40 um wide, the shorter 2 to 14 km long and centred on the crossing, the
        // longer as long or longer and reaching past it by a random share either way, every other
        // solid turned as a whole. Check 3's distance between the sides can come out past the
        // merge distance by rounding (`crossing_gap_near_parallel`); check 4, trying every pair,
        // found the faces. Bars of one length with one centre miss some of what rounding does.
        let mut rand = lcg(0x0181_7000_u64);
        let (mut pairs, mut near) = (0, 0);
        for draw in 0..3000 {
            let mut between = |a: f64, b: f64| a + (b - a) * rand();
            let short = between(1000.0, 7000.0);
            let long = between(short, 7000.0);
            let (wa, wb) = (between(5.5e-6, 2e-5), between(5.5e-6, 2e-5));
            let angle = (wa + wb + POINT_MERGE) / short * between(1.0, 1.6);
            let past = between(short - long, long - short);
            let whole = if draw % 2 == 0 {
                0.0
            } else {
                between(0.0, 6.0)
            };
            let lift = [0.0, 5e-6, 8.8e-6, POINT_MERGE][draw / 2 % 4];
            let bar = |x: f64, y: f64, at: f64| {
                [(-x, -y), (x, -y), (x, y), (-x, y)].map(|(a, b)| DVec2::new(a + at, b))
            };
            let mut over = slab_polys(&bar(short, wa, 0.0), &[lift + 0.01; 4], lift);
            let turn = glam::DMat3::from_rotation_z(angle);
            over.points.iter_mut().for_each(|p| *p = turn * *p);
            let under = slab_polys(&bar(long, wb, past), &[0.0; 4], -0.01);
            let mut both = if draw % 3 == 0 {
                joined(over, under)
            } else {
                joined(under, over)
            };
            let turn = glam::DMat3::from_rotation_z(whole);
            both.points.iter_mut().for_each(|p| *p = turn * *p);
            // A few of the thinnest are too thin to build at all.
            let Ok(b) = Brep::build(&both) else {
                continue;
            };
            let (_, pos, faces) = face_data_of(&b);
            let (one, other) = if draw % 3 == 0 { (0, 7) } else { (1, 6) };
            if !overlap_in_one_plane(&faces[one], &faces[other], &pos) {
                continue;
            }
            pairs += 1;
            for got in [
                self_intersection_detail(&b),
                detail(&b, false),
                self_intersection_as_saved(&b),
            ] {
                assert!(
                    got.is_some(),
                    "{draw}: {short} {long} {angle} {lift} {whole}"
                );
                near += usize::from(got == Some(SelfHit::FacesOverlap { a: one, b: other }));
            }
        }
        assert!(pairs > 1500 && near > 0, "{pairs} {near}");
    }

    /// Two bars of one length and width, 10 mm thick, both centred on the z axis: the top of one
    /// at 0 and the underside of the other at `lift`, the other turned by `angle` against it and
    /// both by `whole`.
    fn crossed_bars(length: f64, width: f64, angle: f64, lift: f64, whole: f64) -> Brep {
        let (x, y) = (length / 2.0, width / 2.0);
        let turned = |by: f64| {
            [(-x, -y), (x, -y), (x, y), (-x, y)]
                .map(|(a, b)| DVec2::from_angle(by).rotate(DVec2::new(a, b)))
        };
        two(
            slab_polys(&turned(whole), &[0.0; 4], -0.01),
            slab_polys(&turned(whole + angle), &[lift + 0.01; 4], lift),
        )
    }

    #[test]
    fn issue_181_bars_of_20_km_crossing_at_just_over_a_microradian_are_still_found() {
        // Check 3's distance loses all four crossings of the bars' sides to rounding, and check 4
        // used to find the faces. At these angles the second measure (`NEAR_PARALLEL`) once
        // stopped short: nothing was found, and a union with a box through one bar was refused.
        for (length, width, angle, whole) in [
            (20_000.0, 2e-5, 1.05e-6, 0.7352),
            (24_000.0, 2e-5, 1.1e-6, 0.73),
            (26_000.0, 2e-5, 1.05e-6, 0.7088),
        ] {
            let b = crossed_bars(length, width, angle, POINT_MERGE, whole);
            let want = Some(SelfHit::FacesOverlap { a: 1, b: 6 });
            assert_eq!(self_intersection_detail(&b), want, "{length}");
            assert_eq!(detail(&b, false), want, "{length}");
            assert_eq!(self_intersection_as_saved(&b), want, "{length}");
        }
    }

    #[test]
    fn issue_181_bars_under_a_kilometre_crossing_at_a_hair_are_still_found() {
        // The same on bars of 800 and 900 m, 12 um wide: `LONG_EDGE` has to be well under them.
        for (length, angle, whole) in [
            (800.0, 4.2e-8, 0.042),
            (800.0, 4.2e-8, 0.156),
            (900.0, 12e-6 / 450.0 * 1.4, 0.338),
        ] {
            let b = crossed_bars(length, 1.2e-5, angle, 9.99e-6, whole);
            let want = Some(SelfHit::FacesOverlap { a: 1, b: 6 });
            assert_eq!(self_intersection_detail(&b), want, "{length} {whole}");
            assert_eq!(detail(&b, false), want, "{length} {whole}");
            assert_eq!(self_intersection_as_saved(&b), want, "{length} {whole}");
        }
    }

    #[test]
    fn issue_181_long_bars_whose_crossing_comes_out_just_past_the_merge_distance_are_still_found() {
        // Faces 8.99 um apart, nearer than any `could_be_missed` asks about, and all four
        // distances between their sides brought to between `POINT_MERGE` and `NEAR_MISS` by
        // rounding: a near miss, so the crossing has to count as lost there too.
        for whole in [0.0, 0.004, 0.016] {
            let b = crossed_bars(10_000.0, 2e-5, 2e-7, 8.99e-6, whole);
            let want = Some(SelfHit::FacesOverlap { a: 1, b: 6 });
            assert_eq!(self_intersection_detail(&b), want, "{whole}");
            assert_eq!(detail(&b, false), want, "{whole}");
            assert_eq!(self_intersection_as_saved(&b), want, "{whole}");
        }
    }

    #[test]
    fn issue_181_check_3s_distance_is_out_by_no_more_than_its_limits_allow_for() {
        // Two edges in the plane z = 0 that cross (by the exact predicates), so the distance
        // between them is 0 and whatever comes out is the error: within the two bounds stated at
        // `NEAR_PARALLEL` and `LONG_EDGE`, and next to nothing the second way.
        let round = 14.0 * f64::EPSILON / 2.0;
        let mut rand = lcg(0x0181_0014_u64);
        let (mut crossings, mut most) = (0, 0.0_f64);
        for _ in 0..60_000 {
            let mut between = |a: f64, b: f64| a + (b - a) * rand();
            let angle = between(1e-8_f64.ln(), NEAR_PARALLEL.ln()).exp();
            let (p, q) = (between(0.0, 6.3), between(5.0_f64.ln(), 2e4_f64.ln()).exp());
            let other = between(5.0_f64.ln(), 2e4_f64.ln()).exp();
            let at =
                DVec2::new(between(-1.0, 1.0), between(-1.0, 1.0)) * (MAX_COORD - q.max(other));
            let mut edge = |by: f64, length: f64| {
                let (d, k) = (DVec2::from_angle(by) * length, between(-1.0, 0.0));
                [at + d * k, at + d * (k + 1.0)].map(|e| v(e.x, e.y, 0.0))
            };
            let ([a, b], [c, d]) = (edge(p, q), edge(p + angle, other));
            let o = |x: DVec3, y: DVec3, z: DVec3| o2(x.truncate(), y.truncate(), z.truncate());
            if [a, b, c, d]
                .iter()
                .any(|e| e.abs().max_element() > MAX_COORD)
                || o(a, b, c) * o(a, b, d) >= 0.0
                || o(c, d, a) * o(c, d, b) >= 0.0
            {
                continue;
            }
            crossings += 1;
            let (u, w) = (a.distance(b), a.distance(c));
            let t = (b - a).cross(d - c).length() / (u * c.distance(d));
            let out = seg_seg_distance(a, b, c, d);
            assert!(out <= round * (u + w) / t, "{out} {a} {b} {c} {d}");
            assert!(out <= u * t * 1.001 + LENGTH_EPS, "{out} {a} {b} {c} {d}");
            most = most.max(out * t / (u + w) / round);
            let second = crossing_gap_near_parallel(a, b, c, d);
            assert!(
                second.is_none_or(|g| g < 2e-11),
                "{second:?} {a} {b} {c} {d}"
            );
            assert!(
                second.is_some() || t > NEAR_PARALLEL * 0.999,
                "{a} {b} {c} {d}"
            );
        }
        assert!(crossings > 10_000 && most > 0.2, "{crossings} {most}");
        // The least error that loses a contact: past `NEAR_MISS` from `POINT_MERGE`, or past
        // `POINT_MERGE` from where `could_be_missed` stops asking. Against both bounds: four
        // times in the angle in a box of `MAX_COORD`, six in the length.
        let past = |from: f64, to: f64| (to * to - from * from).sqrt();
        let lost = past(POINT_MERGE, NEAR_MISS).min(past(POINT_MERGE - PLANARITY, POINT_MERGE));
        let farthest = 2.0 * DVec3::splat(2.0 * MAX_COORD).length();
        assert!(round * farthest / NEAR_PARALLEL < lost / 4.0);
        assert!(lost * lost / round > 3.0 * (6.0 * LONG_EDGE).powi(2));
    }

    #[test]
    fn issue_181_edges_a_few_doubles_past_the_merge_distance_are_no_contact() {
        // Two slabs, one beside the end of the other and the merge distance over it but for the
        // last bits, stood on edge by a quarter turn. The distance between an edge of each rounds
        // down to `POINT_MERGE`, and their boxes are further apart than that: no contact, as
        // before #164, and the solid can be combined.
        let ring = |x0: f64, y0: f64, x1: f64, y1: f64| {
            [(x0, y0), (x1, y0), (x1, y1), (x0, y1)].map(|(x, y)| DVec2::new(x, y))
        };
        let lift = f64::from_bits(POINT_MERGE.to_bits() + 2);
        let mut both = joined(
            slab_polys(&ring(0.0, 0.0, 0.1, 0.02), &[0.0; 4], -0.01),
            slab_polys(&ring(0.1, -0.005, 0.15, 0.015), &[lift + 0.01; 4], lift),
        );
        let turn = glam::DMat3::from_rotation_y(std::f64::consts::FRAC_PI_2);
        both.points.iter_mut().for_each(|p| *p = turn * *p);
        let p = &both.points;
        assert!(seg_seg_distance(p[1], p[5], p[8], p[11]) <= POINT_MERGE);
        assert!(p[8].x - p[5].x > POINT_MERGE);
        let b = Brep::build(&both).unwrap();
        assert_eq!(self_intersection_detail(&b), None);
        assert_eq!(detail(&b, false), None);
        assert_eq!(self_intersection_as_saved(&b), None);
        let solid = Object::from_brep(b);
        let cutter =
            Object::from_brep(Brep::build(&cube_polys(v(-0.015, 0.005, -0.055), 0.01)).unwrap());
        for op in [BoolOp::Union, BoolOp::Difference] {
            assert!(matches!(solid.combine(&cutter, op), Ok(Some(_))), "{op:?}");
        }
    }

    /// A thin plate whose top and underside are each a fan of `n` triangles about its corner
    /// `at`, from the angle `from` to `from + 1.4` rad.
    fn fan_plate(n: usize, at: DVec3, from: f64) -> Polys {
        let mut points = Vec::new();
        for z in [0.0, 0.01] {
            points.push(at + v(0.0, 0.0, z));
            points.extend((0..=n).map(|i| {
                let a = from + 1.4 * i as f64 / n as f64;
                at + v(a.cos(), a.sin(), z)
            }));
        }
        let m = n + 2;
        let mut faces = Vec::new();
        for i in 1..=n {
            faces.push(PolyFace::new(vec![m, m + i, m + i + 1], vec![]));
            faces.push(PolyFace::new(vec![0, i + 1, i], vec![]));
            faces.push(PolyFace::new(vec![i, i + 1, m + i + 1, m + i], vec![]));
        }
        faces.push(PolyFace::new(vec![0, 1, m + 1, m], vec![]));
        faces.push(PolyFace::new(vec![n + 1, 0, m, m + n + 1], vec![]));
        Polys {
            points,
            faces,
            user_edges: Default::default(),
        }
    }

    #[test]
    fn issue_164_near_misses_work_out_an_overlap_once_a_pair_and_only_near_the_merge_distance() {
        // Two fans whose centres nearly meet put every edge of the one near every edge of the
        // other. In one plane, 10.5 um apart along it, no pair can overlap past what checks 2
        // and 3 see, so none is worked out. One plate 9.9 um over the other and 3 um
        // along, each pair is worked out once at most, however many of its edges and corners
        // pass near.
        use std::f64::consts::FRAC_PI_4;
        let n = 40;
        let pairs = |by: DVec3| {
            let b = two(
                fan_plate(n, DVec3::ZERO, 5.0 * FRAC_PI_4 - 0.7),
                fan_plate(n, by, FRAC_PI_4 - 0.7),
            );
            NEAR_MISS_PAIRS.with(|c| c.set(0));
            assert_eq!(self_intersection_detail(&b), None);
            NEAR_MISS_PAIRS.with(|c| c.get())
        };
        let along = |d: f64| v(d, d, 0.0) / 2f64.sqrt();
        assert_eq!(pairs(along(1.05e-5)), 0);
        // The one's top of `n` triangles under the other's underside of `n`.
        let over = pairs(along(3e-6) + v(0.0, 0.0, 0.01 + 9.9e-6));
        assert!(over > n && over <= n * n, "{over}");
    }

    #[test]
    fn issue_164_check_4_measures_the_second_face_from_the_first_faces_plane() {
        // A tetrahedron folded flat: faces 0 and 1 share the edge along x and lie over each
        // other near it. Face 1 is turned 4e-5 rad about that edge, so its far corner is 4 um off
        // face 0's plane, but face 0's far corner, 1 m out, is 40 um off face 1's. Check 4 takes
        // them as lying in one plane, measuring face 1 from face 0's plane, and finds them.
        let (r, t) = (0.1, 4e-5_f64);
        let points = vec![
            v(0.0, 0.0, 0.0),
            v(0.1, 0.0, 0.0),
            v(0.05, 1.0, 0.0),
            v(0.2, r * t.cos(), r * t.sin()),
        ];
        let f = |r: [usize; 3]| PolyFace::new(r.to_vec(), vec![]);
        let p = Polys {
            points,
            faces: vec![f([0, 1, 2]), f([1, 0, 3]), f([0, 2, 3]), f([2, 1, 3])],
            user_edges: Default::default(),
        };
        let b = Brep::build(&p).unwrap();
        let (_, pos, faces) = face_data_of(&b);
        assert!(in_one_plane(&faces[0], &faces[1], &pos));
        assert!(!in_one_plane(&faces[1], &faces[0], &pos));
        let want = Some(SelfHit::FacesOverlap { a: 0, b: 1 });
        assert_eq!(detail(&b, true), want);
        assert_eq!(detail(&b, false), want);
    }

    #[test]
    fn issue_164_check_4_newly_passes_nothing_at_the_limits() {
        // The comparison for #164's narrowing, cut down from the one run on 2026-12-16 (13,464
        // solids). Two slabs: A's top (face 1) and B's underside (the first face after A's) are
        // the pair. They share no corner, or one (the wedges). B is lifted 0 to 12 um, tilted
        // about x or y, and the corners are on their planes or moved 0.9 um off them:
        // alternately, or A bowed down under B. Each solid is also turned off the axes and
        // moved out. Where check 4 found a pair when it tried every face (in one plane and
        // overlapping), the solid is, now, still refused: `FacesOverlap` for one of those pairs,
        // or any other kind from another check. None passes. `moved` counts those refused by
        // check 3's `EdgesTouch` or check 5's `FacesCross`; `no_pair` the solids with no such
        // pair, whatever the check says of them.
        let e = 0.9e-6;
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let rect =
            |x0: f64, y0: f64, x1: f64, y1: f64| vec![p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)];
        let polar = |r: f64, d: f64| p(r * d.to_radians().cos(), r * d.to_radians().sin());
        let strip = rect(0.0, 0.0, 0.1, 0.02);
        let strip8 = bowed_strip(0.0, false).0;
        let wedge = |r: f64, d0: f64, d1: f64| vec![DVec2::ZERO, polar(r, d0), polar(r, d1)];
        // (A's ring, B's ring, whether they share the first corner.)
        let shapes = [
            (strip.clone(), rect(0.04, -0.01, 0.06, 0.03), false),
            (strip8.clone(), rect(0.04, -0.01, 0.06, 0.03), false),
            (strip8, rect(0.04, 0.01, 0.06, 0.03), false),
            (strip.clone(), rect(0.09, 0.015, 0.12, 0.04), false),
            (strip, rect(0.03, 0.005, 0.07, 0.015), false),
            (wedge(0.3, 0.0, 30.0), wedge(0.3, 15.0, 45.0), true),
            (wedge(0.3, 0.0, 30.0), wedge(0.2, 5.0, 25.0), true),
        ];
        let turn = glam::DMat3::from_axis_angle(v(1.0, 2.0, 3.0).normalize(), 0.7);
        let out_at = v(3.0, -2.0, 1.0);
        let (mut moved, mut no_pair) = (0, 0);
        for (a_ring, b_ring, shared) in &shapes {
            let (na, nb) = (a_ring.len(), b_ring.len());
            let (bx0, bx1) = b_ring
                .iter()
                .fold((f64::INFINITY, f64::NEG_INFINITY), |m, q| {
                    (m.0.min(q.x), m.1.max(q.x))
                });
            for g in [0.0, 5.0, 9.5, 9.9, 10.0, 10.1, 10.5, 11.0, 12.0].map(|u| u * 1e-6) {
                for (axis, tilt) in [(DVec3::X, 0.0), (DVec3::X, 2e-5), (DVec3::Y, -2e-5)] {
                    for wobble in 0..3 {
                        let mut za: Vec<f64> = (0..na)
                            .map(|k| match wobble {
                                0 => 0.0,
                                1 if k % 2 == 0 => e,
                                1 => -e,
                                _ if a_ring[k].x > bx0 - 0.01 && a_ring[k].x < bx1 + 0.01 => -e,
                                _ => e,
                            })
                            .collect();
                        let mut zb: Vec<f64> = (0..nb)
                            .map(|k| match wobble {
                                1 if k % 2 == 0 => g - e,
                                1 => g + e,
                                _ => g,
                            })
                            .collect();
                        if *shared {
                            (za[0], zb[0]) = (0.0, 0.0);
                        }
                        let mut under = slab_polys(b_ring, &vec![g + 0.01; nb], 0.0);
                        for (k, z) in zb.iter().enumerate() {
                            under.points[k].z = *z;
                        }
                        let mut q = joined(slab_polys(a_ring, &za, -0.01), under);
                        let off = 2 * na;
                        if *shared {
                            // B's low copy of its first corner is A's top copy of its own.
                            for f in q.faces.iter_mut() {
                                f.outer
                                    .iter_mut()
                                    .filter(|i| **i == off)
                                    .for_each(|i| *i = na);
                            }
                            q.points[off] = q.points[na];
                        }
                        let pivot = if *shared {
                            DVec3::ZERO
                        } else {
                            let c = b_ring.iter().fold(DVec2::ZERO, |s, q| s + *q) / nb as f64;
                            v(c.x, c.y, g)
                        };
                        let r = glam::DMat3::from_axis_angle(axis, tilt);
                        for x in q.points[off..].iter_mut() {
                            *x = pivot + r * (*x - pivot);
                        }
                        for turned in [false, true] {
                            let mut q = q.clone();
                            if turned {
                                q.points.iter_mut().for_each(|x| *x = out_at + turn * *x);
                            }
                            let b = Brep::build(&q).unwrap();
                            let (_, pos, faces) = face_data_of(&b);
                            // What check 4 found trying every pair.
                            let mut every = Vec::new();
                            for (i, fa) in faces.iter().enumerate() {
                                for (j, fb) in faces.iter().enumerate().skip(i + 1) {
                                    if overlap(fa.lo, fa.hi, fb.lo, fb.hi, POINT_MERGE)
                                        && in_one_plane(fa, fb, &pos)
                                        && overlap_in_area(fa, fb, &pos)
                                    {
                                        every.push((i, j));
                                    }
                                }
                            }
                            let case = format!("{a_ring:?} {g} {tilt} {wobble} {turned}");
                            for got in [
                                detail(&b, true),
                                detail(&b, false),
                                detail_with(&b, true, false),
                            ] {
                                if let Some(SelfHit::VertexOnFace { vertex, face }) = got {
                                    let (v, f) = (pos[vertex], &faces[face]);
                                    assert!(overlap(v, v, f.lo, f.hi, POINT_MERGE), "{got:?}");
                                }
                                match got {
                                    Some(SelfHit::FacesOverlap { a, b }) => {
                                        assert!(every.contains(&(a, b)), "{case}: {got:?}")
                                    }
                                    _ if every.is_empty() => no_pair += 1,
                                    Some(
                                        SelfHit::EdgesTouch { .. } | SelfHit::FacesCross { .. },
                                    ) => moved += 1,
                                    Some(_) => {}
                                    None => panic!("{case}: {every:?} pass"),
                                }
                            }
                        }
                    }
                }
            }
        }
        // Both outcomes are reached: the narrowing is seen to move solids to another check.
        // (Trying every face, `moved` was 0.)
        assert!(moved > 0 && no_pair > 0, "moved {moved}, no pair {no_pair}");
    }

    /// A flat sheet: one triangle's two sides, front and back, the same three corners. Every
    /// edge and corner is shared, so only check 4 sees the two cover each other.
    fn sheet_polys(a: DVec3, b: DVec3, c: DVec3) -> Polys {
        Polys {
            points: vec![a, b, c],
            faces: vec![
                PolyFace::new(vec![0, 1, 2], vec![]),
                PolyFace::new(vec![0, 2, 1], vec![]),
            ],
            user_edges: Default::default(),
        }
    }

    #[test]
    fn issue_164_the_grids_find_what_trying_every_face_finds_on_random_solids() {
        // The kept comparison: prisms upright and turned, pyramids, combs and sheets, each with
        // a scatter of cubes, some touching it. Through the grid, and trying every face and
        // every pair, the first contact reported is the same.
        let mut rnd = lcg(0x2026_0164_u64);
        let (mut hits, mut sheets_hit, mut fins_hit) = (0, 0, 0);
        for round in 0..120 {
            let axis = if rnd() < 0.5 {
                DVec3::Z
            } else {
                v(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize()
            };
            let sides = 40 + (rnd() * 200.0) as usize;
            let mut p = match round % 4 {
                0 => prism_polys(sides, 1.0, 0.5, axis, DVec3::ZERO),
                1 => pyramid_polys(sides, 1.0, 0.5),
                2 => comb_polys(10 + (rnd() * 20.0) as usize, 0.1, 0.4, 0.2),
                _ => {
                    let (a, b, c) = (
                        v(rnd(), rnd(), rnd()) * 2.0,
                        v(rnd(), rnd(), rnd()) * 2.0,
                        v(rnd(), rnd(), rnd()) * 2.0,
                    );
                    sheet_polys(a, b, c)
                }
            };
            for i in 0..12 {
                // Beside a sheet the cubes stand apart in a row, so check 4 is reached.
                let o = if round % 4 == 3 {
                    v(5.0 + i as f64, rnd(), rnd())
                } else {
                    v(rnd() * 4.0 - 2.0, rnd() * 4.0 - 2.0, rnd() * 2.0 - 1.0)
                };
                p = joined(p, cube_polys(o, 0.05 + rnd() * 0.3));
            }
            // Every other pyramid holds a fin, a sheet among its faces, which check 4 finds.
            let fin = round % 8 == 1;
            if fin {
                let mut inside = || v(rnd() * 0.4 - 0.2, rnd() * 0.4 - 0.2, 0.05 + rnd() * 0.2);
                p = joined(p, sheet_polys(inside(), inside(), inside()));
            }
            let b = Brep::build(&p).unwrap();
            let want = detail(&b, false);
            assert_eq!(detail(&b, true), want, "round {round}");
            hits += want.is_some() as usize;
            let overlap = matches!(want, Some(SelfHit::FacesOverlap { .. })) as usize;
            if fin {
                fins_hit += overlap;
            } else {
                sheets_hit += overlap;
            }
        }
        assert!(hits >= 60, "{hits} of 120 found a contact");
        assert_eq!(sheets_hit, 30, "every sheet reached check 4");
        assert!(fins_hit >= 5, "{fins_hit} of 15 fins found by check 4");
    }

    #[test]
    fn issue_164_on_its_plane_at_the_snap_floor_and_one_double_either_side() {
        // One corner of a square lifted `z` off the ground plane.
        let up = |x: f64| f64::from_bits(x.to_bits() + 1);
        let down = |x: f64| f64::from_bits(x.to_bits() - 1);
        for (z, on) in [
            (0.0, true),
            (down(SNAP_FLOOR), true),
            (SNAP_FLOOR, true),
            (up(SNAP_FLOOR), false),
            (-SNAP_FLOOR, true),
            (-up(SNAP_FLOOR), false),
            (PLANARITY, false),
            (f64::NAN, false),
            (f64::INFINITY, false),
        ] {
            let ring = [
                v(0.0, 0.0, 0.0),
                v(1.0, 0.0, 0.0),
                v(1.0, 1.0, z),
                v(0.0, 1.0, 0.0),
            ];
            let mut f = face_data(crate::plane::Plane::GROUND, &ring);
            f.verts = (0..4).collect();
            assert_eq!(on_its_plane(&f, &ring), on, "{z:e}");
        }
    }

    #[test]
    fn issue_164_faces_a_little_off_their_planes_are_tried_by_check_4_as_before() {
        // Strip A's top bowed 0.1 um, 1 nm and 4e-12 m (past SNAP_FLOOR), each with B's
        // underside lifted to half the bow under the merge distance; the ten-corner strip,
        // bowed 0.9 um, whose two added corners lie on its plane; and both faces bowed, B's
        // underside by 0.05 um. Each pair is found by check 4, as before #164.
        let h = 0.99e-5;
        let bowed_under = |e: f64| {
            let mut under = slab_polys(&across_strip(), &[h + 0.01; 4], h);
            for (k, z) in [h - e, h + e, h - e, h + e].iter().enumerate() {
                under.points[k].z = *z;
            }
            under
        };
        let mut cases = Vec::new();
        for e in [1e-7, 1e-9, 4.0 * SNAP_FLOOR] {
            let (ring, top) = bowed_strip(e, false);
            let h = POINT_MERGE - e * 0.5;
            cases.push((
                format!("bowed {e:e}"),
                two(
                    slab_polys(&ring, &top, -0.01),
                    slab_polys(&across_strip(), &[h + 0.01; 4], h),
                ),
                false,
                10,
            ));
        }
        let (ring, top) = bowed_strip(0.9e-6, true);
        cases.push((
            "two corners on the plane".into(),
            two(
                slab_polys(&ring, &top, -0.01),
                slab_polys(&across_strip(), &[h + 0.01; 4], h),
            ),
            false,
            12,
        ));
        let (ring, top) = bowed_strip(0.9e-6, false);
        cases.push((
            "both bowed".into(),
            two(slab_polys(&ring, &top, -0.01), bowed_under(0.05e-6)),
            true,
            10,
        ));
        for (case, b, both, under) in cases {
            let (_, pos, faces) = face_data_of(&b);
            assert!(!on_its_plane(&faces[1], &pos), "{case}");
            assert_eq!(on_its_plane(&faces[under], &pos), !both, "{case}");
            if case.starts_with("two") {
                let d = |k: usize| faces[1].plane.signed_distance(pos[k]).abs();
                assert!(faces[1].verts.iter().any(|&k| d(k) <= SNAP_FLOOR), "{case}");
            }
            let want = Some(SelfHit::FacesOverlap { a: 1, b: under });
            NEAR_MISS_PAIRS.with(|c| c.set(0));
            assert_eq!(detail(&b, true), want, "{case}");
            assert_eq!(detail(&b, false), want, "{case}");
            assert_eq!(self_intersection_as_saved(&b), want, "{case}");
            // By check 4 itself, not by its question put to a near miss of check 2 or 3.
            assert_eq!(NEAR_MISS_PAIRS.with(|c| c.get()), 0, "{case}");
        }
    }

    #[test]
    fn issue_164_check_4_reports_the_first_pair_with_faces_off_and_on_their_planes() {
        // The bowed strips (pair 1 and 10, A's top off its plane), then a sheet whose two
        // faces lie on their planes (pair 14 and 15). Check 4 reports the first pair, as
        // trying every face does, whichever path found it.
        let (ring, top) = bowed_strip(0.9e-6, false);
        let h = 0.99e-5;
        let p = joined(
            joined(
                slab_polys(&ring, &top, -0.01),
                slab_polys(&across_strip(), &[h + 0.01; 4], h),
            ),
            sheet_polys(v(1.0, 0.0, 0.0), v(1.1, 0.0, 0.0), v(1.0, 0.1, 0.05)),
        );
        let b = Brep::build(&p).unwrap();
        let want = Some(SelfHit::FacesOverlap { a: 1, b: 10 });
        assert_eq!(detail(&b, true), want);
        assert_eq!(detail(&b, false), want);
        assert_eq!(self_intersection_as_saved(&b), want);
    }

    #[test]
    fn issue_164_check_5_tries_faces_off_their_planes_and_reports_the_first_crossing() {
        // The folded board with one corner of the slope (face 1) moved 10 nm along x: the
        // slope is off its plane, and check 5 still finds it crossing the front.
        let mut p = folded_board(v(1.25, -0.499999, 0.5));
        p.points[1].x += 1e-8;
        let b = Brep::build(&p).unwrap();
        let (_, pos, faces) = face_data_of(&b);
        assert!(!on_its_plane(&faces[1], &pos) && on_its_plane(&faces[3], &pos));
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 1, b: 3 }));
        // Two folded boards 5 m apart: the first crossing is reported.
        let mut far = folded_board(v(1.25, -0.499999, 0.5));
        far.points.iter_mut().for_each(|x| x.x += 5.0);
        let n = far.faces.len();
        let b = Brep::build(&joined(folded_board(v(1.25, -0.499999, 0.5)), far)).unwrap();
        assert_eq!(n, 7);
        assert_eq!(detail(&b, false), Some(SelfHit::FacesCross { a: 1, b: 3 }));
    }

    #[test]
    fn issue_164_check_4_newly_passes_nothing_on_random_slabs() {
        // The randomised comparison against trying every face (check 4 before #164), with the
        // repository's `lcg`. Two slabs, A's top (face 1) and B's underside the pair: rectangles
        // of random size and place, the eight-corner strip under a random B, B over all of A, A
        // inside B, and wedges sharing a corner. B lifted POINT_MERGE, a double either side,
        // POINT_MERGE +- PLANARITY, or 0 to 12 um, before the tilt, turn and move below, which
        // round by more than a double; corners bowed off their planes by none, a few times
        // SNAP_FLOOR, or up to PLANARITY, on A, B or both; B tilted up to 5e-5 rad; each solid
        // at the origin, or turned and moved 3 m, 1 km or 9 km out. At 9 km the rounding alone
        // can take a face past SNAP_FLOOR, so there some pairs take the grid path.
        let mut rnd = lcg(0x0181_0164_u64);
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let rect =
            |x0: f64, y0: f64, x1: f64, y1: f64| vec![p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)];
        let polar = |r: f64, d: f64| p(r * d.to_radians().cos(), r * d.to_radians().sin());
        let pm = POINT_MERGE;
        let (draws, mut distinct) = (6000, std::collections::BTreeSet::new());
        let (mut overlaps, mut moved, mut clean, mut near) = (0, 0, 0, 0);
        for draw in 0..draws {
            // Every other draw is in the window of the second review of #181: B up to 1 pm under
            // POINT_MERGE, tilted by no more than rounding, A bowed up to 1.2 pm down under B.
            let window = draw % 2 == 1;
            let g = match (rnd() * 8.0) as usize {
                0 => pm,
                1 => f64::from_bits(pm.to_bits() + 1),
                2 => f64::from_bits(pm.to_bits() - 1),
                3 => pm + PLANARITY,
                4 => pm - PLANARITY,
                _ => rnd() * 1.2e-5,
            };
            let g = if window { pm - rnd() * SNAP_FLOOR } else { g };
            let (a_ring, b_ring, shared) = match (rnd() * 5.0) as usize {
                0 => {
                    let (x0, y0) = (rnd() * 0.11 - 0.02, rnd() * 0.04 - 0.02);
                    let (w, h) = (0.005 + rnd() * 0.06, 0.005 + rnd() * 0.04);
                    (
                        rect(0.0, 0.0, 0.1, 0.02),
                        rect(x0, y0, x0 + w, y0 + h),
                        false,
                    )
                }
                1 => {
                    let x0 = 0.03 + rnd() * 0.02;
                    (
                        bowed_strip(0.0, false).0,
                        rect(x0, -0.01, 0.07, 0.03),
                        false,
                    )
                }
                2 => (
                    rect(0.0, 0.0, 0.1, 0.02),
                    rect(-0.01, -0.01, 0.11, 0.03),
                    false,
                ),
                3 => (
                    rect(0.03, 0.005, 0.07, 0.015),
                    rect(0.0, 0.0, 0.1, 0.02),
                    false,
                ),
                _ => {
                    let (r, d0) = (0.1 + rnd() * 0.3, rnd() * 20.0);
                    let d1 = d0 + 10.0 + rnd() * 30.0;
                    let e0 = d0 + rnd() * (d1 - d0);
                    let e1 = e0 + 2.0 + rnd() * 40.0;
                    let r2 = r * (0.5 + rnd());
                    let a = vec![DVec2::ZERO, polar(r, d0), polar(r, d1)];
                    (a, vec![DVec2::ZERO, polar(r2, e0), polar(r2, e1)], true)
                }
            };
            // Half of those are the review's strips, where only edges pass near each other.
            let (a_ring, b_ring, shared) = if window && rnd() < 0.5 {
                (bowed_strip(0.0, false).0, across_strip().to_vec(), false)
            } else {
                (a_ring, b_ring, shared)
            };
            let (na, nb) = (a_ring.len(), b_ring.len());
            let e = match (rnd() * 4.0) as usize {
                0 => 0.0,
                1 => SNAP_FLOOR * (1.0 + rnd() * 5.0),
                _ => rnd() * PLANARITY,
            };
            let e = if window { rnd() * 1.2 * SNAP_FLOOR } else { e };
            let (bow_a, bow_b) = ((rnd() * 4.0) as usize, (rnd() * 3.0) as usize);
            let (bow_a, bow_b) = if window { (2, 0) } else { (bow_a, bow_b) };
            let (bx0, bx1) = b_ring
                .iter()
                .fold((f64::INFINITY, f64::NEG_INFINITY), |m, q| {
                    (m.0.min(q.x), m.1.max(q.x))
                });
            let mut za = Vec::with_capacity(na);
            for (k, q) in a_ring.iter().enumerate() {
                za.push(match bow_a {
                    0 => 0.0,
                    1 if k % 2 == 0 => e,
                    1 => -e,
                    2 if q.x > bx0 - 0.01 && q.x < bx1 + 0.01 => -e,
                    2 => e,
                    _ => (rnd() * 2.0 - 1.0) * e,
                });
            }
            let mut zb = Vec::with_capacity(nb);
            for k in 0..nb {
                zb.push(match bow_b {
                    1 if k % 2 == 0 => g - e,
                    1 => g + e,
                    2 => g + (rnd() * 2.0 - 1.0) * e,
                    _ => g,
                });
            }
            if shared {
                (za[0], zb[0]) = (0.0, 0.0);
            }
            let mut under = slab_polys(&b_ring, &vec![g + 0.01; nb], 0.0);
            for (k, z) in zb.iter().enumerate() {
                under.points[k].z = *z;
            }
            let mut q = joined(slab_polys(&a_ring, &za, -0.01), under);
            let off = 2 * na;
            if shared {
                // B's low copy of its first corner is A's top copy of its own.
                for f in q.faces.iter_mut() {
                    f.outer
                        .iter_mut()
                        .filter(|i| **i == off)
                        .for_each(|i| *i = na);
                }
                q.points[off] = q.points[na];
            }
            let (tilt, ang) = ((rnd() * 2.0 - 1.0) * 5e-5, rnd() * std::f64::consts::TAU);
            let tilt = if window { tilt * 1e-7 } else { tilt };
            let pivot = if shared {
                DVec3::ZERO
            } else {
                let c = b_ring.iter().fold(DVec2::ZERO, |s, q| s + *q) / nb as f64;
                v(c.x, c.y, g)
            };
            let r = glam::DMat3::from_axis_angle(v(ang.cos(), ang.sin(), 0.0), tilt);
            for x in q.points[off..].iter_mut() {
                *x = pivot + r * (*x - pivot);
            }
            let turned =
                |axis: DVec3, angle: f64| glam::DMat3::from_axis_angle(axis.normalize(), angle);
            let (turn, out) = match (rnd() * 4.0) as usize {
                0 => (glam::DMat3::IDENTITY, DVec3::ZERO),
                1 => (turned(v(1.0, 2.0, 3.0), 0.7), v(3.0, -2.0, 1.0)),
                2 => (turned(v(-2.0, 1.0, 0.5), 1.3), v(1000.0, 0.0, 0.0)),
                _ => (turned(v(0.3, -1.0, 2.0), 2.1), v(6000.0, -6000.0, 3000.0)),
            };
            q.points.iter_mut().for_each(|x| *x = out + turn * *x);
            let Ok(b) = Brep::build(&q) else { continue };
            distinct.insert(format!("{:?}", q.points));
            let (_, pos, faces) = face_data_of(&b);
            // What check 4 found trying every pair.
            let mut every = Vec::new();
            for (i, fa) in faces.iter().enumerate() {
                for (j, fb) in faces.iter().enumerate().skip(i + 1) {
                    if overlap(fa.lo, fa.hi, fb.lo, fb.hi, POINT_MERGE)
                        && in_one_plane(fa, fb, &pos)
                        && overlap_in_area(fa, fb, &pos)
                    {
                        every.push((i, j));
                    }
                }
            }
            for got in [
                detail(&b, true),
                detail(&b, false),
                detail_with(&b, true, false),
            ] {
                if let Some(SelfHit::VertexOnFace { vertex, face }) = got {
                    let (v, f) = (pos[vertex], &faces[face]);
                    assert!(overlap(v, v, f.lo, f.hi, POINT_MERGE), "{got:?}");
                }
                match got {
                    Some(SelfHit::FacesOverlap { a, b }) => {
                        assert!(every.contains(&(a, b)), "draw {draw}: {got:?}");
                        overlaps += 1;
                        let common = faces[a].verts.intersection(&faces[b].verts).count();
                        let on = |f: usize| on_its_plane(&faces[f], &pos);
                        near += usize::from(common < 2 && on(a) && on(b));
                    }
                    _ if every.is_empty() => clean += 1,
                    Some(_) => moved += 1,
                    None => panic!("draw {draw}: {every:?} pass"),
                }
            }
        }
        println!(
            "sampled: {} distinct of {draws} draws, with `lcg`: overlap {overlaps}, \
             moved {moved}, clean {clean}, found from a near miss {near}",
            distinct.len()
        );
        assert!(distinct.len() > draws * 9 / 10, "{}", distinct.len());
        assert!(overlaps > 0 && moved > 0 && clean > 0);
        assert!(near > 100, "{near} found from a near miss");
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

    /// Lane 113: a turn drawn from `r` evenly over all turns (Shoemake's three numbers), as a
    /// matrix.
    fn any_turn(r: &mut impl FnMut() -> f64) -> glam::DMat3 {
        let (u1, u2, u3) = (r(), r(), r());
        let tau = std::f64::consts::TAU;
        let (a, b) = ((1.0 - u1).sqrt(), u1.sqrt());
        glam::DMat3::from_quat(
            glam::DQuat::from_xyzw(
                a * (tau * u2).sin(),
                a * (tau * u2).cos(),
                b * (tau * u3).sin(),
                b * (tau * u3).cos(),
            )
            .normalize(),
        )
    }

    /// Lane 113: two faces sharing the ends of the line from p to q, each holding it as an
    /// edge or covering it. A face holding it as an edge lies on one side of it (`side` +1 or
    /// -1), its corners p, q and two beyond; a face covering it has p and q as corners on its
    /// two ends and reaches 0.6 to 1 m past it on both sides. The first face's half-plane is
    /// turned `ta` about the line, the second's `tb`; the line runs 0..`len` along x, and
    /// every point goes to `turn * (point * scale) + at`. Returns the corners (p is 0 and q is
    /// 1) and the two faces.
    #[allow(clippy::too_many_arguments)]
    fn pair_on_a_line(
        edge_a: Option<f64>,
        edge_b: Option<f64>,
        ta: f64,
        tb: f64,
        len: f64,
        turn: glam::DMat3,
        scale: f64,
        at: DVec3,
    ) -> (Vec<DVec3>, FaceData, FaceData) {
        let shape = |edge: Option<f64>| -> Vec<DVec2> {
            match edge {
                Some(side) => vec![
                    DVec2::new(0.0, 0.0),
                    DVec2::new(len, 0.0),
                    DVec2::new(len * 1.2, side),
                    DVec2::new(-0.3 * len, side * 0.7),
                ],
                None => vec![
                    DVec2::new(0.0, -1.0),
                    DVec2::new(len, -0.6),
                    DVec2::new(len, 0.0),
                    DVec2::new(len, 1.0),
                    DVec2::new(0.0, 0.8),
                    DVec2::new(0.0, 0.0),
                ],
            }
        };
        let put = |p: DVec3| turn * (p * scale) + at;
        let mut pos = vec![put(DVec3::ZERO), put(v(len, 0.0, 0.0))];
        let mut faces = Vec::new();
        for (edge, t) in [(edge_a, ta), (edge_b, tb)] {
            let ring: Vec<usize> = shape(edge)
                .into_iter()
                .map(|s| {
                    if s == DVec2::ZERO {
                        0
                    } else if s == DVec2::new(len, 0.0) {
                        1
                    } else {
                        pos.push(put(v(s.x, s.y * t.cos(), s.y * t.sin())));
                        pos.len() - 1
                    }
                })
                .collect();
            let pts: Vec<DVec3> = ring.iter().map(|&k| pos[k]).collect();
            let plane = crate::plane::Plane::fit(&pts).unwrap();
            faces.push(face_on(plane, &ring, &pos));
        }
        let fb = faces.pop().unwrap();
        let fa = faces.pop().unwrap();
        (pos, fa, fb)
    }

    /// Lane 113: where the pairs of [`pair_on_a_line`] are tried: square to the axes, and 64
    /// turns from `lcg(113)`; each at scales 0.005, 1 and 20, at the origin and 5 km out (the
    /// direction from the same numbers).
    fn lane_113_places() -> Vec<(glam::DMat3, f64, DVec3)> {
        let mut r = lcg(113);
        let far = any_turn(&mut r) * DVec3::X * 5000.0;
        let turns: Vec<glam::DMat3> = std::iter::once(glam::DMat3::IDENTITY)
            .chain((0..64).map(|_| any_turn(&mut r)))
            .collect();
        let mut out = Vec::new();
        for turn in turns {
            for scale in [0.005, 1.0, 20.0] {
                for at in [DVec3::ZERO, far] {
                    out.push((turn, scale, at));
                }
            }
        }
        out
    }

    #[test]
    fn check_5_rules_out_the_whole_of_a_line_that_is_an_edge_of_either_face() {
        // Two corners shared by two faces in different planes and an edge of one or both:
        // `cross_along_shared_line` returns before `covered_by_both` for them, but the answer
        // rests on more than that shortcut. Along a face's own edge, from either end, the
        // part `within` rules out is the whole line (the line's ends map to the ring's own
        // corners, so it lies on the edge to rounding), and `covered_by_both` answers false
        // with the other face crossing it or not. So `||` and `&&` in the shortcut answer
        // alike (lane 113: no input was found where they differ); it saves the work. Where
        // the line is an edge of one face only, what finds the two faces meeting along it is
        // check 1 (the edge a chord of the other face).
        let mut r = lcg(1131);
        let places = lane_113_places();
        let mut tried = [0usize; 3];
        for (k, &(turn, scale, at)) in places.iter().enumerate() {
            let len = 0.1 + 4.0 * r();
            let ta = std::f64::consts::TAU * r();
            // At least 0.01 rad apart either way: a corner 0.6 x 5 mm out lies 30 um off the
            // other plane, so never one plane as check 4 takes it.
            let tb = ta + 0.01 + (std::f64::consts::PI - 0.02) * r();
            let side = |r: &mut dyn FnMut() -> f64| if r() < 0.5 { 1.0 } else { -1.0 };
            let (sa, sb) = (side(&mut r), side(&mut r));
            for (n, (ea, eb)) in [(Some(sa), None), (None, Some(sb)), (Some(sa), Some(sb))]
                .into_iter()
                .enumerate()
            {
                let (pos, fa, fb) = pair_on_a_line(ea, eb, ta, tb, len, turn, scale, at);
                let what = format!("place {k}, edge of {ea:?} {eb:?}");
                for (x, y) in [(&fa, &fb), (&fb, &fa)] {
                    assert!(!in_one_plane(x, y, &pos), "{what}");
                    for (p, q) in [(pos[0], pos[1]), (pos[1], pos[0])] {
                        assert!(!covered_by_both(p, q, x, y), "{what}");
                    }
                    assert!(!cross_along_shared_line(x, y, &pos), "{what}");
                }
                // Each face's own edge, from either end: `within` rules out all of it.
                for (f, e) in [(&fa, ea), (&fb, eb)] {
                    if e.is_none() {
                        continue;
                    }
                    let ring = &f.rings2[0];
                    let (a, b) = (ring[0], ring[1]);
                    for (o, d) in [(a, b - a), (b, a - b)] {
                        let (t0, t1) = within(o, d, a, b, POINT_MERGE).expect("near");
                        assert!(t0 <= 0.0 && t1 >= 1.0, "{what}: {t0} {t1}");
                    }
                }
                tried[n] += 1;
            }
            // Not vacuous: the same two faces each covering the line cross along it.
            let (pos, fa, fb) = pair_on_a_line(None, None, ta, tb, len, turn, scale, at);
            assert!(covered_by_both(pos[0], pos[1], &fa, &fb), "place {k}");
            assert!(cross_along_shared_line(&fa, &fb, &pos), "place {k}");
        }
        // 65 turns (square, and 64 drawn), 3 scales, 2 offsets.
        assert_eq!(places.len(), 390);
        assert_eq!(tried, [390, 390, 390]);
    }

    /// #165: the folded board's faces ([`folded_board`]) on a solid shaped so that the slope
    /// (face 1) crosses the front (face 3) at `angle` radians. The front is the square
    /// y = 0 from (0, 0, 0) to (2, 0, 2); the slope's plane holds the front's diagonal from
    /// (2, 0, 0) to (0, 0, 2) and rises from it as y = tan(angle) s, where s is the distance
    /// from that line within y = 0, positive towards (2, 0, 2). The slope's corners besides the
    /// two it shares with the front: (5, y, 0) and (0, y, 5) behind the front (s = 2.12 m),
    /// and (0.1, y, 0.1) in front of it (s = -1.27 m), each at its own y on that plane. The
    /// back corner (0, 0.5, 0) closes the solid. The slope covers the diagonal on both sides,
    /// so the two faces cross along it; at 1.1e-5 rad the corner in front is 14.0 um from the
    /// front's plane, the front's far corner (2, 0, 2) 15.6 um behind the slope's, and the
    /// slope's back corners 23.3 um behind the front's, each more than `POINT_MERGE`.
    fn shallow_fold(angle: f64) -> Polys {
        let t = angle.tan();
        let on_slope = |x: f64, z: f64| v(x, t * (x + z - 2.0) / std::f64::consts::SQRT_2, z);
        let mut p = folded_board(on_slope(0.1, 0.1));
        p.points = vec![
            v(0.0, 0.5, 0.0),
            on_slope(5.0, 0.0),
            v(2.0, 0.0, 0.0),
            v(0.0, 0.0, 0.0),
            on_slope(0.0, 5.0),
            v(0.0, 0.0, 2.0),
            on_slope(0.1, 0.1),
            v(2.0, 0.0, 2.0),
        ];
        p
    }

    #[test]
    fn issue_165_faces_crossing_at_a_shallow_angle_are_found() {
        // At 99457e0 the three angles in the issue's range were found by no check: check 5
        // passed over the pair (its planes parallel as `planes_parallel` tests it) and check 4
        // did not take it (corners more than POINT_MERGE off the front's plane).
        for angle in [1.1e-5, 2e-5, 4.4e-5] {
            let b = Brep::build(&shallow_fold(angle)).unwrap();
            assert!(crate::validate::validate(&b).unwrap().watertight);
            let (_, pos, faces) = face_data_of(&b);
            assert!(
                planes_parallel(faces[1].plane.normal, faces[3].plane.normal),
                "{angle}: within the old limit"
            );
            assert!(!in_one_plane(&faces[1], &faces[3], &pos), "{angle}");
            let cross = Some(SelfHit::FacesCross { a: 1, b: 3 });
            assert_eq!(self_intersection_detail(&b), cross, "{angle}");
            assert_eq!(detail(&b, false), cross, "{angle}");
            // A file holding it opens as saved: check 5 is the check it fails.
            assert_eq!(self_intersection_as_saved(&b), None, "{angle}");
        }
        // Past the old limit check 5 found it before, and finds it the same way now.
        for angle in [4.5e-5, 1e-4, 1e-3, 0.1] {
            let b = Brep::build(&shallow_fold(angle)).unwrap();
            let (_, _, faces) = face_data_of(&b);
            assert!(!planes_parallel(
                faces[1].plane.normal,
                faces[3].plane.normal
            ));
            assert_eq!(
                self_intersection_detail(&b),
                Some(SelfHit::FacesCross { a: 1, b: 3 }),
                "{angle}"
            );
        }
        // Flatter still, the corner in front comes within POINT_MERGE of the front (at
        // 7.8e-6 rad, 9.9 um), and check 2 finds that first.
        let b = Brep::build(&shallow_fold(7.8e-6)).unwrap();
        assert_eq!(
            self_intersection_detail(&b),
            Some(SelfHit::VertexOnFace { vertex: 6, face: 3 })
        );
    }

    /// Two faces sharing the corners (2, 0, 0) and (0, 0, 2) and no edge, for checks 4 and 5
    /// on their own: the square y = 0 from (0, 0, 0) to (2, 0, 2), whose diagonal the two
    /// corners are, and a face turned by `angle` about that diagonal from y = 0. Its other
    /// corners lie on the line through the diagonal's middle square to it in its own plane:
    /// one 1.2 m from the diagonal towards (2, 0, 2), and one at `near` from it towards
    /// (0, 0, 0) (1.2 m: a rhombus crossing the square along the diagonal; POINT_MERGE / 2:
    /// a face that reaches only that far past the diagonal).
    fn turned_pair(angle: f64, near: f64) -> Brep {
        let e = v(1.0, 0.0, 1.0) / std::f64::consts::SQRT_2;
        let u = e * angle.cos() + DVec3::Y * angle.sin();
        let m = v(1.0, 0.0, 1.0);
        let poly = Polys {
            points: vec![
                v(2.0, 0.0, 0.0),
                v(0.0, 0.0, 2.0),
                v(0.0, 0.0, 0.0),
                v(2.0, 0.0, 2.0),
                m + u * 1.2,
                m - u * near,
            ],
            faces: vec![
                PolyFace::new(vec![2, 0, 3, 1], vec![]),
                PolyFace::new(vec![0, 4, 1, 5], vec![]),
            ],
            user_edges: Default::default(),
        };
        Brep::build(&poly).unwrap()
    }

    #[test]
    fn issue_165_no_pair_falls_between_checks_4_and_5_at_any_angle() {
        // From exactly one plane, through check 4's limit (a corner POINT_MERGE off the other
        // face's plane: 8.33e-6 rad for the turned face's corners, 1.2 m out, and 7.07e-6 for
        // the square's, 1.41 m out) and the old parallel limit (about 4.47e-5 rad), to plainly
        // crossing, turned either way. Each pair is tried both ways round, as either face can
        // come first. How far a face reaches past the diagonal within its own plane is what
        // check 5 judges: the rhombus 1.2 m on both sides, so it crosses the square at every
        // angle (check 4 finds it while it lies within POINT_MERGE of one plane); the other
        // face only POINT_MERGE / 2 on one side, so it never crosses (check 4 finds the two
        // overlapping in area while they lie within POINT_MERGE of one plane).
        let angles = [
            0.0, 1e-9, 1e-7, 1e-6, 5e-6, 8e-6, 8.7e-6, 1e-5, 1.1e-5, 2e-5, 4e-5, 4.4e-5, 4.47e-5,
            4.48e-5, 5e-5, 1e-4, 1e-3, 1e-2, 0.1, 0.5, 1.0,
        ];
        let mut found = [0usize; 2];
        let turned_either_way =
            std::iter::once(0.0).chain(angles[1..].iter().flat_map(|&a| [a, -a]));
        for angle in turned_either_way {
            for (near, crossing) in [(1.2, true), (POINT_MERGE / 2.0, false)] {
                let b = turned_pair(angle, near);
                let (_, pos, faces) = face_data_of(&b);
                // How far the second face's corners lie off the first's plane: the turned
                // face's 1.2 m out, the square's 2 m / sqrt(2) out.
                for (x, y, reach) in [
                    (0, 1, 1.2 * angle.sin().abs()),
                    (1, 0, std::f64::consts::SQRT_2 * angle.sin().abs()),
                ] {
                    let (fa, fb) = (&faces[x], &faces[y]);
                    let what = format!("angle {angle}, near {near}, face {x} first");
                    if reach <= POINT_MERGE {
                        // Within POINT_MERGE of one plane: check 4's, and both overlap in area.
                        assert!(in_one_plane(fa, fb, &pos), "{what}");
                        assert!(overlap_in_area(fa, fb, &pos), "{what}");
                        assert!(!cross_along_shared_line(fa, fb, &pos), "{what}");
                        found[0] += 1;
                    } else {
                        // Check 5's: the rhombus crosses the square along the diagonal; the
                        // face reaching POINT_MERGE / 2 past it does not.
                        assert!(!in_one_plane(fa, fb, &pos), "{what}");
                        assert_eq!(cross_along_shared_line(fa, fb, &pos), crossing, "{what}");
                        found[1] += usize::from(crossing);
                    }
                }
            }
        }
        // 2 x 2 x 41 members (0 and 20 angles each way): 40 in one plane (for each face, 0 and
        // the angles to 5e-6 each way both ways round, and 8e-6 each way with the square first);
        // 62 rhombus crossings found by check 5 (30 with the square first, 32 with the rhombus
        // first), none for the face reaching POINT_MERGE / 2 past.
        assert_eq!(found, [40, 62]);
    }

    /// Two triangles sharing the edge from a = (0, 0, 0) to b = (20 mm, 0, 0), folded over
    /// each other by `angle` about it: a b c on the ground plane, c = (10, 3, 0) mm, and the
    /// other's far corner d at (18, 4, 0) mm turned up about the x axis by `angle`. Seen from
    /// above, d lies outside a b c and c outside a b d, the two overlap near a b, and the edge
    /// a d crosses the edge b c at about (11.5, 2.6) mm.
    fn folded_triangles(angle: f64) -> Brep {
        let poly = Polys {
            points: vec![
                v(0.0, 0.0, 0.0),
                v(0.02, 0.0, 0.0),
                v(0.01, 0.003, 0.0),
                v(0.018, 0.004 * angle.cos(), 0.004 * angle.sin()),
            ],
            faces: vec![
                PolyFace::new(vec![0, 1, 2], vec![]),
                PolyFace::new(vec![1, 0, 3], vec![]),
            ],
            user_edges: Default::default(),
        };
        Brep::build(&poly).unwrap()
    }

    #[test]
    fn issue_164_faces_whose_planes_are_not_parallel_are_never_taken_as_one_plane() {
        // in_one_plane asks for parallel planes as well as every corner within POINT_MERGE of
        // the other face's plane. Past the parallel limit (about 4.47e-5 rad) the second can
        // still hold, on faces this small: d lies 4 um off the ground plane at 1e-3 rad. The
        // pair is then no face overlap for check 4 to report: what is wrong with it is the
        // two edges crossing 2.6 um apart, which check 3 reports. Taken as one plane, check 4
        // would claim the pair first, as two faces overlapping. Up to the parallel limit the
        // planes are parallel and check 4 rightly reports the overlap (the first loop); from
        // asin(1e-5 / 0.004) = 2.5000026e-3 rad, d is more than POINT_MERGE off the ground
        // plane (at 2.5e-3, 9.99999 um).
        for angle in [4e-5, 4.47e-5].into_iter().flat_map(|a| [a, -a]) {
            let b = folded_triangles(angle);
            let (_, _, faces) = face_data_of(&b);
            assert!(
                planes_parallel(faces[0].plane.normal, faces[1].plane.normal),
                "angle {angle}"
            );
            let overlap = Some(SelfHit::FacesOverlap { a: 0, b: 1 });
            assert_eq!(self_intersection_detail(&b), overlap, "angle {angle}");
        }
        for angle in [4.48e-5, 5e-5, 1e-4, 1e-3, 2e-3, 2.5e-3]
            .into_iter()
            .flat_map(|a| [a, -a])
        {
            let b = folded_triangles(angle);
            assert_eq!(
                self_intersection_detail(&b),
                Some(SelfHit::EdgesTouch {
                    a: (0, 3),
                    b: (1, 2)
                }),
                "angle {angle}"
            );
            let (_, pos, faces) = face_data_of(&b);
            for (x, y) in [(0, 1), (1, 0)] {
                let (fa, fb) = (&faces[x], &faces[y]);
                let what = format!("angle {angle}, face {x} first");
                assert!(!planes_parallel(fa.plane.normal, fb.plane.normal), "{what}");
                let reach = fb
                    .verts
                    .iter()
                    .map(|&k| fa.plane.signed_distance(pos[k]).abs())
                    .fold(0.0, f64::max);
                assert!(reach <= POINT_MERGE, "{what}: {reach}");
                assert!(overlap_in_area(fa, fb, &pos), "{what}");
                assert!(!in_one_plane(fa, fb, &pos), "{what}");
            }
        }
    }

    #[test]
    fn issue_164_a_corner_exactly_point_merge_off_the_other_plane_is_in_it() {
        // in_one_plane's corner half, to the last bit: a face on the ground plane and a
        // triangle whose third corner is `h` above it, 1 m out (about 1e-5 rad, well within
        // the parallel limit). At h = POINT_MERGE the pair lies in one plane; one double
        // further, it does not.
        let pos = |h: f64| {
            vec![
                v(0.0, 0.0, 0.0),
                v(1.0, 0.0, 0.0),
                v(1.0, 1.0, 0.0),
                v(0.0, 1.0, 0.0),
                v(0.5, 1.0, h),
            ]
        };
        let past = f64::from_bits(POINT_MERGE.to_bits() + 1);
        for (h, want) in [(POINT_MERGE, true), (past, false)] {
            let pos = pos(h);
            let ground = face_on(crate::plane::Plane::GROUND, &[0, 1, 2, 3], &pos);
            let tri = [0, 1, 4];
            let tilted = face_on(
                crate::plane::Plane::fit(&tri.map(|k| pos[k])).unwrap(),
                &tri,
                &pos,
            );
            assert_eq!(ground.plane.signed_distance(pos[4]), h);
            assert!(planes_parallel(ground.plane.normal, tilted.plane.normal));
            assert_eq!(in_one_plane(&ground, &tilted, &pos), want, "h {h:e}");
        }
    }

    /// A face for check 5 alone, with its corners' ordinals: its plane, and its ring as
    /// ordinals into `pos`.
    fn face_on(plane: crate::plane::Plane, ring: &[usize], pos: &[DVec3]) -> FaceData {
        let pts: Vec<DVec3> = ring.iter().map(|&k| pos[k]).collect();
        let mut f = face_data(plane, &pts);
        f.verts = ring.iter().copied().collect();
        f.edges = (0..ring.len())
            .map(|k| {
                let (a, b) = (ring[k], ring[(k + 1) % ring.len()]);
                (a.min(b), a.max(b))
            })
            .collect();
        f.rings3 = vec![ring.to_vec()];
        f
    }

    #[test]
    fn issue_165_check_5_orders_the_shared_corners_by_where_they_lie_not_by_the_normals() {
        // Two faces on the ground plane, with the same normal to the last bit (so the cross
        // product of the normals is exactly zero), sharing p, q and m on the x axis, listed in
        // that order (m in the middle). The second face has a corner 1 mm off the first's
        // plane, so check 4 does not take the pair and check 5 must. The first face's edge
        // runs from p to m along the line, and only between m and q do both faces cover it:
        // tested from p to m (the first and the last corner listed) the pair is not found.
        let pos = vec![
            v(0.0, 0.0, 0.0),
            v(4.0, 0.0, 0.0),
            v(2.0, 0.0, 0.0),
            v(0.0, -1.0, 0.0),
            v(4.0, -1.0, 0.0),
            v(4.0, 1.0, 0.0),
            v(2.0, 1.0, 0.0),
            v(1.0, -1.0, 0.0),
            v(3.0, -1.0, 0.0),
            v(2.0, 2.0, 1e-3),
        ];
        let ground = crate::plane::Plane::GROUND;
        let first = face_on(ground, &[0, 3, 4, 1, 5, 6, 2], &pos);
        let second = face_on(ground, &[0, 7, 2, 8, 1, 9], &pos);
        assert_eq!(first.plane.normal.cross(second.plane.normal), DVec3::ZERO);
        assert!(!in_one_plane(&first, &second, &pos));
        assert!(!covered_by_both(pos[0], pos[2], &first, &second));
        assert!(covered_by_both(pos[0], pos[1], &first, &second));
        assert!(cross_along_shared_line(&first, &second, &pos));
        // The other way round every corner of the first face is on the second's plane: check
        // 4's pair, and the two overlap in area.
        assert!(in_one_plane(&second, &first, &pos));
        assert!(overlap_in_area(&second, &first, &pos));
        assert!(!cross_along_shared_line(&second, &first, &pos));
        // The ends come from where the corners lie, whichever is listed first.
        for corners in [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] {
            let (a, b) = line_ends(&first, &second, &corners, &pos);
            assert_eq!((a.min(b), a.max(b)), (0, 1), "{corners:?}");
        }
    }

    #[test]
    fn issue_165_a_file_holding_a_shallow_fold_opens_as_saved() {
        // A box saved, its solid swapped in the snapshot for the fold at 2e-5 rad (as a file
        // written before this check found it would hold it): the file opens, keeps the fold,
        // and saves and opens again to the same hash. Made in a session, the solid is refused.
        let d = crate::Document::replay(&[
            crate::Op::NewSketch {
                origin: [0.0; 3],
                normal: [0.0, 0.0, 1.0],
            },
            crate::Op::AddRectangle {
                sketch: 1,
                x: 0.0,
                y: 0.0,
                w: 1.0,
                h: 1.0,
            },
            crate::Op::Extrude {
                sketch: 1,
                region: 1,
                distance: 0.5,
            },
        ])
        .unwrap();
        let fold = crate::object::Object::from_brep(
            Brep::build(&shallow_fold(2e-5)).expect("the fold builds"),
        );
        let refused = fold.validate().expect_err("made in a session, refused");
        assert!(
            format!("{refused:?}").contains("FacesCross { a: 1, b: 3 }"),
            "{refused:?}"
        );
        let mut s = d.model().snapshot();
        s.objects[0].brep = Some(crate::snapshot::snap_brep(&fold));
        s.objects[0].next_face_id = s.objects[0].next_face_id.max(fold.next_face_id);
        let opened = crate::Document::open(s).expect("the file opens");
        let (_, o) = opened.model().objects()[0];
        assert_eq!(
            self_intersection(o.brep()),
            Some(SelfHit::FacesCross { a: 1, b: 3 })
        );
        o.validate().expect("let through as read from a file");
        let again = crate::Model::from_snapshot(&opened.model().snapshot()).unwrap();
        assert_eq!(again.hash_hex(), opened.model().hash_hex());
    }

    /// #179: the solids of lane 113's experiment, made near the origin in metres: a block
    /// 2 x 1 x 0.5 m (x, y, z) standing on the floor z = 0, or two tetrahedra on one floor.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Chordal {
        /// A V groove along x down to the floor: its valley (y = 0.5) runs through the
        /// floor's inside between two of the floor's corners, the edge the groove's two walls
        /// share. The floor has 6 + 2 `splits` corners (`splits` more along each long side);
        /// `hole`: a pocket in the floor beside the groove.
        Pinch { splits: usize, hole: bool },
        /// Two tetrahedra on one four-cornered floor (the issue's smallest case), touching
        /// along the floor's diagonal from (0, 0.5, 0) to (2, 0.5, 0).
        Pinch4,
        /// The pinch with the groove's right wall carried on below the floor to
        /// (y, z) = (0.7, -0.25) and a lobe under the left of the floor closing it: the two
        /// walls on the chord leave the floor on opposite sides.
        Through { splits: usize, hole: bool },
        /// [`Chordal::Pinch4`] with its second apex below the floor.
        Through4,
        /// The pinch with its valley 1 mm above the floor (placed), the floor four-cornered.
        Clear { splits: usize, hole: bool },
        /// A U-shaped block bridged across its gap by a beam of V section whose bottom edge
        /// runs in the floor's plane between two corners of the notched floor, outside it.
        ClearNotched,
    }

    /// A [`Chordal`] solid, its chord (two point indices: the edge that runs, or for the
    /// clear forms would run, along the floor) and the floor's face index.
    struct ChordSolid {
        polys: Polys,
        chord: (usize, usize),
        floor: usize,
    }

    /// A prism 2 m along x over a cross-section in (y, z). `pts` are the section's points;
    /// `curve` its boundary as indices into `pts`, closed, a point listed twice where the
    /// boundary passes it twice; `caps` the loops the end caps are made of (each in the
    /// curve's order); `run` = (k, n): the n segments from curve position k make one side
    /// face (the floor); the lines along x through the section points `split` hold `splits`
    /// corners between the ends. Returns the polys and, per section point, its corners
    /// along x.
    fn chordal_prism(
        pts: &[DVec2],
        curve: &[usize],
        caps: &[&[usize]],
        run: (usize, usize),
        split: &[usize],
        splits: usize,
    ) -> (Polys, Vec<Vec<usize>>) {
        let len = 2.0;
        let mut points = Vec::new();
        let mut at: Vec<Vec<usize>> = Vec::new();
        for (i, p) in pts.iter().enumerate() {
            let n = if split.contains(&i) { splits } else { 0 };
            let col: Vec<usize> = (0..n + 2)
                .map(|s| {
                    points.push(v(len * s as f64 / (n + 1) as f64, p.x, p.y));
                    points.len() - 1
                })
                .collect();
            at.push(col);
        }
        let first = |i: usize| at[i][0];
        let last = |i: usize| *at[i].last().unwrap();
        let mut faces = Vec::new();
        for l in caps {
            faces.push(PolyFace::new(
                l.iter().rev().map(|&i| first(i)).collect(),
                vec![],
            ));
            faces.push(PolyFace::new(l.iter().map(|&i| last(i)).collect(), vec![]));
        }
        let n = curve.len();
        let mut k = 0;
        while k < n {
            let m = if k == run.0 { run.1 } else { 1 };
            let chain: Vec<usize> = (0..=m).map(|j| curve[(k + j) % n]).collect();
            let (c0, cm) = (chain[0], chain[m]);
            let mut ring: Vec<usize> = chain.iter().map(|&i| first(i)).collect();
            ring.extend(at[cm][1..at[cm].len() - 1].iter().copied());
            ring.extend(chain.iter().rev().map(|&i| last(i)));
            ring.extend(at[c0][1..at[c0].len() - 1].iter().rev().copied());
            faces.push(PolyFace::new(ring, vec![]));
            k += m;
        }
        let polys = Polys {
            points,
            faces,
            user_edges: Default::default(),
        };
        (polys, at)
    }

    /// A blind pocket 0.2 deep cut up into the floor (z = 0, facing down) of `p`, over
    /// x 0.5..1.5, y 0.8..0.95: a hole in face `floor` and the pocket's five faces.
    fn chordal_pocket(p: &mut Polys, floor: usize) {
        let n = p.points.len();
        let (x0, x1, y0, y1, d) = (0.5, 1.5, 0.8, 0.95, 0.2);
        for z in [0.0, d] {
            p.points
                .extend([v(x0, y0, z), v(x1, y0, z), v(x1, y1, z), v(x0, y1, z)]);
        }
        let h = |i: usize| n + i % 4;
        let k = |i: usize| n + 4 + i % 4;
        p.faces[floor].holes.push((0..4).map(h).collect());
        for i in 0..4 {
            p.faces
                .push(PolyFace::new(vec![h(i + 1), h(i), k(i), k(i + 1)], vec![]));
        }
        p.faces
            .push(PolyFace::new((0..4).rev().map(k).collect(), vec![]));
    }

    /// The [`Chordal`] solid `kind`, made to be placed at `scale` (the clear form's gap is
    /// 1 mm once placed), near the origin.
    fn chordal(kind: Chordal, scale: f64) -> ChordSolid {
        let p2 = DVec2::new;
        let f = |r: &[usize]| PolyFace::new(r.to_vec(), vec![]);
        match kind {
            Chordal::Pinch { splits, hole } | Chordal::Through { splits, hole } => {
                let pts = if matches!(kind, Chordal::Pinch { .. }) {
                    vec![
                        p2(0.0, 0.0),
                        p2(0.5, 0.0),
                        p2(1.0, 0.0),
                        p2(1.0, 0.5),
                        p2(0.7, 0.5),
                        p2(0.3, 0.5),
                        p2(0.0, 0.5),
                    ]
                } else {
                    vec![
                        p2(0.0, 0.0),
                        p2(0.5, 0.0),
                        p2(1.0, 0.0),
                        p2(1.0, 0.5),
                        p2(0.3, 0.5),
                        p2(0.7, -0.25),
                        p2(0.3, -0.25),
                    ]
                };
                let curve = [0, 1, 2, 3, 4, 1, 5, 6];
                let caps: [&[usize]; 2] = [&[1, 2, 3, 4], &[1, 5, 6, 0]];
                let (mut polys, at) = chordal_prism(&pts, &curve, &caps, (0, 2), &[0, 2], splits);
                let floor = 4;
                if hole {
                    chordal_pocket(&mut polys, floor);
                }
                ChordSolid {
                    polys,
                    chord: (at[1][0], at[1][1]),
                    floor,
                }
            }
            Chordal::Clear { splits, hole } => {
                let gap = 1e-3 / scale;
                let pts = vec![
                    p2(0.0, 0.0),
                    p2(1.0, 0.0),
                    p2(1.0, 0.5),
                    p2(0.7, 0.5),
                    p2(0.5, gap),
                    p2(0.3, 0.5),
                    p2(0.0, 0.5),
                ];
                let curve: &[usize] = &[0, 1, 2, 3, 4, 5, 6];
                let (mut polys, at) = chordal_prism(&pts, curve, &[curve], (0, 1), &[0, 1], splits);
                let floor = 2;
                if hole {
                    chordal_pocket(&mut polys, floor);
                }
                ChordSolid {
                    polys,
                    chord: (at[4][0], at[4][1]),
                    floor,
                }
            }
            Chordal::Pinch4 | Chordal::Through4 => {
                let down = if kind == Chordal::Pinch4 { 1.0 } else { -1.0 };
                let points = vec![
                    v(0.0, 0.5, 0.0),
                    v(1.0, 0.0, 0.0),
                    v(2.0, 0.5, 0.0),
                    v(1.0, 1.0, 0.0),
                    v(1.0, 0.3, 0.5),
                    v(1.0, 0.7, 0.5 * down),
                ];
                let faces = vec![
                    f(&[0, 3, 2, 1]),
                    f(&[0, 1, 4]),
                    f(&[1, 2, 4]),
                    f(&[0, 4, 2]),
                    f(&[3, 0, 5]),
                    f(&[2, 3, 5]),
                    f(&[0, 2, 5]),
                ];
                ChordSolid {
                    polys: Polys {
                        points,
                        faces,
                        user_edges: Default::default(),
                    },
                    chord: (0, 2),
                    floor: 0,
                }
            }
            Chordal::ClearNotched => {
                let (h, y0, g) = (0.5, 0.4, 0.15);
                let points = vec![
                    // 0..=9: the floor's corners, round the U.
                    v(0.0, 0.0, 0.0),
                    v(0.5, 0.0, 0.0),
                    v(0.5, y0, 0.0),
                    v(0.5, 0.75, 0.0),
                    v(1.5, 0.75, 0.0),
                    v(1.5, y0, 0.0),
                    v(1.5, 0.0, 0.0),
                    v(2.0, 0.0, 0.0),
                    v(2.0, 1.0, 0.0),
                    v(0.0, 1.0, 0.0),
                    // 10..=17: the top's outer corners.
                    v(0.0, 0.0, h),
                    v(0.5, 0.0, h),
                    v(0.5, y0 - g, h),
                    v(1.5, y0 - g, h),
                    v(1.5, 0.0, h),
                    v(2.0, 0.0, h),
                    v(2.0, 1.0, h),
                    v(0.0, 1.0, h),
                    // 18..=21: the top's hole.
                    v(0.5, y0 + g, h),
                    v(0.5, 0.75, h),
                    v(1.5, 0.75, h),
                    v(1.5, y0 + g, h),
                ];
                let faces = vec![
                    f(&[0, 9, 8, 7, 6, 5, 4, 3, 2, 1]),
                    PolyFace::new(
                        vec![10, 11, 12, 13, 14, 15, 16, 17],
                        vec![vec![18, 19, 20, 21]],
                    ),
                    f(&[0, 1, 11, 10]),
                    f(&[1, 2, 12, 11]),
                    f(&[2, 3, 19, 18]),
                    f(&[3, 4, 20, 19]),
                    f(&[4, 5, 21, 20]),
                    f(&[5, 6, 14, 13]),
                    f(&[6, 7, 15, 14]),
                    f(&[7, 8, 16, 15]),
                    f(&[8, 9, 17, 16]),
                    f(&[9, 0, 10, 17]),
                    f(&[2, 5, 13, 12]),
                    f(&[5, 2, 18, 21]),
                ];
                ChordSolid {
                    polys: Polys {
                        points,
                        faces,
                        user_edges: Default::default(),
                    },
                    chord: (2, 5),
                    floor: 0,
                }
            }
        }
    }

    /// [`chordal`] put at `place`: each point `p` goes to `turn * (p * scale) + at`. With
    /// `cubes`, eleven unit cubes stand beside it (x from 3 m, each its own shell), so the
    /// solid has 64 faces or more and the checks find faces through the grid.
    fn chordal_placed(
        kind: Chordal,
        (turn, scale, at): (glam::DMat3, f64, DVec3),
        cubes: bool,
    ) -> ChordSolid {
        let mut s = chordal(kind, scale);
        if cubes {
            for k in 0..11 {
                s.polys = joined(s.polys, cube_polys(v(3.0 + 1.5 * k as f64, 0.0, 0.0), 1.0));
            }
        }
        s.polys
            .points
            .iter_mut()
            .for_each(|p| *p = turn * (*p * scale) + at);
        s
    }

    /// #179: where the [`Chordal`] solids are tried: square to the axes and `turns` turns
    /// from `lcg(179)`, each at scales 0.005, 1 and 20, at the origin, 5 km out and 9.9 km
    /// out (directions from the same numbers).
    fn issue_179_places(turns: usize) -> Vec<(glam::DMat3, f64, DVec3)> {
        let mut r = lcg(179);
        let five = any_turn(&mut r) * DVec3::X * 5000.0;
        let ten = any_turn(&mut r) * DVec3::X * 9900.0;
        let offsets = [DVec3::ZERO, five, ten];
        let turns: Vec<glam::DMat3> = std::iter::once(glam::DMat3::IDENTITY)
            .chain((0..turns).map(|_| any_turn(&mut r)))
            .collect();
        let mut out = Vec::new();
        for turn in turns {
            for scale in [0.005, 1.0, 20.0] {
                for at in offsets {
                    out.push((turn, scale, at));
                }
            }
        }
        out
    }

    /// The edge and face of a hit, the edge's ends in order: (edge, face).
    fn edge_through(hit: Option<SelfHit>) -> Option<((usize, usize), usize)> {
        match hit {
            Some(SelfHit::EdgeThroughFace { edge, face }) => {
                Some(((edge.0.min(edge.1), edge.0.max(edge.1)), face))
            }
            _ => None,
        }
    }

    /// Check 1's exact test alone for the chord of `s` against its floor (as at `ae736fe`):
    /// the chord from a merge distance in from each end against the floor's triangles. And
    /// whether the floor's triangles use the chord as a side.
    fn exact_chord_test(b: &Brep, s: &ChordSolid) -> (bool, bool) {
        let (_, pos, faces) = face_data_of(b);
        let (p, q) = (pos[s.chord.0], pos[s.chord.1]);
        let step = (q - p) * (POINT_MERGE / p.distance(q));
        let (a, z) = (p + step, q - step);
        let f = &faces[s.floor];
        let hit = f.tris.iter().any(|t| seg_tri(a, z, t[0], t[1], t[2]));
        let side = f.tris.iter().any(|t| {
            (0..3).any(|k| {
                let (x, y) = (t[k], t[(k + 1) % 3]);
                (x == p && y == q) || (x == q && y == p)
            })
        });
        (hit, side)
    }

    #[test]
    fn issue_179_an_edge_through_the_inside_of_a_face_is_found_at_any_turn() {
        // At `ae736fe` check 1 tested a chord (an edge with both ends on a face that is not
        // one of its edges) only with exact predicates, from a merge distance in from each
        // end, against the face's triangles. Square to the axes those two points lie in the
        // triangles' planes; turned, each is rounded a hair off, and where both fall on one
        // side of every triangle's plane the test answered no and no other check saw the
        // solid touch itself. Each solid here, at each place, with and without the grid
        // (eleven cubes beside it make 64 faces or more), is found as the chord through its
        // floor.
        let kinds = [
            Chordal::Pinch4,
            Chordal::Pinch {
                splits: 0,
                hole: false,
            },
            Chordal::Pinch {
                splits: 12,
                hole: false,
            },
            Chordal::Pinch {
                splits: 0,
                hole: true,
            },
            Chordal::Through4,
            Chordal::Through {
                splits: 0,
                hole: false,
            },
            Chordal::Through {
                splits: 12,
                hole: false,
            },
            Chordal::Through {
                splits: 0,
                hole: true,
            },
        ];
        let places = issue_179_places(12);
        // Per kind: the places tried, those the exact test alone passes, and those whose
        // floor triangles use the chord as a side.
        let mut counts = Vec::new();
        for kind in kinds {
            let mut n = [0usize; 3];
            for (k, &place) in places.iter().enumerate() {
                for cubes in [false, true] {
                    let s = chordal_placed(kind, place, cubes);
                    let b = Brep::build(&s.polys).unwrap();
                    let what = format!("{kind:?}, place {k}, cubes {cubes}");
                    assert!(crate::validate::validate(&b).unwrap().watertight, "{what}");
                    assert_eq!(b.faces().count() >= GRID_MIN_FACES, cubes, "{what}");
                    let want = Some((
                        (s.chord.0.min(s.chord.1), s.chord.0.max(s.chord.1)),
                        s.floor,
                    ));
                    assert_eq!(edge_through(detail(&b, true)), want, "{what}");
                    assert_eq!(edge_through(detail(&b, false)), want, "{what}");
                    if !cubes {
                        let (exact, side) = exact_chord_test(&b, &s);
                        n[0] += 1;
                        n[1] += usize::from(!exact);
                        n[2] += usize::from(side);
                    }
                }
            }
            counts.push(n);
        }
        // 13 turns (square, and 12 drawn), 3 scales, 3 offsets.
        assert_eq!(places.len(), 117);
        // Not empty: every kind has places the exact test alone passes (the issue), and the
        // floor's triangles use the chord as a side for some kinds and not for others.
        assert_eq!(
            counts,
            [
                [117, 22, 117],
                [117, 22, 117],
                [117, 12, 0],
                [117, 20, 8],
                [117, 22, 117],
                [117, 22, 117],
                [117, 12, 0],
                [117, 20, 8],
            ]
        );
    }

    #[test]
    fn issue_179_a_valley_clear_of_the_floor_or_a_chord_outside_it_is_not_found() {
        // The groove stopped 1 mm above the floor (its valley is no chord of the floor), and
        // the beam whose bottom edge runs between two corners of a notched floor across the
        // notch, outside the floor: at every place, nothing.
        let kinds = [
            Chordal::Clear {
                splits: 0,
                hole: false,
            },
            Chordal::Clear {
                splits: 12,
                hole: false,
            },
            Chordal::Clear {
                splits: 0,
                hole: true,
            },
            Chordal::ClearNotched,
        ];
        for kind in kinds {
            for (k, &place) in issue_179_places(12).iter().enumerate() {
                for cubes in [false, true] {
                    let s = chordal_placed(kind, place, cubes);
                    let b = Brep::build(&s.polys).unwrap();
                    let what = format!("{kind:?}, place {k}, cubes {cubes}");
                    assert!(crate::validate::validate(&b).unwrap().watertight, "{what}");
                    assert_eq!(detail(&b, true), None, "{what}");
                    assert_eq!(detail(&b, false), None, "{what}");
                    assert_eq!(self_intersection_as_saved(&b), None, "{what}");
                }
            }
        }
    }

    /// #179: a face for [`covered`] alone, from rings drawn in metres in (u, w), turned by
    /// `turn` and moved to `at`, each corner lifted off the drawing's plane by up to 0.9
    /// `PLANARITY` (from `r`), its plane fitted to the outer ring as `Brep::build` fits it.
    /// Returns the face and its outer ring's corners in 3D.
    fn issue_179_face(
        outer: &[DVec2],
        holes: &[Vec<DVec2>],
        (turn, at): (glam::DMat3, DVec3),
        r: &mut impl FnMut() -> f64,
    ) -> (FaceData, Vec<DVec3>, Vec<Vec<DVec3>>) {
        let mut lift = |q: &DVec2| turn * v(q.x, q.y, (2.0 * r() - 1.0) * 0.9 * PLANARITY) + at;
        let ring: Vec<DVec3> = outer.iter().map(&mut lift).collect();
        let hs: Vec<Vec<DVec3>> = holes
            .iter()
            .map(|h| h.iter().map(&mut lift).collect())
            .collect();
        let plane = crate::plane::Plane::fit(&ring).unwrap();
        let flat: Vec<DVec2> = ring.iter().map(|p| plane.to_local(*p)).collect();
        // Wound about the fitted normal (the outer ring counter-clockwise, holes clockwise).
        let (ring, hs) = if sawhorse_tessellate::signed_area(&flat) > 0.0 {
            (ring, hs)
        } else {
            (
                ring.into_iter().rev().collect(),
                hs.into_iter()
                    .map(|h| h.into_iter().rev().collect())
                    .collect(),
            )
        };
        let hole_refs: Vec<&[DVec3]> = hs.iter().map(|h| h.as_slice()).collect();
        (face_data_with_holes(plane, &ring, &hole_refs), ring, hs)
    }

    #[test]
    fn issue_179_a_chord_is_a_contact_where_it_runs_inside_the_face_clear_of_its_edges() {
        // The test in the face's own plane that check 1 now runs on a chord its exact test
        // passes (`covered` with one face): a stretch of the chord inside the face (in its
        // outer ring and in no hole) and more than the merge distance from every edge. Each
        // face is drawn at the place's scale in metres, turned, moved up to 9.9 km out, its
        // corners up to PLANARITY off its plane; tried from either end of the chord.
        let m = POINT_MERGE;
        let p2 = DVec2::new;
        let mut r = lcg(1791);
        let places = issue_179_places(8);
        let mut found = [0usize; 2];
        for (k, &(turn, scale, at)) in places.iter().enumerate() {
            let s = |x: f64, y: f64| p2(x * scale, y * scale);
            let rect = |n: usize| -> Vec<DVec2> {
                // 2 x 1, the chord's ends at (0, 0.5) and (2, 0.5), `n` more corners along
                // each long side.
                let mut out = vec![s(0.0, 0.0)];
                out.extend((1..=n).map(|i| s(2.0 * i as f64 / (n + 1) as f64, 0.0)));
                out.extend([s(2.0, 0.0), s(2.0, 0.5), s(2.0, 1.0)]);
                out.extend(
                    (1..=n)
                        .rev()
                        .map(|i| s(2.0 * i as f64 / (n + 1) as f64, 1.0)),
                );
                out.extend([s(0.0, 1.0), s(0.0, 0.5)]);
                out
            };
            let box_at = |x0: f64, y0: f64, x1: f64, y1: f64| {
                vec![s(x0, y0), s(x0, y1), s(x1, y1), s(x1, y0)]
            };
            let (a, b) = (s(0.0, 0.5), s(2.0, 0.5));
            // (what, outer, holes, the chord's ends, a contact)
            #[allow(clippy::type_complexity)]
            let cases: Vec<(&str, Vec<DVec2>, Vec<Vec<DVec2>>, (DVec2, DVec2), bool)> = vec![
                (
                    "four corners, the diagonal",
                    vec![s(0.0, 0.5), s(1.0, 0.0), s(2.0, 0.5), s(1.0, 1.0)],
                    vec![],
                    (a, b),
                    true,
                ),
                ("six corners", rect(0), vec![], (a, b), true),
                ("86 corners", rect(40), vec![], (a, b), true),
                (
                    "a hole beside the chord",
                    rect(0),
                    vec![box_at(0.5, 0.8, 1.5, 0.95)],
                    (a, b),
                    true,
                ),
                (
                    "a hole over the chord's middle",
                    rect(0),
                    vec![box_at(0.8, 0.3, 1.2, 0.7)],
                    (a, b),
                    true,
                ),
                (
                    "a notched face, the chord across the notch",
                    vec![
                        s(0.0, 0.0),
                        s(0.5, 0.0),
                        s(0.5, 0.4),
                        s(0.5, 0.75),
                        s(1.5, 0.75),
                        s(1.5, 0.4),
                        s(1.5, 0.0),
                        s(2.0, 0.0),
                        s(2.0, 1.0),
                        s(0.0, 1.0),
                    ],
                    vec![],
                    (s(0.5, 0.4), s(1.5, 0.4)),
                    false,
                ),
                (
                    "the chord across a hole only, between two of its corners",
                    box_at(-1.0, -1.0, 3.0, 2.0),
                    vec![box_at(0.0, 0.0, 2.0, 1.0)],
                    (s(0.0, 0.0), s(2.0, 1.0)),
                    false,
                ),
                (
                    "along the face's edge, a corner on the chord",
                    vec![
                        s(0.0, 0.0),
                        s(1.0, 0.0),
                        s(2.0, 0.0),
                        s(2.0, 1.0),
                        s(0.0, 1.0),
                    ],
                    vec![],
                    (s(0.0, 0.0), s(2.0, 0.0)),
                    false,
                ),
                (
                    "along the face's edge, the corner half the merge distance outside it",
                    vec![
                        s(0.0, 0.0),
                        s(1.0, 0.0) + p2(0.0, 0.5 * m),
                        s(2.0, 0.0),
                        s(2.0, 1.0),
                        s(0.0, 1.0),
                    ],
                    vec![],
                    (s(0.0, 0.0), s(2.0, 0.0)),
                    false,
                ),
                (
                    "along the face's edge, the face reaching half the merge distance past it",
                    vec![
                        s(0.0, 0.0),
                        s(1.0, 0.0) - p2(0.0, 0.5 * m),
                        s(2.0, 0.0),
                        s(2.0, 1.0),
                        s(0.0, 1.0),
                    ],
                    vec![],
                    (s(0.0, 0.0), s(2.0, 0.0)),
                    false,
                ),
                (
                    "the face reaching three merge distances past it",
                    vec![
                        s(0.0, 0.0),
                        s(1.0, 0.0) - p2(0.0, 3.0 * m),
                        s(2.0, 0.0),
                        s(2.0, 1.0),
                        s(0.0, 1.0),
                    ],
                    vec![],
                    (s(0.0, 0.0), s(2.0, 0.0)),
                    true,
                ),
            ];
            for (what, outer, holes, (u, w), contact) in cases {
                let (f, ring, hs) = issue_179_face(&outer, &holes, (turn, at), &mut r);
                // The chord's ends are corners of the face: the corners nearest where they
                // were drawn.
                let corner = |q: DVec2| -> DVec3 {
                    let want = turn * v(q.x, q.y, 0.0) + at;
                    *ring
                        .iter()
                        .chain(hs.iter().flatten())
                        .min_by(|x, y| x.distance(want).total_cmp(&y.distance(want)))
                        .unwrap()
                };
                let (p, q) = (corner(u), corner(w));
                let say = format!("place {k}: {what}");
                assert_eq!(covered(p, q, &[&f]), contact, "{say}");
                assert_eq!(covered(q, p, &[&f]), contact, "{say}, from the other end");
                found[usize::from(contact)] += 1;
            }
        }
        // 9 turns (square, and 8 drawn), 3 scales, 3 offsets; 6 faces with a contact each,
        // 5 without.
        assert_eq!(places.len(), 81);
        assert_eq!(found, [5 * 81, 6 * 81]);
    }

    /// The chord's edge in `b` and its ends as check 1 lists them: from its stored half-edge's
    /// origin to that half-edge's end.
    fn chord_as_listed(b: &Brep, s: &ChordSolid) -> (crate::ids::EdgeId, (usize, usize)) {
        let (vindex, _, _) = face_data_of(b);
        let ends = (s.chord.0.min(s.chord.1), s.chord.0.max(s.chord.1));
        b.edges()
            .map(|(e, _)| {
                let he = b.edge(e).expect("edge").he;
                let h = b.half_edge(he).expect("half-edge");
                (e, (vindex[&h.origin], vindex[&b.dest(he)]))
            })
            .find(|&(_, (i, j))| (i.min(j), i.max(j)) == ends)
            .expect("the chord is an edge")
    }

    #[test]
    fn issue_179_a_chord_is_found_whichever_way_its_edge_is_listed() {
        // Check 1 lists each edge once, from its stored half-edge's origin to that
        // half-edge's end. `Brep::build` stores each edge from its lower corner ordinal to
        // its higher, and no code here stores the other half-edge; this test stores it by
        // hand, so the check does not come to rest on that order. Each turned pinch the
        // exact test passes is tried as built and with its chord's edge storing the other
        // half-edge (the same solid, the chord listed the other way); each is found as the
        // chord through its floor, with and without the grid.
        let kinds = [
            Chordal::Pinch4,
            Chordal::Pinch {
                splits: 0,
                hole: false,
            },
            Chordal::Through4,
        ];
        // Passed by the exact test: [chords listed low to high, high to low].
        let mut ways = [0usize; 2];
        for kind in kinds {
            for (k, &place) in issue_179_places(12).iter().enumerate() {
                let s = chordal_placed(kind, place, false);
                let built = Brep::build(&s.polys).unwrap();
                if exact_chord_test(&built, &s).0 {
                    continue;
                }
                let mut other = built.clone();
                let (e, _) = chord_as_listed(&other, &s);
                let twin = other.edges[e].twin.expect("a closed solid");
                other.edges[e].he = twin;
                for b in [built, other] {
                    let (_, (i, j)) = chord_as_listed(&b, &s);
                    ways[usize::from(i > j)] += 1;
                    let what = format!("{kind:?}, place {k}, listed ({i}, {j})");
                    let want = Some(((i.min(j), i.max(j)), s.floor));
                    assert_eq!(edge_through(detail(&b, true)), want, "{what}");
                    assert_eq!(edge_through(detail(&b, false)), want, "{what}");
                }
            }
        }
        // Both ways occur, so neither can be lost unseen.
        assert!(ways[0] > 0 && ways[1] > 0, "{ways:?}");
        assert_eq!(ways[0], ways[1]);
    }

    /// A turned [`Chordal::Pinch4`] that check 1's exact test passes (as at `ae736fe`), and its
    /// place.
    fn issue_179_pinch_the_exact_test_passes() -> (ChordSolid, Brep) {
        issue_179_places(12)
            .into_iter()
            .map(|place| chordal_placed(Chordal::Pinch4, place, false))
            .map(|s| {
                let b = Brep::build(&s.polys).unwrap();
                (s, b)
            })
            .find(|(s, b)| !exact_chord_test(b, s).0)
            .expect("a turn the exact test passes")
    }

    #[test]
    fn issue_179_the_chords_are_tested_in_the_faces_plane_after_the_other_checks() {
        // A solid one of checks 1 to 5 finds is reported as before: the test in the face's
        // plane runs last. The turned pinch the exact test passes, with the folded board
        // (check 5's crossing) beside it in the same solid: still the crossing, as before.
        let (s, b) = issue_179_pinch_the_exact_test_passes();
        let chord = Some(((0, 2), 0));
        assert_eq!(edge_through(detail(&b, true)), chord);
        assert_eq!(self_intersection_as_saved(&b), None, "opens as saved");
        let mut board = folded_board(v(1.25, -0.499999, 0.5));
        board
            .points
            .iter_mut()
            .for_each(|p| *p += v(10.0, 0.0, 0.0));
        let both = Brep::build(&joined(s.polys, board)).unwrap();
        let n = 7;
        for grid in [true, false] {
            assert_eq!(
                detail(&both, grid),
                Some(SelfHit::FacesCross { a: n + 1, b: n + 3 })
            );
        }
        // Read from a file, the crossing and the chord are both let through.
        assert_eq!(self_intersection_as_saved(&both), None);
        // A chord the exact test finds is reported by check 1 first, as before, even in a
        // saved file: square to the axes.
        let square = chordal_placed(Chordal::Pinch4, issue_179_places(0)[0], false);
        let b = Brep::build(&square.polys).unwrap();
        assert!(exact_chord_test(&b, &square).0);
        assert_eq!(edge_through(self_intersection_as_saved(&b)), chord);
    }

    #[test]
    fn issue_179_a_file_holding_a_turned_pinch_opens_as_saved() {
        // A box saved, its solid swapped in the snapshot for the turned pinch (as a file
        // written before this fix could hold it: `ae736fe` took it): the file opens, keeps the
        // pinch, and saves and opens again to the same hash. Made in a session, it is refused.
        let d = crate::Document::replay(&[
            crate::Op::NewSketch {
                origin: [0.0; 3],
                normal: [0.0, 0.0, 1.0],
            },
            crate::Op::AddRectangle {
                sketch: 1,
                x: 0.0,
                y: 0.0,
                w: 1.0,
                h: 1.0,
            },
            crate::Op::Extrude {
                sketch: 1,
                region: 1,
                distance: 0.5,
            },
        ])
        .unwrap();
        let (_, b) = issue_179_pinch_the_exact_test_passes();
        let pinch = crate::object::Object::from_brep(b);
        let refused = pinch.validate().expect_err("made in a session, refused");
        assert!(
            format!("{refused:?}").contains("EdgeThroughFace"),
            "{refused:?}"
        );
        let mut s = d.model().snapshot();
        s.objects[0].brep = Some(crate::snapshot::snap_brep(&pinch));
        s.objects[0].next_face_id = s.objects[0].next_face_id.max(pinch.next_face_id);
        let opened = crate::Document::open(s).expect("the file opens");
        let (_, o) = opened.model().objects()[0];
        assert_eq!(edge_through(self_intersection(o.brep())), Some(((0, 2), 0)));
        o.validate().expect("let through as read from a file");
        let again = crate::Model::from_snapshot(&opened.model().snapshot()).unwrap();
        assert_eq!(again.hash_hex(), opened.model().hash_hex());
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
