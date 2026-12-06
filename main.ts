// main.ts — Rubik's Cube solver for make.fun (rubiks-cube-solver-01-run-20261206).
//
// Two-phase solver (Kociemba's idea, written from scratch here): phase 1 brings
// the cube into the subgroup G1 (corners and edges oriented, middle-slice edges
// in the slice) and phase 2 solves inside G1. Coordinates, move tables and
// pruning tables are all built at startup from the six face turns; the search
// is iterative deepening on the total length, so the first solution found at a
// given total is the shortest two-phase solution for that cube. The search is
// budgeted by a fixed node count, never by the clock, so two runs write the
// same bytes.
//
// Contract: reads <input>/<id>/cube.txt (54-letter Kociemba facelet string,
// faces U, R, F, D, L, B) and writes <output>/<id>/solution.txt (moves
// separated by spaces, half-turn metric). Node 22+, no dependencies.
// <input> and <output> are MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR when the
// grader sets them (the process driver's stand-ins for the /input and /output
// mounts), else /input and /output.

import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR || '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const FACES = 'URFDLB';
const SUFFIX = ['', '2', "'"];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of each face
// Phase-2 moves: U, U2, U', D, D2, D', R2, L2, F2, B2 (as 18-move indices).
const P2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const P2FACE = [0, 0, 0, 3, 3, 3, 1, 2, 4, 5];
const MOVE18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

// ---------- the six face turns (cubie permutations + orientation changes) ----------
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF,
// DL, DB, FR, FL, BL, BR. A turn sends the cubie at m.cp[to] to position `to`.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Facelet positions (Kociemba order: U 0-8, R 9-17, F 18-26, D 27-35, L 36-44,
// B 45-53) of each cubie position, in the cubie's home orientation.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// ---------- small number tables ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const FACT12 = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 4; k++) CNK[n].push(k > n ? 0 : FACT12[n] / (FACT12[k] * FACT12[n - k]));
}
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const POW2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];

// Scratch arrays (no re-entrant use).
const _cp = new Array(8);
const _co = new Array(8);
const _ep = new Array(12);
const _eo = new Array(12);
const _e8 = new Array(8);
const _e4 = new Array(4);

// ---------- cubie moves ----------
function applyFace(cp, co, ep, eo, f) {
  const mcp = BASIC_CP[f], mco = BASIC_CO[f], mep = BASIC_EP[f], meo = BASIC_EO[f];
  for (let i = 0; i < 8; i++) { _cp[i] = cp[mcp[i]]; _co[i] = (co[mcp[i]] + mco[i]) % 3; }
  for (let i = 0; i < 12; i++) { _ep[i] = ep[mep[i]]; _eo[i] = (eo[mep[i]] + meo[i]) % 2; }
  for (let i = 0; i < 8; i++) { cp[i] = _cp[i]; co[i] = _co[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = _ep[i]; eo[i] = _eo[i]; }
}

// Move index m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
function applyMove(cp, co, ep, eo, m) {
  const f = (m / 3) | 0;
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) applyFace(cp, co, ep, eo, f);
}

function moveName(m) {
  return FACES[(m / 3) | 0] + SUFFIX[m % 3];
}

// ---------- coordinate encode / decode ----------
// Twist: base-3 number over co[0..6] (co[7] follows from the orientation sum).
function twistEncode(co) {
  return co[0] * 729 + co[1] * 243 + co[2] * 81 + co[3] * 27 + co[4] * 9 + co[5] * 3 + co[6];
}
function twistDecode(t, co) {
  let r = t, s = 0;
  for (let i = 0; i < 7; i++) {
    const p = POW3[6 - i];
    const v = (r / p) | 0;
    co[i] = v; s += v; r -= v * p;
  }
  co[7] = (3 - (s % 3)) % 3;
}

// Flip: base-2 number over eo[0..10] (eo[11] follows from the parity).
function flipEncode(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v += eo[i] * POW2[10 - i];
  return v;
}
function flipDecode(f, eo) {
  let r = f, s = 0;
  for (let i = 0; i < 11; i++) {
    const p = POW2[10 - i];
    const v = (r / p) | 0;
    eo[i] = v; s += v; r -= v * p;
  }
  eo[11] = s % 2;
}

