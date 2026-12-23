/* ============================================================
   档位编号 + 对局中的「AI·难度」称谓
   ------------------------------------------------------------
   锁两件事：

   A. 棋谱码难度位用数字（1 起），且能读旧版的 e/n/h。
      用数字是为了加档：新档直接拿下一个序号，不必再维护字母表。

   B. 人机对局里 AI 那侧显示成「AI·难度」；双人同屏仍是红方/蓝方。
      同时确认「红方目标 / 蓝方目标」这两块地形标签**不跟着改** ——
      它们描述的是上下两条底线，不是玩家身份。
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

/* 元素缓存：buildDiffSeg 往 #segDiff 写 innerHTML，得能读回来 */
const elCache = {};
function makeEl(tag){
  return {
    tagName: tag || 'div', style:{}, dataset:{},
    classList:{ _s:new Set(),
      add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ v===undefined ? (this._s.has(c)?this._s.delete(c):this._s.add(c)) : (v?this._s.add(c):this._s.delete(c)); },
      contains(c){return this._s.has(c);} },
    addEventListener(){}, setAttribute(){}, getAttribute(){ return null; },
    getBoundingClientRect(){ return {left:0,top:0,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600,
    textContent:'', innerHTML:'', title:'', disabled:false, value:'',
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return ctxProxy; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
}
function cached(sel){
  if (!elCache[sel]) elCache[sel] = makeEl();
  return elCache[sel];
}

/* 记录画布文字调用，用来断言目标标签。
   注意：脚本在装载时就用 cv.getContext('2d') 取过一次上下文，
   所以代理必须在 makeEl 里就给出去，事后替换拿不到那次引用。 */
const texts = [];
const ctxProxy = new Proxy(function(){ return anyObj; }, {
  get: (t, k) => {
    if (k === 'fillText') return (txt) => { texts.push(String(txt)); };
    if (k === 'measureText') return () => ({ width: 24 });
    return anyObj;
  },
  apply: () => anyObj, set: () => true, has: () => true
});

const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'26px', paddingRight:'26px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1,
    matchMedia: () => ({ matches:false, addEventListener(){} }),
    addEventListener(){}, AudioContext:undefined },
  document:{
    querySelector: (s) => cached(s),
    querySelectorAll: () => [],
    addEventListener(){}, createElement: (t) => makeEl(t),
    body:{ appendChild(){}, removeChild(){} }
  }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);

vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline, G = A.G;

