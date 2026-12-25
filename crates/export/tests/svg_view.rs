//! The 3D view saved as SVG (`svg::view`), seen from among the parts: edges that pass the
//! eye (#218).

use glam::{DVec2, DVec3};
use sawhorse_export::Scope;
use sawhorse_export::svg::{ViewSpec, view};
use sawhorse_kernel::looks::{EdgeStyle, FaceStyle, Style};
use sawhorse_kernel::model::DrawTarget;
use sawhorse_kernel::{Document, Model, Op};

const W: f64 = 800.0;
const H: f64 = 600.0;

/// A perspective camera with Z up, on a picture `W` by `H`.
fn persp(eye: [f64; 3], target: [f64; 3], fov: f64) -> ViewSpec {
    ViewSpec {
        eye,
        target,
        up: [0.0, 0.0, 1.0],
        ortho: false,
        fov,
        half_height: 0.0,
        width: W,
        height: H,
    }
}

fn svg(m: &Model, spec: &ViewSpec) -> String {
    view(m, &Scope::visible(m), spec).unwrap()
}

type Run = [DVec2; 2];

/// The lines in the plain pen, and those in the heavy one.
fn pens(svg: &str) -> [Vec<Run>; 2] {
    let point = |s: &str| {
        let (x, y) = s.split_once(' ').unwrap();
        DVec2::new(x.parse().unwrap(), y.parse().unwrap())
    };
    let runs = |line: Option<&str>| -> Vec<Run> {
        let d = line.map_or("", |l| l.split(" d=\"").nth(1).unwrap());
        let d = d.split('"').next().unwrap();
        d.split('M')
            .skip(1)
            .map(|r| r.split_once('L').unwrap())
            .map(|(a, b)| [point(a), point(b)])
            .collect()
    };
    let heavy = "class=\"profiles\"";
    [
        runs(
            svg.lines()
                .find(|l| l.contains("<path") && !l.contains(heavy)),
        ),
        runs(svg.lines().find(|l| l.contains(heavy))),
    ]
}

/// Where `p` is on the picture, and how far in front of the eye: worked out here on its own.
fn at(spec: &ViewSpec, p: DVec3) -> (DVec2, f64) {
    let eye = DVec3::from_array(spec.eye);
    let f = (DVec3::from_array(spec.target) - eye).normalize();
    let r = f.cross(DVec3::from_array(spec.up)).normalize();
    let u = r.cross(f);
    let d = p - eye;
    let z = d.dot(f);
    let k = H / 2.0 / (spec.fov.to_radians() / 2.0).tan() / z;
    let on = DVec2::new(W / 2.0 + d.dot(r) * k, H / 2.0 - d.dot(u) * k);
    (on, z)
}

fn on_picture(p: DVec2) -> bool {
    p.x > 0.0 && p.x < W && p.y > 0.0 && p.y < H
}

fn off_line(p: DVec2, [a, b]: Run) -> f64 {
    let t = ((p - a).dot(b - a) / (b - a).length_squared()).clamp(0.0, 1.0);
    p.distance(a.lerp(b, t))
}

fn draw_line(m: &mut Model, a: [f64; 2], b: [f64; 2]) {
    m.apply(&Op::Draw {
        target: DrawTarget::Sketch { sketch: 1 },
        points: [a, b].map(|[x, y]| [x, y, 0.0]).to_vec(),
        closed: false,
        curve: None,
    })
    .unwrap();
}

/// An import of loose faces and lines.
fn imported(positions: &[DVec3], faces: serde_json::Value, lines: serde_json::Value) -> Op {
    let positions: Vec<[f64; 3]> = positions.iter().map(DVec3::to_array).collect();
    let mesh = serde_json::json!({
        "name": "Loose", "positions": positions, "faces": faces, "lines": lines,
    });
    serde_json::from_value(serde_json::json!({ "op": "import", "items": [mesh] })).unwrap()
}

