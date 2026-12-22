//! The persistent document the UI edits (runs in the kernel Web Worker).
//!
//! A [`Document`] is a [`Model`] (sketches, objects, groups, tags) plus:
//!
//! - an **op log**: every command that changed the document, in order, including `Undo`
//!   and `Redo`. Replaying the log from an empty document reproduces the state exactly, so
//!   the log is the document's history, its golden-test format and (later) its save format;
//! - **undo / redo** as snapshots: before each op the current model is pushed onto a ring
//!   of [`UNDO_DEPTH`] snapshots (the oldest falls off); undo swaps the current model with
//!   the newest snapshot, redo swaps it back. Any new op clears the redo stack.
//!
//! Every op still goes through [`Model::apply`] (clone, mutate, validate, commit), so a
//! refused op changes nothing: not the model, not the log, not the undo ring.
//!
//! Lane 16: the undo ring is also bounded in bytes ([`UNDO_BYTES`]): each snapshot is
//! charged for what it holds that the state after it does not share (B-reps and meshes are
//! shared between copies until they change), and the oldest steps fall off first. The log
//! hash is kept as each op is logged (a digest per op), never by serializing the whole log
//! again, and an op can be logged without a copy ([`Document::apply_owned`]).
//!
//! Opening and closing a group or component for editing ([`Op::SetContext`],
//! [`Op::LeaveContext`]) is navigation, not an edit: it is logged (so the log replays) but
//! is not an undo step, and it keeps the redo stack. Undo restores the model as it was
//! before the last edit, editing context included, so it returns to where that edit was
//! made.

use std::collections::VecDeque;

use crate::error::{DocumentError, KernelError};
use crate::hash::StableHasher;
use crate::model::{Model, Op, OpOutcome};
use crate::refbatch::{NamedBatch, RefBatchError};
use crate::snapshot::Snapshot;

/// How many steps can be undone.
pub const UNDO_DEPTH: usize = 200;

/// Lane 16: most bytes the undo and redo history may hold (estimated, see
/// [`Model::history_cost`]); past it the oldest steps fall off, but the last step can
/// always be undone.
pub const UNDO_BYTES: usize = 512 * 1024 * 1024;

/// Lane 16: most bytes of JSON the op log may hold (every op is kept, an import's whole
/// soup included). Past it the log starts over ([`Document::compact_log`]): a rebuild from
/// it (a restarted kernel, an autosave) then starts from that point, without the steps
/// before it, while the open document can still undo them.
pub const LOG_BYTES: usize = 256 * 1024 * 1024;

/// Issue 201: how much a log past [`LOG_BYTES`] must have grown, since it started or since
/// starting it over failed, before it is started over: a model whose `restore` is itself
/// over the limit is not written out and read back again at every op.
pub const LOG_GROWTH: usize = 32 * 1024 * 1024;

/// The mark of the rules this build replays a log by (the app's `AutosaveMeta.rules`,
/// `AUTOSAVE_RULES` in `src/lib/autosave.ts`): 1 since #149, 2 since #123. A log marked lower
/// is replayed guarded ([`Document::replay_marked`]).
pub const LOG_RULES: u32 = 2;

/// The ground sketch's plane, as every new document's first op names it.
const GROUND_ORIGIN: [f64; 3] = [0.0; 3];
const GROUND_NORMAL: [f64; 3] = [0.0, 0.0, 1.0];

#[derive(Debug, Clone, Default)]
pub struct Document {
    model: Model,
    log: Vec<Op>,
    /// A digest of each logged op's JSON, worked out once when it is logged (lane 16).
    digests: Vec<u64>,
    /// Bytes of the logged ops' JSON (lane 16, [`LOG_BYTES`]).
    log_bytes: usize,
    /// What `log_bytes` was after the log's first op, or when starting it over last failed:
    /// what [`LOG_GROWTH`] counts from.
    log_mark: usize,
    /// How many times the log was compacted (lane 16): a copy of the log kept elsewhere
    /// starts over when this changes, whatever the log's length.
    compactions: u64,
    undo: VecDeque<Model>,
    /// What each undo snapshot costs (bytes, estimated), in step with `undo`.
    undo_cost: VecDeque<usize>,
    redo: Vec<Model>,
    redo_cost: Vec<usize>,
    /// Issue 201: how many steps at the bottom of `undo` and of `redo` are older than the
    /// log, which was started over after them. An Undo or Redo that takes one cannot be
    /// logged as one: the log starts over again, from the model it goes to.
    /// (Of `redo` they are all or none: only an edit makes a step newer than the log, and an
    /// edit clears `redo`.)
    undo_before_log: usize,
    redo_before_log: usize,
    /// Set only in an [`UnloggedDocument`], which gives this document to nobody.
    unlogged: bool,
}

