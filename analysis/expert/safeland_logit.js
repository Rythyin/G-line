'use strict';
/* 安全出口数特征 vs 距离差：单特征 / 联合 logistic AUC */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const data = JSON.parse(fs.readFileSync(__dirname + '/out/baseline_hard_hard_s.json', 'utf8'));
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
const EK = C.edgeList(G);
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { win:true, Q:true, safe:99, exits:cl.exits.length };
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
function distFrom(pos){
  const N = G.N, d = new Int16Array(N).fill(-1), q = [pos]; d[pos] = 0;
  for (let h = 0; h < q.length; h++){
    const u = q[h], nb = G.NB[u];
    for (const x of nb){ if (EA[x.k] !== -1 || d[x.to] !== -1) continue; d[x.to] = d[u] + 1; q.push(x.to); }
  }
  return d;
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
    const d = distFrom(G.pos);
    const dMe = d[G.T[mover]], dOp = d[G.T[1 - mover]];
    const dd = (dMe >= 0 && dOp >= 0) ? (dOp - dMe) : (dMe >= 0 ? 20 : (dOp >= 0 ? -20 : 0));
    let oppSafe = null;
    if (isQuiet(mover, m.to, m.k) && m.to !== G.T[mover]){
      const old = EA[m.k]; EA[m.k] = mover;
      const o = stateQ(1 - mover, m.to, m.to, false);
      EA[m.k] = old;
      oppSafe = o.safe;
    }
    rows.push({ win: g.winner === mover ? 1 : 0, safe: st.safe, exits: st.exits, dd, oppSafe, chain: G.chain });
    L.H.play(env, m);
  }
}
function aucOf(pairs){ // [[score,label]]
  let c = 0, n = 0;
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++){
    const a = pairs[i], b = pairs[j];
    if (a[1] === b[1]) continue; n++;
    const dv = a[0] - b[0];
    if (dv === 0) c += 0.5; else if ((a[1] - b[1]) * dv > 0) c++;
  }
  return +(c / n).toFixed(3);
}
function logistic(X, y, iters, lr){
  const d = X[0].length; const w = new Array(d).fill(0); const b0 = 0;
  let b = 0;
  for (let it = 0; it < iters; it++){
    const gw = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < X.length; i++){
      let z = b; for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const p = 1 / (1 + Math.exp(-z)), e = p - y[i];
      for (let j = 0; j < d; j++) gw[j] += e * X[i][j];
      gb += e;
    }
    for (let j = 0; j < d; j++) w[j] -= lr * gw[j] / X.length;
    b -= lr * gb / X.length;
  }
  return { w, b };
}
const withDd = rows.filter(r => r.dd !== null);
console.log('n', rows.length);
console.log('AUC safe', aucOf(rows.map(r => [r.safe, r.win])));
console.log('AUC dd', aucOf(withDd.map(r => [r.dd, r.win])));
{
  const X = rows.map(r => [r.safe, r.dd]); const y = rows.map(r => r.win);
  const { w, b } = logistic(X, y, 3000, 0.05);
  console.log('joint(all) w', w.map(x => +x.toFixed(3)), 'b', +b.toFixed(3), 'AUC', aucOf(X.map((x, i) => [w[0]*x[0]+w[1]*x[1]+b, y[i]])));
}
{
  const X = rows.map(r => [r.safe]); const y = rows.map(r => r.win);
  const { w, b } = logistic(X, y, 3000, 0.05);
  console.log('safe-only w', w.map(x => +x.toFixed(3)), 'b', +b.toFixed(3));
}
{
  const rs = rows.filter(r => r.oppSafe !== null);
  console.log('n quiet', rs.length, 'AUC oppSafe(inv)', aucOf(rs.map(r => [-r.oppSafe, r.win])), 'AUC dd', aucOf(rs.map(r => [r.dd, r.win])), 'AUC safe', aucOf(rs.map(r => [r.safe, r.win])));
  const X = rs.map(r => [-r.oppSafe, r.dd]); const y = rs.map(r => r.win);
  const { w, b } = logistic(X, y, 3000, 0.05);
  console.log('quiet joint (-oppSafe, dDiff) w', w.map(x => +x.toFixed(3)), 'b', +b.toFixed(3), 'AUC', aucOf(X.map((x, i) => [w[0]*x[0]+w[1]*x[1]+b, y[i]])));
  const X2 = rs.map(r => [r.safe, -r.oppSafe, r.dd]); const y2 = rs.map(r => r.win);
  const f2 = logistic(X2, y2, 4000, 0.05);
  console.log('quiet joint (safe,-oppSafe,dDiff) w', f2.w.map(x => +x.toFixed(3)), 'AUC', aucOf(X2.map((x, i) => [f2.w[0]*x[0]+f2.w[1]*x[1]+f2.w[2]*x[2]+f2.b, y2[i]])));
}
process.exit(0);
