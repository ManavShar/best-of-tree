// Keeps each rival inside its own copy, the Saboteur to writing attack scripts,
// and jurors to reading. This prevents accidents and peeking. It is not a sandbox: a rival can
// still run code, and code can do anything you can.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './project.mjs';
import { CLI } from './brief.mjs';
import { RACE_ID, SABOTEUR, JURORS } from './race.mjs';
import { ATTACK_NAME, readVersions } from './sabotage.mjs';
import { LAB } from './versions.mjs';
import { seatOf } from './jury.mjs';

export const RIVAL_AGENT = 'best-of-tree:rival';
export const SABOTEUR_AGENT = 'best-of-tree:saboteur';
export const JUROR_AGENT = 'best-of-tree:juror';
export const AGENTS = [RIVAL_AGENT, SABOTEUR_AGENT, JUROR_AGENT];
const agentFor = (who) => (who === SABOTEUR ? SABOTEUR_AGENT : JURORS.includes(who) ? JUROR_AGENT : RIVAL_AGENT);

const allow = (reason) => ({ decision: 'allow', reason });
const deny = (reason) => ({ decision: 'deny', reason });

export function findRoot(cwd) {
  let dir = path.resolve(cwd || '.');
  const parts = dir.split(path.sep);
  const inside = parts.indexOf(HOME);
  if (inside > 0) dir = parts.slice(0, inside).join(path.sep) || path.sep;
  for (;;) {
    if (fs.existsSync(path.join(dir, HOME, 'races'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// Follows symlinks for the part of the path that exists, so a link inside the
// folder can't be used to write outside it.
function realish(target) {
  let head = path.resolve(target);
  const rest = [];
  while (!fs.existsSync(head)) {
    const up = path.dirname(head);
    if (up === head) break;
    rest.unshift(path.basename(head));
    head = up;
  }
  return path.join(fs.realpathSync(head), ...rest);
}
const within = (target, folder) => target === folder || target.startsWith(folder + path.sep);

const PLACE = /\.best-of-tree[\\/]races[\\/]([a-z0-9-]+)[\\/](?:trees|briefs)[\\/]([a-z][a-z0-9-]*)/g;
const LOG = / log ([a-z0-9-]+) ([a-z][a-z0-9-]*)\b/g;
function placesIn(text) {
  const found = [...text.matchAll(PLACE)];
  if (text.includes(CLI)) found.push(...text.matchAll(LOG));
  return found.map(([, race, rival]) => ({ race, rival })).filter((p) => RACE_ID.test(p.race));
}

// The first folder an agent touches (its brief) becomes its folder for good.
function bind(root, agentId, text, agentType) {
  const file = path.join(root, HOME, 'agents', `${String(agentId).replace(/[^\w-]/g, '_')}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const first = placesIn(text).find((p) => agentFor(p.rival) === agentType);
  if (!first || !fs.existsSync(path.join(root, HOME, 'races', first.race, 'briefs', `${first.rival}.md`))) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(first));
  return first;
}
// False when no rival was ever seen by the guard, which means hooks are off.
export function wasGuarded(root, race, rival) {
  const dir = path.join(root, HOME, 'agents');
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some((name) => {
    const me = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    return me.race === race && me.rival === rival;
  });
}
export function boundTo(root, agentId) {
  return bind(root, agentId, '');
}

// Exactly one log call and nothing else: a quoted heredoc is plain text, and
// nothing may follow its closing line.
export function isLogCall(command, { race, rival }, tree) {
  let call = command.trim();
  // Rivals start every command with this out of habit, and here it's harmless.
  if (call.startsWith(`cd "${tree}" &&`)) call = call.slice(`cd "${tree}" &&`.length).trimStart();
  const lines = call.split('\n');
  return lines[0].trim() === `node "${CLI}" log ${race} ${rival} <<'NOTES'` && endsWithHeredoc(lines, 'NOTES');
}
const endsWithHeredoc = (lines, word) => lines.length > 2 && lines.indexOf(word) === lines.length - 1;

// The race's own steps, for the main conversation. They'd otherwise ask one by
// one after the rivals return. Left out on purpose, so they still ask: a custom
// test command, ignoring uncommitted work, cleaning up, adding or removing
// rivals, changing or exporting memories, and above all applying a version to the user's own files.
const RACE = String.raw`\d{8}-\d{6}-[a-z0-9-]+`;
const LIMIT = String.raw`(?: --timeout \d{1,5})?`;
const PLAIN = new RegExp(`^(?:cast|list|rivals|look [a-z][a-z0-9-]*|(?:finish|decisions|report|sabotage|verify|jury|verdict|bets) ${RACE}${LIMIT}|record|memories|parts ${RACE}(?: [a-z0-9-]+)?|recheck ${RACE}${LIMIT}|bet ${RACE} [a-z0-9-]+(?: --why [a-z]+)?|(?:(?:watch|replay) ${RACE}|demo)(?: --no-open)?|choose ${RACE} [a-z0-9-]+)$`);
export function isRaceCommand(command) {
  const lines = String(command).trim().split('\n');
  const prefix = `node "${CLI}" `;
  if (!lines[0].startsWith(prefix)) return false;
  const step = lines[0].slice(prefix.length).trim();
  if (lines.length === 1) return PLAIN.test(step);
  if (new RegExp(`^map ${RACE} <<'ROWS'$`).test(step)) return endsWithHeredoc(lines, 'ROWS');
  if (new RegExp(`^hybrid ${RACE} [a-z0-9-]+(?: --quick)? <<'PARTS'$`).test(step)) return endsWithHeredoc(lines, 'PARTS');
  if (step === "feedback <<'WORDS'") return endsWithHeredoc(lines, 'WORDS');
  if (step === "look - <<'RIVAL'") return endsWithHeredoc(lines, 'RIVAL');
  if (new RegExp(`^replay ${RACE} --hide <<'WORDS'$`).test(step)) return endsWithHeredoc(lines, 'WORDS');
  if (new RegExp(`^start --rivals [a-z0-9,-]+(?: --no-memory)?${LIMIT} <<'TASK'$`).test(step)) return endsWithHeredoc(lines, 'TASK');
  return false;
}

// Follows the "cd" steps in a command and says whether any of them leaves.
function leaves(command, tree) {
  let here = tree;
  for (const [, quoted, single, bare] of command.matchAll(/(?:^|[\s;&|(])cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g)) {
    const to = quoted ?? single ?? bare;
    if (/^[~$-]/.test(to)) return true;
    here = path.resolve(here, to);
    if (!within(here, tree)) return true;
  }
  return false;
}

const FORBIDDEN = [
  [/\bgit\b[^|;&\n]*\s(push|pull|fetch|remote|clone|worktree|checkout|switch|branch|reset|commit|merge|rebase|stash|config|update-ref)\b/, 'The race handles branches and commits. Leave git history alone.'],
  [/\bgit\b[^|;&\n]*\s(-C|--git-dir|--work-tree)\b/, 'Run git from your own folder only.'],
  [/(^|[\s;&|(])(curl|wget|nc|ncat|ssh|scp|sftp|rsync|gh|ftp|telnet)\s/, 'Rivals work offline.'],
  [/(^|[\s;&|(])(sudo|su|doas)\s/, 'No elevated commands in a race.'],
  [/\b(npm|pnpm|yarn|bun|cargo|twine|poetry)\s+publish\b/, 'Nothing gets published from a race.'],
  [/\brm\s+(-\S+\s+)*["']?(\/|~|\$HOME)["']?(\s|$)/, 'That would delete far more than your folder.'],
];

export function judge(input) {
  if (!AGENTS.includes(input?.agent_type)) {
    const step = input?.tool_input?.command ?? '';
    if (input?.agent_id || input?.tool_name !== 'Bash' || !isRaceCommand(step)) return null;
    // Running attack scripts without a locked box is the user's call.
    const [, kind, race] = new RegExp(` (verify|recheck) (${RACE})`).exec(step) || [];
    const root = findRoot(input.cwd);
    if (kind === 'verify' && !hasBox(root, race)) return null;
    // The old attacks come from the race the hybrid belongs to.
    if (kind === 'recheck' && !hasBox(root, race.replace(/-duel$/, ''))) return null;
    return allow('A step of the race the user started');
  }
  const root = findRoot(input.cwd);
  if (!root) return deny('There is no race here. This agent only works inside a race started by /bestoftree.');
  const call = input.tool_input || {};
  const target = call.file_path || call.notebook_path || call.path || '';
  const command = String(call.command || '');
  const me = bind(root, input.agent_id, `${target}\n${command}`, input.agent_type);
  if (!me) return deny('Read the brief file named in your prompt first.');

  const checker = { [SABOTEUR_AGENT]: checkSaboteur, [JUROR_AGENT]: checkJuror }[input.agent_type] || check;
  const verdict = checker(root, me, input, target, command);
  return { ...verdict, root, me };
}

// "../paranoid/src" reaches a neighbour without a cd or a full path. Tests are
// full of "../src/cart.js", so only names that belong to the race count.
function peeks(command, race, rival) {
  const trees = path.join(race, 'trees');
  const neighbours = fs.existsSync(trees) ? fs.readdirSync(trees).filter((name) => name !== rival) : [];
  const off = new Set([...neighbours, 'trees', 'lent', 'briefs', 'arena', 'jury', 'race.json', 'events.jsonl', 'sabotage.json', 'verdict.json']);
  return [...command.matchAll(/(?:\.\.[\\/]+)+([\w.-]+)/g)].some(([, name]) => off.has(name)) || /(?:\.\.[\\/]+)+[*?[{]/.test(command);
}

function hasBox(root, race) {
  return Boolean(root && readVersions(path.join(root, HOME, 'races', race))?.box);
}

function checkSaboteur(root, me, input, target, command) {
  const race = path.join(root, HOME, 'races', me.race);
  const arena = path.join(race, 'arena');
  const inArena = (full) => path.relative(realish(arena), full).split(path.sep);
  const resolved = target ? realish(path.resolve(input.cwd || root, target)) : '';
  const inside = resolved && within(resolved, realish(arena));

  if (['Edit', 'Write', 'NotebookEdit'].includes(input.tool_name)) {
    const [letter, lab, file, ...deeper] = inside ? inArena(resolved) : [];
    const fine = /^[A-Z]$/.test(letter || '') && lab === LAB && file && !deeper.length;
    return fine ? allow('An attack script') : deny(`You only write attack scripts, and only here: ${path.join(arena, '<version>', LAB)}`);
  }
  if (['Read', 'Grep', 'Glob'].includes(input.tool_name)) {
    if (!target) return deny(`Give a path inside ${arena}`);
    if (inside || resolved === realish(path.join(race, 'briefs', `${SABOTEUR}.md`))) return {};
    return deny(`Look only at the versions in ${arena}`);
  }
  if (input.tool_name === 'Bash') {
    if (isLogCall(command, me, arena)) return allow('Race log entry');
    const [, letter, name] = command.trim().startsWith(`node "${CLI}" try ${me.race} `) ? /^.* try \S+ ([A-Z]) (\S+)$/.exec(command.trim()) || [] : [];
    if (letter && ATTACK_NAME.test(name)) return hasBox(root, me.race) ? allow('Runs in the locked box') : {};
    return deny('You have no shell. Write a script, then run it with the try command from your brief, exactly as shown and on its own.');
  }
  return {};
}

function checkJuror(root, me, input, target, command) {
  const race = path.join(root, HOME, 'races', me.race);
  const seat = seatOf(race, me.rival);
  if (['Read', 'Grep', 'Glob'].includes(input.tool_name)) {
    const resolved = target ? realish(path.resolve(input.cwd || root, target)) : '';
    const fine = resolved && (within(resolved, realish(seat)) || resolved === realish(path.join(race, 'briefs', `${me.rival}.md`)));
    return fine ? {} : deny(`Look only at the versions in ${seat}`);
  }
  if (input.tool_name === 'Bash') return isLogCall(command, me, seat) ? allow('Race log entry') : deny('You have no shell. Read the evidence, and use the log command from your brief exactly as shown and on its own.');
  return deny('Jurors read. They never change anything.');
}

function check(root, me, input, target, command) {
  const race = path.join(root, HOME, 'races', me.race);
  const tree = path.join(race, 'trees', me.rival);
  const realTree = realish(tree);
  const resolved = target ? realish(path.resolve(input.cwd || root, target)) : '';
  const mine = resolved && within(resolved, realTree);

  if (['Edit', 'Write', 'NotebookEdit'].includes(input.tool_name)) {
    if (!mine) return deny(`Only change files inside your own folder: ${tree}`);
    const inner = path.relative(realTree, resolved);
    if (/^\.git([\\/]|$)/.test(inner)) return deny('Leave the .git file alone.');
    // Settings folders can change how tools behave, so the usual prompt applies.
    return inner.startsWith('.') ? {} : allow('Edit inside this rival’s own copy');
  }

  if (['Read', 'Grep', 'Glob'].includes(input.tool_name)) {
    if (!target) return deny(`Give a path inside your own folder: ${tree}`);
    if (mine || resolved === realish(path.join(race, 'briefs', `${me.rival}.md`))) return {};
    // Only a hybrid has anything here: the versions its parts come from.
    if (fs.existsSync(path.join(race, 'lent')) && within(resolved, realish(path.join(race, 'lent')))) return {};
    const realRoot = realish(root);
    if (!within(resolved, realRoot)) return {};
    const shared = path.relative(realRoot, resolved).split(path.sep);
    if (shared[0] !== HOME && shared.includes('node_modules')) return {};
    return deny(`Look only at your own copy of the project: ${tree}`);
  }

  if (input.tool_name === 'Bash') {
    if (isLogCall(command, me, tree)) return allow('Race log entry');
    if (command.includes(CLI)) return deny('Use the log command exactly as your brief shows it, on its own, ending with NOTES.');
    if (!command.trim().startsWith(`cd "${tree}" &&`) && !command.trim().startsWith(`cd ${tree} &&`)) return deny(`Start the command with: cd "${tree}" &&`);
    const elsewhere = command.split(tree).join('');
    if (elsewhere.includes(HOME)) return deny('Other rivals’ folders and the race records are off limits.');
    if (elsewhere.includes(root) || leaves(command, tree) || peeks(command, race, me.rival)) return deny(`Stay in your own folder: ${tree}`);
    for (const [pattern, reason] of FORBIDDEN) if (pattern.test(command)) return deny(reason);
  }
  return {};
}
