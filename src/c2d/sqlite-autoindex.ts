// Finds which column each automatic index of a table sits on. SQLite makes one index per
// PRIMARY KEY or UNIQUE constraint (named sqlite_autoindex_<table>_<n>, n counting the
// constraints in declaration order) except an INTEGER PRIMARY KEY, which is the rowid itself.
// Only single-column constraints on a plain TEXT column are understood; anything else throws,
// because the writer must rebuild these indexes exactly.
import { fail, tableDefinitions } from "./sqlite-record";

const NON_COLUMN = /^(?:PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i;
const NAME = /^(?:"([^"]+)"|\[([^\]]+)\]|`([^`]+)`|(\S+))/;
const TABLE_CONSTRAINT = /^(?:CONSTRAINT\s+(?:"[^"]*"|\S+)\s+)?(PRIMARY\s+KEY|UNIQUE)\s*\(([^)]*)\)\s*$/i;

/** A column definition split into its name and the rest (type and constraints). */
function splitDef(def: string): { name: string; rest: string } {
  const m = NAME.exec(def);
  if (!m) fail("unreadable column definition");
  return { name: m[1] ?? m[2] ?? m[3] ?? m[4], rest: def.slice(m[0].length).trim() };
}

/** For each automatic index of the table, in order, the index of its key column. */
export function autoindexKeys(sql: string): number[] {
  if (sql.includes("'")) fail("a table definition with a string literal");
  const defs = tableDefinitions(sql);
  const columns = defs.filter((d) => !NON_COLUMN.test(d));
  const parts = columns.map(splitDef);
  const names = parts.map((p) => p.name);
  const keys: number[] = [];

  const useColumn = (at: number): void => {
    const rest = parts[at].rest;
    if (!/^TEXT\b/i.test(rest)) fail(`index key column ${names[at]} is not declared TEXT`);
    if (/\b(?:COLLATE|DESC|ASC)\b/i.test(rest)) fail(`index key column ${names[at]} has a collation or direction`);
    keys.push(at);
  };

  columns.forEach((def, at) => {
    const pk = /\bPRIMARY\s+KEY\b/i.test(def);
    const unique = /\bUNIQUE\b/i.test(def);
    if (pk && unique) fail("a column that is both PRIMARY KEY and UNIQUE");
    if (pk && /\bINTEGER\s+PRIMARY\s+KEY\b/i.test(def)) {
      if (/\bDESC\b/i.test(def)) fail("an INTEGER PRIMARY KEY DESC");
      return;
    }
    if (pk || unique) useColumn(at);
  });
  for (const def of defs.filter((d) => NON_COLUMN.test(d))) {
    if (/^(?:CHECK|FOREIGN)\b/i.test(def)) continue;
    const m = TABLE_CONSTRAINT.exec(def);
    if (!m) fail("a table constraint this writer does not understand");
    const col = m[2].trim().replace(/^["[`]?([^"\]`]*)["\]`]?$/, "$1");
    const at = names.indexOf(col);
    if (at < 0 || /[,\s]/.test(col)) fail("a multi-column or unknown index key");
    if (/^PRIMARY/i.test(m[1]) && /^INTEGER\b/i.test(parts[at].rest)) fail("a table-level INTEGER PRIMARY KEY");
    useColumn(at);
  }
  return keys;
}
