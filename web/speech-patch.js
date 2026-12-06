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

let cachedWordSegmenter = null;
function getWordSegmenter() {
  if (cachedWordSegmenter !== null) return cachedWordSegmenter;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      cachedWordSegmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
      return cachedWordSegmenter;
    } catch {}
  }
  cachedWordSegmenter = false;
  return false;
}

export function tokenizeSpeechSegments(text) {
  const src = String(text ?? '');
  if (!src) return [];
  const seg = getWordSegmenter();
  if (seg) {
    const out = [];
    for (const part of seg.segment(src)) {
      out.push({
        text: part.segment,
        start: part.index,
        end: part.index + part.segment.length,
        isWordLike: Boolean(part.isWordLike)
      });
    }
    return out;
  }
  const out = [];
  const re = /\s+|[A-Za-z0-9_.-]+|[\u4e00-\u9fff]|[^\s]/gu;
  let m;
  while ((m = re.exec(src)) !== null) {
    out.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
      isWordLike: !/^\s+$/.test(m[0]) && /[\p{L}\p{N}_]/u.test(m[0])
    });
  }
  return out;
}

export function segmentSpeechArrivalRanges(text, startWordIndex = 0) {
  const src = String(text ?? '');
  if (!src) return [];
  const tokens = tokenizeSpeechSegments(src);
  const ranges = [];
  for (const tok of tokens) {
    if (/^\s+$/.test(tok.text)) continue;
    if (tok.isWordLike) {
      ranges.push({ from: tok.start, to: tok.end });
    } else if (ranges.length > 0 && ranges[ranges.length - 1].to === tok.start) {
      // Attach immediate trailing punctuation to the preceding word so punctuation doesn't pop ahead of its word.
      ranges[ranges.length - 1].to = tok.end;
    } else {
      ranges.push({ from: tok.start, to: tok.end });
    }
  }
  return ranges.map((r, i) => ({
    from: r.from,
    to: r.to,
    delay: Math.min(30 * (startWordIndex + i), 150)
  }));
}

export function expandRangeToWord(text, start, end) {
  const src = String(text ?? '');
  const s = Math.max(0, Math.min(src.length, Number(start) || 0));
  const e = Math.max(s, Math.min(src.length, Number(end) || s));
  if (!src || e - s > 24) return { start: s, end: e };
  const tokens = tokenizeSpeechSegments(src);
  let outStart = s;
  let outEnd = e;
  for (const tok of tokens) {
    if (!tok.isWordLike) continue;
    if (tok.end > s && tok.start < e) {
      if (tok.start < outStart) outStart = tok.start;
      if (tok.end > outEnd) outEnd = tok.end;
    } else if (s === e && tok.start <= s && s <= tok.end) {
      outStart = tok.start;
      outEnd = tok.end;
    }
  }
  if (outEnd - outStart > 28) return { start: s, end: e };
  return { start: outStart, end: outEnd };
}

function tightenEditBounds(prevText, nextText, oldStart, oldEnd, newStart, newEnd) {
  let os = oldStart;
  let oe = oldEnd;
  let ns = newStart;
  let ne = newEnd;
  while (os < oe && ns < ne && prevText[os] === nextText[ns]) {
    os++;
    ns++;
  }
  while (oe > os && ne > ns && prevText[oe - 1] === nextText[ne - 1]) {
    oe--;
    ne--;
  }
  return { oldStart: os, oldEnd: oe, newStart: ns, newEnd: ne };
}

function buildHunk(prevText, nextText, oldStart, oldEnd, newStart, newEnd) {
  const tight = tightenEditBounds(prevText, nextText, oldStart, oldEnd, newStart, newEnd);
  const removedLen = tight.oldEnd - tight.oldStart;
  const text = nextText.slice(tight.newStart, tight.newEnd);
  if (removedLen === 0 && text.length === 0) return null;
  let kind = 'replace';
  if (removedLen === 0) {
    kind = tight.oldStart === prevText.length ? 'append' : 'insert';
  } else if (text.length === 0) {
    kind = 'delete';
  }
  return {
    oldStart: tight.oldStart,
    oldEnd: tight.oldEnd,
    newStart: tight.newStart,
    newEnd: tight.newEnd,
    text,
    kind
  };
}

