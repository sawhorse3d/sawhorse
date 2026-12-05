//! The cut list (lane 7): parts from components, quantities rolled up through nesting,
//! minimal boxes in lumber order, grain and stock, sheet goods, hidden and handed pieces,
//! determinism and the `.shz` round trip. The bookshelf here is the one the user guide and
//! the Playwright test build.

use glam::DVec3;
use sawhorse_kernel::Document;
use sawhorse_kernel::cutlist::{
    BomItem, BomUnit, CutList, CutOptions, CutRow, Grain, M_PER_IN, PartKey, PartRef, Rounding,
};
use sawhorse_kernel::model::{DrawTarget, Model, Op, OpOutcome};
use sawhorse_kernel::nodes::Item;
use sawhorse_kernel::transform::Xform;

const IN: f64 = M_PER_IN;

fn ok(d: &mut Document, op: Op) -> OpOutcome {
    d.apply(&op).unwrap_or_else(|e| panic!("{op:?}: {e}"))
}

/// A board from (x, y, z), `w` along red, `d` along green, `h` up (inches), in the open
/// context. Returns its object id.
fn board(doc: &mut Document, x: f64, y: f64, z: f64, w: f64, d: f64, h: f64) -> u64 {
    let (x, y, z, w, d, h) = (x * IN, y * IN, z * IN, w * IN, d * IN, h * IN);
    let out = ok(
        doc,
        Op::Draw {
            target: DrawTarget::Plane {
                origin: [0.0, 0.0, z],
                normal: [0.0, 0.0, 1.0],
            },
            points: vec![[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]],
            closed: true,
            curve: None,
        },
    );
    let OpOutcome::Drawn {
        sketch: Some(sketch),
        inside: Some(region),
        ..
    } = out
    else {
        panic!("{out:?}")
    };
    match ok(
        doc,
        Op::Extrude {
            sketch,
            region,
            distance: h,
        },
    ) {
        OpOutcome::ObjectCreated { object } => object,
        o => panic!("{o:?}"),
    }
}

/// A board made a component named `name` (painted `material` first). Returns the instance.
fn part(doc: &mut Document, name: &str, material: Option<&str>, b: [f64; 6]) -> (u64, u64) {
    let o = board(doc, b[0], b[1], b[2], b[3], b[4], b[5]);
    if let Some(m) = material {
        ok(
            doc,
            Op::SetMaterial {
                object: o,
                material: Some(m.into()),
            },
        );
    }
    match ok(
        doc,
        Op::MakeComponent {
            items: vec![Item::Object(o)],
            name: name.into(),
        },
    ) {
        OpOutcome::ComponentCreated {
            instance,
            definition,
        } => (instance, definition),
        o => panic!("{o:?}"),
    }
}

fn by(x: f64, y: f64, z: f64) -> Xform {
    Xform::translation(DVec3::new(x * IN, y * IN, z * IN))
}

/// The bookshelf as components: two sides 3/4 x 11 1/4 x 71 1/4 under a 36 in top, four
/// 34 1/2 in shelves 11 in deep (the bottom one on a 3 1/2 in toe kick), and a 1/4 in back
/// panel between the sides behind the shelves. Returns (document, side instance, shelf
/// instances, top definition, back panel definition).
fn bookshelf() -> (Document, u64, Vec<u64>, u64, u64) {
    let mut d = Document::with_ground_sketch();
    ok(
        &mut d,
        Op::DefineMaterial {
            name: "Oak".into(),
            color: [196, 160, 110, 255],
            texture: None,
            size: None,
            rotation: 0.0,
            offset: [0.0; 2],
            stock: None,
        },
    );
    let (side, _) = part(
        &mut d,
        "Side",
        Some("Oak"),
        [0.0, 0.0, 0.0, 0.75, 11.25, 71.25],
    );
    ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![side],
            xform: by(35.25, 0.0, 0.0),
        },
    );
    let (shelf, _) = part(
        &mut d,
        "Shelf",
        Some("Oak"),
        [0.75, 0.0, 3.5, 34.5, 11.0, 0.75],
    );
    let OpOutcome::Copied { nodes: more, .. } = ok(
        &mut d,
        Op::Array {
            objects: vec![],
            nodes: vec![shelf],
            xform: by(0.0, 0.0, 18.0),
            count: 3,
        },
    ) else {
        panic!()
    };
    let (_, top) = part(
        &mut d,
        "Top",
        Some("Oak"),
        [0.0, 0.0, 71.25, 36.0, 11.25, 0.75],
    );
    part(
        &mut d,
        "Toe kick",
        Some("Oak"),
        [0.75, 2.0, 0.0, 34.5, 0.75, 3.5],
    );
    let (_, back) = part(
        &mut d,
        "Back panel",
        None,
        [0.75, 11.0, 0.0, 34.5, 0.25, 71.25],
    );
    let shelves = std::iter::once(shelf).chain(more).collect();
    (d, side, shelves, top, back)
}

fn list(m: &Model) -> CutList {
    m.cut_list(&CutOptions::default())
}

fn row<'a>(l: &'a CutList, name: &str) -> &'a CutRow {
    l.rows.iter().find(|r| r.name == name).unwrap_or_else(|| {
        panic!(
            "no row {name}: {:?}",
            l.rows.iter().map(|r| &r.name).collect::<Vec<_>>()
        )
    })
}

#[test]
fn the_bookshelf_as_components() {
    let (d, ..) = bookshelf();
    let l = list(d.model());
    type Row<'a> = (&'a str, usize, [i64; 3], Option<&'a str>, bool);
    let got: Vec<Row> = l
        .rows
        .iter()
        .map(|r| {
            (
                r.name.as_str(),
                r.qty,
                r.steps,
                r.material.as_deref(),
                r.sheet,
            )
        })
        .collect();
    // Sizes in sixteenths: 3/4 = 12, 11 1/4 = 180, 71 1/4 = 1140, 11 = 176, 34 1/2 = 552,
    // 36 = 576, 3 1/2 = 56, 1/4 = 4.
    assert_eq!(
        got,
        vec![
            ("Side", 2, [12, 180, 1140], Some("Oak"), false),
            ("Shelf", 4, [12, 176, 552], Some("Oak"), false),
            ("Top", 1, [12, 180, 576], Some("Oak"), false),
            ("Toe kick", 1, [12, 56, 552], Some("Oak"), false),
            ("Back panel", 1, [4, 552, 1140], None, true),
        ]
    );
    for r in &l.rows {
        assert!(
            !r.shaped && !r.scaled && r.handed == 0 && r.hidden == 0,
            "{}",
            r.name
        );
        assert_eq!(r.grain, Grain::Length);
        assert!(matches!(r.key, PartKey::Definition(_)));
        assert_eq!(r.occurrences.len(), r.total);
    }
    // Board feet, exactly, on the nominal rough thickness (lane 15): every part is 3/4 in
    // finished, so it comes from 4/4 (1 in) lumber: (2 x 1 x 11 1/4 x 71 1/4 + 4 x 1 x 11 x
    // 34 1/2 + 1 x 11 1/4 x 36 + 1 x 3 1/2 x 34 1/2) / 144 = 3646.875 / 144 (the finished
    // volume, 2735.15625 in^3, over 3/4).
    assert_eq!(l.totals.board_feet, 3646.875 / 144.0);
    assert_eq!(row(&l, "Side").board_feet, 2.0 * 801.5625 / 144.0);
    assert_eq!(row(&l, "Side").nominal.as_deref(), Some("4/4"));
    assert_eq!(row(&l, "Side").nominal_thickness, IN);
    assert_eq!(row(&l, "Back panel").nominal, None);
    assert_eq!(l.totals.lumber.len(), 1);
    assert_eq!(l.totals.lumber[0].material.as_deref(), Some("Oak"));
    // The back panel: 1/4 in thick, so sheet goods: 34 1/2 x 71 1/4 in on one 4 x 8 sheet.
    assert_eq!(l.totals.sheets.len(), 1);
    let s = &l.totals.sheets[0];
    assert_eq!((s.steps, s.sheets, s.oversize), (4, 1, false));
    assert!((s.area_m2 - 34.5 * 71.25 * IN * IN).abs() < 1e-12);
    assert_eq!(
        (l.totals.parts, l.totals.pieces, l.totals.sheet_count),
        (5, 9, 1)
    );
    // The roll-up through definitions agrees with the pieces found in the world.
    let counts = d.model().part_counts();
    for r in &l.rows {
        if let PartKey::Definition(def) = r.key {
            assert_eq!(counts[&def], r.total, "{}", r.name);
        }
    }
}

