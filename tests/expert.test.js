/* ============================================================
   专家档（expert）回归测试
   ------------------------------------------------------------
   专家档 = 困难档引擎 + 「回合可达集 W」的精确终局判定：
     W_t(E) = { p : 轮到 t、棋子在 p，t 能沿连锁在本回合内到达 T[t] }
   这里钉住五件事：
     A. 档位登记：LEVELS / LEVEL_ORDER / 名称 / 棋谱码编号
     B. W 表与既有 computeVRT 逐点一致
     C. 运行时真的走专家入口，且变体规则（覆盖/寿命）下退回困难档引擎
     D. 任意链长的一回合必胜能被抓住（quickWinTwo 只看两步，专家看整回合）
     E. 不主动自陷、不自杀、合法出招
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
    addEventListener(){}, setAttribute(){}, getAttribute(){ return null; },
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
  requestAnimationFrame: () => 0, cancelAnimationFrame(){},
  getComputedStyle: () => ({ paddingLeft:'26px', paddingRight:'26px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{ querySelector: () => makeEl(), querySelectorAll: () => [], addEventListener(){},
             createElement: () => makeEl(), body:{ appendChild(){}, removeChild(){} } }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline, G = A.G;
const P = i => '(' + (i % G.W) + ',' + ((i / G.W) | 0) + ')';

let pass = 0, fail = 0;
function ok(c, m){ if (c){ pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
function flush(){ let n = 0; while (G.pending && n < 20000){ const p = G.pending; G.pending = null; p(); n++; } G.anim = null; }

const BUDGET = +(process.env.AIBUDGET || 120);

function fresh(size, diff){
  G.size = size || 's'; G.mode = 'pvp'; G.cover = false; G.life = false;
  G.lastStand = false; G.diff = diff || 'expert';
  G.budgetOverride = BUDGET;
  A.newGame(); flush();
}

/* ============================================================
   A. 档位登记
   ============================================================ */
console.log('--- A. 档位登记 ---');
ok(A.LEVELS.expert && A.LEVELS.expert.engine === 'expert', '专家档存在且 engine=expert');
ok(A.LEVEL_ORDER[A.LEVEL_ORDER.length - 1] === 'expert', '专家排在最后（最高档）');
ok(A.LEVEL_NAME.expert === '专家', `显示名 ${A.LEVEL_NAME.expert}`);
ok(A.diffToCode('expert') === '4', `棋谱码编号 ${A.diffToCode('expert')}（应为 4）`);
ok(A.codeToDiff('4') === 'expert', '编号 4 解回专家');
ok(typeof A.LEVEL_NOTE.expert === 'string' && A.LEVEL_NOTE.expert.length > 0, '有一句话说明');
ok(A.LEVELS.expert.budget === 800, `预算 ${A.LEVELS.expert.budget}ms`);
ok(A.LEVELS.expert.budget === A.LEVELS.hard.budget, '专家与困难同为 800ms 预算');
ok(A.hintBudget() === A.LEVELS.expert.budget, `提示预算取专家档 ${A.hintBudget()}ms`);
ok(/G\.diff = 'expert';\s*\n\s*G\.budgetOverride = hintBudget\(\)/.test(js), '提示两段都切到 expert 档');
ok(A.LEVELS.expert.noise === 0, '无噪声');
ok(A.LEVELS.expert.avoidStuck && A.LEVELS.expert.avoidGift && A.LEVELS.expert.avoidVrt && A.LEVELS.expert.trapMove,
   '四张安全网与困难档一致');
ok(typeof A.aiThinkE === 'function' && typeof A.exWin === 'function', '专家入口与 W 表已导出');
G.mode = 'ai'; G.side = 'red'; G.aiSide = 1; G.diff = 'expert';
ok(A.sideName(1) === 'AI·专家', `称谓 ${A.sideName(1)}`);
const code = (G.size = 'm', G.cover = false, G.life = false, G.mode = 'pvp', G.diff = 'expert', A.newGame(), flush(), A.encodeKifu());
ok(A.decodeKifu(code).diff === 'expert', '棋谱码往返：难度位 expert 原样还原');
G.mode = 'ai'; G.diff = 'expert';

