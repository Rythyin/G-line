'use strict';
/* 窄带状态（Q_pess=false 但 Q_opt=true）统计与实测走向 */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const Q = require('./qopt_lib.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));

/* 第一遍：只收状态 */
const cands = [];
let total = 0, qpFalse = 0, qoFalse = 0, narrow = 0;
const EA = C.makeEA(G), b0 = Q.mkBuf(G);
for (let gi = 0; gi < data.games.length; gi++){
  const g = data.games[gi];
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    if (G.ply >= 4){
      Q.loadEA(G, EA, G.owner);
      const st = Q.qoptState(G, EA, mover, G.pos, anchor, G.restrict, b0);
      total++;
      if (!st.win && st.safeP === 0) qpFalse++;
      if (!st.win && st.safeOpt === 0) qoFalse++;
      if (!st.win && st.safeP === 0 && st.safeOpt > 0){
        narrow++;
        cands.push({ gi, i, seed:g.seed, ply:G.ply, chain:G.chain, mover, x:G.pos, anchor, restrict:G.restrict,
          exits:st.exits, safeP:st.safeP, safeOpt:st.safeOpt, moverWon:(g.winner===mover) });
      }
    }
    L.H.play(env, m);
  }
}
console.log(JSON.stringify({ total, qpFalse, qoFalse, narrow }));
fs.writeFileSync(__dirname + '/out/narrow_cands.json', JSON.stringify(cands));

/* 第二遍：每个窄带状态另起新局重放到该处，再做实际剩余 trail */
const env2 = L.H.load();
const { A:A2, G:G2 } = env2;
const rows = [];
for (const c of cands){
  const g = data.games[c.gi];
  L.H.newMatch(env2, { size: data.size || 's' });
  for (let j = 0; j < c.i; j++){
    const mv = g.moves[j].to;
    const mm = A2.movesAt(G2.pos, G2.restrict).find(x => x.to === mv);
    if (!mm){ console.log('replay fail', c.seed, j); break; }
    L.H.play(env2, mm);
  }
  const mover = c.mover;
  let trail = 0, handover = false, won = false, safeEnd = null;
  while (G2.winner === null && c.i + trail < g.moves.length && trail < 400){
    const mm = A2.movesAt(G2.pos, G2.restrict).find(x => x.to === g.moves[c.i + trail].to);
    if (!mm) break;
    trail++;
    L.H.play(env2, mm);
    if (G2.winner !== null){ won = (G2.winner === mover); break; }
    if (G2.chain === 0 && G2.turn !== mover){
      handover = true;
      const ea2 = C.makeEA(G2);
      C.loadEA(G2, ea2, G2.owner);
      const S2 = new Uint8Array(G2.N), W2 = new Uint8Array(G2.N), G2b = new Uint8Array(G2.N);
      C.buildS(G2, ea2, 1 - mover, S2);
      C.winTable(G2, ea2, 1 - mover, S2, W2, G2b);
      safeEnd = (W2[G2.pos] === 0);
      break;
    }
  }
  rows.push(Object.assign({}, c, { trail, handover, won, safeEnd }));
}
const hist = {};
for (const r of rows) hist[r.trail] = (hist[r.trail] || 0) + 1;
console.log(JSON.stringify({
  n: rows.length,
  moverWins: rows.filter(r => r.moverWon).length,
  handover: rows.filter(r => r.handover).length,
  safeEnd: rows.filter(r => r.safeEnd).length,
  safeEndWin: rows.filter(r => r.safeEnd && r.moverWon).length,
  safeEndNotWin: rows.filter(r => r.safeEnd && !r.moverWon).length,
  unsafeEndWin: rows.filter(r => r.handover && !r.safeEnd && r.moverWon).length,
  hist
}, null, 1));
console.log('rows:'); rows.forEach((r, k) => console.log(k, JSON.stringify({ seed:r.seed, ply:r.ply, chain:r.chain, mover:r.mover, exits:r.exits, safeOpt:r.safeOpt, trail:r.trail, safeEnd:r.safeEnd, moverWon:r.moverWon })));
fs.writeFileSync(__dirname + '/out/narrow_rows.json', JSON.stringify(rows));
process.exit(0);
