'use strict';
/* 宏步（整个回合）的精确结果枚举与分支规模测量
   结果 = (收手点 v, 本回合新画的边集合) —— 精确 minimax 需要区分不同画法。 */
const L = require('./lib.js');

function enumTurn(env, cap){
  const { A, G } = env;
  A.buildTables(); A.syncSearch();
  const W = G.W, H = G.H, N = G.N;
  const EA = new Int8Array(N * N).fill(-1);
  G.owner.forEach((c, k) => { EA[k] = c; });
  const turn = G.turn, tgt = G.T[turn], bad = G.T[1 - turn];
  const along = (a, b) => {
    const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
    return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) || (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
  };
  const isB = v => { const x = v % W, y = (v / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; };
  const painted = [];
  let micro = 0, cut = false, win = false;
  const outs = new Map();  // key = pos + '|' + sorted painted edges (relative signature)
  function dfs(p, r){
    micro++; if (micro > cap){ cut = true; return; }
    const nb = G.NB[p];
    for (const m of nb){
      if (EA[m.k] !== -1) continue;
      const to = m.to;
      if (r && along(p, to)) continue;
      if (to === bad) continue;
      if (to === tgt){ win = true; return; }
      EA[m.k] = turn; painted.push(m.k);
      let trig = false;
      for (const x of G.NB[to]){ if (x.k === m.k) continue; if (EA[x.k] === turn){ trig = true; break; } }
      const b = isB(to);
      if (trig || b) dfs(to, b);
      else {
        const sig = painted.length <= 1 ? '' + painted[0] : painted.slice().sort((a, c) => a - c).join(',');
        const key = to + '|' + sig;
        if (!outs.has(key)) outs.set(key, { to, depth: painted.length, edges: painted.slice() });
      }
      painted.pop(); EA[m.k] = -1;
      if (win || cut) return;
    }
  }
  dfs(G.pos, G.restrict);
  return { micro, cut, win, n: outs.size, outs: [...outs.values()] };
}
module.exports = { enumTurn };

if (require.main === module){
  const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
  const { A, G } = env;
  const data = require('./out/baseline_hard_hard_s.json');
  const rows = [];
  for (const seed of [5000, 20838, 12919, 44595]){
    const g = data.games.find(x => x.seed === seed);
    for (const at of [8, 20, 34, 50, 66, 80, 95]){
      if (at >= g.moves.length - 2) continue;
      L.H.newMatch(env, { size: 's' });
      let ok = true;
      for (let i = 0; i < at; i++){ const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to); if (!lg){ ok = false; break; } L.H.play(env, lg); }
      if (!ok || G.winner !== null) continue;
      const t = process.hrtime.bigint();
      const r = enumTurn(env, 5000);
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      rows.push({ seed, ply: G.ply, chain: G.chain, micro: r.micro, outcomes: r.n, cut: r.cut, win: r.win, ms: +ms.toFixed(2) });
    }
  }
  for (const r of rows) console.log(JSON.stringify(r));
  const ns = rows.map(r => r.outcomes);
  console.log('outcomes: median', ns.sort((a, b) => a - b)[ns.length >> 1], 'max', Math.max(...ns));
}
