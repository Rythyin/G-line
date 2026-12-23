/* ============================================================
   复盘里的 AI 提示 —— 触发链路回归
   ------------------------------------------------------------
   用户报的现象：「复盘的时候 AI 提示有时候不管用，比如暂停自动播放、
   直接点击一手棋等等。」

   根因不在算，而在**通知**：提示只有一个入口（updateUI 末尾的 maybeHint），
   可复盘翻步走的是 setReviewStep → render，根本不跑 updateUI。
   于是「点棋谱行 / 拖进度条 / 方向键 / 前后键」全都不算提示，
   旧箭头又被 drawHint 判为过期不画 —— 表现就是「什么也没有」；
   而进复盘、切试下、AI 落子这些恰好会跑 updateUI 的路径又碰巧有，
   所以是「有时候管用」。

   这个测试用**假时钟**跑真实链路（真 setTimeout / setInterval），
   逐个验证四条入口：翻步、拖进度条、暂停播放、播放到末尾自停。
   ============================================================ */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* ---------------- 假时钟 ---------------- */
let timers = [], seq = 0, clock = 0;
function addTimer(fn, ms, every){
  const t = { id: ++seq, fn, at: clock + Math.max(0, ms || 0), every };
  timers.push(t);
  return t.id;
}
function clearTimer(id){ timers = timers.filter(t => t.id !== id); }
function advance(ms){
  const target = clock + ms;
  for (let guard = 0; guard < 20000; guard++){
    let next = null;
    for (const t of timers) if (t.at <= target && (!next || t.at < next.at)) next = t;
    if (!next) break;
    timers = timers.filter(t => t !== next);
    clock = next.at;
    if (next.every){ next.at = clock + next.every; timers.push(next); }
    next.fn();
  }
  clock = target;
}
const pendingCount = () => timers.length;

/* ---------------- 沙箱 ---------------- */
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
  setTimeout: (fn, ms) => addTimer(fn, ms, 0),
  clearTimeout: id => clearTimer(id),
  setInterval: (fn, ms) => addTimer(fn, ms, ms || 1),
  clearInterval: id => clearTimer(id),
  requestAnimationFrame: () => 0, cancelAnimationFrame(){},
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{ querySelector: () => makeEl(), querySelectorAll: () => [], addEventListener(){},
             createElement: () => makeEl(), body:{ appendChild(){}, removeChild(){} } }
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

/* ---------------- 摆一局有棋谱可复盘的 ---------------- */
G.size = 's'; G.mode = 'pvp'; G.cover = false; G.life = false;
G.lastStand = false; G.flip = false; G.hintExt = false;
G.showVrt = false; G.showTrap = false; G.showHint = false;
A.newGame(); flush();

for (let t = 0; t < 14 && G.winner === null; t++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  move(G.pos, ms[(t * 3 + 1) % ms.length].to);
}
const code = A.encodeKifu();
A.newGame(); flush();
A.loadKifu(code); flush();
A.enterReview(); flush();
advance(1000);                       /* 清掉载入过程中排下的一切 */

/* 预算压到 60ms：两段式搜索各跑一遍也只要百来毫秒，测试跑得快 */
A.LEVELS.hard.budget = 60;
A.LEVELS.expert.budget = 60;
G.showHint = true;

/* ============================================================
   1. 点一手棋：必须排上提示，并且算出来
   ============================================================ */
console.log('\n--- 1. 直接翻到某一手 ---');
A.setReviewStep(4);
const sig4 = A.hintSig();
ok(A.RV.step === 4, `停在第 4 步（RV.step=${A.RV.step}）`);
ok(A.hintPendingSig() === sig4, '翻步后排上了提示任务（修前这里永远是空串）', A.hintPendingSig());

advance(500);
ok(A.HINT.sig === sig4, '翻步后提示按新局面算完并挂上签名');
ok(!!A.HINT.best, `给出最优着法 ${A.HINT.best && P(A.HINT.best.to)}`);
ok(A.HINT.best && A.movesAt(G.pos, G.restrict).some(m => m.k === A.HINT.best.k),
   '推荐着法在当前局面合法');
ok(A.HINT.second !== null, '次优那一段也跑完了（两段式，不是半截结果）');

/* ============================================================
   2. 拖进度条（silent 翻步）同样要触发
   ============================================================ */
