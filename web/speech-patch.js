// Shared speech patch & timeout helpers used by BOTH backend (speech/postprocess.mjs)
// and frontend (web/voice.js) so patch semantics and timeout budgets never drift.

export function computeSpeechRefineTimeoutMs(textLength, { isClient = false } = {}) {
  const len = Math.max(0, Number(textLength) || 0);
  // Fail fast on short utterances (8s for <=40 chars) so a stalled model never spins for 16-20s on a 10-char sentence,
  // while still giving long dictations up to 22s.
  const serverMs = len <= 40
    ? 8000
    : Math.min(22000, Math.max(10000, 8000 + len * 14));
  // Client keeps a +3s buffer over server timeout so server always finishes or times out cleanly first.
  return isClient ? serverMs + 3000 : serverMs;
}

export function countOccurrences(haystack, needle) {
  if (!haystack || !needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

export function applySpeechPatches(source, patches, { rangeStart = 0, rangeEnd } = {}) {
  const text = String(source ?? '');
  if (!text || !Array.isArray(patches) || !patches.length) {
    return { text, applied: [], deltas: [] };
  }
  const start = Math.max(0, Math.min(text.length, Number(rangeStart) || 0));
  const end = rangeEnd === undefined ? text.length : Math.max(start, Math.min(text.length, Number(rangeEnd)));
  let segment = text.slice(start, end);
  const applied = [];
  const deltas = [];

  for (const patch of patches) {
    const from = typeof patch?.from === 'string' ? patch.from : '';
    const to = typeof patch?.to === 'string' ? patch.to : '';
    if (!from || from === to) continue;
    // Safety guard: only apply when `from` appears uniquely in the target range so we never patch the wrong occurrence.
    if (countOccurrences(segment, from) !== 1) continue;
    const idx = segment.indexOf(from);
    if (idx < 0) continue;
    segment = segment.slice(0, idx) + to + segment.slice(idx + from.length);
    applied.push({ from, to });
    deltas.push({ pos: start + idx, removedLen: from.length, addedLen: to.length });
  }

  if (!applied.length) {
    return { text, applied: [], deltas: [] };
  }
  return {
    text: text.slice(0, start) + segment + text.slice(end),
    applied,
    deltas
  };
}

export function shiftSelectionOffset(offset, deltas) {
  let next = Number(offset) || 0;
  if (!Array.isArray(deltas) || !deltas.length) return Math.max(0, next);
  for (const d of deltas) {
    if (d.pos + d.removedLen <= next) {
      next += (d.addedLen - d.removedLen);
    } else if (d.pos < next) {
      next = d.pos + d.addedLen;
    }
  }
  return Math.max(0, next);
}

// Extract completed sentences during live dictation (terminated by 。！？!? AND followed by at least 2 chars
// of subsequent speech so the earlier sentence is ASR-stable and ready for background pre-refinement).
export function extractCompletedSpeechClauses(text, { minClauseLen = 8 } = {}) {
  const src = String(text ?? '');
  if (src.length < minClauseLen + 2) return [];
  const clauses = [];
  const re = /[^。！？!?\n]+[。！？!?]/g;
  let match;
  while ((match = re.exec(src)) !== null) {
    const endPos = match.index + match[0].length;
    const remaining = src.slice(endPos).trim();
    if (remaining.length < 2) break; // Still speaking this or just finished the last char; wait for stability
    const clause = match[0].trim();
    if (clause.length >= minClauseLen) {
      clauses.push(clause);
    }
  }
  return clauses;
}

// Given the final ASR text and an array of already-refined original/refined clause pairs,
// returns the remaining unrefined tail so stop-time AI refine only processes the final unfinished part.
export function extractUnrefinedTail(finalText, refinedClauses) {
  const src = String(finalText ?? '');
  if (!src || !Array.isArray(refinedClauses) || !refinedClauses.length) return src;
  let coveredEnd = 0;
  for (const item of refinedClauses) {
    const candidates = [item?.refined, item?.original].filter(Boolean);
    for (const c of candidates) {
      const idx = src.indexOf(c, coveredEnd);
      if (idx >= 0) {
        coveredEnd = idx + c.length;
        break;
      }
    }
  }
  return src.slice(coveredEnd).trim();
}
