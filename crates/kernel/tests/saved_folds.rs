//! #38: files saved before check 5 existed, holding the issue's folded board (its slope
//! passes through its front face along a line between two corners they share).
//!
//! The files in `tests/saved/` are the model part of `.shz` files written by the code
//! before check 5 (each was made from the first by that code's own ops), with the hash that
//! code gave each. They must open here with that hash, and a file this build saves after
//! working on them must open again. A solid read from a file, or moved, turned, scaled,
//! mirrored, copied or placed whole from one, is let through when check 5 is the check it
//! fails; an edit that reshapes it, and every import, is checked in full.

use sawhorse_kernel::intersect::{SelfHit, self_intersection};
use sawhorse_kernel::model::{Model, Op};
use sawhorse_kernel::snapshot::Snapshot;
use sawhorse_kernel::transform::Xform;
use sawhorse_kernel::{DVec3, Document};
use serde_json::{Value, json};

/// Each saved file and the hash the code before check 5 gave its model.
const FILES: [(&str, &str); 8] = [
    (
        "2026-11-30-a-board-folded-through-itself",
        "c8167cad014c4122",
    ),
    ("2026-11-30-folded-in-a-group", "567edcdd63923384"),
    ("2026-11-30-folded-in-a-component", "b0c2a158fd86a525"),
    (
        "2026-11-30-folded-in-a-component-two-copies",
        "72965919a9d0884c",
    ),
    (
        "2026-11-30-folded-in-component-copies-turned-scaled-mirrored",
        "40102e167dbaa234",
    ),
    (
        "2026-11-30-folded-in-a-group-in-a-component",
        "fa4cd59362fd2f55",
    ),
    (
        "2026-11-30-folded-in-a-nested-component",
        "c651f449c7dabacd",
    ),
    ("2026-11-30-two-folded-boards", "f04a74b3209ef27c"),
];

fn snapshot(name: &str) -> Snapshot {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/saved")
        .join(format!("{name}.json"));
    serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
}

fn open(name: &str) -> Document {
    Document::open(snapshot(name)).unwrap_or_else(|e| panic!("{name}: {e}"))
}

fn op(v: Value) -> Op {
    serde_json::from_value(v.clone()).unwrap_or_else(|e| panic!("{v}: {e}"))
}

fn xf(x: Xform) -> Value {
    serde_json::to_value(x).unwrap()
}

/// The model saved and opened again on this build: the same hash.
fn reopens(m: &Model, what: &str) {
    let again = Model::from_snapshot(&m.snapshot())
        .unwrap_or_else(|e| panic!("{what}: saved here, does not open again: {e}"));
    assert_eq!(again.hash_hex(), m.hash_hex(), "{what}");
}

fn first_object(d: &Document) -> u64 {
    d.model().objects()[0].0
}

fn last_node(d: &Document) -> u64 {
    d.model().nodes().iter().map(|n| n.0).max().unwrap()
}

/// Every solid holds the fold (check 5 finds it), so the file really is one this test is
/// about.
fn every_solid_folded(d: &Document, name: &str) {
    for (id, o) in d.model().objects() {
        assert!(
            matches!(
                self_intersection(o.brep()),
                Some(SelfHit::FacesCross { .. })
            ),
            "{name}: solid {id}"
        );
    }
}

#[test]
fn every_file_saved_before_check_5_with_the_folded_board_opens_with_its_hash() {
    for (name, hash) in FILES {
        let d = open(name);
        assert_eq!(d.model().hash_hex(), hash, "{name}");
        every_solid_folded(&d, name);
        reopens(d.model(), name);
        // A kernel restart replays the log: the same model.
        let replayed = Document::replay(d.log()).unwrap_or_else(|(i, e)| panic!("{name} {i}: {e}"));
        assert_eq!(replayed.hash_hex(), hash, "{name}");
    }
    assert_eq!(
        open("2026-11-30-two-folded-boards").model().objects().len(),
        2
    );
}

