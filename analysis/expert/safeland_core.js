'use strict';
/* ============================================================
   单回合闭包与「安全落点」核心库（研究用）
   ------------------------------------------------------------
   记号（E = 当前边归属，t 走子）：
     B       = 最外圈点集
     S_t(E)  = B ∪ { 与某条 t 将/已画边相邻的点 }      「触发点集」
     A_t     = S_t(E) ∪ { anchor }                    anchor = 本回合起点
     D_t     = 在 A_t 上的有向图：u→v 当且仅当 uv 为空边，
               且（u 在边界时）uv 不沿同一条边界线
   定理（turn_closure.js 已正反向穷举验证 223 盘面 0 差异）：
     (1) 本回合所有中间落点 ∈ A_t，且落上即触发；落 V\A_t 即安静交还；
     (2) 回合内起点可达集 = p 在 D_t 里的有向可达集；
     (3) 一回合必胜 ⇔ T[t] 可达；
         安静落点集 = 从可达集出发、经合法空边一步走进 V\A_t 的点。
   ============================================================ */

function isB(G, v){ const x = v % G.W, y = (v / G.W) | 0; return x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1; }
function along(G, a, b){
  const ax = a % G.W, ay = (a / G.W) | 0, bx = b % G.W, by = (b / G.W) | 0;
  return (ax === 0 && bx === 0) || (ax === G.W - 1 && bx === G.W - 1) ||
         (ay === 0 && by === 0) || (ay === G.H - 1 && by === G.H - 1);
}

/* 把 owner(Map) 灌进扁平数组；k 的编码 = a*N+b（a<b），N=G.N */
function makeEA(G){ return new Int8Array(G.N * G.N); }
function loadEA(G, EA, owner){
  EA.fill(-1);
  owner.forEach((c, k) => { EA[k] = c; });
}
function edgeEnds(G, k){ return [ (k / G.N) | 0, k % G.N ]; }

/* 棋盘上实际存在的边（去重）缓存：只有这些 k 可能被占用 */
const EDGE_CACHE = {};
function edgeList(G){
  const key = G.W + 'x' + G.H;
  if (EDGE_CACHE[key]) return EDGE_CACHE[key];
  const out = [];
  for (let v = 0; v < G.N; v++){
    const nb = G.NB[v];
    for (let i = 0; i < nb.length; i++) if (nb[i].to > v) out.push(nb[i].k);
  }
  EDGE_CACHE[key] = out;
  return out;
}

/* S_t(E)：边界 + t 边端点 */
function buildS(G, EA, turn, dst){
  const N = G.N, EK = edgeList(G);
  dst.fill(0);
  for (let v = 0; v < N; v++) if (isB(G, v)) dst[v] = 1;
  for (let i = 0; i < EK.length; i++){
    const k = EK[i];
    if (EA[k] !== turn) continue;
    dst[(k / N) | 0] = 1; dst[k % N] = 1;
  }
  return dst;
}

/* 一回合必胜表 W_t(EA)：长度 N 的 0/1 数组
   反向闭包：Good = 能从 S_t 内到达目标点 T[t] 的中继集；W[x] = x 能一步进 Good。 */
function winTable(G, EA, turn, S, W, Good){
  const N = G.N, tgt = G.T[turn], bad = G.T[1 - turn];
  if (!S) S = new Uint8Array(N);
  buildS(G, EA, turn, S);
  if (!Good) Good = new Uint8Array(N);
  Good.fill(0);
  const q = [tgt]; Good[tgt] = 1;
  for (let h = 0; h < q.length; h++){
    const v = q[h], nb = G.NB[v];
    for (let i = 0; i < nb.length; i++){
      const u = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (!S[u]) continue;
      if (u === bad || u === tgt) continue;
      if (isB(G, u) && along(G, u, v)) continue;   // u 落地在边界→下一步不能沿边界
      if (Good[u]) continue;
      Good[u] = 1; q.push(u);
    }
  }
  if (!W) W = new Uint8Array(N);
  W.fill(0);
  for (let x = 0; x < N; x++){
    if (x === tgt || x === bad) continue;
    const nb = G.NB[x];
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (isB(G, x) && along(G, x, v)) continue;
      if (!Good[v]) continue;
      W[x] = 1; break;
    }
  }
  return W;
}

/* 正向闭包：从 (pos, restrict) 出发，在 A = S_t ∪ {anchor} 上可达集与安静出口
   返回 { vis:Uint8Array, win:bool, exits:[{u,v,k}], reachCount } */
function turnClosure(G, EA, turn, pos, anchor, restrict, S, out){
  const N = G.N, tgt = G.T[turn], bad = G.T[1 - turn];
  if (!S) S = new Uint8Array(N);
  buildS(G, EA, turn, S);
  const A = new Uint8Array(N);
  A.set(S); if (anchor >= 0) A[anchor] = 1;
  const vis = (out && out.vis) || new Uint8Array(N);
  vis.fill(0);
  const q = [pos]; vis[pos] = 1;
  const win = { win: false };
  const exits = [];
  for (let h = 0; h < q.length; h++){
    const u = q[h], r = isB(G, u) && (u === pos ? !!restrict : true);
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (r && along(G, u, v)) continue;
      if (v === bad) continue;
      if (v === tgt){ win.win = true; continue; }
      if (A[v]){
        if (!vis[v]){ vis[v] = 1; q.push(v); }
      } else {
        exits.push({ u, v, k });
      }
    }
  }
  const res = out || {};
  res.vis = vis; res.win = win.win; res.exits = exits;
  res.reachCount = q.length;
  return res;
}

/* 落点 v（安静），末边 k（属于 mover）：对手在 E ∪ {k:mover} 下是否一步回合可胜 */
function oppWinsAfter(G, EA, mover, v, k, scratch){
  /* scratch: {EA, S, W, Good} 可复用；不传则新建 */
  const o = 1 - mover;
  const old = EA[k];
  EA[k] = mover;                      // 对对手：这条边只是被堵住，不是他的牙
  const sc = scratch || { S: new Uint8Array(G.N), W: new Uint8Array(G.N), Good: new Uint8Array(G.N) };
  const W = winTable(G, EA, o, sc.S, sc.W, sc.Good);
  const w = W[v];
  EA[k] = old;
  return w;
}

module.exports = { isB, along, makeEA, loadEA, edgeEnds, edgeList, buildS, winTable, turnClosure, oppWinsAfter };
