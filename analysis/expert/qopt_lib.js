'use strict';
/* 乐观/悲观安全出口判据（闭包 + 边阻塞上下界）
   Q_pess: 只按末边影子判安全（最小阻塞 → 对手 W 最大；判安全是可靠的）
   Q_opt : 把 A 内全部空边都算作已堵（最大阻塞 → 对手 W 最小；判不安全=必败是可靠的）
   返回 { win, safeP, safeOpt, exits, cl }（safeP/safeOpt 为安全出口个数） */
const C = require('./safeland_core.js');

function mkBuf(G){
  const N = G.N;
  return { S:new Uint8Array(N), S2:new Uint8Array(N), W:new Uint8Array(N), G2:new Uint8Array(N),
           A:new Uint8Array(N), blocked:[] };
}
function loadEA(G, EA, owner){ EA.fill(-1); owner.forEach((c,k)=>{EA[k]=c;}); }

function qoptState(G, EA, mover, pos, anchor, restrict, b){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, b.S, null);
  if (cl.win) return { win:true, safeP:999, safeOpt:999, exits:cl.exits.length, cl };
  /* 悲观：最小阻塞（仅末边） */
  C.buildS(G, EA, 1 - mover, b.S2);
  C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
  let safeP = 0;
  for (let i = 0; i < cl.exits.length; i++){
    const e = cl.exits[i], v = e.v;
    if (b.W[v] === 0){ safeP++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
    EA[e.k] = old;
    if (b.W[v] === 0) safeP++;
  }
  /* 乐观：堵上 R（cl.vis，本回合实际可达集）内全部空边（比 A 更紧，仍可靠） */
  const N = G.N;
  b.A.set(cl.vis);
  const EK = C.edgeList(G), bl = b.blocked; bl.length = 0;
  for (let i = 0; i < EK.length; i++){
    const k = EK[i];
    if (EA[k] !== -1) continue;
    if (b.A[(k / N) | 0] && b.A[k % N]){ EA[k] = mover; bl.push(k); }
  }
  C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
  let safeOpt = 0;
  for (let i = 0; i < cl.exits.length; i++){
    const e = cl.exits[i], v = e.v;
    if (b.W[v] === 0){ safeOpt++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    C.winTable(G, EA, 1 - mover, b.S2, b.W, b.G2);
    EA[e.k] = old;
    if (b.W[v] === 0) safeOpt++;
  }
  for (let i = 0; i < bl.length; i++) EA[bl[i]] = -1;
  return { win:false, safeP, safeOpt, exits:cl.exits.length, cl };
}

/* 对手（1-mover）在 state(e.v) 是否必败（Q_opt=false 且不能赢） */
function doomedQopt(G, EA, mover, pos, anchor, restrict, b){
  const r = qoptState(G, EA, mover, pos, anchor, restrict, b);
  return !r.win && r.safeOpt === 0;
}

/* hasSoundKiller: mover 是否有一个安静出口 e，使 1-mover 接手后 doomedQopt */
function hasSoundKiller(G, EA, mover, pos, anchor, restrict, b1, b2){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, b1.S, null);
  if (cl.win) return false;
  for (let i = 0; i < cl.exits.length; i++){
    const e = cl.exits[i];
    const old = EA[e.k]; EA[e.k] = mover;
    const d = doomedQopt(G, EA, 1 - mover, e.v, e.v, false, b2);
    EA[e.k] = old;
    if (d) return { to:e.v, k:e.k, u:e.u };
  }
  return false;
}

module.exports = { mkBuf, loadEA, qoptState, doomedQopt, hasSoundKiller };
