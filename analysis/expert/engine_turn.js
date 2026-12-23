/* ============================================================
   专家档 · 回合精确求解器（ExactTurn）
   ------------------------------------------------------------
   模型：把「一个回合」当作一步棋（宏观回合博弈）。
     · 同一回合内没有对手决策：一方沿连锁可以连走任意多步，
       直到「安静交还」「到达中点（胜）」「无路可走（负）」「踩自家中点（负）」。
     · 回合内状态 = (棋子位置 p, 已占边集)。每走一步必消耗一条空边，
       所以回合内状态图无环 —— 可以一次 DFS 精确枚举全部结果，不截断链长。

   求解一回合：
     outcomes(p) = { 胜 } ∪ { 安静交还 (v, 本回合画的边集) }
     对每个收手点 v：
       若 v ∈ W_opp(画完后的边集)  → 对手下一回合必胜 → 值 = −MATE（送表）
       否则静态值 = 对手接手后的局面评价值（取负 = 我方视角）
                    = (d(到己方目标) − d(到对方目标)) × 46 + 出口/节拍项

   主搜索 = 回合级 negamax（深度 D 个回合），每个节点展开整回合的全部收手结果；
   叶子用上面的静态值。回合分支中位 ~10，无需任何截断参数（EXT_LEN 不再存在）。
   ============================================================ */
var TO_OPTS = {
  maxTurns: 6,      // 回合级搜索深度（每层 = 一整个回合）
  budget: 800,      // ms
  oppCheck: true,   // 收手点若在对手 W 内 → 直接 −MATE
  leafEval: 'native', // 'native' = toStatic | 'hard' = 困难档 evalFor（把边表灌回 EA 后调用）
  microCap: 4000    // 单回合枚举的节点上限（超出则取已枚举结果，实测很少触发）
};

var TO_N = 0, TO_EA = null;
var TO_NODES = 0, TO_ABORT = false, TO_DEADLINE = 0;
var TO_LAST = { turns:0, nodes:0, ms:0, score:0, outcomes:0, capHit:0 };

function toTables(){
  var N = G.N, SE = N * N;
  if (TO_N === N && TO_EA) return;
  TO_N = N; TO_EA = new Int8Array(SE);
  if (typeof buildTables === 'function') buildTables();
}
function toAlong(a, b){
  var ax = ISAX[a], ay = ISAY[a], bx = ISAX[b], by = ISAY[b];
  return (ax === 0 && bx === 0) || (ax === G.W-1 && bx === G.W-1) ||
         (ay === 0 && by === 0) || (ay === G.H-1 && by === G.H-1);
}
function toSync(){
  toTables();
  TO_EA.fill(-1);
  G.owner.forEach(function(c, k){ TO_EA[k] = c; });
}
function toTouches(to, turn, exk){
  var a = ADJ[to], n = a.length;
  for (var i = 0; i < n; i += 2){ if (a[i+1] !== exk && TO_EA[a[i+1]] === turn) return true; }
  return false;
}

