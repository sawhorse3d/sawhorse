//! Timing of a cursor's inference and pick on a large model (lane 23): the hot path a
//! pointer move runs. Ignored by default; run it with
//! `scripts/cargo.sh test --release -p sawhorse-inference --test perf -- --ignored --nocapture`.
//!
//! Two models of about 9,600 faces each: 1,600 boxes (9,600 faces), and 368 cylinders of 24
//! segments (9,568 faces) drawn as circles (curves since lane 23). Each is looked at
//! straight down, the whole array about 1,000 pixels across, and 2,500 rays on a 50 x 50
//! grid are inferred and picked in turn; the median and 95th percentile per query are
//! printed, best of eleven passes (the scene is built once, as the app caches it between
//! edits).
//!
//! Lane 108 (#156): `scene_after_one_move_on_10000_boxes` times what the first pointer move
//! after an edit waits for: `Scene::build` over 10,000 boxes, and the scene a
//! `SceneCache` makes again after one box is moved (medians of five, and how many solids
//! and tree nodes it copied). Nothing is asserted about the times.
//!
//! Lane 114 (#156): `a_whole_scene_on_10000_prisms` times a whole scene of 10,000 imported
//! 24-sided prisms (a first scene, or after an edit that changes every part) and the two
//! trees in it alone.

use std::time::Instant;

use glam::DVec3;
use sawhorse_inference::bvh::Bvh;
use sawhorse_inference::geom::PixelModel;
use sawhorse_inference::infer::{InferQuery, infer};
use sawhorse_inference::pick::{PickQuery, pick};
use sawhorse_inference::scene::{Scene, SceneCache};
use sawhorse_kernel::model::{Model, Op};
use sawhorse_kernel::transform::Xform;

fn apply(m: &mut Model, op: Op) -> serde_json::Value {
    let out = m.apply(&op).unwrap_or_else(|e| panic!("{op:?}: {e}"));
    serde_json::to_value(out).unwrap()
}

/// `nx` x `ny` copies of the model's one solid, `step` metres apart.
fn array(m: &mut Model, nx: u32, ny: u32, step: f64) {
    let first = m.object_ids();
    apply(
        m,
        Op::Array {
            objects: first,
            xform: Xform::translation(DVec3::new(step, 0.0, 0.0)),
            count: nx - 1,
            nodes: vec![],
        },
    );
    let row = m.object_ids();
    apply(
        m,
        Op::Array {
            objects: row,
            xform: Xform::translation(DVec3::new(0.0, step, 0.0)),
            count: ny - 1,
            nodes: vec![],
        },
    );
}

fn boxes() -> Model {
    let mut m = Model::with_ground_sketch();
    apply(
        &mut m,
        Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: 0.3,
            h: 0.3,
        },
    );
    apply(
        &mut m,
        Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.3,
        },
    );
    array(&mut m, 40, 40, 0.5);
    m
}

fn cylinders() -> Model {
    let mut m = Model::with_ground_sketch();
    let pts: Vec<[f64; 3]> = (0..24)
        .map(|k| {
            let a = std::f64::consts::TAU * f64::from(k) / 24.0;
            [0.15 + 0.15 * a.cos(), 0.15 + 0.15 * a.sin(), 0.0]
        })
        .collect();
    let drawn = apply(&mut m, perf_circle(pts));
    let region = drawn["regions"][0].as_u64().expect("a region");
    apply(
        &mut m,
        Op::Extrude {
            sketch: 1,
            region,
            distance: 0.3,
        },
    );
    array(&mut m, 16, 23, 0.5);
    // The walls soft and smooth on both kernels (lane 23 pulls a circle into a cylinder
    // with soft walls already; before it they were hard): the same model either way.
    let all = m.object_ids();
    let _ = m.apply(&Op::SoftenEdges {
        objects: all,
        meshes: vec![],
        angle: 20.0,
        soft: true,
        smooth: true,
    });
    m
}