/// Four walls 0.2 m thick and 2.4 m high round a floor 3.6 m by 2.6 m, open above.
fn room() -> Model {
    let mut m = Model::with_ground_sketch();
    for [x, y, w, h] in [[0.0, 0.0, 4.0, 3.0], [0.2, 0.2, 3.6, 2.6]] {
        m.apply(&Op::AddRectangle {
            sketch: 1,
            x,
            y,
            w,
            h,
        })
        .unwrap();
    }
    m.apply(&Op::Extrude {
        sketch: 1,
        region: 1,
        distance: 2.4,
    })
    .unwrap();
    m
}

fn styled(m: &Model, face: FaceStyle, edges: EdgeStyle) -> Model {
    let mut m = m.clone();
    m.apply(&Op::SetStyle {
        style: Some(Style {
            face,
            edges,
            ..Style::default()
        }),
    })
    .unwrap();
    m
}

#[test]
fn issue_218_inside_a_room_the_edges_that_pass_the_eye_are_drawn() {
    let m = room();
    // Straight at the far wall, and turned, from either end of the room.
    for (eye, target, far) in [
        ([1.0, 1.0, 1.2], [3.8, 1.0, 1.2], 3.8),
        ([0.8, 1.7, 1.5], [3.8, 1.2, 1.1], 3.8),
        ([3.0, 1.4, 1.0], [0.2, 1.6, 1.2], 0.2),
    ] {
        let spec = persp(eye, target, 60.0);
        let [mut plain, heavy] = pens(&svg(&m, &spec));
        assert!(heavy.is_empty());
        // The floor's outline is drawn twice: as the walls' and as the sketch's.
        plain.iter_mut().for_each(|r| {
            if (r[0].x, r[0].y) > (r[1].x, r[1].y) {
                r.reverse();
            }
        });
        plain.sort_by(|a, b| format!("{a:?}").cmp(&format!("{b:?}")));
        plain.dedup();
        let near = 4.0 - far;
        let mut long = Vec::new();
        for (y, z) in [(0.2, 0.0), (2.8, 0.0), (0.2, 2.4), (2.8, 2.4)] {
            let corner = at(&spec, DVec3::new(far, y, z)).0;
            assert!(on_picture(corner));
            // A second point of the edge, in front of the eye and off the picture.
            let along = DVec3::new(eye[0] + (far - near).signum() * 0.4, y, z);
            let (out, depth) = at(&spec, along);
            assert!(depth > 0.0 && !on_picture(out), "{out}");
            let runs: Vec<&Run> = plain
                .iter()
                .filter(|r| r.iter().any(|p| p.distance(corner) < 0.01))
                .filter(|r| r.iter().all(|p| off_line(*p, [corner, out]) < 0.01))
                .collect();
            assert_eq!(runs.len(), 1, "{y} {z}: {plain:?}");
            // Whole, up to the edge of the picture.
            assert!(runs[0].iter().any(|p| !on_picture(*p)), "{y} {z}: {runs:?}");
            long.push(*runs[0]);
        }
        // Besides them the far wall's outline, and nothing else on the picture.
        let rest: Vec<&Run> = plain.iter().filter(|r| !long.contains(r)).collect();
        assert_eq!(rest.len(), 4, "{rest:?}");
        let wall = |p: DVec2| {
            [(0.2, 0.0), (2.8, 0.0), (0.2, 2.4), (2.8, 2.4)]
                .iter()
                .any(|&(y, z)| at(&spec, DVec3::new(far, y, z)).0.distance(p) < 0.01)
        };
        assert!(rest.iter().all(|r| r.iter().all(|p| wall(*p))), "{rest:?}");
    }
    // X-ray: the outer edges behind the walls pass the eye too, and are drawn.
    let spec = persp([1.0, 1.0, 1.2], [3.8, 1.0, 1.2], 60.0);
    let xray = styled(&m, FaceStyle::XRay, EdgeStyle::default());
    let [plain, _] = pens(&svg(&xray, &spec));
    for (y, z) in [(0.0, 0.0), (3.0, 0.0), (0.0, 2.4), (3.0, 2.4)] {
        let end = at(&spec, DVec3::new(4.0, y, z)).0;
        let on = |r: &&Run| r.iter().any(|p| p.distance(end) < 0.01);
        assert!(
            plain
                .iter()
                .filter(on)
                .any(|r| !on_picture(r[0]) || !on_picture(r[1])),
            "{y} {z}"
        );
    }
}

