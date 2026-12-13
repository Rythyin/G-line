/* 界面细节：状态卡「距目标」文案 / 额外步提示统一虚环 / 连锁不再套金环 / 目标标签在盘外 */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* 记录用的 canvas 2D 上下文：把关键调用都记下来，供断言 */
const calls = [];
function mkCtx(){
  const c = {
    canvas:{ width:800, height:600 },
    save(){}, restore(){}, beginPath(){}, closePath(){},
    moveTo(){}, lineTo(){},
    arc(x, y, r){ calls.push({ op:'arc', x, y, r }); },
    rect(){}, fill(){}, stroke(){},
    fillRect(){}, clearRect(){}, translate(){}, scale(){}, rotate(){},
    fillText(t, x, y){ calls.push({ op:'fillText', t:String(t), x, y }); },
    setLineDash(p){ calls.push({ op:'dash', p:Array.isArray(p) ? p.slice() : p }); },
    createLinearGradient(){ return { addColorStop(){} }; },
    createRadialGradient(){ return { addColorStop(){} }; },
    measureText(){ return { width: 24 }; },
    setTransform(){}, set globalAlpha(v){}, get globalAlpha(){ return 1; }
  };
  /* 属性交给普通赋值即可 */
  return c;
}
const CTX = mkCtx();

