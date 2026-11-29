// solve.js — fast drop-in replacement for makefun-diff 1.0.0
// Byte-identical to makefun-diff's diffPatch({ old, new }) for every input.

const FORMAT = 'makefun-diff/1';
const INF = 0x3fffffff;

// Module-level reusable scratch buffers (grown on demand, never retain state across calls).
let sOffA = new Int32Array(4096);
let sHashA = new Int32Array(4096);
let sOffB = new Int32Array(4096);
let sHashB = new Int32Array(4096);
let sTabId = new Int32Array(8192);
let sTabHash = new Int32Array(8192);
let sTabStart = new Int32Array(8192);
let sTabLen = new Int32Array(8192);
let sMidA = new Int32Array(4096);
let sMidB = new Int32Array(4096);
let sCntA = new Int32Array(4096);
let sCntB = new Int32Array(4096);
let sRA = new Int32Array(4096);
let sRB = new Int32Array(4096);
let sOrigA = new Int32Array(4096);
let sOrigB = new Int32Array(4096);
let sKeptA = new Int32Array(4096);
let sKeptB = new Int32Array(4096);
let sChO = new Int32Array(1024);
let sChP = new Int32Array(1024);
let sChD = new Int32Array(1024);
let sChI = new Int32Array(1024);
let sHStart = new Int32Array(1024);
let sHEnd = new Int32Array(1024);

// Scratch for myersPruned / myersPlain
const sSmallV = new Int32Array(520);
let sPosB = new Int32Array(4096);
let sUI = new Int32Array(4096);
let sUJ = new Int32Array(4096);
let sTails = new Int32Array(4096);
let sTailIdx = new Int32Array(4096);
let sPrev = new Int32Array(4096);
let sAncI = new Int32Array(4096);
let sAncJ = new Int32Array(4096);
let sGapExact = new Int32Array(4096);
let sKs = new Int32Array(4096);
let sBitLo = new Int32Array(4096);
let sBitHi = new Int32Array(4096);
let sDp = new Int32Array(4096);
let sMlo = new Int32Array(4096);
let sMhi = new Int32Array(4096);
let sNextA = new Int32Array(4096);
let sNextB = new Int32Array(4096);
let sV = new Int32Array(8192);
let sTraceLo = new Int32Array(4096);
let sTraceHi = new Int32Array(4096);
let sTraceOff = new Int32Array(4096);
let sTraceBuf = new Int32Array(65536);
let sRevX = new Int32Array(4096);
let sRevY = new Int32Array(4096);

// Scratch output buffer for ASCII patch emission
let sOutBuf = Buffer.allocUnsafe(65536);
let sOutU8 = new Uint8Array(sOutBuf.buffer, sOutBuf.byteOffset, sOutBuf.byteLength);

function ensureI32(arr, need) {
  if (arr.length >= need) return arr;
  let cap = arr.length;
  while (cap < need) cap <<= 1;
  return new Int32Array(cap);
}

function growI32(arr, need) {
  if (arr.length >= need) return arr;
  let cap = arr.length;
  while (cap < need) cap <<= 1;
  const next = new Int32Array(cap);
  next.set(arr);
  return next;
}

function scanLinesAscii(buf, u8, isA) {
  let off = isA ? sOffA : sOffB;
  let hash = isA ? sHashA : sHashB;
  let cap = off.length;
  const len = buf.length;
  let count = 0;
  let i = 0;
  while (i < len) {
    if (count + 2 >= cap) {
      cap <<= 1;
      const no = new Int32Array(cap);
      no.set(off);
      off = no;
      const nh = new Int32Array(cap);
      nh.set(hash);
      hash = nh;
    }
    off[count] = i;
    const j = buf.indexOf(10, i);
    const end = j === -1 ? len : j + 1;
    const l = end - i;
    let h = l;
    h = Math.imul(h ^ u8[i], 0x9e3779b1);
    h = Math.imul(h ^ u8[i + (l >> 1)], 0x85ebca77);
    h = Math.imul(h ^ u8[end - 1], 0xc2b2ae3d);
    if (l > 3) {
      h = Math.imul(h ^ u8[i + (l >> 2)], 0x27d4eb2f);
      h = Math.imul(h ^ u8[end - 2], 0x165667b1);
    }
    hash[count] = h ^ (h >>> 16);
    count++;
    if (j === -1) break;
    i = end;
  }
  off[count] = len;
  if (isA) { sOffA = off; sHashA = hash; }
  else { sOffB = off; sHashB = hash; }
  return count;
}

function insertTableA(uA, offA, hashA, p, n0, mask) {
  const tabId = sTabId;
  const tabHash = sTabHash;
  const tabStart = sTabStart;
  const tabLen = sTabLen;
  const midA = sMidA;
  let nextId = 1;
  for (let i = 0; i < n0; i++) {
    const li = p + i;
    const s0 = offA[li];
    const len = offA[li + 1] - s0;
    const hh = hashA[li];
    let slot = hh & mask;
    while (true) {
      const id = tabId[slot];
      if (id === 0) {
        tabId[slot] = nextId;
        tabHash[slot] = hh;
        tabStart[slot] = s0;
        tabLen[slot] = len;
        midA[i] = nextId++;
        break;
      }
      if (tabHash[slot] === hh && tabLen[slot] === len) {
        const ts = tabStart[slot];
        let k = 0;
        while (k < len && uA[s0 + k] === uA[ts + k]) k++;
        if (k === len) { midA[i] = id; break; }
      }
      slot = (slot + 1) & mask;
    }
  }
  return nextId;
}

