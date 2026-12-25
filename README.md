# Backgammon Helper

1. Go here: https://bracketdash.github.io/backgammon/
2. Start with the opening roll: tap White's die, then Red's. The higher one goes first and plays both. After that, tap the two dice you rolled (or type them), or tap *Roll for me*. The line above the board says whose turn it is. The numbers on the points are always for the player whose turn it is.
3. See the best play marked on the board, and the best three in a list (**Show more** adds the next few). Each says what it does (hits, points made, how many of the 36 rolls hit you where it costs), how often it wins, how often it wins or loses a gammon, and what it costs next to the best one.
4. Tap a play to make it. Or tap a checker, then where it goes; one checker can use both dice in one tap. Undo takes back one checker at a time, then whole moves.
5. The checkers move one after another, so you can follow a play. The arrow at the top right switches between normal and fast. (If your device is set to reduce motion, they just change.) The arrows above the board turn it around, for someone sitting on the other side.
6. Playing with the doubling cube? Turn it on under the control bar. Before each roll it says whether to double, and when you're offered one, whether to take it.
7. To match a game already in progress, tap Edit board, pick White, Red or Remove, and tap the points. Checkers not on the board count as off. Tap Done, and switch whose turn it is if you need to.
8. Or play against MinnieMax: the control bar has a row for each side. Choose Low, Mid or High in one row and MinnieMax plays that side by itself, rolling its own dice; Manual, the default, is you. *Highlight best move*, under the rows, shows you the best play on your turns; untick it to play on your own. Choose an effort in both rows to watch MinnieMax play itself.

## How it works

Two things work together: a judge that says how good a board is, and [MinnieMax](https://github.com/bracketdash/minnie-max), which looks ahead with it, keeps the game and plays either side.

The **judge** is a small neural network that learned by playing 780,000 games against itself, starting from random moves, the way [TD-Gammon](https://en.wikipedia.org/wiki/TD-Gammon) did in the 1990s. For the player about to roll, it says how often they win, win a gammon and lose one. Nobody told it any strategy. It still settled on the opening plays experts agree on (3-1 makes the 5 point, 6-1 the bar point), and says that going first wins 52 or 53% of the time, as they do. What it learned is `weights.js`, 43 KB. Once both sides are down to six checkers or fewer, all home, the odds are worked out exactly instead.

**MinnieMax** is made for games without dice, so here each step of its search takes in a bit more of the luck. First it takes the judge's word on every play. Then it goes through all 21 rolls the other side could get, each played the way that looks best. Then it adds your next roll after each of those. Low stops at the first, Mid at the second, and High and the suggestions do all three, in the time they get. Even Low plays a good game.

The **doubling cube** advice uses Rick Janowski's formula, a standard one, for games played one at a time. It leaves out the score in a match, and special rules such as the Crawford and Jacoby rules. Plays are chosen without thinking about the cube. A backgammon counts as 3 points when a game ends, but the odds count it as a gammon.

## Built with

[MinnieMax](https://bracketdash.github.io/minnie-max/) does the choosing and draws the control bar, and [Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the help window and the light / dark / system switch. Playset's utils plugin moves between points with the arrow keys. All of it loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `backgammon.js` (the rules, the looking ahead and the cube), `judge.js` and `weights.js` (the judge) and `styles.css`. Open `index.html` straight from disk, or see it live.

To teach a new judge, run `npm run train -- 20 8` for 20 minutes on 8 processor cores. `tools/train.js` says more.

Tests: `npm install`, then `npm test`. `tests/backgammon.test.js` checks every play of 3,000 random rolls against a plain copy of the rules, playing a roll one checker at a time, wins, gammons and backgammons, the notation, the judge's opening plays, the last few checkers against the exact odds, the cube, saved games, and MinnieMax's answers against a plain look ahead, and has it play whole games. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.
