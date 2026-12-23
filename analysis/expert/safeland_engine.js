/* ============================================================
   安全落点 / 单回合闭包（注入 index.html 原型用，位于 IIFE 内）
   ------------------------------------------------------------
   记号：E = 当前边归属（Int8Array, a*N+b 编码，-1 空）
      S_t(E) = 边界 ∪ 与某条 t 边相邻的点
      A_t    = S_t(E) ∪ { anchor }（anchor = 本回合起点）
      D_t    : A_t 上的有向图（空边；出发点在边界则不得沿边界）
   定理（已由 turn_closure.js 穷举对照）：本回合的所有中间落点恰为 A_t，
   且落上即触发；故回合闭包 = D_t 上的可达集。
   一层落点安全：v 为安静落点（末边 k 归 mover）后，对手一回合可胜
     ⇔ v ∈ W_opp(E∪{k})（W 同理由闭包算出，O(N·deg)）。
   两层：Q(状态) = 本回合可胜 || 存在安全出清落点；Q=false 即「本回合
     无路可走，必送对手下回合杀」（保守：未计沿途画边对对手 W 的切割）。
   ============================================================ */
var SL_OPTS = { kill2: false, defend: false, qfilter: false, exactKiller: false };
var SL_KILL_HITS = 0, SL_KILL_TRIED = 0, SL_DEF_CUT = 0, SL_QFILTER_CUT = 0;
var SL_EXACT_HITS = 0, SL_EXACT_TRIED = 0, SL_EXACT_NODES = 0, SL_EXACT_ABORT = 0;
var SL_N = 0, SL_EA = null, SL_S1 = null, SL_S2 = null, SL_W = null, SL_Good = null, SL_Wb = null, SL_Goodb = null, SL_VIS = null, SL_EK = null;

