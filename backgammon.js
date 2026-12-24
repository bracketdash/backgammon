/* Backgammon: the rules, the look-ahead over the dice, and the doubling cube.

   Boards in the first half are seen by the player about to roll, as in judge.js: their checkers count above
   0 and move from point 24 down to 1 and off; b[25] is their bar, and b[0] the other side's (below 0). */
(function (root) {
  "use strict";

  const node = typeof module === "object" && module.exports;
  const Judge = node ? require("./judge.js") : root.BackgammonJudge;

  const CHECKERS = 15, BAR = 25, OFF = 0;
  const START = [0, -2, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, -5, 5, 0, 0, 0, -3, 0, -5, 0, 0, 0, 0, 2, 0];

  /** The 21 different rolls, each with its chance. */
  const ROLLS = [];
  for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) ROLLS.push({ a, b, p: a === b ? 1 / 36 : 1 / 18 });

  /** The same board from the other side. */
  function turn(b) {
    const out = new Int8Array(26);
    for (let i = 0; i < 26; i++) out[i] = -b[25 - i];
    return out;
  }

  /* ---------- plays ---------- */

  /** Can a checker go from here with this die? Returns where to (0 for off), or -1. */
  function landing(b, from, die) {
    if (b[from] <= 0 || (b[BAR] > 0 && from !== BAR)) return -1;
    const to = from - die;
    if (to > 0) return b[to] < -1 ? -1 : to;
    // Bearing off: everyone home, and with a bigger die than needed, nobody further back.
    for (let i = 7; i <= BAR; i++) if (b[i] > 0) return -1;
    if (to < 0) for (let i = from + 1; i <= 6; i++) if (b[i] > 0) return -1;
    return OFF;
  }

  /** Move one checker, in place. Returns whether it hit. */
  function step(b, from, to) {
    b[from]--;
    if (to === OFF) return false;
    const hit = b[to] === -1;
    if (hit) { b[to] = 0; b[0]--; }
    b[to]++;
    return hit;
  }

  // A number for each board, so the same board reached two ways is listed once.
  const PARTS = [];
  { let s = 20240229; for (let i = 0; i < 26; i++) { s = (s * 48271) % 2147483647; const hi = s; s = (s * 48271) % 2147483647; PARTS.push((hi % 32768) * 2147483648 / 8 + s); } }
  const keyOf = (b) => { let k = 0; for (let i = 0; i < 26; i++) if (b[i]) k += b[i] * PARTS[i]; return k; };

  /**
   * Every different board this roll can end in: [{ b, steps }], where steps is [[from, to], ...]. Both dice
   * must be played when they can be (all four for doubles), and if only one can, the higher. With no play at
   * all it's the board as it was, with no steps.
   */
  function plays(b, d1, d2) {
    let most = 0, found = [], seen = new Set();
    const orders = d1 === d2 ? [[d1, d1, d1, d1]] : [[Math.max(d1, d2), Math.min(d1, d2)], [Math.min(d1, d2), Math.max(d1, d2)]];
    const steps = [];
    const go = (now, dice, k, highest) => {
      let moved = false;
      if (k < dice.length) {
        for (let from = Math.min(BAR, highest); from > 0; from--) {
          const to = now[from] > 0 ? landing(now, from, dice[k]) : -1;
          if (to < 0) continue;
          moved = true;
          const next = now.slice();
          step(next, from, to);
          steps.push([from, to]);
          // Doubles: the same four steps in another order end the same way, so go from the back forward.
          go(next, dice, k + 1, d1 === d2 ? from : BAR);
          steps.pop();
        }
      }
      if (moved || k < most) return;
      if (k > most) { most = k; found = []; seen = new Set(); }
      const key = keyOf(now);
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ b: now, steps: steps.slice(), first: k ? dice[0] : 0 });
    };
    const start = b instanceof Int8Array ? b : Int8Array.from(b);
    for (const dice of orders) go(start, dice, 0, BAR);
    // Only one die can be played: it has to be the higher, if that one can.
    if (most === 1 && d1 !== d2) {
      const high = found.filter((f) => landing(start, f.steps[0][0], Math.max(d1, d2)) === f.steps[0][1]);
      if (high.length) found = high;
    }
    return found.map(({ b, steps }) => ({ b, steps }));
  }

  /** For the player who just moved: 0 while the game's on, 1 for a win, 2 for a gammon, 3 for a backgammon. */
  function wonBy(b) {
    for (let i = 1; i <= BAR; i++) if (b[i] > 0) return 0;
    let theirs = 0, deep = b[0] < 0;
    for (let i = 0; i <= 24; i++) if (b[i] < 0) { theirs -= b[i]; if (i <= 6) deep = true; }
    return theirs < CHECKERS ? 1 : deep ? 3 : 2;
  }

  /** How far the player about to roll still has to go, in points. */
  const pips = (b) => { let n = 0; for (let i = 1; i <= BAR; i++) if (b[i] > 0) n += b[i] * i; return n; };

  /* ---------- playing a roll one checker at a time ---------- */

  /**
   * The single moves that can come next, on the way to one of `ends` (the keys of the boards the whole roll can
   * end in): [{ from, to, b, dice }], with the board after it and the dice left.
   */
  function nexts(b, dice, ends) {
    const out = [];
    dice.forEach((die, i) => {
      if (dice.indexOf(die) !== i) return;
      const left = dice.filter((_, k) => k !== i);
      for (let from = BAR; from > 0; from--) {
        const to = b[from] > 0 ? landing(b, from, die) : -1;
        if (to < 0) continue;
        const next = Int8Array.from(b);
        step(next, from, to);
        if (canEnd(next, left, ends)) out.push({ from, to, b: next, dice: left });
      }
    });
    return out;
  }
  const canEnd = (b, dice, ends) => ends.has(keyOf(b)) || dice.length > 0 && nexts(b, dice, ends).length > 0;

  /** Everywhere one checker can go from here, with one die or several: a Map of place to the moves that get it there. */
  function reach(b, dice, ends, from) {
    const out = new Map();
    let line = [{ b, dice, at: from, moves: [] }];
    while (line.length) {
      const after = [];
      for (const here of line) for (const m of nexts(here.b, here.dice, ends)) {
        if (m.from !== here.at) continue;
        const moves = [...here.moves, m];
        if (!out.has(m.to)) out.set(m.to, moves);
        if (m.to !== OFF) after.push({ b: m.b, dice: m.dice, at: m.to, moves });
      }
      line = after;
    }
    return out;
  }

  /* ---------- words ---------- */

  const nameOf = (p) => (p === BAR ? "bar" : p === OFF ? "off" : String(p));

  /** A play in the usual notation: "24/18* 13/11", "8/5(2) 6/3(2)", "bar/22". A star is a hit. */
  function notation(b, steps) {
    if (!steps.length) return "No play";
    const now = Int8Array.from(b), runs = [];
    for (const [from, to] of steps) {
      const hit = step(now, from, to);
      // The same checker carrying on: one run, naming the places between only where it hit.
      const run = runs.find((r) => r.at === from && r.steps < 4 && r.at !== r.start);
      if (run) { run.at = to; run.steps++; run.text = (run.hit ? run.text : run.text.replace(/\/[^/]*$/, "")) + "/" + nameOf(to) + (hit ? "*" : ""); run.hit = hit; }
      else runs.push({ start: from, at: to, steps: 1, hit, text: nameOf(from) + "/" + nameOf(to) + (hit ? "*" : "") });
    }
    runs.sort((x, y) => y.start - x.start || y.at - x.at);
    const out = [];
    for (const { text } of runs) {
      const same = out.find((o) => o.text === text);
      if (same) same.n++; else out.push({ text, n: 1 });
    }
    return out.map(({ text, n }) => text + (n > 1 ? `(${n})` : "")).join(" ");
  }

  /**
   * How many of the 36 rolls let the other side hit a checker, once this board is theirs to play: { any, dear }.
   * `dear` leaves out checkers still in the other side's home, which have hardly come any way to lose.
   */
  function shots(after) {
    const them = turn(after), single = [];
    for (let i = 7; i <= 24; i++) if (them[i] === -1) single.push(i); // points 1 to 6 are their home
    let any = 0, dear = 0;
    for (const { a, b, p } of ROLLS) {
      const hits = plays(them, a, b).filter((x) => x.b[0] < them[0]);
      if (hits.length) any += Math.round(p * 36);
      if (hits.some((x) => single.some((i) => x.b[i] >= 0))) dear += Math.round(p * 36);
    }
    return { any, dear };
  }

  /** Have the two sides passed each other, so nobody can hit anybody? */
  function isRace(b) {
    let last = 0, first = 25;
    for (let i = 0; i <= BAR; i++) { if (b[i] > 0) last = i; if (b[i] < 0 && first === 25) first = i; }
    return last < first;
  }

  /** What a play does, in a sentence or two: hits, points made, and the risk it leaves. */
  function describe(b, play) {
    const say = [], after = play.b, off = (x) => { let n = CHECKERS; for (let i = 1; i <= BAR; i++) if (x[i] > 0) n -= x[i]; return n; };
    if (!play.steps.length) return "Nothing can move.";
    if (wonBy(after)) return "Wins the game.";
    const hits = b[0] - after[0];
    if (hits) say.push(hits > 1 ? `Hits ${hits} checkers.` : "Hits.");
    const made = [];
    for (let i = 1; i <= 24; i++) if (after[i] >= 2 && b[i] < 2) made.push(i);
    if (made.length) say.push(`Makes your ${made.reverse().join(" and ")} point${made.length > 1 ? "s" : ""}.`);
    const home = off(after) - off(b);
    if (home) say.push(`Bears off ${home}.`);
    if (isRace(after)) say.push(isRace(b) ? "" : "Past each other: it's a race now.");
    else {
      const { any, dear } = shots(after);
      say.push(dear ? `${dear} of 36 rolls hit you where it costs.` : any ? "Only checkers with little to lose can be hit." : "No roll hits you.");
    }
    return say.filter(Boolean).join(" ");
  }

  /* ---------- the last few checkers ----------

     Once each side has only a few checkers left, all home and past each other, nobody has to guess: how many
     rolls each side needs can be worked out. */

  const FEW = 6;
  const needs = new Map(); // checkers left on points 1 to 6 → the chance of being off after 1 roll, 2 rolls, ...

  /** The chances of taking exactly 1, 2, 3, ... rolls to bear these off, playing to be quick. */
  function rollsNeeded(b) {
    let key = 0;
    for (let i = 1; i <= 6; i++) key = key * 7 + b[i];
    let got = needs.get(key);
    if (got) return got;
    got = [];
    if (key) for (const { a, b: c, p } of ROLLS) {
      let best = null;
      for (const play of plays(b, a, c)) {
        const rest = rollsNeeded(play.b);
        if (!best || rest.mean < best.mean) best = rest;
      }
      if (!best.length) got[0] = (got[0] || 0) + p;
      best.forEach((q, i) => { got[i + 1] = (got[i + 1] || 0) + p * q; });
    }
    for (let i = 0; i < got.length; i++) got[i] = got[i] || 0;
    got.mean = got.reduce((sum, q, i) => sum + q * (i + 1), 0);
    needs.set(key, got);
    return got;
  }

  /** A judge that knows the last few checkers exactly, and asks the network about the rest. */
  function withEndings(judge) {
    const out = [0, 0, 0];
    return (b) => {
      let mine = 0, theirs = 0;
      if (b[BAR] || b[0]) return judge(b);
      for (let i = 1; i <= 24; i++) {
        if (b[i] > 0) { if (i > 6) return judge(b); mine += b[i]; }
        else if (b[i] < 0) { if (i < 19) return judge(b); theirs -= b[i]; }
        if (mine > FEW || theirs > FEW) return judge(b);
      }
      if (!mine || !theirs) return judge(b);
      const alone = (x) => { const o = new Int8Array(26); for (let i = 1; i <= 6; i++) o[i] = x[i]; return o; };
      const me = rollsNeeded(alone(b)), them = rollsNeeded(alone(turn(b)));
      // Rolling first, taking as many rolls as they do is enough.
      let win = 0, left = 1;
      for (let i = 0; i < me.length; i++) { win += me[i] * left; left -= them[i] || 0; }
      out[0] = win; // no gammons: both have taken some off
      return out;
    };
  }

  /* ---------- looking ahead ---------- */

  /** What a judgement is worth in points a game, without the cube: wins less losses, gammons twice. */
  const equity = ([win, gammon, lost]) => 2 * win - 1 + gammon - lost;
  const swap = ([win, gammon, lost]) => [1 - win, lost, gammon];

  /**
   * How often the player about to roll wins, wins a gammon (or better) and loses one, looking `rolls` rolls
   * ahead: every roll, each played the way that looks best, then the next, and the judge's word at the end.
   */
  function chances(judge, b, rolls) {
    if (rolls <= 0) return Array.from(judge(b));
    const sum = [0, 0, 0];
    for (const { a, b: c, p } of ROLLS) {
      const { next, odds } = answer(judge, b, a, c);
      const got = swap(next && rolls > 1 ? chances(judge, next, rolls - 1) : odds);
      for (let i = 0; i < 3; i++) sum[i] += p * got[i];
    }
    return sum;
  }

  /** This roll played the way that looks best: { next, odds }, the other side's board and chances. No board if it wins. */
  function answer(judge, b, d1, d2) {
    let top = Infinity, next = null, odds = null;
    for (const play of plays(b, d1, d2)) {
      const won = wonBy(play.b);
      if (won) return { next: null, odds: [0, 0, won > 1 ? 1 : 0] };
      const after = turn(play.b), theirs = judge(after), points = equity(theirs);
      if (points < top) { top = points; next = after; odds = Array.from(theirs); }
    }
    return { next, odds };
  }

  /** The chances for the player who moved, from the other side's 21 rolls and what each leads to. */
  const total = (replies) => replies.reduce((sum, { p, odds }) => [sum[0] + p * odds[0], sum[1] + p * odds[1], sum[2] + p * odds[2]], [0, 0, 0]);

  /* ---------- the doubling cube ---------- */

  /**
   * Doubling, for the player about to roll: what each choice is worth in points a game, as a share of the cube as
   * it is now. `none` is rolling without doubling, `take` is doubling when they take, `drop` when they don't
   * (always 1). `owner` is 1 when the player has the cube, 0 when it's in the middle.

   * It's Rick Janowski's rule: a cube is worth something between one that's never turned again and one that's always
   * turned at the perfect moment, about two thirds of the way. That share shrinks as a race runs out of rolls.
   */
  function cube(got, owner, b) {
    const win = Math.min(0.9999, Math.max(0.0001, got[0])), lose = 1 - win;
    const W = 1 + got[1] / win, L = 1 + got[2] / lose;
    const live = isRace(b) ? 0.6 * Math.min(1, Math.min(pips(b), pips(turn(b))) / 50) : 0.68;
    const least = (L - 0.5) / (W + L + 0.5), most = (L + 1) / (W + L + 0.5); // where they'd drop, on each side
    const line = (points) => { // a value read off straight lines between points
      for (let i = 1; i < points.length; i++) {
        const [x0, y0] = points[i - 1], [x1, y1] = points[i];
        if (win <= x1) return y0 + ((win - x0) / (x1 - x0)) * (y1 - y0);
      }
      return points[points.length - 1][1];
    };
    const dead = win * W - lose * L;
    const value = (points) => (1 - live) * dead + live * line(points);
    const mine = [[0, -L], [most, 1], [1, W]], theirs = [[0, -L], [least, -1], [1, W]], middle = [[0, -L], [least, -1], [most, 1], [1, W]];
    const none = value(owner ? mine : middle), take = 2 * value(theirs);
    return { none, take, drop: 1, double: Math.min(take, 1) > none, takes: take <= 1 };
  }

  /* ---------- the game, for MinnieMax ----------

     Player 1 is White, player 2 is Red. A state is plain data:
       b     the board from White's side
       d     the two dice, or null when it's time to roll
       n     turns so far; 0 is the opening roll, one die each, and the higher starts
       v, o  the cube's number, and who has it (0 for the middle)
       ask   true while the player to move has been offered a double
       won   { by, points } after a double is dropped

     Rolling, doubling, taking, dropping and playing a roll are all moves, so MinnieMax can make every one of
     them. Its own search is for games without dice, so here each "move ahead" is a closer look at the board
     after a play:
       1       the judge's word for it
       2       every roll the other side could get, played the way that looks best
       3 on    the same with your next roll in it too, worked out for one more of those 21 rolls each time
     Going one roll at a time keeps each step short, so the page never waits, and MinnieMax can stop anywhere. */

  const NAMES = ["", "White", "Red"];
  const MOST = 64; // as high as the cube goes
  const other = (player) => 3 - player;
  const initialState = () => ({ b: START.slice(), d: null, n: 0, v: 1, o: 0, ask: false, won: null });
  /** The board as this player sees it. */
  const seenBy = (state, player) => (player === 1 ? Int8Array.from(state.b) : turn(state.b));

  /** Who won and how many points, or null: { by, points, kind } with kind 0 for a dropped double. */
  function result(state) {
    if (state.won) return { ...state.won, kind: 0 };
    for (const by of [1, 2]) {
      const kind = wonBy(seenBy(state, by));
      if (kind) return { by, points: kind * state.v, kind };
    }
    return null;
  }

  const isDie = (d) => Number.isInteger(d) && d >= 1 && d <= 6;
  function isValid(s) {
    if (!s || !Array.isArray(s.b) || s.b.length !== 26 || !s.b.every(Number.isInteger) || s.b[0] > 0 || s.b[25] < 0) return false;
    const count = (sign) => s.b.reduce((n, c) => n + Math.max(0, c * sign), 0);
    return count(1) <= CHECKERS && count(-1) <= CHECKERS && count(1) + count(-1) > 0
      && (s.d === null || Array.isArray(s.d) && s.d.length === 2 && s.d.every(isDie))
      && Number.isInteger(s.n) && s.n >= 0 && Number.isInteger(Math.log2(s.v)) && s.v >= 1 && s.v <= MOST && [0, 1, 2].includes(s.o)
      && typeof s.ask === "boolean" && (s.won === null || !!s.won && [1, 2].includes(s.won.by));
  }

  const canDouble = (state, player) => state.n > 0 && !state.d && !state.ask && state.v < MOST && (state.o === 0 || state.o === player) && !result(state);

  /** The state once this player has rolled. On the opening roll the higher die starts, and a tie rolls again: null. */
  function rolled(state, player, d) {
    if (state.n > 0) return { state: { ...state, d: d.slice() }, player };
    return d[0] === d[1] ? null : { state: { ...state, d: [Math.max(...d), Math.min(...d)] }, player: d[0] > d[1] ? 1 : 2 };
  }

  /** The state after a play, which is a board as the player sees it. */
  const played = (state, player, b) => ({ state: { ...state, b: Array.from(player === 1 ? b : turn(b)), d: null, n: state.n + 1 }, player: other(player) });

  // A play this much behind the best isn't worth a closer look, going into the second and the third.
  const FAR = [0.3, 0.12];
  const FULL = 2 + ROLLS.length; // "moves ahead" for the whole of it

  /**
   * The rules as MinnieMax wants them. `judge` is the network's; `isNow(state)` says whether a state is the one
   * the game is at, rather than one being thought about; `withCube()` whether the doubling cube is in play.
   */
  function rules({ judge, isNow, withCube = () => false, random = Math.random }) {
    const plans = new WeakMap(); // a state to move in → its moves, worked out once
    const looks = new WeakMap(); // a board being looked at → { move, group, looks, player }
    const worth = new WeakMap(); // a state after rolling, doubling, taking or dropping → { player, value }
    const cubes = new WeakMap(); // a state about to roll → what doubling is worth there
    const die = () => 1 + Math.floor(random() * 6);

    /** The chances and the cube's worth for the player about to roll. */
    function rolling(state, player) {
      let got = cubes.get(state);
      if (!got) {
        const b = seenBy(state, player), odds = chances(judge, b, 1);
        cubes.set(state, (got = { odds, ...cube(odds, state.o === player ? 1 : 0, b) }));
      }
      return got;
    }

    /** Every play of the roll, the best-looking first. Each move keeps its odds, one set for each look. */
    function plan(state, player) {
      let moves = plans.get(state);
      if (moves) return moves;
      const b = seenBy(state, player), group = { best: [] };
      moves = plays(b, ...state.d).map((play) => {
        const won = wonBy(play.b);
        const odds = won ? [1, won > 1 ? 1 : 0, 0] : swap(judge(turn(play.b)));
        return { ...play, group, won, odds: [odds], points: won || equity(odds) };
      }).sort((x, y) => y.points - x.points);
      group.best[0] = moves[0].points;
      plans.set(state, moves);
      return moves;
    }

    /** A play's worth, in points for the player who makes it, at this many looks (see above; the first is 1). */
    function look({ move, group, looks: n }) {
      if (move.won) return move.won;
      if (n === 2 && !move.replies && move.points >= group.best[0] - FAR[0]) {
        const next = turn(move.b);
        move.replies = ROLLS.map(({ a, b, p }) => ({ p, ...answer(judge, next, a, b) }));
        move.odds = move.odds.concat([total(move.replies)]);
        group.best[1] = Math.max(group.best[1] ?? -Infinity, equity(move.odds[1]));
      }
      if (n > 2 && move.replies && equity(move.odds[1]) >= group.best[1] - FAR[1]) {
        for (let k = move.odds.length; k < n; k++) {
          const reply = move.replies[k - 2];
          if (reply.next) reply.odds = chances(judge, reply.next, 1);
          move.odds = move.odds.concat([total(move.replies)]);
        }
      }
      return equity(move.odds[Math.min(n, move.odds.length) - 1]);
    }

    return {
      rolling, plan,
      getMoves({ state, player }) {
        if (result(state)) return [];
        if (isNow(state)) {
          if (state.ask) return [{ kind: "take" }, { kind: "drop" }];
          if (state.d) return plan(state, player);
          return withCube() && canDouble(state, player) ? [{ kind: "roll" }, { kind: "double" }] : [{ kind: "roll" }];
        }
        return looks.has(state) ? [{ kind: "look" }] : [];
      },
      getNextState({ state, player, move }) {
        if (move.kind === "look") {
          const at = looks.get(state), next = { ...state };
          looks.set(next, { ...at, looks: at.looks + 1 });
          return { state: next, player: other(player) };
        }
        if (move.kind === "roll") {
          let next = null;
          while (!next) next = rolled(state, player, [die(), die()]);
          worth.set(next.state, { player, value: withCube() && canDouble(state, player) ? rolling(state, player).none : 0 });
          return next;
        }
        if (move.kind === "double") {
          const { take } = rolling(state, player), next = { ...state, ask: true };
          worth.set(next, { player, value: Math.min(take, 1) });
          return { state: next, player: other(player) };
        }
        if (move.kind === "take" || move.kind === "drop") {
          const by = other(player), take = move.kind === "take";
          const next = take ? { ...state, ask: false, v: state.v * 2, o: player } : { ...state, ask: false, won: { by, points: state.v } };
          worth.set(next, { player: by, value: take ? rolling({ ...state, ask: false }, by).take : 1 });
          return { state: next, player: by };
        }
        const next = played(state, player, move.b);
        if (move.group) looks.set(next.state, { move, group: move.group, looks: 1, player });
        return next;
      },
      // MinnieMax takes one side's score from the other's, so each gets half.
      getStateScore({ state, player }) {
        const at = looks.get(state), known = worth.get(state);
        if (at) return (at.player === player ? 1 : -1) * look(at) / 2;
        if (known) return (known.player === player ? 1 : -1) * known.value / 2;
        const end = result(state);
        return end ? (end.by === player ? 1 : -1) * end.points / 2 : 0;
      },
      isGameOver: ({ state }) => !!result(state),
      isValidState: ({ state }) => isValid(state),
    };
  }

  const Backgammon = {
    CHECKERS, BAR, OFF, START, ROLLS, MOST, FULL, NAMES, turn, landing, step, plays, keyOf, wonBy, pips, nexts, reach, notation, shots, isRace, describe,
    withEndings, equity, swap, chances, cube, other, initialState, seenBy, result, isValid, canDouble, rolled, played, rules, Judge,
  };
  if (node) module.exports = Backgammon;
  root.Backgammon = Backgammon;
})(typeof globalThis !== "undefined" ? globalThis : this);
