import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  applySpeechPatches,
  countOccurrences,
  computeSpeechRefineTimeoutMs
} from '../web/speech-patch.js';

export { applySpeechPatches, computeSpeechRefineTimeoutMs };

// Conservative deterministic speech post-processing (syntax/form only — NEVER semantic judgment):
// 1. Fixes unambiguous ASR tech-term misspellings (never valid words on their own).
// 2. Strips unambiguous hesitation fillers (呃, standalone 额/嗯/诶, leading 啊/呀,), leaving
//    context-dependent clause-final particles (e.g. "任务啊，" vs "好啊。") to Stage 2 AI refine.
//    If Stage 2 times out/falls back, keeping clause-final particles is intentional degradation, not a bug.
// 3. Cleans stray mid-sentence periods after determiners/conjunctions that cannot end a sentence.
// 4. Converts strictly unambiguous ASCII/command spoken symbols ("斜杠plan"->"/plan", "gpt横杠4o"->"gpt-4o");
//    natural-language spoken punctuation ("逗号/句号/横杠/问号" vs meta-discussion) is handled in Stage 2 AI refine.

const OBVIOUS_TERM_RULES = [
  // Broken "token" transcriptions (e.g. "tken", "tokn", "toekn")
  [/(?<![A-Za-z0-9])(t(?:ken|okn|oekn|okenn))(?![A-Za-z0-9])/gi, (m) => (m[0] === 'T' ? 'Token' : 'token')],
  [/(?<![A-Za-z0-9])ant[iy]?g?\s+gravity(?:vity|ity)?(?![A-Za-z0-9])/gi, 'Antigravity'],
  [/(?<![A-Za-z0-9])antigravtiy(?![A-Za-z0-9])/gi, 'Antigravity'],
  [/(?<![A-Za-z0-9])deep\s*(?:seek|seq|secret)(?![A-Za-z0-9])/gi, 'DeepSeek'],
  [/(?<![A-Za-z0-9])deepc(?![A-Za-z0-9])/gi, 'DeepSeek'],
  [/(?<![A-Za-z0-9])(?:a\s+gent|ajent|ejent|agnet)(?![A-Za-z0-9])/gi, 'Agent'],
  [/(?<![A-Za-z0-9])chat\s+g\s*p\s*t(?![A-Za-z0-9])/gi, 'ChatGPT'],
  [/(?<![A-Za-z0-9])git\s+hub(?![A-Za-z0-9])/gi, 'GitHub'],
  [/(?<![A-Za-z0-9])mark\s+down(?![A-Za-z0-9])/gi, 'Markdown'],
  [/(?<![A-Za-z0-9])type\s+script(?![A-Za-z0-9])/gi, 'TypeScript'],
  [/(?<![A-Za-z0-9])java\s+script(?![A-Za-z0-9])/gi, 'JavaScript'],
  [/(?<![A-Za-z0-9])m\s+c\s+p(?![A-Za-z0-9])/gi, 'MCP'],
  [/(?<![A-Za-z0-9])c\s+l\s+i(?![A-Za-z0-9])/gi, 'CLI'],
  [/(?<![A-Za-z0-9])j\s+s\s+o\s+n(?![A-Za-z0-9])/gi, 'JSON'],
  [/(?<![A-Za-z0-9])planlan(?![A-Za-z0-9])/gi, 'plan']
];

export const DEFAULT_SPEECH_VOCAB = {
  terms: [
    'Antigravity',
    'Agent',
    'Token',
    'DeepSeek',
    'MCP',
    'JSON',
    'Markdown',
    'CLI',
    'SQLite',
    'Obsidian',
    'GitHub'
  ],
  fixes: {}
};

