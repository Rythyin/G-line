/* ============================================================
   专家档 · 回合精确求解器 第二版（ExactTurn v2）
   ------------------------------------------------------------
   相对 v1 的改动：
     1. 单一边表：直接复用页面的 EA（不再是 TO_EA 与 EA 两份），
        叶子静态值直接调用困难档 evalFull —— 保证终局评估语义一致。
        （v1 的 native 叶子把「对手目标格」误当作「自杀格」排除，
          对手一步进中点的局面会被算成 −MATE 方向反了。）
     2. 状态去重与置换表全部改用 Zobrist 增量哈希（v1 用排序字符串拼键，
        节点 ~3µs，深度上不去）。
     3. 回合级置换表（边集 + 位置 + 手番 + restrict），跨回合转置命中。
     4. 迭代加深 + 每层按上一轮分值重排候选，根层 alpha-beta。
     5. 单一「回合」严格精确：任意链长枚举（无 EXT_LEN 截断），
        死路（走死 / 自杀）分支直接剪除（等价于 −∞）。
   ============================================================ */
var TO2_OPTS = {
  maxTurns: 14,       // 回合级迭代加深上限
  budget: 800,        // ms
  microCap: 200000,   // 单回合枚举微观节点上限
  ttBits: 16,         // 置换表大小 2^ttBits
  useW: true,         // 节点入口 W 精确终局（本回合必胜 / 叶子送表）
  leafW: true         // 叶子额外查对手 W：交还即负
};

var T2_N = 0, T2_ZE0 = null, T2_ZE1 = null;
var T2_H = 0;                 // 当前边集哈希（含颜色）
var T2_NODES = 0, T2_ABORT = false, T2_DEADLINE = 0;
var T2_LAST = { turns:0, nodes:0, ms:0, score:0, outcomes:0, capHit:0, ttHit:0 };
/* 剖析计数（速度调优用） */
var T2_PROF = { enumUs:0, evalN:0, exwinN:0, enumN:0, microN:0, sortN:0, leafN:0 };

/* 边哈希表（依赖 zEdge 与棋盘表） */
function t2Init(){
  if (T2_N === G.N && T2_ZE0) return;
  T2_N = G.N;
  var SE = G.N * G.N;
  T2_ZE0 = new Int32Array(SE); T2_ZE1 = new Int32Array(SE);
  T2_TTKEY = new Int32Array(1 << TO2_OPTS.ttBits);
  T2_TTD   = new Int8Array(1 << TO2_OPTS.ttBits);
  T2_TTF   = new Int8Array(1 << TO2_OPTS.ttBits);
  T2_TTS   = new Int32Array(1 << TO2_OPTS.ttBits);
  T2_TTG   = new Uint16Array(1 << TO2_OPTS.ttBits);
  T2_T2 = { SE: 0 };
}
var T2_TTKEY = null, T2_TTD = null, T2_TTF = null, T2_TTS = null, T2_TTG = null, T2_T2 = null;
var T2_GEN = 1;
function t2ClearTT(){
  if (!T2_TTG) return;
  T2_GEN = (T2_GEN + 1) & 0xffff;
  if (T2_GEN === 0){ T2_TTG.fill(0); T2_GEN = 1; }
}
/* 边表初始化：从 G.owner 同步 EA，并算边集哈希 */
function t2Sync(){
  t2Init();
  buildTables();
  var N = G.N, SE = N * N;
  /* 预计算每条边在两个颜色下的 zobrist 值 */
  for (var k = 0; k < SE; k++){ T2_ZE0[k] = zEdge(k, 0); T2_ZE1[k] = zEdge(k, 1); }
  EA.fill(-1);
  T2_H = 0;
  G.owner.forEach(function(c, k){
    EA[k] = c;
    T2_H ^= (c ? T2_ZE1[k] : T2_ZE0[k]);
  });
}
function t2Add(k, c){ EA[k] = c; T2_H ^= (c ? T2_ZE1[k] : T2_ZE0[k]); }
function t2Del(k, c){ EA[k] = -1; T2_H ^= (c ? T2_ZE1[k] : T2_ZE0[k]); }

function t2Touches(to, turn, exk){
  var a = ADJ[to], n = a.length;
  for (var i = 0; i < n; i += 2){ if (a[i+1] !== exk && EA[a[i+1]] === turn) return true; }
  return false;
}

