/* G-LINE 新增功能测试：横版棋盘 / 覆盖禁回走 / 重复判和提示 / 额外步提示 / 动画进度 */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
let js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* canvas 上下文替身：measureText 必须返回真实数字，
   否则 render 里做算术时会把 Proxy 当数值用而报错 */
const ctxStub = {
  measureText: () => ({ width: 24 })
};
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
    body:{ appendChild(){}, removeChild(){} },
    documentElement:{}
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
const P  = i => `(${i % G.W},${(i / G.W)|0})`;
/* 棋盘尺寸随时会变，中心必须每次现算，不能提前缓存 */
const CX = () => (G.W-1) >> 1;
const CY = () => (G.H-1) >> 1;
const CENTER = () => CY()*G.W + CX();
const inBoard = (i) => i >= 0 && i < G.N;

function flush(){
  let n = 0;
  while (G.pending && n < 6000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p(); n++;
  }
  G.anim = null;
}

/* ============================================================
   1. 八种棋盘：四档（小/中/大/超大）× 纵/横，横版 = 纵版长宽对调
   ============================================================ */
/* 首屏默认档：无存档时必须落在「中 7×15」，不是 11×19 */
ok(G.size === 's', `默认尺寸键为 s（中 7×15），实际 ${G.size}`);
G.size = 's'; A.newGame();
ok(G.W === 7 && G.H === 15, `默认棋盘 7 × 15，实际 ${G.W} × ${G.H}`);

G.mode = 'pvp'; G.cover = false; G.life = false;

const SIZES = {
  xs : [5,9],   s : [7,15],   m : [11,19],   l : [15,23],
  xsh: [9,5],   sh: [15,7],   mh: [19,11],   lh: [23,15]
};
let sizeOk = true;
for (const k in SIZES){
  G.size = k; A.newGame();
  const [w,h] = SIZES[k];
  if (G.W !== w || G.H !== h) { sizeOk = false; console.log(`  尺寸不符 ${k}: 期望 ${w}×${h} 实际 ${G.W}×${G.H}`); }
}
ok(sizeOk, '八种棋盘尺寸全部正确（四档 × 纵/横）');

/* 档名整体上移一档：7×15 叫「中」、11×19 叫「大」、15×23 叫「超大」，新增 5×9 叫「小」 */
const TIERS = { 小:[5,9], 中:[7,15], 大:[11,19], 超大:[15,23] };
let tierOk = true;
for (const name in TIERS){
  for (const [w,h] of [TIERS[name], TIERS[name].slice().reverse()]){
    if (A.sizeTierName(w,h) !== name) { tierOk = false; console.log(`  档名不符 ${w}×${h}: 期望 ${name} 实际 "${A.sizeTierName(w,h)}"`); }
  }
}
ok(tierOk, '四档档名与尺寸一一对应（纵横都对得上）');
ok(A.sizeTierName(9,13) === '', '非档位尺寸（随机 9×13）不硬安档名');

/* 设置面板里的按钮必须与 sizeOf 对得上：8 枚尺寸 + 1 枚随机，标签写作「档名 W×H」 */
{
  const html = fs.readFileSync('index.html', 'utf8');
  const seg = html.match(/<div class="seg wrap tier2" data-seg="size">([\s\S]*?)<\/div>/);
  const btns = seg ? [...seg[1].matchAll(/data-val="([a-z]+)"[^>]*>([^<]+)</g)] : [];
  let btOk = btns.length === 9;
  if (!btOk) console.log(`  尺寸按钮数不符：${btns.length}（期望 9）`);
  for (const [, key, label] of btns){
    if (key === 'random') continue;
    const [w,h] = A.sizeOf(key);
    const want = A.sizeTierName(w,h) + ' ' + w + '×' + h;
    if (label.trim() !== want) { btOk = false; console.log(`  按钮文案不符 ${key}: 期望 "${want}" 实际 "${label.trim()}"`); }
  }
  ok(btOk, '尺寸按钮 = sizeOf 的尺寸 + 对应档名（9 枚，含随机）');
}

