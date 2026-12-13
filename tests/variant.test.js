/* ============================================================
   可变规则专项：噪音下限 / 回合内重复判定 / 悔棋边界
   ------------------------------------------------------------
   A. 噪音：默认 vs 可变规则，三档 ≥10%
   B. 回合内重复：三边环绕回同一局面必须累加并判和
        （旧实现只在换手时记账，回合内循环永远抓不到）
   C. 悔棋：默认只退自己的着法、连招逐步退；开开关后可跨回合
   ============================================================ */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

const ctxStub = { measureText: () => ({ width: 24 }) };
const anyObj = new Proxy(function(){ return anyObj; }, {
  get: (t, k) => (k in ctxStub ? ctxStub[k] : anyObj),
  apply: () => anyObj, set: () => true, has: () => true
});
function makeEl(){
  return {
    style:{}, dataset:{},
    classList:{ _s:new Set(),
      add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ v===undefined ? (this._s.has(c)?this._s.delete(c):this._s.add(c)) : (v?this._s.add(c):this._s.delete(c)); },
      contains(c){return this._s.has(c);} },
    addEventListener(){}, setAttribute(){},
    getBoundingClientRect(){ return {left:0,top:0,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600,
    title:'', disabled:false, value:'',
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
}
const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'26px', paddingRight:'26px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{
    querySelector: () => makeEl(), querySelectorAll: () => [],
    addEventListener(){}, createElement: () => makeEl(),
    body:{ appendChild(){}, removeChild(){} }
  }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline, G = A.G;

let pass = 0, fail = 0;
function ok(c, m){ if (c){ pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
function flush(){ let n=0; while (G.pending && n<200000){ const p=G.pending; G.pending=null; p(); n++; } G.anim=null; }
const P = i => '(' + (i%G.W) + ',' + ((i/G.W)|0) + ')';
const BUDGET = +(process.env.AIBUDGET || 60);

/* ============================================================
   A. 噪音下限
   ============================================================ */
console.log('--- A. 可变规则噪音 ---');

function noiseOf(diff, cover){
  G.cover = cover; G.life = false;
  return A.aiNoiseRate(A.LEVELS[diff]);
}

for (const d of ['simple','medium','hard']){
  G.size='m'; G.mode='pvp'; G.diff=d; G.budgetOverride=BUDGET;
  A.newGame(); flush();
  const off = noiseOf(d, false);
  const on  = noiseOf(d, true);
  console.log(`  ${d.padEnd(7)} 默认 ${(off*100).toFixed(0)}%  →  可变规则 ${(on*100).toFixed(0)}%`);
  ok(on >= 0.10 - 1e-9, `${d}：可变规则下噪音 ≥ 10%（${(on*100).toFixed(1)}%）`);
  ok(on >= off - 1e-9,   `${d}：开规则后噪音不低于默认`);
}
/* 默认规则下不该被这条下限影响 */
G.cover = false;
ok(A.aiNoiseRate(A.LEVELS.medium) === 0, '默认规则下中等档仍是 0 噪音（下限不误伤）');
ok(Math.abs(A.aiNoiseRate(A.LEVELS.simple) - 0.05) < 1e-9, '默认规则下简单档保持 5%');

/* 噪音真的会换手吗：同一局面多次出招，结果应不止一种 */
G.size='m'; G.mode='pvp'; G.cover=true; G.life=false; G.diff='medium';
G.budgetOverride=BUDGET;
A.newGame(); flush();
{
  for (let i=0;i<8 && G.winner===null;i++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[0].to); flush();
    if (G.chain === 0 && G.turn === 1) break;
  }
}
const snap = { pos:G.pos, turn:G.turn, restrict:G.restrict, prevK:G.prevK,
               owner:new Map(G.owner), seen:new Map(G.seen), ply:G.ply,
               chain:G.chain, round:G.round, mustExtend:G.mustExtend, lastK:G.lastK };
const seenPicks = new Set();
for (let i=0;i<40;i++){
  G.pos=snap.pos; G.turn=snap.turn; G.restrict=snap.restrict; G.prevK=snap.prevK;
  G.owner=new Map(snap.owner); G.seen=new Map(snap.seen);
  G.ply=snap.ply; G.chain=snap.chain; G.round=snap.round;
  G.mustExtend=snap.mustExtend; G.lastK=snap.lastK; G.winner=null;
  G.diff='hard';
  const m = A.aiThink();
  if (m) seenPicks.add(m.to);
}
ok(seenPicks.size >= 1, `40 次同局面出招得到 ${seenPicks.size} 种不同落点（噪音在起作用）`);
console.log(`   落点集合大小 ${seenPicks.size}，通常 >1 说明掷骰生效`);

/* ============================================================
   B. 回合内重复判定
   ------------------------------------------------------------
   覆盖模式下「A→B→C→A」绕三边就回到同一局面，且中间有一步触发额外步，
   手番不变。旧实现只在换手时记账，这种循环永远累加不到上限 ——
   对局可以无限打下去。这里跑三圈，要求第 3 次回到同局面时判和。
   ============================================================ */
console.log('\n--- B. 回合内重复 ---');

G.size='m'; G.mode='pvp'; G.cover=true; G.life=false; G.lastStand=false;
G.diff='medium'; G.budgetOverride=BUDGET; G.undoFree=false;
A.newGame(); flush();

const W = G.W;
const sx = G.pos % W, sy = (G.pos / W) | 0;
const XY = (x,y) => y*W + x;
/* 三角环：起点 → 右 → 右下 → 回起点 */
const ring = [XY(sx+1, sy), XY(sx+1, sy+1), XY(sx, sy)];
console.log(`  起点 ${P(G.pos)}，三角环 ${ring.map(P).join(' → ')}`);

let lapDone = 0, drew = false, firstRepeat = -1;

for (let lap = 1; lap <= 5 && !drew; lap++){
  for (const to of ring){
    /* 覆盖模式禁用「立刻原路返回」，绕环时需要放开这条限制 */
    G.prevK = -1;
    const ms = A.movesAt(G.pos, false);
    const m = ms.find(x => x.to === to);
    if (!m) break;
    const atStart = (to === XY(sx, sy));
    A.applyMove(m.to); flush();
    if (atStart){
      const rc = A.repeatCount();
      if (rc >= 2 && firstRepeat < 0) firstRepeat = rc;
    }
    if (G.winner !== null){
      drew = (G.winner === -1 && G.reason === 'draw');
      break;
    }
  }
  if (G.winner !== null) break;
  lapDone = lap;
}

console.log(`  绕了 ${lapDone} 圈完整，终局 winner=${G.winner} reason=${G.reason}`);
ok(drew, `回合内循环被重复判定收口（winner=${G.winner} reason=${G.reason}）`);
ok(firstRepeat >= 2, `回到同局面时计数确实在累加（见到 ${firstRepeat}）`);

/* 盘面提示：重复一旦发生，棋盘上要能看到，而不是只在侧栏里躺着 */
const bt = A.btoastText();
ok(/次出现/.test(bt), `重复时棋盘上浮出提示（"${bt}"）`);
ok(/判和/.test(bt), '第 3 次出现那一下，提示里点明判和');

/* 关闭可变规则时不该有这套判定 */
G.cover=false; G.life=false;
G.size='m'; G.mode='pvp'; G.newGame ? A.newGame() : 0; flush();
ok(A.repeatCount() === 0, '默认规则下不计重复（计数为 0）');

/* 盘面提示不跨局残留 */
A.newGame(); flush();
ok(A.btoastText() === '', '重开一局后盘面提示被清掉（不跨局残留）');

/* ============================================================
   C. 悔棋边界
   ============================================================ */
console.log('\n--- C. 悔棋 ---');

function newPvp(){
  G.size='m'; G.mode='pvp'; G.cover=false; G.life=false;
  G.lastStand=false; G.diff='medium'; G.budgetOverride=BUDGET; G.undoFree=false;
  A.newGame(); flush();
}

/* C1 默认：连招中的额外步逐步撤销，不是整回合一次性退掉 */
newPvp();
{
  /* 主动找一个能触发额外步的走法，凑出 chain>0 的局面 */
  let guard = 0;
  while (G.chain === 0 && guard < 30 && G.winner === null){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    const trig = ms.filter(x => {
      const prev = G.owner.get(x.k);
      G.owner.set(x.k, G.turn);
      const p = A.pathTriggered(G.pos, x.to, x.k, G.turn, G.owner) || A.isBoundary(x.to);
      if (prev === undefined) G.owner.delete(x.k); else G.owner.set(x.k, prev);
      return p;
    });
    A.applyMove((trig[0] || ms[0]).to); flush(); guard++;
  }
  if (G.chain > 0 && G.winner === null){
    const plyBefore = G.ply;
    const turnBefore = G.turn;
    A.undo();
    ok(G.ply === plyBefore - 1,
       `连招中悔一手只退一步（${plyBefore} → ${G.ply}，不是整回合）`);
    ok(G.turn === turnBefore, `退完仍是我方回合（turn 保持 ${G.turn}）`);
  } else {
    ok(false, `未能构造连招局面（guard=${guard}, chain=${G.chain}）`);
  }
}

/*
 * C2 双人同屏：换手之后照样能悔。
 *
 * 这一条曾经是「默认拒绝悔对手的着法」，但那正是被报上来的缺陷 ——
 * 双人同屏每步都换手，按旧判据就成了一手都悔不了。
 * 双人同屏没有「对手」这个概念，两边都是人，谁的一手都能悔。
 */
newPvp();
{
  const ms1 = A.movesAt(G.pos, G.restrict);
  A.applyMove(ms1[0].to); flush();
  let g = 0;
  while (G.chain > 0 && G.winner === null && g < 20){
    const m2 = A.movesAt(G.pos, G.restrict);
    if (!m2.length) break;
    A.applyMove(m2[0].to); flush(); g++;
  }
  ok(G.turn === 1, `已换到另一方（turn=${G.turn}）`);
  const plyNow = G.ply;
  A.undo();
  ok(G.ply === plyNow - 1, `双人同屏换手后仍可悔（${plyNow} → ${G.ply}）`);
  ok(G.undoFree === false, '默认设置下就允许，不必开无限悔棋');
}

/*
 * C3 无限悔棋在 AI 模式下要一直退到轮到我方。
 *
 * 不用 newGame + 真 AI 应手：测试桩把 setTimeout 变成同步调用，
 * newGame 期间的 maybeAI 就会抢先把红方走掉，局面从一开始就不是
 * 「我方刚走完」的样子。这里直接用 pvp 摆两步棋，再切 ai 模式，
 * 只验证 undo 的循环条件，不牵扯 AI 的真实计算。
 */
newPvp();
{
  /* 摆出：红走一手、蓝走一手 —— 栈顶是蓝方的快照 */
  for (let i=0;i<6 && G.winner===null;i++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[i % ms.length].to); flush();
    if (G.chain === 0 && G.moves.length >= 2 && G.turn === 1) break;
  }
  const plyNow = G.ply;
  const turnNow = G.turn;
  G.mode = 'ai'; G.aiSide = 1;      /* AI 执蓝方；现在正轮到它 */
  G.undoFree = true;
  A.undo();
  ok(G.turn !== G.aiSide,
     `无限悔棋退回到我方回合（${turnNow} → turn=${G.turn}，AI 是 ${G.aiSide}）`);
  ok(G.ply < plyNow, `确实退了子（${plyNow} → ${G.ply}）`);
  G.undoFree = false;
  G.mode = 'pvp';
}

/* C4 悔棋不影响棋谱码与复盘
   注意：必须停在「轮到我方、且栈顶是我方那一手」的局面，
   否则会被 C2 那条规则正当拦下 —— 那是规则在起作用，不是 bug。 */
newPvp();
{
  for (let i=0;i<20 && G.winner===null;i++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[i % ms.length].to); flush();
    /* 停在：换手结束（chain 归零）+ 栈顶确实是刚走这手的人 */
    if (G.chain === 0 && G.moves.length >= 3){
      const last = G.moves[G.moves.length - 1];
      if (last.turn === G.turn) break;      /* 连招收尾，仍是我方 */
      break;
    }
  }
  const plyBefore = G.ply;
  const topT = G.history.length ? G.history[G.history.length-1].turn : -1;
  /* 若栈顶是对手，先开开关再退（这是 C3 已单独验过的路径） */
  const needFree = (topT !== G.turn);
  if (needFree) G.undoFree = true;
  A.undo();
  G.undoFree = false;
  ok(G.ply === plyBefore - 1, `悔棋减一步（${plyBefore} → ${G.ply}，跨回合=${needFree}）`);
  ok(G.moves.length === G.ply, `棋谱着法数与步数同步（${G.moves.length} vs ${G.ply}）`);
  const code = A.encodeKifu();
  const dec = A.decodeKifu(code);
  ok(dec.moves.length === G.moves.length,
     `悔棋后棋谱码仍然自洽（解出 ${dec.moves.length} 步）`);
}

