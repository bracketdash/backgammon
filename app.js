/* Backgammon Helper's page. backgammon.js has the rules and the looking ahead, judge.js the judging. */
const B = window.Backgammon;
const STORAGE_KEY = "backgammon", FLIP_KEY = "backgammon-flipped", CUBE_KEY = "backgammon-cube";
const { hidden, text } = window.BACKGAMMON_WEIGHTS;
const judge = B.withEndings(B.Judge.network(B.Judge.unpack(text), hidden).judge);

const $ = (id) => document.getElementById(id);
const boardEl = $("board"), diceEl = $("dice"), actionsEl = $("actions"), playsEl = $("plays");

const SHOWN = 3, ALL = 6; // how many plays the list shows, before and after Show more
let showAll = false;
// How far each effort looks: the board after a play, then the other side's roll, then the one after that too.
const AHEAD = { manual: B.FULL, low: 1, medium: 2, high: B.FULL };

let flipped = Playset.store.read(FLIP_KEY, false) === true;
let useCube = Playset.store.read(CUBE_KEY, false) === true;
let scores = null;    // MinnieMax's scored moves for the board shown, once they're in
let die1 = 0;         // the first die tapped, while the second is still to come
let part = null;      // a roll partly played by hand: { b, dice, steps, ends, before }
let from = -1;        // the checker picked up, as its player counts the points
let tool = "white";   // what a tap does while editing
let seen = null;      // the last step drawn, so only a new move is animated
let moving = [];      // animations playing now
let mine = null;      // the steps still to show of a play made here: the rest were shown as they were made

/** The play behind each board MinnieMax moves to, so it can be shown. */
const madeBy = new WeakMap();

/* ---------- places on the board ----------
   Every place has a number, the way White counts: 1 to 24, 25 for White's bar and 0 for Red's, 26 for
   White's checkers that are off and 27 for Red's. */

const OFF1 = 26, OFF2 = 27;
const placeOf = (point, player) => (point === B.OFF ? (player === 1 ? OFF1 : OFF2) : player === 1 ? point : 25 - point);
const pointOf = (place, player) => (place === (player === 1 ? OFF1 : OFF2) ? B.OFF : place > 25 ? -1 : player === 1 ? place : 25 - place);
const offOf = (b, player) => B.CHECKERS - b.reduce((n, c) => n + Math.max(0, player === 1 ? c : -c), 0);
const shown = (minnie) => minnie.editing || minnie.getState();

/** The board drawn: the game's, the one being edited, or the roll partly played. */
function boardShown(minnie) {
  const { state, player } = shown(minnie);
  return part ? Array.from(player === 1 ? part.b : B.turn(part.b)) : state.b;
}

/* ---------- building the page ---------- */

const places = Array.from({ length: 28 }, (_, place) => {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "ps-plain place " + (place > 25 ? "off" : place % 25 ? "point" : "bar") + (place % 2 ? " odd" : "");
  el.innerHTML = `<span class="stack"></span>${place % 25 && place < 26 ? '<span class="number"></span>' : ""}`;
  return el;
});
const middleEl = document.createElement("div");
middleEl.className = "middle";
middleEl.innerHTML = '<div class="cube" id="cube" hidden></div><div class="rolled" id="rolled"></div>';

/** Put the places where they go: White's home at the bottom right, or Red's side at the bottom when turned around. */
let order = [];
function layOut() {
  const range = (a, b) => Array.from({ length: 6 }, (_, i) => (a < b ? a + i : a - i));
  let top = [...range(13, 18), 25, ...range(19, 24), OFF2], bottom = [...range(12, 7), 0, ...range(6, 1), OFF1];
  if (flipped) [top, bottom] = [bottom.reverse(), top.reverse()];
  order = [...top, ...bottom];
  boardEl.classList.toggle("flipped", flipped);
  top.forEach((place) => { places[place].classList.add("top"); });
  bottom.forEach((place) => { places[place].classList.remove("top"); });
  boardEl.replaceChildren(...top.map((p) => places[p]), middleEl, ...bottom.map((p) => places[p]));
}
const keys = Playset.grid.keys(boardEl, { cells: () => order.map((p) => places[p]), cols: 14 });

