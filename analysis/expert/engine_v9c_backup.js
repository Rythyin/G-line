/* ============================================================
   专家档 · 精确回合判定 + 安全交还评估 引擎（原型 v4）
   ------------------------------------------------------------
   模型（宏观回合博弈）：
     本游戏真正由双方交替决策的单元是「一个回合」——
     一方沿连锁可以连走十几步，中间没有对手决策。
     单回合内是单人可达性问题：

       W_t(E) = { p : 轮到 t、棋子在 p，t 能在本回合内沿连锁到达 T[t] }

     反向闭包一次 O(N·deg)（实测 0.5μs 左右，与 computeVRT 逐点一致）。

   W 在搜索里的三处用法（全部是精确结论，不是启发式）：
     1) 节点判定：p ∈ W_turn ⇒ 本回合必胜（任意链长，不受深度与 EXT_LEN 限制）
     2) 叶子判定：p ∈ W_opp 且轮到走子方 ⇒ 对手下一回合必胜 ⇒ 必败
     3) 叶子评估：统计「安静交还点」——不触发连锁的落点 v 若不落在
        W_opp(E') 内（E' = 画上本条边后的边集），对手接手后无法在一回合内
        取胜，称为安全交还点。安全交还点越多越安全；一个都没有 = 败势。
     （3 里的「影子边」精确处理了「我这一手是否切断了对手的路」。）

   搜索仍以单步为单位（分支 ≤ 8，快），连锁延长把一整回合展开到必杀或交还；
   评估只在叶子做，且叶子用 W 而不是 BFS 距离。
   ============================================================ */
var EXTLEN = 60;                          // 连锁延长上限（整回合最多 60 步）

var EX_OPTS = {
  hybridLeaf: false,     // 默认 v4 叶子（W 安全交还计数）
  oracleNode: true,     // 每个节点做 W_turn 精确必胜判定
  leafW: true,          // 叶子用 W：精确必败判定 + 安全交还点计数
  trapFilter: true,     // 根节点送表预筛（影子边精确判定）
  lmr: false,           // 晚着缩减（实测在本游戏排序质量下无收益）
  maxD: 24,
  budget: 1000,
  nodeCap: 0            // >0 时以节点数封顶（可复现）；0 = 按时间
};

var EX_N = 0, EXD0 = null, EXD1 = null, EX_SH = null;
function exShadow(){ if (!EX_SH || EX_SH.length !== EX_N) EX_SH = new Uint8Array(EX_N); return EX_SH; }
var EX_NODES = 0, EX_ABORT = false, EX_DEADLINE = 0;
var EX_HIST = null, EX_KILL = null;
var EX_TT_BITS = 17, EX_TT_SIZE = 1 << EX_TT_BITS, EX_TT_MASK = EX_TT_SIZE - 1;
var exTTKey = null, exTTDepth = null, exTTFlag = null, exTTScore = null, exTTMove = null, exTTGen = null;
var EX_GEN = 1;
var EX_LAST = { depth:0, nodes:0, ms:0, score:0, trapCuts:0, oracleHits:0 };

function exTables(){
  if (EX_N === G.N && EXD0) return;
  EX_N = G.N;
  EXD0 = new Uint8Array(EX_N); EXD1 = new Uint8Array(EX_N);
}
function exTTInit(){
  if (exTTKey) return;
  exTTKey = new Int32Array(EX_TT_SIZE); exTTDepth = new Int8Array(EX_TT_SIZE);
  exTTFlag = new Int8Array(EX_TT_SIZE); exTTScore = new Int32Array(EX_TT_SIZE);
  exTTMove = new Int32Array(EX_TT_SIZE); exTTGen = new Uint16Array(EX_TT_SIZE);
}
function exTTClear(){
  exTTInit();
  EX_GEN = (EX_GEN + 1) & 0xffff;
  if (EX_GEN === 0){ exTTGen.fill(0); EX_GEN = 1; }
}
function exTTSlot(key){
  var i = (key ^ (key >>> 15)) & EX_TT_MASK;
  if (exTTGen[i] !== EX_GEN) return i;
  if (exTTKey[i] === key) return i;
  return (i + 1) & EX_TT_MASK;
}
function exAlongST(a, b){
  var ax = ISAX[a], ay = ISAY[a], bx = ISAX[b], by = ISAY[b];
  return (ax === 0 && bx === 0) || (ax === G.W-1 && bx === G.W-1) ||
         (ay === 0 && by === 0) || (ay === G.H-1 && by === G.H-1);
}
/* 落点 to 已是己方旧边端点（排除本步刚画的 exk） */
function exTouches(to, turn, exk){
  var a = ADJ[to], n = a.length;
  for (var i = 0; i < n; i += 2){ if (a[i+1] !== exk && EA[a[i+1]] === turn) return true; }
  return false;
}

