"use strict";
const { check, eq, section, done } = require("./check.js").suite();
const B = require("../backgammon.js");
const W = require("../weights.js");
const judge = B.withEndings(B.Judge.network(B.Judge.unpack(W.text), W.hidden).judge);
const MinnieMax = require("minnie-max");

// Repeatable random numbers.
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const random = seeded(1212), die = () => 1 + Math.floor(random() * 6);
/** A board for the player about to roll, from { point: checkers }; "bar" and "their" for the two bars. */
const board = (mine, theirs) => {
  const b = new Int8Array(26);
  for (const [p, n] of Object.entries(mine)) b[p === "bar" ? 25 : p] = n;
  for (const [p, n] of Object.entries(theirs)) b[p === "bar" ? 0 : p] = -n;
  return b;
};
const names = (b, d1, d2) => B.plays(b, d1, d2).map((p) => B.notation(b, p.steps)).sort();

/** Boards from random games. */
function* games(count) {
  let b = Int8Array.from(B.START);
  for (let k = 0; k < count; k++) {
    const a = die(), c = die(), all = B.plays(b, a, c);
    yield { b, a, c, all };
    const next = all[Math.floor(random() * all.length)].b;
    b = B.wonBy(next) || k % 300 === 299 ? Int8Array.from(B.START) : B.turn(next);
  }
}

section("Plays", () => {
  // The rules again, written the slow, plain way: every order of the dice, one step at a time.
  const legal = (b, d) => {
    const out = [];
    for (let f = 1; f <= 25; f++) {
      if (b[f] < 1 || (b[25] > 0 && f !== 25)) continue;
      const t = f - d;
      if (t > 0) { if (b[t] >= -1) out.push([f, t]); continue; }
      const home = b.every((n, i) => i < 7 || n <= 0), behind = b.some((n, i) => i > f && i <= 6 && n > 0);
      if (home && (t === 0 || !behind)) out.push([f, 0]);
    }
    return out;
  };
  const after = (b, [f, t]) => {
    b = [...b];
    b[f]--;
    if (t) { if (b[t] === -1) { b[t] = 0; b[0]--; } b[t]++; }
    return b;
  };
  function plain(b, a, c) {
    const ends = [];
    const go = (now, dice, used) => {
      let any = false;
      dice.forEach((d, i) => {
        if (dice.indexOf(d) !== i) return;
        for (const m of legal(now, d)) { any = true; go(after(now, m), dice.filter((_, j) => j !== i), [...used, d]); }
      });
      if (!any) ends.push([now.join(), used]);
    };
    go([...b], a === c ? [a, a, a, a] : [a, c], []);
    const most = Math.max(...ends.map(([, u]) => u.length));
    let keep = ends.filter(([, u]) => u.length === most);
    if (most === 1 && a !== c && keep.some(([, u]) => u[0] === Math.max(a, c))) keep = keep.filter(([, u]) => u[0] === Math.max(a, c));
    return [...new Set(keep.map(([x]) => x))].sort();
  }
  let same = true, steps = true, whole = true, n = 0;
  for (const { b, a, c, all } of games(3000)) {
    const got = all.map((p) => p.b.join()).sort();
    if (got.join("|") !== plain(b, a, c).join("|")) same = false;
    for (const p of all) {
      const now = Int8Array.from(b);
      for (const [f, t] of p.steps) B.step(now, f, t);
      if (now.join() !== p.b.join()) steps = false;
      const mine = p.b.reduce((s, x) => s + Math.max(0, x), 0), theirs = p.b.reduce((s, x) => s - Math.min(0, x), 0);
      if (mine > 15 || theirs !== b.reduce((s, x) => s - Math.min(0, x), 0)) whole = false;
    }
    n++;
  }
  check("every play of 3,000 random rolls matches the plain rules", same && n === 3000);
  check("each play's steps lead to its board", steps);
  check("no checker is ever lost or made", whole);
  eq("the higher die, when only one can be played", names(board({ 13: 1 }, { 6: 2, 5: 2, 3: 2, 1: 2, 2: 2, 4: 2 }), 6, 5), ["13/7"]);
  eq("a closed board: no play", names(board({ bar: 1, 6: 3 }, { 24: 2, 23: 2, 22: 2, 21: 2, 20: 2, 19: 2 }), 6, 5), ["No play"]);
  eq("bearing off with a bigger die than needed", names(board({ 2: 1, 1: 1 }, { 24: 2 }), 6, 5), ["2/off 1/off"]);
});