function lookupTableB(uA, uB, offB, hashB, p, m0, mask) {
  const tabId = sTabId;
  const tabHash = sTabHash;
  const tabStart = sTabStart;
  const tabLen = sTabLen;
  const midB = sMidB;
  for (let j = 0; j < m0; j++) {
    const lj = p + j;
    const s0 = offB[lj];
    const len = offB[lj + 1] - s0;
    const hh = hashB[lj];
    let slot = hh & mask;
    while (true) {
      const id = tabId[slot];
      if (id === 0) { midB[j] = 0; break; }
      if (tabHash[slot] === hh && tabLen[slot] === len) {
        const ts = tabStart[slot];
        let k = 0;
        while (k < len && uB[s0 + k] === uA[ts + k]) k++;
        if (k === len) { midB[j] = id; break; }
      }
      slot = (slot + 1) & mask;
    }
  }
}

function splitLinesStr(t) {
  const lines = [];
  let i = 0;
  const n = t.length;
  while (i < n) {
    const j = t.indexOf('\n', i);
    if (j === -1) { lines.push(t.slice(i)); break; }
    lines.push(t.slice(i, j + 1));
    i = j + 1;
  }
  return lines;
}

function countLinesStr(t) {
  const n = t.length;
  if (n === 0) return 0;
  let count = 0;
  let i = 0;
  while (i < n) {
    count++;
    const j = t.indexOf('\n', i);
    if (j === -1) break;
    i = j + 1;
  }
  return count;
}

// Fast exact edit distance on a tiny gap.
// Returns >= 0 if exact distance found (<= 128); returns -(sn + sm) if capped (valid ub = sn + sm).
function smallGapDistExact(mA, a0, a1, mB, b0, b1) {
  const sn = a1 - a0;
  const sm = b1 - b0;
  if (sn === 0) return sm;
  if (sm === 0) return sn;
  let maxD = sn + sm;
  if (maxD > 128) maxD = 128;
  const off = maxD + 1;
  const v = sSmallV;
  for (let d = 0; d <= maxD; d++) {
    const lo = -d < -sm ? -sm : -d;
    const hi = d > sn ? sn : d;
    for (let k = -d; k <= d; k += 2) {
      if (k < lo || k > hi) { v[off + k] = -1; continue; }
      let x;
      if (d === 0) {
        x = 0;
      } else {
        const vDel = v[off + k - 1];
        const vIns = v[off + k + 1];
        const canDel = k > -d && vDel >= 0 && vDel < sn;
        const canIns = k < d && vIns >= 0 && vIns - (k + 1) < sm;
        if (!canDel && !canIns) { v[off + k] = -1; continue; }
        const byDel = canDel ? vDel + 1 : -1;
        const byIns = canIns ? vIns : -1;
        x = byDel >= byIns ? byDel : byIns;
      }
      let y = x - k;
      while (x < sn && y < sm && mA[a0 + x] === mB[b0 + y]) { x++; y++; }
      v[off + k] = x;
      if (x >= sn && y >= sm) return d;
    }
  }
  return -(sn + sm);
}

