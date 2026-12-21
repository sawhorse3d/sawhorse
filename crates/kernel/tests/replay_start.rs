//! Issue 199: a document rebuilt from its op log has nothing to undo below its start.
//!
//! Three things start a document: the ground sketch (inch), the ground sketch and the metric
//! set's reset (metric), and the `restore` of an opened file or a compacted log. In a live
//! document none of them can be undone. A replay used to leave them on the undo stack, so
//! after Restore unsaved work, or after the kernel was rebuilt, Undo went past the person's
//! own work into them.
//!
//! What outranks that: every log that replayed before replays still, to the same model and
//! the same log. The logs written meanwhile can hold undos that went past the start, so each
//! replay here is held against [`plain`], what replay did before, and the undo depth against
//! [`expected`], a count of its own.
//!
//! `cargo test --test replay_start` runs a quick pass of the property test. A long one:
//! `FUZZ_CASES=20000 FUZZ_SEED=1 cargo test --release --test replay_start -- --ignored`.

use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};
use sawhorse_kernel::Document;
use sawhorse_kernel::document::{LOG_RULES, UNDO_BYTES, UNDO_DEPTH};
use sawhorse_kernel::model::Op;
use sawhorse_kernel::stock::BuiltinSet;
use serde_json::json;

fn op(v: serde_json::Value) -> Op {
    serde_json::from_value(v).unwrap()
}

fn guide(x: f64) -> Op {
    op(json!({"op": "add_guide", "point": [x, 0.0, 0.0], "dir": null}))
}

fn rect(x: f64) -> Op {
    op(json!({"op": "add_rectangle", "sketch": 1, "x": x, "y": 0.0, "w": 1.0, "h": 1.0}))
}

/// The ground sketch's op, as a new document logs it.
fn ground() -> Op {
    op(json!({"op": "new_sketch", "origin": [0, 0, 0], "normal": [0, 0, 1]}))
}

fn metric_reset() -> Op {
    op(json!({"op": "reset_stock_library", "set": "metric"}))
}

/// The three starts, each with the number of ops that make it.
fn starts() -> Vec<(&'static str, Document, usize)> {
    let mut file = Document::with_ground_sketch_in(BuiltinSet::Metric);
    file.apply(&rect(20.0)).unwrap();
    file.apply(&op(
        json!({"op": "extrude", "sketch": 1, "region": 1, "distance": 0.5}),
    ))
    .unwrap();
    vec![
        ("inch", Document::with_ground_sketch(), 1),
        (
            "metric",
            Document::with_ground_sketch_in(BuiltinSet::Metric),
            2,
        ),
        (
            "opened",
            Document::open(file.model().snapshot()).unwrap(),
            1,
        ),
    ]
}

/// A log replayed as every build before issue 199 replayed it: each op applied to an empty
/// document, and nothing taken off the undo stack.
fn plain(log: &[Op]) -> Document {
    let mut d = Document::new();
    for (i, o) in log.iter().enumerate() {
        d.apply(o).unwrap_or_else(|e| panic!("op {i} {o:?}: {e}"));
    }
    d
}

fn replay(log: &[Op]) -> Document {
    Document::replay(log).unwrap_or_else(|(i, e)| panic!("op {i}: {e}"))
}

/// The undo and redo depth `log` leaves when its first `start` ops cannot be undone, counted
/// from the log alone with each step marked as the start's or not. The byte limit is not
/// counted: no log this is used on comes near it.
fn expected(log: &[Op], start: usize) -> (usize, usize) {
    let (mut undo, mut redo): (Vec<bool>, Vec<bool>) = (Vec::new(), Vec::new());
    for (i, o) in log.iter().enumerate() {
        match o {
            Op::Undo => redo.push(undo.pop().unwrap()),
            Op::Redo => undo.push(redo.pop().unwrap()),
            o if o.is_navigation() => {}
            _ => {
                undo.push(i < start);
                redo.clear();
            }
        }
        if undo.len() > UNDO_DEPTH {
            undo.remove(0);
        }
    }
    (undo.iter().filter(|s| !**s).count(), redo.len())
}