const PIPS = ["", "5", "19", "159", "1379", "13579", "134679"]; // which spots of a 3 by 3 grid are filled
/** A die, drawn with its spots. */
const dieFace = (n) => `<svg class="die" viewBox="0 0 40 40" aria-hidden="true"><rect x="1.5" y="1.5" width="37" height="37" rx="8" />${[...PIPS[n]].map((d) => `<circle cx="${10 + ((d - 1) % 3) * 10}" cy="${10 + Math.floor((d - 1) / 3) * 10}" r="3.6" />`).join("")}</svg>`;

const diceButtons = [1, 2, 3, 4, 5, 6].map((n) => {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "ps-plain pick-die";
  el.innerHTML = dieFace(n);
  el.setAttribute("aria-label", String(n));
  diceEl.append(el);
  return el;
});

const TOOLS = [["white", "White"], ["red", "Red"], ["remove", "Remove"]];
const toolButtons = TOOLS.map(([id, name], i) => {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("role", "radio");
  el.textContent = name;
  $("tool").append(el);
  el.addEventListener("click", () => { tool = id; markTool(); });
  el.addEventListener("keydown", (e) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = (i + by + TOOLS.length) % TOOLS.length;
    tool = TOOLS[next][0];
    markTool();
    toolButtons[next].focus();
  });
  return el;
});
const markTool = () => toolButtons.forEach((el, i) => {
  el.setAttribute("aria-checked", TOOLS[i][0] === tool);
  el.tabIndex = TOOLS[i][0] === tool ? 0 : -1;
});
markTool();

$("cube-at").innerHTML = '<option value="1,0">1, in the middle</option>' + [2, 4, 8, 16, 32, 64].map((v) => [1, 2].map((o) => `<option value="${v},${o}">${v}, ${B.NAMES[o]} has it</option>`).join("")).join("");

/* ---------- drawing ---------- */

const percent = (x) => (x > 0.995 && x < 1 ? "over 99%" : x > 0 && x < 0.005 ? "under 1%" : Math.round(100 * x) + "%");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function drawStack(el, count, color, most = 5) {
  const stack = el.querySelector(".stack"), show = Math.min(count, most);
  let html = "";
  for (let i = 0; i < show; i++) html += `<span class="checker ${color}">${i === show - 1 && count > most ? count : ""}</span>`;
  // Only a stack that changed is made again: its checkers may still be moving when the suggestions arrive.
  if (stack.dataset.shows === html) return;
  stack.dataset.shows = html;
  stack.innerHTML = html;
}

