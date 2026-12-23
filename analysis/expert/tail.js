/* 打印一局末尾的着法细节：坐标、是否触发、连锁号、VRT 规模 */
'use strict';
const fs = require('fs');
const L = require('./lib.js');
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const SEED = +(process.argv[3] || 0);
const TAIL = +(process.argv[4] || 20);
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load();
const { A, G } = env;
const g = data.games.find(x => x.seed === SEED) || data.games[0];
const W = g.cfg ? g.cfg.W : (data.size === 's' ? 7 : data.size === 'm' ? 11 : 15);
const xy = v => '(' + (v % W) + ',' + ((v / W) | 0) + ')';
const cntV = d => { let c = 0; for (let v = 0; v < G.N; v++) if (d[v] > 0) c++; return c; };

L.H.newMatch(env, { size:data.size, cover:data.cover, life:data.life, lastStand:data.lastStand });
const N = g.moves.length;
const rows = [];
for (let i = 0; i < N; i++){
  const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
  if (!legal) { console.log('broken at', i); break; }
  const mover = G.turn;
  const trig = A.pathTriggered(G.pos, legal.to, legal.k, mover, G.owner) || A.isBoundary(legal.to);
  const W0 = A.computeVRT(G.owner, 0, 24), W1 = A.computeVRT(G.owner, 1, 24);
  rows.push({ i, mover, from:G.pos, to:legal.to, chain:G.chain, must:G.mustExtend, restr:G.restrict,
              trig, v0:cntV(W0), v1:cntV(W1), goal:legal.to === G.T[mover], sui:legal.to === G.T[1-mover] });
  L.H.play(env, legal);
}
console.log(`seed ${g.seed} winner ${g.winner} reason ${g.reason} plies ${g.plies} W ${W}`);
console.log('idx  side from->to       chain must restr trig  |W0| |W1|  end');
for (const r of rows.slice(-TAIL)){
  console.log(String(r.i).padStart(3), ' ', r.mover ? '蓝' : '红', ' ',
    (xy(r.from) + '->' + xy(r.to)).padEnd(16), String(r.chain).padStart(4), String(r.must).padStart(5),
    String(r.restr).padStart(5), String(r.trig).padStart(5), String(r.v0).padStart(4), String(r.v1).padStart(4),
    r.goal ? ' GOAL' : r.sui ? ' SUICIDE' : '');
}
