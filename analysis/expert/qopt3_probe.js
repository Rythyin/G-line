'use strict';
/* Q_opt：把「回合内可画的 A 内空边」全部算作已堵（最乐观），若仍无任何胜/安全出口 ⇒ 真正必败（可靠） */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
const EK = C.edgeList(G);

function qopt(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { Qp:true, Qo:true, win:true };
  /* 悲观 Q（shadow 末边） */
  C.buildS(G, EA, 1 - mover, S2);
  let wo = C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safeP = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safeP++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    C.winTable(G, EA, 1 - mover, S2, W2, G2);
    const sf = (W2[v] === 0);
    EA[e.k] = old;
    if (sf) safeP++;
  }
  /* 乐观：把 R（本回合实际可达集）内空边全部堵上（比 A 更紧，仍可靠） */
  const A = cl.vis;
  const blocked = [];
  for (const k of EK){
    if (EA[k] !== -1) continue;
    const a = (k / G.N) | 0, b = k % G.N;
    if (A[a] && A[b]){
      if (C.isB(G, a) && C.along(G, a, b)) continue;
      if (C.isB(G, b) && C.along(G, b, a)) continue;
      EA[k] = mover; blocked.push(k);
    }
  }
  C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safeO = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (W2[v] === 0){ safeO++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    C.winTable(G, EA, 1 - mover, S2, W2, G2);
    const sf = (W2[v] === 0);
    EA[e.k] = old;
    if (sf) safeO++;
  }
  for (const k of blocked) EA[k] = -1;
  return { Qp: safeP>0, Qo: safeO>0, win:false };
}
const agg = { decisions:0, win:0, QpFalse:0, QpFalseWin:0, QoFalse:0, QoFalseWin:0, QpTrueQoFalse:0 };
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    C.loadEA(G, EA, G.owner);
    const r = qopt(mover, G.pos, anchor, G.restrict);
    agg.decisions++;
    const win = g.winner === mover;
    if (win) agg.win++;
    if (!r.Qp){ agg.QpFalse++; if (win) agg.QpFalseWin++; }
    if (!r.Qo){ agg.QoFalse++; if (win) agg.QoFalseWin++; }
    if (r.Qp && !r.Qo) agg.QpTrueQoFalse++;
    L.H.play(env, m);
  }
}
console.log(JSON.stringify(agg, null, 1));
process.exit(0);
