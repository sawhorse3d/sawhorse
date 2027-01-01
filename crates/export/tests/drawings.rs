//! Drawings for sheets on real models (lane 12): the component bookshelf drawn front, plan
//! and side, to scale; a dimension on the drawing's own model points; the cut list as a
//! table; and a section seen from the cut side.

use glam::{DVec2, DVec3};
use sawhorse_export::drawing::{
    CameraSpec, DrawOptions, Drawing, Line, LineKind, StdView, ViewSource, draw, draw_scene,
};
use sawhorse_export::sheet::{ViewportInfo, viewport_drawing};
use sawhorse_export::table::cut_table;
use sawhorse_kernel::Document;
use sawhorse_kernel::cutlist::CutOptions;
use sawhorse_kernel::model::{Model, Op};
use sawhorse_kernel::paper::{CutColumn, DimKind, LengthFormat, Scale, format_length, measure};

const IN: f64 = 0.0254;

fn golden(name: &str) -> Model {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join(format!("../kernel/tests/golden/{name}.json"));
    let g: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let ops: Vec<Op> = serde_json::from_value(g["ops"].clone()).unwrap();
    Document::replay(&ops).unwrap().model().clone()
}

fn std(view: StdView) -> ViewSource {
    ViewSource::Standard { view }
}

#[test]
fn a_thirty_inch_cabinet_at_one_to_eight() {
    let mut m = Model::with_ground_sketch();
    m.apply(&Op::AddRectangle {
        sketch: 1,
        x: 0.0,
        y: 0.0,
        w: 30.0 * IN,
        h: 16.0 * IN,
    })
    .unwrap();
    m.apply(&Op::Extrude {
        sketch: 1,
        region: 1,
        distance: 34.5 * IN,
    })
    .unwrap();
    let d = draw(&m, &std(StdView::Front), &DrawOptions::default()).unwrap();
    let b = d.bounds.unwrap();
    let width = b[2] - b[0];
    assert!((width - 30.0 * IN).abs() < 1e-12);
    let paper = |s: Scale| width * s.factor().unwrap() / IN;
    assert!(
        (paper(Scale::Ratio {
            paper: 1.0,
            model: 8.0
        }) - 3.75)
            .abs()
            < 1e-12
    );
    assert!(
        (paper(Scale::Architect {
            inches_per_foot: 0.25
        }) - 0.625)
            .abs()
            < 1e-12
    );
    // A dimension across the bottom edge, on the drawing's own model points.
    let bottom = d
        .lines
        .iter()
        .find(|l| l.a[1].abs() < 1e-12 && l.b[1].abs() < 1e-12)
        .unwrap();
    let (r, u) = (
        DVec3::from_array(d.frame.right),
        DVec3::from_array(d.frame.up),
    );
    let w = measure(
        r,
        u,
        DimKind::Horizontal,
        &[DVec3::from_array(bottom.a3), DVec3::from_array(bottom.b3)],
    )
    .unwrap();
    assert_eq!(format_length(w, LengthFormat::Fraction { den: 16 }), "30\"");
    // The same dimension at 1:1 and 1:48: the model's length, not the paper's.
    assert!((w - 30.0 * IN).abs() < 1e-12);
}

#[test]
fn the_bookshelf_front_plan_and_side() {
    let m = golden("cutlist");
    let front = draw(&m, &std(StdView::Front), &DrawOptions::default()).unwrap();
    let b = front.bounds.unwrap();
    // 36 in wide, 72 in tall (plus the mirrored side copy at 60 in from the golden).
    assert!((b[3] - b[1] - 72.0 * IN).abs() < 1e-9, "{b:?}");
    let plan = draw(&m, &std(StdView::Top), &DrawOptions::default()).unwrap();
    let p = plan.bounds.unwrap();
    assert!((p[3] - p[1] - 11.25 * IN).abs() < 1e-9, "{p:?}");
    // Deterministic, and the visible lines never cross a face in front of them: drawing
    // with hidden lines adds lines but never changes the visible ones.
    assert_eq!(
        draw(&m, &std(StdView::Front), &DrawOptions::default())
            .unwrap()
            .hash,
        front.hash
    );
    let with_hidden = draw(&m, &std(StdView::Front), &DrawOptions { hidden: true }).unwrap();
    let visible: Vec<_> = with_hidden
        .lines
        .iter()
        .filter(|l| l.kind != LineKind::Hidden)
        .collect();
    assert_eq!(visible.len(), front.lines.len());
    assert!(with_hidden.lines.iter().any(|l| l.kind == LineKind::Hidden));
}

#[test]
fn the_section_golden_seen_from_the_cut_side() {
    let m = golden("section");
    // The scene "Section A": the plane at 12 in keeping +X; looking from -X at the cut.
    let d = draw_scene(
        &m,
        Some("Section A"),
        &std(StdView::Left),
        &DrawOptions::default(),
    )
    .unwrap();
    assert!(!d.fills.is_empty(), "the cut faces the eye: filled");
    let cut = d.lines.iter().filter(|l| l.kind == LineKind::Cut).count();
    assert!(
        cut >= 24,
        "the cut outlines of shelves, top, toe kick and back: {cut}"
    );
    // Seen from the other side, the caps face away: no fill.
    let r = draw_scene(
        &m,
        Some("Section A"),
        &std(StdView::Right),
        &DrawOptions::default(),
    )
    .unwrap();
    assert!(r.fills.is_empty());
    // An unknown scene is refused.
    assert!(
        draw_scene(
            &m,
            Some("Nope"),
            &std(StdView::Left),
            &DrawOptions::default()
        )
        .is_err()
    );
}

/// Lane 26 (issue #6): a scene's grid switch goes into the style its copy of the model
/// shows, and a drawing never draws the ground grid, so a scene drawn with the grid hidden
/// or shown is the same drawing as the scene without the switch (the sheet goldens keep
/// their hashes).
#[test]
fn a_scene_s_grid_switch_does_not_change_its_drawing() {
    let mut m = golden("section");
    let base = m
        .scenes()
        .iter()
        .find(|s| s.name == "Section A")
        .unwrap()
        .clone();
    assert_eq!(base.grid, None, "the golden's scene predates the switch");
    for (name, grid) in [("Grid off", false), ("Grid on", true)] {
        let mut sc = base.clone();
        sc.name = name.into();
        sc.grid = Some(grid);
        m.apply(&Op::AddScene { scene: sc }).unwrap();
    }
    let before = m.hash();
    let draw_of = |name: &str, view: StdView| {
        draw_scene(&m, Some(name), &std(view), &DrawOptions { hidden: true }).unwrap()
    };
    for view in [StdView::Left, StdView::Front, StdView::Top] {
        let want = draw_of("Section A", view);
        for name in ["Grid off", "Grid on"] {
            let got = draw_of(name, view);
            assert_eq!(got.hash, want.hash, "{name} {view:?}");
            assert_eq!(got.lines, want.lines, "{name} {view:?}");
        }
    }
    assert_eq!(m.hash(), before, "drawing a scene changes nothing");
    assert!(m.style().is_none_or(|s| s.grid));
}

#[test]
fn the_cut_list_as_a_table() {
    let m = golden("cutlist");
    let list = m.cut_list(&CutOptions::default());
    let t = cut_table(&list, &CutColumn::default_set(), false);
    assert_eq!(
        t.header,
        [
            "Part",
            "Qty",
            "T",
            "W",
            "L",
            "Material",
            "Bd ft / area",
            "Notes"
        ]
    );
    let side = t.rows.iter().find(|r| r[0] == "Side").unwrap();
    assert_eq!(&side[1..5], ["3", "3/4", "11 1/4", "71 1/4"]);
    assert!(side[7].contains("handed"), "{side:?}");
    let back = t.rows.iter().find(|r| r[0] == "Back panel").unwrap();
    assert!(
        back[5].contains("(sheet)") && back[6].ends_with("sq ft"),
        "{back:?}"
    );
    let shelf = t.rows.iter().find(|r| r[0] == "Shelf").unwrap();
    assert!(shelf[7].contains("1 hidden"), "{shelf:?}");
    assert_eq!(t.unit, "in");
    let d = cut_table(&list, &[CutColumn::Part, CutColumn::Size], true);
    assert_eq!(
        d.rows.iter().find(|r| r[0] == "Side").unwrap()[1],
        "0.75 x 11.25 x 71.25"
    );
}

/// `name` of the cut list left out of the totals, as the pane's box does.
fn leave_out(m: &mut Model, name: &str) {
    let list = m.cut_list(&CutOptions::default());
    let part = list.rows.iter().find(|r| r.name == name).unwrap().target;
    m.apply(&Op::SetInclude {
        part,
        include: false,
    })
    .unwrap();
}

/// A Letter sheet with one table on it, `rect` in inches: its id.
fn sheet_with_table(m: &mut Model, rect: [f64; 4], visible_only: bool) -> u64 {
    m.apply(&Op::AddSheet {
        setup: Box::new(sawhorse_kernel::sheets::SheetSetup::named("Parts")),
    })
    .unwrap();
    let sheet = m.sheets().last().unwrap().0;
    m.apply(&Op::AddSheetItem {
        sheet,
        item: Box::new(sawhorse_kernel::sheets::ItemKind::Table {
            rect: rect.map(|v| v * IN),
            columns: CutColumn::default_set(),
            decimal: false,
            visible_only,
            title: Some("CUT LIST".into()),
        }),
    })
    .unwrap();
    sheet
}

/// The words a sheet draws, in order.
fn words_on(m: &Model, sheet: u64) -> Vec<String> {
    use sawhorse_export::sheet::{Prim, RenderOptions, render};
    let opts = RenderOptions {
        number: 1,
        count: 1,
    };
    render(m, sheet, &opts)
        .unwrap()
        .prims
        .iter()
        .filter_map(|p| match p {
            Prim::Text { text, .. } => Some(text.clone()),
            _ => None,
        })
        .collect()
}

/// #244: a part left out of the totals is not in a sheet's table, so its rows add up to the
/// parts the list counts. The rows that stay are the whole list's, in its order.
#[test]
fn a_part_left_out_of_the_totals_is_not_in_the_table() {
    let mut m = golden("cutlist");
    let qty = |rows: &[Vec<String>]| rows.iter().map(|r| r[1].parse::<usize>().unwrap()).sum();
    let columns = CutColumn::default_set();
    for (visible_only, before, after) in [(false, 10, 7), (true, 9, 6)] {
        let opts = CutOptions {
            visible_only,
            ..CutOptions::default()
        };
        let mut m = m.clone();
        let whole = cut_table(&m.cut_list(&opts), &columns, false);
        let pieces: usize = qty(&whole.rows);
        assert_eq!(pieces, before, "visible only: {visible_only}");
        leave_out(&mut m, "Side");
        let list = m.cut_list(&opts);
        assert!(list.rows.iter().any(|r| r.name == "Side" && !r.included));
        let t = cut_table(&list, &columns, false);
        let pieces: usize = qty(&t.rows);
        assert_eq!(pieces, after, "visible only: {visible_only}");
        assert_eq!(pieces, list.totals.pieces);
        assert!(t.note.contains(&format!("{after} parts")), "{}", t.note);
        let mut want = whole.rows.clone();
        want.retain(|r| r[0] != "Side");
        assert_eq!(want.len() + 1, whole.rows.len());
        assert_eq!(t.rows, want);
        assert_eq!(t.header, whole.header);
    }
    // Every part left out: the headings and no row.
    for name in m
        .cut_list(&CutOptions::default())
        .rows
        .iter()
        .map(|r| r.name.clone())
        .collect::<Vec<_>>()
    {
        leave_out(&mut m, &name);
    }
    let t = cut_table(&m.cut_list(&CutOptions::default()), &columns, false);
    assert_eq!((t.header.len(), t.rows.len()), (8, 0));
    let sheet = sheet_with_table(&mut m, [0.5, 0.5, 8.0, 3.0], false);
    let words = words_on(&m, sheet);
    assert!(words.contains(&"Part".to_string()), "{words:?}");
    assert!(!words.contains(&"Shelf".to_string()), "{words:?}");
}

/// #244: whether a part has a row depends on its box alone. Every case: one part's box,
/// reason, solidity and hidden pieces, in each rounding, in fractions and decimals, in each
/// column by itself and in the usual ones. A row left out is gone and the others stay as they
/// are; a row that is not left out stays.
#[test]
fn only_the_box_decides_if_a_part_has_a_row() {
    use sawhorse_kernel::cutlist::{Rounding, Uncounted};
    let m = golden("cutlist");
    let mut sets = vec![CutColumn::default_set()];
    sets.extend(
        [
            CutColumn::Part,
            CutColumn::Qty,
            CutColumn::Thickness,
            CutColumn::Width,
            CutColumn::Length,
            CutColumn::Size,
            CutColumn::Material,
            CutColumn::Grain,
            CutColumn::Amount,
            CutColumn::Notes,
        ]
        .map(|c| vec![c]),
    );
    let reasons = [
        None,
        Some(Uncounted::Flat),
        Some(Uncounted::NotABoard),
        Some(Uncounted::WholePiece),
        Some(Uncounted::Hollow),
        Some(Uncounted::TooWide),
    ];
    let mut cases = 0;
    for rounding in [
        Rounding::Sixteenth,
        Rounding::ThirtySecond,
        Rounding::HalfMm,
    ] {
        let mut list = m.cut_list(&CutOptions {
            rounding,
            visible_only: false,
        });
        let k = list.rows.iter().position(|r| r.name == "Shelf").unwrap();
        for (uncounted, not_solid, hidden) in reasons
            .into_iter()
            .flat_map(|u| [(u, false), (u, true)])
            .flat_map(|(u, n)| [0, 1, 4].map(|h| (u, n, h)))
        {
            let row = &mut list.rows[k];
            (row.uncounted, row.not_solid, row.hidden) = (uncounted, not_solid, hidden);
            for columns in &sets {
                for decimal in [false, true] {
                    list.rows[k].included = true;
                    let mut want = cut_table(&list, columns, decimal).rows;
                    assert_eq!(want.len(), list.rows.len());
                    want.remove(k);
                    list.rows[k].included = false;
                    let got = cut_table(&list, columns, decimal).rows;
                    assert_eq!(
                        got, want,
                        "{rounding:?} {uncounted:?} {not_solid} {hidden} {columns:?} {decimal}"
                    );
                    cases += 1;
                }
            }
        }
    }
    assert_eq!(cases, 3 * 6 * 2 * 3 * 11 * 2);
}

/// #244: a sheet made before the part was left out draws its table without it, after saving
/// too: the table is worked out when the sheet is drawn. Counting the part
/// again draws the sheet as it was. A table too short for its rows counts the ones it lists.
#[test]
fn a_saved_sheet_draws_its_table_without_the_parts_left_out() {
    for visible_only in [false, true] {
        let mut m = golden("cutlist");
        let tall = sheet_with_table(&mut m, [0.5, 0.5, 8.0, 3.0], visible_only);
        let short = sheet_with_table(&mut m, [0.5, 0.5, 8.0, 0.4], visible_only);
        let (tall_before, short_before) = (words_on(&m, tall), words_on(&m, short));
        assert!(tall_before.contains(&"Side".to_string()));
        let more = |w: &[String]| -> usize {
            let t = w.iter().find(|t| t.ends_with(" more parts")).unwrap();
            t.split(' ').nth(1).unwrap().parse().unwrap()
        };
        leave_out(&mut m, "Side");
        let json = serde_json::to_string(&m.snapshot()).unwrap();
        let mut back = Model::from_snapshot(&serde_json::from_str(&json).unwrap()).unwrap();
        let words = words_on(&back, tall);
        assert!(!words.contains(&"Side".to_string()), "{words:?}");
        // The eight cells of that one row are gone, and nothing else.
        assert_eq!(words.len() + 8, tall_before.len());
        assert_eq!(more(&words_on(&back, short)) + 1, more(&short_before));
        let side = back
            .cut_list(&CutOptions::default())
            .rows
            .iter()
            .find(|r| r.name == "Side")
            .unwrap()
            .target;
        back.apply(&Op::SetInclude {
            part: side,
            include: true,
        })
        .unwrap();
        assert_eq!(words_on(&back, tall), tall_before);
        assert_eq!(words_on(&back, short), short_before);
    }
}

/// #244: a part listed but counted nowhere stays in the table, and its note says why.
/// `src/sheets/tableNotes.wasm.test.ts` holds these words to the Cut list pane's.
#[test]
fn the_table_says_why_a_part_is_not_counted() {
    use sawhorse_export::table::notes;
    use sawhorse_kernel::cutlist::Uncounted;
    let m = golden("cutlist");
    let mut list = m.cut_list(&CutOptions::default());
    let k = list.rows.iter().position(|r| r.name == "Side").unwrap();
    let columns = [CutColumn::Part, CutColumn::Amount, CutColumn::Notes];
    let counted = cut_table(&list, &columns, false);
    assert_eq!(counted.rows[k][2], "1 of 3 handed");
    for (why, words) in [
        (Uncounted::Flat, "flat face, no thickness (not counted)"),
        (
            Uncounted::NotABoard,
            "thicker than any board: several parts drawn as one? (not counted)",
        ),
        (
            Uncounted::WholePiece,
            "thicker than any board and over 12 in both ways: a whole piece drawn as one block? (not counted)",
        ),
        (
            Uncounted::Hollow,
            "a solid thicker than any board, more than 30% of its box empty: a whole piece, not a blank? (not counted)",
        ),
        (
            Uncounted::TooWide,
            "wider than 4 ft: no board is that wide; mark it sheet goods if it is a sheet (not counted)",
        ),
    ] {
        list.rows[k].uncounted = Some(why);
        let t = cut_table(&list, &columns, false);
        assert_eq!(
            t.rows[k],
            ["Side", "—", &format!("{words}; 1 of 3 handed")],
            "{why:?}"
        );
        assert_eq!(t.rows.len(), counted.rows.len());
    }
    // Every note at once, in the pane's order.
    let r = &mut list.rows[k];
    r.uncounted = Some(Uncounted::Flat);
    r.not_solid = true;
    r.grain_set = true;
    r.shaped = true;
    r.hidden = 2;
    r.scaled = true;
    let rest = "flat face, no thickness (not counted); not solid (sizes from bounds); \
                grain along L; shaped; 1 of 3 handed; 2 hidden; scaled";
    assert_eq!(notes(r), rest);
    r.included = false;
    assert_eq!(notes(r), format!("left out of the totals; {rest}"));
}

/// Every golden with sheets: each sheet's render hash, written under `UPDATE_GOLDEN=1`
/// (after `--test golden` in the kernel) and checked otherwise; `scripts/golden-wasm.mjs`
/// checks the WASM build draws the same.
#[test]
fn sheet_goldens() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../kernel/tests/golden");
    let update = std::env::var("UPDATE_GOLDEN").is_ok_and(|v| v == "1");
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    let mut seen = 0;
    for f in files {
        let mut g: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        let ops: Vec<Op> = serde_json::from_value(g["ops"].clone()).unwrap();
        let m = Document::replay(&ops).unwrap().model().clone();
        let sheets = m.sheets();
        if sheets.is_empty() {
            assert!(g.get("renders").is_none(), "{}", f.display());
            continue;
        }
        seen += 1;
        let n = sheets.len();
        let hashes: Vec<String> = sheets
            .iter()
            .enumerate()
            .map(|(k, (id, _))| {
                sawhorse_export::sheet::render(
                    &m,
                    *id,
                    &sawhorse_export::sheet::RenderOptions {
                        number: k + 1,
                        count: n,
                    },
                )
                .unwrap()
                .hash
            })
            .collect();
        if update {
            // Only the "renders" entry changes: the rest of the file keeps the order the
            // kernel's golden test writes it in.
            let text = std::fs::read_to_string(&f).unwrap();
            let entry = format!(
                "\"renders\": {}",
                serde_json::to_string_pretty(&hashes)
                    .unwrap()
                    .replace('\n', "\n  ")
            );
            let text = match text.find("\"renders\":") {
                Some(at) => {
                    let end = at + text[at..].find(']').unwrap() + 1;
                    format!("{}{}{}", &text[..at], entry, &text[end..])
                }
                None => {
                    let close = text.rfind('}').unwrap();
                    format!("{},\n  {}\n}}\n", text[..close].trim_end(), entry)
                }
            };
            std::fs::write(&f, text).unwrap();
            g = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
            assert_eq!(g["renders"], serde_json::json!(hashes));
        } else {
            assert_eq!(
                g["renders"],
                serde_json::json!(hashes),
                "{}: sheet renders drifted (UPDATE_GOLDEN=1)",
                f.display()
            );
        }
    }
    assert!(seen >= 1);
}