/* W_t(E) */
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
    if (exTouches(to, turn, -1)) return { to:to, k:k };
  }
  return null;
}

/* ============================================================
   安全出清集 Q_t(E)
   ------------------------------------------------------------
   Q_t = { p : 轮到 t、棋子在 p（回合尚未结束，必须走），
               存在一种走法序列能把回合「安全地」交还 }。
   递推：
     p ∈ Q  ⟺  ∃ 着法 p→v：
        ① v 安静（非边界、v 无己方旧边）且 v ∉ W_opp(E∪{p→v})    —— 安全交还
        ② 在 v 触发（v 是边界或 v 有己方旧边）且 v ∈ Q           —— 续走后仍可安全出清
   实现：反向闭包。基例 = 有自由边连到「安静且安全」的点 v 的点 p；
   扩展 = 从 q∈Q 反向到 pp，要求「pp→q 落在 q 上会触发」且（q 在边界时 pp→q 不沿边界）。
   p ∉ Q 且 p ∉ W  ⟺ 本回合怎么走都只能送表或走死（必败）。
   ============================================================ */
var EXQ0 = null, EXQ1 = null;
function exSafe(turn){
  exTables();
  if (!EXQ0){ EXQ0 = new Uint8Array(EX_N); EXQ1 = new Uint8Array(EX_N); }
  var d = turn ? EXQ1 : EXQ0;
  d.fill(0);
  var wo = exWin(1 - turn);                 // W_opp(E)；影子边只会让它更小，保守
  var N = G.N, T = G.T, tgt = T[turn], bad = T[1-turn];
  var i, p, q, v, x, kk;
  var cur = [], nxt = [], depth = 1;
  /* 基例：安静且安全的 v，其任一自由邻点 p 入 Q */
  for (v = 0; v < N; v++){
    if (ISB[v] || v === bad || v === tgt || wo[v] !== 0) continue;
    if (exTouches(v, turn, -1)) continue;   // v 已有己方边 → 落到 v 必触发，不安静
    var av = ADJ[v];
    for (i = 0; i < av.length; i += 2){
      p = av[i]; kk = av[i+1];
      if (EA[kk] !== -1 || p === bad || p === tgt) continue;
      if (ISB[p] && exAlongST(p, v)) continue;   // 从边界点 p 出发不能沿边界走
      if (d[p] === 0){ d[p] = 1; cur.push(p); }
    }
  }
  /* 扩展：从 q∈Q 反向到 pp，要求 pp→q 触发（q 是边界或有己方边） */
  while (cur.length && depth < 250){
    nxt.length = 0;
    for (var ci = 0; ci < cur.length; ci++){
      q = cur[ci];
      var qT = ISB[q] === 1, aq = ADJ[q];
      if (!qT){ for (i = 0; i < aq.length; i += 2){ if (EA[aq[i+1]] === turn){ qT = true; break; } } }
      if (!qT) continue;
      for (i = 0; i < aq.length; i += 2){
        var pp = aq[i], kq = aq[i+1];
        if (d[pp] !== 0 || EA[kq] !== -1 || pp === bad || pp === tgt) continue;
        if (ISB[pp] && exAlongST(pp, q)) continue;
        d[pp] = depth + 1; nxt.push(pp);
      }
    }
    cur = nxt.slice(); depth++;
  }
  return d;
}

