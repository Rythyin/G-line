/* 校验安全出清集 Q 的可靠性：
   对随机局面做「正向 DFS 枚举整回合」，判断是否存在安全交还（交还点不在对手 W 内，
   且用『画完这一手之后的真实边集』算 W）。与 exSafe 的反向闭包逐点对比。 */
'use strict';
const L = require('./lib.js');
const env = L.H.load(process.env.GLINE_HTML || 'index.proto.html');
const { A, G } = env;
const rng = L.mulberry32(4242);

/* 正向：p 出发，turn 方，是否存在 胜利 或 安全交还 */
function forward(pos, turn, cap){
  A.buildTables(); A.syncSearch();
  const W = G.N * G.N, owner = new Map(G.owner);
  const EA = new Int8Array(W).fill(-1);
  owner.forEach((c, k) => { EA[k] = c; });
  const tgt = G.T[turn], bad = G.T[1 - turn];
  const along = (a, b) => { const ax = a % G.W, ay = (a / G.W) | 0, bx = b % G.W, by = (b / G.W) | 0; return (ax === 0 && bx === 0) || (ax === G.W - 1 && bx === G.W - 1) || (ay === 0 && by === 0) || (ay === G.H - 1 && by === G.H - 1); };
  const isB = v => { const x = v % G.W, y = (v / G.W) | 0; return x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1; };
  let nodes = 0, cut = false, result = { win:false, safe:false };
  function dfs(p, r){
    nodes++; if (nodes > cap){ cut = true; return; }
    for (const m of G.NB[p]){
      if (EA[m.k] !== -1) continue;
      const to = m.to;
      if (r && along(p, to)) continue;
      if (to === bad) continue;
      if (to === tgt){ result.win = true; return; }
      EA[m.k] = turn;
      let trig = isB(to);
      if (!trig){ for (const x of G.NB[to]){ if (x.k !== m.k && EA[x.k] === turn){ trig = true; break; } } }
      if (trig) dfs(to, isB(to));
      else {
        /* 交还：用真实边集（已含本手）算对手 W */
        const wo = A.computeVRT(ownerOf(EA), 1 - turn, 60);
        if (wo[to] <= 0) result.safe = true;
      }
      EA[m.k] = -1;
      if (result.win || result.safe || cut) return;
    }
  }
  dfs(pos, false);
  return { win:result.win, safe:result.safe, cut, nodes };
}
function ownerOf(EA){ const mp = new Map(); for (let k = 0; k < EA.length; k++) if (EA[k] !== -1) mp.set(k, EA[k]); return mp; }

let n = 0, agree = 0, qSafeForward = 0, disc = 0;
const samples = [];
for (let game = 0; game < 30 && n < 60; game++){
  L.H.newMatch(env, { size:'s' });
  for (let ply = 0; ply < 120 && G.winner === null && n < 60; ply++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    if (G.chain === 0 && G.ply >= 6 && G.ply <= 90 && rng() < 0.45){
      A.buildTables(); A.syncSearch();
      const turn = G.turn;
      const dw = A.exWinForTest(turn);
      const dq = A.exSafeForTest(turn);
      const fw = forward(G.pos, turn, 30000);
      if (!fw.cut){
        n++;
        const q = dq[G.pos] > 0, w = dw[G.pos] > 0;
        const f = fw.win || fw.safe;
        if (f) qSafeForward++;
        if ((q || w) === f) agree++; else { disc++; if (samples.length < 5) samples.push({ ply:G.ply, W:w, Q:q, fw }); }
      }
    }
    L.H.play(env, ms[Math.floor(rng() * ms.length)]);
  }
}
console.log(`校验局面 ${n} 个；反向(Q∪W) 与正向枚举一致 ${agree}，不一致 ${disc}，正向可出清 ${qSafeForward}`);
for (const s of samples) console.log('  不一致样本', JSON.stringify(s));