let pass = 0, fail = 0;
function ok(c, m){ if (c){ pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
function flush(){ let n=0; while (G.pending && n<20000){ const p=G.pending; G.pending=null; p(); n++; } G.anim=null; }

/* ============================================================
   A. 档位编号
   ============================================================ */
console.log('--- A. 棋谱码难度位 ---');

ok(JSON.stringify(A.LEVEL_ORDER) === JSON.stringify(['simple','medium','hard','expert']),
   `档位顺序 ${JSON.stringify(A.LEVEL_ORDER)}`);
ok(Object.keys(A.LEVELS).length === A.LEVEL_ORDER.length,
   `LEVELS 与 LEVEL_ORDER 数量一致（${Object.keys(A.LEVELS).length}）`);
ok(A.LEVEL_ORDER.every(k => !!A.LEVELS[k]), '每个顺序项都有对应的 LEVELS 条目');
ok(Object.keys(A.LEVELS).every(k => A.LEVEL_ORDER.indexOf(k) >= 0),
   'LEVELS 里没有落单的档位（漏登记会导致它拿不到编号）');

for (let i = 0; i < A.LEVEL_ORDER.length; i++){
  const k = A.LEVEL_ORDER[i];
  const code = A.diffToCode(k);
  ok(code === String(i + 1), `${k} → 编号 ${code}（应为 ${i + 1}）`);
  ok(A.codeToDiff(code) === k, `编号 ${code} → ${A.codeToDiff(code)}`);
  ok(/^[0-9]$/.test(code), `${k} 的编号是单个数字字符`);
}

/* 越界/非法值退回中等，不能抛（解码畸形码时不该炸在换算上） */
ok(A.codeToDiff('9') === 'medium', '越界编号 9 退回中等');
ok(A.codeToDiff('z') === 'medium', '非数字 z 退回中等');
ok(A.codeToDiff('') === 'medium',  '空串退回中等');
ok(A.diffToCode('nope') === A.diffToCode('medium'), '未知档位名退回中等的编号');

/* 真编码：头部第 6 位必须是数字 */
G.size='m'; G.mode='pvp'; G.cover=false; G.life=false; G.lastStand=false; G.diff='hard';
A.newGame(); flush();
for (let i=0;i<6 && G.winner===null;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[i % ms.length].to); flush();
}
{
  const code = A.encodeKifu();
  const head = code.slice(0, code.indexOf('.'));
  /* 头部 8 位：版本 W H flags 胜方 难度 步数×2。尺寸位可能是字母，不限定数字 */
  ok(head.length === 8, `头部 8 位：${head}`);
  ok(head.charAt(0) === '3', `版本位 ${head.charAt(0)}`);
  ok(/^[0-9]$/.test(head.charAt(5)),
     `难度位是数字 ${head.charAt(5)}（困难应为 ${A.diffToCode('hard')}）`);
  ok(head.charAt(5) === A.diffToCode('hard'),
     `头部第 6 位 = 难度编号 ${head.charAt(5)}（困难）`);

  /* 顶层难度必须原样往返 */
  const back = A.decodeKifu(code);
  ok(back.diff === 'hard', `解码难度 ${back.diff}`);

  /* 三档逐一对齐 */
  for (const d of A.LEVEL_ORDER){
    G.diff = d;
    const c2 = A.encodeKifu();
    const b2 = A.decodeKifu(c2);
    /* 难度位在「分隔点往前第 3 个」：难度 + 两位步数占满最后三位 */
    ok(c2.charAt(c2.indexOf('.') - 3) === A.diffToCode(d),
       `${d} 编码后该位为 ${c2.charAt(c2.indexOf('.') - 3)}`);
    ok(b2.diff === d, `${d} 往返一致（${b2.diff}）`);
  }
  G.diff = 'medium';
}

/*
 * 只认 v3：旧版本一律拒绝。
 * 产品尚未发布，没有存量棋谱要照顾，留兼容分支反而会掩盖真正的格式错误。
 */
for (const [bad, label] of [
  ['2jb41hei.AAAA', 'v2 码'],
  ['1b0j0.001',     'v1 码']
]){
  let threw = false, msg = '';
  try { A.decodeKifu(bad); } catch(e){ threw = true; msg = e.message; }
  ok(threw, `${label} 被拒（${msg}）`);
}

/* ============================================================
   B. 对局里的称谓
   ============================================================ */
console.log('\n--- B. 红蓝方 / AI·难度 ---');

/* B1 人机：AI 执蓝方 → 蓝方那侧叫 AI·困难 */
G.mode='ai'; G.side='red'; G.aiSide=1; G.diff='hard'; G.lastStand=false;
{
  ok(A.sideName(1) === 'AI·困难', `AI 方显示 ${A.sideName(1)}`);
  ok(A.sideName(0) === '红方',    `玩家方仍显示 ${A.sideName(0)}`);
  ok(A.sideShort(1) === 'AI',     `紧凑名 ${A.sideShort(1)}`);
  ok(A.sideShort(0) === '红方',   `紧凑名 ${A.sideShort(0)}`);
}

/* B2 AI 执红方：红方那侧变成 AI */
G.side='blue'; G.aiSide=0;
ok(A.sideName(0).indexOf('AI·') === 0, `AI 执红时显示 ${A.sideName(0)}`);
ok(A.sideName(1) === '蓝方', `玩家执蓝时显示 ${A.sideName(1)}`);

/* B3 难度名跟着档位走 */
for (const d of A.LEVEL_ORDER){
  G.diff = d;
  ok(A.sideName(0) === 'AI·' + A.LEVEL_NAME[d],
     `难度 ${d} → ${A.sideName(0)}`);
}
G.diff = 'medium';

/* B4 双人同屏：两边都是人，不出现 AI */
G.mode='pvp'; G.aiSide=1;
ok(A.sideName(0) === '红方' && A.sideName(1) === '蓝方',
   `双人同屏仍是 ${A.sideName(0)} / ${A.sideName(1)}`);
ok(A.sideShort(1) === '蓝方', `双人同屏紧凑名 ${A.sideShort(1)}`);

/* B5 目标标签不跟称谓变：它们描述地形，不是身份 */
G.mode='ai'; G.side='red'; G.aiSide=1; G.diff='hard'; G.lastStand=false;
G.size='m'; A.newGame(); flush();
G.ply = 0; texts.length = 0;
A.render(performance.now());
{
  const goal = texts.filter(t => /目标$/.test(t));
  ok(goal.length === 2, `画出 ${goal.length} 个目标标签`);
  ok(goal.some(t => t.indexOf('红方') === 0), `含「红方目标」：${goal.join(' / ')}`);
  ok(goal.some(t => t.indexOf('蓝方') === 0), `含「蓝方目标」：${goal.join(' / ')}`);
  ok(!goal.some(t => t.indexOf('AI') >= 0), '目标标签里不出现 AI');
}

/* B6 HUD 名字：updateUI 之后 #n0 / #n1 正确 */
G.mode='ai'; G.aiSide=1; G.diff='hard';
{
  A.syncControls();
  /* updateUI 内部会读 #d0/#d1 等缓存元素，直接调用即可 */
  const n0 = cached('#n0'), n1 = cached('#n1');
  n0.textContent = ''; n1.textContent = '';
  A.updateUI();
  ok(n0.textContent === '红方', `HUD 左侧 ${n0.textContent}`);
  ok(n1.textContent === 'AI·困难', `HUD 右侧 ${n1.textContent}`);
}

/* B6b 终局文案：AI 那侧名字后要有空格，避免「困难获胜」粘连 */
G.mode='ai'; G.side='red'; G.aiSide=1; G.diff='hard'; G.lastStand=false;
G.size='m'; A.newGame(); flush();
{
  const rTitle = cached('#resTitle'), rSub = cached('#resSub');
  /* showResult 不带参数，读的是 G.winner / G.reason */
  G.winner = 1; G.reason = 'goal';
  A.showResult();
  const txt = rTitle.textContent || '';
  ok(txt.indexOf('AI·困难 ') >= 0, `终局标题含「AI·困难 」：${txt}`);
  ok((rSub.textContent || '').indexOf('AI·困难 ') >= 0,
     `终局副标题含「AI·困难 」：${rSub.textContent}`);
  /* 玩家那侧不该多出空格 */
  G.winner = 0; G.reason = 'goal';
  A.showResult();
  ok((rTitle.textContent || '') === '红方获胜', `玩家获胜文案 ${rTitle.textContent}`);
}

/* B7 难度按钮按 LEVEL_ORDER 生成 */
{
  A.buildDiffSeg();
  const seg = cached('#segDiff');
  const n = (seg.innerHTML.match(/data-val="/g) || []).length;
  ok(n === A.LEVEL_ORDER.length, `生成 ${n} 个难度按钮（应 ${A.LEVEL_ORDER.length}）`);
  for (const d of A.LEVEL_ORDER){
    ok(seg.innerHTML.indexOf('data-val="' + d + '"') >= 0, `包含档位 ${d}`);
    ok(seg.innerHTML.indexOf(A.LEVEL_NAME[d]) >= 0, `按钮文案含「${A.LEVEL_NAME[d]}」`);
  }
}

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