/// `model` as a log that starts with it replays it: its snapshot, and the model read back
/// from that. They agree in everything but the ids of sketch regions (numbered anew) and the
/// ids free for new things, so the document goes on with the second (issue 201). It shares
/// what it can with `model` and with `near`, the model it takes the place of. An error when
/// it does not read back, or not as the same model.
fn read_back(model: &Model, near: &Model) -> Result<(Snapshot, Model), KernelError> {
    let snapshot = model.snapshot();
    let mut back = Model::from_snapshot(&snapshot)?;
    if back.hash() != model.hash() {
        let why = "it does not read back as the same model";
        return Err(DocumentError::BadSnapshot(why.into()).into());
    }
    back.share_data(model);
    back.share_data(near);
    Ok((snapshot, back))
}

/// The digest of one op's canonical JSON (what the log hash is made of), and its length.
fn op_digest(op: &Op) -> (u64, usize) {
    let json = serde_json::to_string(op).unwrap_or_default();
    let mut h = StableHasher::default();
    h.tag(&json);
    (h.finish(), json.len())
}

/// How many ops at the head of a log are the document's start (issue 199): the ground sketch
/// ([`Document::with_ground_sketch`]); the ground sketch and the metric set's reset
/// ([`Document::with_ground_sketch_in`]); or the `restore` of an opened file
/// ([`Document::open`]) or a compacted log ([`Document::compact_log`]). Read from those ops
/// alone, the sketch's plane bit for bit. A log can say no more than that: the metric reset
/// pressed by hand as the first step of an inch document writes the same two ops, and counts
/// as the start.
fn start_len(ops: &[Op]) -> usize {
    let same = |a: &[f64; 3], b: &[f64; 3]| a.map(f64::to_bits) == b.map(f64::to_bits);
    match ops {
        [Op::Restore { .. }, ..] => 1,
        [Op::NewSketch { origin, normal }, rest @ ..]
            if same(origin, &GROUND_ORIGIN) && same(normal, &GROUND_NORMAL) =>
        {
            let metric = Op::ResetStockLibrary {
                set: crate::stock::BuiltinSet::Metric,
            };
            1 + usize::from(rest.first() == Some(&metric))
        }
        _ => 0,
    }
}

impl Document {
    /// An empty document (no sketches).
    pub fn new() -> Document {
        Document::default()
    }

    /// A document with the ground sketch (public id 1), as the UI starts. The sketch is
    /// created by a logged op, so it is part of the history but cannot be undone.
    pub fn with_ground_sketch() -> Document {
        let mut d = Document::new();
        d.apply(&Op::NewSketch {
            origin: GROUND_ORIGIN,
            normal: GROUND_NORMAL,
        })
        .expect("ground sketch");
        d.clear_undo();
        d
    }

    /// #58 (ADR-0014): a new document starting from a built-in stock set. The inch set is
    /// [`Document::with_ground_sketch`] itself (the inch library is stored as nothing). The
    /// metric set is the ground sketch, then `reset_stock_library` with `set: "metric"`: two
    /// logged ops, so the set replays with the log, and neither can be undone, in the new
    /// document or in one replayed from its log ([`Document::replay`], issue 199).
    pub fn with_ground_sketch_in(set: crate::stock::BuiltinSet) -> Document {
        let mut d = Document::with_ground_sketch();
        if !set.is_inch() {
            d.apply(&Op::ResetStockLibrary { set })
                .expect("built-in stock");
            d.clear_undo();
        }
        d
    }

    fn clear_undo(&mut self) {
        self.undo.clear();
        self.undo_cost.clear();
        self.undo_before_log = 0;
    }

    fn clear_redo(&mut self) {
        self.redo.clear();
        self.redo_cost.clear();
        self.redo_before_log = 0;
    }

    fn push_log(&mut self, op: Op) {
        if self.unlogged {
            return;
        }
        let (digest, len) = op_digest(&op);
        self.digests.push(digest);
        self.log_bytes += len;
        if self.log.is_empty() {
            self.log_mark = len;
        }
        self.log.push(op);
    }

    /// Start the log over once it is past `most` bytes and has grown by `growth`
    /// ([`LOG_BYTES`], [`LOG_GROWTH`]). When the model does not read back the log stays,
    /// over the limit but true, and that is tried again only `growth` bytes later.
    fn limit_log(&mut self, most: usize, growth: usize) {
        if self.log_bytes > most && self.log_bytes - self.log_mark > growth && !self.compact_log() {
            self.log_mark = self.log_bytes;
        }
    }

