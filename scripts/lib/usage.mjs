import fs from 'node:fs';

// Streaming can write one message several times, so keep the last copy of each.
export function readTranscriptUsage(file) {
  const messages = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const message = entry.message;
    if (entry.type === 'assistant' && message?.usage) messages.set(message.id || entry.uuid, message.usage);
  }
  let newTokens = 0;
  let cachedTokens = 0;
  for (const usage of messages.values()) {
    newTokens += (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.output_tokens || 0);
    cachedTokens += usage.cache_read_input_tokens || 0;
  }
  return { newTokens, cachedTokens };
}
