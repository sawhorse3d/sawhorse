//! #212: a guide point on an edge. The pick stays the edge (every tool that works on edges
//! reads it) and names the point beside it, for Select and the Eraser to take first.

use sawhorse_inference::geom::PixelModel;
use sawhorse_inference::pick::{Entity, GuidePoint, PickQuery, Picked, pick};
use sawhorse_inference::scene::{OwnerKind, Scene};
use sawhorse_kernel::edges::{EdgeAt, SOFT};
use sawhorse_kernel::model::{Model, Op};
use sawhorse_kernel::nodes::Item;

/// A 1 m cube on the ground at the origin, solid 1.
fn cube() -> Model {
    let mut m = Model::with_ground_sketch();
    m.apply(&Op::AddRectangle {
        sketch: 1,
        x: 0.0,
        y: 0.0,
        w: 1.0,
        h: 1.0,
    })
    .unwrap();
    m.apply(&Op::Extrude {
        sketch: 1,
        region: 1,
        distance: 1.0,
    })
    .unwrap();
    m
}

fn guide(m: &mut Model, point: [f64; 3]) {
    m.apply(&Op::AddGuide { point, dir: None }).unwrap();
}

/// Looking along `dir` through `at`, 10 m back, 1 mm per pixel (parallel).
fn along(at: [f64; 3], dir: [f64; 3]) -> PickQuery {
    let origin = [0, 1, 2].map(|k| at[k] - 10.0 * dir[k]);
    PickQuery {
        origin,
        dir,
        px: PixelModel {
            ortho: true,
            scale: 0.001,
            eye: origin,
            forward: dir,
        },
        point_px: 8.0,
        edge_px: 5.0,
        soft: false,
    }
}

/// Looking straight down at (x, y).
fn down(x: f64, y: f64) -> PickQuery {
    along([x, y, 0.0], [0.0, 0.0, -1.0])
}

fn at(m: &Model, q: &PickQuery) -> Picked {
    pick(&Scene::build(m), q).expect("something under the cursor")
}

fn named(p: &Picked) -> Option<u64> {
    p.guide_point.map(|g| g.guide)
}

fn is_edge(p: &Picked) -> bool {
    matches!(p.entity, Entity::Edge { owner, .. } if owner.kind == OwnerKind::Object)
}

