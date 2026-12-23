'use strict';
const fs=require('fs'); const L=require('./lib.js'); const C=require('./safeland_core.js'); const Q=require('./qopt_lib.js');
const env=L.H.load('index.sl.html'); const {A,G}=env;
const data=JSON.parse(fs.readFileSync('out/baseline_hard_hard_s.json','utf8'));
const seed=+(process.argv[2]||52514), ply=+(process.argv[3]||55), targetTo=+(process.argv[4]||96);
const g=data.games.find(x=>x.seed===seed);
L.H.newMatch(env,{size:'s'});
for(let i=0;i<g.moves.length;i++){
  if(G.winner!==null) break;
  const rec=g.moves[i]; const ms=A.movesAt(G.pos,G.restrict); const m=ms.find(x=>x.to===rec.to); if(!m){console.log('illegal');break;}
  if(G.ply===ply){
    const mover=G.turn;
    console.log('state ply',ply,'mover',mover,'chain',G.chain,'pos',G.pos,'restrict',G.restrict);
    const c=ms.find(x=>x.to===targetTo);
    A.slLoadEA();
    const old=G.owner.get(c.k);
    G.owner.set(c.k,mover);
    A.slLoadEA();
    const eqp=A.slStateQ(1-mover,c.to,c.to,false);
    const eqo=A.slQoptSafe(1-mover,c.to,c.to,false);
    const ex=A.slExactQ(1-mover,c.to,c.to,false,30000);
    console.log('engine after c: qp',eqp,'qoptSafe',eqo,'exact',ex);
    if(old===undefined) G.owner.delete(c.k); else G.owner.set(c.k,old);
    const h=A.slExactKillerMove(ms,G.pos,G.turn,G.restrict,null);
    console.log('engine killer move',h&&h.to,'hits',A.slExactHits());
    break;
  }
  L.H.play(env,m);
}
process.exit(0);
