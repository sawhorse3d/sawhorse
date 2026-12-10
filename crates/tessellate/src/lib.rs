//! Triangulation and 2D polygon operations for Sawhorse.
//!
//! This crate knows nothing about the B-rep: it works on plain 2D rings (a face's loops
//! projected into the face's plane frame). The kernel depends on it, not the other way
//! round, so booleans, rendering and export all share one triangulator.
//!
//! - [`triangulate`]: `earcut` (georust) with hole rings, followed by an area-deviation
//!   check. When earcut's triangles do not cover the polygon (it can mis-bridge a hole
//!   into an outer ring that has collinear vertices), our own ear clipper
//!   ([`ear_clip`]) runs instead and must pass the same check. A triangulation that
//!   still fails is a typed [`TessellateError`], never a silent repair (ADR-0001). Then the
//!   triangles are made to meet the rings edge for edge, so a closed solid's faces give a
//!   closed mesh (lane 104: a triangle edge earcut ran through corners other triangles use
//!   is split there, `split_edges`; lane 105: where corners are in line
//!   only to rounding, a flat triangle along the line is dropped first,
//!   `drop_flat_and_mend`).
//! - [`overlay`]: thin wrappers over `i_overlay` for coplanar merge / imprint tests.

pub mod overlay;

use glam::DVec2;

/// Largest accepted relative difference between the polygon area and the summed
/// triangle area, measured by `area_deviation` (areas accurate to their own size; lanes 22
/// and 23).
pub const MAX_AREA_DEVIATION: f64 = 1e-9;

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum TessellateError {
    #[error("a ring needs at least 3 points, got {0}")]
    TooFewPoints(usize),
    #[error("ring contains a non-finite coordinate")]
    NonFinite,
    #[error("polygon has (near) zero area")]
    ZeroArea,
    #[error("triangulation area deviates by {deviation:e} (limit {MAX_AREA_DEVIATION:e})")]
    AreaDeviation { deviation: f64 },
    #[error("too many vertices for u32 indices")]
    TooLarge,
}

/// Signed area of a ring (positive = counter-clockwise).
///
/// Summed about the ring's first point (lane 22): the same value, but its rounding scales
/// with the ring's own size, not with how far it lies from the frame's origin. Summed about
/// the origin, a 0.0044 m2 triangle 7 km out lost 1.5e-9 m2 (3e-7 of itself) to products
/// of 5,000 m coordinates.
pub fn signed_area(ring: &[DVec2]) -> f64 {
    let n = ring.len();
    let Some(&o) = ring.first() else {
        return 0.0;
    };
    let mut a = 0.0;
    for i in 1..n.saturating_sub(1) {
        let (p, q) = (ring[i] - o, ring[i + 1] - o);
        a += p.x * q.y - q.x * p.y;
    }
    a * 0.5
}

/// Triangulate a polygon with holes.
///
/// Indices refer to the concatenation `outer ++ holes[0] ++ holes[1] ++ ...`.
/// Output triangles are counter-clockwise in the 2D frame regardless of input winding (a flat
/// one, its corners on one line, runs the way its neighbours do), and since lane 104 they
/// meet the rings edge for edge: every ring edge is an edge of one triangle and every other
/// edge of two, so the faces of a closed solid give a closed mesh (since lane 105 also where
/// corners are in line only to rounding; where the mend cannot make them meet, the triangles
/// are those lane 104's passes leave).
pub fn triangulate(
    outer: &[DVec2],
    holes: &[Vec<DVec2>],
) -> Result<Vec<[u32; 3]>, TessellateError> {
    for ring in std::iter::once(outer).chain(holes.iter().map(Vec::as_slice)) {
        if ring.len() < 3 {
            return Err(TessellateError::TooFewPoints(ring.len()));
        }
        if ring.iter().any(|p| !p.is_finite()) {
            return Err(TessellateError::NonFinite);
        }
    }
    let total: usize = outer.len() + holes.iter().map(Vec::len).sum::<usize>();
    if total > u32::MAX as usize {
        return Err(TessellateError::TooLarge);
    }
    let mut data: Vec<[f64; 2]> = Vec::with_capacity(total);
    let mut hole_indices: Vec<u32> = Vec::with_capacity(holes.len());
    data.extend(outer.iter().map(|p| [p.x, p.y]));
    for h in holes {
        hole_indices.push(data.len() as u32);
        data.extend(h.iter().map(|p| [p.x, p.y]));
    }
    // "Near zero" against the polygon's own size (lane 22): scaled by the largest coordinate
    // instead, a 17 micrometre quadrilateral 5 km out (3e-10 m2, a fair region) read as zero
    // area and the view could not be built. The area itself is the polygon's net area to its
    // own size ([`polygon_area2`], fix pass of lane 23), not the outer ring's area less the
    // holes', each rounded to the size of the ring: a band 70 micrometres wide round a 9 km
    // circle is 4 m2 between two rings of 2.5e8 m2.
    let (lo, hi) = outer.iter().fold(
        (DVec2::splat(f64::INFINITY), DVec2::splat(f64::NEG_INFINITY)),
        |(lo, hi), p| (lo.min(*p), hi.max(*p)),
    );
    let scale = (hi - lo).max_element().max(1e-300);
    // The net area and each ring's turn are worked out once (lane 116) and read by the
    // zero-area test, both area checks and the count in `meets_rings`, which each worked them
    // out again before: the same values, so the same answers.
    let mut ccw: Vec<bool> = Vec::with_capacity(holes.len() + 1);
    let polygon = polygon_area2_turns(&data, &hole_indices, &mut ccw);
    if polygon * 0.5 <= scale * scale * 1e-15 {
        return Err(TessellateError::ZeroArea);
    }

    let mut out: Vec<u32> = Vec::new();
    earcut::Earcut::new().earcut(data.iter().copied(), &hole_indices, &mut out);
    let bad = |out: &[u32]| -> Option<f64> {
        let deviation = area_deviation_of(polygon, &data, out);
        (deviation.is_nan() || deviation > MAX_AREA_DEVIATION || out.is_empty())
            .then_some(deviation)
    };
    if let Some(deviation) = bad(&out) {
        // Fallback: bridge the holes and clip ears ourselves. Only polygons earcut gets
        // wrong reach it, so every face earcut handles keeps its exact triangles (and the
        // golden hashes built on them).
        let pts: Vec<DVec2> = data.iter().map(|&p| DVec2::from(p)).collect();
        out = ear_clip(&pts, outer.len(), &hole_indices)
            .map(|t| t.into_iter().flatten().collect())
            .unwrap_or_default();
        if bad(&out).is_some() {
            return Err(TessellateError::AreaDeviation { deviation });
        }
    }
    // One winding for all the triangles (lane 104): earcut gives every triangle the winding
    // of the ring it cut it from, and the fallback cuts counter-clockwise ones, so the sign of
    // their summed areas says which way all of them run. Turned one by one by the sign of its
    // own cross product, a flat triangle (corners on one line, which earcut gives where a
    // hole's corner lies on the line through two others) came out the other way round from
    // its neighbours whenever rounding gave it the wrong sign: its three edges then ran the
    // same way as theirs, and the mesh was not closed.
    let cross = |t: &[u32; 3]| {
        let (a, b, c) = (
            data[t[0] as usize],
            data[t[1] as usize],
            data[t[2] as usize],
        );
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    };
    let chunks = out.as_chunks::<3>().0;
    let turn = chunks.iter().map(cross).sum::<f64>() < 0.0;
    let mut tris: Vec<[u32; 3]> = chunks
        .iter()
        .map(|t| if turn { [t[0], t[2], t[1]] } else { *t })
        .collect();
    cover_all_vertices(&data, &mut tris);
    split_edges(&data, &hole_indices, &ccw, &mut tris);
    Ok(tris)
}

/// Make the triangles meet the rings edge for edge (lane 104, #166). In a mesh built from a
/// face's triangles every ring edge has to be an edge of one triangle (the edge the next face
/// shares) and every other triangle edge an edge of two, so that a closed solid gives a
/// closed mesh.
///
/// earcut can break that while covering the polygon exactly. Two holes with their bottom
/// edges on one line (the issue's two 8 x 4 in holes, both 14 in from the bottom of the
/// board): it bridges the right hole to the left one along that line, drops the bridge's two
/// ends from its ring as points in line with their neighbours, and returns a triangle whose
/// edge runs from the right hole's far bottom corner to the left hole's, straight through the
/// two corners between them. Triangles in the gap between the holes use those two corners,
/// so the area is right and every point is used: neither the area check nor
/// [`cover_all_vertices`] sees anything wrong. But the mesh has a T-junction there, and the
/// boolean engine refused the board as "not a closed manifold".
///
/// The test is by counting ([`edge_counts`]), so a triangulation that already meets its
/// rings is returned exactly as it was. Where it does not, each triangle edge left over is
/// split at the points left over that lie on it (to rounding, strictly between its ends) and
/// its triangle cut into a fan from its third corner, provided every piece is strictly
/// counter-clockwise. Where that is not enough, [`drop_flat_and_mend`] (lane 105) tries again
/// from what it left, and its result is kept only if it meets the rings; otherwise the
/// triangles are left as the passes left them.
///
/// `ccw` holds each ring's turn, whether [`ring_area2`] of it is at least zero; [`triangulate`]
/// has it from [`polygon_area2_turns`] (lane 116).
fn split_edges(data: &[[f64; 2]], hole_indices: &[u32], ccw: &[bool], tris: &mut Vec<[u32; 3]>) {
    if meets_rings(data, hole_indices, ccw, tris) {
        return;
    }
    let canon = canonical_points(data);
    let rings = ring_edges(data, hole_indices, &canon);
    if fan_passes(data, &canon, &rings, tris).is_empty() {
        return;
    }
    if let Some(mended) = drop_flat_and_mend(data, hole_indices, &canon, &rings, tris) {
        *tris = mended;
    }
}

/// [`split_edges`], working out each ring's turn itself; for the tests.
#[cfg(test)]
fn split_edges_through_vertices(data: &[[f64; 2]], hole_indices: &[u32], tris: &mut Vec<[u32; 3]>) {
    split_edges(data, hole_indices, &ring_turns(data, hole_indices), tris);
}

/// Lane 104's mend: [`fan_pass`] until nothing is left over by the net count or a pass cuts
/// nothing. Returns where the triangles then still do not meet the rings, counted exactly
/// (lane 105; [`edge_counts`] gives both counts from one sort, so a face this mends is
/// counted no more often than before).
fn fan_passes(
    data: &[[f64; 2]],
    canon: &[u32],
    rings: &[(u32, u32)],
    tris: &mut Vec<[u32; 3]>,
) -> Vec<(u32, u32)> {
    let pt = |i: u32| DVec2::from(data[i as usize]);
    // Each pass splits edges into shorter ones at points strictly inside them, so the passes
    // end; the bound only guards against a case this reasoning missed.
    for _ in 0..=data.len() {
        let (left, unmet) = edge_counts(canon, rings, tris);
        if left.is_empty() || !fan_pass(&pt, canon, &left, tris, false) {
            return unmet;
        }
    }
    edge_counts(canon, rings, tris).1
}

/// One pass of the mend: every triangle edge the triangles have once more than the rings call
/// for (`left`, the net count of [`edge_counts`]) is split at the points left over that lie
/// on it, and its triangle cut into a fan ([`fan_through`]), one edge per triangle; whether
/// anything was cut.
/// The triangles are taken as they stood when counted: pieces added wait for the next pass.
/// With `no_flat` (lane 105) a fan with a piece that is itself flat to rounding ([`is_flat`])
/// is not cut either, so such a pass makes no triangle that [`drop_flat_and_mend`] would drop.
fn fan_pass(
    pt: &impl Fn(u32) -> DVec2,
    canon: &[u32],
    left: &[((u32, u32), i64)],
    tris: &mut Vec<[u32; 3]>,
    no_flat: bool,
) -> bool {
    let over = |p: u32, q: u32| is_over(left, p, q);
    let mut loose: Vec<u32> = left.iter().flat_map(|&((p, q), _)| [p, q]).collect();
    loose.sort_unstable();
    loose.dedup();
    let mut split = false;
    for ti in 0..tris.len() {
        let t = tris[ti];
        let c = t.map(|i| canon[i as usize]);
        for j in 0..3 {
            if !over(c[j], c[(j + 1) % 3]) {
                continue;
            }
            let (ia, ib, ic) = (t[j], t[(j + 1) % 3], t[(j + 2) % 3]);
            if let Some(pieces) = fan_through(pt, [ia, ib, ic], &c, &loose) {
                if no_flat && pieces.iter().any(|&s| is_flat(pt, s)) {
                    continue;
                }
                tris[ti] = pieces[0];
                tris.extend_from_slice(&pieces[1..]);
                split = true;
                break;
            }
        }
    }
    split
}

/// Whether the triangles have the edge `p -> q` (canonical points) once more than the rings
/// call for, by `left` (the net count of [`edge_counts`]).
fn is_over(left: &[((u32, u32), i64)], p: u32, q: u32) -> bool {
    let (e, s) = if p < q { ((p, q), 1) } else { ((q, p), -1) };
    left.binary_search_by(|x| x.0.cmp(&e))
        .is_ok_and(|k| left[k].1 * s > 0)
}

/// Whether triangle `t` is flat to rounding: two corners at one place, or a corner on the
/// edge between the other two by [`on_edge`] (the same rule that says where an edge is
/// split, so a flat triangle's middle corner is one the edge across from it is split at).
fn is_flat(pt: &impl Fn(u32) -> DVec2, t: [u32; 3]) -> bool {
    let p = t.map(pt);
    (0..3).any(|j| p[j] == p[(j + 1) % 3] || on_edge(p[j], p[(j + 1) % 3], p[(j + 2) % 3]))
}

/// The mend's second stage (lane 105, #168), for a face lane 104's passes leave open.
///
/// Where three or more corners lie on one line only to rounding (a board turned by an angle
/// that is not a quarter turn, its holes in line), earcut can give a flat triangle along that
/// line: its three corners on the line, its area zero to rounding. Such a triangle carries
/// one long edge one way and the two short ones back, so it can stand in for a split the
/// triangles on either side do not have; but where its edges do not match theirs, splitting
/// it gives a piece that is flat or a hair clockwise (`orient` 0 or below), which lane 104's
/// mend rightly refuses, and the face stays open. Its edges can also cancel by count alone:
/// the same flat triangle twice, once each way round, which the net count of
/// [`edge_counts`] cannot see and its exact count does.
///
/// A flat triangle covers nothing, so it can go: every flat triangle that carries an edge
/// left over (by the net count, or, when that is empty, by the exact one) is dropped, and the
/// edges of the triangles round it, which are not flat, are split at the points on them by
/// the passes of [`fan_pass`] (never into a flat piece), until the triangles meet the rings
/// or nothing more can be done. The result is kept only if it meets the rings exactly, passes
/// the area check and uses every corner; otherwise `None`, and the face keeps the triangles
/// it had. Nothing here makes a triangle that is not strictly counter-clockwise.
fn drop_flat_and_mend(
    data: &[[f64; 2]],
    hole_indices: &[u32],
    canon: &[u32],
    rings: &[(u32, u32)],
    tris: &[[u32; 3]],
) -> Option<Vec<[u32; 3]>> {
    let pt = |i: u32| DVec2::from(data[i as usize]);
    let mut work = tris.to_vec();
    // Each pass drops one or more of the triangles it was given (pieces are never flat, so
    // never dropped) or splits edges at points strictly inside them; past this bound it
    // gives up (the triangles stay as they were) rather than run on.
    for _ in 0..=4 * (data.len() + tris.len()) {
        let (left, unmet) = edge_counts(canon, rings, &work);
        if unmet.is_empty() {
            break;
        }
        if !left.is_empty() && fan_pass(&pt, canon, &left, &mut work, true) {
            continue;
        }
        // A flat triangle carrying an edge left over by the net count, or, where that count
        // finds nothing, by the exact one.
        let carries = |c: [u32; 3]| {
            (0..3).any(|j| {
                let (p, q) = (c[j], c[(j + 1) % 3]);
                if left.is_empty() {
                    unmet.binary_search(&(p.min(q), p.max(q))).is_ok()
                } else {
                    is_over(&left, p, q)
                }
            })
        };
        let before = work.len();
        work.retain(|&t| !(carries(t.map(|i| canon[i as usize])) && is_flat(&pt, t)));
        if work.len() == before {
            return None;
        }
    }
    if !edge_counts(canon, rings, &work).1.is_empty() {
        return None;
    }
    let flat: Vec<u32> = work.iter().flatten().copied().collect();
    if area_deviation(data, hole_indices, &flat) > MAX_AREA_DEVIATION {
        return None;
    }
    let mut used = vec![false; data.len()];
    for &i in &flat {
        used[canon[i as usize] as usize] = true;
    }
    canon.iter().all(|&c| used[c as usize]).then_some(work)
}

/// Two canonical points, the lower first: an edge whichever way it runs.
type Pair = (u32, u32);

/// Both counts of how the triangles meet the rings, from one sort of their edges by pair of
/// canonical points `(p, q)`, `p < q` (lane 105): lane 104's net count, and the
/// pairs (sorted) where they do not meet counted exactly ([`counts_meet`]): where the pair
/// has ring edges, the triangle edges each way are not as many as the ring edges that way
/// (one ring edge: one triangle edge its way and none the other); where it has none, the
/// triangle edges are not one each way. The second is empty exactly when the triangles meet
/// the rings so counted; the first is empty then too, but not only then: a flat triangle
/// given twice, once each way round, cancels in it.
fn edge_counts(
    canon: &[u32],
    rings: &[(u32, u32)],
    tris: &[[u32; 3]],
) -> (Vec<(Pair, i64)>, Vec<Pair>) {
    // (pair, what): a triangle edge p -> q (0) or q -> p (1), a ring edge p -> q (2) or q -> p
    // (3), with the polygon on its left.
    let mut edges: Vec<((u32, u32), u8)> = Vec::with_capacity(3 * tris.len() + rings.len());
    let mut add = |p: u32, q: u32, ring: u8| {
        if p != q {
            edges.push(if p < q {
                ((p, q), 2 * ring)
            } else {
                ((q, p), 2 * ring + 1)
            });
        }
    };
    for t in tris {
        let c = t.map(|i| canon[i as usize]);
        for j in 0..3 {
            add(c[j], c[(j + 1) % 3], 0);
        }
    }
    for &(p, q) in rings {
        add(p, q, 1);
    }
    edges.sort_unstable_by_key(|e| e.0);
    let (mut net, mut unmet) = (Vec::new(), Vec::new());
    for group in edges.chunk_by(|x, y| x.0 == y.0) {
        let n = what_counts(group.iter().map(|e| e.1));
        let k = i64::from(n[0]) - i64::from(n[1]) - i64::from(n[2]) + i64::from(n[3]);
        if k != 0 {
            net.push((group[0].0, k));
        }
        if !counts_meet(n) {
            unmet.push(group[0].0);
        }
    }
    (net, unmet)
}

/// Where the triangles do not meet the rings, counted exactly ([`edge_counts`]); for the
/// tests.
#[cfg(test)]
fn ring_edges_unmet(canon: &[u32], rings: &[(u32, u32)], tris: &[[u32; 3]]) -> Vec<(u32, u32)> {
    edge_counts(canon, rings, tris).1
}

/// How many of one pair's edges are of each kind (as in [`edge_counts`]).
fn what_counts(what: impl Iterator<Item = u8>) -> [u32; 4] {
    let mut n = [0u32; 4];
    for w in what {
        n[w as usize] += 1;
    }
    n
}

/// Whether one pair's edges meet, given how many are of each kind ([`what_counts`]): where
/// the pair has ring edges, as many triangle edges each way as ring edges that way (so one
/// ring edge takes one triangle edge its way and none the other, and two rings given on the
/// same edge the same way take two); where it has none, one triangle edge each way.
fn counts_meet(n: [u32; 4]) -> bool {
    if n[2] + n[3] > 0 {
        n[0] == n[2] && n[1] == n[3]
    } else {
        n[0] == 1 && n[1] == 1
    }
}

/// [`meets_rings`], working out each ring's turn itself; for the tests.
#[cfg(test)]
fn meets_rings_as_given(data: &[[f64; 2]], hole_indices: &[u32], tris: &[[u32; 3]]) -> bool {
    meets_rings(data, hole_indices, &ring_turns(data, hole_indices), tris)
}

/// Each ring's turn, as [`triangulate`] has it from [`polygon_area2_turns`]: whether
/// [`ring_area2`] of the ring is at least zero (counter-clockwise), for every ring of `data`
/// as `hole_indices` divides it; for the tests.
#[cfg(test)]
fn ring_turns(data: &[[f64; 2]], hole_indices: &[u32]) -> Vec<bool> {
    ring_bounds(data, hole_indices)
        .map(|(start, end)| ring_area2(&data[start..end]) >= 0.0)
        .collect()
}

/// Each ring of `data` as `hole_indices` divides it: its first index and one past its last.
fn ring_bounds(data: &[[f64; 2]], hole_indices: &[u32]) -> impl Iterator<Item = (usize, usize)> {
    let ends = hole_indices
        .iter()
        .map(|&h| h as usize)
        .chain(std::iter::once(data.len()));
    std::iter::once(0)
        .chain(hole_indices.iter().map(|&h| h as usize))
        .zip(ends)
}

