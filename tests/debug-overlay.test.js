/* ============================================================
   调试叠加 + AI 提示 —— 回归测试
   ------------------------------------------------------------
   覆盖从 G-line - compute 移植过来的三件东西：
     1) 胜利路线表（VRT）：表内点就是「轮到这一方、棋子在这里能一路
        冲进目标」的位置；开局每方 3 个点，都在目标的三个内邻点上。
     2) 陷阱 / 割（桥）：只做冒烟 + 关键不变式 —— 报出来的每条桥，
        占掉之后该点必须真的变成真陷阱（不许近似、不许多报）。
     3) AI 提示：两段式（最优 / 排掉最优重搜）。复盘里也要能算，
        而且算的是「当前盘面轮到的那一方」。

   注意：那边的最高档叫「专家」，这边的最高档是「困难」（新引擎）。
   提示走最高档 expert，预算取 LEVELS.expert；测试里把它压到 120ms 提速。
   ============================================================ */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
let js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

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
    addEventListener(){}, setAttribute(){}, getAttribute(){ return null; },
    getBoundingClientRect(){ return {left:0,top:0,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600,
    textContent:'', innerHTML:'', title:'', disabled:false,
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; }
  };
}
const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, requestAnimationFrame: () => 0, cancelAnimationFrame(){},
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{ querySelector:() => makeEl(), querySelectorAll:() => [], addEventListener(){},
             createElement:() => makeEl(), body:{ appendChild(){}, removeChild(){} } }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline;
const G = A.G;

let fail = 0;
const ok = (c, m, extra) => {
  console.log((c ? 'PASS  ' : 'FAIL  ') + m + (extra !== undefined ? '  → ' + extra : ''));
  if (!c) fail++;
};
const P = i => '(' + (i % G.W) + ',' + ((i / G.W) | 0) + ')';

function flush(){
  let n = 0;
  while (G.pending && n < 6000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p(); n++;
  }
  G.anim = null;
}
function move(f, t){ G.pos = f; A.applyMove(t); flush(); }

/* 小棋盘、双人同屏：不受 AI 回合限制，方便摆局 */
G.size = 's'; G.mode = 'pvp'; G.cover = false; G.life = false;
G.lastStand = false; G.flip = false; G.hintExt = false;
G.showVrt = false; G.showTrap = false; G.showHint = false;
A.newGame(); flush();

/* ============================================================
   1. 胜利路线表
   ============================================================ */
console.log('\n--- 1. 胜利路线表 ---');
const Wd = G.W, Ht = G.H, N = G.N, midC = (Wd - 1) >> 1;

let d0 = A.computeVRT(G.owner, 0);
let d1 = A.computeVRT(G.owner, 1);
ok(d0.length === N && d1.length === N, `表长度 = N (${d0.length})`);

function tableSize(d){ let n = 0; for (let i=0;i<d.length;i++) if (d[i] > 0) n++; return n; }
ok(tableSize(d0) === 3, `开局红方表 3 点（实际 ${tableSize(d0)}）`);
ok(tableSize(d1) === 3, `开局蓝方表 3 点（实际 ${tableSize(d1)}）`);

const y = v => (v / Wd) | 0;
const redOK = [[midC-1,1],[midC,1],[midC+1,1]].every(([x,yy]) => d0[yy*Wd+x] === 1);
const blueOK = [[midC-1,Ht-2],[midC,Ht-2],[midC+1,Ht-2]].every(([x,yy]) => d1[yy*Wd+x] === 1);
ok(redOK, '红方开局表 = 目标上行中点的三个内邻点');
ok(blueOK, '蓝方开局表 = 目标下行中点的三个内邻点');
ok(d0[G.T[1]] <= 0 && d1[G.T[0]] <= 0, '对方中点（自杀格）不进自己的表');
ok(d0[G.pos] <= 0 && d1[G.pos] <= 0, '棋盘中心不在任何一方的开局表内');

/* 走十手，表应当只增不减（边被占只会挡路，但已入表的点不会掉出去？）
   实际上会掉：新边可能拆掉某条链。所以这里只验证「合法尺寸 + 单调层的语义」：
   dist=1 的点必须都能一手进目标，且那条边空着。 */
