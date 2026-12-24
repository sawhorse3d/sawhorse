//! How long the self-intersection check takes on solids with many faces (#164). Ignored by
//! default; run it in release:
//!
//! ```text
//! scripts/cargo.sh test --release -p sawhorse-kernel --test intersect_perf -- --ignored --nocapture
//! ```
//!
//! It times [`self_intersection`] alone (the solid built once, outside the timing) on a prism of
//! narrow sides upright and turned off the axes, a pyramid, and a comb whose sides are each two
//! faces (two thirds of its faces square to x). Each line gives the median and the spread of the
//! runs in seconds and what the check found, so two kernels can be compared on one machine.
//!
//! The solids are built here, not taken from `intersect.rs`'s tests: those helpers are
//! `cfg(test)` inside the crate, out of reach of a test in `tests/`.

use std::time::Instant;

use glam::{DVec2, DVec3};
use sawhorse_kernel::brep::{Brep, PolyFace, Polys};
use sawhorse_kernel::intersect::self_intersection;

/// A prism of `n` sides round a circle of radius `r`, `h` tall along `axis`.
fn prism(n: usize, r: f64, h: f64, axis: DVec3) -> Polys {
    let w = axis.normalize();
    let u = w.any_orthonormal_vector();
    let s = w.cross(u);
    let ring: Vec<DVec3> = (0..n)
        .map(|i| {
            let t = std::f64::consts::TAU * i as f64 / n as f64;
            (u * t.cos() + s * t.sin()) * r
        })
        .collect();
    extruded(&ring, w * h)
}

