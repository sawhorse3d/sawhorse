//! Issue 201: a document whose op log was started over ([`Document::compact_log`]) and the
//! replay of that log stay the same document, whatever is done next.
//!
//! The log used to be started over from a copy of the model while the document kept its own,
//! whose region ids and free ids were others, so a later op named something else in the
//! replay; and an Undo to a step from before was logged as an Undo the replay had no step
//! for. Now the document goes on with the model read back, and such an Undo or Redo starts
//! the log over again.
//!
//! Everything here goes through [`Live`], which after every op holds the document against
//! the replay of its log (as JSON text, as the app keeps it): the model hash, the log hash,
//! every id of every kind, the ids new things get next, the open context, and the undo
//! depth against a count of its own.
//!
//! `cargo test --test log_started_over` runs a quick pass of the property test. A long one:
//! `FUZZ_CASES=20000 FUZZ_SEED=1 cargo test --release --test log_started_over -- --ignored`.

use std::collections::BTreeMap;

use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};
use sawhorse_kernel::document::UNDO_DEPTH;
use sawhorse_kernel::ids::to_public;
use sawhorse_kernel::model::Op;
use sawhorse_kernel::nodes::MemberKind;
use sawhorse_kernel::refbatch::{self, NamedBatch};
use sawhorse_kernel::{Document, Model};
use serde_json::{Value, json};

fn op(v: &Value) -> Op {
    serde_json::from_value(v.clone()).unwrap_or_else(|e| panic!("{v}: {e}"))
}

// ---- what the ops of these tests look like -------------------------------------------------

fn rect(x: f64) -> Value {
    json!({"op": "add_rectangle", "sketch": 1, "x": x, "y": 0.0, "w": 1.0, "h": 1.0})
}

fn pull(region: u64) -> Value {
    json!({"op": "extrude", "sketch": 1, "region": region, "distance": 0.5})
}

fn guide(x: f64) -> Value {
    json!({"op": "add_guide", "point": [x, 0.0, 0.0], "dir": null})
}

fn dimension(x: f64) -> Value {
    json!({"op": "add_dimension", "a": [x, 0.0, 0.0], "b": [x + 1.0, 0.0, 0.0], "offset": [0.0, -0.5, 0.0]})
}

fn section(x: f64) -> Value {
    json!({"op": "add_section", "origin": [x, 0.0, 0.0], "normal": [1.0, 0.0, 0.0], "name": format!("Cut {x}")})
}

fn sheet(name: &str) -> Value {
    let setup = sawhorse_kernel::sheets::SheetSetup::named(name);
    json!({"op": "add_sheet", "setup": serde_json::to_value(setup).unwrap()})
}

fn circle(x: f64) -> Value {
    let points: Vec<[f64; 3]> = (0..12)
        .map(|k| std::f64::consts::TAU * f64::from(k) / 12.0)
        .map(|a| [x + 0.3 * a.cos(), 3.0 + 0.3 * a.sin(), 0.0])
        .collect();
    json!({"op": "draw", "target": {"on": "sketch", "sketch": 1}, "points": points, "closed": true, "curve": {"kind": "circle", "centre": [x, 3.0, 0.0]}})
}

/// A square drawn on a level plane of its own: a new sketch.
fn on_plane(z: f64) -> Value {
    json!({"op": "draw", "target": {"on": "plane", "origin": [0, 0, z], "normal": [0, 0, 1]}, "points": [[0, 0, z], [1, 0, z], [1, 1, z], [0, 1, z]], "closed": true})
}

/// A box in one op (`open`: without its top, so it comes in as a mesh).
fn import(x: f64, open: bool) -> Value {
    let p = |a: f64, b: f64, c: f64| json!([x + a, 6.0 + b, c]);
    let mut faces = json!([
        [[0, 3, 2, 1]],
        [[0, 1, 5, 4]],
        [[1, 2, 6, 5]],
        [[2, 3, 7, 6]],
        [[3, 0, 4, 7]]
    ]);
    if !open {
        faces.as_array_mut().unwrap().push(json!([[4, 5, 6, 7]]));
    }
    json!({"op": "import", "items": [{"name": format!("At {x}"), "merge_coplanar": false, "faces": faces,
        "positions": [p(0., 0., 0.), p(1., 0., 0.), p(1., 1., 0.), p(0., 1., 0.), p(0., 0., 1.), p(1., 0., 1.), p(1., 1., 1.), p(0., 1., 1.)]}]})
}