// Plain flat-buffer Exact Forward Myers on mA[0..n-1], mB[0..m-1].
// Writes kept pairs into sKeptA/sKeptB starting at keptLen and returns new keptLen.
function myersPlain(mA, mB, n, m, origA, origB, p2, keptLen) {
  const max = n + m;
  const off = max + 4;
  sV = ensureI32(sV, 2 * max + 9);
  sTraceLo = ensureI32(sTraceLo, max + 2);
  sTraceHi = ensureI32(sTraceHi, max + 2);
  sTraceOff = ensureI32(sTraceOff, max + 2);
  const v = sV;
  const traceLo = sTraceLo;
  const traceHi = sTraceHi;
  const traceOff = sTraceOff;
  let traceBuf = sTraceBuf;
  let tracePos = 0;

  let D = -1;
  let prevLo = 0, prevHi = 0;
  {
    let x = 0;
    while (x < n && x < m && mA[x] === mB[x]) x++;
    v[off] = x;
    if (x >= n && x >= m) D = 0;
  }

  for (let d = 1; d <= max && D === -1; d++) {
    const cnt = ((prevHi - prevLo) >> 1) + 1;
    if (tracePos + cnt > traceBuf.length) {
      traceBuf = growI32(traceBuf, tracePos + cnt);
      sTraceBuf = traceBuf;
    }
    traceLo[d] = prevLo;
    traceHi[d] = prevHi;
    traceOff[d] = tracePos;
    for (let k = prevLo; k <= prevHi; k += 2) traceBuf[tracePos++] = v[off + k];

    v[off + prevLo - 2] = -2;
    v[off + prevHi + 2] = -2;

    let lo = prevLo - 1;
    if (lo < -m) lo = -m;
    let hi = prevHi + 1;
    if (hi > n) hi = n;
    if (((lo - d) & 1) !== 0) lo++;
    if (((hi - d) & 1) !== 0) hi--;

    let nextLo = INF, nextHi = -INF;
    for (let k = lo; k <= hi; k += 2) {
      const vDel = v[off + k - 1];
      const vIns = v[off + k + 1];
      const canDel = vDel >= 0 && vDel < n;
      const canIns = vIns >= 0 && vIns - (k + 1) < m;
      if (!canDel && !canIns) { v[off + k] = -2; continue; }
      const byDel = canDel ? vDel + 1 : -1;
      const byIns = canIns ? vIns : -1;
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (x < n && y < m && mA[x] === mB[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { D = d; break; }
      if (k < nextLo) nextLo = k;
      if (k > nextHi) nextHi = k;
    }
    prevLo = nextLo;
    prevHi = nextHi;
  }

  // Backtrack into scratch sRevX / sRevY
  const minNM = n < m ? n : m;
  sRevX = ensureI32(sRevX, minNM + 1);
  sRevY = ensureI32(sRevY, minNM + 1);
  const revX = sRevX;
  const revY = sRevY;
  let rLen = 0;
  let x = n, y = m;
  for (let d = D; d > 0; d--) {
    const plo = traceLo[d];
    const phi = traceHi[d];
    const poff = traceOff[d];
    const k = x - y;
    const vDel = (k - 1 >= plo && k - 1 <= phi) ? traceBuf[poff + ((k - 1 - plo) >> 1)] : -2;
    const vIns = (k + 1 >= plo && k + 1 <= phi) ? traceBuf[poff + ((k + 1 - plo) >> 1)] : -2;
    const canDel = vDel >= 0 && vDel < n;
    const canIns = vIns >= 0 && vIns - (k + 1) < m;
    const byDel = canDel ? vDel + 1 : -1;
    const byIns = canIns ? vIns : -1;
    const viaDown = canIns && byIns > byDel;
    const px = viaDown ? vIns : vDel + 1;
    while (x > px) { x--; y--; revX[rLen] = x; revY[rLen] = y; rLen++; }
    if (viaDown) y--;
    else x--;
  }
  while (x > 0) { x--; y--; revX[rLen] = x; revY[rLen] = y; rLen++; }
  const keptA = sKeptA;
  const keptB = sKeptB;
  for (let i = rLen - 1; i >= 0; i--) {
    keptA[keptLen] = origA[p2 + revX[i]];
    keptB[keptLen] = origB[p2 + revY[i]];
    keptLen++;
  }
  return keptLen;
}

// Pruned Exact Forward Myers using monotone unique-anchor exact-gap + wildcard relaxation DP.
// Guaranteed 100% byte-identical to unpruned Forward Myers (h(x,y) <= dist((x,y),(n,m))).
function myersPruned(mA, mB, n, m, nextId, cA, cB, origA, origB, p2, keptLen) {
  sPosB = ensureI32(sPosB, nextId);
  const posB = sPosB;
  for (let j = 0; j < m; j++) posB[mB[j]] = j;

  // Collect unique-in-both pairs
  sUI = ensureI32(sUI, n);
  sUJ = ensureI32(sUJ, n);
  const uI = sUI;
  const uJ = sUJ;
  let uCount = 0;
  for (let i = 0; i < n; i++) {
    const id = mA[i];
    if (cA[id] === 1 && cB[id] === 1) {
      uI[uCount] = i;
      uJ[uCount] = posB[id];
      uCount++;
    }
  }
  if (uCount < 16) {
    return myersPlain(mA, mB, n, m, origA, origB, p2, keptLen);
  }

  // Patience LIS on uJ with O(1) monotonic fast-path
  sTails = ensureI32(sTails, uCount);
  sTailIdx = ensureI32(sTailIdx, uCount);
  sPrev = ensureI32(sPrev, uCount);
  const tails = sTails;
  const tailIdx = sTailIdx;
  const prev = sPrev;
  let K = 0;
  for (let idx = 0; idx < uCount; idx++) {
    const val = uJ[idx];
    if (K === 0 || val > tails[K - 1]) {
      tails[K] = val;
      tailIdx[K] = idx;
      prev[idx] = K > 0 ? tailIdx[K - 1] : -1;
      K++;
    } else {
      let lo = 0, hi = K;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (tails[mid] < val) lo = mid + 1;
        else hi = mid;
      }
      tails[lo] = val;
      tailIdx[lo] = idx;
      prev[idx] = lo > 0 ? tailIdx[lo - 1] : -1;
    }
  }
  if (K < 16) {
    return myersPlain(mA, mB, n, m, origA, origB, p2, keptLen);
  }

  sAncI = ensureI32(sAncI, K);
  sAncJ = ensureI32(sAncJ, K);
  const ancI = sAncI;
  const ancJ = sAncJ;
  {
    let pos = K - 1;
    for (let cur = tailIdx[K - 1]; cur !== -1; cur = prev[cur]) {
      ancI[pos] = uI[cur];
      ancJ[pos] = uJ[cur];
      pos--;
    }
  }

  // Compute valid upper bound D_ub and exact gap distances for all K+1 gaps
  sGapExact = ensureI32(sGapExact, K + 1);
  const gapExact = sGapExact;
  let D_ub = 0;
  let gi = 0, gj = 0;
  for (let t = 0; t <= K; t++) {
    const ai = t < K ? ancI[t] : n;
    const aj = t < K ? ancJ[t] : m;
    if (ai > gi || aj > gj) {
      const d = smallGapDistExact(mA, gi, ai, mB, gj, aj);
      if (d >= 0) {
        D_ub += d;
        gapExact[t] = d;
      } else {
        D_ub += -d;
        gapExact[t] = -1;
      }
    } else {
      gapExact[t] = 0;
    }
    gi = ai + 1;
    gj = aj + 1;
  }

  // Build ks[1..K+1] and exact delayed-BIT DP -> M_lo[1..K+1], M_hi[1..K+1]
  sKs = ensureI32(sKs, K + 2);
  const ks = sKs;
  const delta = n - m;
  let kMin = delta, kMax = delta;
  for (let t = 0; t < K; t++) {
    const kv = ancI[t] - ancJ[t];
    ks[t + 1] = kv;
    if (kv < kMin) kMin = kv;
    if (kv > kMax) kMax = kv;
  }
  ks[K + 1] = delta;

  const Kspan = kMax - kMin + 2;
  if (Kspan > 262144) {
    return myersPlain(mA, mB, n, m, origA, origB, p2, keptLen);
  }

  sBitLo = ensureI32(sBitLo, Kspan + 1);
  sBitHi = ensureI32(sBitHi, Kspan + 1);
  sDp = ensureI32(sDp, K + 2);
  sMlo = ensureI32(sMlo, K + 2);
  sMhi = ensureI32(sMhi, K + 2);
  const bitLo = sBitLo;
  const bitHi = sBitHi;
  const dp = sDp;
  const M_lo = sMlo;
  const M_hi = sMhi;
  bitLo.fill(INF, 0, Kspan + 1);
  bitHi.fill(INF, 0, Kspan + 1);

  dp[K + 1] = 0;
  M_lo[K + 1] = 2 * (K + 1) - delta;
  M_hi[K + 1] = 2 * (K + 1) + delta;

  for (let t = K; t >= 1; t--) {
    const kv = ks[t];
    const g = gapExact[t];
    const diffK = ks[t + 1] - kv;
    const directCost = g >= 0 ? g : (diffK >= 0 ? diffK : -diffK);
    let best = dp[t + 1] + directCost;

    if (t + 2 <= K + 1) {
      const idx = kv - kMin + 1;
      let rLo = INF;
      for (let i = idx; i > 0; i -= i & -i) if (bitLo[i] < rLo) rLo = bitLo[i];
      let rHi = INF;
      for (let i = idx; i <= Kspan; i += i & -i) if (bitHi[i] < rHi) rHi = bitHi[i];
      const c1 = rLo + kv;
      const c2 = rHi - kv;
      const opt2 = (c1 < c2 ? c1 : c2) - 2 * t - 2;
      if (opt2 < best) best = opt2;
    }
    dp[t] = best;
    const vlo = best + 2 * t - kv;
    const vhi = best + 2 * t + kv;
    M_lo[t] = vlo < M_lo[t + 1] ? vlo : M_lo[t + 1];
    M_hi[t] = vhi < M_hi[t + 1] ? vhi : M_hi[t + 1];

    // Delayed insert of q = t + 1 into BIT so t - 1 sees q >= t + 1
    const q = t + 1;
    const kq = ks[q];
    const iq = kq - kMin + 1;
    const qlo = dp[q] + 2 * q - kq;
    const qhi = dp[q] + 2 * q + kq;
    for (let i = iq; i <= Kspan; i += i & -i) if (qlo < bitLo[i]) bitLo[i] = qlo;
    for (let i = iq; i > 0; i -= i & -i) if (qhi < bitHi[i]) bitHi[i] = qhi;
  }

  // Precompute nextA[0..n], nextB[0..m] (index in 1..K+1 of first anchor >= x / >= y)
  sNextA = ensureI32(sNextA, n + 1);
  sNextB = ensureI32(sNextB, m + 1);
  const nextA = sNextA;
  const nextB = sNextB;
  {
    let cur = 1;
    for (let i = 0; i <= n; i++) {
      while (cur <= K && ancI[cur - 1] < i) cur++;
      nextA[i] = cur;
    }
    cur = 1;
    for (let j = 0; j <= m; j++) {
      while (cur <= K && ancJ[cur - 1] < j) cur++;
      nextB[j] = cur;
    }
  }

  // Run Pruned Exact Forward Myers (no v.fill needed; boundary sentinels maintain validity!)
  const off = D_ub + 4;
  sV = ensureI32(sV, 2 * D_ub + 9);
  sTraceLo = ensureI32(sTraceLo, D_ub + 2);
  sTraceHi = ensureI32(sTraceHi, D_ub + 2);
  sTraceOff = ensureI32(sTraceOff, D_ub + 2);
  const v = sV;
  const traceLo = sTraceLo;
  const traceHi = sTraceHi;
  const traceOff = sTraceOff;
  let traceBuf = sTraceBuf;
  let tracePos = 0;

  let D = -1;
  let prevLo = 0, prevHi = 0;
  {
    let x = 0;
    while (x < n && x < m && mA[x] === mB[x]) x++;
    v[off] = x;
    if (x >= n && x >= m) D = 0;
  }

  for (let d = 1; d <= D_ub && D === -1; d++) {
    const cnt = ((prevHi - prevLo) >> 1) + 1;
    if (tracePos + cnt > traceBuf.length) {
      traceBuf = growI32(traceBuf, tracePos + cnt);
      sTraceBuf = traceBuf;
    }
    traceLo[d] = prevLo;
    traceHi[d] = prevHi;
    traceOff[d] = tracePos;
    for (let k = prevLo; k <= prevHi; k += 2) traceBuf[tracePos++] = v[off + k];

    v[off + prevLo - 2] = -2;
    v[off + prevHi + 2] = -2;

    const rem = D_ub - d;
    let lo = prevLo - 1;
    const lo1 = delta - rem;
    if (lo1 > lo) lo = lo1;
    if (-m > lo) lo = -m;
    if (-d > lo) lo = -d;

    let hi = prevHi + 1;
    const hi1 = delta + rem;
    if (hi1 < hi) hi = hi1;
    if (n < hi) hi = n;
    if (d < hi) hi = d;

    if (((lo - d) & 1) !== 0) lo++;
    if (((hi - d) & 1) !== 0) hi--;

    let nextLo = INF, nextHi = -INF;
    for (let k = lo; k <= hi; k += 2) {
      const vDel = v[off + k - 1];
      const vIns = v[off + k + 1];
      const canDel = vDel >= 0 && vDel < n;
      const canIns = vIns >= 0 && vIns - (k + 1) < m;
      if (!canDel && !canIns) { v[off + k] = -2; continue; }
      const byDel = canDel ? vDel + 1 : -1;
      const byIns = canIns ? vIns : -1;
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (x < n && y < m && mA[x] === mB[y]) { x++; y++; }
      if (x >= n && y >= m) { D = d; break; }
      const tA = nextA[x];
      const tB = nextB[y];
      const t0 = tA > tB ? tA : tB;
      const keff = k - (tA - tB);
      const h1 = M_lo[t0] + keff;
      const h2 = M_hi[t0] - keff;
      const h = (h1 > h2 ? h1 : h2) - tA - tB;
      if (d + h > D_ub) { v[off + k] = -2; continue; }
      v[off + k] = x;
      if (k < nextLo) nextLo = k;
      if (k > nextHi) nextHi = k;
    }
    prevLo = nextLo;
    prevHi = nextHi;
  }

  // Backtrack
  const minNM = n < m ? n : m;
  sRevX = ensureI32(sRevX, minNM + 1);
  sRevY = ensureI32(sRevY, minNM + 1);
  const revX = sRevX;
  const revY = sRevY;
  let rLen = 0;
  let x = n, y = m;
  for (let d = D; d > 0; d--) {
    const plo = traceLo[d];
    const phi = traceHi[d];
    const poff = traceOff[d];
    const k = x - y;
    const vDel = (k - 1 >= plo && k - 1 <= phi) ? traceBuf[poff + ((k - 1 - plo) >> 1)] : -2;
    const vIns = (k + 1 >= plo && k + 1 <= phi) ? traceBuf[poff + ((k + 1 - plo) >> 1)] : -2;
    const canDel = vDel >= 0 && vDel < n;
    const canIns = vIns >= 0 && vIns - (k + 1) < m;
    const byDel = canDel ? vDel + 1 : -1;
    const byIns = canIns ? vIns : -1;
    const viaDown = canIns && byIns > byDel;
    const px = viaDown ? vIns : vDel + 1;
    while (x > px) { x--; y--; revX[rLen] = x; revY[rLen] = y; rLen++; }
    if (viaDown) y--;
    else x--;
  }
  while (x > 0) { x--; y--; revX[rLen] = x; revY[rLen] = y; rLen++; }
  const keptA = sKeptA;
  const keptB = sKeptB;
  for (let i = rLen - 1; i >= 0; i--) {
    keptA[keptLen] = origA[p2 + revX[i]];
    keptB[keptLen] = origB[p2 + revY[i]];
    keptLen++;
  }
  return keptLen;
}

function diffReducedAndBuildChanges(midA, midB, n0, m0, nextId, p, N, M, s) {
  sCntA = ensureI32(sCntA, nextId);
  sCntB = ensureI32(sCntB, nextId);
  const cntA = sCntA;
  const cntB = sCntB;
  cntA.fill(0, 0, nextId);
  cntB.fill(0, 0, nextId);
  for (let i = 0; i < n0; i++) cntA[midA[i]]++;
  for (let j = 0; j < m0; j++) {
    const id = midB[j];
    if (id !== 0) cntB[id]++;
  }

  // Strip A-only and B-only lines (100% invariant for Forward Myers)
  sRA = ensureI32(sRA, n0);
  sOrigA = ensureI32(sOrigA, n0);
  sRB = ensureI32(sRB, m0);
  sOrigB = ensureI32(sOrigB, m0);
  const rA = sRA;
  const origA = sOrigA;
  const rB = sRB;
  const origB = sOrigB;
  let rn = 0, rm = 0;
  for (let i = 0; i < n0; i++) {
    const id = midA[i];
    if (cntB[id] > 0) { rA[rn] = id; origA[rn] = p + i; rn++; }
  }
  for (let j = 0; j < m0; j++) {
    const id = midB[j];
    if (id !== 0) { rB[rm] = id; origB[rm] = p + j; rm++; }
  }

  const maxKept = rn < rm ? rn : rm;
  sKeptA = ensureI32(sKeptA, maxKept + 1);
  sKeptB = ensureI32(sKeptB, maxKept + 1);
  const keptA = sKeptA;
  const keptB = sKeptB;
  let keptLen = 0;

  if (rn > 0 && rm > 0) {
    // Trim newly exposed common prefix only (never suffix!)
    let p2 = 0;
    while (p2 < maxKept && rA[p2] === rB[p2]) p2++;
    for (let i = 0; i < p2; i++) {
      const id = rA[i];
      cntA[id]--;
      cntB[id]--;
      keptA[keptLen] = origA[i];
      keptB[keptLen] = origB[i];
      keptLen++;
    }
    const n = rn - p2;
    const m = rm - p2;
    if (n > 0 && m > 0) {
      const mA = p2 > 0 ? rA.subarray(p2, rn) : rA.subarray(0, rn);
      const mB = p2 > 0 ? rB.subarray(p2, rm) : rB.subarray(0, rm);
      if (n + m > 400) {
        keptLen = myersPruned(mA, mB, n, m, nextId, cntA, cntB, origA, origB, p2, keptLen);
      } else {
        keptLen = myersPlain(mA, mB, n, m, origA, origB, p2, keptLen);
      }
    }
  }

  // Convert kept pairs into change runs in scratch arrays
  const maxC = keptLen + 2;
  sChO = ensureI32(sChO, maxC);
  sChP = ensureI32(sChP, maxC);
  sChD = ensureI32(sChD, maxC);
  sChI = ensureI32(sChI, maxC);
  const chO = sChO;
  const chP = sChP;
  const chD = sChD;
  const chI = sChI;
  let numC = 0;
  let deleted = 0;
  let inserted = 0;
  let curA = p;
  let curB = p;
  for (let i = 0; i < keptLen; i++) {
    const ai = keptA[i];
    const bi = keptB[i];
    if (ai > curA || bi > curB) {
      const d = ai - curA;
      const ins = bi - curB;
      chO[numC] = curA;
      chP[numC] = curB;
      chD[numC] = d;
      chI[numC] = ins;
      numC++;
      deleted += d;
      inserted += ins;
    }
    curA = ai + 1;
    curB = bi + 1;
  }
  const endA = N - s;
  const endB = M - s;
  if (endA > curA || endB > curB) {
    const d = endA - curA;
    const ins = endB - curB;
    chO[numC] = curA;
    chP[numC] = curB;
    chD[numC] = d;
    chI[numC] = ins;
    numC++;
    deleted += d;
    inserted += ins;
  }
  return { numC, deleted, inserted };
}

function writeAsciiStr(u8, pos, str) {
  const n = str.length;
  for (let i = 0; i < n; i++) u8[pos++] = str.charCodeAt(i);
  return pos;
}

function writeUint(u8, pos, v) {
  if (v < 10) { u8[pos++] = 48 + v; return pos; }
  let start = pos;
  while (v > 0) {
    const q = (v / 10) | 0;
    u8[pos++] = 48 + (v - q * 10);
    v = q;
  }
  let l = start, r = pos - 1;
  while (l < r) {
    const tmp = u8[l];
    u8[l++] = u8[r];
    u8[r--] = tmp;
  }
  return pos;
}

function formatPatchAscii(numC, deleted, inserted, N, M, uA, uB, offA, offB) {
  if (numC === 0) {
    return `${FORMAT} old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  }
  const chO = sChO, chP = sChP, chD = sChD, chI = sChI;
  sHStart = ensureI32(sHStart, numC);
  sHEnd = ensureI32(sHEnd, numC);
  const hStart = sHStart;
  const hEnd = sHEnd;
  let numH = 0;
  let hs = 0;
  for (let i = 1; i < numC; i++) {
    if (chO[i] - (chO[i - 1] + chD[i - 1]) > 6) {
      hStart[numH] = hs;
      hEnd[numH] = i;
      numH++;
      hs = i;
    }
  }
  hStart[numH] = hs;
  hEnd[numH] = numC;
  numH++;

  // Compute safe upper bound on output bytes in O(numH)
  let maxBytes = 128 + numH * 56;
  for (let hi = 0; hi < numH; hi++) {
    const f = hStart[hi];
    const l = hEnd[hi] - 1;
    const fo = chO[f], fp = chP[f];
    const lo = chO[l] + chD[l], lp = chP[l] + chI[l];
    const oldStart = fo > 3 ? fo - 3 : 0;
    const newStart = fp - (fo - oldStart);
    const rem = N - lo;
    const after = rem < 3 ? rem : 3;
    const oldEnd = lo + after;
    const newEnd = lp + after;
    maxBytes += (offA[oldEnd] - offA[oldStart]) + (oldEnd - oldStart) +
                (offB[newEnd] - offB[newStart]) + (newEnd - newStart) + 8;
  }
  if (sOutBuf.length < maxBytes) {
    let cap = sOutBuf.length;
    while (cap < maxBytes) cap <<= 1;
    sOutBuf = Buffer.allocUnsafe(cap);
    sOutU8 = new Uint8Array(sOutBuf.buffer, sOutBuf.byteOffset, sOutBuf.byteLength);
  }

  const uOut = sOutU8;
  let pos = writeAsciiStr(uOut, 0, `${FORMAT} old=${N} new=${M} hunks=${numH} deleted=${deleted} inserted=${inserted}\n`);
  const oldLastNoNl = N > 0 && uA[uA.length - 1] !== 10;
  const newLastNoNl = M > 0 && uB[uB.length - 1] !== 10;
  const lastOldIdx = N - 1;
  const lastNewIdx = M - 1;

  for (let hi = 0; hi < numH; hi++) {
    const f = hStart[hi];
    const l = hEnd[hi] - 1;
    const fo = chO[f], fp = chP[f];
    const lo = chO[l] + chD[l], lp = chP[l] + chI[l];
    const oldStart = fo > 3 ? fo - 3 : 0;
    const newStart = fp - (fo - oldStart);
    const rem = N - lo;
    const after = rem < 3 ? rem : 3;
    const oldEnd = lo + after;
    const newEnd = lp + after;

    uOut[pos++] = 64; uOut[pos++] = 32; // "@ "
    pos = writeUint(uOut, pos, oldStart + 1);
    uOut[pos++] = 32;
    pos = writeUint(uOut, pos, oldEnd - oldStart);
    uOut[pos++] = 32;
    pos = writeUint(uOut, pos, newStart + 1);
    uOut[pos++] = 32;
    pos = writeUint(uOut, pos, newEnd - newStart);
    uOut[pos++] = 10;

    let at = oldStart;
    for (let r = f; r <= l; r++) {
      const co = chO[r], cp = chP[r], cd = chD[r], ci = chI[r];
      for (; at < co; at++) {
        uOut[pos++] = 61; // '='
        const s0 = offA[at], e0 = offA[at + 1];
        for (let k = s0; k < e0; k++) uOut[pos++] = uA[k];
        if (oldLastNoNl && at === lastOldIdx) { uOut[pos++] = 10; uOut[pos++] = 37; uOut[pos++] = 10; }
      }
      for (let i = 0; i < cd; i++) {
        const idx = co + i;
        uOut[pos++] = 45; // '-'
        const s0 = offA[idx], e0 = offA[idx + 1];
        for (let k = s0; k < e0; k++) uOut[pos++] = uA[k];
        if (oldLastNoNl && idx === lastOldIdx) { uOut[pos++] = 10; uOut[pos++] = 37; uOut[pos++] = 10; }
      }
      for (let i = 0; i < ci; i++) {
        const idx = cp + i;
        uOut[pos++] = 43; // '+'
        const s0 = offB[idx], e0 = offB[idx + 1];
        for (let k = s0; k < e0; k++) uOut[pos++] = uB[k];
        if (newLastNoNl && idx === lastNewIdx) { uOut[pos++] = 10; uOut[pos++] = 37; uOut[pos++] = 10; }
      }
      at = co + cd;
    }
    for (; at < oldEnd; at++) {
      uOut[pos++] = 61; // '='
      const s0 = offA[at], e0 = offA[at + 1];
      for (let k = s0; k < e0; k++) uOut[pos++] = uA[k];
      if (oldLastNoNl && at === lastOldIdx) { uOut[pos++] = 10; uOut[pos++] = 37; uOut[pos++] = 10; }
    }
  }
  return sOutBuf.toString('latin1', 0, pos);
}

function formatPatchLines(numC, deleted, inserted, oldLines, newLines) {
  const N = oldLines.length;
  const M = newLines.length;
  if (numC === 0) {
    return `${FORMAT} old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  }
  const chO = sChO, chP = sChP, chD = sChD, chI = sChI;
  sHStart = ensureI32(sHStart, numC);
  sHEnd = ensureI32(sHEnd, numC);
  const hStart = sHStart;
  const hEnd = sHEnd;
  let numH = 0;
  let hs = 0;
  for (let i = 1; i < numC; i++) {
    if (chO[i] - (chO[i - 1] + chD[i - 1]) > 6) {
      hStart[numH] = hs;
      hEnd[numH] = i;
      numH++;
      hs = i;
    }
  }
  hStart[numH] = hs;
  hEnd[numH] = numC;
  numH++;

  const out = [`${FORMAT} old=${N} new=${M} hunks=${numH} deleted=${deleted} inserted=${inserted}\n`];
  const oldLastNoNl = N > 0 && !oldLines[N - 1].endsWith('\n');
  const newLastNoNl = M > 0 && !newLines[M - 1].endsWith('\n');
  const lastOldIdx = N - 1;
  const lastNewIdx = M - 1;

  for (let hi = 0; hi < numH; hi++) {
    const f = hStart[hi];
    const l = hEnd[hi] - 1;
    const fo = chO[f], fp = chP[f];
    const lo = chO[l] + chD[l], lp = chP[l] + chI[l];
    const oldStart = fo > 3 ? fo - 3 : 0;
    const newStart = fp - (fo - oldStart);
    const rem = N - lo;
    const after = rem < 3 ? rem : 3;
    const oldEnd = lo + after;
    const newEnd = lp + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let r = f; r <= l; r++) {
      const co = chO[r], cp = chP[r], cd = chD[r], ci = chI[r];
      for (; at < co; at++) {
        out.push(oldLastNoNl && at === lastOldIdx ? '=' + oldLines[at] + '\n%\n' : '=' + oldLines[at]);
      }
      for (let i = 0; i < cd; i++) {
        const idx = co + i;
        out.push(oldLastNoNl && idx === lastOldIdx ? '-' + oldLines[idx] + '\n%\n' : '-' + oldLines[idx]);
      }
      for (let i = 0; i < ci; i++) {
        const idx = cp + i;
        out.push(newLastNoNl && idx === lastNewIdx ? '+' + newLines[idx] + '\n%\n' : '+' + newLines[idx]);
      }
      at = co + cd;
    }
    for (; at < oldEnd; at++) {
      out.push(oldLastNoNl && at === lastOldIdx ? '=' + oldLines[at] + '\n%\n' : '=' + oldLines[at]);
    }
  }
  return out.join('');
}