/// The exact count of [`edge_counts`] on the indices as given, in one list (an array on the
/// stack when there are at most 16 edges, lane 116) and no other allocation: the check every
/// face goes through, so it is kept as cheap as lane 104's. `true` returns the face as it is,
/// as lane 104's count did whenever this is `true`; `false` sends it to the full count by
/// place, which returns a face that meets its rings there unchanged too. Exact since lane 105:
/// lane 104 counted each pair's edges one way less the other, which a flat triangle given
/// both ways round passes. `ccw` holds each ring's turn, whether [`ring_area2`] of it is at
/// least zero, as [`triangulate`] has it from [`polygon_area2_turns`] (lane 116); before, this
/// worked it out again.
fn meets_rings(data: &[[f64; 2]], hole_indices: &[u32], ccw: &[bool], tris: &[[u32; 3]]) -> bool {
    // A face with few edges (a four-cornered one has ten) counts them in an array on the
    // stack instead of a list made for it (lane 116); the same edges in the same order.
    const ON_STACK: usize = 16;
    let most = 3 * tris.len() + data.len();
    if most <= ON_STACK {
        let mut edges = [(0u64, 0u8); ON_STACK];
        let mut n = 0;
        ring_and_triangle_edges(data, hole_indices, ccw, tris, |e| {
            edges[n] = e;
            n += 1;
        });
        edges_meet(&mut edges[..n])
    } else {
        let mut edges: Vec<(u64, u8)> = Vec::with_capacity(most);
        ring_and_triangle_edges(data, hole_indices, ccw, tris, |e| edges.push(e));
        edges_meet(&mut edges)
    }
}

/// The edges [`meets_rings`] counts, given to `push` in order: each triangle's three, then
/// each ring's, the polygon on their left; each as a pair packed low index first, with what
/// it is, as in `edge_counts`. At most `3 * tris.len() + data.len()` of them.
fn ring_and_triangle_edges(
    data: &[[f64; 2]],
    hole_indices: &[u32],
    ccw: &[bool],
    tris: &[[u32; 3]],
    mut push: impl FnMut((u64, u8)),
) {
    let mut add = |p: u32, q: u32, ring: u8| {
        if p != q {
            let (lo, hi, back) = if p < q { (p, q, 0) } else { (q, p, 1) };
            push((u64::from(lo) << 32 | u64::from(hi), 2 * ring + back));
        }
    };
    for t in tris {
        add(t[0], t[1], 0);
        add(t[1], t[2], 0);
        add(t[2], t[0], 0);
    }
    let mut start = 0usize;
    for (k, end) in hole_indices
        .iter()
        .map(|&h| h as usize)
        .chain(std::iter::once(data.len()))
        .enumerate()
    {
        let n = end - start;
        if n >= 2 {
            // The polygon on the left: the outer ring counter-clockwise, the holes clockwise.
            let forward = (k == 0) == ccw[k];
            for i in 0..n {
                let (p, q) = ((start + i) as u32, (start + (i + 1) % n) as u32);
                if forward {
                    add(p, q, 1);
                } else {
                    add(q, p, 1);
                }
            }
        }
        start = end;
    }
}

/// Whether the edges of [`ring_and_triangle_edges`] meet, pair by pair ([`meets_rings`]).
fn edges_meet(edges: &mut [(u64, u8)]) -> bool {
    edges.sort_unstable_by_key(|e| e.0);
    // One walk, as cheap as lane 104's sum, since every face comes here: a pair's four counts
    // packed 16 bits each (a pair with more than four edges is a "no" here, so no count
    // reaches 16 bits; the full count by place then decides), then `counts_meet` as one
    // comparison: with ring edges, the triangle edges' counts (the low half) equal the ring
    // edges' (the high half); without, one triangle edge each way.
    let mut i = 0;
    while i < edges.len() {
        let (key, start) = (edges[i].0, i);
        let mut packed = 0u64;
        while i < edges.len() && edges[i].0 == key {
            packed += 1u64 << (16 * u32::from(edges[i].1 & 3));
            i += 1;
        }
        let meets = if packed >> 32 != 0 {
            (packed & 0xffff_ffff) == packed >> 32
        } else {
            packed == 1 | (1 << 16)
        };
        if i - start > 4 || !meets {
            return false;
        }
    }
    true
}

/// The triangle `[a, b, c]` cut into a fan from `c` at every point of `loose` (other than
/// its own corners `own`) lying on its edge `a b`, to rounding and strictly between `a` and
/// `b`, in order along it; `None` when no point lies there or a piece would not be strictly
/// counter-clockwise.
fn fan_through(
    pt: &impl Fn(u32) -> DVec2,
    [ia, ib, ic]: [u32; 3],
    own: &[u32; 3],
    loose: &[u32],
) -> Option<Vec<[u32; 3]>> {
    let (a, b) = (pt(ia), pt(ib));
    let ab = b - a;
    let len2 = ab.length_squared();
    if len2 == 0.0 {
        return None;
    }
    let mut on: Vec<(f64, u32)> = loose
        .iter()
        .copied()
        .filter(|v| !own.contains(v) && on_edge(a, b, pt(*v)))
        .map(|v| ((pt(v) - a).dot(ab) / len2, v))
        .collect();
    if on.is_empty() {
        return None;
    }
    on.sort_by(|x, y| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1)));
    let chain: Vec<u32> = std::iter::once(ia)
        .chain(on.iter().map(|&(_, v)| v))
        .chain(std::iter::once(ib))
        .collect();
    let pieces: Vec<[u32; 3]> = chain.windows(2).map(|w| [w[0], w[1], ic]).collect();
    pieces
        .iter()
        .all(|s| orient(pt(s[0]), pt(s[1]), pt(s[2])) > 0.0)
        .then_some(pieces)
}

/// Whether `p` lies on the edge `a b` to rounding and strictly between its ends: within a
/// billionth of the edge's length of its line, or a few units in the last place of the
/// largest coordinate involved, whichever is more.
fn on_edge(a: DVec2, b: DVec2, p: DVec2) -> bool {
    let ab = b - a;
    let len2 = ab.length_squared();
    if len2 == 0.0 {
        return false;
    }
    let s = (p - a).dot(ab) / len2;
    if s <= 0.0 || s >= 1.0 {
        return false;
    }
    let len = len2.sqrt();
    let mag = a.abs().max(b.abs()).max(p.abs()).max_element();
    orient(a, b, p).abs() / len <= ON_EDGE * len + 64.0 * f64::EPSILON * mag
}

/// How far from a triangle edge, as a fraction of its length, a point may lie and still be
/// taken as on it ([`on_edge`]).
const ON_EDGE: f64 = 1e-9;

/// Each point's index replaced by the first index of a point at exactly the same place (two
/// holes, or a hole and the outer ring, touching there).
fn canonical_points(data: &[[f64; 2]]) -> Vec<u32> {
    // + 0.0 makes -0.0 the same key as 0.0, as `==` has it.
    let key = |q: [f64; 2]| ((q[0] + 0.0).to_bits(), (q[1] + 0.0).to_bits());
    let mut order: Vec<u32> = (0..data.len() as u32).collect();
    order.sort_by_key(|&i| (key(data[i as usize]), i));
    let mut canon = vec![0u32; data.len()];
    let mut first = 0u32;
    for (k, &i) in order.iter().enumerate() {
        if k == 0 || key(data[order[k - 1] as usize]) != key(data[i as usize]) {
            first = i;
        }
        canon[i as usize] = first;
    }
    canon
}

/// Every ring edge between canonical points, with the polygon on its left: the outer ring
/// counter-clockwise, the holes clockwise, whichever way they were given.
fn ring_edges(data: &[[f64; 2]], hole_indices: &[u32], canon: &[u32]) -> Vec<(u32, u32)> {
    let bounds: Vec<usize> = std::iter::once(0)
        .chain(hole_indices.iter().map(|&h| h as usize))
        .chain(std::iter::once(data.len()))
        .collect();
    let mut edges = Vec::with_capacity(data.len());
    for (k, w) in bounds.windows(2).enumerate() {
        let n = w[1] - w[0];
        if n < 2 {
            continue;
        }
        let ccw = ring_area2(&data[w[0]..w[1]]) >= 0.0;
        let forward = if k == 0 { ccw } else { !ccw };
        for i in 0..n {
            let (p, q) = (canon[w[0] + i], canon[w[0] + (i + 1) % n]);
            edges.push(if forward { (p, q) } else { (q, p) });
        }
    }
    edges
}

/// Where counter-clockwise triangles fail to meet their rings: for each pair of canonical
/// points `(p, q)`, `p < q`, the triangle edges `p -> q` less those `q -> p`, less the same
/// count for the ring edges, when that is not zero; sorted by pair. Empty when every ring
/// edge is matched by one triangle edge its own way and every other triangle edge by one
/// the other way, and also when edges are matched by more in equal numbers both ways, which
/// lane 104 took no triangulation to have; earcut's flat triangles can (lane 105), so
/// whether the triangles meet the rings is settled by the exact count. Lane 104's count, kept
/// for the tests; the code takes both counts from [`edge_counts`].
#[cfg(test)]
fn ring_mismatch(canon: &[u32], rings: &[(u32, u32)], tris: &[[u32; 3]]) -> Vec<((u32, u32), i64)> {
    edge_counts(canon, rings, tris).0
}

/// Twice the signed area of triangle abc, accurate to its own size wherever the points are,
/// however thin the triangle ([`ring_area2`] of the three).
fn area2(a: [f64; 2], b: [f64; 2], c: [f64; 2]) -> f64 {
    ring_area2(&[a, b, c])
}

/// Twice a ring's signed area, accurate to its own size however long and thin the ring is
/// (lane 23). The shoelace sum's products are split exactly into a value and its rounding
/// error (`two_product`, by a fused multiply-add) and all of them summed with Neumaier's
/// compensated sum, whose error is a rounding of the result plus a term in the square of
/// the machine epsilon times the terms. Lane 22 measured both sides of the check with the
/// robust orientation predicate, on the belief that its value is accurate to the triangle's
/// own size; only its sign is (its value may be off by a rounding of the products it is made
/// of). A sliver 1.5e-5 m wide bent round a corner of a 9 km nonagon (the region between it
/// and a copy turned 1e-7 degrees) is 0.14 m2: as a fan from its first point, triangles of
/// 5e6 m2 either way whose roundings were 1e-8 of it, and earcut's correct triangles, 0.06
/// m2 each, came back 1.2e-8 off. Correct triangles failed the check and the view could not
/// be built.
fn ring_area2(ring: &[[f64; 2]]) -> f64 {
    let mut sum = Neumaier::default();
    add_shoelace(&mut sum, ring, 1.0);
    sum.value()
}

/// Add a ring's shoelace terms, times `sign` (1 or -1, so exactly), to `sum`: each product
/// split exactly into its rounded value and that rounding's error.
fn add_shoelace(sum: &mut Neumaier, ring: &[[f64; 2]], sign: f64) {
    let n = ring.len();
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        let (p, e) = two_product(a[0], b[1]);
        let (q, f) = two_product(a[1], b[0]);
        sum.add(sign * p);
        sum.add(sign * e);
        sum.add(-sign * q);
        sum.add(-sign * f);
    }
}

/// Twice the net area of a polygon with holes (`data` is `outer ++ holes...`, each hole from
/// its index in `hole_indices`): the outer ring counted positive and every hole negative,
/// whatever their winding, all in ONE compensated sum, so the result is accurate to the
/// polygon's own area (fix pass of lane 23). Summed ring by ring, each ring's area is
/// accurate only to the ring's own size: a band 6.8e-5 m wide between a 9 km 15-gon and its
/// offset is 3.9 m2 between two rings of 2.4e8 m2 each, and their difference came out 2.3e-8
/// m2 off, 5.9e-9 of the band. earcut's 30 triangles were right (their areas sum to the
/// band's exactly, in rational arithmetic) and the area check refused them.
fn polygon_area2(data: &[[f64; 2]], hole_indices: &[u32]) -> f64 {
    polygon_area2_turns(data, hole_indices, &mut Vec::new())
}

/// [`polygon_area2`], and each ring's turn pushed to `ccw`: whether its own sum
/// ([`ring_area2`]) is at least zero, for every ring (lane 116).
///
/// Each ring's orientation is its own sum ([`ring_area2`]) and its terms then go into the net
/// sum with the sign it gives. The first ring summed (the outer ring, unless it has fewer
/// than 3 points) starts the net sum from nothing, so the net sum after it is the ring's own
/// sum, or that sum with every term negated: rounding to nearest is symmetric, and Neumaier's
/// sum of the negated terms is its sum of the terms negated, step by step (the same values,
/// at most a zero's sign apart, which no later step and no caller tells apart: `==`, `<=` and
/// `abs`). So that ring's terms are worked out and summed once, not twice; the holes' still
/// twice. Every result is the value the two passes gave.
fn polygon_area2_turns(data: &[[f64; 2]], hole_indices: &[u32], ccw: &mut Vec<bool>) -> f64 {
    let mut sum: Option<Neumaier> = None;
    for (k, (start, end)) in ring_bounds(data, hole_indices).enumerate() {
        let ring = &data[start..end];
        // The ring's own orientation (its sign is right: the value is accurate to its size).
        let mut own = Neumaier::default();
        add_shoelace(&mut own, ring, 1.0);
        ccw.push(own.value() >= 0.0);
        if ring.len() < 3 {
            continue;
        }
        let positive = if k == 0 {
            own.value() >= 0.0
        } else {
            own.value() < 0.0
        };
        match sum.as_mut() {
            Some(sum) => add_shoelace(sum, ring, if positive { 1.0 } else { -1.0 }),
            None => sum = Some(if positive { own } else { own.negated() }),
        }
    }
    sum.unwrap_or_default().value()
}

/// `a * b` as `p + e` exactly (`p` the rounded product, `e` its error), for finite products.
///
/// `e` is the fused multiply-add `a * b - p`, rounded once ([`two_product_fused`]). A
/// WebAssembly build has no fused multiply-add instruction, and its software one cost about
/// 8 ns a call in Node, against well under 1 ns for a product, so there the same value is
/// worked out by [`two_product_halves`] (lane 116); natively the instruction is faster.
fn two_product(a: f64, b: f64) -> (f64, f64) {
    #[cfg(test)]
    probe::PRODUCTS.set(probe::PRODUCTS.get() + 1);
    if cfg!(target_family = "wasm") || probe::halves() {
        two_product_halves(a, b)
    } else {
        two_product_fused(a, b)
    }
}

/// [`two_product`] by a fused multiply-add.
fn two_product_fused(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    (p, a.mul_add(b, -p))
}