fn boxed(x: f64) -> Value {
    import(x, false)
}

fn group(object: u64) -> Value {
    json!({"op": "make_group", "items": [{"object": object}], "name": format!("Group {object}")})
}

fn component(object: u64) -> Value {
    json!({"op": "make_component", "items": [{"object": object}], "name": format!("Part {object}")})
}

/// An image of one colour, always under the same path.
fn oak(colour: [u8; 3]) -> Value {
    let data = sawhorse_kernel::testing::tiny_png(2, 2, colour);
    let (path, mime) = ("assets/oak.png".into(), "image/png".into());
    serde_json::to_value(Op::AddTexture { path, mime, data }).unwrap()
}

/// An op that takes away the thing `id` of a kind.
fn gone(op: &str, key: &str, id: u64) -> Value {
    json!({"op": op, key: id})
}

fn erase_region(region: u64) -> Value {
    json!({"op": "erase_region", "sketch": 1, "region": region})
}

// ---- the document held against its replay --------------------------------------------------

/// Every id an op can name, by kind, with what it names.
fn names(m: &Model) -> BTreeMap<String, Vec<(u64, String)>> {
    let mut out: BTreeMap<String, Vec<(u64, String)>> = BTreeMap::new();
    let mut put =
        |kind: String, id: u64, what: String| out.entry(kind).or_default().push((id, what));
    for (id, s) in m.sketches() {
        put("sketch".into(), id, format!("{:?}", s.plane().origin));
        for (region, r) in s.all_regions() {
            let what = format!("{:?} {}", s.region_rings(r), r.consumed);
            put(format!("region of sketch {id}"), to_public(region), what);
        }
        for (curve, c) in s.curves() {
            put(format!("curve of sketch {id}"), curve, format!("{c:?}"));
        }
    }
    for (id, o) in m.objects() {
        put("object".into(), id, format!("{:?}", o.bounds()));
        put("display number".into(), o.number(), id.to_string());
        let p = o.brep().to_polys();
        for f in &p.faces {
            let corners: Vec<_> = f.outer.iter().map(|&i| p.points[i]).collect();
            let face = f.id.unwrap_or(0);
            put(format!("face of object {id}"), face, format!("{corners:?}"));
        }
        for (curve, c) in o.curves() {
            put(format!("rim of object {id}"), *curve, format!("{c:?}"));
        }
    }
    for (id, x) in m.meshes() {
        put("mesh".into(), id, x.name.clone());
    }
    for (id, n) in m.nodes() {
        put("node".into(), id, format!("{:?} {:?}", n.name, n.xform));
    }
    for (id, d) in m.definitions() {
        let slots: Vec<_> = d.members.keys().collect();
        put("definition".into(), id, format!("{} {slots:?}", d.name));
    }
    for (id, g) in m.guides() {
        put("guide".into(), id, format!("{:?}", g.point));
    }
    for (id, d) in m.dimensions() {
        put("dimension".into(), id, format!("{:?}", d.a));
    }
    for (id, x) in m.sections() {
        put("section".into(), id, x.name.clone());
    }
    for (id, s) in m.sheets() {
        put("sheet".into(), id, s.setup.name.clone());
    }
    out
}

/// The ids `m` gives to one, then another, new thing of each kind.
fn next_ids(m: &Model) -> BTreeMap<String, Vec<(u64, String)>> {
    let mut m = m.clone();
    // In the model itself, whatever group is open.
    let _ = m.apply(&op(&json!({"op": "leave_context"})));
    for x in [500.0, 510.0] {
        let before: Vec<u64> = m.objects().iter().map(|(id, _)| *id).collect();
        for v in [
            rect(x),
            circle(x),
            on_plane(x),
            boxed(x),
            boxed(x + 3.0),
            import(x + 6.0, true),
            guide(x),
            dimension(x),
            section(x),
            sheet(&format!("Sheet {x}")),
        ] {
            // Refused in both alike, or the names differ below.
            let _ = m.apply(&op(&v));
        }
        let new: Vec<u64> = m
            .objects()
            .iter()
            .map(|(id, _)| *id)
            .filter(|id| !before.contains(id))
            .collect();
        for (k, id) in new.into_iter().enumerate() {
            let _ = m.apply(&op(&if k == 0 { group(id) } else { component(id) }));
        }
    }
    names(&m)
}