/* ============================================================
   一回合的精确枚举
   ------------------------------------------------------------
   返回 { win, n, outs:[{to, edges:[...]}] }
   · 只记录「安静交还」：落点既不触发续走、也不是中点。
   · 触发则继续 DFS；踩到自家中点 / 走进死路的分支不产生结果（＝该分支必败）。
   · 状态去重：同一 (位置, restrict, 本回合已画边集) 的哈希只展开一次。
   ============================================================ */
var T2_OUTS = [], T2_OUTN = 0;
function t2Turn(p0, turn, restrict, cap){
  if (!T2_ZE0 || T2_N !== G.N) t2Sync();
  T2_OUTN = 0;
  T2_PROF.enumN++;
  var tgt = G.T[turn], bad = G.T[1 - turn];
  var edges = [], win = false, cut = false, micro = 0;
  var states = new Set(), seenOut = new Set();
  var hLoc = 0;
  var ze = (turn === 0) ? T2_ZE0 : (turn === 1) ? T2_ZE1 : null;

  function dfs(p, r){
    micro++;
    if (micro > cap){ cut = true; return; }
    var a = ADJ[p], n = a.length, i;
    for (i = 0; i < n; i += 2){
      var to = a[i], k = a[i+1];
      if (EA[k] !== -1) continue;
      if (r && alongB(p, to)) continue;
      if (to === bad) continue;
      if (to === tgt){ win = true; return; }
      EA[k] = turn; hLoc ^= ze[k]; edges.push(k);
      var trig = (ISB[to] === 1) || t2Touches(to, turn, k);
      if (trig){
        var sk = (hLoc ^ zPos(to) ^ (ISB[to] ? ZRES : 0)) | 0;
        if (!states.has(sk)){
          states.add(sk);
          dfs(to, ISB[to] === 1);
        }
      } else {
        var ok = (hLoc ^ zPos(to)) | 0;
        if (!seenOut.has(ok)){
          seenOut.add(ok);
          T2_OUTS[T2_OUTN++] = { to: to, edges: edges.slice(), n: edges.length };
        }
      }
      edges.pop(); hLoc ^= ze[k]; EA[k] = -1;
      if (win || cut) return;
    }
  }
  dfs(p0, restrict);
  T2_PROF.microN += micro;
  return { win: win, n: T2_OUTN, cut: cut, micro: micro };
}

/* ============================================================
   回合级 negamax（含置换表 + 迭代加深）
   ------------------------------------------------------------
   ply  = 已走过的回合数（根为 0）
   depth= 还要向前看几个回合（含本回合）；depth ≤ 1 时直接对收手结果做静态评估
   ============================================================ */