/* ---------- 精确枚举一回合的全部安静交还结果 ---------- */
var toEnds = [], toSeen = null, toCapHit = 0;
function toTurn(p0, turn, restrict, cap){
  toEnds.length = 0;
  if (!toSeen) toSeen = new Set(); else toSeen.clear();
  var tgt = G.T[turn], bad = G.T[1-turn];
  var edges = [], win = false, cut = false, micro = 0;
  /* 回合内状态去重：同一 (位置, 已画边集) 只展开一次。
     边集用排序后的键串表示；同一集合不同顺序到达的节点结果完全相同。 */
  var states = new Set();
  function sigOf(){
    if (edges.length === 0) return '';
    if (edges.length === 1) return '' + edges[0];
    return edges.slice().sort(function(x, y){ return x - y; }).join(',');
  }
  function dfs(p, r){
    micro++;
    if (micro > cap){ cut = true; return; }
    if (edges.length){
      var sk = p + '|' + r + '|' + sigOf();
      if (states.has(sk)) return;
      states.add(sk);
    }
    var a = ADJ[p], n = a.length;
    for (var i = 0; i < n; i += 2){
      var to = a[i], k = a[i+1];
      if (TO_EA[k] !== -1) continue;
      if (r && toAlong(p, to)) continue;
      if (to === bad) continue;
      if (to === tgt){ win = true; return; }
      TO_EA[k] = turn; edges.push(k);
      var trig = ISB[to] === 1 || toTouches(to, turn, k);
      if (trig){
        dfs(to, ISB[to] === 1);
      } else {
        var sig;
        if (edges.length === 1) sig = '' + edges[0];
        else sig = edges.slice().sort(function(x, y){ return x - y; }).join(',');
        var key = to + '|' + sig;
        if (!toSeen.has(key)){
          toSeen.add(key);
          toEnds.push({ to:to, edges:edges.slice(), n:edges.length, sig:sig });
        }
      }
      edges.pop(); TO_EA[k] = -1;
      if (win || cut) return;
    }
  }
  dfs(p0, restrict);
  return { win:win, cut:cut, micro:micro };
}


/* ---------- W_t(E)：本回合可达目标集（与 v10 同源） ---------- */
var TO_W = null, TO_WN = 0;
function exWin(turn){
  if (!TO_W || TO_WN !== G.N){ TO_WN = G.N; TO_W = [new Uint8Array(G.N), new Uint8Array(G.N)]; }
  var d = TO_W[turn];
  d.fill(0);
  var N = G.N, tgt = G.T[turn], bad = G.T[1-turn];
  var a = ADJ[tgt], i, q, to, k;
  for (i = 0; i < a.length; i += 2){
    to = a[i]; k = a[i+1];
    if (to === bad || ISB[to] || TO_EA[k] !== -1) continue;
    d[to] = 1;
  }
  var cur = [], nxt = [], depth = 1;
  for (q = 0; q < N; q++) if (d[q] === 1) cur.push(q);
  while (cur.length && depth < 250){
    nxt.length = 0;
    for (var ci = 0; ci < cur.length; ci++){
      q = cur[ci];
      var qT = ISB[q] === 1, aq = ADJ[q];
      if (!qT){ for (i = 0; i < aq.length; i += 2){ if (TO_EA[aq[i+1]] === turn){ qT = true; break; } } }
      if (!qT) continue;
      for (i = 0; i < aq.length; i += 2){
        var pp = aq[i], kk = aq[i+1];
        if (d[pp] !== 0 || TO_EA[kk] !== -1 || pp === bad || pp === tgt) continue;
        if (ISB[pp] && toAlong(pp, q)) continue;
        d[pp] = depth + 1; nxt.push(pp);
      }
    }
    cur = nxt.slice(); depth++;
  }
  return d;
}

/* 把 TO_EA 灌回困难档的 EA，供 evalFor 使用 */
function toUseHardEA(){
  if (!EA) return;
  EA.fill(-1);
  for (var k = 0; k < TO_EA.length; k++) if (TO_EA[k] !== -1) EA[k] = TO_EA[k];
}
/* 困难档 evalFor 的薄封装：返回「我方 turn」视角 */
function toStaticHard(v, opp, turn){
  toUseHardEA();
  return -evalFor(v, opp, false, 0);
}

/* ---------- 静态值：v 上、轮到 opp，从「我方 turn」视角看 ----------
   结构与困难档 evalFull 同源（自由边 BFS 距离差 ×46、出口数惩罚、清点/续走节拍），
   但基于本引擎自己的边表 TO_EA；另加 opp 本回合可赢（W_opp）→ −MATE。 */