#[test]
fn the_sheet_golden_lays_out() {
    use sawhorse_export::sheet::{Prim, RenderOptions, render};
    let m = golden("sheet");
    let (id, _) = m.sheets()[0];
    let r = render(
        &m,
        id,
        &RenderOptions {
            number: 1,
            count: 1,
        },
    )
    .unwrap();
    assert!((r.size[0] - 11.0 * IN).abs() < 1e-12 && (r.size[1] - 8.5 * IN).abs() < 1e-12);
    let texts: Vec<&str> = r
        .prims
        .iter()
        .filter_map(|p| match p {
            Prim::Text { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    for want in [
        "36\"",
        "72\"",
        "17 1/4\"",
        "FRONT ELEVATION 1:12",
        "PLAN 1:12",
        "SECTION A 1:4",
        "Back panel 1/4 ply in a rabbet",
        "CUT LIST",
        "Side",
        "Bookshelf",
        "1 of 1",
        "As noted",
        "2026-10-12",
        "Shop drawings",
    ] {
        assert!(texts.contains(&want), "missing {want:?} in {texts:?}");
    }
    // Every dimension reports its text; the viewports are at their scales.
    let dims: Vec<&str> = r
        .items
        .iter()
        .filter(|i| i.kind == "dimension")
        .filter_map(|i| i.text.as_deref())
        .collect();
    assert_eq!(dims, ["36\"", "72\"", "17 1/4\""]);
    // Its dimensions all fit, so it draws as it did before short ones changed (#197).
    assert_eq!(r.hash, "3ba75916b51d1ea1");
    let f: Vec<f64> = r.viewports.iter().map(|v| v.factor).collect();
    assert!(
        (f[0] - 1.0 / 12.0).abs() < 1e-15 && (f[2] - 0.25).abs() < 1e-15,
        "{f:?}"
    );
    // The front elevation: a 6.8 in frame (72 in tall is 6 in on paper) and its caption.
    let front = &r.items[0];
    assert!(
        front.bounds[3] > 6.8 * IN && front.bounds[3] < 7.2 * IN,
        "{:?}",
        front.bounds
    );
    // Nothing overlaps: the items' boxes are apart (the label's leader reaches into the
    // elevation, which is what it is for).
    let boxes: Vec<_> = r
        .items
        .iter()
        .filter(|i| i.kind == "viewport" || i.kind == "table")
        .map(|i| i.bounds)
        .collect();
    for (i, a) in boxes.iter().enumerate() {
        for b in &boxes[i + 1..] {
            let apart = a[0] + a[2] <= b[0]
                || b[0] + b[2] <= a[0]
                || a[1] + a[3] <= b[1]
                || b[1] + b[3] <= a[1];
            assert!(apart, "{a:?} overlaps {b:?}");
        }
    }
    // The section is filled where it is cut.
    assert!(r.prims.iter().any(|p| matches!(p, Prim::Fill { color, .. } if *color == sawhorse_export::section::DEFAULT_FILL)));
    // Deterministic.
    assert_eq!(
        render(
            &m,
            id,
            &RenderOptions {
                number: 1,
                count: 1
            }
        )
        .unwrap(),
        r
    );
}

#[test]
fn the_sheet_golden_as_dxf() {
    use sawhorse_export::dxf::pairs;
    use sawhorse_export::sheet::{RenderOptions, fit_text, render, text_width};
    use sawhorse_export::sheet_dxf::dxf;
    use sawhorse_kernel::sheets::PaperUnits;
    let m = golden("sheet");
    let (id, _) = m.sheets()[0];
    let r = render(
        &m,
        id,
        &RenderOptions {
            number: 1,
            count: 1,
        },
    )
    .unwrap();
    let text = dxf(&r, PaperUnits::Inches);
    assert!(text.ends_with("  0\nEOF\n"));
    let p = pairs(&text);
    let header: Vec<_> = p
        .windows(2)
        .filter(|w| w[0].0 == 9)
        .map(|w| (w[0].1.clone(), w[1].1.clone()))
        .collect();
    assert!(
        header.contains(&("$INSUNITS".into(), "1".into())),
        "{header:?}"
    );
    // Every entity is a LINE, an LWPOLYLINE or a TEXT: no DIMENSION entities.
    let kinds: std::collections::BTreeSet<&str> = p
        .iter()
        .skip_while(|(c, v)| !(*c == 2 && v == "ENTITIES"))
        .filter(|(c, _)| *c == 0)
        .map(|(_, v)| v.as_str())
        .collect();
    assert_eq!(
        kinds,
        ["ENDSEC", "EOF", "LINE", "LWPOLYLINE", "TEXT"]
            .into_iter()
            .collect()
    );
    // The dimension strings are text on the DIMENSIONS layer.
    let texts: Vec<&str> = p
        .iter()
        .filter(|(c, _)| *c == 1)
        .map(|(_, v)| v.as_str())
        .collect();
    for want in [
        "36\"",
        "72\"",
        "17 1/4\"",
        "CUT LIST",
        "FRONT ELEVATION 1:12",
        "Bookshelf",
    ] {
        assert!(texts.contains(&want), "missing {want:?}");
    }
    // Everything on the paper: x in 0..11, y in 0..8.5 (inches).
    for (c, v) in &p {
        let v: f64 = match v.parse() {
            Ok(v) => v,
            Err(_) => continue,
        };
        if *c == 10 || *c == 11 {
            assert!((-1e-6..=11.0 + 1e-6).contains(&v), "x {v}");
        }
        if *c == 20 || *c == 21 {
            assert!((-1e-6..=8.5 + 1e-6).contains(&v), "y {v}");
        }
    }
    // The overall width dimension's text sits under the elevation (y up: low on the page).
    let at = p.iter().position(|(c, v)| *c == 1 && v == "36\"").unwrap();
    let y = p[..at]
        .iter()
        .rev()
        .find(|(c, _)| *c == 20)
        .unwrap()
        .1
        .parse::<f64>()
        .unwrap();
    assert!(y < 1.5, "{y}");
    // The section's cut is outlined on its own layer; layers are declared.
    assert!(p.windows(2).any(|w| w[0] == (8, "SECTION".into())));
    // In millimetres: the same picture, 25.4 times larger.
    let mm = pairs(&dxf(&r, PaperUnits::Millimetres));
    let max_x = mm
        .iter()
        .filter(|(c, _)| *c == 10)
        .filter_map(|(_, v)| v.parse::<f64>().ok())
        .fold(0.0, f64::max);
    assert!(max_x > 250.0 && max_x <= 279.4 + 1e-6, "{max_x}");
    // Deterministic.
    assert_eq!(dxf(&r, PaperUnits::Inches), text);
    // Fitting text as the PDF does.
    assert_eq!(fit_text("Back panel", 1.0, 100.0, false), "Back panel");
    let short = fit_text("Back panel 1/4 ply in a rabbet", 1.0, 5.0, false);
    assert!(
        short.ends_with("...") && text_width(&short, 1.0, false) <= 5.0,
        "{short}"
    );
}

/// Random sheets on the section golden (both planes, scenes with and without them): every
/// item the kernel accepts lays out with finite primitives, deterministically, and goes
/// out as DXF. A small seeded generator, no dependencies.
#[test]
fn random_sheets_lay_out() {
    use sawhorse_export::sheet::{Prim, RenderOptions, render};
    use sawhorse_export::sheet_dxf::dxf;
    use sawhorse_kernel::paper::{CameraSpec, DimKind, Scale, StdView};
    use sawhorse_kernel::sheets::{ItemKind, LeaderEnd, PaperUnits, SheetSetup, ViewportSource};
    let base = golden("section");
    let mut seed = 0x9e37_79b9_7f4a_7c15u64;
    let mut next = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    let mut laid = 0;
    for round in 0..40 {
        let mut m = base.clone();
        m.apply(&Op::AddSheet {
            setup: Box::new(SheetSetup::named(&format!("S{round}"))),
        })
        .unwrap();
        let sheet = m.sheets()[0].0;
        let scenes: Vec<String> = m.scenes().iter().map(|s| s.name.clone()).collect();
        for _ in 0..12 {
            let r = next();
            let f = |k: u64| (k % 1000) as f64 / 1000.0;
            let at = [0.01 + 0.25 * f(r >> 8), 0.01 + 0.19 * f(r >> 20)];
            let rect = [
                at[0],
                at[1],
                0.02 + 0.1 * f(r >> 32),
                0.02 + 0.08 * f(r >> 44),
            ];
            let viewports: Vec<u64> = m
                .sheet(sheet)
                .unwrap()
                .items
                .iter()
                .filter(|i| matches!(i.kind, ItemKind::Viewport { .. }))
                .map(|i| i.id)
                .collect();
            let kind = match r % 6 {
                0 | 1 => {
                    let views = [
                        StdView::Front,
                        StdView::Top,
                        StdView::Left,
                        StdView::Right,
                        StdView::Back,
                        StdView::Iso,
                    ];
                    let source = match (r >> 4) % 3 {
                        0 if !scenes.is_empty() => ViewportSource::Scene {
                            name: scenes[(r >> 5) as usize % scenes.len()].clone(),
                        },
                        1 => ViewportSource::Camera {
                            camera: CameraSpec {
                                eye: [2.0, -3.0, 1.5],
                                target: [0.4, 0.1, 0.8],
                                up: [0.0, 0.0, 1.0],
                                parallel: r & 64 == 0,
                                fov: 35.0,
                            },
                        },
                        _ => ViewportSource::Standard {
                            view: views[(r >> 6) as usize % 6],
                        },
                    };
                    let scale = if r & 128 == 0 {
                        Scale::Nts
                    } else {
                        Scale::Ratio {
                            paper: 1.0,
                            model: [4.0, 8.0, 12.0, 24.0][(r >> 9) as usize % 4],
                        }
                    };
                    ItemKind::Viewport {
                        rect,
                        source,
                        scale,
                        centre: (r & 256 != 0).then_some([0.3, 0.5]),
                        hidden_lines: r & 512 != 0,
                        caption: Some("VIEW".into()),
                        border: r & 1024 != 0,
                        ortho_scale: None,
                    }
                }
                2 if !viewports.is_empty() => {
                    let dims = [
                        DimKind::Horizontal,
                        DimKind::Vertical,
                        DimKind::Aligned,
                        DimKind::Angular,
                        DimKind::Radius,
                        DimKind::Diameter,
                    ];
                    let dim = dims[(r >> 3) as usize % 6];
                    let p = |k: u64| {
                        [
                            0.9144 * f(r >> k),
                            0.28 * f(r >> (k + 7)),
                            1.83 * f(r >> (k + 14)),
                        ]
                    };
                    ItemKind::Dimension {
                        viewport: viewports[(r >> 2) as usize % viewports.len()],
                        dim,
                        points: [p(5), p(17), p(29)][..dim.points()].to_vec(),
                        anchors: Vec::new(),
                        offset: 0.02 * (f(r >> 40) - 0.5),
                        style: Default::default(),
                        text: None,
                    }
                }
                3 => ItemKind::Label {
                    at,
                    text: "Back \u{d8} 1/4\" at 45\u{b0}\nsecond line".into(),
                    size: 0.003,
                    leader: viewports.first().map(|v| LeaderEnd::Model {
                        viewport: *v,
                        point: [0.45, 0.1, 0.9],
                        anchor: None,
                    }),
                },
                4 => ItemKind::Table {
                    rect,
                    columns: sawhorse_kernel::paper::CutColumn::default_set(),
                    decimal: r & 8 != 0,
                    visible_only: r & 16 != 0,
                    title: Some("CUT LIST".into()),
                },
                _ => ItemKind::Line {
                    a: at,
                    b: [rect[0] + rect[2], rect[1] + rect[3]],
                    width: 0.0005,
                    dashed: r & 4 != 0,
                },
            };
            let _ = m.apply(&Op::AddSheetItem {
                sheet,
                item: Box::new(kind),
            });
        }
        let r = render(
            &m,
            sheet,
            &RenderOptions {
                number: 1,
                count: 1,
            },
        )
        .unwrap();
        let finite = |v: &[f64]| v.iter().all(|x| x.is_finite());
        for p in &r.prims {
            let ok = match p {
                Prim::Line { a, b, width, .. } => finite(a) && finite(b) && width.is_finite(),
                Prim::Fill { rings, .. } => rings.iter().flatten().all(|q| finite(q)),
                Prim::Rect { rect, .. } | Prim::Image { rect, .. } => finite(rect),
                Prim::Text { at, size, .. } => finite(at) && size.is_finite(),
            };
            assert!(ok, "round {round}: {p:?}");
        }
        for it in &r.items {
            assert!(
                finite(&it.bounds) && it.prims[0] <= it.prims[1] && it.prims[1] <= r.prims.len(),
                "{it:?}"
            );
        }
        assert_eq!(
            render(
                &m,
                sheet,
                &RenderOptions {
                    number: 1,
                    count: 1
                }
            )
            .unwrap(),
            r
        );
        assert!(dxf(&r, PaperUnits::Millimetres).ends_with("EOF\n"));
        laid += r.items.len();
    }
    assert!(laid > 200, "{laid}");
}

/// Lane 12c: a dimension in an isometric or perspective viewport reads the model's own
/// length (or "NTS" for a horizontal or vertical one), never the foreshortened length the
/// view shows; the same points in a Front viewport read what Front shows.
#[test]
fn dimensions_in_views_not_to_scale_read_the_model() {
    use sawhorse_export::sheet::{RenderOptions, render};
    use sawhorse_kernel::paper::{CameraSpec, StdView as View};
    use sawhorse_kernel::sheets::{DimStyle, ItemKind, SheetSetup, ViewportSource};
    let mut d = {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../kernel/tests/golden/cutlist.json");
        let g: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let ops: Vec<Op> = serde_json::from_value(g["ops"].clone()).unwrap();
        Document::replay(&ops).unwrap()
    };
    let sheet = match d
        .apply(&Op::AddSheet {
            setup: Box::new(SheetSetup::named("Dims")),
        })
        .unwrap()
    {
        sawhorse_kernel::model::OpOutcome::SheetAdded { sheet } => sheet,
        o => panic!("{o:?}"),
    };
    let add = |d: &mut Document, kind: ItemKind| match d
        .apply(&Op::AddSheetItem {
            sheet,
            item: Box::new(kind),
        })
        .unwrap()
    {
        sawhorse_kernel::model::OpOutcome::SheetItemAdded { item, .. } => item,
        o => panic!("{o:?}"),
    };
    let vp = |source: ViewportSource, scale: Scale, x: f64| ItemKind::Viewport {
        rect: [x * IN, 0.5 * IN, 3.0 * IN, 3.0 * IN],
        source,
        scale,
        centre: None,
        hidden_lines: false,
        caption: None,
        border: false,
        ortho_scale: None,
    };
    let front = add(
        &mut d,
        vp(
            ViewportSource::Standard { view: View::Front },
            Scale::Ratio {
                paper: 1.0,
                model: 24.0,
            },
            0.5,
        ),
    );
    let iso = add(
        &mut d,
        vp(
            ViewportSource::Standard { view: View::Iso },
            Scale::Nts,
            3.75,
        ),
    );
    let persp = add(
        &mut d,
        vp(
            ViewportSource::Camera {
                camera: CameraSpec {
                    eye: [3.0, -3.0, 2.0],
                    target: [0.4, 0.0, 0.8],
                    up: [0.0, 0.0, 1.0],
                    parallel: false,
                    fov: 35.0,
                },
            },
            Scale::Nts,
            7.0,
        ),
    );
    // A 30 in edge along red, and a point 12 in back: a 30 in by 12 in diagonal.
    let (a, b) = ([0.0, 0.0, 0.0], [30.0 * IN, 0.0, 0.0]);
    let c = [30.0 * IN, 12.0 * IN, 0.0];
    let dim = |viewport: u64, kind: DimKind, points: Vec<[f64; 3]>| ItemKind::Dimension {
        viewport,
        dim: kind,
        points,
        anchors: Vec::new(),
        offset: 0.2 * IN,
        style: DimStyle::Arrows,
        text: None,
    };
    let mut want = Vec::new();
    for (v, square) in [(front, true), (iso, false), (persp, false)] {
        let al = add(&mut d, dim(v, DimKind::Aligned, vec![a, b]));
        let diag = add(&mut d, dim(v, DimKind::Aligned, vec![a, c]));
        let h = add(&mut d, dim(v, DimKind::Horizontal, vec![a, b]));
        let ang = add(&mut d, dim(v, DimKind::Angular, vec![b, a, c]));
        want.push((al, "30\"".to_string()));
        want.push((
            h,
            if square {
                "30\"".to_string()
            } else {
                "NTS".to_string()
            },
        ));
        // Front sees the diagonal edge-on (its depth does not show): 30 in and 0 degrees.
        // The model has 32 5/16 in and 90 degrees; the other two views read exactly that.
        let len = (30.0f64.hypot(12.0)) * IN;
        if square {
            want.push((diag, "30\"".to_string()));
        } else {
            want.push((diag, format_length(len, LengthFormat::Fraction { den: 16 })));
            want.push((ang, "90°".to_string()));
        }
    }
    let (id, _) = d.model().sheets()[0];
    let r = render(
        d.model(),
        id,
        &RenderOptions {
            number: 1,
            count: 1,
        },
    )
    .unwrap();
    for (item, text) in want {
        let got = r
            .items
            .iter()
            .find(|i| i.id == item)
            .and_then(|i| i.text.clone());
        assert_eq!(got.as_deref(), Some(text.as_str()), "item {item}");
    }
}

/// #197: every kind of dimension with every kind of end, its points either way round, long
/// enough for its arrows and its number: the sheet has the hash it had before short ones changed.
#[test]
fn dimensions_that_fit_draw_as_before() {
    use sawhorse_export::sheet::{RenderOptions, render};
    use sawhorse_kernel::sheets::{DimStyle, ItemKind, SheetSetup, ViewportSource};
    let mut m = board([0.0, 0.0], [0.6, 0.4, 0.3]);
    m.apply(&Op::AddSheet {
        setup: Box::new(SheetSetup::named("Dims")),
    })
    .unwrap();
    let (sheet, _) = m.sheets()[0];
    let mut add = |item: ItemKind| {
        m.apply(&Op::AddSheetItem {
            sheet,
            item: Box::new(item),
        })
        .unwrap();
    };
    add(ItemKind::Viewport {
        rect: [2.0 * IN, 2.0 * IN, 5.0 * IN, 4.0 * IN],
        source: ViewportSource::Standard { view: StdView::Top },
        scale: Scale::Ratio {
            paper: 1.0,
            model: 8.0,
        },
        centre: None,
        hidden_lines: false,
        caption: None,
        border: false,
        ortho_scale: None,
    });
    for dim in [
        DimKind::Horizontal,
        DimKind::Vertical,
        DimKind::Aligned,
        DimKind::Angular,
        DimKind::Radius,
        DimKind::Diameter,
    ] {
        for style in [DimStyle::Arrows, DimStyle::Ticks, DimStyle::Dots] {
            for turned in [false, true] {
                let mut points = vec![[0.1, 0.05, 0.3], [0.5, 0.35, 0.3], [0.2, 0.3, 0.3]];
                points.truncate(dim.points());
                if turned {
                    points.reverse();
                }
                add(ItemKind::Dimension {
                    viewport: 1,
                    dim,
                    points,
                    anchors: Vec::new(),
                    offset: if turned { -0.01 } else { 0.012 },
                    style,
                    text: None,
                });
            }
        }
    }
    let r = render(
        &m,
        sheet,
        &RenderOptions {
            number: 1,
            count: 1,
        },
    )
    .unwrap();
    assert_eq!(r.items.len(), 37);
    assert_eq!(r.hash, "d48d7043fc45f646");
}

/// #197: the numbers of short dimensions keep off the other dimensions' numbers on the sheet,
/// those of another view included, whichever was placed first.
#[test]
fn a_short_dimensions_number_goes_past_its_free_end() {
    use sawhorse_export::sheet::{Prim, RenderOptions, render};
    use sawhorse_kernel::sheets::{DimStyle, ItemKind, SheetSetup, ViewportSource};
    let mut m = board([0.0, 0.0], [0.6, 0.4, 0.3]);
    m.apply(&Op::AddSheet {
        setup: Box::new(SheetSetup::named("Dims")),
    })
    .unwrap();
    let (sheet, _) = m.sheets()[0];
    let add = |m: &mut Model, item: ItemKind| {
        m.apply(&Op::AddSheetItem {
            sheet,
            item: Box::new(item),
        })
        .unwrap();
    };
    // Two views of the top, one over the other: the same place on the paper.
    for _ in 0..2 {
        add(
            &mut m,
            ItemKind::Viewport {
                rect: [2.0 * IN, 2.0 * IN, 5.0 * IN, 4.0 * IN],
                source: ViewportSource::Standard { view: StdView::Top },
                scale: Scale::Ratio {
                    paper: 1.0,
                    model: 8.0,
                },
                centre: Some([0.3, 0.2]),
                hidden_lines: false,
                caption: None,
                border: false,
                ortho_scale: None,
            },
        );
    }
    let dim = |viewport: u64, from: f64, to: f64, words: &str| ItemKind::Dimension {
        viewport,
        dim: DimKind::Horizontal,
        points: vec![[from, 0.0, 0.3], [to, 0.0, 0.3]],
        anchors: Vec::new(),
        offset: -0.01,
        style: DimStyle::Arrows,
        text: Some(words.into()),
    };
    // The middle of each number, across the page.
    let middles = |m: &Model| -> Vec<f64> {
        let opts = RenderOptions {
            number: 1,
            count: 1,
        };
        let r = render(m, sheet, &opts).unwrap();
        r.items[2..]
            .iter()
            .map(|i| {
                let (at, x) = r.prims[i.prims[0]..i.prims[1]]
                    .iter()
                    .find_map(|p| match p {
                        Prim::Text { at, .. } => Some((*at, at[0])),
                        _ => None,
                    })
                    .unwrap();
                // Its bounds go with it: that is where it is picked.
                assert!(i.bounds[0] < x && x < i.bounds[0] + i.bounds[2], "{at:?}");
                x
            })
            .collect()
    };
    add(&mut m, dim(1, 0.2, 0.22, "20 mm"));
    let alone = middles(&m)[0];
    add(&mut m, dim(2, 0.22, 0.38, "160 mm"));
    let beside = middles(&m);
    // 2.5 mm long and 1.6 mm past either end: from one side to the other is that and its width.
    let wide = sawhorse_export::sheet::text_width("20 mm", 0.0024, false);
    assert!((alone - beside[0] - (0.0025 + 0.0032 + wide)).abs() < 1e-9);
    // A second side on the bay's far end has nothing past it, and the first keeps its place.
    add(&mut m, dim(1, 0.38, 0.4, "20 mm"));
    let both = middles(&m);
    assert_eq!(both[..2], beside[..]);
    assert!((both[2] - alone - 0.18 / 8.0).abs() < 1e-9);
}

/// #197 in every format a sheet writes lengths in: a 3/4 in side beside a 3 in bay at 1:8, whose
/// number is where the side's would go.
#[test]
fn a_short_dimension_beside_a_long_one_in_every_format() {
    use sawhorse_export::sheet::{Prim, RenderOptions, render};
    use sawhorse_kernel::paper::LengthFormat;
    use sawhorse_kernel::sheets::{DimStyle, ItemKind, SheetSetup, ViewportSource};
    for (format, said) in [
        (LengthFormat::Fraction { den: 16 }, "3/4\""),
        (LengthFormat::Decimal { places: 2 }, "0.75\""),
        (LengthFormat::FeetInches { den: 16 }, "3/4\""),
        (LengthFormat::Millimetres { places: 0 }, "19 mm"),
    ] {
        let mut m = board([0.0, 0.0], [3.75 * IN, 0.4, 0.3]);
        let mut setup = SheetSetup::named("Dims");
        setup.format = format;
        m.apply(&Op::AddSheet {
            setup: Box::new(setup),
        })
        .unwrap();
        let (sheet, _) = m.sheets()[0];
        let mut add = |item: ItemKind| {
            m.apply(&Op::AddSheetItem {
                sheet,
                item: Box::new(item),
            })
            .unwrap();
        };
        add(ItemKind::Viewport {
            rect: [2.0 * IN, 2.0 * IN, 5.0 * IN, 4.0 * IN],
            source: ViewportSource::Standard { view: StdView::Top },
            scale: Scale::Ratio {
                paper: 1.0,
                model: 8.0,
            },
            centre: None,
            hidden_lines: false,
            caption: None,
            border: false,
            ortho_scale: None,
        });
        for (from, to) in [(0.0, 0.75), (0.75, 3.75)] {
            add(ItemKind::Dimension {
                viewport: 1,
                dim: DimKind::Horizontal,
                points: vec![[from * IN, 0.0, 0.3], [to * IN, 0.0, 0.3]],
                anchors: Vec::new(),
                offset: -0.01,
                style: DimStyle::Arrows,
                text: None,
            });
        }
        let opts = RenderOptions {
            number: 1,
            count: 1,
        };
        let r = render(&m, sheet, &opts).unwrap();
        assert_eq!(r.items[1].text.as_deref(), Some(said));
        let of = |n: usize| &r.prims[r.items[n].prims[0]..r.items[n].prims[1]];
        // The ends of the 3/4 in side: the tips of its arrows, outside and pointing in.
        let mut tips: Vec<[f64; 2]> = of(1)
            .iter()
            .filter_map(|p| match p {
                Prim::Fill { rings, .. } => Some([rings[0][0][0], rings[0][1][0]]),
                _ => None,
            })
            .collect();
        tips.sort_by(|a, b| a[0].total_cmp(&b[0]));
        assert!(tips[0][1] < tips[0][0] && tips[1][1] > tips[1][0], "{said}");
        let x = |n: usize| {
            of(n)
                .iter()
                .find_map(|p| match p {
                    Prim::Text { at, .. } => Some(at[0]),
                    _ => None,
                })
                .unwrap()
        };
        assert!(x(1) < tips[0][0] - 1.6e-3, "{said}: {} {tips:?}", x(1));
        assert!((x(2) - tips[1][0] - 1.5 * IN / 8.0).abs() < 1e-9, "{said}");
    }
}

/// #197 through the whole sheet: a radius's number in the way, and the sheet's own edges, wide
/// and tall, on paper that is not square.
#[test]
fn a_short_dimension_keeps_off_a_radius_and_on_the_sheet() {
    use sawhorse_export::sheet::{Prim, RenderOptions, render};
    use sawhorse_kernel::sheets::{DimStyle, ItemKind, SheetSetup, ViewportSource};
    // A view 1:1 over the whole of a letter sheet, 11 x 8 1/2 in, its middle at the model's.
    let sheet_of = |dims: &[(DimKind, Vec<[f64; 3]>, f64)]| {
        let mut m = board([0.0, 0.0], [0.01, 0.01, 0.01]);
        m.apply(&Op::AddSheet {
            setup: Box::new(SheetSetup::named("Dims")),
        })
        .unwrap();
        let (sheet, _) = m.sheets()[0];
        let mut add = |item: ItemKind| {
            m.apply(&Op::AddSheetItem {
                sheet,
                item: Box::new(item),
            })
            .unwrap();
        };
        add(ItemKind::Viewport {
            rect: [0.0, 0.0, 11.0 * IN, 8.5 * IN],
            source: ViewportSource::Standard { view: StdView::Top },
            scale: Scale::Ratio {
                paper: 1.0,
                model: 1.0,
            },
            centre: Some([0.0, 0.0]),
            hidden_lines: false,
            caption: None,
            border: false,
            ortho_scale: None,
        });
        for (dim, points, offset) in dims {
            add(ItemKind::Dimension {
                viewport: 1,
                dim: *dim,
                points: points.clone(),
                anchors: Vec::new(),
                offset: *offset,
                style: DimStyle::Arrows,
                text: Some("20 mm".into()),
            });
        }
        let opts = RenderOptions {
            number: 1,
            count: 1,
        };
        let r = render(&m, sheet, &opts).unwrap();
        // Each number's middle, from the middle of the sheet, y up.
        r.items[1..]
            .iter()
            .map(|i| {
                r.prims[i.prims[0]..i.prims[1]]
                    .iter()
                    .find_map(|p| match p {
                        Prim::Text { at, .. } => Some([at[0] - 5.5 * IN, 4.25 * IN - at[1]]),
                        _ => None,
                    })
                    .unwrap()
            })
            .collect::<Vec<_>>()
    };
    let across = |x: f64| {
        (
            DimKind::Horizontal,
            vec![[x, 0.0, 0.0], [x + 0.0025, 0.0, 0.0]],
            0.0,
        )
    };
    let up = |y: f64| {
        (
            DimKind::Vertical,
            vec![[0.0, y, 0.0], [0.0, y + 0.0025, 0.0]],
            0.0,
        )
    };
    // Past the right, or the top.
    assert!(sheet_of(&[across(0.0)])[0][0] > 0.0025);
    assert!(sheet_of(&[up(0.0)])[0][1] > 0.0025);
    // Room to the right edge at 5 in across, and none at 5.4; to the top at 3.7 up, not at 4.15.
    assert!(sheet_of(&[across(5.0 * IN)])[0][0] > 5.0 * IN + 0.0025);
    assert!(sheet_of(&[across(5.4 * IN)])[0][0] < 5.4 * IN);
    assert!(sheet_of(&[up(3.7 * IN)])[0][1] > 3.7 * IN + 0.0025);
    assert!(sheet_of(&[up(4.15 * IN)])[0][1] < 4.15 * IN);
    // A radius out to the right along the side's own line, its number where the side's would go.
    let radius = (
        DimKind::Radius,
        vec![[0.004, 0.0, 0.0], [-0.016, 0.0, 0.0], [-0.006, 0.01, 0.0]],
        0.009,
    );
    for first in [true, false] {
        let mut dims = vec![across(0.0), radius.clone()];
        if !first {
            dims.reverse();
        }
        let at = sheet_of(&dims);
        let (side, radius) = if first {
            (at[0], at[1])
        } else {
            (at[1], at[0])
        };
        assert!(radius[0] > 0.004 && side[0] < 0.0, "{at:?}");
    }
}

// #193: a face seen almost edge-on hid its own edges.

/// The views square to the model.
const SQUARE: [StdView; 6] = [
    StdView::Front,
    StdView::Back,
    StdView::Left,
    StdView::Right,
    StdView::Top,
    StdView::Bottom,
];

/// A board `size` (x, y, z) with its lower corner at `at` on the ground.
fn board(at: [f64; 2], size: [f64; 3]) -> Model {
    let mut m = Model::with_ground_sketch();
    add_board(&mut m, at, size);
    m
}

fn add_board(m: &mut Model, at: [f64; 2], size: [f64; 3]) {
    use sawhorse_kernel::model::OpOutcome;
    let OpOutcome::SketchEdited { regions } = m
        .apply(&Op::AddRectangle {
            sketch: 1,
            x: at[0],
            y: at[1],
            w: size[0],
            h: size[1],
        })
        .unwrap()
    else {
        panic!("a rectangle makes a region")
    };
    m.apply(&Op::Extrude {
        sketch: 1,
        region: regions[0],
        distance: size[2],
    })
    .unwrap();
}

fn turn(m: &mut Model, about: DVec3, axis: DVec3, angle: f64) {
    let objects = m.objects().iter().map(|(id, _)| *id).collect();
    m.apply(&Op::Transform {
        objects,
        xform: sawhorse_kernel::transform::Xform::rotation(about, axis, angle),
        nodes: Vec::new(),
    })
    .unwrap();
}

/// `view` leaned by `by` radians along its right and up directions.
fn leaned(view: StdView, by: [f64; 2]) -> ViewSource {
    let (f, up) = view.axes();
    let dir = (f + f.cross(up) * by[0] + up * by[1]).normalize();
    let target = DVec3::new(0.3, 0.2, 0.4);
    ViewSource::Camera {
        camera: CameraSpec {
            eye: (target - dir * 6.0).to_array(),
            target: target.to_array(),
            up: up.to_array(),
            parallel: true,
            fov: 35.0,
        },
    }
}

fn seen(m: &Model, source: &ViewSource) -> Drawing {
    draw(m, source, &DrawOptions::default()).unwrap()
}

/// Points along the visible lines, in from their ends: on the drawing and in the model.
fn dots(d: &Drawing) -> Vec<(DVec2, DVec3)> {
    let mut out = Vec::new();
    for l in &d.lines {
        let (a, b) = (DVec2::from_array(l.a), DVec2::from_array(l.b));
        if a.distance(b) < 2e-3 {
            continue;
        }
        for k in 0..12 {
            let s = (f64::from(k) + 0.5) / 12.0;
            out.push((
                a.lerp(b, s),
                DVec3::from_array(l.a3).lerp(DVec3::from_array(l.b3), s),
            ));
        }
    }
    out
}

/// How many of `dots` are further than 0.1 mm from every visible line of `d`.
fn undrawn(dots: &[(DVec2, DVec3)], d: &Drawing) -> usize {
    let lines: Vec<(DVec2, DVec2)> = d
        .lines
        .iter()
        .map(|l| (DVec2::from_array(l.a), DVec2::from_array(l.b)))
        .collect();
    let near = |p: DVec2, (a, b): (DVec2, DVec2)| {
        let e = b - a;
        let s = ((p - a).dot(e) / e.length_squared()).clamp(0.0, 1.0);
        (a + e * s).distance(p) <= 1e-4
    };
    dots.iter()
        .filter(|(p, _)| !lines.iter().any(|&l| near(*p, l)))
        .count()
}

/// How many of `dots` a face plainly covers: more than 1 um inside its outline and more than
/// 1 um behind it, worked out from the solids' triangles and not by the drawing's own code.
fn covered(m: &Model, d: &Drawing, dots: &[(DVec2, DVec3)]) -> usize {
    let mut tris = Vec::new();
    for (id, o) in m.objects() {
        if m.is_visible(id) {
            let (p, ts, _) = sawhorse_export::solid_triangles(o).unwrap();
            tris.extend(
                ts.iter()
                    .map(|t| t.map(|i| d.frame.project(p[i as usize]).unwrap())),
            );
        }
    }
    let covers = |t: &[DVec3; 3], p: DVec2, z: f64| {
        let off = [(0, 1), (1, 2), (2, 0)].map(|(i, j)| {
            let e = (t[j] - t[i]).truncate();
            e.perp_dot(p - t[i].truncate()) / e.length()
        });
        let n = (t[1] - t[0]).cross(t[2] - t[0]);
        let depth = t[0].z - (n.x * (p.x - t[0].x) + n.y * (p.y - t[0].y)) / n.z;
        (off.iter().all(|x| *x > 1e-6) || off.iter().all(|x| *x < -1e-6)) && z > depth + 1e-6
    };
    dots.iter()
        .filter(|(p, q)| {
            let z = d.frame.project(*q).unwrap().z;
            tris.iter().any(|t| covers(t, *p, z))
        })
        .count()
}

#[test]
fn issue_193_a_board_turned_and_turned_back_draws_its_four_lines() {
    let there = 30f64.to_radians();
    for (at, size) in [
        // The issue's: 14 x 4 x 1 in at the origin, and 16 x 350 x 120 mm away from it.
        ([0.0, 0.0], [14.0 * IN, 4.0 * IN, IN]),
        ([0.4, 0.7], [0.016, 0.35, 0.12]),
    ] {
        let still = board(at, size);
        let mut m = still.clone();
        turn(&mut m, DVec3::ZERO, DVec3::Z, there);
        turn(&mut m, DVec3::ZERO, DVec3::Z, -there);
        for v in SQUARE {
            let (d, want) = (seen(&m, &std(v)), seen(&still, &std(v)));
            assert_eq!(want.lines.len(), 4, "{v:?}");
            assert_eq!(d.lines.len(), 4, "{size:?} {v:?}: {:?}", d.lines);
            for (l, w) in d.lines.iter().zip(&want.lines) {
                assert_eq!(l.kind, w.kind, "{v:?}");
                for (p, q) in [(l.a, w.a), (l.b, w.b)] {
                    let off = DVec2::from_array(p).distance(DVec2::from_array(q));
                    assert!(off < 1e-9, "{v:?}: {l:?} {w:?}");
                }
            }
        }
    }
}

#[test]
fn issue_193_a_board_off_square_by_any_small_angle_keeps_its_outline() {
    // From rounding (1e-17 rad) to an angle that draws: at 1e-7 and 1e-8 rad the ends are
    // wider than the drawing's tolerance, and still hid their own edges.
    for e in 4..=17 {
        for k in 0..12 {
            let j = f64::from(k);
            let at = [0.43 * j - 2.0, 0.27 * j - 1.0];
            let size = [0.35 + 0.043 * j, 0.1 + 0.023 * j, 0.018 + 0.01 * j];
            let still = board(at, size);
            let mut m = still.clone();
            turn(
                &mut m,
                DVec3::new(at[0], at[1], 0.0),
                DVec3::new(0.3, 0.5, 1.0).normalize(),
                10f64.powi(-e),
            );
            for v in SQUARE {
                let lost = undrawn(&dots(&seen(&still, &std(v))), &seen(&m, &std(v)));
                assert_eq!(lost, 0, "1e-{e} rad, board {k}, {v:?}");
            }
        }
    }
}

#[test]
fn issue_193_an_eye_almost_in_the_plane_of_a_face_keeps_the_face_s_edges() {
    // Perspective: the eye beside the plane of the board's right end (x = 1), by nothing to
    // 10 um, looking aslant so that its distances are not round. The front is always whole.
    let m = board([0.0, 0.0], [1.0, 0.6, 0.3]);
    for off in [
        0.0, 1e-16, 1e-15, 1e-13, 1e-11, 1e-10, 1e-9, 1e-8, 1e-7, 1e-6, 1e-5,
    ] {
        for side in [1.0, -1.0] {
            let x = 1.0 + side * off;
            let d = seen(
                &m,
                &ViewSource::Camera {
                    camera: CameraSpec {
                        eye: [x, -3.0, 0.11],
                        target: [x - 0.7, 0.0, 0.17],
                        up: [0.0, 0.0, 1.0],
                        parallel: false,
                        fov: 35.0,
                    },
                },
            );
            let front = [[0.0, 0.0], [1.0, 0.0], [1.0, 0.3], [0.0, 0.3]]
                .map(|[x, z]| d.frame.project(DVec3::new(x, 0.0, z)).unwrap().truncate());
            let want: Vec<(DVec2, DVec3)> = (0..4)
                .flat_map(|i| (1..10).map(move |k| (i, f64::from(k) / 10.0)))
                .map(|(i, s)| (front[i].lerp(front[(i + 1) % 4], s), DVec3::ZERO))
                .collect();
            assert_eq!(undrawn(&want, &d), 0, "{off:e} {side}: {:?}", d.lines);
        }
    }
}

#[test]
fn issue_193_a_rounded_corner_under_a_rounded_edge_is_whole_from_below() {
    // The issue's second case, never turned: a cabinet top with a 25 mm corner in plan and its
    // front rounded over. The cut of the round-over left the wall's upper corners a few
    // roundings beside the lower ones: here the corner alone, with those of the issue's file.
    let low = [
        [-0.006000000000000005, 0.025],
        [-0.005786121534345212, 0.021736845194498707],
        [-0.005148145657226655, 0.018529523872436983],
        [-0.004096988312782157, 0.015432914190872754],
        [-0.0026506350946109425, 0.012499999999999997],
        [-0.0008338335072808345, 0.009780964274781983],
        [0.0013223304703363636, 0.007322330470336311],
        [0.0037809642747820282, 0.005166166492719121],
    ];
    let high = [
        [-0.005999999999999999, 0.025],
        [-0.005786121534345213, 0.021736845194498713],
        [-0.0051481456572266574, 0.018529523872436997],
        [-0.004096988312782159, 0.01543291419087276],
        [-0.0026506350946109473, 0.012500000000000006],
        [-0.0008338335072808499, 0.009780964274782006],
        [0.0013223304703363409, 0.007322330470336337],
        [0.0037809642747820013, 0.005166166492719145],
    ];
    let inner = [0.0037809642747820282, 0.025];
    let mut positions: Vec<[f64; 3]> = Vec::new();
    for (ring, z) in [(&low, 0.925), (&high, 0.9375)] {
        positions.extend(ring.iter().chain([&inner]).map(|p| [p[0], p[1], z]));
    }
    let n = low.len() as u32 + 1;
    let mut faces: Vec<Vec<Vec<u32>>> =
        vec![vec![(0..n).rev().collect()], vec![(n..2 * n).collect()]];
    faces.extend((0..n).map(|k| {
        let l = (k + 1) % n;
        vec![vec![k, l, l + n, k + n]]
    }));
    let mut m = Model::with_ground_sketch();
    let item = serde_json::json!({ "name": "Corner", "positions": positions, "faces": faces });
    m.apply(
        &serde_json::from_value(serde_json::json!({ "op": "import", "items": [item] })).unwrap(),
    )
    .unwrap();
    assert_eq!(m.objects().len(), 1, "a solid");
    // From below, all of the plan's outline.
    let d = seen(&m, &std(StdView::Bottom));
    let plan: Vec<DVec2> = low
        .iter()
        .chain([&inner])
        .map(|p| d.frame.plane_xy(DVec3::new(p[0], p[1], 0.0)))
        .collect();
    let want: Vec<(DVec2, DVec3)> = (0..plan.len())
        .flat_map(|i| (1..10).map(move |k| (i, f64::from(k) / 10.0)))
        .map(|(i, s)| (plan[i].lerp(plan[(i + 1) % plan.len()], s), DVec3::ZERO))
        .collect();
    assert_eq!(undrawn(&want, &d), 0, "{:?}", d.lines);
    assert_eq!(d.lines.len(), plan.len());
}

#[test]
fn issue_193_a_face_almost_edge_on_still_hides_what_is_well_behind_it() {
    // An open sheet 1 m deep in the plane x = 1, seen a little off square, is a strip a few
    // micrometres wide. Nothing else covers the left end of a board 2 m behind it. (A solid's
    // back face would cover all that its end does.)
    for lean in [5e-5, 2e-6] {
        let mut m = Model::with_ground_sketch();
        let sheet = serde_json::json!({
            "name": "Sheet",
            "positions": [[1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [1.0, 1.0, 0.5], [1.0, 0.0, 0.5]],
            "faces": [[[0, 1, 2, 3]]],
        });
        let import = serde_json::json!({ "op": "import", "items": [sheet] });
        m.apply(&serde_json::from_value(import).unwrap()).unwrap();
        // The board's end at y = 3 is seen in the middle of the strip.
        let x = 1.0 + lean * (3.0 - 0.5);
        add_board(&mut m, [x, 3.0], [0.7, 0.2, 0.3]);
        let source = leaned(StdView::Front, [lean, 0.0]);
        let d = draw(&m, &source, &DrawOptions { hidden: true }).unwrap();
        let left: Vec<LineKind> = d
            .lines
            .iter()
            .filter(|l| {
                let up = (l.a3[2] - l.b3[2]).abs() > 0.29;
                up && (l.a3[0] - x).abs() < 1e-6 && (l.a3[1] - 3.0).abs() < 1e-6
            })
            .map(|l| l.kind)
            .collect();
        assert_eq!(left, [LineKind::Hidden], "{lean:e}: {:?}", d.lines);
    }
}

#[test]
fn issue_193_a_face_almost_edge_on_still_hides_what_is_well_behind_it_in_perspective() {
    // The sheet again, with the eye beside its plane, and the board's left end 2 m behind it.
    for off in [1e-4, -1e-4, 1e-5] {
        let eye = [1.0 + off, -3.0, 0.11];
        let mut m = Model::with_ground_sketch();
        let sheet = serde_json::json!({
            "name": "Sheet",
            "positions": [[1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [1.0, 1.0, 0.5], [1.0, 0.0, 0.5]],
            "faces": [[[0, 1, 2, 3]]],
        });
        let import = serde_json::json!({ "op": "import", "items": [sheet] });
        m.apply(&serde_json::from_value(import).unwrap()).unwrap();
        // Where the line from the eye through the middle of the sheet meets y = 3.
        let x = eye[0] - off * (3.0 - eye[1]) / (0.5 - eye[1]);
        add_board(&mut m, [x, 3.0], [0.7, 0.2, 0.3]);
        let source = ViewSource::Camera {
            camera: CameraSpec {
                eye,
                target: [eye[0] - 0.7, 0.0, 0.17],
                up: [0.0, 0.0, 1.0],
                parallel: false,
                fov: 35.0,
            },
        };
        let d = draw(&m, &source, &DrawOptions { hidden: true }).unwrap();
        let left: Vec<LineKind> = d
            .lines
            .iter()
            .filter(|l| {
                let up = (l.a3[2] - l.b3[2]).abs() > 0.29;
                up && (l.a3[0] - x).abs() < 1e-6 && (l.a3[1] - 3.0).abs() < 1e-6
            })
            .map(|l| l.kind)
            .collect();
        assert_eq!(left, [LineKind::Hidden], "{off:e}: {:?}", d.lines);
    }
}

#[test]
fn issue_193_a_section_of_a_board_turned_and_turned_back_keeps_its_cut_outline() {
    // The issue's third symptom: a section lost part of its cut outline.
    let there = 30f64.to_radians();
    let size = [0.016, 0.35, 0.12];
    let mut m = board([0.4, 0.7], size);
    turn(&mut m, DVec3::ZERO, DVec3::Z, there);
    turn(&mut m, DVec3::ZERO, DVec3::Z, -there);
    for (view, normal, w, h) in [
        (StdView::Front, [0.0, 1.0, 0.0], size[0], size[2]),
        (StdView::Back, [0.0, -1.0, 0.0], size[0], size[2]),
        (StdView::Left, [1.0, 0.0, 0.0], size[1], size[2]),
        (StdView::Right, [-1.0, 0.0, 0.0], size[1], size[2]),
        (StdView::Top, [0.0, 0.0, -1.0], size[0], size[1]),
        (StdView::Bottom, [0.0, 0.0, 1.0], size[0], size[1]),
    ] {
        let mut m = m.clone();
        m.apply(&Op::AddSection {
            origin: [0.408, 0.8, 0.06],
            normal,
            name: None,
            active: true,
            hidden: false,
        })
        .unwrap();
        let d = seen(&m, &std(view));
        let cut: f64 = d
            .lines
            .iter()
            .filter(|l| l.kind == LineKind::Cut)
            .map(|l| DVec2::from_array(l.a).distance(DVec2::from_array(l.b)))
            .sum();
        assert!(
            (cut - 2.0 * (w + h)).abs() < 1e-7,
            "{view:?}: {:?}",
            d.lines
        );
    }
}

#[test]
fn issue_193_the_allowance_is_the_depth_over_the_outline_tolerance() {
    // The sheet of the test above, 1 m deep, and two upright wires. One stands at its front
    // edge, beside its outline by nearly the tolerance: seen. The other stands behind the
    // middle of the sheet by twice the allowance: hidden.
    for lean in [9e-5, 5e-5, 1e-5] {
        let across = 1.0 + 0.5 * lean;
        // The outline tolerance is the drawing's size, here `x` = 1 at the sheet, by 1e-9.
        let tol = 1e-9;
        let allowance = tol / lean;
        let front = 1.0 + 0.9 * tol;
        let behind = 0.5 + 2.0 * allowance;
        let at = across + lean * (behind - 1.0);
        let wires = [[front, 0.0], [at, behind]];
        let mut positions = vec![
            [1.0, 0.0, 0.0],
            [1.0, 1.0, 0.0],
            [1.0, 1.0, 0.5],
            [1.0, 0.0, 0.5],
        ];
        for [x, y] in wires {
            positions.extend([[x, y, 0.1], [x, y, 0.4]]);
        }
        let mut m = Model::with_ground_sketch();
        let item = serde_json::json!({
            "name": "Sheet",
            "positions": positions,
            "faces": [[[0, 1, 2, 3]]],
            "lines": [[4, 5], [6, 7]],
        });
        let import = serde_json::json!({ "op": "import", "items": [item] });
        m.apply(&serde_json::from_value(import).unwrap()).unwrap();
        let source = leaned(StdView::Front, [lean, 0.0]);
        let d = draw(&m, &source, &DrawOptions { hidden: true }).unwrap();
        let kinds = wires.map(|[_, y]| -> Vec<LineKind> {
            d.lines
                .iter()
                .filter(|l| (l.a3[2] - l.b3[2]).abs() > 0.29 && (l.a3[2] - l.b3[2]).abs() < 0.31)
                .filter(|l| (l.a3[1] - y).abs() < 1e-6)
                .map(|l| l.kind)
                .collect()
        });
        let want = [vec![LineKind::Edge], vec![LineKind::Hidden]];
        assert_eq!(kinds, want, "{lean:e}: {:?}", d.lines);
    }
}

#[test]
fn issue_193_ordinary_views_draw_as_many_lines_as_before() {
    // Views leaned past `EDGE_ON`, from twice it to a three-quarter view: the lines in the six
    // of them, hidden ones too, counted on main at `cc722c6`, before the change.
    let want = [
        ("collapse_restore", [72, 72, 72, 72]),
        ("components", [224, 224, 224, 224]),
        ("cutlist", [762, 764, 764, 764]),
        ("cutlist-mixed", [163, 166, 166, 166]),
        ("document_undo_redo", [156, 156, 156, 156]),
        ("face_edits", [144, 144, 144, 144]),
        ("follow_me", [235, 237, 237, 237]),
        ("import_mixed", [54, 54, 54, 54]),
        ("metric_new", [498, 494, 494, 494]),
        ("nesting", [779, 775, 775, 775]),
        ("offset", [254, 254, 254, 254]),
        ("painted", [422, 420, 420, 420]),
        ("push_boss", [156, 156, 156, 156]),
        ("push_pocket_flush", [96, 96, 96, 96]),
        ("push_pull_chain", [72, 72, 72, 72]),
        ("push_through", [152, 152, 152, 152]),
        ("push_tilted_boolean", [150, 150, 156, 156]),
        ("section", [722, 719, 719, 719]),
        ("shared_edge", [154, 154, 154, 154]),
        ("sheet", [722, 719, 719, 719]),
        ("sketch_crossings", [186, 186, 186, 186]),
        ("sketch_move", [324, 324, 333, 333]),
        ("spike_box", [72, 72, 72, 72]),
        ("tilted_sketch", [72, 72, 76, 76]),
        ("transforms", [781, 728, 744, 748]),
        ("tube", [178, 178, 178, 178]),
    ];
    for (name, want) in want {
        let m = golden(name);
        let got = [0.31, 0.02, 2e-3, 2e-4].map(|by| {
            SQUARE
                .iter()
                .map(|v| {
                    let source = leaned(*v, [by, 0.63 * by]);
                    let d = draw(&m, &source, &DrawOptions { hidden: true }).unwrap();
                    d.lines.len()
                })
                .sum::<usize>()
        });
        assert_eq!(got, want, "{name}");
    }
}

/// Every golden seen square on and leaned a little: the leaned view draws all the square
/// view does and nothing beside it, and neither draws what a face plainly covers.
#[test]
fn issue_193_every_golden_leaned_a_little_draws_as_it_does_square_on() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../kernel/tests/golden");
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| p.file_stem().unwrap().to_str().unwrap().to_owned())
        .collect();
    names.sort();
    let mut views = 0;
    for name in names {
        let m = golden(&name);
        // A cut hides what the solids' own triangles do not tell.
        let whole = !m.sections().iter().any(|(_, s)| s.active);
        for v in SQUARE {
            let square = seen(&m, &std(v));
            let at = dots(&square);
            if whole {
                assert_eq!(covered(&m, &square, &at), 0, "{name} {v:?}");
            }
            for by in [[1e-6, 4e-7], [-6e-8, 1e-7], [2e-9, -1e-8], [1e-12, 4e-13]] {
                let d = seen(&m, &leaned(v, by));
                let there = dots(&d);
                views += 1;
                assert_eq!(undrawn(&at, &d), 0, "{name} {v:?} {by:?}: lines lost");
                assert_eq!(undrawn(&there, &square), 0, "{name} {v:?} {by:?}");
                if whole {
                    assert_eq!(covered(&m, &d, &there), 0, "{name} {v:?} {by:?}");
                }
            }
        }
    }
    assert!(views >= 600, "{views}");
}

// ---- a section's cap that passes the eye (#214) -------------------------------------------

/// Perspective: nothing nearer the eye than this is drawn (`NEAR` in `drawing.rs`).
const NEAR: f64 = 1e-3;

/// A solid 1 m tall on the ground: the closed outline `outer` with `holes` through it.
fn prism(outer: &[[f64; 2]], holes: &[&[[f64; 2]]]) -> Model {
    prism_to(outer, holes, 1.0)
}

/// The same, `height` metres high.
fn prism_to(outer: &[[f64; 2]], holes: &[&[[f64; 2]]], height: f64) -> Model {
    use sawhorse_kernel::model::DrawTarget;
    let mut m = Model::with_ground_sketch();
    for ring in std::iter::once(&outer).chain(holes) {
        m.apply(&Op::Draw {
            target: DrawTarget::Sketch { sketch: 1 },
            points: ring.iter().map(|p| [p[0], p[1], 0.0]).collect(),
            closed: true,
            curve: None,
        })
        .unwrap();
    }
    // The first region is the outline's, its holes taken out of it.
    m.apply(&Op::Extrude {
        sketch: 1,
        region: 1,
        distance: height,
    })
    .unwrap();
    m
}

fn corners(x: [f64; 2], y: [f64; 2]) -> [[f64; 2]; 4] {
    [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]]
}

/// Four walls 0.2 m thick round a floor 3.6 m by 2.6 m, as a room.
fn room() -> Model {
    prism(
        &corners([0.0, 4.0], [0.0, 3.0]),
        &[&corners([0.2, 3.8], [0.2, 2.8])],
    )
}

/// `m` cut by an active section plane.
fn cut_by(m: &Model, origin: [f64; 3], normal: [f64; 3]) -> Model {
    let mut m = m.clone();
    m.apply(&Op::AddSection {
        origin,
        normal,
        name: None,
        active: true,
        hidden: false,
    })
    .unwrap();
    m
}

/// `m` cut level at half its metre, what is above taken away: looking down at the cap.
fn level(m: &Model) -> Model {
    cut_by(m, [0.0, 0.0, 0.5], [0.0, 0.0, -1.0])
}

fn persp(eye: [f64; 3], target: [f64; 3]) -> ViewSource {
    ViewSource::Camera {
        camera: CameraSpec {
            eye,
            target,
            up: [0.0, 0.0, 1.0],
            parallel: false,
            fov: 35.0,
        },
    }
}

/// Even-odd, as the canvas, the SVG and the PDF fill: `p` in `rings`.
fn filled_at(rings: &[Vec<[f64; 2]>], p: DVec2) -> bool {
    let mut odd = false;
    for r in rings {
        for (i, a) in r.iter().enumerate() {
            let b = r[(i + 1) % r.len()];
            if (a[1] > p.y) != (b[1] > p.y)
                && p.x < a[0] + (p.y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
            {
                odd = !odd;
            }
        }
    }
    odd
}

/// The area of a fill: its outer ring less its holes (they run the other way round).
fn fill_area(rings: &[Vec<[f64; 2]>]) -> f64 {
    let ring = |r: &Vec<[f64; 2]>| {
        let o = DVec2::from_array(r[0]);
        let from = |k: usize| DVec2::from_array(r[k]) - o;
        (1..r.len() - 1)
            .map(|k| from(k).perp_dot(from(k + 1)) / 2.0)
            .sum::<f64>()
    };
    rings.iter().map(ring).sum::<f64>().abs()
}

/// The caps of every active section of `m` as triangles in the model.
fn cap_triangles(m: &Model) -> Vec<[DVec3; 3]> {
    let mut out = Vec::new();
    for (id, s) in m.sections() {
        if s.active {
            let (p, ts) = m.section_cut(id).unwrap().triangles();
            out.extend(ts.iter().map(|t| t.map(|i| p[i as usize])));
        }
    }
    out
}

/// The area on the drawing of the parts of `tris` further than `NEAR` in front of the eye,
/// worked out triangle by triangle and not by the drawing's own code.
fn seen_area(d: &Drawing, tris: &[[DVec3; 3]]) -> f64 {
    let f = &d.frame;
    let [e, r, u, n] = [f.eye, f.right, f.up, f.forward].map(DVec3::from_array);
    let on_paper = |p: DVec3| {
        let q = p - e;
        DVec2::new(q.dot(r), q.dot(u)) * (f.scale / q.dot(n))
    };
    let area = |a: DVec3, b: DVec3, c: DVec3| {
        let [a, b, c] = [a, b, c].map(on_paper);
        ((b - a).perp_dot(c - a) / 2.0).abs()
    };
    let ahead = |p: DVec3| (p - e).dot(n) - NEAR;
    // Where the edge from `a` to `b` meets the near plane.
    let meet = |a: DVec3, b: DVec3| a.lerp(b, ahead(a) / (ahead(a) - ahead(b)));
    tris.iter()
        .map(|t| {
            let (front, back): (Vec<DVec3>, Vec<DVec3>) = t.iter().partition(|p| ahead(**p) > 0.0);
            match (&front[..], &back[..]) {
                ([a, b, c], []) => area(*a, *b, *c),
                ([a], [b, c]) => area(*a, meet(*a, *b), meet(*a, *c)),
                ([a, b], [c]) => area(*a, *b, meet(*b, *c)) + area(*a, meet(*b, *c), meet(*a, *c)),
                _ => 0.0,
            }
        })
        .sum()
}

/// The drawing's rings: some, with three points or more each, all finite and in its bounds.
fn rings_are_sound(d: &Drawing) {
    for f in &d.fills {
        assert!(!f.rings.is_empty());
        let [x0, y0, x1, y1] = d.bounds.expect("a fill has bounds");
        for r in &f.rings {
            assert!(r.len() >= 3, "{r:?}");
            assert!(r.iter().flatten().all(|x| x.is_finite()), "{r:?}");
            for [x, y] in r {
                assert!(
                    (x0..=x1).contains(x) && (y0..=y1).contains(y),
                    "{x} {y} not in {:?}",
                    d.bounds
                );
            }
        }
    }
}

/// The rings of the drawing's only fill.
fn only_fill(d: &Drawing) -> &[Vec<[f64; 2]>] {
    assert_eq!(d.fills.len(), 1);
    &d.fills[0].rings
}

fn close(got: f64, want: f64) {
    assert!((got - want).abs() <= 1e-9 * want.abs(), "{got} not {want}");
}

#[test]
fn issue_214_a_cap_partly_behind_the_eye_is_cut_off_at_the_near_plane() {
    // Half a metre above the cap of a 2 m square, over its middle, looking level along +Y.
    let mut m = level(&prism(&corners([-1.0, 1.0], [-1.0, 1.0]), &[]));
    let source = persp([0.0, 0.0, 1.0], [0.0, 1.0, 1.0]);
    let d = seen(&m, &source);
    rings_are_sound(&d);
    let [ring] = only_fill(&d) else {
        panic!("{:?}", d.fills)
    };
    // Its far edge 1 m away, its near one a millimetre away: 1000 times as large.
    let mut got: Vec<[i64; 2]> = ring
        .iter()
        .map(|p| p.map(|x| (x * 1e6).round() as i64))
        .collect();
    got.sort_unstable();
    let far = [[-1_000_000, -500_000], [1_000_000, -500_000]];
    let near = far.map(|p| p.map(|x| x * 1000));
    assert_eq!(got, [near[0], far[0], far[1], near[1]]);
    close(fill_area(only_fill(&d)), seen_area(&d, &cap_triangles(&m)));
    // The cap's outline is cut off there too: the fill makes the drawing no larger.
    m.apply(&Op::SetStyle {
        style: Some(sawhorse_kernel::looks::Style {
            section_fill: false,
            ..Default::default()
        }),
    })
    .unwrap();
    let lines = seen(&m, &source);
    assert!(lines.fills.is_empty() && lines.bounds.is_some());
    assert_eq!(lines.bounds, d.bounds);
}

#[test]
fn issue_214_a_cap_wholly_behind_the_eye_is_left_out() {
    let square = level(&prism(&corners([-1.0, 1.0], [-1.0, 1.0]), &[]));
    let ahead = persp([0.0, 2.0, 1.0], [0.0, 3.0, 1.0]);
    let d = seen(&square, &ahead);
    assert!(d.fills.is_empty() && d.lines.is_empty() && d.bounds.is_none());
    // Of two caps the one in front stays.
    let mut two = prism(&corners([-1.0, 1.0], [-1.0, 1.0]), &[]);
    add_board(&mut two, [-0.5, 4.0], [1.0, 1.0, 1.0]);
    let d = seen(&level(&two), &ahead);
    rings_are_sound(&d);
    assert_eq!(d.fills.len(), 1);
    assert_eq!(d.fills[0].rings[0].len(), 4);
}

#[test]
fn issue_214_a_hole_cut_through_stays_open() {
    // In the room, above the cut, looking level at the far wall.
    let m = level(&room());
    let d = seen(&m, &persp([1.0, 1.0, 1.0], [2.0, 1.0, 1.0]));
    rings_are_sound(&d);
    assert_eq!(d.fills.len(), 1);
    let rings = &d.fills[0].rings;
    assert_eq!(rings.len(), 2);
    close(fill_area(rings), seen_area(&d, &cap_triangles(&m)));
    let at = |x: f64, y: f64| {
        let p = d.frame.project(DVec3::new(x, y, 0.5)).unwrap();
        filled_at(rings, p.truncate())
    };
    // The far wall and both side walls, up to the eye; not the floor, nor outside.
    for [x, y] in [[3.9, 1.0], [3.9, 2.9], [2.0, 0.1], [2.0, 2.9], [1.01, 0.1]] {
        assert!(at(x, y), "{x} {y}");
    }
    for [x, y] in [[3.7, 1.0], [2.0, 0.3], [2.0, 2.7], [1.01, 1.0], [4.1, 1.0]] {
        assert!(!at(x, y), "{x} {y}");
    }
    // From past the hole it is gone, and what is left of the wall is whole.
    let d = seen(&m, &persp([3.9, 1.0, 1.0], [4.9, 1.0, 1.0]));
    rings_are_sound(&d);
    assert_eq!(d.fills.len(), 1);
    assert_eq!(d.fills[0].rings.len(), 1);
    close(fill_area(only_fill(&d)), seen_area(&d, &cap_triangles(&m)));
}

#[test]
fn issue_214_a_cap_cut_in_two_is_filled_in_both_and_not_between() {
    // A U, its base behind the eye and its legs in front: 0.5 m wide, 1 m apart.
    let u = [
        [-1.0, -1.0],
        [1.0, -1.0],
        [1.0, 2.0],
        [0.5, 2.0],
        [0.5, -0.5],
        [-0.5, -0.5],
        [-0.5, 2.0],
        [-1.0, 2.0],
    ];
    let m = level(&prism(&u, &[]));
    let d = seen(&m, &persp([0.0, 0.0, 1.0], [0.0, 1.0, 1.0]));
    rings_are_sound(&d);
    assert_eq!(d.fills.len(), 1);
    let rings = &d.fills[0].rings;
    close(fill_area(rings), seen_area(&d, &cap_triangles(&m)));
    for y in [0.0011, 0.01, 0.1, 1.0, 1.99] {
        for (x, want) in [
            (-1.1, false),
            (-0.75, true),
            (-0.4, false),
            (0.0, false),
            (0.4, false),
            (0.75, true),
            (1.1, false),
        ] {
            let p = d.frame.project(DVec3::new(x, y, 0.5)).unwrap();
            assert_eq!(filled_at(rings, p.truncate()), want, "{x} {y}");
        }
    }
}

#[test]
fn issue_214_a_cap_wholly_in_front_draws_as_before() {
    // The drawings' hashes on main at `d40d6c7`, before the change.
    let section = golden("section");
    let shelves = |eye: [f64; 3]| {
        let source = persp(eye, [0.3, 0.1, 0.9]);
        draw_scene(
            &section,
            Some("Section A"),
            &source,
            &DrawOptions::default(),
        )
        .unwrap()
    };
    let room = level(&room());
    let got = [
        shelves([-2.0, -1.5, 1.4]),
        shelves([-0.6, 0.1, 0.9]),
        seen(&room, &persp([-3.0, -2.0, 2.5], [2.0, 1.5, 0.5])),
        seen(&room, &persp([2.0, -0.1, 0.8], [2.0, 3.0, 0.4])),
    ];
    let fills = got.each_ref().map(|d| d.fills.len());
    let hashes = got.each_ref().map(|d| d.hash.as_str());
    assert_eq!(
        (fills, hashes),
        (
            [7, 7, 1, 1],
            [
                "d5f6f61b7f5a1d88",
                "31a23f676830daa9",
                "205658b17fac5df9",
                "e7a638792ad11262"
            ]
        )
    );
}

#[test]
fn issue_214_a_parallel_view_draws_the_cap_behind_its_eye_too() {
    // A parallel view has no near plane. The eye is in the room, with half the cap behind it.
    let m = level(&room());
    let eye = DVec3::new(2.0, 1.5, 0.8);
    for toward in [[1.0, 0.4, -0.7], [0.0, 1.0, -0.2], [-1.0, -1.0, -1.0]] {
        let source = ViewSource::Camera {
            camera: CameraSpec {
                eye: eye.to_array(),
                target: (eye + DVec3::from_array(toward)).to_array(),
                up: [0.0, 0.0, 1.0],
                parallel: true,
                fov: 35.0,
            },
        };
        let d = seen(&m, &source);
        rings_are_sound(&d);
        let forward = DVec3::from_array(d.frame.forward);
        let c = m.section_cut(m.sections()[0].0).unwrap();
        let cap = &c.caps[0];
        let depths = cap
            .outer
            .iter()
            .map(|p| (c.to_world(*p) - eye).dot(forward));
        let (behind, ahead): (Vec<f64>, Vec<f64>) = depths.partition(|z| *z < 0.0);
        assert!(!behind.is_empty() && !ahead.is_empty());
        // Whole, point for point.
        let want: Vec<Vec<[f64; 2]>> = std::iter::once(&cap.outer)
            .chain(&cap.holes)
            .map(|r| {
                r.iter()
                    .map(|p| d.frame.project(c.to_world(*p)).unwrap())
                    .map(|p| p.truncate().to_array())
                    .collect()
            })
            .collect();
        assert_eq!(only_fill(&d), want);
    }
}

/// Seeded random eyes in and around cut solids, in perspective: nothing panics, and the fills
/// are what the caps' own triangles show, in area and at points in and round them.
#[test]
fn issue_214_random_eyes_beside_a_cut() {
    let comb: Vec<[f64; 2]> = (0..4)
        .flat_map(|k| {
            let x = f64::from(k);
            [[x, 3.0], [x + 0.6, 3.0], [x + 0.6, 0.4], [x + 1.0, 0.4]]
        })
        .take(14)
        .chain([[3.6, 0.0], [0.0, 0.0]])
        .collect();
    let windows = prism(
        &corners([0.0, 4.0], [0.0, 3.0]),
        &[
            &corners([0.3, 1.2], [0.4, 2.0]),
            &[[1.5, 0.5], [2.5, 0.3], [2.1, 1.2], [2.6, 2.4], [1.6, 2.0]],
            &corners([2.9, 3.7], [1.0, 2.9]),
        ],
    );
    let shelves = golden("cutlist");
    assert!(shelves.sections().is_empty());
    // Each with the box its cuts and eyes are in.
    let models = [
        (room(), [4.0, 3.0, 1.0]),
        (prism(&comb, &[]), [3.6, 3.0, 1.0]),
        (windows, [4.0, 3.0, 1.0]),
        (shelves, [0.9, 0.28, 1.8]),
    ];
    let mut seed = 0x9e37_79b9_7f4a_7c15u64;
    let mut unit = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed >> 11) as f64 / (1u64 << 53) as f64
    };
    // Caps wholly in front, cut, wholly behind; those cut in two or more; holes cut; points.
    let (mut front, mut cut, mut behind, mut split, mut holes) = (0, 0, 0, 0, 0);
    let mut points = [0usize; 2];
    for round in 0..4000 {
        let (m, size) = &models[round % models.len()];
        let size = DVec3::from_array(*size);
        let mut within = |by: f64| {
            let p = DVec3::new(unit(), unit(), unit());
            size * (p * (1.0 + 2.0 * by) - by)
        };
        let origin = within(-0.1);
        let axes = [DVec3::X, DVec3::Y, DVec3::Z];
        let mut normal = match round / 4 % 4 {
            3 => (within(0.0) / size - 0.5).normalize(),
            k => axes[k],
        };
        let at = within(0.1);
        // The eye on the side cut away, where the cap shows.
        if (origin - at).dot(normal) < 0.0 {
            normal = -normal;
        }
        let m = cut_by(m, origin.to_array(), normal.to_array());
        let target = within(0.5);
        let source = persp(at.to_array(), target.to_array());
        let d = seen(&m, &source);
        rings_are_sound(&d);

        let (id, _) = m.sections()[0];
        let c = m.section_cut(id).unwrap();
        let f = DVec3::from_array(d.frame.forward);
        let ahead = |p: DVec3| (p - (at + f * NEAR)).dot(f);
        let mut fills = d.fills.iter();
        for cap in &c.caps {
            let depth =
                |r: &Vec<[f64; 2]>| r.iter().map(|p| ahead(c.to_world(*p))).collect::<Vec<_>>();
            let outer = depth(&cap.outer);
            if outer.iter().all(|z| *z <= 0.0) {
                behind += 1;
                continue;
            }
            let fill = fills.next().expect("a cap in front of the eye is filled");
            if outer.iter().all(|z| *z >= 0.0) {
                front += 1;
                // Point for point.
                let want: Vec<Vec<[f64; 2]>> = std::iter::once(&cap.outer)
                    .chain(&cap.holes)
                    .map(|r| {
                        let on_paper = |p| d.frame.project(c.to_world(p)).unwrap();
                        r.iter()
                            .map(|p| on_paper(*p).truncate().to_array())
                            .collect()
                    })
                    .collect();
                assert_eq!(fill.rings, want);
                continue;
            }
            cut += 1;
            let leaves = (0..outer.len())
                .filter(|&i| outer[i] >= 0.0 && outer[(i + 1) % outer.len()] < 0.0)
                .count();
            split += usize::from(leaves > 1);
            holes += cap
                .holes
                .iter()
                .map(depth)
                .filter(|z| z.iter().any(|z| *z > 0.0) && z.iter().any(|z| *z < 0.0))
                .count();
        }
        assert!(fills.next().is_none(), "round {round}: a fill with no cap");

        let tris = cap_triangles(&m);
        let got: f64 = d.fills.iter().map(|f| fill_area(&f.rings)).sum();
        let want = seen_area(&d, &tris);
        let reach = d
            .bounds
            .map_or(0.0, |b| b.iter().fold(0.0f64, |m, x| m.max(x.abs())));
        assert!(
            (got - want).abs() <= 1e-9 * want + 1e-12 * reach * reach,
            "round {round}: {got} not {want} (reach {reach})"
        );
        // Points of the drawing: where a line of sight through one meets a cap's triangle.
        let [r, u] = [d.frame.right, d.frame.up].map(DVec3::from_array);
        for k in 0..12 {
            let p = if k < 8 {
                // Over a point of the section's plane, in and round the solid.
                let q = within(0.1);
                let q = q - normal * (q - origin).dot(normal);
                match d.frame.project(q) {
                    Some(q) => q.truncate(),
                    None => continue,
                }
            } else {
                ((within(0.0) / size).truncate() - 0.5) * 6.0 * d.frame.scale
            };
            let dir = f + (r * p.x + u * p.y) / d.frame.scale;
            let z = (origin - at).dot(normal) / dir.dot(normal);
            let hit = at + dir * z;
            // How far inside the triangle, as a share of it (below 0: outside).
            let inside = |t: &[DVec3; 3]| {
                let whole = (t[1] - t[0]).cross(t[2] - t[0]).dot(normal);
                (0..3)
                    .map(|i| {
                        let (a, b) = (t[i], t[(i + 1) % 3]);
                        (b - a).cross(hit - a).dot(normal) / whole
                    })
                    .fold(f64::INFINITY, f64::min)
            };
            let deep = tris.iter().map(inside).fold(f64::NEG_INFINITY, f64::max);
            if deep.abs() < 1e-6 || (z - NEAR).abs() < 1e-6 {
                continue; // on the edge
            }
            let want = z > NEAR && deep > 0.0;
            let got = d.fills.iter().any(|f| filled_at(&f.rings, p));
            assert_eq!(got, want, "round {round}: at {p}, {z} from the eye, {deep}");
            points[usize::from(want)] += 1;
        }
    }
    // Every case came up often.
    let met = [front, cut, behind, split, holes, points[0], points[1]];
    let least = [2000, 2000, 2000, 200, 400, 20_000, 5000];
    assert!(met.iter().zip(least).all(|(n, k)| *n >= k), "{met:?}");
}

/// The ground rectangle `[x, y, w, h]` with nothing pulled from it.
fn rectangle([x, y, w, h]: [f64; 4]) -> Model {
    let mut m = Model::with_ground_sketch();
    let op = Op::AddRectangle {
        sketch: 1,
        x,
        y,
        w,
        h,
    };
    m.apply(&op).unwrap();
    m
}

/// `mesh` (an import item) on its own.
fn imported(mesh: serde_json::Value) -> Model {
    let mut m = Model::with_ground_sketch();
    let import = serde_json::json!({ "op": "import", "items": [mesh] });
    m.apply(&serde_json::from_value(import).unwrap()).unwrap();
    m
}

/// The drawing's lines as pairs of model points to the micrometre, each pair and the pairs
/// in order.
fn model_lines(lines: &[([f64; 3], [f64; 3])]) -> Vec<[[i64; 3]; 2]> {
    let um = |p: [f64; 3]| p.map(|x| (x * 1e6).round() as i64);
    let mut out: Vec<[[i64; 3]; 2]> = lines
        .iter()
        .map(|&(a, b)| {
            let mut l = [um(a), um(b)];
            l.sort_unstable();
            l
        })
        .collect();
    out.sort_unstable();
    out
}

fn drawn(d: &Drawing) -> Vec<[[i64; 3]; 2]> {
    model_lines(&d.lines.iter().map(|l| (l.a3, l.b3)).collect::<Vec<_>>())
}

#[test]
fn issue_207_a_sketch_on_its_own_draws_its_lines() {
    let m = rectangle([0.5, 0.2, 0.7, 0.3]);
    let c = [[0.5, 0.2], [1.2, 0.2], [1.2, 0.5], [0.5, 0.5]].map(|[x, y]| [x, y, 0.0]);
    let sides = [(c[0], c[1]), (c[1], c[2]), (c[2], c[3]), (c[3], c[0])];
    let along_x = [sides[0], sides[2]];
    let along_y = [sides[1], sides[3]];
    // From above, below and at an angle, all four; square on from a side, the two that are
    // not seen end-on.
    for (view, want) in [
        (StdView::Top, &sides[..]),
        (StdView::Bottom, &sides[..]),
        (StdView::Iso, &sides[..]),
        (StdView::Front, &along_x[..]),
        (StdView::Back, &along_x[..]),
        (StdView::Left, &along_y[..]),
        (StdView::Right, &along_y[..]),
    ] {
        let d = seen(&m, &std(view));
        assert_eq!(drawn(&d), model_lines(want), "{view:?}");
        assert!(d.lines.iter().all(|l| l.kind == LineKind::Edge), "{view:?}");
    }
    let b = seen(&m, &std(StdView::Top)).bounds.unwrap();
    assert!((b[2] - b[0] - 0.7).abs() < 1e-12 && (b[3] - b[1] - 0.3).abs() < 1e-12);
    // Through the 3D view's camera, in perspective.
    let camera = CameraSpec {
        eye: [2.0, -3.0, 1.5],
        target: [0.8, 0.3, 0.0],
        up: [0.0, 0.0, 1.0],
        parallel: false,
        fov: 35.0,
    };
    let d = seen(&m, &ViewSource::Camera { camera });
    assert_eq!(drawn(&d), model_lines(&sides));
    // Nothing at all still draws nothing.
    let d = seen(&Model::with_ground_sketch(), &std(StdView::Top));
    assert!(d.lines.is_empty() && d.bounds.is_none());
}

#[test]
fn issue_207_a_flat_open_mesh_seen_edge_on_draws_its_line() {
    let corners = [
        [1.0, 0.0, 0.0],
        [1.0, 1.0, 0.0],
        [1.0, 1.0, 0.5],
        [1.0, 0.0, 0.5],
    ];
    let m = imported(serde_json::json!({
        "name": "Sheet", "positions": corners, "faces": [[[0, 1, 2, 3]]],
    }));
    let front = [(corners[1], corners[2]), (corners[3], corners[0])];
    let top = [(corners[0], corners[1]), (corners[2], corners[3])];
    assert_eq!(drawn(&seen(&m, &std(StdView::Front))), model_lines(&front));
    assert_eq!(drawn(&seen(&m, &std(StdView::Top))), model_lines(&top));
    // Loose lines alone (a drawing brought in with no faces).
    let m = imported(serde_json::json!({
        "name": "Lines", "positions": corners, "faces": [], "lines": [[0, 1], [1, 2]],
    }));
    let want = [(corners[0], corners[1]), (corners[1], corners[2])];
    assert_eq!(drawn(&seen(&m, &std(StdView::Right))), model_lines(&want));
}

#[test]
fn issue_207_a_line_far_past_the_faces_does_not_change_theirs() {
    // A panel half a millimetre thick, and a sketch line from it out to 9 km. A size taken
    // from the line too would leave out every piece under 0.9 mm: the panel's short edges.
    let alone = board([0.0, 0.0], [0.4, 0.3, 5e-4]);
    let with_line = |m: &Model| {
        let mut m = m.clone();
        m.apply(&Op::Draw {
            target: sawhorse_kernel::model::DrawTarget::Sketch { sketch: 1 },
            points: vec![[0.5, 0.0, 0.0], [9e3, 0.0, 0.0]],
            closed: false,
            curve: None,
        })
        .unwrap();
        m
    };
    let beside = with_line(&alone);
    for view in SQUARE.into_iter().chain([StdView::Iso]) {
        let of = |m: &Model| draw(m, &std(view), &DrawOptions { hidden: true }).unwrap();
        let (want, got) = (of(&alone), of(&beside));
        let panel: Vec<_> = got.lines.iter().filter(|l| l.src.is_some()).collect();
        assert_eq!(panel, want.lines.iter().collect::<Vec<_>>(), "{view:?}");
        let short = |l: &&Line| (l.a3[2] - l.b3[2]).abs() > 4e-4;
        let upright = !matches!(view, StdView::Top | StdView::Bottom);
        assert_eq!(want.lines.iter().any(|l| short(&l)), upright, "{view:?}");
    }
    // One face is enough, even a single triangle: an open sheet as thin, seen face-on.
    for ring in [vec![0, 1, 2, 3], vec![0, 1, 2]] {
        let sheet = imported(serde_json::json!({
            "name": "Sheet",
            "positions": [[0.0, 0.0, 0.0], [0.4, 0.0, 0.0], [0.4, 0.0, 5e-4], [0.0, 0.0, 5e-4]],
            "faces": [[ring]],
        }));
        let front = std(StdView::Front);
        let mut got = seen(&with_line(&sheet), &front).lines;
        got.retain(|l| l.a3[0].max(l.b3[0]) < 0.45);
        assert_eq!(got.len(), ring.len(), "{got:?}");
        assert_eq!(got, seen(&sheet, &front).lines);
    }
}

#[test]
fn issue_207_a_small_sketch_far_from_the_origin_draws_its_lines() {
    // A 5 mm square out to near the 10 km a sketch can hold.
    for at in [0.0, 1.0, 1e3, -9.9e3] {
        let m = rectangle([at, 0.5 * at, 5e-3, 5e-3]);
        for (view, want) in [
            (StdView::Top, 4),
            (StdView::Iso, 4),
            (StdView::Front, 2),
            (StdView::Left, 2),
        ] {
            let d = seen(&m, &std(view));
            assert_eq!(d.lines.len(), want, "{at} {view:?}: {:?}", d.lines);
        }
    }
    // The size is how far the drawing reaches from the origin, and a line under a
    // ten-millionth of it is left out: 9 km out, 0.8 mm is and 1 mm is not.
    let mut m = Model::with_ground_sketch();
    for (y, long) in [(0.0, 8e-4), (1.0, 1e-3)] {
        m.apply(&Op::InsertSegment {
            sketch: 1,
            a: [9e3, y],
            b: [9e3, y + long],
        })
        .unwrap();
    }
    let want = [([9e3, 1.0, 0.0], [9e3, 1.001, 0.0])];
    assert_eq!(drawn(&seen(&m, &std(StdView::Top))), model_lines(&want));
}

#[test]
fn issue_207_a_sketch_on_its_own_is_sized_by_its_lines_on_the_drawing() {
    // Half a millimetre wide and 9.9 km behind the origin: from the front it is a small
    // drawing, and how far back it is does not count.
    let m = rectangle([0.0, 9.9e3, 5e-4, 5e-4]);
    assert_eq!(seen(&m, &std(StdView::Front)).lines.len(), 2);
    // A line 0.05 mm long, then one on to 1 km: beside that length no scale shows the short
    // one, as with faces. Both ends of a line count: the short one alone is drawn.
    let line = |points: Vec<[f64; 3]>| {
        let mut m = Model::with_ground_sketch();
        m.apply(&Op::Draw {
            target: sawhorse_kernel::model::DrawTarget::Sketch { sketch: 1 },
            points,
            closed: false,
            curve: None,
        })
        .unwrap();
        seen(&m, &std(StdView::Top)).lines.len()
    };
    let points = [[0.0; 3], [5e-5, 0.0, 0.0], [1e3, 1.0, 0.0]];
    assert_eq!(line(points[..2].to_vec()), 1);
    assert_eq!(line(points.to_vec()), 1);
    assert_eq!(line(points.iter().rev().copied().collect()), 1);
}

#[test]
fn issue_207_a_sketch_draws_with_the_solids_beside_it_hidden() {
    // The solid hidden itself, or its tag hidden by a scene: no face shows, the sketch does.
    let mut m = rectangle([2.0, 0.0, 0.7, 0.3]);
    let alone = seen(&m, &std(StdView::Top));
    assert_eq!(alone.lines.len(), 4);
    add_board(&mut m, [0.0, 0.0], [0.5, 0.4, 0.02]);
    let apply = |m: &mut Model, op: serde_json::Value| {
        m.apply(&serde_json::from_value(op).unwrap()).unwrap();
    };
    apply(
        &mut m,
        serde_json::json!({ "op": "set_tag", "object": 1, "tag": "Boards" }),
    );
    let scene = serde_json::json!({
        "name": "Plan",
        "eye": [0.0, 0.0, 5.0],
        "target": [0.0, 0.0, 0.0],
        "up": [0.0, 1.0, 0.0],
        "hidden_tags": ["Boards"],
    });
    apply(
        &mut m,
        serde_json::json!({ "op": "add_scene", "scene": scene }),
    );
    let top = std(StdView::Top);
    let opts = DrawOptions::default();
    assert_eq!(draw(&m, &top, &opts).unwrap().lines.len(), 8);
    let by_scene = draw_scene(&m, Some("Plan"), &top, &opts).unwrap();
    assert_eq!(drawn(&by_scene), drawn(&alone));
    let hide =
        serde_json::json!({ "op": "set_hidden", "items": [{ "object": 1 }], "hidden": true });
    apply(&mut m, hide);
    assert_eq!(drawn(&draw(&m, &top, &opts).unwrap()), drawn(&alone));
}

#[test]
fn issue_207_a_sketch_running_past_the_eye_draws_what_is_in_front() {
    // The eye stands over the sketch, looking along it: the near side is behind the eye, and
    // the two long sides are cut off there.
    let m = rectangle([-2.0, -20.0, 4.0, 40.0]);
    let camera = CameraSpec {
        eye: [0.0, 0.0, 1.5],
        target: [0.0, 10.0, 0.0],
        up: [0.0, 0.0, 1.0],
        parallel: false,
        fov: 35.0,
    };
    let d = seen(&m, &ViewSource::Camera { camera });
    let mut long: Vec<f64> = d
        .lines
        .iter()
        .map(|l| DVec3::from_array(l.a3).distance(DVec3::from_array(l.b3)))
        .collect();
    long.sort_by(f64::total_cmp);
    assert_eq!(long.len(), 3, "{:?}", d.lines);
    assert!((long[0] - 4.0).abs() < 1e-6, "{long:?}");
    assert!(long[1] > 20.0 && long[2] > 20.0, "{long:?}");
}

#[test]
fn issue_207_the_golden_views_with_no_face_showing_are_drawn() {
    // The solids of `import_mixed` are on a hidden tag, and its open ramp is edge-on from
    // the left and the right: the only two of the goldens' standard views main drew blank.
    let m = golden("import_mixed");
    for view in [StdView::Left, StdView::Right] {
        assert_eq!(seen(&m, &std(view)).lines.len(), 5, "{view:?}");
    }
}

/// A room 4 m by 3 m, 2.4 m high, its walls 0.2 m thick, with boards standing in it.
fn furnished(boards: &[([f64; 2], [f64; 3])]) -> Model {
    let mut m = prism_to(
        &corners([0.0, 4.0], [0.0, 3.0]),
        &[&corners([0.2, 3.8], [0.2, 2.8])],
        2.4,
    );
    for (at, size) in boards {
        add_board(&mut m, *at, *size);
    }
    m
}

/// A triangle that hides, and the side of a section it is kept on.
type Hides = ([DVec3; 3], Option<(DVec3, DVec3)>);

/// What a view of `m` shows, for a check by rays in the model and not by the drawing's own
/// code: what hides, and the edges, sketch lines and cut outlines a section leaves.
struct InModel {
    tris: Vec<Hides>,
    edges: Vec<[DVec3; 2]>,
}

impl InModel {
    fn of(m: &Model) -> InModel {
        let cut = m
            .sections()
            .first()
            .map(|(id, s)| (*id, (s.origin, s.normal)));
        let keep = cut.map(|(_, keep)| keep);
        let (mut tris, mut edges) = (Vec::new(), Vec::new());
        for (_, o) in m.objects() {
            let (p, ts, _) = sawhorse_export::solid_triangles(o).unwrap();
            tris.extend(ts.iter().map(|t| (t.map(|i| p[i as usize]), keep)));
            let b = o.brep();
            edges.extend(b.edges().map(|(e, _)| <[DVec3; 2]>::from(b.edge_points(e))));
        }
        let s = m.sketch(1).unwrap();
        for (_, ends) in s.edges() {
            edges.push(ends.map(|v| s.plane().to_world(s.vertex(v).unwrap())));
        }
        if let Some((o, n)) = keep {
            edges.retain_mut(|e| cut_short(e, o, n));
        }
        if let Some((id, _)) = cut {
            let c = m.section_cut(id).unwrap();
            edges.extend(c.outline.iter().map(|e| e.map(|p| c.to_world(p))));
            tris.extend(cap_triangles(m).iter().map(|t| (*t, None)));
        }
        InModel { tris, edges }
    }

    /// Whether `p` is in plain sight from `eye`, looking along `f`, or plainly hidden. `None`:
    /// too close to the outline or the plane of a face to say, or hidden by nothing but what is
    /// nearer the eye than `NEAR`, with no face `by_eye` (see [`InModel::by_eye`]).
    fn in_sight(&self, eye: DVec3, f: DVec3, p: DVec3, by_eye: bool) -> Option<bool> {
        let to = p - eye;
        let fine = 1e-10 * (1.0 + p.abs().max_element());
        let mut plain = true;
        for (t, keep) in &self.tris {
            let n = (t[1] - t[0]).cross(t[2] - t[0]).normalize_or_zero();
            let d = n.dot(t[0] - eye);
            let behind = n.dot(p - t[0]) * d.signum();
            if n == DVec3::ZERO || behind <= fine {
                continue;
            }
            // Where the line of sight meets the plane, how far off, and how far inside.
            let at = eye + to * (d / n.dot(to));
            let z = (at - eye).dot(f);
            let inside = (0..3)
                .map(|k| {
                    let e = t[(k + 1) % 3] - t[k];
                    n.dot(e.cross(at - t[k])) / e.length()
                })
                .chain(keep.map(|(o, n)| (at - o).dot(n)))
                .fold(f64::INFINITY, f64::min);
            let margin = 1e-6 + 2e-4 * z;
            if inside < -margin {
                continue;
            }
            let edge_on = n.dot(to).abs() < 2e-4 * to.length();
            // (A face whose plane the eye is in hides nothing.)
            let hides = z > 1.001 * NEAR || (by_eye && d.abs() > fine);
            if inside > margin && behind > 1e4 * fine && !edge_on && hides {
                return Some(false);
            }
            plain = false;
        }
        plain.then_some(true)
    }

    /// As [`InModel::in_sight`] in a parallel view along `f`: lines of sight run side by side,
    /// and nothing is too near to hide.
    fn in_sight_along(&self, f: DVec3, p: DVec3) -> Option<bool> {
        let fine = 1e-10 * (1.0 + p.abs().max_element());
        let mut plain = true;
        for (t, keep) in &self.tris {
            let n = (t[1] - t[0]).cross(t[2] - t[0]).normalize_or_zero();
            let slope = n.dot(f);
            let behind = n.dot(p - t[0]) * slope.signum();
            if n == DVec3::ZERO || behind <= fine {
                continue;
            }
            // Where the line of sight meets the plane, and how far inside.
            let at = p - f * (n.dot(p - t[0]) / slope);
            let inside = (0..3)
                .map(|k| {
                    let e = t[(k + 1) % 3] - t[k];
                    n.dot(e.cross(at - t[k])) / e.length()
                })
                .chain(keep.map(|(o, n)| (at - o).dot(n)))
                .fold(f64::INFINITY, f64::min);
            // A margin on the drawing: in a face seen almost edge-on it reaches further.
            let margin = 1e2 * fine / slope.abs().max(1e-12);
            if inside < -margin {
                continue;
            }
            if inside > margin && behind > 1e3 * fine && slope.abs() > 2e-4 {
                return Some(false);
            }
            plain = false;
        }
        plain.then_some(true)
    }

    /// Whether a face comes within 1.9 mm of `eye`: then what is nearer than `NEAR` hides (#222).
    /// Looked for at the point of each triangle nearest the eye, when a section leaves it.
    /// (A face in the plane of the section is left or not by rounding, and is not counted.)
    fn by_eye(&self, eye: DVec3) -> bool {
        self.tris.iter().any(|(t, keep)| {
            let n = (t[1] - t[0]).cross(t[2] - t[0]).normalize_or_zero();
            let foot = eye - n * n.dot(eye - t[0]);
            let over = n != DVec3::ZERO
                && (0..3).all(|k| (t[(k + 1) % 3] - t[k]).cross(foot - t[k]).dot(n) >= 0.0);
            let on_side = |k: usize| {
                let (a, e) = (t[k], t[(k + 1) % 3] - t[k]);
                a + e * ((eye - a).dot(e) / e.length_squared()).clamp(0.0, 1.0)
            };
            let nearest = if over {
                foot
            } else {
                let sides = [0, 1, 2].map(on_side);
                let far = |p: &DVec3| p.distance(eye);
                sides
                    .into_iter()
                    .min_by(|p, q| far(p).total_cmp(&far(q)))
                    .unwrap()
            };
            nearest.distance(eye) < 1.9 * NEAR
                && keep.is_none_or(|(o, n)| (nearest - o).dot(n) > 1e-9)
        })
    }

    /// The two for the view `d` is of.
    fn sight(&self, d: &Drawing, p: DVec3, by_eye: bool) -> Option<bool> {
        let [eye, f] = [d.frame.eye, d.frame.forward].map(DVec3::from_array);
        if d.frame.ortho {
            self.in_sight_along(f, p)
        } else {
            self.in_sight(eye, f, p, by_eye)
        }
    }
}

/// Cuts `e` off at the plane through `o`, keeping the side `n` points to; false: none left.
fn cut_short(e: &mut [DVec3; 2], o: DVec3, n: DVec3) -> bool {
    let [a, b] = *e;
    let [da, db] = e.map(|p| (p - o).dot(n));
    if da < 0.0 && db > 0.0 {
        e[0] = a.lerp(b, da / (da - db));
    } else if db < 0.0 && da > 0.0 {
        e[1] = a.lerp(b, da / (da - db));
    }
    da.max(db) > 0.0 && e[0].distance(e[1]) > 1e-6
}

/// Points along `[a, b]`: even in the model, and even on the drawing.
fn along(d: &Drawing, [a, b]: [DVec3; 2]) -> impl Iterator<Item = DVec3> {
    let [za, zb] = [a, b].map(|p| {
        let [e, f] = [d.frame.eye, d.frame.forward].map(DVec3::from_array);
        (p - e).dot(f)
    });
    // In a parallel view the two are one: five more points, closer to `a`.
    let [za, zb] = if d.frame.ortho { [1.0, 3.0] } else { [za, zb] };
    (0..10).map(move |k| {
        let u = (f64::from(k % 5) + 0.5) / 5.0;
        let even_on_drawing = u * za / (zb + u * (za - zb));
        a.lerp(b, if k < 5 { u } else { even_on_drawing })
    })
}

/// Whether a line of `d` runs through the model point `p`, to a tenth of a micrometre and a
/// share of its distance from the origin.
fn is_drawn(d: &Drawing, p: DVec3) -> bool {
    let close = 1e-7 * (1.0 + 0.1 * p.abs().max_element());
    d.lines.iter().any(|l| {
        let [a, b] = [l.a3, l.b3].map(DVec3::from_array);
        let s = ((p - a).dot(b - a) / (b - a).length_squared()).clamp(0.0, 1.0);
        a.lerp(b, s).distance(p) < close
    })
}

/// Counts of points: in plain sight, in plain sight and not drawn, plainly hidden, and
/// plainly hidden and drawn. Every number of the drawing is finite.
fn against_rays(m: &InModel, d: &Drawing) -> [usize; 4] {
    let [eye, f] = [d.frame.eye, d.frame.forward].map(DVec3::from_array);
    let by_eye = !d.frame.ortho && m.by_eye(eye);
    let mut n = [0; 4];
    for e in &m.edges {
        let mut e = *e;
        if !d.frame.ortho && !cut_short(&mut e, eye + f * NEAR * 1.01, f) {
            continue;
        }
        // Shorter than this on the drawing it may be left out.
        let [a, b] = e.map(|p| d.frame.project(p).unwrap().truncate());
        let scale = if d.frame.ortho { 1.0 } else { d.frame.scale };
        if a.distance(b) < 1e-4 * scale {
            continue;
        }
        for p in along(d, e) {
            if m.sight(d, p, by_eye) == Some(true) {
                n[0] += 1;
                n[1] += usize::from(!is_drawn(d, p));
            }
        }
    }
    for l in &d.lines {
        assert!(l.a.iter().chain(&l.b).all(|x| x.is_finite()), "{l:?}");
        assert!(l.a3.iter().chain(&l.b3).all(|x| x.is_finite()), "{l:?}");
        for p in along(d, [l.a3, l.b3].map(DVec3::from_array)) {
            if m.sight(d, p, by_eye) == Some(false) {
                n[3] += 1;
            }
        }
    }
    let hidden = |e: &[DVec3; 2]| {
        let ahead = |p: &DVec3| d.frame.ortho || (*p - eye).dot(f) > NEAR;
        let hid = |p: &DVec3| ahead(p) && m.sight(d, *p, by_eye) == Some(false);
        along(d, *e).filter(hid).count()
    };
    n[2] = m.edges.iter().map(hidden).sum();
    n
}

#[test]
fn issue_217_a_wall_beside_the_eye_keeps_its_edges() {
    // The issue's room and eye, and the same room cut level above the eye. The bottom edge of
    // the wall beside the eye, whole from in front of the eye to the corner.
    let m = furnished(&[]);
    let eye = [1.0, 1.0, 1.2];
    let view = persp(eye, [3.8, 1.0, 1.2]);
    let from = |x: f64| [[x, 0.2, 0.0], [3.8, 0.2, 0.0]].map(DVec3::from_array);
    for (name, m) in [
        ("whole", m.clone()),
        ("cut", cut_by(&m, [0.0, 0.0, 2.0], [0.0, 0.0, -1.0])),
    ] {
        let d = seen(&m, &view);
        let gone = along(&d, from(1.0 + 2.0 * NEAR)).filter(|p| !is_drawn(&d, *p));
        assert_eq!(gone.count(), 0, "{name}");
        let [seen, missing, hidden, shown] = against_rays(&InModel::of(&m), &d);
        assert!(seen >= 80 && hidden >= 40, "{name}: {seen} {hidden}");
        assert_eq!([missing, shown], [0, 0], "{name}");
    }
}

/// Seeded random eyes in rooms, in perspective: every edge in plain sight is drawn and no line
/// that is plainly hidden is, by rays in the model.
#[test]
fn issue_217_random_eyes_in_a_room() {
    let boards = [
        ([0.5, 0.6], [0.4, 0.9, 1.1]),
        ([1.7, 1.2], [0.6, 0.02, 2.0]),
        ([3.0, 0.4], [0.3, 1.5, 0.7]),
    ];
    let mut turned = furnished(&boards[..2]);
    turn(
        &mut turned,
        DVec3::ONE,
        DVec3::new(0.3, -0.5, 0.8).normalize(),
        0.7,
    );
    let mut far = turned.clone();
    let objects = far.objects().iter().map(|(id, _)| *id).collect();
    far.apply(&Op::Transform {
        objects,
        xform: sawhorse_kernel::transform::Xform::translation(DVec3::new(6.2e3, -6.1e3, 1.3e3)),
        nodes: Vec::new(),
    })
    .unwrap();
    let mut lined = furnished(&boards);
    lined
        .apply(&Op::Draw {
            target: sawhorse_kernel::model::DrawTarget::Sketch { sketch: 1 },
            points: vec![[0.3, 2.6, 0.0], [2.9, 2.1, 0.0], [3.6, 2.5, 0.0]],
            closed: false,
            curve: None,
        })
        .unwrap();
    let mut hall = prism_to(
        &corners([0.0, 60.0], [0.0, 40.0]),
        &[&corners([0.3, 59.7], [0.3, 39.7])],
        8.0,
    );
    for at in [[8.0, 5.0], [40.0, 12.0], [55.0, 33.0]] {
        add_board(&mut hall, at, [0.12, 0.3, 0.2]);
    }
    let models = [
        ("room", furnished(&[])),
        ("furnished", furnished(&boards)),
        ("turned", turned),
        ("9 km out", far),
        ("with a sketch", lined),
        ("hall", hall),
    ];
    let mut seed = 0x2545_f491_4f6c_dd1du64;
    let mut unit = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed >> 11) as f64 / (1u64 << 53) as f64
    };
    for (name, m) in &models {
        let whole = InModel::of(m);
        let solid: Vec<[DVec3; 3]> = whole.tris.iter().map(|(t, _)| *t).collect();
        let (lo, hi) = solid
            .iter()
            .flatten()
            .fold((solid[0][0], solid[0][0]), |(lo, hi), p| {
                (lo.min(*p), hi.max(*p))
            });
        let mut n = [0; 4];
        for round in 0..240 {
            let mut v = || DVec3::new(unit(), unit(), unit());
            let (in_box, way, mix, pick, by) = (v(), v() * 2.0 - 1.0, v(), v(), v());
            let tri = |x: f64| solid[(x * solid.len() as f64) as usize];
            // Anywhere in the box, or from 1 m to a hair off a face, or on it.
            let eye = if round % 3 == 0 {
                lo + (hi - lo) * in_box
            } else {
                let t = tri(pick.x);
                let at = t[0].lerp(t[1], mix.x).lerp(t[2], mix.y);
                let off = (t[1] - t[0]).cross(t[2] - t[0]).normalize();
                let far = if round % 8 == 1 {
                    0.0
                } else {
                    10f64.powf(-9.0 * by.x)
                };
                at + off * far
            };
            // Down to 1 um from the eye and no nearer: a drawing's size counts as 1 mm at least,
            // so what is under 0.1 nm on it is left out, and with the target 1 um off that is
            // the ten-thousandth of the scale `against_rays` passes over. Nearer, it is more.
            let target = match round % 4 {
                0 => eye + DVec3::new(way.x.signum(), 0.0, 0.0),
                1 => eye + DVec3::new(0.0, way.y.signum(), 0.0),
                2 => eye + way,
                _ => eye + way.normalize() * 10f64.powf(-6.0 * by.y),
            };
            // Every other one cut: anyhow, or through three corners of the model.
            let cut = (round % 2 == 1).then(|| {
                let c = [pick.y, pick.z, mix.z].map(|x| tri(x)[(x * 1e3) as usize % 3]);
                let across = (c[1] - c[0]).cross(c[2] - c[0]).normalize_or_zero();
                let normal = if round % 4 == 3 || across == DVec3::ZERO {
                    way.normalize()
                } else {
                    across
                };
                // The eye on the side cut away.
                let side = if (c[0] - eye).dot(normal) < 0.0 {
                    -1.0
                } else {
                    1.0
                };
                let m = cut_by(m, c[0].to_array(), (normal * side).to_array());
                (InModel::of(&m), m)
            });
            let (rays, m) = cut.as_ref().map_or((&whole, m), |(r, m)| (r, m));
            let d = seen(m, &persp(eye.to_array(), target.to_array()));
            let got = against_rays(rays, &d);
            assert_eq!(
                [got[1], got[3]],
                [0, 0],
                "{name}, round {round}: not drawn and drawn though hidden, from {eye:?} to \
                 {target:?}, sections {:?}",
                m.sections()
            );
            n = std::array::from_fn(|i| n[i] + got[i]);
        }
        assert!(n[0] > 10_000 && n[2] > 5000, "{name}: {n:?}");
    }
}