#[test]
fn grain_and_stock_are_said_once_and_reach_every_copy() {
    let (mut d, side, _, top, back) = bookshelf();
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Definition(top),
            grain: Grain::Width,
        },
    );
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Definition(back),
            stock: Some("  1/4 birch ply ".into()),
            sheet: None,
        },
    );
    // An instance names its definition.
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Node(side),
            stock: Some("White oak".into()),
            sheet: None,
        },
    );
    let l = list(d.model());
    let t = row(&l, "Top");
    assert_eq!((t.grain, t.grain_set), (Grain::Width, true));
    let b = row(&l, "Back panel");
    assert_eq!(
        (b.material.as_deref(), b.stock_set, b.sheet),
        (Some("1/4 birch ply"), true, true)
    );
    let s = row(&l, "Side");
    assert_eq!((s.material.as_deref(), s.qty), (Some("White oak"), 2));
    assert_eq!(l.totals.lumber.len(), 2, "white oak and oak");
    assert_eq!(
        l.totals.sheets[0].material.as_deref(),
        Some("1/4 birch ply")
    );
    // The sides as sheet stock, explicitly; then back to deciding by name and thickness.
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Node(side),
            stock: Some("3/4 maple ply".into()),
            sheet: None,
        },
    );
    assert!(
        row(&list(d.model()), "Side").sheet,
        "ply reads as sheet stock"
    );
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Node(side),
            stock: Some("3/4 maple ply".into()),
            sheet: Some(false),
        },
    );
    let s = row(&list(d.model()), "Side").clone();
    assert!(!s.sheet && s.sheet_set);
    // Length clears the grain override.
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Definition(top),
            grain: Grain::Length,
        },
    );
    assert!(!row(&list(d.model()), "Top").grain_set);
    // Undo walks it back; a stock longer than a name allows is refused.
    let before = d.hash();
    assert!(
        d.apply(&Op::SetStock {
            part: PartRef::Definition(top),
            stock: Some("x".repeat(65)),
            sheet: None,
        })
        .is_err()
    );
    assert!(
        d.apply(&Op::SetGrain {
            part: PartRef::Definition(9999),
            grain: Grain::Width,
        })
        .is_err()
    );
    assert_eq!(d.hash(), before);
    d.apply(&Op::Undo).unwrap();
    assert!(row(&list(d.model()), "Top").grain_set);
}

#[test]
fn hidden_pieces_are_flagged_and_left_out_with_visible_only() {
    let (mut d, _, shelves, ..) = bookshelf();
    ok(
        &mut d,
        Op::SetHidden {
            items: vec![Item::Node(shelves[3])],
            hidden: true,
        },
    );
    let l = list(d.model());
    let s = row(&l, "Shelf");
    assert_eq!((s.qty, s.total, s.hidden), (4, 4, 1));
    let v = d.model().cut_list(&CutOptions {
        visible_only: true,
        ..Default::default()
    });
    let s = row(&v, "Shelf");
    assert_eq!((s.qty, s.total, s.hidden), (3, 4, 0));
    assert!(v.totals.board_feet < l.totals.board_feet);
    // A hidden tag hides what is on it.
    ok(
        &mut d,
        Op::TagItems {
            items: vec![Item::Node(shelves[0])],
            tag: Some("Shelves".into()),
        },
    );
    ok(
        &mut d,
        Op::SetTagVisible {
            tag: "Shelves".into(),
            visible: false,
        },
    );
    assert_eq!(row(&list(d.model()), "Shelf").hidden, 2);
}

#[test]
fn mirrored_copies_are_handed_and_rotated_ones_measure_the_same() {
    let (mut d, side, ..) = bookshelf();
    // A mirror image of a side (about the plane x = 50 in).
    let mirror = Xform::scaling(DVec3::new(50.0 * IN, 0.0, 0.0), DVec3::new(-1.0, 1.0, 1.0));
    ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![side],
            xform: mirror,
        },
    );
    // And one turned 30 degrees about blue.
    let turn = Xform::rotation(
        DVec3::new(80.0 * IN, 0.0, 0.0),
        DVec3::Z,
        30f64.to_radians(),
    );
    ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![side],
            xform: turn,
        },
    );
    let l = list(d.model());
    let s = row(&l, "Side");
    assert_eq!((s.qty, s.handed, s.scaled), (4, 1, false));
    assert_eq!(s.steps, [12, 180, 1140]);
    let turned = s.occurrences.last().unwrap();
    // Its length still runs up blue; its thickness is turned 30 degrees off red.
    assert!((turned.bbox.axes[2][2] - 1.0).abs() < 1e-12);
    assert!((turned.bbox.axes[0][0] - 30f64.to_radians().cos()).abs() < 1e-12);
}

#[test]
fn a_scaled_copy_gets_its_own_row() {
    let (mut d, ..) = bookshelf();
    let toe = d
        .model()
        .graph()
        .nodes
        .iter()
        .find(|n| n.label == "Toe kick")
        .unwrap()
        .id;
    let OpOutcome::Copied { nodes, .. } = ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![toe],
            xform: by(0.0, 20.0, 0.0),
        },
    ) else {
        panic!()
    };
    ok(
        &mut d,
        Op::Transform {
            objects: vec![],
            nodes,
            xform: Xform::scaling(DVec3::new(0.75 * IN, 0.0, 0.0), DVec3::new(0.5, 1.0, 1.0)),
        },
    );
    let l = list(d.model());
    let toes: Vec<&CutRow> = l.rows.iter().filter(|r| r.name == "Toe kick").collect();
    assert_eq!(toes.len(), 2);
    assert!(toes.iter().all(|r| r.scaled && r.qty == 1));
    assert_eq!(toes[1].steps, [12, 56, 276], "half as long");
}

#[test]
fn nested_components_multiply_through_their_parents() {
    // A drawer: two sides (a component) and a bottom (a plain solid); three drawers.
    let mut d = Document::with_ground_sketch();
    let (side, _) = part(&mut d, "Drawer side", None, [0.0, 0.0, 0.0, 0.5, 16.0, 4.0]);
    let OpOutcome::Copied { nodes: other, .. } = ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![side],
            xform: by(12.0, 0.0, 0.0),
        },
    ) else {
        panic!()
    };
    let bottom = board(&mut d, 0.5, 0.0, 0.0, 11.5, 16.0, 0.25);
    let OpOutcome::ComponentCreated {
        instance: drawer, ..
    } = ok(
        &mut d,
        Op::MakeComponent {
            items: vec![Item::Node(side), Item::Node(other[0]), Item::Object(bottom)],
            name: "Drawer".into(),
        },
    )
    else {
        panic!()
    };
    ok(
        &mut d,
        Op::Array {
            objects: vec![],
            nodes: vec![drawer],
            xform: by(0.0, 0.0, 6.0),
            count: 2,
        },
    );
    let l = list(d.model());
    let names: Vec<(&str, usize)> = l.rows.iter().map(|r| (r.name.as_str(), r.qty)).collect();
    assert_eq!(names, vec![("Drawer side", 6), ("Drawer · solid", 3)]);
    assert!(matches!(l.rows[1].key, PartKey::Member { .. }));
    assert_eq!(l.rows[1].steps, [4, 184, 256], "1/4 x 11 1/2 x 16");
    let counts = d.model().part_counts();
    let def = |name: &str| {
        d.model()
            .definitions()
            .into_iter()
            .find(|(_, x)| x.name == name)
            .unwrap()
            .0
    };
    assert_eq!(counts[&def("Drawer")], 3);
    assert_eq!(counts[&def("Drawer side")], 6);
    // Naming the bottom inside one drawer names it in all three; its grain too.
    let bottom_any = l.rows[1].occurrences[2].item;
    let Item::Object(b) = bottom_any else {
        panic!()
    };
    ok(
        &mut d,
        Op::Rename {
            item: Item::Object(b),
            name: Some("Drawer bottom".into()),
        },
    );
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Object(b),
            grain: Grain::None,
        },
    );
    let l = list(d.model());
    let r = row(&l, "Drawer bottom");
    assert_eq!((r.qty, r.grain), (3, Grain::None));
}