for (let t=0;t<10 && G.winner===null;t++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  move(G.pos, ms[(t*3) % ms.length].to);
}
d0 = A.computeVRT(G.owner, 0);
d1 = A.computeVRT(G.owner, 1);
let bad = 0;
for (let v=0;v<N;v++){
  if (d0[v] !== 1) continue;
  const vx = v % Wd, vy = y(v);
  const tx = G.T[0] % Wd, ty = y(G.T[0]);
  const adj = Math.abs(vx-tx) <= 1 && Math.abs(vy-ty) <= 1 && !(vx===tx && vy===ty);
  if (!adj) bad++;
  const k = v < G.T[0] ? v*N + G.T[0] : G.T[0]*N + v;
  if (G.owner.has(k)) bad++;
}
ok(bad === 0, `dist=1 的每个点都邻接目标且边空着（违例 ${bad}）`);

/* ============================================================
   2. 陷阱 / 割（桥）
   ============================================================ */
console.log('\n--- 2. 陷阱与桥 ---');
const tm = A.trapPointMap();
ok(tm && Array.isArray(tm.rAdded) && Array.isArray(tm.bAdded), 'trapPointMap 返回新增点数组');
ok(Array.isArray(tm.rTraps) && Array.isArray(tm.bTraps), 'trapPointMap 返回陷阱点数组');
ok(typeof tm.cut === 'boolean', 'trapPointMap 如实报告是否超时截断');

/* 关键不变式：每条报出来的桥，占掉之后该点必须真的变真陷阱。
   桥（cw=1 的准陷阱）在开局附近通常一个都没有，所以往后走一段再找；
   找不到就如实跳过 —— 不能拿「空集合」冒充通过。 */
let bm = A.bridgePointMap();
let scanPly = 0;
while (bm.r.length + bm.b.length === 0 && G.winner === null && scanPly < 60){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  move(G.pos, ms[(scanPly*5+2) % ms.length].to);
  scanPly++;
  if (scanPly % 3 === 0){
    A.trapPointMap();                 /* 让缓存按新盘面失效 */
    bm = A.bridgePointMap();
  }
}
let bridgeChecked = 0, bridgeBad = 0;
const allBridgePts = bm.r.concat(bm.b);
for (const pt of allBridgePts.slice(0, 3)){
  for (const k of pt.cuts.slice(0, 3)){
    const old = G.owner.get(k);
    G.owner.set(k, G.turn);
    const isTrap = A.vrtIsTrapExact(G.owner, pt.v, G.turn, undefined, 14);
    if (old === undefined) G.owner.delete(k); else G.owner.set(k, old);
    bridgeChecked++;
    if (!isTrap) bridgeBad++;
  }
}
if (allBridgePts.length){
  ok(allBridgePts.length > 0, `第 ${scanPly} 手后找到 ${allBridgePts.length} 个准陷阱点`);
  ok(bridgeBad === 0, `桥都是真桥：占掉后必成陷阱（检查 ${bridgeChecked} 条，违例 ${bridgeBad}）`);
} else {
  console.log(`SKIP  第 ${scanPly} 手内没有 cw=1 的准陷阱，桥不变式留待真实棋谱验证`);
}

/* 假陷阱：快版把「有逃路」判成陷阱的已知反例不在本盘，这里只验证
   真陷阱判定不会把边界点算进来（落到边界必然触发，停不住）。 */
let edgeTrap = 0;
for (const v of tm.rTraps.concat(tm.bTraps)) if (A.vrtIsBoundary(v)) edgeTrap++;
ok(edgeTrap === 0, `陷阱点里没有边界点（违例 ${edgeTrap}）`);

/* ============================================================
   3. AI 提示（最优 / 次优）
   ============================================================ */
console.log('\n--- 3. AI 提示 ---');
const oldBudget = A.LEVELS.hard.budget;
const oldExpertBudget = A.LEVELS.expert.budget;
A.LEVELS.hard.budget = 120;
A.LEVELS.expert.budget = 120;

/* 桥扫描可能已经把上一局走到终局；提示要在「还有着法」的局面测 */
G.size = 's'; G.mode = 'pvp';
A.newGame(); flush();
for (let t=0;t<6 && G.winner===null;t++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  move(G.pos, ms[(t*2+1) % ms.length].to);
}
ok(G.winner === null, '提示测试局面尚未终局');

