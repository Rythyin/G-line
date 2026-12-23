'use strict';
/* ============================================================
   安全落点策略（macro / 回合闭包策略）
   ------------------------------------------------------------
   在每个决策点：
     1. 用单回合闭包枚举「本回合一切可达的安静出口 + 必胜」
          A = S_t(E) ∪ {anchor}，D_t 上空边有向可达
     2. 对每个出口（安静落点 v，末边 k）评估交出回合后的对手状态：
          - oppWin : 对手一回合可胜（送一步杀）           → 极差
          - !oppQ  : 对手无任何安全出口（killer）          → 极好
          - 否则   : 对手安全出口数越少越好（squeeze）
     3. 取分数最高的出口，沿 BFS 树走第一步；若本回合可胜则直接走必胜路径。
   所有评估都用影子边（E∪{k}），并跟踪 anchor（本回合起点）与 restrict。
   ============================================================ */
const C = require('./safeland_core.js');

function isB(G, v){ const x = v % G.W, y = (v / G.W) | 0; return x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1; }
function along(G, a, b){
  const W = G.W, H = G.H;
  const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
  return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) ||
         (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
}

function makeBuf(G){
  const N = G.N;
  return { S:new Uint8Array(N), S2:new Uint8Array(N), W:new Uint8Array(N), G2:new Uint8Array(N),
           EA:new Int8Array(N * N) };
}
function loadEA(G, EA, owner){
  EA.fill(-1);
  owner.forEach((c, k) => { EA[k] = c; });
}

/* 当前状态指标：{win, Q, safe, exits, cl}（对 mover） */
function metrics(G, EA, mover, pos, anchor, restrict, b){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, b.S, null);
  if (cl.win) return { win:true, Q:true, safe:999, exits:cl.exits.length, cl };
  C.buildS(G, EA, 1 - mover, b.S2);
  const wo = C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
  let safe = 0;
  const exits = cl.exits;
  for (let i = 0; i < exits.length; i++){
    const e = exits[i], v = e.v;
    if (wo[v] === 0){ safe++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
    EA[e.k] = old;
    if (w2[v] === 0) safe++;
  }
  return { win:false, Q:safe > 0, safe, exits:exits.length, cl };
}

/* 本回合 BFS：返回 {win, winFirst, exits:[{u,v,k,firstK}], vis, prev} */
function planClosure(G, EA, mover, pos, anchor, restrict){
  const N = G.N, tgt = G.T[mover], bad = G.T[1 - mover];
  const S = C.buildS(G, EA, mover, new Uint8Array(N));
  const A = new Uint8Array(N); A.set(S); if (anchor >= 0) A[anchor] = 1;
  const vis = new Uint8Array(N), prev = new Map();
  vis[pos] = 1;
  const q = [pos];
  let win = false;
  const exits = [];
  const r0 = isB(G, pos) ? !!restrict : false;
  for (let h = 0; h < q.length; h++){
    const u = q[h];
    const r = (u === pos) ? r0 : isB(G, u);
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (r && along(G, u, v)) continue;
      if (v === bad) continue;
      if (v === tgt){ win = true; continue; }
      if (A[v]){
        if (!vis[v]){ vis[v] = 1; prev.set(v, { u, k }); q.push(v); }
      } else {
        exits.push({ u, v, k });
      }
    }
  }
  /* 从 pos 到目标的首步（BFS 逆向再找） */
  let winFirst = null;
  if (win){
    /* 在 vis 内找任一 u 有合法空边进 tgt，再回溯到 pos 的第一步 */
    for (let h = 0; h < q.length && !winFirst; h++){
      const u = q[h];
      const r = (u === pos) ? r0 : isB(G, u);
      const nb = G.NB[u];
      for (let i = 0; i < nb.length; i++){
        const v = nb[i].to, k = nb[i].k;
        if (v !== tgt) continue;
        if (EA[k] !== -1) continue;
        if (r && along(G, u, v)) continue;
        winFirst = firstK(prev, pos, u, k);
        break;
      }
    }
  }
  return { win, winFirst, exits, vis, prev };
}
/* 若 u==pos 直接返回最后一条边 k；否则回溯 prev 链找从 pos 出发第一跳的边 */
function firstK(prev, pos, u, k){
  if (u === pos) return k;
  let cur = u;
  while (true){
    const p = prev.get(cur);
    if (!p) return k;
    if (p.u === pos) return p.k;
    cur = p.u;
  }
}

/* 主策略：返回着法对象 {to,k,...} */
function safePolicy(env, opts){
  const A = env.A, G = env.G;
  opts = opts || {};
  const mover = G.turn, pos = G.pos, restrict = G.restrict;
  const ms = A.movesAt(pos, restrict);
  if (!ms.length) return null;
  const tgt = G.T[mover], bad = G.T[1 - mover];
  for (const m of ms) if (m.to === tgt) return m;

  /* anchor：本回合起点 */
  let anchor = pos;
  if (G.chain > 0){
    let i = G.moves.length - 1;
    while (i >= 0 && G.moves[i].turn === mover && G.moves[i].chain > 0) i--;
    if (i >= 0 && G.moves[i].turn === mover) anchor = G.moves[i].from;
  }
  const b = makeBuf(G), b2 = makeBuf(G);
  loadEA(G, b.EA, G.owner);
  const EA = b.EA;
  const pl = planClosure(G, EA, mover, pos, anchor, restrict);
  const byK = new Map(); for (const m of ms) byK.set(m.k, m);

  if (pl.win && pl.winFirst != null && byK.has(pl.winFirst)) return byK.get(pl.winFirst);

  if (!pl.exits.length){
    /* 无出口且无胜：必败；随便走一手非自杀（偏好仍在连锁里） */
    const cand = ms.filter(m => m.to !== bad);
    return cand[0] || ms[0];
  }
  /* 去重评估（同一 (v,k) 只算一次） */
  let best = null, bestScore = -Infinity;
  const seen = new Set();
  for (const e of pl.exits){
    const key = e.v + ':' + e.k;
    if (seen.has(key)) continue; seen.add(key);
    const old = EA[e.k]; EA[e.k] = mover;
    const om = metrics(G, EA, 1 - mover, e.v, e.v, false, b2);
    EA[e.k] = old;
    let score;
    if (om.win) score = -1e9;
    else if (!om.Q) score = 1e8 - om.exits;          // killer
    else score = -(om.safe * 1000 + om.exits);       // squeeze: 对手安全出口越少越好
    if (opts.trace) console.log('  exit', e.v, 'k', e.k, 'u', e.u, 'oppWin', om.win, 'oppQ', om.Q, 'oppSafe', om.safe + '/' + om.exits, 'score', score, 'firstK', firstK(pl.prev, pos, e.u, e.k));
    if (score > bestScore){ bestScore = score; best = e; }
  }
  if (!best) return ms[0];
  let first = firstK(pl.prev, pos, best.u, best.k);
  const mv = byK.get(first);
  if (mv) return mv;
  return ms[0];
}

module.exports = safePolicy;
