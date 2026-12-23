'use strict';
const C = require('./safeland_core.js');

function mkBuf(G){
  const N = G.N;
  return { S:new Uint8Array(N), S2:new Uint8Array(N), W:new Uint8Array(N), G2:new Uint8Array(N) };
}
function loadEA(G, EA, owner){ EA.fill(-1); owner.forEach((c,k)=>{EA[k]=c;}); }

/* stateQ：side to move 是否「存在赢或安全出口」；同时返回 win / safe / exits */
function stateQ(G, EA, mover, pos, anchor, restrict, b){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, b.S, null);
  if (cl.win) return { win:true, Q:true, safe:999, exits:cl.exits.length, cl };
  C.buildS(G, EA, 1 - mover, b.S2);
  const wo = C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
  let safe = 0;
  for (let i = 0; i < cl.exits.length; i++){
    const e = cl.exits[i], v = e.v;
    if (wo[v] === 0){ safe++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
    EA[e.k] = old;
    if (w2[v] === 0) safe++;
  }
  return { win:false, Q:safe>0, safe, exits:cl.exits.length, cl };
}

/* hasKiller：state 的走子方是否有一个安静出口，让对手接手后 Q=false（无安全出口且不能赢） */
function hasKiller(G, EA, mover, pos, anchor, restrict, b1, b2, out){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, b1.S, null);
  if (out){ out.win = cl.win; out.exits = cl.exits.length; }
  if (cl.win) return false;
  for (let i = 0; i < cl.exits.length; i++){
    const e = cl.exits[i];
    const old = EA[e.k]; EA[e.k] = mover;
    const om = stateQ(G, EA, 1 - mover, e.v, e.v, false, b2);
    EA[e.k] = old;
    if (!om.win && !om.Q){
      if (out){ out.killerTo = e.v; out.killerK = e.k; }
      return true;
    }
  }
  return false;
}

module.exports = { mkBuf, loadEA, stateQ, hasKiller };
