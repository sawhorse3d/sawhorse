// "Check Carbide Create file": drop the .c2d you set up before you cut and get "Ready to cut" or
// the problems that would waste the sheet, one line each. The file is read here and goes nowhere
// (src/c2d/check.ts); nothing is written. Anything it cannot read is a problem, never a pass.
import { useRef, useState } from "react";
import { checkC2d, problemLine, type C2dResult } from "../c2d/check";

async function bytesOf(f: File): Promise<Uint8Array> {
  if (typeof f.arrayBuffer === "function") return new Uint8Array(await f.arrayBuffer());
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => no(r.error);
    r.readAsArrayBuffer(f);
  });
}

/** The same line said twice is one line, with its count. */
function lines(list: C2dResult["problems"]): string[] {
  const n = new Map<string, number>();
  for (const p of list) n.set(problemLine(p), (n.get(problemLine(p)) ?? 0) + 1);
  return [...n].map(([l, c]) => (c > 1 ? `${l} (x${c})` : l));
}

export function C2dCheck() {
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<{ name: string; result: C2dResult } | null>(null);

  async function take(f: File) {
    let result: C2dResult;
    try {
      result = checkC2d(await bytesOf(f));
    } catch {
      result = { ready: false, problems: [{ layer: null, text: "This file could not be read", fix: "Pick the .c2d again" }], warnings: [] };
    }
    setShown({ name: f.name, result });
  }

  const r = shown?.result;
  return (
    <div className="c2d-check" data-testid="c2d-check">
      <div className="c2d-file">
        <button type="button" className="btn" onClick={() => input.current?.click()} title="Read the .c2d you made in Carbide Create and say if it is ready to cut. The file is not changed or sent anywhere.">
          Check Carbide Create file
        </button>
        <input
          ref={input}
          type="file"
          hidden
          accept=".c2d"
          aria-label="Carbide Create file"
          data-testid="c2d-input"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (f) void take(f);
          }}
        />
        {shown ? <small>{shown.name}</small> : null}
      </div>
      {r?.ready ? (
        <p className="c2d-ok" role="status" data-testid="c2d-ready">
          Ready to cut
        </p>
      ) : null}
      {r && !r.ready ? (
        <div className="c2d-bad" role="alert" data-testid="c2d-problems">
          <b>
            Do not cut yet: {r.problems.length} problem{r.problems.length === 1 ? "" : "s"}
          </b>
          <ul>
            {lines(r.problems).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {r?.warnings.length ? (
        <div className="c2d-warn" role="status" data-testid="c2d-warnings">
          Check:
          <ul>
            {lines(r.warnings).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