function toStatic(v, opp, turn){
  var a = ADJ[v], n = a.length, i, to, k;
  var bad = G.T[1-turn];            // 对手（opp）自家中点：踩进去 = 对手输
  var mob = 0, clean = 0, chain = 0;
  for (i = 0; i < n; i += 2){
    to = a[i]; k = a[i+1];
    if (TO_EA[k] !== -1) continue;
    if (to === bad) continue;       // 站在 opp 的视角，对手不能踩自己中点
    mob++;
    if (ISB[to] === 1 || toTouches(to, opp, k)) chain++; else clean++;
  }
  /* opp 视角：无路可走 = opp 负 = 对我方（turn）有利 */
  if (!mob) return MATE - 1;

  /* W 表：opp 接手后一回合内必胜 → 我方 −MATE */
  if (TO_OPTS.oppCheck){
    var wo = exWin(opp);
    if (wo[v] > 0) return -MATE + 1;
  }

  var d = DIST, q = QUEUE, h = 0, t = 0;
  d.fill(-1);
  d[v] = 0; q[t++] = v;
  var N = G.N, tgtO = G.T[opp], tgtM = G.T[turn];
  while (h < t){
    var u = q[h++], du = d[u] + 1, au = ADJ[u], nn = au.length;
    for (i = 0; i < nn; i += 2){
      var w = au[i];
      if (d[w] !== -1 || TO_EA[au[i+1]] !== -1) continue;
      d[w] = du; q[t++] = w;
    }
  }
  var dO = d[tgtO], dM = d[tgtM];
  if (dO === 1) return -MATE + 1;       // opp 下一步就进他的中点
  if (dO < 0 && dM < 0) return 0;

  /* 站在 opp 视角算分（与 evalFull 一致），再取负给我方 */
  var s;
  if (dO >= 0 && dM >= 0) s = (dM - dO) * 46;     // evalFull: (dOp - dMe)*46，这里 dMe=dO（opp 的），dOp=dM
  else if (dM < 0) s = 2600;                         // opp 到不了我的中点 → opp 占优（evalFull: dOp<0 → +2600）
  else s = -2600;
  if (dM === 1) s -= 820;                            // 我已在 opp 一步内 → opp 视角减分（evalFull 的 dOp===1）
  if (mob <= 1) s -= 260;
  else if (mob === 2) s -= 70;
  s += clean * 26 - chain * 10;
  return (-s) | 0;
}