/// Each op applied to the opened file is taken, then the result saves and opens again,
/// replaying the log gives the result, Undo gives the file's hash and Redo the result's.
fn taken(name: &str, what: &str, ops: impl Fn(&Document) -> Vec<Value>) -> Document {
    let mut d = open(name);
    let start = d.hash_hex();
    let ops = ops(&d);
    // Opening a component to edit it is not an undo step, so Undo there stops short of
    // the file as opened; the other lists undo all the way.
    let all_the_way = !ops.iter().any(|v| v["op"] == "set_context");
    for v in ops {
        d.apply(&op(v.clone()))
            .unwrap_or_else(|e| panic!("{name}, {what}: {v}: {e}"));
    }
    let after = d.hash_hex();
    assert_ne!(after, start, "{name}, {what}: nothing changed");
    reopens(d.model(), what);
    let replayed = Document::replay(d.log()).unwrap_or_else(|(i, e)| panic!("{what} {i}: {e}"));
    assert_eq!(replayed.hash_hex(), after, "{what}: replayed");
    while d.can_undo() {
        d.undo().unwrap();
    }
    if all_the_way {
        assert_eq!(d.hash_hex(), start, "{what}: undone");
    }
    while d.can_redo() {
        d.redo().unwrap();
    }
    assert_eq!(d.hash_hex(), after, "{what}: redone");
    d
}

#[test]
fn the_folded_board_moved_turned_scaled_mirrored_copied_and_grouped_whole_is_taken() {
    let f = "2026-11-30-a-board-folded-through-itself";
    let whole = |x: Xform| {
        move |d: &Document| {
            vec![json!({"op":"transform","objects":[first_object(d)],"xform":xf(x)})]
        }
    };
    taken(
        f,
        "move",
        whole(Xform::translation(DVec3::new(0.0, 0.0, 1.0))),
    );
    taken(
        f,
        "turn",
        whole(Xform::rotation(DVec3::ZERO, DVec3::Z, 0.5)),
    );
    taken(
        f,
        "scale",
        whole(Xform::scaling(DVec3::ZERO, DVec3::splat(2.0))),
    );
    taken(
        f,
        "scale unevenly",
        whole(Xform::scaling(DVec3::ZERO, DVec3::new(1.0, 3.0, 0.5))),
    );
    taken(
        f,
        "mirror",
        whole(Xform::scaling(DVec3::ZERO, DVec3::new(-1.0, 1.0, 1.0))),
    );
    let d = taken(f, "copy", |d| {
        vec![
            json!({"op":"copy","objects":[first_object(d)],"xform":xf(Xform::translation(DVec3::new(3.0,0.0,0.0)))}),
        ]
    });
    every_solid_folded(&d, "copy");
    assert_eq!(d.model().objects().len(), 2);
    let d = taken(f, "array", |d| {
        vec![
            json!({"op":"array","objects":[first_object(d)],"count":3,"xform":xf(Xform::translation(DVec3::new(3.0,0.0,0.0)))}),
        ]
    });
    assert_eq!(d.model().objects().len(), 4);
    // In a group, the group moved.
    taken(f, "group moved", |d| {
        vec![
            json!({"op":"make_group","items":[{"object":first_object(d)}],"name":"G"}),
            json!({"op":"transform","objects":[],"nodes":[1],"xform":xf(Xform::rotation(DVec3::ZERO, DVec3::Z, 1.0))}),
        ]
    });
    // A component, its copy placed, both moved, then made unique.
    let d = taken(f, "component", |d| {
        vec![
            json!({"op":"make_component","items":[{"object":first_object(d)}],"name":"C"}),
            json!({"op":"copy","objects":[],"nodes":[1],"xform":xf(Xform::translation(DVec3::new(0.0,-4.0,0.0)))}),
            json!({"op":"transform","objects":[],"nodes":[1],"xform":xf(Xform::scaling(DVec3::ZERO, DVec3::new(-1.0,1.0,1.0)))}),
            json!({"op":"make_unique","node":2}),
            json!({"op":"transform","objects":[],"nodes":[2],"xform":xf(Xform::translation(DVec3::new(0.0,0.0,2.0)))}),
        ]
    });
    every_solid_folded(&d, "component");
    assert_eq!(d.model().objects().len(), 2);
}

#[test]
fn copies_of_a_saved_component_are_placed_moved_and_re_derived() {
    for (name, _) in &FILES[2..7] {
        // Another copy of the outermost component placed, and every copy moved.
        taken(name, "place and move copies", |d| {
            let top: Vec<u64> = d
                .model()
                .nodes()
                .iter()
                .filter(|(_, n)| n.member.parent().is_none())
                .map(|(k, _)| *k)
                .collect();
            vec![
                json!({"op":"copy","objects":[],"nodes":[top[0]],"xform":xf(Xform::translation(DVec3::new(0.0,6.0,0.0)))}),
                json!({"op":"transform","objects":[],"nodes":top,"xform":xf(Xform::rotation(DVec3::ZERO, DVec3::Z, 0.3))}),
            ]
        });
    }
    // A box drawn inside the component, beside the folded board: every copy is derived
    // again from the definition, the folded board in each.
    let name = "2026-11-30-folded-in-a-component-two-copies";
    let d = taken(name, "box drawn inside", |d| {
        let c = last_node(d) - 1;
        vec![
            json!({"op":"set_context","node":c}),
            json!({"op":"new_sketch","origin":[3.0,0.0,0.0],"normal":[0.0,0.0,1.0]}),
            json!({"op":"add_rectangle","sketch":2,"x":3.0,"y":0.0,"w":0.5,"h":0.5}),
            json!({"op":"extrude","sketch":2,"region":1,"distance":0.5}),
            json!({"op":"leave_context"}),
        ]
    });
    assert_eq!(d.model().objects().len(), 4);
}

