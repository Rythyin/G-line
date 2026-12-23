'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const code = '37f0132k.OedlBIf9JDXqb-xeqAwGZFobkUFPq-0BqXhq0R8H6qPZ02';
const d = A.decodeKifu(code);
L.H.newMatch(env, { size: 's' });
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function sv(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return { win:true, Q:true, safe:99, exits:0 };
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safe=0;
  for (const e of cl.exits){
    const v=e.v;
    if (wo[v]===0){ safe++; continue; }
    const old=EA[e.k]; EA[e.k]=mover; const w2=C.winTable(G, EA, 1-mover, S2, W2, G2); EA[e.k]=old;
    if (w2[v]===0) safe++;
  }
  return { win:false, Q: safe>0, safe, exits:cl.exits.length };
}
function redKillers(moverRed){
  // 当前 EA/pos? assume state ready at red to move: G.pos/restrict/anchor = current
  const ms = A.movesAt(G.pos, G.restrict);
  const out=[];
  for (const c of ms){
    if (c.to===G.T[1-moverRed]||c.to===G.T[moverRed]) continue;
    const old=EA[c.k]; EA[c.k]=moverRed;
    let trig = C.isB(G,c.to);
    if(!trig){ for(const x of G.NB[c.to]) if(x.k!==c.k && EA[x.k]===moverRed){trig=true;break;} }
    if(!trig){
      const o=sv(1-moverRed, c.to, c.to, false);
      if(!o.Q) out.push(c.to);
    }
    EA[c.k]=old;
  }
  return out;
}
const pt=v=>'('+(v%7)+','+((v/7)|0)+')';
let anchor=G.pos;
for (let i=0;i<d.moves.length && G.winner===null;i++){
  if (G.chain===0) anchor=G.pos;
  const mover=G.turn, ms=A.movesAt(G.pos,G.restrict);
  const m=ms.find(x=>x.to===d.moves[i].to); if(!m) break;
  if (i===63){
    C.loadEA(G,EA,G.owner);
    console.log('state 63 pos',pt(G.pos),'Q',sv(mover,G.pos,anchor,G.restrict).Q);
    for (const c of ms){
      if (c.to===G.T[1-mover]||c.to===G.T[mover]){ console.log(' cand',pt(c.to),'terminal'); continue; }
      const old=EA[c.k]; EA[c.k]=mover;
      let trig=C.isB(G,c.to);
      if(!trig){ for(const x of G.NB[c.to]) if(x.k!==c.k && EA[x.k]===mover){trig=true;break;} }
      if(!trig){
        const o=sv(1-mover,c.to,c.to,false);
        // red to move at c.to; count red killers
        // temporarily set G.pos? we can't call A.movesAt easily with altered pos... A.movesAt(pos, restrict) accepts pos/restrict params and G.owner
        const oldPos=G.pos; G.pos=c.to; G.restrict=false;
        const rk=redKillers(1-mover);
        G.pos=oldPos;
        console.log(' cand',pt(c.to),'quiet -> red', o.win?'W':(o.Q?'Q+':'L'), 'red safe exits', o.safe+'/'+o.exits, 'red killers', rk.map(pt).join(',')||'-');
      } else {
        const b=sv(mover,c.to,anchor,C.isB(G,c.to));
        console.log(' cand',pt(c.to),'trig -> self', b.Q?'Q+':'Q-', 'safe', b.safe+'/'+b.exits);
      }
      EA[c.k]=old;
    }
  }
  L.H.play(env,m);
}
process.exit(0);