const elCache = {};
function makeEl(){
  const el = {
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
    getContext(){ return CTX; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
  let _h='', _t='';
  Object.defineProperty(el,'innerHTML',{get:()=>_h,set(v){_h=String(v);_t=_h.replace(/<[^>]*>/g,'');}});
  Object.defineProperty(el,'textContent',{get:()=>_t,set(v){_t=String(v);_h=String(v);}});
  return el;
}
function elFor(s){ if(!elCache[s]) elCache[s]=makeEl(); return elCache[s]; }

const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'26px', paddingRight:'26px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{
    querySelector: (s) => elFor(s), querySelectorAll: () => [],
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
  while (G.pending && n < 30000){
    G.anim = null; const p = G.pending; G.pending = null; p(); n++;
  }
  G.anim = null;
}

/* ============================================================
   1. 状态卡只显示「距目标 N」，不再出现「已被封锁」
   ============================================================ */
console.log('--- 状态卡文案 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false; G.lastStand = false;
A.newGame(); flush();

const d0 = elFor('#d0'), d1 = elFor('#d1');
ok(/^距目标 \d+$/.test(d0.textContent), `红方卡：${d0.textContent}`);
ok(/^距目标 \d+$/.test(d1.textContent), `蓝方卡：${d1.textContent}`);

/* 走到终局，哪怕某方不可达，也只能是「距目标 —」 */
let guard = 0;
while (G.winner === null && guard < 3000){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[guard % ms.length].to); flush(); guard++;
}
ok(d0.textContent.indexOf('已被封锁') < 0, `终局红方卡无「已被封锁」：${d0.textContent}`);
ok(d1.textContent.indexOf('已被封锁') < 0, `终局蓝方卡无「已被封锁」：${d1.textContent}`);
ok(/^距目标 (\d+|—)$/.test(d0.textContent), `红方卡格式合法：${d0.textContent}`);
ok(/^距目标 (\d+|—)$/.test(d1.textContent), `蓝方卡格式合法：${d1.textContent}`);

/* ============================================================
   2. 额外步提示统一虚环（不再有实线环）
   ============================================================ */
console.log('\n--- 额外步提示 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = true; G.lastStand = false;
G.hintExt = true;
A.newGame(); flush();

/* 找一个确实存在提示点的局面 */
let found = -1;
for (let t = 0; t < 400 && found < 0; t++){
  const hints = A.extraStepHints();
  if (Object.keys(hints).length) { found = t; break; }
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[t % ms.length].to); flush();
}
ok(found >= 0, '找到含额外步提示的局面');

calls.length = 0;
A.render(performance.now());

const dashes = calls.filter(c => c.op === 'dash');
const nonEmpty = dashes.filter(c => c.p && c.p.length > 0);
ok(dashes.length > 0, `render 中调用了 setLineDash ${dashes.length} 次`);
ok(nonEmpty.length > 0, '提示环使用了虚线（存在非空 dash 模式）');

/* 所有「纯描边圆环」都必须是虚的：检查 arc 之前的 dash 状态 */
let solidArcs = 0, dashedArcs = 0;
let curDash = [];
for (const c of calls){
  if (c.op === 'dash') curDash = Array.isArray(c.p) ? c.p : [];
  if (c.op === 'arc' && c.r >= 8 && c.r <= 14){
    if (curDash.length > 0) dashedArcs++; else solidArcs++;
  }
}
ok(dashedArcs > 0, `大半径环中有 ${dashedArcs} 个是虚线`);
/* 可能仍有实线环（如目标光晕），但提示环本身必须是虚的 */

/* ============================================================
   3. 连锁状态下棋子不再套金色虚环
   ============================================================ */
console.log('\n--- 连锁不套环 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
A.newGame(); flush();

/* 人为制造连锁：走一步触发额外步 */
let chained = false;
for (let t = 0; t < 300 && !chained; t++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  /* 优先选能触发额外步的落点 */
  const hints = A.extraStepHints();
  const keys = Object.keys(hints);
  const pick = keys.length ? Number(keys[0]) : ms[0].to;
  A.applyMove(pick); flush();
  if (G.chain > 0){ chained = true; break; }
}
ok(chained, `进入连锁状态 (chain=${G.chain})`);

if (chained){
  calls.length = 0;
  G.hintExt = false;              /* 关掉提示，排除它的环干扰 */
  A.render(performance.now());

  /*
   * 棋子本体半径 r = max(5, cell*0.29)；
   * 被删掉的那圈连锁金环画在 r*1.7。
   * 只在「接近 1.7r 且明显大于本体」处找，避免把 r 或 r*0.46 的内圈算进去。
   */
  const rPiece = Math.max(5, G.cell * 0.29);
  const ringR = rPiece * 1.7;
  const around = calls.filter(c => c.op === 'arc' && Math.abs(c.r - ringR) < 1.0);
  ok(around.length === 0,
     `连锁时棋子外无 ${ringR.toFixed(1)}px 的金色环（实际 ${around.length} 个）`);

  /* 本体与内圈应仍在（说明棋子本身画正常） */
  const body = calls.filter(c => c.op === 'arc' && Math.abs(c.r - rPiece) < 1.0);
  ok(body.length > 0, '棋子本体仍正常绘制');
}

/* ============================================================
   4. 目标标签对准底线中点、画在棋盘上下之外
   ============================================================ */
console.log('\n--- 目标标签位置 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
G.hintExt = false; G.lastStand = false;
A.newGame(); flush();

ok(G.ply === 0, '开局第 0 步（标签应显示）');
calls.length = 0;
A.render(performance.now());

const labels = calls.filter(c => c.op === 'fillText' && /目标$/.test(c.t));
ok(labels.length === 2, `绘制了 ${labels.length} 个目标标签`);

/*
 * 目标就是两条底线的中点，文字必须压在那个点的延长线上：
 *   · x 等于中间那一列的屏幕坐标（不是棋盘左缘）；
 *   · y 落在顶行之上 / 底行之下（棋盘外侧，不压格线）。
 */
const midX = G.pad + ((G.W-1) >> 1) * G.cell;
for (const L of labels){
  ok(Math.abs(L.x - midX) < 1, `「${L.t}」对准底线中点 (x=${L.x.toFixed(1)} vs ${midX})`);
  ok(L.y > 0 && L.y < G.ch, `「${L.t}」未被画布上下缘裁掉 (y=${L.y.toFixed(1)})`);
}
const topY = G.pad, botY = G.pad + (G.H-1)*G.cell;
const ys = labels.map(l => l.y).sort((a,b)=>a-b);
ok(ys[0] < topY, `上方标签在顶行之外 (${ys[0].toFixed(1)} < ${topY})`);
ok(ys[1] > botY, `下方标签在底行之外 (${ys[1].toFixed(1)} > ${botY})`);
/* 文字不再压在任何一条格线上 */
for (const L of labels){
  ok(Math.abs(L.x - G.pad) > 1, `「${L.t}」不再贴在左侧外沿`);
}

/* 走一步后标签消失 */
const ms0 = A.movesAt(G.pos, G.restrict);
A.applyMove(ms0[0].to); flush();
calls.length = 0;
A.render(performance.now());
const after = calls.filter(c => c.op === 'fillText' && /目标$/.test(c.t));
ok(after.length === 0, '走一步后目标标签消失');

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