    /// Replace the log with one `restore` of the current model (see [`LOG_BYTES`]). Replaying
    /// it gives the current model, and the ops after it act there as they do here: the
    /// document goes on with the model read back from that `restore` (issue 201), so the ids
    /// of its sketch regions are new ones. The hash, every other id and the undo and redo
    /// steps stay. False, and nothing changed, when the model does not read back as itself.
    pub fn compact_log(&mut self) -> bool {
        if self.unlogged {
            return false;
        }
        let Ok((snapshot, model)) = read_back(&self.model, &self.model) else {
            return false;
        };
        self.model = model;
        self.start_log_over(snapshot);
        true
    }

    /// Start the log over from `snapshot`, which `self.model` was read back from: every step
    /// on the undo and redo stacks is now older than the log.
    fn start_log_over(&mut self, snapshot: Snapshot) {
        // The steps next to the model share less of its data now (it was read back).
        if let (Some(m), Some(c)) = (self.undo.back(), self.undo_cost.back_mut()) {
            *c = m.history_cost(&self.model);
        }
        if let (Some(m), Some(c)) = (self.redo.last(), self.redo_cost.last_mut()) {
            *c = m.history_cost(&self.model);
        }
        self.undo_before_log = self.undo.len();
        self.redo_before_log = self.redo.len();
        self.log.clear();
        self.digests.clear();
        self.log_bytes = 0;
        self.push_log(Op::Restore {
            snapshot: Box::new(snapshot),
        });
        self.compactions += 1;
    }

    /// How many times the log was compacted (see [`Document::compact_log`]).
    pub fn compactions(&self) -> u64 {
        self.compactions
    }

    /// Bytes of JSON the log holds.
    pub fn log_bytes(&self) -> usize {
        self.log_bytes
    }

    /// Keep the history within [`UNDO_DEPTH`] steps and [`UNDO_BYTES`].
    fn trim_history(&mut self) {
        let total =
            |d: &Document| d.undo_cost.iter().sum::<usize>() + d.redo_cost.iter().sum::<usize>();
        while self.undo.len() > UNDO_DEPTH || (self.undo.len() > 1 && total(self) > UNDO_BYTES) {
            self.undo.pop_front();
            self.undo_cost.pop_front();
            self.undo_before_log = self.undo_before_log.saturating_sub(1);
        }
    }

    /// A document holding a saved model: its log is the one `Restore` op (so it replays),
    /// with nothing to undo, as a freshly opened file should be.
    pub fn open(snapshot: crate::snapshot::Snapshot) -> Result<Document, KernelError> {
        let mut d = Document::new();
        d.apply_owned(Op::Restore {
            snapshot: Box::new(snapshot),
        })?;
        d.clear_undo();
        Ok(d)
    }

    /// Forget undo and redo (the log stays): a file just opened has nothing to undo.
    pub fn clear_history(&mut self) {
        self.clear_undo();
        self.clear_redo();
    }

    pub fn model(&self) -> &Model {
        &self.model
    }

    /// Every command applied so far, including undo and redo.
    pub fn log(&self) -> &[Op] {
        &self.log
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }

    /// Steps available to undo / redo.
    pub fn depth(&self) -> (usize, usize) {
        (self.undo.len(), self.redo.len())
    }

    /// Apply a command (any [`Op`], including `Undo` / `Redo`). Transactional.
    pub fn apply(&mut self, op: &Op) -> Result<OpOutcome, KernelError> {
        let out = self.step(op)?;
        self.limit_log(LOG_BYTES, LOG_GROWTH);
        Ok(out)
    }

    /// [`Document::apply`] whatever the size of the log (what a replay does: the ids in a
    /// log are those of the model it is replayed on, so the log must not start over in it).
    fn step(&mut self, op: &Op) -> Result<OpOutcome, KernelError> {
        let out = self.run(op)?;
        if !matches!(op, Op::Undo | Op::Redo) {
            self.push_log(op.clone());
        }
        Ok(out)
    }

    /// [`Document::apply`], logging the op itself instead of a copy (an import's soup is
    /// the largest thing in the log; lane 16).
    pub fn apply_owned(&mut self, op: Op) -> Result<OpOutcome, KernelError> {
        let out = self.run(&op)?;
        if !matches!(op, Op::Undo | Op::Redo) {
            self.push_log(op);
        }
        self.limit_log(LOG_BYTES, LOG_GROWTH);
        Ok(out)
    }

    /// Everything but logging the op (undo and redo log themselves).
    fn run(&mut self, op: &Op) -> Result<OpOutcome, KernelError> {
        match op {
            Op::Undo => self.undo(),
            Op::Redo => self.redo(),
            _ if op.is_navigation() => self.model.apply(op),
            _ => {
                // One copy of the model per edit: the edit works on it and, when it
                // validates, it becomes the model and the old one the undo snapshot.
                let (next, out) = self.model.applied(op)?;
                self.commit(next);
                Ok(out)
            }
        }
    }