/// The ring (counter-clockwise about `up`) and its copy moved by `up`, joined by a side per edge.
fn extruded(ring: &[DVec3], up: DVec3) -> Polys {
    let n = ring.len();
    let mut points = ring.to_vec();
    points.extend(ring.iter().map(|p| *p + up));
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

/// A pyramid of `n` sides round a circle of radius `r`, its apex `h` up.
fn pyramid(n: usize, r: f64, h: f64) -> Polys {
    let mut points: Vec<DVec3> = (0..n)
        .map(|i| {
            let t = std::f64::consts::TAU * i as f64 / n as f64;
            DVec3::new(r * t.cos(), r * t.sin(), 0.0)
        })
        .collect();
    points.push(DVec3::new(0.0, 0.0, h));
    let mut faces = vec![PolyFace::new((0..n).rev().collect(), vec![])];
    faces.extend((0..n).map(|i| PolyFace::new(vec![i, (i + 1) % n, n], vec![])));
    Polys {
        points,
        faces,
        user_edges: Default::default(),
    }
}

/// A comb of `teeth` teeth along x, each `w` wide with a gap of `w`, `len` long, `t` thick;
/// each side of a tooth is two faces.
fn comb(teeth: usize, w: f64, len: f64, t: f64) -> Polys {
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
    let ring: Vec<DVec3> = ring.iter().map(|p| DVec3::new(p.x, p.y, 0.0)).collect();
    extruded(&ring, DVec3::new(0.0, 0.0, t))
}

/// A sphere of radius 1 in triangles: `n` round, `m` bands from pole to pole (`2 n (m - 1)`
/// triangles).
fn sphere(n: usize, m: usize) -> Polys {
    let mut points = vec![DVec3::Z, -DVec3::Z];
    for j in 1..m {
        let (s, c) = (std::f64::consts::PI * j as f64 / m as f64).sin_cos();
        for i in 0..n {
            let t = std::f64::consts::TAU * i as f64 / n as f64;
            points.push(DVec3::new(s * t.cos(), s * t.sin(), c));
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

/// A turned leg 0.7 m long: `n` sides round, `k` bands along it whose radius swells and
/// narrows (beads and coves), each band's sides quads, the two ends one face each.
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
            points.push(DVec3::new(r(j) * a.cos(), r(j) * a.sin(), z));
        }
    }
    let at = |j: usize, i: usize| j * n + i % n;
    let mut faces = vec![
        PolyFace::new((0..n).rev().map(|i| at(0, i)).collect(), vec![]),
        PolyFace::new((0..n).map(|i| at(k, i)).collect(), vec![]),
    ];
    for j in 0..k {
        for i in 0..n {
            faces.push(PolyFace::new(
                vec![at(j, i), at(j, i + 1), at(j + 1, i + 1), at(j + 1, i)],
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

/// A cylinder of `n` sides, radius 1 and 0.5 tall, each end a fan of `n` triangles round a
/// centre corner (`3 n` faces): every triangle reaches the centre, as a pyramid's sides reach
/// its apex.
fn fan_ended_cylinder(n: usize) -> Polys {
    let mut points: Vec<DVec3> = Vec::new();
    for z in [0.0, 0.5] {
        for i in 0..n {
            let t = std::f64::consts::TAU * i as f64 / n as f64;
            points.push(DVec3::new(t.cos(), t.sin(), z));
        }
    }
    points.push(DVec3::new(0.0, 0.0, 0.0));
    points.push(DVec3::new(0.0, 0.0, 0.5));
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

/// A unit box whose top is a `k` by `k` grid of triangles (two to a square).
fn grid_topped_box(k: usize) -> Polys {
    let mut points = vec![
        DVec3::new(0.0, 0.0, 0.0),
        DVec3::new(1.0, 0.0, 0.0),
        DVec3::new(1.0, 1.0, 0.0),
        DVec3::new(0.0, 1.0, 0.0),
    ];
    for j in 0..=k {
        for i in 0..=k {
            points.push(DVec3::new(i as f64 / k as f64, j as f64 / k as f64, 1.0));
        }
    }
    let g = |i: usize, j: usize| 4 + j * (k + 1) + i;
    let f = |r: Vec<usize>| PolyFace::new(r, vec![]);
    let mut faces = vec![f(vec![0, 3, 2, 1])];
    faces.push(f([0, 1]
        .into_iter()
        .chain((0..=k).rev().map(|i| g(i, 0)))
        .collect()));
    faces.push(f([1, 2]
        .into_iter()
        .chain((0..=k).rev().map(|j| g(k, j)))
        .collect()));
    faces.push(f([2, 3]
        .into_iter()
        .chain((0..=k).map(|i| g(i, k)))
        .collect()));
    faces.push(f([3, 0]
        .into_iter()
        .chain((0..=k).map(|j| g(0, j)))
        .collect()));
    for j in 0..k {
        for i in 0..k {
            let (a, b, c, d) = (g(i, j), g(i + 1, j), g(i + 1, j + 1), g(i, j + 1));
            faces.push(f(vec![a, b, c]));
            faces.push(f(vec![a, c, d]));
        }
    }
    Polys {
        points,
        faces,
        user_edges: Default::default(),
    }
}

/// A unit box with `k` corners along its top front edge.
fn split_edge_box(k: usize) -> Polys {
    let v = DVec3::new;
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

fn time(what: &str, p: &Polys, runs: usize) {
    let b = Brep::build(p).expect("a closed solid");
    let mut secs = Vec::with_capacity(runs);
    let mut found = None;
    for _ in 0..runs {
        let t = Instant::now();
        found = self_intersection(&b);
        secs.push(t.elapsed().as_secs_f64());
    }
    secs.sort_by(f64::total_cmp);
    println!(
        "[intersect-perf] {what} ({} faces): {:.4} s median of {runs}, {:.4} to {:.4} s; found {found:?}",
        p.faces.len(),
        secs[secs.len() / 2],
        secs[0],
        secs[secs.len() - 1],
    );
}

#[test]
#[ignore = "a timing, run on demand in release"]
fn self_intersection_timings() {
    let turned = DVec3::new(1.0, 2.0, 3.0);
    time(
        "prism, 10,000 sides",
        &prism(10_000, 1.0, 0.5, DVec3::Z),
        11,
    );
    time("prism, 50,000 sides", &prism(50_000, 1.0, 0.5, DVec3::Z), 3);
    time(
        "prism turned off the axes, 10,000 sides",
        &prism(10_000, 1.0, 0.5, turned),
        3,
    );
    time("pyramid, 10,000 sides", &pyramid(10_000, 1.0, 0.5), 3);
    time(
        "comb, 2,000 teeth 5 mm wide",
        &comb(2_000, 0.005, 0.1, 0.02),
        11,
    );
    time(
        "comb, 10,000 teeth 5 mm wide",
        &comb(10_000, 0.005, 0.1, 0.02),
        11,
    );
    time(
        "comb, 2,000 teeth 5 cm wide",
        &comb(2_000, 0.05, 0.1, 0.02),
        11,
    );
}

/// Round solids, where nearly every face's normal is its own. Compare the fastest runs.
#[test]
#[ignore = "a timing, run on demand in release"]
fn self_intersection_timings_round() {
    time("sphere, 51 by 25", &sphere(51, 25), 101);
    time("sphere, 75 by 35", &sphere(75, 35), 101);
    time("sphere, 512 by 6", &sphere(512, 6), 101);
    time("turned leg, 48 by 39", &turned_leg(48, 39), 101);
    time("turned leg, 128 by 199", &turned_leg(128, 199), 21);
    time("sphere, 500 by 250", &sphere(500, 250), 3);
}

/// A cone of 5,000 sides cut off near its point, its corners rounded to 1 um as a file might
/// write them, so nearly every face is off its plane and check 4 tries every face near it. Run
/// it under `/usr/bin/time -v` to see its memory.
#[test]
#[ignore = "a timing, run on demand in release"]
fn self_intersection_timing_faces_off_their_planes() {
    let n = 5_000;
    let mut solid = prism(n, 1.0, 1.0, DVec3::Z);
    for (i, p) in solid.points.iter_mut().enumerate() {
        let r = if i < n { 2.0 } else { 0.1 };
        *p = (DVec3::new(p.x * r, p.y * r, p.z) * 1e6).round() / 1e6;
    }
    time(
        "cut-off cone, corners rounded to 1 um, 5,000 sides",
        &solid,
        3,
    );
}

/// A cylinder whose ends are fans of triangles, slow for the pyramid's reason: every triangle
/// reaches the centre. One run, about 40 seconds.
#[test]
#[ignore = "a timing, run on demand in release"]
fn self_intersection_timing_fan_ended_cylinder() {
    time(
        "cylinder with fan ends, 10,000 sides",
        &fan_ended_cylinder(10_000),
        1,
    );
}

/// The solids timed for #157 (CHANGELOG, lane 101): they had nothing to gain from #164's
/// grid, so they show what it costs.
#[test]
#[ignore = "a timing, run on demand in release"]
fn self_intersection_timings_157_set() {
    time("prism, 2,000 sides", &prism(2_000, 1.0, 0.5, DVec3::Z), 11);
    time("pyramid, 1,000 sides", &pyramid(1_000, 1.0, 0.5), 11);
    time("sphere, 4,828 triangles", &sphere(71, 35), 11);
    time(
        "box topped by 200 by 200 triangles",
        &grid_topped_box(200),
        5,
    );
    time(
        "box with 2,000 corners on one edge",
        &split_edge_box(2_000),
        11,
    );
}