#[test]
fn issue_218_an_edge_wholly_behind_the_eye_or_beside_the_picture_is_left_out() {
    let spec = persp([0.0, 0.0, 1.0], [5.0, 0.0, 0.0], 35.0);
    let mut m = Model::with_ground_sketch();
    draw_line(&mut m, [4.0, -0.5], [5.0, 0.5]);
    let alone = svg(&m, &spec);
    assert_eq!(pens(&alone)[0].len(), 1);
    // Behind; behind and across; and passing the eye well to one side.
    draw_line(&mut m, [-4.0, -0.5], [-3.0, 0.5]);
    draw_line(&mut m, [-1.0, -50.0], [-1.0, 50.0]);
    draw_line(&mut m, [-3.0, 9.0], [3.0, 9.0]);
    assert_eq!(svg(&m, &spec), alone);
}

#[test]
fn issue_218_a_break_in_an_edge_that_passes_the_eye_is_where_it_should_be() {
    // A line on the floor from behind the eye to 20 m off, and an upright sheet across it
    // that hides it from 1.5 to 3 m. A sample every 2 pixels puts each break within 2.
    let line = [DVec3::new(-2.0, 0.0, 0.0), DVec3::new(20.0, 0.0, 0.0)];
    let sheet = [(-1.0, 0.1), (1.0, 0.1), (1.0, 0.2), (-1.0, 0.2)];
    let points: Vec<DVec3> = line
        .into_iter()
        .chain(sheet.map(|(y, z)| DVec3::new(1.0, y, z)))
        .collect();
    let faces = serde_json::json!([[[2, 3, 4, 5]]]);
    let spec = persp([0.0, 0.0, 0.3], [10.0, 0.0, 0.3], 35.0);
    for ends in [[0, 1], [1, 0]] {
        let mut m = Model::with_ground_sketch();
        m.apply(&imported(&points, faces.clone(), serde_json::json!([ends])))
            .unwrap();
        let mut runs: Vec<[f64; 2]> = pens(&svg(&m, &spec))[0]
            .iter()
            .filter(|r| r.iter().all(|p| (p.x - W / 2.0).abs() < 0.01))
            .map(|[a, b]| [a.y.min(b.y), a.y.max(b.y)])
            .collect();
        runs.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let y = |x: f64| at(&spec, DVec3::new(x, 0.0, 0.0)).0.y;
        assert_eq!(runs.len(), 2, "{runs:?}");
        assert!((runs[0][0] - y(20.0)).abs() < 0.01, "{runs:?}");
        assert!((0.0..2.01).contains(&(y(3.0) - runs[0][1])), "{runs:?}");
        assert!((0.0..2.01).contains(&(runs[1][0] - y(1.5))), "{runs:?}");
        assert!(runs[1][1] >= H, "{runs:?}");
    }
}

#[test]
fn issue_218_an_edge_that_all_but_meets_the_eye_is_cut_in_front_of_it() {
    // A tenth of a micrometre beside the eye, straight ahead: a point, but for its last
    // micrometres, which run to one side. It stops 2 micrometres off, still on the picture.
    let spec = persp([0.0, 0.0, 1.0], [10.0, 0.0, 1.0], 35.0);
    for far in 1..60 {
        let x = 1.37 * f64::from(far * far);
        let ends = [x, -x].map(|x| DVec3::new(x, 1e-7, 1.0));
        let mut m = Model::with_ground_sketch();
        let line = serde_json::json!([[0, 1]]);
        m.apply(&imported(&ends, serde_json::json!([]), line))
            .unwrap();
        let runs = &pens(&svg(&m, &spec))[0];
        assert_eq!(runs.len(), 1, "{x}");
        let long = runs[0][0].distance(runs[0][1]);
        assert!((long - 47.6).abs() < 0.2, "{x}: {long}");
    }
}

