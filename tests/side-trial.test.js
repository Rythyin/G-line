/* 先后手 + 试下连下 功能测试 */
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
    textContent:'', innerHTML:'', title:'', disabled:false, value:'',
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
}
const store = {};
/* setTimeout 立即执行，以便观察 AI 是否会自动起手 */
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout(){}, setInterval: () => 0, clearInterval(){},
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

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };

function flush(){
  let n = 0;
  while (G.pending && n < 20000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p(); n++;
  }
  G.anim = null;
}

/* ============================================================
   1. 我方执红：AI 执蓝，红方先手
   ============================================================ */
console.log('--- 执红 ---');
G.mode = 'ai'; G.diff = 'simple'; G.size = 'm'; G.side = 'red';
A.newGame(); flush();

ok(G.aiSide === 1, `执红 → AI 执蓝 (aiSide=${G.aiSide})`);
ok(G.turn === 0, '红方先手');
ok(A.isHumanTurn() === true, '轮到人');
ok(G.moves.length === 0, 'AI 未抢走第一手');

A.applyMove(A.movesAt(G.pos, G.restrict)[0].to); flush();
ok(G.moves.length >= 2, `我方落子后 AI 应手，共 ${G.moves.length} 步`);

/* ============================================================
   2. 我方执蓝：AI 执红，且必须由 AI 开第一手
   ============================================================ */
console.log('\n--- 执蓝 ---');
G.side = 'blue';
A.newGame(); flush();

ok(G.aiSide === 0, `执蓝 → AI 执红 (aiSide=${G.aiSide})`);
ok(G.moves.length >= 1, `AI 已自动起手，当前 ${G.moves.length} 步`);
ok(G.turn === 1, '轮到蓝方（人）');
ok(A.isHumanTurn() === true, 'AI 走完后轮到人');

/* 人的回合不应再触发 AI */
const before = G.moves.length;
flush();
ok(G.moves.length === before, '人的回合 AI 不会抢走');

/* ============================================================
   3. 随机：多局统计应覆盖两侧
   ============================================================ */
console.log('\n--- 随机 ---');
G.side = 'random';
let redCount = 0, blueCount = 0;
for (let i = 0; i < 60; i++){
  A.newGame(); flush();
  if (G.aiSide === 0) redCount++; else blueCount++;
}
ok(redCount > 0 && blueCount > 0, `随机 60 局：AI 执红 ${redCount} 局，执蓝 ${blueCount} 局`);

/* 随机时每局只掷一次：同一局内 aiSide 不变 */
G.side = 'random';
A.newGame(); flush();
const side0 = G.aiSide;
let stable = true;
for (let i = 0; i < 6 && G.winner === null; i++){
  if (G.turn === G.aiSide){
    const m = A.aiThink();
    if (!m) break;
    A.applyMove(m.to); flush();
  } else {
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[0].to); flush();
  }
  if (G.aiSide !== side0) stable = false;
}
ok(stable, '同一局内 AI 阵营不会中途改变');

/* ============================================================
   4. 双人同屏不受执子设置影响
   ============================================================ */
console.log('\n--- 双人同屏 ---');
G.mode = 'pvp'; G.side = 'blue';
A.newGame(); flush();
ok(G.moves.length === 0, '双人同屏不会自动起手');
ok(G.turn === 0, '仍是红方先手');
ok(A.isHumanTurn() === true, '红方可落子');
A.applyMove(A.movesAt(G.pos, G.restrict)[0].to); flush();
ok(G.turn === 1 && A.isHumanTurn() === true, '蓝方也可直接落子（无人机介入）');

/* ============================================================
   5. 试下：可以连续落子
   ============================================================ */
console.log('\n--- 试下连下 ---');
G.mode = 'pvp'; G.size = 'm'; G.cover = false; G.life = false;
A.newGame(); flush();

/* 先走出几步主线 */
for (let i = 0; i < 8 && G.winner === null; i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[0].to); flush();
}
ok(G.moves.length >= 4, `主线 ${G.moves.length} 步`);

A.enterReview();
ok(A.RV.on === true, '进入复盘');
A.setReviewStep(3, true);
ok(A.RV.step === 3, '定位到第 3 步');

A.toggleTrial();
ok(G.trial === true, '试下已开启');

/* 连下 3 手，全程不关试下 */
let placed = 0;
for (let i = 0; i < 3; i++){
  if (G.winner !== null) break;
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  ok(G.trial === true, `第 ${i+1} 手前试下仍为开启`);
  A.placeTrialMove(ms[0].to);
  placed++;
  if (G.winner === null){
    ok(G.trial === true, `第 ${i+1} 手落下后试下保持开启（可连下）`);
  }
}
ok(placed === 3, `连续落了 ${placed} 手`);
ok(G.branches.length === 1, '全部写入同一条分支');
ok(G.branches[0].moves.length === 3, `分支长度 ${G.branches[0].moves.length}`);

/* 主线完全未受影响 */
ok(G.moves.length >= 4, `主线仍为 ${G.moves.length} 步（未被试下改动）`);

/* 关闭试下后不再接受落子 */
A.stopTrial();
ok(G.trial === false, '可主动关闭试下');

/* ============================================================
   6. 试下：拖动进度条后仍可继续落子（截断改走）
   ============================================================ */
console.log('\n--- 试下改走 ---');
A.setReviewLine(0, 1);
ok(A.RV.step === 1, '回到分支第 1 步');
A.toggleTrial();
ok(G.trial === true, '重新开启试下');
const ms2 = A.movesAt(G.pos, G.restrict);
if (ms2.length){
  A.placeTrialMove(ms2[0].to);
  ok(G.branches[0].moves.length === 2, `截断后分支为 ${G.branches[0].moves.length} 手`);
  ok(G.trial === true, '改写后试下仍开启');
}

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
