/* 打印原型对局的关键片段：每手之后的 |W_red| |W_blue|、是否触发、连锁号 */
'use strict';
const fs = require('fs');
const L = require('./lib.js');
const FILE = process.argv[2] || 'out/proto_expert_vs_hard_s.json';
const SEED = +(process.argv[3] || 30000);
const FROM = +(process.argv[4] || 0);
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
const { A, G } = env;
const g = data.games.find(x => x.seed === SEED);
const Wh = data.size === 's' ? 7 : data.size === 'm' ? 11 : 15;
const xy = v => '(' + (v % Wh) + ',' + ((v / Wh) | 0) + ')';
const cnt = d => { let c = 0; for (let v = 0; v < G.N; v++) if (d[v] > 0) c++; return c; };

L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
const N = g.moves.length;
console.log(`seed ${g.seed} winner ${g.winner} (${g.winner===0?'red':'blue'}) reason ${g.reason} plies ${N}  expert = ${g.aIsRed ? 'red' : 'blue'}`);
for (let i = 0; i < N; i++){
  const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
  if (!legal){ console.log('broken at', i); break; }
  const mover = G.turn;
  const trig = A.pathTriggered(G.pos, legal.to, legal.k, mover, G.owner) || A.isBoundary(legal.to);
  const W0 = A.computeVRT(G.owner, 0, 24), W1 = A.computeVRT(G.owner, 1, 24);
  if (i >= FROM){
    const isExp = (g.aIsRed ? 0 : 1) === mover;
    console.log(
      String(i).padStart(3), isExp ? 'E' : 'H', mover ? '蓝' : '红',
      (xy(G.pos) + '->' + xy(legal.to)).padEnd(16),
      'ch' + String(G.chain).padStart(2), trig ? 'T' : ' ', G.restrict ? 'R' : ' ',
      '|W0|=' + String(cnt(W0)).padStart(3), '|W1|=' + String(cnt(W1)).padStart(3),
      (legal.to === G.T[mover] ? ' GOAL' : legal.to === G.T[1-mover] ? ' SUICIDE' : '')
    );
  }
  L.H.play(env, legal);
}
console.log('final', G.winner, G.reason);