/// A document, held against the replay of its log after everything done to it.
struct Live {
    d: Document,
    /// How many undo and redo steps are older than the log, counted here.
    older: (usize, usize),
    /// Steps of the log the document has forgotten ([`Document::clear_history`] is not
    /// logged, so the replay can still undo them).
    forgotten: (usize, usize),
    /// Whether the ids of new things are compared too, after every op.
    thorough: bool,
}

impl Live {
    fn new() -> Live {
        Live {
            d: Document::with_ground_sketch(),
            older: (0, 0),
            forgotten: (0, 0),
            thorough: true,
        }
    }

    /// The log replayed from its JSON text.
    fn replayed(&self) -> Document {
        let text = serde_json::to_string(self.d.log()).unwrap();
        let ops: Vec<Op> = serde_json::from_str(&text).unwrap();
        Document::replay(&ops)
            .unwrap_or_else(|(i, e)| panic!("op {i} of {} refused: {e}", ops.len()))
    }

    fn check(&self, what: &str) {
        let (d, r) = (&self.d, self.replayed());
        assert_eq!(r.hash(), d.hash(), "{what}: the model");
        assert_eq!(r.log_hash(), d.log_hash(), "{what}: the log");
        assert_eq!(names(r.model()), names(d.model()), "{what}: the ids");
        assert_eq!(
            r.model().context(),
            d.model().context(),
            "{what}: the open group"
        );
        let ((undo, redo), more) = (d.depth(), self.forgotten);
        let expected = (undo - self.older.0 + more.0, redo - self.older.1 + more.1);
        assert_eq!(r.depth(), expected, "{what}: the undo depth");
        if self.thorough {
            assert_eq!(
                next_ids(r.model()),
                next_ids(d.model()),
                "{what}: the next ids"
            );
        }
    }

    /// Start the log over: the model, its undo and redo stay.
    fn start_over(&mut self) {
        let (hash, depth, n) = (self.d.hash(), self.d.depth(), self.d.compactions());
        assert!(self.d.compact_log(), "the model reads back");
        assert_eq!((self.d.hash(), self.d.depth()), (hash, depth));
        assert_eq!((self.d.log().len(), self.d.compactions()), (1, n + 1));
        self.older = depth;
        self.forgotten = (0, 0);
        self.check("just started over");
    }

    fn forget(&mut self) {
        let ((undo, redo), older) = (self.d.depth(), self.older);
        self.forgotten.0 += undo - older.0;
        self.forgotten.1 += redo - older.1;
        self.d.clear_history();
        self.older = (0, 0);
        self.check("forgotten");
    }

    /// One op, or a plugin's batch, as `f` does it; false when refused.
    fn act(&mut self, what: &str, f: impl FnOnce(&mut Document) -> bool) -> bool {
        let (hash, log, depth, n) = (
            self.d.hash(),
            self.d.log_hash(),
            self.d.depth(),
            self.d.compactions(),
        );
        let ids = names(self.d.model());
        // An Undo or Redo of a step older than the log, and nothing else, starts it over.
        let over = match what {
            "undo" => depth.0 > 0 && depth.0 <= self.older.0,
            "redo" => depth.1 > 0 && depth.1 <= self.older.1,
            _ => false,
        };
        if !f(&mut self.d) {
            assert_eq!(
                (
                    self.d.hash(),
                    self.d.log_hash(),
                    self.d.depth(),
                    self.d.compactions()
                ),
                (hash, log, depth, n),
                "{what}, refused"
            );
            assert_eq!(names(self.d.model()), ids, "{what}, refused");
            return false;
        }
        let now = self.d.depth();
        assert_eq!(
            self.d.compactions() - n,
            u64::from(over),
            "{what}: started over"
        );
        match what {
            _ if over => {
                (self.older, self.forgotten) = (now, (0, 0));
                assert_eq!(self.d.log().len(), 1);
            }
            "undo" => {}
            // Navigation keeps both stacks.
            _ if now == depth => {}
            _ => {
                // One step went on top; what the limits dropped came off the bottom.
                self.older.0 = self.older.0.saturating_sub(depth.0 + 1 - now.0);
                if what != "redo" {
                    (self.older.1, self.forgotten.1) = (0, 0);
                }
            }
        }
        self.check(what);
        true
    }

    fn try_op(&mut self, v: &Value) -> bool {
        let o = op(v);
        self.act(v["op"].as_str().unwrap(), |d| d.apply(&o).is_ok())
    }

