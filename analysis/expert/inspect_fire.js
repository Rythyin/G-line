'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const seedWanted = +(process.argv[2] || 523757);
const data = JSON.parse(require('fs').readFileSync('out/sl_hardkill2_vs_hard_32.json', 'utf8'));
const g = data.games.find(x => x.seed === seedWanted);
const aSide = g.aIsRed ? 0 : 1;
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function sv(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { win: true, Q: true, safe: 99, exits: 0 };
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safe = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safe++; continue; }
    const old = EA[e.k]; EA[e.k] = mover; const w2 = C.winTable(G, EA, 1 - mover, S2, W2, G2); EA[e.k] = old;
    if (w2[v] === 0) safe++;
  }
  return { win: false, Q: safe > 0, safe, exits: cl.exits.length };
}
const pt = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
L.H.newMatch(env, { size: 's' });
let anchor = G.pos;
const FROM = +(process.argv[3] || 34), TO = +(process.argv[4] || 78);
for (let i = 0; i < g.moves.length && G.winner === null; i++){
  if (G.chain === 0) anchor = G.pos;
  const mover = G.turn, mv = g.moves[i];
  const ms = A.movesAt(G.pos, G.restrict);
  const m = ms.find(x => x.to === mv.to); if (!m) break;
  if (G.ply >= FROM && G.ply <= TO){
    C.loadEA(G, EA, G.owner);
    const st = sv(mover, G.pos, anchor, G.restrict);
    console.log(`[${i}] side=${mover}${mover===aSide?'(A)':''} chain=${G.chain} ${pt(G.pos)}->${pt(m.to)} Q=${st.Q?'+':'-'} safe=${st.safe}/${st.exits}`);
  }
  L.H.play(env, m);
}
console.log('winner', G.winner, 'reason', G.reason, 'plies', G.ply);
process.exit(0);
