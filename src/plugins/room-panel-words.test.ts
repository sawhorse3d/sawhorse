// The room panel's help lines are short: the control comes first, one sentence, and the reasons are
// folded under "Why?" (a note's `more`). The check's findings and the status line are not help and
// stay as they are. Drives the plugin's real panel code against a stand-in for the host.
import { describe, expect, it, vi } from "vitest";
import { checkField } from "./panel";
import { check, emptyRoom, type Cab, type Run } from "../../plugins/room-layout/room.js";

type Raw = { type: string; id?: string; text?: string; more?: string; tone?: string; value?: unknown };
const seen: { cfg?: { onChange(id: string, values: Record<string, unknown>): Promise<void> }; body: Raw[] } = { body: [] };

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const store = { get: async () => undefined, set: async () => {} };
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      k === "registerPanel"
        ? async (cfg: { body: Raw[] }) => {
            seen.cfg ??= cfg as never;
            seen.body = cfg.body;
            return { setBody: async (b: Raw[]) => void (seen.body = b), update: async () => {} };
          }
        : any(),
  });
  return { events: any(), model: any(), storage: { app: store, document: store }, ui, units: { system: () => "frac-in", format: (m: number) => `${(m / 0.0254).toFixed(3)} in` } };
});

async function drive() {
  // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
  await import("../../plugins/room-layout/main.js");
  const cfg = seen.cfg!;
  const group = async (id: string) => {
    await cfg.onChange(id, { [id]: true });
    return seen.body.filter((f) => f.type === "note" && f.tone === "info" && f.id !== "status");
  };
  return { group, cfg };
}

describe("room panel words", () => {
  it("one name for one thing: Uppers for the kind, Depth of new runs", async () => {
    const { group } = await drive();
    await group("runs");
    const kind = seen.body.find((f) => f.id === "runKind") as unknown as { options: { value: string; label: string }[] };
    expect(kind.options.map((o) => o.label)).toEqual(["Base", "Uppers", "Tall"]);
    expect((seen.body.find((f) => f.id === "runDepth") as unknown as { label: string }).label).toBe("Depth of new runs");
  });

  it("every help line in each group is at most 110 characters, one short sentence, reasons folded", async () => {
    const { group } = await drive();
    const shown: Record<string, Raw[]> = {};
    for (const id of ["room", "runs", "openings", "cabinets"]) shown[id] = await group(id);
    expect(shown.room.map((n) => n.id)).toContain("paintNote");
    expect(shown.cabinets.map((n) => n.id)).toContain("nestNote");
    for (const [name, list] of Object.entries(shown)) {
      for (const n of list) {
        expect(n.text!.length, `${name}: ${n.text}`).toBeLessThanOrEqual(110);
        expect(() => checkField({ ...n, type: "note" }, name)).not.toThrow();
      }
    }
    // The painter's note: what to do first; the half wall's and invisible wall's reasons one click away.
    const paint = shown.room.find((n) => n.id === "paintNote")!;
    expect(paint.text).toBe("Pick a kind, then click corners on the floor.");
    expect(paint.text!.split(/\s+/).length).toBeLessThanOrEqual(14);
    expect(paint.more).toContain("Straight unless you hold Alt.");
    expect(paint.more).toContain("Half wall: a peninsula's spine, base runs on both faces under one top.");
    expect(paint.more).toContain("An invisible wall has no thickness: the runs' backs meet on it.");
    // A short note stays as it was, with nothing folded.
    expect(shown.cabinets.find((n) => n.id === "nestNote")).toMatchObject({ text: "The room is left out of the cut list: Nesting cuts every cabinet here at once." });
    expect(shown.cabinets.find((n) => n.id === "nestNote")!.more).toBeUndefined();
  });

  it("the status line and the check's findings are untouched", async () => {
    const { group } = await drive();
    await group("room");
    expect(seen.body.find((f) => f.id === "status")).toMatchObject({ text: "Click Wall, then click the room's inside corners.", tone: "info" });
    // The check (pure): its findings are read verbatim.
    const IN = 0.0254;
    const fmt = (m: number) => `${Math.round((m / IN) * 1000) / 1000}`;
    const rm = emptyRoom(false);
    rm.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
    rm.walls.closed = true;
    const run: Run = { id: "A", wall: 0, from: 0, to: 100 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 };
    rm.runs = [run, { ...run, id: "B", from: 90 * IN, to: 130 * IN }];
    const box = { min: [0, -0.75 * IN, 0] as [number, number, number], max: [24 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };
    const turned: Cab = { id: 7, name: "Base 7", ...box, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [10 * IN, 0, 0] } };
    const texts = check(rm, [turned], fmt).map((f) => f.text);
    expect(texts).toContain("Runs A and B overlap on wall 1: shorten one (Change run).");
    expect(texts).toContain("Base 7 is not square to run A, or faces the wall: Place it again.");
  });
});