/// `log` replays to what it did before, with `depth` left to undo and redo.
fn check(what: &str, log: &[Op], depth: (usize, usize)) -> Document {
    let (old, new) = (plain(log), replay(log));
    assert_eq!(new.hash_hex(), old.hash_hex(), "{what}: the model");
    assert_eq!(new.log_hash_hex(), old.log_hash_hex(), "{what}: the log");
    assert_eq!(new.log(), log, "{what}: the log's ops");
    assert_eq!(new.depth(), depth, "{what}: the depth");
    assert_eq!(new.depth().1, old.depth().1, "{what}: redo is as it was");
    // A guarded replay (older unsaved work, #149 and #123) is the same replay.
    for mark in 0..=LOG_RULES {
        let g = Document::replay_marked(log, mark).unwrap_or_else(|(i, e)| panic!("op {i}: {e}"));
        assert_eq!(
            (g.hash(), g.log_hash(), g.depth()),
            (new.hash(), new.log_hash(), new.depth()),
            "{what}: mark {mark}"
        );
    }
    new
}

/// Undo until it is refused: the steps taken and the model it ends at.
fn undo_all(mut d: Document) -> (usize, String) {
    let mut n = 0;
    while d.undo().is_ok() {
        n += 1;
    }
    (n, d.hash_hex())
}

/// The live document `d` against the replay of its log: the same model, log, depth and
/// history, and Undo all the way ends where it ends in the live document, at `start`.
fn check_live(what: &str, d: &Document, start: &str) {
    let r = check(what, d.log(), d.depth());
    assert_eq!(r.hash_hex(), d.hash_hex(), "{what}");
    assert_eq!(r.log_hash_hex(), d.log_hash_hex(), "{what}");
    assert_eq!(r.can_undo(), d.can_undo(), "{what}");
    assert_eq!(
        r.history_bytes(),
        d.history_bytes(),
        "{what}: what it costs"
    );
    assert_eq!(undo_all(d.clone()), (d.depth().0, start.into()), "{what}");
    assert_eq!(undo_all(r), (d.depth().0, start.into()), "{what}");
}

#[test]
fn a_replay_undoes_as_far_as_the_live_document_did() {
    let empty = Document::new().hash_hex();
    for (name, mut d, start) in starts() {
        assert_eq!(d.log().len(), start, "{name}");
        assert_eq!(d.depth(), (0, 0), "{name}");
        let h0 = d.hash_hex();
        assert_ne!(h0, empty, "{name}");
        check_live(&format!("{name}: untouched"), &d, &h0);
        // Edits, undos and redos, and opening and closing a group, which is no step.
        let group = json!({"op": "create_group", "name": "G", "objects": []});
        assert!(d.apply(&op(group)).is_err(), "{name}: refused, not logged");
        let steps = [
            rect(0.0),
            guide(1.0),
            Op::Undo,
            Op::Redo,
            guide(2.0),
            Op::Undo,
            Op::Undo,
            guide(3.0),
            op(json!({"op": "set_context", "node": null})),
            rect(4.0),
            Op::Undo,
            Op::Undo,
            Op::Undo,
            Op::Redo,
            Op::Redo,
            op(json!({"op": "reset_stock_library", "set": "metric"})),
            op(json!({"op": "reset_stock_library"})),
            Op::Undo,
        ];
        for (i, s) in steps.iter().enumerate() {
            d.apply(s)
                .unwrap_or_else(|e| panic!("{name} step {i}: {e}"));
            check_live(&format!("{name}: step {i}"), &d, &h0);
        }
        // Undone back to the start: nothing more to undo, everything to redo.
        while d.undo().is_ok() {
            check_live(&format!("{name}: undone"), &d, &h0);
        }
        assert_eq!(d.hash_hex(), h0, "{name}");
        // And a document rebuilt twice (a restore of restored work) is the same again.
        let twice = replay(replay(d.log()).log());
        assert_eq!((twice.depth(), twice.hash_hex()), (d.depth(), h0), "{name}");
    }
}

/// The issue's steps in the kernel: a document of two steps, its log replayed, three Undos.
#[test]
fn issue_199_the_third_undo_does_nothing() {
    let mut d = Document::with_ground_sketch();
    d.apply(&rect(0.0)).unwrap();
    d.apply(&op(
        json!({"op": "extrude", "sketch": 1, "region": 1, "distance": 0.5}),
    ))
    .unwrap();
    let mut r = replay(d.log());
    assert_eq!(r.depth(), (2, 0));
    r.undo().unwrap();
    r.undo().unwrap();
    let new = Document::with_ground_sketch().hash();
    assert_eq!(r.hash(), new);
    assert!(r.undo().is_err());
    assert_eq!(r.hash(), new);
    assert_ne!(r.hash(), Document::new().hash());
}

