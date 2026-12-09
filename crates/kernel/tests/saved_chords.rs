//! #179: files saved before check 1 tested a chord in its face's plane, each holding a solid
//! that touches itself along an edge through the inside of one of its faces, turned off the
//! axes (the code before took it).
//!
//! The files in `tests/saved/` named `2026-12-09-*` are the model part of `.shz` files written
//! by the code before this change (the kernel of `ae736fe`): each turned solid imported from an
//! OBJ as a solid, with the hash that code gave the model. They must open here with that hash,
//! and save and open again. A solid read from a file, or moved, copied or placed whole from
//! one, is let through when that test is the check it fails, as for check 5 (`saved_folds.rs`);
//! an edit that reshapes it, and every import, is checked in full.

use sawhorse_kernel::intersect::{SelfHit, self_intersection};
use sawhorse_kernel::model::{Model, Op};
use sawhorse_kernel::snapshot::Snapshot;
use sawhorse_kernel::transform::Xform;
use sawhorse_kernel::{DVec3, Document};
use serde_json::{Value, json};

/// Each saved file and the hash the code before this check gave its model.
const FILES: [(&str, &str); 2] = [
    (
        "2026-12-09-two-tetrahedra-touching-along-a-chord",
        "9760861b22a7bca2",
    ),
    (
        "2026-12-09-a-v-groove-down-to-the-floor",
        "d891bdced4a9429c",
    ),
];

fn open(name: &str) -> Document {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/saved")
        .join(format!("{name}.json"));
    let s: Snapshot = serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap();
    Document::open(s).unwrap_or_else(|e| panic!("{name}: {e}"))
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

/// Every solid touches itself along a chord (check 1 finds it), so the file really is one
/// this test is about.
fn every_solid_pinched(d: &Document, what: &str) {
    for (id, o) in d.model().objects() {
        assert!(
            matches!(
                self_intersection(o.brep()),
                Some(SelfHit::EdgeThroughFace { .. })
            ),
            "{what}: solid {id}"
        );
    }
}

#[test]
fn every_file_saved_with_a_turned_chord_through_a_face_opens_with_its_hash() {
    for (name, hash) in FILES {
        let d = open(name);
        assert_eq!(d.model().hash_hex(), hash, "{name}");
        assert_eq!(d.model().objects().len(), 1, "{name}");
        assert!(d.model().meshes().is_empty(), "{name}");
        every_solid_pinched(&d, name);
        reopens(d.model(), name);
        let replayed = Document::replay(d.log()).unwrap_or_else(|(i, e)| panic!("{name} {i}: {e}"));
        assert_eq!(replayed.hash_hex(), hash, "{name}");
    }
}

/// Each op applied to the opened file is taken, then the result saves and opens again,
/// replaying the log gives the result, Undo gives the file's hash and Redo the result's.
fn taken(name: &str, what: &str, ops: impl Fn(&Document) -> Vec<Value>) -> Document {
    let mut d = open(name);
    let start = d.hash_hex();
    for v in ops(&d) {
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
    assert_eq!(d.hash_hex(), start, "{what}: undone");
    while d.can_redo() {
        d.redo().unwrap();
    }
    assert_eq!(d.hash_hex(), after, "{what}: redone");
    d
}

#[test]
fn a_saved_pinch_moved_turned_copied_and_placed_whole_is_taken() {
    for (f, _) in FILES {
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
            "mirror",
            whole(Xform::scaling(DVec3::ZERO, DVec3::new(-1.0, 1.0, 1.0))),
        );
        let d = taken(f, "copy", |d| {
            vec![
                json!({"op":"copy","objects":[first_object(d)],"xform":xf(Xform::translation(DVec3::new(0.0,-4.0,0.0)))}),
            ]
        });
        assert_eq!(d.model().objects().len(), 2);
        // A component (its solid mapped into the component's frame) and a copy placed: the
        // code before refused making the component of the imported V groove (not read from a
        // file, it was checked in full, and mapped, its chord was found).
        let d = taken(f, "component", |d| {
            vec![
                json!({"op":"make_component","items":[{"object":first_object(d)}],"name":"C"}),
                json!({"op":"copy","objects":[],"nodes":[1],"xform":xf(Xform::translation(DVec3::new(0.0,-4.0,0.0)))}),
            ]
        });
        assert_eq!(d.model().objects().len(), 2);
    }
}

#[test]
fn an_edit_that_reshapes_a_saved_pinch_and_keeps_the_chord_is_refused() {
    // Push/pull of a face the chord does not lie in (face 2: a wall of the first tetrahedron,
    // or an end of the V groove): the solid is reshaped, so it is checked in full, and the
    // chord through its floor is found. The code before took both.
    for (f, _) in FILES {
        let mut d = open(f);
        let before = d.hash_hex();
        let e = d
            .apply(&op(
                json!({"op":"push_pull","object":first_object(&d),"face":2,"distance":0.05}),
            ))
            .err()
            .unwrap_or_else(|| panic!("{f}: the push/pull was taken"))
            .to_string();
        assert!(
            e.contains("EdgeThroughFace") || e.contains("pass through itself"),
            "{f}: {e}"
        );
        assert_eq!(d.hash_hex(), before, "{f}");
    }
}

#[test]
fn a_whole_move_that_lets_the_exact_test_find_the_chord_is_refused_as_before() {
    // Moved whole, a saved solid is checked as the code before checked it. Check 1's exact
    // test depends on how the chord's points round: moved 3 m along x, it finds each of these
    // chords, and the move is refused, as it was by the code before (measured with the code
    // before this change and the same files).
    for (f, _) in FILES {
        for op_name in ["transform", "copy"] {
            let mut d = open(f);
            let before = d.hash_hex();
            let e = d
                .apply(&op(
                    json!({"op":op_name,"objects":[first_object(&d)],"xform":xf(Xform::translation(DVec3::new(3.0,0.0,0.0)))}),
                ))
                .unwrap_err()
                .to_string();
            assert_eq!(e, "that would make the solid pass through itself", "{f}");
            assert_eq!(d.hash_hex(), before, "{f}");
        }
    }
}
