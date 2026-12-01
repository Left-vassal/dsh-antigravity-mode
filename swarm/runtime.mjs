/**
 * Native Swarm state & transcript reader for Antigravity Workbench.
 *
 * Read-only mirror of Antigravity's native_swarm board protocol:
 *   <brainDir>/<coordinatorSessionId>/.system_generated/swarm/
 *     - members.json
 *     - board.jsonl
 *     - plan.json
 *     - view.json / view.html
 *   <brainDir>/<memberConversationId>/.system_generated/logs/transcript.jsonl
 *
 * Zero side effects: never writes files or mutates agent state.
 */
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs';
import { basename, join, sep } from 'node:path';

const ID_RE = /^[0-9a-f-]{8,}$/i;
const NARRATOR_RE = /^narrator(?:-(\d+))?$/;
const ROLE_WORKER_RE = /^(?:narrator|monitor)(?:-\d+)?$/;
const NAME_RUNE = /[\p{L}\p{Nd}_-]/u;
const CHANNEL_NAME = /^[a-z][a-z0-9-]{0,23}$/;
const RESERVED_CHANNELS = new Set(['main', 'all', 'here']);
const ALL_BY_ROLE = new Set(['coordinator', 'narrator', 'monitor']);
const QUOTA_RE = /RESOURCE_EXHAUSTED|quota|\b429\b|exhausted your capacity|rate.?limit/i;
const SHOT_RE = /^\s*(?:[-*]\s*)?screenshot:\s*`?(\/[^\s`|]+\.(?:png|jpe?g|webp))`?\s*(?:\|\s*(.+?))?\s*$/gim;

const MAIN = 'main';
const ALL = '*';
const VIEW_MAX_BYTES = 64 * 1024;
const STUCK_MS = 10 * 60 * 1000;
const STEP_ERROR_SETTLE_MS = 60 * 1000;
const ROSTER_SCAN_TTL_MS = 2500;
const ANCHOR_CHECK_BYTES = 64;
const TRANSCRIPT_TAIL_BYTES = 256 * 1024;
const MAX_POSTED_FRAMES = 24;

const BOARD_ACTIVITY = {
  swarm_wait: '待命等待新消息',
  read_board: '正在读取共享看板',
  post_message: '正在向看板发帖'
};

function statOf(filePath) {
  try {
    const s = statSync(filePath);
    return { mtime: s.mtimeMs, size: s.size, ino: s.ino };
  } catch {
    return { mtime: 0, size: -1, ino: 0 };
  }
}

function safeReaddir(dirPath) {
  try {
    return readdirSync(dirPath);
  } catch {
    return [];
  }
}

function unquote(v) {
  if (typeof v !== 'string') return v == null ? '' : String(v);
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return String(JSON.parse(s));
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

function oneLine(s, maxLen = 96) {
  const out = String(s || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return out.length > maxLen ? `${out.slice(0, maxLen - 1).trimEnd()}…` : out;
}

function roleOf(name, m) {
  const r = typeof m?.role === 'string' ? m.role : '';
  if (r && r !== 'worker') return r;
  const match = /^(narrator|monitor)(?:-\d+)?$/.exec(String(name ?? ''));
  return match ? match[1] : (r || 'worker');
}

function isRoleWorker(name, m) {
  const r = roleOf(name, m);
  return Boolean((r && r !== 'worker' && r !== 'coordinator') || ROLE_WORKER_RE.test(String(name ?? '')));
}

function narratorRank(name, m) {
  if (roleOf(name, m) !== 'narrator') return -1;
  const match = NARRATOR_RE.exec(name) || /-(\d+)$/.exec(name);
  return match?.[1] ? Number(match[1]) : 1;
}

function pickNarrator(roster) {
  let live = null;
  let dead = null;
  for (const [name, m] of Object.entries(roster.members || {})) {
    if (!m || typeof m !== 'object') continue;
    const rank = narratorRank(name, m);
    if (rank < 0) continue;
    if (m.killed) {
      if (!dead || rank > dead.rank) dead = { name, rank };
    } else if (!live || rank > live.rank) {
      live = { name, rank };
    }
  }
  return (live || dead)?.name || null;
}

// --- Mentions & Channels ---

function namedToken(lowerText, lowerName) {
  if (!lowerName) return false;
  for (let i = lowerText.indexOf('@'); i >= 0; i = lowerText.indexOf('@', i + 1)) {
    if (i > 0) {
      const before = [...lowerText.slice(Math.max(0, i - 2), i)].pop();
      if (NAME_RUNE.test(before)) continue;
    }
    if (!lowerText.startsWith(lowerName, i + 1)) continue;
    const j = i + 1 + lowerName.length;
    if (j >= lowerText.length) return true;
    if (!NAME_RUNE.test(String.fromCodePoint(lowerText.codePointAt(j)))) return true;
  }
  return false;
}

function named(lowerText, lowerName) {
  if (namedToken(lowerText, lowerName)) return true;
  const m = lowerName.match(/^(.+)-\d+$/);
  return m ? namedToken(lowerText, m[1]) : false;
}

export function mentionsOf(text, names) {
  const lower = String(text || '').toLowerCase();
  return {
    mentions: names.filter((n) => named(lower, String(n).toLowerCase())),
    all: named(lower, 'all')
  };
}

function channelOf(m) {
  return typeof m?.channel === 'string' && m.channel ? m.channel : MAIN;
}

function controlOf(m) {
  return m?.control && typeof m.control === 'object' && !Array.isArray(m.control) ? m.control : null;
}

function effectiveChannels(role, set, name) {
  if (Array.isArray(set)) return set;
  if (ALL_BY_ROLE.has(role)) return [ALL];
  if ((!role || role === 'worker') && ROLE_WORKER_RE.test(String(name ?? ''))) return [ALL];
  return [];
}

function touches(m, name) {
  const c = controlOf(m);
  return Boolean(c && (c.op === 'subscribe' || c.op === 'unsubscribe') && Array.isArray(c.members) && c.members.includes(name));
}

function storedSet(map, name) {
  const v = map && typeof map === 'object' ? map[name] : null;
  return Array.isArray(v) ? v : null;
}

function channelsAt(name, current, msgs) {
  let set = Array.isArray(current) ? current : null;
  const first = msgs.find((m) => touches(m, name));
  if (first) set = storedSet(controlOf(first).prev, name);
  return msgs.map((m) => {
    if (touches(m, name)) set = storedSet(controlOf(m).next, name);
    return set;
  });
}

function channelMentions(text) {
  const lower = String(text || '').toLowerCase();
  const out = [];
  for (let i = lower.indexOf('@#'); i >= 0; i = lower.indexOf('@#', i + 1)) {
    if (i > 0 && NAME_RUNE.test([...lower.slice(Math.max(0, i - 2), i)].pop())) continue;
    let j = i + 2;
    while (j < lower.length) {
      const r = String.fromCodePoint(lower.codePointAt(j));
      if (!NAME_RUNE.test(r)) break;
      j += r.length;
    }
    const name = lower.slice(i + 2, j);
    if ((name === MAIN || (CHANNEL_NAME.test(name) && !RESERVED_CHANNELS.has(name))) && !out.includes(name)) {
      out.push(name);
    }
  }
  return out;
}

function activeAt(registry, msgs) {
  const reg = new Map((Array.isArray(registry) ? registry : []).map((c) => [c.name, c]));
  if (!reg.size) return msgs.map(() => null);
  const created = new Map();
  const archived = new Map();
  for (const m of msgs) {
    const c = controlOf(m);
    if (c?.op === 'create') created.set(c.channel, Number(m.seq) || 0);
    if (c?.op === 'archive') archived.set(c.channel, Number(m.seq) || 0);
  }
  return msgs.map((m) => {
    const seq = Number(m.seq) || 0;
    return (c) => {
      const ch = reg.get(c);
      if (!ch) return false;
      if (created.has(c) && seq < created.get(c)) return false;
      if (ch.archived) return archived.has(c) && seq < archived.get(c);
      return true;
    };
  });
}

function mentionsIn(text, name, set, active) {
  const lower = String(text || '').toLowerCase();
  if (named(lower, String(name || '').toLowerCase()) || named(lower, 'all')) return true;
  if (!active) return false;
  const all = set.includes(ALL);
  return channelMentions(text).some((c) => c !== MAIN && (all || set.includes(c)) && active(c));
}

function seesIn(name, set, msg, active) {
  const ch = channelOf(msg);
  if (ch === MAIN || msg?.agent === name) return true;
  if (set.includes(ALL) || set.includes(ch)) return true;
  return mentionsIn(msg?.text, name, set, active);
}

function channelRegistry(msgs) {
  const byName = new Map();
  for (const m of msgs) {
    const c = controlOf(m);
    if (!c || typeof c.channel !== 'string' || !c.channel) continue;
    if (c.op === 'create' && !byName.has(c.channel)) {
      byName.set(c.channel, {
        name: c.channel,
        topic: typeof c.topic === 'string' ? c.topic : '',
        created_by: String(m.agent ?? ''),
        archived: false
      });
    } else if (c.op === 'archive') {
      const e = byName.get(c.channel) || { name: c.channel, topic: '', created_by: '', archived: false };
      e.archived = true;
      byName.set(c.channel, e);
    }
  }
  return [...byName.values()];
}

function currentChannels(name, stored, msgs) {
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (touches(msgs[i], name)) return storedSet(controlOf(msgs[i]).next, name);
  }
  return Array.isArray(stored) ? stored : null;
}

function visibleUnread(name, role, current, msgs, lastRead, registry) {
  const sets = channelsAt(name, current, msgs);
  const active = activeAt(registry, msgs);
  let n = 0;
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (controlOf(m)) continue;
    if ((Number(m.seq) || 0) <= lastRead) continue;
    if (seesIn(name, effectiveChannels(role, sets[i], name), m, active[i])) n++;
  }
  return n;
}

// --- Transcript Parsing ---

function describeToolCall(tc) {
  const name = tc?.name || '';
  if (!name) return '';
  if (BOARD_ACTIVITY[name]) return BOARD_ACTIVITY[name];
  const args = tc.args && typeof tc.args === 'object' ? tc.args : {};
  const summary = unquote(args.toolSummary) || unquote(args.toolAction);
  if (summary) return oneLine(summary);
  const p = unquote(args.Path || args.AbsolutePath || args.TargetFile);
  if (p) {
    const verb = { read_file: '读取', write_file: '写入', edit_file: '编辑' }[name];
    if (verb) return `${verb} ${basename(p)}`;
  }
  if (name === 'code_search' && args.Query) return oneLine(`搜索 ${unquote(args.Query)}`);
  if (name === 'swarm' && args.action) return oneLine(`swarm ${unquote(args.action)} ${unquote(args.name)}`.trim());
  return name;
}

function thinkingHeading(thinking) {
  if (typeof thinking !== 'string') return '';
  const hs = [...thinking.matchAll(/(?:^|\n)\s*\*\*([^*\n]{3,96})\*\*\s*(?=\n|$)/g)];
  if (hs.length) return oneLine(hs[hs.length - 1][1]);
  const first = thinking.split(/\r?\n/).find((l) => l.trim());
  return first ? oneLine(first, 80) : '';
}

export function turnEndedFromLines(lines) {
  const results = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    let step;
    try {
      step = JSON.parse(lines[i]);
    } catch {
      return false;
    }
    if (!step || typeof step !== 'object') return false;
    if (results.length === 0 && step.type === 'ERROR_MESSAGE') return true;
    if (step.type === 'GENERIC') {
      results.unshift(step);
      continue;
    }
    if (step.type !== 'PLANNER_RESPONSE') return false;
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    if (calls.length === 0) return results.length === 0;
    const wait = calls.findIndex((c) => c?.name === 'swarm_wait');
    return wait >= 0 && results.length >= calls.length && results[wait]?.status === 'DONE';
  }
  return false;
}

function finalReplyFromLines(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    let step;
    try {
      step = JSON.parse(lines[i]);
    } catch {
      return null;
    }
    if (!step || typeof step !== 'object') return null;
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    return step.type === 'PLANNER_RESPONSE' && calls.length === 0 ? String(step.content || '') : null;
  }
  return null;
}

function readTailLines(filePath, maxBytes = TRANSCRIPT_TAIL_BYTES) {
  const s = statOf(filePath);
  if (s.size < 0) return { lines: [], totalLines: 0, ...s };
  let fd = -1;
  try {
    fd = openSync(filePath, 'r');
    const st = fstatSync(fd);
    const readLen = Math.min(st.size, maxBytes);
    const offset = Math.max(0, st.size - readLen);
    const buf = Buffer.allocUnsafe(readLen);
    let total = 0;
    while (total < readLen) {
      const n = readSync(fd, buf, total, readLen - total, offset + total);
      if (n <= 0) break;
      total += n;
    }
    const raw = buf.toString('utf-8', 0, total);
    const parts = raw.split('\n');
    if (offset > 0 && parts.length > 1) parts.shift(); // drop partial leading line
    const lines = parts.filter((l) => l.trim().length > 0);
    return { lines, isPartial: offset > 0, size: st.size, mtime: st.mtimeMs, ino: st.ino };
  } catch {
    return { lines: [], isPartial: false, ...s };
  } finally {
    if (fd >= 0) try { closeSync(fd); } catch {}
  }
}

function summarizeTranscriptLines(lines, mtime, isPartial = false) {
  let steps = lines.length;
  let activity = '';
  let activityKind = '';
  let last = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    let step;
    try {
      step = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!step || typeof step !== 'object') continue;
    if (!last && Number.isFinite(step.step_index) && step.step_index >= 0) {
      steps = Math.max(steps, Math.floor(step.step_index) + 1 + (lines.length - 1 - i));
    }
    if (!last) {
      last = {
        type: String(step.type || ''),
        status: String(step.status || ''),
        error: typeof step.error === 'string' ? oneLine(step.error, 240) : ''
      };
    }
    if (step.type === 'USER_INPUT') break;
    if (step.type !== 'PLANNER_RESPONSE') continue;
    const calls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    if (calls.some((tc) => tc?.name === 'swarm_wait')) break;
    const labeled = calls.filter((tc) => describeToolCall(tc)).pop();
    const label = labeled ? describeToolCall(labeled) : '';
    const heading = thinkingHeading(step.thinking);
    if (label) {
      activity = label;
      activityKind = 'tool';
      break;
    }
    if (heading) {
      activity = heading;
      activityKind = 'thinking';
      break;
    }
  }
  const idle = turnEndedFromLines(lines);
  const reply = finalReplyFromLines(lines);
  return {
    steps: isPartial && steps === lines.length ? lines.length : steps,
    activity,
    activityKind,
    last,
    idle,
    replied: reply !== null,
    mtime
  };
}

function statusOf(m, tr) {
  if (m.killed) return 'killed';
  if (typeof tr?.idle === 'boolean') return tr.idle ? 'waiting' : 'working';
  if (m.wake_mode === 'mentions' || m.wake_mode === 'anything') return 'waiting';
  return 'working';
}

function stepFailure(tr, now) {
  const last = tr?.last;
  if (!last) return null;
  const modelError = last.type === 'ERROR_MESSAGE';
  const settledToolError = last.status === 'ERROR' && now - (tr.mtime || 0) >= STEP_ERROR_SETTLE_MS;
  if (!modelError && !settledToolError) return null;
  const text = last.error || (modelError ? '模型请求异常' : '工具步骤执行失败');
  return { kind: QUOTA_RE.test(text) ? 'quota' : 'error', text };
}

function boardTimeMs(t) {
  const ms = t ? Date.parse(String(t).replace(' ', 'T')) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

function canonicalBrainFile(target, brainRoot) {
  if (!target || target.length > 4096 || !target.startsWith('/')) return null;
  if (/[%\0\\]/.test(target)) return null;
  if (target.split('/').some((seg) => seg === '.' || seg === '..')) return null;
  try {
    const realRoot = realpathSync(brainRoot);
    const prefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
    const real = realpathSync(target);
    return real.startsWith(prefix) && statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

export function createSwarmRuntime({ getBrainDirs }) {
  const fileCache = new Map();       // path -> { key, text, mtime, size, ino }
  const boardCache = new Map();      // path -> { key, msgs, mtime, size, ino }
  const transcriptCache = new Map(); // path -> { key, summary }
  const viewCache = new Map();       // swarmId -> { key, good, error }
  let scanState = { builtAt: 0, list: [] }; // [{ brainDir, id }]

  const swarmDirOf = (brainDir, id) => join(brainDir, id, '.system_generated', 'swarm');
  const transcriptPathOf = (brainDir, convId) => join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');

  function activeBrainDirs() {
    const raw = typeof getBrainDirs === 'function' ? getBrainDirs() : [];
    const seen = new Set();
    const out = [];
    for (const d of raw) {
      if (!d || seen.has(d)) continue;
      seen.add(d);
      if (existsSync(d)) out.push(d);
    }
    return out;
  }

  function readCachedText(filePath, maxBytes = Infinity) {
    const s = statOf(filePath);
    if (s.size < 0) {
      fileCache.delete(filePath);
      return { text: null, ...s };
    }
    if (s.size > maxBytes) {
      fileCache.delete(filePath);
      return { text: null, tooLarge: true, ...s };
    }
    const key = `${s.mtime}:${s.size}:${s.ino}`;
    const hit = fileCache.get(filePath);
    if (hit && hit.key === key) return { text: hit.text, ...s };
    let text = null;
    try {
      text = readFileSync(filePath, 'utf-8');
    } catch {
      return { text: null, ...s };
    }
    fileCache.set(filePath, { key, text });
    if (fileCache.size > 512) fileCache.delete(fileCache.keys().next().value);
    return { text, ...s };
  }

  function readBoardMessages(filePath) {
    const s = statOf(filePath);
    if (s.size < 0) {
      boardCache.delete(filePath);
      return { msgs: [], key: 'missing', ...s };
    }
    const key = `${s.mtime}:${s.size}:${s.ino}`;
    const hit = boardCache.get(filePath);
    if (hit && hit.key === key) return hit;

    // Incremental append optimization when file only grew on same inode
    if (hit && hit.ino === s.ino && s.size >= hit.readOffset && hit.readOffset > 0) {
      let fd = -1;
      try {
        fd = openSync(filePath, 'r');
        const checkLen = Math.min(ANCHOR_CHECK_BYTES, hit.anchor.length);
        let anchorOk = true;
        if (checkLen > 0) {
          const buf = Buffer.allocUnsafe(checkLen);
          const n = readSync(fd, buf, 0, checkLen, hit.readOffset - checkLen);
          anchorOk = n === checkLen && buf.equals(hit.anchor);
        }
        if (anchorOk) {
          const deltaLen = s.size - hit.readOffset;
          const slice = Buffer.allocUnsafe(deltaLen);
          let total = 0;
          while (total < deltaLen) {
            const n = readSync(fd, slice, total, deltaLen - total, hit.readOffset + total);
            if (n <= 0) break;
            total += n;
          }
          const str = slice.toString('utf-8', 0, total);
          const lastNl = slice.subarray(0, total).lastIndexOf(0x0a);
          const added = [];
          for (const line of str.split('\n')) {
            if (!line.trim()) continue;
            try {
              const m = JSON.parse(line);
              if (m && typeof m === 'object') added.push(m);
            } catch {}
          }
          const completeOffset = lastNl >= 0 ? hit.readOffset + lastNl + 1 : hit.readOffset;
          const nextAnchor = lastNl >= 0
            ? Buffer.from(slice.subarray(Math.max(0, lastNl + 1 - ANCHOR_CHECK_BYTES), lastNl + 1))
            : hit.anchor;
          const completeAdded = lastNl >= 0
            ? slice.toString('utf-8', 0, lastNl + 1).split('\n').reduce((acc, line) => {
                if (!line.trim()) return acc;
                try {
                  const m = JSON.parse(line);
                  if (m && typeof m === 'object') acc.push(m);
                } catch {}
                return acc;
              }, [])
            : [];
          const completeMsgs = completeAdded.length ? hit.completeMsgs.concat(completeAdded) : hit.completeMsgs;
          const msgs = added.length ? hit.completeMsgs.concat(added) : hit.completeMsgs;
          const entry = {
            key,
            msgs,
            completeMsgs,
            readOffset: completeOffset,
            anchor: nextAnchor,
            ...s
          };
          boardCache.set(filePath, entry);
          return entry;
        }
      } catch {
        // Fall through to full read
      } finally {
        if (fd >= 0) try { closeSync(fd); } catch {}
      }
    }

    let rawBuf;
    try {
      rawBuf = readFileSync(filePath);
    } catch {
      return { msgs: [], key: 'err', ...s };
    }
    const lastNl = rawBuf.lastIndexOf(0x0a);
    const readOffset = lastNl >= 0 ? lastNl + 1 : 0;
    const anchor = Buffer.from(rawBuf.subarray(Math.max(0, readOffset - ANCHOR_CHECK_BYTES), readOffset));
    const parseSlice = (str) => {
      const out = [];
      for (const line of str.split('\n')) {
        if (!line.trim()) continue;
        try {
          const m = JSON.parse(line);
          if (m && typeof m === 'object') out.push(m);
        } catch {}
      }
      return out;
    };
    const completeMsgs = readOffset > 0 ? parseSlice(rawBuf.toString('utf-8', 0, readOffset)) : [];
    const remMsgs = readOffset < rawBuf.length ? parseSlice(rawBuf.toString('utf-8', readOffset)) : [];
    const msgs = remMsgs.length ? completeMsgs.concat(remMsgs) : completeMsgs;
    const entry = { key, msgs, completeMsgs, readOffset, anchor, ...s };
    boardCache.set(filePath, entry);
    if (boardCache.size > 128) boardCache.delete(boardCache.keys().next().value);
    return entry;
  }

  function parseRoster(text) {
    try {
      const r = JSON.parse(text || '');
      if (!r || typeof r !== 'object') return null;
      return {
        title: typeof r.title === 'string' ? r.title : '',
        members: r.members && typeof r.members === 'object' ? r.members : {}
      };
    } catch {
      return null;
    }
  }

  function summarizeTranscript(brainDir, convId) {
    if (!brainDir || !convId || !ID_RE.test(convId)) {
      return { key: 'none', summary: null };
    }
    const p = transcriptPathOf(brainDir, convId);
    const s = statOf(p);
    if (s.size < 0) {
      transcriptCache.delete(p);
      return { key: 'missing', summary: null };
    }
    const key = `${s.mtime}:${s.size}:${s.ino}`;
    const hit = transcriptCache.get(p);
    if (hit && hit.key === key) return hit;
    const tail = readTailLines(p, TRANSCRIPT_TAIL_BYTES);
    const summary = summarizeTranscriptLines(tail.lines, tail.mtime, tail.isPartial);
    const entry = { key, summary };
    transcriptCache.set(p, entry);
    if (transcriptCache.size > 512) transcriptCache.delete(transcriptCache.keys().next().value);
    return entry;
  }

  function scanSwarms(force = false) {
    const now = Date.now();
    if (!force && now - scanState.builtAt < ROSTER_SCAN_TTL_MS) return scanState.list;
    const seen = new Set();
    const list = [];
    for (const brainDir of activeBrainDirs()) {
      for (const id of safeReaddir(brainDir)) {
        if (seen.has(id) || !ID_RE.test(id)) continue;
        if (existsSync(join(swarmDirOf(brainDir, id), 'members.json'))) {
          seen.add(id);
          list.push({ brainDir, id });
        }
      }
    }
    scanState = { builtAt: now, list };
    return list;
  }

  function resolveOne(convId) {
    if (!convId || !ID_RE.test(convId)) return null;
    for (const brainDir of activeBrainDirs()) {
      const mPath = join(swarmDirOf(brainDir, convId), 'members.json');
      if (existsSync(mPath)) {
        const roster = parseRoster(readCachedText(mPath).text);
        const member = Object.entries(roster?.members || {}).find(([, m]) => m?.conversation_id === convId)?.[0] || 'coordinator';
        return { brainDir, swarmId: convId, member };
      }
    }
    for (const { brainDir, id } of scanSwarms()) {
      const roster = parseRoster(readCachedText(join(swarmDirOf(brainDir, id), 'members.json')).text);
      const member = Object.entries(roster?.members || {}).find(([, m]) => m?.conversation_id === convId)?.[0] || null;
      if (member) return { brainDir, swarmId: id, member };
    }
    return null;
  }

  function resolveForChat(chatOrIds) {
    const candidates = [];
    if (typeof chatOrIds === 'string') {
      candidates.push(chatOrIds);
    } else if (Array.isArray(chatOrIds)) {
      candidates.push(...chatOrIds);
    } else if (chatOrIds && typeof chatOrIds === 'object') {
      if (chatOrIds.remote) candidates.push(chatOrIds.remote);
      if (chatOrIds.previousRemote) candidates.push(chatOrIds.previousRemote);
      if (Array.isArray(chatOrIds.previousRemotes)) {
        for (let i = chatOrIds.previousRemotes.length - 1; i >= 0; i--) {
          candidates.push(chatOrIds.previousRemotes[i]);
        }
      }
    }
    for (const id of candidates) {
      const hit = resolveOne(id);
      if (hit) return { ...hit, conversationId: id };
    }
    return { brainDir: null, swarmId: null, member: null, conversationId: candidates[0] || null };
  }

  function readNarratorView(brainDir, swarmId, dir, narratorMember) {
    let vdir = dir;
    let source = 'swarm';
    let jf = readCachedText(join(dir, 'view.json'), VIEW_MAX_BYTES);
    const conv = narratorMember?.conversation_id;
    if (jf.size < 0 && typeof conv === 'string' && ID_RE.test(conv)) {
      const alt = join(brainDir, conv, 'swarm_view');
      const altJson = readCachedText(join(alt, 'view.json'), VIEW_MAX_BYTES);
      if (altJson.size >= 0) {
        vdir = alt;
        source = 'narrator';
        jf = altJson;
      }
    }
    let json = null;
    let error = '';
    if (jf.size < 0) {
      viewCache.delete(swarmId);
    } else {
      const key = `${jf.mtime}:${jf.size}:${jf.ino}`;
      const cached = viewCache.get(swarmId);
      if (cached && cached.key === key) {
        json = cached.good;
        error = cached.error;
      } else {
        if (jf.tooLarge) {
          error = 'too_large';
        } else {
          try {
            const parsed = JSON.parse(jf.text ?? '');
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) json = parsed;
            else error = 'invalid';
          } catch {
            error = 'invalid';
          }
        }
        const good = json || cached?.good || null;
        viewCache.set(swarmId, { key, good, error });
        json = good;
      }
    }
    return {
      etag: `${vdir}|${jf.mtime}:${jf.size}:${jf.ino}`,
      rawJson: jf.text || '',
      view: {
        exists: jf.size >= 0,
        source,
        json,
        jsonMtime: jf.mtime > 0 ? jf.mtime : 0,
        jsonError: error
      }
    };
  }

  function buildSnapshot(brainDir, swarmId, me) {
    const dir = swarmDirOf(brainDir, swarmId);
    const membersFile = readCachedText(join(dir, 'members.json'));
    const roster = parseRoster(membersFile.text) || { title: '', members: {} };
    const board = readBoardMessages(join(dir, 'board.jsonl'));
    const rawMsgs = board.msgs;
    const head = rawMsgs.length ? Number(rawMsgs[rawMsgs.length - 1].seq) || rawMsgs.length : 0;
    const names = Object.keys(roster.members).filter((n) => roster.members[n] && typeof roster.members[n] === 'object');

    const channels = channelRegistry(rawMsgs);
    const hasAtChannel = channels.length > 0 && rawMsgs.some((m) => String(m.text ?? '').includes('@#'));
    let chanLookup = null;
    if (hasAtChannel) {
      const act = activeAt(channels, rawMsgs);
      const sets = new Map(names.map((n) => {
        const m = roster.members[n];
        const storedRole = typeof m.role === 'string' ? m.role : '';
        const cur = currentChannels(n, Array.isArray(m.channels) ? m.channels : null, rawMsgs);
        return [n, channelsAt(n, cur, rawMsgs).map((s) => effectiveChannels(storedRole, s, n))];
      }));
      chanLookup = (idx, text) => {
        const chans = channelMentions(text).filter((c) => c !== MAIN && act[idx]?.(c));
        if (!chans.length) return null;
        const targets = names.filter((n) => {
          const s = sets.get(n)[idx];
          return s.includes(ALL) || chans.some((c) => s.includes(c));
        });
        return { channels: chans, members: targets };
      };
    }

    const postStats = new Map();
    const edgeMap = new Map();
    const framesMap = new Map();
    const addEdge = (from, to, isViaAll) => {
      if (!from || !to || from === to) return;
      const k = `${from}\0${to}`;
      let e = edgeMap.get(k);
      if (!e) {
        e = { from, to, count: 0, direct: 0, viaAll: 0 };
        edgeMap.set(k, e);
      }
      e.count++;
      if (isViaAll) e.viaAll++;
      else e.direct++;
    };

    const messages = rawMsgs.map((m, idx) => {
      const seq = Number(m.seq) || idx + 1;
      const agent = String(m.agent ?? '');
      const text = String(m.text ?? '');
      const time = String(m.time ?? '');
      const ts = boardTimeMs(time);
      const ch = channelOf(m);
      const ctrl = controlOf(m);

      if (!ctrl && agent) {
        const prev = postStats.get(agent) || { posts: 0, lastPostSeq: 0, lastPostTime: '', lastPostTs: null, lastPostPreview: '' };
        prev.posts++;
        prev.lastPostSeq = seq;
        prev.lastPostTime = time;
        prev.lastPostTs = ts;
        prev.lastPostPreview = oneLine(text, 120);
        postStats.set(agent, prev);

        const who = roster.members[agent];
        if (who && who.role !== 'coordinator' && !isRoleWorker(agent, who)) {
          for (const g of text.matchAll(SHOT_RE)) {
            framesMap.delete(g[1]);
            framesMap.set(g[1], { path: g[1], seq, agent, caption: String(g[2] || '').slice(0, 80) });
          }
        }
      }

      const { mentions: directMentions, all } = ctrl ? { mentions: [], all: false } : mentionsOf(text, names);
      const chanAddressed = !ctrl && chanLookup ? chanLookup(idx, text) : null;
      const combinedMentions = chanAddressed
        ? [...new Set([...directMentions, ...chanAddressed.members])]
        : directMentions;

      if (!ctrl && agent && roster.members[agent] && !isRoleWorker(agent, roster.members[agent])) {
        if (all) {
          for (const target of names) {
            if (target !== agent && !isRoleWorker(target, roster.members[target])) {
              addEdge(agent, target, !combinedMentions.includes(target));
            }
          }
        } else {
          for (const target of combinedMentions) {
            if (!isRoleWorker(target, roster.members[target])) {
              addEdge(agent, target, false);
            }
          }
        }
      }

      return {
        seq,
        agent,
        text,
        time,
        ts,
        ...(ch !== MAIN ? { channel: ch } : {}),
        ...(ctrl ? { control: ctrl } : {}),
        mentions: combinedMentions,
        ...(chanAddressed ? { channelMentions: chanAddressed.channels } : {}),
        all
      };
    });

    const transcripts = new Map(names.map((n) => [n, summarizeTranscript(brainDir, roster.members[n]?.conversation_id)]));
    const trKeys = names.map((n) => `${n}:${transcripts.get(n).key}`).join(',');
    const narratorName = pickNarrator(roster);
    const vf = readNarratorView(brainDir, swarmId, dir, narratorName ? roster.members[narratorName] : null);
    const pf = readCachedText(join(dir, 'plan.json'), VIEW_MAX_BYTES);
    let plan = null;
    if (pf.size >= 0 && !pf.tooLarge) {
      try {
        const parsed = JSON.parse(pf.text ?? '');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) plan = parsed;
      } catch {}
    }

    const now = Date.now();
    const failures = new Map(names.map((n) => [n, stepFailure(transcripts.get(n).summary, now)]));
    const stuckKeys = names.map((n) => {
      const f = failures.get(n);
      const mt = transcripts.get(n).summary?.mtime || 0;
      return `${f ? f.kind : ''}${mt && now - mt > STUCK_MS ? 's' : ''}`;
    }).join(',');

    const members = names.map((name) => {
      const m = roster.members[name];
      const lastRead = Number(m.last_read_seq) || 0;
      const tr = transcripts.get(name).summary;
      const role = roleOf(name, m);
      let unread = Math.max(0, head - lastRead);
      let memberChannels = undefined;
      if (channels.length) {
        const storedRole = typeof m.role === 'string' ? m.role : '';
        const cur = currentChannels(name, Array.isArray(m.channels) ? m.channels : null, rawMsgs);
        unread = visibleUnread(name, storedRole, cur, rawMsgs, lastRead, channels);
        memberChannels = effectiveChannels(storedRole, cur, name).filter((c) => typeof c === 'string');
      }
      const pStat = postStats.get(name) || { posts: 0, lastPostSeq: 0, lastPostTime: '', lastPostTs: null, lastPostPreview: '' };
      return {
        name,
        conversation_id: m.conversation_id || '',
        model: m.model || '',
        role,
        wake_mode: m.wake_mode || '',
        status: statusOf(m, tr),
        wait_since: Number(m.wait_since) || 0,
        last_read_seq: lastRead,
        unread,
        killed: Boolean(m.killed),
        steps: tr?.steps || 0,
        activity: tr?.activity || '',
        activityKind: tr?.activityKind || '',
        replied: Boolean(tr?.replied),
        narrator: narratorRank(name, m) >= 0,
        roleWorker: isRoleWorker(name, m),
        failure: failures.get(name) || null,
        transcriptMtime: tr?.mtime || 0,
        ...(typeof m.workspace_mode === 'string' && m.workspace_mode ? { workspace_mode: m.workspace_mode } : {}),
        ...(typeof m.workspace === 'string' && m.workspace ? { workspace: m.workspace } : {}),
        ...(memberChannels ? { channels: memberChannels } : {}),
        ...pStat
      };
    });

    members.sort((a, b) =>
      (a.role === 'coordinator' ? 0 : 1) - (b.role === 'coordinator' ? 0 : 1) ||
      a.name.localeCompare(b.name)
    );

    const sysAttention = [];
    for (const m of members) {
      if (m.killed || m.narrator || m.roleWorker) continue;
      if (m.failure) {
        sysAttention.push({
          id: `sys-${m.name}-${m.failure.kind}`,
          kind: m.failure.kind,
          member: m.name,
          conversation_id: m.conversation_id,
          text: m.failure.kind === 'quota'
            ? `${m.name} 模型额度已耗尽（等待切换模型）`
            : `${m.name} 最近一步执行异常`,
          detail: m.failure.text
        });
      } else if (m.status === 'working' && m.transcriptMtime && now - m.transcriptMtime > STUCK_MS) {
        sysAttention.push({
          id: `sys-${m.name}-stuck`,
          kind: 'stuck',
          member: m.name,
          conversation_id: m.conversation_id,
          text: `${m.name} 超过 10 分钟无新进展且未进入待命`,
          detail: '',
          since: m.transcriptMtime
        });
      }
    }

    const taskMembers = members.filter((m) => !m.roleWorker);
    const workingCount = taskMembers.filter((m) => !m.killed && m.status === 'working').length;
    const waitingCount = taskMembers.filter((m) => !m.killed && m.status === 'waiting').length;
    const killedCount = members.filter((m) => m.killed).length;
    const nonControlMsgs = messages.filter((m) => !m.control);
    const lastMsg = nonControlMsgs.at(-1) || null;
    const viewAttentionCount = Array.isArray(vf.view?.json?.attention) ? vf.view.json.attention.length : 0;

    const title = roster.title || plan?.goal?.title || '蜂群协作';
    const summary = {
      active: true,
      swarmId,
      title,
      head,
      memberCount: taskMembers.filter((m) => !m.killed).length,
      totalMemberCount: members.length,
      workingCount,
      waitingCount,
      killedCount,
      postCount: nonControlMsgs.length,
      attentionCount: sysAttention.length + viewAttentionCount,
      lastPostSeq: lastMsg?.seq || 0,
      lastPostAgent: lastMsg?.agent || '',
      lastPostTime: lastMsg?.time || '',
      lastPostPreview: lastMsg ? oneLine(lastMsg.text, 90) : ''
    };

    const nm = narratorName ? members.find((m) => m.name === narratorName) : null;
    const narratorState = !nm ? 'absent' : nm.killed ? 'killed' : nm.failure ? 'paused' : (nm.status === 'waiting' ? 'waiting' : 'working');
    const etag = `${swarmId}|${me || ''}|${membersFile.mtime}:${membersFile.size}:${membersFile.ino}|${board.key}|${title}|${trKeys}|${vf.etag}|${pf.mtime}:${pf.size}:${pf.ino}|${stuckKeys}`;

    return {
      id: swarmId,
      swarm: swarmId,
      member: me || null,
      title,
      dir,
      etag,
      head,
      summary,
      members,
      messages,
      ...(channels.length ? { channels } : {}),
      edges: [...edgeMap.values()],
      narrator: nm ? {
        name: nm.name,
        conversation_id: nm.conversation_id,
        state: narratorState,
        reason: nm.failure?.kind || '',
        detail: nm.failure?.text || '',
        last_read_seq: nm.last_read_seq
      } : null,
      narratorState,
      view: vf.view,
      ...(plan ? { plan } : {}),
      frames: [...framesMap.values()].slice(-MAX_POSTED_FRAMES),
      systemAttention: sysAttention,
      _rawMeta: { dir, membersText: membersFile.text || '', viewText: vf.rawJson, planText: pf.text || '' }
    };
  }

  function getSummaryForChat(chatOrIds) {
    const resolved = resolveForChat(chatOrIds);
    if (!resolved.swarmId) return null;
    const snap = buildSnapshot(resolved.brainDir, resolved.swarmId, resolved.member);
    return { ...snap.summary, etag: snap.etag };
  }

  function getSnapshotForChat(chatOrIds, query = {}) {
    const resolved = resolveForChat(chatOrIds);
    if (!resolved.swarmId) {
      return { conversationId: resolved.conversationId, swarm: null, member: null, summary: null };
    }
    const snap = buildSnapshot(resolved.brainDir, resolved.swarmId, resolved.member);
    if (query.etag && query.etag === snap.etag) {
      return {
        conversationId: resolved.conversationId,
        swarm: resolved.swarmId,
        member: resolved.member,
        unchanged: true,
        etag: snap.etag,
        summary: snap.summary
      };
    }
    const includeRaw = query.includeRaw === '1' || query.includeRaw === 'true';
    const { _rawMeta, ...publicSnap } = snap;
    if (includeRaw) {
      let boardRaw = '';
      try { boardRaw = readFileSync(join(_rawMeta.dir, 'board.jsonl'), 'utf-8'); } catch {}
      publicSnap.raw = {
        members: _rawMeta.membersText,
        board: boardRaw,
        plan: _rawMeta.planText,
        view: _rawMeta.viewText
      };
    }
    return {
      conversationId: resolved.conversationId,
      ...publicSnap
    };
  }

  function getMemberTranscriptForChat(chatOrIds, memberName, { limit = 80 } = {}) {
    const resolved = resolveForChat(chatOrIds);
    if (!resolved.swarmId) return null;
    const roster = parseRoster(readCachedText(join(swarmDirOf(resolved.brainDir, resolved.swarmId), 'members.json')).text);
    const m = roster?.members?.[memberName];
    if (!m || typeof m !== 'object') return null;
    const convId = m.conversation_id;
    if (!convId || !ID_RE.test(convId)) {
      return { name: memberName, role: roleOf(memberName, m), model: m.model || '', entries: [], truncated: false };
    }
    const p = transcriptPathOf(resolved.brainDir, convId);
    const tail = readTailLines(p, 512 * 1024);
    const parsedSteps = [];
    for (const line of tail.lines) {
      let step;
      try { step = JSON.parse(line); } catch { continue; }
      if (!step || typeof step !== 'object') continue;
      if (step.type === 'USER_INPUT') {
        const content = String(step.content || step.user_input || step.text || '').trim();
        if (content) {
          parsedSteps.push({
            stepIndex: step.step_index ?? parsedSteps.length,
            kind: 'user',
            text: content.slice(0, 6000)
          });
        }
      } else if (step.type === 'PLANNER_RESPONSE') {
        const thinking = typeof step.thinking === 'string' ? step.thinking.trim().slice(0, 3000) : '';
        const text = typeof step.content === 'string' ? step.content.trim().slice(0, 8000) : '';
        const calls = (Array.isArray(step.tool_calls) ? step.tool_calls : []).map((tc) => ({
          name: String(tc?.name || 'tool'),
          summary: describeToolCall(tc) || String(tc?.name || '')
        }));
        if (thinking || text || calls.length) {
          parsedSteps.push({
            stepIndex: step.step_index ?? parsedSteps.length,
            kind: 'assistant',
            thinking,
            text,
            toolCalls: calls
          });
        }
      } else if (step.type === 'ERROR_MESSAGE' || step.status === 'ERROR') {
        const errText = oneLine(step.error || step.content || '步骤执行出错', 600);
        parsedSteps.push({
          stepIndex: step.step_index ?? parsedSteps.length,
          kind: 'error',
          error: errText
        });
      }
    }
    const maxItems = Math.max(10, Math.min(200, Number(limit) || 80));
    const truncated = parsedSteps.length > maxItems || tail.isPartial;
    return {
      name: memberName,
      conversationId: convId,
      role: roleOf(memberName, m),
      model: m.model || '',
      killed: Boolean(m.killed),
      entries: parsedSteps.slice(-maxItems),
      truncated
    };
  }

  function resolveFrameFile(chatOrIds, targetPath) {
    const resolved = resolveForChat(chatOrIds);
    if (!resolved.swarmId || !targetPath) return null;
    const snap = buildSnapshot(resolved.brainDir, resolved.swarmId, resolved.member);
    const viewFrames = Array.isArray(snap.view?.json?.reel?.frames) ? snap.view.json.reel.frames : [];
    const listed = viewFrames.some((f) => f && f.path === targetPath) ||
      snap.frames.some((f) => f && f.path === targetPath);
    if (!listed) return null;
    const extMatch = String(targetPath).match(/\.(png|jpe?g|webp)$/i);
    if (!extMatch) return null;
    const mimeMap = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
    const mime = mimeMap[extMatch[1].toLowerCase()];
    const real = canonicalBrainFile(targetPath, resolved.brainDir);
    if (!real) return null;
    try {
      const st = statSync(real);
      if (!st.isFile() || st.size > 8 * 1024 * 1024) return null;
      return { path: real, mime, size: st.size };
    } catch {
      return null;
    }
  }

  function isSessionTurnEnded(sessionId) {
    if (!sessionId || !ID_RE.test(sessionId)) return false;
    for (const brainDir of activeBrainDirs()) {
      const p = transcriptPathOf(brainDir, sessionId);
      if (!existsSync(p)) continue;
      const tail = readTailLines(p, 128 * 1024);
      if (tail.lines.length) return turnEndedFromLines(tail.lines);
    }
    return false;
  }

  return {
    resolveForChat,
    getSummaryForChat,
    getSnapshotForChat,
    getMemberTranscriptForChat,
    resolveFrameFile,
    isSessionTurnEnded
  };
}
