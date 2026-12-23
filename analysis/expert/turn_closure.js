'use strict';
/* ============================================================
   单回合闭环 lemma 验证
   ------------------------------------------------------------
   待验证的命题（"落点/连锁闭包定理"）：
     设 E 为当前边归属，t 走子，p 为回合起点。
     记 A_t(E) = 边界 ∪ 与某条 t 旧边相邻的点，A = A_t ∪ {p}。
     在 t 的整个回合（含任意长连锁）中：
       (1) 所有中间落点都在 A 内；
       (2) 一个落点是否触发连锁，只取决于它是否在 A 内（与路径无关）；
       (3) 因而回合可达点集 = 从 p 在 G[A]（空边、且从边界点出发不得沿边界）
           上的有向可达集；不触发结束的落点集 = 从该可达集经一条合法空边
           走到 V\A 的点。
   方法：正向 DFS 穷举所有连锁（含逐条画边、真实规则），与 BFS 预测对照。
   ============================================================ */
const L = require('./lib.js');
const env = L.H.load(process.env.GLINE_HTML || undefined);
const { A, G } = env;

function bitset(N){ return new Uint8Array(N); }

/* 正向 DFS：真实规则模拟，遍历所有连锁分支。节点上限 cap。 */
function brute(pos, turn, cap, r0){
  A.buildTables();
  const N = G.N, W = G.W, H = G.H;
  const EA = new Int8Array(N * N).fill(-1);
  G.owner.forEach((c, k) => { EA[k] = c; });
  const isB = v => { const x = v % W, y = (v / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; };
  const along = (a, b) => {
    const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
    return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) ||
           (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
  };
  const bad = G.T[1 - turn], tgt = G.T[turn];
  const vis = bitset(N), exits = new Set(), exitV = bitset(N);
  const st = { nodes: 0, cut: false, win: false };
  vis[pos] = 1;
  function dfs(u, r){
    if (st.cut) return;
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      if (st.cut) return;
      const m = nb[i], v = m.to, k = m.k;
      if (EA[k] !== -1) continue;
      if (r && along(u, v)) continue;
      if (v === bad) continue;              // 自杀分支：对「可达/可赢/可交还」无贡献
      if (v === tgt){ st.win = true; continue; }
      if (++st.nodes > cap){ st.cut = true; return; }
      EA[k] = turn;
      let trig = isB(v);
      if (!trig){
        const nv = G.NB[v];
        for (let j = 0; j < nv.length; j++){
          if (nv[j].k !== k && EA[nv[j].k] === turn){ trig = true; break; }
        }
      }
      if (trig){
        if (!vis[v]) vis[v] = 1;
        dfs(v, isB(v));
      } else {
        exits.add(v + ':' + k); exitV[v] = 1;
      }
      EA[k] = -1;
      if (st.cut) return;
    }
  }
  dfs(pos, !!r0);
  return { vis, exits, exitV, win: st.win, cut: st.cut, nodes: st.nodes };
}

/* 预测：BFS 可达集（A_t ∪ {p}）与出口集 */
function predict(pos, turn, anchor){
  const N = G.N, W = G.W, H = G.H;
  const isB = v => { const x = v % W, y = (v / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; };
  const along = (a, b) => {
    const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
    return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) ||
           (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
  };
  const has = G.owner;
  const A = bitset(N);
  for (let v = 0; v < N; v++) if (isB(v)) A[v] = 1;
  has.forEach((c, k) => {
    if (c !== turn) return;
    /* 找 k 的两个端点：通过 NB 表扫描太慢，改用位运算拆键 a*N+b */
    const a = (k / N) | 0, b = k % N;
    A[a] = 1; A[b] = 1;
  });
  A[pos] = 1; if (anchor !== undefined) A[anchor] = 1;
  const vis = bitset(N), q = [pos]; vis[pos] = 1;
  for (let h = 0; h < q.length; h++){
    const u = q[h], r = isB(u);
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const m = nb[i], v = m.to, k = m.k;
      if (has.has(k)) continue;
      if (r && along(u, v)) continue;
      if (v === G.T[1 - turn]) continue;
      if (v === G.T[turn]) continue;
      if (!A[v]) continue;
      if (!vis[v]){ vis[v] = 1; q.push(v); }
    }
  }
  /* 出口：从 vis 中任一点经空边走合法一步到 V\A（且非胜负点） */
  const exits = new Set(), exitV = bitset(N);
  for (let h = 0; h < q.length; h++){
    const u = q[h], r = isB(u);
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const m = nb[i], v = m.to, k = m.k;
      if (has.has(k)) continue;
      if (r && along(u, v)) continue;
      if (v === G.T[1 - turn] || v === G.T[turn]) continue;
      if (A[v]) continue;
      exits.add(v + ':' + k); exitV[v] = 1;
    }
  }
  return { vis, exits, exitV, win: false, A };
}