#[test]
fn plain_solids_and_solid_groups_are_parts_of_their_own() {
    let mut d = Document::with_ground_sketch();
    let a = board(&mut d, 0.0, 0.0, 0.0, 2.0, 2.0, 30.0);
    let b = board(&mut d, 2.0, 0.0, 0.0, 2.0, 2.0, 30.0);
    let c = board(&mut d, 10.0, 0.0, 0.0, 1.0, 5.0, 20.0);
    // Two legs glued up as a group: one part, 2 x 4 x 30.
    let OpOutcome::GroupCreated { group } = ok(
        &mut d,
        Op::MakeGroup {
            items: vec![Item::Object(a), Item::Object(b)],
            name: Some("Glue-up".into()),
        },
    ) else {
        panic!()
    };
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Node(group),
            grain: Grain::Width,
        },
    );
    let l = list(d.model());
    let got: Vec<(&str, usize, [i64; 3])> = l
        .rows
        .iter()
        .map(|r| (r.name.as_str(), r.qty, r.steps))
        .collect();
    assert_eq!(
        got,
        vec![("Glue-up", 1, [32, 64, 480]), ("Solid 3", 1, [16, 80, 320])]
    );
    assert_eq!(l.rows[0].key, PartKey::Node(group));
    assert_eq!(l.rows[1].key, PartKey::Object(c));
    assert_eq!(l.rows[0].grain, Grain::Width);
    // Make Component on the group: the component keeps what was said about the group.
    let OpOutcome::ComponentCreated { definition, .. } = ok(
        &mut d,
        Op::MakeComponent {
            items: vec![Item::Node(group)],
            name: "Glue-up".into(),
        },
    ) else {
        panic!()
    };
    let l = list(d.model());
    assert_eq!(l.rows[0].key, PartKey::Definition(definition));
    assert_eq!(l.rows[0].grain, Grain::Width);
}

/// A group holding `items` under `name`. Returns its node id.
fn group(d: &mut Document, items: Vec<Item>, name: Option<&str>) -> u64 {
    match ok(
        d,
        Op::MakeGroup {
            items,
            name: name.map(str::to_string),
        },
    ) {
        OpOutcome::GroupCreated { group } => group,
        o => panic!("{o:?}"),
    }
}

fn names(l: &CutList) -> Vec<&str> {
    l.rows.iter().map(|r| r.name.as_str()).collect()
}

#[test]
fn an_unnamed_solid_in_an_assembly_group_reads_by_the_group_s_name() {
    // #137: "Carcass" holds a component, so it is walked into; its unnamed solid reads
    // like one in an assembly component, by the group's name, and a named one keeps its own.
    let mut d = Document::with_ground_sketch();
    let back = board(&mut d, 0.0, 0.0, 0.0, 0.75, 12.0, 24.0);
    let side = board(&mut d, 2.0, 0.0, 0.0, 0.75, 12.0, 30.0);
    ok(
        &mut d,
        Op::Rename {
            item: Item::Object(side),
            name: Some("Side".into()),
        },
    );
    let (shelf, _) = part(&mut d, "Shelf", None, [4.0, 0.0, 0.0, 0.75, 11.0, 34.0]);
    let carcass = group(
        &mut d,
        vec![Item::Object(back), Item::Object(side), Item::Node(shelf)],
        Some("Carcass"),
    );
    let l = list(d.model());
    let mut got = names(&l);
    got.sort();
    assert_eq!(got, vec!["Carcass · solid", "Shelf", "Side"]);
    assert_eq!(row(&l, "Carcass · solid").key, PartKey::Object(back));
    // Renaming the group renames the row; naming the solid wins over the group.
    ok(
        &mut d,
        Op::Rename {
            item: Item::Node(carcass),
            name: Some("Cabinet".into()),
        },
    );
    assert_eq!(
        row(&list(d.model()), "Cabinet · solid").key,
        PartKey::Object(back)
    );
    ok(
        &mut d,
        Op::Rename {
            item: Item::Object(back),
            name: Some("Back".into()),
        },
    );
    assert_eq!(row(&list(d.model()), "Back").key, PartKey::Object(back));
}

#[test]
fn an_unnamed_solid_reads_by_the_nearest_group_and_an_unnamed_group_leaves_its_number() {
    let mut d = Document::with_ground_sketch();
    let inner_solid = board(&mut d, 0.0, 0.0, 0.0, 0.75, 12.0, 24.0);
    let outer_solid = board(&mut d, 2.0, 0.0, 0.0, 0.75, 10.0, 20.0);
    let top_solid = board(&mut d, 6.0, 0.0, 0.0, 1.0, 5.0, 20.0);
    let (shelf, _) = part(&mut d, "Shelf", None, [4.0, 0.0, 0.0, 0.75, 11.0, 34.0]);
    let carcass = group(
        &mut d,
        vec![Item::Object(inner_solid), Item::Node(shelf)],
        Some("Carcass"),
    );
    let outer = group(
        &mut d,
        vec![Item::Node(carcass), Item::Object(outer_solid)],
        Some("Unit"),
    );
    let l = list(d.model());
    assert_eq!(row(&l, "Carcass · solid").key, PartKey::Object(inner_solid));
    assert_eq!(row(&l, "Unit · solid").key, PartKey::Object(outer_solid));
    // The nearest group, not the nearest named one: with "Carcass" unnamed, its solid keeps
    // its number though "Unit" around it has a name.
    ok(
        &mut d,
        Op::Rename {
            item: Item::Node(carcass),
            name: None,
        },
    );
    let unnamed = list(d.model());
    let inner = &unnamed
        .rows
        .iter()
        .find(|r| r.key == PartKey::Object(inner_solid))
        .unwrap()
        .name;
    assert!(inner.starts_with("Solid "), "{inner}");
    assert_eq!(
        row(&unnamed, "Unit · solid").key,
        PartKey::Object(outer_solid)
    );
    ok(&mut d, Op::Undo);
    assert_eq!(list(d.model()), l);
    // A solid at the top level keeps its Outliner number.
    let top = &l
        .rows
        .iter()
        .find(|r| r.key == PartKey::Object(top_solid))
        .unwrap()
        .name;
    assert!(top.starts_with("Solid "), "{top}");
    let number = |l: &CutList| {
        let name = &l
            .rows
            .iter()
            .find(|r| r.key == PartKey::Object(outer_solid))
            .unwrap()
            .name;
        assert!(name.starts_with("Solid "), "{name}");
        assert!(
            !names(l).iter().any(|n| n.contains("Group")),
            "{:?}",
            names(l)
        );
    };
    // A group named only spaces, which only a hand-edited file can hold (Rename refuses
    // it), names nothing: its solid keeps its number.
    let json = serde_json::to_string(&d.model().snapshot()).unwrap();
    // Written in `groups` and in `nodes`.
    assert_eq!(json.matches("\"name\":\"Unit\"").count(), 2, "{json}");
    let edited = json.replace("\"name\":\"Unit\"", "\"name\":\"   \"");
    let back = Model::from_snapshot(&serde_json::from_str(&edited).unwrap()).unwrap();
    number(&list(&back));
    // An unnamed group names nothing either.
    ok(
        &mut d,
        Op::Rename {
            item: Item::Node(outer),
            name: None,
        },
    );
    number(&list(d.model()));
}

#[test]
fn a_group_of_solids_alone_and_a_solid_in_an_assembly_component_are_named_as_before() {
    // The part-container group keeps its own name; a solid in an assembly component keeps
    // the definition's name (#137 changes only the solid directly in an assembly group).
    let mut d = Document::with_ground_sketch();
    let a = board(&mut d, 0.0, 0.0, 0.0, 2.0, 2.0, 30.0);
    let glue = group(&mut d, vec![Item::Object(a)], Some("Glue-up"));
    let bottom = board(&mut d, 5.0, 0.0, 0.0, 11.5, 16.0, 0.25);
    let (side, _) = part(
        &mut d,
        "Drawer side",
        None,
        [20.0, 0.0, 0.0, 0.5, 16.0, 4.0],
    );
    let inner = group(
        &mut d,
        vec![Item::Object(bottom), Item::Node(side)],
        Some("Inner"),
    );
    ok(
        &mut d,
        Op::MakeComponent {
            items: vec![Item::Node(inner)],
            name: "Drawer".into(),
        },
    );
    let l = list(d.model());
    assert_eq!(row(&l, "Glue-up").key, PartKey::Node(glue));
    let mut got = names(&l);
    got.sort();
    assert_eq!(got, vec!["Drawer side", "Drawer · solid", "Glue-up"]);
}