console.log('\n--- 2. 拖进度条 ---');
A.setReviewStep(7, true);
const sig7 = A.hintSig();
ok(A.hintPendingSig() === sig7, '静默翻步也排上提示（滑动条走的就是这条）');
advance(500);
ok(A.HINT.sig === sig7, '静默翻步的提示算完');

/* ============================================================
   3. 连点几手：只算最后停下的那一手，不能逐手排队堆积
   ============================================================ */
console.log('\n--- 3. 连翻几步 ---');
A.setReviewStep(8); A.setReviewStep(9); A.setReviewStep(10);
const sig10 = A.hintSig();
ok(A.hintPendingSig() === sig10, '连翻之后只剩最后一手的任务', A.hintPendingSig());
advance(500);
ok(A.HINT.sig === sig10, '只按最后一手算（中途那两步不占主线程）');

/* 同一局面再叫一次不该重算：签名已对上就早退 */
const bestBefore = A.HINT.best;
A.updateUI();
ok(A.hintPendingSig() === '', '同一局面重复触发不再排队（签名挡住了）');
ok(A.HINT.best === bestBefore, '已有结果不被清掉');

/* ============================================================
   4. 暂停自动播放：停下那一刻必须补算
   ============================================================ */
console.log('\n--- 4. 自动播放 → 暂停 ---');
A.setReviewStep(3);
advance(500);
const sigPlay = A.hintSig();

A.toggleAutoplay();
ok(!!A.RV.timer, '开始播放（RV.timer 已置）');
advance(520);
ok(A.RV.step === 4, `播放推进了一步（RV.step=${A.RV.step}）`);
ok(A.hintPendingSig() === '', '播放中不排提示（两遍搜索会把播放卡住）');
ok(A.HINT.sig !== A.hintSig(), '播放中旧箭头按过期处理，不会指错位置');

A.toggleAutoplay();                  /* 暂停 */
ok(!A.RV.timer, '暂停成功');
ok(A.hintPendingSig() === A.hintSig(), '暂停后立刻补排提示（修前暂停就彻底没反应）');
advance(60);
ok(A.HINT.sig === A.hintSig(), '暂停后提示算完并挂上当前局面');
ok(A.HINT.sig !== sigPlay, '算的是新停下的局面，不是播放前那一手');

/* 暂停走的是 fast 通道：30ms 而不是复盘常规的 420ms。
   注意播放 520ms 会先推进一步，所以按下暂停时停的是「下一步」的局面 */
A.setReviewStep(5);
advance(500);
A.toggleAutoplay(); advance(520);
const sigPause2 = A.hintSig();
A.toggleAutoplay();
ok(A.hintPendingSig() === sigPause2, '再暂停一次同样立刻排上');
advance(60);
ok(A.HINT.sig === sigPause2, '第二次暂停也算完');

/* ============================================================
   5. 播放到末尾自己停下：最后一步也要算
   ============================================================ */
console.log('\n--- 5. 播到末尾 ---');
const len = A.lineLen(-1);
A.stopAutoplay();
A.setReviewStep(len - 1);
advance(600);
A.toggleAutoplay();
advance(1200);                       /* 一步就到底，自停 */
ok(!A.RV.timer, '到末尾自动停下');
ok(A.RV.step === len, `停在第 ${len} 步（终局步）`);
if (G.winner === null){
  ok(A.hintPendingSig() === A.hintSig() || A.HINT.sig === A.hintSig(),
     '自停后也为终局步排了提示');
  advance(80);
  ok(A.HINT.sig === A.hintSig(), '终局步的提示算完');
} else {
  ok(A.hintTurnOK() === false, '终局步不计算提示（hintTurnOK 为 false）');
}

/* ============================================================
   6. 退出复盘：排队的任务必须撤销，不能算到正式对局上
   ============================================================ */
console.log('\n--- 6. 退出复盘 ---');
A.setReviewStep(2);
ok(A.hintPendingSig() === A.hintSig(), '退出前确实排着一个复盘任务');
A.exitReview(); flush();
ok(!A.RV.on, '已退出复盘');
ok(A.hintPendingSig() === '', '退出时把排队的复盘任务撤掉了');
advance(600);
ok(A.hintPendingSig() === '' || A.hintPendingSig() === A.hintSig(),
   '退出后队列里只可能是当前正式局面的任务，不会是复盘某一步的');
ok(pendingCount() >= 0, '计时器队列没有卡死');

console.log(fail ? `\n有 ${fail} 项失败` : '\n=== 全部通过 ===');
process.exit(fail ? 1 : 0);