function slInit(){
  if (SL_N === G.N && SL_EA) return;
  SL_N = G.N;
  SL_EA = new Int8Array(G.N * G.N);
  SL_S1 = new Uint8Array(G.N); SL_S2 = new Uint8Array(G.N);
  SL_W = new Uint8Array(G.N); SL_Good = new Uint8Array(G.N);
  SL_Wb = new Uint8Array(G.N); SL_Goodb = new Uint8Array(G.N);
  SL_VIS = new Uint8Array(G.N);
  SL_EK = [];
  for (var v = 0; v < G.N; v++){
    var nb = G.NB[v];
    for (var i = 0; i < nb.length; i++) if (nb[i].to > v) SL_EK.push(nb[i].k);
  }
}
function slLoadEA(){
  slInit();
  SL_EA.fill(-1);
  G.owner.forEach(function(c, k){ SL_EA[k] = c; });
}
function slIsB(v){
  var x = v % G.W, y = (v / G.W) | 0;
  return x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1;
}
function slAlong(a, b){
  var W = G.W, H = G.H;
  var ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
  return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) ||
         (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
}
function slBuildS(turn, dst){
  var N = G.N;
  dst.fill(0);
  for (var v = 0; v < N; v++) if (slIsB(v)) dst[v] = 1;
  for (var i = 0; i < SL_EK.length; i++){
    var k = SL_EK[i];
    if (SL_EA[k] !== turn) continue;
    dst[(k / N) | 0] = 1; dst[k % N] = 1;
  }
  return dst;
}
/* 给定 S_t，算 W_t 表（反向闭包） */
function slWinFromS(turn, St, W, Good){
  var N = G.N, tgt = G.T[turn], bad = G.T[1 - turn];
  Good.fill(0);
  var q = [tgt]; Good[tgt] = 1;
  for (var h = 0; h < q.length; h++){
    var v = q[h], nb = G.NB[v];
    for (var i = 0; i < nb.length; i++){
      var u = nb[i].to, k = nb[i].k;
      if (SL_EA[k] !== -1) continue;
      if (!St[u]) continue;
      if (u === bad || u === tgt) continue;
      if (slIsB(u) && slAlong(u, v)) continue;
      if (Good[u]) continue;
      Good[u] = 1; q.push(u);
    }
  }
  W.fill(0);
  for (var x = 0; x < N; x++){
    if (x === tgt || x === bad) continue;
    var nbx = G.NB[x];
    for (var j = 0; j < nbx.length; j++){
      var w = nbx[j].to, kk = nbx[j].k;
      if (SL_EA[kk] !== -1) continue;
      if (slIsB(x) && slAlong(x, w)) continue;
      if (!Good[w]) continue;
      W[x] = 1; break;
    }
  }
  return W;
}
/* 正向闭包：从 (pos, restrict) 出发；返回 {win, exits:[{u,v,k}], n} */
function slClosure(turn, pos, anchor, restrict){
  var N = G.N, tgt = G.T[turn], bad = G.T[1 - turn];
  slBuildS(turn, SL_S1);
  var A = new Uint8Array(N);
  A.set(SL_S1);
  if (anchor >= 0) A[anchor] = 1;
  var vis = new Uint8Array(N);
  vis[pos] = 1;
  var q = [pos], win = false, exits = [];
  for (var h = 0; h < q.length; h++){
    var u = q[h];
    var r = slIsB(u) && (u === pos ? !!restrict : true);
    var nb = G.NB[u];
    for (var i = 0; i < nb.length; i++){
      var v = nb[i].to, k = nb[i].k;
      if (SL_EA[k] !== -1) continue;
      if (r && slAlong(u, v)) continue;
      if (v === bad) continue;
      if (v === tgt){ win = true; continue; }
      if (A[v]){
        if (!vis[v]){ vis[v] = 1; q.push(v); }
      } else {
        exits.push({ u: u, v: v, k: k });
      }
    }
  }
  return { win: win, exits: exits, n: q.length, vis: vis };
}
/* Q(状态)：本回合可胜 或 存在安全出清落点（末边影子） */
function slStateQ(mover, pos, anchor, restrict, detail){
  var cl = slClosure(mover, pos, anchor, restrict);
  if (detail) detail.win = cl.win, detail.exits = cl.exits.length, detail.reach = cl.n;
  if (cl.win) return true;
  if (!cl.exits.length) return false;
  slBuildS(1 - mover, SL_S2);
  slWinFromS(1 - mover, SL_S2, SL_W, SL_Good);
  for (var i = 0; i < cl.exits.length; i++){
    var e = cl.exits[i], v = e.v;
    if (SL_W[v] === 0) return true;
    var old = SL_EA[e.k]; SL_EA[e.k] = mover;
    slWinFromS(1 - mover, SL_S2, SL_Wb, SL_Goodb);
    var safe = (SL_Wb[v] === 0);
    SL_EA[e.k] = old;
    if (safe) return true;
  }
  return false;
}
/* 根节点通道：quiet 走后把对手送进 Q=false（两回合杀） */
function slKill2Move(ms, pos, turn, restrict, EX){
  SL_KILL_TRIED++;
  slLoadEA();
  var tgt = G.T[turn], bad = G.T[1 - turn];
  for (var i = 0; i < ms.length; i++){
    var c = ms[i], to = c.to, k = c.k;
    if (to === bad || to === tgt) continue;
    if (EX && EX.has(k)) continue;
    var old = SL_EA[k];
    SL_EA[k] = turn;
    var trig = slIsB(to);
    if (!trig){
      var nb = G.NB[to];
      for (var j = 0; j < nb.length; j++) if (nb[j].k !== k && SL_EA[nb[j].k] === turn){ trig = true; break; }
    }
    var hit = false;
    if (!trig){
      if (!slStateQ(1 - turn, to, to, false)) hit = true;
    }
    SL_EA[k] = old;
    if (hit){ SL_KILL_HITS++; return c; }
  }
  return null;
}

/* mover 在 (pos,anchor,restrict) 是否有 killer 落点：安静出口让对手 Q=false（且对手不能赢） */
function slHasKiller(mover, pos, anchor, restrict){
  var cl = slClosure(mover, pos, anchor, restrict);
  if (cl.win) return true;
  for (var i = 0; i < cl.exits.length; i++){
    var e = cl.exits[i];
    var old = SL_EA[e.k]; SL_EA[e.k] = mover;
    var q = slStateQ(1 - mover, e.v, e.v, false);
    SL_EA[e.k] = old;
    if (!q) return true;
  }
  return false;
}
/* 防守过滤：安静候选走后若对手有 killer（两步杀/无安全出口）则剪掉；全剪光不剪 */
function slDefendFilter(pool, root, pos){
  if (pool.length <= 1) return pool;
  slLoadEA();
  var kept = [], removed = 0, i, j;
  for (i = 0; i < pool.length; i++){
    var c = pool[i], to = c.to;
    if (to === G.T[root] || slIsB(to)){ kept.push(c); continue; }
    var own = false, nb = G.NB[to];
    for (j = 0; j < nb.length; j++) if (nb[j].k !== c.k && SL_EA[nb[j].k] === root){ own = true; break; }
    if (own){ kept.push(c); continue; }      /* 会触发连锁：回合未交还 */
    var old = SL_EA[c.k]; SL_EA[c.k] = root;
    var bad = slHasKiller(1 - root, to, to, false);
    SL_EA[c.k] = old;
    if (!bad) kept.push(c); else removed++;
  }
  SL_DEF_CUT += removed;
  return kept.length ? kept : pool;
}