    /// Make `next` the model and the one before it the newest undo step.
    fn commit(&mut self, next: Model) {
        let before = std::mem::replace(&mut self.model, next);
        let cost = before.history_cost(&self.model);
        self.undo.push_back(before);
        self.undo_cost.push_back(cost);
        self.clear_redo();
        self.trim_history();
    }

    /// Issue 201: what the log starts over from when the step an Undo or Redo takes is
    /// `older` than it (see `undo_before_log`). Worked out before anything changes: a step
    /// that does not read back is refused, and stays where it is.
    fn log_from(
        &self,
        step: &Model,
        older: bool,
    ) -> Result<Option<(Snapshot, Model)>, KernelError> {
        older.then(|| read_back(step, &self.model)).transpose()
    }

    pub fn undo(&mut self) -> Result<OpOutcome, KernelError> {
        let prev = self.undo.back().ok_or(DocumentError::NothingToUndo)?;
        let over = self.log_from(prev, self.undo.len() <= self.undo_before_log)?;
        let prev = self.undo.pop_back().ok_or(DocumentError::NothingToUndo)?;
        self.undo_cost.pop_back();
        let (prev, over) = match over {
            Some((snapshot, back)) => (back, Some(snapshot)),
            None => (prev, None),
        };
        let current = std::mem::replace(&mut self.model, prev);
        let cost = current.history_cost(&self.model);
        self.redo.push(current);
        self.redo_cost.push(cost);
        match over {
            Some(snapshot) => self.start_log_over(snapshot),
            None => self.push_log(Op::Undo),
        }
        Ok(OpOutcome::Undone)
    }

    pub fn redo(&mut self) -> Result<OpOutcome, KernelError> {
        let next = self.redo.last().ok_or(DocumentError::NothingToRedo)?;
        let over = self.log_from(next, self.redo.len() <= self.redo_before_log)?;
        let next = self.redo.pop().ok_or(DocumentError::NothingToRedo)?;
        self.redo_cost.pop();
        let (next, over) = match over {
            Some((snapshot, back)) => (back, Some(snapshot)),
            None => (next, None),
        };
        let current = std::mem::replace(&mut self.model, next);
        let cost = current.history_cost(&self.model);
        self.undo.push_back(current);
        self.undo_cost.push_back(cost);
        self.trim_history();
        match over {
            Some(snapshot) => self.start_log_over(snapshot),
            None => self.push_log(Op::Redo),
        }
        Ok(OpOutcome::Redone)
    }

    /// Commit a model already made from the current one by `op` with [`Model::applied`] (so
    /// validated): the undo snapshot, the log and the history limits as [`Document::apply`]
    /// would (lane 16: a plugin batch is checked on a copy, which then becomes the model).
    pub(crate) fn commit_applied(&mut self, op: Op, next: Model) {
        self.commit(next);
        self.push_log(op);
        self.limit_log(LOG_BYTES, LOG_GROWTH);
    }

    /// Bytes the history holds (estimated), undo and redo together.
    pub fn history_bytes(&self) -> usize {
        self.undo_cost.iter().sum::<usize>() + self.redo_cost.iter().sum::<usize>()
    }

    /// Replay a log from an empty document, stopping at the first refused command.
    ///
    /// Issue 199: the ops that made the document ([`start_len`]) cannot be undone afterwards,
    /// as they could not in the document that wrote the log. Their undo steps are taken off
    /// at the end, not as they are made: a log written after a replay that kept them (every
    /// build before this) may undo past the start, and must replay as it did. Only the steps
    /// of the start still on the undo stack go: one undone and not redone is not there, and
    /// one the history limits dropped is gone already.
    pub fn replay(ops: &[Op]) -> Result<Document, (usize, KernelError)> {
        let mut d = Document::new();
        let start = start_len(ops);
        // The start's steps at the bottom of the undo stack, and on top of the redo stack.
        let (mut held, mut undone) = (0usize, 0usize);
        for (i, op) in ops.iter().enumerate() {
            let depth = d.undo.len();
            d.step(op).map_err(|e| (i, e))?;
            match op {
                Op::Undo => {
                    if depth == held {
                        held -= 1;
                        undone += 1;
                    }
                    continue;
                }
                Op::Redo => {
                    if undone > 0 {
                        undone -= 1;
                        held += 1;
                    }
                }
                _ if op.is_navigation() => continue,
                _ => {
                    undone = 0;
                    held += usize::from(i < start);
                }
            }
            // One step went on top; what the limits dropped came off the bottom.
            held = held.saturating_sub(depth + 1 - d.undo.len());
        }
        d.undo.drain(..held);
        d.undo_cost.drain(..held);
        Ok(d)
    }

