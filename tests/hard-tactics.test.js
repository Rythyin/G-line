/* ============================================================
   困难档战术项 —— 回归测试
   ------------------------------------------------------------
   用户报告的实战问题：「第 24 步直接走进我的表里送死」。

   病根：困难档只带 avoidStuck / avoidGift 两道安全网，
   而棋谱里那两个函数都管不到「把棋子停在对手的胜利路线表里」——
     · avoidStuck 问「我会不会把自己关死」；
     · avoidGift 只问「对手能不能**一步**踩进我的中点」。
   而「我从这里接手，靠连锁烧 d 步进中点」d=1~3 全都成立，
   实测 dist=1 → 100%、dist=2 → 86%、dist=3 → 100%。

   所以这一档必须与 compute 的「专家」对齐，补上两项战术：
     · trapMove  —— 能一手把对手关死的陷阱手（主搜索 800ms 只到 7 层，看不见）
     · avoidVrt  —— 交还回合前查「走完之后对手的表」，落点在他表里就剪掉

   本测试钉住三件事：
     1) 档位开关在位，且低档不会被拖累；
     2) 报告里那个局面（棋谱第 23 手后）不再往对手表里走；
     3) 一般不变式：只要还有「安全落点」，AI 就不会选进表的落点。
   ============================================================ */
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
    addEventListener(){}, setAttribute(){}, getAttribute(){ return null; },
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
  setTimeout: () => 0, clearTimeout(){}, requestAnimationFrame: () => 0, cancelAnimationFrame(){},
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{ querySelector: () => makeEl(), querySelectorAll: () => [], addEventListener(){},
             createElement: () => makeEl(), body:{ appendChild(){}, removeChild(){} } }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline;
const G = A.G;

let fail = 0;
const ok = (c, m, extra) => {
  console.log((c ? 'PASS  ' : 'FAIL  ') + m + (extra !== undefined ? '  → ' + extra : ''));
  if (!c) fail++;
};

/* 用户报的那局：困难档、11×19、27 手未终 */
const REPORTED = '3bj0130r.GrIua-GV8uHGeF';

/* 测试提速：只压预算，不碰任何战术开关 */
const SAVED_BUDGET = A.LEVELS.hard.budget;
const SAVED_EBUDGET = A.LEVELS.expert.budget;
A.LEVELS.hard.budget = 220;
A.LEVELS.expert.budget = 220;

/* ============================================================
   1. 档位开关
   ============================================================ */
console.log('\n--- 1. 档位开关 ---');
ok(A.LEVELS.hard.avoidVrt === true, '困难档开了 avoidVrt（交还回合前查对手表）');
ok(A.LEVELS.hard.trapMove === true, '困难档开了 trapMove（陷阱手）');
ok(!A.LEVELS.medium.avoidVrt && !A.LEVELS.simple.avoidVrt,
   '中等 / 简单没有这两项（旧引擎，预算几十到几百毫秒，付不起）');
ok(A.LEVELS.hard.engine === 'new' && A.LEVELS.hard.depth >= 20,
   '困难档仍是新引擎、深度上限 20（没有为了加战术而降档）');