/* ---------------- 叶子评估 ---------------- */
/* ============================================================
   混合叶子评估（v9）
   ------------------------------------------------------------
   基础项沿用困难档 evalFull 的结构（自由边上的 BFS 距离差 × 46、出口数惩罚、
   续走/清点节拍），在此之上叠加 W 表给出的三项精确信息：
     ① p ∈ W_turn            → 本回合必胜（+MATE）
     ② 全部交还落点都在 W_opp 内 → 对手下一回合必胜（-MATE）
     ③ 安全交还点数 safe、危险数 unsafe、续走数 trig → 线性修正
   ① 把「任意长度连锁杀」从 60 步延长缩短为 O(1) 判定；
   ② 补上 evalFull 完全看不见的「交还即负」；
   ③ 保留 evalFull 的推进方向感（距离项），防止只守不攻。
   ============================================================ */
function exLeafHybrid(pos, turn, restrict, ply){
  var a = ADJ[pos], n = a.length, i, to, k;
  var tgt = G.T[turn], bad = G.T[1-turn];
  var mob = 0, clean = 0, chain = 0;

  var dw = exWin(turn);
  if (dw[pos] > 0) return MATE - ply;

  for (i = 0; i < n; i += 2){
    to = a[i]; k = a[i+1];
    if (EA[k] !== -1) continue;
    if (restrict && alongB(pos, to)) continue;
    if (to === bad) continue;
    mob++;
    if (to === tgt) return MATE - ply;
    if (ISB[to] === 1 || exTouches(to, turn, k)) chain++; else clean++;
  }
  if (!mob) return -MATE + ply;

  distEA(pos);
  var dMe = DIST[tgt], dOp = DIST[bad];
  if (dMe < 0 && dOp < 0) return 0;            // 双方都到不了：和棋分（修复：原先漏了这条，dOp<0 会误判成 +2600）
  var s;
  if (dMe >= 0 && dOp >= 0) s = (dOp - dMe) * 46;
  else if (dOp < 0) s = 2600;
  else s = -2600;
  if (dOp === 1) s -= 820;
  if (mob <= 1) s -= 260;
  else if (mob === 2) s -= 70;
  s += clean * 26 - chain * 10;

  var wo = exWin(1 - turn);
  var safe = 0, unsafe = 0;
  for (i = 0; i < n; i += 2){
    to = a[i]; k = a[i+1];
    if (EA[k] !== -1) continue;
    if (restrict && alongB(pos, to)) continue;
    if (to === bad) continue;
    if (to === tgt){ safe++; continue; }
    if (ISB[to] === 1 || exTouches(to, turn, k)) continue;       // 续走：回合未交还
    if (wo[to] === 0){ safe++; continue; }
    EA[k] = turn; var wo2 = exWin(1 - turn, exShadow()); EA[k] = -1;
    if (wo2[to] !== 0) unsafe++; else safe++;
  }
  if (safe === 0 && chain === 0) return -MATE + ply;
  s += 34 * Math.min(safe, 4) + 8 * Math.min(chain, 6) - 14 * unsafe;
  return s | 0;
}