    /// [`Document::replay`] for a log written by a build before #149 (the app's unsaved
    /// work without the mark of a newer build): [`Document::replay_marked`] with mark 0. It
    /// refuses, with [`DocumentError::OlderRule`], at the first step whose result differs
    /// from what that rule gave: a stroke or a section plane drawn in one copy and kept now
    /// where it was removed then, or a plane of a vanished item kept in another node than
    /// the instance; and (#123) a group or instance kept for its section planes. The ids
    /// after such a step differ too, so the later steps of the log could name other things.
    /// A log it accepts gives the model the older build gave. Every other replay, and every
    /// live edit, is unguarded.
    pub fn replay_guarded(ops: &[Op]) -> Result<Document, (usize, KernelError)> {
        Document::replay_marked(ops, 0)
    }

    /// [`Document::replay`] for a log a build wrote under the rules marked `mark` (the app's
    /// `AutosaveMeta.rules`; no mark is 0): refused, with [`DocumentError::OlderRule`], at the
    /// first step whose result differs in this build. Mark 0 is before #149 (see
    /// [`Document::replay_guarded`]); mark 1 is before #123, where tidying did not count
    /// section planes, so a group or instance left with only planes went, with them. A
    /// mark of [`LOG_RULES`] or more is this build's: replayed plainly.
    pub fn replay_marked(ops: &[Op], mark: u32) -> Result<Document, (usize, KernelError)> {
        if mark >= LOG_RULES {
            return Document::replay(ops);
        }
        crate::nodes::with_older_rule_guard(mark, || Document::replay(ops))
    }

    /// Hash of the current state (the model hash; see [`crate::hash`]).
    pub fn hash(&self) -> u64 {
        self.model.hash()
    }

    pub fn hash_hex(&self) -> String {
        self.model.hash_hex()
    }

    /// Deterministic hash of the op log: FNV-1a over the digest of each op's canonical JSON
    /// (serde_json prints f64 identically natively and in WASM). The digests are worked out
    /// once, as each op is logged (lane 16: v1 serialized the whole log on every call).
    pub fn log_hash(&self) -> u64 {
        let mut h = StableHasher::default();
        h.tag("sawhorse-op-log-v2");
        h.usize(self.log.len());
        for &d in &self.digests {
            h.u64(d);
        }
        h.finish()
    }

    pub fn log_hash_hex(&self) -> String {
        format!("{:016x}", self.log_hash())
    }
}

/// A [`Document`] that keeps no log, for a holder that never rebuilds from one (the MCP
/// server). With no log to agree with, its model is never read back from a snapshot, so an
/// id, a sketch region's too, names the same thing for as long as the document is held, at
/// any size and through Undo and Redo (issue 201). It is a type of its own, with no way to
/// the log or back to a [`Document`], so what needs a log cannot be given one of these.
#[derive(Debug, Clone)]
pub struct UnloggedDocument(Document);

impl UnloggedDocument {
    /// `document` from here on without a log; its model and its undo and redo steps stay.
    pub fn new(document: Document) -> UnloggedDocument {
        UnloggedDocument(Document {
            log: Vec::new(),
            digests: Vec::new(),
            log_bytes: 0,
            log_mark: 0,
            undo_before_log: 0,
            redo_before_log: 0,
            unlogged: true,
            ..document
        })
    }

    pub fn model(&self) -> &Model {
        self.0.model()
    }

    pub fn undo(&mut self) -> Result<OpOutcome, KernelError> {
        self.0.undo()
    }

    pub fn redo(&mut self) -> Result<OpOutcome, KernelError> {
        self.0.redo()
    }

    /// [`crate::refbatch::apply`].
    pub fn apply_batch(&mut self, batch: &NamedBatch) -> Result<OpOutcome, RefBatchError> {
        crate::refbatch::apply(&mut self.0, batch).map(|(out, _)| out)
    }

    /// [`Document::compact_log`], which has nothing to do here. For a test to call where a
    /// [`Document`] would start its log over, without the 256 MB that takes.
    #[doc(hidden)]
    pub fn compact_log(&mut self) -> bool {
        self.0.compact_log()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64) -> Op {
        Op::AddRectangle {
            sketch: 1,
            x,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        }
    }