/// The Circle tool's op: a closed stroke into the ground sketch (as a circle when the
/// kernel has curves).
fn perf_circle(points: Vec<[f64; 3]>) -> Op {
    serde_json::from_value(serde_json::json!({
        "op": "draw",
        "target": { "on": "sketch", "sketch": 1 },
        "points": points,
        "closed": true,
        "curve": { "kind": "circle", "centre": [0.15, 0.15, 0.0] },
    }))
    .or_else(|_| {
        serde_json::from_value(serde_json::json!({
            "op": "draw",
            "target": { "on": "sketch", "sketch": 1 },
            "points": points,
            "closed": true,
        }))
    })
    .expect("a draw op")
}

fn time(name: &str, m: &Model) {
    let scene = Scene::build(m);
    let faces: usize = m
        .objects()
        .iter()
        .map(|(_, o)| o.brep().faces().count())
        .sum();
    let (lo, hi) = m.objects().iter().map(|(_, o)| o.bounds()).fold(
        (DVec3::splat(f64::INFINITY), DVec3::splat(f64::NEG_INFINITY)),
        |(a, b), (c, d)| (a.min(c), b.max(d)),
    );
    let span = (hi - lo).max_element();
    let mpp = span / 1000.0;
    let mut best_infer: Option<(f64, f64)> = None;
    let mut best_pick: Option<(f64, f64)> = None;
    for _ in 0..11 {
        let mut ti = Vec::with_capacity(2500);
        let mut tp = Vec::with_capacity(2500);
        for i in 0..50 {
            for j in 0..50 {
                let x = lo.x + span * (f64::from(i) + 0.37) / 50.0;
                let y = lo.y + span * (f64::from(j) + 0.61) / 50.0;
                let px = PixelModel {
                    ortho: true,
                    scale: mpp,
                    eye: [x, y, 10.0],
                    forward: [0.0, 0.0, -1.0],
                };
                let q = InferQuery {
                    origin: [x, y, 10.0],
                    dir: [0.0, 0.0, -1.0],
                    px,
                    start: None,
                    start_skip: vec![],
                    plane: None,
                    lock: None,
                    refs: vec![],
                    anchors: vec![],
                    grid: true,
                    grid_step: Some([0.0254, 0.3048]),
                    point_px: 10.0,
                    line_px: 7.0,
                    soft: false,
                };
                let t = Instant::now();
                std::hint::black_box(infer(&scene, &q));
                ti.push(t.elapsed().as_secs_f64() * 1e6);
                let p = PickQuery {
                    origin: q.origin,
                    dir: q.dir,
                    px,
                    point_px: 8.0,
                    edge_px: 5.0,
                    soft: false,
                };
                let t = Instant::now();
                std::hint::black_box(pick(&scene, &p));
                tp.push(t.elapsed().as_secs_f64() * 1e6);
            }
        }
        let stats = |v: &mut Vec<f64>| {
            v.sort_by(f64::total_cmp);
            (v[v.len() / 2], v[v.len() * 95 / 100])
        };
        let (a, b) = (stats(&mut ti), stats(&mut tp));
        if best_infer.is_none_or(|x| a.0 < x.0) {
            best_infer = Some(a);
        }
        if best_pick.is_none_or(|x| b.0 < x.0) {
            best_pick = Some(b);
        }
    }
    let (im, ip) = best_infer.unwrap();
    let (pm, pp) = best_pick.unwrap();
    println!(
        "[perf] {name}: {faces} faces, {} segs, {} arcs; infer median {im:.2} us, p95 {ip:.2} us; pick median {pm:.3} us, p95 {pp:.3} us",
        scene.segs.len(),
        scene.arcs.len()
    );
}

#[test]
#[ignore]
fn inference_hot_path_on_9600_faces() {
    time("1,600 boxes", &boxes());
    time("368 cylinders", &cylinders());
}

fn median(v: &mut [f64]) -> f64 {
    v.sort_by(f64::total_cmp);
    v[v.len() / 2]
}