function isB(v){ const x = v % G.W, y = (v / G.W) | 0; return x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1; }

const rng = L.mulberry32(+(process.argv[2] || 20261222));
const CAP = +(process.argv[3] || 200000);
let positions = 0, complete = 0, mismatchVis = 0, mismatchExit = 0, mismatchWin = 0;
const badSamples = [];
const N_GAMES = +(process.argv[4] || 100);
for (let game = 0; game < N_GAMES; game++){
  L.H.newMatch(env, { size: 's' });
  var ANCHOR = G.pos;
  for (let ply = 0; ply < 90 && G.winner === null; ply++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    // 在若干局面做对照（每局最多 4 个）
    if (G.chain === 0) ANCHOR = G.pos;
    if (G.ply >= 4 && (ply % 9 === 0) && Math.random() < 0.5){
      const turn = G.turn, pos = G.pos;
      const anchor = G.chain === 0 ? pos : ANCHOR;
      const b = brute(pos, turn, CAP, G.restrict);
      if (!b.cut){
        positions++; complete++;
        const p = predict(pos, turn, anchor);
        let dv = 0;
        for (let v = 0; v < G.N; v++) if (b.vis[v] !== p.vis[v]) dv++;
        let de = 0;
        if (b.exits.size !== p.exits.size) de = 1;
        else for (const x of b.exits) if (!p.exits.has(x)){ de = 1; break; }
        let dw = (b.win !== (p.vis[G.T[turn]] ? true : p.win)) ? 1 : 0;
        /* 预测的 win：从可达集有合法空边进目标 = 目标本身在 vis 里（BFS 排除了目标，重算）*/
        let pw = false;
        {
          const seen = p.vis;
          for (let v = 0; v < G.N && !pw; v++){
            if (!seen[v]) continue;
            const nb = G.NB[v];
            for (const m of nb){
              if (m.to !== G.T[turn]) continue;
              if (G.owner.has(m.k)) continue;
              if (isB(v) && (() => { const ax = v % G.W, ay = (v / G.W) | 0, bx = m.to % G.W, by = (m.to / G.W) | 0; return (ax === 0 && bx === 0) || (ax === G.W - 1 && bx === G.W - 1) || (ay === 0 && by === 0) || (ay === G.H - 1 && by === G.H - 1); })()) continue;
              pw = true; break;
            }
          }
        }
        dw = (b.win !== pw) ? 1 : 0;
        if (dv){ mismatchVis++; if (badSamples.length < 5) badSamples.push({ kind: 'vis', ply: G.ply, dv }); }
        if (de){ mismatchExit++; if (badSamples.length < 5) badSamples.push({ kind: 'exit', ply: G.ply, b: [...b.exits].slice(0,6), p: [...p.exits].slice(0,6) }); }
        if (dw){ mismatchWin++; if (badSamples.length < 5) badSamples.push({ kind: 'win', ply: G.ply, b: b.win, pw }); }
      }
    }
    // 随机走一步（避免起手阶段取巧）
    const cand = ms.filter(m => m.to !== G.T[1 - G.turn]);
    const pick = (cand.length ? cand : ms)[Math.floor(rng() * (cand.length ? cand.length : ms.length))];
    L.H.play(env, pick);
  }
}
console.log(JSON.stringify({ positions, complete, mismatchVis, mismatchExit, mismatchWin, badSamples }, null, 1));
process.exit(0);
