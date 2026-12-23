/* 找出专家输局中的「决定性错误」：对专家的每一手，回到该决策点用更长预算重算，
   看 (a) 当时是否已被判负（分数 ≤ -MATE_IN），(b) 长考是否改走别的手 */
'use strict';
const fs = require('fs');
const L = require('./lib.js');
const FILE = process.argv[2] || 'out/proto4_expert800_vs_hard800_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
const { A, G } = env;
const Wh = data.size === 's' ? 7 : data.size === 'm' ? 11 : 15;
const xy = v => '(' + (v % Wh) + ',' + ((v / Wh) | 0) + ')';

const seeds = (process.argv[3] || '').split(',').filter(Boolean).map(Number);
const games = data.games.filter(g => g.aWin === false && (seeds.length === 0 || seeds.includes(g.seed)));

for (const g of games){
  console.log(`\n=== seed ${g.seed} (${g.reason}, ${g.plies} plies), expert=${g.aIsRed ? 'red' : 'blue'} ===`);
  const expertSide = g.aIsRed ? 0 : 1;
  L.H.newMatch(env, { size: data.size, cover: data.cover, life: data.life, lastStand: data.lastStand });
  const N = g.moves.length;
  for (let i = 0; i < N; i++){
    const legal = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!legal) break;
    const mover = G.turn;
    if (mover === expertSide && G.chain === 0){
      /* 回合起点：用 2.5 倍预算重算 */
      G.budgetOverride = 1600;
      const alt = A.expertThink();
      const st = A.EX_LAST();
      const flag = (alt && alt.to !== legal.to) ? '  <-- 长考改走 ' + xy(alt.to) : '';
      if (st.score <= -900000 || alt.to !== legal.to){
        console.log(`  ply ${String(i).padStart(3)} pos ${xy(G.pos).padEnd(7)} played ${xy(legal.to).padEnd(7)} score ${String(st.score).padStart(8)} depth ${st.depth}${flag}`);
      }
    }
    L.H.play(env, legal);
  }
}