/// [`two_product_fused`]'s value, bit for bit, without a fused multiply-add where that gives
/// the same value (lane 116). Where both factors lie between 1e-140 and 1e140 in size, the
/// error is exactly representable and Dekker's product (Veltkamp's split of each factor into
/// two halves of at most 26 significant bits, whose four partial products are then exact)
/// works it out exactly: nothing overflows, and every partial product has its lowest bit at
/// or above 2^-1036, so none loses a bit to the subnormal range. The fused multiply-add gives
/// that exact value too. Where a factor is zero and the other finite, `a * b` is exactly zero
/// and so is the error: the fused multiply-add gives +0 (a zero and its negation sum to +0),
/// and so does this. Anywhere else (a factor below 1e-140 or above 1e140 in size, infinite or
/// NaN) it is the fused multiply-add.
fn two_product_halves(a: f64, b: f64) -> (f64, f64) {
    const LO: f64 = 1e-140;
    const HI: f64 = 1e140;
    let p = a * b;
    let (x, y) = (a.abs(), b.abs());
    if (LO..=HI).contains(&x) && (LO..=HI).contains(&y) {
        let (ah, al) = veltkamp(a);
        let (bh, bl) = veltkamp(b);
        (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
    } else if (x == 0.0 && y <= f64::MAX) || (y == 0.0 && x <= f64::MAX) {
        (p, 0.0)
    } else {
        two_product_fused(a, b)
    }
}

/// Veltkamp's split of `a` (at most 1e140 in size) into `hi + lo` exactly, each of at most 26
/// significant bits, for [`two_product_halves`].
fn veltkamp(a: f64) -> (f64, f64) {
    // 2^27 + 1.
    let c = 134_217_729.0 * a;
    let hi = c - (c - a);
    (hi, a - hi)
}

/// Neumaier's compensated sum (Kahan-Babuska): the running sum and the low-order parts it
/// lost, added back at the end.
#[derive(Debug, Default, Clone, Copy)]
struct Neumaier {
    sum: f64,
    lost: f64,
}

impl Neumaier {
    fn add(&mut self, x: f64) {
        let t = self.sum + x;
        self.lost += if self.sum.abs() >= x.abs() {
            (self.sum - t) + x
        } else {
            (x - t) + self.sum
        };
        self.sum = t;
    }

    fn value(&self) -> f64 {
        self.sum + self.lost
    }

    /// The sum of the same terms negated ([`polygon_area2_turns`]).
    fn negated(self) -> Self {
        Self {
            sum: -self.sum,
            lost: -self.lost,
        }
    }
}

/// `earcut::deviation`'s measure, |polygon area - triangles' area| / polygon area, with
/// every area worked out to its own size (lane 22; lane 23: exactly split products and a
/// compensated sum, [`ring_area2`]). earcut's own sums products of
/// absolute coordinates: a sliver 10 km long, or a region 5 km from its sketch's origin,
/// lost more to rounding than the 1e-9 the check allows, and correct triangles failed it.
/// Here each term is accurate to its own size, so the check stays as strict and measures
/// the triangulation, not the arithmetic.
fn area_deviation(data: &[[f64; 2]], hole_indices: &[u32], tris: &[u32]) -> f64 {
    area_deviation_of(polygon_area2(data, hole_indices), data, tris)
}

/// [`area_deviation`] given the polygon's net area ([`polygon_area2`]), which [`triangulate`]
/// works out once for both its checks (lane 116).
fn area_deviation_of(polygon: f64, data: &[[f64; 2]], tris: &[u32]) -> f64 {
    let mut triangles = Neumaier::default();
    for t in tris.as_chunks::<3>().0 {
        triangles.add(
            area2(
                data[t[0] as usize],
                data[t[1] as usize],
                data[t[2] as usize],
            )
            .abs(),
        );
    }
    let triangles = triangles.value();
    if polygon == 0.0 && triangles == 0.0 {
        return 0.0;
    }
    (polygon - triangles).abs() / polygon.abs()
}

/// earcut drops points that are exactly collinear with their neighbours. A B-rep face keeps
/// such points (an edge split where a neighbouring face attaches), and the neighbour's
/// triangles use them, so dropping them would leave T-junctions: a mesh that is not
/// manifold (booleans refuse it) and an STL that is not watertight. Re-insert every unused
/// point by splitting the triangle whose edge it lies on.
///
/// A point that is a second copy of a point the triangles do use (two holes, or a hole and
/// the outer ring, touching there; earcut drops the copy) is already covered: the mesh has
/// a vertex at that place. Splitting a triangle "on" it took the nearest edge that projects
/// inside, which is not an edge it lies on, and made a clockwise triangle over the others
/// (fix pass of lane 23).
fn cover_all_vertices(data: &[[f64; 2]], tris: &mut Vec<[u32; 3]>) {
    let mut used = vec![false; data.len()];
    for t in tris.iter() {
        for &i in t {
            used[i as usize] = true;
        }
    }
    // Nearly every face uses every point: then there is nothing to put back, and no set of
    // places to make for it (lane 116).
    if !used.contains(&false) {
        return;
    }
    #[cfg(test)]
    probe::PLACE_SETS.set(probe::PLACE_SETS.get() + 1);
    // + 0.0 makes -0.0 the same key as 0.0, as `==` has it.
    let key = |q: [f64; 2]| ((q[0] + 0.0).to_bits(), (q[1] + 0.0).to_bits());
    let at_used: std::collections::HashSet<(u64, u64)> = used
        .iter()
        .enumerate()
        .filter(|(_, u)| **u)
        .map(|(i, _)| key(data[i]))
        .collect();
    for (v, _) in used.iter().enumerate().filter(|(_, u)| !**u) {
        if at_used.contains(&key(data[v])) {
            continue;
        }
        let p = DVec2::from(data[v]);
        // The triangle edge (a, b) that `p` sits on: smallest distance, projecting inside.
        let mut best: Option<(f64, usize, usize)> = None;
        for (ti, t) in tris.iter().enumerate() {
            for k in 0..3 {
                let (a, b) = (
                    DVec2::from(data[t[k] as usize]),
                    DVec2::from(data[t[(k + 1) % 3] as usize]),
                );
                let ab = b - a;
                let len2 = ab.length_squared();
                if len2 == 0.0 {
                    continue;
                }
                let s = (p - a).dot(ab) / len2;
                if s <= 0.0 || s >= 1.0 {
                    continue;
                }
                let d = (a + ab * s).distance(p);
                if best.is_none_or(|(bd, _, _)| d < bd) {
                    best = Some((d, ti, k));
                }
            }
        }
        if let Some((_, ti, k)) = best {
            let t = tris[ti];
            let (a, b, c) = (t[k], t[(k + 1) % 3], t[(k + 2) % 3]);
            tris[ti] = [a, v as u32, c];
            tris.push([v as u32, b, c]);
        }
    }
}

/// Orientation of `a`, `b`, `c`, exactly: positive when they turn counter-clockwise,
/// negative clockwise, zero when collinear (Shewchuk's adaptive predicate). The fallback
/// decides every turn with it (fix pass of lane 23), so its answers do not depend on how
/// far the polygon lies from the frame's origin.
fn orient(a: DVec2, b: DVec2, c: DVec2) -> f64 {
    robust::orient2d(
        robust::Coord { x: a.x, y: a.y },
        robust::Coord { x: b.x, y: b.y },
        robust::Coord { x: c.x, y: c.y },
    )
}

/// Whether `p` and `q` lie on the same side of `o` along one line through it (`o`, `p`, `q`
/// already known collinear, `p` and `q` both different from `o`): compared coordinate by
/// coordinate, exactly.
fn same_way(o: DVec2, p: DVec2, q: DVec2) -> bool {
    let side = |a: f64, b: f64| i8::from(a > b) - i8::from(a < b);
    side(p.x, o.x) == side(q.x, o.x) && side(p.y, o.y) == side(q.y, o.y)
}

/// Whether the directions from `o` to `x` and to `y` are the same direction.
fn same_dir(o: DVec2, x: DVec2, y: DVec2) -> bool {
    orient(o, x, y) == 0.0 && same_way(o, x, y)
}

/// Whether the direction `o -> x` comes strictly before `o -> y` turning counter-clockwise
/// from the direction `o -> s` (which itself counts as the start, angle 0). Exact.
fn before_from(o: DVec2, s: DVec2, x: DVec2, y: DVec2) -> bool {
    // 0: angles in [0, pi) from s; 1: [pi, 2 pi).
    let half = |p: DVec2| {
        let t = orient(o, s, p);
        u8::from(!(t > 0.0 || (t == 0.0 && same_way(o, s, p))))
    };
    let (hx, hy) = (half(x), half(y));
    if hx != hy {
        return hx < hy;
    }
    orient(o, x, y) > 0.0
}

/// Whether the direction `o -> d` lies strictly inside the open wedge that turns
/// counter-clockwise from `o -> s` to `o -> e` (all the way round, less the ray itself, when
/// `e` lies along `s`).
fn in_wedge(o: DVec2, s: DVec2, e: DVec2, d: DVec2) -> bool {
    if same_dir(o, s, d) {
        return false;
    }
    if same_dir(o, s, e) {
        return true;
    }
    before_from(o, s, d, e)
}

/// Whether two open wedges at `o` (each turning counter-clockwise from its first direction
/// to its second, neither empty) share a direction.
fn wedges_overlap(o: DVec2, a: (DVec2, DVec2), b: (DVec2, DVec2)) -> bool {
    same_dir(o, a.0, b.0) || in_wedge(o, a.0, a.1, b.0) || in_wedge(o, b.0, b.1, a.0)
}

/// The polygon's interior wedge at position `j` of the counter-clockwise ring `poly`: from
/// the direction to the next point that is not on top of it, counter-clockwise round to the
/// direction to the previous one. `None` when every other point of the ring is on top of it.
fn ring_wedge(pts: &[DVec2], poly: &[u32], j: usize) -> Option<(DVec2, DVec2)> {
    let n = poly.len();
    let q = pts[poly[j] as usize];
    let next = (1..n)
        .map(|s| pts[poly[(j + s) % n] as usize])
        .find(|&p| p != q)?;
    let prev = (1..n)
        .map(|s| pts[poly[(j + n - s) % n] as usize])
        .find(|&p| p != q)?;
    Some((next, prev))
}

/// Whether the open segment `a b` and the segment `u v` meet anywhere but at `a` or `b`
/// themselves: a proper crossing, or `u` or `v` strictly inside `a b`. Exact.
fn segment_blocked(a: DVec2, b: DVec2, u: DVec2, v: DVec2) -> bool {
    let (o1, o2) = (orient(a, b, u), orient(a, b, v));
    let (o3, o4) = (orient(u, v, a), orient(u, v, b));
    if o1 * o2 < 0.0 && o3 * o4 < 0.0 {
        return true;
    }
    let strictly_inside =
        |p: DVec2, o: f64| o == 0.0 && p != a && p != b && same_way(a, b, p) && same_way(b, a, p);
    strictly_inside(u, o1) || strictly_inside(v, o2)
}

/// Ear clipping for a polygon with holes, the fallback behind [`triangulate`].
///
/// `pts` is `outer ++ holes...`; `hole_starts` gives where each hole begins. The outer ring
/// is taken counter-clockwise and the holes clockwise (whatever their input winding). Each
/// hole, rightmost first, is joined to the ring by a bridge from its rightmost vertex to a
/// ring vertex it can see ([`bridge_target`]). The bridged ring is a single weakly simple
/// polygon; ears are clipped from it, and a vertex collinear with its neighbours is dropped
/// without a triangle (the caller's `cover_all_vertices` puts it back on the edge it lies
/// on). Returns `None` when no ear can be found.
///
/// Every decision is made with exact predicates (fix pass of lane 23), and the ear test
/// knows that a point can occur twice: at a bridge's two ends, and where two holes (or a
/// hole and the outer ring) touch at a vertex. A candidate ear `a b c` is refused when any
/// other vertex lies in the closed triangle, when an edge crosses the diagonal `a c`, or
/// when another occurrence of `a`, `b` or `c` opens its interior wedge into the triangle's
/// corner there. The fuzzer found the last case (a 700 m circle drawn round two slivers
/// that touch at a point): the old test skipped every point on top of a corner, and clipped
/// an ear across the other sliver.
pub fn ear_clip(pts: &[DVec2], outer_len: usize, hole_starts: &[u32]) -> Option<Vec<[u32; 3]>> {
    let ring_area = |r: &[u32]| {
        let q: Vec<[f64; 2]> = r.iter().map(|&i| pts[i as usize].to_array()).collect();
        ring_area2(&q)
    };
    let mut poly: Vec<u32> = (0..outer_len as u32).collect();
    if ring_area(&poly) < 0.0 {
        poly.reverse();
    }
    let mut holes: Vec<Vec<u32>> = Vec::with_capacity(hole_starts.len());
    for (k, &start) in hole_starts.iter().enumerate() {
        let end = hole_starts.get(k + 1).map_or(pts.len() as u32, |&e| e);
        let mut h: Vec<u32> = (start..end).collect();
        if ring_area(&h) > 0.0 {
            h.reverse();
        }
        holes.push(h);
    }
    merge_touching_rings(pts, &mut poly, &mut holes);
    let rightmost = |h: &[u32]| -> usize {
        let mut best = 0;
        for (k, &i) in h.iter().enumerate() {
            let (p, b) = (pts[i as usize], pts[h[best] as usize]);
            if p.x > b.x || (p.x == b.x && p.y < b.y) {
                best = k;
            }
        }
        best
    };
    holes.sort_by(|a, b| {
        let (pa, pb) = (pts[a[rightmost(a)] as usize], pts[b[rightmost(b)] as usize]);
        pb.x.total_cmp(&pa.x).then(pa.y.total_cmp(&pb.y))
    });
    for (hi, h) in holes.iter().enumerate() {
        // A merged hole can pass its rightmost point twice: bridge from an occurrence that
        // sees out.
        let m = pts[h[rightmost(h)] as usize];
        let (r, k) = (0..h.len())
            .filter(|&r| pts[h[r] as usize] == m)
            .find_map(|r| bridge_target(pts, &poly, h, r, &holes[hi + 1..]).map(|k| (r, k)))?;
        let mut next = Vec::with_capacity(poly.len() + h.len() + 2);
        next.extend_from_slice(&poly[..=k]);
        next.extend(h[r..].iter().chain(&h[..r]).copied());
        next.push(h[r]);
        next.push(poly[k]);
        next.extend_from_slice(&poly[k + 1..]);
        poly = next;
    }

    let mut tris = Vec::with_capacity(poly.len());
    while poly.len() > 3 {
        let n = poly.len();
        let mut clipped = false;
        for i in 0..n {
            let (pa, pc) = ((i + n - 1) % n, (i + 1) % n);
            let (ia, ib, ic) = (poly[pa], poly[i], poly[pc]);
            let (a, b, c) = (pts[ia as usize], pts[ib as usize], pts[ic as usize]);
            let turn = orient(a, b, c);
            if turn == 0.0 {
                poly.remove(i);
                clipped = true;
                break;
            }
            if turn < 0.0 {
                continue;
            }
            if !ear_blocked(pts, &poly, [pa, i, pc]) {
                tris.push([ia, ib, ic]);
                poly.remove(i);
                clipped = true;
                break;
            }
        }
        if !clipped {
            return None;
        }
    }
    if poly.len() == 3 {
        let (a, b, c) = (
            pts[poly[0] as usize],
            pts[poly[1] as usize],
            pts[poly[2] as usize],
        );
        if orient(a, b, c) > 0.0 {
            tris.push([poly[0], poly[1], poly[2]]);
        }
    }
    Some(tris)
}

/// Rings that touch at a point (two holes, or a hole and the outer ring, with a vertex at
/// exactly the same place) become one ring, for [`ear_clip`] (fix pass of lane 23).
///
/// Bridged as they are, such rings pass through the shared point twice with interior
/// wedges that overlap (each hole's outside holds the other hole), which is not a weakly
/// simple polygon, and ear clipping has no right answer on it. Swapping the two rings'
/// successors at the shared point (`a[..=i] ++ b[i'+1..] ++ b[..=i'] ++ a[i+1..]`) gives
/// one ring round both whose two passes through the point bound the two gaps between them:
/// wedges that do not overlap. Rings already merged are not split again where they meet a
/// second time.
fn merge_touching_rings(pts: &[DVec2], outer: &mut Vec<u32>, holes: &mut Vec<Vec<u32>>) {
    let key = |i: u32| {
        let p = pts[i as usize];
        // + 0.0 makes -0.0 the same key as 0.0, as `==` has it.
        ((p.x + 0.0).to_bits(), (p.y + 0.0).to_bits())
    };
    let mut rings: Vec<Vec<u32>> = std::iter::once(std::mem::take(outer))
        .chain(std::mem::take(holes))
        .collect();
    'again: loop {
        let mut seen: std::collections::HashMap<(u64, u64), (usize, usize)> =
            std::collections::HashMap::new();
        for (ri, ring) in rings.iter().enumerate() {
            for (pi, &i) in ring.iter().enumerate() {
                match seen.get(&key(i)) {
                    Some(&(rj, pj)) if rj != ri => {
                        let (a, b) = (&rings[rj], &rings[ri]);
                        let mut merged = Vec::with_capacity(a.len() + b.len());
                        merged.extend_from_slice(&a[..=pj]);
                        merged.extend_from_slice(&b[pi + 1..]);
                        merged.extend_from_slice(&b[..=pi]);
                        merged.extend_from_slice(&a[pj + 1..]);
                        rings[rj] = merged;
                        rings.remove(ri);
                        continue 'again;
                    }
                    Some(_) => {}
                    None => {
                        seen.insert(key(i), (ri, pi));
                    }
                }
            }
        }
        break;
    }
    let mut it = rings.into_iter();
    *outer = it.next().unwrap_or_default();
    *holes = it.collect();
}

/// Whether the counter-clockwise ear at positions `at = [a, b, c]` of `poly` may not be
/// clipped: see [`ear_clip`].
fn ear_blocked(pts: &[DVec2], poly: &[u32], at: [usize; 3]) -> bool {
    let n = poly.len();
    let corner = at.map(|k| pts[poly[k] as usize]);
    let [a, b, c] = corner;
    // The triangle's own wedge at each corner (it is a counter-clockwise ring too).
    let corner_wedge = [(b, c), (c, a), (a, b)];
    for (j, &iq) in poly.iter().enumerate() {
        if at.contains(&j) {
            continue;
        }
        let q = pts[iq as usize];
        if let Some(k) = corner.iter().position(|&x| x == q) {
            match ring_wedge(pts, poly, j) {
                Some(w) if !wedges_overlap(q, corner_wedge[k], w) => {}
                _ => return true,
            }
            continue;
        }
        if orient(a, b, q) >= 0.0 && orient(b, c, q) >= 0.0 && orient(c, a, q) >= 0.0 {
            return true;
        }
    }
    // The diagonal: no edge may cross it (an edge through a corner, into the triangle and out
    // across `a c`, has no vertex inside).
    (0..n).any(|e| {
        let (u, v) = (pts[poly[e] as usize], pts[poly[(e + 1) % n] as usize]);
        segment_blocked(a, c, u, v)
    })
}

/// Position in the counter-clockwise ring `poly` of a vertex that hole `hole`'s vertex at
/// `r` (its rightmost) can be bridged to, for [`ear_clip`]; `others` are the holes not yet
/// bridged.
///
/// First the classic choice: cast a ray in +x, take the nearest edge it hits and that
/// edge's right end, and if a reflex vertex lies inside the triangle (hole vertex, hit
/// point, end) take the reflex vertex nearest the ray's direction instead. That choice is
/// then checked exactly (fix pass of lane 23): the bridge must leave the hole outwards,
/// arrive inside the ring's wedge at the vertex it lands on, and cross or touch nothing on
/// the way (the ring, this hole, the holes still to come). When it fails, every ring vertex
/// is tried, nearest first, and the first that passes is taken.
fn bridge_target(
    pts: &[DVec2],
    poly: &[u32],
    hole: &[u32],
    r: usize,
    others: &[Vec<u32>],
) -> Option<usize> {
    let n = poly.len();
    let m = pts[hole[r] as usize];
    let hole_wedge = ring_wedge(pts, hole, r)?;
    let edges = || {
        std::iter::once(poly)
            .chain(std::iter::once(hole))
            .chain(others.iter().map(Vec::as_slice))
            .flat_map(|ring| {
                let k = ring.len();
                (0..k).map(move |e| (pts[ring[e] as usize], pts[ring[(e + 1) % k] as usize]))
            })
    };
    // Whether the bridge from `m` may land at position `j`.
    let lands = |j: usize| -> bool {
        let t = pts[poly[j] as usize];
        if t == m {
            // The hole touches the ring here: the hole must sit inside the ring's wedge.
            return ring_wedge(pts, poly, j).is_some_and(|w| {
                in_wedge(m, w.0, w.1, hole_wedge.0) && in_wedge(m, w.0, w.1, hole_wedge.1)
            });
        }
        in_wedge(m, hole_wedge.0, hole_wedge.1, t)
            && ring_wedge(pts, poly, j).is_some_and(|w| in_wedge(t, w.0, w.1, m))
            && !edges().any(|(u, v)| segment_blocked(m, t, u, v))
    };
    if let Some(k) = classic_bridge(pts, poly, m) {
        // A vertex can appear twice (an earlier bridge, or rings that touch): any occurrence
        // the bridge lands in will do.
        let id = poly[k];
        if let Some(j) = std::iter::once(k)
            .chain((0..n).filter(|&j| j != k && poly[j] == id))
            .find(|&j| lands(j))
        {
            return Some(j);
        }
    }
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&i, &j| {
        let (p, q) = (pts[poly[i] as usize], pts[poly[j] as usize]);
        p.distance_squared(m)
            .total_cmp(&q.distance_squared(m))
            .then(i.cmp(&j))
    });
    order.into_iter().find(|&j| lands(j))
}

/// The classic bridge choice of [`bridge_target`], unchecked.
fn classic_bridge(pts: &[DVec2], poly: &[u32], m: DVec2) -> Option<usize> {
    let n = poly.len();
    let at = |k: usize| pts[poly[k % n] as usize];
    // Nearest crossing of the ray y = m.y, x >= m.x with a ring edge.
    let mut hit: Option<(f64, usize)> = None;
    for k in 0..n {
        let (a, b) = (at(k), at(k + 1));
        if (a.y > m.y) == (b.y > m.y) && a.y != m.y && b.y != m.y {
            continue;
        }
        let x = if a.y == b.y {
            if a.y != m.y {
                continue;
            }
            a.x.min(b.x)
        } else {
            a.x + (m.y - a.y) / (b.y - a.y) * (b.x - a.x)
        };
        if x < m.x {
            continue;
        }
        if hit.is_none_or(|(hx, _)| x < hx) {
            hit = Some((x, k));
        }
    }
    let (hx, k) = hit?;
    let hp = DVec2::new(hx, m.y);
    // The hit edge's end with the larger x (or the vertex the ray hit exactly).
    let (a, b) = (at(k), at(k + 1));
    let mut target = if a == hp {
        k
    } else if b == hp {
        (k + 1) % n
    } else if a.x >= b.x {
        k
    } else {
        (k + 1) % n
    };
    let p = at(target);
    if p != hp {
        // A reflex vertex inside the triangle (m, hit, p) would block the bridge: take the
        // one closest in angle to the ray (then the nearest) instead.
        let (t0, t1, t2) = if orient(m, hp, p) >= 0.0 {
            (m, hp, p)
        } else {
            (m, p, hp)
        };
        let mut best: Option<(f64, f64, usize)> = None;
        for j in 0..n {
            let q = at(j);
            if j == target || q == p || q == m {
                continue;
            }
            let reflex = orient(at(j + n - 1), q, at(j + 1)) < 0.0;
            if !reflex {
                continue;
            }
            let inside =
                orient(t0, t1, q) >= 0.0 && orient(t1, t2, q) >= 0.0 && orient(t2, t0, q) >= 0.0;
            if !inside {
                continue;
            }
            let d = q - m;
            let len = d.length();
            if len == 0.0 {
                continue;
            }
            let cos = d.x / len;
            if best.is_none_or(|(bc, bl, _)| cos > bc || (cos == bc && len < bl)) {
                best = Some((cos, len, j));
            }
        }
        if let Some((_, _, j)) = best {
            target = j;
        }
    }
    Some(target)
}

/// A point strictly inside a polygon with holes (even-odd), as far from the boundary as a
/// cheap scanline search finds, or `None` for an empty or degenerate polygon.
///
/// Scanlines run halfway between consecutive distinct vertex heights (so no vertex lies on
/// one); each yields interior intervals between pairs of crossings. The midpoint of the
/// interval with the best clearance wins. The point sits at the golden-section fraction of
/// its interval and gap rather than the exact middle, so it rarely lands where a user later
/// draws through a midpoint (which would make it a boundary point). Deterministic.
pub fn interior_point(outer: &[DVec2], holes: &[Vec<DVec2>]) -> Option<DVec2> {
    let rings: Vec<&[DVec2]> = std::iter::once(outer)
        .chain(holes.iter().map(Vec::as_slice))
        .collect();
    if outer.len() < 3 {
        return None;
    }
    let mut ys: Vec<f64> = rings.iter().flat_map(|r| r.iter().map(|p| p.y)).collect();
    if ys.iter().any(|y| !y.is_finite()) {
        return None;
    }
    ys.sort_by(f64::total_cmp);
    ys.dedup();
    let mut gaps: Vec<(f64, f64)> = ys.windows(2).map(|w| (w[1] - w[0], w[0])).collect();
    // Widest gaps first; a handful of scanlines is plenty.
    gaps.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.total_cmp(&b.1)));
    gaps.truncate(16);
    let mut best: Option<(f64, DVec2)> = None;
    const GOLDEN: f64 = 0.381_966_011_250_105_1;
    for (gap, lo) in gaps {
        if gap <= 0.0 {
            continue;
        }
        let y = lo + gap * GOLDEN;
        let mut xs: Vec<f64> = Vec::new();
        for r in &rings {
            let n = r.len();
            for i in 0..n {
                let (a, b) = (r[i], r[(i + 1) % n]);
                if (a.y > y) != (b.y > y) {
                    xs.push(a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x));
                }
            }
        }
        xs.sort_by(f64::total_cmp);
        for pair in xs.as_chunks::<2>().0 {
            let w = pair[1] - pair[0];
            if w <= 0.0 {
                continue;
            }
            let score = (GOLDEN * w).min(GOLDEN * gap);
            if best.is_none_or(|(s, _)| score > s) {
                best = Some((score, DVec2::new(pair[0] + w * GOLDEN, y)));
            }
        }
    }
    best.map(|(_, p)| p)
}

/// Test-only probes (lane 116): how many products [`two_product`] has split and how many sets
/// of places [`cover_all_vertices`] has made, on this thread, and a switch that makes
/// [`two_product`] work as it does in a WebAssembly build, so that the tests run that
/// arithmetic natively too.
#[cfg(test)]
mod probe {
    use std::cell::Cell;
    thread_local! {
        pub(crate) static PRODUCTS: Cell<u64> = const { Cell::new(0) };
        pub(crate) static PLACE_SETS: Cell<u64> = const { Cell::new(0) };
        pub(crate) static HALVES: Cell<bool> = const { Cell::new(false) };
    }
    pub(crate) fn halves() -> bool {
        HALVES.get()
    }
}

#[cfg(not(test))]
mod probe {
    pub(crate) const fn halves() -> bool {
        false
    }
}

/// The functions lane 116 changed, as they were before it (98fe63b), for the tests'
/// comparison of old against new: `triangulate` and what it calls that changed, with the
/// fused multiply-add always, their comments left out. What did not change (earcut,
/// [`ear_clip`], the mend) is shared.
#[cfg(test)]
mod before {
    use super::*;