#[test]
fn issue_218_a_cut_end_has_no_extension_and_no_endpoint() {
    let edges = EdgeStyle {
        extensions: true,
        endpoints: true,
        ..EdgeStyle::default()
    };
    let spec = persp([0.0, 0.0, 0.3], [10.0, 0.0, 0.3], 35.0);
    for ends in [[[-2.0, 0.0], [4.0, 0.0]], [[4.0, 0.0], [-2.0, 0.0]]] {
        let mut m = Model::with_ground_sketch();
        draw_line(&mut m, ends[0], ends[1]);
        let file = svg(&styled(&m, FaceStyle::default(), edges), &spec);
        let [plain, heavy] = pens(&file);
        let end = at(&spec, DVec3::new(4.0, 0.0, 0.0)).0;
        // The true end runs on by 12 pixels and has its tick of 16.
        assert_eq!((plain.len(), heavy.len()), (1, 1), "{plain:?} {heavy:?}");
        let top = plain[0][0].y.min(plain[0][1].y);
        assert!((end.y - top - 12.0).abs() < 0.01, "{plain:?}");
        // The cut end is where it was cut, and the edge is counted once in the title.
        assert!((plain[0][0].y.max(plain[0][1].y) - (H + 32.0)).abs() < 0.01);
        assert!(file.contains("not to scale; 1)</title>"), "{file}");
        assert!(heavy[0].iter().any(|p| p.distance(end) < 0.01));
        assert!((heavy[0][0].distance(heavy[0][1]) - 16.0).abs() < 0.01);
    }
    // At each side of the picture. An end 15 pixels off it, the edge running in: the tick of 16
    // reaches in. An end 11 off, the edge running away: the extension of 12 does. An end 12
    // inside, the edge running out: the tick is whole as far as the side.
    let eye = DVec3::from_array(spec.eye);
    let scale = H / 2.0 / 17.5f64.to_radians().tan();
    for (toward, half) in [
        (DVec2::X, W / 2.0),
        (-DVec2::X, W / 2.0),
        (DVec2::Y, H / 2.0),
        (-DVec2::Y, H / 2.0),
    ] {
        // A point `ahead` of the eye and `aside` towards that side of the picture.
        let point =
            |ahead: f64, aside: f64| eye + DVec3::new(ahead, -toward.x * aside, -toward.y * aside);
        let out = |p: DVec2| (p - DVec2::new(W, H) / 2.0).dot(toward) - half;
        for (off, behind) in [(15.0, -1.5), (11.0, 3.0), (-12.0, 3.0)] {
            let points = [point(4.0, (half + off) / scale * 4.0), point(-1.0, behind)];
            let mut m = Model::with_ground_sketch();
            let line = serde_json::json!([[0, 1]]);
            m.apply(&imported(&points, serde_json::json!([]), line))
                .unwrap();
            let [plain, heavy] = pens(&svg(&styled(&m, FaceStyle::default(), edges), &spec));
            assert_eq!((plain.len(), heavy.len()), (1, 1), "{toward} {off}");
            let ends = |r: Run| (out(r[0]).min(out(r[1])), out(r[0]).max(out(r[1])));
            let (line, tick) = (ends(plain[0]), ends(heavy[0]));
            match off {
                15.0 => assert!((tick.0 + 1.0).abs() < 0.01, "{toward}: {tick:?}"),
                11.0 => assert!((line.0 + 1.0).abs() < 0.01, "{toward}: {line:?}"),
                _ => assert!(tick.1 >= 0.0, "{toward}: {tick:?}"),
            }
        }
    }
}

