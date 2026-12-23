'use strict';
/* 串行 BO5：当前最强档 expert(1600ms, exactKiller=on, exWinMove 修正) vs hard(800ms)
   不并行；每局换先（expert 蓝/红交替），先到 3 胜结束。种子固定可复现。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();                 // 默认 index.html
const { A, G } = env;
const EB = +(process.argv[3] || 1600);
const A_POL = 'expert:' + EB;           // 当前最强：专家（exactKiller 默认开）
const B_POL = 'hard:800';
const BASE = +(process.argv[2] || 20261223);
const MAXG = 5;
const log = [];
let aw = 0, bw = 0;
const t0 = Date.now();
console.log(`BO5 serial  expert(${A_POL}) vs hard(${B_POL})  baseSeed=${BASE}  size=s open=4`);

function playOne(i){
  const seed = BASE + i * 7919;
  const aIsRed = (i % 2 === 1);         // 与 arena 约定一致：奇数局 A 执红，偶数局 A 执蓝
  const redP = aIsRed ? A_POL : B_POL;
  const blueP = aIsRed ? B_POL : A_POL;
  const beforeHits = A.skHits ? A.skHits() : 0;
  const t = Date.now();
  const r = L.playGame(env, redP, blueP, { size: 's', seed, openPlies: 4, maxPlies: 500 });
  const dt = Date.now() - t;
  const aWin = (r.winner === 0) ? aIsRed : (r.winner === 1 ? !aIsRed : null);
  if (aWin === true) aw++; else if (aWin === false) bw++;
  const row = {
    game: i + 1, seed, aIsRed, winner: r.winner, aWin, reason: r.reason,
    plies: r.plies, ms: dt, skHits: (A.skHits ? A.skHits() : 0) - beforeHits
  };
  log.push(row);
  console.log(`Game ${row.game}: seed=${seed} expert=${aIsRed ? '红' : '蓝'} winner=${r.winner === 0 ? '红' : '蓝'}(${r.winner === 0 ? (aIsRed ? 'expert' : 'hard') : (aIsRed ? 'hard' : 'expert')}) reason=${r.reason} plies=${r.plies} ms=${dt} skHits=${row.skHits} | score expert ${aw}:${bw} hard`);
  return row;
}

for (let i = 0; i < MAXG && aw < 3 && bw < 3; i++){
  playOne(i);
}
const out = {
  a: A_POL, b: B_POL, baseSeed: BASE, size: 's', openPlies: 4, serial: true,
  score: { expert: aw, hard: bw },
  winner: aw >= 3 ? 'expert' : (bw >= 3 ? 'hard' : null),
  totalMs: Date.now() - t0, games: log
};
const outName = EB === 1600 ? 'bo5_serial_expert_vs_hard.json' : ('bo5_serial_expert' + EB + '_vs_hard.json');
fs.writeFileSync(__dirname + '/out/' + outName, JSON.stringify(out, null, 1));
console.log('RESULT', JSON.stringify({ score: out.score, winner: out.winner, games: log.length, totalMs: out.totalMs }));
process.exit(0);