#[test]
fn issue_217_a_line_just_behind_a_wall_stays_hidden() {
    // A line up and along behind a wall, an eighth of a micrometre behind for each metre of
    // the wall, from eyes 1 m to 10 um off the wall's plane, beside it and in front of it.
    // The nearer the eye is to the plane, the more edge-on the wall.
    for length in [1.0, 4.0, 10.0] {
        let gap = 1.25e-7 * length;
        let wall = |z: f64, y: f64| [[0.0, y, z], [length, y, z]];
        let mesh = |lines: serde_json::Value| {
            let [a, b] = wall(0.0, 0.0);
            let [d, c] = wall(2.4, 0.0);
            let e = [0.2 * length, gap, 0.4];
            let f = [0.9 * length, gap, 1.9];
            imported(serde_json::json!({
                "positions": [a, b, c, d, e, f],
                "name": "Wall", "faces": [[[0, 1, 2, 3]]],
                "lines": lines,
            }))
        };
        let with = mesh(serde_json::json!([[4, 5]]));
        let mut n = 0;
        for k in 0..=50 {
            let off = 10f64.powf(-f64::from(k) / 10.0);
            for (x, z) in [(-0.5, 1.0), (0.1, 1.3), (0.5 * length, 0.3)] {
                for ahead in [[1.0, 0.0, 0.0], [1.0, 0.3 * off, 0.1], [0.4, off, 0.0]] {
                    let eye = DVec3::new(x, -off, z);
                    let to = eye + DVec3::from_array(ahead);
                    let d = seen(&with, &persp(eye.to_array(), to.to_array()));
                    // The line's own (beside the eye the near plane cuts the wall open).
                    let shows = |l: &&Line| {
                        let ends = [l.a3, l.b3].map(DVec3::from_array);
                        let f = DVec3::from_array(d.frame.forward);
                        ends.iter().all(|p| p.y > 0.5 * gap)
                            && ends.iter().any(|p| (*p - eye).dot(f) > 1.2 * NEAR)
                    };
                    let shown = d.lines.iter().find(shows);
                    assert_eq!(shown, None, "{length} m, eye {off} m off at {x}");
                    n += usize::from(!d.lines.is_empty());
                }
            }
        }
        assert!(n > 400, "{n}");
    }
}

