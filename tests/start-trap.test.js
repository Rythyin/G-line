/* 踏入「已封死的起点」时的胜负判定：两条分支都要单独验
 *   分支 A：落点不是己方旧边端点 → 不触发额外步 → 换手 → 对手被困在起点 → 走子方【胜】
 *   分支 B：落点是己方旧边端点     → 触发额外步 → 自己还欠一步 → 走子方【负】
 */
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
  /* innerHTML 被赋值时同步一份纯文本到 textContent，模拟浏览器行为 */
  let _html = '', _text = '';
  Object.defineProperty(el, 'innerHTML', {
    get(){ return _html; },
    set(v){
      _html = String(v);
      _text = _html.replace(/<[^>]*>/g, '');
    }
  });
  Object.defineProperty(el, 'textContent', {
    get(){ return _text; },
    set(v){ _text = String(v); _html = String(v); }
  });
  return el;
}
const store = {};
/*
 * 关键：按选择器缓存元素。
 * 若每次 querySelector 都新建一个 mock，脚本写进 #resTitle 的内容
 * 与测试随后读到的就是两个不同对象，断言永远拿到空串。
 */
const elCache = {};
function elFor(sel){
  if (!elCache[sel]) elCache[sel] = makeEl();
  return elCache[sel];
}
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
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
const W = 15, N = 225;
const C = 7*W + 7;              /* 中心 = 起点 */
const ENTRY = 6*W + 6;          /* 从左上斜插进来 */
const DIRS = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
const P = i => '(' + (i % W) + ',' + ((i / W) | 0) + ')';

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

const key = (a,b) => a < b ? a*N + b : b*N + a;

/*
 * 摆出「中心 8 条边里 7 条已占、只留 ENTRY 方向一条」的局面。
 * 参数 ownerOf：一个函数，决定其余 7 条边归谁 —— 用来分别触发/不触发路径判定。
 */
function setup(ownerOf){
  /*
   * loadKifu 会顺带把界面切进复盘态（棋子只是载入的棋谱，不能直接落子）。
   * 这些用例只借它把 NB / DIST / T 建起来，之后是手工摆局 + 直接调 applyMove
   * —— 复盘态下 applyMove 是会被拒的（那是对的产品行为），所以先退出复盘。
   */
  A.loadKifu('3ff00200.');
  A.exitReview();
  G.mode = 'pvp'; G.cover = false; G.life = false;
  A.rebuildTo(0, -1);

  G.pos = ENTRY; G.turn = 1; G.ply = 0; G.chain = 0;
  G.restrict = false; G.mustExtend = false; G.winner = null; G.reason = '';
  G.owner.clear(); G.born.clear(); G.painted.clear();
  G.edges.length = 0; G.history.length = 0;

  const entryK = key(ENTRY, C);
  let i = 0;
  for (const [dx,dy] of DIRS){
    const nx = 7+dx, ny = 7+dy;
    if (nx<0||ny<0||nx>=W||ny>=W) continue;
    const kk = key(C, ny*W+nx);
    if (kk === entryK) continue;
    G.owner.set(kk, ownerOf(i++));
    G.painted.add(kk); G.edges.push(kk);
  }
  return entryK;
}

/* ── 分支 A：其余 7 条全归红方 → 落点不是蓝方旧边端点 → 不触发 ── */
console.log('=== 分支 A：不触发额外步 → 换手 → 对手被困 ===');
let ek = setup(() => 0);
ok(A.pathTriggered(ENTRY, C, ek, 1) === false, '落点不是蓝方旧边端点（不触发）');
G.turn = 1;                       /* 蓝方走 */
A.applyMove(C); flush();
console.log('   踏入后 winner=' + G.winner + ' reason=' + G.reason +
            ' chain=' + G.chain + ' mustExtend=' + G.mustExtend);
ok(G.mustExtend === false, '未欠额外步');
ok(G.turn === 0, '已换手给红方');
ok(G.winner === 1, '红方（对手）被困 → 蓝方胜');
ok(A.movesAt(G.pos, G.restrict).length === 0, '移动点确实无处可走');