section("Playing by hand", () => {
  let good = true;
  let k = 0;
  for (const { b, a, c, all } of games(1500)) {
    if (a === c && k++ % 4) continue; // doubles have a great many ways to be played
    const ends = new Set(all.map((p) => B.keyOf(p.b)));
    // Any way of tapping through a roll ends at one of its plays, and every play can be reached.
    let now = b, dice = a === c ? [a, a, a, a] : [a, c];
    const goal = all[Math.floor(random() * all.length)], only = new Set([B.keyOf(goal.b)]);
    for (;;) {
      const next = B.nexts(now, dice, only);
      if (!next.length) break;
      ({ b: now, dice } = next[Math.floor(random() * next.length)]);
    }
    if (now.join() !== goal.b.join()) good = false;
    now = b; dice = a === c ? [a, a, a, a] : [a, c];
    for (;;) {
      const next = B.nexts(now, dice, ends);
      if (!next.length) break;
      ({ b: now, dice } = next[Math.floor(random() * next.length)]);
    }
    if (!ends.has(B.keyOf(now))) good = false;
  }
  check("one checker at a time gets to every play, and only to them", good);
  const b = Int8Array.from(B.START), ends = new Set(B.plays(b, 3, 1).map((p) => B.keyOf(p.b)));
  eq("one checker can use both dice", [...B.reach(b, [3, 1], ends, 8).keys()].sort(), [4, 5, 7]);
});

section("The end", () => {
  eq("still going", B.wonBy(board({ 1: 1 }, { 24: 1 })), 0);
  eq("a win", B.wonBy(board({}, { 24: 14 })), 1);
  eq("a gammon", B.wonBy(board({}, { 20: 15 })), 2);
  eq("a backgammon, from the bar", B.wonBy(board({}, { 20: 14, bar: 1 })), 3);
  eq("a backgammon, from home", B.wonBy(board({}, { 20: 14, 3: 1 })), 3);
});

section("Words", () => {
  const say = (b, steps) => B.notation(b, steps), S = B.START;
  eq("two checkers", say(S, [[8, 5], [6, 5]]), "8/5 6/5");
  eq("one checker, two dice", say(S, [[24, 18], [18, 13]]), "24/13");
  eq("doubles", say(S, [[8, 5], [8, 5], [6, 3], [6, 3]]), "8/5(2) 6/3(2)");
  eq("a hit on the way", say(board({ 24: 1 }, { 20: 1, 18: 1 }), [[24, 20], [20, 18]]), "24/20*/18*");
  eq("off the bar", say(board({ bar: 1, 6: 1 }, { 1: 2 }), [[25, 22], [6, 4]]), "bar/22 6/4");
  eq("pips at the start", B.pips(S), 167);
  eq("a single checker six away can be hit by 17 rolls", B.shots(board({ 7: 1, 6: 2 }, { 1: 2 })).any, 17);
  eq("a checker with little to lose", B.shots(board({ 24: 1, 6: 2 }, { 12: 2 })).dear, 0);
});