function render(minnie) {
  const { state, player } = shown(minnie), editing = !!minnie.editing, b = boardShown(minnie);
  const end = editing ? null : B.result(state), ai = minnie.isAiTurn();
  const best = !editing && !end && !(part && part.steps.length) && scores && state.d ? scores[0].move : null;
  const seenB = part ? part.b : B.seenBy(state, player);

  // Where a checker can be picked up, and where the one picked up can go.
  const picks = new Set(), targets = new Set();
  if (part && !ai) {
    for (const m of B.nexts(part.b, part.dice, part.ends)) picks.add(placeOf(m.from, player));
    if (from >= 0) for (const to of B.reach(part.b, part.dice, part.ends, from).keys()) targets.add(placeOf(to, player));
  }
  const bestFrom = new Set(), bestTo = new Set();
  if (best && best.steps) {
    const goes = new Set(best.steps.map(([f]) => f)), lands = new Set(best.steps.map(([, t]) => t));
    // A checker that stops on the way only shows where it starts and ends.
    for (const f of goes) if (seenB[f] > 0) bestFrom.add(placeOf(f, player));
    for (const t of lands) if (t === B.OFF || !goes.has(t) || seenB[t] > 0) bestTo.add(placeOf(t, player));
  }

  boardEl.classList.toggle("editing", editing);
  places.forEach((el, place) => {
    const isOff = place > 25, isBar = place % 25 === 0;
    const count = isOff ? offOf(b, place === OFF1 ? 1 : 2) : b[place];
    const n = Math.abs(count), color = isOff ? (place === OFF1 ? "white" : "red") : count > 0 ? "white" : "red";
    drawStack(el, n, color, isOff ? 1 : isBar ? 3 : 5);
    const at = pointOf(place, player);
    const number = el.querySelector(".number");
    if (number) number.textContent = at;
    const isPick = picks.has(place), isTarget = targets.has(place);
    el.classList.toggle("picked", !!part && from >= 0 && placeOf(from, player) === place);
    el.classList.toggle("target", isTarget);
    el.classList.toggle("best-from", bestFrom.has(place));
    el.classList.toggle("best-to", bestTo.has(place));
    el.disabled = editing ? isOff : !(isPick || isTarget);
    const name = isOff ? `${place === OFF1 ? "White" : "Red"} checkers off` : isBar ? `${place ? "White" : "Red"}'s bar` : `Point ${at}`;
    el.setAttribute("aria-label", `${name}: ${n ? (isOff ? n : `${n} ${color}`) : "empty"}`
      + (isTarget ? ", move here" : isPick ? ", can move" : "") + (bestFrom.has(place) ? ", best play moves from here" : "") + (bestTo.has(place) ? ", best play lands here" : ""));
  });

  // The dice in the middle: the ones already used fade.
  const left = part ? part.dice.slice() : state.d ? (state.d[0] === state.d[1] ? [0, 0, 0, 0].map(() => state.d[0]) : state.d) : [];
  const rolledNow = state.d && !editing ? (() => {
    const all = state.d[0] === state.d[1] ? [0, 0, 0, 0].map(() => state.d[0]) : state.d, rest = left.slice();
    return all.map((d) => { const i = rest.indexOf(d); if (i >= 0) rest.splice(i, 1); return `<span class="${i < 0 ? "used" : ""} ${player === 1 ? "white" : "red"}">${dieFace(d)}</span>`; }).join("");
  })() : "";
  if ($("rolled").dataset.shows !== rolledNow) $("rolled").innerHTML = $("rolled").dataset.shows = rolledNow; // the dice may still be tumbling
  const cubeEl = $("cube");
  cubeEl.hidden = !useCube;
  cubeEl.textContent = state.v;
  cubeEl.className = "cube" + (state.o === 1 ? " white" : state.o === 2 ? " red" : "");
  cubeEl.setAttribute("role", "img");
  cubeEl.setAttribute("aria-label", state.o ? `The cube is at ${state.v}, and ${B.NAMES[state.o]} has it` : "The cube is in the middle");

  $("race").innerHTML = [1, 2].map((p) => `<span><i class="checker ${p === 1 ? "white" : "red"}"></i>${B.NAMES[p]} has ${plural(B.pips(p === 1 ? b : B.turn(b)), "pip")} to go</span>`).join("");

  $("status").classList.toggle("is-over", !!end);
  $("status").textContent = statusText(state, player, end, editing);
  $("hint").textContent = hintText(minnie, state, player, end, ai);

  const toRoll = !editing && !end && !state.d && !state.ask;
  diceEl.hidden = !toRoll || ai;
  diceButtons.forEach((el, i) => {
    el.setAttribute("aria-pressed", die1 === i + 1);
    el.disabled = state.n === 0 && die1 === i + 1; // on the opening roll a tie rolls again
  });
  drawActions(minnie, state, player, end, ai);
  drawPlays(minnie, state, player, end, ai);

  $("editor").hidden = !editing;
  $("cube-pick").hidden = !useCube;
  if (editing) $("cube-at").value = `${state.v},${state.v === 1 ? 0 : state.o}`;
  $("undo").disabled = !(part && part.steps.length) && !minnie.canUndo();
  $("switch-turn").textContent = B.NAMES[B.other(player)] + "'s turn instead";
  $("switch-turn").disabled = ai || !!end;
  $("edit").textContent = editing ? "Done" : "Edit board";
  $("edit").classList.toggle("ps-btn--primary", editing);
  $("edit").disabled = ai || editing && ![1, 2].every((p) => offOf(state.b, p) < B.CHECKERS);
  $("starting").hidden = $("clear").hidden = !editing;
  $("use-cube").checked = useCube;
  keys.keep();
}