/* ── 分支 B：其中一条归蓝方 → 落点是蓝方旧边端点 → 触发额外步 ── */
console.log('\n=== 分支 B：触发额外步 → 走子方还欠一步 → 走子方负 ===');
ek = setup(i => (i === 0 ? 1 : 0));   /* 第一条边归蓝方 */
ok(A.pathTriggered(ENTRY, C, ek, 1) === true, '落点是蓝方旧边端点（触发）');
G.turn = 1;
A.applyMove(C); flush();
console.log('   踏入后 winner=' + G.winner + ' reason=' + G.reason +
            ' chain=' + G.chain + ' mustExtend=' + G.mustExtend);
ok(G.reason === 'stuckExt', '标为「额外步中困毙」');
ok(G.winner === 0, '蓝方还欠一步却走不动 → 红方胜');
ok(G.mustExtend === false, '终局已归零 mustExtend');

/* ── 复盘必须与实战一致 ── */
console.log('\n=== 复盘一致性 ===');
setup(i => (i === 0 ? 1 : 0));
G.turn = 1;
A.replayMove(ENTRY, C);
ok(G.winner === 0 && G.reason === 'stuckExt',
   `replayMove 结论一致 (winner=${G.winner}, reason=${G.reason})`);
ok(G.mustExtend === false, 'replayMove 也把 mustExtend 归零');

setup(() => 0);
G.turn = 1;
A.replayMove(ENTRY, C);
ok(G.winner === 1 && G.reason === 'stuck',
   `分支 A 复盘一致 (winner=${G.winner}, reason=${G.reason})`);

/* ── 起点正是「非边界格被困」的唯一位置：换成非起点格应不可能 ── */
console.log('\n=== 几何命题 ===');
ok(A.isBoundary(C) === false, '起点是内部格（非边界）');
ok(C === ((15-1)>>1)*15 + ((15-1)>>1), '起点索引 = 棋盘中心');

/* ── 稀有结局的文案：只有「普通困毙 + 死在起点」才配「困毙绝杀！」 ── */
console.log('\n=== 结局文案 ===');

/* 直接跑真实的 showResult，读它写进 DOM 的结果，避免测试与实现各说各话 */
const titleEl = sb.document.querySelector('#resTitle');
const subEl   = sb.document.querySelector('#resSub');

function renderTitle(reason, pos, winner){
  G.reason = reason;
  G.pos = pos;
  G.winner = winner;
  titleEl.textContent = '';
  titleEl.innerHTML = '';
  subEl.textContent = '';
  A.showResult();
  return { text: titleEl.textContent, html: titleEl.innerHTML, sub: subEl.textContent };
}

/* 用 15×15（当前棋盘）验证四种情形 */
const START15 = 7*W + 7;
const OTHER15 = 5*W + 5;

let r = renderTitle('stuck', START15, 1);
ok(r.text === '困毙绝杀！蓝方获胜', `起点困毙 → 「${r.text}」`);
ok(r.html.indexOf('class="finisher"') > 0, '「困毙绝杀！」带金标高亮');
ok(r.sub.indexOf('被围困在起点，无路可走') > 0, `副标题说明死因：${r.sub}`);
/* 文案不再写「棋盘中心」—— 背水一战下起点并不在中心 */
ok(r.sub.indexOf('棋盘中心') < 0, '副标题不提「棋盘中心」（起点可被背水一战挪走）');

r = renderTitle('stuck', OTHER15, 1);
ok(r.text === '蓝方获胜', `非起点的普通困毙 → 「${r.text}」（不加金标）`);
ok(r.html.indexOf('finisher') < 0, '无金标');
ok(r.sub.indexOf('无路可走') > 0 && r.sub.indexOf('起点') < 0, `副标题为普通文案：${r.sub}`);

r = renderTitle('stuckExt', START15, 0);
ok(r.text === '红方获胜', `额外步困毙即便死在起点 → 「${r.text}」`);
ok(r.html.indexOf('finisher') < 0, '额外步困毙不套用金标');
ok(r.sub.indexOf('额外步') > 0, `副标题点明欠额外步：${r.sub}`);

r = renderTitle('goal', START15, 0);
ok(r.text === '红方获胜' && r.html.indexOf('finisher') < 0, '抵达终点不套用金标');

r = renderTitle('suicide', START15, 1);
ok(r.text === '蓝方获胜' && r.html.indexOf('finisher') < 0, '自杀不套用金标');

/* 金标配色必须与额外步提示同一套（--amber） */
const css = fs.readFileSync('index.html', 'utf8');
ok(/\.res-card h2 \.finisher\{[^}]*var\(--amber\)/.test(css), '金标使用 --amber，与额外步提示同色');

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