    fn go(&mut self, v: &Value) {
        assert!(self.try_op(v), "{v} refused");
    }

    fn undo(&mut self) -> bool {
        self.try_op(&json!({"op": "undo"}))
    }

    fn redo(&mut self) -> bool {
        self.try_op(&json!({"op": "redo"}))
    }

    fn plugin(&mut self, ops: Vec<Value>) -> bool {
        let batch = NamedBatch {
            name: "Plugin".into(),
            ops,
        };
        self.act("plugin", |d| refbatch::apply(d, &batch).is_ok())
    }

    /// Undo to the bottom, redo to the top, each step as the live document had it.
    fn down_and_up(&mut self) {
        let mut seen = vec![self.d.hash()];
        while self.undo() {
            seen.push(self.d.hash());
        }
        while seen.len() > 1 {
            assert_eq!(self.d.hash(), seen.pop().unwrap());
            assert!(self.redo());
        }
        assert_eq!(self.d.hash(), seen[0]);
    }
}

fn after(steps: &[Value]) -> Live {
    let mut l = Live::new();
    for s in steps {
        l.go(s);
    }
    l
}

// ---- Undo and Redo around it ---------------------------------------------------------------

/// Every way to go back and forth over the place where the log was started over: U undo, R
/// redo, G a new guide, before and after it.
#[test]
fn undo_and_redo_past_the_place_the_log_was_started_over() {
    for (before, then) in [
        ("", "U"),
        ("", "UG"),
        ("", "UU"),
        ("", "UUG"),
        ("", "UR"),
        ("", "URG"),
        ("", "UUR"),
        ("", "UURR"),
        ("", "URURUURR"),
        ("", "GU"),
        ("", "GUR"),
        ("", "GUU"),
        ("", "GUUG"),
        ("", "GUUU"),
        ("", "GUUURRR"),
        ("", "GGUUURRRGU"),
        ("U", "R"),
        ("U", "RG"),
        ("U", "RURU"),
        ("UU", "R"),
        ("UU", "RR"),
        ("UU", "RRGUUU"),
        ("U", "U"),
        ("U", "G"),
        ("U", "GU"),
        ("U", "GURUU"),
    ] {
        let mut l = after(&[rect(0.0), pull(1)]);
        let mut guides = 0.0;
        let mut step = |l: &mut Live, c: char| match c {
            'U' => assert!(l.undo(), "{before}|{then}"),
            'R' => assert!(l.redo(), "{before}|{then}"),
            _ => {
                guides += 1.0;
                l.go(&guide(guides));
            }
        };
        before.chars().for_each(|c| step(&mut l, c));
        l.start_over();
        then.chars().for_each(|c| step(&mut l, c));
        l.down_and_up();
    }
}

/// The ids kept and the ids given next, for every kind: nothing deleted, the first, the last,
/// and the last then the first of three.
#[test]
fn every_id_is_the_replays_after_the_log_was_started_over() {
    struct Kind {
        name: &'static str,
        make: Vec<Value>,
        first: Value,
        last: Value,
    }
    let three = |f: &dyn Fn(f64) -> Value| [0.0, 2.0, 4.0].map(f).to_vec();
    let boxes = || [0.0, 2.0, 4.0].map(boxed).to_vec();
    let kind = |name, make: Vec<Value>, op: &str, key: &str| Kind {
        name,
        make,
        first: gone(op, key, 1),
        last: gone(op, key, 3),
    };
    let mut in_groups = boxes();
    for g in 1..4 {
        in_groups.extend([
            group(g),
            json!({"op": "set_context", "node": g}),
            on_plane(10.0 * g as f64),
            json!({"op": "leave_context"}),
        ]);
    }
    let with = |mut v: Vec<Value>, more: [Value; 3]| {
        v.extend(more);
        v
    };
    let print = |x: f64| json!({"op": "imprint", "object": 1, "face": 2, "points": [[x, 6.1, 1.0], [x + 0.1, 6.1, 1.0], [x + 0.1, 6.2, 1.0], [x, 6.2, 1.0]]});
    // Its top (4 5 6 7) is face 2 when listed second, as the imprints below want it.
    let mut lid = boxed(0.0);
    lid["items"][0]["faces"]
        .as_array_mut()
        .unwrap()
        .rotate_right(1);
    lid["items"][0]["faces"].as_array_mut().unwrap().swap(0, 1);
    for k in [
        kind("guide", three(&guide), "erase_guide", "guide"),
        kind(
            "dimension",
            three(&dimension),
            "erase_dimension",
            "dimension",
        ),
        kind("object", boxes(), "delete_object", "object"),
        kind("mesh", three(&|x| import(x, true)), "delete_mesh", "mesh"),
        kind("section", three(&section), "delete_section", "section"),
        kind(
            "sheet",
            three(&|x| sheet(&x.to_string())),
            "delete_sheet",
            "sheet",
        ),
        kind(
            "group",
            with(boxes(), [1, 2, 3].map(group)),
            "explode",
            "node",
        ),
        kind(
            "component",
            with(boxes(), [1, 2, 3].map(component)),
            "delete_node",
            "node",
        ),
        kind("sketch", in_groups, "delete_node", "node"),
        Kind {
            name: "region",
            make: three(&rect),
            first: erase_region(1),
            last: erase_region(3),
        },
        Kind {
            name: "curve",
            make: three(&circle),
            first: json!({"op": "erase_curve", "sketch": 1, "curve": 1}),
            last: json!({"op": "erase_curve", "sketch": 1, "curve": 3}),
        },
        Kind {
            name: "face",
            make: with(vec![lid], [0.1, 0.3, 0.5].map(print)),
            first: json!({"op": "erase_face", "object": 1, "face": 7}),
            last: json!({"op": "erase_face", "object": 1, "face": 9}),
        },
    ] {
        for take in [
            vec![],
            vec![&k.first],
            vec![&k.last],
            vec![&k.last, &k.first],
        ] {
            println!("{}, {} deleted", k.name, take.len());
            let mut l = after(&k.make);
            for v in take {
                l.go(v);
            }
            l.start_over();
            l.down_and_up();
        }
    }
}