function statusText(state, player, end, editing) {
  if (editing) return `Set up the board, ${B.NAMES[player]} to roll`;
  if (end) return `${B.NAMES[end.by]} wins ${end.kind === 2 ? "a gammon, " : end.kind === 3 ? "a backgammon, " : ""}${plural(end.points, "point")}`;
  if (state.ask) return `${B.NAMES[player]}: take the double to ${state.v * 2}?`;
  if (state.d) return `${B.NAMES[player]} rolled ${state.d.join("-")}`;
  return state.n ? `${B.NAMES[player]} to roll` : "Opening roll";
}

function hintText(minnie, state, player, end, ai) {
  if (minnie.editing) return "Tap a point or the bar to add a checker, or to take one off with Remove. Checkers not on the board count as off.";
  if (end) return "Undo a move, edit the board or start a new game.";
  if (ai) return state.d ? `MinnieMax is choosing ${B.NAMES[player]}'s play…` : state.ask ? "MinnieMax is thinking it over…" : `MinnieMax is rolling for ${B.NAMES[player]}…`;
  if (part && part.steps.length) return "Tap the next checker, then where it goes. Undo takes back a move.";
  if (!state.d && !state.ask) {
    if (!state.n) return die1 ? `White rolled ${die1}. Now tap Red's die.` : "Tap White's die, then Red's. The higher one starts and plays both.";
    if (die1) return `${die1} and… tap the other die.`;
    return cubeAdvice(minnie, state, player) || "Tap your two dice, or roll them here.";
  }
  if (!minnie.shouldShowBestMove()) return state.ask ? "Take it and play on for twice as much, or drop and lose now." : "Tap a checker, then where it goes.";
  if (!scores) return "Thinking…";
  if (state.ask) return cubeAdvice(minnie, state, player);
  return B.describe(B.seenBy(state, player), scores[0].move) || "Tap a checker, then where it goes.";
}

/** Whether to double, or to take one, and why. Worked out once MinnieMax's answer is in. */
function cubeAdvice(minnie, state, player) {
  if (!useCube || !scores || !minnie.shouldShowBestMove()) return "";
  if (state.ask) {
    const { odds, take } = rules.rolling(asking(state), B.other(player));
    return scores[0].move.kind === "take"
      ? `Take it. You win ${percent(1 - odds[0])} of the time from here, ${take < 0 ? "so it's twice the game in your favor" : "and playing on costs less than dropping"}.`
      : `Drop it. You'd win only ${percent(1 - odds[0])} of the time. Playing on would lose you ${take.toFixed(2)} times the stake on average, and dropping loses it once.`;
  }
  if (!B.canDouble(state, player)) return "";
  const { odds, none, takes, double } = rules.rolling(state, player), win = `You win ${percent(odds[0])} of the time from here`;
  if (double) return `Double. ${win}, and they should ${takes ? "take it" : "drop it"}.`;
  if (none > 1) return `Don't double. ${win}, often by a gammon, so play on for that instead of having them drop.`;
  return `Don't double yet. ${win}.`;
}
/** The state a double was offered from, the same one each time, so it's only worked out once. */
const offers = new WeakMap();
function asking(state) {
  if (!offers.has(state)) offers.set(state, { ...state, ask: false });
  return offers.get(state);
}

