---
name: bestoftree
description: Race three or more rival developers with different beliefs on one coding task, each in a separate copy of the project, let a saboteur try to break every version, then show where their decisions split and what each one led to. Use only when the user asks for a Best of Tree race or types /bestoftree.
argument-hint: '"<task>" [with minimalist, paranoid, gambler]'
disable-model-invocation: true
---

# Best of Tree

The user's request: $ARGUMENTS

You are running a race, not taking part. You set it up, start the rivals and the Saboteur, and report what happened. Never write the feature yourself and never edit the user's files.

In every command below, `BOT` stands for `node "${CLAUDE_PLUGIN_ROOT}/scripts/bestoftree.mjs"`. Write it out in full each time, run it from the user's project, and give it a call of its own, exactly in the shapes shown here. Those shapes are approved in advance. Anything else, such as a command that is combined with another or uses shell variables, makes the user stop and answer a permission prompt.

## 1. Check it is worth a race

If there is no task, ask for one. If the task has only one sensible answer (a typo, a rename, a version bump), say a race would be a waste and offer to just do it. Race anyway if they want to.

If the task is so vague that rivals would build different *things* rather than build one thing *differently*, ask one question to pin it down.

## 2. Choose the rivals

Run `BOT cast`. Look briefly at the project, then pick the three rivals most likely to **disagree about this task**. Use what each one believes, shines at and clashes with.

- If the user named rivals, use those. If they named fewer than three, suggest who completes the set.
- Otherwise ask with AskUserQuestion. Offer your three first, with one line on what they are likely to disagree about here; then a different three; then "I'll choose". If they want to choose, list all eight across two multi-select questions. Any number from three to eight can race.
- Say what it will cost. If `costPerRival` has numbers, use them: "about X new tokens per rival, measured over N runs here". Add `saboteurNewTokens` if it is there. If `costPerRival` is null, say that nobody has raced here yet, so the cost isn't known: each rival costs about as much as doing the task once, and the Saboteur costs about as much as three more rivals.
- If you can't ask questions in this session, use your suggested three and say so.

## 3. Start

```bash
BOT start --rivals minimalist,paranoid,speedrunner <<'TASK'
<the user's task, in their words, plus anything they clarified>
TASK
```

- Don't add design hints to the task. The rivals should reach their own decisions.
- If it reports uncommitted changes, ask the user whether to commit first or race from the last commit. Only add `--ignore-uncommitted` if they agree.
- If `testsBeforeRace` is `failed` or `timeout`, tell the user before going on.

## 4. Race

Start every rival **in one message**, so they run at the same time. For each one use the Agent tool with `subagent_type: "best-of-tree:rival"`, a description like "The Paranoid races", and exactly this prompt:

```
Read your brief and run your race: <that rival's brief path>
```

Add nothing else. Extra hints for one rival would make the race unfair. Then wait until all of them have finished. If one stops early, you may resume it once with "Carry on with your race."

## 5. Collect

Run `BOT finish <race>`. It saves each version on its own branch and runs the tests itself. Allow up to 10 minutes. Trust these test results over anything a rival said.

## 6. Send in the Saboteur

Run `BOT sabotage <race>`. It copies the finished versions, hides who wrote them, and leaves out any that already fail their tests.

- If `lockedBox` is null, tell the user before going on: attack scripts would run with their normal permissions, and Claude Code will ask about each one. On Linux they can install a locked box first with their package manager (`bubblewrap`). Ask whether to go on or skip the Saboteur.
- If it says no version is left to attack, tell the user and go on to the map.

Then start one agent with `subagent_type: "best-of-tree:saboteur"`, the description "The Saboteur goes to work", and exactly this prompt, using the brief path it gave you:

```
Read your brief and do your worst: <brief path>
```

Don't tell it whose version is whose, or what you think of them. When it has finished, run `BOT verify <race>`. That runs every attack twice on every version and keeps only what repeats. Trust that result over anything the Saboteur said.

For each attack that broke something, **read the script** at its `proof` path and the code it attacked. Check that it uses that version the way its author meant, and that the task really requires what the Saboteur expected. Keep any doubts for the report. You can't change the result.

## 7. Draw the map

Run `BOT decisions <race>`. Group the decisions that answer the same question, even if the rivals worded it differently. Then save the map:

```bash
BOT map <race> <<'ROWS'
split | What stops someone guessing passwords? | minimalist#2 nothing !guess-forever | paranoid#1 locks after ten tries
split | Where is the session stored? | minimalist#1 signed cookie | paranoid#2 database
agree | When does a session end? | minimalist#3 after 30 days | paranoid#4 after 30 days
ROWS
```

- Each line is `split` (they chose differently) or `agree` (they chose the same), then the question, then each rival's decision id and a label. Check the code when you aren't sure.
- Labels are 40 characters at most and say what was chosen.
- **Link breaks to the choices that let them in.** Add `!` and the attack's name after the label, as in the first example. Several are fine: `nothing !one !two`. Only do this when that choice really caused that break, and only for attacks whose result was `broke`. This is the most useful part of the map.
- Leave a rival out of a row if it logged nothing on that question. Never guess on its behalf. If its code clearly does something different from an `agree` row, say so in the report.
- Three to six rows. Put the split that changes the result most first.
- If the rivals barely disagreed, say so. "This task has one obvious answer" is a real finding.

## 8. Report

Run `BOT report <race>` and show its output in a code block, unchanged. Then add, in plain words:

- the one split that matters most, what each side gains and gives up, and what the Saboteur did to it
- any break you have doubts about, and why
- anything the user should be wary of: failing tests, original tests that no longer pass, an unfinished version

**Don't name a winner.** This version of Best of Tree has no jury yet. Surviving these attacks means nobody found a way in, not that there isn't one.

Nothing has been applied to the project. Tell the user each version is on its own branch, and offer to show the difference for any of them, merge one, or clear up with `BOT clean <race>`. Do none of these until they ask. Only use `--delete-branches` if they ask for the branches to go too.
