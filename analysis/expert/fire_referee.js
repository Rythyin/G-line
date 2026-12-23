'use strict';
/* 对 kill2 原型里真正开火的局面，用固定深度裁判比较：killer 候选 vs 其他候选 */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const D = +(process.argv[2] || 4);
const data = JSON.parse(require('fs').readFileSync('out/sl_hardkill2_vs_hard_32.json', 'utf8'));
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return true;
  C.buildS(G, EA, 1 - mover, S2); C.winTable(G, EA, 1 - mover, S2, W2, G2);
  for (const e of cl.exits){ const v = e.v; if (W2[v] === 0) return true;
    const old = EA[e.k]; EA[e.k] = mover; const w2 = C.winTable(G, EA, 1 - mover, S2, W2, G2); EA[e.k] = old; if (w2[v] === 0) return true; }
  return false;
}
function refVal(m0, cand){
  const snap = A.snapshot();
  L.H.play(env, cand);
  let v;
  if (G.winner !== null) v = (G.winner === m0) ? 900000 : -900000;
  else {
    const r = A.aiProbeDepth(D);
    v = (G.turn === m0) ? r.score : -r.score;
  }
  A.restore(snap);
  return v;
}
/* 找出 fire 状态 */
const fireStates = [];
for (const g of data.games){
  if (!g.ok) continue;
  const aSide = g.aIsRed ? 0 : 1;
  L.H.newMatch(env, { size: 's' });
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length && G.winner === null; i++){
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, mv = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === mv.to); if (!m) break;
    if (mover === aSide){
      C.loadEA(G, EA, G.owner);
      let k0 = null;
      for (const c of ms){
        if (c.to === G.T[1 - mover] || c.to === G.T[mover]) continue;
        const old = EA[c.k]; EA[c.k] = mover;
        let trig = C.isB(G, c.to);
        if (!trig){ for (const x of G.NB[c.to]) if (x.k !== c.k && EA[x.k] === mover){ trig = true; break; } }
        if (!trig && !stateQ(1 - mover, c.to, c.to, false)){ if (!k0) k0 = c; }
        EA[c.k] = old;
      }
      if (k0 && m.to === k0.to){
        fireStates.push({ seed: g.seed, aWin: g.aWin, aSide, idx: i, ply: G.ply, moves: g.moves.slice(0, i).map(x => x.to) });
        break; // 每局只取第一次开火
      }
    }
    L.H.play(env, m);
  }
}
console.log('fireStates', fireStates.length);
let better = 0, worse = 0, same = 0, killerTop = 0, killerBestTie = 0, rows = [];
for (const fs of fireStates){
  L.H.newMatch(env, { size: 's' });
  for (const to of fs.moves){ const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === to); L.H.play(env, lg); }
  if (G.chain === 0) {} // state
  const mover = G.turn;
  const ms = A.movesAt(G.pos, G.restrict);
  /* 重算 killer（第一个） */
  C.loadEA(G, EA, G.owner);
  let k0 = null;
  const isKiller = {};
  for (const c of ms){
    if (c.to === G.T[1 - mover] || c.to === G.T[mover]) continue;
    const old = EA[c.k]; EA[c.k] = mover;
    let trig = C.isB(G, c.to);
    if (!trig){ for (const x of G.NB[c.to]) if (x.k !== c.k && EA[x.k] === mover){ trig = true; break; } }
    if (!trig && !stateQ(1 - mover, c.to, c.to, false)){ isKiller[c.to] = 1; if (!k0) k0 = c; }
    EA[c.k] = old;
  }
  const vals = [];
  for (const c of ms){
    if (c.to === G.T[1 - mover]) continue;
    vals.push({ c, v: refVal(mover, c) });
  }
  vals.sort((a, b) => b.v - a.v);
  const kv = vals.find(x => x.c.to === k0.to);
  const best = vals[0].v;
  const rank = vals.findIndex(x => x.c.to === k0.to) + 1;
  if (kv.v === best && vals.filter(x => x.v === best).length > 1) same++;
  if (kv.v >= best - 30) killerTop++;
  if (kv.v < best - 100) worse++;
  rows.push({ seed: fs.seed, aWin: fs.aWin, ply: fs.ply, rank, rankN: vals.length, kv: Math.round(kv.v), best: Math.round(best), diff: Math.round(best - kv.v), kNum: Object.keys(isKiller).length });
  console.log(JSON.stringify(rows[rows.length - 1]));
}
console.log(JSON.stringify({ better, worse, same, killerTop, n: fireStates.length }));
process.exit(0);
