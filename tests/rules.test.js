/* G-LINE 规则测试台（无头驱动 index.html 内的引擎） */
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
    textContent:'', innerHTML:'', title:'', disabled:false,
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; }
  };
}
const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{ querySelector:() => makeEl(), querySelectorAll:() => [], addEventListener(){} }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline;
const G = A.G;

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };
const P = i => `(${i % G.W},${(i / G.W)|0})`;
// 坐标速查（依赖当前 W）
const XY = (x,y) => y*G.W + x;

/* 推进：清动画并执行悬挂回调 */
function flush(){
  let n = 0;
  while (G.pending && n < 6000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p();
    n++;
  }
  G.anim = null;
}

/* 从 from 走一步到 to */
function move(f, t){ G.pos = f; A.applyMove(t); flush(); }

/* ============================================================
   1. 初始局面
   ============================================================ */
G.size='m'; G.mode='pvp'; G.cover=false; G.life=false;
A.newGame();
ok(G.W===11 && G.H===19, `初始 11×19 → ${G.W}×${G.H}`);
ok(G.T[0] === XY(5,0),  `红方目标 = 上行中点 ${P(G.T[0])}`);
ok(G.T[1] === XY(5,18), `蓝方目标 = 下行中点 ${P(G.T[1])}`);
ok(G.pos === XY(5,9),   `开局点在中心 ${P(G.pos)}`);
ok(G.turn===0 && G.ply===0, `红先，0 步`);
ok(A.movesAt(G.pos,false).length === 8, `中心八向可走 = ${A.movesAt(G.pos,false).length}`);
ok(G.totalEdges === 748, `总边数 = ${G.totalEdges}`);

/* ============================================================
   2. 自杀（红方走回自己的中点）
   ============================================================ */
A.newGame();
G.turn = 0;
move(XY(5,17), XY(5,18));      // (5,18) 是 T[1]，对红方而言是己方中点
ok(G.winner === 1 && G.reason === 'suicide',
   `红方走进己方中点 → 蓝方胜 / reason=${G.reason}`);

/* 蓝方自杀：走回自己的中点 (5,0) = T[0] */
A.newGame();
G.turn = 1;
move(XY(5,1), XY(5,0));
ok(G.winner === 0 && G.reason === 'suicide',
   `蓝方走进己方中点 → 红方胜 / reason=${G.reason}`);

/* ============================================================
   3. 胜利（走向对方中点）
   ============================================================ */
A.newGame(); G.turn = 0;
move(XY(5,1), XY(5,0));
ok(G.winner === 0 && G.reason === 'goal', `红方走进上行中点 → 红方胜`);

A.newGame(); G.turn = 1;
move(XY(5,17), XY(5,18));
ok(G.winner === 1 && G.reason === 'goal', `蓝方走进下行中点 → 蓝方胜`);

/* ============================================================
   4. 边界额外步：不得沿边界
   ============================================================ */
A.newGame();
G.pos = XY(3,0);                                   // 上边界
let ms = A.movesAt(G.pos, true);
ok(ms.length > 0 && ms.every(m => ((m.to / G.W)|0) === 1),
   `上边界 (3,0) 限制模式只能离开边界：${ms.map(m=>P(m.to)).join(' ')}`);
ok(!ms.some(m => m.to === XY(2,0) || m.to === XY(4,0)),
   `上边界 (3,0) 限制模式禁止左右`);

A.newGame();
G.pos = XY(0,5);                                   // 左边界
ms = A.movesAt(G.pos, true);
ok(!ms.some(m => m.to === XY(0,4) || m.to === XY(0,6)),
   `左边界 (0,5) 限制模式禁止上下：${ms.map(m=>P(m.to)).join(' ')}`);

A.newGame();
ms = A.movesAt(XY(0,0), true);                     // 左上角
ok(ms.length === 1 && ms[0].to === XY(1,1),
   `左上角限制模式仅允许斜向离开：${ms.map(m=>P(m.to)).join(' ')}`);

/* 无限制时边界可以沿边界走 */
A.newGame();
ms = A.movesAt(XY(3,0), false);
ok(ms.some(m => m.to === XY(4,0)), `无限制时上边界可以向右走`);

/* ============================================================
   5. 边界触发
   ============================================================ */