#[test]
fn issue_217_a_short_edge_across_a_hall_is_drawn() {
    // A block 0.1 m long, 35 m off in a hall 60 m long. The walls pass the eye, so that the
    // drawing reaches 770 km to the side.
    let mut m = prism_to(
        &corners([0.0, 60.0], [0.0, 40.0]),
        &[&corners([0.3, 59.7], [0.3, 39.7])],
        8.0,
    );
    add_board(&mut m, [40.0, 20.0], [0.1, 0.1, 0.1]);
    let d = seen(&m, &persp([5.0, 18.0, 1.7], [40.0, 20.0, 1.0]));
    let mut on_block = drawn(&d);
    // In micrometres.
    let lo = [39_900_000, 19_900_000, 0];
    on_block.retain(|l| {
        l.iter()
            .all(|p| (0..3).all(|k| (0..=300_000).contains(&(p[k] - lo[k]))))
    });
    on_block.dedup(); // the sketch under it
    // Seen from above and beside a corner: three faces, nine edges.
    assert_eq!(on_block.len(), 9, "{on_block:?}");
}

#[test]
fn issue_217_eyes_on_the_model_and_targets_on_the_eye() {
    // On corners, edges and faces, in their planes, at a target as near as 0.1 pm:
    // drawn, in finite numbers, with nothing hidden showing.
    let m = furnished(&[([1.7, 1.2], [0.6, 0.02, 2.0])]);
    let rays = InModel::of(&m);
    let spots = [
        [0.2, 0.2, 0.0],
        [3.8, 2.8, 2.4],
        [2.0, 0.2, 2.4],
        [0.2, 1.1, 1.3],
        [1.7, 1.2, 1.0],
        [2.0, 1.22, 2.0],
        [1.0, 1.2, 1.0],
        [2.3, 0.7, 2.4],
    ];
    let ways = [
        [1.0, 0.0, 0.0],
        [-1.0, 0.0, 0.0],
        [0.0, 1.0, 0.0],
        [0.0, -1.0, 0.0],
        [0.6, 0.7, -0.2],
        [-0.8, 0.3, 0.4],
    ];
    let (mut n, mut tiny) = ([0; 4], 0);
    for spot in spots.map(DVec3::from_array) {
        for way in ways.map(DVec3::from_array) {
            for near in [1.0, 1e-3, 1e-5, 1e-13] {
                for off in [0.0, 1e-15, 1e-9, 1e-4] {
                    let eye = spot + DVec3::new(off, -off, off);
                    let Ok(d) = draw(
                        &m,
                        &persp(eye.to_array(), (eye + way * near).to_array()),
                        &DrawOptions::default(),
                    ) else {
                        panic!("{eye:?} {way:?} {near}");
                    };
                    let got = against_rays(&rays, &d);
                    // A target a tenth of a picometre off makes a drawing finer than the
                    // tolerances: next to nothing hidden shows there, and all is finite.
                    if near > 1e-9 {
                        assert_eq!([got[1], got[3]], [0, 0], "{eye:?} {way:?} {near}");
                    }
                    tiny += got[3];
                    n = std::array::from_fn(|i| n[i] + got[i]);
                }
            }
        }
    }
    assert!(n[0] > 20_000 && n[2] > 20_000, "{n:?}");
    assert!(tiny < 100, "{tiny}");
}