function runBoundedMyersTokenDiff(oldTokens, newTokens, maxD = 120) {
  const n = oldTokens.length;
  const m = newTokens.length;
  const limit = Math.min(maxD, n + m);
  const offset = limit;
  const v = new Int32Array(2 * limit + 1);
  v[offset + 1] = 0;
  const trace = [];

  for (let d = 0; d <= limit; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && oldTokens[x].text === newTokens[y].text) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        trace.push(v.slice());
        // Backtrack token edit operations in reverse order
        const ops = [];
        let cx = n;
        let cy = m;
        for (let step = d; step > 0; step--) {
          const prevV = trace[step - 1];
          const ck = cx - cy;
          const goDown = ck === -step || (ck !== step && prevV[offset + ck - 1] < prevV[offset + ck + 1]);
          const prevK = goDown ? ck + 1 : ck - 1;
          const px = prevV[offset + prevK];
          const py = px - prevK;
          while (cx > px && cy > py) {
            cx--;
            cy--;
          }
          if (goDown) {
            ops.push({ type: 'insert', oldIdx: px, newIdx: py });
          } else {
            ops.push({ type: 'delete', oldIdx: px, newIdx: py });
          }
          cx = px;
          cy = py;
        }
        ops.reverse();
        return ops;
      }
    }
    trace.push(v.slice());
  }
  return null;
}

export function computeMinimalTextEdits(prevSource, nextSource) {
  const prevText = String(prevSource ?? '');
  const nextText = String(nextSource ?? '');
  if (prevText === nextText) {
    return { hunks: [], isPureAppend: false, hasInPlaceEdits: false };
  }
  if (!prevText) {
    return {
      hunks: [{ oldStart: 0, oldEnd: 0, newStart: 0, newEnd: nextText.length, text: nextText, kind: 'append' }],
      isPureAppend: true,
      hasInPlaceEdits: false
    };
  }
  if (nextText.startsWith(prevText)) {
    return {
      hunks: [{
        oldStart: prevText.length,
        oldEnd: prevText.length,
        newStart: prevText.length,
        newEnd: nextText.length,
        text: nextText.slice(prevText.length),
        kind: 'append'
      }],
      isPureAppend: true,
      hasInPlaceEdits: false
    };
  }

  const oldTokens = tokenizeSpeechSegments(prevText);
  const newTokens = tokenizeSpeechSegments(nextText);
  let p = 0;
  while (p < oldTokens.length && p < newTokens.length && oldTokens[p].text === newTokens[p].text) p++;
  let s = 0;
  while (
    s < oldTokens.length - p &&
    s < newTokens.length - p &&
    oldTokens[oldTokens.length - 1 - s].text === newTokens[newTokens.length - 1 - s].text
  ) {
    s++;
  }

  const oldMid = oldTokens.slice(p, oldTokens.length - s);
  const newMid = newTokens.slice(p, newTokens.length - s);
  const midOldStart = p < oldTokens.length ? oldTokens[p].start : prevText.length;
  const midOldEnd = s > 0 ? oldTokens[oldTokens.length - s].start : prevText.length;
  const midNewStart = p < newTokens.length ? newTokens[p].start : nextText.length;
  const midNewEnd = s > 0 ? newTokens[newTokens.length - s].start : nextText.length;

  let rawHunks = [];
  if (oldMid.length === 0 || newMid.length === 0) {
    const h = buildHunk(prevText, nextText, midOldStart, midOldEnd, midNewStart, midNewEnd);
    if (h) rawHunks.push(h);
  } else {
    const ops = runBoundedMyersTokenDiff(oldMid, newMid);
    if (!ops) {
      const h = buildHunk(prevText, nextText, midOldStart, midOldEnd, midNewStart, midNewEnd);
      if (h) rawHunks.push(h);
    } else {
      // Group contiguous token operations into merged character-range hunks
      let group = null;
      const flushGroup = () => {
        if (!group) return;
        const h = buildHunk(prevText, nextText, group.oldStart, group.oldEnd, group.newStart, group.newEnd);
        if (h) rawHunks.push(h);
        group = null;
      };
      for (const op of ops) {
        const oStart = op.oldIdx < oldMid.length ? oldMid[op.oldIdx].start : midOldEnd;
        const oEnd = op.type === 'delete' ? oldMid[op.oldIdx].end : oStart;
        const nStart = op.newIdx < newMid.length ? newMid[op.newIdx].start : midNewEnd;
        const nEnd = op.type === 'insert' ? newMid[op.newIdx].end : nStart;
        if (group && oStart <= group.oldEnd && nStart <= group.newEnd) {
          group.oldEnd = Math.max(group.oldEnd, oEnd);
          group.newEnd = Math.max(group.newEnd, nEnd);
        } else {
          flushGroup();
          group = { oldStart: oStart, oldEnd: oEnd, newStart: nStart, newEnd: nEnd };
        }
      }
      flushGroup();
    }
  }

  const hasInPlaceEdits = rawHunks.some(h => h.kind !== 'append');
  const isPureAppend = rawHunks.length === 1 && rawHunks[0].kind === 'append';
  return { hunks: rawHunks, isPureAppend, hasInPlaceEdits };
}