/// Logs that went past the start, as a document restored by an earlier build could write
/// them. All replay to what they did; what is left to undo is the person's own.
#[test]
fn a_log_that_went_past_the_start_replays_as_it_did() {
    let empty = Document::new().hash_hex();
    for (name, d, start) in starts() {
        let h0 = d.hash_hex();
        let mut own = d.log().to_vec();
        own.extend([guide(1.0), guide(2.0)]);
        for past in 1..=start {
            let what = format!("{name}, {past} past the start");
            let mut log = own.clone();
            log.extend(vec![Op::Undo; 2 + past]);
            // The state it went back to: nothing, or (metric) the ground sketch alone.
            let back = plain(&log[..start - past]);
            // Nothing after: the model is what it was left at, and everything is redone.
            let mut r = check(&format!("{what}, nothing after"), &log, (0, 2 + past));
            assert_eq!(r.hash_hex(), back.hash_hex(), "{what}");
            if past == start {
                assert_eq!(r.hash_hex(), empty, "{what}");
            }
            for _ in 0..2 + past {
                r.redo().unwrap();
            }
            assert_eq!(r.hash_hex(), plain(&own).hash_hex(), "{what}: redone");
            // Some of the start redone, all of it, and the person's own steps after it.
            for k in 1..=2 + past {
                let mut log = log.clone();
                log.extend(vec![Op::Redo; k]);
                let own = k.saturating_sub(past);
                let r = check(&format!("{what}, {k} redone"), &log, (own, 2 + past - k));
                if k >= past {
                    assert_eq!(undo_all(r), (own, h0.clone()), "{what}, {k} redone");
                }
            }
            // A new edit on what was left: that edit can be undone, and nothing under it.
            log.push(guide(3.0));
            let r = check(&format!("{what}, then an edit"), &log, (1, 0));
            assert_eq!(undo_all(r), (1, back.hash_hex()), "{what}, then an edit");
            // Undone and redone after that edit too: the start it dropped never comes back.
            log.extend([Op::Undo, Op::Redo, guide(4.0), Op::Undo]);
            check(&format!("{what}, an edit undone"), &log, (1, 1));
        }
    }
}

/// The history's limits drop the oldest steps, the start's first: past them the replay's undo
/// stack is the live document's, as before.
#[test]
fn a_start_the_history_limits_dropped_is_not_taken_twice() {
    for (name, d, start) in starts() {
        let mut live = d;
        let h0 = live.hash_hex();
        for i in 0..UNDO_DEPTH - 3 {
            live.apply(&guide(i as f64)).unwrap();
        }
        for n in UNDO_DEPTH - 3..=UNDO_DEPTH + 3 {
            let what = format!("{name}, {n} steps");
            assert_eq!(live.depth().0, n.min(UNDO_DEPTH), "{what}");
            let old = plain(live.log()).depth().0;
            assert_eq!(old, (n + start).min(UNDO_DEPTH), "{what}: as it was");
            let r = check(&what, live.log(), live.depth());
            let (steps, end) = undo_all(r);
            assert_eq!((steps, end.clone()), undo_all(live.clone()), "{what}");
            assert_eq!(end == h0, n <= UNDO_DEPTH, "{what}: the start is reached");
            // Undone and redone at the limit, where a redo's step lands on a full stack.
            let mut moved = live.clone();
            for k in [Op::Undo, Op::Undo, Op::Redo, Op::Redo, Op::Undo] {
                moved.apply(&k).unwrap();
                check(&what, moved.log(), moved.depth());
            }
            live.apply(&guide(-(n as f64))).unwrap();
        }
    }
}