#[test]
fn issue_217_a_tilted_cut_across_a_flat_face_keeps_its_edges() {
    // The top at 0.3 is flat and in several triangles. The cut line across it has a corner at
    // every joint, and the cut face a triangle with three of those in a line, but for rounding:
    // the plane solved for that one from the drawing hid the line. All of the model is in
    // front of the eye.
    let m = cut_by(
        &golden("face_edits"),
        [0.67, 0.402, 0.201],
        [-0.6, -0.5, -0.3],
    );
    let d = seen(
        &m,
        &persp([1.37898, 0.56809, 0.82893], [0.42396, 0.25438, 0.12719]),
    );
    let [a, b] = [[0.9555, 0.0, 0.3], [0.4555, 0.6, 0.3]].map(DVec3::from_array);
    let third = [a, a.lerp(b, 1.0 / 3.0)];
    for (name, e) in [("the first third", third), ("the whole", [a, b])] {
        let gone = along(&d, e).filter(|p| !is_drawn(&d, *p)).count();
        assert_eq!(gone, 0, "{name}");
    }
    let [seen, missing, hidden, shown] = against_rays(&InModel::of(&m), &d);
    assert!(seen >= 200 && hidden >= 40, "{seen} {hidden}");
    assert_eq!([missing, shown], [0, 0]);
}

