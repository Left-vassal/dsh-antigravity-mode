/**
 * Read-only Artifacts & Subagents runtime for Antigravity 2.0 Overview Parity.
 *
 * Scans <brainDir>/<sessionId>/ for user-facing artifacts (Markdown, HTML widgets,
 * images, JSON/text reports) and parses .system_generated/logs/transcript.jsonl
 * to discover invoked subagents and their live child transcripts.
 *
 * Zero side effects: never writes or mutates agent brain directories.
 */
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative } from 'node:path';

const SAFE_ID_RE = /^[a-f0-9-]{8,}$/i;
const IGNORED_ENTRIES = new Set(['.system_generated', '.user_uploaded', 'scratch', '.DS_Store']);

const MIME_BY_EXT = new Map([
  ['.md', 'text/markdown; charset=utf-8'],
  ['.markdown', 'text/markdown; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.htm', 'text/html; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.pdf', 'application/pdf'],
  ['.json', 'application/json; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.csv', 'text/csv; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8']
]);

function classifyArtifactKind(ext) {
  if (ext === '.md' || ext === '.markdown') return 'markdown';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (['.json', '.txt', '.csv', '.js', '.ts', '.py', '.css', '.yml', '.yaml', '.xml', '.log'].includes(ext)) return 'text';
  return 'binary';
}