/* ---------- 回合级 negamax ---------- */
function toNega(p, turn, restrict, depth, alpha, beta){
  TO_NODES++;
  if ((TO_NODES & 7) === 0 && performance.now() > TO_DEADLINE){ TO_ABORT = true; return 0; }
  if (TO_ABORT) return 0;
  var res = toTurn(p, turn, restrict, TO_OPTS.microCap);
  if (res.cut) TO_LAST.capHit++;
  if (res.win) return MATE - 1;
  if (!toEnds.length) return -MATE + 1;
  /* 关键：toEnds 是共享数组，递归会把它清空重填 —— 每层先拷一份自己的结果表 */
  var outs = toEnds.slice();

  /* 叶：直接静态 */
  if (depth <= 1){
    var bestLeaf = -Infinity;
    for (var i = 0; i < outs.length; i++){
      var o = outs[i];
      for (var j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = turn;
      var v = (TO_OPTS.leafEval === 'hard') ? toStaticHard(o.to, 1 - turn, turn) : toStatic(o.to, 1 - turn, turn);
      for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = -1;
      if (v > bestLeaf) bestLeaf = v;
    }
    return bestLeaf | 0;
  }
  var best = -Infinity;
  for (i = 0; i < outs.length; i++){
    o = outs[i];
    for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = turn;
    var val = -toNega(o.to, 1 - turn, false, depth - 1, -beta, -alpha);
    for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = -1;
    if (TO_ABORT) return (best === -Infinity) ? 0 : best;
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/* ---------- 主入口 ---------- */
function turnThink(){
  if (G.cover || G.life){
    var sd = G.diff; G.diff = 'hard'; var rr = aiThinkN(); G.diff = sd; return rr;
  }
  buildTables();
  var root = G.turn;
  var ms = movesAt(G.pos, G.restrict);
  if (!ms.length) return null;
  var i;
  for (i = 0; i < ms.length; i++) if (ms[i].to === G.T[root]) return ms[i];

  /* 一步进中点 / 两步杀 / 陷阱手：与困难档一致（快速通道） */
  if (quickWinTwo(ms, G.pos, root)){
    for (i = 0; i < ms.length; i++){
      var m = ms[i];
      var pv = G.owner.get(m.k);
      G.owner.set(m.k, root);
      var p0 = pathTriggered(G.pos, m.to, m.k, root, G.owner);
      var b0 = isBoundary(m.to);
      var hit = false;
      if (p0 || b0){
        var n0 = movesAt(m.to, b0, G.owner, m.k);
        for (var q = 0; q < n0.length; q++) if (n0[q].to === G.T[root]){ hit = true; break; }
      }
      if (pv === undefined) G.owner.delete(m.k); else G.owner.set(m.k, pv);
      if (hit) return m;
    }
  }
  var tm = vrtFindTrapMove(G.owner, root, VRT_K);
  if (tm) return tm;

  toSync();
  TO_ABORT = false; TO_NODES = 0;
  TO_LAST = { turns:0, nodes:0, ms:0, score:0, outcomes:0, capHit:0 };
  var t0 = performance.now();
  var budget = (G.budgetOverride > 0) ? G.budgetOverride : TO_OPTS.budget;
  TO_DEADLINE = t0 + budget;

  /* 本回合全部结果（根层，直接枚举一次） */
  var res = toTurn(G.pos, root, G.restrict, TO_OPTS.microCap);
  TO_LAST.outcomes = toEnds.length;
  if (res.win){
    var wm = (function(){
      var a = ADJ[G.pos], n = a.length;
      for (var ii = 0; ii < n; ii += 2){
        var to = a[ii], k = a[ii+1];
        if (TO_EA[k] !== -1) continue;
        if (G.restrict && alongB(G.pos, to)) continue;
        if (to === G.T[1-root]) continue;
        if (to === G.T[root]) return { to:to, k:k };
        if (exWin(root)[to] !== 0 && toTouches(to, root, -1)) return { to:to, k:k };
      }
      return ms[0];
    })();
    TO_LAST.ms = Math.round(performance.now() - t0);
    return wm;
  }
  if (!toEnds.length) return ms[0];

  /* 逐结果打分（深度 1 用静态；深度>1 时递归） */
  var cand = toEnds.map(function(o){ return { o:o, s:0 }; });
  /* 第一层先用静态排序，再迭代加深 */
  for (i = 0; i < cand.length; i++){
    var o = cand[i].o, j;
    for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = root;
    var sv = (TO_OPTS.leafEval === 'hard') ? toStaticHard(o.to, 1 - root, root) : toStatic(o.to, 1 - root, root);
    for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = -1;
    cand[i].s = sv;
  }
  cand.sort(function(x, y){ return y.s - x.s; });

  var best = cand[0], bestScore = cand[0].s, doneD = 1;
  for (var D = 2; D <= TO_OPTS.maxTurns; D++){
    var alpha = -Infinity, cur = null, curScore = -Infinity;
    for (i = 0; i < cand.length; i++){
      o = cand[i].o;
      for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = root;
      var v = -toNega(o.to, 1 - root, false, D - 1, -Infinity, -alpha);
      for (j = 0; j < o.edges.length; j++) TO_EA[o.edges[j]] = -1;
      if (TO_ABORT) break;
      if (v > curScore){ curScore = v; cur = cand[i]; }
      if (v > alpha) alpha = v;
    }
    if (cur && !TO_ABORT){ best = cur; bestScore = curScore; doneD = D; }
    if (bestScore >= MATE_IN) break;
    if (performance.now() > TO_DEADLINE) break;
  }
  TO_LAST.turns = doneD; TO_LAST.nodes = TO_NODES; TO_LAST.score = bestScore;
  TO_LAST.ms = Math.round(performance.now() - t0);

  /* 返回首着：best.o.edges[0] 的两端里，除 G.pos 之外的那个 */
  var fe = best.o.edges[0];
  var ea = Math.floor(fe / G.N), eb = fe % G.N;
  var toFirst = (ea === G.pos) ? eb : ea;
  return { to:toFirst, k:fe };
}
