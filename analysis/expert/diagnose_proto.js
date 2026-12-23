/* 诊断原型对局：输方最后一手是否在连锁中、最后决策点局面特征、专家方每手深度 */
'use strict';
const fs = require('fs');
const L = require('./lib.js');
const FILE = process.argv[2] || 'out/proto_expert_vs_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
const { A, G } = env;

const isProto = typeof A.expertThink === 'function';
const rows = [];
for (const g of data.games){
  const loser = 1 - g.winner;
  const aIsExpert = true;   // A 即专家
  L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
  let lastLoser = null, prevTurnStart = null;
  const N = g.moves.length;
  for (let i = 0; i < N; i++){
    const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!legal){ console.log('broken', g.seed, i); break; }
    const mover = G.turn;
    if (mover === loser){
      const trig = A.pathTriggered(G.pos, legal.to, legal.k, mover, G.owner) || A.isBoundary(legal.to);
      lastLoser = { ply:i, chain:G.chain, mustExtend:G.mustExtend, restrict:G.restrict, trig };
    }
    L.H.play(env, legal);
  }
  if (lastLoser) rows.push(Object.assign({ seed:g.seed, reason:g.reason, plies:g.plies, winner:g.winner }, lastLoser));
}
console.log('seed      reason    plies  loserLastChain mustExt trig');
for (const r of rows) console.log(String(r.seed).padEnd(9), r.reason.padEnd(9), String(r.plies).padStart(4), String(r.chain).padStart(10), String(r.mustExtend).padStart(8), String(r.trig).padStart(6));
console.log('输方最后一手在连锁中:', rows.filter(r => r.chain > 0 || r.mustExtend).length, '/', rows.length);