/// Three rectangles, one pulled, and nothing deleted: the pull took a region away, so the
/// ones left had other numbers in the replay, and pulling the second pulled the third there.
#[test]
fn a_pull_after_it_raises_the_same_board_in_the_replay() {
    for erase in [false, true] {
        let mut l = after(&[rect(0.0), rect(2.0), rect(4.0)]);
        l.go(&if erase { erase_region(1) } else { pull(1) });
        l.start_over();
        let regions: Vec<u64> = names(l.d.model())["region of sketch 1"]
            .iter()
            .map(|r| r.0)
            .collect();
        for r in regions {
            l.try_op(&pull(r));
        }
        assert_eq!(l.d.model().objects().len(), if erase { 2 } else { 3 });
        l.down_and_up();
    }
}

/// Started over after each step of a document with something of everything, then undone to
/// the bottom, redone to the top, and worked on.
#[test]
fn started_over_after_every_step_of_a_mixed_document() {
    let steps = [
        rect(0.0),
        rect(2.0),
        rect(4.0),
        pull(1),
        guide(1.0),
        boxed(0.0),
        boxed(2.0),
        circle(8.0),
        json!({"op": "erase_guide", "guide": 1}),
        group(2),
        json!({"op": "set_context", "node": 1}),
        on_plane(3.0),
        json!({"op": "leave_context"}),
        erase_region(2),
        component(3),
        json!({"op": "rename", "item": {"object": 1}, "name": "Shelf"}),
        section(0.25),
        json!({"op": "delete_object", "object": 1}),
        import(4.0, true),
        json!({"op": "delete_node", "node": 1}),
        sheet("Plan"),
        dimension(3.0),
        boxed(9.0),
        rect(12.0),
    ];
    for k in 0..=steps.len() {
        println!("started over after {k} steps");
        let mut l = Live::new();
        l.thorough = false;
        for s in &steps[..k] {
            l.go(s);
        }
        l.thorough = true;
        l.start_over();
        l.down_and_up();
        // Whatever group was open: the first of these is drawn on the ground.
        l.try_op(&json!({"op": "leave_context"}));
        for s in [rect(20.0), boxed(20.0), guide(20.0), circle(22.0)] {
            l.go(&s);
        }
        // A second and a third time, with steps to undo and to redo on both sides.
        l.undo();
        l.start_over();
        l.go(&boxed(23.0));
        l.start_over();
        l.down_and_up();
    }
}