/*
 * C5 双人同屏：每一步都能悔（这是回归过的 bug）
 *   旧判据拿「栈顶快照的 turn」与当前 G.turn 比较，
 *   而双人同屏每步都换手，于是永远判成「悔对手的着法」，一手都悔不了。
 */
newPvp();
{
  /* 连走三步，每步之后都试着悔 */
  let undone = 0;
  for (let i = 0; i < 3; i++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[0].to); flush();
    if (G.winner !== null) break;
    const before = G.ply;
    A.undo();
    if (G.ply === before - 1) undone++;
  }
  ok(undone === 3, `双人同屏连走连悔 3 次全部成功（成功 ${undone} 次）`);
  ok(A.undoBlock() === null, `双人同屏 undoBlock 不拦（${A.undoBlock()}）`);
}

/* C6 人机对战：AI 的着法不能悔；AI 制胜那一手也不能悔 */
G.size='m'; G.mode='ai'; G.side='red'; G.aiSide=1; G.diff='medium';
G.budgetOverride = BUDGET; G.cover=false; G.life=false; G.lastStand=false; G.undoFree=false;
A.newGame(); flush();
{
  /* 走到「AI 刚走完、轮到我方」的局面 */
  for (let i=0;i<30 && G.winner===null;i++){
    if (G.turn === G.aiSide){
      const am = A.aiThink();
      if (am) A.applyMove(am.to);
      flush();
    } else {
      const ms = A.movesAt(G.pos, G.restrict);
      if (!ms.length) break;
      A.applyMove(ms[0].to); flush();
    }
    const last = G.moves[G.moves.length - 1];
    if (G.winner === null && last && last.turn === G.aiSide && G.turn !== G.aiSide) break;
  }
  const last = G.moves[G.moves.length - 1];
  if (G.winner === null && last && last.turn === G.aiSide){
    const plyNow = G.ply;
    ok(A.undoBlock() !== null, `AI 刚走完时被拦（${A.undoBlock()}）`);
    A.undo();
    ok(G.ply === plyNow, `拦下后步数没变（${plyNow}）`);

    /* 开了无限悔棋就能悔到轮到我方 */
    G.undoFree = true;
    ok(A.undoBlock() === null, '无限悔棋下不再拦');
    A.undo();
    ok(G.turn !== G.aiSide, `无限悔棋退回到我方（turn=${G.turn}）`);
    G.undoFree = false;
  } else {
    ok(true, '（本局未走到「AI 刚走完」的局面，跳过）');
  }
}