function exLeaf(pos, turn, restrict, ply){
  if (EX_OPTS.hybridLeaf) return exLeafHybrid(pos, turn, restrict, ply);
  var a = ADJ[pos], n = a.length, i, to, k;
  var tgt = G.T[turn], bad = G.T[1-turn];
  var mob = 0, trigN = 0;

  var dw = exWin(turn);
  if (dw[pos] > 0) return MATE - ply;            // 该方本回合必胜

  if (!EX_OPTS.leafW){
    /* 消融基线：只数出口（旧 evalCheap 同量级） */
    for (i = 0; i < n; i += 2){
      to = a[i]; k = a[i+1];
      if (EA[k] !== -1) continue;
      if (restrict && alongB(pos, to)) continue;
      if (to === bad) continue;
      mob++;
      if (to === tgt) return MATE - ply;
      if (ISB[to] || exTouches(to, turn, k)) trigN++;
    }
    if (!mob) return -MATE + ply;
    return ((mob - trigN) * 26 - trigN * 10) | 0;
  }

  var wo = exWin(1 - turn);
  var dq = null;

  var safe = 0, unsafe = 0;
  for (i = 0; i < n; i += 2){
    to = a[i]; k = a[i+1];
    if (EA[k] !== -1) continue;
    if (restrict && alongB(pos, to)) continue;
    if (to === bad) continue;
    mob++;
    if (to === tgt){ safe++; continue; }
    if (ISB[to] === 1 || exTouches(to, turn, k)){ trigN++; continue; }   // 触发续走：回合未交还
    if (wo[to] === 0){ safe++; continue; }                               // 表外 = 安全
    /* 影子边：临时画上这条边，看对手的表是否仍含 to。
       结果写进独立的 EX_SH，不能覆盖上面那张 wo（否则后续候选读到的是被改过的表）。 */
    EA[k] = turn; var wo2 = exWin(1 - turn, exShadow()); EA[k] = -1;
    if (wo2[to] !== 0) unsafe++; else safe++;
  }
  if (!mob) return -MATE + ply;
  if (safe === 0 && trigN === 0) return -MATE + ply;                     // 所有落点都交给对手一回合杀
  var s;
  if (safe === 0) s = -600 + 30 * trigN;                                 // 只剩续走可拖
  else s = 140 + 40 * Math.min(safe, 4) + 16 * Math.min(trigN, 6) - 22 * unsafe;
  if (mob === 1) s -= 80;
  return s | 0;
}