#[test]
fn an_unnamed_solid_in_a_named_group_inside_a_component_reads_by_the_component() {
    // Make Component of one group takes the group's contents, so the named group here is
    // made inside an open copy of the component. Its solid is a member of the definition
    // and reads by the definition, as before #137, not by the group.
    let mut d = Document::with_ground_sketch();
    let back = board(&mut d, 0.0, 0.0, 0.0, 0.75, 12.0, 24.0);
    let (shelf, _) = part(&mut d, "Shelf", None, [4.0, 0.0, 0.0, 0.75, 11.0, 34.0]);
    let cabinet = match ok(
        &mut d,
        Op::MakeComponent {
            items: vec![Item::Object(back), Item::Node(shelf)],
            name: "Cabinet".into(),
        },
    ) {
        OpOutcome::ComponentCreated { instance, .. } => instance,
        o => panic!("{o:?}"),
    };
    ok(
        &mut d,
        Op::SetContext {
            node: Some(cabinet),
        },
    );
    let m = d.model();
    let mut items: Vec<Item> = m
        .objects()
        .into_iter()
        .filter(|(_, o)| o.membership().parent() == Some(cabinet))
        .map(|(id, _)| Item::Object(id))
        .collect();
    items.extend(
        m.nodes()
            .into_iter()
            .filter(|(_, n)| n.member.parent() == Some(cabinet))
            .map(|(id, _)| Item::Node(id)),
    );
    assert_eq!(items.len(), 2, "{items:?}");
    let carcass = group(&mut d, items, Some("Carcass"));
    ok(&mut d, Op::LeaveContext);
    let node = d.model().node(carcass).unwrap();
    assert_eq!(node.name.as_deref(), Some("Carcass"));
    assert_eq!(node.member.parent(), Some(cabinet));
    let l = list(d.model());
    let mut got = names(&l);
    got.sort();
    assert_eq!(got, vec!["Cabinet · solid", "Shelf"]);
    assert!(
        matches!(row(&l, "Cabinet · solid").key, PartKey::Member { .. }),
        "{l:?}"
    );
}

/// The name of the row with `key`.
fn name_of(l: &CutList, key: PartKey) -> &str {
    &l.rows
        .iter()
        .find(|r| r.key == key)
        .unwrap_or_else(|| panic!("no row {key:?}: {:?}", names(l)))
        .name
}

#[test]
fn an_assembly_group_s_name_reads_whole_whatever_is_hidden_locked_tagged_or_open() {
    // #137: the group's name, at the 64-character limit, comes through whole, and nothing
    // but the tree decides it: not a hidden solid (Visible only off), a solid on a tag, a
    // hidden or locked group, or a context open (the group itself or another one). An
    // unnamed group of solids inside the assembly group is a part of its own and keeps
    // "Group": the group's name goes only to the solids directly in it.
    let long = "A carcass name of sixty-four characters, kept whole in the row 4";
    assert_eq!(long.chars().count(), 64);
    let want = format!("{long} · solid");
    let mut d = Document::with_ground_sketch();
    let back = board(&mut d, 0.0, 0.0, 0.0, 0.75, 12.0, 24.0);
    let side = board(&mut d, 2.0, 0.0, 0.0, 0.75, 10.0, 20.0);
    let strip = board(&mut d, 8.0, 0.0, 0.0, 1.0, 3.0, 20.0);
    let inner = group(&mut d, vec![Item::Object(strip)], None);
    let (shelf, _) = part(&mut d, "Shelf", None, [4.0, 0.0, 0.0, 0.75, 11.0, 34.0]);
    let carcass = group(
        &mut d,
        vec![
            Item::Object(back),
            Item::Object(side),
            Item::Node(inner),
            Item::Node(shelf),
        ],
        Some(long),
    );
    let lone = board(&mut d, 30.0, 0.0, 0.0, 0.75, 5.0, 10.0);
    let other = group(&mut d, vec![Item::Object(lone)], Some("Other"));
    let check = |d: &Document, why: &str| {
        let l = list(d.model());
        for o in [back, side] {
            assert_eq!(name_of(&l, PartKey::Object(o)), want, "{why}");
        }
        assert_eq!(name_of(&l, PartKey::Node(inner)), "Group", "{why}");
        assert_eq!(name_of(&l, PartKey::Node(other)), "Other", "{why}");
    };
    check(&d, "as made");
    ok(
        &mut d,
        Op::SetHidden {
            items: vec![Item::Object(back)],
            hidden: true,
        },
    );
    ok(
        &mut d,
        Op::CreateTag {
            name: "Carcass parts".into(),
            color: None,
        },
    );
    ok(
        &mut d,
        Op::TagItems {
            items: vec![Item::Object(side)],
            tag: Some("Carcass parts".into()),
        },
    );
    check(&d, "a hidden solid and a solid on a tag");
    ok(
        &mut d,
        Op::SetHidden {
            items: vec![Item::Node(carcass)],
            hidden: true,
        },
    );
    check(&d, "the group hidden");
    ok(
        &mut d,
        Op::SetHidden {
            items: vec![Item::Node(carcass)],
            hidden: false,
        },
    );
    ok(
        &mut d,
        Op::SetLocked {
            items: vec![Item::Node(carcass)],
            locked: true,
        },
    );
    check(&d, "the group locked");
    ok(
        &mut d,
        Op::SetLocked {
            items: vec![Item::Node(carcass)],
            locked: false,
        },
    );
    ok(
        &mut d,
        Op::SetContext {
            node: Some(carcass),
        },
    );
    check(&d, "the group open");
    ok(&mut d, Op::LeaveContext);
    ok(&mut d, Op::SetContext { node: Some(other) });
    check(&d, "another group open");
}

#[test]
fn hand_edited_names_with_edge_spaces_read_as_stored() {
    // Only a hand-edited file can hold these: a group name with spaces at its edges, and a
    // solid named only spaces. The row shows the
    // group's name as stored, and the solid keeps its stored name, as before #137.
    let mut d = Document::with_ground_sketch();
    let back = board(&mut d, 0.0, 0.0, 0.0, 0.75, 12.0, 24.0);
    let side = board(&mut d, 2.0, 0.0, 0.0, 0.75, 12.0, 30.0);
    ok(
        &mut d,
        Op::Rename {
            item: Item::Object(side),
            name: Some("Side".into()),
        },
    );
    let (shelf, _) = part(&mut d, "Shelf", None, [4.0, 0.0, 0.0, 0.75, 11.0, 34.0]);
    group(
        &mut d,
        vec![Item::Object(back), Item::Object(side), Item::Node(shelf)],
        Some("Carcass"),
    );
    let json = serde_json::to_string(&d.model().snapshot()).unwrap();
    assert_eq!(json.matches("\"name\":\"Carcass\"").count(), 2, "{json}");
    assert_eq!(json.matches("\"name\":\"Side\"").count(), 1, "{json}");
    let edited = json
        .replace("\"name\":\"Carcass\"", "\"name\":\"  Carcass \"")
        .replace("\"name\":\"Side\"", "\"name\":\"   \"");
    let m = Model::from_snapshot(&serde_json::from_str(&edited).unwrap()).unwrap();
    let l = list(&m);
    assert_eq!(name_of(&l, PartKey::Object(back)), "  Carcass  · solid");
    assert_eq!(name_of(&l, PartKey::Object(side)), "   ");
}

#[test]
fn a_tapered_leg_is_shaped_and_measured_from_its_blank() {
    let mut d = Document::with_ground_sketch();
    let leg = board(&mut d, 0.0, 0.0, 0.0, 2.0, 2.0, 28.0);
    let top: Vec<[f64; 3]> = [[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0]]
        .iter()
        .map(|p| [p[0] * IN, p[1] * IN, 28.0 * IN])
        .collect();
    ok(
        &mut d,
        Op::TransformGeometry {
            object: leg,
            points: top,
            xform: Xform::scaling(DVec3::new(IN, IN, 28.0 * IN), DVec3::new(0.6, 0.6, 1.0)),
            autofold: false,
        },
    );
    let l = list(d.model());
    let r = &l.rows[0];
    assert!(r.shaped);
    assert_eq!(r.steps, [32, 32, 448], "the 2 x 2 x 28 blank");
}

