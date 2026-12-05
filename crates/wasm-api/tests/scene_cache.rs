//! Lane 108 (#156): the scene the kernel answers picks and snaps from is kept between
//! edits, and after an edit only the solids and sketches the edit touched are worked out
//! again (`sawhorse_inference::scene::SceneCache`). These tests hold it to one rule: after
//! any sequence of edits, the scene `DocCore` answers from is exactly the scene
//! `Scene::build` makes of the whole model at that moment, every value and every order the
//! same (compared through `Debug`, which tells -0.0 from 0.0 and prints every float so that
//! it reads back to the same bits).
//!
//! - every op log the kernel's tests keep (`crates/kernel/tests/golden/*.json` and
//!   `crates/kernel/tests/repro/*.json`), op by op through `DocCore`;
//! - fixed-seed random sequences of the kernel's own ops through every path that changes
//!   the document: ops, undo and redo, plugin batches, imports, save and open, a new
//!   document and a rebuild from the op log; the scene compared after every step in one
//!   pass, and after every few steps in another (so several edits pile up before it is made);
//! - one test per path that changes the document, showing the path makes the scene again;
//! - that a move of one part of a large model works out that part alone.

use std::collections::BTreeMap;

use sawhorse_inference::scene::Scene;
use sawhorse_kernel::Document;
use sawhorse_kernel::model::Op;
use sawhorse_wasm::DocCore;
use serde_json::{Value, json};

/// The scene `d` answers from is the whole model's, bit for bit.
fn check(d: &DocCore, what: &str) {
    let kept = d.scene();
    let fresh = Scene::build(d.document().model());
    if *kept != fresh || format!("{kept:?}") != format!("{fresh:?}") {
        panic!(
            "{what}: the kept scene differs from a fresh build ({} / {} triangles, {} / {} segments, {} / {} arcs)",
            kept.tris.len(),
            fresh.tris.len(),
            kept.segs.len(),
            fresh.segs.len(),
            kept.arcs.len(),
            fresh.arcs.len()
        );
    }
}

fn ops_of(path: &std::path::Path) -> Vec<Value> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    v["ops"].as_array().cloned().unwrap_or_default()
}

fn kernel_logs() -> Vec<std::path::PathBuf> {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../kernel/tests");
    let mut out = Vec::new();
    for dir in ["golden", "repro"] {
        let mut files: Vec<_> = std::fs::read_dir(root.join(dir))
            .unwrap()
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.is_file() && p.extension().is_some_and(|x| x == "json"))
            .collect();
        files.sort();
        out.extend(files);
    }
    out
}

/// Every op log the kernel's tests keep, op by op through `DocCore` (from an empty
/// document, as `Document::replay` starts), the scene checked after every op: with the
/// default scene limit, with 0, and with one these models cross.
#[test]
fn every_kept_op_log_gives_the_fresh_scene_after_every_op() {
    for limit in [None, Some(0), Some(SMALL)] {
        every_kept_op_log_with(limit);
    }
}

fn every_kept_op_log_with(limit: Option<usize>) {
    let (mut logs, mut steps, mut accepted) = (0, 0, 0);
    let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
    let mut stats = sawhorse_inference::scene::SceneStats::default();
    for path in kernel_logs() {
        let ops = ops_of(&path);
        if ops.is_empty() {
            continue;
        }
        logs += 1;
        let mut d = DocCore::from_document(Document::new());
        if let Some(l) = limit {
            d.set_scene_limit_for_test(l);
        }
        check(&d, "an empty document");
        for (i, op) in ops.iter().enumerate() {
            steps += 1;
            if d.apply_json(&op.to_string()).is_ok() {
                accepted += 1;
                *kinds
                    .entry(op["op"].as_str().unwrap_or("?").to_string())
                    .or_default() += 1;
            }
            check(&d, &format!("{} op {i}, limit {limit:?}", path.display()));
        }
        let st = d.scene_stats();
        stats.kept += st.kept;
        stats.whole_over_limit += st.whole_over_limit;
        stats.kept_nothing += st.kept_nothing;
    }
    println!(
        "[scene-cache] limit {limit:?}: {logs} op logs, {steps} ops ({accepted} accepted, {} kinds), the scene checked after each; parts copied {}, scenes made whole for the limit {}, keeping nothing {}",
        kinds.len(),
        stats.kept,
        stats.whole_over_limit,
        stats.kept_nothing
    );
    assert!(logs >= 90, "the kernel's op logs were found ({logs})");
    assert!(kinds.len() >= 40, "{kinds:?}");
    match limit {
        None => assert_eq!(stats.whole_over_limit, 0),
        Some(0) => assert_eq!(stats.kept, 0),
        Some(_) => assert!(stats.kept > 0 && stats.whole_over_limit > 0, "{stats:?}"),
    }
}

/// A small fixed-seed generator (splitmix64).
struct Mix(u64);