section("The judge", () => {
  const b = Int8Array.from(B.START), first = B.chances(judge, b, 1);
  check("rolling first is worth about 52.5%", Math.abs(first[0] - 0.525) < 0.015, first);
  check("about 27% of games end in a gammon", Math.abs(first[1] + first[2] - 0.275) < 0.06, first);
  // The opening plays everyone agrees on.
  const best = (x, y) => {
    const all = B.plays(b, x, y).map((p) => ({ p, v: -B.equity(B.chances(judge, B.turn(p.b), 1)) })).sort((m, n) => n.v - m.v);
    return B.notation(b, all[0].p.steps);
  };
  eq("3-1 makes the 5 point", best(3, 1), "8/5 6/5");
  eq("4-2 makes the 4 point", best(4, 2), "8/4 6/4");
  eq("6-1 makes the bar point", best(6, 1), "13/7 8/7");
  eq("5-3 makes the 3 point", best(5, 3), "8/3 6/3");
  eq("6-5 runs to safety", best(6, 5), "24/13");
  // Bearing off with nobody in the way, worked out exactly: the chance to be off first.
  const memo = new Map();
  const off = (mine, theirs) => { // both as counts on points 1 to 6, the first to roll
    const key = mine + "|" + theirs;
    if (memo.has(key)) return memo.get(key);
    let sum = 0;
    const me = board({}, {});
    mine.forEach((n, i) => { me[i + 1] = n; });
    theirs.forEach((n, i) => { me[24 - i] = -n; });
    for (const { a, b: c, p } of B.ROLLS) {
      let top = 0;
      for (const { b: end } of B.plays(me, a, c)) {
        const left = [1, 2, 3, 4, 5, 6].map((i) => Math.max(0, end[i]));
        top = Math.max(top, left.some(Boolean) ? 1 - off(theirs, left) : 1);
        if (top === 1) break;
      }
      sum += p * top;
    }
    memo.set(key, sum);
    return sum;
  };
  let worst = 0;
  for (const [mine, theirs] of [[[1, 1, 0, 0, 0, 0], [0, 1, 0, 0, 0, 0]], [[0, 0, 1, 0, 1, 0], [1, 1, 0, 0, 0, 0]], [[2, 1, 0, 0, 0, 1], [1, 1, 1, 0, 0, 0]], [[0, 2, 0, 0, 0, 0], [2, 0, 0, 0, 0, 0]], [[1, 1, 1, 1, 0, 0], [2, 1, 1, 0, 0, 0]], [[0, 1, 0, 1, 0, 1], [2, 2, 0, 0, 0, 0]]]) {
    const me = board({}, {});
    mine.forEach((n, i) => { me[i + 1] = n; });
    theirs.forEach((n, i) => { me[24 - i] = -n; });
    worst = Math.max(worst, Math.abs(judge(me)[0] - off(mine, theirs)), Math.abs(B.chances(judge, me, 2)[0] - off(mine, theirs)));
  }
  check("the last few checkers match the exact odds", worst < 0.003, worst);
});

section("The doubling cube", () => {
  const far = board({ 13: 5, 8: 5, 6: 5 }, { 12: 5, 17: 5, 19: 5 }), last = board({ 1: 1, 6: 1 }, { 24: 1 });
  const at = (win, owner = 0, b = far) => B.cube([win, 0, 0], owner, b);
  check("even: no double", !at(0.5).double);
  check("70%: not in a long race with the cube in the middle, or just about", at(0.7).takes);
  check("77%: double, and they take", at(0.77).double && at(0.77).takes, at(0.77));
  check("85%: double, and they drop", at(0.85).double && !at(0.85).takes);
  check("holding the cube, wait longer", at(0.71, 1).none > at(0.71).none);
  check("a likely gammon is worth playing on for", !B.cube([0.95, 0.7, 0], 0, B.START).double);
  check("on the very last roll any edge will do", at(0.55, 0, last).double && at(0.7, 0, last).takes && !at(0.77, 0, last).takes);
});