#[test]
fn issue_217_a_needle_keeps_its_own_edges() {
    // Triangles 4 m long and a few micrometres high, turned every way: the plane through such
    // corners misses them by nanometres, far more than rounding does.
    let mut n = 0;
    for k in 0..200 {
        let k = f64::from(k);
        let way = DVec3::new((k * 1.7).sin(), (k * 2.3).cos(), (k * 0.9).sin()).normalize();
        let side = way.any_orthonormal_vector();
        let at = DVec3::new(1.3, 0.7, 0.4);
        let (far, tip) = (at + way * 4.0, at + way * 2.7 + side * 4e-6);
        let m = imported(serde_json::json!({
            "name": "Needle",
            "positions": [at.to_array(), far.to_array(), tip.to_array()],
            "faces": [[[0, 1, 2]]],
        }));
        let eye = at + way * 0.3 + way.cross(side) * 0.05 + side * 0.02;
        let d = seen(&m, &persp(eye.to_array(), (eye + way).to_array()));
        let z = |t: f64| eye + way * t;
        let ahead = [z(0.1), z(3.6)].map(|p| at + way * (p - at).dot(way));
        for p in along(&d, ahead) {
            assert!(is_drawn(&d, p), "{k}: {p}");
            n += 1;
        }
    }
    assert_eq!(n, 2000);
}

#[test]
fn issue_217_a_cut_through_corners_keeps_every_edge() {
    // A cut through corners of a solid turned every way misses them by rounding, and leaves
    // slivers of its triangles too thin to have a direction. The eye in the plane of a face
    // sees needles too, with edges in line with them.
    let mut m = furnished(&[([1.7, 1.2], [0.6, 0.3, 2.0])]);
    let axis = DVec3::new(0.3, -0.5, 0.8).normalize();
    turn(&mut m, DVec3::ONE, axis, 0.7);
    let solid: Vec<[DVec3; 3]> = InModel::of(&m).tris.iter().map(|(t, _)| *t).collect();
    let mut seed = 0x6311_d7c3_c19a_a739u64;
    let mut pick = move |n: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed >> 11) as usize % n
    };
    let mut n = [0; 4];
    for round in 0..1500 {
        let mut corner = || solid[pick(solid.len())][pick(3)];
        let c = [corner(), corner(), corner()];
        let normal = (c[1] - c[0]).cross(c[2] - c[0]).normalize_or_zero();
        if normal == DVec3::ZERO {
            continue;
        }
        let mut share = || pick(1000) as f64 / 500.0 - 1.0;
        let (a, b, z) = (share(), share(), share());
        // The eye in the plane of a face, or anywhere in the room.
        let eye = if round % 2 == 0 {
            let t = solid[pick(solid.len())];
            t[0] + (t[1] - t[0]) * a + (t[2] - t[0]) * b
        } else {
            let at = DVec3::new(2.0 + 1.7 * a, 1.5 + 1.2 * b, 1.2 + 1.1 * z);
            DVec3::ONE + glam::DQuat::from_axis_angle(axis, 0.7) * (at - DVec3::ONE)
        };
        let side = if (c[0] - eye).dot(normal) < 0.0 {
            -1.0
        } else {
            1.0
        };
        let m = cut_by(&m, c[0].to_array(), (normal * side).to_array());
        let d = seen(
            &m,
            &persp(eye.to_array(), (eye + DVec3::new(b, z, 0.3 * a)).to_array()),
        );
        let got = against_rays(&InModel::of(&m), &d);
        assert_eq!(
            [got[1], got[3]],
            [0, 0],
            "round {round}: not drawn and drawn though hidden, from {eye:?}, {:?}",
            m.sections()
        );
        n = std::array::from_fn(|i| n[i] + got[i]);
    }
    assert!(n[0] > 100_000 && n[2] > 50_000, "{n:?}");
}

