/* Teaches the judge (judge.js) backgammon by playing itself, and saves what it learned in weights.js.

     node tools/train.js [minutes] [workers] [hidden units]     start from nothing
     node tools/train.js more [minutes] [workers]               carry on from training.bin

   After each game, every position in it is nudged toward what came of it: mostly the judge's own view of the
   next position, and partly the way the game really ended (TD learning). The workers all share one set of
   weights. training.bin keeps them unrounded, and isn't part of the repository. */
"use strict";
const fs = require("fs");
const path = require("path");
const { Worker, isMainThread, workerData } = require("worker_threads");
const B = require("../backgammon.js");
const { network, size, pack } = B.Judge;

const equity = (o) => 2 * o[0] - 1 + o[1] - o[2];

if (isMainThread) {
  const args = process.argv.slice(2), more = args[0] === "more";
  if (more) args.shift();
  const minutes = +args[0] || 20, workers = +args[1] || 4;
  const bin = path.join(__dirname, "training.bin");
  const old = more ? new Float32Array(new Uint8Array(fs.readFileSync(bin)).buffer) : null;
  const hidden = old ? Math.round((old.length - 3) / (B.Judge.INPUTS + 4)) : +args[2] || 80;
  const shared = new SharedArrayBuffer(size(hidden) * 4), games = new SharedArrayBuffer(4);
  const weights = new Float32Array(shared);
  if (old) weights.set(old); else for (let i = 0; i < weights.length; i++) weights[i] = (Math.random() - 0.5) * 0.2;
  const save = () => {
    fs.writeFileSync(bin, Buffer.from(Float32Array.from(weights).buffer));
    fs.writeFileSync(path.join(__dirname, "../weights.js"), `/* What the judge learned, made by tools/train.js. */\nglobalThis.BACKGAMMON_WEIGHTS = { hidden: ${hidden}, text: "${pack(weights)}" };\nif (typeof module === "object") module.exports = globalThis.BACKGAMMON_WEIGHTS;\n`);
    console.log(new Date().toISOString().slice(11, 19), Atomics.load(new Int32Array(games), 0), "games");
  };
  const end = Date.now() + minutes * 60000;
  for (let i = 0; i < workers; i++) new Worker(__filename, { workerData: { shared, games, hidden, more, start: Date.now(), end } });
  const timer = setInterval(save, 60000);
  setTimeout(() => { clearInterval(timer); save(); process.exit(); }, minutes * 60000 + 500);
} else {
  const { shared, games, hidden, more, start, end } = workerData;
  const weights = new Float32Array(shared), done = new Int32Array(games), net = network(weights, hidden);
  const die = () => 1 + Math.floor(Math.random() * 6);
  while (Date.now() < end) {
    const past = (Date.now() - start) / (end - start);
    const rate = (more ? 0.004 : 0.02) * Math.pow(0.04, past), trust = more ? 0.3 : 0.7 * (1 - past * 0.6);
    let b = Int8Array.from(B.START), result = null;
    const seen = [];
    let d1 = die(), d2 = die();
    while (d1 === d2) d2 = die();
    for (let k = 0; k < 1500; k++) {
      seen.push(b);
      let best = null, top = -Infinity;
      for (const { b: after } of B.plays(b, d1, d2)) {
        const won = B.wonBy(after);
        if (won) { best = null; result = [1, won > 1 ? 1 : 0, 0]; break; }
        const next = B.turn(after), v = -equity(net.judge(next));
        if (v > top) { top = v; best = next; }
      }
      if (result) break;
      b = best;
      d1 = die(); d2 = die();
    }
    if (!result) continue; // endless, from two beginners: nothing to learn
    // Back through the game: each position's target, for the player about to roll in it.
    let target = result;
    for (let i = seen.length - 1; i >= 0; i--) {
      const now = Array.from(net.judge(seen[i]));
      net.learn(seen[i], target, rate);
      const mix = now.map((v, o) => v + trust * (target[o] - v));
      target = [1 - mix[0], mix[2], mix[1]]; // as the other player sees it
    }
    Atomics.add(done, 0, 1);
  }
}
