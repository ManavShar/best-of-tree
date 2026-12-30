# Making a rival

The easy way is to say `/bestoftree new rival` and talk it through. This page is for writing one by hand, or for publishing a pack.

## What makes a good one

> **A rival has to change the code, not just the jokes.**

Try this test before you write anything: *imagine your rival and the Minimalist both build a login form. What's different in the code?* If the answer is "nothing, but the comments are in pirate", keep looking.

- **A belief that sensible people argue about.** "Code should be good" starts no arguments. "If you can't see why it failed, it isn't finished" does.
- **Decisions you could spot in a diff.** "Be careful" is a mood. "Put a limit on everything that can grow" is a decision.
- **A limit of their own.** Every belief is silly at the extreme. What your rival refuses to do is what keeps it a good developer.
- **A voice that sounds like a person.** One line of tone and two or three sample lines are enough. Specific beats clever.

Rivals have to be able to win. If yours is there to lose, it isn't a rival, it's a prop.

## The file

One short Markdown file with exactly these parts:

```markdown
---
name: The Librarian
belief: Everything has its place.
shines: Large projects where nobody can find anything.
clashes: speedrunner, gambler
color: "#8899EE"
sign: book
---
## How you decide
- Put things where the next person will look for them first.
- Name a thing after what it is, not after what it's used for today.

## What you refuse to do
- You don't sort what nobody will ever look for.

## How you talk
Softly, and with great disappointment.
- "I found three functions called helper. I've separated them. They were not good for each other."
```

| Detail | What it's for |
|---|---|
| `name` | Up to 24 characters, in Latin letters. The short name in commands comes from it |
| `belief` | One sentence of up to 90 characters. Everybody sees it |
| `shines` | What kind of task suits them, so Claude knows when to suggest them |
| `clashes` | Optional. Short names of rivals they'd argue with |
| `color` | Optional. If somebody in the race already looks like that, yours moves to the nearest free colour |
| `sign` | Optional. One of the drawings below |

![The 24 drawings: coin, compass, key, lens, anchor, leaf, flame, drop, cloud, moon, sun, mountain, book, feather, hammer, gear, bell, lantern, teapot, umbrella, boat, crown, hourglass and shield](drawings.webp)

"How you decide" needs at least two points, the other two at least one. The whole character can be up to 3,000 characters long.

**Never accepted:** links, code, commands, hidden characters, other headings or details, and names that are already taken. A rival decides how to design and how to talk. It can't bring tools, ask for permissions, or change the rules of the race.

## Where it goes

- **For you, in every project:** `~/.best-of-tree/rivals/`
- **For everybody on a project:** `.claude/rivals/` in the project. Everyone is shown its text once before it can race for them, and again when it changes

`/bestoftree rivals` shows who's there, and what's wrong with a file that can't be used.

## Publishing a pack

A pack is a public GitHub repository with up to 12 of these files, in the main folder or in one called `rivals`. That's all. People add it with:

```
/bestoftree add rivals from https://github.com/you/your-pack
```

They see every text before it's added, so write characters you'd be happy to explain. The [specialists](../packs/specialists) are an example.
