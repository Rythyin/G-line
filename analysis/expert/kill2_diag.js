'use strict';
const L = require('./lib.js');
const env = L.H.load('index.sl.html');
const { A, G } = env;
for (let s = 500000; s < 500004; s++){
  let lastHits = 0;
  const orig = A.aiThink;
  // monkey-patch via wrapping? aiThinkN calls slKill2Move directly; we detect via slKillHits delta inside aiThink call.
  const r = L.playGame(env, 'hard::kill2=true', 'hard', { size:'s', seed:s, openPlies:4, maxPlies:400,
    hook: function(stage, m){ } });
  console.log('seed', s, 'winner', r.winner, 'plies', r.plies, 'hits', A.slKillHits());
}
process.exit(0);