/// The op is refused on the opened file, and nothing changes.
fn refused(name: &str, what: &str, ops: impl Fn(&Document) -> Vec<Value>) -> String {
    let mut d = open(name);
    let mut vs = ops(&d);
    let last = vs.pop().unwrap();
    for v in vs {
        d.apply(&op(v.clone()))
            .unwrap_or_else(|e| panic!("{name}, {what}: {v}: {e}"));
    }
    let before = d.hash_hex();
    let e = d
        .apply(&op(last.clone()))
        .err()
        .unwrap_or_else(|| panic!("{name}, {what}: {last} was taken"))
        .to_string();
    assert_eq!(d.hash_hex(), before, "{what}");
    e
}

#[test]
fn an_edit_that_reshapes_the_folded_board_and_keeps_the_fold_is_refused() {
    let f = "2026-11-30-a-board-folded-through-itself";
    // Push/pull of faces the fold does not involve: the code before took each.
    for face in [1, 6, 8] {
        let e = refused(f, "push/pull", |d| {
            vec![json!({"op":"push_pull","object":first_object(d),"face":face,"distance":0.1})]
        });
        assert!(e.contains("FacesCross"), "face {face}: {e}");
    }
    // A corner moved with autofold, the fold kept.
    let e = refused(f, "corner", |d| {
        vec![
            json!({"op":"transform_geometry","object":first_object(d),"points":[[0.0,0.250001,0.0]],"xform":xf(Xform::translation(DVec3::new(0.0,0.0,0.05))),"autofold":true}),
        ]
    });
    assert_eq!(e, "that would make the solid pass through itself");
    // The same after a whole move (the moved board reshaped).
    let e = refused(f, "moved, then a corner", |d| {
        let o = first_object(d);
        vec![
            json!({"op":"transform","objects":[o],"xform":xf(Xform::translation(DVec3::new(0.0,0.0,1.0)))}),
            json!({"op":"transform_geometry","object":o,"points":[[0.0,0.250001,1.0]],"xform":xf(Xform::translation(DVec3::new(0.0,0.0,0.05))),"autofold":true}),
        ]
    });
    assert_eq!(e, "that would make the solid pass through itself");
    // And on a copy.
    let e = refused(f, "copied, then the copy pushed", |d| {
        vec![
            json!({"op":"copy","objects":[first_object(d)],"xform":xf(Xform::translation(DVec3::new(3.0,0.0,0.0)))}),
            json!({"op":"push_pull","object":2,"face":8,"distance":0.1}),
        ]
    });
    assert!(e.contains("FacesCross"), "{e}");
    // Inside a component, the board pushed: refused, every copy as it was.
    let e = refused(
        "2026-11-30-folded-in-a-component-two-copies",
        "in a component",
        |d| {
            let c = last_node(d) - 1;
            let board = d
                .model()
                .objects()
                .iter()
                .find(|(_, o)| o.membership().parent() == Some(c))
                .unwrap()
                .0;
            vec![
                json!({"op":"set_context","node":c}),
                json!({"op":"push_pull","object":board,"face":8,"distance":0.1}),
            ]
        },
    );
    assert!(
        e.contains("pass through itself") || e.contains("FacesCross"),
        "{e}"
    );
}

