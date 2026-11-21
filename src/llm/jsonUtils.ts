/**
 * Lenient JSON extraction for LLM output.
 * Handles <think> blocks, ```json fences, leading chatter and trailing commas.
 */
export function parseLenientJSON(raw: string): any | null {
  if (!raw) return null;
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();

  const direct = tryParse(text);
  if (direct !== null) return direct;

  // Find the first balanced {...} block.
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        const candidate = text.slice(start, i + 1);
        return tryParse(candidate) ?? tryParse(candidate.replace(/,\s*([}\]])/g, '$1'));
      }
    }
  }
  // Truncated output: try closing it.
  return tryParse(text.slice(start) + '"}') ?? tryParse(text.slice(start) + '}');
}

function tryParse(s: string): any | null {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}