    #[test]
    fn undo_redo_restore_exact_states() {
        let mut d = Document::with_ground_sketch();
        assert!(!d.can_undo());
        let h0 = d.hash();
        d.apply(&rect(0.0)).unwrap();
        let h1 = d.hash();
        d.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.5,
        })
        .unwrap();
        let h2 = d.hash();
        assert_eq!(d.apply(&Op::Undo).unwrap(), OpOutcome::Undone);
        assert_eq!(d.hash(), h1);
        d.undo().unwrap();
        assert_eq!(d.hash(), h0);
        assert_eq!(d.undo(), Err(DocumentError::NothingToUndo.into()));
        d.redo().unwrap();
        d.redo().unwrap();
        assert_eq!(d.hash(), h2);
        assert_eq!(d.redo(), Err(DocumentError::NothingToRedo.into()));
        // A new op after an undo drops the redo branch.
        d.undo().unwrap();
        d.apply(&rect(3.0)).unwrap();
        assert!(!d.can_redo());
    }

    #[test]
    fn a_metric_document_starts_with_two_ops_and_nothing_to_undo() {
        use crate::stock::{BuiltinSet, StockLibrary};
        let inch = Document::with_ground_sketch_in(BuiltinSet::Inch);
        let plain = Document::with_ground_sketch();
        assert_eq!(inch.log(), plain.log());
        assert_eq!(
            (inch.hash(), inch.log_hash()),
            (plain.hash(), plain.log_hash())
        );
        let d = Document::with_ground_sketch_in(BuiltinSet::Metric);
        assert_eq!(d.depth(), (0, 0), "nothing to undo or redo");
        assert!(!d.can_undo());
        assert_eq!(d.log().len(), 2);
        assert_eq!(d.log()[0], plain.log()[0]);
        assert_eq!(
            d.log()[1],
            Op::ResetStockLibrary {
                set: BuiltinSet::Metric
            }
        );
        assert_eq!(
            d.model().stored_stock_library(),
            Some(&StockLibrary::metric())
        );
        assert_ne!(d.hash(), plain.hash());
        let r = Document::replay(d.log()).unwrap();
        assert_eq!((r.hash(), r.log_hash()), (d.hash(), d.log_hash()));
        assert_eq!(r.depth(), (0, 0), "nor in a replay (issue 199)");
    }

    #[test]
    fn lane_16_a_compacted_log_replays_to_the_same_model() {
        let mut d = Document::with_ground_sketch();
        d.apply(&rect(0.0)).unwrap();
        d.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.5,
        })
        .unwrap();
        let (h, depth) = (d.hash(), d.depth());
        assert!(d.log_bytes() > 0);
        d.compact_log();
        assert_eq!(d.log().len(), 1);
        assert_eq!(d.compactions(), 1);
        assert_eq!(
            (d.hash(), d.depth()),
            (h, depth),
            "the model and its undo are kept"
        );
        let r = Document::replay(d.log()).unwrap();
        assert_eq!(r.hash(), h);
        assert_eq!(r.log_hash(), d.log_hash());
        // Undo still works on the live document.
        d.undo().unwrap();
        assert_ne!(d.hash(), h);
    }

    /// `n` small ops of about the same size.
    fn guides(d: &mut Document, n: usize) {
        for i in 0..n {
            d.apply(&Op::AddGuide {
                point: [1.0 + i as f64, 0.0, 0.0],
                dir: None,
            })
            .unwrap();
        }
    }

    #[test]
    fn a_log_over_its_limit_starts_over_only_when_it_has_grown() {
        let mut d = Document::with_ground_sketch();
        guides(&mut d, 20);
        let (h, bytes) = (d.hash(), d.log_bytes());
        // Under the limit; over it, but not grown enough.
        d.limit_log(bytes, 0);
        d.limit_log(0, bytes);
        assert_eq!((d.compactions(), d.log().len()), (0, 21));
        d.limit_log(bytes - 1, 0);
        assert_eq!((d.compactions(), d.log().len(), d.hash()), (1, 1, h));
        // The restore alone is over this limit: not again until the ops after it add up.
        let (restore, growth) = (d.log_bytes(), 200);
        let mut n = 0;
        while d.compactions() == 1 {
            assert!(d.log_bytes() - restore <= growth, "waited too long");
            guides(&mut d, 1);
            d.limit_log(restore - 1, growth);
            n += 1;
        }
        assert!(n > 2, "at every op, or nearly: {n}");
        assert_eq!(Document::replay(d.log()).unwrap().hash(), d.hash());
    }

    /// The library as built in is stored as nothing, so a model that spells it out reads back
    /// as another one (no op makes such a model).
    fn unlike_its_snapshot(m: &mut Model) {
        m.stock = Some(crate::stock::StockLibrary::builtin());
        assert!(m.hash() != Model::from_snapshot(&m.snapshot()).unwrap().hash());
    }

    /// Nor does any op make a guide at no place; a snapshot with one is refused.
    fn unreadable(m: &mut Model) {
        for (_, g) in &mut m.guides {
            g.point.x = f64::NAN;
        }
        assert!(Model::from_snapshot(&m.snapshot()).is_err());
    }

    #[test]
    fn a_model_that_does_not_read_back_keeps_its_log() {
        for spoil in [unlike_its_snapshot, unreadable] {
            let mut d = Document::with_ground_sketch();
            guides(&mut d, 5);
            spoil(&mut d.model);
            let (h, log, bytes) = (d.hash(), d.log_hash(), d.log_bytes());
            assert!(!d.compact_log());
            // Past the limit: tried once, then not until it has grown as much again.
            d.limit_log(0, 100);
            assert_eq!(d.log_mark, bytes);
            assert_eq!((d.hash(), d.log_hash(), d.compactions()), (h, log, 0));
            assert_eq!(d.depth(), (5, 0));
        }
    }

    #[test]
    fn data_is_shared_only_when_it_is_the_same_to_the_bit() {
        use crate::meshbuild::{LooseMesh, LooseMeshData};
        let mut d = Document::with_ground_sketch();
        d.apply(&rect(0.0)).unwrap();
        d.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.5,
        })
        .unwrap();
        // As drawn, not as saved: never taken for the one read back.
        let drawn = d.model.objects().remove(0).1.brep().clone();
        assert!(!drawn.same_as_saved(&drawn));
        assert!(d.compact_log());
        let a = d.model.objects().remove(0).1.brep().clone();
        assert!(a.same_as_saved(&a.clone()) && !a.same_as_saved(&drawn));
        let mut p = a.to_polys();
        let zero = p.points.iter().position(|p| p.x == 0.0).unwrap();
        for (x, same) in [(p.points[zero].x, true), (-p.points[zero].x, false)] {
            p.points[zero].x = x;
            let mut b = crate::brep::Brep::build(&p).unwrap();
            b.mark_as_saved();
            assert_eq!(a.same_as_saved(&b), same);
        }
        let mesh = |x: f64| {
            LooseMesh::from(LooseMeshData {
                positions: vec![glam::DVec3::new(x, 1.0, 2.0)],
                ..Default::default()
            })
        };
        assert!(mesh(0.0).same_data(&mesh(0.0)) && mesh(0.0) == mesh(-0.0));
        assert!(!mesh(0.0).same_data(&mesh(-0.0)));
    }

    #[test]
    fn a_step_that_does_not_read_back_is_not_gone_to() {
        for spoil in [unlike_its_snapshot, unreadable] {
            let mut d = Document::with_ground_sketch();
            guides(&mut d, 3);
            d.undo().unwrap();
            assert!(d.compact_log());
            spoil(d.undo.back_mut().unwrap());
            spoil(d.redo.last_mut().unwrap());
            let (h, log) = (d.hash(), d.log_hash());
            assert!(d.undo().is_err() && d.redo().is_err());
            assert_eq!((d.hash(), d.log_hash(), d.depth()), (h, log, (2, 1)));
            assert_eq!(d.compactions(), 1);
        }
    }

    /// Issue 201: a document without a log against one whose log is whole, op by op: the
    /// same answers, ids, hashes and steps, wherever a log would start over.
    #[test]
    fn a_document_without_a_log_keeps_every_id() {
        let pull = |region| Op::Extrude {
            sketch: 1,
            region,
            distance: 0.5,
        };
        // Three rectangles, the first pulled up: a model read back numbers the other two 1
        // and 2. Then those two by the numbers they had, around an Undo and a Redo.
        let (undo, redo) = (Op::Undo, Op::Redo);
        let ops = [
            vec![rect(0.0), rect(2.0), rect(4.0), pull(1), pull(9)],
            vec![undo.clone(), redo.clone(), pull(2), undo.clone()],
            vec![undo.clone(), redo.clone(), redo.clone(), redo, pull(3)],
            vec![
                undo.clone(),
                undo.clone(),
                undo,
                pull(3),
                rect(6.0),
                pull(4),
            ],
        ]
        .concat();
        let mut whole = Document::with_ground_sketch();
        whole.apply(&rect(-2.0)).unwrap();
        // What it was made from may have started its log over: nothing of that is kept.
        let mut from = whole.clone();
        assert!(from.compact_log());
        let mut d = UnloggedDocument::new(from);
        let mut refused = 0;
        for (i, op) in ops.iter().enumerate() {
            assert!(!d.compact_log());
            let (a, b) = (whole.apply(op), d.0.apply(op));
            assert_eq!(a, b, "op {i}: {op:?}");
            refused += usize::from(a.is_err());
            assert_eq!(d.model().hash(), whole.hash(), "op {i}");
            assert_eq!(d.0.depth(), whole.depth(), "op {i}");
            assert_eq!(
                format!("{:?}", d.model().sketches()),
                format!("{:?}", whole.model().sketches()),
                "op {i}: the regions and their ids"
            );
            assert_eq!((d.0.log.len(), d.0.digests.len(), d.0.log_bytes), (0, 0, 0));
            assert_eq!((d.0.undo_before_log, d.0.redo_before_log), (0, 0));
        }
        assert!(refused > 0 && refused < 4, "{refused}");
        assert_eq!(whole.compactions(), 0);
    }

    #[test]
    fn refused_ops_touch_nothing() {
        let mut d = Document::with_ground_sketch();
        d.apply(&rect(0.0)).unwrap();
        let (h, log, depth) = (d.hash(), d.log().len(), d.depth());
        assert!(d.apply(&rect(f64::NAN)).is_err());
        assert!(d.apply(&Op::DeleteObject { object: 9 }).is_err());
        assert_eq!((d.hash(), d.log().len(), d.depth()), (h, log, depth));
    }

    #[test]
    fn replaying_the_log_reproduces_state_and_log() {
        let mut d = Document::with_ground_sketch();
        d.apply(&rect(0.0)).unwrap();
        d.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.5,
        })
        .unwrap();
        d.undo().unwrap();
        d.redo().unwrap();
        d.apply(&Op::SetTag {
            object: 1,
            tag: Some("Legs".into()),
        })
        .unwrap();
        d.apply(&Op::CreateGroup {
            name: "Table".into(),
            objects: vec![1],
        })
        .unwrap();
        let r = Document::replay(d.log()).unwrap();
        assert_eq!(r.hash(), d.hash());
        assert_eq!(r.log_hash(), d.log_hash());
        assert_eq!(
            r.depth(),
            d.depth(),
            "the replay undoes as far as the document did (issue 199)"
        );
        let json = serde_json::to_string(d.log()).unwrap();
        assert!(json.contains(r#"{"op":"undo"}"#));
    }

    #[test]
    fn undo_ring_holds_200_steps() {
        let mut d = Document::with_ground_sketch();
        for i in 0..(UNDO_DEPTH + 25) {
            d.apply(&rect(2.0 * i as f64)).unwrap();
        }
        assert_eq!(d.depth().0, UNDO_DEPTH);
        for _ in 0..UNDO_DEPTH {
            d.undo().unwrap();
        }
        assert!(!d.can_undo());
        assert_eq!(
            d.model().stats().regions,
            25,
            "the oldest 25 steps fell off the ring"
        );
    }

    #[test]
    fn groups_tags_and_delete() {
        let mut d = Document::with_ground_sketch();
        d.apply(&rect(0.0)).unwrap();
        d.apply(&rect(2.0)).unwrap();
        for r in [1, 2] {
            d.apply(&Op::Extrude {
                sketch: 1,
                region: r,
                distance: 0.5,
            })
            .unwrap();
        }
        let g = d
            .apply(&Op::CreateGroup {
                name: "Pair".into(),
                objects: vec![1, 2, 2],
            })
            .unwrap();
        assert_eq!(g, OpOutcome::GroupCreated { group: 1 });
        assert_eq!(d.model().groups()[0].1.objects, vec![1, 2]);
        d.apply(&Op::SetTag {
            object: 2,
            tag: Some("Hidden".into()),
        })
        .unwrap();
        d.apply(&Op::SetTagVisible {
            tag: "Hidden".into(),
            visible: false,
        })
        .unwrap();
        assert!(!d.model().is_visible(2));
        let mesh = crate::mesh::view_mesh(d.model()).unwrap();
        assert_eq!(mesh.triangle_count(), 12, "only the visible box is drawn");
        // What is inside a group is edited inside it (lane 5).
        assert!(d.apply(&Op::DeleteObject { object: 1 }).is_err());
        let depth = d.depth();
        d.apply(&Op::SetContext { node: Some(1) }).unwrap();
        assert_eq!(d.depth(), depth, "opening a group is not an undo step");
        d.apply(&Op::DeleteObject { object: 1 }).unwrap();
        assert_eq!(d.model().groups()[0].1.objects, vec![2]);
        d.apply(&Op::DeleteObject { object: 2 }).unwrap();
        assert_eq!(
            d.model().groups().len(),
            1,
            "the open group stays while it is open"
        );
        d.apply(&Op::LeaveContext).unwrap();
        assert!(d.model().groups().is_empty(), "an emptied group goes away");
        // Undo returns to the group (where the last edit was made), with its solid back.
        d.undo().unwrap();
        assert_eq!(d.model().context(), Some(1));
        assert_eq!(d.model().groups()[0].1.objects, vec![2]);
        for bad in [
            Op::CreateGroup {
                name: " ".into(),
                objects: vec![1],
            },
            Op::CreateGroup {
                name: "x".into(),
                objects: vec![],
            },
            Op::DeleteGroup { group: 7 },
            Op::SetTag {
                object: 5,
                tag: None,
            },
        ] {
            assert!(d.apply(&bad).is_err(), "{bad:?}");
        }
        assert!(Model::new().apply(&Op::Undo).is_err());
    }
}
