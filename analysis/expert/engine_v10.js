/* ============================================================
   专家档 · 宏观回合引擎（原型 v10）
   ------------------------------------------------------------
   模型：本游戏真正的决策单元是「一个回合」：一方触发连锁后可以
   连走十几步，中间没有对手决策。单回合内是单人可达性问题：

       W_t(E) = { p : 轮到 t、棋子在 p，t 能沿连锁在本回合内到达 T[t] }

   反向闭包 O(N·deg)，与既有 computeVRT 逐点一致（1072 盘面 0 差异）。
   W 给出两个精确终局判定，与深度无关：
       p ∈ W_turn  ⇒ 本回合方必胜（任意链长）
       p ∈ W_opp   ⇒ 若把回合交到 p，对手下一回合必胜
   把这两条接进困难档同构的搜索（负极大 + 连锁延长 + 置换表 + 安全网）：
     ① 节点入口先查 W_turn：命中即 +MATE（零深度截断杀）
     ② 连锁延长上限 EXTLEN 可调（困难档截在 12，实测有 13–20 步的连锁决定胜负）
     ③ 叶子评估默认沿用困难档 evalFull（自由边 BFS 距离差 ×46 等），可选叠加「安全交还点」项
   其余（orderScore / 安全网 / 两步杀 / 陷阱手）与困难档同源同实现。
   ============================================================ */
var EX_OPTS = {
  oracle: true,       // ① 节点入口 W_turn 精确必胜
  oracleMode: 'auto', // 'all' | 'auto'（连锁节点与近叶节点才查） | 'leaf'（只叶子） | 'off'
  extlen: 12,         // ② 连锁延长上限（困难档 = 12）
  leafSafe: false,    // ③ 叶子叠加「安全交还点」项（需 exWin(opp)）
  leafSafeW: 40,      // 安全交还点单价
  moveOracle: true    // 着法级 oracle：安静着法送表即判 −MATE，不再展开子树
};

var EX_N = 0, EXD0 = null, EXD1 = null, EX_SH = null;
function exShadow(){ if (!EX_SH || EX_SH.length !== EX_N) EX_SH = new Uint8Array(EX_N); return EX_SH; }
var EX_NODES = 0, EX_ABORT = false, EX_DEADLINE = 0;
var EX_LAST = { depth:0, nodes:0, ms:0, score:0, oracleHits:0, leafSafeCalls:0 };

function exTables(){
  if (EX_N === G.N && EXD0) return;
  EX_N = G.N;
  EXD0 = new Uint8Array(EX_N); EXD1 = new Uint8Array(EX_N);
}
function exAlongST(a, b){
  var ax = ISAX[a], ay = ISAY[a], bx = ISAX[b], by = ISAY[b];
  return (ax === 0 && bx === 0) || (ax === G.W-1 && bx === G.W-1) ||
         (ay === 0 && by === 0) || (ay === G.H-1 && by === G.H-1);
}
function exTouches(to, turn, exk){
  var a = ADJ[to], n = a.length;
  for (var i = 0; i < n; i += 2){ if (a[i+1] !== exk && EA[a[i+1]] === turn) return true; }
  return false;
}
/* W_t(E)，d[turn][...] 复用，dst 可指定独立缓冲（影子边重算用） */
function exWin(turn, dst){
  exTables();
  var d = dst || (turn ? EXD1 : EXD0);
  d.fill(0);
  var N = G.N, T = G.T, tgt = T[turn], bad = T[1-turn];
  var a = ADJ[tgt], i, q, to, k;
  for (i = 0; i < a.length; i += 2){
    to = a[i]; k = a[i+1];
    if (to === bad || ISB[to] || EA[k] !== -1) continue;
    d[to] = 1;
  }
  var cur = [], nxt = [], depth = 1;
  for (q = 0; q < N; q++) if (d[q] === 1) cur.push(q);
  while (cur.length && depth < 250){
    nxt.length = 0;
    for (var ci = 0; ci < cur.length; ci++){
      q = cur[ci];
      var qT = ISB[q] === 1, aq = ADJ[q];
      if (!qT){ for (i = 0; i < aq.length; i += 2){ if (EA[aq[i+1]] === turn){ qT = true; break; } } }
      if (!qT) continue;
      for (i = 0; i < aq.length; i += 2){
        var pp = aq[i], kk = aq[i+1];
        if (d[pp] !== 0 || EA[kk] !== -1 || pp === bad || pp === tgt) continue;
        if (ISB[pp] && exAlongST(pp, q)) continue;
        d[pp] = depth + 1; nxt.push(pp);
      }
    }
    cur = nxt.slice(); depth++;
  }
  return d;
}