#[test]
fn rounding_follows_the_choice_and_is_deterministic() {
    let (d, ..) = bookshelf();
    let a = list(d.model());
    let b = list(d.model());
    assert_eq!(a, b);
    assert_eq!(a.hash, b.hash);
    let m = d.model().cut_list(&CutOptions {
        rounding: Rounding::HalfMm,
        visible_only: false,
    });
    // 3/4 in = 19.05 mm -> 19; 11 1/4 in = 285.75 mm -> 286; 71 1/4 in = 1809.75 -> 1810.
    assert_eq!(row(&m, "Side").steps, [38, 572, 3620]);
    assert_ne!(m.hash, a.hash);
    let t = d.model().cut_list(&CutOptions {
        rounding: Rounding::ThirtySecond,
        visible_only: false,
    });
    assert_eq!(row(&t, "Side").steps, [24, 360, 2280]);
    // The same model replayed from its log lists the same parts, hash for hash.
    let again = Document::replay(d.log()).unwrap();
    assert_eq!(list(again.model()).hash, a.hash);
}

const ROUNDINGS: [Rounding; 3] = [
    Rounding::Sixteenth,
    Rounding::ThirtySecond,
    Rounding::HalfMm,
];

/// What must not depend on the rounding: per row (name, qty, sheet, board feet, area) and
/// the totals (board feet, sheet count, per-stock sheets).
type Classified = (
    Vec<(String, usize, bool, f64, f64)>,
    f64,
    u32,
    Vec<(Option<String>, f64, u32, bool)>,
);

fn classified(l: &CutList) -> Classified {
    (
        l.rows
            .iter()
            .map(|r| (r.name.clone(), r.qty, r.sheet, r.board_feet, r.area_m2))
            .collect(),
        l.totals.board_feet,
        l.totals.sheet_count,
        l.totals
            .sheets
            .iter()
            .map(|s| (s.material.clone(), s.area_m2, s.sheets, s.oversize))
            .collect(),
    )
}

/// Rounding is display only (the lane-7 verifier's first finding): sheet goods, board feet,
/// areas and sheet counts come from the exact sizes, so every rounding (and so every unit
/// system: fractional, decimal and ft-in inches use 1/16 in or 1/32 in, metric 0.5 mm)
/// gives the bookshelf's 18.994140625 board feet and one sheet.
#[test]
fn every_rounding_classifies_and_totals_the_same() {
    let (d, ..) = bookshelf();
    let lists: Vec<CutList> = ROUNDINGS
        .iter()
        .map(|&rounding| {
            d.model().cut_list(&CutOptions {
                rounding,
                visible_only: false,
            })
        })
        .collect();
    for l in &lists {
        assert_eq!(l.totals.board_feet, 3646.875 / 144.0, "{:?}", l.rounding);
        assert_eq!(l.totals.sheet_count, 1, "{:?}", l.rounding);
        assert!(row(l, "Back panel").sheet, "{:?}", l.rounding);
        assert_eq!(
            l.rows.iter().filter(|r| r.sheet).count(),
            1,
            "{:?}",
            l.rounding
        );
        assert_eq!(classified(l), classified(&lists[0]), "{:?}", l.rounding);
    }
    // The displayed thickness of the sheet follows the rounding; the group does not.
    let steps: Vec<i64> = lists.iter().map(|l| l.totals.sheets[0].steps).collect();
    assert_eq!(steps, [4, 8, 13], "1/4 in = 4/16 = 8/32 = 6.5 mm");
}

/// Parts at the edge of 1/4 in: a panel 0.26 in thick rounds to 1/4 in at 1/16 in and to
/// 6.5 mm at 0.5 mm, but it is thicker than 1/4 in, so it is lumber at every rounding; a
/// 6.35 mm panel drawn in millimetres is 1/4 in, so it is sheet goods at every rounding;
/// and two sheet stocks 6.3 mm and 6.1 mm thick (both 6 mm or 6.5 mm, or 1/4 in, once
/// rounded) stay two groups, so the sheet count never changes.
#[test]
fn the_quarter_inch_line_uses_the_exact_thickness() {
    let mut d = Document::with_ground_sketch();
    ok(
        &mut d,
        Op::DefineMaterial {
            name: "Ply".into(),
            color: [220, 200, 160, 255],
            texture: None,
            size: None,
            rotation: 0.0,
            offset: [0.0; 2],
            stock: None,
        },
    );
    part(&mut d, "Thick", None, [0.0, 0.0, 0.0, 30.0, 20.0, 0.26]);
    part(
        &mut d,
        "Quarter",
        None,
        [40.0, 0.0, 0.0, 30.0, 20.0, 6.35 / 25.4],
    );
    part(
        &mut d,
        "Ply A",
        Some("Ply"),
        [80.0, 0.0, 0.0, 47.0, 95.0, 6.3 / 25.4],
    );
    part(
        &mut d,
        "Ply B",
        Some("Ply"),
        [140.0, 0.0, 0.0, 47.0, 95.0, 6.1 / 25.4],
    );
    let lists: Vec<CutList> = ROUNDINGS
        .iter()
        .map(|&rounding| {
            d.model().cut_list(&CutOptions {
                rounding,
                visible_only: false,
            })
        })
        .collect();
    assert_eq!(row(&lists[0], "Thick").steps[0], 4, "0.26 in shows as 1/4");
    for l in &lists {
        assert!(!row(l, "Thick").sheet, "{:?}", l.rounding);
        assert!(row(l, "Quarter").sheet, "{:?}", l.rounding);
        assert_eq!(
            row(l, "Thick").board_feet,
            lists[0].rows[0].board_feet,
            "{:?}",
            l.rounding
        );
        assert_eq!(l.totals.sheets.len(), 3, "{:?}", l.rounding);
        assert_eq!(classified(l), classified(&lists[0]), "{:?}", l.rounding);
    }
    // 0.26 in finished comes from 4/4 lumber: 1 x 20 x 30 in = 600 in^3 of rough board.
    assert_eq!(row(&lists[0], "Thick").board_feet, 600.0 / 144.0);
}

/// Lane 15: board feet are bought on the nominal rough thickness of the board a part comes
/// from: the thinnest board at least as thick (5/4 for a 1 in part), a board the part's
/// stock or its material names, or (thicker than every board) the part's own thickness.
#[test]
fn board_feet_use_the_nominal_rough_thickness() {
    let mut d = Document::with_ground_sketch();
    let (_, apron) = part(&mut d, "Apron", None, [0.0, 0.0, 0.0, 30.0, 4.0, 1.0]);
    let (_, slab) = part(&mut d, "Slab", None, [40.0, 0.0, 0.0, 30.0, 12.0, 3.5]);
    part(&mut d, "Post", None, [80.0, 0.0, 0.0, 30.0, 5.0, 4.5]);
    let l = list(d.model());
    // 1 in finished is thicker than 4/4 S4S (3/4): 5/4 (1 1/16 actual) it is, 1.25 in rough.
    assert_eq!(row(&l, "Apron").nominal.as_deref(), Some("5/4"));
    assert_eq!(row(&l, "Apron").board_feet, 1.25 * 4.0 * 30.0 / 144.0);
    // 3 1/2 in: no board in the built-in library (12/4 is 2 3/4 actual) is that thick.
    assert_eq!(row(&l, "Slab").nominal, None);
    assert_eq!(row(&l, "Slab").board_feet, 3.5 * 12.0 * 30.0 / 144.0);
    // The stock a part names wins when it is thick enough.
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Definition(apron),
            stock: Some("8/4 x 6 x 96".into()),
            sheet: None,
        },
    );
    let l = list(d.model());
    assert_eq!(row(&l, "Apron").nominal.as_deref(), Some("8/4"));
    assert_eq!(row(&l, "Apron").board_feet, 2.0 * 4.0 * 30.0 / 144.0);
    // A library with a 16/4 board covers the slab: 4 in rough.
    ok(
        &mut d,
        Op::DefineStock {
            stock: sawhorse_kernel::stock::StockDef {
                name: "16/4 x 8 x 96".into(),
                kind: sawhorse_kernel::stock::StockKind::Board,
                length: 96.0 * IN,
                width: 8.0 * IN,
                thickness: 3.75 * IN,
                nominal: Some("16/4".into()),
                grain: sawhorse_kernel::stock::StockGrain::Length,
            },
            replace: None,
        },
    );
    let l = list(d.model());
    assert_eq!(row(&l, "Slab").nominal.as_deref(), Some("16/4"));
    assert_eq!(row(&l, "Slab").board_feet, 4.0 * 12.0 * 30.0 / 144.0);
    assert_eq!(
        row(&l, "Post").nominal,
        None,
        "4 1/2 in: thicker than 16/4 S4S"
    );
    let _ = slab;
}