section("States", () => {
  const s = B.initialState();
  check("the start is valid", B.isValid(s) && B.isValid(JSON.parse(JSON.stringify(s))));
  check("broken saves aren't", ![null, {}, { ...s, b: s.b.slice(1) }, { ...s, d: [7, 1] }, { ...s, v: 3 }, { ...s, b: s.b.map((n) => n * 2) }].some(B.isValid));
  eq("the higher opening die starts", [B.rolled(s, 1, [2, 5]).player, B.rolled(s, 1, [5, 2]).player, B.rolled(s, 1, [3, 3])], [2, 1, null]);
  eq("a dropped double", B.result({ ...s, won: { by: 2, points: 2 } }), { by: 2, points: 2, kind: 0 });
  check("no double on the opening roll", !B.canDouble(s, 1) && B.canDouble({ ...s, n: 1 }, 1) && !B.canDouble({ ...s, n: 3, v: 2, o: 2 }, 1));
});

(async () => {
  await section("With MinnieMax", async () => {
    let minnie = null, cube = false;
    const rules = B.rules({ judge, isNow: (state) => !!minnie && minnie.getState().state === state, withCube: () => cube, random });
    const make = (state, player, more) => {
      minnie = null;
      const made = new MinnieMax({ initialState: B.initialState(), efforts: { low: 60000, medium: 60000, high: 60000 }, ...rules, getMoves: (at) => { minnie = at.minnie; return rules.getMoves(at); }, ...more });
      made.replaceState(state, player);
      return made;
    };
    let b = null, i = 0;
    for (const g of games(40)) if (++i === 40) b = g.b;
    const state = { ...B.initialState(), b: Array.from(B.turn(b)), d: [5, 2], n: 9 };
    let got = await make(state, 2, { maxMovesAhead: B.FULL }).getScoredMoves();
    eq("lists every play", got.length, B.plays(b, 5, 2).length);
    const plain = -B.equity(B.chances(judge, B.turn(got[0].move.b), 2));
    check("a full look is two rolls ahead, exactly", Math.abs(plain - got[0].score) < 1e-9, [plain, got[0].score]);
    check("no play it looked at fully is better", got.filter((m) => m.move.odds.length === B.FULL).every((m) => -B.equity(B.chances(judge, B.turn(m.move.b), 2)) <= plain + 1e-9));
    got = await make(state, 2, { maxMovesAhead: 2 }).getScoredMoves();
    check("a shorter one is one roll ahead", Math.abs(-B.equity(B.chances(judge, B.turn(got[0].move.b), 1)) - got[0].score) < 1e-9);
    cube = true;
    const kinds = async (st, p) => (await make(st, p).getScoredMoves()).map((m) => m.move.kind);
    const ahead = { ...B.initialState(), n: 40, b: Array.from(board({ 1: 2, 2: 2, 3: 2 }, { 24: 3, 23: 2, 22: 3, 19: 2 })) };
    eq("far ahead at the end: double", await kinds(ahead, 1), ["double", "roll"]);
    eq("and they should drop", await kinds({ ...ahead, ask: true }, 2), ["drop", "take"]);
    eq("no double at the start", await kinds({ ...B.initialState(), n: 1 }, 1), ["roll", "double"]);
    eq("a silly double is taken", await kinds({ ...B.initialState(), n: 1, ask: true }, 2), ["take", "drop"]);

    // Whole games, MinnieMax playing both sides with the cube, every step a legal one.
    let good = true, over = 0;
    for (let g = 0; g < 3; g++) await new Promise((finish) => {
      minnie = null;
      const game = new MinnieMax({ ...rules, initialState: B.initialState(), p1: "low", p2: "low", minMoveTime: 0, maxMovesAhead: 1,
        getMoves: (at) => { minnie = at.minnie; return rules.getMoves(at); },
        onChange: ({ minnie: m }) => {
          const { state: s } = m.getState(), prev = m.history[m.history.length - 2];
          if (!B.isValid(s)) good = false;
          if (prev && prev.state.d && !B.plays(B.seenBy(prev.state, prev.player), ...prev.state.d).some((p) => p.b.join() === B.seenBy(s, prev.player).join())) good = false;
          if (B.result(s)) { over++; finish(); }
        } });
      void game;
    });
    check("plays whole games by the rules", good && over === 3, over);
  });
  done();
})();