/** The buttons for what can be done now. They're only made again when they change, so the keyboard keeps its place. */
let actionsNow = "";
function drawActions(minnie, state, player, end, ai) {
  const best = scores && scores[0].move, list = [];
  if (!minnie.editing && !end && !ai) {
    if (state.ask) {
      list.push(["take", "Take", best && best.kind === "take"], ["drop", "Drop", best && best.kind === "drop"]);
    } else if (!state.d) {
      list.push(["roll", state.n ? "Roll for me" : "Roll for both", !best || best.kind !== "double"]);
      if (useCube && B.canDouble(state, player)) list.push(["double", `Double to ${state.v * 2}`, best && best.kind === "double"]);
    } else if (part && !part.steps.length) {
      const only = part.none ? "No play: pass" : best ? `Play ${B.notation(B.seenBy(state, player), best.steps)}` : "";
      if (only) list.push(["best", only, true]);
    }
  }
  const text = JSON.stringify(list);
  if (text === actionsNow) return;
  actionsNow = text;
  const had = actionsEl.contains(document.activeElement);
  actionsEl.replaceChildren(...list.map(([id, label, primary]) => {
    const el = document.createElement("button");
    el.type = "button";
    el.id = "do-" + id;
    el.textContent = label;
    if (primary) el.className = "ps-btn--primary";
    el.addEventListener("click", () => act(minnie, id));
    return el;
  }));
  if (had && actionsEl.firstChild) actionsEl.firstChild.focus();
}

/** The best few plays, each with what to expect from it. */
function drawPlays(minnie, state, player, end, ai) {
  const on = !minnie.editing && !end && !ai && state.d && scores && !(part && part.steps.length);
  playsEl.hidden = !on;
  $("more").hidden = !on || scores.length <= SHOWN;
  $("about").textContent = on ? (scores.length > 1 ? "Tap one to play it. The last number is what it costs you next to the best one, in points a game." : "It's the only play.")
    : end || ai || minnie.editing ? "The best plays for a roll show here."
      : !minnie.highlight ? "Tick Highlight best move to see them."
        : state.d ? (part && part.steps.length ? "Finish the play, or undo it to see them again." : "Thinking…") : "Put in a roll to see them.";
  if (!on) return;
  const b = B.seenBy(state, player), top = scores[0].score;
  $("more").textContent = showAll ? "Show fewer" : `Show ${Math.min(ALL, scores.length) - SHOWN} more`;
  playsEl.replaceChildren(...scores.slice(0, showAll ? ALL : SHOWN).map(({ move, score, depth }, i) => {
    const li = document.createElement("li"), odds = oddsOf(move, depth), cost = top - score;
    li.innerHTML = `<button type="button" class="ps-plain play${i ? "" : " is-best"}"><span class="play__top"><b></b><span class="play__cost"></span></span><span class="play__what"></span><span class="play__odds"><span>Wins <b>${percent(odds[0])}</b></span><span>Gammons ${percent(odds[1])}</span><span>Lost gammons ${percent(odds[2])}</span></span></button>`;
    li.querySelector("b").textContent = B.notation(b, move.steps);
    li.querySelector(".play__cost").textContent = i ? (cost < 0.005 ? "About as good" : "−" + cost.toFixed(2)) : "Best";
    li.querySelector(".play__what").textContent = B.describe(b, move);
    li.firstChild.addEventListener("click", () => playAll(minnie, move));
    return li;
  }));
}
const oddsOf = (move, depth) => move.odds[Math.min(depth, move.odds.length) - 1];

/* ---------- showing a move happen ---------- */

/** How many times normal speed to play: the switch in the header (speed.js, shared by all the apps). */
const rate = () => window.AnimationSpeed?.rate() ?? 1;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const PACE = 340; // milliseconds for one checker to cross

/** Stop what's playing: the board is up to date already, so it's just drawn as it is. */
function stopMoving() {
  moving.forEach((a) => a.cancel());
  moving = [];
  boardEl.querySelectorAll(".checker").forEach((el) => { el.style.zIndex = ""; });
}

/**
 * Move checkers in from where they were, one after another. The board is already drawn as it ends up.
 * `steps` and `b`, the board before them, are as `player` counts.
 */
