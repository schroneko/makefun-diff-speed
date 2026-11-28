// solve.js — fast drop-in replacement for makefun-diff 1.0.0
// run(input) with input = { old, new } returns the patch string exactly as
// makefun-diff would produce it (see SPEC.md in this folder).

function splitLines(t) {
  const lines = [];
  let i = 0;
  const n = t.length;
  while (i < n) {
    const j = t.indexOf("\n", i);
    if (j === -1) { lines.push(t.slice(i)); break; }
    lines.push(t.slice(i, j + 1));
    i = j + 1;
  }
  return lines;
}

// Myers O(ND) on the middle slices A (old ids) and B (new ids).
// Candidate validity and tie-break mirror makefun-diff 1.0.0 exactly:
// a deletion candidate needs its base x < n, an insertion candidate needs
// its base y < m, and the deletion wins when both reach the same x.
// Trace storage is band-limited: round d keeps V(d-1) over k in [-d, d].
// Ops are encoded as (index<<2)|code, code 0=keep 1=delete 2=insert.
function middleOps(A, B, a0, b0) {
  const n = A.length, m = B.length;
  if (n === 0) {
    const ops = [];
    for (let j = 0; j < m; j++) ops.push(((b0 + j) << 2) | 2);
    return ops;
  }
  if (m === 0) {
    const ops = [];
    for (let i = 0; i < n; i++) ops.push(((a0 + i) << 2) | 1);
    return ops;
  }
  const max = n + m;
  const off = max;
  const width = 2 * max + 1;
  let v = new Int32Array(width);
  v[off + 1] = 0;
  const trace = [];
  let D = -1;
  outer:
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(off - d, off + d + 1)); // V(d-1) band, index k+d
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (d === 0) {
        x = 0;
      } else {
        const canDel = k > -d && v[off + k - 1] < n;
        const canIns = k < d && v[off + k + 1] - (k + 1) < m;
        const byDel = canDel ? v[off + k - 1] + 1 : -1;
        const byIns = canIns ? v[off + k + 1] : -1;
        x = byDel >= byIns ? byDel : byIns;
      }
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { D = d; break outer; }
    }
  }
  // Backtrack. trace[d] holds V(d-1) over k in [-d, d] at index k+d.
  const rev = [];
  let x = n, y = m;
  for (let d = D; d > 0; d--) {
    const band = trace[d];
    const at = (kk) => band[kk + d];
    const k = x - y;
    const canDel = k > -d && at(k - 1) < n;
    const canIns = k < d && at(k + 1) - (k + 1) < m;
    const byDel = canDel ? at(k - 1) + 1 : -1;
    const byIns = canIns ? at(k + 1) : -1;
    const viaDown = canIns && byIns > byDel; // tie -> deletion
    let px, py;
    if (viaDown) {
      const xs = at(k + 1);
      px = xs; py = xs - k;
    } else {
      const xs = at(k - 1) + 1;
      px = xs; py = xs - k;
    }
    while (x > px) { x--; y--; rev.push((a0 + x) << 2); }
    if (viaDown) { y--; rev.push(((b0 + y) << 2) | 2); }
    else { x--; rev.push(((a0 + x) << 2) | 1); }
  }
  while (x > 0) { x--; y--; rev.push((a0 + x) << 2); }
  rev.reverse();
  return rev;
}

export function run(input) {
  const oldLines = splitLines(input.old);
  const newLines = splitLines(input.new);
  const N = oldLines.length, M = newLines.length;

  // Map lines to integer ids (shared map so equal lines share an id).
  const ids = new Map();
  let nextId = 1;
  const A = new Int32Array(N), B = new Int32Array(M);
  for (let i = 0; i < N; i++) {
    const s = oldLines[i]; let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    A[i] = id;
  }
  for (let j = 0; j < M; j++) {
    const s = newLines[j]; let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    B[j] = id;
  }

  // Common prefix / suffix of lines.
  let p = 0;
  const lim = Math.min(N, M);
  while (p < lim && A[p] === B[p]) p++;
  let s = 0;
  while (s < lim - p && A[N - 1 - s] === B[M - 1 - s]) s++;

  const ops = [];
  for (let i = 0; i < p; i++) ops.push(i << 2);
  const mid = middleOps(
    A.subarray(p, N - s), B.subarray(p, M - s), p, p
  );
  for (const op of mid) ops.push(op);
  for (let i = 0; i < s; i++) ops.push((N - s + i) << 2);

  return formatPatch(ops, oldLines, newLines);
}

function formatPatch(ops, oldLines, newLines) {
  const N = oldLines.length, M = newLines.length;
  let del = 0, ins = 0;
  for (const op of ops) { const c = op & 3; if (c === 1) del++; else if (c === 2) ins++; }

  const hunks = [];
  let i = 0;
  const L = ops.length;
  while (i < L) {
    if ((ops[i] & 3) === 0) { i++; continue; }
    let start = i;
    let end = i;
    let j = i;
    while (j < L) {
      if ((ops[j] & 3) !== 0) { end = j + 1; j++; continue; }
      let k = j;
      while (k < L && (ops[k] & 3) === 0) k++;
      if (k < L && k - j <= 6) { j = k; continue; }
      break;
    }
    hunks.push([start, end]);
    i = end;
  }

  let out = `makefun-diff/1 old=${N} new=${M} hunks=${hunks.length} deleted=${del} inserted=${ins}\n`;
  for (const [rs, re] of hunks) {
    let hs = rs;
    let ctx = 0;
    while (hs > 0 && (ops[hs - 1] & 3) === 0 && ctx < 3) { hs--; ctx++; }
    let he = re;
    ctx = 0;
    while (he < L && (ops[he] & 3) === 0 && ctx < 3) { he++; ctx++; }
    let os = 1, ns = 1, ol = 0, nl = 0;
    for (let t = 0; t < hs; t++) { const c = ops[t] & 3; if (c !== 2) os++; if (c !== 1) ns++; }
    for (let t = hs; t < he; t++) {
      const c = ops[t] & 3;
      if (c !== 2) ol++;
      if (c !== 1) nl++;
    }
    out += `@ ${os} ${ol} ${ns} ${nl}\n`;
    let t = hs;
    while (t < he) {
      const op = ops[t];
      if ((op & 3) === 0) { out += lineOut("=", oldLines[op >> 2]); t++; continue; }
      let r = t;
      const dels = [], inss = [];
      while (r < he && (ops[r] & 3) !== 0) {
        ((ops[r] & 3) === 1 ? dels : inss).push(ops[r]);
        r++;
      }
      for (const o of dels) out += lineOut("-", oldLines[o >> 2]);
      for (const o of inss) out += lineOut("+", newLines[o >> 2]);
      t = r;
    }
  }
  return out;
}

function lineOut(prefix, text) {
  if (text.endsWith("\n")) return prefix + text;
  return prefix + text + "\n%\n";
}

export default run;