#[test]
fn a_new_fold_is_refused_in_a_file_holding_saved_folds() {
    // The issue's move on a board drawn after the file was opened.
    let mut d = open("2026-11-30-folded-in-a-component-two-copies");
    for v in [
        json!({"op":"new_sketch","origin":[0.0,0.0,0.0],"normal":[0.0,0.0,1.0]}),
        json!({"op":"add_rectangle","sketch":2,"x":0.0,"y":10.000001,"w":1.75,"h":0.25}),
    ] {
        d.apply(&op(v)).unwrap();
    }
    d.apply(&op(
        json!({"op":"extrude","sketch":2,"region":1,"distance":1.75}),
    ))
    .unwrap();
    let fresh = d.model().objects().iter().map(|o| o.0).max().unwrap();
    let before = d.hash_hex();
    let e = d
        .apply(&op(json!({"op":"transform_geometry","object":fresh,"points":[[1.75,10.250001,1.75]],"xform":xf(Xform::translation(DVec3::new(-0.5,-0.75,-1.25))),"autofold":true})))
        .unwrap_err();
    assert_eq!(
        e.to_string(),
        "that would make the solid pass through itself"
    );
    assert_eq!(d.hash_hex(), before);
    // Moved whole first, then folded: refused too.
    d.apply(&op(json!({"op":"transform","objects":[fresh],"xform":xf(Xform::translation(DVec3::new(0.0,0.0,1.0)))})))
        .unwrap();
    let e = d
        .apply(&op(json!({"op":"transform_geometry","object":fresh,"points":[[1.75,10.250001,2.75]],"xform":xf(Xform::translation(DVec3::new(-0.5,-0.75,-1.25))),"autofold":true})))
        .unwrap_err();
    assert_eq!(
        e.to_string(),
        "that would make the solid pass through itself"
    );
    // Saved and opened again, then folded: refused (the board was not folded when saved).
    let mut again = Document::open(d.model().snapshot()).unwrap();
    let e = again
        .apply(&op(json!({"op":"transform_geometry","object":fresh,"points":[[1.75,10.250001,2.75]],"xform":xf(Xform::translation(DVec3::new(-0.5,-0.75,-1.25))),"autofold":true})))
        .unwrap_err();
    assert_eq!(
        e.to_string(),
        "that would make the solid pass through itself"
    );
}

#[test]
fn a_folded_solid_is_imported_as_a_mesh_never_as_a_solid() {
    // The folded board's own faces, as an import item: a mesh, with the reason.
    let d = open("2026-11-30-a-board-folded-through-itself");
    let b = d.model().objects()[0].1.brep().clone();
    let polys = b.to_polys();
    let item = json!({
        "name": "board",
        "positions": polys.points.iter().map(|p| [p.x, p.y, p.z]).collect::<Vec<_>>(),
        "faces": polys.faces.iter().map(|f| vec![f.outer.iter().map(|&i| i as u32).collect::<Vec<_>>()]).collect::<Vec<_>>(),
    });
    for merge in [false, true] {
        let mut item = item.clone();
        item["merge_coplanar"] = json!(merge);
        let mut m = Model::with_ground_sketch();
        let out = m.apply(&op(json!({"op":"import","items":[item]}))).unwrap();
        assert_eq!(m.objects().len(), 0, "merge {merge}");
        assert_eq!(m.meshes().len(), 1, "merge {merge}");
        let notes = format!("{out:?}");
        assert!(notes.contains("not a valid solid"), "{notes}");
        assert!(notes.contains("FacesCross"), "{notes}");
    }
}

#[test]
fn a_compacted_log_replays_to_the_same_model() {
    let mut d = open("2026-11-30-folded-in-a-component-two-copies");
    d.apply(&op(json!({"op":"transform","objects":[],"nodes":[1],"xform":xf(Xform::translation(DVec3::new(0.0,0.0,1.0)))})))
        .unwrap();
    let h = d.hash_hex();
    d.compact_log();
    let replayed = Document::replay(d.log()).unwrap_or_else(|(i, e)| panic!("{i}: {e}"));
    assert_eq!(replayed.hash_hex(), h);
}

#[test]
fn the_fold_taken_back_out_of_the_saved_board_is_taken() {
    let mut d = open("2026-11-30-a-board-folded-through-itself");
    let (section, _) = d.model().sections()[0];
    // A section through the opened board cuts, as on the code before.
    assert!(d.model().section_cut(section).is_ok());
    // The moved corner, in front of the front face (y < 0), pulled back behind it on the
    // slope's plane: the slope no longer passes through the front.
    let o = first_object(&d);
    let corner = d
        .model()
        .object(o)
        .unwrap()
        .brep()
        .vertices()
        .map(|(_, v)| v.pos)
        .find(|p| p.y < -0.1)
        .unwrap();
    d.apply(&op(json!({"op":"transform_geometry","object":o,"points":[corner.to_array()],"xform":xf(Xform::translation(DVec3::new(1.25, 0.1, 0.5) - corner)),"autofold":true})))
        .unwrap();
    assert_eq!(self_intersection(d.model().object(o).unwrap().brep()), None);
    sawhorse_kernel::testing::check_model(d.model()).unwrap();
    reopens(d.model(), "unfolded");
    d.undo().unwrap();
    assert_eq!(d.hash_hex(), "c8167cad014c4122");
}
