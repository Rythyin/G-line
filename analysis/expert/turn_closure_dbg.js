'use strict';
/* 调试：为什么 BFS 闭包漏掉了 DFS 可达点 */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;

function isB(v){ const x = v % G.W, y = (v / G.W) | 0; return x === 0 || y === 0 || x === G.W - 1 || y === G.H - 1; }
function along(a, b){
  const W = G.W, H = G.H;
  const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
  return (ax === 0 && bx === 0) || (ax === W - 1 && bx === W - 1) ||
         (ay === 0 && by === 0) || (ay === H - 1 && by === H - 1);
}

function brute(pos, turn, cap){
  const N = G.N;
  const EA = new Int8Array(N * N).fill(-1);
  G.owner.forEach((c, k) => { EA[k] = c; });
  const bad = G.T[1 - turn], tgt = G.T[turn];
  const vis = new Set(), exits = new Set();
  const st = { nodes: 0, cut: false, win: false };
  vis.add(pos);
  function dfs(u, r){
    const nb = G.NB[u];
    for (const m of nb){
      if (st.cut) return;
      const v = m.to, k = m.k;
      if (EA[k] !== -1) continue;
      if (r && along(u, v)) continue;
      if (v === bad) continue;
      if (v === tgt){ st.win = true; continue; }
      if (++st.nodes > cap){ st.cut = true; return; }
      EA[k] = turn;
      let trig = isB(v);
      if (!trig){
        for (const x of G.NB[v]) if (x.k !== k && EA[x.k] === turn){ trig = true; break; }
      }
      if (trig){ vis.add(v); dfs(v, isB(v)); }
      else exits.add(v + ':' + k);
      EA[k] = -1;
    }
  }
  dfs(pos, false);
  return { vis, exits, win: st.win, cut: st.cut, nodes: st.nodes };
}

function predict(pos, turn){
  const N = G.N;
  const A = new Set();
  for (let v = 0; v < N; v++) if (isB(v)) A.add(v);
  for (const nb of G.NB) for (const m of nb){ /* noop */ }
  G.owner.forEach((c, k) => { if (c === turn){ A.add((k / N) | 0); A.add(k % N); } });
  A.add(pos);
  const vis = new Set([pos]), q = [pos];
  for (let h = 0; h < q.length; h++){
    const u = q[h];
    for (const m of G.NB[u]){
      const v = m.to, k = m.k;
      if (G.owner.has(k)) continue;
      if (isB(u) && along(u, v)) continue;
      if (v === G.T[1 - turn] || v === G.T[turn]) continue;
      if (!A.has(v)) continue;
      if (!vis.has(v)){ vis.add(v); q.push(v); }
    }
  }
  return { vis, A };
}

const rng = L.mulberry32(20261222);
let found = 0;
for (let game = 0; game < 60 && found < 3; game++){
  L.H.newMatch(env, { size: 's' });
  for (let ply = 0; ply < 120 && G.winner === null; ply++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    if (ply === 9 && found < 3){
      const turn = G.turn, pos = G.pos;
      const b = brute(pos, turn, 300000);
      if (!b.cut){
        const p = predict(pos, turn);
        const extra = [...b.vis].filter(v => !p.vis.has(v));
        if (extra.length){
          found++;
          console.log('=== game', game, 'ply', ply, 'pos', pos, '(' + (pos % G.W) + ',' + ((pos / G.W) | 0) + ')', 'turn', turn, 'nodes', b.nodes);
          console.log('old own edges:', []);
          const list = [];
          G.owner.forEach((c, k) => { if (c === turn) list.push(((k / G.N) | 0) + '-' + (k % G.N)); });
          console.log('  own edges', list.join(' '));
          const listO = [];
          G.owner.forEach((c, k) => { if (c !== turn) listO.push(((k / G.N) | 0) + '-' + (k % G.N)); });
          console.log('  opp edges', listO.join(' '));
          console.log('extra DFS vertices:', extra.map(v => v + '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')' + (isB(v) ? 'B' : '') + (p.A.has(v) ? 'A' : '!A')).join(' '));
          console.log('exits brute', [...b.exits].slice(0, 20).join(' '));
          // find path to first extra vertex
          // rerun DFS with parent tracking
          const EA = new Int8Array(G.N * G.N).fill(-1);
          G.owner.forEach((c, k) => { EA[k] = c; });
          const target = extra[0];
          const bad = G.T[1 - turn], tgt = G.T[turn];
          const path = [];
          let ok = false;
          const st = { nodes: 0 };
          function dfs2(u, r, trail){
            if (ok || st.nodes > 300000) return;
            for (const m of G.NB[u]){
              const v = m.to, k = m.k;
              if (EA[k] !== -1) continue;
              if (r && along(u, v)) continue;
              if (v === bad) continue;
              if (v === tgt) continue;
              st.nodes++;
              EA[k] = turn;
              let trig = isB(v);
              if (!trig) for (const x of G.NB[v]) if (x.k !== k && EA[x.k] === turn){ trig = true; break; }
              trail.push([u, v, k, trig]);
              if (v === target && trig){ path.push(trail.slice()); ok = true; }
              else if (trig) dfs2(v, isB(v), trail);
              trail.pop();
              EA[k] = -1;
              if (ok) return;
            }
          }
          dfs2(pos, false, []);
          console.log('sample chain to', target, ':', JSON.stringify(path[0]));
        }
      }
    }
    const cand = ms.filter(m => m.to !== G.T[1 - G.turn]);
    const pick = (cand.length ? cand : ms)[Math.floor(rng() * (cand.length ? cand.length : ms.length))];
    L.H.play(env, pick);
  }
}
process.exit(0);