impl Mix {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    fn pick<T: Copy>(&mut self, v: &[T]) -> Option<T> {
        (!v.is_empty()).then(|| v[self.below(v.len())])
    }
    fn coin(&mut self) -> bool {
        self.next() & 1 == 1
    }
    /// A position on a quarter-metre grid, or (one time in four) anywhere.
    fn at(&mut self) -> f64 {
        if self.below(4) == 0 {
            (self.next() % 20_000) as f64 / 10_000.0 - 0.5
        } else {
            self.below(9) as f64 * 0.25 - 0.5
        }
    }
    fn size(&mut self) -> f64 {
        [0.1, 0.25, 0.5, 0.75, 0.33][self.below(5)]
    }
}

fn xform(dx: f64, dy: f64, dz: f64, turn: f64) -> Value {
    let (s, c) = turn.to_radians().sin_cos();
    json!({ "linear": [[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]], "translation": [dx, dy, dz] })
}

/// A 24-sided prism as an OBJ, `r` metres round.
fn prism_obj(x: f64, y: f64, r: f64) -> String {
    let n = 24;
    let mut s = String::new();
    for z in [0.0, 0.2] {
        for k in 0..n {
            let a = std::f64::consts::TAU * k as f64 / n as f64;
            s += &format!("v {} {} {}\n", x + r * a.cos(), y + r * a.sin(), z);
        }
    }
    s += "f";
    for k in (0..n).rev() {
        s += &format!(" {}", k + 1);
    }
    s += "\nf";
    for k in 0..n {
        s += &format!(" {}", n + k + 1);
    }
    s += "\n";
    for k in 0..n {
        let (a, b) = (k + 1, (k + 1) % n + 1);
        s += &format!("f {} {} {} {}\n", a, b, n + b, n + a);
    }
    s
}

/// What a random step did, for the tally.
struct Run {
    d: DocCore,
    rng: Mix,
    kinds: BTreeMap<&'static str, (usize, usize)>,
    checks: usize,
    /// Solids and sketches copied and worked out, over every document of the run.
    kept: u64,
    made: u64,
    /// Tree nodes copied and made.
    nodes: (u64, u64),
    /// Scenes made whole because of the limit, and scenes that kept nothing.
    over: (u64, u64),
    /// The scene limit for this run (`None`: the cache's own, `KEEP_LIMIT`).
    limit: Option<usize>,
}

impl Run {
    fn model(&self) -> &sawhorse_kernel::Model {
        self.d.document().model()
    }

    fn objects(&self) -> Vec<u64> {
        self.model().object_ids()
    }

    /// Solids directly in the open context (what most edits may touch).
    fn here(&self) -> Vec<u64> {
        let g = self.model().graph();
        g.objects
            .iter()
            .filter(|o| o.parent == g.context)
            .map(|o| o.id)
            .collect()
    }

    fn nodes(&self) -> Vec<u64> {
        self.model().graph().nodes.iter().map(|n| n.id).collect()
    }

    fn nodes_here(&self) -> Vec<u64> {
        let g = self.model().graph();
        g.nodes
            .iter()
            .filter(|n| n.parent == g.context)
            .map(|n| n.id)
            .collect()
    }

    fn sections(&self) -> Vec<u64> {
        self.model().sections().iter().map(|(id, _)| *id).collect()
    }

    fn face_of(&mut self, object: u64) -> Option<u64> {
        let faces: Vec<u64> = self
            .model()
            .object(object)?
            .brep()
            .faces()
            .map(|(_, f)| f.id)
            .collect();
        self.rng.pick(&faces)
    }

    fn sketch(&mut self) -> u64 {
        let s: Vec<u64> = self.model().sketches().iter().map(|(id, _)| *id).collect();
        self.rng.pick(&s).unwrap_or(1)
    }

    /// Draw a 1 cm square about the middle of face `f` of solid `o`; the new face's id.
    fn square_on(&mut self, o: u64, f: u64) -> Option<u64> {
        let faces: Value = serde_json::from_str(&self.d.faces_json(o).ok()?).ok()?;
        let face = faces.as_array()?.iter().find(|x| x["id"] == f)?;
        let v = |k: &str| -> Option<glam::DVec3> {
            let a = face[k].as_array()?;
            Some(glam::DVec3::new(
                a[0].as_f64()?,
                a[1].as_f64()?,
                a[2].as_f64()?,
            ))
        };
        let (n, c) = (v("normal")?, v("centroid")?);
        let u = n.any_orthonormal_vector();
        let w = n.cross(u);
        let h = 0.005;
        let pts: Vec<[f64; 3]> = [(-h, -h), (h, -h), (h, h), (-h, h)]
            .iter()
            .map(|&(a, b)| (c + u * a + w * b).to_array())
            .collect();
        let before: Vec<u64> = self.face_ids(o);
        self.op(
            "draw",
            json!({"op": "draw", "target": {"on": "face", "object": o, "face": f}, "points": pts, "closed": true}),
        )?;
        self.face_ids(o).into_iter().find(|id| !before.contains(id))
    }