export function getSpeechVocabPath() {
  if (process.env.WORKBENCH_SPEECH_VOCAB) return process.env.WORKBENCH_SPEECH_VOCAB;
  const speechDir = process.env.WORKBENCH_SPEECH_DIR || join(homedir(), 'Library/Application Support/AI Workbench/speech');
  return join(speechDir, 'vocab.json');
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let vocabCache = { path: '', mtimeMs: -1, terms: DEFAULT_SPEECH_VOCAB.terms, fixRules: [] };

export function loadSpeechVocab() {
  const vocabPath = getSpeechVocabPath();
  let mtimeMs = 0;
  if (existsSync(vocabPath)) {
    try {
      mtimeMs = statSync(vocabPath).mtimeMs;
    } catch {
      mtimeMs = 0;
    }
  }
  if (vocabCache.path === vocabPath && vocabCache.mtimeMs === mtimeMs) {
    return vocabCache;
  }

  let termSet = new Set(DEFAULT_SPEECH_VOCAB.terms);
  const fixRules = [];
  if (mtimeMs > 0) {
    try {
      const parsed = JSON.parse(readFileSync(vocabPath, 'utf8'));
      if (Array.isArray(parsed?.terms)) {
        termSet = new Set();
        for (const t of parsed.terms) {
          const clean = String(t || '').trim();
          if (clean && clean.length <= 40) termSet.add(clean);
        }
      }
      if (parsed?.fixes && typeof parsed.fixes === 'object' && !Array.isArray(parsed.fixes)) {
        for (const [wrongRaw, rightRaw] of Object.entries(parsed.fixes)) {
          const wrong = String(wrongRaw || '').trim();
          const right = String(rightRaw || '').trim();
          if (!wrong || !right || wrong === right) continue;
          const isAscii = /^[A-Za-z0-9._\-\s]+$/.test(wrong);
          const re = isAscii
            ? new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(wrong)}(?![A-Za-z0-9])`, 'gi')
            : new RegExp(escapeRegExp(wrong), 'g');
          fixRules.push([re, right]);
        }
      }
    } catch {}
  }

  vocabCache = { path: vocabPath, mtimeMs, terms: Array.from(termSet).slice(0, 32), fixRules };
  return vocabCache;
}

export function getSpeechVocabTerms(limit = 20) {
  return loadSpeechVocab().terms.slice(0, limit);
}

export function sanitizeSpeechVocabInput(input = {}) {
  const terms = [];
  const seenTerms = new Set();
  if (Array.isArray(input?.terms)) {
    for (const raw of input.terms) {
      const clean = String(raw || '').trim();
      if (!clean || clean.length > 40) continue;
      const key = clean.toLowerCase();
      if (seenTerms.has(key)) continue;
      seenTerms.add(key);
      terms.push(clean);
      if (terms.length >= 64) break;
    }
  }
  const fixes = {};
  if (input?.fixes && typeof input.fixes === 'object' && !Array.isArray(input.fixes)) {
    let count = 0;
    for (const [wrongRaw, rightRaw] of Object.entries(input.fixes)) {
      const wrong = String(wrongRaw || '').trim();
      const right = String(rightRaw || '').trim();
      if (!wrong || !right || wrong === right || wrong.length > 40 || right.length > 40) continue;
      fixes[wrong] = right;
      count++;
      if (count >= 120) break;
    }
  }
  return { terms, fixes };
}

export function readSpeechVocabData() {
  const vocabPath = getSpeechVocabPath();
  if (!existsSync(vocabPath)) {
    return {
      path: vocabPath,
      terms: [...DEFAULT_SPEECH_VOCAB.terms],
      fixes: { ...DEFAULT_SPEECH_VOCAB.fixes }
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(vocabPath, 'utf8'));
    const sanitized = sanitizeSpeechVocabInput({
      terms: Array.isArray(parsed?.terms) ? parsed.terms : DEFAULT_SPEECH_VOCAB.terms,
      fixes: parsed?.fixes && typeof parsed.fixes === 'object' ? parsed.fixes : {}
    });
    return { path: vocabPath, ...sanitized };
  } catch {
    return {
      path: vocabPath,
      terms: [...DEFAULT_SPEECH_VOCAB.terms],
      fixes: { ...DEFAULT_SPEECH_VOCAB.fixes }
    };
  }
}

export function saveSpeechVocabData(input = {}) {
  const vocabPath = getSpeechVocabPath();
  const sanitized = sanitizeSpeechVocabInput(input);
  mkdirSync(dirname(vocabPath), { recursive: true, mode: 0o700 });
  writeFileSync(vocabPath, JSON.stringify(sanitized, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  // Invalidate cache so changes take effect immediately without restart
  vocabCache = { path: '', mtimeMs: -1, terms: DEFAULT_SPEECH_VOCAB.terms, fixRules: [] };
  loadSpeechVocab();
  return { path: vocabPath, ...sanitized };
}

const FILE_EXT_PATTERN = 'json|jsonl|md|mdx|mjs|cjs|jsx|tsx|js|ts|py|css|scss|html|htm|yml|yaml|toml|xml|sql|sqlite|txt|log|sh|zsh|env|csv|pdf|png|jpg|jpeg|webp|svg|gif|mp3|wav|mp4|zip|tar|gz|dmg|app';
const SPOKEN_DOT_EXT_RE = new RegExp(
  `(?<![重有一这那几优缺特热焦难痛亮要节站网地起终顶极零满差快慢早晚多少高低大小「“"'‘（(])\\s*点\\s*(?=(?:${FILE_EXT_PATTERN})(?![A-Za-z0-9]))`,
  'gi'
);
const SPOKEN_DOT_SPELLED_EXT_RE = /(?<![重有一这那几优缺特热焦难痛亮要节站网地起终顶极零满差快慢早晚多少高低大小「“"'‘（(])\s*点\s*(m\s+d|j\s+s|t\s+s|p\s+y)(?![A-Za-z0-9])/gi;

const QUESTION_CLAUSE_RE = /(?:什么|怎么|怎样|为啥|为什么|哪[里儿个些边]|几[个次天点]|谁|多少|如何|是否|要不要|是不是|能不能|可不可以|好不好|对不对|行不行|有没有|那你|你呢|呢$)/;

function stripNonQuestionTopicNe(text) {
  // Remove topic-pause filler "呢" right before "，" / "、" only when the preceding clause is NOT interrogative.
  return text.replace(/([^，。！？、；：\n]{2,})呢(?=[，、])/g, (full, clause) => {
    if (QUESTION_CLAUSE_RE.test(clause)) return full;
    return clause;
  });
}

function convertUnambiguousSpokenSymbols(text) {
  let out = text;
  // 1. Slash command right before an ASCII command/path word: "用斜杠plan" -> "用/plan"
  out = out.replace(/(?<![「“"'‘（(])斜杠\s*(?=[A-Za-z][A-Za-z0-9._-]*)/g, '/');
  // 2. Slash between ASCII path/identifier tokens: "src斜杠web斜杠voice.js" -> "src/web/voice.js"
  while (/(?<=[A-Za-z0-9._-])\s*斜杠\s*(?=[A-Za-z0-9._-])/.test(out)) {
    out = out.replace(/(?<=[A-Za-z0-9._-])\s*斜杠\s*(?=[A-Za-z0-9._-])/g, '/');
  }
  // 3. Hyphen between ASCII identifier/date tokens: "gpt横杠4o" / "2026短横杠12" -> "gpt-4o" / "2026-12"
  while (/(?<=[A-Za-z0-9._])\s*(?:短横杠|横杠)\s*(?=[A-Za-z0-9._])/.test(out)) {
    out = out.replace(/(?<=[A-Za-z0-9._])\s*(?:短横杠|横杠)\s*(?=[A-Za-z0-9._])/g, '-');
  }
  // 4. Underscore between ASCII identifier tokens: "user下划线id" -> "user_id"
  while (/(?<=[A-Za-z0-9])\s*下划线\s*(?=[A-Za-z0-9])/.test(out)) {
    out = out.replace(/(?<=[A-Za-z0-9])\s*下划线\s*(?=[A-Za-z0-9])/g, '_');
  }
  // 5. Spoken file extension dot: "点json" -> ".json", "package点json" -> "package.json", "点MD文件" -> ".MD文件", "点 m d" -> ".md"
  out = out.replace(SPOKEN_DOT_SPELLED_EXT_RE, (_, letters) => '.' + letters.replace(/\s+/g, ''));
  out = out.replace(SPOKEN_DOT_EXT_RE, '.');
  return out;
}

function fixObviousTerms(text) {
  let out = text;
  for (const [pattern, replacement] of OBVIOUS_TERM_RULES) {
    out = out.replace(pattern, replacement);
  }
  const { fixRules } = loadSpeechVocab();
  for (const [pattern, replacement] of fixRules) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function fixStrayPausePeriods(text) {
  let out = text;
  // Only delete periods inserted right after determiners/quantifiers that cannot end a sentence
  // (e.g. "发起了一个。任务" -> "发起了一个任务"). Do NOT touch "了/可以/在/对" etc. to avoid fusing valid sentences.
  out = out.replace(
    /(?<=(?:一个|这个|那个|某个|每个|几个))。(?=[\u4e00-\u9fffA-Za-z0-9])/g,
    ''
  );
  // Periods inserted right after subordinate/conjunction heads that cannot stand as complete sentences
  out = out.replace(
    /(?<=(?:的时候|但是|如果|因为|所以|然后|而且|不过))。(?=[\u4e00-\u9fffA-Za-z0-9])/g,
    '，'
  );
  return out;
}

function stripSpokenFillers(text) {
  let out = text;

  // 1. Standalone "呃" (almost always hesitation filler; protect "呃逆" and quoted mentions like 「呃」/"呃")
  out = out.replace(/(?:^|(?<=[，。！？、；：\s]))呃+(?:[，、\s]+|(?=[，。！？、；：]))/g, '');
  out = out.replace(/(?<![「“"'‘（(])呃+(?![逆」”"'’）)])/g, '');

  // 2. Standalone "额" ONLY when isolated by start/punctuation (protects 额度/金额/余额/名额/配额/额外/额头)
  out = out.replace(/(?:^|(?<=[，。！？、；：\s]))额+(?:[，、\s]+|(?=[，。！？、；：]))/g, '');

  // 3. Standalone hesitation "嗯" / "诶" / "欸" at clause boundaries
  out = out.replace(/(?:^|(?<=[，。！？、；：\s]))[嗯诶欸]+(?:[，、\s]+|(?=[，。！？、；：]))/g, '');

  // 4. Leading modal fillers at sentence/clause start ("。啊，所以" -> "。所以", "^啊，回到正题" -> "回到正题")
  out = out.replace(/(?:^|(?<=[，。！？、；：\n]))[啊呀呐哇哦噢]+[，、\s]+/g, '');

  // 5. Mid-sentence spoken "啊" right after common spoken tail phrases ("要不要啊在一个" -> "要不要在一个")
  out = out.replace(
    /(要不要|是不是|能不能|对不对|好不好|有没有|行不行|一下|处理|东西|地方|时候|内容|任务|用量|问题)啊+(?=[\u4e00-\u9fffA-Za-z0-9])/g,
    '$1'
  );

  // 6. Non-interrogative topic-pause "呢" before comma ("这个对话呢，" -> "这个对话，")
  out = stripNonQuestionTopicNe(out);

  return out;
}

function normalizePunctuation(text) {
  let out = text;
  // Normalize ASCII comma between CJK characters (Whisper occasionally outputs "," in Chinese)
  out = out.replace(/(?<=[\u4e00-\u9fff]),(?=[\u4e00-\u9fffA-Za-z0-9])/g, '，');
  out = out.replace(/(?<=[A-Za-z0-9]),(?=[\u4e00-\u9fff])/g, '，');
  // Collapse repeated commas / pauses
  out = out.replace(/[，、]{2,}/g, '，');
  // Remove comma right before terminal punctuation
  out = out.replace(/[，、]+([。！？])/g, '$1');
  // Remove comma right after terminal punctuation
  out = out.replace(/([。！？])[，、]+/g, '$1');
  // Remove stray leading punctuation
  out = out.replace(/^[，、。；：\s]+/, '');
  // Collapse multiple spaces
  out = out.replace(/[ \t]{2,}/g, ' ');
  return out.trim();
}

export function cleanSpeechTranscript(rawText, options = {}) {
  const original = String(rawText || '').trim();
  if (!original) return '';

  const stripFillers = options.stripFillers !== false;
  const fixTerms = options.fixObviousTerms !== false;

  let out = original;
  if (fixTerms) out = fixObviousTerms(out);
  out = convertUnambiguousSpokenSymbols(out);
  out = fixStrayPausePeriods(out);
  if (stripFillers) out = stripSpokenFillers(out);
  out = normalizePunctuation(out);

  // Guard: if stripping left no meaningful characters (e.g. user literally just said "嗯" or "啊"), keep original.
  if (!out || !/[\u4e00-\u9fffA-Za-z0-9]/.test(out)) {
    return original;
  }
  return out;
}

function normalizePatchItems(items, referenceText) {
  if (!Array.isArray(items) || !referenceText) return [];
  const patches = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const from = typeof item.from === 'string' ? item.from : (typeof item.f === 'string' ? item.f : '');
    const to = typeof item.to === 'string' ? item.to : (typeof item.t === 'string' ? item.t : '');
    if (!from || from === to) continue;
    // Guard 1: reject single-char patches (e.g. {"from":"的","to":"地"}) unless the whole text is tiny
    if (from.length < 2 && referenceText.length > 4) continue;
    // Guard 2: `from` MUST appear uniquely in referenceText so we never replace the wrong occurrence
    if (countOccurrences(referenceText, from) !== 1) continue;
    // Guard 3: reject overly aggressive single-patch rewrites that look like summarization/hallucination
    if (to.length > Math.max(from.length * 3 + 12, 48)) continue;
    patches.push({ from, to });
    if (patches.length >= 24) break;
  }
  return patches;
}

export function parseRefinePatchResponse(rawOutput, originalText) {
  const original = String(originalText ?? '');
  const cleaned = String(rawOutput ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  if (!original || !cleaned || cleaned === '[]' || cleaned === '{}') {
    return { text: original, patches: [], mode: 'patch' };
  }

  const tryParseJson = (str) => {
    try { return JSON.parse(str); } catch { return null; }
  };

  let parsed = tryParseJson(cleaned);
  if (parsed === null) {
    const startIdx = cleaned.indexOf('[');
    const endIdx = cleaned.lastIndexOf(']');
    if (startIdx >= 0 && endIdx > startIdx) {
      parsed = tryParseJson(cleaned.slice(startIdx, endIdx + 1));
    }
  }

  if (Array.isArray(parsed) || (parsed && Array.isArray(parsed.patches))) {
    const rawItems = Array.isArray(parsed) ? parsed : parsed.patches;
    const patches = normalizePatchItems(rawItems, original);
    if (!patches.length) {
      return { text: original, patches: [], mode: 'patch' };
    }
    const { text: patchedText, applied } = applySpeechPatches(original, patches);
    const minLen = Math.min(Math.floor(original.length * 0.45), Math.max(1, original.length - 25));
    if (!patchedText || patchedText.length > original.length * 2 + 30 || patchedText.length < minLen) {
      return { text: original, patches: [], mode: 'patch' };
    }
    return { text: patchedText, patches: applied, mode: 'patch' };
  }

  // Fallback: if model returned plain rewritten text instead of JSON patch array
  const plain = cleaned.replace(/^["“「]|["”」]$/g, '').trim();
  const minLen = Math.min(Math.floor(original.length * 0.45), Math.max(1, original.length - 25));
  if (!plain || plain === original || plain.length > original.length * 2 + 30 || plain.length < minLen) {
    return { text: original, patches: [], mode: 'fallback' };
  }
  // Extract minimal diff span and expand context until from.length >= 2 and unique in original
  let p = 0;
  const minCommon = Math.min(original.length, plain.length);
  while (p < minCommon && original[p] === plain[p]) p++;
  let s = 0;
  while (s < minCommon - p && original[original.length - 1 - s] === plain[plain.length - 1 - s]) s++;
  let left = p;
  let rightOrig = original.length - s;
  let rightPlain = plain.length - s;
  let from = original.slice(left, rightOrig);
  let to = plain.slice(left, rightPlain);
  while (from && ((from.length < 2 && original.length > 4) || countOccurrences(original, from) !== 1)) {
    if (left > 0) {
      left--;
    } else if (rightOrig < original.length && rightPlain < plain.length) {
      rightOrig++;
      rightPlain++;
    } else {
      break;
    }
    from = original.slice(left, rightOrig);
    to = plain.slice(left, rightPlain);
  }
  const patches = (from && from !== to && (from.length >= 2 || original.length <= 4) && countOccurrences(original, from) === 1)
    ? [{ from, to }]
    : [];
  return { text: plain, patches, mode: 'fallback' };
}
