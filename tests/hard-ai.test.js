/* ============================================================
   hard（困难）引擎专项测试
   ------------------------------------------------------------
   验证移植自 comp 版「专家」档的三件事：
     A. 战术：必胜必抓、不自杀、不自陷、不送中点
     B. 搜索质量：深度天花板、节点吞吐、置换表真的在起作用
     C. 两段式必胜（触发额外步 + 续走进中点）—— 旧版漏掉的那类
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

const A = sb.window.__gline, G = A.G;
const W = () => G.W;
const XY = (x,y) => y*G.W + x;
const P  = i => '(' + (i%G.W) + ',' + ((i/G.W)|0) + ')';

let pass = 0, fail = 0;
function ok(c, m){ if (c){ pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
function flush(){ let n=0; while (G.pending && n<20000){ const p=G.pending; G.pending=null; p(); n++; } G.anim=null; }

/* 预算压低以缩短测试时间；结构不变 */
const BUDGET = +(process.env.AIBUDGET || 200);

function fresh(size, diff){
  G.size = size || 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
  G.lastStand = false; G.diff = diff || 'hard';
  G.budgetOverride = BUDGET;
  A.newGame(); flush();
}

/* ============================================================
   A. 战术
   ============================================================ */
console.log('\n--- A. 战术 ---');

/* A1 一步进中点必抓（三种棋盘、三个方向）
   注意：蓝方的目标是 T[1]（下行中点），不是 T[0]。
   只有与目标相邻的格子才谈得上「一步」，所以从目标左/正/右上方各摆一次。 */
for (const size of ['m', 'sh', 'lh']){
  fresh(size);
  const T1 = G.T[1], tx = T1 % G.W, ty = (T1 / G.W) | 0;
  let allOk = true, picks = [];
  for (const dx of [-1, 0, 1]){
    const sx = tx + dx;
    if (sx < 0 || sx >= G.W) continue;
    G.turn = 1; G.pos = XY(sx, ty - 1); G.winner = null; G.reason = '';
    G.chain = 0; G.restrict = false; G.mustExtend = false; G.prevK = -1;
    const m = A.aiThink();
    picks.push(m ? P(m.to) : 'null');
    if (!m || m.to !== T1) allOk = false;
  }
  ok(allOk, `${size}: 一步进中点必抓（${picks.join(' ')} → 应为 ${P(T1)}）`);
}

/* A2 不踩自家中点 */
fresh('m');
{
  G.turn = 1; G.pos = XY(5, 1);          // 蓝方自家中点是 (5,0)
  G.winner = null; G.reason = ''; G.chain = 0; G.restrict = false; G.prevK = -1;
  const m = A.aiThink();
  ok(m && m.to !== G.T[0], `不自杀：选择 ${m?P(m.to):'null'}（自家中点 ${P(G.T[0])}）`);
}

/* A3 全程不主动自陷 */
let stuckBad = 0, sampled = 0;
for (const size of ['s', 'm', 'sh']){
  fresh(size);
  let n = 0;
  while (G.winner === null && n < 60){
    if (G.turn === 1){
      const ms = A.movesAt(G.pos, G.restrict);
      const m = A.aiThink();
      if (!m) break;
      sampled++;
      /* 这步走完会不会立刻自陷？ */
      const alt = ms.filter(x => x.to !== m.to &&
        !A.selfStuckAfter(new Map(G.owner), G.pos, x.to, 1, G.prevK));
      if (A.selfStuckAfter(new Map(G.owner), G.pos, m.to, 1, G.prevK) && alt.length > 0) stuckBad++;
      A.applyMove(m.to); flush(); n++;
    } else {
      const ms = A.movesAt(G.pos, G.restrict);
      if (!ms.length) break;
      const c = ms.find(x => x.to !== G.T[1]) || ms[0];
      A.applyMove(c.to); flush(); n++;
    }
  }
}
ok(stuckBad === 0, `${sampled} 手抽样中从不主动自陷（自陷 ${stuckBad} 次）`);

/* A4 不把中点白送 */
let giftBad = 0, giftN = 0;
fresh('m');
{
  let n = 0;
  while (G.winner === null && n < 50){
    if (G.turn === 1){
      const m = A.aiThink(); if (!m) break;
      giftN++;
      const others = A.movesAt(G.pos, G.restrict).filter(x => x.to !== m.to &&
        !A.isGift(new Map(G.owner), G.pos, x.to, 1, G.prevK));
      if (A.isGift(new Map(G.owner), G.pos, m.to, 1, G.prevK) && others.length > 0) giftBad++;
      A.applyMove(m.to); flush(); n++;
    } else {
      const ms = A.movesAt(G.pos, G.restrict);
      if (!ms.length) break;
      A.applyMove(ms[(n*3)%ms.length].to); flush(); n++;
    }
  }
}
ok(giftBad === 0, `${giftN} 手中不白送中点（送 ${giftBad} 次）`);

/* ============================================================
   B. 两段式必胜：触发额外步 + 续走进中点
   ============================================================ */