G.showHint = true;
A.updateUI();

const sig = A.hintSig();
A.computeHint(sig);
const H = A.HINT;

ok(H.sig === sig, '提示结果挂到当前局面签名上');
ok(H.best && typeof H.best.to === 'number', `第一段给出最优着法 ${H.best && P(H.best.to)}`);
const msNow = A.movesAt(G.pos, G.restrict);
ok(H.best && msNow.some(m => m.k === H.best.k), '最优着法在合法着法里');
ok(H.depth >= 1, `搜索到深度 ${H.depth}`);
ok(H.best && H.best.to !== G.T[1-G.turn], '没有推荐自杀步');

/* 第二段：把最优那一手真排掉再搜（提示内部会把档位临时切到专家） */
if (H.best){
  const keepDiff = G.diff;
  G.diff = 'hard';
  A.setThinkExclude(new Set([H.best.k]));
  const second = A.aiThink();
  A.setThinkExclude(null);
  G.diff = keepDiff;
  ok(!second || second.k !== H.best.k, '次优 ≠ 最优（排除集生效）');
  ok(!second || msNow.some(m => m.k === second.k), '次优也是合法着法');
} else {
  ok(false, '第一段没有结果，第二段无法验证');
}

/* 关掉开关：结果必须整份作废，不能留在盘面上 */
G.showHint = false;
A.HINT.sig = '';
A.updateUI();
ok(A.HINT.sig === '', '关闭提示后结果作废');

/* ============================================================
   4. 复盘里的提示：轮到谁就给谁算
   ============================================================ */
console.log('\n--- 4. 复盘提示 ---');
const code = A.encodeKifu();
A.newGame(); flush();
A.loadKifu(code); flush();
A.enterReview(); flush();
A.setReviewStep(5); flush();

ok(A.RV.on && A.RV.step === 5, `进入复盘并停在第 5 步（RV.step=${A.RV.step}）`);
ok(A.hintTurnOK() === true, '复盘里 hintTurnOK 不看执子方，按当前手番');
G.showHint = true;
const sig2 = A.hintSig();
A.computeHint(sig2);
ok(A.HINT.sig === sig2, '复盘里提示也挂上签名');
ok(A.HINT.best && A.movesAt(G.pos, G.restrict).some(m => m.k === A.HINT.best.k),
   `复盘第 5 步给出合法着法 ${A.HINT.best && P(A.HINT.best.to)}`);
ok(A.hintSig().indexOf('rv' + (G.navB + ':' + A.RV.step)) > 0, '签名包含「哪条线的第几步」');

/* 复盘里翻步：签名必须变化，旧箭头不能留在新局面上 */
const sig3Before = A.hintSig();
A.setReviewStep(6); flush();
ok(A.hintSig() !== sig3Before, '翻步后签名变化（旧提示不会画错位置）');

/* 终局步没有着法可提示：hintTurnOK 只在 winner 非空时为 false */
A.setReviewStep(A.lineLen(-1)); flush();
if (G.winner !== null){
  ok(A.hintTurnOK() === false, '复盘终局步不再计算提示');
} else {
  console.log('SKIP  这盘棋还没到终局，终局提示分支留待终局棋谱验证');
}

A.exitReview(); flush();
A.LEVELS.hard.budget = oldBudget;
A.LEVELS.expert.budget = oldExpertBudget;
G.showHint = false;

/* ============================================================
   5. 渲染冒烟：三个开关全开也不能抛异常
   ============================================================ */
console.log('\n--- 5. 渲染冒烟 ---');
G.size = 's'; G.mode = 'pvp';
A.newGame(); flush();
for (let t=0;t<8 && G.winner===null;t++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  move(G.pos, ms[t % ms.length].to);
}
G.showVrt = true; G.showTrap = true; G.showHint = false;
let threw = null;
try { A.render(sb.performance.now()); } catch(e){ threw = e; }
ok(threw === null, 'VRT + 陷阱层渲染无异常', threw && threw.message);
G.showVrt = false; G.showTrap = false;

console.log(fail ? `\n有 ${fail} 项失败` : '\n=== 全部通过 ===');
process.exit(fail ? 1 : 0);
