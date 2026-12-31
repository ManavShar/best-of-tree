# Contributing

Thank you for looking under the bark.

- **Something broke?** `/bestoftree feedback` in Claude Code drafts an issue with the version numbers. Or [open one yourself](https://github.com/ManavShar/best-of-tree/issues/new/choose).
- **Made a rival?** Publish it as a pack and tell us. [What makes a good one](docs/making-a-rival.md).
- **Want to change the code?** For anything bigger than a fix, open an issue first, so nobody builds something for nothing.

## Trying your changes

You need Node.js 20 or later. There is nothing to install.

```bash
npm test
```

```bash
claude --plugin-dir /path/to/best-of-tree
```

On Linux, install `bubblewrap` to run the tests of the locked box.

**Windows help is very welcome.** More than half of the tests fail there today, mostly because of how paths are compared. Set `BEST_OF_TREE_ON_WINDOWS=1` to get past the friendly refusal.

## How it's put together

| Folder | What's in it |
|---|---|
| `skills/bestoftree/SKILL.md` | What Claude does from the first question to your choice |
| `agents/` | Instructions for rivals, the Saboteur and jurors |
| `rivals/`, `packs/` | The characters |
| `scripts/bestoftree.mjs`, `scripts/lib/` | Everything that must be exact: copies, tests, attacks, verdicts |
| `scripts/hook.sh`, `scripts/hook.mjs` | The guard |
| `ui/` | The page |
| `site/` | The public page |

## A few rules

- **No dependencies.** People run this next to their own code.
- **Evidence before opinion.** If a program can check it, an agent doesn't get to claim it.
- **The user decides.** Nothing touches their files, and nothing leaves their computer, without a yes.
- **Rivals never learn who won.** They learn from being broken. Otherwise they'd all become the same developer.
- Every fix comes with a test that failed before.
