'use strict';
/* ============================================================
   回放：找出每局第一次「轮到的一方 Q=false 且 win=false」的局面，
   看它是怎么产生的；并检查 Q=false 却最终获胜的例外。
   ============================================================ */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;

const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(require('fs').readFileSync(__dirname + '/' + FILE, 'utf8'));

let EA, S, W, Good, W2, S2, Good2;
function init(){
  EA = C.makeEA(G); S = new Uint8Array(G.N); W = new Uint8Array(G.N); Good = new Uint8Array(G.N);
  W2 = new Uint8Array(G.N); S2 = new Uint8Array(G.N); Good2 = new Uint8Array(G.N);
}
function evalState(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, Good2);
  let safe1 = 0, safe0 = 0, flips = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safe0++; safe1++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, S2, W2, Good2);
    EA[e.k] = old;
    if (w2[v] === 0){ safe1++; flips++; }
  }
  return { win: cl.win, exits: cl.exits.length, safe1, safe0, flips, Q: cl.win || safe1 > 0, cl };
}

const out = [];
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  init();
  let anchor = G.pos;
  const rows = [];
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn;
    const ms = A.movesAt(G.pos, G.restrict);
    const rec = g.moves[i];
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    C.loadEA(G, EA, G.owner);
    const st = evalState(mover, G.pos, anchor, G.restrict);
    const to = m.to, k = m.k;
    const isQuiet = !(C.isB(G, to) || (() => { const nb = G.NB[to]; for (const x of nb) if (x.k !== k && EA[x.k] === mover) return true; return false; })());
    rows.push({ i, ply: G.ply, mover, pos: G.pos, anchor, chain: G.chain, isQuiet, to, Q: st.Q, win: st.win,
                exits: st.exits, safe1: st.safe1, safe0: st.safe0, flips: st.flips });
    L.H.play(env, m);
  }
  /* 第一次 Qfalse 的行 */
  let idx = -1;
  for (let i = 0; i < rows.length; i++) if (!rows[i].Q && !rows[i].win){ idx = i; break; }
  if (idx < 0){ out.push({ seed: g.seed, winner: g.winner, plies: g.plies, firstDead: null }); continue; }
  const d = rows[idx];
  const prev = idx > 0 ? rows[idx - 1] : null;
  /* prev 行是同一 side 还是对手 */
  const rec = {
    seed: g.seed, winner: g.winner, loser: 1 - g.winner, plies: g.plies,
    firstDead: { i: idx, ply: d.ply, mover: d.mover, chain: d.chain, pos: [d.pos % G.W, (d.pos / G.W) | 0], exits: d.exits, safe1: d.safe1, safe0: d.safe0, flips: d.flips },
    prev: prev ? { ply: prev.ply, mover: prev.mover, chain: prev.chain, isQuiet: prev.isQuiet, Q: prev.Q, win: prev.win, exits: prev.exits, safe1: prev.safe1, safe0: prev.safe0, to: [prev.to % G.W, (prev.to / G.W) | 0] } : null,
    deadMoverIsLoser: d.mover === 1 - g.winner,
    deadRows: rows.filter(r => !r.Q && !r.win).length,
    deadMoverCount: rows.filter(r => !r.Q && !r.win && r.mover === d.mover).length,
    winWhileQfalse: rows.filter(r => !r.Q && !r.win && r.mover === g.winner).length,
  };
  out.push(rec);
}
for (const r of out){
  console.log(JSON.stringify(r));
}
/* 统计：输方是否在某刻进入 Qfalse；那一步是谁造成的 */
let loserDead = 0, loserDeadByOwnTrigger = 0, loserDeadByOwnQuiet = 0, loserDeadAfterOpp = 0;
for (const r of out){
  if (!r.firstDead) continue;
  if (r.deadMoverIsLoser){
    loserDead++;
    if (r.prev && r.prev.mover === r.firstDead.mover) {
      if (r.prev.isQuiet) loserDeadByOwnQuiet++; else loserDeadByOwnTrigger++;
    } else loserDeadAfterOpp++;
  }
}
console.log(JSON.stringify({ games: out.length, loserDead, loserDeadByOwnTrigger, loserDeadByOwnQuiet, loserDeadAfterOpp }));
process.exit(0);