/* 从 p 出发、W_turn 表里的一条取胜首着（要求 exWin(turn) 刚算过） */
function exWinMove(turn, pos, restrict){
  var d = turn ? EXD1 : EXD0;
  var tgt = G.T[turn], bad = G.T[1-turn];
  var a = ADJ[pos], i;
  for (i = 0; i < a.length; i += 2){
    var to = a[i], k = a[i+1];
    if (EA[k] !== -1) continue;
    if (restrict && alongB(pos, to)) continue;
    if (to === bad) continue;
    if (to === tgt) return { to:to, k:k };
    if (d[to] === 0) continue;
    if (exTouches(to, turn, -1)) return { to:to, k:k };   // 落在己方旧边上 → 触发续走，仍在 W 内
  }
  return null;
}

/* ---------------- 叶子 ---------------- */
function exLeaf(pos, turn, restrict, ply, ext, extlen){
  /* 先做精确终局（W 判定与深度无关） */
  if (EX_OPTS.oracle && EX_OPTS.oracleMode !== 'off'){
    var dw = exWin(turn);
    if (dw[pos] > 0) return MATE - ply;
  }

  /* 基础分：与困难档完全同源的叶子选择 */
  var base = (ext < extlen) ? evalCheap(pos, turn, restrict, ply)
                            : evalFor(pos, turn, restrict, ply);
  if (!EX_OPTS.leafSafe) return base;
  if (base >= MATE_IN || base <= -MATE_IN) return base;

  EX_LAST.leafSafeCalls++;
  var a0 = ADJ[pos], n0 = a0.length, ii, to0, k0;
  var bad0 = G.T[1-turn], tgt0 = G.T[turn];
  var wo = exWin(1 - turn);
  var safe = 0, trig = 0, mob = 0;
  for (ii = 0; ii < n0; ii += 2){
    to0 = a0[ii]; k0 = a0[ii+1];
    if (EA[k0] !== -1) continue;
    if (restrict && alongB(pos, to0)) continue;
    if (to0 === bad0) continue;
    mob++;
    if (to0 === tgt0){ safe++; continue; }
    if (ISB[to0] === 1 || exTouches(to0, turn, k0)){ trig++; continue; }
    if (wo[to0] === 0){ safe++; continue; }
    EA[k0] = turn; var wo2 = exWin(1 - turn, exShadow()); EA[k0] = -1;
    if (wo2[to0] !== 0) continue; else safe++;
  }
  if (!mob) return -MATE + ply;
  if (safe === 0 && trig === 0) return -MATE + ply;
  var w = EX_OPTS.leafSafeW || 40;
  var bonus = (safe > 0) ? (w * Math.min(safe, 4) + 8 * Math.min(trig, 6))
                         : (-420 + 26 * Math.min(trig, 6));
  return (base + bonus) | 0;
}