/// The byte limit too: big steps, so that it drops steps long before the depth limit does.
#[test]
fn a_start_the_byte_limit_dropped_is_not_taken_twice() {
    // 40,000 guides, each charged 256 bytes in every snapshot: about 10 MB a step.
    let many: Vec<Op> = (0..40_000).map(|i| guide(f64::from(i) * 1e-3)).collect();
    let many = Op::Batch { ops: many };
    for (name, d, start) in starts() {
        let mut live = d;
        live.apply(&many).unwrap();
        let (mut dropped, mut n) = (0, 1);
        while dropped < 3 {
            live.apply(&op(
                json!({"op": "add_guide", "point": [0.0, f64::from(n), 0.0], "dir": null}),
            ))
            .unwrap();
            n += 1;
            dropped = n as usize - live.depth().0;
            // Every replay copies the history, so only the ones about the limit are looked at.
            if live.history_bytes() + 24 * 1024 * 1024 > UNDO_BYTES {
                let r = replay(live.log());
                assert_eq!(r.depth(), live.depth(), "{name}, {n} steps");
                assert_eq!(r.history_bytes(), live.history_bytes(), "{name}, {n}");
                assert_eq!(r.hash(), live.hash(), "{name}, {n} steps");
            }
        }
        assert!(live.depth().0 < UNDO_DEPTH / 2, "{name}: the byte limit");
        assert_eq!(live.log().len(), start + n as usize, "{name}");
    }
}

#[test]
fn a_refused_op_an_empty_log_and_a_log_that_is_only_the_start() {
    let r = check("an empty log", &[], (0, 0));
    assert_eq!(r.hash(), Document::new().hash());
    for (name, d, start) in starts() {
        let r = check(name, d.log(), (0, 0));
        assert!(!r.can_undo() && !r.can_redo(), "{name}");
        // Refused where it was refused, with the same words, whatever came before.
        for bad in [
            op(json!({"op": "delete_object", "object": 99})),
            Op::Redo,
            guide(f64::MAX),
        ] {
            let mut log = d.log().to_vec();
            log.extend([guide(1.0), bad, guide(2.0)]);
            let mut old = plain(&log[..start + 1]);
            let e = old.apply(&log[start + 1]).unwrap_err();
            let (i, now) = Document::replay(&log).unwrap_err();
            assert_eq!((i, now), (start + 1, e), "{name}");
        }
        // One undo more than there are steps, the start's included, is refused as it was.
        let mut log = d.log().to_vec();
        log.extend(vec![Op::Undo; start + 1]);
        assert_eq!(Document::replay(&log).unwrap_err().0, 2 * start, "{name}");
    }
}

/// A compacted log is one restore of the model as it was then: the steps before it are gone
/// from a replay, as before, and the restore itself is the start.
#[test]
fn a_compacted_log_starts_where_it_was_compacted() {
    for (name, mut d, _) in starts() {
        d.apply(&guide(1.0)).unwrap();
        d.apply(&guide(2.0)).unwrap();
        d.compact_log();
        let h = d.hash_hex();
        let r = check(&format!("{name}: just compacted"), d.log(), (0, 0));
        assert_eq!(r.hash_hex(), h, "{name}");
        assert_eq!(d.depth(), (2, 0), "{name}: the live document keeps its own");
        d.apply(&guide(3.0)).unwrap();
        d.apply(&guide(4.0)).unwrap();
        d.apply(&Op::Undo).unwrap();
        let r = check(&format!("{name}: edited after"), d.log(), (1, 1));
        assert_eq!(undo_all(r), (1, h), "{name}");
    }
}

/// Only the ops a start makes count as one, value for value.
#[test]
fn the_start_is_read_exactly() {
    let sketch = |origin: [f64; 3], normal: [f64; 3]| Op::NewSketch { origin, normal };
    let up = [0.0, 0.0, 1.0];
    let inch_reset = op(json!({"op": "reset_stock_library"}));
    // A document that starts with something else keeps every step.
    for (what, log) in [
        ("a raised sketch", vec![sketch([0.0, 0.0, 1e-9], up)]),
        ("a moved sketch", vec![sketch([1e-300, 0.0, 0.0], up)]),
        ("a wall", vec![sketch([0.0; 3], [1.0, 0.0, 0.0])]),
        ("from below", vec![sketch([0.0; 3], [0.0, 0.0, -1.0])]),
        ("a longer normal", vec![sketch([0.0; 3], [0.0, 0.0, 2.0])]),
        ("a minus zero", vec![sketch([-0.0, 0.0, 0.0], up)]),
        (
            "a wall, then metric",
            vec![sketch([0.0; 3], [1.0, 0.0, 0.0]), metric_reset()],
        ),
        ("the metric reset alone", vec![metric_reset()]),
        ("metric, then the ground", vec![metric_reset(), ground()]),
        ("a guide", vec![guide(0.0), ground(), metric_reset()]),
    ] {
        check(what, &log, (log.len(), 0));
    }
    // After the ground sketch only the metric set's reset is the start's, and only there.
    for (what, log, own) in [
        ("the inch reset", vec![ground(), inch_reset.clone()], 1),
        ("a second ground", vec![ground(), ground()], 1),
        (
            "metric later",
            vec![ground(), guide(0.0), metric_reset()],
            2,
        ),
        (
            "metric twice",
            vec![ground(), metric_reset(), metric_reset()],
            1,
        ),
        (
            "metric in a batch",
            vec![
                ground(),
                Op::Batch {
                    ops: vec![metric_reset()],
                },
            ],
            1,
        ),
    ] {
        check(what, &log, (own, 0));
    }
    // An opened file is its restore and no more.
    let (_, file, _) = starts().pop().unwrap();
    let mut log = file.log().to_vec();
    log.push(metric_reset());
    check("an opened file, then metric", &log, (1, 0));
}

