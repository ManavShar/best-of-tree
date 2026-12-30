# Best of Tree

**One task. Three or more developers who disagree. See where their decisions split, and what each one led to.**

When an AI writes code for you, it quietly makes dozens of choices and shows you one result. You never see the roads not taken.

Best of Tree is a [Claude Code](https://code.claude.com) plugin that shows you. Give it a task, and rivals with different beliefs each build it in their own copy of your project (a git work*tree*, hence the name). You get a map of where they chose differently, plus the working code for every version.

![A race on the live page. Attacks strike from below, one tree branch loses its leaves, another blossoms, and the branches rearrange around the decisions that split them.](docs/reveal.webp)

> **Early days.** Races, the live page, decision maps, the Saboteur, the Jury, betting, shareable replays, rivals who remember, rivals of your own and hybrids all work today.

## A real race

Task: *let customers place an order that takes the items out of stock*, on a 20-line shopping cart.

|  | Minimalist | Paranoid | Architect |
|---|---|---|---|
| **What is checked before stock is taken?** | Only that there is enough<br>⚡ *paid for a mug with minus six pens*<br>⚡ *a blank quantity, then 1000 mugs*<br>⚡ *an item with no price* | Quantities and prices | Quantities, not prices<br>⚡ *an item with no price*<br>⚡ *an item lowered to zero* |
| **What holds the stock?** | A plain Map | *(not logged)* | A part you can swap for a database |
| **Size, with tests** | +53 lines | +143 lines | +166 lines |
| **The Jury** | Ruled out: two serious breaks | **Recommended**, by both jurors | Second |

⚡ marks where the Saboteur got in, and through which decision. All three versions passed their own tests.

Ask for this feature once and you'd get one of these, without knowing there was a question. Here you see the choice, what it costs and what it lets in. Then you decide.

Overheard along the way:

> **The Architect:** "The shop has two functions for adding mugs and no concept of owning any. I have founded a Ministry of Stock. It has one minister and he only does mugs."
>
> **The Saboteur:** "I left the quantity box blank and B now stocks NaN mugs. I then ordered a thousand of them, and B said yes."
>
> **A juror,** in another race: "Version A booked one quarterly planning meeting and printed it twice. The court has attended such meetings and understands."

## Install

You need Claude Code, git and [Node.js](https://nodejs.org) 20 or later. There is nothing else to install and no extra API key.

In Claude Code:

```
/plugin marketplace add ManavShar/best-of-tree
```

```
/plugin install best-of-tree@best-of-tree
```

## Race

From a git project with at least one commit:

```
/bestoftree "add login"
```

It suggests the three rivals most likely to disagree about your task, and you can choose others. Or name them yourself, from three up to all eight:

```
/bestoftree "add login" with minimalist, paranoid, gambler
```

It asks each time whether the [Saboteur](#the-saboteur) should join. Say so up front to skip the question:

```
/bestoftree "add login" with minimalist, paranoid, gambler, with saboteur
```

At the end the [Jury](#the-jury) recommends a version, and you choose. If you want it, you see what would change and say yes before anything touches your files. The changes are left uncommitted for you to review. Every version also stays on its own branch.

## The page

A page opens by itself when a race starts, and shows it as it happens. Branches grow as rivals make decisions. When their tests pass, they come into leaf. Then the Saboteur strikes, the jury decides, and the branches rearrange so they fork at the decisions that split them.

Click any decision, attack or juror for the full story. Pick the look you like, even in the middle of a race:

| | |
|---|---|
| ![Glowing tree](docs/tree.webp)<br>**Glowing tree** | ![Space](docs/space.webp)<br>**Space** |
| ![Transit map](docs/transit.webp)<br>**Transit map** | ![Ink on paper](docs/ink.webp)<br>**Ink on paper** |

**See it before you spend anything.** This plays a real recorded race in about a minute, and lets you bet on it:

```
/bestoftree demo
```

- The page can't change anything. You choose the winner in Claude Code.
- It's served from your own computer, only to your own computer, at an address with a secret in it. Nothing is loaded from the internet.
- Every finished race is also saved as a single file, which opens without Claude Code. It holds the decisions and your bet, not your code, but read it before you pass it on.
- **Read as text** shows the same race as plain text and tables. The page works by keyboard and respects your reduced-motion setting.
- To stop it opening by itself, turn off "Open the race page" for this plugin in `/config`.

To see an earlier race again, ask for it, for example `/bestoftree last race`.

## The rivals

| Rival | Believes | Good at |
|---|---|---|
| **The Minimalist** | The best code is the code you didn't write | Small features, sprawling projects |
| **The Paranoid** | Everything will go wrong, so plan for it | Logins, payments, user input |
| **The Speedrunner** | Solve today's problem and nothing more | Prototypes, internal tools |
| **The Craftsman** | Code is written for people to read | Shared codebases, tangled logic |
| **The User's Champion** | If people are confused, it's broken | Screens, messages, commands |
| **The Architect** | Build for what comes next | Core systems, data models |
| **The Old-Timer** | Boring technology has already made its mistakes | Things that must last |
| **The Gambler** | The obvious answer is only the first one | Problems where the usual way feels wrong |

Each one is a [short text file](rivals). They are different ways of being good, not a good one and seven bad ones.

**Four specialists** join in when a task is their kind of thing, or when you name them:

| Specialist | Believes | Good at |
|---|---|---|
| **The Accountant** | Everything has a price, and someone pays it | Growing lists, reports, databases |
| **The Traveller** | Not everyone lives where you live | Names, money, dates, sorting |
| **The Doorkeeper** | If someone can't use it, it isn't finished | Screens, forms, printed text |
| **The Detective** | If you can't see why it failed, it isn't finished | Imports, background jobs, other systems |

### Your own rivals

```
/bestoftree new rival
```

Claude asks what they believe, what they'd do differently, and what they refuse to do, then writes them with you. It's one short text file. [How to make a good one](docs/making-a-rival.md).

To add somebody else's, from a file, a folder or a public GitHub repo:

```
/bestoftree add rivals from https://github.com/somebody/their-pack
```

**You see every text first**, because a rival's text tells an agent on your computer what to do. If it changes between looking and adding, it's refused. Rivals that come with a project you've downloaded can't race until you've approved them, and again whenever their text changes.

**Only add rivals from people you trust.** They get the same limits as everybody else, but they still write code, and its tests run on your computer.

## The Saboteur

*Believes: everything breaks if you ask it the right way.*

When the rivals are done, the Saboteur gets their finished versions with the names removed and tries to break them. It has to play fair:

- **Every break needs proof:** a small script that shows it happening.
- **The race runs the scripts, not the Saboteur.** Each one runs twice per version, and only a result that repeats counts. Scripts that crash, hang or keep changing their answer are thrown out.
- **Every attack is tried on every version.** Nobody gets special treatment.
- **Breaks are linked to decisions** on the map, so you see which choice let the Saboteur in.

It has no shell. Its scripts run in a **locked box**: they can write only inside the copy they attack, reach only localhost, and don't get your environment variables. macOS has one built in. On Linux, install `bubblewrap` with your package manager. (Recent Ubuntu versions also block it by default, see [Claude Code's sandbox guide](https://code.claude.com/docs/en/sandboxing).) Without a locked box, Claude Code asks you before the scripts run, and the report says so.

## The Jury

*Believes: no evidence, no point.*

Two jurors judge the finished versions. They don't know who wrote what, and they can't talk to each other.

- **Evidence comes first.** A version is out if its tests fail, or if both jurors agree that a proven break is serious. If they disagree, the milder ruling counts.
- **Every point needs a citation:** a line of code, an attack or a test result. The race checks that it exists.
- **They read in opposite orders.** AI judges tend to be swayed by what they see first. If the order changes the answer, the jurors disagree and you hear that the jury is split, instead of getting a false winner.
- **They only recommend.** You make the final call, and you can overrule them.

The jurors are AI, from the same family as the rivals, so they can share the same blind spots. Read their reasons, not only their pick.

## Your bets

Before the answer is out, you can bet on **who the jury will pick**, and say why: it will hold up best, it's the simplest, it fits the project best, or just a gut feeling. Your acorn goes on that branch. There's nothing to win but the knowledge.

That knowledge is the point. After a few races you'll see which of your reasons to trust:

```
/bestoftree my bets
```

- It doesn't slow the race. The Saboteur or the jury is already at work while you think.
- Nothing gives the answer away. Claude won't hint, and the Saboteur's jokes wait until the attacks have been run.
- If the jury is split and one juror agreed with you, the bet stays undecided.
- With only a few bets, it tells you that they don't prove anything yet.

Your record stays in your project, on your computer. To stop being asked, turn off "Offer a bet" in `/config`, or add "no bet" to a race.

## The hybrid

The best version often has a weak spot that another version had already solved. When that happens, you can grow a **hybrid**:

![A finished race. A new branch grows out of the Minimalist's, with leaves in the colours of the two rivals who gave something. It says: Won the duel](docs/hybrid.webp)

1. **You pick the parts.** Claude suggests up to four, from the attacks and from what the jurors liked. You tick the ones you want, or add your own.
2. **The winner builds it**, in its own style, and may complain about it. ("The Architect opened a stock module to add up two mugs and two mugs. `addItem` has been doing that since before we got here.")
3. **The old attacks run again.** Weak spots should be closed, and nothing that held may break.
4. **Then it has to beat the original** in a blind duel. The Saboteur attacks both with new tricks, and two jurors compare them. They aren't told that one is a hybrid.
5. **You decide.** The original is always still there.

> **A hybrid is allowed to lose.** In the first three real ones, all six weak spots were closed, but the jury preferred one of the originals: that hybrid's new length limit counted line breaks twice, and the simpler version was good enough. Three is a sign, not proof.

You're offered one when you choose a version, if there's something to gain. You can also ask:

```
/bestoftree make a hybrid from the last race
```

**It isn't cheap.** Those three cost between 43% and 75% of what their races did. You see the price first. A "quick hybrid" skips the Saboteur and the jury, for about the price of one rival. It's only tested against the old attacks, and it says so.

## Rivals who remember

When the Saboteur breaks a version, that rival remembers it in your next race. If a trap caught several of them, everybody knows about it.

> **They learn from being broken, never from losing.** Nobody tells them what the jury liked or whose version you keep choosing. Otherwise they'd all drift towards the same safe answer, and you'd have nothing left to compare.

- **Only evidence counts.** A memory is a list of attacks that really worked, not a summary written by AI. If the jury threw a break out, it's gone.
- **They stay who they are.** The memory says what went wrong. Their own beliefs decide what to do about it.
- **Memories fade.** After holding three times against the same kind of trick, a rival isn't reminded of it any more. It comes back if they fall for it again.
- **The Saboteur remembers too.** It may try up to two old tricks, to see whether anyone has learned. The rest must be new.
- **The jury knows nothing about any of this.**

On the page, small tree rings mark a decision that came from experience. Click one for the story.

![The live page with one decision open. It shows the memory that led to it, and the attack that got in](docs/memory.webp)

**Experience isn't wisdom.** In this real race, the Minimalist remembered that returning a mug has to keep working, so it treated negative quantities as returns. The Saboteur then paid for a laptop with 100 mugs that had never been bought. That's what the jury and you are for.

```
/bestoftree memories
/bestoftree forget the one about negative numbers
/bestoftree "add login" no memory
```

To switch it off for good, run `/config` and look for "Rivals remember".

Memories stay on your computer, in the race's hidden folder, and belong to one project. To give them to a teammate, say `/bestoftree export memories`. They say `/bestoftree import memories from <file>`, see what's in it, and decide. **That file lists what has worked against your project, so don't put it anywhere public.** Only import files from people you trust.

## Share a race

```
/bestoftree share last race
```

This makes a **replay**: one file that opens in any browser, with nothing to install. Whoever opens it watches the race, bets on the jury's pick, and sees the reveal. Then they find out how they did against you.

You see a private preview first, with a checklist of what was taken out and what you should look at. From there you can also save a **poster**, with or without the result.

![A poster of a finished race, with one branch in blossom](docs/poster.webp)

**What's left out:** your code, file names, folders, branch names, dates, your other bets, your name and email from git, and anything that looks like a password or key. The finished file is searched again, and it isn't made if any of that is still in it.

**What you need to check yourself:** no filter knows that "Ana" is a customer or that a project is still a secret. The preview lists words like these with their sentences. Tell Claude which ones to black out.

**One warning:** a race describes how each version can be broken. If the version you kept has a weakness, the preview tells you so. Fix it before you share.

Nothing is uploaded. To share a replay, send the file, or put it on a web page of your own (GitHub Pages works). It's an HTML file, so only open replays from people you trust.

## What it costs

A race uses your normal Claude Code plan or API key. Each rival does the whole task, and the Saboteur and both jurors have to read every version. With three rivals, compared with doing the task once:

| | Roughly |
|---|---|
| Three rivals and the Jury | 6 times the tokens |
| The same, with the Saboteur | 9 times the tokens |

In the race above, each rival used about 16,000 new tokens, the Saboteur 46,000 and the two jurors 47,000 together, plus tokens re-read from cache. That was a tiny project, so expect more on yours. After your first race, Best of Tree shows the average measured in your own project before you start.

So save it for decisions you'll live with. It isn't worth it for a typo, and it will tell you so.

## How it keeps the race honest

- **Tests are run by the race, not by the rivals.** "All tests pass" from a rival counts for nothing.
- **Breaks have to be proven**, twice, by a script you can read yourself.
- **Edited tests get caught.** If a rival changes a test that already existed, the original is run against its code too.
- **Rivals can't peek.** They see how far along the others are, never what they decided.
- **The map can't be invented.** Every entry must point to a decision that rival logged while working.
- **Your project is fingerprinted** before and after, and you're told if anything changed.

### What it doesn't protect you from

Rivals are kept in their own folders by a guard that checks each tool call. That stops accidents and peeking. **It is not a sandbox:** rivals run commands and tests on your computer with your permissions, just like Claude Code normally does. Claude Code's own permission prompts still apply, with these exceptions once you start a race: rivals may edit files in their own copies and write to the race log, and the race may run its own steps, including your project's test command. Attack scripts run without asking only when they're in a [locked box](#the-saboteur).

Copies start from your last commit, so ignored files such as `.env` aren't in them. Everything about a race stays on your computer in `.best-of-tree/`, which is hidden from git.

Tested on Linux and macOS. Windows is untested.

## What's next

- [x] Races, decision map, test checks, eight rivals
- [x] **The Saboteur**, who tries to break every version and has to prove it
- [x] **The Jury**, which judges without knowing who wrote what. You make the final call
- [x] **The live page**, in four looks
- [x] **Bets** on the jury's pick, and a record of your judgement
- [x] **Replays and posters** you can share, with your code left out
- [x] **Rivals who remember** what broke them
- [x] **Rivals of your own**, and packs from other people
- [x] **Hybrids** of the best parts, which have to beat the original

## Similar projects

Good tools with a different question. [Agent Gladiators](https://github.com/Cedillin/agent-gladiators) and [Agent Arena](https://github.com/JDKrasnick/agentarena) pit AI models against each other, and [AgentHub](https://github.com/alirezarezvani/claude-skills/tree/main/engineering/agenthub) runs several agents and merges the best result. They help you find the best *agent* or *result*. Best of Tree is about the *decisions*.

Combining several attempts isn't new either: Cursor's Best-of-N can ask an agent to combine pieces of them, and [PatchFusion](https://arxiv.org/abs/2607.01597) fuses patches automatically. Here you pick the parts from evidence, and the result has to face the attacks that beat the original.

## Development

```bash
npm test
```

To try your changes, start Claude Code with the plugin loaded from your folder:

```bash
claude --plugin-dir /path/to/best-of-tree
```

## License

[MIT](LICENSE). Parts are adapted from [ECC](https://github.com/affaan-m/ECC), and the page's fonts have their own open licence. See [third-party notices](THIRD_PARTY_NOTICES.md).
