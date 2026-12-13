/* ============================================================
   复盘面板拖动
   ------------------------------------------------------------
   这个面板默认是 fixed 贴右（right + top + bottom）。拖动最容易
   出错的不是「能不能动」，而是：
     A. 默认位置必须一点没变（不拖就完全是原来的 CSS）
     B. 只点一下标题栏不能改变定位形态
     C. 拖动后是 left/top 定位，不能被 left+right 同时作用拉变形
     D. 拖出视口要有底线，不能把标题栏丢到抓不回来的地方
     E. 双击回到默认位置（并让位给「连着拖」的误触）
     F. 窄屏（文档流）下不该可拖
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

/* ---------- 带布局感知的 DOM 替身 ----------
   拖动逻辑全靠 getBoundingClientRect / offsetWidth，所以这些必须返回
   真实数字，而且要跟着内联样式变化——否则测不出「拖了没动」。 */
let VW = 1440, VH = 900;

function makeEl(tag){
  const el = {
    tagName: (tag || 'DIV').toUpperCase(),
    style:{}, dataset:{}, _cls:new Set(), children:[], parentNode:null,
    classList:{
      add(c){ el._cls.add(c); },
      remove(c){ el._cls.delete(c); },
      toggle(c,v){ v === undefined ? (el._cls.has(c) ? el._cls.delete(c) : el._cls.add(c)) : (v ? el._cls.add(c) : el._cls.delete(c)); },
      contains(c){ return el._cls.has(c); }
    },
    _listeners:{},
    addEventListener(t, fn){ (el._listeners[t] = el._listeners[t] || []).push(fn); },
    removeEventListener(t, fn){
      const a = el._listeners[t]; if (!a) return;
      const i = a.indexOf(fn); if (i >= 0) a.splice(i,1);
    },
    dispatch(t, ev){
      const a = el._listeners[t] || [];
      for (const fn of a.slice()) fn(Object.assign({ target: el, preventDefault(){}, stopPropagation(){} }, ev));
    },
    setPointerCapture(){}, releasePointerCapture(){},
    setAttribute(){}, getAttribute(){ return null; },
    querySelector(sel){ return findBySel(el, sel); },
    querySelectorAll(){ return []; },
    appendChild(c){ el.children.push(c); c.parentNode = el; return c; },
    removeChild(c){ const i = el.children.indexOf(c); if (i>=0) el.children.splice(i,1); return c; },
    closest(sel){
      let n = el;
      while (n){ if (matches(n, sel)) return n; n = n.parentNode; }
      return null;
    },
    getContext(){ return anyObj; },
    clientWidth: VW, clientHeight: VH
  };

  /*
   * 布局：贴边态按 CSS 规则算出默认位置（右对齐、top 74、bottom 16、宽 352）；
   * 一旦内联 left/top 存在，就按 left/top 算。
   */
  el.getBoundingClientRect = function(){
    const w = parseFloat(el.style.width) || 352;
    let left, top, height;
    if (el.style.left && el.style.left !== 'auto'){
      left = parseFloat(el.style.left);
      top  = parseFloat(el.style.top) || 0;
      const mh = parseFloat(el.style.maxHeight);
      height = isNaN(mh) ? 700 : Math.min(700, mh);
    } else {
      /* 默认：right 20（宽屏时 calc(50% - 620px) 更大则用它）*/
      const rightOff = Math.max(20, VW/2 - 620);
      left = VW - rightOff - w;
      top = 74;
      height = VH - 16 - 74;
    }
    return { left, top, width:w, height, right:left+w, bottom:top+height };
  };
  Object.defineProperty(el, 'offsetWidth', { get(){ return el.getBoundingClientRect().width; } });
  Object.defineProperty(el, 'offsetHeight', { get(){ return el.getBoundingClientRect().height; } });
  return el;
}

function matches(node, sel){
  if (sel.startsWith('.')) return node._cls.has(sel.slice(1));
  if (sel.startsWith('#')) return node.id === sel.slice(1);
  return node.tagName === sel.toUpperCase();
}

/* 极简选择器查找：#id / .class 直下 */
const byId = {}, byClass = {};
function findBySel(root, sel){
  if (sel.startsWith('#')) return byId[sel.slice(1)] || null;
  const c = sel.replace(/^\./,'').split(' ').pop();
  /* 没登记过的 class 也给个替身：layoutCanvas 之类会随便取 .main / .controls */
  if (!byClass[c]) byClass[c] = makeEl('div');
  return byClass[c];
}