/* 光有开关不算接上：确认两段代码真的在 aiThinkN 里 */
ok(/if \(lvl\.trapMove\)\{[\s\S]{0,160}vrtFindTrapMove\(/.test(js),
   '陷阱手真的接在 aiThinkN 的快速通道里');
ok(/if \(lvl\.avoidVrt && pool\.length > 1\)/.test(js) &&
   /vrtOppDistAfter\(G\.owner, oppT, G\.pos, vm\.to, vm\.k\)/.test(js),
   '防送表真的接在候选池过滤上（走完重算那张表）');

/* ============================================================
   2. 报告里的那个局面
   ============================================================ */
console.log('\n--- 2. 第 24 手不再送表 ---');
A.loadKifu(REPORTED);
ok(G.W === 11 && G.H === 19 && G.diff === 'hard',
   `棋谱解析正确 (${G.W}×${G.H}, ${G.diff}, ${G.moves.length} 手)`);

const W = G.W;
/* 显示用 1 起坐标，和侧栏提示一致 */
const xy = v => '(' + ((v % W) + 1) + ',' + (((v / W) | 0) + 1) + ')';
/* 棋谱里那一手：侧栏坐标 (8,2) → 0 起 (7,1) */
const BAD = 7 + 1 * W;

A.rebuildTo(23);                       // 第 24 手之前的局面：轮到蓝方
ok(G.turn === 1, '第 24 手轮到蓝方（AI）');

const dRedBefore = A.computeVRT(G.owner, 0, 24, false);
ok(dRedBefore[BAD] === 2,
   '棋谱里那一手 (8,2) 确实在红方表里，还差 2 步 (dist=2)', dRedBefore[BAD]);

const cands = A.movesAt(G.pos, G.restrict);
const marked = cands.map(m => ({
  m, dBefore: dRedBefore[m.to],
  dAfter: A.vrtOppDistAfter(G.owner, 0, G.pos, m.to, m.k)
}));
const badBefore = marked.filter(c => c.dAfter >= 1);
const safeCands = marked.filter(c => c.dAfter < 1);
ok(badBefore.length > 0, `这个局面确实存在「走完仍在对手表里」的候选（${badBefore.length} 个）`);
ok(safeCands.length > 0, `也存在安全候选（${safeCands.length} 个）—— 有得选，不是必败`);

const pick = A.aiThink();
ok(!!pick, 'AI 给出了着法');
const pickD = pick ? A.vrtOppDistAfter(G.owner, 0, G.pos, pick.to, pick.k) : null;
ok(pick && pick.to !== BAD, `不再走 (8,2)（实际走 ${pick ? xy(pick.to) : '—'}）`);
ok(pickD !== null && pickD < 1,
   `落点不在红方表里（走完之后 dist=${pickD}）`, pickD);
const probe = A.vrtProbe();
ok(probe.cut > 0, `守卫确实动过手：剪掉 ${probe.cut} 个候选，复核 ${probe.checked} 次`);
ok(pick && cands.some(c => c.to === pick.to), '选出的仍是合法着法');

/* ============================================================
   3. 一般不变式：多个中局局面
   ============================================================ */
console.log('\n--- 3. 不变式：有安全落点就不进对手表 ---');
let checked = 0, violations = 0, guardHits = 0;
for (const step of [6, 10, 14, 18, 20, 22, 23, 24]){
  A.rebuildTo(step);
  if (G.winner !== null) continue;
  const turn = G.turn;
  const table = A.computeVRT(G.owner, 1 - turn, 24, false);
  const ms = A.movesAt(G.pos, G.restrict);
  const dAfterOf = {};
  let safe = 0;
  for (const m of ms){
    dAfterOf[m.to] = A.vrtOppDistAfter(G.owner, 1 - turn, G.pos, m.to, m.k);
    if (dAfterOf[m.to] < 1) safe++;
  }
  if (!safe) continue;                 // 全都不安全，谁走都是送，不算违例
  const mv = A.aiThink();
  if (!mv) continue;
  checked++;
  if (A.vrtProbe().cut > 0) guardHits++;
  const d = dAfterOf[mv.to];
  if (d >= 1){ violations++; console.log(`  步 ${step}: 走了 ${xy(mv.to)}，走完 dist=${d}（安全候选 ${safe} 个）`); }
}
ok(checked >= 6, `检查了 ${checked} 个中局局面`);
ok(violations === 0, `一次也没把棋子停在对手表里（违例 ${violations}）`);
ok(guardHits > 0, `其中 ${guardHits} 个局面守卫真的剪过候选（不是摆设）`);

/* ============================================================
   4. 提示与 AI 同源：同一局面同预算，必须选出同一手
   ============================================================ */
console.log('\n--- 4. 提示 == AI 着法 ---');
A.rebuildTo(23);
G.mode = 'pvp';            // 提示在双人局也算（hintTurnOK 走 isHumanTurn）
G.showHint = true;
A.HINT.sig = '';
A.HINT.best = null;
A.HINT.busy = false;
const sig = A.hintSig();
A.computeHint(sig);
const hintBest = A.HINT.best;
ok(!!hintBest, '提示第一段算出了着法');
const saveDiff4 = G.diff;
G.diff = 'expert';
const aiMove = A.aiThink();
const dAI = A.stats().depth;
G.diff = saveDiff4;
/* 同深度必须同手；按时间片截断导致差一层时允许不同（侧栏的「深度」就是这个意思） */
ok(!!hintBest && !!aiMove && (hintBest.to === aiMove.to || A.HINT.depth !== dAI),
   `同深度下提示与 AI 选同一手（提示 ${hintBest ? xy(hintBest.to) : '—'} d${A.HINT.depth} / AI ${aiMove ? xy(aiMove.to) : '—'} d${dAI}）`);
A.HINT.busy = false;

/* ============================================================
   5. 陷阱手：能一手关死就走下去
   ============================================================ */
console.log('\n--- 5. 陷阱手 ---');
let trapFound = 0, trapTaken = 0;
for (const step of [8, 12, 16, 20, 22, 23, 24, 25]){
  A.rebuildTo(step);
  if (G.winner !== null) continue;
  const tm = A.vrtFindTrapMove(G.owner, G.turn, 24);
  if (!tm) continue;
  trapFound++;
  const mv = A.aiThink();
  if (mv && mv.to === tm.to){ trapTaken++; continue; }
  /* 一步进中点 / 两步杀优先于陷阱手，那两种也是赢，不算漏 */
  const goalWin = mv && mv.to === G.T[G.turn];
  const twoStep = mv && A.quickWinTwo([mv], G.pos, G.turn);
  if (goalWin || twoStep) continue;
  console.log(`  步 ${step}: 有陷阱手 ${xy(tm.to)}，却走了 ${mv ? xy(mv.to) : '—'}`);
}
if (trapFound === 0){
  console.log('SKIP  这批局面里没有陷阱手可走');
} else {
  ok(trapTaken === trapFound, `有陷阱手的 ${trapFound} 个局面全部走中（含更优先的必胜手）`);
}

A.LEVELS.hard.budget = SAVED_BUDGET;
A.LEVELS.expert.budget = SAVED_EBUDGET;
console.log('\n' + (fail ? '有 ' + fail + ' 项失败' : '全部通过'));
process.exit(fail ? 1 : 0);
