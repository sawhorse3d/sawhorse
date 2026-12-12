import { useState } from "react";
import { heightGrid, heightsOf, type ProjectSetup } from "../cam/project";
import { machineLine } from "./TopBar";

/** What the card needs from the app (the same handlers the Shop menu calls). */
export interface StartCardData {
  /** The saved project setup (null: none yet); the first step shows a tick and its line. */
  setup: ProjectSetup | null;
  metric: boolean;
  onProjectSetup: () => void;
  onPlans: () => void;
  onReview: () => void;
}

/** Where the card's hiding is kept (this device only). */
export const START_HIDDEN_KEY = "sawhorse.startCard.hidden";

function storedHidden(): boolean {
  try {
    return localStorage.getItem(START_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

const IN = 0.0254;
/** A thickness as the calipers read it: 0.780 in, 19.81 mm. */
const caliper = (m: number, metric: boolean) => (metric ? `${(m * 1000).toFixed(2)} mm` : `${(m / IN).toFixed(3)} in`);

/** A height as a tape reads it: the nearest 1/16 in ("31 5/16 in"), or whole millimetres. */
function height(m: number, metric: boolean): string {
  if (metric) return `${Math.round(m * 1000)} mm`;
  const sixteenths = Math.round((m / IN) * 16);
  const whole = Math.floor(sixteenths / 16);
  let n = sixteenths - whole * 16;
  let den = 16;
  while (n && n % 2 === 0) {
    n /= 2;
    den /= 2;
  }
  return `${n ? `${whole} ${n}/${den}` : `${whole}`} in`;
}

/** What the kept project specifies, a line each: the sheets by name and caliper thickness, the
 * base, the edges, and what a typed size means. The last line is there with no setup too: the
 * owner's rule is that a cabinet is measured finished, and the depth is the one size that is not. */
export function specLines(setup: ProjectSetup | null, metric: boolean): string[] {
  const out: string[] = [];
  if (setup) {
    const sheets: string[] = [];
    // Answers kept by an older version may lack a field: each is read only if it is a number.
    const t = setup.thickness ?? { carcass: null, box: null, back: null };
    const is = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    if (is(t.carcass)) sheets.push(`${setup.carcassName?.trim() || "carcass"} ${caliper(t.carcass, metric)}`);
    for (const m of setup.moreCarcass ?? []) if (is(m.thickness) && m.name.trim()) sheets.push(`${m.name.trim()} ${caliper(m.thickness, metric)}`);
    if (is(t.box)) sheets.push(`drawer boxes ${caliper(t.box, metric)}`);
    if (is(t.back)) sheets.push(`backs ${caliper(t.back, metric)}`);
    if (sheets.length) out.push(`Sheets: ${sheets.join(", ")}.`);
    out.push(setup.base === "frame" ? "Base: ladder base, no toe kicks." : "Base: a toe kick in each cabinet.");
    if (setup.facing && is(setup.facing.thickness)) out.push(`Edges: ${setup.facing.name?.trim() || "laminate"} facing, ${(setup.facing.thickness * 1000).toFixed(2)} mm.`);
  }
  if (setup?.heights) {
    const h = setup.heights;
    const d = heightsOf(h, setup.base, heightGrid(metric));
    out.push(`Heights: counter ${height(h.counter, metric)}, ${setup.base === "frame" ? "base boxes" : "base cabinets"} ${height(d.baseBox, metric)}, uppers ${height(h.upperBottom, metric)} to ${height(d.upperTop, metric)}.`);
  }
  out.push("Sizes: width and height are finished. Depth is the box; Size shows it with the doors.");
  return out;
}

export type StartDestination = "room" | "cabinet" | "cutlist";

/** The shop's path on an empty model: five steps, each a way to the place that does it. */
export function StartCard({ start, go }: { start: StartCardData; go?: (destination: StartDestination) => void }) {
  const [hidden, setHidden] = useState(storedHidden);
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(START_HIDDEN_KEY, "1");
    } catch {
      /* storage blocked: hidden until the page is reloaded */
    }
  };
  return (
    <div className="start" data-testid="start-card">
      <h4>
        <span>Kitchen on the Shapeoko</span>
        <button type="button" className="linkish" onClick={hide}>
          Hide
        </button>
      </h4>
      <ol>
        <li>
          <button type="button" className="btn" onClick={start.onProjectSetup}>
            Project setup
          </button>
          {start.setup ? <span data-testid="start-setup">✓ {machineLine(start.setup, start.metric)}</span> : null}
        </li>
        <li>
          <button type="button" className="btn" onClick={() => go?.("room")}>
            Draw the room
          </button>
        </li>
        <li>
          <button type="button" className="btn" onClick={() => go?.("cabinet")}>
            Make cabinets
          </button>
        </li>
        <li>
          <button type="button" className="btn" onClick={() => go?.("cutlist")}>
            Nest and save files
          </button>
        </li>
        <li>
          <span>Plans and review</span>
          <button type="button" className="btn" onClick={start.onPlans}>
            Build plans
          </button>
          <button type="button" className="btn" onClick={start.onReview}>
            Review file
          </button>
        </li>
      </ol>
      <div className="note" data-testid="start-spec">
        {specLines(start.setup, start.metric).map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
    </div>
  );
}