/// The two counts of older steps through everything that takes steps away: the depth limit,
/// a forgotten history, a plugin's batch, and an edit after an Undo.
#[test]
fn the_history_limits_and_a_new_edit_keep_the_count_of_older_steps() {
    // The oldest steps fall off the bottom, first some of those older than the log, then all.
    for more in [3, UNDO_DEPTH - 1, UNDO_DEPTH, UNDO_DEPTH + 3] {
        let mut l = Live::new();
        l.thorough = false;
        // Not through `go`: a replay for each would take most of the time.
        for x in 0..UNDO_DEPTH - 2 {
            l.d.apply(&op(&guide(x as f64))).unwrap();
        }
        l.start_over();
        for x in 0..more {
            l.d.apply(&op(&guide(1000.0 + x as f64))).unwrap();
        }
        l.older.0 = (UNDO_DEPTH - 2).min(UNDO_DEPTH.saturating_sub(more));
        l.check("filled up");
        assert_eq!(l.d.depth(), (UNDO_DEPTH, 0));
        // To just above the first older step, over it, and back.
        for _ in 0..more.min(UNDO_DEPTH) - 2 {
            l.d.undo().unwrap();
        }
        assert_eq!(l.d.compactions(), 1, "{more}");
        let past = l.older.0.min(2);
        for _ in 0..4 {
            l.undo();
        }
        assert_eq!(l.d.compactions(), 1 + past as u64, "{more}");
        for _ in 0..4 {
            l.redo();
        }
    }
    // Forgotten: the next steps are the log's own.
    let mut l = after(&[rect(0.0), rect(2.0), rect(4.0)]);
    l.undo();
    l.start_over();
    l.forget();
    l.go(&guide(1.0));
    l.go(&guide(2.0));
    l.down_and_up();
    assert_eq!(l.d.compactions(), 1, "each of those was in the log");
    // A plugin's batch, and an edit, each clear the redo steps, the older ones with them.
    for plugin in [true, false] {
        let mut l = after(&[rect(0.0), rect(2.0), rect(4.0)]);
        l.undo();
        l.undo();
        l.start_over();
        if plugin {
            assert!(l.plugin(vec![rect(6.0), json!({"op": "extrude", "sketch": 1, "region": {"$ref": 0, "path": "regions.0"}, "distance": 0.25})]));
        } else {
            l.go(&rect(6.0));
        }
        assert!(l.undo());
        assert!(l.redo());
        assert_eq!(
            (l.d.compactions(), l.d.log().len()),
            (1, 4),
            "in the log, not older"
        );
        l.down_and_up();
    }
}

/// Each step gone back to is read back whole, but what is the same in it and in the one it
/// takes the place of is held once: a model of big imports would not fit a second time, let
/// alone once for every Undo.
#[test]
fn steps_read_back_share_what_is_the_same_in_them() {
    let mut l = after(&[boxed(0.0), boxed(3.0), import(6.0, true), component(2)]);
    l.go(&oak([200, 150, 90]));
    for x in 0..4 {
        l.go(&guide(f64::from(x)));
    }
    /// Solids, meshes, the solids of definitions and images, in that order.
    fn shared(a: &Model, b: &Model) -> Vec<bool> {
        let mut out = Vec::new();
        for (a, b) in a.objects().iter().zip(b.objects()) {
            out.push(a.1.brep().shares_with(b.1.brep()));
        }
        for (a, b) in a.meshes().iter().zip(b.meshes()) {
            out.push(a.1.shares_with(b.1));
        }
        for (a, b) in a.definitions().iter().zip(b.definitions()) {
            for (a, b) in a.1.members.values().zip(b.1.members.values()) {
                let (MemberKind::Solid(a), MemberKind::Solid(b)) = (&a.kind, &b.kind) else {
                    panic!("a solid");
                };
                out.push(a.brep().shares_with(b.brep()));
            }
        }
        for (a, b) in a.textures().values().zip(b.textures().values()) {
            out.push(std::sync::Arc::ptr_eq(&a.data, &b.data));
        }
        out
    }
    let before = l.d.model().clone();
    l.start_over();
    // (Solids read back are marked as such, so they are not the ones made here.)
    assert_eq!(
        shared(&before, l.d.model()),
        [false, false, true, false, true]
    );
    for back in [true, true, true, true, false, false, false, false] {
        let last = l.d.model().clone();
        assert!(if back { l.undo() } else { l.redo() });
        assert_eq!(shared(&last, l.d.model()), [true; 5]);
    }
    // The solid an edit changed is its own; the rest is shared across it.
    l.go(&json!({"op": "push_pull", "object": 1, "face": 6, "distance": 0.5}));
    l.start_over();
    let last = l.d.model().clone();
    assert!(l.undo());
    assert_eq!(shared(&last, l.d.model()), [false, true, true, true, true]);
}

