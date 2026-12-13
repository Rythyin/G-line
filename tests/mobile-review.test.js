/* ============================================================
   手机端三处修正的回归
   ------------------------------------------------------------
   ① 复制：必须「先同步 execCommand，再退 Clipboard API」
        iOS Safari 只认同一个用户手势里的那次复制，异步回调里再调一律 false。
   ② 复盘面板：窄屏贴屏幕底部（固定定位），不再排在文档流最末
   ③ 自动播放不许拽窗口：棋谱行高亮只在列表内部滚
   ============================================================ */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };

/* ---------- 沙箱 ---------- */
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
      toggle(c,v){ v===undefined ? (this._s.has(c)?this._s.delete(c):this._s.add(c)) : (v?this._s.add(c):this._s.delete(c)); return this._s.has(c); },
      contains(c){return this._s.has(c);} },
    addEventListener(){}, setAttribute(){}, removeAttribute(){},
    getBoundingClientRect(){ return {left:0,top:0,right:900,bottom:600,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600, offsetHeight:0, offsetTop:0,
    textContent:'', innerHTML:'', title:'', disabled:false, value:'',
    scrollTop:0, scrollHeight:600,
    focus(){}, blur(){}, select(){}, setSelectionRange(){},
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
}

/* execCommand / clipboard 的可调行为 */
const copyEnv = { execResult:true, execCalls:0, clipCalls:0, scrollToCalls:0 };
const store = {};
const sb = {
  console, performance, Math, Date, JSON, Promise,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  navigator:{
    clipboard:{ writeText: () => { copyEnv.clipCalls++; return Promise.reject(new Error('denied')); } }
  },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){},
           AudioContext:undefined, scrollY:0, scrollX:0,
           scrollTo(){ copyEnv.scrollToCalls++; }, scrollBy(){} },
  document:{
    querySelector: () => makeEl(), querySelectorAll: () => [], addEventListener(){},
    createElement: () => makeEl(),
    body:{ appendChild(){}, removeChild(){} },
    execCommand(){ copyEnv.execCalls++; return copyEnv.execResult; }
  }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline;
const G = A.G;
function flush(){
  let n = 0;
  while (G.pending && n < 4000){ G.anim = null; const p = G.pending; G.pending = null; p(); n++; }
  G.anim = null;
}

/* ============================================================
   ① 复制顺序
   ============================================================ */
console.log('--- ① 复制 ---');

let cbVal = null;
copyEnv.execResult = true; copyEnv.execCalls = 0; copyEnv.clipCalls = 0;
A.copyText('ABC', v => { cbVal = v; });
ok(cbVal === true, '同步路径成功时回调 true');
ok(copyEnv.execCalls === 1, `确实调了一次 execCommand（${copyEnv.execCalls}）`);
ok(copyEnv.clipCalls === 0, '同步路径成功时不再碰 Clipboard API（安卓/iOS 上会岔掉手势）');

/* execCommand 失败才轮到 Clipboard API，而它的 reject 要落到 false */
copyEnv.execResult = false; copyEnv.execCalls = 0; copyEnv.clipCalls = 0; cbVal = null;
A.copyText('ABC', v => { cbVal = v; });
ok(copyEnv.execCalls === 1, '失败时 execCommand 先被尝试过');
ok(copyEnv.clipCalls === 1, '随后才退到 navigator.clipboard');
setTimeout(() => {
  ok(cbVal === false, `两条路都失败时回调 false（实际 ${cbVal}）`);

  /* 源码层面的两个 iOS 必备细节，缺一个就复制不出来 */
  const legacy = js.match(/function legacyCopy\(txt\)\{[\s\S]*?\n\}/)[0];
  ok(/setSelectionRange/.test(legacy), 'legacyCopy 调了 setSelectionRange（只 select() 在 iOS 上无效）');
  ok(/opacity:0\.01/.test(legacy), '临时框用 opacity:0.01 而不是 0（全透明元素选不中）');
  ok(!/-9999/.test(legacy), '临时框留在视口内，没有丢到屏幕外');

  /* ============================================================
     ③ 复盘高亮只滚列表
     ============================================================ */
  console.log('\n--- ③ 复盘高亮不拽窗口 ---');

  ok(typeof A.scrollRowIntoView === 'function', '存在 scrollRowIntoView');
  const hk = js.match(/function highlightKifu\(\)\{[\s\S]*?\n\}/)[0];
  ok(!/scrollIntoView/.test(hk), 'highlightKifu 里没有 scrollIntoView（它会把整个窗口滚走）');

  const box = { scrollTop:100, getBoundingClientRect:() => ({ top:100, bottom:300, height:200 }) };
  /* 行在视野上方：往上收 */
  A.scrollRowIntoView(box, { getBoundingClientRect:() => ({ top:80, bottom:98 }) });
  ok(box.scrollTop === 76, `行在上方时列表往上滚（scrollTop 100 → ${box.scrollTop}，期望 76）`);
  /* 行在视野下方：往下放 */
  box.scrollTop = 100;
  A.scrollRowIntoView(box, { getBoundingClientRect:() => ({ top:290, bottom:320 }) });
  ok(box.scrollTop === 124, `行在下方时列表往下滚（scrollTop 100 → ${box.scrollTop}，期望 124）`);
  /* 行本来就在视野里：一动不动 */
  box.scrollTop = 100;
  A.scrollRowIntoView(box, { getBoundingClientRect:() => ({ top:150, bottom:180 }) });
  ok(box.scrollTop === 100, '行已在视野内时列表不动');
  ok(copyEnv.scrollToCalls === 0, '整个过程没有调用 window.scrollTo（窗口没被拽走）');

  /* ============================================================
     ② 窄屏面板贴底
     ============================================================ */
  console.log('\n--- ② 窄屏复盘面板 ---');
  const sheet = html.match(/@media \(max-width:1179px\)\{[\s\S]*?\n  \}/);
  ok(!!sheet, '存在窄屏（≤1179px）媒体查询');
  const s = sheet ? sheet[0] : '';
  ok(/\.review\.on\{[\s\S]*?position:fixed/.test(s), '窄屏下面板是 fixed（不再排在文档流末尾）');
  ok(/bottom:0/.test(s), '窄屏下面板贴屏幕底部');
  ok(/max-height:min\(64vh/.test(s), '高度上限 64vh，棋盘留在上半屏');
  ok(/env\(safe-area-inset-bottom/.test(s), '底部留了 iOS 安全区');
  /* 收起态必须留着工具行：自动播放按钮在那儿，藏了就暂停不了 */
  ok(/\.review\.on\.mini \.rv-kifu/.test(s) && !/\.review\.on\.mini \.rv-tools/.test(s),
     '收起态只藏棋谱列表/棋谱码，工具行保留（自动播放还能暂停）');

  console.log(fail === 0 ? '\n=== 全部通过 ===' : `\n=== 失败 ${fail} 项 ===`);
  process.exit(fail === 0 ? 0 : 1);
}, 0);
