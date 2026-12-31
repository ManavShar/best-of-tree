# Best of Tree

**One task. Several developers who can't agree. See where their decisions split, and what each one led to.**

When an AI writes code for you, it makes dozens of choices and shows you one result. Best of Tree is a free [Claude Code](https://code.claude.com) plugin that shows you the roads it didn't take: rivals with different beliefs each build your task in their own copy of your project, a Saboteur tries to break every version, and a blind jury picks one. Then you decide.

**[Watch a real race in your browser](https://manavshar.github.io/best-of-tree/)**, and bet on who the jury picks. Nothing to install.

![A race on the live page. Attacks strike from below, one branch loses its leaves, another blossoms, and the branches rearrange around the decisions that split them.](docs/reveal.webp)

## A real race

*Let customers place an order that takes the items out of stock*, on a tiny shop:

|  | Minimalist | Paranoid | Architect |
|---|---|---|---|
| **Checks before taking stock** | Only that there's enough | Quantities and prices | Quantities, not prices |
| **What got in** | A mug paid for with minus six pens | Only product numbers that aren't text | An item without a price |
| **Size, with tests** | +53 lines | +143 lines | +166 lines |
| **The Jury** | Ruled out | **Recommended** | Second |

All three passed their own tests. Ask for this once and you'd get one of them, without knowing there was a question.

That's the rule, not the exception. In the 23 races recorded while building this, **all 75 versions passed their tests. The Saboteur still got into at least one version with 56 of its 80 attacks.**

> **The Saboteur:** "I left the quantity box blank and B now stocks NaN mugs. I then ordered a thousand of them, and B said yes."

## Install

You need Claude Code, git, and [Node.js](https://nodejs.org) 20 or later. In Claude Code:

```
/plugin marketplace add ManavShar/best-of-tree
```

```
/plugin install best-of-tree@best-of-tree
```

## Race

Watch a recorded race first. It costs nothing:

```
/bestoftree demo
```

Then try it on a decision you'll live with, in a git project with tests:

```
/bestoftree "add login"
```

It suggests three rivals, tells you the price, and opens a page where you can watch. At the end you keep a version, grow a **hybrid** of the best parts, or take none. **Nothing touches your files until you say yes.**

## What it costs

There's no extra API key, but a race uses your normal Claude plan, and a lot of it. Measured on real projects, with three rivals, the Saboteur and the jury:

| Project | New tokens | Time |
|---|---|---|
| A tiny shop, 3 files | 135,000 | 4 minutes |
| [chi](https://github.com/go-chi/chi), Go, 113 files | 258,000 | 8 minutes |
| [Click](https://github.com/pallets/click), Python, 234 files | 547,000 | 7 minutes |
| [Hono](https://github.com/honojs/hono), TypeScript, 562 files | 358,000 | 11 minutes |

A hybrid with its own duel adds about half to three quarters of that. Tokens that are re-read from cache come on top.

That's far more than asking once. It isn't worth it for a typo, and it will tell you so.

## What it does on your computer

It works in copies inside a hidden folder, runs your tests, runs attack scripts in a locked box without internet, and opens a page that only your computer can see. It approves its own race commands so you aren't asked about each one, but never applying a version. **It sends nothing to anyone.** [The full list](docs/guide.md#what-it-does-on-your-computer).

## What to know before you rely on it

- **It's new.** It has been tested on small shops and on three open-source projects (Python, Go and TypeScript), not yet by many people.
- **The jurors are AI too.** Breaks are proven by scripts, but their judgement is advice.
- **Rivals run commands with your permissions**, like Claude Code always does. A guard keeps them in their own folders, but it isn't a sandbox.
- **Linux and macOS only, for now.** Windows doesn't work yet. Best of Tree needs Claude Code 2.1.147 or later.

## More

- **[The guide](docs/guide.md):** all rivals, the Saboteur, the jury, bets, hybrids, memories, replays
- **[Make your own rival](docs/making-a-rival.md)**, or add a pack from somebody else
- **Something to say?** `/bestoftree feedback` drafts an issue, and you send it. Or [open one yourself](https://github.com/ManavShar/best-of-tree/issues/new/choose)
- **[Contributing](CONTRIBUTING.md)** · **[Security](SECURITY.md)** · **[Changes](CHANGELOG.md)**

[MIT licence](LICENSE). Parts are adapted from [ECC](https://github.com/affaan-m/ECC). See [third-party notices](THIRD_PARTY_NOTICES.md).
