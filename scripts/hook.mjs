#!/usr/bin/env node
// Entry point for the plugin's hooks. Runs for every matching tool call while
// the plugin is on, so it leaves at once unless a race is involved.
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2];
let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
if (!/^best-of-tree:(rival|saboteur|juror)$/.test(input.agent_type || '') && !(mode === 'guard' && String(input.tool_input?.command).includes('bestoftree.mjs'))) process.exit(0);

const { judge, findRoot, boundTo } = await import('./lib/guard.mjs');
const { appendEvent, raceFolder, loadRace, decisionsOf, readResults, SABOTEUR, JURORS } = await import('./lib/race.mjs');

if (mode === 'guard') {
  let verdict;
  try {
    verdict = judge(input);
  } catch (error) {
    verdict = { decision: 'deny', reason: `The race guard failed: ${error.message}` };
  }
  if (verdict?.decision === 'deny' && verdict.me) {
    try {
      appendEvent(raceFolder(verdict.root, verdict.me.race), { type: 'blocked', rival: verdict.me.rival, tool: input.tool_name, reason: verdict.reason });
    } catch {
      // Blocking the call matters more than recording it.
    }
  }
  if (verdict?.decision) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: verdict.decision, permissionDecisionReason: verdict.reason } }));
  }
} else if (mode === 'usage') {
  const { readTranscriptUsage } = await import('./lib/usage.mjs');
  const root = findRoot(input.cwd);
  const me = root && boundTo(root, input.agent_id);
  if (me?.rival === SABOTEUR && !input.stop_hook_active) {
    const { attacksOf, missingScripts, readSabotage } = await import('./lib/sabotage.mjs');
    const folder = raceFolder(root, me.race);
    const missing = attacksOf(folder).length ? missingScripts(folder) : null;
    if (!readSabotage(folder) && (!missing || missing.length)) {
      const reason = missing ? `Every attack must be tried on every version, or it isn't fair. Still to write: ${missing.join(', ')}.` : 'You haven\'t logged any attacks. Log each one with the log command from your brief. If you truly found nothing worth trying, log the best attempts that held.';
      console.log(JSON.stringify({ decision: 'block', reason }));
    }
  } else if (JURORS.includes(me?.rival) && !input.stop_hook_active) {
    const { outstanding, readVerdictFile } = await import('./lib/jury.mjs');
    const folder = raceFolder(root, me.race);
    const left = readVerdictFile(folder) ? [] : outstanding(folder, me.rival);
    if (left.length) console.log(JSON.stringify({ decision: 'block', reason: `The jury can't finish without you. Still to do: ${left.join('; ')}. Log it with the log command from your brief.` }));
  } else if (me && !input.stop_hook_active && loadRace(root, me.race).parent) {
    const { partNotes } = await import('./lib/hybrid.mjs');
    const { parts, folder } = loadRace(root, me.race);
    const left = parts.filter((p) => !partNotes(folder).some((n) => n.part === p.number)).map((p) => p.number);
    if (!readResults(folder) && left.length) console.log(JSON.stringify({ decision: 'block', reason: `Say what became of part ${left.join(' and ')}, with the log command from your brief. Then finish.` }));
  } else if (me && !input.stop_hook_active) {
    const folder = raceFolder(root, me.race);
    // A rival with no decisions leaves a hole in the map, so ask once more.
    if (!readResults(folder) && !decisionsOf(folder).some((d) => d.rival === me.rival)) {
      const { logCommand } = await import('./lib/brief.mjs');
      console.log(JSON.stringify({ decision: 'block', reason: `You haven't logged any decisions yet, and they are the point of the race. Log them now, together with your stage, using exactly this command from your brief: ${logCommand({ id: me.race }, me.rival)} <<'NOTES'. It is always allowed. Then finish.` }));
    }
  }
  if (me && input.agent_transcript_path) {
    const file = input.agent_transcript_path.replace(/^~(?=\/)/, process.env.HOME || '~');
    const dir = path.join(raceFolder(root, me.race), 'usage');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${String(input.agent_id).replace(/[^\w-]/g, '_')}.json`), JSON.stringify({ rival: me.rival, ...readTranscriptUsage(file) }));
  }
}