A.newGame();
G.turn = 0;
move(XY(3,1), XY(3,0));
ok(G.chain === 1 && G.restrict === true,
   `走到上边界 → 连锁=${G.chain} 禁沿边界=${G.restrict}`);

/* 中心出发不触发 */
A.newGame();
G.turn = 0;
move(XY(5,9), XY(6,9));
ok(G.chain === 0 && G.turn === 1 && G.restrict === false,
   `内部走子不触发 → 换手（chain=${G.chain}, turn=${G.turn}）`);

/* ============================================================
   6. 路径触发 —— 判定「落点」是否是本步之前己方边的端点
   ============================================================ */
A.newGame();
G.turn = 0;
move(XY(5,9), XY(6,9));            // 红方第一条边 (5,9)-(6,9)，无触发 → 换手
ok(G.owner.size === 1 && G.turn === 1, `红方画下 1 条边后换手`);

/* 6a. 落点不是己方旧边端点 → 不触发
      红方从 (6,9) 走到 (7,10)，落点 (7,10) 上没有任何红方旧边 */
G.turn = 0; G.pos = XY(6,9);
const trigA = A.pathTriggered(XY(6,9), XY(7,10), XY(6,9) * 209 + XY(7,10), 0);
ok(trigA === false, `落点无己方旧边 → 不触发（起点 (6,9) 虽是端点但不算）`);

/* 6b. 落点是己方旧边端点 → 触发
      红方从 (7,9) 走回 (6,9)，(6,9) 正是旧边 (5,9)-(6,9) 的端点 */
G.turn = 0;
const k2 = XY(7,9) * 209 + XY(6,9);
/* 先补一条 (6,9)-(7,9) 的红边，否则 (7,9)→(6,9) 这条边不可走 */
G.owner.set(XY(6,9) * 209 + XY(7,9), 0);
const trigB = A.pathTriggered(XY(7,9), XY(6,9), k2, 0);
ok(trigB === true, `落点是己方旧边端点 → 触发`);

/* 6c. 落点是「本步新边」的另一端而已、并不连着更早的己方边 → 不触发 */
A.newGame();
G.turn = 0;
G.pos = XY(1,1);
const kc = XY(1,1) * 209 + XY(2,2);
ok(A.pathTriggered(XY(1,1), XY(2,2), kc, 0) === false,
   `空盘首次落笔不触发（无可比较的旧边）`);

/* 6d. 落点连着的是「对方」的边 → 不触发 */
A.newGame();
G.owner.set(XY(2,2) * 209 + XY(3,2), 1);   // 蓝方边，端点在 (2,2)
ok(A.pathTriggered(XY(1,1), XY(2,2), XY(1,1) * 209 + XY(2,2), 0) === false,
   `落点只连着对方边 → 不触发`);

/* 6e. 旧边属于自己、且落点确为其端点 → 触发 */
A.newGame();
G.owner.set(XY(2,2) * 209 + XY(3,2), 0);   // 红方边，端点在 (2,2)
ok(A.pathTriggered(XY(1,1), XY(2,2), XY(1,1) * 209 + XY(2,2), 0) === true,
   `落点是己方旧边端点 → 触发`);

/* 6f. 实战：触发后强制续走 */
A.newGame();
G.turn = 0;
move(XY(5,9), XY(6,9));                    // 红方边1 → 换手
G.owner.set(XY(6,9) * 209 + XY(7,9), 0);   // 补一条红边，使 (6,9) 具备走回条件
G.turn = 0; G.pos = XY(7,9);
A.applyMove(XY(6,9));                      // 落点 (6,9) 是旧边端点 → 应触发
flush();
ok(G.chain >= 1, `踩回自家路径 → 连锁（chain=${G.chain}）`);

/* ============================================================
   7. 连锁会持续到终局
   ============================================================ */
A.newGame();
G.mode='pvp'; G.turn=0;
let steps = 0;
while (G.winner === null && steps < 3000){
  const mv = A.movesAt(G.pos, G.restrict);
  if (!mv.length) break;
  const pick = mv.find(m => m.to !== G.T[1-G.turn]) || mv[0];
  A.applyMove(pick.to);
  flush();
  steps++;
}
ok(G.winner !== null,
   `一直走到终局：${steps} 步，winner=${G.winner} reason=${G.reason}`);