/// What a log cannot tell apart: Built-in stock pressed in millimetres as the first step of a
/// document started in inches writes what a metric document starts with. Its replay cannot
/// undo that one step; undone before it was saved, it can be redone and is then the start.
#[test]
fn the_metric_reset_pressed_first_reads_as_the_start() {
    let mut d = Document::with_ground_sketch();
    d.apply(&metric_reset()).unwrap();
    assert_eq!(d.depth(), (1, 0));
    let r = check("pressed", d.log(), (0, 0));
    assert_eq!(r.hash(), d.hash());
    d.apply(&guide(1.0)).unwrap();
    check("pressed, then a guide", d.log(), (1, 0));
    d.undo().unwrap();
    d.undo().unwrap();
    check("pressed and undone", d.log(), d.depth());
    d.apply(&guide(2.0)).unwrap();
    check("pressed, undone, then a guide", d.log(), d.depth());
}

// ---- random logs -------------------------------------------------------------------------

/// One intent, resolved against the document as it is.
#[derive(Debug, Clone)]
enum Act {
    Edit(u8, u8),
    Undo(u8),
    Redo(u8),
    /// Restored by this build, or by one before issue 199 (its start can then be undone).
    Restore {
        old: bool,
    },
}

fn act() -> impl Strategy<Value = Act> {
    prop_oneof![
        8 => (any::<u8>(), any::<u8>()).prop_map(|(k, v)| Act::Edit(k, v)),
        4 => (1u8..7).prop_map(Act::Undo),
        3 => (1u8..7).prop_map(Act::Redo),
        1 => Just(Act::Restore { old: false }),
        2 => Just(Act::Restore { old: true }),
    ]
}

fn edit(d: &Document, k: u8, v: u8) -> Op {
    let m = d.model();
    let x = f64::from(v) * 2.0;
    let object = m.object_ids().get(usize::from(v) % 3).copied().unwrap_or(9);
    let node = m.nodes().first().map(|(id, _)| *id);
    let sketch = m.sketches().first().map_or(1, |(id, _)| *id);
    match k % 14 {
        0..=2 => guide(x),
        3 => op(json!({"op": "add_rectangle", "sketch": sketch, "x": x, "y": 0, "w": 1, "h": 1})),
        4 | 5 => {
            op(json!({"op": "extrude", "sketch": sketch, "region": 1 + v % 4, "distance": 0.5}))
        }
        6 => op(json!({"op": "rename_object", "object": object, "name": format!("N{v}")})),
        7 => op(json!({"op": "create_group", "name": "G", "objects": [object]})),
        8 => Op::SetContext { node },
        9 => Op::LeaveContext,
        10 => op(json!({"op": "delete_object", "object": object})),
        11 if v.is_multiple_of(2) => metric_reset(),
        11 => op(json!({"op": "reset_stock_library"})),
        12 if v.is_multiple_of(2) => ground(),
        12 => op(json!({"op": "new_sketch", "origin": [0, 0, x], "normal": [0, 0, 1]})),
        _ => Op::Batch {
            ops: vec![guide(x), guide(x + 1.0)],
        },
    }
}

/// What a run covered, so that it cannot pass by never going past a start.
#[derive(Debug, Default)]
struct Seen {
    logs: usize,
    ops: usize,
    past_the_start: usize,
    start_dropped: usize,
}

