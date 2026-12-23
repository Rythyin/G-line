'use strict';
/* ============================================================
   两回合杀（opponent-doom / killer handover）探针
   ------------------------------------------------------------
   对每个决策点：对每个合法候选着法 m
     quiet(m): 走后对手在 v 的状态是否 L_o = !W_o && 无 shadow-safe 出口
   统计：
     每个决策点是否存在 killer 候选（quiet 走完让对手 L）
     实际着法是不是 killer
     killer 数 / 该状态总候选数
   ============================================================ */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(require('fs').readFileSync(__dirname + '/' + FILE, 'utf8'));

let EA, S, S2, W2, Good2;
function init(){
  EA = C.makeEA(G); S = new Uint8Array(G.N); S2 = new Uint8Array(G.N);
  W2 = new Uint8Array(G.N); Good2 = new Uint8Array(G.N);
}
/* 返回 state 的 Q（给定 EA 状态） */
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { Q: true, win: true };
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, Good2);
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0) return { Q: true, win: false };
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, S2, W2, Good2);
    EA[e.k] = old;
    if (w2[v] === 0) return { Q: true, win: false };
  }
  return { Q: false, win: false };
}

const agg = {
  decisions: 0, killerStates: 0, killerActual: 0, killerNotChosen: 0,
  killerCandTotal: 0, candTotal: 0, quietCandTotal: 0,
  Lstates: 0,
};
const samples = [];
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  init();
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    C.loadEA(G, EA, G.owner);
    const cur = stateQ(mover, G.pos, anchor, G.restrict);
    agg.decisions++;
    if (!cur.Q) agg.Lstates++;
    /* 检查每个合法候选（排除自杀） */
    let killer = null, killerCnt = 0, quietCnt = 0;
    for (const c of ms){
      if (c.to === G.T[1 - mover]) continue;
      if (c.to === G.T[mover]){ continue; }   // 直接胜另算
      const old = EA[c.k]; EA[c.k] = mover;
      const trig = C.isB(G, c.to) || (() => {
        const nb = G.NB[c.to];
        for (const x of nb) if (x.k !== c.k && EA[x.k] === mover) return true;
        return false;
      })();
      if (!trig){
        quietCnt++;
        const r = stateQ(1 - mover, c.to, c.to, false);
        if (!r.Q){ killerCnt++; if (!killer) killer = c; }
      }
      EA[c.k] = old;
    }
    agg.candTotal += ms.length;
    agg.quietCandTotal += quietCnt;
    agg.killerCandTotal += killerCnt;
    if (killer){
      agg.killerStates++;
      const actualIsKiller = (m.to === killer.to) || (() => {
        /* 再算一次实际着法是否 killer */
        if (C.isB(G, m.to)) return false;
        const old = EA[m.k]; EA[m.k] = mover;
        const trig = (() => { const nb = G.NB[m.to]; for (const x of nb) if (x.k !== m.k && EA[x.k] === mover) return true; return false; })();
        let isK = false;
        if (!trig){ const r = stateQ(1 - mover, m.to, m.to, false); isK = !r.Q; }
        EA[m.k] = old; return isK;
      })();
      if (actualIsKiller) agg.killerActual++;
      else {
        agg.killerNotChosen++;
        if (samples.length < 12) samples.push({ seed: g.seed, ply: G.ply, mover, chain: G.chain, killerCnt, chosenTo: [m.to % G.W, (m.to / G.W) | 0], killerTo: [killer.to % G.W, (killer.to / G.W) | 0], moverWins: g.winner === mover });
      }
    }
    L.H.play(env, m);
  }
}
console.log(JSON.stringify(agg, null, 1));
console.log(JSON.stringify(samples, null, 0));
process.exit(0);