/* ---------------- 负极大值（与困难档 nega 同构，参数化 extlen + 节点 oracle） ---------------- */
function exNega(pos, turn, restrict, depth, alpha, beta, ply, key, ext, prevK, extlen){
  EX_NODES++;
  if ((EX_NODES & 15) === 0 && performance.now() > EX_DEADLINE){ EX_ABORT = true; return 0; }
  if (EX_ABORT) return 0;

  /* ① 零深度精确终局：轮到的一方在本回合内必胜（任意链长）。
     只在「查了最可能命中」的位置查，避免每个节点一次 O(N·deg) 把深度拖低一层：
       auto = 连锁节点（ext>0）与近叶节点（depth<=1） */
  if (EX_OPTS.oracle){
    var om = EX_OPTS.oracleMode || 'auto';
    if (om === 'all' || (om === 'auto' && (ext > 0 || depth <= 1 || depth <= 0))){
      var dw = exWin(turn);
      if (dw[pos] > 0){ EX_LAST.oracleHits++; return MATE - ply; }
    }
  }

  var ttOk = (depth > 0 || ext > 0);
  var slot = -1, hitTo = -1;
  if (ttOk){
    slot = ttSlot(key);
    if (ttGen[slot] === TT_GEN && ttKey[slot] === key){
      var ed = ttDepth[slot], es = ttScore[slot], ef = ttFlag[slot];
      /* MATE 分数随 ply 变化：入表时存「与 ply 无关」的形式（+ply），取出时还原（-ply） */
      if (es >= MATE_IN) es -= ply;
      else if (es <= -MATE_IN) es += ply;
      if (ed >= depth){
        if (ef === 0) return es;
        if (ef === 1 && es <= alpha) return es;
        if (ef === 2 && es >= beta) return es;
      }
      hitTo = ttMove[slot];
    } else slot = -1;
  }

  var a = ADJ[pos], n = a.length, i, to, k, old;
  var ms = [], bad = G.T[1-turn], winPt = G.T[turn];
  var pk = G.cover ? prevK : -1;
  for (i = 0; i < n; i += 2){
    to = a[i]; k = a[i+1];
    if (EA[k] !== -1 && !G.cover) continue;
    if (G.cover && k === pk) continue;
    if (restrict && alongB(pos, to)) continue;
    if (to === bad) continue;
    if (to === winPt) return MATE - ply;
    ms.push({ to:to, k:k, _s:0 });
  }
  if (!ms.length) return -MATE + ply;

  if (depth <= 0 && ext <= 0){
    return exLeaf(pos, turn, restrict, ply, ext, extlen);
  }

  var kk = (ply < KILL.length) ? KILL[ply] : null;
  orderScore(ms, pos, turn, hitTo, kk ? kk[0] : -1, kk ? kk[1] : -1);

  /*
   * 着法级 oracle：安静着法若把回合交到对手的 W 表内（影子边重算后仍在），
   * 这一手必败（对手下一回合必胜）。直接记为 −MATE，不再展开子树。
   * 对所有候选都成立时整节立刻返回，省掉整棵必败子树。
   */
  var loseMoves = null;
  if (EX_OPTS.moveOracle){
    var wo0 = exWin(1 - turn), anySafe = false;
    for (i = 0; i < ms.length; i++){
      var mt = ms[i].to, mk = ms[i].k;
      if (ISB[mt] === 1 || exTouches(mt, turn, mk) || mt === winPt){ anySafe = true; continue; }
      if (wo0[mt] === 0){ anySafe = true; continue; }
      EA[mk] = turn; var woS = exWin(1 - turn, exShadow()); EA[mk] = -1;
      if (woS[mt] !== 0){ (loseMoves || (loseMoves = {}))[mt] = 1; }
      else anySafe = true;
    }
    if (loseMoves && !anySafe) return -MATE + ply + 1;    // 全部安静着法都送表，且没有续走着法
  }

  var best = -Infinity, bestTo = -1, orig = alpha, flag = 1;
  for (i = 0; i < ms.length; i++){
    to = ms[i].to; k = ms[i].k;
    old = EA[k];
    if (loseMoves && loseMoves[to]){
      var vl = -MATE + ply + 1;
      if (vl > best){ best = vl; bestTo = to; }
      if (best > alpha) alpha = best;
      if (alpha >= beta){ flag = 2; break; }
      continue;
    }
    EA[k] = turn;
    var cont = trigAt(to, k, turn) || ISB[to];
    var nr = cont ? (ISB[to] === 1) : false;
    var ne = cont ? ((ext > 0) ? ext - 1 : 0) : 0;
    var ck = key ^ zEdge(k, turn) ^ zPos(pos) ^ zPos(to);
    if (old !== -1) ck ^= zEdge(k, old);
    if (!cont) ck ^= ZTURN;
    if (nr !== restrict) ck ^= ZRES;
    if (cont && ne > 0 && ne < extlen) ck ^= zExt(ne);
    var v;
    if (cont){
      var nd = (ext > 0) ? depth : depth - 1;
      v = exNega(to, turn, nr, nd, alpha, beta, ply + 1, ck, ne, k, extlen);
    } else if (depth <= 0){
      /* 与困难档 nega 的 else if (depth<=0) 对应：连锁在深度用尽处收尾，子节点用全量评估 */
      v = -exLeaf(to, 1 - turn, nr, ply + 1, extlen, extlen);
    } else {
      v = -exNega(to, 1 - turn, nr, depth - 1, -beta, -alpha, ply + 1, ck, extlen, k, extlen);
    }
    EA[k] = old;
    if (EX_ABORT) return (best === -Infinity) ? 0 : best;
    if (v > best){ best = v; bestTo = to; }
    if (best > alpha) alpha = best;
    if (alpha >= beta){
      if (!cont){
        if (kk){ kk[1] = kk[0]; kk[0] = to; }
        HIST[to] = (HIST[to] || 0) + depth * depth;
      }
      flag = 2;
      break;
    }
    flag = (best <= orig) ? 1 : 0;
  }

  if (ttOk && !EX_ABORT){
    var w = (slot >= 0) ? slot : ttSlot(key);
    var st = best;
    if (st >= MATE_IN) st += ply; else if (st <= -MATE_IN) st -= ply;
    ttKey[w] = key; ttDepth[w] = depth; ttFlag[w] = flag;
    ttScore[w] = st; ttMove[w] = bestTo; ttGen[w] = TT_GEN;
  }
  return best;
}