function animate(steps, b, player) {
  if (still() || !steps.length) return 0;
  const now = Int8Array.from(b), runs = [];
  for (const [f, t] of steps) {
    const hit = B.step(now, f, t);
    let run = runs.find((r) => r.at === f && r.at !== r.path[0]);
    if (run) { run.path.push(t); run.at = t; }
    else runs.push((run = { path: [f, t], at: t, hits: [] }));
    if (hit) run.hits.push({ point: t, leg: run.path.length - 1 });
  }
  const time = PACE / rate(), zoom = boardEl.getBoundingClientRect().width / boardEl.offsetWidth || 1;
  const spot = (place) => { // where a checker on this place shows: the top of its stack, or where the first would go
    const el = places[place], stack = el.querySelector(".stack"), last = stack.lastElementChild;
    const r = (last || stack).getBoundingClientRect(), size = places[1].offsetWidth * zoom;
    if (last) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    return { x: r.left + r.width / 2, y: el.classList.contains("top") ? r.top + size / 2 : r.bottom - size / 2 };
  };
  const used = new Map(); // checkers of a stack already spoken for, so two going to one place are two checkers
  const take = (place) => {
    const all = places[place].querySelectorAll(".checker"), k = used.get(place) || 0;
    used.set(place, k + 1);
    return all[Math.max(0, all.length - 1 - k)];
  };
  let delay = 0;
  for (const { path, hits } of runs) {
    const el = take(placeOf(path[path.length - 1], player));
    const legs = path.length - 1, length = time * (1 + (legs - 1) * 0.6);
    if (el) {
      el.style.zIndex = 5; // over the ones that stay
      const home = el.getBoundingClientRect(), x = home.left + home.width / 2, y = home.top + home.height / 2;
      moving.push(el.animate(path.map((p, i) => {
        const at = i === legs ? { x, y } : spot(placeOf(p, player));
        return { transform: `translate(${(at.x - x) / zoom}px, ${(at.y - y) / zoom}px)` };
      }), { duration: length, delay, easing: "ease-in-out", fill: "backwards" }));
    }
    for (const { point, leg } of hits) {
      // The checker it hit waits there, then goes to the bar.
      const bar = take(placeOf(B.BAR, B.other(player)));
      if (!bar) continue;
      bar.style.zIndex = 4;
      const r = bar.getBoundingClientRect(), s = spot(placeOf(point, player));
      moving.push(bar.animate([{ transform: `translate(${(s.x - r.left - r.width / 2) / zoom}px, ${(s.y - r.top - r.height / 2) / zoom}px)` }, { transform: "none" }],
        { duration: time, delay: delay + (length * leg) / legs - time * 0.15, easing: "ease-in-out", fill: "backwards" }));
    }
    delay += length * 0.8;
  }
  return delay + time * (runs.some((r) => r.hits.length) ? 1 : 0.4);
}

/** Dice just rolled tumble in. */
function tumble() {
  if (still()) return 0;
  const time = 380 / rate();
  $("rolled").querySelectorAll(".die").forEach((el, i) => moving.push(el.animate(
    [{ transform: `translateX(${i % 2 ? 26 : -26}px) rotate(${i % 2 ? 200 : -200}deg) scale(0.7)`, opacity: 0.2 }, { transform: "none", opacity: 1 }], { duration: time, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "backwards" })));
  return time;
}

/* ---------- thinking ---------- */