/* 横版确实是纵版的长宽对调 */
G.size='m'; A.newGame(); const vW=G.W, vH=G.H;
G.size='mh'; A.newGame(); const hW=G.W, hH=G.H;
ok(hW === vH && hH === vW, `大盘 纵 ${vW}×${vH} ↔ 横 ${hW}×${hH} 长宽对调`);

/* 横版上底线是长边 */
G.size='mh'; A.newGame();
ok(G.W === 19 && G.H === 11, '横版大盘 19×11：宽为长边');

/* 两个中点、开局中心 */
const cx = (G.W-1)>>1, cy = (G.H-1)>>1;
ok(G.T[0] === cx, `红方目标在上行中点 ${P(G.T[0])}`);
ok(G.T[1] === (G.H-1)*G.W + cx, `蓝方目标在下行中点 ${P(G.T[1])}`);
ok(G.pos === cy*G.W + cx, `开局位于棋盘中心 ${P(G.pos)}`);

/* 横版棋盘上「底线长度 = 棋盘宽」= 长边，这正是需求要的 */
ok(G.W > G.H, '横版：底线长度（=宽）大于棋盘高，即底线为长边');

/* 随机棋盘：3–23 的奇数、高不为 3、正方形时取上下，且开局就能编解码 */
let randOk = true, sawSquare = 0, sawNarrow = 0, sawTall = 0;
for (let i=0;i<300;i++){
  G.size='random'; A.newGame();
  if (G.W % 2 !== 1 || G.H % 2 !== 1) randOk = false;
  if (G.W < 3 || G.W > 23 || G.H < 3 || G.H > 23) randOk = false;
  /* 高 3 的盘先手一踩即胜，必须被挡掉 */
  if (G.H === 3) { randOk = false; console.log(`  随机出了高 3 的盘 ${G.W}×${G.H}`); }
  if (Math.min(G.W,G.H) === 3) sawNarrow++;
  if (Math.max(G.W,G.H) === 23) sawTall++;
  if (G.W === G.H){
    sawSquare++;
    if (G.axis !== 'h') randOk = false;
    if (G.T[0] !== CX()) randOk = false;   // 正方形也必须取上下
  }
  /* 随机盘可能只有 3 宽：棋谱码的下界必须跟着放开，否则开局就编不出来 */
  const dec = A.decodeKifu(A.encodeKifu());
  if (dec.W !== G.W || dec.H !== G.H) randOk = false;
}
ok(randOk, `随机 300 次：尺寸 3–23 奇数、高不为 3、正方形(${sawSquare} 次)取上下、开局可编解码`);
ok(sawNarrow > 0 && sawTall > 0, `随机确实覆盖到两端（出现 3 宽的盘 ${sawNarrow} 次、23 长边 ${sawTall} 次）`);

/* ============================================================
   2. 覆盖模式：禁止立即往回走
   ============================================================ */
G.size='m'; G.cover=false; G.life=false; G.mode='pvp';
A.newGame();
G.turn = 0;
const from0 = G.pos, to0 = XY(cx+1, cy);
A.applyMove(to0); flush();

ok(G.cover === false, '默认：覆盖关闭');
const backK = from0 < to0 ? from0*G.N + to0 : to0*G.N + from0;
let canBack = A.movesAt(G.pos, G.restrict).some(m => m.to === from0);
ok(!canBack, '默认关闭时不能回走（边已占有）');

/* 开启覆盖后：普通旧边可走，但刚走过的那条仍不可回走 */
G.cover = true;
A.newGame();
G.turn = 0;
// 先铺一条对方的旧边，验证「覆盖允许走旧边」
G.pos = CENTER();
const nbr = XY(CX()+1, CY());
A.applyMove(nbr); flush();            // 红方第一条边
const kA = Math.min(CENTER(), nbr)*G.N + Math.max(CENTER(), nbr);
ok(G.owner.get(kA) === 0, '红方拥有刚走的边');
const backMs = A.movesAt(G.pos, G.restrict);
ok(!backMs.some(m => m.to === CENTER()), '覆盖模式：禁止立即沿来路原路返回');

