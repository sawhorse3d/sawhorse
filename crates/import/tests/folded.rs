//! #38: a solid that folds through itself, imported from an STL or an OBJ, comes in as a
//! mesh with the reason, never as a solid. Only a solid read from a saved Sawhorse file is
//! let through check 5; an import is checked in full.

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
