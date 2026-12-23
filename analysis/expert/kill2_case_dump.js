'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load('index.sl.html');
const { A, G } = env;
const data = JSON.parse(require('fs').readFileSync(__dirname + '/out/sl_hardkill2_vs_hard_32.json', 'utf8'));
const seed = +(process.argv[2] || 610866), P0 = +(process.argv[3] || 15), P1 = +(process.argv[4] || 45);
const g = data.games.find(x => x.seed === seed);
A.SL_OPTS.kill2 = false;
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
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
  return { Q: cl.win || safe>0, win:cl.win, exits:cl.exits.length, safe };
}
const pt = v => '(' + (v % 7) + ',' + ((v / 7) | 0) + ')';
L.H.newMatch(env, { size: 's' });
const aSide = g.aIsRed ? 0 : 1;
let anchor = G.pos;
for (let i = 0; i < g.moves.length && G.winner === null; i++){
  if (G.chain === 0) anchor = G.pos;
  const mv = g.moves[i];
  const ms = A.movesAt(G.pos, G.restrict);
  const m = ms.find(x => x.to === mv.to); if (!m) break;
  if (G.ply >= P0 && G.ply <= P1){
    C.loadEA(G, EA, G.owner);
    const st = stateQ(G.turn, G.pos, anchor, G.restrict);
    const tag = G.turn === aSide ? 'A' : 'B';
    console.log(`[${G.ply}] ${tag} chain=${G.chain} ${pt(G.pos)}->${pt(m.to)}  stateQ=${st.Q?'+':'-'} win=${st.win} safe=${st.safe}/${st.exits}`);
  }
  L.H.play(env, m);
}
console.log('winner', G.winner, 'A=', aSide, G.reason, G.ply);
process.exit(0);