/* 本回合 anchor（起点）：靠 G.moves 的 chain 字段回溯 */
function slTurnAnchor(turn){
  var anchor = G.pos, i;
  if (G.chain > 0){
    i = G.moves.length - 1;
    while (i >= 0 && G.moves[i].turn === turn && G.moves[i].chain > 0) i--;
    if (i >= 0 && G.moves[i].turn === turn) anchor = G.moves[i].from;
  }
  return anchor;
}
/* Q 保持过滤：对会触发连锁的候选，走后状态必须仍 Q（有安全出口/可胜）；
   若至少有一个触发候选保持 Q，则剪掉其余触发候选；安静候选不动。 */
function slQFilter(pool, root, pos, restrict){
  if (pool.length <= 1) return pool;
  slLoadEA();
  var anchor = slTurnAnchor(root);
  var kept = [], cut = 0, i, j;
  for (i = 0; i < pool.length; i++){
    var c = pool[i], to = c.to;
    if (to === G.T[root]){ kept.push(c); continue; }
    var trig = slIsB(to);
    if (!trig){
      var nb = G.NB[to];
      for (j = 0; j < nb.length; j++) if (nb[j].k !== c.k && SL_EA[nb[j].k] === root){ trig = true; break; }
    }
    if (!trig){ kept.push(c); continue; }          /* 安静候选留给现有安全网 */
    var old = SL_EA[c.k]; SL_EA[c.k] = root;
    var q = slStateQ(root, to, anchor, slIsB(to));
    SL_EA[c.k] = old;
    if (q) kept.push(c); else cut++;
  }
  SL_QFILTER_CUT += cut;
  return kept.length ? kept : pool;
}

/* ============================================================
   精确 Q（动态纳入沿途画出的边）与 exact killer 通道
   ------------------------------------------------------------
   slStateQ 只计「末边影子」= Q_pess（可靠但保守：判安全必真，判死可能假）。
   slQoptSafe 把「本回合可达集 R 内全部空边」视作已画掉 = Q_opt（最乐观阻塞：
     判不安全必真；判安全可能假）。两者之间是「只能靠画边逃」的窄带。
   slExactQ 用 DFS 枚举本回合实际 trail（每步把画出的边实时写进 SL_EA，
     对手 W 随之收缩），并用 Q_opt 剪枝：若当前位点连「把可达集内全部
     空边都堵上 + 任取出口」的最乐观情形都无安全出口/不能胜，则剪掉。
   结果：窄带里 exactQ 精确判定「是否存在某条 trail 能胜或安全交还」。
   ============================================================ */
var SL_XA = null, SL_XSO = null, SL_XVIS = null, SL_XVIS2 = null, SL_XQ = null, SL_XI = null;
function slXInit(){
  slInit();
  if (SL_XA && SL_XA.length === SL_N) return;
  SL_XA = new Uint8Array(SL_N);
  SL_XSO = new Uint8Array(SL_N);
  SL_XVIS = new Uint8Array(SL_N);
  SL_XVIS2 = new Uint8Array(SL_N);
  SL_XQ = new Int32Array(SL_N);
  SL_XI = new Int16Array(SL_N * SL_N); SL_XI.fill(-1);
  for (var xi = 0; xi < SL_EK.length; xi++) SL_XI[SL_EK[xi]] = xi;
}
/* 对手(1-mover)在 optimistic 阻塞下是否仍有安全出口（或本回合可胜）
   调用前 SL_EA 已是当前边集；返回 true ⇔ Q_opt = true */
