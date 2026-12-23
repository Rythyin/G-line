'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(require('fs').readFileSync(__dirname + '/' + FILE, 'utf8'));
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function stateQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return true;
  C.buildS(G, EA, 1 - mover, S2);
  C.winTable(G, EA, 1 - mover, S2, W2, G2);
  for (const e of cl.exits){
    const v = e.v;
    if (W2[v] === 0) return true;
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, S2, W2, G2);
    EA[e.k] = old;
    if (w2[v] === 0) return true;
  }
  return false;
}
let states = 0, killerStates = 0, k_move = {win:0, lose:0}, nk_move = {win:0, lose:0}, chosenK = 0, chosenK_win = 0;
let killerDiffChosen = 0;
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
    const curQ = stateQ(mover, G.pos, anchor, G.restrict);
    if (curQ){
      states++;
      let killers = [];
      for (const c of ms){
        if (c.to === G.T[1 - mover] || c.to === G.T[mover]) continue;
        const old = EA[c.k]; EA[c.k] = mover;
        let trig = C.isB(G, c.to);
        if (!trig){ for (const x of G.NB[c.to]) if (x.k !== c.k && EA[x.k] === mover){ trig = true; break; } }
        if (!trig && !stateQ(1 - mover, c.to, c.to, false)) killers.push(c);
        EA[c.k] = old;
      }
      if (killers.length){
        killerStates++;
        const isK = killers.some(x => x.to === m.to);
        if (isK){ chosenK++; if (g.winner === mover) chosenK_win++; }
        if (g.winner === mover) k_move.win++; else k_move.lose++;
      } else {
        if (g.winner === mover) nk_move.win++; else nk_move.lose++;
      }
    }
    L.H.play(env, m);
  }
}
console.log(JSON.stringify({ states, killerStates, k_move, nk_move, chosenK, chosenK_win }));
process.exit(0);
