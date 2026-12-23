/* ============================================================
   专家难度研究 · 无头对局框架
   ------------------------------------------------------------
   从 index.html 抽出 <script> 在 vm 沙箱里跑，不依赖浏览器。
   只做三件事：建局、让某一档/某个自定义策略走一手、把结果落成记录。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML_PATH = process.env.GLINE_HTML || path.join(ROOT, 'index.html');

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
const ctxStub = { measureText: () => ({ width: 24 }) };
const anyObj = new Proxy(function(){ return anyObj; }, {
  get: (t, k) => (k in ctxStub ? ctxStub[k] : anyObj),
  apply: () => anyObj, set: () => true, has: () => true
});

function load(htmlPath){
  const html = fs.readFileSync(htmlPath || HTML_PATH, 'utf8');
  const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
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
  return { A: sb.window.__gline, G: sb.window.__gline.G };
}

/* 建一局并清掉动画/待结算，直接进入可走子状态。
   side: 0 红 / 1 蓝 —— 谁先走由规则决定（红方恒先手）。
   aiSide: 仅用于让 G.mode='ai' 时 isHumanTurn 正确；研究里一般用 pvp 直接驱动。 */
function newMatch(env, opt){
  const { A, G } = env;
  opt = opt || {};
  G.size = opt.size || 's';
  G.mode = 'pvp';                 // 研究里双方都由代码驱动
  G.cover = !!opt.cover; G.life = !!opt.life;
  if (opt.lifeLen) G.lifeLen = opt.lifeLen;
  G.lastStand = !!opt.lastStand;
  G.diff = opt.diff || 'hard';
  G.budgetOverride = opt.budgetOverride || 0;
  A.newGame(opt.wh);
  flush(G);
  return { A, G };
}

function flush(G){
  let n = 0;
  while (G.pending && n < 20000){ const p = G.pending; G.pending = null; p(); n++; }
  G.anim = null;
}

/* 走一手（不播动画）并完成结算 */
function play(env, m){
  env.A.applyMove(m.to, { silent:true });
  flush(env.G);
}

/* 判定终局：返回 {winner, reason}；未终则 null */
function outcome(G){
  if (G.winner === null) return null;
  return { winner:G.winner, reason:G.reason };
}

module.exports = { load, newMatch, flush, play, outcome, ROOT, HTML_PATH };