    pub(super) fn triangulate(
        outer: &[DVec2],
        holes: &[Vec<DVec2>],
    ) -> Result<Vec<[u32; 3]>, TessellateError> {
        for ring in std::iter::once(outer).chain(holes.iter().map(Vec::as_slice)) {
            if ring.len() < 3 {
                return Err(TessellateError::TooFewPoints(ring.len()));
            }
            if ring.iter().any(|p| !p.is_finite()) {
                return Err(TessellateError::NonFinite);
            }
        }
        let total: usize = outer.len() + holes.iter().map(Vec::len).sum::<usize>();
        if total > u32::MAX as usize {
            return Err(TessellateError::TooLarge);
        }
        let mut data: Vec<[f64; 2]> = Vec::with_capacity(total);
        let mut hole_indices: Vec<u32> = Vec::with_capacity(holes.len());
        data.extend(outer.iter().map(|p| [p.x, p.y]));
        for h in holes {
            hole_indices.push(data.len() as u32);
            data.extend(h.iter().map(|p| [p.x, p.y]));
        }
        let (lo, hi) = outer.iter().fold(
            (DVec2::splat(f64::INFINITY), DVec2::splat(f64::NEG_INFINITY)),
            |(lo, hi), p| (lo.min(*p), hi.max(*p)),
        );
        let scale = (hi - lo).max_element().max(1e-300);
        if polygon_area2(&data, &hole_indices) * 0.5 <= scale * scale * 1e-15 {
            return Err(TessellateError::ZeroArea);
        }

        let mut out: Vec<u32> = Vec::new();
        earcut::Earcut::new().earcut(data.iter().copied(), &hole_indices, &mut out);
        let bad = |out: &[u32]| -> Option<f64> {
            let deviation = area_deviation(&data, &hole_indices, out);
            (deviation.is_nan() || deviation > MAX_AREA_DEVIATION || out.is_empty())
                .then_some(deviation)
        };
        if let Some(deviation) = bad(&out) {
            let pts: Vec<DVec2> = data.iter().map(|&p| DVec2::from(p)).collect();
            out = ear_clip(&pts, outer.len(), &hole_indices)
                .map(|t| t.into_iter().flatten().collect())
                .unwrap_or_default();
            if bad(&out).is_some() {
                return Err(TessellateError::AreaDeviation { deviation });
            }
        }
        let cross = |t: &[u32; 3]| {
            let (a, b, c) = (
                data[t[0] as usize],
                data[t[1] as usize],
                data[t[2] as usize],
            );
            (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        };
        let chunks = out.as_chunks::<3>().0;
        let turn = chunks.iter().map(cross).sum::<f64>() < 0.0;
        let mut tris: Vec<[u32; 3]> = chunks
            .iter()
            .map(|t| if turn { [t[0], t[2], t[1]] } else { *t })
            .collect();
        cover_all_vertices(&data, &mut tris);
        split_edges_through_vertices(&data, &hole_indices, &mut tris);
        Ok(tris)
    }

    fn split_edges_through_vertices(
        data: &[[f64; 2]],
        hole_indices: &[u32],
        tris: &mut Vec<[u32; 3]>,
    ) {
        if meets_rings_as_given(data, hole_indices, tris) {
            return;
        }
        let canon = canonical_points(data);
        let rings = ring_edges(data, hole_indices, &canon);
        if fan_passes(data, &canon, &rings, tris).is_empty() {
            return;
        }
        if let Some(mended) = drop_flat_and_mend(data, hole_indices, &canon, &rings, tris) {
            *tris = mended;
        }
    }

    pub(super) fn meets_rings_as_given(
        data: &[[f64; 2]],
        hole_indices: &[u32],
        tris: &[[u32; 3]],
    ) -> bool {
        let mut edges: Vec<(u64, u8)> = Vec::with_capacity(3 * tris.len() + data.len());
        let mut add = |p: u32, q: u32, ring: u8| {
            if p != q {
                let (lo, hi, back) = if p < q { (p, q, 0) } else { (q, p, 1) };
                edges.push((u64::from(lo) << 32 | u64::from(hi), 2 * ring + back));
            }
        };
        for t in tris {
            add(t[0], t[1], 0);
            add(t[1], t[2], 0);
            add(t[2], t[0], 0);
        }
        let mut start = 0usize;
        for (k, end) in hole_indices
            .iter()
            .map(|&h| h as usize)
            .chain(std::iter::once(data.len()))
            .enumerate()
        {
            let n = end - start;
            if n >= 2 {
                let forward = (k == 0) == (ring_area2(&data[start..end]) >= 0.0);
                for i in 0..n {
                    let (p, q) = ((start + i) as u32, (start + (i + 1) % n) as u32);
                    if forward {
                        add(p, q, 1);
                    } else {
                        add(q, p, 1);
                    }
                }
            }
            start = end;
        }
        edges.sort_unstable_by_key(|e| e.0);
        let mut i = 0;
        while i < edges.len() {
            let (key, start) = (edges[i].0, i);
            let mut packed = 0u64;
            while i < edges.len() && edges[i].0 == key {
                packed += 1u64 << (16 * u32::from(edges[i].1 & 3));
                i += 1;
            }
            let meets = if packed >> 32 != 0 {
                (packed & 0xffff_ffff) == packed >> 32
            } else {
                packed == 1 | (1 << 16)
            };
            if i - start > 4 || !meets {
                return false;
            }
        }
        true
    }

    pub(super) fn polygon_area2(data: &[[f64; 2]], hole_indices: &[u32]) -> f64 {
        let bounds: Vec<usize> = std::iter::once(0)
            .chain(hole_indices.iter().map(|&h| h as usize))
            .chain(std::iter::once(data.len()))
            .collect();
        let mut sum = Neumaier::default();
        for (k, w) in bounds.windows(2).enumerate() {
            let ring = &data[w[0]..w[1]];
            if ring.len() < 3 {
                continue;
            }
            let own = ring_area2(ring);
            let positive = if k == 0 { own >= 0.0 } else { own < 0.0 };
            add_shoelace(&mut sum, ring, if positive { 1.0 } else { -1.0 });
        }
        sum.value()
    }

    pub(super) fn two_product(a: f64, b: f64) -> (f64, f64) {
        let p = a * b;
        (p, a.mul_add(b, -p))
    }

    fn area2(a: [f64; 2], b: [f64; 2], c: [f64; 2]) -> f64 {
        ring_area2(&[a, b, c])
    }

    pub(super) fn ring_area2(ring: &[[f64; 2]]) -> f64 {
        let mut sum = Neumaier::default();
        add_shoelace(&mut sum, ring, 1.0);
        sum.value()
    }

    fn add_shoelace(sum: &mut Neumaier, ring: &[[f64; 2]], sign: f64) {
        let n = ring.len();
        for i in 0..n {
            let (a, b) = (ring[i], ring[(i + 1) % n]);
            let (p, e) = two_product(a[0], b[1]);
            let (q, f) = two_product(a[1], b[0]);
            sum.add(sign * p);
            sum.add(sign * e);
            sum.add(-sign * q);
            sum.add(-sign * f);
        }
    }

    pub(super) fn area_deviation(data: &[[f64; 2]], hole_indices: &[u32], tris: &[u32]) -> f64 {
        let polygon = polygon_area2(data, hole_indices);
        let mut triangles = Neumaier::default();
        for t in tris.as_chunks::<3>().0 {
            triangles.add(
                area2(
                    data[t[0] as usize],
                    data[t[1] as usize],
                    data[t[2] as usize],
                )
                .abs(),
            );
        }
        let triangles = triangles.value();
        if polygon == 0.0 && triangles == 0.0 {
            return 0.0;
        }
        (polygon - triangles).abs() / polygon.abs()
    }

    pub(super) fn cover_all_vertices(data: &[[f64; 2]], tris: &mut Vec<[u32; 3]>) {
        let mut used = vec![false; data.len()];
        for t in tris.iter() {
            for &i in t {
                used[i as usize] = true;
            }
        }
        let key = |q: [f64; 2]| ((q[0] + 0.0).to_bits(), (q[1] + 0.0).to_bits());
        let at_used: std::collections::HashSet<(u64, u64)> = used
            .iter()
            .enumerate()
            .filter(|(_, u)| **u)
            .map(|(i, _)| key(data[i]))
            .collect();
        for (v, _) in used.iter().enumerate().filter(|(_, u)| !**u) {
            if at_used.contains(&key(data[v])) {
                continue;
            }
            let p = DVec2::from(data[v]);
            let mut best: Option<(f64, usize, usize)> = None;
            for (ti, t) in tris.iter().enumerate() {
                for k in 0..3 {
                    let (a, b) = (
                        DVec2::from(data[t[k] as usize]),
                        DVec2::from(data[t[(k + 1) % 3] as usize]),
                    );
                    let ab = b - a;
                    let len2 = ab.length_squared();
                    if len2 == 0.0 {
                        continue;
                    }
                    let s = (p - a).dot(ab) / len2;
                    if s <= 0.0 || s >= 1.0 {
                        continue;
                    }
                    let d = (a + ab * s).distance(p);
                    if best.is_none_or(|(bd, _, _)| d < bd) {
                        best = Some((d, ti, k));
                    }
                }
            }
            if let Some((_, ti, k)) = best {
                let t = tris[ti];
                let (a, b, c) = (t[k], t[(k + 1) % 3], t[(k + 2) % 3]);
                tris[ti] = [a, v as u32, c];
                tris.push([v as u32, b, c]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    /// Lane 22: shapes far from the origin are judged by their own size. A 17 micrometre
    /// square 5 km out is not "zero area", a 10 km sliver triangle 5 km out passes the area
    /// check, and a ring's area does not depend on where it lies.
    #[test]
    fn far_small_and_long_thin_polygons_triangulate() {
        let small = rect(5001.25, -5000.0, 1.7e-5, 1.7e-5);
        let t = triangulate(&small, &[]).unwrap();
        assert_eq!(t.len(), 2);
        let sliver = vec![
            DVec2::new(-5000.0, -5000.0),
            DVec2::new(5001.25, -4999.999982544526),
            DVec2::new(-5000.0, -4999.99996508905),
        ];
        assert_eq!(triangulate(&sliver, &[]).unwrap().len(), 1);
        // Corners exact in binary, so only the sum's rounding could tell the two apart.
        let here = signed_area(&rect(0.0, 0.0, 0.09375, 0.09375));
        let there = signed_area(&rect(5001.96875, -5000.375, 0.09375, 0.09375));
        assert_eq!(here, 0.0087890625);
        assert_eq!(there, here);
        // A frame with a hole, far out: robust areas, an exact check.
        let outer = rect(4000.0, 4000.0, 2.0, 2.0);
        let mut hole = rect(4000.5, 4000.5, 1.0, 1.0);
        hole.reverse();
        let t = triangulate(&outer, &[hole]).unwrap();
        assert!(t.len() >= 8);
    }

    #[test]
    fn a_sliver_bent_round_a_far_corner_triangulates() {
        // Lane 23's property-test find: a 9 km nonagon and its copy turned 1e-7 degrees about
        // a corner bound a 0.14 m2 sliver 1.5e-5 m wide bent round the next corner. earcut's
        // three triangles are right (a fan from the last point, 0.117 + 0.062 + 0.106 m2,
        // twice over, checked in exact arithmetic), but the robust predicate's values came
        // back 1.2e-8 off and the check refused them.
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let sliver = [
            p(6894.3999880708025, 5785.088487178853),
            p(1562.8335990023738, 8863.269777109872),
            p(-4499.999999999998, 7794.2286340599485),
            p(-4500.000017222627, 7794.228613534819),
            p(1562.83358353305, 8863.269764129569),
        ];
        let t = triangulate(&sliver, &[]).unwrap();
        assert_eq!(t.len(), 3);
        // The same on the other side of the nonagon.
        let other = [
            p(-4500.000000000004, -7794.228634059946),
            p(-4499.999986396509, -7794.22865762189),
            p(1562.8336144716936, -8863.269790090177),
            p(6894.3999880708, -5785.088487178857),
            p(1562.8335990023697, -8863.269777109874),
        ];
        assert_eq!(triangulate(&other, &[]).unwrap().len(), 3);
        // The ring's area to its own size: twice it is 0.2850115512220417 exactly rounded.
        let data: Vec<[f64; 2]> = sliver.iter().map(|q| [q.x, q.y]).collect();
        assert!((ring_area2(&data) - 0.2850115512220417).abs() <= 1e-16);
        // A wrong triangulation of it still fails: a fan from its first point covers
        // 2.4e7 m2 twice over.
        assert!(area_deviation(&data, &[], &[0, 1, 2, 0, 2, 3, 0, 3, 4]) > 1.0);
    }

    /// The 9 km 15-gon and its offset 6.8e-5 m in (the fix pass of lane 23: `curve_props`
    /// at 100,000 cases, seed 7303): a band of 3.84 m2 between two rings of 2.47e8 m2 each.
    fn far_band() -> (Vec<DVec2>, Vec<DVec2>) {
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let outer = vec![
            p(9000.0, 0.0),
            p(8221.909118783407, 3660.6297876822014),
            p(6022.175457229724, 6688.303429296548),
            p(2781.152949374527, 8559.508646656383),
            p(-940.7561694088799, 8950.697058314461),
            p(-4499.999999999998, 7794.2286340599485),
            p(-7281.152949374526, 5290.067270632259),
            p(-8803.32840660425, 1871.2052173598338),
            p(-8803.32840660425, -1871.2052173598315),
            p(-7281.152949374528, -5290.0672706322575),
            p(-4500.000000000004, -7794.228634059946),
            p(-940.7561694088881, -8950.69705831446),
            p(2781.152949374525, -8559.508646656383),
            p(6022.175457229726, -6688.303429296546),
            p(8221.90911878341, -3660.6297876822014),
        ];
        let hole = vec![
            p(8999.999930074986, 0.0),
            p(8221.90905490373, -3660.629759241136),
            p(6022.175410440759, -6688.303377332134),
            p(2781.1529277665077, -8559.508580153744),
            p(-940.756162099733, -8950.696988772503),
            p(-4499.999965037499, -7794.228573503106),
            p(-7281.152892804004, -5290.067229531365),
            p(-8803.328338207262, -1871.2052028216071),
            p(-8803.328338207262, 1871.2052028216096),
            p(-7281.152892804001, 5290.067229531368),
            p(-4499.999965037492, 7794.228573503111),
            p(-940.7561620997258, 8950.696988772504),
            p(2781.1529277665095, 8559.508580153744),
            p(6022.175410440757, 6688.303377332136),
            p(8221.909054903728, 3660.629759241136),
        ];
        (outer, hole)
    }

    #[test]
    fn a_thin_band_round_a_far_circle_triangulates() {
        // Each ring's area to its own size (2.47e8 m2) and the band's as their difference
        // lost 2.3e-8 m2: 5.9e-9 of the band, over the 1e-9 the check allows. Measured in one
        // compensated sum the net area is right to its own size and earcut's triangles pass.
        let (outer, hole) = far_band();
        let holes = vec![hole];
        let t = triangulate(&outer, &holes).unwrap();
        assert_eq!(t.len(), 30);
        let data: Vec<[f64; 2]> = outer
            .iter()
            .chain(holes[0].iter())
            .map(|q| [q.x, q.y])
            .collect();
        // Twice the band's area (2 x 3.84 m2): 7.679087624588129 is the exact value rounded
        // to the nearest double (worked out in rational arithmetic).
        let net = polygon_area2(&data, &[15]);
        assert_eq!(net, 7.679087624588129);
        // The ring-by-ring difference the check used to make is off by far more.
        let apart = ring_area2(&data[..15]).abs() - ring_area2(&data[15..]).abs();
        assert!((apart - net).abs() > 1e-8, "{apart} vs {net}");
        let flat: Vec<u32> = t.iter().flatten().copied().collect();
        assert!(area_deviation(&data, &[15], &flat) <= 1e-14);
        // Either winding of either ring, the same net area.
        let mut back = data.clone();
        back[..15].reverse();
        back[15..].reverse();
        assert!((polygon_area2(&back, &[15]) - net).abs() <= 2e-15);
    }

    /// The fuzzer's find in the fix pass of lane 23 (seed 20267102, plane snapping on;
    /// `tests/repro/2026-10-19-circle-drawn-over-slivers-of-a-moved-quad.json`): a 700 m
    /// nonagon round two triangular holes that touch at one point.
    fn holes_touching_at_a_point() -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let outer = vec![
            p(-147.5939192308382, -684.2631328707406),
            p(326.77236190967136, -619.0475131134723),
            p(648.2382232423729, -264.17268202365574),
            p(666.3862155546074, 214.31148293735538),
            p(372.7246915510117, 592.5169232251542),
            p(-95.3388580028314, 693.477110043811),
            p(-518.7922963237692, 469.9516499333846),
            p(-699.4970534606831, 26.530589888318648),
            p(-552.8993652395416, -429.3044280201545),
        ];
        let touch = p(0.1472180087078695, -1.2299763471267182);
        let holes = vec![
            vec![
                p(0.0625, -0.9246396336907776),
                p(0.812504, -0.42464063369077754),
                touch,
            ],
            vec![
                p(0.8125, -3.627754810377919),
                p(-0.1875, -1.6351560290542821),
                touch,
            ],
        ];
        (outer, holes)
    }

    #[test]
    fn holes_that_touch_at_a_point_triangulate() {
        // earcut drops the second occurrence of the shared point, so the second hole is
        // left with two points and its 0.54 m2 is covered by triangles; the old fallback
        // bridged the holes one by one, so the ring passed the shared point twice with
        // overlapping wedges, and it clipped a triangle of -80 m2. Merged into one ring
        // first, the holes triangulate exactly.
        let (outer, holes) = holes_touching_at_a_point();
        let all: Vec<DVec2> = outer
            .iter()
            .chain(holes.iter().flatten())
            .copied()
            .collect();
        let starts = [9, 12];
        let t = ear_clip(&all, outer.len(), &starts).expect("an ear at every step");
        let data: Vec<[f64; 2]> = all.iter().map(|q| q.to_array()).collect();
        let flat: Vec<u32> = t.iter().flatten().copied().collect();
        assert!(area_deviation(&data, &starts, &flat) <= 1e-14);
        assert!(t.iter().all(|t| tri_area(&all, t) > 0.0));
        let t = triangulate(&outer, &holes).unwrap();
        assert_covers(&outer, &holes, &t);
        // The holes merge into one ring through the shared point, bridged to the nonagon: a
        // ring of 9 + 6 + 2 points, cut into 15 triangles.
        assert_eq!(t.len(), 15);
    }

    fn rect(x: f64, y: f64, w: f64, h: f64) -> Vec<DVec2> {
        vec![
            DVec2::new(x, y),
            DVec2::new(x + w, y),
            DVec2::new(x + w, y + h),
            DVec2::new(x, y + h),
        ]
    }

    fn tri_area(pts: &[DVec2], t: &[u32; 3]) -> f64 {
        let (a, b, c) = (pts[t[0] as usize], pts[t[1] as usize], pts[t[2] as usize]);
        0.5 * (b - a).perp_dot(c - a)
    }

    #[test]
    fn square_is_two_ccw_triangles() {
        let r = rect(0.0, 0.0, 2.0, 1.0);
        let t = triangulate(&r, &[]).unwrap();
        assert_eq!(t.len(), 2);
        let area: f64 = t.iter().map(|t| tri_area(&r, t)).sum();
        assert!((area - 2.0).abs() < 1e-12);
        assert!(t.iter().all(|t| tri_area(&r, t) > 0.0));
    }

    #[test]
    fn square_with_hole() {
        let outer = rect(0.0, 0.0, 4.0, 4.0);
        let mut hole = rect(1.0, 1.0, 2.0, 2.0);
        hole.reverse();
        let t = triangulate(&outer, std::slice::from_ref(&hole)).unwrap();
        let all: Vec<DVec2> = outer.iter().chain(hole.iter()).copied().collect();
        let area: f64 = t.iter().map(|t| tri_area(&all, t)).sum();
        assert!((area - 12.0).abs() < 1e-12, "area {area}");
        assert_eq!(t.len(), 8);
    }

    #[test]
    fn typed_failures() {
        assert_eq!(
            triangulate(&[DVec2::ZERO, DVec2::X], &[]),
            Err(TessellateError::TooFewPoints(2))
        );
        assert_eq!(
            triangulate(&[DVec2::ZERO, DVec2::X, DVec2::new(2.0, 0.0)], &[]),
            Err(TessellateError::ZeroArea)
        );
        assert_eq!(
            triangulate(&[DVec2::ZERO, DVec2::X, DVec2::new(f64::NAN, 1.0)], &[]),
            Err(TessellateError::NonFinite)
        );
    }

    #[test]
    fn collinear_points_are_kept() {
        // A face edge split where a neighbour attaches: (1, 0) and (2, 0) sit on the bottom edge.
        let r = vec![
            DVec2::new(0.0, 0.0),
            DVec2::new(1.0, 0.0),
            DVec2::new(2.0, 0.0),
            DVec2::new(3.0, 0.0),
            DVec2::new(3.0, 1.0),
            DVec2::new(0.0, 1.0),
        ];
        let t = triangulate(&r, &[]).unwrap();
        for i in 0..r.len() as u32 {
            assert!(t.iter().any(|t| t.contains(&i)), "vertex {i} unused: {t:?}");
        }
        let area: f64 = t.iter().map(|t| tri_area(&r, t)).sum();
        assert!((area - 3.0).abs() < 1e-12);
        assert!(t.iter().all(|t| tri_area(&r, t) > 0.0));
    }

    /// Every vertex used, every triangle counter-clockwise, area equal to outer minus holes.
    fn assert_covers(outer: &[DVec2], holes: &[Vec<DVec2>], t: &[[u32; 3]]) {
        let all: Vec<DVec2> = outer
            .iter()
            .chain(holes.iter().flatten())
            .copied()
            .collect();
        for i in 0..all.len() as u32 {
            assert!(t.iter().any(|t| t.contains(&i)), "vertex {i} unused: {t:?}");
        }
        assert!(
            t.iter().all(|t| tri_area(&all, t) > 0.0),
            "a clockwise or flat triangle"
        );
        let want =
            signed_area(outer).abs() - holes.iter().map(|h| signed_area(h).abs()).sum::<f64>();
        let got: f64 = t.iter().map(|t| tri_area(&all, t)).sum();
        assert!(
            (got - want).abs() <= 1e-12 * want.abs().max(1.0),
            "area {got} != {want}"
        );
    }

    #[test]
    fn earcut_misbridge_falls_back_to_ear_clipping() {
        // Fuzz find (CI, 2026-10-11, tests/repro/imprint-near-tolerance-non-positive-volume):
        // a side face with a notch and three collinear vertices on its right edge, plus an
        // imprinted hole well inside it. earcut bridged the hole wrongly and its triangles
        // missed 1.9% of the area, so the solid measured a volume of 0 and the imprint was
        // rejected as a kernel bug.
        let outer = vec![
            DVec2::new(0.75, -0.022136401340476754),
            DVec2::new(0.75, 0.05),
            DVec2::new(-0.7499999999999999, 0.05),
            DVec2::new(-0.7499999999999999, -0.05),
            DVec2::new(0.75, -0.05),
            DVec2::new(0.75, -0.03218185117291716),
            DVec2::new(0.75, -0.02963640134047675),
            DVec2::new(0.48731172429706215, -0.02963640134047675),
            DVec2::new(0.48731172429706215, -0.02213640134047675),
        ];
        let hole = vec![
            DVec2::new(0.3750000000000002, 0.02500000000000001),
            DVec2::new(0.4500000000000002, 0.02500000000000001),
            DVec2::new(0.4500000000000002, 0.0050000000000000044),
            DVec2::new(0.3750000000000002, 0.0050000000000000044),
        ];
        let holes = vec![hole];
        let t = triangulate(&outer, &holes).unwrap();
        assert_covers(&outer, &holes, &t);
    }

    #[test]
    fn ear_clip_alone_handles_holes_notches_and_collinear_points() {
        // An L-shaped ring with collinear points on two edges and two holes.
        let outer = vec![
            DVec2::new(0.0, 0.0),
            DVec2::new(2.0, 0.0),
            DVec2::new(4.0, 0.0),
            DVec2::new(4.0, 1.0),
            DVec2::new(4.0, 2.0),
            DVec2::new(2.0, 2.0),
            DVec2::new(2.0, 4.0),
            DVec2::new(0.0, 4.0),
        ];
        let mut h1 = rect(0.5, 0.5, 1.0, 1.0);
        h1.reverse();
        let h2 = rect(2.5, 0.5, 1.0, 1.0); // counter-clockwise on purpose: ear_clip rewinds it
        let holes = vec![h1, h2];
        let all: Vec<DVec2> = outer
            .iter()
            .chain(holes.iter().flatten())
            .copied()
            .collect();
        let starts = [outer.len() as u32, (outer.len() + 4) as u32];
        let t = ear_clip(&all, outer.len(), &starts).unwrap();
        let area: f64 = t.iter().map(|t| tri_area(&all, t).abs()).sum();
        assert!((area - 10.0).abs() < 1e-12, "area {area}");
        // Through the public entry point every vertex comes back.
        let t = triangulate(&outer, &holes).unwrap();
        assert_covers(&outer, &holes, &t);
    }

    proptest! {
        /// The fallback agrees with the exact area on a rectangle with a rectangular hole and
        /// extra collinear points on the outer ring's right edge (the shape earcut missed).
        #[test]
        fn ear_clip_area_with_hole_and_collinear_edge(
            w in 0.5..10.0f64, h in 0.5..10.0f64,
            fx in 0.1..0.6f64, fy in 0.1..0.6f64, fw in 0.05..0.3f64, fh in 0.05..0.3f64,
            splits in proptest::collection::vec(0.01..0.99f64, 0..5),
        ) {
            let mut ys: Vec<f64> = splits.iter().map(|s| s * h).collect();
            ys.sort_by(f64::total_cmp);
            ys.dedup();
            let mut outer = vec![DVec2::new(0.0, 0.0), DVec2::new(w, 0.0)];
            outer.extend(ys.iter().map(|&y| DVec2::new(w, y)));
            outer.push(DVec2::new(w, h));
            outer.push(DVec2::new(0.0, h));
            let mut hole = rect(fx * w, fy * h, fw * w, fh * h);
            hole.reverse();
            let all: Vec<DVec2> = outer.iter().chain(hole.iter()).copied().collect();
            let t = ear_clip(&all, outer.len(), &[outer.len() as u32]).unwrap();
            let area: f64 = t.iter().map(|t| tri_area(&all, t).abs()).sum();
            let want = w * h - fw * w * fh * h;
            prop_assert!((area - want).abs() <= 1e-9 * want, "area {} != {}", area, want);
        }
    }

    /// Exact coverage: every triangle counter-clockwise (exactly) and their areas summing to
    /// the polygon's net area to its own size.
    fn assert_exact_cover(outer: &[DVec2], holes: &[Vec<DVec2>], t: &[[u32; 3]]) {
        let all: Vec<DVec2> = outer
            .iter()
            .chain(holes.iter().flatten())
            .copied()
            .collect();
        let data: Vec<[f64; 2]> = all.iter().map(|q| q.to_array()).collect();
        let mut starts = Vec::new();
        let mut at = outer.len() as u32;
        for h in holes {
            starts.push(at);
            at += h.len() as u32;
        }
        assert!(t.iter().all(|t| orient(
            all[t[0] as usize],
            all[t[1] as usize],
            all[t[2] as usize]
        ) > 0.0));
        let flat: Vec<u32> = t.iter().flatten().copied().collect();
        let dev = area_deviation(&data, &starts, &flat);
        assert!(dev <= 1e-12, "deviation {dev:e}");
    }

    proptest! {
        /// Fix pass of lane 23: a band between a regular polygon up to 10 km across, up to
        /// 5 km from the origin, and the same polygon a hair smaller (a curve and its offset)
        /// triangulates, and its triangles pass the area check (they are right: the check
        /// must say so whatever the rings' size).
        #[test]
        fn thin_bands_round_far_polygons_triangulate(
            n in 3usize..=96,
            r in prop_oneof![Just(9000.0), Just(600.0), 1.0..10_000.0f64],
            w in prop_oneof![Just(6.839698443395447e-5), 1e-6..1e-2f64],
            cx in -5000.0..5000.0f64,
            cy in -5000.0..5000.0f64,
            a0 in 0.0..std::f64::consts::TAU,
        ) {
            let ring = |rr: f64| -> Vec<DVec2> {
                (0..n)
                    .map(|k| {
                        let a = a0 + std::f64::consts::TAU * k as f64 / n as f64;
                        DVec2::new(cx, cy) + rr * DVec2::from_angle(a)
                    })
                    .collect()
            };
            let outer = ring(r);
            let mut hole = ring(r - w);
            hole.reverse();
            let holes = vec![hole];
            let t = triangulate(&outer, &holes).map_err(|e| TestCaseError::fail(e.to_string()))?;
            assert_exact_cover(&outer, &holes, &t);
        }

        /// Fix pass of lane 23: two to four triangular holes round one shared point (and,
        /// sometimes, one more hole touching a corner of the outer ring) triangulate exactly,
        /// through the fallback alone and through `triangulate`.
        #[test]
        fn holes_touching_at_points_triangulate(
            k in 2usize..=4,
            fr in proptest::collection::vec(0.0..1.0f64, 8),
            turn in 0.0..std::f64::consts::TAU,
            radii in proptest::collection::vec(0.01..0.45f64, 8),
            px in -0.5..0.5f64,
            py in -0.5..0.5f64,
            far in prop_oneof![Just(0.0), Just(700.0), Just(5000.0)],
            corner in any::<bool>(),
            size in prop_oneof![Just(2.0), Just(700.0)],
        ) {
            // Hole i is a triangle with its corner at the shared point, inside the i-th of k
            // equal shares of the turn (so no two overlap), at most 0.55 of its share wide.
            let tau = std::f64::consts::TAU;
            let o = DVec2::new(far, -far);
            let shared = o + DVec2::new(px, py);
            let mut holes: Vec<Vec<DVec2>> = (0..k)
                .map(|i| {
                    let share = tau / k as f64;
                    let a = turn + share * (i as f64 + 0.4 * fr[2 * i]);
                    let b = a + share * (0.05 + 0.5 * fr[2 * i + 1]);
                    let pa = shared + radii[2 * i] * DVec2::from_angle(a);
                    let pb = shared + radii[2 * i + 1] * DVec2::from_angle(b);
                    vec![shared, pb, pa]
                })
                .collect();
            let h = size / 2.0;
            let outer = vec![
                o + DVec2::new(-h, -h),
                o + DVec2::new(h, -h),
                o + DVec2::new(h, h),
                o + DVec2::new(-h, h),
            ];
            if corner {
                // A sliver hole hanging off the outer ring's top right corner (the others stay
                // within 0.95 of the middle).
                let c = outer[2];
                holes.push(vec![c, c + DVec2::new(-0.04, -0.01), c + DVec2::new(-0.01, -0.04)]);
            }
            let all: Vec<DVec2> = outer.iter().chain(holes.iter().flatten()).copied().collect();
            let mut starts = Vec::new();
            let mut at = outer.len() as u32;
            for h in &holes {
                starts.push(at);
                at += h.len() as u32;
            }
            let t = ear_clip(&all, outer.len(), &starts)
                .ok_or_else(|| TestCaseError::fail("no ear"))?;
            assert_exact_cover(&outer, &holes, &t);
            let t = triangulate(&outer, &holes).map_err(|e| TestCaseError::fail(e.to_string()))?;
            assert_exact_cover(&outer, &holes, &t);
        }
    }

    /// The triangles meet the rings edge for edge (lane 104, #166), checked here without the
    /// code under test: with points at one place taken as one, every ring edge, taken with
    /// the polygon on its left, is an edge of exactly one triangle that way and of none the
    /// other way, and every other triangle edge is an edge of exactly one triangle each way.
    fn meets_rings(outer: &[DVec2], holes: &[Vec<DVec2>], t: &[[u32; 3]]) -> Result<(), String> {
        use std::collections::HashMap;
        let all: Vec<DVec2> = outer
            .iter()
            .chain(holes.iter().flatten())
            .copied()
            .collect();
        let mut at: HashMap<(u64, u64), u32> = HashMap::new();
        let id: Vec<u32> = all
            .iter()
            .enumerate()
            .map(|(i, p)| {
                *at.entry(((p.x + 0.0).to_bits(), (p.y + 0.0).to_bits()))
                    .or_insert(i as u32)
            })
            .collect();
        let mut tri: HashMap<(u32, u32), usize> = HashMap::new();
        for t in t {
            for k in 0..3 {
                let (p, q) = (id[t[k] as usize], id[t[(k + 1) % 3] as usize]);
                *tri.entry((p, q)).or_default() += 1;
            }
        }
        let mut ring: Vec<(u32, u32)> = Vec::new();
        let mut start = 0;
        for (k, r) in std::iter::once(outer)
            .chain(holes.iter().map(Vec::as_slice))
            .enumerate()
        {
            let ccw = signed_area(r) > 0.0;
            let n = r.len();
            for i in 0..n {
                let (p, q) = (id[start + i], id[start + (i + 1) % n]);
                ring.push(if ccw == (k == 0) { (p, q) } else { (q, p) });
            }
            start += n;
        }
        let get = |e: (u32, u32)| tri.get(&e).copied().unwrap_or(0);
        for &(p, q) in &ring {
            if get((p, q)) != 1 || get((q, p)) != 0 {
                return Err(format!(
                    "ring edge {p} -> {q} ({}, {}) is {} triangle edge(s) its way, {} the other",
                    all[p as usize],
                    all[q as usize],
                    get((p, q)),
                    get((q, p))
                ));
            }
        }
        for (&(p, q), &n) in &tri {
            if ring.contains(&(p, q)) {
                continue;
            }
            if n != 1 || get((q, p)) != 1 {
                return Err(format!(
                    "edge {p} -> {q} ({}, {}) is {n} triangle edge(s) its way, {} the other",
                    all[p as usize],
                    all[q as usize],
                    get((q, p))
                ));
            }
        }
        Ok(())
    }

    /// The smallest face of #166: a 3 x 3 square with two 1/2 x 1 holes whose bottom edges
    /// lie on one line (y = 1), holes clockwise as faces give them.
    fn holes_in_line() -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let mut a = rect(0.5, 1.0, 0.5, 1.0);
        a.reverse();
        let mut b = rect(2.0, 1.0, 0.5, 1.0);
        b.reverse();
        (rect(0.0, 0.0, 3.0, 3.0), vec![a, b])
    }

    fn flat_of(outer: &[DVec2], holes: &[Vec<DVec2>]) -> (Vec<[f64; 2]>, Vec<u32>) {
        let data: Vec<[f64; 2]> = outer
            .iter()
            .chain(holes.iter().flatten())
            .map(|p| p.to_array())
            .collect();
        let mut starts = Vec::new();
        let mut at = outer.len() as u32;
        for h in holes {
            starts.push(at);
            at += h.len() as u32;
        }
        (data, starts)
    }

    /// earcut's own triangles, made counter-clockwise, as [`triangulate`] takes them.
    fn earcut_alone(data: &[[f64; 2]], starts: &[u32]) -> Vec<[u32; 3]> {
        let mut out: Vec<u32> = Vec::new();
        earcut::Earcut::new().earcut(data.iter().copied(), starts, &mut out);
        out.as_chunks::<3>()
            .0
            .iter()
            .map(|t| {
                let p = |i: u32| DVec2::from(data[i as usize]);
                if orient(p(t[0]), p(t[1]), p(t[2])) >= 0.0 {
                    *t
                } else {
                    [t[0], t[2], t[1]]
                }
            })
            .collect()
    }

    fn mismatch_of(data: &[[f64; 2]], starts: &[u32], t: &[[u32; 3]]) -> Vec<((u32, u32), i64)> {
        let canon = canonical_points(data);
        ring_mismatch(&canon, &ring_edges(data, starts, &canon), t)
    }

    #[test]
    fn earcut_leaves_a_t_junction_between_holes_in_line() {
        // The cause of #166, in two dimensions. earcut bridges the right hole to the left one
        // along y = 1 and drops the bridge's ends, (1, 1) and (2, 1), as points in line with
        // their neighbours; one of its triangles then has an edge from (2.5, 1) to (0.5, 1),
        // over both holes' bottom edges and through those two points, which other triangles
        // (the gap between the holes) use. Every point is used and the area is exact, so
        // only the count of edges shows it.
        let (outer, holes) = holes_in_line();
        let (data, starts) = flat_of(&outer, &holes);
        let raw = earcut_alone(&data, &starts);
        assert_eq!(area_deviation(&data, &starts, &raw.concat()), 0.0);
        assert!(meets_rings(&outer, &holes, &raw).is_err());
        // What is left over lies on y = 1 (the long edge and the ring edges it hides), and
        // the two points it runs through are among its ends.
        let left = mismatch_of(&data, &starts, &raw);
        assert!(!left.is_empty());
        for &((p, q), _) in &left {
            assert_eq!(
                (data[p as usize][1], data[q as usize][1]),
                (1.0, 1.0),
                "{left:?}"
            );
        }
        let at: Vec<[f64; 2]> = left
            .iter()
            .flat_map(|&((p, q), _)| [data[p as usize], data[q as usize]])
            .collect();
        assert!(
            at.contains(&[1.0, 1.0]) && at.contains(&[2.0, 1.0]),
            "{left:?}"
        );
        // Mended: the long edge split at both points, two more triangles, nothing else moved.
        let mut t = raw.clone();
        split_edges_through_vertices(&data, &starts, &mut t);
        assert_eq!(t.len(), raw.len() + 2);
        meets_rings(&outer, &holes, &t).unwrap();
        assert_exact_cover(&outer, &holes, &t);
        let kept = raw.iter().filter(|x| t.contains(x)).count();
        assert_eq!(
            kept,
            raw.len() - 1,
            "only the triangle with the long edge is cut"
        );
    }

    #[test]
    fn holes_in_line_triangulate_edge_for_edge() {
        // Through the public entry point: 12 points, 2 holes, so 12 + 2 x 2 - 2 = 14 triangles.
        let (outer, holes) = holes_in_line();
        let t = triangulate(&outer, &holes).unwrap();
        meets_rings(&outer, &holes, &t).unwrap();
        assert_exact_cover(&outer, &holes, &t);
        assert_eq!(t.len(), 14);
        // The same mirrored (the left hole bridged to the right), turned a quarter (holes in
        // line along x), and both holes' tops in line as well.
        let mirror = |r: &[DVec2]| -> Vec<DVec2> {
            r.iter().rev().map(|p| DVec2::new(3.0 - p.x, p.y)).collect()
        };
        let quarter =
            |r: &[DVec2]| -> Vec<DVec2> { r.iter().map(|p| DVec2::new(-p.y, p.x)).collect() };
        for f in [&mirror as &dyn Fn(&[DVec2]) -> Vec<DVec2>, &quarter] {
            let o = f(&outer);
            let hs: Vec<Vec<DVec2>> = holes.iter().map(|h| f(h)).collect();
            let t = triangulate(&o, &hs).unwrap();
            meets_rings(&o, &hs, &t).unwrap();
            assert_exact_cover(&o, &hs, &t);
        }
    }

    /// #166's own face: the front of a 38 x 20 in board (metres, in the face's frame), three
    /// notches 9 x 7 in up from its bottom edge, an 8 x 4 in hole pushed through and a second
    /// one drawn beside it, both 14 in from the bottom.
    #[test]
    fn the_issues_board_face_triangulates_edge_for_edge() {
        let p = |x: f64, y: f64| DVec2::new(x, y);
        let (lo, mid, top) = (-0.254, -0.07620000000000002, 0.254);
        let outer = vec![
            p(-0.4826, lo),
            p(-0.43179999999999996, lo),
            p(-0.43179999999999996, mid),
            p(-0.2032, mid),
            p(-0.20320000000000005, lo),
            p(-0.1778, lo),
            p(-0.1778, mid),
            p(0.05080000000000001, mid),
            p(0.05080000000000001, lo),
            p(0.07619999999999999, lo),
            p(0.07619999999999999, mid),
            p(0.3048, mid),
            p(0.3048, lo),
            p(0.4826, lo),
            p(0.4826, top),
            p(-0.4826, top),
        ];
        let (b, t) = (0.10159999999999997, 0.2032);
        let holes = vec![
            vec![
                p(-0.4191, b),
                p(-0.4191, t),
                p(-0.21589999999999998, t),
                p(-0.21589999999999998, b),
            ],
            vec![
                p(-0.16509999999999997, t),
                p(0.03809999999999997, t),
                p(0.03809999999999997, b),
                p(-0.16509999999999997, b),
            ],
        ];
        let (data, starts) = flat_of(&outer, &holes);
        assert!(meets_rings(&outer, &holes, &earcut_alone(&data, &starts)).is_err());
        let tris = triangulate(&outer, &holes).unwrap();
        meets_rings(&outer, &holes, &tris).unwrap();
        assert_exact_cover(&outer, &holes, &tris);
        assert_eq!(tris.len(), 24 + 2 * 2 - 2);
    }

    #[test]
    fn triangles_that_meet_their_rings_are_left_as_they_are() {
        // Every polygon this file triangulates elsewhere: nothing left over, nothing changed.
        let (o1, h1) = holes_touching_at_a_point();
        let (o2, h2) = far_band();
        let mut sq = rect(1.0, 1.0, 2.0, 2.0);
        sq.reverse();
        let cases: Vec<(Vec<DVec2>, Vec<Vec<DVec2>>)> = vec![
            (rect(0.0, 0.0, 2.0, 1.0), vec![]),
            (rect(0.0, 0.0, 4.0, 4.0), vec![sq]),
            (
                vec![
                    DVec2::new(0.0, 0.0),
                    DVec2::new(1.0, 0.0),
                    DVec2::new(2.0, 0.0),
                    DVec2::new(3.0, 0.0),
                    DVec2::new(3.0, 1.0),
                    DVec2::new(0.0, 1.0),
                ],
                vec![],
            ),
            (o1, h1),
            (o2, vec![h2]),
        ];
        for (outer, holes) in cases {
            let (data, starts) = flat_of(&outer, &holes);
            let t = triangulate(&outer, &holes).unwrap();
            meets_rings(&outer, &holes, &t).unwrap();
            assert_eq!(mismatch_of(&data, &starts, &t), vec![]);
            let mut again = t.clone();
            split_edges_through_vertices(&data, &starts, &mut again);
            assert_eq!(again, t);
        }
    }

    #[test]
    fn a_point_is_split_at_only_on_the_edge_and_only_into_counter_clockwise_pieces() {
        // One triangle (a, b, c) over a ring a, v, b, c: its edge a -> b is left over and v
        // is a point left over.
        let one = |v: [f64; 2], c: [f64; 2]| -> Vec<[u32; 3]> {
            let data = vec![[0.0, 0.0], v, [2.0, 0.0], c];
            let mut t = vec![[0, 2, 3]];
            split_edges_through_vertices(&data, &[], &mut t);
            t
        };
        // On the line, or a hair (1e-12 of a 2 m edge) either side of it: split.
        for y in [0.0, 1e-12, -1e-12] {
            assert_eq!(one([1.0, y], [1.0, 1.0]), vec![[0, 1, 3], [1, 2, 3]], "{y}");
        }
        // A micrometre off it: not on the edge, left as it was.
        assert_eq!(one([1.0, 1e-6], [1.0, 1.0]), vec![[0, 2, 3]]);
        assert_eq!(one([1.0, -1e-6], [1.0, 1.0]), vec![[0, 2, 3]]);
        // At an end or past one: not between the ends.
        assert_eq!(one([2.5, 0.0], [1.0, 1.0]), vec![[0, 2, 3]]);
        assert_eq!(one([-0.5, 0.0], [1.0, 1.0]), vec![[0, 2, 3]]);
        // A sliver whose third corner is nearer the line than v: a piece would turn clockwise,
        // so no fan is cut.
        let data = [[0.0, 0.0], [1.0, 2e-12], [2.0, 0.0], [1.0, 1e-12]];
        let pt = |i: u32| DVec2::from(data[i as usize]);
        assert_eq!(fan_through(&pt, [0, 2, 3], &[0, 2, 3], &[1]), None);
        let data = [[0.0, 0.0], [1.0, -2e-12], [2.0, 0.0], [1.0, 1e-12]];
        let pt = |i: u32| DVec2::from(data[i as usize]);
        assert_eq!(
            fan_through(&pt, [0, 2, 3], &[0, 2, 3], &[1]),
            Some(vec![[0, 1, 3], [1, 2, 3]])
        );
        // Two points on the edge, given out of order: one fan, in order along the edge.
        let data = vec![[0.0, 0.0], [1.5, 0.0], [0.5, 0.0], [2.0, 0.0], [1.0, 1.0]];
        let mut t = vec![[0, 3, 4]];
        split_edges_through_vertices(&data, &[], &mut t);
        assert_eq!(t, vec![[0, 2, 4], [2, 1, 4], [1, 3, 4]]);
    }

    #[test]
    fn the_cheap_count_agrees_with_the_full_one() {
        // Without points at one place, the count on the indices as given is the full count:
        // true exactly when nothing is left over, either winding of every ring.
        let (outer, holes) = holes_in_line();
        let mut sq = rect(1.0, 1.0, 2.0, 2.0);
        sq.reverse();
        let ccw_holes: Vec<Vec<DVec2>> = holes
            .iter()
            .map(|h| h.iter().rev().copied().collect())
            .collect();
        let cw_outer: Vec<DVec2> = outer.iter().rev().copied().collect();
        for (o, h) in [
            (outer.clone(), holes.clone()),
            (outer.clone(), ccw_holes.clone()),
            (cw_outer.clone(), holes.clone()),
            (cw_outer, ccw_holes),
            (rect(0.0, 0.0, 4.0, 4.0), vec![sq]),
            (rect(0.0, 0.0, 2.0, 1.0), vec![]),
        ] {
            let (data, starts) = flat_of(&o, &h);
            let good = triangulate(&o, &h).unwrap();
            assert!(meets_rings_as_given(&data, &starts, &good));
            let raw = earcut_alone(&data, &starts);
            assert_eq!(
                meets_rings_as_given(&data, &starts, &raw),
                mismatch_of(&data, &starts, &raw).is_empty()
            );
            let mut bad = good.clone();
            bad[0] = [bad[0][0], bad[0][2], bad[0][1]];
            assert!(!meets_rings_as_given(&data, &starts, &bad));
        }
        // earcut's in-line triangles: left over on both counts.
        let (data, starts) = flat_of(&outer, &holes);
        assert!(!meets_rings_as_given(
            &data,
            &starts,
            &earcut_alone(&data, &starts)
        ));
        // Two holes touching at a point: the triangles use one copy of it and the ring edges
        // both, so the cheap count says no and the full count, by place, says they meet.
        let (o, h) = holes_touching_at_a_point();
        let (data, starts) = flat_of(&o, &h);
        let t = triangulate(&o, &h).unwrap();
        assert!(!meets_rings_as_given(&data, &starts, &t));
        assert_eq!(mismatch_of(&data, &starts, &t), vec![]);
    }

    #[test]
    fn ring_mismatch_counts_by_place_and_by_the_polygon_side() {
        // Holes given clockwise or counter-clockwise, the outer ring either way: a
        // triangulation that meets them has nothing left over.
        let (outer, holes) = holes_in_line();
        let t = triangulate(&outer, &holes).unwrap();
        let (data, starts) = flat_of(&outer, &holes);
        assert_eq!(mismatch_of(&data, &starts, &t), vec![]);
        let flipped: Vec<Vec<DVec2>> = holes
            .iter()
            .map(|h| h.iter().rev().copied().collect())
            .collect();
        let (d2, s2) = flat_of(&outer, &flipped);
        let t2 = triangulate(&outer, &flipped).unwrap();
        assert_eq!(mismatch_of(&d2, &s2, &t2), vec![]);
        // A triangle the wrong way round is two edges left over each way... in count: each of
        // its edges is off by two.
        let mut bad = t.clone();
        bad[0] = [bad[0][0], bad[0][2], bad[0][1]];
        let left = mismatch_of(&data, &starts, &bad);
        assert_eq!(left.len(), 3);
        assert!(left.iter().all(|e| e.1.abs() == 2), "{left:?}");
        // Two holes touching at a point: the triangles use one copy of it, the ring edges
        // both; counted by place, they meet.
        let (o, h) = holes_touching_at_a_point();
        let (d3, s3) = flat_of(&o, &h);
        let t3 = triangulate(&o, &h).unwrap();
        assert_eq!(mismatch_of(&d3, &s3, &t3), vec![]);
        let canon = canonical_points(&d3);
        assert_eq!(canon[11], 11);
        assert_eq!(
            canon[14], 11,
            "the second copy of the shared point counts as the first"
        );
    }

    #[test]
    fn a_flat_triangle_keeps_the_winding_of_its_neighbours() {
        // The grid property's find (lane 104): a 23 x 11 rectangle scaled by 0.4548 with two
        // holes, the corners (14, 2) of one and (16, 4) of the other on the line through the
        // outer corner (23, 11). earcut gives the flat triangle (14, 2), (23, 11), (16, 4) on
        // that line, wound like every other triangle it gives, so its edges meet theirs.
        // Turned by the sign of its own cross product, which rounding makes negative, it ran
        // the other way: the edge from (14, 2) to (23, 11) twice one way, the mesh not closed.
        let s = 0.4548127553942842;
        let at = |x: f64, y: f64| DVec2::new(x * s, y * s);
        let outer = vec![at(0.0, 0.0), at(23.0, 0.0), at(23.0, 11.0), at(0.0, 11.0)];
        let holes = vec![
            vec![at(12.0, 4.0), at(16.0, 4.0), at(16.0, 5.0), at(12.0, 5.0)],
            vec![at(8.0, 1.0), at(14.0, 1.0), at(14.0, 2.0), at(8.0, 2.0)],
        ];
        let (data, starts) = flat_of(&outer, &holes);
        let mut raw: Vec<u32> = Vec::new();
        earcut::Earcut::new().earcut(data.iter().copied(), &starts, &mut raw);
        let raw: Vec<[u32; 3]> = raw.as_chunks::<3>().0.to_vec();
        let flat = raw
            .iter()
            .copied()
            .find(|t| t.contains(&10) && t.contains(&2) && t.contains(&5))
            .expect("earcut's flat triangle");
        let naive = |t: &[u32; 3]| {
            let (a, b, c) = (
                data[t[0] as usize],
                data[t[1] as usize],
                data[t[2] as usize],
            );
            (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        };
        // Each turned by its own sign, as before: the flat one comes out the wrong way round.
        let one_by_one: Vec<[u32; 3]> = raw
            .iter()
            .map(|t| {
                if naive(t) >= 0.0 {
                    *t
                } else {
                    [t[0], t[2], t[1]]
                }
            })
            .collect();
        assert!(meets_rings(&outer, &holes, &one_by_one).is_err());
        // All turned one way: they meet the rings, and that is what triangulate returns.
        let t = triangulate(&outer, &holes).unwrap();
        meets_rings(&outer, &holes, &t).unwrap();
        let turned = naive(&raw[0]) < 0.0;
        let want: Vec<[u32; 3]> = raw
            .iter()
            .map(|t| if turned { [t[0], t[2], t[1]] } else { *t })
            .collect();
        assert_eq!(t, want);
        assert!(t.contains(&if turned {
            [flat[0], flat[2], flat[1]]
        } else {
            flat
        }));
        assert!(area_deviation(&data, &starts, &t.concat()) <= 1e-15);
    }

    /// A rectangle `w` x `h` cells with rectangular holes from `cells` (wrapped onto the grid,
    /// kept one cell clear of the border and of each other), every corner placed by `at`.
    fn grid_polygon(
        w: u32,
        h: u32,
        cells: &[(u32, u32, u32, u32)],
        at: impl Fn(u32, u32) -> DVec2,
        clockwise: bool,
    ) -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let mut kept: Vec<(u32, u32, u32, u32)> = Vec::new();
        for &(x, y, cw, ch) in cells {
            let (x0, y0) = (x % w, y % h);
            let (x1, y1) = (x0 + cw, y0 + ch);
            if x0 < 1 || y0 < 1 || x1 + 1 > w || y1 + 1 > h {
                continue;
            }
            if kept
                .iter()
                .any(|&(a0, b0, a1, b1)| x0 <= a1 && a0 <= x1 && y0 <= b1 && b0 <= y1)
            {
                continue;
            }
            kept.push((x0, y0, x1, y1));
        }
        let outer = vec![at(0, 0), at(w, 0), at(w, h), at(0, h)];
        let holes = kept
            .iter()
            .map(|&(x0, y0, x1, y1)| {
                let mut r = vec![at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
                if clockwise {
                    r.reverse();
                }
                r
            })
            .collect();
        (outer, holes)
    }

    proptest! {
        /// Lane 104 (#166): a rectangle with up to five rectangular holes on a whole-number
        /// grid (so their edges fall in line), scaled by a power of two from 1/1024 to 16,
        /// moved by whole units up to 5 km either way, turned by a quarter turn or none,
        /// mirrored or not, the holes given either way round. Every coordinate is then a
        /// short binary fraction, so every difference and product earcut and the mend work
        /// with is exact, and the triangles must meet the rings edge for edge, cover the
        /// polygon exactly and have no clockwise triangle (a flat one, all three corners on
        /// a line, is allowed). Scales that are not powers of two, moves by fractions and
        /// turns by any angle are the next property's.
        #[test]
        fn holes_on_a_grid_meet_their_rings_where_the_arithmetic_is_exact(
            w in 4u32..=24, h in 4u32..=24,
            cells in proptest::collection::vec((0u32..24, 0u32..24, 1u32..=6, 1u32..=6), 1..=5),
            k in 0i32..=14,
            fx in prop_oneof![Just(0i32), Just(700), -5000i32..=5000],
            fy in prop_oneof![Just(0i32), Just(-700), -5000i32..=5000],
            quarter in 0u8..4,
            mirror in any::<bool>(),
            clockwise in any::<bool>(),
        ) {
            let scale = 2f64.powi(k - 10);
            let at = |x: u32, y: u32| -> DVec2 {
                let (mut px, mut py) = (x as f64 * scale, y as f64 * scale);
                for _ in 0..quarter {
                    (px, py) = (-py, px);
                }
                if mirror {
                    px = -px;
                }
                DVec2::new(px + fx as f64, py + fy as f64)
            };
            let (outer, holes) = grid_polygon(w, h, &cells, at, clockwise);
            let t = triangulate(&outer, &holes).map_err(|e| TestCaseError::fail(e.to_string()))?;
            meets_rings(&outer, &holes, &t).map_err(TestCaseError::fail)?;
            let (data, starts) = flat_of(&outer, &holes);
            let dev = area_deviation(&data, &starts, &t.concat());
            prop_assert!(dev <= 1e-12, "deviation {:e}", dev);
            let all: Vec<DVec2> = data.iter().map(|&q| DVec2::from(q)).collect();
            for tr in &t {
                prop_assert!(
                    orient(all[tr[0] as usize], all[tr[1] as usize], all[tr[2] as usize]) >= 0.0,
                    "a clockwise triangle {:?}", tr
                );
            }
        }

        /// Lane 104: the same grids scaled by any factor from 1 mm to 10 (and by 1 in and
        /// 1/2 in), moved by any amount up to 5 km and turned by any angle or none. Here
        /// rounding puts corners that are in line on the grid only nearly in line. Lane 104
        /// could not ask that the triangles meet the rings here (about one polygon in a few
        /// million of these was open in its review; the one it pinned is
        /// `corners_in_line_only_to_rounding_meet_their_rings`); since lane 105 it does, and
        /// still what it asked of them before: no error; the area within 1e-5 of the
        /// polygon's (the area check allows 1e-9, and each split of lane 104's moves at most
        /// the sliver between a point within 1e-9 of an edge's length, or 64 units in the
        /// last place, of the edge and the edge itself, which on these grids, edges at most
        /// 34 cells long, a polygon at least 12 cells, at most 24 points, comes to under
        /// 4e-6); every corner used by a triangle (at its place); and no triangle clockwise
        /// by more than 1e-6 of the polygon's area (one that was would overlap others by that
        /// much, past the area check).
        #[test]
        fn holes_on_a_scaled_moved_or_turned_grid_triangulate(
            w in 4u32..=24, h in 4u32..=24,
            cells in proptest::collection::vec((0u32..24, 0u32..24, 1u32..=6, 1u32..=6), 1..=5),
            scale in prop_oneof![Just(0.0254), Just(0.0127), 1e-3..10.0f64],
            far in prop_oneof![Just(0.0), Just(700.0), -5000.0..5000.0f64],
            turn in prop_oneof![Just(0.0), 0.0..std::f64::consts::TAU],
            clockwise in any::<bool>(),
        ) {
            let (c, s) = (turn.cos(), turn.sin());
            let at = |x: u32, y: u32| -> DVec2 {
                let q = DVec2::new(x as f64 * scale, y as f64 * scale);
                DVec2::new(far, -far) + if turn == 0.0 { q } else { DVec2::new(c * q.x - s * q.y, s * q.x + c * q.y) }
            };
            let (outer, holes) = grid_polygon(w, h, &cells, at, clockwise);
            let t = triangulate(&outer, &holes).map_err(|e| TestCaseError::fail(e.to_string()))?;
            meets_rings(&outer, &holes, &t).map_err(TestCaseError::fail)?;
            let (data, starts) = flat_of(&outer, &holes);
            let dev = area_deviation(&data, &starts, &t.concat());
            prop_assert!(dev <= 1e-5, "deviation {:e}", dev);
            let canon = canonical_points(&data);
            let used: std::collections::BTreeSet<u32> =
                t.iter().flatten().map(|&i| canon[i as usize]).collect();
            for (i, &c) in canon.iter().enumerate() {
                prop_assert!(used.contains(&c), "corner {} unused", i);
            }
            let area = polygon_area2(&data, &starts).abs();
            for tr in &t {
                let a2 = area2(data[tr[0] as usize], data[tr[1] as usize], data[tr[2] as usize]);
                prop_assert!(a2 >= -1e-6 * area, "triangle {:?} clockwise by {:e} of {:e}", tr, a2, area);
            }
        }
    }

    /// The grid of lane 104's known limit (found in review of lane 104 at
    /// PROPTEST_CASES=2,000,000): 14 x 18 cells with three holes, (2, 5)-(7, 11),
    /// (8, 6)-(11, 7) and (9, 11)-(11, 12), every corner placed by `at`. Points 0 to 3 are the
    /// outer ring, 4 to 7, 8 to 11 and 12 to 15 the holes, each from its lower left corner
    /// counter-clockwise; so 7 (2, 11), 6 (7, 11), 12 (9, 11) and 13 (11, 11) lie on the grid
    /// line y = 11, the first hole's top and the third hole's bottom.
    fn the_limit_grid(at: impl Fn(u32, u32) -> DVec2) -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let cells = [(16, 5, 5, 6), (8, 6, 3, 1), (23, 11, 2, 1)];
        let (outer, holes) = grid_polygon(14, 18, &cells, at, false);
        assert_eq!(holes.len(), 3);
        (outer, holes)
    }

    /// The limit grid scaled by 1 in and turned 0.383 rad: corners in line on the grid are in
    /// line only to rounding.
    fn the_limit_grid_turned() -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let (scale, turn) = (0.0254, 0.38313401857711266f64);
        let (c, s) = (turn.cos(), turn.sin());
        the_limit_grid(|x, y| {
            let q = DVec2::new(x as f64 * scale, y as f64 * scale);
            DVec2::new(c * q.x - s * q.y, s * q.x + c * q.y)
        })
    }

    /// Lane 104's known limit, mended (lane 105, #168). earcut gives a flat triangle along
    /// the line y = 11 of the grid, (13, 7, 6): its corners in line to rounding (twice its
    /// area 1.0e-18 m2, twice the polygon's 0.28 m2), its long edge 13 -> 7 running through
    /// corner 12. Lane 104's mend would split that edge at 12 into a fan from 6, but the
    /// piece (13, 12, 6) has `orient` exactly 0, so it refused, and the triangles did not
    /// meet (the edges 7 -> 12 and 13 -> 7 left over, and the third hole's edge 13 -> 12,
    /// the polygon on its left, matched by none). Now the flat
    /// triangle is dropped and the two triangles beside the line split where it runs past
    /// a corner: 19 triangles become 20, every one strictly counter-clockwise.
    #[test]
    fn corners_in_line_only_to_rounding_meet_their_rings() {
        let (outer, holes) = the_limit_grid_turned();
        let (data, starts) = flat_of(&outer, &holes);
        let pt = |i: u32| DVec2::from(data[i as usize]);
        let raw = earcut_alone(&data, &starts);
        assert_eq!(raw.len(), 19);
        assert!(raw.contains(&[13, 7, 6]), "{raw:?}");
        assert!(is_flat(&pt, [13, 7, 6]));
        assert!(orient(pt(13), pt(7), pt(6)).abs() < 1e-17);
        // Lane 104's mend alone: the fan through 12 refused for its flat piece, the face open.
        assert_eq!(
            fan_through(&pt, [13, 7, 6], &[13, 7, 6], &[7, 12, 13]),
            None
        );
        assert_eq!(orient(pt(13), pt(12), pt(6)), 0.0);
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &starts, &canon);
        let mut lane104 = raw.clone();
        fan_passes(&data, &canon, &rings, &mut lane104);
        assert_eq!(lane104, raw, "lane 104's passes cut nothing here");
        assert_eq!(
            mismatch_of(&data, &starts, &raw),
            vec![((7, 12), 1), ((7, 13), -1), ((12, 13), 1)]
        );
        // Now: the triangles meet the rings, cover the polygon and are all counter-clockwise.
        let t = triangulate(&outer, &holes).unwrap();
        meets_rings(&outer, &holes, &t).unwrap();
        assert_exact_cover(&outer, &holes, &t);
        assert_eq!(t.len(), 20);
        assert!(!t.contains(&[13, 7, 6]));
        assert_eq!(t.iter().filter(|x| raw.contains(x)).count(), 19 - 3);
    }

    /// The same triangles on the grid itself, where the arithmetic is exact (lane 105): the
    /// flat triangle (13, 7, 6) is exactly flat, lane 104's passes refuse the piece
    /// (13, 12, 6) as before, and the second stage drops it and splits the triangles beside
    /// the line, (12, 3, 7) at 6 and the one below the line at 12.
    #[test]
    fn a_flat_triangle_along_a_line_is_dropped_and_its_neighbours_split() {
        let (outer, holes) = the_limit_grid(|x, y| DVec2::new(x as f64, y as f64));
        let (data, starts) = flat_of(&outer, &holes);
        let pt = |i: u32| DVec2::from(data[i as usize]);
        let (o2, h2) = the_limit_grid_turned();
        let (d2, s2) = flat_of(&o2, &h2);
        let raw = earcut_alone(&d2, &s2);
        assert_eq!(orient(pt(13), pt(7), pt(6)), 0.0);
        assert!(raw.iter().filter(|t| **t != [13, 7, 6]).all(|t| orient(
            pt(t[0]),
            pt(t[1]),
            pt(t[2])
        ) > 0.0));
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &starts, &canon);
        let mut lane104 = raw.clone();
        fan_passes(&data, &canon, &rings, &mut lane104);
        assert!(!ring_edges_unmet(&canon, &rings, &lane104).is_empty());
        let mended = drop_flat_and_mend(&data, &starts, &canon, &rings, &lane104).unwrap();
        meets_rings(&outer, &holes, &mended).unwrap();
        assert_exact_cover(&outer, &holes, &mended);
        assert!(!mended.contains(&[13, 7, 6]) && !mended.contains(&[12, 3, 7]));
        assert!(mended.contains(&[7, 6, 3]) && mended.contains(&[6, 12, 3]));
        let mut t = raw.clone();
        split_edges_through_vertices(&data, &starts, &mut t);
        assert_eq!(t, mended);
    }

