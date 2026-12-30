# Best of Tree

**One task. Three or more developers who disagree. See where their decisions split, and what each one led to.**

When an AI writes code for you, it quietly makes dozens of choices and shows you one result. You never see the roads not taken.

Best of Tree is a [Claude Code](https://code.claude.com) plugin that shows you. Give it a task, and rivals with different beliefs each build it in their own copy of your project (a git work*tree*, hence the name). You get a map of where they chose differently, plus the working code for every version.

> **Early days.** Races, decision maps, test checks and the Saboteur work today. The jury, the live page and replays are [next](#whats-next).

## A real race

Task: *add discount codes to the cart: percentage and fixed-amount codes*, on a 20-line shopping cart.

|  | Minimalist | Speedrunner | Paranoid |
|---|---|---|---|
| **Who checks that a code makes sense?** | Nobody<br>⚡ *a coupon worth minus five dollars* | The cart checks its type and sign<br>⚡ *4.99 cents off* | The whole list is checked up front |
| **What does a second code do?** | Replaces the first | Replaces the first | Refused until the first is removed |
| **When does the total stop at zero?** | Always, even with no code<br>⚡ *a returned mug* | Only with a code | Only the discount is capped |
| **Size, with tests** | +45 lines | +46 lines | +175 lines |

⚡ marks where the Saboteur got in, and through which decision. All three versions passed their tests.

So: four times the code, or a coupon that raises the price if somebody mistypes it. That's a real choice, and now you get to make it. A single prompt would have picked for you without a word.

Overheard along the way:

> **The Speedrunner:** "The Paranoid hasn't started. I assume they're checking the starting line for tripwires."
>
> **The Paranoid:** "I typed a hundred thousand x's into the discount box. Somewhere there is a customer who would call that a Thursday."
>
> **The Saboteur:** "I used a coupon in B's shop. My 900 cent mug now costs 1400. I have never felt so valued as a customer."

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

Each version ends up on its own branch. Nothing is merged unless you ask.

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

## The Saboteur

*Believes: everything breaks if you ask it the right way.*

When the rivals are done, the Saboteur gets their finished versions with the names removed and tries to break them. It has to play fair:

- **Every break needs proof:** a small script that shows it happening.
- **The race runs the scripts, not the Saboteur.** Each one runs twice per version, and only a result that repeats counts. Scripts that crash, hang or keep changing their answer are thrown out.
- **Every attack is tried on every version.** Nobody gets special treatment.
- **Breaks are linked to decisions** on the map, so you see which choice let the Saboteur in.

It has no shell. Its scripts run in a **locked box**: they can write only inside the copy they attack, reach only localhost, and don't get your environment variables. macOS has one built in. On Linux, install `bubblewrap` with your package manager. (Recent Ubuntu versions also block it by default, see [Claude Code's sandbox guide](https://code.claude.com/docs/en/sandboxing).) Without a locked box, Claude Code asks you before the scripts run, and the report says so.

## What it costs

A race uses your normal Claude Code plan or API key. Each rival does the whole task, and the Saboteur has to read and attack every version. **Expect a race with three rivals to cost about six times** what doing the task once would.

In the race above, each rival used 14,000 to 18,000 new tokens and the Saboteur used 40,000, plus tokens re-read from cache. That was a tiny project, so expect more on yours. After your first race, Best of Tree shows the average measured in your own project before you start.

It isn't worth it for a typo, and it will tell you so.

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
- [ ] **The Jury**, which judges without knowing who wrote what. You make the final call
- [ ] A hybrid that combines the best parts, tested like any other version
- [ ] Live page with branching timelines, and bets on the outcome
- [ ] Replays you can share, with your code left out
- [ ] Rivals who remember, and rival packs you can add

## Similar projects

Good tools with a different question. [Agent Gladiators](https://github.com/Cedillin/agent-gladiators) and [Agent Arena](https://github.com/JDKrasnick/agentarena) pit AI models against each other, and [AgentHub](https://github.com/alirezarezvani/claude-skills/tree/main/engineering/agenthub) runs several agents and merges the best result. They help you find the best *agent* or *result*. Best of Tree is about the *decisions*.

## Development

```bash
npm test
```

To try your changes, start Claude Code with the plugin loaded from your folder:

```bash
claude --plugin-dir /path/to/best-of-tree
```

## License

[MIT](LICENSE). Parts are adapted from [ECC](https://github.com/affaan-m/ECC), see [third-party notices](THIRD_PARTY_NOTICES.md).
