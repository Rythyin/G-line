'use strict';
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const code = process.argv[2] || '37f0132k.OedIBIf9JDXqb-xeqAwGZFobkUFPq-0BqXhq0R8H6qPZ02';
const d = A.decodeKifu(code);
console.log(JSON.stringify({ W:d.W, H:d.H, cover:d.cover, life:d.life, lastStand:d.lastStand, winner:d.winner, diff:d.diff, n:d.moves.length, branches:d.branches.length }));
console.log('first moves', JSON.stringify(d.moves.slice(0,6)));
process.exit(0);