function think(minnie) {
  const { history } = minnie, now = history[history.length - 1], before = history[history.length - 2];
  const isNew = now !== seen && !!before && before === seen, changed = now !== seen;
  const { state, player } = now;
  scores = null;
  if (changed || minnie.editing) {
    stopMoving();
    die1 = 0;
    from = -1;
    part = null;
  }
  if (changed) seen = now;
  if (!part && state.d && !minnie.editing && !B.result(state)) {
    const b = B.seenBy(state, player), all = B.plays(b, ...state.d);
    part = { b, dice: state.d[0] === state.d[1] ? new Array(4).fill(state.d[0]) : state.d.slice(), steps: [], ends: new Set(all.map((p) => B.keyOf(p.b))), none: !all[0].steps.length };
    if (b[B.BAR] > 0 && !part.none) from = B.BAR; // it has to go first
  }
  minnie.maxMovesAhead = AHEAD[player === 1 ? minnie.p1 : minnie.p2];
  render(minnie);
  if (isNew) {
    const shownYet = mine;
    mine = null;
    let time = 0;
    if (!before.state.d && state.d) time = tumble();
    else if (before.state.d && !state.d) {
      const b = B.seenBy(before.state, before.player), move = madeBy.get(state);
      if (shownYet) time = animate(shownYet.steps, shownYet.b, before.player);
      else if (move) time = animate(move.steps, b, before.player);
    }
    // MinnieMax's next move waits for this one, and a moment to take it in.
    minnie.minMoveTime = time + 450 / rate();
  } else minnie.minMoveTime = 450 / rate();
  minnie.getSuggestions().then((moves) => {
    if (!moves) return; // nothing to show, or the board has changed since
    scores = moves;
    render(minnie);
  });
}

/* ---------- moves ---------- */

/** Make one of MinnieMax's kinds of move: roll, double, take or drop, or the best play. */
function act(minnie, id) {
  const { state, player } = minnie.getState();
  if (minnie.isAiTurn() || minnie.editing) return;
  if (id === "best") {
    if (part && part.none) return playAll(minnie, { b: part.b, steps: [] });
    return scores && playAll(minnie, scores[0].move);
  }
  const next = minnie.getNextState({ state, player, move: { kind: id } });
  minnie.pushState(next.state, next.player);
}

/** Make a whole play at once. */
function playAll(minnie, move) {
  const { state, player } = minnie.getState();
  if (minnie.isAiTurn() || !state.d) return;
  const next = B.played(state, player, move.b);
  mine = { steps: move.steps, b: B.seenBy(state, player) };
  minnie.pushState(next.state, next.player);
}

function tapDie(minnie, n) {
  const { state, player } = minnie.getState();
  if (minnie.isAiTurn() || minnie.editing || state.d || state.ask) return;
  if (!die1) {
    die1 = n;
    return render(minnie);
  }
  const next = B.rolled(state, player, [die1, n]);
  if (next) minnie.pushState(next.state, next.player);
}

/** Tap a place: add or remove a checker while editing, or pick one up, or put it down. */
function tapPlace(minnie, place) {
  if (minnie.editing) return editPlace(minnie, place);
  const { state, player } = minnie.getState();
  if (!part || minnie.isAiTurn()) return;
  const at = pointOf(place, player);
  const way = from >= 0 && B.reach(part.b, part.dice, part.ends, from).get(at);
  // Tapping the checker that's picked up puts it back, unless it's one that has to move.
  if (!way) {
    from = from === at && at !== B.BAR ? -1 : at;
    return render(minnie);
  }
  const before = part.b, steps = way.map((m) => [m.from, m.to]), last = way[way.length - 1];
  stopMoving();
  part.steps.push({ steps, b: before, dice: part.dice });
  part.b = last.b;
  part.dice = last.dice;
  const more = B.nexts(part.b, part.dice, part.ends);
  if (!more.length) {
    const next = B.played(state, player, part.b);
    mine = { steps, b: before };
    return minnie.pushState(next.state, next.player);
  }
  from = part.b[B.BAR] > 0 ? B.BAR : -1;
  render(minnie);
  animate(steps, before, player);
}

function undo(minnie) {
  if (part && part.steps.length) {
    const last = part.steps.pop();
    stopMoving();
    part.b = last.b;
    part.dice = last.dice;
    from = part.b[B.BAR] > 0 ? B.BAR : -1;
    return render(minnie);
  }
  minnie.undo();
}

/* ---------- editing ---------- */

