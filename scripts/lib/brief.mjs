import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bestoftree.mjs');

export const tryCommand = (race) => `node "${CLI}" try ${race.id}`;
export const logCommand = (race, rivalId) => `node "${CLI}" log ${race.id} ${rivalId}`;

function testSection(race) {
  if (!race.testCommand) return 'This project has no test command that we could find. Check your work another way and say how.';
  const before = {
    passed: 'They passed before the race.',
    failed: 'They were **already failing** before the race, so not every failure is yours.',
    timeout: 'They did not finish in time before the race.',
  }[race.baseline.status];
  return `\`${race.testCommand}\`\n\n${before} The race runs them again at the end, so a claim that they pass will be checked.`;
}

const MAX_FILES = 200;
function fileList(files) {
  const shown = files.slice(0, MAX_FILES).join('\n');
  return files.length > MAX_FILES ? `${shown}\n... and ${files.length - MAX_FILES} more` : shown;
}

export function writeBrief(race, entry, rival, files) {
  const others = race.rivals.filter((r) => r.id !== entry.id).map((r) => `${r.name} ("${r.belief}")`).join(', ');
  const text = `# You are ${rival.name}

**You believe:** ${rival.belief}

${rival.character}

# The task

Every rival has exactly this task:

<task>
${race.task}
</task>

You are racing ${others}. You can't see their work and they can't see yours.

# Your folder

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

${testSection(race)}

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

export function writeSaboteurBrief(race, versions, lab) {
  const file = path.join(path.dirname(race.rivals[0].brief), 'saboteur.md');
  const list = versions.map((v) => `## Version ${v.letter}\n\nFolder: \`${v.tree}\`\n\nFiles it added or changed:\n\n${v.files.map((f) => `- ${f}`).join('\n')}`).join('\n\n');
  const names = versions.map((v) => v.letter);
  fs.writeFileSync(file, `# Your brief

${names.length} developer${names.length === 1 ? '' : 's'} did this task separately. You don't know who wrote which version.

<task>
${race.task}
</task>

${list}

# Attack scripts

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
{"type":"attack","name":"minus-three-mugs","title":"Order minus three mugs","expected":"Refuse it, or at least never owe the customer money","because":"...","severity":"serious"}
{"type":"say","text":"..."}
NOTES
\`\`\`

The reply lists any script still missing.
`);
  return file;
}