/// And only what is the same: a mesh, a component's mesh or solid, or an image that a step
/// changed under the id (or path) it had is, at each step gone back to, the one of that step.
#[test]
fn a_step_read_back_has_its_own_mesh_component_and_image() {
    let up = json!({"linear": [[1, 0, 0], [0, 1, 0], [0, 0, 1]], "translation": [0, 0, 0.5]});
    let moved = |node: u64| json!({"op": "transform", "nodes": [node], "xform": up});
    let open = |node: u64| json!({"op": "set_context", "node": node});
    let loose = json!({"op": "group_loose"});
    // What is made, then the one step that changes it.
    let cases = [
        ("a mesh", vec![import(0.0, true), loose.clone()], moved(1)),
        (
            "a component's mesh",
            vec![
                import(0.0, true),
                import(3.0, true),
                loose,
                json!({"op": "make_component", "items": [{"node": 1}, {"node": 2}], "name": "Part"}),
                open(3),
            ],
            moved(1),
        ),
        (
            "a component's solid",
            vec![boxed(0.0), component(1), open(1)],
            json!({"op": "push_pull", "object": 1, "face": 6, "distance": 0.5}),
        ),
        ("an image", vec![oak([200, 150, 90])], oak([90, 60, 30])),
    ];
    for (what, made, change) in cases {
        let mut l = after(&made);
        let text = |l: &Live| serde_json::to_string(&l.d.model().snapshot()).unwrap();
        let mut steps = vec![text(&l)];
        // The change, then a step that leaves it as it is.
        for v in [change, guide(9.0)] {
            l.go(&v);
            steps.push(text(&l));
        }
        assert_ne!(steps[0], steps[1], "{what}");
        l.start_over();
        for k in [1, 0] {
            assert!(l.d.undo().is_ok());
            assert!(text(&l) == steps[k], "{what}, back at step {k}");
        }
        for k in [1, 2] {
            assert!(l.d.redo().is_ok());
            assert!(text(&l) == steps[k], "{what}, forward at step {k}");
        }
    }
}

/// A refused op leaves the document alone, next to where the log was started over too.
#[test]
fn a_refused_op_changes_nothing() {
    let mut l = after(&[rect(0.0)]);
    l.start_over();
    for bad in [
        pull(9),
        gone("delete_object", "object", 9),
        json!({"op": "redo"}),
    ] {
        assert!(!l.try_op(&bad), "{bad}");
    }
    assert!(!l.plugin(vec![rect(3.0), pull(9)]));
    assert!(l.undo());
    assert!(!l.undo(), "the ground sketch stays");
}

// ---- random sequences ----------------------------------------------------------------------

#[derive(Debug, Clone)]
enum Act {
    Rect(i8),
    Pull(u8),
    EraseRegion(u8),
    Box(i8),
    Mesh(i8),
    Circle(i8),
    Guide(i8),
    EraseGuide(u8),
    Section(i8),
    DeleteObject(u8),
    Group(u8),
    Component(u8),
    Explode(u8),
    DeleteNode(u8),
    Open(u8),
    Leave,
    Plugin(i8),
    Refused,
    Undo(u8),
    Redo(u8),
    Forget,
    StartOver,
}

fn act() -> impl Strategy<Value = Act> {
    prop_oneof![
        5 => any::<i8>().prop_map(Act::Rect),
        5 => any::<u8>().prop_map(Act::Pull),
        2 => any::<u8>().prop_map(Act::EraseRegion),
        3 => any::<i8>().prop_map(Act::Box),
        1 => any::<i8>().prop_map(Act::Mesh),
        2 => any::<i8>().prop_map(Act::Circle),
        2 => any::<i8>().prop_map(Act::Guide),
        1 => any::<u8>().prop_map(Act::EraseGuide),
        1 => any::<i8>().prop_map(Act::Section),
        3 => any::<u8>().prop_map(Act::DeleteObject),
        2 => any::<u8>().prop_map(Act::Group),
        2 => any::<u8>().prop_map(Act::Component),
        1 => any::<u8>().prop_map(Act::Explode),
        1 => any::<u8>().prop_map(Act::DeleteNode),
        2 => any::<u8>().prop_map(Act::Open),
        1 => Just(Act::Leave),
        2 => any::<i8>().prop_map(Act::Plugin),
        1 => Just(Act::Refused),
        8 => (1u8..5).prop_map(Act::Undo),
        6 => (1u8..5).prop_map(Act::Redo),
        1 => Just(Act::Forget),
        5 => Just(Act::StartOver),
    ]
}