function candidateSessionIds(chat) {
  const out = [];
  const seen = new Set();
  const push = (id) => {
    if (typeof id === 'string' && SAFE_ID_RE.test(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  push(chat?.remote);
  push(chat?.previousRemote);
  if (Array.isArray(chat?.previousRemotes)) {
    for (let i = chat.previousRemotes.length - 1; i >= 0; i--) push(chat.previousRemotes[i]);
  }
  return out;
}

function findBrainSessionDir(brainDirs, sessionId) {
  if (!sessionId || !SAFE_ID_RE.test(sessionId)) return null;
  for (const base of brainDirs) {
    if (!base) continue;
    const candidate = join(base, sessionId);
    try {
      if (statSync(candidate, { throwIfNoEntry: false })?.isDirectory()) {
        return realpathSync(candidate);
      }
    } catch {}
  }
  return null;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function collectArtifactsInDir(rootDir, currentDir, out, depth = 0) {
  if (depth > 3 || out.length >= 80) return;
  let entries;
  try { entries = readdirSync(currentDir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= 80) break;
    if (e.name.startsWith('.') || IGNORED_ENTRIES.has(e.name)) continue;
    if (e.name.endsWith('.metadata.json') || /\.resolved(?:\.\d+)?$/i.test(e.name)) continue;
    const full = join(currentDir, e.name);
    if (e.isDirectory()) {
      collectArtifactsInDir(rootDir, full, out, depth + 1);
      continue;
    }
    if (!e.isFile()) continue;
    const st = statSync(full, { throwIfNoEntry: false });
    if (!st) continue;
    const rel = relative(rootDir, full).replace(/\\/g, '/');
    const ext = extname(e.name).toLowerCase();
    const meta = readJsonSafe(full + '.metadata.json');
    if (meta && meta.UserFacing === false) continue;
    out.push({
      name: e.name,
      path: rel,
      absPath: full,
      ext: ext.slice(1),
      kind: classifyArtifactKind(ext),
      mime: MIME_BY_EXT.get(ext) || 'application/octet-stream',
      size: st.size,
      mtime: Math.round(st.mtimeMs),
      summary: typeof meta?.Summary === 'string' ? meta.Summary.trim().slice(0, 260) : '',
      artifactType: typeof meta?.ArtifactType === 'string' ? meta.ArtifactType : ''
    });
  }
}

function readTranscriptTailLines(sessionDir, maxBytes = 512 * 1024) {
  const filePath = join(sessionDir, '.system_generated/logs/transcript.jsonl');
  try {
    const st = statSync(filePath, { throwIfNoEntry: false });
    if (!st?.isFile() || st.size === 0) return [];
    let slice = '';
    if (st.size <= maxBytes) {
      slice = readFileSync(filePath, 'utf8');
    } else {
      const readLen = maxBytes;
      const buf = Buffer.allocUnsafe(readLen);
      const fd = openSync(filePath, 'r');
      try {
        const bytesRead = readSync(fd, buf, 0, readLen, st.size - readLen);
        slice = buf.subarray(0, bytesRead).toString('utf8');
      } finally {
        closeSync(fd);
      }
      const firstNl = slice.indexOf('\n');
      slice = firstNl >= 0 ? slice.slice(firstNl + 1) : '';
    }
    return slice.split(/\r?\n/);
  } catch {
    return [];
  }
}

function readTranscriptLines(sessionDir, maxBytes = 512 * 1024) {
  const lines = readTranscriptTailLines(sessionDir, maxBytes);
  const parsed = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try { parsed.push(JSON.parse(trimmed)); } catch {}
  }
  return parsed;
}

function summarizeChildTranscript(brainDirs, childId) {
  const dir = findBrainSessionDir(brainDirs, childId);
  if (!dir) return { exists: false, stepCount: 0, status: 'unknown', lastText: '', updatedAt: 0 };
  const logPath = join(dir, '.system_generated/logs/transcript.jsonl');
  const st = statSync(logPath, { throwIfNoEntry: false });
  const entries = readTranscriptLines(dir, 256 * 1024);
  let lastText = '';
  let lastStatus = 'running';
  for (let i = entries.length - 1; i >= 0; i--) {
    const ev = entries[i];
    if (!lastText && typeof ev.content === 'string' && ev.content.trim()) {
      lastText = ev.content.trim().replace(/\s+/g, ' ').slice(0, 180);
    }
    if (ev.status) {
      lastStatus = String(ev.status).toLowerCase();
      break;
    }
  }
  const mtime = st ? Math.round(st.mtimeMs) : 0;
  const recent = mtime && (Date.now() - mtime < 15000);
  const status = recent && lastStatus !== 'done' ? 'running' : (lastStatus === 'error' ? 'error' : 'done');
  return {
    exists: true,
    stepCount: entries.length,
    status,
    lastText,
    updatedAt: mtime
  };
}

function discoverSubagents(brainDirs, sessionDir) {
  const rawLines = readTranscriptTailLines(sessionDir, 1024 * 1024);
  const byId = new Map();
  for (const rawLine of rawLines) {
    if (!rawLine || !rawLine.includes('invoke_subagent')) continue;
    let ev = null;
    try { ev = JSON.parse(rawLine); } catch { continue; }
    const content = typeof ev.content === 'string' ? ev.content : '';
    const args = ev.args && typeof ev.args === 'object' ? ev.args : null;
    const idMatch = content.match(/conversationId["':=\s]+([a-f0-9-]{8,})/i)
      || rawLine.match(/conversationId\\?"?\s*[:=]\s*\\?"?([a-f0-9-]{8,})/i);
    const childId = idMatch?.[1] || '';
    if (!childId || !SAFE_ID_RE.test(childId)) continue;
    const prev = byId.get(childId) || {
      id: childId,
      role: '',
      typeName: '',
      prompt: '',
      createdAt: ev.created_at || ''
    };
    if (args?.Role) prev.role = String(args.Role);
    if (args?.TypeName) prev.typeName = String(args.TypeName);
    if (args?.Prompt) prev.prompt = String(args.Prompt).slice(0, 220);
    if (!prev.role) {
      const rm = rawLine.match(/"Role"\s*:\s*"([^"]{1,80})"/);
      if (rm) prev.role = rm[1];
    }
    if (!prev.typeName) {
      const tm = rawLine.match(/"TypeName"\s*:\s*"([^"]{1,40})"/);
      if (tm) prev.typeName = tm[1];
    }
    byId.set(childId, prev);
  }
  const list = [];
  for (const item of byId.values()) {
    const summary = summarizeChildTranscript(brainDirs, item.id);
    list.push({
      id: item.id,
      role: item.role || item.typeName || '子代理',
      typeName: item.typeName || 'subagent',
      prompt: item.prompt || '',
      createdAt: item.createdAt,
      status: summary.status,
      stepCount: summary.stepCount,
      lastText: summary.lastText,
      updatedAt: summary.updatedAt
    });
  }
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return list;
}

export function createArtifactsRuntime({ getBrainDirs }) {
  const brainDirs = () => (typeof getBrainDirs === 'function' ? getBrainDirs() : []).filter(Boolean);

  function resolveSession(chat) {
    const dirs = brainDirs();
    for (const sid of candidateSessionIds(chat)) {
      const dir = findBrainSessionDir(dirs, sid);
      if (dir) return { sessionId: sid, dir, dirs };
    }
    return { sessionId: candidateSessionIds(chat)[0] || '', dir: null, dirs };
  }

  function getOverviewForChat(chat) {
    const { sessionId, dir, dirs } = resolveSession(chat);
    if (!dir) {
      return { sessionId, brainDir: '', artifacts: [], subagents: [] };
    }
    const artifacts = [];
    collectArtifactsInDir(dir, dir, artifacts, 0);
    artifacts.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    const subagents = discoverSubagents(dirs, dir);
    return {
      sessionId,
      brainDir: dir,
      artifacts,
      subagents
    };
  }

  function resolveArtifactTarget(chat, rawPath) {
    const input = String(rawPath || '').trim();
    if (!input) return null;
    const dirs = brainDirs();
    // Allow either relative path inside this chat's brain dir OR absolute path inside any valid brainDir/<sessionId>
    const { dir: chatBrainDir } = resolveSession(chat);
    if (!isAbsolute(input)) {
      if (!chatBrainDir) return null;
      const cleaned = input.replace(/^\/+/, '');
      try {
        const target = realpathSync(join(chatBrainDir, cleaned));
        const rel = relative(chatBrainDir, target);
        if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
        if (!statSync(target, { throwIfNoEntry: false })?.isFile()) return null;
        return { absPath: target, relPath: rel.replace(/\\/g, '/') };
      } catch {
        return null;
      }
    }
    const stripped = input.startsWith('file://') ? decodeURIComponent(input.slice(7)) : input;
    try {
      const target = realpathSync(stripped);
      if (!statSync(target, { throwIfNoEntry: false })?.isFile()) return null;
      for (const bDir of dirs) {
        if (!existsSync(bDir)) continue;
        const realBase = realpathSync(bDir);
        const rel = relative(realBase, target);
        if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
          return { absPath: target, relPath: basename(target) };
        }
      }
      // Also allow chat workspace files if explicitly embedded
      if (chat?.cwd && existsSync(chat.cwd)) {
        const realCwd = realpathSync(chat.cwd);
        const rel = relative(realCwd, target);
        if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
          return { absPath: target, relPath: rel.replace(/\\/g, '/') };
        }
      }
    } catch {}
    return null;
  }

  function readArtifactForChat(chat, rawPath) {
    const resolved = resolveArtifactTarget(chat, rawPath);
    if (!resolved) return null;
    const st = statSync(resolved.absPath, { throwIfNoEntry: false });
    if (!st?.isFile()) return null;
    const ext = extname(resolved.absPath).toLowerCase();
    const kind = classifyArtifactKind(ext);
    const mime = MIME_BY_EXT.get(ext) || 'application/octet-stream';
    const meta = readJsonSafe(resolved.absPath + '.metadata.json');
    let content = '';
    let truncated = false;
    if (['markdown', 'html', 'text'].includes(kind)) {
      const maxRead = 512 * 1024;
      const raw = readFileSync(resolved.absPath, 'utf8');
      if (raw.length > maxRead) {
        content = raw.slice(0, maxRead);
        truncated = true;
      } else {
        content = raw;
      }
    }
    return {
      name: basename(resolved.absPath),
      path: resolved.relPath,
      absPath: resolved.absPath,
      ext: ext.slice(1),
      kind,
      mime,
      size: st.size,
      mtime: Math.round(st.mtimeMs),
      summary: typeof meta?.Summary === 'string' ? meta.Summary.trim() : '',
      content,
      truncated
    };
  }

  function readSubagentTranscript(chat, childId, { limit = 60 } = {}) {
    if (!SAFE_ID_RE.test(String(childId || ''))) return null;
    const overview = getOverviewForChat(chat);
    const hit = overview.subagents.find(s => s.id === childId);
    if (!hit) return null;
    const dirs = brainDirs();
    const childDir = findBrainSessionDir(dirs, childId);
    if (!childDir) return { subagent: hit, entries: [] };
    const rawEntries = readTranscriptLines(childDir, 512 * 1024);
    const compact = rawEntries.slice(-Math.max(10, Math.min(200, limit))).map(ev => ({
      index: ev.step_index ?? 0,
      source: ev.source || '',
      type: ev.type || '',
      tool: ev.tool || '',
      status: ev.status || '',
      createdAt: ev.created_at || '',
      text: typeof ev.content === 'string' ? ev.content.slice(0, 1200) : ''
    }));
    return { subagent: hit, entries: compact };
  }

  return {
    getOverviewForChat,
    resolveArtifactTarget,
    readArtifactForChat,
    readSubagentTranscript
  };
}