    /// The same flat triangle given twice, once each way round (lane 105): counted one way
    /// less the other, as lane 104 counted, its edges come to nothing, so the triangles
    /// seemed to meet the rings, but each of its edges is a triangle edge three times, and
    /// in a solid's mesh that is not a closed manifold. A 2 x 1 rectangle with a corner on
    /// its bottom edge, its three triangles, and the flat triangle (0, 1, 2) both ways.
    #[test]
    fn a_flat_triangle_given_both_ways_round_is_seen_and_dropped() {
        let data = vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [2.0, 1.0], [0.0, 1.0]];
        let good = vec![[0, 1, 4], [1, 2, 3], [1, 3, 4]];
        let mut t = good.clone();
        t.extend([[0, 1, 2], [0, 2, 1]]);
        assert_eq!(mismatch_of(&data, &[], &t), vec![]);
        assert!(!meets_rings_as_given(&data, &[], &t));
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[], &canon);
        // Its edges along the bottom are ring edges used three times; its long edge 0 - 2,
        // once each way, passes even the exact count.
        assert_eq!(ring_edges_unmet(&canon, &rings, &t), vec![(0, 1), (1, 2)]);
        split_edges_through_vertices(&data, &[], &mut t);
        assert_eq!(t, good);
        assert!(meets_rings_as_given(&data, &[], &good));
    }

    /// A polygon as the reused generator of lane 105's review wrote it: rings separated by
    /// " | ", the outer first ("O ..."), then the holes ("H ..."), each point the bits of its
    /// two coordinates in hex.
    fn from_bits(s: &str) -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let ring = |r: &str| -> Vec<DVec2> {
            r[2..]
                .split(';')
                .map(|c| {
                    let (x, y) = c.split_once(',').unwrap();
                    let f = |h: &str| f64::from_bits(u64::from_str_radix(h, 16).unwrap());
                    DVec2::new(f(x), f(y))
                })
                .collect()
        };
        let mut rings = s.split(" | ").map(ring);
        let outer = rings.next().unwrap();
        (outer, rings.collect())
    }

    /// What `triangulate` gave before lane 105: earcut's triangles turned one way, every
    /// corner covered, and lane 104's passes.
    fn lane104_triangles(outer: &[DVec2], holes: &[Vec<DVec2>]) -> Vec<[u32; 3]> {
        let (data, starts) = flat_of(outer, holes);
        let mut out: Vec<u32> = Vec::new();
        earcut::Earcut::new().earcut(data.iter().copied(), &starts, &mut out);
        let cross = |t: &[u32; 3]| {
            let p = t.map(|i| data[i as usize]);
            (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0])
        };
        let chunks = out.as_chunks::<3>().0;
        let turn = chunks.iter().map(cross).sum::<f64>() < 0.0;
        let mut t: Vec<[u32; 3]> = chunks
            .iter()
            .map(|t| if turn { [t[0], t[2], t[1]] } else { *t })
            .collect();
        cover_all_vertices(&data, &mut t);
        let canon = canonical_points(&data);
        fan_passes(&data, &canon, &ring_edges(&data, &starts, &canon), &mut t);
        t
    }

    /// Open before lane 105 and mended now: the triangles meet the rings, pass the area
    /// check, use every corner, and every one is counter-clockwise or flat to rounding
    /// (earcut's own flat triangles, where they meet their neighbours, stay).
    fn assert_mended_now(outer: &[DVec2], holes: &[Vec<DVec2>]) {
        let (data, starts) = flat_of(outer, holes);
        let pt = |i: u32| DVec2::from(data[i as usize]);
        let before = lane104_triangles(outer, holes);
        assert!(meets_rings(outer, holes, &before).is_err());
        let t = triangulate(outer, holes).unwrap();
        // The mend makes no flat triangle of its own: the new ones are strictly
        // counter-clockwise and not flat to rounding.
        for x in t.iter().filter(|x| !before.contains(x)) {
            assert!(
                orient(pt(x[0]), pt(x[1]), pt(x[2])) > 0.0 && !is_flat(&pt, *x),
                "{x:?}"
            );
        }
        meets_rings(outer, holes, &t).unwrap();
        let dev = area_deviation(&data, &starts, &t.concat());
        assert!(dev <= MAX_AREA_DEVIATION, "deviation {dev:e}");
        let canon = canonical_points(&data);
        let used: std::collections::BTreeSet<u32> =
            t.iter().flatten().map(|&i| canon[i as usize]).collect();
        assert!(canon.iter().all(|c| used.contains(c)));
        for &x in &t {
            assert!(
                orient(pt(x[0]), pt(x[1]), pt(x[2])) > 0.0 || is_flat(&pt, x),
                "{x:?}"
            );
        }
    }

    /// Lane 105: a rectangle with its edges' midpoints as corners and a hole with corners
    /// along its edges, turned by an arbitrary angle and 5.6 km from the frame's origin
    /// (found by the reused generator; 20 points). Open before, met now.
    #[test]
    fn corners_in_line_only_to_rounding_meet_their_rings_5_km_out() {
        let (outer, holes) = from_bits(
            "O 40b2eb75a877d50b,c0a724ee5f8b9c76;40b2eb0731fa0336,c0a72614fa67dc7f;40b2ea98bb7c3160,c0a7273b95441c89;40b2ecab056f0b0b,c0a72a56ea679cef;40b2eebd4f61e4b6,c0a72d723f8b1d55;40b2ef2bc5dfb68b,c0a72c4ba4aedd4c;40b2ef9a3c5d8860,c0a72b2509d29d42;40b2ed87f26aaeb6,c0a72809b4af1cdc \
             | H 40b2ed45ab526402,c0a728ba78001015;40b2ed20d9287366,c0a7291cab9ed018;40b2ecfc06fe82ca,c0a7297edf3d901b;40b2ecd734d4922d,c0a729e112dc501f;40b2ec4db95cb88f,c0a72912e057d97f;40b2ebc43de4def1,c0a72844add362e0;40b2eb3ac26d0553,c0a727767b4eec41;40b2eb5f9496f5f0,c0a7271447b02c3e;40b2eb8466c0e68c,c0a726b214116c3b;40b2eba938ead728,c0a7264fe072ac37;40b2ec32b462b0c6,c0a7271e12f722d7;40b2ecbc2fda8a64,c0a727ec457b9976",
        );
        assert!(outer[0].x > 4800.0 && outer[0].y < -2900.0);
        assert_mended_now(&outer, &holes);
    }

    /// Lane 105: a triangular hole with a corner on the outline (holes touching the outline
    /// at a point), the whole a tenth of a millimetre across and turned by an arbitrary
    /// angle (found by the reused generator; 8 points). Open before, met now.
    #[test]
    fn corners_in_line_only_to_rounding_meet_their_rings_a_tenth_of_a_millimetre_across() {
        let (outer, holes) = from_bits(
            "O bedf803471a78ebe,3ee98c2c8054e96c;bf11101c683ac2a7,3f1bad3035b15235;bf1bb52ef308ce94,3f151d2548ae69cd;bf054a25159c17da,befa402bb40ba19f;0000000000000000,0000000000000000 \
             | H bedf803471a78ebe,3ee98c2c8054e96c;bef4a6235c945866,3ed398248f02441a;bef5a424af7773f4,3ef00a1c58002aba",
        );
        let ext = outer.iter().fold(0.0f64, |m, p| m.max(p.length()));
        assert!(ext < 1.4e-4 && ext > 1e-4, "{ext}");
        assert_mended_now(&outer, &holes);
    }

    /// A triangle with two corners at one place (two holes touching there) is flat too (lane
    /// 105): its edges to the third corner run there and back, so it covers nothing and the
    /// net count cannot see it, while each of those edges is then used once more each way.
    /// It is dropped like any flat triangle, and the triangles are as they were.
    #[test]
    fn a_triangle_with_two_corners_at_one_place_is_dropped() {
        let outer = rect(-2.0, -2.0, 4.0, 4.0);
        let holes = vec![
            vec![
                DVec2::new(0.0, 0.0),
                DVec2::new(-0.5, 1.0),
                DVec2::new(0.5, 1.0),
            ],
            vec![
                DVec2::new(0.0, 0.0),
                DVec2::new(0.5, -1.0),
                DVec2::new(-0.5, -1.0),
            ],
        ];
        let (data, starts) = flat_of(&outer, &holes);
        let good = triangulate(&outer, &holes).unwrap();
        meets_rings(&outer, &holes, &good).unwrap();
        // An edge of the triangles from the shared point (4, or its copy 7) to a corner x.
        let x = good
            .iter()
            .find_map(|t| (0..3).find_map(|j| [4, 7].contains(&t[j]).then_some(t[(j + 1) % 3])))
            .unwrap();
        let mut t = good.clone();
        t.push([4, 7, x]);
        let pt = |i: u32| DVec2::from(data[i as usize]);
        assert!(is_flat(&pt, [4, 7, x]));
        assert_eq!(mismatch_of(&data, &starts, &t), vec![]);
        assert!(meets_rings(&outer, &holes, &t).is_err());
        split_edges_through_vertices(&data, &starts, &mut t);
        assert_eq!(t, good);
    }

    /// The second stage keeps its result only if the triangles then meet the rings (lane
    /// 105): here a triangle is missing (1, 3, 4) as well, so dropping the flat triangle
    /// (0, 1, 2) does not close the face, and the triangles stay exactly as lane 104's
    /// passes left them, the flat triangle included.
    #[test]
    fn a_mend_that_cannot_close_the_face_changes_nothing() {
        let data = vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [2.0, 1.0], [0.0, 1.0]];
        let given = vec![[0, 1, 4], [1, 2, 3], [0, 1, 2]];
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[], &canon);
        let mut lane104 = given.clone();
        fan_passes(&data, &canon, &rings, &mut lane104);
        assert_eq!(lane104, given);
        assert_eq!(drop_flat_and_mend(&data, &[], &canon, &rings, &given), None);
        let mut t = given.clone();
        split_edges_through_vertices(&data, &[], &mut t);
        assert_eq!(t, given);
    }

    /// The second stage keeps nothing that fails the area check (lane 105). A hexagon cut
    /// into a fan from its corner 1 on the bottom edge, with a flat triangle (0, 1, 2) along
    /// that edge and a triangle given both ways round, (0, 3, 5) and (0, 5, 3), over the fan:
    /// dropping the flat triangle makes the triangles meet the rings, since the pair cancels
    /// edge for edge, but (0, 5, 3) is clockwise and the pair covers its area twice. Without
    /// the area check the stage kept those 7 triangles; with it the face stays as it was.
    #[test]
    fn the_second_stage_keeps_nothing_that_fails_the_area_check() {
        let data = vec![
            [0.0, 0.0],
            [1.0, 0.0],
            [2.0, 0.0],
            [3.0, 1.0],
            [2.0, 2.0],
            [0.0, 2.0],
            [-1.0, 1.0],
        ];
        let given = vec![
            [0, 1, 6],
            [1, 2, 3],
            [1, 3, 4],
            [1, 4, 5],
            [1, 5, 6],
            [0, 1, 2],
            [0, 3, 5],
            [0, 5, 3],
        ];
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[], &canon);
        assert_eq!(drop_flat_and_mend(&data, &[], &canon, &rings, &given), None);
        // What the stage would have had: the rings met, every corner used, the area off.
        let kept: Vec<[u32; 3]> = given.iter().copied().filter(|t| *t != [0, 1, 2]).collect();
        assert!(ring_edges_unmet(&canon, &rings, &kept).is_empty());
        assert!(area_deviation(&data, &[], &kept.concat()) > MAX_AREA_DEVIATION);
        let pt = |i: u32| DVec2::from(data[i as usize]);
        assert!(orient(pt(0), pt(5), pt(3)) < 0.0);
        let mut t = given.clone();
        split_edges_through_vertices(&data, &[], &mut t);
        assert_eq!(t, given);
    }

    /// The second stage never splits into a piece that is itself flat (lane 105): one
    /// triangle (0, 2, 3) whose third corner is 1e-12 off its long edge, a ring corner 1 on
    /// that edge. Split at 1, both pieces would be flat to rounding; the stage refuses the
    /// split, drops the flat triangle, and with nothing left to close the face gives up.
    /// (Lane 104's own passes, which `triangulate` runs first, take that split: this holds
    /// what the second stage makes, not what the face gets.)
    #[test]
    fn the_second_stage_makes_no_flat_triangle() {
        let data = vec![[0.0, 0.0], [2.0, 0.0], [4.0, 0.0], [1.0, 1e-12]];
        let given = vec![[0, 2, 3]];
        let pt = |i: u32| DVec2::from(data[i as usize]);
        let pieces = fan_through(&pt, [0, 2, 3], &[0, 2, 3], &[0, 1, 2, 3]).unwrap();
        assert_eq!(pieces, vec![[0, 1, 3], [1, 2, 3]]);
        assert!(pieces.iter().all(|&p| is_flat(&pt, p)));
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[], &canon);
        assert_eq!(drop_flat_and_mend(&data, &[], &canon, &rings, &given), None);
    }

    /// Both counts are exact both ways (lane 105): a triangle (0, 1, 2) whose edges 0 -> 1
    /// and 1 -> 2, ring edges, are also used back the other way by two triangles with two
    /// corners at one index, (0, 1, 0) and (1, 2, 1), and the edge 2 -> 0 used by none.
    /// Each ring pair then has as many triangle edges its way as ring edges, but one triangle
    /// edge the other way too, which no ring edge calls for: neither count may take that as
    /// met. The triangle alone meets its ring.
    #[test]
    fn a_ring_edge_used_back_the_other_way_is_not_met() {
        let data = vec![[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]];
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[], &canon);
        let bad = vec![[0, 1, 0], [1, 2, 1]];
        assert!(!meets_rings_as_given(&data, &[], &bad));
        assert_eq!(
            ring_edges_unmet(&canon, &rings, &bad),
            vec![(0, 1), (0, 2), (1, 2)]
        );
        assert!(!counts_meet([1, 1, 1, 0]));
        assert!(counts_meet([1, 0, 1, 0]) && counts_meet([2, 0, 2, 0]));
        assert!(meets_rings_as_given(&data, &[], &[[0, 1, 2]]));
    }

    /// The second stage keeps its result only if it uses every corner (lane 105): the
    /// doubled flat triangle of `a_flat_triangle_given_both_ways_round_is_seen_and_dropped`,
    /// and a hole of two points at one place, (1, 0.5), which no ring edge calls for and no
    /// triangle uses. Dropping the flat pair makes the triangles meet the rings, but the hole's
    /// point is left out, so the face stays as it was.
    #[test]
    fn the_second_stage_keeps_nothing_that_leaves_a_corner_out() {
        let data = vec![
            [0.0, 0.0],
            [1.0, 0.0],
            [2.0, 0.0],
            [2.0, 1.0],
            [0.0, 1.0],
            [1.0, 0.5],
            [1.0, 0.5],
        ];
        let good = vec![[0, 1, 4], [1, 2, 3], [1, 3, 4]];
        let mut given = good.clone();
        given.extend([[0, 1, 2], [0, 2, 1]]);
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[5], &canon);
        assert!(ring_edges_unmet(&canon, &rings, &good).is_empty());
        assert_eq!(
            drop_flat_and_mend(&data, &[5], &canon, &rings, &given),
            None
        );
        let mut t = given.clone();
        split_edges_through_vertices(&data, &[5], &mut t);
        assert_eq!(t, given);
    }

    /// The second stage drops only flat triangles that carry an edge left over (lane 105): a
    /// 2 x 1 rectangle with a corner on its bottom edge, the flat triangle (1, 2, 0) along that
    /// edge meeting its neighbour (0, 2, 3) edge for edge, and a triangle with two corners at
    /// one index, (3, 4, 3), whose edges along the top leave it over. Only (3, 4, 3) goes;
    /// the flat triangle that meets its neighbours stays, and nothing is split.
    #[test]
    fn a_flat_triangle_that_meets_its_neighbours_is_kept_by_the_second_stage() {
        let data = vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [2.0, 1.0], [0.0, 1.0]];
        let good = vec![[1, 2, 0], [0, 2, 3], [0, 3, 4]];
        let pt = |i: u32| DVec2::from(data[i as usize]);
        assert!(is_flat(&pt, [1, 2, 0]));
        let mut t = good.clone();
        t.push([3, 4, 3]);
        let canon = canonical_points(&data);
        let rings = ring_edges(&data, &[], &canon);
        assert!(ring_edges_unmet(&canon, &rings, &good).is_empty());
        assert_eq!(ring_edges_unmet(&canon, &rings, &t), vec![(3, 4)]);
        split_edges_through_vertices(&data, &[], &mut t);
        assert_eq!(t, good);
    }

    /// A point is on an edge only strictly between its ends (lane 104's rule, which the
    /// second stage's test of a flat triangle shares): an end of the edge is not on it.
    #[test]
    fn an_end_of_an_edge_is_not_on_it() {
        let (a, b) = (DVec2::new(0.0, 0.0), DVec2::new(2.0, 0.0));
        assert!(on_edge(a, b, DVec2::new(1.0, 0.0)));
        assert!(!on_edge(a, b, a) && !on_edge(a, b, b));
        assert!(!on_edge(a, b, DVec2::new(2.0, 1e-13)));
    }

    #[test]
    fn the_third_edge_of_a_triangle_is_mended_too() {
        // The left-over edge a -> b as the triangle's first, second and third edge: the scan
        // must look at all three (a scan of two left the third open).
        let data = vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [1.0, 1.0]];
        for t in [[0u32, 2, 3], [3, 0, 2], [2, 3, 0]] {
            let mut tris = vec![t];
            split_edges_through_vertices(&data, &[], &mut tris);
            assert_eq!(mismatch_of(&data, &[], &tris), vec![], "{t:?}: {tris:?}");
            assert_eq!(tris.len(), 2, "{t:?}");
        }
    }

    #[test]
    fn a_split_that_leaves_an_edge_over_is_followed_by_another_pass() {
        // One triangle a, b, c with a point on a -> b and another on b -> c. The first pass
        // cuts the triangle at the first point only; the piece it leaves still has the second
        // edge over, which the next pass cuts. One pass alone left it open.
        let data = vec![[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [1.5, 1.0], [1.0, 2.0]];
        let mut tris = vec![[0u32, 2, 4]];
        split_edges_through_vertices(&data, &[], &mut tris);
        assert_eq!(mismatch_of(&data, &[], &tris), vec![]);
        assert_eq!(tris, vec![[0, 1, 4], [2, 3, 1], [3, 4, 1]]);
    }

    #[test]
    fn a_point_at_minus_zero_is_the_point_at_zero() {
        // Two holes touching at the origin, one of them giving it as (-0.0, 0.0): a
        // coordinate worked out as a product with a negative zero can come out so. The two
        // copies are one point, so the triangles meet the rings counted by place.
        let outer = rect(-2.0, -2.0, 4.0, 4.0);
        let holes = vec![
            vec![
                DVec2::new(0.0, 0.0),
                DVec2::new(-0.5, 1.0),
                DVec2::new(0.5, 1.0),
            ],
            vec![
                DVec2::new(-0.0, 0.0),
                DVec2::new(0.5, -1.0),
                DVec2::new(-0.5, -1.0),
            ],
        ];
        let (data, starts) = flat_of(&outer, &holes);
        let canon = canonical_points(&data);
        assert_eq!(canon[7], 4, "(-0.0, 0.0) is the same point as (0.0, 0.0)");
        let t = triangulate(&outer, &holes).unwrap();
        meets_rings(&outer, &holes, &t).unwrap();
        assert_eq!(mismatch_of(&data, &starts, &t), vec![]);
    }

    #[test]
    fn interior_point_avoids_holes_and_notches() {
        let outer = rect(0.0, 0.0, 4.0, 4.0);
        let mut hole = rect(1.0, 1.0, 2.0, 2.0);
        hole.reverse();
        let p = interior_point(&outer, std::slice::from_ref(&hole)).unwrap();
        let inside_outer = p.x > 0.0 && p.x < 4.0 && p.y > 0.0 && p.y < 4.0;
        let inside_hole = p.x > 1.0 && p.x < 3.0 && p.y > 1.0 && p.y < 3.0;
        assert!(inside_outer && !inside_hole, "{p}");
        // U shape: the notch is not inside.
        let u = vec![
            DVec2::new(0.0, 0.0),
            DVec2::new(3.0, 0.0),
            DVec2::new(3.0, 3.0),
            DVec2::new(2.0, 3.0),
            DVec2::new(2.0, 1.0),
            DVec2::new(1.0, 1.0),
            DVec2::new(1.0, 3.0),
            DVec2::new(0.0, 3.0),
        ];
        let p = interior_point(&u, &[]).unwrap();
        assert!(
            !(p.x > 1.0 && p.x < 2.0 && p.y > 1.0),
            "{p} is in the notch"
        );
        assert!(interior_point(&[DVec2::ZERO, DVec2::X], &[]).is_none());
    }

    proptest! {
        #[test]
        fn rect_area_preserved(x in -100.0..100.0f64, y in -100.0..100.0f64, w in 0.001..50.0f64, h in 0.001..50.0f64) {
            let r = rect(x, y, w, h);
            let t = triangulate(&r, &[]).unwrap();
            let area: f64 = t.iter().map(|t| tri_area(&r, t)).sum();
            prop_assert!((area - w * h).abs() <= 1e-9 * (w * h).max(1.0));
        }
    }

    /// A small fixed-seed generator (splitmix64), so the cases are the same on every run.
    struct Rng(u64);

    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            z ^ (z >> 31)
        }

        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }

        fn unit(&mut self) -> f64 {
            (self.next() >> 11) as f64 / (1u64 << 53) as f64
        }

        fn range(&mut self, lo: f64, hi: f64) -> f64 {
            lo + (hi - lo) * self.unit()
        }
    }

    /// A count of corners: mostly a few, sometimes some hundreds, now and then up to `most`.
    fn corners(r: &mut Rng, most: u64) -> usize {
        (match r.below(100) {
            0..70 => 3 + r.below(14),
            70..95 => 17 + r.below(184),
            _ => 201 + r.below(most.max(202) - 200),
        }) as usize
    }

    /// A ring of `n` corners at sorted random angles round `c`, each at a radius between
    /// `inner` and 1 times `radius` (1 and 1: convex), counter-clockwise.
    fn round_ring(r: &mut Rng, c: DVec2, radius: f64, n: usize, inner: f64) -> Vec<DVec2> {
        let mut a: Vec<f64> = (0..n)
            .map(|_| r.range(0.0, std::f64::consts::TAU))
            .collect();
        a.sort_by(f64::total_cmp);
        a.into_iter()
            .map(|t| c + radius * r.range(inner, 1.0) * DVec2::new(t.cos(), t.sin()))
            .collect()
    }

    /// A regular ring of `n` corners round `c`, turned by `turn`, counter-clockwise.
    fn regular(c: DVec2, radius: f64, n: usize, turn: f64) -> Vec<DVec2> {
        (0..n)
            .map(|k| {
                let t = turn + std::f64::consts::TAU * k as f64 / n as f64;
                c + radius * DVec2::new(t.cos(), t.sin())
            })
            .collect()
    }

    /// One face of kind `kind` for the comparison of old against new (lane 116), at most
    /// `most` corners a ring: convex (0) and concave (1) rings; holes, 1 to 50 of them, some
    /// in line (2); holes touching the outer ring or each other at a corner (3); corners in
    /// line (4) and in line only to rounding (5); slivers (6); spikes and repeated corners (7);
    /// refused and degenerate input (8); sizes near and past the limits of the exact product
    /// split (9). Then, but for kind 9, a size of 1e-3, 1 or 1e3, a place near the origin or
    /// kilometres from it, either winding of every ring and any first corner.
    fn lane116_face(r: &mut Rng, kind: u64, most: u64) -> (Vec<DVec2>, Vec<Vec<DVec2>>) {
        let p = DVec2::new;
        let (mut outer, mut holes): (Vec<DVec2>, Vec<Vec<DVec2>>) = match kind {
            0 | 1 => {
                let n = corners(r, most);
                let inner = if kind == 0 { 1.0 } else { 0.2 };
                (round_ring(r, DVec2::ZERO, 1.0, n, inner), vec![])
            }
            2 => {
                let k = 1 + r.below(50) as usize;
                let g = (k as f64).sqrt().ceil() as usize;
                let cell = 8.0 / g as f64;
                let outer = if r.below(2) == 0 {
                    rect(-5.0, -5.0, 10.0, 10.0)
                } else {
                    regular(DVec2::ZERO, 7.5, 4 + r.below(60) as usize, r.unit())
                };
                let square = r.below(2) == 0;
                let holes = (0..k)
                    .map(|i| {
                        let c = p(
                            -4.0 + cell * ((i % g) as f64 + 0.5),
                            -4.0 + cell * ((i / g) as f64 + 0.5),
                        );
                        if square {
                            // In a row, their bottom edges on one line (#166).
                            rect(c.x - cell / 4.0, c.y - cell / 4.0, cell / 2.0, cell / 3.0)
                        } else {
                            let n = [3, 4, 6, 8, 12, 24][r.below(6) as usize];
                            regular(c, cell * r.range(0.1, 0.35), n, r.unit())
                        }
                    })
                    .collect();
                (outer, holes)
            }
            3 => {
                let t = p(r.range(-0.5, 0.5), r.range(-0.5, 0.5));
                match r.below(3) {
                    // A hole touching the outer ring at its corner.
                    0 => (
                        rect(0.0, 0.0, 4.0, 4.0),
                        vec![vec![
                            p(0.0, 0.0),
                            p(1.0, r.range(1.5, 2.5)),
                            p(r.range(1.5, 2.5), 1.0),
                        ]],
                    ),
                    // Two holes touching each other at a corner (#168's rings).
                    1 => (
                        rect(-3.0, -3.0, 6.0, 6.0),
                        vec![
                            vec![
                                t,
                                t + p(1.0, r.range(0.2, 1.0)),
                                t + p(r.range(0.2, 1.0), 1.0),
                            ],
                            vec![
                                t,
                                t - p(1.0, r.range(0.2, 1.0)),
                                t - p(r.range(0.2, 1.0), 1.0),
                            ],
                        ],
                    ),
                    // A fan of holes round one corner they all share.
                    _ => {
                        let n = 3 + r.below(5) as usize;
                        let holes = (0..n)
                            .map(|i| {
                                let a = std::f64::consts::TAU * i as f64 / n as f64;
                                let b = a + std::f64::consts::TAU / n as f64 * 0.6;
                                vec![
                                    t,
                                    t + 2.0 * p(a.cos(), a.sin()),
                                    t + 2.0 * p(b.cos(), b.sin()),
                                ]
                            })
                            .collect();
                        (rect(-3.0, -3.0, 6.0, 6.0), holes)
                    }
                }
            }
            4 | 5 => {
                // A board with points on its edges (an edge split where a neighbour meets
                // it) and two or more holes with their bottom edges in line.
                let mut outer = vec![p(0.0, 0.0)];
                for (a, b) in [
                    (p(0.0, 0.0), p(24.0, 0.0)),
                    (p(24.0, 0.0), p(24.0, 12.0)),
                    (p(24.0, 12.0), p(0.0, 12.0)),
                    (p(0.0, 12.0), p(0.0, 0.0)),
                ] {
                    let k = r.below(4);
                    let mut f: Vec<f64> = (0..k).map(|_| (1 + r.below(15)) as f64 / 16.0).collect();
                    f.sort_by(f64::total_cmp);
                    f.dedup();
                    outer.extend(f.iter().map(|&s| a + (b - a) * s));
                    outer.push(b);
                }
                outer.pop();
                let n = 2 + r.below(4) as usize;
                let holes = (0..n)
                    .map(|i| rect(2.0 + 4.0 * i as f64, 2.0, 3.0, 2.0 + i as f64))
                    .collect();
                let (mut outer, mut holes): (Vec<DVec2>, Vec<Vec<DVec2>>) = (outer, holes);
                if kind == 5 {
                    // Turned by an angle that is not a quarter turn: in line only to rounding.
                    let (s, c) = r.range(0.01, 1.5).sin_cos();
                    let turn = |q: DVec2| p(c * q.x - s * q.y, s * q.x + c * q.y);
                    outer = outer.into_iter().map(turn).collect();
                    holes = holes
                        .into_iter()
                        .map(|h| h.into_iter().map(turn).collect())
                        .collect();
                }
                (outer, holes)
            }
            6 => {
                let w = 10f64.powi(-(3 + r.below(10) as i32));
                let l = r.range(1.0, 10.0);
                if r.below(2) == 0 {
                    (vec![p(0.0, 0.0), p(l, w * r.unit()), p(0.0, w)], vec![])
                } else {
                    (
                        vec![
                            p(0.0, 0.0),
                            p(l, 0.0),
                            p(l, w),
                            p(l * r.unit(), w * 0.5),
                            p(0.0, w),
                        ],
                        vec![],
                    )
                }
            }
            7 => {
                let n = 5 + r.below(40) as usize;
                let mut o = round_ring(r, DVec2::ZERO, 1.0, n, 0.5);
                let at = r.below(o.len() as u64) as usize;
                if r.below(2) == 0 {
                    // A spike: a corner pulled far out over a narrow base.
                    o[at] *= r.range(50.0, 5000.0);
                } else {
                    // Repeated corners, next to each other or not.
                    let q = o[at];
                    o.insert(at, q);
                    if r.below(2) == 0 {
                        let k = r.below(o.len() as u64) as usize;
                        o.insert(k, q);
                    }
                }
                (o, vec![])
            }
            8 => match r.below(8) {
                0 => ((0..r.below(3)).map(|i| p(i as f64, 0.0)).collect(), vec![]),
                1 => (
                    rect(0.0, 0.0, 4.0, 4.0),
                    vec![(0..r.below(3)).map(|i| p(1.0 + i as f64, 1.0)).collect()],
                ),
                2 => (
                    (0..3 + r.below(5))
                        .map(|i| p(i as f64, 2.0 * i as f64))
                        .collect(),
                    vec![],
                ),
                3 => (vec![p(0.0, 0.0), p(1.0, f64::NAN), p(0.0, 1.0)], vec![]),
                4 => (
                    vec![p(0.0, 0.0), p(f64::INFINITY, 0.0), p(0.0, 1.0)],
                    vec![],
                ),
                5 => (
                    vec![p(0.0, 0.0), p(2.0, 2.0), p(2.0, 0.0), p(0.0, 2.0)],
                    vec![],
                ),
                6 => (
                    regular(DVec2::ZERO, 1.0, 5, 0.0)
                        .into_iter()
                        .cycle()
                        .step_by(2)
                        .take(5)
                        .collect(),
                    vec![],
                ),
                _ => (vec![p(1.0, 1.0); 3 + r.below(3) as usize], vec![]),
            },
            _ => {
                let s = [
                    1e-150, 1e-141, 1e-140, 1e-139, 1e139, 1e140, 1e141, 1e150, 1e300,
                ][r.below(9) as usize];
                let n = 3 + r.below(20) as usize;
                let o = round_ring(r, DVec2::ZERO, s, n, 0.3);
                let h = if r.below(2) == 0 {
                    vec![regular(DVec2::ZERO, 0.1 * s, 6, 0.3)]
                } else {
                    vec![]
                };
                return (o, h);
            }
        };
        let scale = [1.0, 1e-3, 1e3][r.below(3) as usize];
        let at = [
            p(0.0, 0.0),
            p(5000.0, -5000.0),
            p(7123.25, 3101.5),
            p(-1.0e5, 2.0e4),
        ][r.below(4) as usize];
        let place = |q: DVec2| q * scale + at;
        outer = outer.into_iter().map(place).collect();
        holes = holes
            .into_iter()
            .map(|h| h.into_iter().map(place).collect())
            .collect();
        for ring in std::iter::once(&mut outer).chain(holes.iter_mut()) {
            if r.below(2) == 0 {
                ring.reverse();
            }
            if !ring.is_empty() {
                let k = r.below(ring.len() as u64) as usize;
                ring.rotate_left(k);
            }
        }
        (outer, holes)
    }

    /// An answer of `triangulate` to compare bit for bit: the error's deviation by its bits.
    fn bits_of(a: Result<Vec<[u32; 3]>, TessellateError>) -> Result<Vec<[u32; 3]>, String> {
        a.map_err(|e| match e {
            TessellateError::AreaDeviation { deviation } => {
                format!("deviation {:x}", deviation.to_bits())
            }
            e => format!("{e:?}"),
        })
    }

    /// Lane 116: `triangulate` answers what it answered before (98fe63b, `before`), on 4,000
    /// faces of every kind `lane116_face` makes, with the products split as natively and as
    /// in a WebAssembly build; and so do the parts it changed: the net area (to a zero's
    /// sign) and the rings' turns, the count of where the triangles meet the rings on earcut's
    /// own triangles and on triangles spoiled four ways, the corners put back, and `ear_clip`.
    #[test]
    fn triangulate_answers_what_it_answered_before_lane_116() {
        let mut r = Rng(116);
        let mut refused = 0;
        for i in 0..4000u64 {
            let (outer, holes) = lane116_face(&mut r, i % 10, 300);
            let old = bits_of(before::triangulate(&outer, &holes));
            refused += usize::from(old.is_err());
            for halves in [false, true] {
                probe::HALVES.set(halves);
                assert_eq!(
                    bits_of(triangulate(&outer, &holes)),
                    old,
                    "face {i}, halves {halves}"
                );
                if outer.len() < 3 || holes.iter().any(|h| h.len() < 3) {
                    continue;
                }
                let (data, starts) = flat_of(&outer, &holes);
                let mut ccw = Vec::new();
                let (a, b) = (
                    polygon_area2_turns(&data, &starts, &mut ccw),
                    before::polygon_area2(&data, &starts),
                );
                assert!(
                    a.to_bits() == b.to_bits() || a == b || (a.is_nan() && b.is_nan()),
                    "face {i}: {a} {b}"
                );
                assert_eq!(ccw, ring_turns(&data, &starts));
                assert_eq!(ccw.len(), holes.len() + 1);
                if data.iter().any(|q| !q[0].is_finite() || !q[1].is_finite()) {
                    continue;
                }
                let raw = earcut_alone(&data, &starts);
                let mut spoiled = vec![raw.clone()];
                if !raw.is_empty() {
                    let mut t = raw.clone();
                    t[0] = [t[0][0], t[0][2], t[0][1]];
                    spoiled.push(t);
                    spoiled.push(raw[1..].to_vec());
                    let mut t = raw.clone();
                    t.push(raw[raw.len() - 1]);
                    spoiled.push(t);
                    let mut t = raw.clone();
                    let [a0, b0, c0] = raw[0];
                    t.push([a0, b0, a0.max(b0).max(c0)]);
                    spoiled.push(t);
                }
                for t in &spoiled {
                    assert_eq!(
                        meets_rings_as_given(&data, &starts, t),
                        before::meets_rings_as_given(&data, &starts, t),
                        "face {i}"
                    );
                    let (mut x, mut y) = (t.clone(), t.clone());
                    cover_all_vertices(&data, &mut x);
                    before::cover_all_vertices(&data, &mut y);
                    assert_eq!(x, y, "face {i}");
                }
                if data.len() > 64 {
                    continue;
                }
                let pts: Vec<DVec2> = data.iter().map(|&q| DVec2::from(q)).collect();
                let clipped = ear_clip(&pts, outer.len(), &starts);
                probe::HALVES.set(!halves);
                assert_eq!(clipped, ear_clip(&pts, outer.len(), &starts), "face {i}");
            }
            probe::HALVES.set(false);
        }
        // Every kind of answer is there: triangles, and each refusal.
        assert!((400..2000).contains(&refused), "{refused}");
    }

    /// Lane 116: the count of where triangles meet their rings is the same whether its edges
    /// fit on the stack (at most 16: a triangle, a four- or five-cornered face) or go in a list
    /// (from six corners up), on either side of that line.
    #[test]
    fn the_count_on_the_stack_is_the_count_in_a_list() {
        for n in 3..=8 {
            for turn in [0.0, 0.3] {
                let ring = regular(DVec2::ZERO, 1.0, n, turn);
                let (data, starts) = flat_of(&ring, &[]);
                let raw = earcut_alone(&data, &starts);
                assert_eq!(3 * raw.len() + n <= 16, n <= 5);
                assert!(meets_rings_as_given(&data, &starts, &raw));
                let mut back = raw.clone();
                back[0] = [back[0][0], back[0][2], back[0][1]];
                assert!(!meets_rings_as_given(&data, &starts, &back));
                assert!(!meets_rings_as_given(&data, &starts, &raw[1..]));
                for t in [&raw, &back, &raw[1..].to_vec()] {
                    assert_eq!(
                        meets_rings_as_given(&data, &starts, t),
                        before::meets_rings_as_given(&data, &starts, t)
                    );
                }
            }
        }
    }

    /// Lane 116: [`two_product_halves`] gives the fused multiply-add's value bit for bit, on
    /// every pair of a list of values at the edges (zeros, the smallest and largest numbers,
    /// infinities, NaN, the limits 1e-140 and 1e140 and the numbers next to them, all
    /// significant bits set, sizes past the limits whose products the split could not give
    /// exactly), on one pair a wrong split constant gets wrong, and on 1,500,000 pairs: any
    /// bit pattern, sizes inside the limits and sizes near them and past them. Two NaN match
    /// whatever their sign and payload (which NaN a fused multiply-add of 0 x infinity or of
    /// a NaN gives can depend on how the compiler orders its operands); all else by bits.
    #[test]
    fn two_product_halves_is_the_fused_value_bit_for_bit() {
        let bits = |x: f64| if x.is_nan() { None } else { Some(x.to_bits()) };
        let same = |a: f64, b: f64| {
            let (h, f) = (two_product_halves(a, b), two_product_fused(a, b));
            assert_eq!(
                (bits(h.0), bits(h.1)),
                (bits(f.0), bits(f.1)),
                "{a:e} x {b:e}"
            );
        };
        // A pair whose error a split constant of 2^27 + 5 gets wrong (2^27 + 1 is right).
        let (a, b) = (1.2024537934212235e111, -2.7635738964497613e-76);
        same(a, b);
        assert_eq!(two_product_halves(a, b).1, -824633724928.0);
        assert_eq!(two_product_fused(a, b).1, -824633724928.0);
        let mut edge = vec![
            0.0,
            f64::MIN_POSITIVE,
            f64::MIN_POSITIVE / 3.0,
            f64::from_bits(1),
            f64::MAX,
            f64::INFINITY,
            f64::NAN,
            1.0,
            1.0 + f64::EPSILON,
            2.0 - f64::EPSILON,
            f64::from_bits(0x3fff_ffff_ffff_ffff),
            134_217_729.0,
            1.0 / 3.0,
            0.1,
            7.0e7,
        ];
        for x in [1e-140f64, 1e140] {
            edge.extend([x, x.next_up(), x.next_down(), x * 3.0, x / 3.0]);
        }
        // Past the limits, where the split would not be exact: the products of two such
        // numbers under the smallest normal number or past the largest.
        edge.extend([1e-160, 1e-156, 1e-150, 1e150, 1e156, 1e160]);
        let all: Vec<f64> = edge.iter().flat_map(|&x| [x, -x]).collect();
        for &a in &all {
            for &b in &all {
                same(a, b);
            }
        }
        let mut r = Rng(1_116);
        for i in 0..1_500_000u64 {
            let pick = |r: &mut Rng| match i % 3 {
                0 => f64::from_bits(r.next()),
                1 => f64::from_bits(
                    r.next() & 0x800f_ffff_ffff_ffff | (1023 - 470 + r.below(941)) << 52,
                ),
                _ => {
                    let e = [-466i64, -465, -464, 464, 465, 466, -480, 480, -520, 520]
                        [r.below(10) as usize];
                    f64::from_bits(r.next() & 0x800f_ffff_ffff_ffff | ((1023 + e) as u64) << 52)
                }
            };
            let (a, b) = (pick(&mut r), pick(&mut r));
            same(a, b);
        }
    }

    /// Lane 116: a face's products are split once for the net area (its outer ring; a hole's
    /// twice) and once for each triangle's area, not ten times a corner as before: a 24-sided
    /// face 2 x 24 + 6 x 22 = 180 (before 372), a square with a square hole 2 x 4 + 4 x 4 +
    /// 6 x 8 = 72 (before 128).
    #[test]
    fn a_face_splits_each_product_once() {
        let count = |outer: &[DVec2], holes: &[Vec<DVec2>]| {
            probe::PRODUCTS.set(0);
            let t = triangulate(outer, holes).unwrap();
            (probe::PRODUCTS.get(), t.len())
        };
        assert_eq!(count(&regular(DVec2::ZERO, 0.05, 24, 0.0), &[]), (180, 22));
        let mut hole = rect(1.0, 1.0, 2.0, 2.0);
        hole.reverse();
        assert_eq!(count(&rect(0.0, 0.0, 4.0, 4.0), &[hole]), (72, 8));
    }

    /// Lane 116: the set of places used is made only for a face with a point earcut leaves
    /// out (here a corner given twice: earcut uses one copy), not for every face.
    #[test]
    fn the_set_of_places_is_made_only_for_a_point_left_out() {
        let made = |outer: &[DVec2]| {
            probe::PLACE_SETS.set(0);
            let t = triangulate(outer, &[]).unwrap();
            (probe::PLACE_SETS.get(), t.len())
        };
        assert_eq!(made(&rect(0.0, 0.0, 2.0, 1.0)), (0, 2));
        let p = DVec2::new;
        let twice = [
            p(0.0, 0.0),
            p(2.0, 0.0),
            p(2.0, 0.0),
            p(2.0, 1.0),
            p(0.0, 1.0),
        ];
        assert_eq!(made(&twice), (1, 2));
    }
}