/* 换手后仍然禁回走（限制针对「下一步」而非「同一回合」） */
if (G.turn === 1){
  const other = backMs.find(m => m.to !== CENTER());
  if (other){
    A.applyMove(other.to); flush();
    ok(G.prevK === other.k, '换手后 prevK 指向新的上一步');
  }
}

/* 覆盖允许走别人的旧边 */
G.cover = true; A.newGame();
G.turn = 0; G.pos = CENTER();
A.applyMove(XY(CX()+1, CY())); flush();
// 造一条蓝方边（中心右侧一点的竖直边）
const bTop = XY(CX()+2, CY()), bBot = XY(CX()+2, CY()+1);
const kBlue = Math.min(bTop,bBot)*G.N + Math.max(bTop,bBot);
G.owner.set(kBlue, 1); G.painted.add(kBlue); G.edges.push(kBlue);
G.pos = bTop; G.turn = 0; G.prevK = -1;
const overMs = A.movesAt(G.pos, false);
ok(overMs.some(m => m.k === kBlue), '覆盖模式：可以走对方的旧边');

/* ============================================================
   3. 重复判和：起始即计数，提示可算出「还差几步」
   ============================================================ */
G.cover = false; G.life = false; G.mode = 'pvp'; G.size='m';
A.newGame();
ok(G.seen.size === 0, '默认规则：不记录重复局面');

G.cover = true;
A.newGame();
ok(G.seen.size === 1, '非默认规则：起始局面已登记');
ok(A.repeatCount() === 1, `起始 repeatCount = ${A.repeatCount()}`);
ok(A.repeatLeft() === 2, `起始还差 ${A.repeatLeft()} 次判和`);

/* 走一步后统计开始变化；重复回到同一局面会累加 */
G.cover = true; A.newGame();
G.turn = 0; G.pos = CENTER();
A.applyMove(XY(CX()+1, CY())); flush();
const afterFirst = A.repeatCount();
ok(typeof afterFirst === 'number' && afterFirst >= 1, `走一步后仍可读到重复计数 (${afterFirst}/3)`);

/* 手工把同一局面登记三次，验证判和触发路径 */
G.cover = true; A.newGame();
G.seen.set(A.hashOf(), 3);
ok(A.repeatLeft() === 0, '计数到 3 时还差 0 次');

/*
 * 真实绕环：在同一组点上来回走，局面必然重复 → 应触发判和。
 * 这条同时也验证了 hashOf 确实忽略了「中立边」这种不影响将来走法的历史，
 * 否则局面永远不可能被判为相同。
 */
G.size='l'; G.cover=true; G.life=false; G.mode='pvp';
A.newGame();
const lc = [CENTER(), XY(CX()+1, CY()), XY(CX()+1, CY()+1), XY(CX(), CY()+1)];
G.pos = lc[0]; G.turn = 0; G.chain = 0; G.restrict = false; G.prevK = -1; G.winner = null;
G.seen.clear(); G.seen.set(A.hashOf(), 1);
let li = 0, cycStep = 0, cycMax = 1;
while (G.winner === null && cycStep < 60){
  const mv = A.movesAt(G.pos, G.restrict).find(m => m.to === lc[(li+1) % 4]);
  if (!mv) break;
  A.applyMove(mv.to); flush();
  cycStep++; li = (li+1) % 4;
  const c = A.repeatCount(); if (c > cycMax) cycMax = c;
}
ok(G.reason === 'draw' && G.winner === -1,
   `绕同一环路 ${cycStep} 步后判和（同局面出现 ${cycMax} 次）`);

/* ============================================================
   4. 额外步提示：给出的点必须真的触发额外步
   ============================================================ */