#[test]
fn issue_217_views_with_nothing_near_the_eye_draw_as_before() {
    // The drawings' hashes on main at `57d5c7b`, before the change, hidden lines too.
    let want = [
        ("cutlist", ["d4b79211374e85fe", "171420dcfbcad565"]),
        ("follow_me", ["ca114a412dc375fc", "4e213012866b2abe"]),
        ("import_mixed", ["cd35fbce347a2506", "6bfaed15fc5752ec"]),
        ("section", ["49a8cda4961fb10d", "8652a7f7af524815"]),
        ("transforms", ["ce105a6955938c8f", "21cc433b8b4cf350"]),
    ];
    let hidden = DrawOptions { hidden: true };
    let got = want.map(|(name, _)| {
        let m = golden(name);
        let views = [
            persp([-2.1, -3.4, 2.3], [0.4, 0.2, 0.6]),
            persp([3.7, 2.2, 0.4], [0.3, 0.3, 0.8]),
        ];
        (name, views.map(|v| draw(&m, &v, &hidden).unwrap().hash))
    });
    assert_eq!(
        got.each_ref()
            .map(|(n, h)| (*n, h.each_ref().map(|h| h.as_str()))),
        want
    );
}

// #221: the same needles in parallel views.

/// A parallel scene camera looking along `f` at `at`.
fn parallel(at: DVec3, f: DVec3) -> ViewSource {
    ViewSource::Camera {
        camera: CameraSpec {
            eye: (at - f * 3.0).to_array(),
            target: at.to_array(),
            up: [0.0, 0.0, 1.0],
            parallel: true,
            fov: 35.0,
        },
    }
}

const SEVEN: [StdView; 7] = [
    StdView::Front,
    StdView::Back,
    StdView::Left,
    StdView::Right,
    StdView::Top,
    StdView::Bottom,
    StdView::Iso,
];

/// Seeded numbers: `unit` in [0, 1), `below` a whole number, `way` a direction.
struct Dice(u64);

