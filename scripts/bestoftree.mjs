#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { projectRoot } from './lib/project.mjs';
import { draftFeedback } from './lib/feedback.mjs';
import { openPage } from './lib/page.mjs';
import { partsOf, startHybrid, recheck, mustBeChecked } from './lib/hybrid.mjs';
import { listEveryone, look, add, approve, remove } from './lib/packs.mjs';
import { startRace, finishRace, decisionsOf, loadRace, saveMap, parseMap, chooseVersion, applyVersion, cleanRace, listRaces, measuredCost } from './lib/race.mjs';
import { logNotes, parseNotes } from './lib/notes.mjs';
import { findRoot } from './lib/guard.mjs';
import path from 'node:path';
import { listMemories, forget, exportMemories, importMemories } from './lib/memory.mjs';
import { cleanedFor } from './lib/share.mjs';
import { HOME } from './lib/project.mjs';
import { watchRace, watchDemo, savePage, previewReplay } from './lib/watch.mjs';
import { openBets, placeBet, closeBets, recordOf, settled } from './lib/bets.mjs';
import { startJury, reachVerdict } from './lib/jury.mjs';
import { startSabotage, tryAttack, verifySabotage } from './lib/sabotage.mjs';
import { report } from './lib/report.mjs';

const HELP = `Best of Tree

  cast                                   Show the rivals and what a race has cost here
  start --rivals a,b,c [options] <<TASK  Set up a race (task on standard input, or --task)
      --test "<command>"                 Use this test command ("" for none)
      --ignore-uncommitted               Race from the last commit anyway
      --despite-failing-tests            Race even if the tests fail before anyone starts
      --no-tests                         Race without running any tests
      --no-memory                        Start without anything learned here before
      --timeout <seconds>                Limit for one test run (default 600)
  watch <race> [--no-open]               Open the race's page, live or afterwards
  replay <race> [--no-open]              Make a version to share, and preview it. To black
         [--hide <<WORDS]                out words, give them one per line
  demo [--no-open]                       Open the page with a recorded race
  log <race> <rival> <<NOTES             Record notes, one JSON object per line
  finish <race> [--timeout <seconds>]    Collect the work and run the tests
  sabotage <race>                        Hand the finished versions to the Saboteur, names hidden
  try <race> <version> <attack>          Run one attack script once
  verify <race>                          Run every attack twice and keep what was proven
  bets <race>                            Open the betting and show the facts to bet on
  bet <race> <rival|none> [--why <why>]  Bet on who the jury will recommend
                                         (why: sturdy, simple, fits or gut)
  record                                 Show how your bets have gone in this project
  jury <race>                            Hand the versions to two jurors, names hidden
  verdict <race>                         Turn what the jurors wrote into a recommendation
  choose <race> <rival|none>             Record which version you chose
  apply <race> <rival>                   Put that version into your files, uncommitted
  decisions <race>                       Show every logged decision
  map <race> <<ROWS                      Save the comparison, one row per line:
                                         split | question | rival#1 choice !attack | rival#2 choice
  report <race>                          Show the result
  list                                   Show past races
  parts <race> [version]                 Show what other versions did better than one
  hybrid <race> <version> [--quick]      Grow a hybrid, with one part per line on stdin
  recheck <race>                         Run the tests and old attacks on a hybrid
  feedback [--open]                      Draft a GitHub issue from stdin. You send it yourself
  rivals                                 Show everyone who can race here
  look <file|folder|link|rival|->        Show rivals before adding them (- reads one from stdin)
  add <file|folder|link|-> <print>       Add what you looked at
      --only <1,3>  --as <name>  --project
  approve <rival> <print>                Let a rival that came with this project race
  remove <rival>                         Remove a rival you added
  memories                               Show what the rivals remember in this project
  forget <memory|everything>             Remove a memory for good
  export                                 Write the memories to a file for a teammate
  import <file> [--only 1,3] [--yes]     Show what a file holds, or add it with --yes
  clean <race> [--delete-branches]       Remove the copies (branches stay unless you say so)
`;

const stdin = () => (process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8'));
const show = (data) => console.log(typeof data === 'string' ? data : JSON.stringify(data, null, 2));

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    task: { type: 'string' },
    rivals: { type: 'string' },
    test: { type: 'string' },
    timeout: { type: 'string' },
    'ignore-uncommitted': { type: 'boolean' },
    'delete-branches': { type: 'boolean' },
    'no-open': { type: 'boolean' },
    why: { type: 'string' },
    hide: { type: 'boolean' },
    yes: { type: 'boolean' },
    only: { type: 'string' },
    as: { type: 'string' },
    project: { type: 'boolean' },
    'no-memory': { type: 'boolean' },
    'no-tests': { type: 'boolean' },
    'despite-failing-tests': { type: 'boolean' },
    quick: { type: 'boolean' },
    open: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});
const [command, race, rival, attack] = positionals;
const timeoutMs = values.timeout ? Number(values.timeout) * 1000 : undefined;