#[test]
fn part_attributes_survive_the_snapshot() {
    let (mut d, side, shelves, top, _) = bookshelf();
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Definition(top),
            grain: Grain::Width,
        },
    );
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Node(side),
            stock: Some("Quartersawn oak".into()),
            sheet: Some(false),
        },
    );
    // A group inside a component, and a solid inside one, with attributes of their own.
    ok(
        &mut d,
        Op::SetContext {
            node: Some(shelves[0]),
        },
    );
    let g = d.model().graph();
    let solid = g
        .objects
        .iter()
        .find(|o| o.parent == Some(shelves[0]))
        .unwrap()
        .id;
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Object(solid),
            grain: Grain::None,
        },
    );
    ok(&mut d, Op::LeaveContext);
    let snap = d.model().snapshot();
    let json = serde_json::to_string(&snap).unwrap();
    assert!(json.contains("\"part\":{\"grain\":\"width\"}"), "{json}");
    let back = Model::from_snapshot(&serde_json::from_str(&json).unwrap()).unwrap();
    assert_eq!(back.hash(), d.model().hash());
    assert_eq!(list(&back).hash, list(d.model()).hash);
}

/// The golden `cutlist.json` replays exactly this: the bookshelf, the top's grain across,
/// the back panel named as ply, a hidden shelf and a mirrored side. Its ops are written
/// from here under `UPDATE_GOLDEN=1` (then `--test golden` fills in the hashes), and must
/// match it otherwise, so the golden never drifts from the documented bookshelf.
#[test]
fn the_cut_list_golden_is_this_bookshelf() {
    let (mut d, side, shelves, top, back) = bookshelf();
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Definition(top),
            grain: Grain::Width,
        },
    );
    ok(
        &mut d,
        Op::SetStock {
            part: PartRef::Definition(back),
            stock: Some("1/4 birch ply".into()),
            sheet: Some(true),
        },
    );
    ok(
        &mut d,
        Op::SetHidden {
            items: vec![Item::Node(shelves[1])],
            hidden: true,
        },
    );
    ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![side],
            xform: Xform::scaling(DVec3::new(60.0 * IN, 0.0, 0.0), DVec3::new(-1.0, 1.0, 1.0)),
        },
    );
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden/cutlist.json");
    let ops = serde_json::to_value(d.log()).unwrap();
    if std::env::var("UPDATE_GOLDEN").is_ok_and(|v| v == "1") {
        let mut g: serde_json::Value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_else(|| {
                serde_json::json!({
                    "name": "cutlist",
                    "hash": "",
                    "stats": {"objects": 0, "faces": 0, "edges": 0, "vertices": 0, "genus": 0, "watertight": true}
                })
            });
        g["description"] = "Lane 7: the bookshelf as components (Side x2, Shelf x4, Top, Toe kick, Back panel), the top's grain set across, the back panel named 1/4 birch ply and marked sheet, one shelf hidden, a mirrored side copy. Its cut_list hash proves WASM lists the same parts as native.".into();
        g["ops"] = ops;
        std::fs::write(&path, serde_json::to_string_pretty(&g).unwrap() + "\n").unwrap();
    } else {
        let g: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(
            g["ops"], ops,
            "golden/cutlist.json is not this bookshelf (UPDATE_GOLDEN=1)"
        );
    }
    let l = list(d.model());
    assert_eq!(row(&l, "Side").qty, 3);
    assert_eq!(row(&l, "Side").handed, 1);
    assert_eq!(row(&l, "Shelf").hidden, 1);
}

/// A prism: the closed outline `pts` (inches, on the plane z = 0) pulled up `h` inches, made
/// a component named `name`. Returns the definition.
fn prism(doc: &mut Document, name: &str, pts: &[[f64; 2]], h: f64) -> u64 {
    let out = ok(
        doc,
        Op::Draw {
            target: DrawTarget::Plane {
                origin: [0.0, 0.0, 0.0],
                normal: [0.0, 0.0, 1.0],
            },
            points: pts.iter().map(|p| [p[0] * IN, p[1] * IN, 0.0]).collect(),
            closed: true,
            curve: None,
        },
    );
    let OpOutcome::Drawn {
        sketch: Some(sketch),
        inside: Some(region),
        ..
    } = out
    else {
        panic!("{out:?}")
    };
    let o = match ok(
        doc,
        Op::Extrude {
            sketch,
            region,
            distance: h * IN,
        },
    ) {
        OpOutcome::ObjectCreated { object } => object,
        o => panic!("{o:?}"),
    };
    match ok(
        doc,
        Op::MakeComponent {
            items: vec![Item::Object(o)],
            name: name.into(),
        },
    ) {
        OpOutcome::ComponentCreated { definition, .. } => definition,
        o => panic!("{o:?}"),
    }
}

