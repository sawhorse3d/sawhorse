// The answer of the Carbide Create check, made to read at a glance in a narrow pane: the verdict,
// problems grouped by layer each with its fix on its own line, what to look at, and a small table
// of what the file cuts. One-line forms of a problem are `problemLine` (src/c2d/problem.ts).
import { plainLayer } from "../c2d/summary";
import type { ReactNode } from "react";
import type { C2dCutRow, C2dProblem, C2dResult } from "../c2d/problem";

/** A sentence: first letter capital, ending in a full stop. */
export const sentence = (s: string) => {
  const t = s.trim().replace(/^[a-z]/, (c) => c.toUpperCase());
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

interface Item {
  text: string;
  fix: string;
  n: number;
}
interface Group {
  layer: string | null;
  items: Item[];
}

/** Problems by layer: the whole file first, then the layers as they come (already in file order). Identical lines count once. */
export function groups(list: C2dProblem[]): Group[] {
  const out: Group[] = [];
  for (const p of list) {
    let g = out.find((x) => x.layer === p.layer);
    if (!g) out.push((g = { layer: p.layer, items: [] }));
    const same = g.items.find((i) => i.text === p.text && i.fix === p.fix);
    if (same) same.n++;
    else g.items.push({ text: p.text, fix: p.fix, n: 1 });
  }
  return out.sort((a, b) => Number(b.layer === null) - Number(a.layer === null));
}

function Groups({ list }: { list: C2dProblem[] }) {
  return (
    <>
      {groups(list).map((g) => (
        <section key={g.layer ?? ""} className="c2d-group">
          <h5>
            {g.layer === null ? (
              "This file"
            ) : (
              <>
                {plainLayer(g.layer)}
                {plainLayer(g.layer) === g.layer ? null : <small>{g.layer}</small>}
              </>
            )}
          </h5>
          <ul>
            {g.items.map((i) => (
              <li key={`${i.text}|${i.fix}`}>
                <span>
                  {sentence(i.text)}
                  {i.n > 1 ? <small> (x{i.n})</small> : null}
                </span>
                <span className="c2d-fix">
                  <b>Fix:</b> {sentence(i.fix)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

const MARK = { ok: ["✓", "OK"], warning: ["!", "Check"], problem: ["✕", "Problem"] } as const;
const mm = (n: number) => `${Number(n.toFixed(3))} mm`;

function CutsTable({ rows, open }: { rows: C2dCutRow[]; open: boolean }) {
  if (!rows.length) return null;
  return (
    <details className="c2d-cuts" open={open}>
      <summary>What this file cuts</summary>
      <table>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} data-state={r.state}>
              <td className="c2d-mark">
                <span role="img" aria-label={MARK[r.state][1]}>
                  {MARK[r.state][0]}
                </span>
              </td>
              <td>{r.what}</td>
              <td>{r.toolpath === null ? "No toolpath" : r.bit === null ? r.toolpath : `${r.toolpath}, ${mm(r.bit)} bit`}</td>
              <td>{r.depth === null ? "" : mm(r.depth)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** `afterProblems` is drawn straight under the problems (the fixed-copy box), above the warnings. */
export function C2dResultView({ result: r, afterProblems }: { result: C2dResult; afterProblems?: ReactNode }) {
  const n = r.problems.length;
  const check = r.warnings.length ? <span className="c2d-tocheck">{r.warnings.length} to check</span> : null;
  return (
    <>
      {r.ready ? (
        <div className="c2d-verdict">
          <p className="c2d-ok" role="status" data-testid="c2d-ready">
            Ready to cut
          </p>
          {check}
        </div>
      ) : (
        <div className="c2d-bad" role="alert" data-testid="c2d-problems">
          <div className="c2d-verdict">
            <h4>Do not cut yet</h4>
            <span>
              {n} problem{n === 1 ? "" : "s"}
            </span>
            {check}
          </div>
          <Groups list={r.problems} />
        </div>
      )}
      {afterProblems}
      {r.warnings.length ? (
        <div className="c2d-warn" role="status" data-testid="c2d-warnings">
          <h4>Check these</h4>
          <Groups list={r.warnings} />
        </div>
      ) : null}
      <CutsTable rows={r.cuts} open={r.ready} />
    </>
  );
}