impl Dice {
    fn unit(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn below(&mut self, n: usize) -> usize {
        (self.unit() * n as f64) as usize
    }
    fn way(&mut self) -> DVec3 {
        loop {
            let v = DVec3::new(self.unit(), self.unit(), self.unit()) * 2.0 - 1.0;
            if (0.1..1.0).contains(&v.length()) {
                return v.normalize();
            }
        }
    }
}

/// The issue's two cuts, and the line each makes across a flat face.
fn issue_221_cuts() -> [(&'static str, Model, [DVec3; 2]); 2] {
    let line = |a, b| [a, b].map(DVec3::from_array);
    [
        (
            "the board",
            cut_by(
                &board([0.0, 0.0], [0.6, 0.4, 0.3]),
                [0.3, 0.2, 0.15],
                [-0.8, 0.9, -0.4],
            ),
            line([0.6, 0.4, 0.0], [0.15, 0.0, 0.0]),
        ),
        (
            "face_edits",
            cut_by(
                &golden("face_edits"),
                [0.67, 0.402, 0.201],
                [-0.6, -0.5, -0.3],
            ),
            line([0.9555, 0.0, 0.3], [0.4555, 0.6, 0.3]),
        ),
    ]
}

/// How many of 100 points along `[a, b]` no line of `d` runs through.
fn gone(d: &Drawing, [a, b]: [DVec3; 2]) -> usize {
    (0..100)
        .map(|k| a.lerp(b, (f64::from(k) + 0.5) / 100.0))
        .filter(|p| !is_drawn(d, *p))
        .count()
}

#[test]
fn issue_221_a_tilted_cut_across_a_flat_face_is_drawn_whole() {
    for (name, m, line) in issue_221_cuts() {
        let rays = InModel::of(&m);
        // Isometric, and a scene's parallel camera the same way and near it.
        let (iso, _) = StdView::Iso.axes();
        let mut views = vec![("Iso".to_string(), std(StdView::Iso))];
        for by in [[0.0, 0.0, 0.0], [0.05, 0.0, 0.02], [-0.1, 0.07, 0.0]] {
            let f = (iso + DVec3::from_array(by)).normalize();
            views.push((format!("Iso and {by:?}"), parallel(line[0], f)));
        }
        for (view, source) in &views {
            assert_eq!(gone(&seen(&m, source), line), 0, "{name}, {view}");
        }
        // All seven views, against lines of sight.
        views.extend(SEVEN.map(|v| (format!("{v:?}"), std(v))));
        let mut n = [0; 4];
        for (view, source) in &views {
            let got = against_rays(&rays, &seen(&m, source));
            assert_eq!([got[1], got[3]], [0, 0], "{name}, {view}");
            n = std::array::from_fn(|i| n[i] + got[i]);
        }
        assert!(n[0] > 500 && n[2] > 50, "{name}: {n:?}");
    }
}

#[test]
fn issue_221_a_section_view_on_a_sheet_draws_the_cut_whole() {
    use sawhorse_kernel::sheets::ItemKind;
    for (name, mut m, line) in issue_221_cuts() {
        // A scene with the section, looking isometrically, placed on a sheet.
        let (f, _) = StdView::Iso.axes();
        let scene: Op = serde_json::from_value(serde_json::json!({
            "op": "add_scene",
            "scene": {
                "name": "Section", "eye": (line[0] - f * 3.0).to_array(),
                "target": line[0].to_array(), "up": [0.0, 0.0, 1.0], "fov": 35.0,
                "parallel": true, "sections": {"active": [m.sections().first().unwrap().0]},
            },
        }))
        .unwrap();
        m.apply(&scene).unwrap();
        let view: ItemKind = serde_json::from_value(serde_json::json!({
            "kind": "viewport", "rect": [0.0, 0.0, 0.2, 0.2],
            "source": {"from": "scene", "name": "Section"},
            "scale": {"kind": "ratio", "paper": 1.0, "model": 10.0},
        }))
        .unwrap();
        let (d, info) = sawhorse_export::sheet::viewport_drawing(&m, &view, 1).unwrap();
        assert_eq!(info.problem, None);
        assert_eq!(gone(&d, line), 0, "{name}");
    }
}

/// Models with flat faces of many triangles, whole and turned out of square.
fn issue_221_models() -> Vec<(&'static str, Model)> {
    let axis = DVec3::new(0.3, -0.5, 0.8).normalize();
    let turned = |mut m: Model| {
        turn(&mut m, DVec3::ONE, axis, 0.7);
        m
    };
    let furnished = furnished(&[
        ([0.5, 0.6], [0.4, 0.9, 1.1]),
        ([1.7, 1.2], [0.6, 0.02, 2.0]),
    ]);
    vec![
        ("board", board([0.0, 0.0], [0.6, 0.4, 0.3])),
        ("board turned", turned(board([0.0, 0.0], [0.6, 0.4, 0.3]))),
        ("face_edits", golden("face_edits")),
        ("offset", golden("offset")),
        ("push_boss", golden("push_boss")),
        ("comb", comb()),
        ("comb turned", turned(comb())),
        ("room turned", turned(furnished.clone())),
        ("room", furnished),
    ]
}

/// A slab with ten slots, their bottoms in one line: its top and bottom have triangles with
/// three corners in a line.
fn comb() -> Model {
    comb_of(1.0)
}

fn comb_of(size: f64) -> Model {
    let mut outer = vec![[0.0, 0.0], [2.0, 0.0]];
    for k in (0..10).map(f64::from).rev() {
        let (x, top) = (0.2 * k, 1.0 + 0.03 * k);
        outer.extend([
            [x + 0.2, top],
            [x + 0.1, top],
            [x + 0.1, 0.4],
            [x + 0.02, 0.4],
        ]);
    }
    outer.push([0.0, 0.5]);
    let outer: Vec<_> = outer.iter().map(|p| p.map(|x| x * size)).collect();
    prism_to(&outer, &[], 0.35 * size)
}

/// 508 seeded random cuts, 477 of them tilted (the others go through corners in one plane square
/// to an axis), in four random parallel views each: every edge in plain sight is drawn and no
/// line that is plainly hidden is, by rays in the model.
#[test]
fn issue_221_random_tilted_cuts_in_parallel_views() {
    let mut dice = Dice(0x2545_f491_4f6c_dd1d);
    for (name, m) in issue_221_models() {
        let solid: Vec<[DVec3; 3]> = InModel::of(&m).tris.iter().map(|(t, _)| *t).collect();
        let (lo, hi) = solid
            .iter()
            .flatten()
            .fold((solid[0][0], solid[0][0]), |(lo, hi), p| {
                (lo.min(*p), hi.max(*p))
            });
        let mut n = [0; 4];
        for round in 0..60 {
            let mut corner = || solid[dice.below(solid.len())][dice.below(3)];
            let c = [corner(), corner(), corner()];
            let across = (c[1] - c[0]).cross(c[2] - c[0]).normalize_or_zero();
            let share = DVec3::new(dice.unit(), dice.unit(), dice.unit());
            let (origin, normal) = match round % 3 {
                0 => (lo + (hi - lo) * share, dice.way()),
                1 => (c[0], dice.way()),
                _ if across == DVec3::ZERO => continue,
                _ => (c[0], across),
            };
            let cut = cut_by(&m, origin.to_array(), normal.to_array());
            let rays = InModel::of(&cut);
            for k in 0..4 {
                let f = dice.way();
                let source = if k % 2 == 0 || f.z.abs() > 0.99 {
                    std(SEVEN[dice.below(7)])
                } else {
                    parallel(lo, f)
                };
                let got = against_rays(&rays, &seen(&cut, &source));
                assert_eq!(
                    [got[1], got[3]],
                    [0, 0],
                    "{name}, round {round}: not drawn and drawn though hidden, {source:?}, {:?}",
                    cut.sections()
                );
                n = std::array::from_fn(|i| n[i] + got[i]);
            }
        }
        assert!(n[0] > 5000 && n[2] > 1000, "{name}: {n:?}");
    }
}

#[test]
fn issue_221_a_solid_s_own_flat_face_keeps_its_edges() {
    // No section: turned out of square, the slab's top has triangles with three corners in a
    // line but for rounding, as a cut face has.
    let mut m = comb();
    let axis = DVec3::new(0.3, -0.5, 0.8).normalize();
    turn(&mut m, DVec3::ONE, axis, 0.7);
    let rays = InModel::of(&m);
    let mut dice = Dice(0x6311_d7c3_c19a_a739);
    let ways = (0..60).map(|_| dice.way()).filter(|f| f.z.abs() < 0.99);
    let views = SEVEN.map(std).into_iter();
    let mut n = [0; 4];
    for source in views.chain(ways.map(|f| parallel(DVec3::ONE, f))) {
        let got = against_rays(&rays, &seen(&m, &source));
        assert_eq!([got[1], got[3]], [0, 0], "{source:?}");
        n = std::array::from_fn(|i| n[i] + got[i]);
    }
    assert!(n[0] > 10_000 && n[2] > 5000, "{n:?}");
}

#[test]
fn issue_221_a_needle_keeps_its_own_edges_and_what_is_past_its_tip() {
    // Imported triangles 4 m long, a tenth of a nanometre to a tenth of a millimetre high (the
    // importer leaves out what is thinner), no section.
    let mut dice = Dice(0x9e37_79b9_7f4a_7c15);
    for high in [1e-10, 1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4] {
        for _ in 0..40 {
            let at = DVec3::new(1.3, 0.7, 0.4);
            let way = dice.way();
            let side = way.any_orthonormal_vector();
            let f = (way.cross(dice.way()).normalize() + way * dice.unit()).normalize();
            if f.z.abs() > 0.99 {
                continue;
            }
            let (far, mid) = (at + way * 4.0, at + way * 2.7 + side * high);
            // A line half a metre behind it and in line with it on the drawing, from beside it
            // to 2 m past its tip.
            let past = |s: f64| at + way * s + f * 0.5;
            let corners = [at, far, mid, past(3.0), past(6.0)].map(|p| p.to_array());
            let m = imported(serde_json::json!({
                "name": "Needle",
                "positions": corners,
                "faces": [[[0, 1, 2]]],
                "lines": [[3, 4]],
            }));
            let d = seen(&m, &parallel(at, f));
            assert_eq!(gone(&d, [at, far]), 0, "{high} high, its edge: {way} {f}");
            // The plane is found for a triangle 40,000 times as long as high, and it hides within
            // the tolerance of its outline: a hair past the tip.
            assert_eq!(
                gone(&d, [4.01, 6.0].map(past)),
                0,
                "{high} high, past: {way} {f}"
            );
        }
    }
}

#[test]
fn issue_221_a_needle_seen_almost_end_on() {
    // 4 m long and 4 cm on the drawing: 10,000 times its height there, but in the model a million
    // times, and that makes it a needle. Of a line behind it and in line with it, the
    // 20 micrometres past its tip are drawn, but for the length that is left out anyway.
    let mut dice = Dice(0x2127_599b_f432_5c37);
    let mut n = 0;
    for _ in 0..80 {
        let at = DVec3::new(1.3, 0.7, 0.4);
        let way = dice.way();
        let side = way.any_orthonormal_vector();
        let f = (way + way.cross(side) * 0.01).normalize();
        if f.z.abs() > 0.99 {
            continue;
        }
        let (far, mid) = (at + way * 4.0, at + way + side * 4e-6);
        let on = (way - f * way.dot(f)).normalize();
        let past = [-1e-3, 2e-5].map(|s| far + on * s + f * 0.5);
        let corners = [at, far, mid, past[0], past[1]].map(|p| p.to_array());
        let m = imported(serde_json::json!({
            "name": "Needle",
            "positions": corners,
            "faces": [[[0, 1, 2]]],
            "lines": [[3, 4]],
        }));
        let d = seen(&m, &parallel(at, f));
        let drawn = |l: &&Line| (DVec3::from_array(l.a3) - far).dot(f) > 0.4;
        let long: f64 = d.lines.iter().filter(drawn).map(on_paper).sum();
        assert!((1.95e-5..2.05e-5).contains(&long), "{way} {f}: {long:e}");
        n += 1;
    }
    assert!(n > 60, "{n}");
}

/// How long a line is on the drawing.
fn on_paper(l: &Line) -> f64 {
    DVec2::from_array(l.a).distance(DVec2::from_array(l.b))
}

#[test]
fn issue_221_far_from_the_origin_along_the_view() {
    // The slab at a hundredth of its size, turned and cut, then the same 9 km off along the
    // view: small numbers on the drawing, large ones in the model, and it is those that round.
    // No line drawn at the origin is lost there, and none shows that is hidden by a face more than
    // 10 micrometres in front of it, but for pieces shorter than that.
    let mut dice = Dice(0x94d0_49bb_1331_11eb);
    let mut n = 0;
    for round in 0..400 {
        let mut m = comb_of(0.01);
        turn(&mut m, DVec3::ZERO, dice.way(), 6.0 * dice.unit());
        let (p, _, _) = sawhorse_export::solid_triangles(m.objects()[0].1).unwrap();
        let at = p[dice.below(p.len())].lerp(p[dice.below(p.len())], 0.4);
        let normal = dice.way();
        let f = dice.way();
        if f.z.abs() > 0.99 {
            continue;
        }
        let drawn = |by: DVec3| {
            let mut m = m.clone();
            let objects = m.objects().iter().map(|(id, _)| *id).collect();
            m.apply(&Op::Transform {
                objects,
                xform: sawhorse_kernel::transform::Xform::translation(by),
                nodes: Vec::new(),
            })
            .unwrap();
            let m = cut_by(&m, (at + by).to_array(), normal.to_array());
            let d = seen(&m, &parallel(by, f));
            (InModel::of(&m), d)
        };
        let ((rays, near), (_, far)) = (drawn(DVec3::ZERO), drawn(f * 9000.0));
        let [long, long_far] = [&near, &far].map(|d| d.lines.iter().map(on_paper).sum::<f64>());
        assert!(
            long_far > long - 1e-5,
            "round {round}: {long} m of line, {long_far} m far off, {f}"
        );
        for l in far.lines.iter().filter(|l| on_paper(l) > 1e-5) {
            let [a, b] = [l.a3, l.b3].map(|p| DVec3::from_array(p) - f * 9000.0);
            for s in [0.1, 0.5, 0.9] {
                let sight = rays.in_sight_along(f, a.lerp(b, s) - f * 1e-5);
                assert_ne!(sight, Some(false), "round {round}: {l:?}, {f}");
            }
        }
        n += usize::from(long > 0.05);
    }
    assert!(n > 200, "{n}");
}

#[test]
fn issue_221_a_needle_still_hides_what_is_behind_it() {
    // A sheet 2 m by 1 m with a strip across it as wide as it says, in two needles. Lines a
    // millimetre behind, along the strip and across it, stay hidden, as before the change: a
    // strip that hid nothing would leave them showing through.
    let mut dice = Dice(0xd1b5_4a32_d192_ed03);
    let mut n = 0;
    for wide in [1e-12, 1e-9, 3e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4] {
        for _ in 0..30 {
            let turn = glam::DQuat::from_axis_angle(dice.way(), 6.0 * dice.unit());
            let p = |x: f64, y: f64, z: f64| (DVec3::ONE + turn * DVec3::new(x, y, z)).to_array();
            let (a, b, behind) = (0.5, 0.5 + wide, -1e-3);
            let m = imported(serde_json::json!({
                "name": "Sheet",
                "positions": [
                    p(0.0, 0.0, 0.0), p(2.0, 0.0, 0.0), p(2.0, a, 0.0), p(0.0, a, 0.0),
                    p(2.0, b, 0.0), p(0.0, b, 0.0), p(2.0, 1.0, 0.0), p(0.0, 1.0, 0.0),
                    p(0.3, 0.2, behind), p(1.7, 0.8, behind),
                    p(0.1, 0.5 * (a + b), behind), p(1.9, 0.5 * (a + b), behind),
                ],
                "faces": [[[0, 1, 2]], [[0, 2, 3]], [[3, 2, 4]], [[3, 4, 5]], [[5, 4, 6]],
                    [[5, 6, 7]]],
                "lines": [[8, 9], [10, 11]],
            }));
            let lean = DVec3::new(0.1 * dice.unit(), 0.1 * dice.unit(), -1.0).normalize();
            let f = turn * lean;
            if f.z.abs() > 0.99 {
                continue;
            }
            let at = DVec3::from_array(p(0.0, 0.0, 0.0));
            let d = seen(&m, &parallel(at, f));
            let back = turn * DVec3::Z;
            let shows = |l: &&Line| {
                let ends = [l.a3, l.b3].map(DVec3::from_array);
                ends.iter().all(|q| (*q - at).dot(back) < 0.5 * behind)
            };
            assert_eq!(d.lines.iter().find(shows), None, "{wide} wide, {f}");
            n += 1;
        }
    }
    assert!(n > 200, "{n}");
}

#[test]
fn issue_221_hidden_lines_are_dashed_once() {
    // Also so before the change: with hidden lines asked for, the lines in sight are the same
    // ones, and each edge of the solid is drawn or dashed along all of its length, nowhere twice.
    let mut cuts: Vec<(&str, Model)> = issue_221_cuts().map(|(n, m, _)| (n, m)).into();
    let mut dice = Dice(0xbf58_476d_1ce4_e5b9);
    for name in ["offset", "push_boss"] {
        for _ in 0..6 {
            let m = golden(name);
            let (p, _, _) = sawhorse_export::solid_triangles(m.objects()[0].1).unwrap();
            let at = p[dice.below(p.len())].lerp(p[dice.below(p.len())], 0.4);
            cuts.push((name, cut_by(&m, at.to_array(), dice.way().to_array())));
        }
    }
    for (name, m) in &cuts {
        for view in SEVEN {
            let with = draw(m, &std(view), &DrawOptions { hidden: true }).unwrap();
            let mut in_sight = with.lines.clone();
            in_sight.retain(|l| l.kind != LineKind::Hidden);
            assert_eq!(in_sight, seen(m, &std(view)).lines, "{name}, {view:?}");
            for e in 0..with.edges.len() {
                let mut parts: Vec<[f64; 2]> = with
                    .lines
                    .iter()
                    .filter_map(|l| l.src.filter(|s| s.edge == e))
                    .map(|s| [s.ta.min(s.tb), s.ta.max(s.tb)])
                    .collect();
                parts.sort_by(|a, b| a[0].total_cmp(&b[0]));
                for w in parts.windows(2) {
                    let gap = w[1][0] - w[0][1];
                    assert!(gap.abs() < 1e-5, "{name}, {view:?}, edge {e}: {parts:?}");
                }
            }
        }
    }
}

#[test]
fn issue_221_views_with_no_section_or_a_level_one_draw_as_before() {
    // The drawings' hashes on `4a172d5`, before the change, hidden lines too: as it is from
    // the front and isometric, and cut level from above.
    let want = [
        (
            "cutlist",
            ["b6a8bddb58551781", "ead65ebf7628ab2e", "e4f7a496ef8c7070"],
        ),
        (
            "face_edits",
            ["4e6bd352fa3a68aa", "ad59e89eb69137c5", "d7ae3f16408da8ab"],
        ),
        (
            "follow_me",
            ["fd338af521d066e5", "0a79fd4d40179d57", "b538c79969678e55"],
        ),
        (
            "import_mixed",
            ["7dfa2e8e175c20ba", "9fe8c0bc4faedbdb", "9fe8c0bc4faedbdb"],
        ),
        (
            "push_tilted_boolean",
            ["43126022d9d9da36", "1dac71801dd55147", "5f209e37aaa53a45"],
        ),
    ];
    let hidden = DrawOptions { hidden: true };
    let got = want.map(|(name, _)| {
        let m = golden(name);
        let cut = cut_by(&m, [0.1, 0.1, 0.2], [0.0, 0.0, -1.0]);
        let views = [
            (&m, StdView::Front),
            (&m, StdView::Iso),
            (&cut, StdView::Iso),
        ];
        (
            name,
            views.map(|(m, v)| draw(m, &std(v), &hidden).unwrap().hash),
        )
    });
    assert_eq!(
        got.each_ref()
            .map(|(n, h)| (*n, h.each_ref().map(|h| h.as_str()))),
        want
    );
}

#[test]
fn issue_221_perspective_views_of_needles_draw_as_before() {
    // The drawings' hashes on `4a172d5`: the slab turned, from eyes where a bound taken for
    // the one of a parallel view shows.
    let mut m = comb();
    let axis = DVec3::new(0.3, -0.5, 0.8).normalize();
    turn(&mut m, DVec3::ONE, axis, 0.7);
    let views = [
        persp(
            [1.4470141376148944, 2.558748191855055, 1.3530941845373747],
            [1.526758623532229, 0.6757302037403616, -0.21087175441391104],
        ),
        persp(
            [0.3288588723198424, -1.8176994531311605, -0.664220510269734],
            [0.6190275167964594, 0.5272666230779919, -0.1388636792800887],
        ),
        persp(
            [0.8051683334212196, 1.5941160232142193, 0.8186299234403565],
            [1.9539530910904945, -0.1126150395961579, -0.3507325699852445],
        ),
    ];
    assert_eq!(
        views.map(|v| seen(&m, &v).hash),
        ["97290df04171e597", "952a1da762df6755", "bb806e2b9cd8ba6a"]
    );
}

// ---- a perspective view from among the model, fitted to its frame (#216) -----------------

/// A view not to scale in the frame `rect` (paper metres), as a viewport item's JSON, and what
/// a test changes in it.
fn viewport_of(source: serde_json::Value, rect: [f64; 4]) -> serde_json::Value {
    serde_json::json!({
        "kind": "viewport", "rect": rect, "source": source, "scale": {"kind": "nts"},
    })
}

/// A perspective camera with the vertical field of view `fov`, as a viewport's source.
fn camera(eye: [f64; 3], target: [f64; 3], fov: f64) -> serde_json::Value {
    serde_json::json!({"from": "camera", "camera": {
        "eye": eye, "target": target, "up": [0.0, 0.0, 1.0], "parallel": false, "fov": fov,
    }})
}

fn placed(m: &Model, item: &serde_json::Value) -> (Drawing, ViewportInfo) {
    let item = serde_json::from_value(item.clone()).unwrap();
    let (d, info) = viewport_drawing(m, &item, 1).unwrap();
    assert_eq!(info.problem, None);
    (d, info)
}

/// The scale and the centre that fit all of `d` in `rect`.
fn fit_of_all(d: &Drawing, rect: [f64; 4]) -> (f64, [f64; 2]) {
    fit_of(d.bounds.unwrap(), rect)
}

fn fit_of(b: [f64; 4], rect: [f64; 4]) -> (f64, [f64; 2]) {
    let by = (rect[2] / (b[2] - b[0])).min(rect[3] / (b[3] - b[1]));
    (0.92 * by, [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0])
}

fn assert_fit(info: &ViewportInfo, want: (f64, [f64; 2]), what: &str) {
    let (factor, centre) = want;
    assert!(
        (info.factor / factor - 1.0).abs() < 1e-9,
        "{what}: {info:?}"
    );
    for k in 0..2 {
        let off = (info.centre[k] - centre[k]) * info.factor;
        assert!(off.abs() < 1e-9, "{what}: {info:?}, not {centre:?}");
    }
}

/// A letter sheet's view, 180 mm by 130 mm.
const FRAME: [f64; 4] = [0.03, 0.03, 0.18, 0.13];

/// What the lines cover of the picture of a camera 2.8 m from the far wall, half way up the
/// room and across it, looking straight at it with a field of view of 60 degrees, in a frame
/// `shape` times as wide as it is high.
fn seen_in_room(shape: f64) -> [f64; 4] {
    let high = 2.8 * 30f64.to_radians().tan();
    let wide = high * shape;
    // The far wall reaches 1.3 m to each side and 1.2 m up and down, and the lines beside the
    // eye run on from its corners until they leave the picture. Where the corners are out of
    // it, its top and its foot are all there is to see.
    let (wide, high) = if wide < 1.3 {
        (wide, 1.2)
    } else {
        (wide.min(high * 1.3 / 1.2), high.min(wide * 1.2 / 1.3))
    };
    [-wide, -high, wide, high]
}

#[test]
fn issue_216_from_inside_a_room_the_view_shows_what_the_camera_sees() {
    // The far wall, 2.6 m by 2.4 m and 2.8 m off. The camera sees 3.23 m of height there.
    let m = furnished(&[]);
    let (eye, target) = ([1.0, 1.5, 1.2], [3.8, 1.5, 1.2]);
    let (d, info) = placed(&m, &viewport_of(camera(eye, target, 60.0), FRAME));
    // The lines beside the eye still reach kilometres out, in the drawing and its bounds.
    let b = d.bounds.unwrap();
    assert!(b[0] < -1000.0 && b[2] > 1000.0, "{b:?}");
    let far = [[3.8, 2.8, 0.0], [3.8, 0.2, 2.4]].map(|p| {
        let p = info.model_to_paper(DVec3::from_array(p)).unwrap();
        assert!((FRAME[0]..FRAME[0] + FRAME[2]).contains(&p.x), "{p}");
        assert!((FRAME[1]..FRAME[1] + FRAME[3]).contains(&p.y), "{p}");
        p
    });
    let (wide, high) = ((far[1].x - far[0].x).abs(), (far[1].y - far[0].y).abs());
    assert!(wide > 0.09 && high > 0.08, "{wide} by {high} m on paper");
    assert_fit(
        &info,
        fit_of(seen_in_room(FRAME[2] / FRAME[3]), FRAME),
        "room",
    );
}

#[test]
fn issue_216_a_wide_frame_shows_more_to_the_sides_and_a_tall_one_less() {
    let m = furnished(&[]);
    let source = camera([1.0, 1.5, 1.2], [3.8, 1.5, 1.2], 60.0);
    for (w, h) in [
        (0.25, 0.01),
        (0.25, 0.05),
        (0.1, 0.1),
        (0.05, 0.2),
        (0.01, 0.2),
    ] {
        let rect = [0.01, 0.01, w, h];
        let (_, info) = placed(&m, &viewport_of(source.clone(), rect));
        assert_fit(
            &info,
            fit_of(seen_in_room(w / h), rect),
            &format!("{w} by {h}"),
        );
    }
}

#[test]
fn issue_216_only_what_the_lines_cover_is_fitted() {
    // Close to the far wall and looking at its foot, a little down: one line across the
    // picture, and nothing above it.
    let m = furnished(&[]);
    let rect = [0.0, 0.0, 0.1, 0.1];
    let source = camera([3.3, 1.5, 0.1], [3.8, 1.5, 0.1], 40.0);
    let (d, info) = placed(&m, &viewport_of(source, rect));
    let half = 0.5 * 20f64.to_radians().tan();
    assert_fit(&info, fit_of([-half, -0.1, half, -0.1], rect), "the foot");
    // So it runs over the middle of the frame, to 4 mm from each side.
    let foot = info.model_to_paper(DVec3::new(3.8, 1.5, 0.0)).unwrap();
    assert!(foot.distance(DVec2::new(0.05, 0.05)) < 1e-9, "{foot}");
    assert!(d.bounds.unwrap()[2] > 100.0);
}

#[test]
fn issue_216_looking_steeply_down_into_a_room() {
    // 80 degrees down, from 0.2 m under the top of the walls, which run up past the eye, and
    // from well above it, where all of the model is in front.
    let m = furnished(&[([1.7, 1.2], [0.6, 0.5, 0.7])]);
    let f = DVec3::new(10f64.to_radians().sin(), 0.0, -10f64.to_radians().cos());
    for (z, among) in [(2.2, true), (4.0, false)] {
        let eye = DVec3::new(1.8, 1.5, z);
        let target = (eye + f * z).to_array();
        let source = camera(eye.to_array(), target, 75.0);
        let (d, info) = placed(&m, &viewport_of(source, FRAME));
        if among {
            let high = z * 37.5f64.to_radians().tan();
            let wide = high * FRAME[2] / FRAME[3];
            let (by, _) = fit_of([-wide, -high, wide, high], FRAME);
            assert!(info.factor >= by && info.factor < 1.5 * by, "{info:?}");
            let block = info.model_to_paper(DVec3::new(2.0, 1.45, 0.7)).unwrap();
            assert!(
                (FRAME[0]..FRAME[0] + FRAME[2]).contains(&block.x),
                "{block}"
            );
            assert!(
                (FRAME[1]..FRAME[1] + FRAME[3]).contains(&block.y),
                "{block}"
            );
        } else {
            let (factor, centre) = fit_of_all(&d, FRAME);
            assert_eq!((info.factor, info.centre), (factor, centre));
        }
    }
}

#[test]
fn issue_216_with_no_line_in_the_picture_the_view_is_fitted_as_before() {
    // 0.3 m from the middle of a wall, and straight down at the open floor: the edges are all
    // out of the picture. And with the walls cut level, where the cut face goes round the
    // picture and not into it.
    let m = furnished(&[]);
    let blank = camera([3.5, 1.5, 1.2], [3.8, 1.5, 1.2], 35.0);
    let down = camera([2.0, 1.5, 1.2], [2.0, 1.49, 0.2], 35.0);
    let cut = cut_by(&m, [0.0, 0.0, 1.0], [0.0, 0.0, -1.0]);
    let tipped = camera([2.0, 1.5, 1.2], [2.0, 2.0, 0.3], 20.0);
    for (name, m, source) in [
        ("wall", &m, blank),
        ("down", &m, down),
        ("cut", &cut, tipped),
    ] {
        let (d, info) = placed(m, &viewport_of(source, FRAME));
        assert_eq!((info.factor, info.centre), fit_of_all(&d, FRAME), "{name}");
        assert!(d.bounds.unwrap()[2] > 100.0, "{name}");
    }
}

#[test]
fn issue_216_a_cut_beside_the_eye_is_fitted_too() {
    // Looking over the walls, cut level half way up: the faces of the cut pass the eye. And
    // cut upright through the eye: the cut's outline ends in front of it or is left out.
    let m = furnished(&[]);
    let (eye, target) = ([1.0, 1.5, 1.6], [3.8, 1.5, 1.0]);
    let level = cut_by(&m, [0.0, 0.0, 1.2], [0.0, 0.0, -1.0]);
    let upright = cut_by(&m, eye, [0.0, 1.0, 0.0]);
    for (name, m, fills) in [("level", level, 1), ("upright", upright, 0)] {
        let (d, info) = placed(&m, &viewport_of(camera(eye, target, 60.0), FRAME));
        assert_eq!(d.fills.len(), fills, "{name}");
        let high = d.frame.scale * 30f64.to_radians().tan();
        let wide = high * FRAME[2] / FRAME[3];
        let (by, _) = fit_of([-wide, -high, wide, high], FRAME);
        assert!(
            info.factor >= by && info.factor < 3.0 * by,
            "{name}: {info:?}"
        );
        let b = d.bounds.unwrap();
        assert!(b[2] - b[0] > 100.0, "{name}: {b:?}");
    }
}

#[test]
fn issue_216_a_cut_face_that_fills_the_picture_is_fitted_to_the_picture() {
    // Over a slab cut level, looking down at it at 45 degrees: the cut face runs past the eye,
    // and all of its outline is out of the picture.
    let m = level(&board([0.0, 0.0], [6.0, 6.0, 1.0]));
    let source = camera([3.0, 3.0, 1.5], [4.0, 3.0, 0.5], 40.0);
    let (d, info) = placed(&m, &viewport_of(source, FRAME));
    assert_eq!(d.fills.len(), 1);
    let high = 2f64.sqrt() * 20f64.to_radians().tan();
    let wide = high * FRAME[2] / FRAME[3];
    assert_fit(&info, fit_of([-wide, -high, wide, high], FRAME), "slab");
}

#[test]
fn issue_216_a_line_past_the_eye_is_marked_whichever_end_is_behind() {
    let (behind, near, ahead) = ([-1.0, 0.5, 0.2], [0.5, 0.5, 0.2], [3.0, 0.5, 0.2]);
    for (a, b, past_eye) in [
        (behind, ahead, true),
        (ahead, behind, true),
        (near, ahead, false),
        (ahead, near, false),
    ] {
        let m = imported(serde_json::json!({
            "positions": [a, b], "name": "Line", "faces": [], "lines": [[0, 1]],
        }));
        let d = seen(&m, &persp([0.0; 3], [1.0, 0.0, 0.0]));
        assert_eq!((d.lines.len(), d.past_eye), (1, past_eye), "{a:?} {b:?}");
        let d = seen(&m, &parallel(DVec3::ZERO, DVec3::X));
        assert!(!d.past_eye);
    }
}

#[test]
fn issue_216_a_scene_is_fitted_as_its_camera_is() {
    let mut m = furnished(&[]);
    let (eye, target) = ([1.0, 1.1, 1.5], [3.5, 2.2, 1.0]);
    let scene: Op = serde_json::from_value(serde_json::json!({
        "op": "add_scene",
        "scene": {
            "name": "Inside", "eye": eye, "target": target, "up": [0.0, 0.0, 1.0],
            "fov": 50.0, "parallel": false,
        },
    }))
    .unwrap();
    m.apply(&scene).unwrap();
    let of_scene = serde_json::json!({"from": "scene", "name": "Inside"});
    let (a, by_scene) = placed(&m, &viewport_of(of_scene, FRAME));
    let (b, by_camera) = placed(&m, &viewport_of(camera(eye, target, 50.0), FRAME));
    assert_eq!((a, &by_scene), (b, &by_camera));
    assert!(by_scene.factor > 0.02, "{by_scene:?}");
}

#[test]
fn issue_216_a_scale_or_a_centre_of_its_own_stays() {
    let m = furnished(&[]);
    let source = camera([1.0, 1.5, 1.2], [3.8, 1.5, 1.2], 60.0);
    let fitted = viewport_of(source, FRAME);
    let (_, free) = placed(&m, &fitted);
    let mut slid = fitted.clone();
    slid["centre"] = serde_json::json!([0.7, -0.4]);
    let (_, info) = placed(&m, &slid);
    assert_eq!((info.factor, info.centre), (free.factor, [0.7, -0.4]));
    let mut scaled = fitted;
    scaled["scale"] = serde_json::json!({"kind": "ratio", "paper": 1.0, "model": 20.0});
    let (d, info) = placed(&m, &scaled);
    assert!(info.to_scale);
    assert_eq!((info.factor, info.centre), (0.05, fit_of_all(&d, FRAME).1));
}

#[test]
fn issue_216_a_view_with_no_drawn_line_cut_off_at_the_eye_is_fitted_as_before() {
    // All of it in front of the eye, and a field of view that is no camera's.
    let m = furnished(&[]);
    let outside = camera([-3.0, -4.0, 3.0], [2.0, 1.5, 1.0], 35.0);
    let (d, info) = placed(&m, &viewport_of(outside, FRAME));
    assert_eq!((info.factor, info.centre), fit_of_all(&d, FRAME));
    for fov in [-60.0, 0.0, 180.0, 300.0, 400.0] {
        let source = camera([1.0, 1.5, 1.2], [3.8, 1.5, 1.2], fov);
        let (d, info) = placed(&m, &viewport_of(source, FRAME));
        assert_eq!((info.factor, info.centre), fit_of_all(&d, FRAME), "{fov}");
    }
    // A parallel camera has nothing behind it, and is fitted whole from in the room too.
    let mut flat = camera([1.0, 1.5, 1.2], [3.8, 1.5, 1.2], 60.0);
    flat["camera"]["parallel"] = true.into();
    let (d, info) = placed(&m, &viewport_of(flat, FRAME));
    assert_eq!((info.factor, info.centre), fit_of_all(&d, FRAME));
}

// ---- an eye all but touching a wall (#222) ------------------------------------------------

/// The lines of `d` that reach the outside of the room's walls.
fn outside_the_room(d: &Drawing) -> Vec<[[f64; 3]; 2]> {
    let out = |p: [f64; 3]| p[0] < 0.1 || p[0] > 3.9 || p[1] < 0.1 || p[1] > 2.9;
    let lines = d.lines.iter().filter(|l| l.kind != LineKind::Hidden);
    lines
        .filter(|l| out(l.a3) || out(l.b3))
        .map(|l| [l.a3, l.b3])
        .collect()
}

#[test]
fn issue_222_the_far_side_of_a_wall_by_the_eye_stays_hidden() {
    // The issue's room and eye: looking along a wall from 0.01 and 0.1 mm off its inner face,
    // and from nearer and further.
    let m = furnished(&[]);
    let rays = InModel::of(&m);
    for off in [1e-9, 1e-7, 1e-5, 1e-4, 5e-4, 1e-3, 1.9e-3] {
        for (k, ahead) in [[1.0, 0.0, 0.0], [1.0, 0.3, 0.2], [0.8, -0.6, 0.0]]
            .into_iter()
            .enumerate()
        {
            // In the middle of the wall, where its two triangles meet, and off it.
            let eye = [2.0 - 0.3 * k as f64, 0.2 + off, 1.2];
            let target = std::array::from_fn(|k| eye[k] + ahead[k]);
            let d = seen(&m, &persp(eye, target));
            let what = format!("{off} m off, looking along {ahead:?}");
            assert_eq!(outside_the_room(&d), [[[0.0; 3]; 2]; 0], "{what}");
            // The wall's own foot and top, and the far corner, are whole.
            for e in [
                [[2.3, 0.2, 0.0], [3.8, 0.2, 0.0]],
                [[2.3, 0.2, 2.4], [3.8, 0.2, 2.4]],
                [[3.8, 0.2, 0.0], [3.8, 0.2, 2.4]],
            ] {
                let e = e.map(DVec3::from_array);
                assert_eq!(gone(&d, e), 0, "{what}: {e:?}");
            }
            let [seen, missing, hidden, shown] = against_rays(&rays, &d);
            assert!(seen >= 40 && hidden >= 20, "{what}: {seen} {hidden}");
            assert_eq!([missing, shown], [0, 0], "{what}");
        }
    }
}

#[test]
fn issue_222_a_wall_just_in_front_of_the_eye_hides_all_behind_it() {
    // Facing the wall from half a millimetre: all of it is nearer than what is drawn. With
    // hidden lines on, its far side is dashed.
    let m = furnished(&[]);
    let view = persp([2.0, 0.2005, 1.2], [2.0, 0.0, 1.2]);
    let d = seen(&m, &view);
    assert_eq!((d.lines.len(), d.bounds), (0, None), "{:?}", d.lines);
    let d = draw(&m, &view, &DrawOptions { hidden: true }).unwrap();
    assert!(d.lines.len() >= 4);
    assert!(d.lines.iter().all(|l| l.kind == LineKind::Hidden));
}

#[test]
fn issue_222_what_shows_past_the_end_of_the_wall_by_the_eye_is_drawn() {
    // A wall 1 m long with the eye 0.05 mm off its face, looking along it at a block that stands
    // across its way, 2 m past its end.
    let mut m = board([0.0, 0.0], [1.0, 0.1, 2.0]);
    add_board(&mut m, [3.0, -0.3], [0.5, 1.0, 2.0]);
    let d = seen(&m, &persp([0.5, 0.10005, 1.0], [1.5, 0.10005, 1.0]));
    // The foot of the block shows on the eye's side of the wall's face: by 0.2 mm less, since
    // the eye looks a little past it.
    let end = |y0: f64, y1: f64| [[3.0, y0, 0.0], [3.0, y1, 0.0]].map(DVec3::from_array);
    assert_eq!(gone(&d, end(0.1, 0.7)), 0);
    assert_eq!(gone(&d, end(-0.3, 0.0995)), 100);
    let rays = InModel::of(&m);
    let [_, missing, _, shown] = against_rays(&rays, &d);
    assert_eq!([missing, shown], [0, 0]);
}

#[test]
fn issue_222_a_needle_by_the_eye_hides_nothing_past_its_tip() {
    // A triangle 2 m long and 4 micrometres high passing half a millimetre beside the eye, its
    // tip 1 m ahead, and a line across the way, level with the tip, whose end is just past the
    // tip as the eye sees it. A wall that passes the eye on the other side makes the drawing
    // wide, and with it what counts as in line with the triangle.
    let m = imported(serde_json::json!({
        "positions": [
            [-1.0, 5e-4, 0.0], [-0.7, 5e-4, 4e-6], [1.0, 5e-4, 0.0],
            [2.0, 0.0, 0.0], [2.0, 9.9e-4, 0.0],
            [-1.0, -1.0, -1.0], [3.0, -1.0, -1.0], [3.0, -1.0, 1.0], [-1.0, -1.0, 1.0],
        ],
        "name": "Needle", "faces": [[[0, 1, 2]], [[5, 6, 7, 8]]], "lines": [[3, 4]],
    }));
    let d = seen(&m, &persp([0.0; 3], [1.0, 0.0, 0.0]));
    assert_eq!(m.meshes()[0].1.triangles().0.len(), 3);
    assert!(d.bounds.unwrap()[2] > 900.0);
    let line = [[2.0, 9.66e-4, 0.0], [2.0, 9.78e-4, 0.0]].map(DVec3::from_array);
    assert_eq!(gone(&d, line), 0);
}

#[test]
fn issue_222_views_with_nothing_that_near_the_eye_draw_as_before() {
    // The drawings' hashes on `12ae39e`, before the change, hidden lines too: in the room, its
    // walls passing the eye, from 2.1 mm and more off one; and from in front of it all.
    let want = [
        ["87c711bf2dffd15f", "42d8676173a792c9"],
        ["c08a74821cf9ed3d", "51c14443b72fd8c8"],
        ["6b8df9aa56a07c6b", "422d1c6dd5a3ecfa"],
        ["2fe9283ba9395ac6", "6e18d814408acf91"],
        ["70247bb703af34e7", "da951da45a85198b"],
    ];
    let m = furnished(&[([1.7, 1.2], [0.6, 0.5, 0.7])]);
    let hidden = DrawOptions { hidden: true };
    let eyes = [
        [2.0, 0.2021, 1.2],
        [2.0, 0.205, 1.2],
        [2.0, 0.22, 1.2],
        [1.0, 1.5, 1.2],
        [-0.005, 0.1, 1.2],
    ];
    let got = eyes.map(|eye: [f64; 3]| {
        let to = |ahead: [f64; 3]| persp(eye, std::array::from_fn(|k| eye[k] + ahead[k]));
        [to([1.0, 0.0, 0.0]), to([1.0, 0.3, -0.2])].map(|v| draw(&m, &v, &hidden).unwrap().hash)
    });
    assert_eq!(
        got.each_ref().map(|h| h.each_ref().map(|h| h.as_str())),
        want
    );
}