function editPlace(minnie, place) {
  const { b } = minnie.editing.state;
  if (place > 25) return;
  if (tool === "remove") b[place] -= Math.sign(b[place]);
  else {
    const sign = tool === "white" ? 1 : -1, who = sign === 1 ? 1 : 2;
    if (place === (sign === 1 ? 0 : 25)) return editPlace(minnie, 25 - place); // the other side's bar: they mean their own
    const other = b[place] * sign < 0;
    if (offOf(b, who) === 0) return; // all 15 are on the board
    b[place] = other ? sign : b[place] + sign;
  }
  render(minnie);
}

function stopEditing(minnie) {
  const { state, player } = minnie.editing;
  // The dice are for the board as it was, so a changed one waits for a new roll.
  minnie.stopEditing({ ...state, d: null, ask: false, won: null, n: Math.max(1, state.n) }, player);
}

/* ---------- start ---------- */

let game = null;
const rules = B.rules({
  judge,
  isNow: (state) => !!game && game.getState().state === state,
  withCube: () => useCube,
});

layOut();

new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  initialState: B.initialState(),
  efforts: { low: 1, medium: 900, high: 4600 }, // Low takes the judge's word for it, with no look at the next roll
  ...rules,
  getMoves: (at) => {
    game = at.minnie; // the constructor asks before it's done
    return rules.getMoves(at);
  },
  getNextState: (at) => {
    const next = rules.getNextState(at);
    if (at.move.steps) madeBy.set(next.state, at.move);
    return next;
  },
  onChange: ({ minnie }) => { game = minnie; think(minnie); },
  onReady: ({ minnie }) => {
    game = minnie;
    places.forEach((el, place) => el.addEventListener("click", () => tapPlace(minnie, place)));
    diceButtons.forEach((el, i) => el.addEventListener("click", () => tapDie(minnie, i + 1)));
    $("flip").addEventListener("click", () => {
      flipped = !flipped;
      Playset.store.write(FLIP_KEY, flipped);
      stopMoving();
      layOut();
      render(minnie);
    });
    $("undo").addEventListener("click", () => undo(minnie));
    $("more").addEventListener("click", () => { showAll = !showAll; render(minnie); });
    $("switch-turn").addEventListener("click", () => {
      const { state } = shown(minnie);
      minnie.switchTurn({ ...state, d: null, ask: false, n: Math.max(1, state.n) });
    });
    $("edit").addEventListener("click", () => (minnie.editing ? stopEditing(minnie) : minnie.startEditing()));
    $("starting").addEventListener("click", () => { if (!minnie.editing) return; minnie.editing.state.b = B.START.slice(); render(minnie); });
    $("clear").addEventListener("click", () => { if (!minnie.editing) return; minnie.editing.state.b = new Array(26).fill(0); render(minnie); });
    $("cube-at").addEventListener("change", (e) => {
      const [v, o] = e.target.value.split(",").map(Number);
      Object.assign(minnie.editing.state, { v, o });
      render(minnie);
    });
    $("use-cube").addEventListener("change", (e) => {
      useCube = e.target.checked;
      Playset.store.write(CUBE_KEY, useCube);
      const { state, player } = minnie.getState();
      if (minnie.editing) return render(minnie);
      // Same step again, so MinnieMax thinks about it afresh. A double on offer goes with the cube.
      if (state.ask) minnie.undo() || minnie.replaceState({ ...state, ask: false }, B.other(player));
      else think(minnie);
    });
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !/^[1-6]$/.test(e.key) || document.querySelector("dialog[open]") || /^(INPUT|SELECT)$/.test(e.target.tagName)) return;
      if (!diceEl.hidden && !diceButtons[e.key - 1].disabled) tapDie(minnie, +e.key);
    });
    window.BackgammonApp = {
      minnie, rules,
      get scores() { return scores; },
      get part() { return part; },
      tapDie: (n) => tapDie(minnie, n),
      tapPlace: (place) => tapPlace(minnie, place),
      act: (id) => act(minnie, id),
    };
  },
});
