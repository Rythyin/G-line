/* 背水一战：起点贴在红方中点上方、固定红方先手、棋谱码可往返 */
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
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
  let _h='', _t='';
  Object.defineProperty(el,'innerHTML',{get:()=>_h,set(v){_h=String(v);_t=_h.replace(/<[^>]*>/g,'');}});
  Object.defineProperty(el,'textContent',{get:()=>_t,set(v){_t=String(v);_h=String(v);}});
  return el;
}
const store = {};
const elCache = {};
function elFor(s){ if(!elCache[s]) elCache[s]=makeEl(); return elCache[s]; }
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
const P = i => '(' + (i % G.W) + ',' + ((i / G.W) | 0) + ')';

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };

function flush(){
  let n = 0;
  while (G.pending && n < 30000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p(); n++;
  }
  G.anim = null;
}

/* ============================================================
   1. 起点几何
   ============================================================ */
console.log('--- 起点位置 ---');

for (const [size, w, h] of [['xs',5,9],['m',11,19],['s',7,15],['mh',19,11],['lh',23,15]]){
  G.size = size; G.mode = 'pvp'; G.cover = false; G.life = false;

  G.lastStand = false;
  A.newGame(); flush();
  const cx = (w - 1) >> 1;
  const center = ((h - 1) >> 1) * w + cx;
  ok(G.pos === center, `${size} 常规：起点在中心 ${P(center)}`);

  G.lastStand = true;
  A.newGame(); flush();
  const expect = (h - 2) * w + cx;
  ok(G.pos === expect, `${size} 背水：起点在中点正上方一格 ${P(expect)}`);
  ok(G.pos % w === cx, `${size} 背水：与红方中点同一列`);
  ok(A.isBoundary(G.pos) === false, `${size} 背水：起点不是边界格`);

  /*
   * 起点必须紧贴「红方自己」的底线中点上方。
   * 注意红色的目标与自己的中点是两个不同的位置：
   *   红方目标   = 上行中点 T[0]（进攻方向）
   *   红方自己的中点 = 下行中点 T[1]（走进去即自杀）
   * 背水一战的起点就在后者正上方。
   */
  const ownMid = G.T[1];
  const nb = G.NB[G.pos].map(e => e.to);
  ok(nb.indexOf(ownMid) >= 0, `${size} 背水：起点紧贴红方自己的中点 ${P(ownMid)}`);
  ok(ownMid === (h - 1) * w + cx, `${size} 背水：红方自己的中点在下行`);
}

/* ============================================================
   2. 执子可选（背水不再锁定）
   ------------------------------------------------------------
   起点**永远是红方中点正上方**，红方恒为先手。
   但「谁执红」可以选 —— 选我方执蓝，就由 AI 去背水。
   之所以不给起点配先手：起点若跟着先手方走，蓝方先手时会落在
   上行中点下方一格，而它紧邻蓝方自己的目标 T[1]，一步即胜。
   ============================================================ */
console.log('\n--- 执子 ---');

G.size = 'm'; G.mode = 'ai'; G.diff = 'simple';
G.lastStand = true;

/* 默认 / 执红：玩家执红先走，AI 执蓝 */
G.side = 'red';
A.newGame(); flush();
ok(G.aiSide === 1, `背水 + 执红：AI 执蓝 (aiSide=${G.aiSide})`);
ok(G.turn === 0, '背水 + 执红：轮到红方');
ok(A.isHumanTurn() === true, '背水 + 执红：玩家先走');

/* 执蓝：AI 执红，AI 从背水起点起步 —— 这就是「打背水一战的 AI」。
   注意测试桩把 setTimeout 变成同步调用，所以 newGame() 里 AI 已经下完第一步，
   G.pos 不再是起点；要验起点只能看第一手的 from。 */
const LS_START = (G.H - 2) * G.W + ((G.W - 1) >> 1);
G.side = 'blue';
A.newGame(); flush();
ok(G.aiSide === 0, `背水 + 执蓝：AI 执红 (aiSide=${G.aiSide})`);
ok(G.moves.length >= 1, `背水 + 执蓝：AI 立即应手，已走 ${G.moves.length} 手`);
if (G.moves.length >= 1){
  ok(G.moves[0].from === LS_START,
     `背水 + 执蓝：AI 第一手从背水起点出发 ${P(G.moves[0].from)}`);
  ok(G.moves[0].turn === 0, `背水 + 执蓝：首手是红方（AI）走的 turn=${G.moves[0].turn}`);
} else {
  ok(true, '（本局红方无路可走，跳过首手检查）');
}

/* 随机：只在红/蓝之间掷，不会因为背水被忽略 */
G.side = 'random';
let seenRed = false, seenBlue = false, startOk = true;
for (let i = 0; i < 40; i++){
  A.newGame(); flush();
  if (G.aiSide === 0) seenRed = true; else seenBlue = true;
  /* 无论谁执红，第一手都必须从背水起点出发（AI 执红时已自动走了一步） */
  if (G.moves.length >= 1 && G.moves[0].from !== LS_START) startOk = false;
  if (G.moves.length === 0 && G.pos !== LS_START) startOk = false;
}
ok(seenRed && seenBlue, `背水 + 随机：40 局里两边都抽到过（红 ${seenRed} / 蓝 ${seenBlue}）`);
ok(startOk, '背水 + 随机：起点始终贴在红方中点上方，不随执子漂移');