// Slice: combination rank of the positions holding the four middle-slice edges
// (FR, FL, BL, BR). Positions are mirrored (q = 11 - p) so the solved cube,
// slice edges at positions 8..11, has rank 0.
function sliceEncode(ep) {
  let rank = 0, k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) { k++; rank += CNK[11 - i][5 - k]; }
  }
  return rank;
}
function sliceDecode(s, ep) {
  const isSlice = new Array(12).fill(false);
  const qs = [0, 0, 0, 0];
  let r = s;
  for (let j = 4; j >= 1; j--) {
    let q = 11;
    while (q >= 0 && CNK[q][j] > r) q--;
    qs[j - 1] = q;
    r -= CNK[q][j];
  }
  for (let i = 0; i < 4; i++) isSlice[11 - qs[i]] = true;
  let u = 0, sl = 8;
  for (let i = 0; i < 12; i++) ep[i] = isSlice[i] ? sl++ : u++;
}

// Permutation: Lehmer code (factorial number system) over n entries.
function permEncode(a, n) {
  let p = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    p += c * FACT[n - 1 - i];
  }
  return p;
}
function permDecode(p, n, a) {
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (p / f) | 0;
    p -= d * f;
    let c = -1;
    for (let v = 0; v < n; v++) {
      if (!used[v]) {
        c++;
        if (c === d) { a[i] = v; used[v] = true; break; }
      }
    }
  }
}

// ---------- facelet string <-> cubie cube ----------
function fromFacelets(s) {
  if (typeof s !== 'string' || s.length !== 54) return null;
  for (let i = 0; i < 54; i++) if (FACES.indexOf(s[i]) < 0) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col = s[CORNER_FACELET[i][ori]] + s[CORNER_FACELET[i][(ori + 1) % 3]] + s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.indexOf(col);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.indexOf(a + b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.indexOf(b + a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

function toFacelets(cube) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + cube.co[i]) % 3]] = CORNER_COLOR[cube.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + cube.eo[i]) % 2]] = EDGE_COLOR[cube.ep[i]][n];
  }
  return out.join('');
}

// ---------- coordinate move tables (built once at startup) ----------
let twistMove, flipMove, sliceMove; // [coord * 18 + m], all 18 moves
let cornMove, edgeMove, spMove;     // [coord * 10 + j], phase-2 moves only
let sliceFlipPrun, sliceTwistPrun;  // phase-1 pruning: (flip, slice), (twist, slice)
let sliceCornPrun, sliceEdgePrun;   // phase-2 pruning: (slicePerm, corn), (slicePerm, edge)

function buildTable(nStates, setup, encode, moveList) {
  const nMoves = moveList.length;
  const tab = new Int32Array(nStates * nMoves);
  const cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let s = 0; s < nStates; s++) {
    for (let j = 0; j < nMoves; j++) {
      setup(s, cp, co, ep, eo);
      applyMove(cp, co, ep, eo, moveList[j]);
      tab[s * nMoves + j] = encode(cp, co, ep, eo);
    }
  }
  return tab;
}

function buildPrun(n1, mv1, n2, mv2, nMoves) {
  // States indexed a * n2 + b; BFS from 0 over nMoves moves.
  const size = n1 * n2;
  const prun = new Int8Array(size);
  prun.fill(-1);
  const q = new Int32Array(size);
  q[0] = 0;
  prun[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = prun[s] + 1;
    const a = (s / n2) | 0;
    const b = s - a * n2;
    const base1 = a * nMoves, base2 = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = mv1[base1 + m] * n2 + mv2[base2 + m];
      if (prun[ns] < 0) { prun[ns] = d; q[tail++] = ns; }
    }
  }
  return prun;
}