function slQoptSafe(mover, pos, anchor, restrict){
  var cl = slClosure(mover, pos, anchor, restrict);
  if (cl.win) return true;
  var o = 1 - mover, N = SL_N, res = false, i, k;
  var blocked = [];
  /* 堵 R（cl.vis）内全部空边 */
  for (i = 0; i < SL_EK.length; i++){
    k = SL_EK[i];
    if (SL_EA[k] !== -1) continue;
    if (cl.vis[(k / N) | 0] && cl.vis[k % N]){ SL_EA[k] = mover; blocked.push(k); }
  }
  slBuildS(o, SL_S2);
  slWinFromS(o, SL_S2, SL_W, SL_Good);
  for (i = 0; i < cl.exits.length; i++){
    var e = cl.exits[i], v = e.v;
    if (SL_W[v] === 0){ res = true; break; }
    var old = SL_EA[e.k]; SL_EA[e.k] = mover;
    slWinFromS(o, SL_S2, SL_Wb, SL_Goodb);
    var sf = (SL_Wb[v] === 0);
    SL_EA[e.k] = old;
    if (sf){ res = true; break; }
  }
  for (i = 0; i < blocked.length; i++) SL_EA[blocked[i]] = -1;
  return res;
}
/* 精确 Q：mover 在 (pos,anchor,restrict) 下能否「本回合胜 或 走一条 trail 安全交还」 */
function slExactQ(mover, pos, anchor, restrict, cap){
  slXInit();
  var N = SL_N, tgt = G.T[mover], bad = G.T[1 - mover], o = 1 - mover;
  /* Aflag = S_mover(当前 EA) ∪ {anchor}，整回合固定 */
  slBuildS(mover, SL_XA);
  if (anchor >= 0) SL_XA[anchor] = 1;
  /* 对手 S_o 由边界 + o 边决定；本回合 mover 再画边只改 EA 空边，不改 S_o */
  slBuildS(o, SL_XSO);
  var nodes = 0, aborted = false;

  function safeExitNow(u){
    /* 当前 EA（含已画 trail 边）下，对手 W 表 */
    slWinFromS(o, SL_XSO, SL_W, SL_Good);
    var nb = G.NB[u], n = nb.length, j, v, k;
    for (j = 0; j < n; j++){
      v = nb[j].to; k = nb[j].k;
      if (SL_EA[k] !== -1) continue;
      if (v === bad) continue;
      if (slIsB(u) && slAlong(u, v)) continue;
      if (v === tgt) return true;
      if (SL_XA[v]) continue;                 /* 内部点/边界：不是安静出口 */
      if (SL_W[v] === 0) return true;
      SL_EA[k] = mover;
      slWinFromS(o, SL_XSO, SL_Wb, SL_Goodb);
      var ok = (SL_Wb[v] === 0);
      SL_EA[k] = -1;
      if (ok) return true;
    }
    return false;
  }
  function optimisticPossible(u){
    /* 从 u 可达集 R（按当前 EA）；把 R 内空边全堵 + 任取出口仍无安全出口 => 剪 */
    SL_XVIS.fill(0);
    var q = [u]; SL_XVIS[u] = 1;
    var h, j, x, nb, n, v, k;
    for (h = 0; h < q.length; h++){
      x = q[h]; nb = G.NB[x]; n = nb.length;
      for (j = 0; j < n; j++){
        v = nb[j].to; k = nb[j].k;
        if (SL_EA[k] !== -1) continue;
        if (slIsB(x) && slAlong(x, v)) continue;
        if (v === bad) continue;
        if (v === tgt) return true;
        if (SL_XA[v] && !SL_XVIS[v]){ SL_XVIS[v] = 1; q.push(v); }
      }
    }
    var blocked = [];
    for (h = 0; h < SL_EK.length; h++){
      k = SL_EK[h];
      if (SL_EA[k] !== -1) continue;
      if (SL_XVIS[(k / N) | 0] && SL_XVIS[k % N]){ SL_EA[k] = mover; blocked.push(k); }
    }
    slWinFromS(o, SL_XSO, SL_W, SL_Good);
    var possible = false;
    for (h = 0; h < q.length && !possible; h++){
      x = q[h]; nb = G.NB[x]; n = nb.length;
      for (j = 0; j < n; j++){
        v = nb[j].to; k = nb[j].k;
        if (SL_EA[k] !== -1) continue;
        if (v === bad) continue;
        if (v === tgt){ possible = true; break; }
        if (SL_XA[v]) continue;
        if (slIsB(x) && slAlong(x, v)) continue;
        if (SL_W[v] === 0){ possible = true; break; }
        SL_EA[k] = mover;
        slWinFromS(o, SL_XSO, SL_Wb, SL_Goodb);
        var ok2 = (SL_Wb[v] === 0);
        SL_EA[k] = -1;
        if (ok2){ possible = true; break; }
      }
    }
    for (h = 0; h < blocked.length; h++) SL_EA[blocked[h]] = -1;
    return possible;
  }
  /* 失败状态记忆化：状态 = (当前点, 本回合已画边集)。同一状态的不同到达顺序不再重搜 */
  var nW = (SL_EK.length + 31) >> 5;
  var words = new Array(nW);
  for (var wi = 0; wi < nW; wi++) words[wi] = 0;
  var failed = new Set();
  function setBit(k, on){
    var ix = SL_XI[k], w = ix >> 5, m = 1 << (ix & 31);
    if (on) words[w] = (words[w] | m) >>> 0; else words[w] = (words[w] & ~m) >>> 0;
  }
  function dfs(u, isRoot){
    nodes++;
    if (nodes > cap){ aborted = true; return false; }
    var key = null;
    if (!isRoot && SL_XI[0] !== undefined){
      key = u + '|' + words.join(',');
      if (failed.has(key)) return false;
    }
    if (safeExitNow(u)) return true;
    if (aborted) return false;
    var nb = G.NB[u], n = nb.length, j, v, k;
    for (j = 0; j < n; j++){
      v = nb[j].to; k = nb[j].k;
      if (SL_EA[k] !== -1) continue;
      if (!SL_XA[v]) continue;
      if (v === bad) continue;
      if (v === tgt) return true;
      if (slIsB(u) && slAlong(u, v)){
        if (!(isRoot && !restrict)) continue;
      }
      SL_EA[k] = mover;
      setBit(k, true);
      if (optimisticPossible(v) && dfs(v, false)){ setBit(k, false); SL_EA[k] = -1; return true; }
      setBit(k, false);
      SL_EA[k] = -1;
      if (aborted) return false;
    }
    if (key !== null) failed.add(key);
    return false;
  }
  var ok = dfs(pos, true);
  return { ok: ok, nodes: nodes, aborted: aborted };
}
/* 立即安静着法的 exact killer 通道：
   候选 c 安静交还后，对手 exactQ=false（不能胜、也无任何 trail 能安全交还）
   ⇒ 我方下一回合必能进中点（W 表）或对手直接 stuck，是严格必胜手。
   只对立即安静候选启用（其 trail 只有 c.k 一条边，对手状态与 EA 完全一致）。 */
