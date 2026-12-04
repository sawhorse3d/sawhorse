// The review file's text: JSON with 2-space indent, keys in the order the packet was built (so the
// same model always gives the same file), and short lists of numbers on one line (a point, a box
// corner) so the file stays small enough to paste into a chat. Still plain JSON.

const scalar = (v: unknown) => v === null || typeof v === "number" || typeof v === "boolean";

function one(v: unknown): string {
  if (typeof v === "number") return Number.isFinite(v) ? JSON.stringify(Object.is(v, -0) ? 0 : v) : "null";
  return JSON.stringify(v) ?? "null";
}

export function compactJson(value: unknown, depth = 0): string {
  const pad = "  ".repeat(depth + 1);
  const end = "  ".repeat(depth);
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    if (value.length <= 8 && value.every(scalar)) return `[${value.map(one).join(", ")}]`;
    return `[\n${value.map((v) => pad + compactJson(v, depth + 1)).join(",\n")}\n${end}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => (value as Record<string, unknown>)[k] !== undefined);
    if (!keys.length) return "{}";
    return `{\n${keys.map((k) => `${pad}${JSON.stringify(k)}: ${compactJson((value as Record<string, unknown>)[k], depth + 1)}`).join(",\n")}\n${end}}`;
  }
  return one(value);
}
