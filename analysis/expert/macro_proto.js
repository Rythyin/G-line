'use strict';
/* 单回合（宏步）收手点枚举：给定局面，枚举当前方在交还回合之前能走到的所有落点。
   节点带 已用边集合（用 EA 扁平表 + 撤销），剪枝：同一 (pos, painted签名) 不重复。*/
const L = require('./lib.js');

function macroEnds(env, cap){
  const { A, G } = env;
  A.buildTables(); A.syncSearch();
  const W = G.W, H = G.H;
  const EA = new Int8Array(G.N * G.N).fill(-1);
  G.owner.forEach((c, k) => { EA[k] = c; });
  const turn = G.turn;
  const tgt = G.T[turn], bad = G.T[1 - turn];
  const along = (a, b) => {
    const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
    return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) || (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
  };
  const isB = v => { const x = v % W, y = (v / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; };
  let nodes = 0, cut = false, win = false;
  const ends = new Map(); // 落点 -> 最短步数
  const seen = new Set();
  function dfs(p, r, depth){
    nodes++; if (nodes > cap){ cut = true; return; }
    const nb = G.NB[p];
    for (const m of nb){
      if (EA[m.k] !== -1) continue;
      const to = m.to;
      if (r && along(p, to)) continue;
      if (to === bad) continue;
      if (to === tgt){ win = true; return; }
      EA[m.k] = turn;
      let trig = false;
      const nb2 = G.NB[to];
      for (const x of nb2){ if (x.k === m.k) continue; if (EA[x.k] === turn){ trig = true; break; } }
      const b = isB(to);
      if (trig || b){
        dfs(to, b, depth + 1);
      } else if (!ends.has(to) || ends.get(to) > depth + 1){
        ends.set(to, depth + 1);
      }
      EA[m.k] = -1;
      if (win || cut) return;
    }
  }
  dfs(G.pos, G.restrict, 0);
  return { nodes, cut, win, nEnds: ends.size, ends };
}
module.exports = { macroEnds };

if (require.main === module){
  const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
  const { A, G } = env;
  const g6 = require('./out/baseline_hard_hard_s.json').games.find(x => x.seed === 5000);
  for (const [seed, at] of [[5000, 4], [5000, 10], [5000, 20], [5000, 30], [5000, 50], [5000, 70]]){
    const g = require('./out/baseline_hard_hard_s.json').games.find(x => x.seed === seed);
    L.H.newMatch(env, { size: 's' });
    for (let i = 0; i < at; i++){ const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to); L.H.play(env, lg); }
    const t = Date.now(); const r = macroEnds(env, 200000); const dt = Date.now() - t;
    console.log('ply', G.ply, 'turn', G.turn, 'edges', G.owner.size, '-> nodes', r.nodes, 'cut', r.cut, 'win', r.win, 'handover', r.nEnds, 'ms', dt);
  }
}