/* 搭建 document：把面板与它的标题栏挂好 */
const reviewEl = makeEl('div'); reviewEl.id = 'review';
const headEl   = makeEl('div'); headEl._cls.add('rv-head');
const titleEl  = makeEl('span'); titleEl._cls.add('rv-title');
const infoEl   = makeEl('span'); infoEl._cls.add('rv-info');
const closeEl  = makeEl('button'); closeEl._cls.add('rv-close');
headEl.appendChild(titleEl); headEl.appendChild(infoEl); headEl.appendChild(closeEl);
reviewEl.appendChild(headEl);
byId['review'] = reviewEl;
byClass['rv-head'] = headEl;
byClass['rv-close'] = closeEl;

/* 其余的 #id 一律给个通用替身，避免脚本里 $('#xxx') 报 null */
function genericEl(id){
  if (byId[id]) return byId[id];
  const e = makeEl('div'); e.id = id; byId[id] = e; return e;
}

const rafQ = [];
const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  /*
   * rAF 必须真的「延后」：主循环 loop() 每帧都排下一帧，
   * 同步执行会立刻递归爆栈。这里收进队列，由 drainRaf() 手动推。
   */
  requestAnimationFrame: (fn) => { rafQ.push(fn); return rafQ.length; },
  cancelAnimationFrame(){},
  getComputedStyle: () => ({ paddingLeft:'26px', paddingRight:'26px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{
    innerWidth: VW, innerHeight: VH, devicePixelRatio:1,
    addEventListener(){}, AudioContext:undefined,
    matchMedia: (q) => {
      /* 只实现 min-width，够本测试用 */
      const m = q.match(/min-width:\s*(\d+)px/);
      const min = m ? +m[1] : 0;
      return { matches: VW >= min, addEventListener(){}, removeEventListener(){} };
    }
  },
  document:{
    querySelector: (s) => (s.startsWith('#') ? genericEl(s.slice(1)) : findBySel(null, s)),
    querySelectorAll: () => [],
    /*
     * 拖动把 pointermove / pointerup 挂在 document 上（这样移出面板也收得到），
     * 所以 document 必须能登记并派发事件，否则测出来「拖不动」是假象。
     */
    _docL:{},
    addEventListener(t, fn){ (this._docL[t] = this._docL[t] || []).push(fn); },
    removeEventListener(t, fn){
      const a = this._docL[t]; if (!a) return;
      const i = a.indexOf(fn); if (i >= 0) a.splice(i,1);
    },
    dispatch(t, ev){
      for (const fn of (this._docL[t] || []).slice()){
        fn(Object.assign({ target: null, preventDefault(){}, stopPropagation(){} }, ev));
      }
    },
    createElement: (t) => makeEl(t),
    body:{ appendChild(){}, removeChild(){} }
  }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline, G = A.G, RV = A.RV;

let pass = 0, fail = 0;
function ok(c, m){ if (c){ pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
function drainRaf(limit){
  let n = 0;
  while (rafQ.length && n < (limit || 4)){
    const fn = rafQ.shift();
    try { fn(performance.now()); } catch(e){ throw e; }
    n++;
  }
}
function flush(){
  let n=0;
  while (G.pending && n<20000){ const p=G.pending; G.pending=null; p(); n++; }
  G.anim=null;
  rafQ.length = 0;          /* 丢掉主循环排下的帧，避免反复重绘 */
}

/* ============================================================
   A. 默认位置：不碰就一点没变
   ============================================================ */
console.log('--- A. 默认位置不变 ---');

G.size='m'; G.mode='pvp'; G.cover=false; G.life=false; G.lastStand=false;
A.newGame(); flush();
/* 走几步好让复盘有内容 */
for (let i=0;i<6 && G.winner===null;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[i % ms.length].to); flush();
}
A.enterReview();

ok(reviewEl._cls.has('on'), '进入复盘后面板显示');
ok(!reviewEl.style.left && !reviewEl.style.top && !reviewEl.style.width,
   '未拖动时不写任何内联定位（完全交给 CSS）');
const defRect = reviewEl.getBoundingClientRect();
ok(Math.abs(defRect.top - 74) < 0.5, `默认 top = ${defRect.top}（CSS 里是 74px）`);
ok(Math.abs(defRect.width - 352) < 0.5, `默认宽 = ${defRect.width}（CSS 里是 352px）`);
ok(RV.pos === null, 'RV.pos 为空表示「还在默认位置」');

/* ============================================================
   B. 单击标题栏不能改变定位形态
   ============================================================ */
console.log('\n--- B. 单击不改变定位 ---');

headEl.dispatch('pointerdown', { clientX: 900, clientY: 100, button: 0, pointerId: 1 });
sb.document.dispatch('pointerup', { clientX: 900, clientY: 100, pointerId: 1 });

ok(!reviewEl.style.left, '只点一下不写 left（仍走贴边定位）');
ok(!reviewEl._cls.has('dragging'), '没拖动就不该有 dragging 样式');
ok(RV.pos === null, '单击后 RV.pos 仍为空');

/* 双击（未拖动）应能正常复位，此处本来就在默认位，主要是别崩 */
headEl.dispatch('dblclick', { target: titleEl });

/* ============================================================
   C. 真正拖动：left/top 定位，且不被拉伸
   ============================================================ */
console.log('\n--- C. 拖动 ---');

headEl.dispatch('pointerdown', { clientX: 900, clientY: 100, button: 0, pointerId: 2 });
sb.document.dispatch('pointermove', { clientX: 800, clientY: 160 });   /* 位移 (-100, +60) */
sb.document.dispatch('pointerup', { clientX: 800, clientY: 160, pointerId: 2 });
drainRaf();

const after = reviewEl.getBoundingClientRect();
ok(!!reviewEl.style.left, `拖动后写上了 left = ${reviewEl.style.left}`);
ok(reviewEl.style.right === 'auto', 'right 被置为 auto（否则 left+right 会拉伸）');
ok(reviewEl.style.bottom === 'auto', 'bottom 被置为 auto');
ok(Math.abs(parseFloat(reviewEl.style.width) - 352) < 0.5,
   `宽度被钉死在 ${reviewEl.style.width}（拖动不改变尺寸）`);
ok(Math.abs(after.left - (defRect.left - 100)) < 0.6 &&
   Math.abs(after.top  - (defRect.top  + 60)) < 0.6,
   `位移精确：left ${after.left.toFixed(0)}（应 ${(defRect.left-100).toFixed(0)}）、` +
   `top ${after.top.toFixed(0)}（应 ${(defRect.top+60).toFixed(0)}）`);
ok(RV.pos && Math.abs(RV.pos.x - after.left) < 0.6 && Math.abs(RV.pos.y - after.top) < 0.6,
   'RV.pos 与面板实际位置一致');

/* 再拖一次：从新位置继续，不回到原点 */
headEl.dispatch('pointerdown', { clientX: 800, clientY: 160, button: 0, pointerId: 3 });
sb.document.dispatch('pointermove', { clientX: 850, clientY: 200 });
sb.document.dispatch('pointerup', { clientX: 850, clientY: 200, pointerId: 3 });
drainRaf();
const after2 = reviewEl.getBoundingClientRect();
ok(Math.abs(after2.left - (after.left + 50)) < 0.6 && Math.abs(after2.top - (after.top + 40)) < 0.6,
   `第二次拖动是增量（left ${after2.left.toFixed(0)}、top ${after2.top.toFixed(0)}）`);

/* ============================================================
   D. 越界收紧
   ============================================================ */
console.log('\n--- D. 越界 ---');

/* 拖到远在视口外 */
headEl.dispatch('pointerdown', { clientX: 500, clientY: 200, button: 0, pointerId: 4 });
sb.document.dispatch('pointermove', { clientX: 20000, clientY: 20000 });
sb.document.dispatch('pointerup', { clientX: 20000, clientY: 20000, pointerId: 4 });
drainRaf();
const far = reviewEl.getBoundingClientRect();
ok(far.left < VW, `右边界收紧：left ${far.left.toFixed(0)} < 视口宽 ${VW}`);
ok(far.top < VH, `下边界收紧：top ${far.top.toFixed(0)} < 视口高 ${VH}`);
ok(VW - far.left >= 48 - 0.6, `右侧至少留 48px 可抓（实际 ${(VW-far.left).toFixed(0)}px）`);

/* 反方向：拖到左上外面 */
headEl.dispatch('pointerdown', { clientX: 500, clientY: 200, button: 0, pointerId: 5 });
sb.document.dispatch('pointermove', { clientX: -20000, clientY: -20000 });
sb.document.dispatch('pointerup', { clientX: -20000, clientY: -20000, pointerId: 5 });
drainRaf();
const near = reviewEl.getBoundingClientRect();
ok(near.left + near.width >= 48 - 0.6,
   `左侧越界后仍露 ${(near.left+near.width).toFixed(0)}px`);
ok(near.top >= 8 - 0.6, `顶部不低于页头（top ${near.top.toFixed(0)}）`);

/* 高度跟着 top 走：既不能冲出视口，也不能塌成内容高度 */
ok(parseFloat(reviewEl.style.maxHeight) > 0, `写上了 max-height = ${reviewEl.style.maxHeight}`);
ok(parseFloat(reviewEl.style.height) > 0,
   `高度是显式值而不是 auto（${reviewEl.style.height}）：auto 会让 flex:1 的棋谱列表塌掉`);
/* 重新量一次：高度与 top 是同一帧写入的，用纠正后的实际值判断 */
const far2 = reviewEl.getBoundingClientRect();
ok(far2.top + far2.height <= VH + 0.6,
   `底部不出视口（${far2.top.toFixed(0)} + ${far2.height.toFixed(0)} = ` +
   `${(far2.top+far2.height).toFixed(0)} ≤ ${VH}）`);
ok(far2.height >= 220 - 0.6, `高度不低于最小可用高度（${far2.height.toFixed(0)}px）`);

/* ============================================================
   E. 双击复位
   ============================================================ */
console.log('\n--- E. 双击复位 ---');

/* 专门验「往下拖到底」：这是最容易把面板底切掉的方向 */
headEl.dispatch('pointerdown', { clientX: 600, clientY: 200, button: 0, pointerId: 8 });
sb.document.dispatch('pointermove', { clientX: 600, clientY: 30000 });
sb.document.dispatch('pointerup', { clientX: 600, clientY: 30000, pointerId: 8 });
drainRaf();
const low = reviewEl.getBoundingClientRect();
ok(low.top + low.height <= VH + 0.6,
   `拖到最下方也不溢出（top ${low.top.toFixed(0)} + 高 ${low.height.toFixed(0)} = ` +
   `${(low.top+low.height).toFixed(0)} ≤ ${VH}）`);
ok(low.height >= 220 - 0.6, `最下方仍保留最小可用高度（${low.height.toFixed(0)}px）`);

/*
 * 先确认此时确实不在默认位。
 * 上一段「拖到越界」刚结束，双击复位有 400ms 冷却（防手势误触），
 * 这里用实等把它跨过去 —— 冷却本身在下面单独验。
 */
ok(reviewEl.style.left, '复位前确实是内联定位');
const untilCooled = Date.now() + 420;
while (Date.now() < untilCooled) { /* 等冷却结束 */ }
headEl.dispatch('dblclick', { target: titleEl });
ok(!reviewEl.style.left && !reviewEl.style.top && !reviewEl.style.right &&
   !reviewEl.style.bottom && !reviewEl.style.width && !reviewEl.style.maxHeight,
   '双击后内联定位全部清空，回到 CSS 默认位');
ok(RV.pos === null, 'RV.pos 复位为 null');
const backRect = reviewEl.getBoundingClientRect();
ok(Math.abs(backRect.left - defRect.left) < 0.6 && Math.abs(backRect.top - defRect.top) < 0.6,
   `回到默认位置（left ${backRect.left.toFixed(0)}、top ${backRect.top.toFixed(0)}）`);

/* 拖完立刻双击：应被冷却挡掉，避免误复位 */
headEl.dispatch('pointerdown', { clientX: 900, clientY: 100, button: 0, pointerId: 6 });
sb.document.dispatch('pointermove', { clientX: 860, clientY: 130 });
sb.document.dispatch('pointerup', { clientX: 860, clientY: 130, pointerId: 6 });
drainRaf();
ok(reviewEl.style.left, '拖动后处于内联定位');
headEl.dispatch('dblclick', { target: titleEl });
ok(!!reviewEl.style.left, '刚拖完的连点双击不复位（防止手势误触）');

/* ============================================================
   F. 窄屏：不进浮起态，不可拖
   ============================================================ */
console.log('\n--- F. 窄屏 ---');

VW = 1000; VH = 800;
sb.window.innerWidth = VW; sb.window.innerHeight = VH;

ok(A.reviewFloating() === false, `视口 ${VW}px 判定为非浮起态`);

/* 先拖成内联定位，再看窄屏是否清掉 */
reviewEl.style.left = '100px'; reviewEl.style.top = '200px'; reviewEl.style.width = '352px';
A.resetReviewPos();     /* 从干净状态开始，走真实路径 */
headEl.dispatch('pointerdown', { clientX: 500, clientY: 100, button: 0, pointerId: 7 });
sb.document.dispatch('pointermove', { clientX: 400, clientY: 140 });
sb.document.dispatch('pointerup', { clientX: 400, clientY: 140, pointerId: 7 });
drainRaf();
ok(!reviewEl.style.left, '窄屏下拖动被忽略（不写 left）');

/* 从浮起态缩到窄屏：内联定位要被清掉，交还文档流 */
VW = 1400; sb.window.innerWidth = VW;
A.enterReview();                        /* 重新进一次，确保 on */
reviewEl.style.left = '120px'; reviewEl.style.top = '150px'; reviewEl.style.width = '352px';
VW = 1000; sb.window.innerWidth = VW;
A.syncReviewOnResize();
ok(!reviewEl.style.left && !reviewEl.style.width,
   '缩到窄屏后内联定位被清空（回到文档流）');

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
