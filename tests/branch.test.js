/* G-LINE 复盘分支（试下）测试：分支新建 / 续写 / 截断 / 删除 / 棋谱码往返 / 主线不受影响 */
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
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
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

const A = sb.window.__gline;
const G = A.G;

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };
const XY = (x,y) => y*G.W + x;
const CX = () => (G.W-1) >> 1;
const CY = () => (G.H-1) >> 1;
const CENTER = () => CY()*G.W + CX();
const P = i => `(${i % G.W},${(i / G.W)|0})`;

function flush(){
  let n = 0;
  while (G.pending && n < 6000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p(); n++;
  }
  G.anim = null;
}

/* 走一条确定性的主线 */
function playMain(n){
  G.size='m'; G.mode='pvp'; G.cover=false; G.life=false;
  A.newGame();
  let k = 0;
  while (G.winner === null && k < n){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    // 优先往右下走，保证有路可走
    const pick = ms.find(m => m.to !== G.T[1-G.turn]) || ms[0];
    A.applyMove(pick.to); flush(); k++;
  }
  return k;
}

/* ============================================================
   1. 主线本身
   ============================================================ */
const mainLen = playMain(12);
ok(mainLen > 3, `主线走出 ${mainLen} 步`);
ok(G.branches.length === 0, '尚未有分支');

/* ============================================================
   2. 进入复盘，在中途开分支
   ============================================================ */
A.enterReview();
ok(A.RV.on === true, '进入复盘');
ok(G.navB === -1, '默认在主线');

const splitAt = 5;
A.setReviewStep(splitAt, true);
ok(A.RV.step === splitAt, `定位到主线第 ${splitAt} 步`);
const mainBefore = G.moves.map(m => m.from + '>' + m.to).join('|');
const posAtSplit = G.pos;

/* 开试下并在棋盘上落一子 → 应新建分支 */
G.trial = true;
const msTrial = A.movesAt(G.pos, G.restrict);
ok(msTrial.length > 0, '分叉点有合法走法');
const chosen = msTrial.find(m => m.to !== G.T[1-G.turn]) || msTrial[0];
A.placeTrialMove(chosen.to);

ok(G.branches.length === 1, `新建了 1 条分支（base=${G.branches[0].base}）`);
ok(G.branches[0].base === splitAt, `分支 base = ${G.branches[0].base}，正是分叉步`);
ok(G.navB === 0, '自动切到新分支');
ok(G.branches[0].moves.length === 1, '分支里有 1 手');
ok(A.RV.step === 1, '分支当前停在第 1 步');

/* 主线必须完全没被改动 */
const mainAfter = G.moves.map(m => m.from + '>' + m.to).join('|');
ok(mainAfter === mainBefore, '主线着法未被试下改动');
ok(G.moves.length === mainLen, `主线长度仍为 ${G.moves.length}`);

/* ============================================================
   3. 在分支上继续落子
   ============================================================ */
let extra = 0;
while (extra < 3 && G.winner === null){
  // 每写一手都要重新进试下态
  G.trial = true;
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  const mv = ms.find(m => m.to !== G.T[1-G.turn]) || ms[0];
  A.placeTrialMove(mv.to);
  extra++;
}
ok(G.branches[0].moves.length >= 2, `分支续写到 ${G.branches[0].moves.length} 手`);
ok(G.branches.length === 1, '仍是同一条分支（未新建第二条）');

/* ============================================================
   4. 回到分支中间改写 → 截断后续
   ============================================================ */
const bLenBefore = G.branches[0].moves.length;
A.setReviewLine(0, 1);
ok(G.navB === 0 && A.RV.step === 1, '回到分支第 1 步');
G.trial = true;
const ms2 = A.movesAt(G.pos, G.restrict);
const mv2 = ms2.find(m => m.to !== G.T[1-G.turn]) || ms2[0];
A.placeTrialMove(mv2.to);
ok(G.branches[0].moves.length === 2 && bLenBefore > 2,
   `在中途改写后分支被截断为 ${G.branches[0].moves.length} 手（原 ${bLenBefore}）`);

/* ============================================================
   5. 在主线另一端再开一条分支
   ============================================================ */
A.setReviewLine(-1, 3);
ok(G.navB === -1 && A.RV.step === 3, '切回主线第 3 步');
G.trial = true;
const ms3 = A.movesAt(G.pos, G.restrict);
if (ms3.length){
  const mv3 = ms3.find(m => m.to !== G.T[1-G.turn]) || ms3[0];
  A.placeTrialMove(mv3.to);
}
ok(G.branches.length === 2, `开了第 2 条分支（共 ${G.branches.length} 条）`);
ok(G.branches[1].base === 3, `第 2 条分支 base = ${G.branches[1].base}`);

/* ============================================================
   6. 棋谱码：分支可往返
   ============================================================ */
const code = A.encodeKifu();
const dec = A.decodeKifu(code);
ok(dec.moves.length === G.moves.length, `棋谱码主线步数一致 (${dec.moves.length})`);
ok(dec.branches.length === G.branches.length, `棋谱码含 ${dec.branches.length} 条分支`);
ok(dec.branches[0].base === G.branches[0].base, '分支 base 可还原');
ok(dec.branches[0].moves.length === G.branches[0].moves.length, '分支出手数可还原');
let bMatch = true;
for (let i = 0; i < G.branches.length; i++){
  const a = G.branches[i].moves.map(m => m.from + '>' + m.to).join('|');
  const b = dec.branches[i].moves.map(m => m.from + '>' + m.to).join('|');
  if (a !== b) bMatch = false;
}
ok(bMatch, '每条分支的着法逐步一致');

/* 载入后分支仍在 */
const okLoad = A.loadKifu(code);
ok(okLoad !== false, '载入含分支的棋谱成功');
ok(G.branches.length === dec.branches.length, `载入后分支数 = ${G.branches.length}`);

/* ============================================================
   7. 分支重放：分支点之前与主线一致
   ============================================================ */
A.setReviewLine(0, lineLenSafe(0));
function lineLenSafe(b){ return A.lineLen(b); }

/* 分支第 0 步（分支起点）应等于主线第 base 步的局面 */
const base = G.branches[0].base;
A.setReviewStep(0, true);           // 分支起点
const posBranch0 = G.pos, edgesBranch0 = G.owner.size;
A.setReviewLine(-1, base);          // 主线第 base 步
const posMainBase = G.pos, edgesMainBase = G.owner.size;
ok(posBranch0 === posMainBase && edgesBranch0 === edgesMainBase,
   '分支起点局面 == 主线分叉步局面');

/* ============================================================
   8. 删除分支
   ============================================================ */
A.setReviewLine(0, 1);
const before = G.branches.length;
A.resetTrial();
ok(G.branches.length === before - 1, `删除分支：${before} → ${G.branches.length}`);
ok(G.navB === -1, '删除后回到主线');

console.log('\n=== ' + (fail ? `有 ${fail} 项失败` : '全部通过') + ' ===');
process.exit(fail ? 1 : 0);