#[test]
fn issue_218_an_edge_that_passes_the_eye_is_in_the_pen_of_its_outline() {
    // Beside a long board: of its four long edges, only the outline is in the heavy pen.
    let mut m = Model::with_ground_sketch();
    m.apply(&Op::AddRectangle {
        sketch: 1,
        x: -5.0,
        y: 0.5,
        w: 15.0,
        h: 0.4,
    })
    .unwrap();
    m.apply(&Op::Extrude {
        sketch: 1,
        region: 1,
        distance: 0.3,
    })
    .unwrap();
    let edges = EdgeStyle {
        profiles: true,
        ..EdgeStyle::default()
    };
    let m = styled(&m, FaceStyle::default(), edges);
    let spec = persp([0.0, 0.0, 0.8], [10.0, 0.5, 0.3], 60.0);
    let [plain, heavy] = pens(&svg(&m, &spec));
    let drawn = |runs: &[Run], y: f64, z: f64| {
        let ends = [3.0, 9.0].map(|x| at(&spec, DVec3::new(x, y, z)).0);
        runs.iter()
            .filter(|r| ends.iter().all(|p| off_line(*p, **r) < 0.01))
            .count()
    };
    // Near edge of the top: both faces are seen. Far edge of the top and near edge of the
    // bottom: the outline. Far edge of the bottom: hidden.
    let of = |y, z| (drawn(&plain, y, z), drawn(&heavy, y, z));
    assert_eq!(of(0.5, 0.3), (1, 0));
    assert_eq!(of(0.9, 0.3), (0, 1));
    assert_eq!(of(0.5, 0.0), (0, 1));
    assert_eq!(of(0.9, 0.0), (0, 0));
}

#[test]
fn issue_218_a_round_column_beside_the_eye_is_its_two_sides() {
    // A pulled circle's upright edges are soft: only the two where it turns away are drawn.
    // The eye is halfway up beside it, looking steeply up, so all of them pass the eye.
    use sawhorse_kernel::curve::{CurveKind, CurveSpec};
    let mut m = Model::with_ground_sketch();
    let around = |k: u32| (std::f64::consts::TAU * f64::from(k) / 24.0).sin_cos();
    m.apply(&Op::Draw {
        target: DrawTarget::Sketch { sketch: 1 },
        points: (0..24)
            .map(around)
            .map(|(s, c)| [2.0 + 0.3 * c, 0.3 * s, 0.0])
            .collect(),
        closed: true,
        curve: Some(CurveSpec {
            kind: CurveKind::Circle,
            centre: Some([2.0, 0.0, 0.0]),
        }),
    })
    .unwrap();
    m.apply(&Op::Extrude {
        sketch: 1,
        region: 1,
        distance: 40.0,
    })
    .unwrap();
    let spec = persp([0.0, 0.0, 20.0], [1.0, 0.0, 22.0], 60.0);
    let [plain, _] = pens(&svg(&m, &spec));
    // Those reaching the bottom of the picture: the rim at the top does not.
    let sides: Vec<&Run> = plain
        .iter()
        .filter(|r| r.iter().any(|p| p.y >= H))
        .collect();
    assert_eq!(sides.len(), 2, "{sides:?}");
    let middle = |r: &Run| (r[0].x + r[1].x) / 2.0 - W / 2.0;
    assert!((middle(sides[0]) + middle(sides[1])).abs() < 0.01);
}

/// A small fixed-seed generator (splitmix64), so the cases are the same on every run.
struct Rng(u64);

impl Rng {
    fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        (z ^ (z >> 31)) as f64 / u64::MAX as f64
    }

    /// A point up to `r` from the origin along each axis.
    fn point(&mut self, r: f64) -> DVec3 {
        let mut x = || (2.0 * self.unit() - 1.0) * r;
        DVec3::new(x(), x(), x())
    }
}