#[test]
fn a_guide_point_on_an_edge_is_named_and_the_pick_is_otherwise_what_it_was() {
    let bare = cube();
    let mut m = cube();
    guide(&mut m, [0.4, 1.0, 1.0]);
    let p = at(&m, &down(0.4, 1.0));
    assert_eq!(
        p.guide_point,
        Some(GuidePoint {
            guide: 1,
            point: [0.4, 1.0, 1.0]
        })
    );
    // Everywhere round it, on the edge and to both sides: the same entity, point and surface
    // as with no guide point in the model.
    for i in -12..=12 {
        for j in -4..=4 {
            let q = down(0.4 + f64::from(i) * 0.001, 1.0 + f64::from(j) * 0.001);
            let (with, without) = (at(&m, &q), at(&bare, &q));
            assert!(is_edge(&with), "{with:?}");
            assert_eq!(without.guide_point, None);
            assert_eq!(
                Picked {
                    guide_point: None,
                    ..with
                },
                without
            );
            let px = f64::from(i * i + j * j).sqrt();
            // On the circle itself rounding decides.
            if (px - 5.0).abs() > 1e-6 {
                assert_eq!(named(&with), (px < 5.0).then_some(1), "{px} px away");
            }
        }
    }
    // The answer's JSON names a guide point only when there is one.
    let json = |m: &Model, q: &PickQuery| serde_json::to_string(&at(m, q)).unwrap();
    assert!(
        json(&m, &down(0.4, 1.0)).contains(r#""guide_point":{"guide":1,"point":[0.4,1.0,1.0]}"#)
    );
    assert!(!json(&m, &down(0.41, 1.0)).contains("guide_point"));
}

#[test]
fn a_corner_still_wins_and_off_an_edge_a_guide_point_is_picked_as_before() {
    let mut m = cube();
    guide(&mut m, [1.0, 1.0, 1.0]);
    guide(&mut m, [0.996, 1.0, 1.0]);
    guide(&mut m, [0.5, 0.5, 1.0]);
    for x in [1.0, 0.996, 0.993] {
        let p = at(&m, &down(x, 1.0));
        assert!(matches!(p.entity, Entity::Vertex { .. }), "{p:?}");
        assert_eq!(p.guide_point, None);
    }
    // Past the corner's 8 pixels the edge is under the cursor, and the second point too.
    let p = at(&m, &down(0.9915, 1.0));
    assert!(is_edge(&p), "{p:?}");
    assert_eq!(named(&p), Some(2));
    let p = at(&m, &down(0.5, 0.503));
    assert_eq!(p.entity, Entity::Guide { guide: 3 });
    assert_eq!(p.guide_point, None);
}

#[test]
fn the_nearest_of_several_is_named_and_on_a_tie_the_one_nearer_the_eye() {
    let mut m = cube();
    guide(&mut m, [0.400, 1.0, 1.0]);
    guide(&mut m, [0.404, 1.0, 1.0]);
    assert_eq!(named(&at(&m, &down(0.401, 1.0))), Some(1));
    assert_eq!(named(&at(&m, &down(0.403, 1.0))), Some(2));
    // One on the top edge and one straight above it, seen from above: the upper one.
    guide(&mut m, [0.7, 1.0, 1.0]);
    guide(&mut m, [0.7, 1.0, 1.5]);
    guide(&mut m, [0.7, 1.0, 1.2]);
    assert_eq!(named(&at(&m, &down(0.7, 1.0))), Some(4));
}

#[test]
fn a_guide_point_out_of_sight_is_not_named() {
    let mut m = cube();
    // On the bottom edge, right under the top one, and on the ground 2 px inside the outline.
    guide(&mut m, [0.3, 0.998, 0.0]);
    // With the cursor inside the outline the top face hides it.
    let p = at(&m, &down(0.3, 0.999));
    assert!(is_edge(&p), "{p:?}");
    assert_eq!(p.guide_point, None);
    // With the cursor just outside, its ray misses the cube: the point is still behind it.
    let p = at(&m, &down(0.3, 1.001));
    assert!(is_edge(&p) && p.surface.is_none(), "{p:?}");
    assert_eq!(p.guide_point, None);
    // A hidden point nearer the cursor does not keep one in sight from being named.
    guide(&mut m, [0.303, 1.0, 1.0]);
    assert_eq!(named(&at(&m, &down(0.3, 0.999))), Some(2));
    // One outside the outline is in sight, on the ground below the edge.
    guide(&mut m, [0.6, 1.002, 0.0]);
    assert_eq!(named(&at(&m, &down(0.6, 1.001))), Some(3));
    // With the cursor on the top face, that face is in front of it, as for any guide.
    assert_eq!(named(&at(&m, &down(0.6, 0.999))), None);
    // A parallel view looks at every point along the view direction: this one is a tenth of
    // a millimetre inside the outline and a metre under the cube, which hides it from any
    // cursor.
    guide(&mut m, [0.7, 0.9999, -1.0]);
    assert_eq!(named(&at(&m, &down(0.7, 1.004))), None);
    // Behind the eye.
    guide(&mut m, [0.8, 1.0, 30.0]);
    assert_eq!(named(&at(&m, &down(0.8, 1.0))), None);
}

#[test]
fn in_perspective_the_reach_is_at_the_points_own_depth_and_the_look_at_it_is_from_the_eye() {
    let mut m = cube();
    guide(&mut m, [0.4, 1.0, 1.0]);
    // On the ground behind the cube: the eye at z = 11 sees the ground from y = 1.1 on at
    // x = 0.4 past the edge at y = 1 (from y = 0); 1.095 is hidden, 1.105 is not.
    let eye = [0.4, 0.0, 11.0];
    let look = |y: f64, z: f64| {
        let d = [0.0, y, z - eye[2]];
        let l = (d[1] * d[1] + d[2] * d[2]).sqrt();
        PickQuery {
            origin: eye,
            dir: [0.0, d[1] / l, d[2] / l],
            px: PixelModel {
                ortho: false,
                scale: 0.001,
                eye,
                forward: [0.0, 0.0, -1.0],
            },
            ..down(0.0, 0.0)
        }
    };
    // 10 mm per pixel at the edge's depth.
    assert_eq!(named(&at(&m, &look(1.0, 1.0))), Some(1));
    assert_eq!(named(&at(&m, &look(1.04, 1.0))), Some(1));
    m.apply(&Op::DeleteGuides).unwrap();
    let ids = |m: &Model| m.guides().into_iter().map(|(id, _)| id).collect::<Vec<_>>();
    guide(&mut m, [0.4, 1.095, 0.0]);
    let hidden = ids(&m)[0];
    let q = look(1.001, 1.0);
    let p = at(&m, &q);
    assert!(is_edge(&p) && p.surface.is_none(), "{p:?}");
    assert_eq!(p.guide_point, None);
    guide(&mut m, [0.4, 1.105, 0.0]);
    let seen = ids(&m).into_iter().find(|&id| id != hidden);
    assert_eq!(named(&at(&m, &q)), seen);
    // Seen from the eye it is at y = 1.0018 past the edge; along the cursor's own direction
    // it would be at 0.998, behind the cube.
    m.apply(&Op::DeleteGuides).unwrap();
    guide(&mut m, [0.4, 1.102, 0.0]);
    let q = look(1.04, 1.0);
    assert!(is_edge(&at(&m, &q)));
    assert!(named(&at(&m, &q)).is_some());
}

#[test]
fn guide_lines_and_dimensions_stay_after_edges() {
    let mut m = cube();
    m.apply(&Op::AddGuide {
        point: [0.4, 1.0, 1.0],
        dir: Some([1.0, 0.0, 0.0]),
    })
    .unwrap();
    m.apply(&Op::AddDimension {
        a: [0.0, 1.0, 0.0],
        b: [1.0, 1.0, 0.0],
        offset: [0.0, 0.0, 1.0],
    })
    .unwrap();
    let p = at(&m, &down(0.4, 1.0));
    assert!(is_edge(&p), "{p:?}");
    assert_eq!(p.guide_point, None);
}

#[test]
fn in_a_component_closed_or_open_and_on_a_soft_edge() {
    let mut m = cube();
    m.apply(&Op::MakeComponent {
        items: vec![Item::Object(1)],
        name: "Side".into(),
    })
    .unwrap();
    guide(&mut m, [0.4, 1.0, 1.0]);
    for node in [None, Some(1)] {
        m.apply(&Op::SetContext { node }).unwrap();
        let p = at(&m, &down(0.4, 1.0));
        assert!(is_edge(&p), "{p:?}");
        assert_eq!(named(&p), Some(1));
    }
    // A soft edge is out of reach, so the point is picked itself, as before; asked for
    // (the Eraser with Ctrl+Shift), the edge is picked.
    m.apply(&Op::SetEdgeFlags {
        edges: vec![EdgeAt {
            object: Some(1),
            mesh: None,
            a: [0.0, 1.0, 1.0],
            b: [1.0, 1.0, 1.0],
        }],
        set: SOFT,
        clear: 0,
    })
    .unwrap();
    let q = down(0.4, 1.0);
    assert_eq!(at(&m, &q).entity, Entity::Guide { guide: 1 });
    let p = at(&m, &PickQuery { soft: true, ..q });
    assert!(is_edge(&p), "{p:?}");
}