    fn face_ids(&self, o: u64) -> Vec<u64> {
        self.model()
            .object(o)
            .map(|ob| ob.brep().faces().map(|(_, f)| f.id).collect())
            .unwrap_or_default()
    }

    /// A document this run works on: with the run's scene limit, when it has one.
    fn adopt(&self, d: DocCore) -> DocCore {
        if let Some(l) = self.limit {
            d.set_scene_limit_for_test(l);
        }
        d
    }

    /// Count the scenes of the document about to be replaced.
    fn retire(&mut self) {
        let st = self.d.scene_stats();
        self.add(st);
    }

    fn add(&mut self, st: sawhorse_inference::scene::SceneStats) {
        self.kept += st.kept;
        self.made += st.made;
        self.nodes.0 += st.nodes_kept;
        self.nodes.1 += st.nodes_made;
        self.over.0 += st.whole_over_limit;
        self.over.1 += st.kept_nothing;
    }

    fn tally(&mut self, kind: &'static str, ok: bool) {
        let e = self.kinds.entry(kind).or_default();
        if ok {
            e.0 += 1;
        } else {
            e.1 += 1;
        }
    }

    fn op(&mut self, kind: &'static str, op: Value) -> Option<Value> {
        let r = self.d.apply_json(&op.to_string());
        self.tally(kind, r.is_ok());
        r.ok().and_then(|s| serde_json::from_str(&s).ok())
    }

