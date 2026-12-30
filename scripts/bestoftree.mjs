#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { projectRoot } from './lib/project.mjs';
import { loadRivals } from './lib/rivals.mjs';
import { startRace, finishRace, decisionsOf, loadRace, saveMap, parseMap, chooseVersion, applyVersion, cleanRace, listRaces, measuredCost } from './lib/race.mjs';
import { logNotes, parseNotes } from './lib/notes.mjs';
import { findRoot } from './lib/guard.mjs';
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
    help: { type: 'boolean', short: 'h' },
  },
});
const [command, race, rival, attack] = positionals;
const timeoutMs = values.timeout ? Number(values.timeout) * 1000 : undefined;

const commands = {
  cast() {
    const rivals = loadRivals().map(({ character, color, ...rest }) => rest);
    show({ costPerRival: measuredCost(projectRoot(process.cwd())), rivals });
  },
  async start() {
    const started = await startRace({
      cwd: process.cwd(),
      task: values.task ?? stdin(),
      rivals: (values.rivals || '').split(',').map((s) => s.trim()).filter(Boolean),
      test: values.test,
      ignoreUncommitted: values['ignore-uncommitted'],
      timeoutMs,
    });
    show({
      race: started.id,
      testCommand: started.testCommand,
      testsBeforeRace: started.baseline.status,
      rivals: started.rivals.map(({ id, name, brief }) => ({ id, name, brief })),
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
    const results = await finishRace(projectRoot(process.cwd()), race, { timeoutMs });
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
