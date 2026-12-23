'use strict';
/* 实战漏斗：每一步检查 quickWinTwo / trapMove / bridgeComboMove 的结果，
   看桥手在什么条件下才轮到。 */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const st = { moves:0, qw:0, trap:0, combo:0, comboButQW:0, comboButTrap:0, exclusiveCombo:0 };
for (let i = 0; i < 4; i++){
  L.H.newMatch(env, { size:'s' });
  G.diff = 'hard'; G.budgetOverride = 250;
  for (let pl = 0; pl < 200 && G.winner === null; pl++){
    const root = G.turn, ms = A.movesAt(G.pos, G.restrict);
    st.moves++;
    const q = A.quickWinTwo(ms, G.pos, root);
    const t = A.vrtFindTrapMove(G.owner, root, 24);
    A.bridgeMoveReset(); A.setBridgeMove(true);
    const m = A.aiThink();
    const hits = A.bridgeMoveHits();
    A.setBridgeMove(false);
    if (q) st.qw++;
    if (t) st.trap++;
    if (hits) st.combo++;
    if (!m) break;
    L.H.play(env, m);
  }
}
console.log(JSON.stringify(st));
