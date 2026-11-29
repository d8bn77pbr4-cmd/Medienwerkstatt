/**
 * Winziger Auswerter für die Teilmenge der ffmpeg-Ausdrücke, die der Export erzeugt (nur für Tests):
 * Zahlen, Variablen, + − * / ^, Vorzeichen, Klammern, `;` (Folge), Funktionen if/ifnot/lt/lte/gt/gte/eq/floor/ceil/
 * trunc/round/pow/min/max/clip/abs/sqrt/hypot/st/ld. Wie in ffmpeg: Wahrheitswerte sind 0/1, `if(c,a,b)` wertet nur
 * den gewählten Zweig aus, `st(i,x)` legt x in Register i ab.
 */
export function evalFfExpr(src: string, vars: Record<string, number>, regs: number[] = new Array(10).fill(0)): number {
  let i = 0;
  const peek = () => src[i];
  const eat = (c: string) => {
    if (src[i] !== c) throw new Error(`erwartet „${c}“ bei ${i} in ${src.slice(Math.max(0, i - 20), i + 20)}`);
    i++;
  };
  const skip = () => {
    while (src[i] === ' ') i++;
  };
  type Node = () => number;
  const seq = (): Node => {
    const parts = [sum()];
    while (peek() === ';') {
      i++;
      parts.push(sum());
    }
    return () => {
      let v = 0;
      for (const p of parts) v = p();
      return v;
    };
  };
  const sum = (): Node => {
    let left = term();
    skip();
    while (peek() === '+' || peek() === '-') {
      const op = src[i++];
      const l = left;
      const r = term();
      left = op === '+' ? () => l() + r() : () => l() - r();
      skip();
    }
    return left;
  };
  const term = (): Node => {
    let left = factor();
    skip();
    while (peek() === '*' || peek() === '/') {
      const op = src[i++];
      const l = left;
      const r = factor();
      left = op === '*' ? () => l() * r() : () => l() / r();
      skip();
    }
    return left;
  };
  const factor = (): Node => {
    skip();
    if (peek() === '-' || peek() === '+') {
      const neg = src[i++] === '-';
      const f = factor();
      return neg ? () => -f() : f;
    }
    const base = primary();
    skip();
    if (peek() === '^') {
      i++;
      const e = factor();
      return () => base() ** e();
    }
    return base;
  };
  const args = (): Node[] => {
    eat('(');
    const out = [seq()];
    while (peek() === ',') {
      i++;
      out.push(seq());
    }
    eat(')');
    return out;
  };
  const primary = (): Node => {
    skip();
    if (peek() === '(') {
      i++;
      const e = seq();
      eat(')');
      return e;
    }
    const num = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      const v = Number(num[0]);
      return () => v;
    }
    const id = /^[A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i));
    if (!id) throw new Error(`unerwartet „${peek()}“ bei ${i}`);
    i += id[0].length;
    const name = id[0];
    if (peek() !== '(') {
      if (!(name in vars)) throw new Error(`unbekannte Variable ${name}`);
      return () => vars[name];
    }
    const a = args();
    const n = (k: number) => a[k]();
    const fns: Record<string, () => number> = {
      if: () => (n(0) !== 0 ? n(1) : a[2] ? n(2) : 0),
      ifnot: () => (n(0) === 0 ? n(1) : a[2] ? n(2) : 0),
      lt: () => Number(n(0) < n(1)),
      lte: () => Number(n(0) <= n(1)),
      gt: () => Number(n(0) > n(1)),
      gte: () => Number(n(0) >= n(1)),
      eq: () => Number(n(0) === n(1)),
      floor: () => Math.floor(n(0)),
      ceil: () => Math.ceil(n(0)),
      trunc: () => Math.trunc(n(0)),
      round: () => Math.round(n(0)),
      pow: () => n(0) ** n(1),
      min: () => Math.min(n(0), n(1)),
      max: () => Math.max(n(0), n(1)),
      clip: () => Math.min(n(2), Math.max(n(1), n(0))),
      abs: () => Math.abs(n(0)),
      sqrt: () => Math.sqrt(n(0)),
      hypot: () => Math.hypot(n(0), n(1)),
      st: () => (regs[n(0)] = n(1)),
      ld: () => regs[n(0)],
    };
    const f = fns[name];
    if (!f) throw new Error(`unbekannte Funktion ${name}`);
    return f;
  };
  const root = seq();
  skip();
  if (i !== src.length) throw new Error(`Rest „${src.slice(i)}“`);
  return root();
}
