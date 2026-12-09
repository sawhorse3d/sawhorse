//! #38: a solid that folds through itself, imported from an STL or an OBJ, comes in as a
//! mesh with the reason, never as a solid; #179: so does one touching itself along an edge
//! through the inside of one of its faces. Only a solid read from a saved Sawhorse file is
//! let through check 5 and check 1's test of a chord in the face's plane; an import is
//! checked in full.

use sawhorse_import::{Format, ImportOptions, read};
use sawhorse_kernel::Document;
use sawhorse_kernel::model::Model;
use sawhorse_kernel::snapshot::Snapshot;

#[test]
fn a_folded_board_imported_from_stl_or_obj_is_a_mesh() {
    // The issue's folded board, as the code before check 5 saved it.
    let saved: Snapshot = serde_json::from_str(include_str!(
        "../../kernel/tests/saved/2026-11-30-a-board-folded-through-itself.json"
    ))
    .unwrap();
    let d = Document::open(saved).unwrap();
    let board = d.model().objects()[0].1;
    let stl = sawhorse_export::object_stl(board).unwrap();
    let obj = sawhorse_export::object_obj(board, "board").unwrap();
    for (format, bytes, name) in [
        (Format::Stl, stl, "board.stl"),
        (Format::Obj, obj.into_bytes(), "board.obj"),
    ] {
        let opts = ImportOptions {
            units: None,
            name: name.into(),
        };
        let (op, _) = read(Some(format), &bytes, &opts).unwrap().into_op();
        let mut m = Model::with_ground_sketch();
        let out = format!("{:?}", m.apply(&op).unwrap());
        assert_eq!(m.objects().len(), 0, "{name}: {out}");
        assert_eq!(m.meshes().len(), 1, "{name}: {out}");
        assert!(out.contains("not a valid solid"), "{name}: {out}");
        assert!(out.contains("FacesCross"), "{name}: {out}");
    }
}

/// #179: the issue's smallest case, turned (two tetrahedra on one four-cornered floor,
/// touching along its diagonal), and a block with a V groove down to its six-cornered floor,
/// turned: each edge along a floor's diagonal runs through the floor's inside.
const TURNED_PINCHES: [(&str, &str); 2] = [
    (
        "two-tetrahedra.obj",
        "v -0.3025391718737739 0.015707237050954947 -0.3977729656300893
v -0.6823763583558671 -0.5352478431757595 0.49786770525178964
v -1.667291888585508 -1.054788449300564 0.5979624448734899
v -1.2874547021034148 -0.5038333690738496 -0.29767822600838895
v -0.6588128656194054 -0.9478788519338328 0.08655223943345514
v -0.9008442031184245 -0.935313062293069 -0.2316661330706163
f 1 4 3 2
f 1 2 5
f 2 3 5
f 1 5 3
f 4 1 6
f 3 4 6
f 1 3 6
",
    ),
    (
        "v-groove.obj",
        "v 0.0 0.0 0.0
v -1.3647527167117341 -1.070495686351519 0.9957354105035793
v -0.3025391718737739 0.015707237050954947 -0.3977729656300893
v -1.667291888585508 -1.054788449300564 0.5979624448734899
v -0.6050783437475478 0.031414474101909895 -0.7955459312601786
v -1.969831060459282 -1.039081212249609 0.2001894792434007
v -0.3999913478868218 -0.3906408768867365 -0.9681976177004595
v -1.764744064598556 -1.4611365632382554 0.027537792803119743
v -0.21846784476255746 -0.40006521911730947 -0.7295338383224059
v -1.5832205614742916 -1.4705609054688284 0.26620157218117335
v 0.023563492736461633 -0.4126310087580734 -0.4113154658183345
v -1.3411892239752725 -1.4831266951095925 0.5844199446852447
v 0.20508699586072596 -0.4220553509886464 -0.17265168644028095
v -1.1596657208510082 -1.4925510373401654 0.8230837240632983
f 9 7 5 3
f 4 6 8 10
f 1 13 11 3
f 4 12 14 2
f 1 3 5 6 4 2
f 5 7 8 6
f 7 9 10 8
f 9 3 4 10
f 3 11 12 4
f 11 13 14 12
f 13 1 2 14
",
    ),
];

#[test]
fn a_turned_solid_touching_itself_along_a_chord_imported_from_obj_is_a_mesh() {
    // #179: `ae736fe` took each as one solid (check 1's exact test passed the chord once
    // turned). Now each comes in as a mesh with the reason, as a fold does.
    for (name, text) in TURNED_PINCHES {
        let opts = ImportOptions {
            units: Some(sawhorse_import::Unit::M),
            name: name.into(),
        };
        let (op, _) = read(Some(Format::Obj), text.as_bytes(), &opts)
            .unwrap()
            .into_op();
        let mut m = Model::with_ground_sketch();
        let out = format!("{:?}", m.apply(&op).unwrap());
        assert_eq!(m.objects().len(), 0, "{name}: {out}");
        assert_eq!(m.meshes().len(), 1, "{name}: {out}");
        assert!(out.contains("not a valid solid"), "{name}: {out}");
        assert!(out.contains("EdgeThroughFace"), "{name}: {out}");
    }
}