/* 根节点一层（与困难档 rootPass 同构） */
function exRootPass(ordered, pos, root, restrict, d, lo, hi, key0, prevK, extlen){
  var alpha = lo, beta = hi, bestMove = null, bestScore = -Infinity, old;
  for (var j = 0; j < ordered.length; j++){
    var to = ordered[j].to, k = ordered[j].k;
    old = EA[k];
    EA[k] = root;
    var cont = trigAt(to, k, root) || ISB[to];
    var nr = cont ? (ISB[to] === 1) : false;
    var ck = key0 ^ zEdge(k, root) ^ zPos(pos) ^ zPos(to);
    if (old !== -1) ck ^= zEdge(k, old);
    if (!cont) ck ^= ZTURN;
    if (nr !== restrict) ck ^= ZRES;
    var v;
    if (cont){
      v = exNega(to, root, nr, d - 1, alpha, beta, 1, ck, extlen, k, extlen);
    } else {
      v = -exNega(to, 1 - root, nr, d - 1, -beta, -alpha, 1, ck, extlen, k, extlen);
    }
    EA[k] = old;
    if (EX_ABORT) break;
    if (v > bestScore){ bestScore = v; bestMove = ordered[j]; }
    if (v > alpha) alpha = v;
    if (alpha >= beta && j + 1 < ordered.length) break;
  }
  return { score:bestScore, move:bestMove };
}

