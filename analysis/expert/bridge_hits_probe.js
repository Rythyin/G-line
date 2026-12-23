'use strict';
/* 桥手在实际对局里触发多少次？（开桥手 vs 困难，若干局） */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
let totalHits = 0, games = 0;
for (let i = 0; i < 12; i++){
  A.bridgeMoveReset();
  const r = L.playGame(env, 'hard:250:bridge=true', 'hard:250', { size:'s', seed: 400000 + i * 7919, openPlies: 4 });
  const h = A.bridgeMoveHits();
  totalHits += h; games++;
  if (h) console.log('game', i, 'winner', r.winner, 'hits', h);
}
console.log('games', games, 'total bridge hits', totalHits);