fn one(which: usize, fill: bool, acts: &[Act], seen: &mut Seen) -> Result<(), TestCaseError> {
    let (_, mut d, mut start) = starts().swap_remove(which);
    let h0 = d.hash_hex();
    // Some logs fill the undo stack first, so that its limit drops the start.
    if fill {
        for i in 0..UNDO_DEPTH - 2 {
            d.apply(&guide(i as f64)).unwrap();
        }
    }
    // Whether the undo stack may hold the start's steps (restored by an old build).
    let mut old_stack = false;
    let mut past = false;
    for a in acts {
        match a {
            Act::Edit(k, v) => {
                // Refused ops are not logged; the document is as it was.
                let _ = d.apply(&edit(&d, *k, *v));
            }
            Act::Undo(n) => {
                for _ in 0..*n {
                    let _ = d.undo();
                }
            }
            Act::Redo(n) => {
                for _ in 0..*n {
                    let _ = d.redo();
                }
            }
            Act::Restore { old } => {
                old_stack |= *old;
                d = if *old {
                    plain(d.log())
                } else {
                    replay(d.log())
                };
            }
        }
        past |= d.hash() == Document::new().hash();
    }
    let log = d.log();
    // The one log that cannot be told apart (the_metric_reset_pressed_first_...).
    let ambiguous = which == 0 && log.get(1) == Some(&metric_reset());
    if ambiguous {
        start = 2;
    }
    let old = plain(log);
    let r = Document::replay(log)
        .map_err(|(i, e)| TestCaseError::fail(format!("refused now: op {i}: {e}")))?;
    prop_assert_eq!(r.hash_hex(), old.hash_hex());
    prop_assert_eq!(r.hash_hex(), d.hash_hex());
    prop_assert_eq!(r.log_hash_hex(), old.log_hash_hex());
    prop_assert_eq!(r.log_hash_hex(), d.log_hash_hex());
    let want = expected(log, start);
    prop_assert_eq!(r.depth(), want);
    if !old_stack && !ambiguous {
        // The document that wrote this log could never undo its start.
        prop_assert_eq!(r.depth(), d.depth());
        prop_assert_eq!(r.history_bytes(), d.history_bytes());
    }
    // Each Undo gives what it gave before, and what is taken off is the start's steps, 0 to 2.
    let taken = old.depth().0 - r.depth().0;
    prop_assert!(taken <= start, "{taken} steps taken off");
    let (mut a, mut b) = (r, old);
    while a.undo().is_ok() {
        b.undo().unwrap();
        prop_assert_eq!(a.hash(), b.hash());
    }
    if taken == start {
        prop_assert_eq!(
            a.hash_hex(),
            if ambiguous {
                plain(&log[..2]).hash_hex()
            } else {
                h0
            }
        );
    }
    seen.logs += 1;
    seen.ops += log.len();
    seen.past_the_start += usize::from(past);
    seen.start_dropped += usize::from(fill && taken < start);
    Ok(())
}

fn run(cases: u32, max_len: usize, seed: u64) {
    let config = Config {
        cases,
        failure_persistence: None,
        ..Config::default()
    };
    let mut bytes = [0u8; 32];
    bytes[..8].copy_from_slice(&seed.to_le_bytes());
    let mut runner =
        TestRunner::new_with_rng(config, TestRng::from_seed(RngAlgorithm::ChaCha, &bytes));
    let seen = std::cell::RefCell::new(Seen::default());
    let fill = prop_oneof![15 => Just(false), 1 => Just(true)];
    let strategy = (0usize..3, fill, prop::collection::vec(act(), 0..max_len));
    let result = runner.run(&strategy, |(which, fill, acts)| {
        one(which, fill, &acts, &mut seen.borrow_mut())
    });
    let seen = seen.into_inner();
    println!("{seen:?}");
    if let Err(e) = result {
        panic!("{e}");
    }
    assert!(seen.past_the_start * 20 > seen.logs, "{seen:?}");
    assert!(seen.start_dropped > 0, "{seen:?}");
}

#[test]
fn random_logs_from_each_start_replay_as_they_did() {
    run(384, 24, 199);
}

/// The long run: FUZZ_CASES sets the case count, FUZZ_SEED a deterministic seed.
#[test]
#[ignore]
fn long_random_logs() {
    let env = |k: &str| std::env::var(k).ok().and_then(|v| v.parse::<u64>().ok());
    let cases = env("FUZZ_CASES").unwrap_or(20_000) as u32;
    run(cases, 48, env("FUZZ_SEED").unwrap_or(1));
}
