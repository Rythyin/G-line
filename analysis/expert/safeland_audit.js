'use strict';
/* ============================================================
   安全落点审计（真实对局回放）
   ------------------------------------------------------------
   对每个决策点（当前轮到 mover，pos/anchor/restrict）：
     closure = 从 pos 在本回合 A=S_t∪{anchor} 上的可达集 + 安静出口
     win     = 本回合可胜（T[t] 可达）
     每个出口 v（末边 k）：static safe = v∉W_opp(E)；
                           shadow safe = v∉W_opp(E∪{k:mover})
     Q = win || 存在 shadow-safe 出口
   再看 mover 实际走的那步：
     - quiet 且 shadow-safe  → 安全交还
     - quiet 且 unsafe       → 直接送对手一回合杀（除非对手也失手）
     - trigger 且走后状态 Q 仍真 → 仍是安全计划
     - trigger 且走后状态 Q 假 → 走进死胡同
   ============================================================ */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;

const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const LIMIT = +(process.argv[3] || 999);
const data = JSON.parse(require('fs').readFileSync(__dirname + '/' + FILE, 'utf8'));

const N = () => G.N;
let EA, S, W, Good, W2, S2, Good2, visBuf;
function init(){
  EA = C.makeEA(G); S = new Uint8Array(G.N); W = new Uint8Array(G.N); Good = new Uint8Array(G.N);
  W2 = new Uint8Array(G.N); S2 = new Uint8Array(G.N); Good2 = new Uint8Array(G.N);
  visBuf = new Uint8Array(G.N);
}

function oppWinTable(mover){
  C.buildS(G, EA, 1 - mover, S2);
  return C.winTable(G, EA, 1 - mover, S2, W2, Good2);
}

/* 当前状态（EA 已 load）下 Q 评估 */
function evalState(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  const wo = oppWinTable(mover);
  let safe0 = 0, safe1 = 0, exits = cl.exits.length;
  const safeExits = [];
  const seen = new Set();
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safe0++; safe1++; safeExits.push(e); continue; }
    /* shadow */
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, S2, W2, Good2);
    const sf = w2[v] === 0;
    EA[e.k] = old;
    if (sf){ safe1++; safeExits.push(e); }
  }
  return { win: cl.win, exits, safe0, safe1, Q: cl.win || safe1 > 0, reachCount: cl.reachCount, safeExits };
}

const agg = {
  decisions: 0, chainDecisions: 0,
  winStates: 0, Qtrue: 0, Qfalse: 0,
  safe1Total: 0, safe0Total: 0, exitsTotal: 0,
  shadowFlips: 0,           // exits where static says unsafe but shadow says safe
  Qtrue_actualSafe: 0, Qtrue_actualBlunder: 0, Qtrue_actualWin: 0,
  Qfalse_actualWin: 0, Qfalse_actualQuiet: 0, Qfalse_actualTrigger: 0,
  blunderStates: 0, blunderLose: 0, blunderWin: 0,
  QfalseLose: 0, QfalseWin: 0,
  QtrueLose: 0, QtrueWin: 0,
  triggerNextQfalse: 0, triggerNextQtrue: 0,
};
const samples = [];

let timeEval = 0, nEval = 0;

for (const g of data.games.slice(0, LIMIT)){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  init();
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn;
    const ms = A.movesAt(G.pos, G.restrict);
    const rec = g.moves[i];
    const m = ms.find(x => x.to === rec.to);
    if (!m) break;

    C.loadEA(G, EA, G.owner);
    const t0 = performance.now();
    const st = evalState(mover, G.pos, anchor, G.restrict);
    timeEval += performance.now() - t0; nEval++;
    agg.decisions++;
    if (G.chain > 0) agg.chainDecisions++;
    agg.safe1Total += st.safe1; agg.safe0Total += st.safe0; agg.exitsTotal += st.exits;
    agg.shadowFlips += (st.safe1 - st.safe0);
    if (st.win) agg.winStates++;

    /* 实际着法分类 */
    const to = m.to, k = m.k;
    const isQuiet = !(C.isB(G, to) || (() => { const nb = G.NB[to]; for (const x of nb) if (x.k !== k && EA[x.k] === mover) return true; return false; })());
    const quietSafe1 = st.safeExits.some(e => e.v === to && e.k === k);
    const isWin = (to === G.T[mover]);

    let actualClass;
    if (isWin) actualClass = 'win';
    else if (isQuiet) actualClass = quietSafe1 ? 'quietSafe' : 'quietUnsafe';
    else {
      /* trigger：走完后 EA∪k，新状态 pos=to, restrict=isB(to) */
      const old = EA[k]; EA[k] = mover;
      const st2 = evalState(mover, to, anchor, C.isB(G, to));
      EA[k] = old;
      actualClass = st2.Q ? 'trigSafe' : 'trigDead';
      if (st2.Q) agg.triggerNextQtrue++; else agg.triggerNextQfalse++;
    }

    if (st.Q){
      agg.Qtrue++;
      if (actualClass === 'win') agg.Qtrue_actualWin++;
      else if (actualClass === 'quietSafe' || actualClass === 'trigSafe') agg.Qtrue_actualSafe++;
      else { agg.Qtrue_actualBlunder++; agg.blunderStates++; }
    } else {
      agg.Qfalse++;
      if (actualClass === 'win') agg.Qfalse_actualWin++;
      else if (isQuiet) agg.Qfalse_actualQuiet++;
      else agg.Qfalse_actualTrigger++;
    }

    const moverWins = (g.winner === mover);
    if (st.Q){ if (moverWins) agg.QtrueWin++; else agg.QtrueLose++; }
    else { if (moverWins) agg.QfalseWin++; else agg.QfalseLose++; }
    if (st.Q && (actualClass === 'quietUnsafe' || actualClass === 'trigDead')){
      if (moverWins) agg.blunderWin++; else agg.blunderLose++;
      if (samples.length < 15) samples.push({ seed: g.seed, ply: G.ply, mover, chain: G.chain, st: { win: st.win, exits: st.exits, safe1: st.safe1 }, actualClass, moverWins });
    }

    L.H.play(env, m);
  }
}
agg.avgEvalUs = +(1000 * timeEval / Math.max(1, nEval)).toFixed(1);
console.log(JSON.stringify(agg, null, 1));
console.log('samples:', JSON.stringify(samples, null, 0));
process.exit(0);