fn run(cases: u32, seed: u64, most: usize) {
    let config = Config {
        cases,
        failure_persistence: None,
        ..Config::default()
    };
    let mut bytes = [0u8; 32];
    bytes[..8].copy_from_slice(&seed.to_le_bytes());
    let rng = TestRng::from_seed(RngAlgorithm::ChaCha, &bytes);
    // Ops taken, and the times the log was started over by hand and by an Undo or Redo.
    let seen = std::cell::Cell::new([0u64; 3]);
    let result = TestRunner::new_with_rng(config, rng).run(&prop::collection::vec(act(), 4..most), |acts| {
        let mut l = Live::new();
        let (mut taken, mut by_hand) = (0, 0);
        for (i, a) in acts.iter().enumerate() {
            l.thorough = i % 4 == 0;
            // The `k`-th thing of a kind, or one that is not there.
            let pick = |kind: &str, k: u8| {
                let all = names(l.d.model());
                let ids: Vec<u64> = all.get(kind).into_iter().flatten().map(|r| r.0).collect();
                if ids.is_empty() { 99 } else { ids[k as usize % ids.len()] }
            };
            let v = match a {
                Act::Rect(x) => rect(f64::from(*x) * 0.5),
                Act::Pull(k) => pull(pick("region of sketch 1", *k)),
                Act::EraseRegion(k) => erase_region(pick("region of sketch 1", *k)),
                Act::Box(x) => boxed(f64::from(*x)),
                Act::Mesh(x) => import(f64::from(*x), true),
                Act::Circle(x) => circle(f64::from(*x)),
                Act::Guide(x) => guide(f64::from(*x)),
                Act::EraseGuide(k) => gone("erase_guide", "guide", pick("guide", *k)),
                Act::Section(x) => section(f64::from(*x)),
                Act::DeleteObject(k) => gone("delete_object", "object", pick("object", *k)),
                Act::Group(k) => group(pick("object", *k)),
                Act::Component(k) => component(pick("object", *k)),
                Act::Explode(k) => gone("explode", "node", pick("node", *k)),
                Act::DeleteNode(k) => gone("delete_node", "node", pick("node", *k)),
                Act::Open(k) => gone("set_context", "node", pick("node", *k)),
                Act::Leave => json!({"op": "leave_context"}),
                Act::Refused => gone("delete_object", "object", 1 << 40),
                Act::Undo(n) | Act::Redo(n) => {
                    for _ in 0..*n {
                        taken += u64::from(if matches!(a, Act::Undo(_)) { l.undo() } else { l.redo() });
                    }
                    continue;
                }
                Act::Plugin(x) => {
                    let pulled = json!({"op": "extrude", "sketch": 1, "region": {"$ref": 0, "path": "regions.0"}, "distance": 0.25});
                    taken += u64::from(l.plugin(vec![rect(f64::from(*x) * 0.5), pulled]));
                    continue;
                }
                Act::Forget => {
                    l.forget();
                    continue;
                }
                Act::StartOver => {
                    l.start_over();
                    by_hand += 1;
                    continue;
                }
            };
            taken += u64::from(l.try_op(&v));
        }
        l.down_and_up();
        let [a, b, c] = seen.get();
        seen.set([a + taken, b + by_hand, c + l.d.compactions() - by_hand]);
        Ok(())
    });
    let [taken, by_hand, by_undo] = seen.get();
    println!(
        "{cases} documents, {taken} ops; the log started over {by_hand} times by hand, {by_undo} by an Undo or Redo"
    );
    if let Err(e) = result {
        panic!("{e}");
    }
    assert!(taken > 0 && by_hand > 0 && by_undo > 0);
}

#[test]
fn random_documents_stay_the_same_as_their_replay() {
    run(48, 201, 24);
}

/// The long run: FUZZ_CASES sets the case count, FUZZ_SEED a deterministic seed.
#[test]
#[ignore]
fn long_random_documents() {
    let env = |k: &str| std::env::var(k).ok().and_then(|v| v.parse::<u64>().ok());
    run(
        env("FUZZ_CASES").unwrap_or(20_000) as u32,
        env("FUZZ_SEED").unwrap_or(1),
        40,
    );
}
