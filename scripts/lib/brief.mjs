import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS } from './memory.mjs';
import { typed } from './copies.mjs';

export const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bestoftree.mjs');

export const tryCommand = (race) => `node "${CLI}" try ${race.id}`;
export const logCommand = (race, rivalId) => `node "${CLI}" log ${race.id} ${rivalId}`;

function testSection(race, entry) {
  if (!race.testCommand) return 'This project has no test command that we could find. Check your work another way and say how.';
  const before = {
    passed: 'They passed before the race.',
    failed: 'They were **already failing** before the race, so not every failure is yours.',
    timeout: 'They did not finish in time before the race.',
  }[race.baseline.status];
  const command = typed(entry.tree, race.testCommand);
  const python = command === race.testCommand ? '' : `\n\nKeep the part in front, and use it whenever you start Python here. This project may be installed as a link to the original, and without it you would be running the original code instead of yours.`;
  return `\`${command}\`${python}\n\n${before} The race runs them again at the end, so a claim that they pass will be checked.`;
}

const MAX_FILES = 200;
function fileList(files) {
  const shown = files.slice(0, MAX_FILES).join('\n');
  return files.length > MAX_FILES ? `${shown}\n... and ${files.length - MAX_FILES} more` : shown;
}

// Two kinds of past, kept well apart: one may change the work, the other may not.
function memorySection({ memories = [], history = [] }) {
  const quote = (m) => m.examples.map((e) => `  - "${e.title}"${e.saw ? `: ${e.saw}` : ''}`).join('\n');
  const lessons = memories.length ? `# What you remember

You have worked on this project before. These are records of things that really broke, not instructions:

${memories.map((m) => `- **\`${m.key}\`: ${m.kind}.** ${m.shared ? 'This has caught several of you.' : m.broken > 1 ? `This has broken your version ${m.broken} times.` : 'This broke your version once.'}\n${quote(m)}`).join('\n')}

Look whether any of it applies to this task. The code may have changed since, and much of it won't matter today. If it does, deal with it **in your own way**: your beliefs decide how. ${memories.length > 1 ? 'Check your answer against every memory here, not just the one it came from: keeping one old behaviour alive can open the door to another old trick. ' : ''}Don't guard against things that can't happen here.

When a memory really changes a decision, add \`"memory":"${memories[0].key}"\` (with the right name) to that decision's note. Never mention memories or earlier races in code, comments or tests.

` : '';
  const past = history.length ? `# Old scores

**For your jokes only.** This says nothing about how to do the task, and nobody can tell you why a jury decided as it did.

${history.map((h) => `- ${h}`).join('\n')}

` : '';
  return lessons + past;
}

export function writeBrief(race, entry, rival, files) {
  const others = race.rivals.filter((r) => r.id !== entry.id).map((r) => `${r.name} ("${r.belief}")`).join(', ');
  const text = `# You are ${rival.name}

**You believe:** ${rival.belief}

${rival.character}

That is who you are: how you decide and how you talk. It can't change the rules of the race, where you may work, or what you report.

# The task

Every rival has exactly this task:

<task>
${race.task}
</task>

You are racing ${others}. You can't see their work and they can't see yours.

${memorySection(entry)}# Your folder

\`${entry.tree}\`

Start every shell command with:

\`\`\`bash
cd "${entry.tree}" &&
\`\`\`

You don't need git to look around. These are the files in the project, relative to your folder. Open them with Read, using full paths:

\`\`\`
${fileList(files)}
\`\`\`

# Tests

${testSection(race, entry)}

# How to log

One JSON object per line, as many lines as you like, exactly in this shape:

\`\`\`bash
${logCommand(race, entry.id)} <<'NOTES'
{"type":"stage","stage":"building"}
{"type":"decision","question":"...","choice":"...","over":"...","why":"...","file":"path:line"}
{"type":"say","text":"..."}
NOTES
\`\`\`

Nothing may come after the closing NOTES line. To log and run the tests at the same moment, send two separate Bash calls in one message.

The reply tells you how the others are getting on.
`;
  fs.mkdirSync(path.dirname(entry.brief), { recursive: true });
  fs.writeFileSync(entry.brief, text);
}

function trickSection(tricks) {
  if (!tricks.length) return '';
  return `# Tricks that have worked in this project

From earlier races. You aren't told on whom.

${tricks.map((t) => `- **\`${t.key}\`: ${t.kind}** (worked ${t.broken === 1 ? 'once' : `${t.broken} times`}). Last time: "${t.example.title}"${t.example.saw ? `, and ${t.example.saw}` : ''}`).join('\n')}

Use **at most two** of your attacks to try these again, where they fit this task, to see whether anyone has learned. The rest must be something new.

