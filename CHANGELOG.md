# Changes

## 1.0.0

The first release.

- **Races:** three to eight rivals with different beliefs build the same task, each in a copy of your project. A map shows where their decisions split
- **The Saboteur** has to prove every break twice, in a locked box
- **The Jury:** two jurors who don't know who wrote what
- **The live page**, in four looks, on computers and phones
- **Bets** on the jury's pick
- **Hybrids** of the best parts, which have to beat the original in a blind duel
- **Rivals who remember** what broke them, never who won
- **Your own rivals**, packs from other people, and four specialists
- **Replays and posters** you can share, with your code left out
- **Feedback** that you send yourself

Tested on real projects before the release, which led to these fixes:

- Copies of Python projects and of JavaScript projects with several packages now test their own code. Before, their tests could quietly check the original
- A race doesn't start if the tests fail in a fresh copy, or if they don't notice broken code
- The plugin no longer slows down sessions without a race, and stays silent without Node.js