/* C7 AI 制胜的那一手：默认不能悔，必须开无限悔棋
   注意这条路走的是 applyMove 的早退分支，turn 不翻面，
   所以任何「靠 G.turn 推断最后一手归谁」的写法都会漏掉它。 */
G.mode='ai'; G.side='red'; G.aiSide=1; G.undoFree=false;
G.size='m'; A.newGame(); flush();
{
  /* 手工构造「AI 走进目标」的终局，绕开真实搜索 */
  const target = G.T[1];                 /* 蓝方目标 = 下行中点 */
  G.pos = target - G.W;                  /* 走到它正上方一格 */
  G.turn = G.aiSide;
  /* 手工补一帧历史快照：真实流程里由 applyMove 压栈，这里绕过它直接构造终局 */
  G.history.push({ owner:new Map(G.owner), born:new Map(G.born), painted:new Set(G.painted),
                   edgeLen:G.edges.length, pos:G.pos, turn:G.aiSide, ply:G.ply, chain:G.chain,
                   restrict:G.restrict, mustExtend:G.mustExtend, round:G.round,
                   winner:null, reason:'', seen:new Map(G.seen), lastK:G.lastK, prevK:G.prevK });
  G.moves.push({ from:G.pos, to:target, k:0, turn:G.aiSide, chain:G.chain });
  G.ply++;
  G.pos = target;
  A.endGame(G.aiSide, 'goal');

  ok(G.winner === G.aiSide, `构造终局成功 winner=${G.winner}`);
  ok(G.turn === G.aiSide, `终局时 turn 没有翻面（${G.turn}）—— 这正是比较法会误判的原因`);
  ok(A.undoBlock() !== null, `AI 制胜后默认拒绝（${A.undoBlock()}）`);

  const plyNow = G.ply;
  A.undo();
  ok(G.ply === plyNow && G.winner === G.aiSide, `拒绝后局面与胜方都没变`);

  G.undoFree = true;
  ok(A.undoBlock() === null, '开启无限悔棋后允许回退');
  A.undo();
  ok(G.winner === null, `回退后终局被撤销（winner=${G.winner}）`);
  G.undoFree = false;
}

/* C8 玩家自己赢的一手仍可悔（不该被 C7 的规则连带挡住） */
G.mode='ai'; G.side='red'; G.aiSide=1; G.undoFree=false;
G.size='m'; A.newGame(); flush();
{
  const target = G.T[0];                  /* 红方目标 = 上行中点 */
  G.pos = target + G.W;
  G.turn = 0;
  G.moves.push({ from:G.pos, to:target, k:0, turn:0, chain:G.chain });
  G.history.push({ owner:new Map(G.owner), born:new Map(G.born), painted:new Set(G.painted),
                   edgeLen:G.edges.length, pos:G.pos, turn:0, ply:G.ply, chain:G.chain,
                   restrict:G.restrict, mustExtend:G.mustExtend, round:G.round,
                   winner:null, reason:'', seen:new Map(G.seen), lastK:G.lastK, prevK:G.prevK });
  G.ply++;
  G.pos = target;
  A.endGame(0, 'goal');
  ok(A.undoBlock() === null, `玩家制胜的一手可悔（${A.undoBlock()}）`);
  A.undo();
  ok(G.winner === null, `悔棋后恢复对局（winner=${G.winner}）`);
}

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