/* ============================================================
   B. W 表与 computeVRT 逐点一致
   ============================================================ */
console.log('\n--- B. W 表 vs computeVRT ---');
let cells = 0, mism = 0, boards = 0;
{
  const rng = (() => { let a = 12345; return () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; }; })();
  for (let gm = 0; gm < 3; gm++){
    fresh('s'); G.budgetOverride = BUDGET;
    for (let ply = 0; ply < 60 && G.winner === null; ply++){
      if (ply % 6 === 0){
        A.buildTables(); A.syncSearch();
        for (const t of [0, 1]){
          const W = A.computeVRT(G.owner, t, 60), E = A.exWin(t);
          boards++;
          for (let v = 0; v < G.N; v++){ cells++; if ((W[v] > 0) !== (E[v] > 0)) mism++; }
        }
      }
      const ms = A.movesAt(G.pos, G.restrict); if (!ms.length) break;
      A.applyMove(ms[Math.floor(rng() * ms.length)].to); flush();
    }
  }
}
ok(boards >= 20, `对照盘面 ${boards} 个（${cells} 格）`);
ok(mism === 0, `W 表与 computeVRT 逐点一致（不一致 ${mism} 格）`);

/* ============================================================
   B2. 同面积旋转棋盘切换：扁平拓扑必须随 W/H 重建（不能只看 N）
   ============================================================ */
console.log('\n--- B2. 换棋盘拓扑刷新 ---');
let rotBad = 0, rotCases = 0;
for (const [v, h] of [['s','sh'], ['m','mh'], ['xs','xsh'], ['l','lh']]){
  fresh(v);                         // 先在纵版建好旧拓扑并走几步
  A.buildTables(); A.syncSearch();
  for (let k = 0; k < 8 && G.winner === null; k++){
    const ms = A.movesAt(G.pos, G.restrict); if (!ms.length) break;
    A.applyMove(ms[(k*3+1) % ms.length].to); flush();
  }
  const oldN = G.N;
  G.size = h; A.newGame(); flush(); // 换成旋转横版：N 相同、W/H 互换
  if (G.N !== oldN) { rotBad++; console.log(`  ${v}→${h}: N 变了 ${oldN}→${G.N}`); continue; }
  A.buildTables(); A.syncSearch(); A.ttClear();
  for (const t of [0, 1]){
    const Wv = A.computeVRT(G.owner, t, 60), Ev = A.exWin(t);
    for (let q = 0; q < G.N; q++){
      rotCases++;
      if ((Wv[q] > 0) !== (Ev[q] > 0)) rotBad++;
    }
  }
  /* 换盘后 AI 确实能走一手合法着法且不抛错 */
  G.diff = 'expert'; G.budgetOverride = BUDGET;
  const mv = A.aiThink();
  if (!mv || !A.movesAt(G.pos, G.restrict).some(x => x.to === mv.to)) rotBad++;
}
ok(rotCases > 0, `旋转换盘对照 ${rotCases} 格`);
ok(rotBad === 0, `同面积旋转盘切换后拓扑立即刷新（不一致 ${rotBad}）`);

/* ============================================================
   C. 运行时入口 + 变体退回
   ============================================================ */