export function mapVisualSpansAcrossEdits(prevSpans, hunks, fullText, baseOffset = 0, now = Date.now(), { maxLifetimeMs = 560 } = {}) {
  const fullLen = String(fullText ?? '').length;
  const active = [];
  const absHunks = (Array.isArray(hunks) ? hunks : []).map(h => ({
    ...h,
    absOldStart: baseOffset + h.oldStart,
    absOldEnd: baseOffset + h.oldEnd,
    absNewStart: baseOffset + h.newStart,
    absNewEnd: baseOffset + h.newEnd,
    delta: h.text.length - (h.oldEnd - h.oldStart)
  }));

  if (Array.isArray(prevSpans)) {
    for (const sp of prevSpans) {
      if (!sp || now - sp.startedAt >= maxLifetimeMs + (sp.delay || 0)) continue;
      let s = sp.start;
      let e = sp.end;
      let touched = false;
      let shift = 0;
      for (const h of absHunks) {
        if (h.absOldStart < e && h.absOldEnd > s) {
          touched = true;
          break;
        }
        if (h.absOldStart === h.absOldEnd && h.absOldStart > s && h.absOldStart < e) {
          touched = true;
          break;
        }
        if (h.absOldEnd <= s) {
          shift += h.delta;
        }
      }
      if (touched) continue;
      s = Math.max(0, Math.min(fullLen, s + shift));
      e = Math.max(s, Math.min(fullLen, e + shift));
      if (e > s) {
        active.push({ ...sp, start: s, end: e });
      }
    }
  }

  for (const h of absHunks) {
    if (!h.text) continue;
    if (h.kind === 'append') {
      const words = segmentSpeechArrivalRanges(h.text);
      for (const w of words) {
        const start = Math.max(0, Math.min(fullLen, h.absNewStart + w.from));
        const end = Math.max(start, Math.min(fullLen, h.absNewStart + w.to));
        if (end > start) {
          active.push({ start, end, startedAt: now, delay: w.delay, kind: 'arrival' });
        }
      }
    } else {
      const word = expandRangeToWord(fullText, h.absNewStart, h.absNewEnd);
      const start = Math.max(0, Math.min(fullLen, word.start));
      const end = Math.max(start, Math.min(fullLen, word.end));
      if (end > start) {
        active.push({ start, end, startedAt: now, delay: 0, kind: 'corrected' });
      }
    }
  }

  // Ensure strictly sorted, non-overlapping spans so mirror text concatenation never duplicates characters.
  active.sort((a, b) => a.start - b.start || b.startedAt - a.startedAt);
  const merged = [];
  for (const sp of active) {
    const prev = merged[merged.length - 1];
    if (prev && sp.start < prev.end) {
      if (sp.startedAt >= prev.startedAt) {
        prev.end = sp.start;
        if (prev.end <= prev.start) merged.pop();
        merged.push(sp);
      } else {
        const clippedStart = prev.end;
        if (sp.end > clippedStart) {
          merged.push({ ...sp, start: clippedStart });
        }
      }
    } else {
      merged.push(sp);
    }
  }
  return merged;
}
