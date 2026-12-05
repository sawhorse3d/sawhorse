// "Save a fixed copy", under the problems of a checked Carbide Create file: the settings Sawhorse
// can put right by itself, listed, and one button that saves a new file with them made
// (src/c2d/fixed.ts). The picked file is never changed. If a sound copy cannot be made, it says so
// and saves nothing.
import { useMemo, useState } from "react";
import { fixedCopy, type FixedCopy } from "../c2d/fixed";
import { DEFAULT_OPTIONS, type CheckOptions } from "../c2d/options";
import type { C2dResult } from "../c2d/problem";
import { plainLayer } from "../c2d/summary";
import { saveFile, type FileType } from "../io/files";

const C2D_TYPE: FileType = { description: "Carbide Create file", mime: "application/octet-stream", extensions: [".c2d"] };

/** "sheet 1.c2d" is saved as "sheet 1-fixed.c2d". */
export const fixedName = (name: string): string => `${name.replace(/\.c2d$/i, "")}-fixed.c2d`;

/** Save the bytes where the person chooses; the saved name, or null when they cancel. */
export type SaveCopy = (name: string, bytes: Uint8Array) => Promise<string | null>;
const saveWithDialog: SaveCopy = async (name, bytes) => (await saveFile(name, bytes, C2D_TYPE))?.name ?? null;

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The layer in plain words; a toolpath on several layers names each. */
const layerWords = (layer: string) => layer.split(", ").map(plainLayer).join(" and ");

interface Props {
  /** The picked file's name and bytes, and its check. */
  name: string;
  file: Uint8Array;
  result: C2dResult;
  /** The check settings the result was made with. */
  options?: CheckOptions;
  save?: SaveCopy;
}

export function C2dFixCopy({ name, file, result, options = DEFAULT_OPTIONS, save = saveWithDialog }: Props) {
  const copy = useMemo<FixedCopy | Error | null>(() => {
    try {
      return fixedCopy(file, options);
    } catch (e) {
      return e instanceof Error ? e : new Error("unknown");
    }
  }, [file, options]);
  const [saved, setSaved] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  if (result.ready || copy === null) return null;
  if (copy instanceof Error) {
    return (
      <p className="c2d-nofix" data-testid="c2d-nofix">
        Sawpeoko could not make a fixed copy of this file ({copy.message}). Fix these in Carbide Create.
      </p>
    );
  }

  const left = copy.result.problems.length;
  const fixedCount = result.problems.length - left;
  async function onSave() {
    setFailed(false);
    try {
      const as = await save(fixedName(name), (copy as FixedCopy).file);
      if (as) setSaved(as);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="c2d-fixcopy" data-testid="c2d-fixcopy">
      <h4>
        Sawpeoko can fix {fixedCount} of {many(result.problems.length, "problem")}
      </h4>
      <ul>
        {copy.fixes.map((f) => (
          <li key={`${f.rowid}|${f.text}`}>
            <span className="c2d-fixlayer">{layerWords(f.layer)}</span>
            {f.text}
          </li>
        ))}
      </ul>
      {copy.thickness !== null && copy.fixes.some((f) => f.text.startsWith("Depth")) ? (
        <p className="c2d-thick" data-testid="c2d-thick">
          The depths use the sheet thickness in this file's Job Setup, {Number(copy.thickness.toFixed(3))} mm. Measure your sheet: if it differs, set it in Carbide Create first.
        </p>
      ) : null}
      <p className="c2d-after" data-testid="c2d-after">
        {left === 0 ? "The copy comes out ready to cut." : `${many(left, "problem")} left for you in Carbide Create.`}
      </p>
      <button type="button" className="btn primary" onClick={() => void onSave()} title="Saves a new file with these settings changed. Your file is not changed.">
        Save a fixed copy
      </button>
      {saved ? (
        <p className="c2d-saved" role="status" data-testid="c2d-saved">
          Saved {saved}. Open it in Carbide Create, look at the simulation, then save it there before you cut. {saved.split(/[\\/]/).pop() === name ? "You saved it over your first file." : "Your first file is unchanged."}
        </p>
      ) : null}
      {failed ? (
        <p className="c2d-nofix" role="alert">
          The copy could not be saved. Nothing was written.
        </p>
      ) : null}
    </div>
  );
}