const commands = {
  cast() {
    const root = projectRoot(process.cwd());
    show({ costPerRival: measuredCost(root), ...listEveryone(root) });
  },
  async start() {
    const started = await startRace({
      cwd: process.cwd(),
      task: values.task ?? stdin(),
      rivals: (values.rivals || '').split(',').map((s) => s.trim()).filter(Boolean),
      test: values['no-tests'] ? '' : values.test,
      ignoreUncommitted: values['ignore-uncommitted'],
      memory: !values['no-memory'],
      failingTests: values['despite-failing-tests'] || false,
      timeoutMs,
    });
    show({
      race: started.id,
      testCommand: started.testCommand,
      testsBeforeRace: started.baseline.status,
      rivals: started.rivals.map(({ id, name, brief, memories }) => ({ id, name, brief, remembers: memories.map((m) => m.kind) })),
    });
  },
  log() {
    // Rivals log from inside their own copy, so look upwards for the race.
    const root = findRoot(process.cwd());
    if (!root) throw new Error('There is no race here.');
    show(['Logged.', ...logNotes(root, race, rival, parseNotes(stdin()))].join(' '));
  },
  sabotage: async () => show(await startSabotage(projectRoot(process.cwd()), race)),
  async try() {
    const root = findRoot(process.cwd());
    if (!root) throw new Error('There is no race here.');
    const { outcome, output } = await tryAttack(root, race, rival, attack);
    show(`${{ broke: 'BROKEN', held: 'HELD', unproven: 'NOT PROVEN (the script crashed, ran out of time or never gave a verdict)' }[outcome]}\n\n${output.trim()}`);
  },
  jury: () => show(startJury(projectRoot(process.cwd()), race)),
  bets: () => show(openBets(projectRoot(process.cwd()), race)),
  bet: () => show(placeBet(projectRoot(process.cwd()), race, rival, values.why)),
  record: () => show(recordOf(projectRoot(process.cwd()))),
  verdict() {
    const root = projectRoot(process.cwd());
    closeBets(root, race);
    const verdict = reachVerdict(root, race);
    show({ ...verdict, yourBet: settled(root, race) });
  },
  choose: () => show(chooseVersion(projectRoot(process.cwd()), race, rival)),
  apply: () => show(applyVersion(projectRoot(process.cwd()), race, rival)),
  async verify() {
    const root = projectRoot(process.cwd());
    closeBets(root, race);
    show(await verifySabotage(root, race));
  },
  async finish() {
    const root = projectRoot(process.cwd());
    mustBeChecked(root, race);
    const results = await finishRace(root, race, { timeoutMs });
    show({ ...results, rivals: results.rivals.map(({ tests, ...r }) => ({ ...r, tests: { ...tests, tail: tests.status === 'passed' ? undefined : tests.tail?.slice(-1500) } })) });
  },
  decisions: () => show(decisionsOf(loadRace(projectRoot(process.cwd()), race).folder)),
  map: () => show(saveMap(projectRoot(process.cwd()), race, parseMap(stdin()))),
  report() {
    const root = projectRoot(process.cwd());
    show(report(root, race));
    show(`\nThe race page, saved as one file that opens in any browser: ${savePage(root, race)}`);
  },
  watch: async () => show(await watchRace(projectRoot(process.cwd()), race, { open: !values['no-open'] })),
  replay: async () => show(await previewReplay(projectRoot(process.cwd()), race, { hide: values.hide ? stdin().split('\n') : [], open: !values['no-open'] })),
  demo: async () => show(await watchDemo({ open: !values['no-open'] })),
  parts: () => show(partsOf(projectRoot(process.cwd()), race, rival)),
  hybrid: () => show(startHybrid(projectRoot(process.cwd()), race, rival, { parts: stdin(), quick: values.quick })),
  recheck: async () => show(await recheck(projectRoot(process.cwd()), race, { timeoutMs })),
  async feedback() {
    const draft = draftFeedback(process.cwd(), stdin());
    show({ ...draft, opened: values.open ? await openPage(draft.link) : false });
  },
  rivals: () => show(listEveryone(projectRoot(process.cwd()))),
  look: () => show(look(projectRoot(process.cwd()), race || '', { stdin, as: values.as })),
  add: () => show(add(projectRoot(process.cwd()), race || '', { stdin, as: values.as, print: rival, only: values.only, project: values.project })),
  approve: () => show(approve(projectRoot(process.cwd()), race || '', rival)),
  remove: () => show(remove(projectRoot(process.cwd()), race || '')),
  memories: () => show(listMemories(projectRoot(process.cwd()))),
  forget: () => show(forget(projectRoot(process.cwd()), race || '')),
  export() {
    const root = projectRoot(process.cwd());
    const file = path.join(root, HOME, 'memories-to-share.json');
    fs.rmSync(file, { force: true });
    const data = cleanedFor(root, listRaces(root), (clean) => exportMemories(root, clean));
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    show({ file, memories: data.memories });
  },
  import: () => show(importMemories(projectRoot(process.cwd()), path.resolve(race || ''), { sure: values.yes, only: values.only })),
  list: () => show(listRaces(projectRoot(process.cwd()))),
  clean: () => show(cleanRace(projectRoot(process.cwd()), race, { deleteBranches: values['delete-branches'] })),
};

if (values.help || !command) {
  show(HELP);
} else if (!Object.hasOwn(commands, command)) {
  console.error(`Unknown command "${command}".\n\n${HELP}`);
  process.exitCode = 2;
} else {
  try {
    await commands[command]();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