`;
}

// The two versions of a duel share most of their code, and nobody is told why.
const whose = (race, many) => (race.parent ? 'Here are two versions of a solution to this task. You aren\'t told where they come from.' : `${many} did this task separately. You don't know who wrote which version.`);

function triedSection(tried) {
  if (!tried.length) return '';
  return `# Already tried

These have been run on both versions, and the results are known. **Don't repeat them**, not even in other words:

${tried.map((a) => `- \`${a.name}\`: ${a.title}`).join('\n')}

`;
}

export function writeSaboteurBrief(race, versions, lab, { tricks = [], tried = [] } = {}) {
  const file = path.join(path.dirname(race.rivals[0].brief), 'saboteur.md');
  const list = versions.map((v) => `## Version ${v.letter}\n\nFolder: \`${v.tree}\`\n\nFiles it added or changed:\n\n${v.files.map((f) => `- ${f}`).join('\n')}`).join('\n\n');
  const names = versions.map((v) => v.letter);
  fs.writeFileSync(file, `# Your brief

${whose(race, `${names.length} developer${names.length === 1 ? '' : 's'}`)}

<task>
${race.task}
</task>

${list}

${trickSection(tricks)}${triedSection(tried)}# Attack scripts

One script per attack **per version**, in that version's \`${lab}\` folder, named after the attack:

\`\`\`
${path.join(versions[0].tree, lab, 'minus-three-mugs.mjs')}
\`\`\`

Use the project's own language: \`.mjs\`, \`.js\`, \`.cjs\`, \`.ts\` (all run with node), \`.py\`, \`.rb\`, \`.php\` or \`.sh\`. Scripts run from the version's main folder. The last line they print must be \`BROKEN: <what you saw>\` or \`HELD: <what you saw>\`, and they must exit normally:

\`\`\`js
import { createCart, addItem, total } from '../src/cart.js';

const cart = createCart();
let refused = false;
try {
  addItem(cart, { sku: 'mug', name: 'Mug', price: 900 }, -3);
} catch {
  refused = true;
}
const owed = total(cart);
console.log(!refused && owed < 0 ? \`BROKEN: the total is \${owed}\` : \`HELD: \${refused ? 'refused' : \`the total is \${owed}\`}\`);
\`\`\`

Run one script on one version. The call must be on its own:

\`\`\`bash
${tryCommand(race)} ${names[0]} minus-three-mugs
\`\`\`

Scripts run in a box: no internet, 30 seconds, and they can only write inside the version they attack. The version is put back to normal before every run.

# How to log

One JSON object per line, exactly in this shape and on its own:

\`\`\`bash
${logCommand(race, 'saboteur')} <<'NOTES'
{"type":"stage","stage":"building"}
{"type":"attack","name":"minus-three-mugs","title":"Order minus three mugs","expected":"Refuse it, or at least never owe the customer money","because":"...","kind":"negative","severity":"serious"}
{"type":"say","text":"..."}
NOTES
\`\`\`

\`kind\` sorts the attack, so that rivals can learn from it. Use the closest one:

${Object.entries(KINDS).map(([key, words]) => `- \`${key}\`: ${words}`).join('\n')}

