/* 生成 index.sl.html：注入 safeland_engine.js + kill2 通道 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const src = fs.readFileSync(path.join(__dirname, 'safeland_engine.js'), 'utf8');
const NL = html.includes('/* 测试钩子 */\r\n') ? '\r\n' : '\n';
function once(needle, repl){ if (!html.includes(needle)) throw new Error('anchor not found: ' + needle.slice(0,40)); html = html.replace(needle, repl); }
/* 1. 注入引擎源码（在测试钩子之前） */
once('/* 测试钩子 */', src.split('\n').join(NL) + NL + '/* 测试钩子 */');
/* 2. 导出 */
once("window.__gline = {", "window.__gline = {" + NL + "  SL_OPTS:SL_OPTS, slKill2Move:slKill2Move, slStateQ:slStateQ, slClosure:slClosure, slWinFromS:slWinFromS, slLoadEA:slLoadEA, slKillHits:function(){ return SL_KILL_HITS; }, slKillTried:function(){ return SL_KILL_TRIED; }, slHasKiller:slHasKiller, slDefendFilter:slDefendFilter, slDefCut:function(){ return SL_DEF_CUT; }, slQFilter:slQFilter, slTurnAnchor:slTurnAnchor, slQFilterCut:function(){ return SL_QFILTER_CUT; }, slExactKillerMove:slExactKillerMove, slExactQ:slExactQ, slQoptSafe:slQoptSafe, slExactHits:function(){ return SL_EXACT_HITS; }, slExactTried:function(){ return SL_EXACT_TRIED; }, slExactNodes:function(){ return SL_EXACT_NODES; }, slExactAbort:function(){ return SL_EXACT_ABORT; }, __slEA:function(){ return SL_EA; },");
/* 3. aiThinkN 通道 */
once("  if (BRIDGE_MOVE && lvl.trapMove){" + NL + "    var bcm = bridgeComboMove(G.owner, root, VRT_K);" + NL + "    if (bcm && !(EX && EX.has(bcm.k))){ BRIDGE_MOVE_HITS++; return bcm; }" + NL + "  }" + NL + NL + "  var pool = [];",
     "  if (BRIDGE_MOVE && lvl.trapMove){" + NL + "    var bcm = bridgeComboMove(G.owner, root, VRT_K);" + NL + "    if (bcm && !(EX && EX.has(bcm.k))){ BRIDGE_MOVE_HITS++; return bcm; }" + NL + "  }" + NL + "  if (SL_OPTS.kill2){" + NL + "    var slK = slKill2Move(ms, G.pos, root, G.restrict, EX);" + NL + "    if (slK) return slK;" + NL + "  }" + NL + "  if (SL_OPTS.exactKiller){" + NL + "    var skm = slExactKillerMove(ms, G.pos, root, G.restrict, EX);" + NL + "    if (skm) return skm;" + NL + "  }" + NL + NL + "  var pool = [];");
/* 4. aiThinkE 通道 */
once("  if (BRIDGE_MOVE){" + NL + "    var bcm = bridgeComboMove(G.owner, root, VRT_K);" + NL + "    if (bcm && !(THINK_EXCLUDE && THINK_EXCLUDE.has(bcm.k))){ BRIDGE_MOVE_HITS++; return bcm; }" + NL + "  }" + NL + "  var pool = [];",
     "  if (BRIDGE_MOVE){" + NL + "    var bcm = bridgeComboMove(G.owner, root, VRT_K);" + NL + "    if (bcm && !(THINK_EXCLUDE && THINK_EXCLUDE.has(bcm.k))){ BRIDGE_MOVE_HITS++; return bcm; }" + NL + "  }" + NL + "  if (SL_OPTS.kill2){" + NL + "    var slK = slKill2Move(ms, G.pos, root, G.restrict, THINK_EXCLUDE);" + NL + "    if (slK) return slK;" + NL + "  }" + NL + "  if (SL_OPTS.exactKiller){" + NL + "    var skm = slExactKillerMove(ms, G.pos, root, G.restrict, THINK_EXCLUDE);" + NL + "    if (skm) return skm;" + NL + "  }" + NL + "  var pool = [];");
/* 5. aiThinkN: defend filter after avoidVrt */
if (!html.includes('SL_OPTS.defend')){
  const a1 = "    if (vKept.length){ pool = vKept; VRT_GUARD_CUT = vrtCut; }" + NL + "  }" + NL + NL + "  syncSearch();";
  const r1 = "    if (vKept.length){ pool = vKept; VRT_GUARD_CUT = vrtCut; }" + NL + "  }" + NL + "  if (SL_OPTS.defend) pool = slDefendFilter(pool, root, G.pos);" + NL + NL + "  syncSearch();";
  once(a1, r1);
  const a2 = "    if (vKept.length) pool = vKept;" + NL + "  }" + NL + NL + "  syncSearch();";
  const r2 = "    if (vKept.length) pool = vKept;" + NL + "  }" + NL + "  if (SL_OPTS.defend) pool = slDefendFilter(pool, root, G.pos);" + NL + NL + "  syncSearch();";
  once(a2, r2);
  const a3 = "  if (SL_OPTS.defend) pool = slDefendFilter(pool, root, G.pos);" + NL + NL + "  syncSearch();";
  const r3 = "  if (SL_OPTS.defend) pool = slDefendFilter(pool, root, G.pos);" + NL + "  if (SL_OPTS.qfilter) pool = slQFilter(pool, root, G.pos, G.restrict);" + NL + NL + "  syncSearch();";
  once(a3, r3);
  once(a3, r3);
}
fs.writeFileSync(path.join(__dirname, 'index.sl.html'), html);
console.log('built index.sl.html', html.length);
