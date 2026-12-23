'use strict';
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const code = '37f0132k.OedIBIf9JDXqb-xeqAwGZFobkUFPq-0BqXhq0R8H6qPZ02';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const dot = code.indexOf('.');
function test(code2){
  let d;
  try { d = A.decodeKifu(code2); } catch(e){ return null; }
  if (d.moves.length !== 92) return null;
  L.H.newMatch(env, { size: 's' });
  for (let i = 0; i < d.moves.length; i++){
    if (G.winner !== null) return null;
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === d.moves[i].to);
    if (!m) return { badAt:i, d };
    L.H.play(env, m);
  }
  return { ok:G.winner === 0, winner:G.winner, reason:G.reason, plies:G.ply, d };
}
console.log('orig', test(code) && {badAt:test(code).badAt});
let found = 0;
for (let i = dot + 1; i < code.length; i++){
  for (const ch of B64){
    if (ch === code[i]) continue;
    const s = code.slice(0, i) + ch + code.slice(i + 1);
    const r = test(s);
    if (r && r.ok){ console.log('FOUND single edit at', i, code[i], '->', ch, 'reason', r.reason, 'plies', r.plies); found++; if (found > 6) { i = 999; break; } }
  }
}
if (!found){
  // also allow edits in header digits
  for (let i = 0; i < dot; i++){
    for (const ch of '0123456789abcdefghijklmnopqrstuvwxyz'){
      if (ch === code[i]) continue;
      const s = code.slice(0, i) + ch + code.slice(i + 1);
      const r = test(s);
      if (r && r.ok){ console.log('FOUND header edit at', i, code[i], '->', ch, r.reason, r.plies); found++; if (found > 10) break; }
    }
  }
}
process.exit(0);
