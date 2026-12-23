'use strict';
/* 安全落点特征的预测力（AUC）：baseline hard 对局每个决策点
   特征：Qp, safecount, safe/exits, exits, win
   另：安静实际着法交出后对手的 Qp 与 safecount（oppQ, oppSafe） */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { win:true, Q:true, safe:999, exits:cl.exits.length };
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safe = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safe++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, S2, W2, G2);
    EA[e.k] = old;
    if (w2[v] === 0) safe++;
  }
  return { win:false, Q: safe > 0, safe, exits:cl.exits.length };
}
function isQuiet(mover, to, k){
  if (C.isB(G, to)) return false;
  for (const x of G.NB[to]) if (x.k !== k && EA[x.k] === mover) return false;
  return true;
}
const rows = [];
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
    const st = stateQ(mover, G.pos, anchor, G.restrict);
    let oppQ = null, oppSafe = null, oppExits = null;
    if (isQuiet(mover, m.to, m.k) && m.to !== G.T[mover]){
      const old = EA[m.k]; EA[m.k] = mover;
      const o = stateQ(1 - mover, m.to, m.to, false);
      EA[m.k] = old;
      oppQ = o.Q ? 1 : 0; oppSafe = o.safe; oppExits = o.exits;
    }
    rows.push({ chain: G.chain, win: g.winner === mover ? 1 : 0,
      Q: st.Q || st.win ? 1 : 0, winNow: st.win ? 1 : 0, safe: st.safe, exits: st.exits,
      safeRatio: st.exits ? st.safe / st.exits : null,
      oppQ, oppSafe, oppExits });
    L.H.play(env, m);
  }
}
function auc(rows, key){
  const pts = rows.filter(r => r[key] !== null && r[key] !== undefined).map(r => [r[key], r.win]);
  let c = 0, n = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++){
    if (pts[i][1] === pts[j][1]) continue;
    n++;
    const d = pts[i][1] - pts[j][1], dv = pts[i][0] - pts[j][0];
    if (dv === 0) c += 0.5;
    else if (d > 0 ? dv > 0 : dv < 0) c++;
  }
  return { auc: +(c / n).toFixed(3), n: pts.length };
}
function report(name, rs){
  const out = { decisions: rs.length, winRate: +(rs.reduce((s, r) => s + r.win, 0) / rs.length).toFixed(3) };
  for (const k of ['Q', 'winNow', 'safe', 'exits', 'safeRatio', 'oppQ', 'oppSafe', 'oppExits']) out[k] = auc(rs, k);
  console.log(name, JSON.stringify(out));
}
report('ALL', rows);
report('FRESH(chain0)', rows.filter(r => r.chain === 0));
report('CHAIN', rows.filter(r => r.chain > 0));
process.exit(0);
