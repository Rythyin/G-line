'use strict';
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const base = '37f0132k.OedIBIf9JDXqb-xeqAwGZFobkUFPq-0BqXhq0R8H6qPZ02';
function test(code2){
  const d = A.decodeKifu(code2);
  L.H.newMatch(env, { size: 's' });
  let nBlue = 0, match = 0, firstBad = -1;
  for (let i = 0; i < d.moves.length && G.winner === null; i++){
    const ms = A.movesAt(G.pos, G.restrict);
    const rec = d.moves[i];
    const m = ms.find(x => x.to === rec.to);
    if (!m) break;
    if (G.turn === 1){         // blue = hard AI
      nBlue++;
      G.diff = 'hard'; G.budgetOverride = 800;
      const ai = A.aiThink();
      if (ai && ai.to === rec.to) match++;
      else if (firstBad < 0) firstBad = i;
    }
    L.H.play(env, m);
  }
  return { code2: code2.slice(4, 24), winner: G.winner, reason: G.reason, plies: G.ply, nBlue, match, firstBad };
}
for (const [i, ch] of [[12, 'l'], [14, '2'], [14, '9']]){
  const c = base.slice(0, i) + ch + base.slice(i + 1);
  console.log(JSON.stringify(test(c)));
}
process.exit(0);
