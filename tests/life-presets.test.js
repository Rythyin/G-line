/* ============================================================
   寿命档位专项：5 / 8 / 13 / 20 + 自填
   ------------------------------------------------------------
   早先只有 3 / 5 / 8 三档。3 回合太短（边刚记住就中立，跟「禁止回走」
   几乎等价），往上又缺长局档，所以改成 5 / 8 / 13 / 20，另留 2–99 自填。

   这里只管数值口径，不碰 DOM：
     A. 档位表与夹取规则
     B. 实际对局中「边龄 < lifeLen」这条不变式，13 档确实比 5 档活得久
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
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{ querySelector: () => makeEl(), querySelectorAll: () => [], addEventListener(){}, createElement: () => makeEl() }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline;
const G = A.G;

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };

function flush(){
  let n = 0;
  while (G.pending && n < 4000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p();
    n++;
  }
  G.anim = null;
}

/* ============================================================
   A. 档位与夹取
   ============================================================ */
console.log('--- A. 档位表 ---');
ok(JSON.stringify(A.LIFE_PRESETS) === '[5,8,13,20]',
   `档位为 5 / 8 / 13 / 20（实际 ${JSON.stringify(A.LIFE_PRESETS)}）`);
ok(A.LIFE_PRESETS.indexOf(3) < 0, '3 已从档位表移除');

ok(G.lifeLen === 5, `默认寿命 5 回合（实际 ${G.lifeLen}）`);
ok(G.lifeCustom === false, '默认不处于「自填」状态');

const clampCases = [
  [1, 2, '低于下限夹到 2'], [2, 2, '下限保留'], [99, 99, '上限保留'],
  [100, 99, '高于上限夹到 99'], ['13', 13, '字符串数字可收'],
  [12.6, 13, '小数四舍五入'], ['', 5, '空串退回首档'], [NaN, 5, 'NaN 退回首档']
];
for (const [inp, want, label] of clampCases){
  const got = A.clampLifeLen(inp);
  ok(got === want, `${label}：clampLifeLen(${JSON.stringify(inp)}) = ${got}`);
}
ok(A.lifeLenValid(3) === true, '旧存档里的 3 仍然合法（按自填处理）');
ok(A.lifeLenValid(1) === false && A.lifeLenValid(100) === false, '1 与 100 越界被拒');

/* ============================================================
   B. 对局里的边龄
   ------------------------------------------------------------
   不变式：任何被占的边，age = round - born 必须 < lifeLen。
   再比较 5 档与 13 档能活到多老 —— 13 档必须能突破 5。
   ============================================================ */
console.log('\n--- B. 边龄 ---');

/*
 * 走法策略：只踩空边、避开双方中点（踩中点会直接结束对局），
 * 走不动就换一手。全程不换方向启发，纯确定性，便于复现。
 */
function runLife(len){
  G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = true;
  G.lifeLen = len; G.lastStand = false; G.diff = 'medium';
  A.newGame();
  flush();
  G.turn = 0;

  let maxAge = 0, bad = 0, moves = 0;
  for (let t = 0; t < 60 && G.winner === null; t++){
    const ms = A.movesAt(G.pos, G.restrict).filter(m =>
      m.to !== G.T[0] && m.to !== G.T[1]);
    if (!ms.length) break;
    A.applyMove(ms[0].to);
    flush();
    moves++;
    for (const k of G.owner.keys()){
      const born = G.born.has(k) ? G.born.get(k) : 0;
      const age = G.round - born;
      if (age > maxAge) maxAge = age;
      if (age >= len) bad++;
    }
  }
  return { maxAge, bad, moves, round:G.round };
}

const s5 = runLife(5);
console.log(`  5 档：${s5.moves} 手 / ${s5.round} 回合，最长边龄 ${s5.maxAge}`);
ok(s5.bad === 0, `5 档下没有任何边活过 5 回合（违例 ${s5.bad}）`);
ok(s5.maxAge <= 5, `5 档最长边龄 ≤ 5（实际 ${s5.maxAge}）`);

const s13 = runLife(13);
console.log(`  13 档：${s13.moves} 手 / ${s13.round} 回合，最长边龄 ${s13.maxAge}`);
ok(s13.bad === 0, `13 档下没有任何边活过 13 回合（违例 ${s13.bad}）`);
ok(s13.maxAge > 5, `13 档确实比 5 档活得久（最长 ${s13.maxAge} > 5）`);

console.log(fail === 0 ? '\n=== 全部通过 ===' : `\n=== 失败 ${fail} 项 ===`);
process.exit(fail === 0 ? 0 : 1);
