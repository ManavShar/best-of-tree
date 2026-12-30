// Keeps a rival inside its own copy. This prevents accidents and peeking. It is
// not a sandbox: a rival can still run code, and code can do anything you can.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './project.mjs';
import { CLI } from './brief.mjs';
import { RACE_ID } from './race.mjs';

export const RIVAL_AGENT = 'best-of-tree:rival';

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
function bind(root, agentId, text) {
  const file = path.join(root, HOME, 'agents', `${String(agentId).replace(/[^\w-]/g, '_')}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const first = placesIn(text)[0];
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
  const lines = command.trim().split('\n');
  // Rivals start every command with this out of habit, and here it's harmless.
  if (lines[0].startsWith(`cd "${tree}" && `)) lines[0] = lines[0].slice(`cd "${tree}" && `.length);
  return lines[0].trim() === `node "${CLI}" log ${race} ${rival} <<'NOTES'` && endsWithHeredoc(lines, 'NOTES');
}
const endsWithHeredoc = (lines, word) => lines.length > 2 && lines.indexOf(word) === lines.length - 1;

// The race's own steps, for the main conversation. They'd otherwise ask one by
// one after the rivals return. Left out on purpose, so they still ask: a custom
// test command, ignoring uncommitted work, and cleaning up.
const RACE = String.raw`\d{8}-\d{6}-[a-z0-9-]+`;
const LIMIT = String.raw`(?: --timeout \d{1,5})?`;
const PLAIN = new RegExp(`^(?:cast|list|(?:finish|decisions|report) ${RACE}${LIMIT})$`);
export function isRaceCommand(command) {
  const lines = String(command).trim().split('\n');
  const prefix = `node "${CLI}" `;
  if (!lines[0].startsWith(prefix)) return false;
  const step = lines[0].slice(prefix.length).trim();
  if (lines.length === 1) return PLAIN.test(step);
  if (new RegExp(`^map ${RACE} <<'ROWS'$`).test(step)) return endsWithHeredoc(lines, 'ROWS');
  if (new RegExp(`^start --rivals [a-z,-]+${LIMIT} <<'TASK'$`).test(step)) return endsWithHeredoc(lines, 'TASK');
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
  if (input?.agent_type !== RIVAL_AGENT) {
    const own = !input?.agent_id && input?.tool_name === 'Bash' && isRaceCommand(input.tool_input?.command ?? '');
    return own ? allow('A step of the race the user started') : null;
  }
  const root = findRoot(input.cwd);
  if (!root) return deny('There is no race here. This agent only works inside a race started by /bestoftree.');
  const call = input.tool_input || {};
  const target = call.file_path || call.notebook_path || call.path || '';
  const command = String(call.command || '');
  const me = bind(root, input.agent_id, `${target}\n${command}`);
  if (!me) return deny('Read the brief file named in your prompt first.');

  const verdict = check(root, me, input, target, command);
  return { ...verdict, root, me };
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
    if (elsewhere.includes(root) || leaves(command, tree)) return deny(`Stay in your own folder: ${tree}`);
    for (const [pattern, reason] of FORBIDDEN) if (pattern.test(command)) return deny(reason);
  }
  return {};
}
