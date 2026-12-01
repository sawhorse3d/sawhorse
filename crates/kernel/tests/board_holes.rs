//! Holes and notches pushed through a board one after another (lane 104, #166).
//!
//! A face whose triangles do not meet its edges (a T-junction) makes the solid's mesh open
//! though the solid is valid: the boolean engine refuses it ("operand 0 is not a closed
//! manifold") and an STL of it is not watertight. Two holes with their bottom edges in line
//! did that (`sawhorse_tessellate::triangulate`, lane 104). Every test here checks the two
//! meshes a solid is turned into, the boolean's operand (`polys_tri_solid`) and the one the
//! exporters and the volume use (`Object::tri_solid`): every edge once each way.

use sawhorse_kernel::boolean::{BoolOp, BooleanError, TriSolid, default_engine, polys_tri_solid};
use sawhorse_kernel::model::{DrawTarget, Model, Op, OpOutcome};
use sawhorse_kernel::testing::check_model;

const IN: f64 = 0.0254;

/// A board `w` wide, `d` thick and `h` high (inches) standing on the ground at the origin,
/// as the Rectangle tool and Push/Pull make it: object 1. Its front is y = 0. The ops are
/// the document's log, the ground sketch first, as the app starts.
fn board(w: f64, d: f64, h: f64) -> (Model, Vec<Op>) {
    let ops = vec![
        Op::NewSketch {
            origin: [0.0; 3],
            normal: [0.0, 0.0, 1.0],
        },
        Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: w * IN,
            h: d * IN,
        },
        Op::Extrude {
            sketch: 1,
            region: 1,
            distance: h * IN,
        },
    ];
    let mut m = Model::new();
    for op in &ops {
        m.apply(op).unwrap();
    }
    (m, ops)
}

/// Persistent id of object 1's face with outward normal `n` (the first one).
fn face_facing(m: &Model, n: [f64; 3]) -> Option<u64> {
    let o = m.object(1)?;
    let p = o.brep().to_polys();
    let fi = (0..p.faces.len()).find(|&i| {
        p.plane(i)
            .is_some_and(|pl| pl.normal.dot(glam::DVec3::from_array(n)) > 0.999)
    })?;
    o.face_id_at(fi)
}

/// The Rectangle tool on the board's front face, from (x0, z0) to (x1, z1) inches (from the
/// left, from the bottom): the op it sends and the face the rectangle encloses.
fn draw(m: &mut Model, ops: &mut Vec<Op>, r: [f64; 4]) -> Result<Option<u64>, String> {
    let [x0, z0, x1, z1] = r;
    let front = face_facing(m, [0.0, -1.0, 0.0]).ok_or("no front face")?;
    let op = Op::Draw {
        target: DrawTarget::Face {
            object: 1,
            face: front,
        },
        points: vec![
            [x0 * IN, 0.0, z0 * IN],
            [x1 * IN, 0.0, z0 * IN],
            [x1 * IN, 0.0, z1 * IN],
            [x0 * IN, 0.0, z1 * IN],
        ],
        closed: true,
        curve: None,
    };
    let out = m.apply(&op).map_err(|e| e.to_string())?;
    ops.push(op);
    match out {
        OpOutcome::Drawn { inside, .. } => Ok(inside),
        other => Err(format!("drawn as {other:?}")),
    }
}

/// Push/Pull on `face`, `d` inches in: through a board `d` thick.
fn push(m: &mut Model, ops: &mut Vec<Op>, face: u64, d: f64) -> Result<(), String> {
    let op = Op::PushPull {
        object: 1,
        face,
        distance: -d * IN,
    };
    m.apply(&op).map_err(|e| e.to_string())?;
    ops.push(op);
    Ok(())
}

/// Directed edges of `t` used other than exactly once each way: 0 for a closed mesh.
fn open_edges(t: &TriSolid) -> usize {
    let mut count: std::collections::BTreeMap<(u32, u32), usize> = Default::default();
    for tr in &t.triangles {
        for k in 0..3 {
            *count.entry((tr[k], tr[(k + 1) % 3])).or_default() += 1;
        }
    }
    count
        .iter()
        .filter(|&(&(a, b), &n)| n != 1 || count.get(&(b, a)).copied() != Some(1))
        .count()
}

