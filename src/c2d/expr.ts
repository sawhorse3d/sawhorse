// Carbide Create lets a depth be a sum in the sheet thickness `t` ("t", "t+0.5", "t*0.5"). This
// reads one: numbers, `t`, + - * /, brackets, a minus in front, spaces. Nothing else is accepted
// and nothing is run as code; a text it does not understand, or `t` with no thickness, is null.

type Tok = number | "t" | "+" | "-" | "*" | "/" | "(" | ")";

const NUMBER = /^(?:\d+\.?\d*|\.\d+)/;

function tokens(text: string): Tok[] | null {
  const out: Tok[] = [];
  let rest = text.trim();
  while (rest) {
    const n = NUMBER.exec(rest);
    if (n) {
      out.push(Number(n[0]));
      rest = rest.slice(n[0].length).trimStart();
    } else if ("t+-*/()".includes(rest[0])) {
      out.push(rest[0] as Tok);
      rest = rest.slice(1).trimStart();
    } else return null;
  }
  return out;
}

/** The value of a depth text like "t+0.5" (null when it cannot be worked out). */
export function evalDepth(text: string, thickness: number | null): number | null {
  const toks = text.length > 200 ? null : tokens(text);
  if (!toks || !toks.length) return null;
  let at = 0;
  const peek = () => toks[at];
  let bad = false;

  const primary = (): number => {
    const t = toks[at++];
    if (typeof t === "number") return t;
    if (t === "t") {
      if (thickness === null) bad = true;
      return thickness ?? 0;
    }
    if (t === "(") {
      const v = sum();
      if (toks[at++] !== ")") bad = true;
      return v;
    }
    bad = true;
    return 0;
  };
  const unary = (): number => {
    if (peek() === "-") {
      at++;
      return -unary();
    }
    return primary();
  };
  const product = (): number => {
    let v = unary();
    while (peek() === "*" || peek() === "/") v = toks[at++] === "*" ? v * unary() : v / unary();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === "+" || peek() === "-") v = toks[at++] === "+" ? v + product() : v - product();
    return v;
  };

  const v = sum();
  return bad || at !== toks.length || !Number.isFinite(v) ? null : v;
}