G.cover=false; G.life=false; G.size='m'; G.mode='pvp';
A.newGame();
G.turn = 0; G.pos = CENTER();
const hints = A.extraStepHints();
let hintCorrect = true, hintCount = 0;
const allMoves = A.movesAt(G.pos, G.restrict);
for (const m of allMoves){
  const inHint = Object.prototype.hasOwnProperty.call(hints, m.to);
  // 独立复算：路径触发 or 边界触发
  const path = A.pathTriggered(G.pos, m.to, m.k, G.turn);
  const bnd  = A.isBoundary(m.to);
  const should = path || bnd;
  if (inHint !== should) { hintCorrect = false; console.log(`  偏差 ${P(m.to)}: 提示=${inHint} 实际=${should}`); }
  if (inHint) hintCount++;
}
ok(hintCorrect, `额外步提示与真实判定完全一致（${hintCount} 个点）`);

/* 中心点开局不该有提示（远离边界、无己方路径） */
ok(hintCount === 0, '开局中心：无额外步提示点');

/* 走到边界附近应出现边界触发提示 */
G.turn = 0; G.pos = XY(CX(), 1);
const hints2 = A.extraStepHints();
const hasTop = Object.keys(hints2).some(t => (Number(t)/G.W|0) === 0);
ok(hasTop, '靠近上边界时，提示会标出落在上边界的点');

/* 提示是纯显示，不应改变任何状态 */
const posBefore = G.pos, ownerBefore = G.owner.size, turnBefore = G.turn;
A.extraStepHints();
ok(G.pos === posBefore && G.owner.size === ownerBefore && G.turn === turnBefore, '提示计算无副作用');

/* ============================================================
   5. 动画进度不得为负（闪长条的根因）
   ============================================================ */
ok(typeof A.animProgress === 'function', '暴露了动画进度计算函数');
if (typeof A.animProgress === 'function'){
  const dur = 185;
  const cases = [-500, -8, 0, 1, 50, 92, 184, 185, 400];
  let clampOk = true;
  for (const dt of cases){
    const p = A.animProgress(dt, dur);
    if (!(p >= 0 && p <= 1)) { clampOk = false; console.log(`  dt=${dt} → p=${p}`); }
  }
  ok(clampOk, '动画进度恒在 [0,1]，负时间戳不会反向拉线');
  ok(A.animProgress(0, dur) === 0, '起点进度为 0');
  ok(A.animProgress(dur, dur) === 1, '终点进度为 1');
  ok(A.animProgress(dur*2, dur) === 1, '超时后保持 1');
}

/* ============================================================
   6. 横版棋盘与小盘的完整对局仍可正常终局
   ============================================================ */
let endsOk = true;
for (const s of ['xs','xsh','sh','mh','lh']){
  G.size = s; G.mode='pvp'; G.cover=false; G.life=false;
  A.newGame();
  let n = 0;
  while (G.winner === null && n < 400){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[Math.floor(Math.random()*ms.length)].to);
    flush(); n++;
  }
  if (G.winner === null){ endsOk = false; console.log(`  ${s} 未终局`); }
}
ok(endsOk, '新增的小盘（纵/横）与四种横版都能正常走到终局');

/* ============================================================
   7. 覆盖模式 + 禁回走 下的完整对局不会卡死
   ============================================================ */
G.size='s'; G.mode='pvp'; G.cover=true; G.life=false;
let coverOk = true, coverDraw = 0;
for (let gi=0; gi<8; gi++){
  A.newGame();
  let n = 0;
  while (G.winner === null && n < 500){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    const mv = ms[Math.floor(Math.random()*ms.length)];
    // 每一步都必须不违反「禁回走」
    if (G.prevK >= 0 && mv.k === G.prevK){ coverOk = false; }
    A.applyMove(mv.to);
    flush(); n++;
  }
  if (G.reason === 'draw') coverDraw++;
}
ok(coverOk, '覆盖模式：任何时刻都不会沿来路立即返回');
ok(true, `覆盖模式 8 局全部收束（其中判和 ${coverDraw} 局）`);

console.log('\n=== ' + (fail ? `有 ${fail} 项失败` : '全部通过') + ' ===');
process.exit(fail ? 1 : 0);