/* ---------------- 搜索 ---------------- */
function exNega(pos, turn, restrict, d, alpha, beta, ply, key, ext){
  EX_NODES++;
  if (EX_OPTS.nodeCap && EX_NODES >= EX_OPTS.nodeCap){ EX_ABORT = true; return 0; }
  if ((EX_NODES & 15) === 0 && performance.now() > EX_DEADLINE){ EX_ABORT = true; return 0; }
  if (EX_ABORT) return 0;

  var slot = -1, hitTo = -1;
  if (d > 0){
    slot = exTTSlot(key);
    if (exTTGen[slot] === EX_GEN && exTTKey[slot] === key){
      var ed = exTTDepth[slot], es = exTTScore[slot], ef = exTTFlag[slot];
      if (ed >= d){
        if (ef === 0) return es;
        if (ef === 1 && es <= alpha) return es;
        if (ef === 2 && es >= beta) return es;
      }
      hitTo = exTTMove[slot];
    } else slot = -1;
  }
  if (d <= 0) return exLeaf(pos, turn, restrict, ply);

  var a = ADJ[pos], n = a.length, i, to, k;
  var bad = G.T[1-turn], winPt = G.T[turn];
  var ms = [];
  for (i = 0; i < n; i += 2){
    to = a[i]; k = a[i+1];
    if (EA[k] !== -1) continue;
    if (restrict && alongB(pos, to)) continue;
    if (to === bad) continue;
    if (to === winPt) return MATE - ply;
    ms.push({ to:to, k:k, s:0, trig:(ISB[to] === 1 || exTouches(to, turn, k)) });
  }
  if (!ms.length) return -MATE + ply;

  if (EX_OPTS.oracleNode){
    var dw = exWin(turn);
    if (dw[pos] > 0){ EX_LAST.oracleHits++; return MATE - ply; }        // 任意链长一回合必胜
  }

  var kk = EX_KILL[ply], hist = EX_HIST;
  for (i = 0; i < ms.length; i++){
    var mm = ms[i], s = 0;
    if (mm.to === hitTo) s += 1e8;
    else if (kk && mm.to === kk[0]) s += 4e6;
    else if (kk && mm.to === kk[1]) s += 3e6;
    s += mm.trig ? 480 : 0;
    s += hist[mm.to] || 0;
    mm.s = s;
  }
  ms.sort(function(x, y){ return y.s - x.s; });

  var best = -Infinity, bestTo = -1, orig = alpha, flag = 1;
  for (i = 0; i < ms.length; i++){
    var m = ms[i]; to = m.to; k = m.k;
    EA[k] = turn;
    var cont = m.trig;
    var nr = cont ? (ISB[to] === 1) : false;
    var ne = cont ? ext - 1 : 0;
    var ck = key ^ zEdge(k, turn) ^ zPos(pos) ^ zPos(to);
    if (!cont) ck ^= ZTURN;
    if (nr !== restrict) ck ^= ZRES;
    if (cont && ne < EXTLEN) ck ^= zExt(ne);
    var v;
    if (cont){
      if (ne <= 0) v = exLeaf(to, turn, nr, ply + 1);
      else v = exNega(to, turn, nr, d, alpha, beta, ply + 1, ck, ne);
    } else {
      var red = (EX_OPTS.lmr && d >= 3 && i >= 3 && !m.trig) ? 1 : 0;
      v = -exNega(to, 1 - turn, nr, d - 1 - red, -beta, -alpha, ply + 1, ck, EXTLEN);
      if (red && v > alpha && !EX_ABORT){
        v = -exNega(to, 1 - turn, nr, d - 1, -beta, -alpha, ply + 1, ck, EXTLEN);
      }
    }
    EA[k] = -1;
    if (EX_ABORT) return (best === -Infinity) ? 0 : best;
    if (v > best){ best = v; bestTo = to; }
    if (best > alpha) alpha = best;
    if (alpha >= beta){
      if (EX_KILL[ply]){
        if (EX_KILL[ply][0] !== k){ EX_KILL[ply][1] = EX_KILL[ply][0]; EX_KILL[ply][0] = k; }
      }
      if (!cont && hist) hist[to] = (hist[to] || 0) + d;
      flag = 2;
      break;
    }
    flag = (best <= orig) ? 1 : 0;
  }
  if (d > 0 && !EX_ABORT){
    var w = (slot >= 0) ? slot : exTTSlot(key);
    exTTKey[w] = key; exTTDepth[w] = d; exTTFlag[w] = flag;
    exTTScore[w] = best; exTTMove[w] = (bestTo >= 0) ? bestTo : -1; exTTGen[w] = EX_GEN;
  }
  return best;
}