function t2Nega(p, turn, restrict, depth, alpha, beta, ply){
  T2_NODES++;
  if ((T2_NODES & 31) === 0 && performance.now() > T2_DEADLINE){ T2_ABORT = true; return 0; }
  if (T2_ABORT) return 0;

  /* ① 节点入口：本回合必胜（任意链长，与深度无关） */
  if (TO2_OPTS.useW){
    var dw = exWin(turn);
    if (dw[p] > 0) return MATE - ply;
  }

  var key = (T2_H ^ zPos(p) ^ (turn ? ZTURN : 0) ^ (restrict ? ZRES : 0)) | 0;
  var slot = (key ^ (key >>> 15)) & ((1 << TO2_OPTS.ttBits) - 1);
  var len = 1 << TO2_OPTS.ttBits;
  var hit = -1;
  if (T2_TTG[slot] === T2_GEN && T2_TTKEY[slot] === key) hit = slot;
  else {
    var s2 = (slot + 1) & (len - 1);
    if (T2_TTG[s2] === T2_GEN && T2_TTKEY[s2] === key) hit = s2;
  }
  if (hit >= 0){
    var ed = T2_TTD[hit], es = T2_TTS[hit], ef = T2_TTF[hit];
    if (es >= MATE_IN) es -= ply; else if (es <= -MATE_IN) es += ply;
    if (ed >= depth){
      T2_LAST.ttHit++;
      if (ef === 0) return es;
      if (ef === 1 && es <= alpha) return es;
      if (ef === 2 && es >= beta) return es;
    }
  }

  /* ② 枚举本回合全部安静交还结果 */
  var res = t2Turn(p, turn, restrict, TO2_OPTS.microCap);
  if (res.cut) T2_LAST.capHit++;
  if (res.win) return MATE - ply;
  if (res.n === 0) return -(MATE - ply);         // 无论怎么走都只能走死/自杀

  var outs = T2_OUTS.slice(0, T2_OUTN);
  var opp = 1 - turn, i;

  /* 叶子：静态评估每个收手点
     送表判定用「入口 W_opp 预筛」：本回合我方新画的边只会挡住对手（W_opp 单调收缩），
     所以 o.to ∉ W_opp(入口) ⇒ 加了这些边之后仍然 ∉ W_opp ⇒ 必安全，省一次 exWin。
     只有落在入口 W_opp 内的落点才做影子重算（加边后再看一次）。 */
  if (depth <= 1){
    var bestLeaf = -Infinity, v;
    var woEntry = TO2_OPTS.leafW ? exWin(opp) : null;
    for (i = 0; i < outs.length; i++){
      var o = outs[i], j;
      T2_PROF.leafN++;
      if (woEntry && woEntry[o.to] === 0){
        v = -evalFull(o.to, opp, false, 0);
      } else {
        for (j = 0; j < o.n; j++) t2Add(o.edges[j], turn);
        if (woEntry){
          T2_PROF.exwinN++; var wo2 = exWin(opp);
          v = (wo2[o.to] > 0) ? -(MATE - ply - 1) : -evalFull(o.to, opp, false, 0);
        } else v = -evalFull(o.to, opp, false, 0);
        for (j = o.n - 1; j >= 0; j--) t2Del(o.edges[j], turn);
      }
      if (v > bestLeaf) bestLeaf = v;
    }
    return bestLeaf | 0;
  }

  /* 内部节点：先按静态值排序（快，且对 alpha-beta 剪枝很重要） */
  var vals = new Array(outs.length);
  for (i = 0; i < outs.length; i++){
    var oo = outs[i], jj;
    for (jj = 0; jj < oo.n; jj++) t2Add(oo.edges[jj], turn);
    vals[i] = -evalFull(oo.to, opp, false, 0);
    for (jj = oo.n - 1; jj >= 0; jj--) t2Del(oo.edges[jj], turn);
  }
  var order = [];
  for (i = 0; i < outs.length; i++) order.push(i);
  order.sort(function(x, y){ return vals[y] - vals[x]; });

  var best = -Infinity, orig = alpha, failHigh = false;
  for (var oi = 0; oi < order.length; oi++){
    var idx = order[oi], o = outs[idx], j;
    for (j = 0; j < o.n; j++) t2Add(o.edges[j], turn);
    var val;
    if (oi === 0) val = -t2Nega(o.to, opp, false, depth - 1, -beta, -alpha, ply + 1);
    else {
      val = -t2Nega(o.to, opp, false, depth - 1, -alpha - 1, -alpha, ply + 1);
      if (!T2_ABORT && val > alpha && val < beta)
        val = -t2Nega(o.to, opp, false, depth - 1, -beta, -alpha, ply + 1);
    }
    for (j = o.n - 1; j >= 0; j--) t2Del(o.edges[j], turn);
    if (T2_ABORT) return (best === -Infinity) ? 0 : best;
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta){ failHigh = true; break; }
  }
  var flag = failHigh ? 2 : (best <= orig ? 0 : 1);

  var slotW = (hit >= 0) ? hit : ((T2_TTG[slot] !== T2_GEN) ? slot : ((slot + 1) & (len - 1)));
  var sv = best;
  /* MATE 分数依赖 ply：入表 +ply（存成与 ply 无关），取出时 -ply */
  if (sv >= MATE_IN) sv += ply; else if (sv <= -MATE_IN) sv -= ply;
  T2_TTG[slotW] = T2_GEN; T2_TTKEY[slotW] = key;
  T2_TTD[slotW] = depth; T2_TTS[slotW] = sv; T2_TTF[slotW] = flag;
  return best;
}

/* ============================================================
   主入口
   ============================================================ */
