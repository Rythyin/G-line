/* 原型构建：把指定引擎源码注入 index.html 的副本（不改动正式文件）
   用法：node build_proto.js [engine_v10.js | engine_turn.js | engine_src.js] */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SRC_NAME = process.argv[2] || 'engine_v10.js';
const src = fs.readFileSync(path.join(__dirname, SRC_NAME), 'utf8');
/* index.html 可能是 CRLF 也可能是 LF，两种都认（注入时保留原换行风格） */
let MARK = 'requestAnimationFrame(loop);\n\n})();\n</script>';
if (!html.includes(MARK)){
  const crlf = 'requestAnimationFrame(loop);\r\n\r\n})();\r\n</script>';
  if (html.includes(crlf)) MARK = crlf;
}
if (!html.includes(MARK)) throw new Error('注入点未找到');
if (html.includes('function expertThink(') || html.includes('function turnThink(')) throw new Error('index.html 已含专家引擎，不再走原型注入');
const hooks = ['window.__gline.EX_OPTS = (typeof EX_OPTS !== "undefined") ? EX_OPTS : undefined;'];
if (src.includes('function expertThink(')){
  hooks.push('window.__gline.expertThink = function(){ return expertThink(); };');
  hooks.push('window.__gline.exWinForTest = exWin;');
  hooks.push('if (typeof EX_LAST !== "undefined") window.__gline.EX_LAST = function(){ return EX_LAST; };');
}
if (src.includes('function turnThink(')){
  hooks.push('window.__gline.toWinForTest = exWin;');
}
if (src.includes('function turn2Think(')){
  hooks.push('window.__gline.turn2Think = function(){ return turn2Think(); };');
  hooks.push('window.__gline.TO2_OPTS = TO2_OPTS;');
  hooks.push('if (typeof T2_LAST !== "undefined") window.__gline.T2_LAST = function(){ return T2_LAST; };');
  hooks.push('window.__gline.t2TurnForTest = function(p,t,r,c){ return t2Turn(p,t,r,c); };');
  hooks.push('window.__gline.T2_PROF = T2_PROF;');
}
if (src.includes('function turnThink(')){
  hooks.push('window.__gline.turnThink = function(){ return turnThink(); };');
  hooks.push('window.__gline.TO_OPTS = TO_OPTS;');
  hooks.push('if (typeof TO_LAST !== "undefined") window.__gline.TO_LAST = function(){ return TO_LAST; };');
}
hooks.push('');
const NL = MARK.includes('\r\n') ? '\r\n' : '\n';
const body = src.replace(/\r\n/g, '\n').split('\n').join(NL);
const out = html.replace(MARK, 'requestAnimationFrame(loop);' + NL + body + NL + hooks.join(NL) + NL + '})();' + NL + '</script>');
const dst = path.join(__dirname, 'index.proto.html');
fs.writeFileSync(dst, out);
console.log('built', dst, 'from', SRC_NAME, out.length);