/* ---------------- 主入口（与困难档 aiThinkN 同构） ---------------- */
function expertThink(){
  if (G.cover || G.life){
    var sd = G.diff; G.diff = 'hard'; var rr = aiThinkN(); G.diff = sd; return rr;
  }
  var root = G.turn;
  buildTables();
  var ms = movesAt(G.pos, G.restrict);
  if (!ms.length) return null;
  var i, m;
  for (i = 0; i < ms.length; i++) if (ms[i].to === G.T[root]) return ms[i];
  /* 一回合必胜（任意链长）：quickWinTwo 只认「触发一步 + 直接进中点」，更长的连锁杀由 W 表精确给出 */
  if (EX_OPTS.oracle && EX_OPTS.oracleMode !== 'off'){
    syncSearch();
    var dwr = exWin(root);
    if (dwr[G.pos] > 0){
      var wm = exWinMove(root, G.pos, G.restrict);
      if (wm){ EX_LAST = { depth:0, nodes:EX_NODES, ms:0, score:MATE, oracleHits:1, leafSafeCalls:0 }; return wm; }
    }
  }
  if (quickWinTwo(ms, G.pos, root)){
    for (i = 0; i < ms.length; i++){
      m = ms[i];
      if (m.to === G.T[root]) return m;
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
  var pool = [];
  for (i = 0; i < ms.length; i++) if (ms[i].to !== G.T[1-root]) pool.push(ms[i]);
  if (!pool.length) return ms[0];

  if (!HIST || HIST.length !== G.N) HIST = new Int32Array(G.N);
  else HIST.fill(0);
  if (THINK_EXCLUDE){
    var kept = [];
    for (i = 0; i < pool.length; i++) if (!THINK_EXCLUDE.has(pool[i].k)) kept.push(pool[i]);
    pool = kept;
    if (!pool.length) return null;
  }

  var safe = [];
  for (i = 0; i < pool.length; i++)
    if (!selfStuckAfter(G.owner, G.pos, pool[i].to, root, G.prevK)) safe.push(pool[i]);
  if (safe.length) pool = safe;
  var noGift = [];
  for (i = 0; i < pool.length; i++)
    if (!isGift(G.owner, G.pos, pool[i].to, root, G.prevK)) noGift.push(pool[i]);
  if (noGift.length) pool = noGift;
  if (pool.length > 1){
    var oppT = 1 - root, vKept = [];
    for (i = 0; i < pool.length; i++){
      var vm = pool[i];
      if (vm.to === G.T[oppT]){ vKept.push(vm); continue; }
      if (pathTriggered(G.pos, vm.to, vm.k, root, G.owner) || isBoundary(vm.to)){ vKept.push(vm); continue; }
      var vD = vrtOppDistAfter(G.owner, oppT, G.pos, vm.to, vm.k);
      if (vD < VRT_GUARD_MIN) vKept.push(vm);
    }
    if (vKept.length) pool = vKept;
  }

  syncSearch();
  NODES = 0; ABORT = false; ttClear();
  KILL = new Array(256);
  for (i = 0; i < 256; i++) KILL[i] = [0, 0];
  EX_ABORT = false; EX_NODES = 0;
  EX_LAST = { depth:0, nodes:0, ms:0, score:0, oracleHits:0, leafSafeCalls:0 };

  var key0 = rootKey(G.owner, G.pos, root, G.restrict, G.prevK);
  var ordered = orderScore(pool.slice(), G.pos, root, -1, -1, -1);
  var lvl = LEVELS[G.diff] || LEVELS.hard;
  var budget = (G.budgetOverride > 0) ? G.budgetOverride : lvl.budget;
  var t0 = performance.now();
  EX_DEADLINE = t0 + budget;
  var extlen = EX_OPTS.extlen;

  var bestMove = ordered[0], bestScore = 0, doneD = 0;
  for (var d = 1; d <= lvl.depth; d++){
    var got = exRootPass(ordered, G.pos, root, G.restrict, d, -Infinity, Infinity, key0, G.prevK, extlen);
    if (EX_ABORT || !got || !got.move) break;
    bestMove = got.move; bestScore = got.score; doneD = d;
    ordered = [bestMove].concat(ordered.filter(function(x){ return x !== bestMove; }));
    if (bestScore >= MATE_IN) break;
    var spent = performance.now() - t0, left = EX_DEADLINE - performance.now();
    if (left <= 0) break;
    if (d > 1 && spent > left) break;
  }
  EX_LAST.depth = doneD; EX_LAST.nodes = EX_NODES; EX_LAST.score = bestScore;
  EX_LAST.ms = Math.round(performance.now() - t0);
  if (typeof LAST_DEPTH !== 'undefined'){ LAST_DEPTH = doneD; LAST_NODES = EX_NODES; LAST_MS = EX_LAST.ms; }
  return bestMove;
}
