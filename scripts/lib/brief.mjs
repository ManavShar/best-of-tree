import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bestoftree.mjs');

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