function buildAll() {
  const setupTwist = (t, cp, co, ep, eo) => {
    twistDecode(t, co);
    for (let i = 0; i < 8; i++) cp[i] = i;
    for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
  };
  const setupFlip = (f, cp, co, ep, eo) => {
    flipDecode(f, eo);
    for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
    for (let i = 0; i < 12; i++) ep[i] = i;
  };
  const setupSlice = (s, cp, co, ep, eo) => {
    sliceDecode(s, ep);
    for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
    for (let i = 0; i < 12; i++) eo[i] = 0;
  };
  const setupCorn = (c, cp, co, ep, eo) => {
    permDecode(c, 8, cp);
    for (let i = 0; i < 8; i++) co[i] = 0;
    for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
  };
  const setupEdge = (e, cp, co, ep, eo) => {
    permDecode(e, 8, _e8);
    for (let i = 0; i < 8; i++) ep[i] = _e8[i];
    for (let i = 8; i < 12; i++) ep[i] = i;
    for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
    for (let i = 0; i < 12; i++) eo[i] = 0;
  };
  const setupSp = (s, cp, co, ep, eo) => {
    permDecode(s, 4, _e4);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + _e4[i];
    for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
    for (let i = 0; i < 12; i++) eo[i] = 0;
  };
  const encodeTwist = (cp, co, ep, eo) => twistEncode(co);
  const encodeFlip = (cp, co, ep, eo) => flipEncode(eo);
  const encodeSlice = (cp, co, ep, eo) => sliceEncode(ep);
  const encodeCorn = (cp, co, ep, eo) => permEncode(cp, 8);
  const encodeEdge = (cp, co, ep, eo) => {
    for (let i = 0; i < 8; i++) _e8[i] = ep[i];
    return permEncode(_e8, 8);
  };
  const encodeSp = (cp, co, ep, eo) => {
    for (let i = 0; i < 4; i++) _e4[i] = ep[8 + i] - 8;
    return permEncode(_e4, 4);
  };

  twistMove = buildTable(2187, setupTwist, encodeTwist, MOVE18);
  flipMove = buildTable(2048, setupFlip, encodeFlip, MOVE18);
  sliceMove = buildTable(495, setupSlice, encodeSlice, MOVE18);
  cornMove = buildTable(40320, setupCorn, encodeCorn, P2);
  edgeMove = buildTable(40320, setupEdge, encodeEdge, P2);
  spMove = buildTable(24, setupSp, encodeSp, P2);

  sliceFlipPrun = buildPrun(2048, flipMove, 495, sliceMove, 18);
  sliceTwistPrun = buildPrun(2187, twistMove, 495, sliceMove, 18);
  sliceCornPrun = buildPrun(24, spMove, 40320, cornMove, 10);
  sliceEdgePrun = buildPrun(24, spMove, 40320, edgeMove, 10);
}

// ---------- search ----------
let nodes = 0;        // nodes visited in the whole run (the only budget)
let nodeLimit = 0;    // current attempt's node cap
let aborted = false;  // set when the cap is hit; unwinds the search
const TOTAL_NODES = 200000000;
const STAGE_A_CAP = 2000000;
const MAX_D1 = 12; // any cube reaches G1 in at most 12 moves; longer prefixes never help

// Phase-2 coordinates of the cube reached by applying path[0..len) to `cube`.
function coordsAfterPath(cube, path, len) {
  const cp = cube.cp.slice(), co = cube.co.slice(), ep = cube.ep.slice(), eo = cube.eo.slice();
  for (let i = 0; i < len; i++) applyMove(cp, co, ep, eo, path[i]);
  for (let i = 0; i < 8; i++) _e8[i] = ep[i];
  for (let i = 0; i < 4; i++) _e4[i] = ep[8 + i] - 8;
  return [permEncode(cp, 8), permEncode(_e8, 8), permEncode(_e4, 4)];
}

// Depth-first search inside G1. Returns the solution length (>= 0) or -1.
// `path` holds the full move list; phase-2 moves are appended from `len`.
function phase2(corn, edge, sp, depth, prevFace, path, len) {
  if (corn === 0 && edge === 0 && sp === 0) return len;
  if (depth === 0) return -1;
  const h1 = sliceCornPrun[sp * 40320 + corn];
  const h2 = sliceEdgePrun[sp * 40320 + edge];
  if ((h1 > h2 ? h1 : h2) > depth) return -1;
  const cb = corn * 10, eb = edge * 10, sb = sp * 10;
  for (let j = 0; j < 10; j++) {
    const f = P2FACE[j];
    if (f === prevFace) continue;
    if (OPP[f] === prevFace && f < prevFace) continue; // commuting pair, one order only
    if (++nodes > nodeLimit) { aborted = true; return -1; }
    path[len] = P2[j];
    const r = phase2(cornMove[cb + j], edgeMove[eb + j], spMove[sb + j], depth - 1, f, path, len + 1);
    if (r >= 0) return r;
    if (aborted) return -1;
  }
  return -1;
}

// Depth-first search for a phase-1 prefix of exactly `depth` moves, then a
// phase-2 suffix of at most `p2depth` moves. Returns the solution length or -1.
function phase1(tw, fl, sl, depth, prevFace, path, len, p2depth, cube) {
  if (depth === 0) {
    if (tw === 0 && fl === 0 && sl === 0) {
      const coords = coordsAfterPath(cube, path, len);
      return phase2(coords[0], coords[1], coords[2], p2depth, -1, path, len);
    }
    return -1;
  }
  const h1 = sliceFlipPrun[fl * 495 + sl];
  const h2 = sliceTwistPrun[tw * 495 + sl];
  if ((h1 > h2 ? h1 : h2) > depth) return -1;
  const tb = tw * 18, fb = fl * 18, sb = sl * 18;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (OPP[f] === prevFace && f < prevFace) continue; // commuting pair, one order only
    if (++nodes > nodeLimit) { aborted = true; return -1; }
    path[len] = m;
    const r = phase1(twistMove[tb + m], flipMove[fb + m], sliceMove[sb + m], depth - 1, f, path, len + 1, p2depth, cube);
    if (r >= 0) return r;
    if (aborted) return -1;
  }
  return -1;
}

