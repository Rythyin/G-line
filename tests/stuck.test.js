/* 困毙方向回归：实战(applyMove) 与 复盘(replayMove) 必须给出同样的胜负与理由 */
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
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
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
const P = i => '(' + (i % G.W) + ',' + ((i / G.W) | 0) + ')';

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

let s = 777;
const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };

/* ============================================================
   1. 实战 vs 复盘：胜负 + 理由 完全一致
   ============================================================ */
console.log('--- 实战 / 复盘 结论一致性 ---');
let games = 0, diffs = 0, stuckCases = 0, stuckExtCases = 0;
const bad = [];

for (let t = 0; t < 120; t++){
  const size = ['m','s','mh','lh'][t % 4];
  G.size = size; G.mode = 'pvp'; G.cover = (t % 3 === 1); G.life = (t % 5 === 2);
  G.lifeLen = 3;
  A.newGame(); flush();

  const rec = [];
  let n = 0;
  while (G.winner === null && n < 2500){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    const pick = ms[Math.floor(rnd() * ms.length) % ms.length];
    rec.push({ from:G.pos, to:pick.to });
    A.applyMove(pick.to); flush();
    n++;
  }
  const lw = G.winner, lr = G.reason;
  games++;

  A.rebuildTo(0, -1);
  for (let i = 0; i < rec.length; i++){
    A.replayMove(rec[i].from, rec[i].to);
    if (G.winner !== null) break;
  }
  if (G.winner !== lw || G.reason !== lr){
    diffs++;
    if (bad.length < 4) bad.push({ size, steps:rec.length, live:[lw,lr], replay:[G.winner,G.reason] });
  }
  if (lr === 'stuck') stuckCases++;
  if (lr === 'stuckExt') stuckExtCases++;
}
ok(diffs === 0, `${games} 局实战/复盘结论一致（差异 ${diffs} 局）`);
bad.forEach(b => console.log('   ', JSON.stringify(b)));
console.log(`   其中 普通困毙 ${stuckCases} 局，额外步困毙 ${stuckExtCases} 局`);

/* ============================================================
   2. 判负方向：无路可走的一方必须是输家
   ============================================================ */
console.log('\n--- 困毙判负方向 ---');
let checked = 0, reversed = 0;

for (let t = 0; t < 200; t++){
  G.size = ['m','sh','mh'][t % 3];
  G.mode = 'pvp'; G.cover = false; G.life = false;
  A.newGame(); flush();

  let n = 0;
  while (G.winner === null && n < 2500){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms[Math.floor(rnd() * ms.length) % ms.length].to);
    flush(); n++;
  }
  if (G.reason !== 'stuck' && G.reason !== 'stuckExt') continue;
  checked++;
  /* 判完之后 G.turn 就是「该走却走不动」的一方 */
  if (G.winner === G.turn) reversed++;
}
ok(reversed === 0, `${checked} 次困毙，判负方向全部正确（判反 ${reversed} 次）`);

/* ============================================================
   3. 定向：额外步中自陷 —— 蓝方该再走一步却无处可走 → 红方胜
   ============================================================ */
console.log('\n--- 定向：额外步中无路可走 ---');

/* 边键：按「当前」棋盘的 N 计算，不能用载入前的值 */
const key = (a,b) => { const n = G.N; return a < b ? a*n + b : b*n + a; };
const DIRS = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
/* 15×15 的坐标；W 由 setupTrap 里按实际棋盘取，避免用到上一局的尺寸 */
const CW = 15;
const at = 6*CW+6, land = 7*CW+7, old = 8*CW+8;

/* 复现同一局面并落子（供实战/复盘两条路径共用） */
function setupTrap(){
  /* 直接用 15×15：载入一份同尺寸空棋谱以建好 NB/DIST/T，再手工摆局 */
  /*
   * loadKifu 会顺带把界面切进复盘态（棋子只是载入的棋谱，不能直接落子）。
   * 这些用例只借它把 NB / DIST / T 建起来，之后是手工摆局 + 直接调 applyMove
   * —— 复盘态下 applyMove 是会被拒的（那是对的产品行为），所以先退出复盘。
   */
  A.loadKifu('3ff00200.');
  A.exitReview();
  G.mode = 'pvp'; G.cover = false; G.life = false;
  A.rebuildTo(0, -1);

  const W = G.W, N = G.N;
  G.pos = at; G.turn = 1; G.ply = 0; G.chain = 0;
  G.restrict = false; G.mustExtend = false; G.winner = null; G.reason = '';
  G.owner.clear(); G.born.clear(); G.painted.clear(); G.edges.length = 0;

  /* 蓝方旧边 (7,7)-(8,8)：落点即己方旧边端点 → 触发额外步 */
  G.owner.set(key(land, old), 1);
  G.painted.add(key(land, old)); G.edges.push(key(land, old));

  /* 把 (7,7) 其余邻边全部占掉，让蓝方落子后无处可走 */
  for (const [dx,dy] of DIRS){
    const nx = 7+dx, ny = 7+dy;
    if (nx<0||ny<0||nx>=W||ny>=W) continue;
    const kk = key(land, ny*W+nx);
    if (kk === key(land, at) || G.owner.has(kk)) continue;
    G.owner.set(kk, 0); G.painted.add(kk); G.edges.push(kk);
  }
}

setupTrap();
ok(A.pathTriggered(at, land, key(at, land), 1) === true, '落点触发「己方路径」→ 蓝方应得额外步');

A.applyMove(land); flush();

ok(G.reason === 'stuckExt', `理由标记为「额外步中困毙」(实际 ${G.reason})`);
ok(G.winner === 0, `无路可走的是蓝方 → 红方胜 (实际 winner=${G.winner})`);
console.log('   文案：' + (G.winner === 0 ? '红方' : '蓝方') + '获胜 · ' +
  (G.reason === 'stuckExt' ? '蓝方还需再走一步（额外步），却已无路可走' : G.reason));

/* 复盘同局面必须一致：重新摆局后用 replayMove 走同一步 */
setupTrap();
A.replayMove(at, land);
ok(G.reason === 'stuckExt' && G.winner === 0,
   `复盘同一局面结论一致 (winner=${G.winner}, reason=${G.reason})`);

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
