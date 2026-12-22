// Issue 201: the ids of sketch regions as everything outside the kernel knows them.
//
// When the kernel starts its op log over (past its byte budget, or at an Undo or Redo of a
// step older than the log) it goes on with the model read back from the log's one `restore`,
// and the regions of each sketch are numbered anew: 2 may be another board's outline than it
// was. Every other id stays. The app holds region ids in many places (the selection, what is
// under the cursor, Push/Pull's target, tools between two clicks, the selections remembered
// for Undo, plugins, an op still waiting for its turn), so none of them is asked to know:
// the worker, the one door to the kernel, gives every numbering its own range. The app's id is
// the kernel's plus `base`, and at each new numbering `base` moves past every id given
// before. An id of an earlier numbering then names nothing in the scene, and reaches the
// kernel as 0, which no region ever has, so the kernel refuses it as it does the id of any
// region that is gone. Until the log is first started over the two are the same.
//
// What a number is follows from the kind of the thing it is in, never from its key alone: the
// `inside` of a stroke drawn in a sketch is a region, that of one drawn on a solid a face. So
// each kind with a region id is written out below. A new one in types.ts that is not does not
// compile; one in the kernel's own types fails regionIds.test.ts.
import type { Entity, Inference, KernelOp, OffsetSource, OpOutcome, Picked, Profile, RegionRange, SceneData, SurfaceHit, WorkerRequest, WorkerResponse } from "./types";

type To = (id: number) => number;

/** What a kind left to a `default` below has none of: the keys a region id is under, and those
 * of the parts that hold one. */
type NoRegion = { region?: never; regions?: never; inside?: never; source?: never; profile?: never; ops?: never; outcomes?: never };

/** A plugin's batch holds what the plugin wrote: a placeholder ({"$ref": 0, "path":
 * "regions.0"}), and whatever is no id, is left as it is, for the kernel to resolve or refuse. */
const one = <T>(id: T, to: To): T => (typeof id === "number" ? (to(id) as T) : id);
const list = <T>(ids: T, to: To): T => (Array.isArray(ids) ? (ids.map((id) => one(id, to)) as T) : ids);
/** [sketch, region]. */
const pairs = (ps: [number, number][], to: To) => ps.map(([sketch, region]): [number, number] => [sketch, to(region)]);

/** The region ids an op names, replaced in it. */
function inOp(op: KernelOp | null | undefined, to: To): void {
  if (!op) return;
  switch (op.op) {
    case "extrude":
    case "erase_region":
      op.region = one(op.region, to);
      return;
    case "transform_sketch":
      op.regions = list(op.regions, to);
      return;
    case "offset":
      inSource(op.source, to);
      return;
    case "follow_me":
      inSource(op.profile, to);
      return;
    case "batch":
      if (Array.isArray(op.ops)) for (const o of op.ops) inOp(o, to);
      return;
    default:
      op satisfies NoRegion & { op: string };
  }
}

/** What Offset and Follow Me act on. */
function inSource(s: OffsetSource | Profile | null | undefined, to: To): void {
  if (s?.of === "region") s.region = one(s.region, to);
}

/** The region ids in what an op did. */
function inOutcome(o: OpOutcome, to: To): void {
  switch (o.kind) {
    case "sketch_edited":
    case "object_collapsed":
      o.regions = list(o.regions, to);
      return;
    case "drawn":
      // On a solid (no sketch) `inside` is the face the stroke encloses.
      if (o.sketch === null) return;
      o.regions = list(o.regions, to);
      o.inside = one(o.inside, to);
      return;
    case "sketch_moved":
    case "sketch_copied":
      o.regions = pairs(o.regions, to);
      return;
    case "batch":
      for (const x of o.outcomes) inOutcome(x, to);
      return;
    default:
      o satisfies NoRegion & { kind: string };
  }
}

/** Something pointed at, or the surface under the cursor. */
function inEntity(e: Entity | SurfaceHit["at"] | null | undefined, to: To): void {
  if (e?.kind === "region") e.region = to(e.region);
}

function inPicked(p: Picked | null | undefined, to: To): void {
  inEntity(p?.entity, to);
  inEntity(p?.surface?.at, to);
}

function inInference(i: Inference | null | undefined, to: To): void {
  inEntity(i?.entity, to);
  inEntity(i?.surface?.at, to);
  inEntity(i?.adjacent?.at, to);
  inPicked(i?.picked, to);
}

export class RegionIds {
  private range: RegionRange = { base: 0, top: 0 };
  /** How many times the kernel had started its log over when the range last moved. */
  private epoch = 0;

  /** A document made new, opened or replayed. `range`: the app's ids go on from there (the same
   * document rebuilt in a fresh worker, client.ts). */
  start(range?: RegionRange): void {
    this.range = range ? { ...range } : { base: 0, top: 0 };
    this.epoch = 0;
  }

  /** The kernel has started its log over `epoch` times: true, and the range moved, when that
   * is more than when last told. */
  renumbered(epoch: number): boolean {
    if (epoch === this.epoch) return false;
    this.epoch = epoch;
    this.range.base = this.range.top;
    return true;
  }

  /** For the app to give back when it has the document rebuilt. */
  now(): RegionRange {
    return { ...this.range };
  }

  /** A request on its way to the kernel, its region ids made the kernel's (in place). */
  toKernel(req: WorkerRequest): void {
    const { base } = this.range;
    if (base === 0) return;
    // What is not an id at all is the kernel's to refuse, as it is.
    const to = (id: number) => (id > base ? id - base : id > 0 ? 0 : id);
    if (req.kind === "apply") inOp(req.op, to);
    else if (req.kind === "namedBatch") inOp({ op: "batch", ops: req.ops as KernelOp[] }, to);
    else if (req.kind === "offsetPreview") inSource(req.source, to);
    else if (req.kind === "outline" && req.part === "region") req.index = to(req.index);
    else if (req.kind === "exportFile" && req.options.outline?.kind === "region") req.options.outline.index = to(req.options.outline.index);
  }

  private toApp = (id: number): number => {
    const mine = this.range.base + id;
    if (mine > this.range.top) this.range.top = mine;
    return mine;
  };

  /** What an op did, a pick, a snap: its region ids made the app's (in place). */
  answer(res: WorkerResponse & { ok: true }): void {
    if (res.outcome) inOutcome(res.outcome, this.toApp);
    inPicked(res.picked, this.toApp);
    inInference(res.inference, this.toApp);
  }

  /** The same for a scene, whose regions are the mesh's parts. */
  scene(s: SceneData): void {
    for (const p of s.mesh.parts) if (p.kind === "region") p.index = this.toApp(p.index);
  }
}