/// Lane 20: a closed solid that is a whole piece of furniture is not a board. Thicker than
/// any lumber and over 12 in both ways: a whole piece; thicker than any lumber and more than
/// 30% empty: hollow; lumber wider than 4 ft: too wide. Boards, sheets, posts and the
/// profile-cut parts a woodworker buys as a blank all stay counted.
#[test]
fn whole_pieces_drawn_as_solids_are_not_boards() {
    use sawhorse_kernel::cutlist::Uncounted;
    use sawhorse_kernel::nesting::{NestOptions, UnplacedReason};
    let mut d = Document::with_ground_sketch();
    // The edges of the rule.
    part(&mut d, "Board", None, [0.0, 0.0, 0.0, 12.0, 96.0, 2.0]);
    let (_, sheet) = part(&mut d, "Sheet", None, [20.0, 0.0, 0.0, 48.0, 96.0, 1.0]);
    part(&mut d, "Carcass", None, [80.0, 0.0, 0.0, 24.0, 24.0, 18.0]);
    // A post thicker than any board but narrow and full: one (glued-up) blank.
    part(&mut d, "Post", None, [110.0, 0.0, 0.0, 6.0, 6.0, 96.0]);
    // Just over and just at 12 in: the second dimension decides.
    part(&mut d, "Beam", None, [120.0, 0.0, 0.0, 12.01, 96.0, 6.0]);
    part(&mut d, "Timber", None, [140.0, 0.0, 0.0, 12.0, 96.0, 6.0]);
    // Lumber wider than 4 ft is no board; exactly 4 ft is.
    let (_, top) = part(
        &mut d,
        "Tabletop",
        None,
        [160.0, 0.0, 0.0, 60.0, 96.0, 0.75],
    );
    part(&mut d, "Panel", None, [230.0, 0.0, 0.0, 48.0, 96.0, 0.75]);
    // An L 10 x 10 with 1 1/2 in arms, 30 in tall: thicker than any board, 28% of its box.
    prism(
        &mut d,
        "Bracket",
        &[
            [0.0, -50.0],
            [10.0, -50.0],
            [10.0, -48.5],
            [1.5, -48.5],
            [1.5, -40.0],
            [0.0, -40.0],
        ],
        30.0,
    );
    // The same L only 3 in thick (a cabriole blank, a corner block): bought as its box.
    prism(
        &mut d,
        "Corner block",
        &[
            [20.0, -50.0],
            [30.0, -50.0],
            [30.0, -48.5],
            [21.5, -48.5],
            [21.5, -40.0],
            [20.0, -40.0],
        ],
        3.0,
    );
    // A triangular gusset, half its box: counted.
    prism(
        &mut d,
        "Gusset",
        &[[40.0, -50.0], [46.0, -50.0], [40.0, -44.0]],
        0.75,
    );
    let l = list(d.model());
    let why = |n: &str| row(&l, n).uncounted;
    assert_eq!(why("Board"), None, "a 2 x 12 x 96 board stays counted");
    assert!(row(&l, "Board").board_feet > 0.0);
    assert_eq!(why("Sheet"), None, "a 1 x 48 x 96 piece is no whole piece");
    assert_eq!(
        why("Carcass"),
        Some(Uncounted::WholePiece),
        "a 24 x 24 x 18 carcass"
    );
    assert_eq!(
        row(&l, "Carcass")
            .size
            .map(|s| (s / IN * 100.0).round() / 100.0),
        [18.0, 24.0, 24.0]
    );
    assert_eq!(why("Post"), None, "a 6 x 6 post is one blank");
    assert_eq!(
        why("Beam"),
        Some(Uncounted::WholePiece),
        "over 12 in both ways"
    );
    assert_eq!(why("Timber"), None, "12 in is not over 12 in");
    assert_eq!(why("Tabletop"), Some(Uncounted::TooWide));
    assert_eq!(why("Panel"), None, "4 ft wide is still a board");
    assert_eq!(why("Bracket"), Some(Uncounted::Hollow));
    assert_eq!(
        why("Corner block"),
        None,
        "a 3 in profile is bought as its box"
    );
    assert_eq!(why("Gusset"), None);
    assert!(row(&l, "Gusset").board_feet > 0.0);
    for n in ["Carcass", "Beam", "Tabletop", "Bracket"] {
        let r = row(&l, n);
        assert!(!r.not_solid && r.included, "{n} is a solid, listed");
        assert_eq!(
            (r.board_feet, r.area_m2, r.sheet),
            (0.0, 0.0, false),
            "{n} counts nowhere"
        );
    }
    assert_eq!(l.totals.uncounted, 4);
    let counted: f64 = l
        .rows
        .iter()
        .filter(|r| r.uncounted.is_none())
        .map(|r| r.board_feet)
        .sum();
    assert_eq!(l.totals.board_feet, counted);
    // The nesting reports each with the same reason.
    let n = d.model().nest(&NestOptions::default());
    let unplaced = |name: &str| n.unplaced.iter().find(|u| u.name == name).map(|u| u.reason);
    assert_eq!(unplaced("Carcass"), Some(UnplacedReason::WholePiece));
    assert_eq!(unplaced("Bracket"), Some(UnplacedReason::Hollow));
    assert_eq!(unplaced("Tabletop"), Some(UnplacedReason::TooWide));
    // Marked sheet goods, the 1 x 48 x 96 piece is a sheet and counted as one; so is the
    // 5 ft top once it is called a sheet (the nesting then says it is larger than a sheet).
    for def in [sheet, top] {
        ok(
            &mut d,
            Op::SetStock {
                part: PartRef::Definition(def),
                stock: Some("Birch ply".into()),
                sheet: Some(true),
            },
        );
    }
    let l = list(d.model());
    let s = row(&l, "Sheet");
    assert!(s.sheet && s.uncounted.is_none() && s.area_m2 > 0.0, "{s:?}");
    let t = row(&l, "Tabletop");
    assert!(t.sheet && t.uncounted.is_none() && t.area_m2 > 0.0, "{t:?}");
    assert_eq!(l.totals.uncounted, 3);
    // A library board that thick and that wide takes the carcass and the top back.
    ok(
        &mut d,
        Op::DefineStock {
            stock: sawhorse_kernel::stock::StockDef {
                name: "Slab 20 x 72 x 120".into(),
                kind: sawhorse_kernel::stock::StockKind::Board,
                length: 120.0 * IN,
                width: 72.0 * IN,
                thickness: 20.0 * IN,
                nominal: None,
                grain: sawhorse_kernel::stock::StockGrain::Length,
            },
            replace: None,
        },
    );
    let l = list(d.model());
    assert_eq!(
        row(&l, "Carcass").uncounted,
        None,
        "a board that thick exists now"
    );
    assert_eq!(row(&l, "Bracket").uncounted, None);
}

fn pins() -> Vec<BomItem> {
    vec![BomItem {
        item: "Shelf pin, 5 mm".into(),
        sku: None,
        qty: 4.0,
        unit: BomUnit::Each,
        once: false,
    }]
}

/// The shopping list: what is bought for a part rides on the part, so it is counted once
/// per piece: a copy adds it, a deletion takes it away, undo puts it back.
#[test]
fn hardware_rides_on_the_part_and_counts_every_copy() {
    let (mut d, _, shelves, ..) = bookshelf();
    let plain = d.model().hash();
    let plain_list = list(d.model()).hash;
    // Through an instance: it names its definition, so every shelf carries the pins.
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(shelves[0]),
            bom: pins(),
        },
    );
    let l = list(d.model());
    let shelf = row(&l, "Shelf");
    assert_eq!((shelf.qty, shelf.bom.clone()), (4, pins()));
    assert!(row(&l, "Side").bom.is_empty());
    assert_ne!(d.model().hash(), plain);
    assert_ne!(l.hash, plain_list);
    // A copy of a shelf carries them too; a deleted one takes its pins away.
    let OpOutcome::Copied { nodes, .. } = ok(
        &mut d,
        Op::Copy {
            objects: vec![],
            nodes: vec![shelves[1]],
            xform: by(0.0, 0.0, 9.0),
        },
    ) else {
        panic!()
    };
    let shelf = row(&list(d.model()), "Shelf").clone();
    assert_eq!((shelf.qty, shelf.bom.len()), (5, 1));
    ok(&mut d, Op::DeleteNode { node: nodes[0] });
    ok(&mut d, Op::DeleteNode { node: shelves[2] });
    assert_eq!(row(&list(d.model()), "Shelf").qty, 3);
    // Cleared, the model and its cut list hash as if nothing had been said.
    for _ in 0..3 {
        d.apply(&Op::Undo).unwrap();
    }
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(shelves[0]),
            bom: vec![],
        },
    );
    assert_eq!(d.model().hash(), plain);
    assert_eq!(list(d.model()).hash, plain_list);
    let json = serde_json::to_string(&list(d.model())).unwrap();
    assert!(
        !json.contains("\"bom\""),
        "an empty list is left out: {json}"
    );
}

#[test]
fn a_hardware_list_that_cannot_be_kept_is_refused_and_changes_nothing() {
    let (mut d, side, ..) = bookshelf();
    let before = d.hash();
    let bad = |item: &str, qty: f64, unit: BomUnit| BomItem {
        item: item.into(),
        sku: None,
        qty,
        unit,
        once: false,
    };
    for bom in [
        vec![bad("", 1.0, BomUnit::Each)],
        vec![bad("Hinge", 0.0, BomUnit::Each)],
        vec![bad("Hinge", 2.5, BomUnit::Each)],
        vec![bad("Hinge", 1.0, BomUnit::Each); 33],
    ] {
        let e = d
            .apply(&Op::SetBom {
                part: PartRef::Node(side),
                bom,
            })
            .unwrap_err();
        assert!(e.to_string().starts_with("hardware list: "), "{e}");
    }
    assert!(
        d.apply(&Op::SetBom {
            part: PartRef::Definition(9999),
            bom: pins(),
        })
        .is_err()
    );
    assert_eq!(d.hash(), before);
    // Metres may be a fraction.
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(side),
            bom: vec![bad("Edge banding, 7/8 in", 1.81, BomUnit::M)],
        },
    );
}