#[test]
#[ignore]
fn scene_after_one_move_on_10000_boxes() {
    let mut m = Model::with_ground_sketch();
    apply(
        &mut m,
        Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: 0.3,
            h: 0.3,
        },
    );
    apply(
        &mut m,
        Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.3,
        },
    );
    array(&mut m, 100, 100, 0.5);
    let mut fresh: Vec<f64> = (0..5)
        .map(|_| {
            let t = Instant::now();
            std::hint::black_box(Scene::build(&m));
            t.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    let mut cache = SceneCache::default();
    let _ = cache.scene(&m);
    let before = cache.stats();
    let id = m.object_ids()[5050];
    let mut kept: Vec<f64> = (0..5)
        .map(|k| {
            let dx = if k % 2 == 0 { 0.001 } else { -0.001 };
            apply(
                &mut m,
                Op::Transform {
                    objects: vec![id],
                    xform: Xform::translation(DVec3::new(dx, 0.0, 0.0)),
                    nodes: vec![],
                },
            );
            cache.changed();
            let t = Instant::now();
            std::hint::black_box(cache.scene(&m));
            t.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    let st = cache.stats();
    assert_eq!(*cache.scene(&m), Scene::build(&m));
    println!(
        "[perf] 10,000 boxes: Scene::build median {:.1} ms; made again after a one-box move median {:.1} ms ({} solids and sketches copied, {} worked out, {} tree nodes copied, {} made, over five moves)",
        median(&mut fresh),
        median(&mut kept),
        st.kept - before.kept,
        st.made - before.made,
        st.nodes_kept - before.nodes_kept,
        st.nodes_made - before.nodes_made
    );
}

/// The median of five runs of `f`, in milliseconds.
fn median_of_five(mut f: impl FnMut()) -> f64 {
    let mut v: Vec<f64> = (0..5)
        .map(|_| {
            let t = Instant::now();
            f();
            t.elapsed().as_secs_f64() * 1e3
        })
        .collect();
    median(&mut v)
}

/// Lane 114 (#156): a whole hover scene of 10,000 imported 24-sided prisms (920,000
/// triangles, 720,000 segments), as a first scene or after an edit that changes every part:
/// `Scene::build`, a `SceneCache`'s first scene, and the two trees alone (`Bvh::build` over
/// the scene's triangle and segment boxes), medians of five. Nothing is asserted about the
/// times.
#[test]
#[ignore]
fn a_whole_scene_on_10000_prisms() {
    let mut m = Model::with_ground_sketch();
    let (sides, r) = (24u32, 0.05);
    let mut positions = Vec::new();
    for z in [0.0, 0.1] {
        for k in 0..sides {
            let a = std::f64::consts::TAU * f64::from(k) / f64::from(sides);
            positions.push([r + r * a.cos(), r + r * a.sin(), z]);
        }
    }
    let mut faces: Vec<Vec<Vec<u32>>> = vec![
        vec![(0..sides).rev().collect()],
        vec![(0..sides).map(|k| sides + k).collect()],
    ];
    for k in 0..sides {
        let j = (k + 1) % sides;
        faces.push(vec![vec![k, j, sides + j, sides + k]]);
    }
    let import = serde_json::json!({
        "op": "import",
        "items": [{"name": "prism", "positions": positions, "faces": faces}],
    });
    apply(&mut m, serde_json::from_value(import).unwrap());
    array(&mut m, 100, 100, 0.15);
    let scene = Scene::build(&m);
    assert_eq!(scene.tris.len(), 920_000);
    let whole = median_of_five(|| {
        std::hint::black_box(Scene::build(&m));
    });
    let first = median_of_five(|| {
        let mut cache = SceneCache::default();
        std::hint::black_box(cache.scene(&m));
    });
    let tris = median_of_five(|| {
        std::hint::black_box(Bvh::build(scene.tri_bvh.boxes()));
    });
    let segs = median_of_five(|| {
        std::hint::black_box(Bvh::build(scene.seg_bvh.boxes()));
    });
    assert_eq!(*SceneCache::default().scene(&m), scene);
    println!(
        "[perf] 10,000 prisms: Scene::build median {whole:.1} ms, a SceneCache's first scene {first:.1} ms; of a whole scene, the triangle tree {tris:.1} ms ({} triangles) and the segment tree {segs:.1} ms ({} segments)",
        scene.tris.len(),
        scene.segs.len()
    );
}
