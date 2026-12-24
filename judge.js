/* Judging a backgammon position: how often the player about to roll wins, wins a gammon and loses one.

   It's a small neural network, learned from playing itself (tools/train.js), the way TD-Gammon was in the
   1990s. weights.js has what it learned. A board here is always seen by the player about to roll:

     b[1] to b[24]   the points, counted from their own end: above 0 for their checkers, below 0 for the
                     other side's
     b[25]           their checkers on the bar; b[0] is the other side's (below 0)

   Checkers that aren't anywhere are off. */
(function (root) {
  "use strict";

  const INPUTS = 199, OUTPUTS = 3;

  // The parts of the board that aren't blank, as pairs of input and value. Most are blank, so this is quick.
  const at = new Int16Array(INPUTS), value = new Float32Array(INPUTS);
  let count = 0;

  /** Turn a board into the network's inputs, much as TD-Gammon did: four for each side on each point. */
  function read(b) {
    let n = 0, mine = 0, theirs = 0, myPips = 0, theirPips = 0, myLast = 0, theirFirst = 25;
    const put = (i, v) => { at[n] = i; value[n++] = v; };
    for (let p = 1; p <= 24; p++) {
      let c = b[p];
      if (!c) continue;
      let i = (p - 1) * 8;
      if (c > 0) { mine += c; myPips += c * p; myLast = p; }
      else { c = -c; theirs += c; theirPips += c * (25 - p); if (p < theirFirst) theirFirst = p; i += 4; }
      at[n] = i; value[n++] = c === 1 ? 1 : 0;
      if (c >= 2) { at[n - 1] = i + 1; value[n - 1] = 1; }
      if (c >= 3) { at[n] = i + 2; value[n++] = 1; }
      if (c >= 4) { at[n] = i + 3; value[n++] = (c - 3) / 2; }
    }
    if (b[25]) { mine += b[25]; myPips += 25 * b[25]; myLast = 25; put(192, b[25] / 2); }
    if (b[0]) { theirs -= b[0]; theirPips -= 25 * b[0]; theirFirst = 0; put(193, -b[0] / 2); }
    if (mine < 15) put(194, (15 - mine) / 15);
    if (theirs < 15) put(195, (15 - theirs) / 15);
    put(196, myPips / 167);
    put(197, theirPips / 167);
    if (myLast < theirFirst) put(198, 1); // past each other: a race
    count = n;
  }

  const squash = (x) => 1 / (1 + Math.exp(-x));

  /**
   * A network over a flat list of weights: for each hidden unit, its inputs' weights grouped by input, then
   * its bias; then each output's weights and bias.
   */
  function network(weights, hidden) {
    const H = hidden, BIAS = INPUTS * H, OUT = BIAS + H;
    const unit = new Float32Array(H), out = new Float64Array(OUTPUTS);

    /** [win, win a gammon, lose a gammon] for the player about to roll. The list is reused: copy it to keep it. */
    function judge(b) {
      read(b);
      for (let h = 0; h < H; h++) unit[h] = weights[BIAS + h];
      for (let k = 0; k < count; k++) {
        const from = at[k] * H, v = value[k];
        if (v === 1) for (let h = 0; h < H; h++) unit[h] += weights[from + h];
        else for (let h = 0; h < H; h++) unit[h] += v * weights[from + h];
      }
      for (let h = 0; h < H; h++) unit[h] = squash(unit[h]);
      for (let o = 0; o < OUTPUTS; o++) {
        let sum = weights[OUT + o * (H + 1) + H];
        const from = OUT + o * (H + 1);
        for (let h = 0; h < H; h++) sum += unit[h] * weights[from + h];
        out[o] = squash(sum);
      }
      return out;
    }

    /** Nudge the weights so this board's answer moves toward `target`. Used only in training. */
    const back = new Float64Array(H);
    function learn(b, target, rate) {
      judge(b);
      back.fill(0);
      for (let o = 0; o < OUTPUTS; o++) {
        const miss = (target[o] - out[o]) * rate, from = OUT + o * (H + 1);
        for (let h = 0; h < H; h++) {
          back[h] += miss * weights[from + h];
          weights[from + h] += miss * unit[h];
        }
        weights[from + H] += miss;
      }
      for (let h = 0; h < H; h++) {
        back[h] *= unit[h] * (1 - unit[h]);
        weights[BIAS + h] += back[h];
      }
      for (let k = 0; k < count; k++) {
        const from = at[k] * H, v = value[k];
        for (let h = 0; h < H; h++) weights[from + h] += v * back[h];
      }
    }

    return { judge, learn };
  }

  const size = (hidden) => (INPUTS + 1) * hidden + OUTPUTS * (hidden + 1);

  /** Weights as text, two bytes each, and back. */
  const SCALE = 1500;
  function pack(weights) {
    const bytes = new Uint8Array(weights.length * 2);
    weights.forEach((w, i) => {
      const n = Math.max(-32768, Math.min(32767, Math.round(w * SCALE))) & 0xffff;
      bytes[i * 2] = n & 255;
      bytes[i * 2 + 1] = n >> 8;
    });
    let text = "";
    for (const x of bytes) text += String.fromCharCode(x);
    return btoa(text);
  }
  function unpack(text) {
    const bytes = atob(text), out = new Float32Array(bytes.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = (((bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8)) << 16) >> 16) / SCALE;
    return out;
  }

  const BackgammonJudge = { INPUTS, OUTPUTS, network, size, pack, unpack };
  if (typeof module === "object" && module.exports) module.exports = BackgammonJudge;
  root.BackgammonJudge = BackgammonJudge;
})(typeof globalThis !== "undefined" ? globalThis : this);