function runAscii(bA, bB) {
  const uA = new Uint8Array(bA.buffer, bA.byteOffset, bA.byteLength);
  const uB = new Uint8Array(bB.buffer, bB.byteOffset, bB.byteLength);
  const N = scanLinesAscii(bA, uA, true);
  const M = scanLinesAscii(bB, uB, false);
  const offA = sOffA, hashA = sHashA;
  const offB = sOffB, hashB = sHashB;

  const lim = N < M ? N : M;
  let p = 0;
  while (p < lim) {
    if (hashA[p] !== hashB[p]) break;
    const a0 = offA[p], al = offA[p + 1] - a0;
    const b0 = offB[p], bl = offB[p + 1] - b0;
    if (al !== bl) break;
    let k = 0;
    while (k < al && uA[a0 + k] === uB[b0 + k]) k++;
    if (k !== al) break;
    p++;
  }
  let s = 0;
  while (s < lim - p) {
    const ai = N - 1 - s, bi = M - 1 - s;
    if (hashA[ai] !== hashB[bi]) break;
    const a0 = offA[ai], al = offA[ai + 1] - a0;
    const b0 = offB[bi], bl = offB[bi + 1] - b0;
    if (al !== bl) break;
    let k = 0;
    while (k < al && uA[a0 + k] === uB[b0 + k]) k++;
    if (k !== al) break;
    s++;
  }

  const n0 = N - p - s;
  const m0 = M - p - s;
  if (n0 === 0 && m0 === 0) {
    return `${FORMAT} old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  }
  if (n0 === 0) {
    sChO[0] = p; sChP[0] = p; sChD[0] = 0; sChI[0] = m0;
    return formatPatchAscii(1, 0, m0, N, M, uA, uB, offA, offB);
  }
  if (m0 === 0) {
    sChO[0] = p; sChP[0] = p; sChD[0] = n0; sChI[0] = 0;
    return formatPatchAscii(1, n0, 0, N, M, uA, uB, offA, offB);
  }

  let sz = 16;
  while (sz < n0 * 2) sz <<= 1;
  sTabId = ensureI32(sTabId, sz);
  sTabHash = ensureI32(sTabHash, sz);
  sTabStart = ensureI32(sTabStart, sz);
  sTabLen = ensureI32(sTabLen, sz);
  sTabId.fill(0, 0, sz);
  sMidA = ensureI32(sMidA, n0);
  sMidB = ensureI32(sMidB, m0);

  const mask = sz - 1;
  const nextId = insertTableA(uA, offA, hashA, p, n0, mask);
  lookupTableB(uA, uB, offB, hashB, p, m0, mask);

  const { numC, deleted, inserted } = diffReducedAndBuildChanges(
    sMidA, sMidB, n0, m0, nextId, p, N, M, s
  );
  return formatPatchAscii(numC, deleted, inserted, N, M, uA, uB, offA, offB);
}

function runGeneral(oldStr, newStr) {
  const oldLines = splitLinesStr(oldStr);
  const newLines = splitLinesStr(newStr);
  const N = oldLines.length;
  const M = newLines.length;

  const lim = N < M ? N : M;
  let p = 0;
  while (p < lim && oldLines[p] === newLines[p]) p++;
  let s = 0;
  while (s < lim - p && oldLines[N - 1 - s] === newLines[M - 1 - s]) s++;

  const n0 = N - p - s;
  const m0 = M - p - s;
  if (n0 === 0 && m0 === 0) {
    return `${FORMAT} old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  }
  if (n0 === 0) {
    sChO[0] = p; sChP[0] = p; sChD[0] = 0; sChI[0] = m0;
    return formatPatchLines(1, 0, m0, oldLines, newLines);
  }
  if (m0 === 0) {
    sChO[0] = p; sChP[0] = p; sChD[0] = n0; sChI[0] = 0;
    return formatPatchLines(1, n0, 0, oldLines, newLines);
  }

  const ids = new Map();
  let nextId = 1;
  sMidA = ensureI32(sMidA, n0);
  sMidB = ensureI32(sMidB, m0);
  const midA = sMidA;
  const midB = sMidB;
  for (let i = 0; i < n0; i++) {
    const line = oldLines[p + i];
    let id = ids.get(line);
    if (id === undefined) { id = nextId++; ids.set(line, id); }
    midA[i] = id;
  }
  for (let j = 0; j < m0; j++) {
    const id = ids.get(newLines[p + j]);
    midB[j] = id === undefined ? 0 : id;
  }

  const { numC, deleted, inserted } = diffReducedAndBuildChanges(
    midA, midB, n0, m0, nextId, p, N, M, s
  );
  return formatPatchLines(numC, deleted, inserted, oldLines, newLines);
}

export function run(input) {
  const oldStr = input.old;
  const newStr = input.new;
  if (oldStr === newStr) {
    const N = countLinesStr(oldStr);
    return `${FORMAT} old=${N} new=${N} hunks=0 deleted=0 inserted=0\n`;
  }
  if (oldStr.length + newStr.length < 4096) {
    return runGeneral(oldStr, newStr);
  }
  const bA = Buffer.from(oldStr, 'utf8');
  if (bA.length === oldStr.length) {
    const bB = Buffer.from(newStr, 'utf8');
    if (bB.length === newStr.length) {
      return runAscii(bA, bB);
    }
  }
  return runGeneral(oldStr, newStr);
}

export default run;