#[test]
fn hardware_survives_the_snapshot_and_a_bad_one_is_refused_on_load() {
    let (mut d, side, shelves, ..) = bookshelf();
    // As the cabinet generator sends it: the op JSON, with and without a part number.
    let op: Op = serde_json::from_str(&format!(
        r#"{{"op":"set_bom","part":{{"node":{side}}},"bom":[{{"item":"Blum TANDEM 563H runners","sku":"563H5330B","qty":1,"unit":"pair"}}]}}"#
    ))
    .unwrap();
    ok(&mut d, op);
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(shelves[0]),
            bom: pins(),
        },
    );
    let snap = d.model().snapshot();
    let json = serde_json::to_string(&snap).unwrap();
    assert!(
        json.contains(r#""part":{"bom":[{"item":"Blum TANDEM 563H runners","sku":"563H5330B","qty":1.0,"unit":"pair"}]}"#),
        "{json}"
    );
    let back = Model::from_snapshot(&serde_json::from_str(&json).unwrap()).unwrap();
    assert_eq!(back.hash(), d.model().hash());
    assert_eq!(list(&back).hash, list(d.model()).hash);
    assert_eq!(
        row(&list(&back), "Side").bom[0].sku.as_deref(),
        Some("563H5330B")
    );
    // A file whose list could not have been made is refused, not repaired.
    for (from, to) in [
        (r#""qty":4.0,"unit":"each""#, r#""qty":4.5,"unit":"each""#),
        (r#""item":"Shelf pin, 5 mm""#, r#""item":"""#),
        (r#""qty":4.0"#, r#""qty":-4.0"#),
    ] {
        assert!(json.contains(from), "{from}");
        let tampered = json.replacen(from, to, 1);
        let e = Model::from_snapshot(&serde_json::from_str(&tampered).unwrap()).unwrap_err();
        assert!(e.to_string().contains("hardware list"), "{e}");
    }
    // A model with no list writes none.
    let (plain, ..) = bookshelf();
    let json = serde_json::to_string(&plain.model().snapshot()).unwrap();
    assert!(!json.contains("\"bom\""));
}

fn item(item: &str, sku: Option<&str>, qty: f64, unit: BomUnit) -> BomItem {
    BomItem {
        item: item.into(),
        sku: sku.map(str::to_string),
        qty,
        unit,
        once: false,
    }
}

/// Review M3: exploding a part component hands its grain and hardware to the solid that
/// becomes a part of its own, so nothing bought is dropped; the op says where it went.
#[test]
fn exploding_a_part_keeps_its_hardware_and_grain() {
    let (mut d, _, shelves, ..) = bookshelf();
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(shelves[0]),
            bom: pins(),
        },
    );
    ok(
        &mut d,
        Op::SetGrain {
            part: PartRef::Node(shelves[0]),
            grain: Grain::Width,
        },
    );
    let pins_in = |l: &CutList| -> f64 {
        l.rows
            .iter()
            .flat_map(|r| r.bom.iter().map(move |b| b.qty * r.qty as f64))
            .sum()
    };
    assert_eq!(pins_in(&list(d.model())), 16.0);
    let out = ok(&mut d, Op::Explode { node: shelves[1] });
    let OpOutcome::Exploded { objects, notes, .. } = out else {
        panic!("{out:?}")
    };
    assert_eq!(objects.len(), 1);
    assert_eq!(notes.len(), 1, "{notes:?}");
    assert!(
        notes[0].starts_with("Shelf's hardware (1 item) is now on Solid "),
        "{notes:?}"
    );
    let l = list(d.model());
    assert_eq!(pins_in(&l), 16.0, "no pin dropped");
    assert_eq!(row(&l, "Shelf").qty, 3);
    let loose = l
        .rows
        .iter()
        .find(|r| r.key == PartKey::Object(objects[0]))
        .unwrap();
    assert_eq!(
        (loose.qty, loose.bom.clone(), loose.grain),
        (1, pins(), Grain::Width)
    );
    // Saved and opened: the same.
    let json = serde_json::to_string(&d.model().snapshot()).unwrap();
    let back = Model::from_snapshot(&serde_json::from_str(&json).unwrap()).unwrap();
    assert_eq!(list(&back).hash, l.hash);
}

#[test]
fn exploding_refuses_to_drop_hardware_it_cannot_place() {
    let (mut d, side, shelves, ..) = bookshelf();
    // An assembly (a component of two components) carrying a list from an older edit cannot be
    // made by set_bom any more; explode refuses to drop one where there is no solid for it.
    let OpOutcome::ComponentCreated { instance, .. } = ok(
        &mut d,
        Op::MakeComponent {
            items: vec![Item::Node(side), Item::Node(shelves[0])],
            name: "Pair".into(),
        },
    ) else {
        panic!()
    };
    // A solid's list full to the limit, and a part list that would take it over.
    let full: Vec<BomItem> = (0..32)
        .map(|i| item(&format!("Item {i}"), None, 1.0, BomUnit::Each))
        .collect();
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(shelves[1]),
            bom: pins(),
        },
    );
    ok(
        &mut d,
        Op::SetContext {
            node: Some(shelves[2]),
        },
    );
    let solid = d
        .model()
        .graph()
        .objects
        .iter()
        .find(|o| o.parent == Some(shelves[2]))
        .unwrap()
        .id;
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Object(solid),
            bom: full,
        },
    );
    ok(&mut d, Op::LeaveContext);
    let before = d.hash();
    let e = d.apply(&Op::Explode { node: shelves[2] }).unwrap_err();
    assert!(e.to_string().contains("more than 32 hardware items"), "{e}");
    assert_eq!(d.hash(), before);
    let _ = instance;
}

/// Review M4: hardware on an assembly would be counted nowhere (the cut list lists its
/// pieces), so it is refused; clearing is always allowed.
#[test]
fn hardware_on_an_assembly_is_refused() {
    let (mut d, side, shelves, ..) = bookshelf();
    let OpOutcome::ComponentCreated {
        instance,
        definition,
    } = ok(
        &mut d,
        Op::MakeComponent {
            items: vec![Item::Node(side), Item::Node(shelves[0])],
            name: "Pair".into(),
        },
    )
    else {
        panic!()
    };
    let before = d.hash();
    for part in [PartRef::Node(instance), PartRef::Definition(definition)] {
        let e = d.apply(&Op::SetBom { part, bom: pins() }).unwrap_err();
        assert!(e.to_string().contains("holds other parts"), "{e}");
    }
    assert_eq!(d.hash(), before);
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(instance),
            bom: vec![],
        },
    );
    // A group holding components is an assembly too; a group of solids is a part.
    let OpOutcome::GroupCreated { group } = ok(
        &mut d,
        Op::MakeGroup {
            items: vec![Item::Node(shelves[1]), Item::Node(shelves[2])],
            name: None,
        },
    ) else {
        panic!()
    };
    assert!(
        d.apply(&Op::SetBom {
            part: PartRef::Node(group),
            bom: pins(),
        })
        .is_err()
    );
}

/// Review minor 9 and 10: control characters are refused; a unit this version does not know
/// is kept from a file (and written back as it was), but never set by an edit.
#[test]
fn control_characters_are_refused_and_an_unknown_unit_is_kept_from_a_file() {
    let (mut d, side, ..) = bookshelf();
    for bad in [
        item("Hinge\nscrew", None, 1.0, BomUnit::Each),
        item("Hinge", Some("71B\t3550"), 1.0, BomUnit::Each),
        item("Hinge", None, 1.0, BomUnit::Other("box".into())),
    ] {
        assert!(
            d.apply(&Op::SetBom {
                part: PartRef::Node(side),
                bom: vec![bad.clone()],
            })
            .is_err(),
            "{bad:?}"
        );
    }
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(side),
            bom: pins(),
        },
    );
    let json = serde_json::to_string(&d.model().snapshot()).unwrap();
    let newer = json.replacen(r#""unit":"each""#, r#""unit":"box of 100""#, 1);
    assert_ne!(newer, json);
    let back = Model::from_snapshot(&serde_json::from_str(&newer).unwrap()).unwrap();
    let r = row(&list(&back), "Side").clone();
    assert_eq!(r.bom[0].unit, BomUnit::Other("box of 100".into()));
    // Written back as it was read.
    assert!(
        serde_json::to_string(&back.snapshot())
            .unwrap()
            .contains(r#""unit":"box of 100""#)
    );
    // A control character in a file is refused like any other damage.
    let tab = json.replacen("Shelf pin, 5 mm", "Shelf pin,\\t5 mm", 1);
    assert!(Model::from_snapshot(&serde_json::from_str(&tab).unwrap()).is_err());
}

/// Review minor 7: a stretched copy keeps the original's hardware; the row counts it so the
/// shopping list can say to check it.
#[test]
fn a_stretched_copy_is_counted_for_the_shopping_list_to_flag() {
    let (mut d, _, shelves, ..) = bookshelf();
    ok(
        &mut d,
        Op::SetBom {
            part: PartRef::Node(shelves[0]),
            bom: pins(),
        },
    );
    assert!(list(d.model()).rows.iter().all(|r| r.stretched == 0));
    let stretch = Xform {
        linear: [[1.5, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        translation: [0.0, 0.0, 0.0],
    };
    ok(
        &mut d,
        Op::Transform {
            objects: vec![],
            nodes: vec![shelves[3]],
            xform: stretch,
        },
    );
    let l = list(d.model());
    let flagged: Vec<_> = l.rows.iter().filter(|r| r.stretched > 0).collect();
    assert_eq!(flagged.len(), 1);
    assert_eq!(
        (
            flagged[0].name.as_str(),
            flagged[0].stretched,
            flagged[0].bom.clone()
        ),
        ("Shelf", 1, pins())
    );
    let json = serde_json::to_string(&l).unwrap();
    assert_eq!(json.matches("\"stretched\"").count(), 1, "left out when 0");
}
