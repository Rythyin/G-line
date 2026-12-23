'use strict';
/* 实战：哪些步 bridgeComboMove 非空？它们是否已被 quickWinTwo / trapMove 抢先？ */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
let comboSteps = 0, comboAlsoQW = 0, comboAlsoTrap = 0;
for (let i = 0; i < 4; i++){
  L.H.newMatch(env, { size:'s' });
  G.diff = 'hard'; G.budgetOverride = 250;
  for (let pl = 0; pl < 200 && G.winner === null; pl++){
    const root = G.turn, ms = A.movesAt(G.pos, G.restrict);
    const b = A.bridgeComboMove(G.owner, root, 24);
    if (b){
      comboSteps++;
      const ms2 = A.movesAt(G.pos, G.restrict);
      const q = A.quickWinTwo(ms2, G.pos, root);
      const t = A.vrtFindTrapMove(G.owner, root, 24);
      if (q) comboAlsoQW++;
      if (t) comboAlsoTrap++;
    }
    const m = A.aiThink();
    if (!m) break;
    L.H.play(env, m);
  }
}
console.log('combo steps', comboSteps, 'also quickWinTwo', comboAlsoQW, 'also trapMove', comboAlsoTrap);