/* ============================================================
   8. 随机对局压力测试
   ============================================================ */
let goals=0, suic=0, stuck=0, draws=0, unfinished=0;
const NGAMES = 40;
for (let gi=0; gi<NGAMES; gi++){
  G.size = ['s','m','l'][gi % 3];
  G.mode = 'pvp';
  G.cover = (gi % 7 === 0);
  G.life  = (gi % 5 === 0);
  A.newGame();
  let n = 0;
  while (G.winner === null && n < 3000){
    const mv = A.movesAt(G.pos, G.restrict);
    if (!mv.length) break;
    A.applyMove(mv[Math.floor(Math.random()*mv.length)].to);
    flush();
    n++;
  }
  if (G.winner === null) unfinished++;
  else if (G.reason === 'goal') goals++;
  else if (G.reason === 'suicide') suic++;
  else if (G.reason === 'stuck') stuck++;
  else if (G.reason === 'draw') draws++;
}
console.log(`      ${NGAMES} 局随机：goal=${goals} suicide=${suic} stuck=${stuck} draw=${draws} 未结束=${unfinished}`);
ok(unfinished === 0, `${NGAMES} 局全部正常终局`);

/* ============================================================
   9. AI 合法性（三尺寸 × 三难度）
   ============================================================ */
G.cover=false; G.life=false;
for (const size of ['s','m','l']){
  for (const diff of ['simple','medium','hard']){
    G.size=size; G.diff=diff; G.mode='pvp';
    A.newGame();
    let legal = true, cnt = 0;
    const t0 = Date.now();
    for (let i=0;i<30 && G.winner===null;i++){
      G.turn = 1;
      const m = A.aiThink();
      if (!m) break;
      if (!A.movesAt(G.pos, G.restrict).some(x => x.to === m.to)){ legal = false; break; }
      A.applyMove(m.to);
      flush();
      cnt++;
    }
    ok(legal, `${size}/${diff}: AI 连走 ${cnt} 手全部合法 (${Date.now()-t0}ms)`);
  }
}

/* ============================================================
   10. AI 不会自杀
   ============================================================ */
G.size='m'; G.diff='hard'; G.mode='pvp';
A.newGame();
G.turn = 1;
G.pos  = XY(5,1);                 // 蓝方贴着自杀格 (5,0)
const m10 = A.aiThink();
ok(m10 && m10.to !== XY(5,0), `AI 不主动自杀：选择 ${m10 ? P(m10.to) : 'null'}`);

/* AI 会抓住必胜 */
A.newGame();
G.turn = 1;
G.pos  = XY(5,17);                // 蓝方一步可胜（下行中点）
const m10b = A.aiThink();
ok(m10b && m10b.to === XY(5,18), `AI 抓住一步必胜：选择 ${m10b ? P(m10b.to) : 'null'}`);

/* ============================================================
   11. 变体规则
   ============================================================ */
G.diff='medium';
G.cover = true; G.life = false;
G.size='m'; A.newGame();
ok(A.hashOf().length > 0, `覆盖模式可生成局面哈希`);
G.cover = false;

G.life = true; G.lifeLen = 3;
A.newGame();
G.mode='pvp'; G.turn=0;
move(XY(5,9), XY(6,9));
const ekey0 = Array.from(G.owner.keys())[0];
let aliveRounds = 0;
while (G.owner.has(ekey0) && aliveRounds < 30){
  const mv = A.movesAt(G.pos, G.restrict);
  if (!mv.length) break;
  A.applyMove(mv.find(m => m.to !== G.T[1-G.turn]) ? mv.find(m => m.to !== G.T[1-G.turn]).to : mv[0].to);
  flush();
  aliveRounds++;
  if (G.winner !== null) break;
}
ok(!G.owner.has(ekey0) || G.winner !== null,
   `寿命模式：边在 ${aliveRounds} 回合后变中立或对局已终局`);

G.life = false; G.cover = false;

/* ============================================================
   12. 地狱模式已移除
   ============================================================ */
ok(typeof G.hell === 'undefined', `地狱模式已移除（G.hell === undefined）`);

console.log(fail === 0 ? '\n=== 全部通过 ===' : `\n=== 失败 ${fail} 项 ===`);
process.exit(fail === 0 ? 0 : 1);