console.log('\n--- C. 运行时入口 ---');
fresh('s', 'expert');
{
  const m = A.aiThink();     // pvp 下也能算
  ok(!!m, '专家档给出着法');
  const st = A.EX_LAST();
  ok(st.nodes > 0 || st.oracleHits > 0 || st.score >= 1000000, `专家引擎真实运行（节点 ${st.nodes}，oracle 命中 ${st.oracleHits}）`);
}
for (const variant of [{ cover: true }, { life: true }]){
  fresh('s', 'expert');
  G.cover = !!variant.cover; G.life = !!variant.life;
  A.newGame(); flush();
  const ms = A.movesAt(G.pos, G.restrict);
  const m = A.aiThink();
  ok(!!m && ms.some(x => x.to === m.to), `变体规则 ${JSON.stringify(variant)} 下退回困难档引擎并给出合法着法`);
  const st = A.EX_LAST();
  ok(st.nodes === 0, '变体规则下不进入专家搜索（EX_LAST.nodes = 0）');
}
G.cover = false; G.life = false;

/* ============================================================
   D. 任意链长的一回合必胜
   ------------------------------------------------------------
   性质：只要 W_turn 说「本回合能赢」，专家给出的首着走完之后，
   要么已赢，要么仍在同一回合且 W 仍说能赢（即存在续走序列）。
   ============================================================ */
console.log('\n--- D. 长链必胜识别 ---');
let cases = 0, caught = 0, rows = [];
{
  const rng = (() => { let a = 987654321; return () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; }; })();
  for (let gm = 0; gm < 14 && cases < 12; gm++){
    fresh('s', 'expert');
    G.budgetOverride = BUDGET;
    for (let ply = 0; ply < 140 && G.winner === null && cases < 12; ply++){
      const ms = A.movesAt(G.pos, G.restrict); if (!ms.length) break;
      A.buildTables(); A.syncSearch();
      const side = G.turn;
      const dw = A.exWin(side);
      const two = A.quickWinTwo(ms, G.pos, side);
      if (G.chain === 0 && dw[G.pos] > 0 && !two){
        cases++;
        G.diff = 'expert'; G.budgetOverride = BUDGET;
        const m = A.aiThink();
        let good = false;
        if (m && ms.some(x => x.to === m.to)){
          const before = new Map(G.owner);
          A.applyMove(m.to); flush();
          if (G.winner === side) good = true;
          else if (G.turn === side){ A.buildTables(); A.syncSearch(); good = (A.exWin(side)[G.pos] > 0); }
          /* 回滚：重开不划算，直接继续（此局已被打乱），跳出本局 */
        }
        if (good) caught++;
        rows.push(`ply${ply} ${P(G.pos)}→${m ? P(m.to) : '—'} ${good ? '✓' : '✗'}`);
        break;          // 一局只取一个样本：落子后局面已变
      }
      A.applyMove(ms[Math.floor(rng() * ms.length)].to); flush();
    }
  }
}
console.log('     样本: ' + rows.join(' | '));
ok(cases > 0, `在随机对局里找到 ${cases} 个「非两步、但整回合可赢」的局面`);
ok(caught === cases, `专家全部抓住（${caught}/${cases}）`);

/* ============================================================
   E. 守规矩
   ============================================================ */
console.log('\n--- E. 守规矩 ---');
let illegal = 0, suicide = 0, selfStuck = 0, n = 0;
fresh('s', 'expert');
while (G.winner === null && n < 30){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  G.turn = 1;                    // 固定让「蓝方」连续出手（研究式驱动）
  const m = A.aiThink();
  if (!m) break;
  if (!ms.some(x => x.to === m.to)) illegal++;
  if (m.to === G.T[1 - G.turn]) suicide++;
  const alt = ms.filter(x => x.to !== m.to && !A.selfStuckAfter(new Map(G.owner), G.pos, x.to, 1, G.prevK));
  if (A.selfStuckAfter(new Map(G.owner), G.pos, m.to, 1, G.prevK) && alt.length) selfStuck++;
  A.applyMove(m.to); flush(); n++;
}
ok(n > 0 && illegal === 0, `${n} 手全部合法（非法 ${illegal}）`);
ok(suicide === 0, `从不踩自家中点（自杀 ${suicide}）`);
ok(selfStuck === 0, `从不主动自陷（自陷 ${selfStuck}）`);

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