function slExactKillerMove(ms, pos, root, restrict, EX){
  SL_EXACT_TRIED++;
  if (G.cover || G.life) return null;
  slLoadEA();
  var tgt = G.T[root], bad = G.T[1 - root], opp = 1 - root;
  for (var i = 0; i < ms.length; i++){
    var c = ms[i], to = c.to, k = c.k;
    if (to === bad || to === tgt) continue;
    if (EX && EX.has(k)) continue;
    if (slIsB(to)) continue;
    /* 必须是安静落点：落点不是己方其它边端点（否则触发续走，本手不停） */
    var trig = false, nb = G.NB[to], j;
    for (j = 0; j < nb.length; j++){
      if (nb[j].k !== k && SL_EA[nb[j].k] === root){ trig = true; break; }
    }
    if (trig) continue;
    var old = SL_EA[k]; SL_EA[k] = root;
    var hit = false;
    var qp = slStateQ(opp, to, to, false);
    if (!qp){
      if (!slQoptSafe(opp, to, to, false)){
        hit = true;                               /* 有穷必败证书（Q_opt=false） */
      } else {
        var r = slExactQ(opp, to, to, false, 600);
        SL_EXACT_NODES += r.nodes;
        if (r.aborted) SL_EXACT_ABORT++;
        else if (!r.ok) hit = true;               /* 窄带精确判定：真无逃路 */
      }
    }
    SL_EA[k] = old;
    if (hit){ SL_EXACT_HITS++; return c; }
  }
  return null;
}