/// Whether the boolean engine takes `t` as a closed manifold (a union with a small solid
/// far away, so the engine has nothing else to do).
fn engine_takes(t: &TriSolid) -> Result<(), String> {
    let far = glam::DVec3::splat(1000.0);
    let tetra = TriSolid {
        positions: vec![
            far,
            far + glam::DVec3::X,
            far + glam::DVec3::Y,
            far + glam::DVec3::Z,
        ],
        triangles: vec![[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]],
        face_ids: vec![0, 1, 2, 3],
    };
    match default_engine().unwrap().run(t, &tetra, BoolOp::Union) {
        Err(e @ BooleanError::NotManifold(..)) => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Every solid's two meshes closed, and the engine taking the boolean's.
fn meshes_closed(m: &Model) -> Result<(), String> {
    for (id, o) in m.objects() {
        let b = polys_tri_solid(&o.brep().to_polys(), 0).map_err(|e| e.to_string())?;
        let e = o.tri_solid().map_err(|e| e.to_string())?;
        let (ob, oe) = (open_edges(&b), open_edges(&e));
        if ob + oe > 0 {
            return Err(format!(
                "object {id}: {ob} open edge(s) in the boolean's mesh, {oe} in the exporters'"
            ));
        }
        engine_takes(&b).map_err(|e| format!("object {id}: {e}"))?;
    }
    Ok(())
}

/// The issue's five steps and a sixth, exactly as reported: a 38 x 3/4 x 20 in board, three
/// 9 x 7 in notches up from its bottom edge, then 8 x 4 in holes 14 in from the bottom. On
/// main the fifth push was refused with "push/pull through the solid: operand 0 is not a
/// closed manifold: NotManifold". Each step now goes through and takes away exactly its own
/// volume, and the board stays one valid solid with closed meshes.
#[test]
fn issue_166_five_holes_and_a_sixth() {
    let (mut m, mut ops) = board(38.0, 0.75, 20.0);
    let steps = [
        [2.0, 0.0, 11.0, 7.0],
        [12.0, 0.0, 21.0, 7.0],
        [22.0, 0.0, 31.0, 7.0],
        [2.5, 14.0, 10.5, 18.0],
        [12.5, 14.0, 20.5, 18.0],
        [22.5, 14.0, 30.5, 18.0],
    ];
    let mut left = 38.0 * 20.0 * 0.75;
    for (i, &r) in steps.iter().enumerate() {
        let step = i + 1;
        let inside = draw(&mut m, &mut ops, r)
            .unwrap_or_else(|e| panic!("step {step}: draw: {e}"))
            .unwrap_or_else(|| panic!("step {step}: the rectangle enclosed no face"));
        meshes_closed(&m).unwrap_or_else(|e| panic!("step {step}, drawn: {e}"));
        push(&mut m, &mut ops, inside, 0.75).unwrap_or_else(|e| panic!("step {step}: push: {e}"));
        check_model(&m).unwrap_or_else(|e| panic!("step {step}: {e}"));
        meshes_closed(&m).unwrap_or_else(|e| panic!("step {step}, pushed: {e}"));
        left -= (r[2] - r[0]) * (r[3] - r[1]) * 0.75;
        let st = m.stats();
        assert_eq!(st.objects, 1, "step {step}");
        assert!(
            (st.volume_m3 / IN.powi(3) - left).abs() < 1e-9,
            "step {step}: {} in3, want {left}",
            st.volume_m3 / IN.powi(3)
        );
        // Notches leave the board one piece with no tunnel; each hole is one more.
        assert_eq!(st.genus, step.saturating_sub(3) as i64, "step {step}");
    }
    // The same ops are a repro case, replayed with every fuzzer invariant (undo, redo, the
    // log replayed, the save read back) by tests/repro.rs, every op taken. On main it
    // replayed too, the fifth push refused cleanly (and so the sixth, on the face it would
    // have left), so this test is the one that failed there.
    if let Some(out) = std::env::var_os("LANE104_WRITE_OPS") {
        std::fs::write(out, serde_json::to_string_pretty(&ops).unwrap()).unwrap();
    }
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/repro/2026-11-30-holes-in-line-through-a-notched-board.json");
    let repro: sawhorse_kernel::testing::Repro =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    assert_eq!(repro.ops, ops, "the repro file holds this test's ops");
    let run = repro.check().unwrap();
    assert_eq!((run.accepted, run.refused), (ops.len(), 0));
}

/// The smallest board and step that failed: 3 x 3/4 x 3 in, one 1/2 x 1 in hole through,
/// then a second the same height beside it (bottom edges in line). The notches were not
/// needed, nor even the first push: two rectangles drawn in line already left the front
/// face's triangles open, so the drawn board's STL was not watertight.
#[test]
fn a_second_hole_in_line_with_the_first_goes_through() {
    let (mut m, mut ops) = board(3.0, 0.75, 3.0);
    let a = draw(&mut m, &mut ops, [0.5, 1.0, 1.0, 2.0])
        .unwrap()
        .unwrap();
    push(&mut m, &mut ops, a, 0.75).unwrap();
    let b = draw(&mut m, &mut ops, [2.0, 1.0, 2.5, 2.0])
        .unwrap()
        .unwrap();
    meshes_closed(&m).unwrap();
    push(&mut m, &mut ops, b, 0.75).unwrap();
    check_model(&m).unwrap();
    meshes_closed(&m).unwrap();
    let st = m.stats();
    assert_eq!(st.genus, 2);
    assert!((st.volume_m3 / IN.powi(3) - (9.0 - 2.0 * 0.5) * 0.75).abs() < 1e-9);

    // Only drawn, not pushed: both meshes closed, and the second rectangle pushes through.
    let (mut m, mut ops) = board(3.0, 0.75, 3.0);
    draw(&mut m, &mut ops, [0.5, 1.0, 1.0, 2.0])
        .unwrap()
        .unwrap();
    let b = draw(&mut m, &mut ops, [2.0, 1.0, 2.5, 2.0])
        .unwrap()
        .unwrap();
    meshes_closed(&m).unwrap();
    push(&mut m, &mut ops, b, 0.75).unwrap();
    meshes_closed(&m).unwrap();
}

/// Autofold (moving a corner off a face's plane folds the face into triangles,
/// `transform::fold`) uses the same triangles: the front with two rectangles drawn in line,
/// its top left corner pulled 1/2 in forward. The folded board is a valid solid with closed
/// meshes, and its volume is the board's plus the wedge the move adds.
#[test]
fn a_face_with_holes_in_line_folds_closed() {
    let (mut m, mut ops) = board(3.0, 0.75, 3.0);
    draw(&mut m, &mut ops, [0.5, 1.0, 1.0, 2.0])
        .unwrap()
        .unwrap();
    draw(&mut m, &mut ops, [2.0, 1.0, 2.5, 2.0])
        .unwrap()
        .unwrap();
    let before = m.stats().volume_m3;
    m.apply(&Op::TransformGeometry {
        object: 1,
        points: vec![[0.0, 0.0, 3.0 * IN]],
        xform: sawhorse_kernel::transform::Xform::translation(glam::DVec3::new(
            0.0,
            -0.5 * IN,
            0.0,
        )),
        autofold: true,
    })
    .unwrap();
    check_model(&m).unwrap();
    meshes_closed(&m).unwrap();
    assert!(m.stats().volume_m3 > before);
}

/// The issue's board with its three notches pushed through (428.25 in3), every step
/// checked: the start of the reporter's other tries.
fn notched_board() -> (Model, Vec<Op>) {
    let (mut m, mut ops) = board(38.0, 0.75, 20.0);
    for r in [
        [2.0, 0.0, 11.0, 7.0],
        [12.0, 0.0, 21.0, 7.0],
        [22.0, 0.0, 31.0, 7.0],
    ] {
        let f = draw(&mut m, &mut ops, r).unwrap().unwrap();
        push(&mut m, &mut ops, f, 0.75).unwrap();
        step_ok(&m, "notch");
    }
    assert_in3(&m, 428.25, "notched");
    (m, ops)
}

const LEFT: [f64; 4] = [2.5, 14.0, 10.5, 18.0];
const MIDDLE: [f64; 4] = [12.5, 14.0, 20.5, 18.0];
const RIGHT: [f64; 4] = [22.5, 14.0, 30.5, 18.0];

/// `check_model`, both meshes closed and the engine taking the boolean's mesh.
fn step_ok(m: &Model, at: &str) {
    check_model(m).unwrap_or_else(|e| panic!("{at}: {e}"));
    meshes_closed(m).unwrap_or_else(|e| panic!("{at}: {e}"));
}

fn assert_in3(m: &Model, want: f64, at: &str) {
    let got = m.stats().volume_m3 / IN.powi(3);
    assert!((got - want).abs() < 1e-9, "{at}: {got} in3, want {want}");
}

/// Draw `r` on the front and check the step; the face it encloses.
fn drawn(m: &mut Model, ops: &mut Vec<Op>, r: [f64; 4], at: &str) -> u64 {
    let f = draw(m, ops, r)
        .unwrap_or_else(|e| panic!("{at}: {e}"))
        .unwrap_or_else(|| panic!("{at}: enclosed no face"));
    step_ok(m, &format!("{at}, drawn"));
    f
}

/// Push `face` through and check the step and the volume left.
fn pushed(m: &mut Model, ops: &mut Vec<Op>, face: u64, want: f64, at: &str) {
    push(m, ops, face, 0.75).unwrap_or_else(|e| panic!("{at}: {e}"));
    step_ok(m, &format!("{at}, pushed"));
    assert_in3(m, want, at);
}

/// The reporter's other tries on the issue's notched board (#166, lane 104), each 8 x 4 in
/// hole 24 in3. A: the left hole through; the middle rectangle drawn and left; the right
/// one drawn and pushed (refused before the fix); then the middle one pushed.
#[test]
fn the_reporters_try_a_a_rectangle_left_drawn_beside_the_next() {
    let (mut m, mut ops) = notched_board();
    let left = drawn(&mut m, &mut ops, LEFT, "A left");
    pushed(&mut m, &mut ops, left, 404.25, "A left");
    let middle = drawn(&mut m, &mut ops, MIDDLE, "A middle");
    let right = drawn(&mut m, &mut ops, RIGHT, "A right");
    pushed(&mut m, &mut ops, right, 380.25, "A right");
    pushed(&mut m, &mut ops, middle, 356.25, "A middle");
    assert_eq!(m.stats().genus, 3);
}

/// B: the middle hole first. Taken before the fix too; this pins that it stays so.
#[test]
fn the_reporters_try_b_the_middle_hole_first() {
    let (mut m, mut ops) = notched_board();
    let middle = drawn(&mut m, &mut ops, MIDDLE, "B middle");
    pushed(&mut m, &mut ops, middle, 404.25, "B middle");
}

/// C: the right hole first. Taken before the fix too; this pins that it stays so.
#[test]
fn the_reporters_try_c_the_right_hole_first() {
    let (mut m, mut ops) = notched_board();
    let right = drawn(&mut m, &mut ops, RIGHT, "C right");
    pushed(&mut m, &mut ops, right, 404.25, "C right");
}

/// D: the board as Undo one press short of the notched board leaves it, the left rectangle
/// drawn but not pushed; then the middle rectangle drawn and pushed (refused before the
/// fix, in a headless browser build too).
#[test]
fn the_reporters_try_d_undo_one_press_short() {
    let (mut m, mut ops) = notched_board();
    drawn(&mut m, &mut ops, LEFT, "D left");
    let middle = drawn(&mut m, &mut ops, MIDDLE, "D middle");
    pushed(&mut m, &mut ops, middle, 404.25, "D middle");
    assert_eq!(m.stats().genus, 1);
}

/// Holes and notches in line every way the grid allows (bottoms, tops, both, sides, a
/// notch's top with a hole's bottom, three in a row, on the back face too): every step's
/// meshes closed and every push taken.
#[test]
fn holes_in_line_every_way() {
    type Steps = &'static [[f64; 4]];
    let cases: &[(&str, Steps)] = &[
        ("bottoms", &[[1.0, 4.0, 4.0, 6.0], [5.0, 4.0, 8.0, 7.0]]),
        ("tops", &[[1.0, 4.0, 4.0, 6.0], [5.0, 3.0, 8.0, 6.0]]),
        ("both", &[[1.0, 4.0, 4.0, 6.0], [5.0, 4.0, 8.0, 6.0]]),
        ("sides", &[[4.0, 1.0, 6.0, 4.0], [4.0, 5.0, 6.0, 8.0]]),
        (
            "three in a row",
            &[
                [1.0, 4.0, 3.0, 6.0],
                [4.0, 4.0, 6.0, 6.0],
                [7.0, 4.0, 9.0, 6.0],
            ],
        ),
        (
            "right to left",
            &[
                [7.0, 4.0, 9.0, 6.0],
                [4.0, 4.0, 6.0, 6.0],
                [1.0, 4.0, 3.0, 6.0],
            ],
        ),
        (
            "notch top, hole bottom",
            &[[1.0, 0.0, 4.0, 3.0], [5.0, 3.0, 8.0, 5.0]],
        ),
        (
            "a grid of four",
            &[
                [1.0, 1.0, 4.0, 4.0],
                [6.0, 1.0, 9.0, 4.0],
                [1.0, 6.0, 4.0, 9.0],
                [6.0, 6.0, 9.0, 9.0],
            ],
        ),
    ];
    for &(name, steps) in cases {
        let (mut m, mut ops) = board(10.0, 0.75, 10.0);
        for (i, &r) in steps.iter().enumerate() {
            let inside = draw(&mut m, &mut ops, r)
                .unwrap_or_else(|e| panic!("{name}, step {}: {e}", i + 1))
                .unwrap();
            meshes_closed(&m).unwrap_or_else(|e| panic!("{name}, step {}, drawn: {e}", i + 1));
            push(&mut m, &mut ops, inside, 0.75)
                .unwrap_or_else(|e| panic!("{name}, step {}: {e}", i + 1));
            check_model(&m).unwrap_or_else(|e| panic!("{name}, step {}: {e}", i + 1));
            meshes_closed(&m).unwrap_or_else(|e| panic!("{name}, step {}: {e}", i + 1));
        }
    }
}

/// splitmix64: a small seeded generator, so a sweep is the same on every machine.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    /// 0..n
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
    fn chance(&mut self, p: f64) -> bool {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64 <= p
    }
}

#[derive(Default, Debug)]
struct Tally {
    boards: usize,
    draws: usize,
    drawn: usize,
    enclosed: usize,
    pushes: usize,
    pushed: usize,
    refused: std::collections::BTreeMap<String, usize>,
    /// Steps after which a check failed: the model's own (`check_model`), a mesh open, or
    /// the engine refusing a solid's mesh.
    model_bad: usize,
    mesh_bad: usize,
    failures: Vec<String>,
}

impl Tally {
    fn refuse(&mut self, what: &str, e: &str) {
        let short: String = e.chars().take(80).collect();
        *self.refused.entry(format!("{what}: {short}")).or_default() += 1;
    }
    fn after(&mut self, m: &Model, at: &str) {
        if let Err(e) = check_model(m) {
            self.model_bad += 1;
            self.failures.push(format!("{at}: {e}"));
        }
        if let Err(e) = meshes_closed(m) {
            self.mesh_bad += 1;
            self.failures.push(format!("{at}: {e}"));
        }
    }
}

/// Boards with notches and holes on a guide grid (whole or half inches, edges often copied
/// from an earlier rectangle so they fall in line), each rectangle drawn on the front and
/// pushed through. Every step is checked with `check_model`, both meshes closed, and the
/// engine taking the boolean's mesh.
fn sweep(cases: usize, seed: u64) -> Tally {
    let mut rng = Rng(seed);
    let mut t = Tally::default();
    for case in 0..cases {
        let g = if rng.chance(0.5) { 1.0 } else { 0.5 };
        let cells = |rng: &mut Rng, lo: u64, hi: u64| (lo + rng.below(hi - lo + 1)) as f64;
        let w = cells(&mut rng, 8, 40);
        let h = cells(&mut rng, 6, 24);
        let d = if rng.chance(0.8) { 0.75 } else { 1.5 };
        let (mut m, mut ops) = board(w, d, h);
        t.boards += 1;
        let mut rects: Vec<[f64; 4]> = Vec::new();
        for step in 0..2 + rng.below(6) {
            let (nw, nh) = ((w / g) as u64, (h / g) as u64);
            let rw = cells(&mut rng, 1, (nw / 3).max(1)) * g;
            let rh = cells(&mut rng, 1, (nh / 3).max(1)) * g;
            let mut x0 = rng.below(nw - (rw / g) as u64 + 1) as f64 * g;
            let mut z0 = rng.below(nh - (rh / g) as u64 + 1) as f64 * g;
            if let Some(prev) =
                (!rects.is_empty()).then(|| rects[rng.below(rects.len() as u64) as usize])
            {
                // In line with an earlier rectangle: its bottom, its top, or its sides.
                match rng.below(5) {
                    0 => z0 = prev[1],
                    1 => z0 = (prev[3] - rh).max(0.0),
                    2 => x0 = prev[0],
                    _ => {}
                }
            }
            if rng.chance(0.2) {
                z0 = 0.0;
            }
            let (x1, z1) = ((x0 + rw).min(w), (z0 + rh).min(h));
            if (z0 == 0.0 && z1 == h) || (x0 == 0.0 && x1 == w) {
                continue;
            }
            let r = [x0, z0, x1, z1];
            rects.push(r);
            let at = format!("seed {seed} board {case} ({w} x {d} x {h} in) step {step} {r:?}");
            t.draws += 1;
            let inside = match draw(&mut m, &mut ops, r) {
                Ok(inside) => inside,
                Err(e) => {
                    t.refuse("draw", &e);
                    continue;
                }
            };
            t.drawn += 1;
            t.after(&m, &format!("{at}, drawn"));
            let Some(face) = inside else { continue };
            t.enclosed += 1;
            t.pushes += 1;
            match push(&mut m, &mut ops, face, d) {
                Ok(()) => {
                    t.pushed += 1;
                    t.after(&m, &format!("{at}, pushed"));
                }
                Err(e) => t.refuse("push", &e),
            }
            if m.object(1).is_none() {
                break;
            }
        }
    }
    t
}

/// A short sweep on every run; the long one is `guide_grid_sweep_long` (ignored).
#[test]
fn guide_grid_sweep() {
    let t = sweep(24, 20261130);
    assert_eq!((t.model_bad, t.mesh_bad), (0, 0), "{:#?}", t.failures);
    assert!(t.pushed > 24, "{t:?}");
}

/// `FUZZ_CASES` boards (default 2,000) from `FUZZ_SEED` (default 20261130), printed as one
/// line of counts. Lane 104 ran it against main and the fix: see the CHANGELOG.
#[test]
#[ignore]
fn guide_grid_sweep_long() {
    let cases = std::env::var("FUZZ_CASES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2000);
    let seed = std::env::var("FUZZ_SEED")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(20261130);
    let t = sweep(cases, seed);
    println!(
        "[guide-grid-sweep] seed {seed} boards {} draws {} drawn {} enclosed {} pushes {} pushed {} model_bad {} mesh_bad {}",
        t.boards, t.draws, t.drawn, t.enclosed, t.pushes, t.pushed, t.model_bad, t.mesh_bad
    );
    for (why, n) in &t.refused {
        println!("[guide-grid-sweep] refused {n} x {why}");
    }
    for f in t.failures.iter().take(10) {
        println!("[guide-grid-sweep] failure {f}");
    }
    assert_eq!((t.model_bad, t.mesh_bad), (0, 0));
}

// ---- Lane 105 (#168): boards turned or made at an angle that is not a quarter turn ------

use glam::DVec3;
use sawhorse_kernel::transform::Xform;

/// Where a board's face to draw on is: each point (x, z) inches in the board's own frame
/// (x along its width from the left, z up its height from the bottom) placed in the world,
/// and the face's outward normal.
struct Front {
    at: Box<dyn Fn(f64, f64) -> [f64; 3]>,
    normal: DVec3,
}

/// A board as [`board`] makes it, then turned by `angle` radians about `axis` (through the
/// origin) and moved by `shift` metres, as the Rotate and Move tools turn and move a whole
/// solid. Its faces' frames turn with it (`transform::map_plane`), so a line along the board
/// stays a line along the face's own axes; on a board made at an angle it runs at that angle
/// in the face's frame. In both, corners in line along the board are off their line by up
/// to about one unit in the last place (measured once, lane 105, on the board of
/// `a_board_made_at_an_angle_takes_notches_in_line_with_a_hole`), and earcut cut flat
/// triangles along the line in both; only the board made at an angle was left open. Why
/// turned boards were not is not established.
fn turned_board(
    w: f64,
    d: f64,
    h: f64,
    axis: DVec3,
    angle: f64,
    shift: DVec3,
) -> (Model, Vec<Op>, Front) {
    let (mut m, mut ops) = board(w, d, h);
    let xform = Xform::translation(shift).after(&Xform::rotation(DVec3::ZERO, axis, angle));
    let op = Op::Transform {
        objects: vec![1],
        xform,
        nodes: vec![],
    };
    m.apply(&op).unwrap();
    ops.push(op);
    let a = xform.to_affine();
    let front = Front {
        at: Box::new(move |x, z| {
            a.transform_point3(DVec3::new(x * IN, 0.0, z * IN))
                .to_array()
        }),
        normal: a.transform_vector3(DVec3::NEG_Y),
    };
    (m, ops, front)
}

/// A board `w` by `h` inches lying on the ground, `d` thick, made at an angle: its outline
/// drawn on the ground turned `angle` radians about the vertical and moved by `shift`
/// (metres, on the ground), as the Rotated Rectangle tool draws it, then pulled up `d`. Its
/// top face's frame is the ground's (x and y), not the board's, so corners in line along the
/// board are in line in that frame only to rounding. The face to draw on is the top.
fn board_made_at_an_angle(
    w: f64,
    d: f64,
    h: f64,
    angle: f64,
    shift: DVec3,
) -> (Model, Vec<Op>, Front) {
    let turn = Xform::rotation(DVec3::ZERO, DVec3::Z, angle).to_affine();
    let ground =
        move |x: f64, y: f64| turn.transform_point3(DVec3::new(x * IN, y * IN, 0.0)) + shift;
    let ops = vec![
        Op::NewSketch {
            origin: [0.0; 3],
            normal: [0.0, 0.0, 1.0],
        },
        Op::AddPolyline {
            sketch: 1,
            points: [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)]
                .map(|(x, y)| {
                    let p = ground(x, y);
                    [p.x, p.y]
                })
                .to_vec(),
            closed: true,
        },
        Op::Extrude {
            sketch: 1,
            region: 1,
            distance: d * IN,
        },
    ];
    let mut m = Model::new();
    for op in &ops {
        m.apply(op).unwrap();
    }
    let top = Front {
        at: Box::new(move |x, z| {
            let p = ground(x, z);
            [p.x, p.y, p.z + d * IN]
        }),
        normal: DVec3::Z,
    };
    (m, ops, top)
}

/// The Rectangle tool on a turned board's face `front`, from (x0, z0) to (x1, z1) inches in
/// the board's own frame: the face the rectangle encloses.
fn draw_turned(
    m: &mut Model,
    ops: &mut Vec<Op>,
    front: &Front,
    r: [f64; 4],
) -> Result<Option<u64>, String> {
    let [x0, z0, x1, z1] = r;
    let face = face_facing(m, front.normal.to_array()).ok_or("no face to draw on")?;
    let at = &front.at;
    let op = Op::Draw {
        target: DrawTarget::Face { object: 1, face },
        points: vec![at(x0, z0), at(x1, z0), at(x1, z1), at(x0, z1)],
        closed: true,
        curve: None,
    };
    let out = m.apply(&op).map_err(|e| e.to_string())?;
    ops.push(op);
    match out {
        OpOutcome::Drawn { inside, .. } => Ok(inside),
        other => Err(format!("drawn as {other:?}")),
    }
}

/// One rectangle at a time drawn on `front` and pushed through `d`: after each draw and each
/// push `check_model`, both meshes closed and the engine taking the boolean's, and after
/// each push the volume left (in3, worked out by hand by the caller) and the genus.
fn steps_on(
    m: &mut Model,
    ops: &mut Vec<Op>,
    front: &Front,
    d: f64,
    steps: &[([f64; 4], f64, i64)],
) {
    for (i, &(r, want, genus)) in steps.iter().enumerate() {
        let at = format!("step {} {r:?}", i + 1);
        let face = draw_turned(m, ops, front, r)
            .unwrap_or_else(|e| panic!("{at}: draw: {e}"))
            .unwrap_or_else(|| panic!("{at}: enclosed no face"));
        step_ok(m, &format!("{at}, drawn"));
        push(m, ops, face, d).unwrap_or_else(|e| panic!("{at}: push: {e}"));
        step_ok(m, &format!("{at}, pushed"));
        assert_in3(m, want, &at);
        let st = m.stats();
        assert_eq!((st.objects, st.genus), (1, genus), "{at}");
    }
}

/// #168 at the kernel level, found by lane 105's search (and in `turned_board_sweep_long`'s
/// kind of board): a 43 x 20 in board, 3/4 in thick, made at 57.6 degrees (1.006 rad) on the
/// ground with the Rotated Rectangle tool and pulled up; on its top a 2 x 2 in hole 6 in up,
/// then three 3 x 6 in notches up from the bottom edge, their tops in line with the hole's
/// bottom. On the code before lane 105, once the last notch was drawn the top's triangles
/// did not meet (5 edges of the solid's mesh open, its STL not watertight) and the push was
/// refused with "operand 0 is not a closed manifold": the top's corners on the line 6 in up
/// are in line only to rounding in the top's frame (the ground's), and earcut cut a flat
/// triangle along it. Volumes by hand: 43 x 20 x 3/4 = 645 in3, less 3 for the hole and
/// 13.5 for each notch.
#[test]
fn a_board_made_at_an_angle_takes_notches_in_line_with_a_hole() {
    let (mut m, mut ops, top) =
        board_made_at_an_angle(43.0, 0.75, 20.0, 1.0059725409082159, DVec3::ZERO);
    step_ok(&m, "board");
    assert_in3(&m, 645.0, "board");
    steps_on(
        &mut m,
        &mut ops,
        &top,
        0.75,
        &[
            ([29.0, 6.0, 31.0, 8.0], 642.0, 1),
            ([32.0, 0.0, 35.0, 6.0], 628.5, 1),
            ([2.0, 0.0, 5.0, 6.0], 615.0, 1),
            ([36.0, 0.0, 39.0, 6.0], 601.5, 1),
        ],
    );
}

/// The second board lane 105's search found: 20 x 11 in, 3/4 in thick, made at 246 degrees
/// (4.294 rad); on its top a 1 x 2 in and a 2 x 2 in notch down from the top edge, then a
/// 2 x 1 in hole and a 1 x 2 in hole whose tops are in line with the notches' bottoms (9 in
/// up). Before lane 105 the last hole, once drawn, left the mesh open and its push was
/// refused as "not a closed manifold". By hand: 165 in3, less 1.5, 3, 1.5 and 1.5.
#[test]
fn a_board_made_at_an_angle_takes_holes_in_line_with_notches_from_the_top() {
    let (mut m, mut ops, top) =
        board_made_at_an_angle(20.0, 0.75, 11.0, 4.2939194266861, DVec3::ZERO);
    step_ok(&m, "board");
    steps_on(
        &mut m,
        &mut ops,
        &top,
        0.75,
        &[
            ([3.0, 9.0, 4.0, 11.0], 163.5, 0),
            ([13.0, 9.0, 15.0, 11.0], 160.5, 0),
            ([9.0, 8.0, 11.0, 9.0], 159.0, 1),
            ([1.0, 7.0, 2.0, 9.0], 157.5, 2),
        ],
    );
}

/// Triangles of `t` flat to rounding: a corner within a billionth of the opposite edge's
/// length of that edge's line, between its ends (the tessellator's own rule for a corner on
/// an edge, in three dimensions).
fn flat_triangles(t: &TriSolid) -> usize {
    t.triangles
        .iter()
        .filter(|tr| {
            let p = tr.map(|i| t.positions[i as usize]);
            (0..3).any(|j| {
                let (a, b, c) = (p[j], p[(j + 1) % 3], p[(j + 2) % 3]);
                let ab = b - a;
                let s = (c - a).dot(ab) / ab.length_squared();
                s > 0.0 && s < 1.0 && ab.cross(c - a).length() / ab.length() <= 1e-9 * ab.length()
            })
        })
        .count()
}

/// A flat triangle that meets its neighbours edge for edge stays in a face's triangles
/// (lane 105 drops only flat triangles that leave the mesh open, and only where the face
/// would otherwise be open). Such a triangle has no area: `to_manifold` hands it to the
/// engine like any other (its three corners are different points, so the mesh is still a
/// closed manifold, and the engine's own clean-up takes degenerate triangles out), and the
/// STL writer gives it a zero normal (`normalize_or_zero`) while 3MF and OBJ write corners
/// only. This board's top keeps one after its third step (found by lane 105's search): both
/// meshes closed after every step, the engine taking the boolean's mesh with the flat
/// triangle in it, and a fourth push through that face taking away exactly its volume. By
/// hand: 14 x 13 x 3/4 = 136.5 in3, less 3, 1.5, 1.5 and 0.75.
#[test]
fn a_flat_triangle_that_meets_its_neighbours_is_taken_by_the_engine() {
    let shift = DVec3::new(39.66195363638359, 14.674373043903921, 0.0);
    let (mut m, mut ops, top) =
        board_made_at_an_angle(14.0, 0.75, 13.0, 0.24678863715251556, shift);
    steps_on(
        &mut m,
        &mut ops,
        &top,
        0.75,
        &[
            ([1.0, 11.0, 3.0, 13.0], 133.5, 0),
            ([7.0, 5.0, 9.0, 6.0], 132.0, 1),
            ([4.0, 11.0, 5.0, 13.0], 130.5, 1),
        ],
    );
    let o = m.object(1).unwrap();
    let boolean = polys_tri_solid(&o.brep().to_polys(), 0).unwrap();
    let export = o.tri_solid().unwrap();
    assert!(flat_triangles(&boolean) > 0 && flat_triangles(&export) > 0);
    assert_eq!((open_edges(&boolean), open_edges(&export)), (0, 0));
    engine_takes(&boolean).unwrap();
    steps_on(
        &mut m,
        &mut ops,
        &top,
        0.75,
        &[([10.0, 2.0, 11.0, 3.0], 129.75, 2)],
    );
}

/// Rectangles for a board made at an angle, `w` by `h` cells of `g` inches, in the order they
/// are drawn and pushed: notches up from the bottom edge to one height and down from the top
/// edge to another, and holes whose bottom or top is in line with the notches' ends, side by
/// side along the board (every corner on such a line is in line only to rounding once the
/// board is turned). Lane 105's search for a refusal at the kernel level found them here.
fn notches_and_holes_in_line(rng: &mut Rng, w: u64, h: u64, g: f64) -> Vec<[f64; 4]> {
    let range = |rng: &mut Rng, lo: u64, hi: u64| lo + rng.below(hi - lo);
    let nb = range(rng, 4, h / 2);
    let nt = h - range(rng, 2, h / 3);
    let mut v = Vec::new();
    let mut x = range(rng, 1, 3);
    while x + 3 < w && v.len() < 14 {
        let ww = range(rng, 1, 4);
        v.push(match rng.below(4) {
            0 => [x, 0, x + ww, nb],
            1 => [x, nt, x + ww, h],
            2 => [x, nb, x + ww, nb + range(rng, 1, 4)],
            _ => [x, (nt - range(rng, 1, 3)).min(nt - 1), x + ww, nt],
        });
        x += ww + range(rng, 1, 3);
    }
    for i in (1..v.len()).rev() {
        v.swap(i, rng.below(i as u64 + 1) as usize);
    }
    v.iter().map(|r| r.map(|c| c as f64 * g)).collect()
}

/// Rectangles on the guide grid of [`sweep`] for a board `w` by `h` inches.
fn guide_grid_rects(rng: &mut Rng, w: f64, h: f64, g: f64) -> Vec<[f64; 4]> {
    let cells = |rng: &mut Rng, lo: u64, hi: u64| (lo + rng.below(hi - lo + 1)) as f64;
    let mut rects: Vec<[f64; 4]> = Vec::new();
    for _ in 0..2 + rng.below(6) {
        let (nw, nh) = ((w / g) as u64, (h / g) as u64);
        let rw = cells(rng, 1, (nw / 3).max(1)) * g;
        let rh = cells(rng, 1, (nh / 3).max(1)) * g;
        let mut x0 = rng.below(nw - (rw / g) as u64 + 1) as f64 * g;
        let mut z0 = rng.below(nh - (rh / g) as u64 + 1) as f64 * g;
        if let Some(prev) =
            (!rects.is_empty()).then(|| rects[rng.below(rects.len() as u64) as usize])
        {
            match rng.below(5) {
                0 => z0 = prev[1],
                1 => z0 = (prev[3] - rh).max(0.0),
                2 => x0 = prev[0],
                _ => {}
            }
        }
        if rng.chance(0.2) {
            z0 = 0.0;
        }
        let (x1, z1) = ((x0 + rw).min(w), (z0 + rh).min(h));
        if (z0 == 0.0 && z1 == h) || (x0 == 0.0 && x1 == w) {
            continue;
        }
        rects.push([x0, z0, x1, z1]);
    }
    rects
}

/// Boards made at an angle on the ground (half of them; notches and holes in line, drawn
/// on the top) or made square and turned whole about the board's front normal, the
/// vertical or a skew axis (the other half; rectangles on the guide grid drawn on the
/// front), by a random angle that is not a quarter turn, moved up to 5 km out. Every
/// rectangle is drawn and pushed through, and every step checked as in [`sweep`]; a push
/// refused as "not a closed manifold" is a failure too.
fn turned_sweep(cases: usize, seed: u64) -> Tally {
    let mut rng = Rng(seed);
    let unit = |rng: &mut Rng| (rng.next() >> 11) as f64 / (1u64 << 53) as f64;
    let mut t = Tally::default();
    for case in 0..cases {
        let made = rng.chance(0.5);
        let mut angle = unit(&mut rng) * std::f64::consts::TAU;
        if (angle / std::f64::consts::FRAC_PI_2).fract() == 0.0 {
            angle += 0.1;
        }
        let up = if made { 0.0 } else { 1.0 };
        let shift = match rng.below(3) {
            0 => DVec3::ZERO,
            1 => {
                DVec3::new(
                    unit(&mut rng) - 0.5,
                    unit(&mut rng) - 0.5,
                    up * unit(&mut rng),
                ) * 100.0
            }
            _ => {
                DVec3::new(
                    unit(&mut rng) - 0.5,
                    unit(&mut rng) - 0.5,
                    up * unit(&mut rng),
                ) * 10_000.0
            }
        };
        let d = if rng.chance(0.8) { 0.75 } else { 1.5 };
        let (w, h, axis, rects, (mut m, mut ops, front)) = if made {
            let g = [1.0, 0.5, 0.25][rng.below(3) as usize];
            let (cw, ch) = (14 + rng.below(34), 10 + rng.below(18));
            let rects = notches_and_holes_in_line(&mut rng, cw, ch, g);
            let (w, h) = (cw as f64 * g, ch as f64 * g);
            (
                w,
                h,
                DVec3::Z,
                rects,
                board_made_at_an_angle(w, d, h, angle, shift),
            )
        } else {
            let g = if rng.chance(0.5) { 1.0 } else { 0.5 };
            let w = (8 + rng.below(33)) as f64;
            let h = (6 + rng.below(19)) as f64;
            let axis = match rng.below(3) {
                0 => DVec3::Y,
                1 => DVec3::Z,
                _ => DVec3::new(
                    unit(&mut rng) - 0.5,
                    unit(&mut rng) - 0.5,
                    unit(&mut rng) - 0.5,
                ),
            };
            let rects = guide_grid_rects(&mut rng, w, h, g);
            (w, h, axis, rects, turned_board(w, d, h, axis, angle, shift))
        };
        t.boards += 1;
        for (step, r) in rects.into_iter().enumerate() {
            let at = format!(
                "seed {seed} board {case} ({w} x {d} x {h} in, made {made}, {angle:?} rad about {axis}, out {shift:?}) step {step} {r:?}"
            );
            t.draws += 1;
            let inside = match draw_turned(&mut m, &mut ops, &front, r) {
                Ok(inside) => inside,
                Err(e) => {
                    t.refuse("draw", &e);
                    continue;
                }
            };
            t.drawn += 1;
            t.after(&m, &format!("{at}, drawn"));
            let Some(face) = inside else { continue };
            t.enclosed += 1;
            t.pushes += 1;
            match push(&mut m, &mut ops, face, d) {
                Ok(()) => {
                    t.pushed += 1;
                    t.after(&m, &format!("{at}, pushed"));
                }
                Err(e) => {
                    if e.contains("not a closed manifold") {
                        t.failures.push(format!("{at}: push refused: {e}"));
                    }
                    t.refuse("push", &e)
                }
            }
            if m.object(1).is_none() {
                break;
            }
        }
    }
    t
}

/// A short sweep of turned boards on every run; the long one is `turned_board_sweep_long`
/// (ignored).
#[test]
fn turned_board_sweep() {
    let t = turned_sweep(24, 20261201);
    let manifold: usize = t
        .refused
        .iter()
        .filter(|(k, _)| k.contains("not a closed manifold"))
        .map(|(_, n)| n)
        .sum();
    assert_eq!(
        (t.model_bad, t.mesh_bad, manifold),
        (0, 0, 0),
        "{:#?}",
        t.failures
    );
    assert!(t.pushed > 24, "{t:?}");
}

/// `FUZZ_CASES` turned boards (default 2,000) from `FUZZ_SEED` (default 20261201), printed
/// as one line of counts. Lane 105 ran it against the code before it and the fix: see the
/// CHANGELOG.
#[test]
#[ignore]
fn turned_board_sweep_long() {
    let cases = std::env::var("FUZZ_CASES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2000);
    let seed = std::env::var("FUZZ_SEED")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(20261201);
    let t = turned_sweep(cases, seed);
    let manifold = t
        .refused
        .iter()
        .filter(|(k, _)| k.contains("not a closed manifold"))
        .map(|(_, n)| n)
        .sum::<usize>();
    println!(
        "[turned-board-sweep] seed {seed} boards {} draws {} drawn {} enclosed {} pushes {} pushed {} refused-not-manifold {manifold} model_bad {} mesh_bad {}",
        t.boards, t.draws, t.drawn, t.enclosed, t.pushes, t.pushed, t.model_bad, t.mesh_bad
    );
    for (why, n) in &t.refused {
        println!("[turned-board-sweep] refused {n} x {why}");
    }
    for f in t.failures.iter().take(20) {
        println!("[turned-board-sweep] failure {f}");
    }
    assert_eq!((t.model_bad, t.mesh_bad, manifold), (0, 0, 0));
}

/// The one op of CI's long fuzz (seed 20261011, 10,000 sequences) whose outcome this fix
/// changed: on main the last push/pull here was refused with "operand 0 is not a closed
/// manifold" though the solid was valid; now it is taken, and the sequence keeps every
/// fuzzer invariant.
#[test]
fn a_long_fuzz_push_refused_before_is_taken() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(
        "tests/repro/2026-11-30-long-fuzz-push-through-a-face-whose-triangles-were-open.json",
    );
    let repro: sawhorse_kernel::testing::Repro =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut d = sawhorse_kernel::Document::new();
    let mut last = Ok(());
    for op in &repro.ops {
        last = d.apply(op).map(|_| ()).map_err(|e| e.to_string());
    }
    last.unwrap();
    check_model(d.model()).unwrap();
    meshes_closed(d.model()).unwrap();
    repro.check().unwrap();
}