    /// One random step through one of the paths that change the document.
    fn step(&mut self) {
        let r = &mut self.rng;
        let k = r.below(40);
        let (x, y, w, h) = (r.at(), r.at(), r.size(), r.size());
        let up = if r.below(5) == 0 { -r.size() } else { r.size() };
        match k {
            0..=3 => {
                let sk = self.sketch();
                let out = self.op(
                    "add_rectangle",
                    json!({"op": "add_rectangle", "sketch": sk, "x": x, "y": y, "w": w, "h": h}),
                );
                if let Some(reg) = out.and_then(|o| o["regions"][0].as_u64())
                    && self.rng.below(4) != 0
                {
                    self.op(
                        "extrude",
                        json!({"op": "extrude", "sketch": sk, "region": reg, "distance": up}),
                    );
                }
            }
            4 | 5 => {
                let n = [6usize, 12, 24, 5][self.rng.below(4)];
                let r0 = 0.05 + 0.1 * self.rng.below(3) as f64;
                let pts: Vec<[f64; 3]> = (0..n)
                    .map(|i| {
                        let a = std::f64::consts::TAU * i as f64 / n as f64;
                        [x + r0 * a.cos(), y + r0 * a.sin(), 0.0]
                    })
                    .collect();
                let curve = if self.rng.coin() {
                    json!({"kind": "circle", "centre": [x, y, 0.0]})
                } else {
                    json!({"kind": "polygon", "centre": [x, y, 0.0]})
                };
                let mut op = json!({"op": "draw", "target": {"on": "sketch", "sketch": 1}, "points": pts, "closed": true});
                if self.rng.below(3) != 0 {
                    op["curve"] = curve;
                }
                let out = self.op("draw", op);
                if let Some(reg) = out.and_then(|o| o["regions"][0].as_u64())
                    && self.rng.coin()
                {
                    self.op(
                        "extrude",
                        json!({"op": "extrude", "sketch": 1, "region": reg, "distance": up}),
                    );
                }
            }
            6..=8 => {
                let here = self.here();
                if let Some(o) = self.rng.pick(&here)
                    && let Some(f) = self.face_of(o)
                {
                    let dist = [0.1, -0.05, 0.25, -0.5][self.rng.below(4)];
                    self.op(
                        "push_pull",
                        json!({"op": "push_pull", "object": o, "face": f, "distance": dist}),
                    );
                }
            }
            9 | 10 => {
                let here = self.here();
                let nodes = self.nodes_here();
                let objs: Vec<u64> = here
                    .iter()
                    .copied()
                    .filter(|_| self.rng.below(3) == 0)
                    .collect();
                let nds: Vec<u64> = nodes.iter().copied().filter(|_| self.rng.coin()).collect();
                let objs = if objs.is_empty() && nds.is_empty() {
                    self.rng.pick(&here).into_iter().collect()
                } else {
                    objs
                };
                let turn = [0.0, 90.0, 33.0][self.rng.below(3)];
                let xf = xform(self.rng.at(), self.rng.at(), 0.0, turn);
                let kind = ["transform", "copy", "array"][self.rng.below(3)];
                let mut op = json!({"op": kind, "objects": objs, "xform": xf, "nodes": nds});
                if kind == "array" {
                    op["count"] = json!(1 + self.rng.below(3));
                }
                self.op(kind, op);
            }
            11 => {
                if let Some(o) = self.rng.pick(&self.here()) {
                    self.op("delete_object", json!({"op": "delete_object", "object": o}));
                }
            }
            12 | 13 => {
                let mut items: Vec<Value> = self
                    .here()
                    .into_iter()
                    .filter(|_| self.rng.coin())
                    .map(|o| json!({"object": o}))
                    .collect();
                items.extend(
                    self.nodes_here()
                        .into_iter()
                        .filter(|_| self.rng.coin())
                        .map(|n| json!({"node": n})),
                );
                if self.rng.coin() {
                    self.op("make_group", json!({"op": "make_group", "items": items}));
                } else {
                    self.op(
                        "make_component",
                        json!({"op": "make_component", "items": items, "name": "C"}),
                    );
                }
            }
            14 | 15 => {
                // Open a group or instance (nested ones too), and leave it a step later or
                // not at all: edits inside an instance change every copy.
                let nodes = self.nodes();
                let node = if self.rng.below(4) == 0 {
                    None
                } else {
                    self.rng.pick(&nodes)
                };
                if self.model().graph().context.is_some() && self.rng.coin() {
                    self.op("leave_context", json!({"op": "leave_context"}));
                } else {
                    self.op("set_context", json!({"op": "set_context", "node": node}));
                }
            }
            16 => {
                let g = self.model().graph();
                let instances: Vec<u64> = g
                    .nodes
                    .iter()
                    .filter(|n| n.parent == g.context && n.kind == "instance")
                    .map(|n| n.id)
                    .collect();
                let kind = ["make_unique", "explode", "delete_node"][self.rng.below(3)];
                let pool = if kind == "make_unique" {
                    instances
                } else {
                    self.nodes_here()
                };
                if let Some(n) = self.rng.pick(&pool) {
                    if kind == "make_unique" && self.rng.coin() {
                        // An instance with copies: array it first.
                        let xf = xform(0.0, 1.0, 0.0, 0.0);
                        self.op(
                            "array",
                            json!({"op": "array", "objects": [], "xform": xf, "count": 1, "nodes": [n]}),
                        );
                    }
                    self.op(kind, json!({"op": kind, "node": n}));
                }
            }
            17 => {
                let mut items: Vec<Value> = self
                    .here()
                    .into_iter()
                    .map(|o| json!({"object": o}))
                    .collect();
                items.extend(self.nodes_here().into_iter().map(|n| json!({"node": n})));
                if let Some(i) = self.rng.pick(&(0..items.len()).collect::<Vec<_>>()) {
                    let hidden = self.rng.coin();
                    self.op(
                        "set_hidden",
                        json!({"op": "set_hidden", "items": [items[i].clone()], "hidden": hidden}),
                    );
                }
            }
            18 => {
                let tag = ["Legs", "Top"][self.rng.below(2)];
                match self.rng.below(3) {
                    0 => {
                        let items: Vec<Value> = self
                            .here()
                            .into_iter()
                            .filter(|_| self.rng.coin())
                            .map(|o| json!({"object": o}))
                            .collect();
                        self.op(
                            "tag_items",
                            json!({"op": "tag_items", "items": items, "tag": tag}),
                        );
                    }
                    1 => {
                        let v = self.rng.coin();
                        self.op(
                            "set_tag_visible",
                            json!({"op": "set_tag_visible", "tag": tag, "visible": v}),
                        );
                    }
                    _ => {
                        self.op("create_tag", json!({"op": "create_tag", "name": tag}));
                    }
                }
            }
            19 => {
                let objs: Vec<u64> = self
                    .here()
                    .into_iter()
                    .filter(|_| self.rng.coin())
                    .collect();
                let (soft, smooth) = (self.rng.coin(), self.rng.coin());
                let angle = 30.0 + 60.0 * self.rng.below(2) as f64;
                self.op(
                    "soften_edges",
                    json!({"op": "soften_edges", "objects": objs, "angle": angle, "soft": soft, "smooth": smooth}),
                );
            }
            20 | 21 => {
                let secs = self.sections();
                match (self.rng.below(5), self.rng.pick(&secs)) {
                    (0, Some(s)) => {
                        let a = self.rng.coin();
                        self.op(
                            "set_section_active",
                            json!({"op": "set_section_active", "section": s, "active": a}),
                        );
                    }
                    (1, Some(s)) => {
                        self.op("flip_section", json!({"op": "flip_section", "section": s}));
                    }
                    (2, Some(s)) => {
                        self.op(
                            "delete_section",
                            json!({"op": "delete_section", "section": s}),
                        );
                    }
                    (3, _) => {
                        let cuts = self.rng.coin();
                        self.op(
                            "set_style",
                            json!({"op": "set_style", "style": {"section_cuts": cuts}}),
                        );
                    }
                    _ => {
                        let n = [
                            [1.0, 0.0, 0.0],
                            [0.0, -1.0, 0.0],
                            [0.0, 0.0, -1.0],
                            [0.6, 0.8, 0.0],
                        ][self.rng.below(4)];
                        let o = [x, y, 0.1 * self.rng.below(4) as f64];
                        self.op(
                            "add_section",
                            json!({"op": "add_section", "origin": o, "normal": n}),
                        );
                    }
                }
            }
            22 => {
                if self.rng.coin() {
                    let dir = if self.rng.coin() {
                        Value::Null
                    } else {
                        json!([1.0, 0.0, 0.0])
                    };
                    self.op(
                        "add_guide",
                        json!({"op": "add_guide", "point": [x, y, 0.0], "dir": dir}),
                    );
                } else {
                    self.op(
                        "add_dimension",
                        json!({"op": "add_dimension", "a": [x, y, 0.0], "b": [x + w, y, 0.0], "offset": [0.0, -0.1, 0.0]}),
                    );
                }
            }
            23 => {
                if let Some(o) = self.rng.pick(&self.here())
                    && let Some(f) = self.face_of(o)
                {
                    if self.rng.coin() {
                        // A small square drawn on the face splits it; the piece is erased
                        // back into the face around it (or, one time in four, the face
                        // picked is erased, which is mostly refused).
                        let mut target = f;
                        if self.rng.below(4) != 0
                            && let Some(piece) = self.square_on(o, f)
                        {
                            target = piece;
                        }
                        self.op(
                            "erase_face",
                            json!({"op": "erase_face", "object": o, "face": target}),
                        );
                    } else {
                        self.op(
                            "paint",
                            json!({"op": "paint", "target": {"on": "faces", "object": o, "faces": [f]}, "material": null}),
                        );
                    }
                }
            }
            24 | 25 => {
                let r = self.d.undo();
                self.tally("undo", r.is_ok());
                if r.is_ok() && self.rng.coin() {
                    let r = self.d.redo();
                    self.tally("redo", r.is_ok());
                }
            }
            26 | 27 => {
                let r = self.d.redo();
                self.tally("redo", r.is_ok());
            }
            28 | 29 => {
                let obj = prism_obj(x, y, 0.05 + 0.05 * self.rng.below(3) as f64);
                let r = self
                    .d
                    .import("prism.obj", obj.as_bytes(), r#"{"units":"m"}"#);
                self.tally("import", r.is_ok());
            }
            30 | 31 => {
                // A plugin's batch: a box drawn and pulled, the region named by placeholder.
                let batch = json!({"name": "box", "ops": [
                    {"op": "add_rectangle", "sketch": 1, "x": x, "y": y, "w": w, "h": h},
                    {"op": "extrude", "sketch": 1, "region": {"$ref": 0, "path": "regions.0"}, "distance": up},
                ]});
                let r = self.d.apply_named_batch_json(&batch.to_string());
                self.tally("plugin_batch", r.is_ok());
            }
            32 if self.rng.below(3) == 0 => {
                // Save, then open what was saved (the document replaced).
                let before = self.d.scene_stats();
                let ok = match self.d.save_shz("mm", &[], "") {
                    Ok(bytes) => self.d.open_shz(&bytes).is_ok(),
                    Err(_) => false,
                };
                if ok {
                    self.add(before);
                    if let Some(l) = self.limit {
                        self.d.set_scene_limit_for_test(l);
                    }
                }
                self.tally("open", ok);
            }
            33 if self.rng.below(3) == 0 => {
                self.retire();
                self.d = self.adopt(DocCore::default());
                self.tally("new", true);
            }
            34 if self.rng.below(3) == 0 => {
                // The app's rebuild from the op log (a restarted kernel).
                let log = self.d.document().log().to_vec();
                match Document::replay(&log) {
                    Ok(doc) => {
                        self.retire();
                        self.d = self.adopt(DocCore::from_document(doc));
                        self.tally("replay", true);
                    }
                    Err(_) => self.tally("replay", false),
                }
            }
            35 => {
                if let Some(o) = self.rng.pick(&self.here()) {
                    self.op(
                        "rename_object",
                        json!({"op": "rename_object", "object": o, "name": "part"}),
                    );
                }
            }
            36 => {
                // Move the open context's whole contents, or a nested instance from outside.
                let nodes = self.nodes();
                if let Some(n) = self.rng.pick(&nodes) {
                    let xf = xform(0.0, 0.0, self.rng.at(), 0.0);
                    self.op(
                        "transform",
                        json!({"op": "transform", "objects": [], "xform": xf, "nodes": [n]}),
                    );
                }
            }
            38 | 39 if self.rng.coin() => {
                // A curve made plain edges again (a solid's rim or a sketch's), or erased.
                let m = self.model();
                let rims: Vec<(u64, u64)> = m
                    .objects()
                    .iter()
                    .flat_map(|(id, o)| o.curves().keys().map(move |c| (*id, *c)))
                    .collect();
                let strokes: Vec<(u64, u64)> = m
                    .sketches()
                    .iter()
                    .flat_map(|(id, sk)| sk.curves().map(move |(c, _)| (*id, c)))
                    .collect();
                if self.rng.coin()
                    && let Some((o, c)) = self.rng.pick(&rims)
                {
                    self.op(
                        "explode_curve",
                        json!({"op": "explode_curve", "object": o, "curve": c}),
                    );
                } else if let Some((sk, c)) = self.rng.pick(&strokes) {
                    let kind = if self.rng.coin() {
                        "explode_curve"
                    } else {
                        "erase_curve"
                    };
                    self.op(kind, json!({"op": kind, "sketch": sk, "curve": c}));
                }
            }
            37 => {
                let sk = self.sketch();
                let closed = self.rng.coin();
                self.op(
                    "add_polyline",
                    json!({"op": "add_polyline", "sketch": sk, "points": [[x, y], [x + w, y], [x + w, y + h]], "closed": closed}),
                );
            }
            _ => {
                let objs: Vec<u64> = self.objects();
                if let Some(o) = self.rng.pick(&objs) {
                    let flag = [1u8, 2, 4][self.rng.below(3)];
                    self.op(
                        "soften_edges",
                        json!({"op": "soften_edges", "objects": [o], "angle": 89.0, "soft": flag & 1 == 1, "smooth": flag & 2 == 2}),
                    );
                }
            }
        }
    }
}

fn random_runs(
    seed: u64,
    sequences: usize,
    steps: usize,
    every: bool,
    limit: Option<usize>,
) -> (Run, usize, u64, u64) {
    let mut run = Run {
        d: DocCore::default(),
        rng: Mix(seed),
        kinds: BTreeMap::new(),
        checks: 0,
        kept: 0,
        made: 0,
        nodes: (0, 0),
        over: (0, 0),
        limit,
    };
    let mut total = 0;
    for s in 0..sequences {
        run.retire();
        run.d = run.adopt(DocCore::default());
        check(&run.d, "a new document");
        let mut gap = 1 + run.rng.below(4);
        for i in 0..steps {
            run.step();
            total += 1;
            gap -= 1;
            if every || gap == 0 || i + 1 == steps {
                check(&run.d, &format!("seed {seed}, sequence {s}, step {i}"));
                run.checks += 1;
                gap = 1 + run.rng.below(4);
            }
        }
    }
    run.retire();
    let (kept, made) = (run.kept, run.made);
    (run, total, kept, made)
}

fn report(name: &str, run: &Run, total: usize, kept: u64, made: u64) {
    let accepted: usize = run.kinds.values().map(|k| k.0).sum();
    let refused: usize = run.kinds.values().map(|k| k.1).sum();
    println!(
        "[scene-cache] {name}: {total} steps ({accepted} accepted, {refused} refused), {} scene checks; solids and sketches copied {kept}, worked out {made}; tree nodes copied {}, made {}; scenes made whole for the limit {}, keeping nothing {}",
        run.checks, run.nodes.0, run.nodes.1, run.over.0, run.over.1
    );
    for (k, (a, r)) in &run.kinds {
        println!("[scene-cache]   {k:20} {a:5} accepted {r:5} refused");
    }
}

/// The kinds every random pass must reach (accepted at least once).
const MUST_REACH: [&str; 33] = [
    "erase_face",
    "explode_curve",
    "erase_curve",
    "add_rectangle",
    "extrude",
    "draw",
    "push_pull",
    "transform",
    "copy",
    "array",
    "delete_object",
    "make_group",
    "make_component",
    "set_context",
    "leave_context",
    "make_unique",
    "explode",
    "delete_node",
    "set_hidden",
    "tag_items",
    "set_tag_visible",
    "soften_edges",
    "add_section",
    "set_section_active",
    "set_style",
    "add_guide",
    "add_dimension",
    "undo",
    "redo",
    "import",
    "plugin_batch",
    "open",
    "replay",
];

fn reached(run: &Run) {
    for k in MUST_REACH {
        assert!(
            run.kinds.get(k).is_some_and(|c| c.0 > 0),
            "the random steps never landed a {k}: {:?}",
            run.kinds
        );
    }
}

/// A scene limit the random models cross back and forth (bytes, `Scene::size_estimate`):
/// most of them start under it and many grow past it.
const SMALL: usize = 48 * 1024;

/// What each limit must show: the default never stops keeping these small models, 0 never
/// keeps, and `SMALL` does both.
fn limits_held(run: &Run, kept: u64) {
    match run.limit {
        None => assert_eq!(run.over, (0, 0), "the default limit is far off"),
        Some(0) => {
            assert_eq!(kept, 0, "a limit of 0 copies nothing");
            assert_eq!(run.nodes.0, 0, "and no tree node");
            assert!(run.over.0 > 0 && run.over.1 > 0, "{:?}", run.over);
        }
        Some(_) => {
            assert!(kept > 0, "under the limit parts are copied");
            assert!(
                run.over.0 > 0 && run.over.1 > 0,
                "and over it scenes are made whole: {:?}",
                run.over
            );
        }
    }
}

/// Fixed-seed random edits, the scene checked after every step: with the default limit,
/// with 0, and with one the models cross back and forth.
#[test]
fn random_edits_give_the_fresh_scene_after_every_step() {
    for limit in [None, Some(0), Some(SMALL)] {
        let (run, total, kept, made) = random_runs(20_261_201, 200, 60, true, limit);
        report(
            &format!("after every step, limit {limit:?}"),
            &run,
            total,
            kept,
            made,
        );
        reached(&run);
        assert_eq!(run.checks, total);
        limits_held(&run, kept);
        if limit.is_none() {
            assert!(
                kept > made,
                "the kept path was taken ({kept} kept, {made} made)"
            );
        }
    }
}

/// The same with the scene asked for only every one to four steps, so several edits (an
/// undo after an edit, an edit inside an instance then a move of it) pile up between two
/// scenes.
#[test]
fn random_edits_give_the_fresh_scene_when_edits_pile_up() {
    for limit in [None, Some(0), Some(SMALL)] {
        let (run, total, kept, made) = random_runs(1_560_108, 200, 60, false, limit);
        report(
            &format!("every few steps, limit {limit:?}"),
            &run,
            total,
            kept,
            made,
        );
        reached(&run);
        assert!(run.checks < total);
        limits_held(&run, kept);
    }
}

/// A model of `n` boxes in a row.
fn boxes(n: usize) -> DocCore {
    let mut d = DocCore::default();
    d.apply_json(r#"{"op":"add_rectangle","sketch":1,"x":0,"y":0,"w":0.3,"h":0.3}"#)
        .unwrap();
    d.apply_json(r#"{"op":"extrude","sketch":1,"region":1,"distance":0.3}"#)
        .unwrap();
    let a =
        json!({"op": "array", "objects": [1], "xform": xform(0.5, 0.0, 0.0, 0.0), "count": n - 1});
    d.apply_json(&a.to_string()).unwrap();
    d
}

/// Issue 156: a move of one part of a large model works out that part alone, and copies
/// every other part and the sketch (counted, not timed).
#[test]
fn moving_one_part_of_a_large_model_works_out_that_part_alone() {
    let mut d = boxes(400);
    check(&d, "400 boxes");
    let before = d.scene_stats();
    let first = d.document().model().object_ids()[7];
    let mv = json!({"op": "transform", "objects": [first], "xform": xform(0.0, 0.01, 0.0, 0.0)});
    d.apply_json(&mv.to_string()).unwrap();
    check(&d, "one box moved");
    let after = d.scene_stats();
    assert_eq!(after.builds - before.builds, 1);
    assert_eq!(
        after.made - before.made,
        1,
        "only the moved box is worked out"
    );
    assert_eq!(
        after.kept - before.kept,
        400,
        "399 boxes and the ground sketch copied"
    );
    let (nk, nm) = (
        after.nodes_kept - before.nodes_kept,
        after.nodes_made - before.nodes_made,
    );
    assert!(
        nk > 4 * nm,
        "most of the trees copied: {nk} nodes copied, {nm} made"
    );
    // Undo and redo: the box's old and new B-reps are the snapshots' own, so each is one
    // part worked out again.
    for what in ["undo", "redo"] {
        if what == "undo" {
            d.undo().unwrap();
        } else {
            d.redo().unwrap();
        }
        let s0 = d.scene_stats();
        check(&d, what);
        let s1 = d.scene_stats();
        assert_eq!((s1.made - s0.made, s1.kept - s0.kept), (1, 400), "{what}");
    }
    // Asking again without an edit makes nothing.
    let s0 = d.scene_stats();
    let _ = d.scene();
    assert_eq!(d.scene_stats(), s0);
}

/// Issue 156, W5: over 1,000 edits nothing piles up: the cache holds one entry per visible
/// solid and sketch of the last scene, and the scene's lists are those of a fresh build.
#[test]
fn a_thousand_edits_hold_nothing_extra() {
    let mut d = boxes(50);
    let ids = d.document().model().object_ids();
    let mut rng = Mix(7);
    let mut at_100 = 0;
    for i in 0..1000 {
        let o = ids[rng.below(ids.len())];
        let dz = if i % 2 == 0 { 0.01 } else { -0.01 };
        let mv = json!({"op": "transform", "objects": [o], "xform": xform(0.0, 0.0, dz, 0.0)});
        d.apply_json(&mv.to_string()).unwrap();
        if i % 3 == 0 {
            d.undo().unwrap();
        }
        let _ = d.scene();
        if i == 99 {
            at_100 = d.scene_heap_bytes();
        }
    }
    check(&d, "after 1,000 edits");
    let mut fresh_cache = sawhorse_inference::scene::SceneCache::default();
    let _ = fresh_cache.scene(d.document().model());
    let (now, fresh_bytes) = (d.scene_heap_bytes(), fresh_cache.heap_bytes());
    println!(
        "[scene-cache] held after 100 edits {at_100} bytes, after 1,000 {now}, a new cache {fresh_bytes}"
    );
    assert!(
        now <= 2 * fresh_bytes,
        "{now} bytes held, a new cache holds {fresh_bytes}"
    );
    assert!(
        now <= 2 * at_100,
        "{now} bytes held after 1,000 edits, {at_100} after 100"
    );
    let fresh = Scene::build(d.document().model());
    assert_eq!(d.scene().tris.len(), fresh.tris.len());
    assert_eq!(d.held_for_scene(), 51, "50 boxes and the ground sketch");
}

// ---- W4: every path that changes the document makes the scene again --------------------

/// Three boxes, their scene made.
fn ready() -> DocCore {
    let d = boxes(3);
    check(&d, "three boxes");
    d
}

fn changed_by(d: &DocCore, before: u64, what: &str) {
    assert_eq!(
        d.scene_stats().builds,
        before,
        "{what}: no scene made before it is asked for"
    );
    check(d, what);
    assert_eq!(d.scene_stats().builds, before + 1, "{what}: one scene made");
}

#[test]
fn an_op_makes_the_scene_again() {
    let mut d = ready();
    let b = d.scene_stats().builds;
    d.apply_json(r#"{"op":"delete_object","object":1}"#)
        .unwrap();
    changed_by(&d, b, "an op");
    assert_eq!(d.scene().tris.len(), 2 * 12, "two boxes left");
}

#[test]
fn undo_and_redo_make_the_scene_again() {
    let mut d = ready();
    d.apply_json(r#"{"op":"delete_object","object":1}"#)
        .unwrap();
    check(&d, "deleted");
    let b = d.scene_stats().builds;
    d.undo().unwrap();
    changed_by(&d, b, "undo");
    assert_eq!(d.scene().tris.len(), 3 * 12);
    d.redo().unwrap();
    changed_by(&d, b + 1, "redo");
    assert_eq!(d.scene().tris.len(), 2 * 12);
}

#[test]
fn a_refused_op_leaves_the_scene_as_it_was() {
    let mut d = ready();
    let b = d.scene_stats();
    assert!(
        d.apply_json(r#"{"op":"delete_object","object":99}"#)
            .is_err()
    );
    let _ = d.scene();
    assert_eq!(d.scene_stats(), b, "nothing made again");
}

#[test]
fn a_plugin_batch_makes_the_scene_again() {
    let mut d = ready();
    let b = d.scene_stats().builds;
    let batch = json!({"name": "box", "ops": [
        {"op": "add_rectangle", "sketch": 1, "x": 3.0, "y": 0.0, "w": 0.2, "h": 0.2},
        {"op": "extrude", "sketch": 1, "region": {"$ref": 0, "path": "regions.0"}, "distance": 0.2},
    ]});
    d.apply_named_batch_json(&batch.to_string()).unwrap();
    changed_by(&d, b, "a plugin batch");
    assert_eq!(d.scene().tris.len(), 4 * 12);
}

#[test]
fn an_import_makes_the_scene_again() {
    let mut d = ready();
    let b = d.scene_stats().builds;
    d.import(
        "p.obj",
        prism_obj(5.0, 0.0, 0.1).as_bytes(),
        r#"{"units":"m"}"#,
    )
    .unwrap();
    changed_by(&d, b, "an import");
    assert_eq!(d.scene().tris.len(), 3 * 12 + 92);
}

#[test]
fn open_new_and_a_replay_start_a_new_scene() {
    let d = ready();
    let saved = d.save_shz("mm", &[], "").unwrap();
    let mut other = DocCore::default();
    check(&other, "a new document");
    assert_eq!(other.scene().tris.len(), 0);
    other.open_shz(&saved).unwrap();
    assert_eq!(
        other.scene_stats(),
        Default::default(),
        "open starts a new cache"
    );
    check(&other, "opened");
    assert_eq!(other.scene().tris.len(), 3 * 12);
    let replayed = DocCore::from_document(Document::replay(d.document().log()).unwrap());
    check(&replayed, "replayed");
    assert_eq!(replayed.scene().tris.len(), 3 * 12);
    // A file that does not open changes nothing, the scene included.
    let b = other.scene_stats();
    assert!(other.open_shz(b"not a file").is_err());
    let _ = other.scene();
    assert_eq!(other.scene_stats(), b);
}

/// Opening and closing a group is logged (it replays) but changes nothing drawn: the scene
/// is made again (every op marks it), and every part is copied.
#[test]
fn opening_a_group_copies_every_part() {
    let mut d = ready();
    d.apply_json(r#"{"op":"make_group","items":[{"object":1},{"object":2}]}"#)
        .unwrap();
    check(&d, "grouped");
    let node = d.document().model().graph().nodes[0].id;
    let s0 = d.scene_stats();
    d.apply_json(&json!({"op": "set_context", "node": node}).to_string())
        .unwrap();
    check(&d, "opened");
    let s1 = d.scene_stats();
    assert_eq!((s1.made - s0.made, s1.kept - s0.kept), (0, 4));
}

/// The op kinds a model can change through, besides `Op`: none is missing from the paths
/// above (a reminder for whoever adds one: `DocCore`'s `doc` changes only in `apply_json`,
/// `apply_named_batch_json` and `import`, and is replaced only by `open_shz` and the
/// constructors).
#[test]
fn the_ops_json_round_trip_keeps_them_ops() {
    let op: Op = serde_json::from_str(r#"{"op":"undo"}"#).unwrap();
    assert!(matches!(op, Op::Undo));
}
