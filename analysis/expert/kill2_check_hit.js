'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load('index.sl.html');
const { A, G } = env;
const data = JSON.parse(require('fs').readFileSync(__dirname + '/out/sl_hardkill2_vs_hard_32.json', 'utf8'));
const seed = +(process.argv[2] || 610866);
const g = data.games.find(x => x.seed === seed);
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { Q:true, win:true, exits:cl.exits.length, safe:99 };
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
  return { Q: safe>0, win:false, exits:cl.exits.length, safe };
}
const pt = v => '(' + (v % 7) + ',' + ((v / 7) | 0) + ')';
L.H.newMatch(env, { size: 's' });
A.SL_OPTS.kill2 = false;
const aSide = g.aIsRed ? 0 : 1;
let anchor = G.pos;
for (let i = 0; i < g.moves.length && G.winner === null; i++){
  if (G.chain === 0) anchor = G.pos;
  const mv = g.moves[i];
  const ms = A.movesAt(G.pos, G.restrict);
  const m = ms.find(x => x.to === mv.to); if (!m) { console.log('illegal', i); break; }
  if (G.turn === aSide){
    C.loadEA(G, EA, G.owner);
    const cur = stateQ(G.turn, G.pos, anchor, G.restrict);
    const k = A.slKill2Move(ms, G.pos, G.turn, G.restrict, null);
    if (k){
      console.log(`HIT ply=${G.ply} pos=${pt(G.pos)} curQ=${cur.Q} curSafe=${cur.safe}/${cur.exits} killer=${pt(k.to)} chosen=${pt(m.to)} picked=${k.to===m.to}`);
      // verify chosen quiet & opponent state
      const k2 = ms.find(x=>x.to===k.to);
      const old = EA[k2.k]; EA[k2.k] = G.turn;
      let trig = C.isB(G, k2.to);
      if(!trig){ for(const x of G.NB[k2.to]) if(x.k!==k2.k && EA[x.k]===G.turn){trig=true;break;} }
      const o = trig ? null : stateQ(1-G.turn, k2.to, k2.to, false);
      console.log('   trig?', trig, 'oppQ', o && o.Q, 'oppSafe', o && (o.safe + '/' + o.exits), 'oppWin', o && o.win);
      EA[k2.k] = old;
    }
  }
  L.H.play(env, m);
}
console.log('winner', G.winner, 'aSide', aSide, 'reason', G.reason, 'plies', G.ply);
process.exit(0);