#[test]
fn issue_218_random_edges_past_the_eye_are_drawn_where_they_show() {
    // 3,000 that pass it, one at a time, with nothing to hide it: what is on the picture is
    // drawn, whole, and what is drawn is on the line. Checked against points of the line itself.
    let mut rng = Rng(218);
    let (mut shown, mut unseen, mut round) = (0, 0, 0);
    while shown + unseen < 3000 {
        round += 1;
        // From millimetres to kilometres, and the eye up to 5 km from the origin.
        let reach = 10f64.powf(rng.unit() * 6.0 - 3.0);
        let eye = rng.point([0.0, 3.0, 5e3][round % 3]);
        let fov = 10.0 + 110.0 * rng.unit();
        let spec = persp(eye.to_array(), (eye + rng.point(1.0)).to_array(), fov);
        let ends = [eye + rng.point(reach), eye + rng.point(reach)];
        let depths = ends.map(|p| at(&spec, p).1);
        if (depths[0] > 0.0) == (depths[1] > 0.0) {
            continue;
        }
        let mut m = Model::with_ground_sketch();
        let line = serde_json::json!([[0, 1]]);
        m.apply(&imported(&ends, serde_json::json!([]), line))
            .unwrap();
        let runs = &pens(&svg(&m, &spec))[0];
        assert!(runs.len() <= 1, "{round}: {runs:?}");
        // Points evenly spaced on the drawing are close together near the eye.
        let (z0, z1) = (depths[0].max(depths[1]), depths[0].min(depths[1]));
        let (front, back) = if depths[0] > 0.0 { (0, 1) } else { (1, 0) };
        let mut seen = 0;
        for k in 0..400 {
            let z = z0 * 10f64.powf(-5.0 * f64::from(k) / 400.0);
            let p = ends[front].lerp(ends[back], (z0 - z) / (z0 - z1));
            let (on, _) = at(&spec, p);
            if on_picture(on) {
                seen += 1;
                let off = runs.first().map_or(f64::INFINITY, |r| off_line(on, *r));
                assert!(off < 0.02, "{round}: {on} is {off} off {runs:?}");
            }
        }
        if seen > 0 {
            shown += 1;
        } else {
            unseen += 1;
        }
        // Nothing far off the picture.
        for p in runs.iter().flatten() {
            let off = (p.x.clamp(0.0, W) - p.x).hypot(p.y.clamp(0.0, H) - p.y);
            assert!(off < 50.0, "{round}: {p}");
        }
    }
    assert!(shown >= 600 && unseen >= 600, "{shown} {unseen}");
}

fn golden(name: &str) -> Model {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join(format!("../kernel/tests/golden/{name}.json"));
    let g: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let ops: Vec<Op> = serde_json::from_value(g["ops"].clone()).unwrap();
    Document::replay(&ops).unwrap().model().clone()
}

#[test]
fn issue_218_a_view_with_everything_in_front_is_the_same_file() {
    // Checksums of the files `main` wrote at `f243fb0`, before the change.
    let all = EdgeStyle {
        profiles: true,
        extensions: true,
        endpoints: true,
        ..EdgeStyle::default()
    };
    let away = persp([-6.0, -5.0, 4.0], [0.5, 0.5, 0.5], 35.0);
    let section = golden("section");
    let tube = golden("tube");
    // An edge in front of the eye all along, its near end far off the picture.
    let mut close = Model::with_ground_sketch();
    draw_line(&mut close, [0.001, 0.4], [6.0, 0.0]);
    // A parallel view has no behind: from inside the room, everything as before.
    let parallel = ViewSpec {
        ortho: true,
        half_height: 3.0,
        ..persp([1.0, 1.0, 1.2], [3.8, 1.4, 1.0], 35.0)
    };
    let files = [
        svg(&section, &away),
        svg(&styled(&section, FaceStyle::default(), all), &away),
        svg(&styled(&tube, FaceStyle::XRay, all), &away),
        svg(&golden("import_mixed"), &away),
        svg(&room(), &away),
        svg(&close, &persp([0.0, 0.0, 0.3], [10.0, 0.0, 0.3], 35.0)),
        svg(&styled(&room(), FaceStyle::default(), all), &parallel),
    ];
    let got = files.each_ref().map(|f| crc32fast::hash(f.as_bytes()));
    let main = [
        1499856521, 1775309948, 2943014133, 2262107620, 1368918075, 1364327423, 3473213546,
    ];
    assert_eq!(got, main);
}