/* 双人同屏也不动摇起点与先手 */
G.mode = 'pvp'; G.side = 'red';
A.newGame(); flush();
ok(G.turn === 0 && G.moves.length === 0, '背水 + 双人同屏：红方先手');
ok(G.pos === (G.H - 2) * G.W + ((G.W - 1) >> 1), '背水 + 双人同屏：起点仍在中点上方');

/* ============================================================
   3. 「再走一步就是自杀」
   ============================================================ */
console.log('\n--- 背水的代价 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false; G.lastStand = true;
A.newGame(); flush();

/*
 * 红方自己的中点在「下行」，起点就在它上方一格。
 * 所以往下一步 = 踏进自己的中点 = 自杀。
 */
const ownMid = G.T[1];
ok(ownMid === (G.H - 1) * G.W + ((G.W - 1) >> 1),
   `红方自己的中点是下行中点 ${P(ownMid)}`);
ok(G.pos === ownMid - G.W, `起点在它正上方 ${P(G.pos)}`);
ok(A.legalAt(ownMid) === true, `自己的中点 ${P(ownMid)} 是合法走法（走进去即自杀）`);

A.applyMove(ownMid); flush();
ok(G.winner === 1 && G.reason === 'suicide',
   `红方踏入自己中点 → 蓝方胜·自杀 (winner=${G.winner}, reason=${G.reason})`);

/* ============================================================
   4. 棋谱码：lastStand 位往返
   ============================================================ */
console.log('\n--- 棋谱码 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = true; G.lifeLen = 5;
G.lastStand = true;
A.newGame(); flush();

let k = 0;
while (G.winner === null && k < 40){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[ms.length - 1].to); flush(); k++;
}
const code = A.encodeKifu();
const dec = A.decodeKifu(code);

ok(dec.lastStand === true, '棋谱码记录 lastStand');
ok(dec.life === true && dec.cover === false, '其余规则位未串位');
ok(dec.W === 11 && dec.H === 19, `尺寸还原 ${dec.W}×${dec.H}`);

/* 起点必须按 lastStand 解出来，否则整条方向串会错位 */
const expectStart = (19 - 2) * 11 + ((11 - 1) >> 1);
ok(dec.moves[0].from === expectStart,
   `解码起点 = 中点上方 ${P(expectStart)}（实 ${P(dec.moves[0].from)}）`);

let same = dec.moves.length === G.moves.length;
for (let i = 0; i < G.moves.length && same; i++){
  if (dec.moves[i].from !== G.moves[i].from || dec.moves[i].to !== G.moves[i].to) same = false;
}
ok(same, `${dec.moves.length} 步往返一致`);

/* 载入后重建局面必须与原局一致 */
const beforePos = G.pos, beforeMoveCount = G.moves.length;
A.loadKifu(code);
ok(G.lastStand === true, '载入后 lastStand 恢复');
A.rebuildTo(G.moves.length, -1);
ok(G.pos === beforePos, `载入并重放到末步，落点一致 ${P(G.pos)}`);
ok(G.moves.length === beforeMoveCount, `步数一致 ${G.moves.length}`);

/* 常规棋谱的 lastStand 必须是 false，不能误判 */
G.lastStand = false;
A.newGame(); flush();
A.applyMove(A.movesAt(G.pos, G.restrict)[0].to); flush();
const code2 = A.encodeKifu();
ok(A.decodeKifu(code2).lastStand === false, '常规棋谱 lastStand = false');

/* ============================================================
   5. 起点困毙判定要用 startPos()，不再假定中心
   ============================================================ */
console.log('\n--- 困毙绝杀与起点 ---');

G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false; G.lastStand = true;
A.newGame(); flush();

const tEl = elFor('#resTitle'), sEl = elFor('#resSub');
function renderTitle(reason, pos, winner){
  G.reason = reason; G.pos = pos; G.winner = winner;
  tEl.textContent = ''; sEl.textContent = '';
  A.showResult();
  return { text:tEl.textContent, html:tEl.innerHTML, sub:sEl.textContent };
}

const realStart = A.startPos();
ok(realStart === (19 - 2) * 11 + 5, `startPos() 返回背水起点 ${P(realStart)}`);
ok(realStart !== ((19 - 1) >> 1) * 11 + 5, 'startPos() 不再是棋盘中心');

let r = renderTitle('stuck', realStart, 1);
ok(r.text === '困毙绝杀！蓝方获胜', `背水起点困毙 → 「${r.text}」`);
ok(r.sub.indexOf('被围困在起点，无路可走') > 0, `副标题：${r.sub}`);
ok(r.sub.indexOf('棋盘中心') < 0, '副标题不提「棋盘中心」');

/* 用旧的「中心」判定会漏掉这个结局 —— 确认现在不会 */
const centerOfStd = ((19 - 1) >> 1) * 11 + 5;
r = renderTitle('stuck', centerOfStd, 1);
ok(r.text === '蓝方获胜' && r.html.indexOf('finisher') < 0,
   '背水下死在中心不算「困毙绝杀」（中心已不是起点）');

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