function solveCube(cube, cubesLeft) {
  const tw = twistEncode(cube.co), fl = flipEncode(cube.eo), sl = sliceEncode(cube.ep);
  const path = new Array(32);
  let best = null;
  let bestLen = Infinity;

  // Stage A: guarantee a solution. Phase-1 prefixes longer than 12 moves are
  // never needed (any cube reaches G1 in at most 12), so d1 is capped there.
  nodeLimit = nodes + STAGE_A_CAP;
  for (const total of [22, 24, 26, 28]) {
    let stop = false;
    for (let d1 = 0; d1 <= Math.min(total, MAX_D1) && !stop; d1++) {
      aborted = false;
      const r = phase1(tw, fl, sl, d1, -1, path, 0, total - d1, cube);
      if (r >= 0) { best = path.slice(0, r); bestLen = r; stop = true; }
      else if (aborted) stop = true;
    }
    if (best || aborted) break;
  }
  // Extremely unlikely fallback: a much larger budget at a deeper total.
  if (!best) {
    nodeLimit = nodes + 8000000;
    for (const total of [26, 28, 30]) {
      let stop = false;
      for (let d1 = 0; d1 <= Math.min(total, MAX_D1) && !stop; d1++) {
        aborted = false;
        const r = phase1(tw, fl, sl, d1, -1, path, 0, total - d1, cube);
        if (r >= 0) { best = path.slice(0, r); bestLen = r; stop = true; }
        else if (aborted) stop = true;
      }
      if (best || aborted) break;
    }
  }

  // Stage B: shorten. A search at total T finds any solution of length <= T
  // (phase 2 returns as soon as the cube is solved), so search total =
  // bestLen - 1 directly and repeat while a shorter solution turns up. Stop
  // when a total is exhausted (best is then optimal in the two-phase sense)
  // or when the budget runs out.
  if (best) {
    const share = Math.max(0, Math.floor((TOTAL_NODES - nodes) / Math.max(1, cubesLeft)));
    nodeLimit = nodes + Math.min(share, 20000000);
    while (bestLen > 1) {
      const total = bestLen - 1;
      let found = -1;
      for (let d1 = 0; d1 <= Math.min(total, MAX_D1); d1++) {
        aborted = false;
        const r = phase1(tw, fl, sl, d1, -1, path, 0, total - d1, cube);
        if (r >= 0) { found = r; break; }
        if (aborted) break;
      }
      if (found < 0) break; // exhausted (optimal) or budget out
      best = path.slice(0, found);
      bestLen = found;
    }
  }
  return best || [];
}

// ---------- main ----------
function main() {
  buildAll();
  let ids = [];
  try {
    ids = fs.readdirSync(INPUT_DIR).filter((n) => /^i\d+$/.test(n)).sort();
  } catch { /* input unreadable; fall back to the ten known ids */ }
  if (ids.length === 0) {
    ids = ['i001', 'i002', 'i003', 'i004', 'i005', 'i006', 'i007', 'i008', 'i009', 'i010'];
  }
  let left = ids.length;
  for (const id of ids) {
    let moves = [];
    try {
      const text = fs.readFileSync(INPUT_DIR + '/' + id + '/cube.txt', 'utf8').trim();
      const cube = fromFacelets(text);
      if (cube) moves = solveCube(cube, left);
    } catch { /* unparseable instance: leave it unanswered */ }
    // The grader reads /output as a user other than this program's, so the
    // directories must be 0755 and the files 0644 regardless of the umask.
    fs.mkdirSync(OUTPUT_DIR + '/' + id, { recursive: true });
    fs.chmodSync(OUTPUT_DIR + '/' + id, 0o755);
    fs.writeFileSync(OUTPUT_DIR + '/' + id + '/solution.txt', moves.map(moveName).join(' '), 'utf8');
    fs.chmodSync(OUTPUT_DIR + '/' + id + '/solution.txt', 0o644);
    console.error(id + ' len=' + moves.length + ' nodes=' + nodes);
    left--;
  }
}

let isMain = true;
try {
  isMain = !!process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
} catch { isMain = true; }
if (isMain) main();

export { fromFacelets, toFacelets, twistEncode, twistDecode, flipEncode, flipDecode, sliceEncode, sliceDecode, permEncode, permDecode, applyMove, moveName, buildAll, solveCube };