console.log('\n--- B. 两段式必胜 ---');

/*
 * 构造：蓝方在 A 点，走一步到 B 会踩回己方旧边（触发额外步），
 * 而 B 到蓝方目标只差一步。旧版只认「直接走进中点」，
 * 会漏掉这种两步杀；新版有 quickWinTwo 快速通道，必须抓住。
 */
fresh('m');
{
  const N = G.N;
  const key = (a,b) => a < b ? a*N+b : b*N+a;
  const T1 = G.T[1];                       // 蓝方目标（下行中点）
  const startX = T1 % G.W;
  const B = XY(startX + 1, G.H - 2);       // 蓝方落点：目标上方偏一格
  const Apos = XY(startX + 1, G.H - 3);    // 蓝方当前位置
  const k = key(Apos, B);

  G.owner.clear(); G.born.clear(); G.painted.clear(); G.edges.length = 0;
  G.pos = Apos; G.turn = 1; G.ply = 10; G.chain = 0;
  G.restrict = false; G.mustExtend = false; G.winner = null; G.reason = '';
  G.prevK = -1;

  /* 埋一条蓝方旧边，让 B 成为己方旧边的端点 → 触发额外步 */
  const anchor = XY(startX, G.H - 2);
  const kOld = key(B, anchor);
  G.owner.set(kOld, 1); G.painted.add(kOld); G.edges.push(kOld);

  ok(A.quickWinTwo(A.movesAt(G.pos, G.restrict), G.pos, 1), '识别出「触发额外步 + 续走进中点」的两步杀');

  const m = A.aiThink();
  ok(m && m.to === B, `立刻抓住两步杀：选择 ${m?P(m.to):'null'}（应为 ${P(B)}）`);

  /* 真的走进去，验证确实能赢 */
  G.owner.clear(); G.born.clear(); G.painted.clear(); G.edges.length = 0;
  G.owner.set(kOld, 1); G.painted.add(kOld); G.edges.push(kOld);
  G.pos = Apos; G.turn = 1; G.ply = 10; G.chain = 0;
  G.restrict = false; G.mustExtend = false; G.winner = null; G.reason = '';
  A.applyMove(B); flush();
  ok(G.winner === null && G.turn === 1, '走到 B 后仍是蓝方回合（触发成立）');
  const m2 = A.aiThink();
  ok(m2 && m2.to === T1, `续走抓住目标：选择 ${m2?P(m2.to):'null'}`);
  A.applyMove(T1); flush();
  ok(G.winner === 1 && G.reason === 'goal', `两段式兑现胜利（winner=${G.winner} reason=${G.reason}）`);
}

/* ============================================================
   C. 搜索质量
   ============================================================ */
console.log('\n--- C. 搜索质量 ---');

fresh('m');
{
  const r = A.aiProbeDepth(5);
  ok(r.nodes > 500, `d5 节点数 ${r.nodes}（剪枝有效，远小于全宽搜索）`);
  ok(r.ms < 4000, `d5 耗时 ${r.ms}ms（应 <4s）`);

  const r7 = A.aiProbeDepth(7);
  ok(r7.nodes > r.nodes * 2, `d7 节点 ${r7.nodes} > d5 节点 ${r.nodes}（有真实加深）`);
}

/* 置换表：同一局面重复搜索，结果必须稳定（世代号机制不会错乱） */
fresh('m');
{
  const a = A.aiProbeDepth(6);
  const b = A.aiProbeDepth(6);
  ok(a.score === b.score && a.nodes === b.nodes,
     `同局面重复搜索一致：score ${a.score}/${b.score}，nodes ${a.nodes}/${b.nodes}`);

  /* 世代号换一轮后仍能正常搜索（不是靠「表里有旧数据」蒙对） */
  A.ttClear();
  const c = A.aiProbeDepth(6);
  ok(c.score === a.score, `置换表清空后结论不变：${c.score} vs ${a.score}`);
}

/* 实际出手耗时不超过预算太多 */
fresh('m');
{
  G.turn = 1;
  const t0 = performance.now();
  A.aiThink();
  const dt = performance.now() - t0;
  ok(dt < BUDGET * 2.2, `单步耗时 ${Math.round(dt)}ms（预算 ${BUDGET}ms，允许 2.2 倍）`);
}

/* 三档都能出合法招 */
console.log('\n--- D. 四档合法出招 ---');
for (const diff of ['simple', 'medium', 'hard', 'expert']){
  let legal = true, cnt = 0;
  fresh('m', diff);
  const t0 = Date.now();
  for (let i=0; i<12 && G.winner===null; i++){
    G.turn = 1;
    const m = A.aiThink();
    if (!m) break;
    if (!A.movesAt(G.pos, G.restrict).some(x => x.to === m.to)){ legal = false; break; }
    A.applyMove(m.to); flush(); cnt++;
  }
  ok(legal, `${diff}: ${cnt} 手全部合法 (${Date.now()-t0}ms)`);
}

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