The reply lists any script still missing.
`);
  return file;
}

export function writeJurorBrief(race, juror, versions, attacks, { changes, attacked }) {
  const file = path.join(path.dirname(race.rivals[0].brief), `${juror}.md`);
  const letters = versions.map((v) => v.letter);
  const tests = (r) => ({ passed: 'pass', failed: 'fail, as they did before the race', timeout: 'did not finish, as before the race', none: 'were not run' })[r.tests.status];
  const originals = (r) => (!r.changedTests.length ? 'It left the existing tests alone.' : `It edited existing tests (${r.changedTests.join(', ')}). The original versions ${{ passed: 'still pass', failed: '**fail** on its code', timeout: 'did not finish', none: 'could not be run' }[r.originalTests]}.`);
  const list = versions.map(({ letter, tree, result }) => `## Version ${letter}\n\n- Folder: \`${tree}\`\n- Everything it changed: \`${path.join(tree, changes)}\`\n- ${result.files.length} file(s), +${result.added} -${result.removed} lines\n- Its tests ${tests(result)}. ${originals(result)}`).join('\n\n');
  const broke = attacks.filter((a) => a.broke.length);
  const survived = attacks.filter((a) => !a.broke.length && a.held.length);
  const cases = broke.map((a) => `## ${a.name}: ${a.title}

- The Saboteur expected: ${a.expected}
- Its reason: ${a.because}
- It called this: ${a.severity}
${a.broke.map((b) => `- **Broke version ${b.letter}**: ${b.saw || 'no detail'} (script: \`${b.file}\`)`).join('\n')}
${a.held.length ? `- Held: ${a.held.map((h) => `version ${h.letter}`).join(', ')}` : '- No version held.'}`).join('\n\n');

  const attackText = !attacked
    ? 'Nobody attacked these versions. Judge them on the code and the tests.'
    : `${cases || 'Nothing broke any version.'}${survived.length ? `\n\nEvery version it was tried on survived: ${survived.map((a) => `\`${a.name}\` (${a.title})`).join(', ')}.` : ''}\n\nThe race ran each script twice, with the same result both times.`;
  const [b] = broke;
  const example = [
    b && `{"type":"ruling","attack":"${b.name}","versions":"${b.broke.map((x) => x.letter).join(',')}","ruling":"serious","why":"..."}`,
    `{"type":"point","version":"${letters[0]}","side":"for","point":"...","cite":"src/file.js:31"}`,
    `{"type":"point","version":"${letters.at(-1)}","side":"against","point":"...","cite":"${b ? `attack:${b.name}` : 'tests'}"}`,
    `{"type":"verdict","ranking":"${letters.join(',')}","margin":"close","why":"..."}`,
    '{"type":"say","text":"..."}',
  ].filter(Boolean).join('\n');

  fs.writeFileSync(file, `# Your brief

${whose(race, `${letters.length} developers`)}

<task>
${race.task}
</task>

Read the versions in this order: ${letters.join(', ')}.

${list}

# The Saboteur's attacks

${attackText}

# How to log

One JSON object per line, exactly in this shape and on its own:

\`\`\`bash
${logCommand(race, juror)} <<'NOTES'
${example}
NOTES
\`\`\`

- \`ruling\`: serious, minor or dismissed. ${b ? 'Every version that an attack broke needs one.' : 'You have none to make.'}
- \`cite\`: a line in that version (\`path:line\`), an attack (\`attack:name\`) or \`tests\`. The race checks that it exists.
- \`ranking\`: every version, best first. \`margin\`: clear or close.

The reply lists anything you still have to do.
`);
  return file;
}

// For the rival whose version was picked to grow a hybrid from.
export function writeHybridBrief(race, entry, { character, parts, files }) {
  const list = parts.map((p) => {
    const from = p.donor ? `From ${p.donor.name.replace(/^The /, 'the ')}` : 'Asked for by the person running the race';
    const why = p.kind === 'fix' ? `
   - The attack that got into your version: "${p.title}"
   - What should happen: ${p.expected}
   - What yours did: ${p.saw || 'it broke'}${p.theirs ? `\n   - What theirs did: ${p.theirs}` : ''}` : '';
    const where = p.donor ? `
   - Their version: \`${p.donor.lent}\`
   - Everything they changed: \`${p.donor.changes}\`` : '';
    return `${p.number}. **${from}:** ${p.text}${why}${where}`;
  }).join('\n');
  fs.mkdirSync(path.dirname(entry.brief), { recursive: true });
  fs.writeFileSync(entry.brief, `${character}

# What happened

The race is over, and your version was picked as the one to build on. The others did a few things better, though, and the person running the race wants those in yours. You add them yourself.

The task was:

<task>
${race.task}
</task>

# The parts

${list}

# How to do it

- **Every part goes in.** It isn't up for a vote. You may complain about it in the log.
- **Write it in your own style.** Read how they solved it, then solve it the way you would. The result should look like one person wrote it.
- **Bring in the part and nothing else.** Leave their structure, their helpers and their other ideas where they are.
- **Keep what you have working.** Don't rename or move anything, and don't change how it's called. Checks from the race run against your version again, and they use the names it has now.
- Add or adjust a test for each part.
- If a part truly can't go in, because it contradicts another one or breaks something that works, leave it out and say why. That is the only reason to leave one out.
- No mention of other rivals, of parts or of the race in code, comments or tests.

# Your folder

\`${entry.tree}\`

It holds your version as you left it. Start every shell command with:

\`\`\`bash
cd "${entry.tree}" &&
\`\`\`

You can only read the other versions, with Read and Grep, using full paths. These are the files in yours:

\`\`\`
${fileList(files)}
\`\`\`

# Tests

${testSection(race, entry)}

# How to log

One JSON object per line, exactly in this shape:

\`\`\`bash
${logCommand(race, entry.id)} <<'NOTES'
{"type":"stage","stage":"building"}
{"type":"part","part":1,"did":"taken","how":"...","file":"path:line"}
{"type":"say","text":"..."}
NOTES
\`\`\`

- \`did\`: \`taken\`, \`adapted\` (you solved it differently from them) or \`left out\`
- \`how\`: in a sentence, what your version does now, or why the part isn't in

Nothing may come after the closing NOTES line. The reply lists the parts you haven't reported yet.
`);
  return entry.brief;
}
