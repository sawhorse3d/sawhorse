// "Check Carbide Create file": pick (or drop) the .c2d you set up before you cut and get "Ready to
// cut" or the problems that would waste the sheet, by layer, each with its fix. The file is read
// here and goes nowhere (src/c2d/check.ts); nothing is written. Anything it cannot read is a
// problem, never a pass.
import { useRef, useState, type DragEvent } from "react";
import { checkC2d, type C2dResult } from "../c2d/check";
import { loadOptions, saveOptions } from "../c2d/options-store";
import type { CheckOptions } from "../c2d/options";
import { C2dCheckSettings } from "./C2dCheckSettings";
import { C2dFixCopy } from "./C2dFixCopy";
import { C2dResultView } from "./C2dResultView";

async function bytesOf(f: File): Promise<Uint8Array> {
  if (typeof f.arrayBuffer === "function") return new Uint8Array(await f.arrayBuffer());
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => no(r.error);
    r.readAsArrayBuffer(f);
  });
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

export function C2dCheck() {
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [shown, setShown] = useState<{ name: string; file: Uint8Array | null; result: C2dResult; run: number } | null>(null);
  const [over, setOver] = useState(false);
  const [options, setOptions] = useState(loadOptions);

  async function take(f: File) {
    let result: C2dResult;
    let file: Uint8Array | null = null;
    try {
      file = await bytesOf(f);
      result = checkC2d(file, options);
    } catch {
      file = null;
      result = { ready: false, problems: [{ layer: null, text: "This file could not be read", fix: "Pick the .c2d again" }], warnings: [], cuts: [] };
    }
    setShown((s) => ({ name: f.name, file, result, run: (s?.run ?? 0) + 1 }));
  }

  /** A changed setting is kept on this device and the file already picked is checked again. */
  function change(o: CheckOptions) {
    setOptions(o);
    saveOptions(o);
    setShown((s) => (s?.file ? { ...s, result: checkC2d(s.file, o), run: s.run + 1 } : s));
  }

  const drag = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.type === "dragenter") depth.current++;
    if (e.type === "dragleave") depth.current = Math.max(0, depth.current - 1);
    setOver(depth.current > 0);
  };
  const drop = (e: DragEvent) => {
    depth.current = 0;
    setOver(false);
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    void take(f);
  };

  return (
    <div className="c2d-check" data-testid="c2d-check" data-over={over || undefined} onDragEnter={drag} onDragOver={drag} onDragLeave={drag} onDrop={drop}>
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
        {shown ? <small>{shown.name}</small> : <small className="c2d-hint">or drop the .c2d here</small>}
      </div>
      <C2dCheckSettings options={options} onChange={change} />
      {shown ? (
        <C2dResultView
          key={shown.run}
          result={shown.result}
          afterProblems={shown.file ? <C2dFixCopy name={shown.name} file={shown.file} result={shown.result} options={options} /> : null}
        />
      ) : null}
    </div>
  );
}