/* ---------------- 根入口 ---------------- */
function expertThink(){
  if (G.cover || G.life){
    /* 变体规则下边可被覆盖/消失，W 的「只增不减」不成立 → 退回困难档引擎 */
    var sd = G.diff, so = G.budgetOverride;
    G.diff = 'hard'; var rr = aiThinkN();
    G.diff = sd; G.budgetOverride = so;
    return rr;
  }
  buildTables();
  var root = G.turn;
  var ms = movesAt(G.pos, G.restrict);
  if (!ms.length) return null;
  var i, m;
  for (i = 0; i < ms.length; i++) if (ms[i].to === G.T[root]) return ms[i];
  var pool = [];
  for (i = 0; i < ms.length; i++) if (ms[i].to !== G.T[1-root]) pool.push(ms[i]);
  if (!pool.length) return ms[0];

  syncSearch();
  EX_ABORT = false; EX_NODES = 0;
  EX_LAST = { depth:0, nodes:0, ms:0, score:0, trapCuts:0, oracleHits:0 };
  exTTClear();
  if (!EX_HIST || EX_HIST.length !== G.N) EX_HIST = new Int32Array(G.N);
  else EX_HIST.fill(0);
  EX_KILL = new Array(256);
  for (i = 0; i < 256; i++) EX_KILL[i] = [0, 0];

  var t0 = performance.now();
  var budget = (G.budgetOverride > 0) ? G.budgetOverride : (EX_OPTS.budget || 1000);
  EX_DEADLINE = t0 + budget;

  var dw = exWin(root);
  if (dw[G.pos] > 0){
    var wm = exWinMove(root, G.pos, G.restrict);
    if (wm){ EX_LAST.score = MATE; EX_LAST.ms = Math.round(performance.now() - t0); return wm; }
  }

  var opp = 1 - root;

  /* 快速通道：陷阱手（一手把对手送进「接手必被一回合杀」的点）。
     判据用既有的 vrtFindTrapMove —— 它问的是「对手从 v 出发能否逃出我的 W」，
     与 exWin 同源（W 表），实测在 800ms 档搜索看不见这类点。 */
  if (EX_OPTS.trapMove === true){
    var tm = (typeof vrtFindTrapMove === 'function') ? vrtFindTrapMove(G.owner, root, VRT_K) : null;
    if (tm){ EX_LAST.score = MATE; EX_LAST.ms = Math.round(performance.now() - t0); return tm; }
  }

  var wo0 = exWin(opp);
  var pre = [];
  for (i = 0; i < pool.length; i++){
    m = pool[i];
    var trig0 = ISB[m.to] === 1 || exTouches(m.to, root, m.k);
    var badT = false;
    if (!trig0 && wo0[m.to] !== 0){
      EA[m.k] = root; var woA = exWin(opp, exShadow()); EA[m.k] = -1;
      badT = (woA[m.to] !== 0);
    }
    pre.push({ to:m.to, k:m.k, trig:trig0, badT:badT });
  }
  if (EX_OPTS.trapFilter){
    var kept = pre.filter(function(x){ return !x.badT; });
    if (kept.length) pre = kept;
  }
  var ordered = pre.map(function(x){
    return { to:x.to, k:x.k, trig:x.trig, s:(x.trig ? 50 : 0) + (x.badT ? -120 : 30) };
  });
  ordered.sort(function(x, y){ return y.s - x.s; });

  var key0 = rootKey(G.owner, G.pos, root, G.restrict, G.prevK);
  var bestMove = ordered[0], bestScore = 0, doneD = 0;
  for (var D = 1; D <= EX_OPTS.maxD; D++){
    var alpha = -Infinity, curBest = null, curScore = -Infinity;
    for (var j = 0; j < ordered.length; j++){
      var c = ordered[j], to = c.to, k = c.k;
      EA[k] = root;
      var cont = c.trig;
      var nr = cont ? (ISB[to] === 1) : false;
      var ck = key0 ^ zEdge(k, root) ^ zPos(G.pos) ^ zPos(to);
      if (!cont) ck ^= ZTURN;
      if (nr !== G.restrict) ck ^= ZRES;
      if (cont) ck ^= zExt(EXTLEN - 1);
      var v;
      if (cont) v = exNega(to, root, nr, D, alpha, Infinity, 1, ck, EXTLEN - 1);
      else v = -exNega(to, opp, nr, D - 1, -Infinity, -alpha, 1, ck, EXTLEN);
      EA[k] = -1;
      if (EX_ABORT) break;
      if (v > curScore){ curScore = v; curBest = c; }
      if (v > alpha) alpha = v;
    }
    if (curBest && !EX_ABORT){
      bestMove = curBest; bestScore = curScore; doneD = D;
      ordered = [curBest].concat(ordered.filter(function(x){ return x !== curBest; }));
    }
    if (EX_ABORT || bestScore >= MATE_IN) break;
    var now = performance.now(), spent = now - t0, left = EX_DEADLINE - now;
    if (left <= 0) break;
    if (D > 1 && spent > left) break;
  }
  EX_LAST.depth = doneD; EX_LAST.nodes = EX_NODES; EX_LAST.score = bestScore;
  EX_LAST.ms = Math.round(performance.now() - t0);
  return { to:bestMove.to, k:bestMove.k };
}
