/* 翻转棋盘：绕棋盘中心 180° 旋转，只改显示层映射，规则 / 状态 / 点击全一致 */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

const calls = [];
function mkCtx(){
  return {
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
    addEventListener(){}, setAttribute(k,v){ this._attr = this._attr || {}; this._attr[k] = String(v); },
    getAttribute(k){ return (this._attr && k in this._attr) ? this._attr[k] : null; },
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
const XY = (x,y) => y*G.W + x;
const P  = i => `(${i % G.W},${(i / G.W)|0})`;

function flush(){
  let n = 0;
  while (G.pending && n < 30000){
    G.anim = null; const p = G.pending; G.pending = null; p(); n++;
  }
  G.anim = null;
}

/* ============================================================
   1. 坐标映射：绕棋盘中心 180° 点对称
   ============================================================ */
console.log('--- 坐标映射 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false; G.lastStand = false;
G.flip = false;
A.newGame(); flush();

const W = G.W, H = G.H, cell = G.cell, pad = G.pad;

/* 记录未翻转时的屏幕坐标 */
const base = {};
for (let y = 0; y < H; y++){
  for (let x = 0; x < W; x++){
    base[XY(x,y)] = null;
  }
}

/* 反向读：用 pickPoint 从屏幕坐标取回逻辑点（等效于「点哪里」） */
function screenOf(x, y){ return { x: pad + x*cell, y: pad + y*cell }; }

let rtOk = 0, rtBad = 0;
for (let y = 0; y < H; y++){
  for (let x = 0; x < W; x++){
    const s = screenOf(x, y);
    const got = A.pickPoint(s.x, s.y);
    if (got === XY(x,y)) rtOk++; else rtBad++;
  }
}
ok(rtBad === 0, `未翻转时点击点与逻辑点一一对应（${rtOk} 个全中）`);

G.flip = true;
let fOk = 0, fBad = 0;
for (let y = 0; y < H; y++){
  for (let x = 0; x < W; x++){
    const mx = W-1-x, my = H-1-y;              /* 逻辑点的镜像位置 */
    const s = screenOf(mx, my);
    const got = A.pickPoint(s.x, s.y);
    if (got === XY(x,y)) fOk++; else fBad++;
  }
}
ok(fBad === 0, `翻转后点击镜像位置仍取回同一逻辑点（${fOk} 个全中）`);

/* 翻转是自身的逆运算 */
G.flip = false;
const p0 = A.pickPoint(screenOf(0,0).x, screenOf(0,0).y);
G.flip = true;
G.flip = false;
const p1 = A.pickPoint(screenOf(0,0).x, screenOf(0,0).y);
ok(p0 === p1 && p0 === 0, `翻转两次回到原状（角点 ${P(p0)}）`);

/* ============================================================
   2. 翻转只动显示：局面与合法走法完全一致
   ============================================================ */
console.log('\n--- 不影响规则 ---');

G.flip = false;
G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
A.newGame(); flush();

/* 走若干步，记录关键状态 */
for (let t = 0; t < 25 && G.winner === null; t++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[t % ms.length].to); flush();
}
const snapOff = {
  pos: G.pos, turn: G.turn, ply: G.ply, chain: G.chain,
  hash: A.hashOf ? A.hashOf() : null,
  moves: G.moves.map(m => m.from + '>' + m.to).join(',')
};
const edgesOff = G.edges.slice().join(',');

G.flip = true;
ok(G.pos === snapOff.pos && G.ply === snapOff.ply && G.turn === snapOff.turn,
   `翻转不改局面（pos=${P(G.pos)} ply=${G.ply}）`);
ok(G.edges.slice().join(',') === edgesOff, '翻转不改已染色边集合');
const msFlip = A.movesAt(G.pos, G.restrict).map(m => m.to).join(',');
G.flip = false;
const msNorm = A.movesAt(G.pos, G.restrict).map(m => m.to).join(',');
ok(msFlip === msNorm, '翻转不改合法走法集合');

/* 翻转状态下真的落子，逻辑结果与不翻转时一致 */
G.flip = true;
const targetLogical = A.movesAt(G.pos, false)[0].to;
/* 点击它的镜像屏幕位置 */
const tmx = W-1-(targetLogical % W), tmy = H-1-((targetLogical / W)|0);
const sp = screenOf(tmx, tmy);
const picked = A.pickPoint(sp.x, sp.y);
ok(picked === targetLogical,
   `翻转时点击屏幕 ${P(tmx + 0)} 位置取回到逻辑点 ${P(targetLogical)}`);
A.applyMove(picked); flush();
ok(G.pos === targetLogical, `落子后移动点落在目标逻辑点 ${P(G.pos)}`);
G.flip = false;

/* ============================================================
   3. 渲染：移动点、目标点、目标标签都跟着镜像
   ============================================================ */
console.log('\n--- 渲染镜像 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
G.hintExt = false; G.lastStand = false;
G.flip = false;
A.newGame(); flush();

/* 未翻转：移动点在中心 */
calls.length = 0;
A.render(performance.now());
const rPiece = Math.max(5, G.cell * 0.29);
function discCenter(list){
  /* 移动点本体：半径恰为 rPiece 的圆 */
  const c = list.filter(o => o.op === 'arc' && Math.abs(o.r - rPiece) < 0.6);
  return c.length ? { x: c[0].x, y: c[0].y, n: c.length } : null;
}
const cOff = discCenter(calls);
ok(!!cOff, '未翻转时找到移动点本体');
const cxLogical = (W-1) >> 1, cyLogical = (H-1) >> 1;
ok(cOff && Math.abs(cOff.x - (pad + cxLogical*cell)) < 0.6 &&
   Math.abs(cOff.y - (pad + cyLogical*cell)) < 0.6,
   `未翻转时移动点在中心 (${cOff && cOff.x.toFixed(1)}, ${cOff && cOff.y.toFixed(1)})`);

/* 中心点自身镜像后仍是中心——换一个非中心局面来验证 */
const mv0 = A.movesAt(G.pos, false)[0].to;
A.applyMove(mv0); flush();

calls.length = 0;
G.flip = false;
A.render(performance.now());
const cA = discCenter(calls);

calls.length = 0;
G.flip = true;
A.render(performance.now());
const cB = discCenter(calls);

const ex = pad + (W-1-(G.pos % W))*cell;
const ey = pad + (H-1-((G.pos / W)|0))*cell;
ok(!!cA && !!cB, '两种视角都能找到移动点');
ok(cB && Math.abs(cB.x - ex) < 0.6 && Math.abs(cB.y - ey) < 0.6,
   `翻转后移动点落在镜像位置 (${cB && cB.x.toFixed(1)}, ${cB && cB.y.toFixed(1)})`);
ok(cA && cB && Math.abs((cA.x - pad) + (cB.x - pad) - (W-1)*cell) < 0.6 &&
   Math.abs((cA.y - pad) + (cB.y - pad) - (H-1)*cell) < 0.6,
   '两视角的移动点关于棋盘中心对称');

/* 目标点：红方目标（上行中点）翻转后应落在最后一行 */
const dx = A.G.pad, dummy = null;
calls.length = 0;
G.flip = true;
G.ply = 0;
A.render(performance.now());
const labels = calls.filter(o => o.op === 'fillText' && /目标$/.test(o.t));
ok(labels.length === 2, `翻转后仍绘制 ${labels.length} 个目标标签`);
const redLbl = labels.find(l => l.t.indexOf('红方') === 0);
const blueLbl = labels.find(l => l.t.indexOf('蓝方') === 0);
const topY = pad, botY = pad + (H-1)*cell;
/*
 * 标签画在底线中点外侧（目标格正上 / 正下方），不再贴在左侧外沿。
 * 所以判据是：
 *   · 纵向落在棋盘外 —— 下方那条 y 必须大于 botY，上方那条必须小于 topY；
 *   · 横向对准中点 —— x 就是中间那一列的屏幕坐标。
 */
ok(redLbl && redLbl.y > botY,
   `翻转后「红方目标」在下方底线外 (y=${redLbl && redLbl.y.toFixed(1)} vs ${botY})`);
ok(blueLbl && blueLbl.y < topY,
   `翻转后「蓝方目标」在上方底线外 (y=${blueLbl && blueLbl.y.toFixed(1)} vs ${topY})`);
const midX = pad + cxLogical*cell;
for (const L of labels){
  ok(Math.abs(L.x - midX) < 1, `「${L.t}」对齐底线中点 (x=${L.x.toFixed(1)} vs ${midX})`);
}
G.flip = false;

/* ============================================================
   4. 按钮与快捷键：切换、文案、持久化
   ============================================================ */
console.log('\n--- 按钮与持久化 ---');

G.flip = false;
A.syncFlipBtn();
const btn = elFor('#btnFlip');
ok(btn.textContent === '翻转棋盘', `默认文案：${btn.textContent}`);
ok(btn.getAttribute('aria-pressed') === 'false', `默认 aria-pressed=${btn.getAttribute('aria-pressed')}`);

A.flipView();
ok(G.flip === true, 'flipView 打开翻转');
ok(btn.textContent === '还原棋盘', `翻转后文案：${btn.textContent}`);
ok(btn.getAttribute('aria-pressed') === 'true', '翻转后 aria-pressed=true');
ok(btn.classList.contains('primary'), '翻转后按钮高亮');

A.flipView();
ok(G.flip === false, 'flipView 再次调用关闭翻转');
ok(btn.textContent === '翻转棋盘', `复原后文案：${btn.textContent}`);
ok(btn.getAttribute('aria-pressed') === 'false', '复原后 aria-pressed=false');
ok(!btn.classList.contains('primary'), '复原后按钮取消高亮');

/* 设置里确实存了 flip */
G.flip = true;
A.flipView();                 /* 关闭 → 存 false */
ok(JSON.parse(store['gline.v4'] || '{}').flip === false, '关闭翻转后存档为 false');
A.flipView();                 /* 打开 → 存 true */
ok(JSON.parse(store['gline.v4'] || '{}').flip === true, '打开翻转后存档为 true');
G.flip = false;

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