function turn2Think(){
  if (G.cover || G.life){
    var sd = G.diff; G.diff = 'hard'; var rr = aiThinkN(); G.diff = sd;
    return rr;
  }
  buildTables();
  var root = G.turn;
  var ms = movesAt(G.pos, G.restrict);
  if (!ms.length) return null;
  var i, j;
  for (i = 0; i < ms.length; i++) if (ms[i].to === G.T[root]) return ms[i];

  t2Sync();
  t2ClearTT();
  T2_LAST = { turns:0, nodes:0, ms:0, score:0, outcomes:0, capHit:0, ttHit:0 };
  var t0 = performance.now();
  var budget = (G.budgetOverride > 0) ? G.budgetOverride : TO2_OPTS.budget;
  T2_DEADLINE = t0 + budget;
  T2_ABORT = false; T2_NODES = 0;

  /* 根节点：本回合能否直接取胜（任意链长）——精确判据：
     落在中点，或触发续走且加边后的新局面里 to ∈ W_root */
  if (TO2_OPTS.useW && exWin(root)[G.pos] > 0){
    var wm = null;
    for (i = 0; i < ms.length && !wm; i++){
      var to = ms[i].to, k = ms[i].k;
      if (to === G.T[1 - root]) continue;
      if (to === G.T[root]){ wm = ms[i]; break; }
      t2Add(k, root);
      var trig0 = (ISB[to] === 1) || t2Touches(to, root, k);
      if (trig0 && exWin(root)[to] > 0) wm = ms[i];
      t2Del(k, root);
    }
    if (wm){ T2_LAST.ms = Math.max(1, Math.round(performance.now() - t0)); return wm; }
  }

  /* 根层：枚举本回合全部结果（win 情形上面已经返回） */
  var res = t2Turn(G.pos, root, G.restrict, TO2_OPTS.microCap);
  T2_LAST.outcomes = T2_OUTN;
  if (res.win || res.n === 0) return ms[0];

  var outs = T2_OUTS.slice(0, T2_OUTN);
  var opp = 1 - root;
  var n = outs.length;

  /* 每个结果的静态初值（用于排序 + D=1 结果） */
  var stat = new Array(n);
  for (i = 0; i < n; i++){
    var o = outs[i];
    for (j = 0; j < o.n; j++) t2Add(o.edges[j], root);
    stat[i] = -evalFull(o.to, opp, false, 0);
    for (j = o.n - 1; j >= 0; j--) t2Del(o.edges[j], root);
  }
  var order = [];
  for (i = 0; i < n; i++) order.push(i);
  order.sort(function(x, y){ return stat[y] - stat[x]; });

  var bestIdx = order[0], bestScore = stat[bestIdx], doneD = 1;

  for (var D = 2; D <= TO2_OPTS.maxTurns; D++){
    var alpha = -Infinity, cur = -1, curScore = -Infinity;
    for (var oi = 0; oi < n; oi++){
      var idx = order[oi], o = outs[idx];
      for (j = 0; j < o.n; j++) t2Add(o.edges[j], root);
      var v;
      if (oi === 0) v = -t2Nega(o.to, opp, false, D - 1, -Infinity, Infinity, 1);
      else {
        v = -t2Nega(o.to, opp, false, D - 1, -alpha - 1, -alpha, 1);
        if (!T2_ABORT && v > alpha && v < Infinity)
          v = -t2Nega(o.to, opp, false, D - 1, -Infinity, -alpha, 1);
      }
      for (j = o.n - 1; j >= 0; j--) t2Del(o.edges[j], root);
      if (T2_ABORT) break;
      if (v > curScore){ curScore = v; cur = idx; }
      if (v > alpha) alpha = v;
    }
    if (T2_ABORT) break;
    if (cur >= 0){
      bestIdx = cur; bestScore = curScore; doneD = D;
      /* 重排：把本轮最好的放最前 */
      order = [cur].concat(order.filter(function(x){ return x !== cur; }));
    }
    if (bestScore >= MATE_IN) break;
    if (performance.now() > T2_DEADLINE) break;
  }
  T2_LAST.turns = doneD; T2_LAST.nodes = T2_NODES; T2_LAST.score = bestScore;
  T2_LAST.ms = Math.round(performance.now() - t0);

  var bo = outs[bestIdx];
  var fe = bo.edges[0];
  var ea = Math.floor(fe / G.N), eb = fe % G.N;
  var toFirst = (ea === G.pos) ? eb : ea;
  if (ea !== G.pos && eb !== G.pos){
    /* 防御性：边集不该如此（首边一定从根出发） */
    var a1 = ADJ[G.pos], n1 = a1.length;
    for (i = 0; i < n1; i += 2){ if (a1[i+1] === fe) { toFirst = a1[i]; break; } }
  }
  return { to: toFirst, k: fe };
}
