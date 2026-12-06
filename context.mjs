import { readdir, readFile, realpath, stat, mkdtemp, writeFile, open } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, dirname, relative, isAbsolute, basename, extname } from 'node:path';
import { homedir } from 'node:os';
import { CLI_APP_DIR, CLI_INSTALL_DIR, SKILLS_DIR } from './config.mjs';

const runExec = promisify(execFile);
const skills = SKILLS_DIR;
const antigravityBuiltinSkillsDir = join(CLI_APP_DIR, 'builtin/skills');
const defaultInstallDir = CLI_INSTALL_DIR;
const ignored = new Set(['node_modules', 'venv', '.venv', 'build', 'dist', '__pycache__', '.git']);

const SOURCE_LABELS = {
  personal: '个人',
  antigravity: '反重力官方',
  gpt: 'GPT官方'
};

export function classifySkillSource(resolvedPath = '', isAntigravityBuiltin = false) {
  const p = String(resolvedPath || '');
  if (
    isAntigravityBuiltin ||
    p.includes('/antigravity-cli/builtin/') ||
    p.includes('/AI Workbench/CLI/antigravity-cli/builtin/')
  ) {
    return { source: 'antigravity', sourceLabel: SOURCE_LABELS.antigravity };
  }
  if (
    p.includes('/.codex/skills/.system/') ||
    p.includes('/.codex/plugins/cache/openai-primary-runtime/') ||
    p.includes('/.codex/plugins/cache/openai-bundled/') ||
    p.includes('/.codex/plugins/cache/openai-official/')
  ) {
    return { source: 'gpt', sourceLabel: SOURCE_LABELS.gpt };
  }
  return { source: 'personal', sourceLabel: SOURCE_LABELS.personal };
}

export function classifyMcpSource(id = '', cfg = {}) {
  const name = String(id || '').trim();
  const cmd = String(cfg?.command || '');
  const args = Array.isArray(cfg?.args) ? cfg.args.map(a => String(a || '')) : [];
  const url = String(cfg?.url || cfg?.serverUrl || '');
  const joined = [cmd, ...args, url].join(' ');
  if (
    name === 'workbench_fast' ||
    name === 'workbench_chats' ||
    joined.includes('/antigravity-cli/builtin/') ||
    joined.includes('/antigravity-workbench/')
  ) {
    return { source: 'antigravity', sourceLabel: SOURCE_LABELS.antigravity };
  }
  if (
    joined.includes('/.codex/plugins/cache/openai-primary-runtime/') ||
    joined.includes('/.codex/plugins/cache/openai-bundled/') ||
    joined.includes('/.codex/plugins/cache/openai-official/') ||
    joined.includes('/.codex/skills/.system/')
  ) {
    return { source: 'gpt', sourceLabel: SOURCE_LABELS.gpt };
  }
  return { source: 'personal', sourceLabel: SOURCE_LABELS.personal };
}

const MCP_FALLBACK_META = {
  'chrome-devtools': {
    displayName: 'Chrome DevTools 调试',
    description: '连接本机 Chrome 检查网页、DOM 与网络请求'
  },
  'gemini-desktop': {
    displayName: 'Gemini 桌面端桥接',
    description: '通过辅助功能调用本机已登录 Gemini Desktop（消耗 Gemini 独立额度，支持对话、任务与额度查询）'
  }
};

let cachedMcpCatalog = null;
let cachedMcpCatalogAt = 0;

const IMAGE_MIMES = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['svg', 'image/svg+xml']
]);

let cachedCatalog = null;
let cachedCatalogAt = 0;

export async function skillNames() {
  try {
    return (await readdir(skills, { withFileTypes: true }))
      .filter(e => !e.name.startsWith('.') && (e.isDirectory() || e.isSymbolicLink()))
      .map(e => e.name)
      .sort();
  } catch {
    return [];
  }
}

async function readHead(filePath, maxBytes = 4096) {
  const fh = await open(filePath, 'r');
  try {
    const buf = Buffer.alloc(maxBytes);
    const { bytesRead } = await fh.read(buf, 0, maxBytes, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await fh.close();
  }
}

function parseSkillDescription(head) {
  const fm = head.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (fm) {
    const yaml = fm[1];
    const lines = yaml.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^description\s*:\s*(.*)$/);
      if (!m) continue;
      let val = m[1].trim();
      if (val === '|' || val === '>' || val === '|-' || val === '>-') {
        const collected = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (/^\s+/.test(lines[j])) collected.push(lines[j].trim());
          else if (!lines[j].trim()) continue;
          else break;
        }
        return collected.join(' ').trim().slice(0, 220);
      }
      val = val.replace(/^(['"])(.*)\1$/, '$2').trim();
      if (val) return val.slice(0, 220);
    }
  }
  const body = fm ? head.slice(fm[0].length) : head;
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('---')) continue;
    return trimmed.slice(0, 220);
  }
  return '';
}

async function antigravityBuiltinSkillNames() {
  try {
    return (await readdir(antigravityBuiltinSkillsDir, { withFileTypes: true }))
      .filter(e => !e.name.startsWith('.') && (e.isDirectory() || e.isSymbolicLink()))
      .map(e => e.name)
      .sort();
  } catch {
    return [];
  }
}

export async function skillCatalog() {
  const now = Date.now();
  if (cachedCatalog && now - cachedCatalogAt < 30000) return cachedCatalog;
  const names = await skillNames();
  const seen = new Set(names);
  const userItems = await Promise.all(names.map(async (name) => {
    let description = '';
    let resolvedPath = '';
    try {
      let folder = join(skills, name);
      try { folder = await realpath(join(folder, 'origin')); } catch {
        try { folder = await realpath(folder); } catch {}
      }
      resolvedPath = folder;
      const skillFile = await realpath(join(folder, 'SKILL.md'));
      resolvedPath = skillFile;
      // Avoid opening iCloud Mobile Documents targets during catalog scan so FileProvider never stalls Node's fs threadpool.
      if (!skillFile.includes('/Library/Mobile Documents/')) {
        const st = await stat(skillFile);
        if (st.isFile() && (st.size === 0 || st.blocks > 0)) {
          const head = await readHead(skillFile, 4096);
          description = parseSkillDescription(head);
        }
      }
    } catch {}
    const { source, sourceLabel } = classifySkillSource(resolvedPath, false);
    return { name, description, source, sourceLabel };
  }));

  const agyNames = (await antigravityBuiltinSkillNames()).filter(n => !seen.has(n));
  const agyItems = (await Promise.all(agyNames.map(async (name) => {
    let description = '';
    try {
      const skillFile = await realpath(join(antigravityBuiltinSkillsDir, name, 'SKILL.md'));
      const st = await stat(skillFile);
      if (!st.isFile()) return null;
      const head = await readHead(skillFile, 4096);
      description = parseSkillDescription(head);
    } catch {
      return null;
    }
    return {
      name,
      description,
      source: 'antigravity',
      sourceLabel: SOURCE_LABELS.antigravity,
      builtinSkill: true
    };
  }))).filter(Boolean);

  const items = [...userItems, ...agyItems].sort((a, b) => a.name.localeCompare(b.name));
  cachedCatalog = items;
  cachedCatalogAt = now;
  return items;
}

export function invalidateMcpCatalogCache() {
  cachedMcpCatalog = null;
  cachedMcpCatalogAt = 0;
}

export async function readSkillDetail(name) {
  const safeName = String(name || '').trim();
  if (!safeName || safeName.startsWith('.') || /[\/\\]/.test(safeName)) {
    throw Error('无效的技能名称。');
  }
  const names = await skillNames();
  let folder = '';
  let isAgyBuiltin = false;
  if (names.includes(safeName)) {
    folder = join(skills, safeName);
    try { folder = await realpath(join(folder, 'origin')); } catch {}
  } else {
    const agyNames = await antigravityBuiltinSkillNames();
    if (!agyNames.includes(safeName)) throw Error(`找不到技能：${safeName}`);
    folder = join(antigravityBuiltinSkillsDir, safeName);
    isAgyBuiltin = true;
  }
  const skillFile = await realpath(join(folder, 'SKILL.md'));
  const content = await readFile(skillFile, 'utf8');
  const { source, sourceLabel } = classifySkillSource(skillFile, isAgyBuiltin);
  return { name: safeName, path: skillFile, source, sourceLabel, content: content.slice(0, 60000), truncated: content.length > 60000 };
}

export async function mcpCatalog(installDir = defaultInstallDir) {
  const now = Date.now();
  if (cachedMcpCatalog && now - cachedMcpCatalogAt < 30000) return cachedMcpCatalog;
  let servers = {};
  const cfgPath = process.env.WORKBENCH_MCP_CONFIG || join(installDir, 'profile/.agents/mcp_config.json');
  try {
    const raw = await readFile(cfgPath, 'utf8');
    servers = JSON.parse(raw)?.mcpServers || {};
  } catch {
    return [];
  }
  const items = await Promise.all(Object.entries(servers).map(async ([id, cfg]) => {
    const fallback = MCP_FALLBACK_META[id] || {};
    let displayName = fallback.displayName || '';
    let description = fallback.description || '';
    try {
      const args = Array.isArray(cfg?.args) ? cfg.args : [];
      const mcpJsonPath = args.find(a => typeof a === 'string' && a.endsWith('/.mcp.json'));
      if (mcpJsonPath) {
        const pluginJsonPath = join(dirname(mcpJsonPath), '.codex-plugin/plugin.json');
        const plugin = JSON.parse(await readFile(pluginJsonPath, 'utf8'));
        const iface = plugin?.interface || {};
        displayName = String(iface.displayName || plugin?.name || displayName).trim();
        description = String(iface.shortDescription || plugin?.description || description).trim();
      }
    } catch {}
    const url = typeof cfg?.url === 'string' ? cfg.url : (typeof cfg?.serverUrl === 'string' ? cfg.serverUrl : '');
    const { source, sourceLabel } = classifyMcpSource(id, cfg);
    return {
      id,
      displayName,
      description,
      source,
      sourceLabel,
      enabled: cfg?.disabled !== true,
      transport: url ? 'http' : 'stdio',
      command: typeof cfg?.command === 'string' ? cfg.command : '',
      url,
      timeoutSeconds: Number(cfg?.timeoutSeconds) || 0
    };
  }));
  cachedMcpCatalog = items;
  cachedMcpCatalogAt = now;
  return items;
}

const INTERNAL_ARCHIVE_DIR = '对话记录';
const UUID_ARCHIVE_MD_RE = /(?:^|\/)对话记录\/[a-f0-9-]{32,}\.md$/i;

export async function directories(cwd) {
  const dirs = [], queue = [''];
  for (let i = 0; i < queue.length && i < 200 && dirs.length < 300; i++) {
    const dir = queue[i];
    for (const e of await readdir(join(cwd, dir), { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || ignored.has(e.name) || e.name === INTERNAL_ARCHIVE_DIR || e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        const p = join(dir, e.name);
        dirs.push(p);
        queue.push(p);
      }
    }
  }
  return dirs.sort();
}

export async function files(cwd) {
  const paths = [], queue = [''];
  for (let i = 0; i < queue.length && i < 400 && paths.length < 2500; i++) {
    const dir = queue[i];
    for (const e of await readdir(join(cwd, dir), { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || ignored.has(e.name) || e.isSymbolicLink()) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === INTERNAL_ARCHIVE_DIR) continue;
        queue.push(path);
      } else if (e.isFile() && paths.length < 2500) {
        if (UUID_ARCHIVE_MD_RE.test(path)) continue;
        paths.push(path);
      }
    }
  }
  return paths.sort();
}

function expandHome(rawPath) {
  if (rawPath === '~') return homedir();
  if (rawPath.startsWith('~/')) return join(homedir(), rawPath.slice(2));
  return rawPath;
}

export async function resolveInsideWorkspace(cwd, relPath = '', allowRoot = false) {
  const root = await realpath(cwd);
  const cleaned = String(relPath || '').replace(/^\/+/, '');
  if (!cleaned) {
    if (allowRoot) return { root, target: root, rel: '' };
    throw Error('请选择工作区内的文件或目录。');
  }
  const target = await realpath(join(root, cleaned));
  const rel = relative(root, target);
  if (rel.startsWith('..') || isAbsolute(rel) || (!allowRoot && !rel)) {
    throw Error('路径超出了当前工作区。');
  }
  return { root, target, rel };
}

function tryDecodePercentPath(p) {
  if (!p || !/%[0-9a-fA-F]{2}/.test(p)) return p;
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

export async function resolvePreviewOrOpenPath(cwd, rawPath, allowRoot = false) {
  let input = String(rawPath || '').trim();
  if (/^file:\/\//i.test(input)) input = input.replace(/^file:\/\//i, '');
  if (!input) {
    if (allowRoot) {
      const r = await resolveInsideWorkspace(cwd, '', true);
      return { ...r, absPath: r.target, outsideWorkspace: false };
    }
    throw Error('请选择要查看的文件或目录。');
  }
  const expanded = expandHome(input);
  if (isAbsolute(expanded)) {
    const root = await realpath(cwd);
    let target;
    try {
      target = await realpath(expanded);
    } catch (err) {
      const decoded = tryDecodePercentPath(expanded);
      if (err?.code === 'ENOENT' && decoded !== expanded) {
        target = await realpath(decoded);
      } else {
        throw err;
      }
    }
    const rel = relative(root, target);
    const inside = !rel.startsWith('..') && !isAbsolute(rel);
    return {
      root,
      target,
      rel: inside ? (rel || '.') : target,
      absPath: target,
      outsideWorkspace: !inside
    };
  }
  let r;
  try {
    r = await resolveInsideWorkspace(cwd, input, allowRoot);
  } catch (err) {
    const decoded = tryDecodePercentPath(input);
    if (err?.code === 'ENOENT' && decoded !== input) {
      r = await resolveInsideWorkspace(cwd, decoded, allowRoot);
    } else {
      throw err;
    }
  }
  return { ...r, absPath: r.target, outsideWorkspace: false };
}

export async function listTree(cwd, relDir = '', showHidden = false) {
  const { root, target, rel } = await resolveInsideWorkspace(cwd, relDir, true);
  const targetStat = await stat(target);
  if (!targetStat.isDirectory()) throw Error('目标路径不是目录。');
  const rawEntries = await readdir(target, { withFileTypes: true });
  const filtered = rawEntries.filter((e) => {
    if (e.name === '.DS_Store') return false;
    if (!showHidden && (e.name.startsWith('.') || ignored.has(e.name))) return false;
    return true;
  });

  const enriched = [];
  const BATCH_SIZE = 16;
  for (let i = 0; i < filtered.length && enriched.length < 500; i += BATCH_SIZE) {
    const slice = filtered.slice(i, i + BATCH_SIZE);
    const resolvedBatch = await Promise.all(slice.map(async (e) => {
      const full = join(target, e.name);
      try {
        const resolved = e.isSymbolicLink() ? await realpath(full) : full;
        const rRel = relative(root, resolved);
        if (rRel.startsWith('..') || isAbsolute(rRel)) return null;
        const st = await stat(resolved);
        const isDir = st.isDirectory();
        const entryRel = relative(root, full);
        const ext = isDir ? '' : extname(e.name).toLowerCase().slice(1);
        return { name: e.name, path: entryRel, isDir, size: st.size, ext, mtime: Math.round(st.mtimeMs) };
      } catch {
        return null;
      }
    }));
    for (const item of resolvedBatch) {
      if (!item) continue;
      enriched.push(item);
      if (enriched.length >= 500) break;
    }
  }

  enriched.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
  });

  return { dir: rel, entries: enriched, truncated: filtered.length > 500 };
}

export async function readWorkspaceFile(cwd, relPath) {
  const { target, rel, outsideWorkspace } = await resolvePreviewOrOpenPath(cwd, relPath, false);
  const meta = await stat(target);
  if (meta.isDirectory()) {
    const rawEntries = await readdir(target, { withFileTypes: true });
    const filtered = rawEntries.filter(e => e.name !== '.DS_Store');
    const entries = [];
    for (const e of filtered) {
      if (entries.length >= 200) break;
      const full = join(target, e.name);
      let isDir = e.isDirectory();
      let size = 0;
      try {
        const st = await stat(full);
        isDir = st.isDirectory();
        size = st.size;
      } catch {
        continue;
      }
      const entryPath = outsideWorkspace ? full : (rel === '.' ? e.name : join(rel, e.name));
      entries.push({
        name: e.name,
        path: entryPath,
        absPath: full,
        isDir,
        size,
        ext: isDir ? '' : extname(e.name).toLowerCase().slice(1)
      });
    }
    entries.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
    });
    return {
      kind: 'directory',
      path: rel,
      absPath: target,
      outsideWorkspace,
      entries,
      truncated: filtered.length > 200
    };
  }
  if (!meta.isFile()) throw Error('只能预览普通文件或目录。');
  const ext = extname(target).toLowerCase().slice(1);
  const imageMime = IMAGE_MIMES.get(ext);
  if (imageMime && meta.size <= 4 * 1024 * 1024) {
    const buf = await readFile(target);
    let svgText;
    if (ext === 'svg' && meta.size <= 512000 && !buf.includes(0)) {
      try { svgText = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch {}
    }
    return {
      kind: 'image',
      mime: imageMime,
      dataUrl: `data:${imageMime};base64,${buf.toString('base64')}`,
      ...(svgText !== undefined ? { content: svgText } : {}),
      size: meta.size,
      ext,
      path: rel,
      absPath: target,
      outsideWorkspace
    };
  }
  if (meta.size <= 512000) {
    const buf = await readFile(target);
    if (!buf.includes(0)) {
      try {
        const content = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        const lineCount = content ? content.split(/\r?\n/).length : 0;
        return { kind: 'text', content, ext, size: meta.size, lineCount, path: rel, absPath: target, outsideWorkspace };
      } catch {}
    }
  }
  return { kind: 'binary', size: meta.size, ext, path: rel, absPath: target, outsideWorkspace };
}

function parseNumstatZ(output, map) {
  const tokens = output.split('\0').filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const line = tokens[i];
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const added = parts[0] === '-' ? 0 : (Number.parseInt(parts[0], 10) || 0);
    const deleted = parts[1] === '-' ? 0 : (Number.parseInt(parts[1], 10) || 0);
    let filePath = parts.slice(2).join('\t');
    if (!filePath && i + 2 < tokens.length) {
      // git -z rename: "<add>\t<del>\t\0<old>\0<new>"
      filePath = tokens[i + 2];
      i += 2;
    }
    if (filePath) {
      const prev = map.get(filePath) || { added: 0, deleted: 0 };
      map.set(filePath, { added: prev.added + added, deleted: prev.deleted + deleted });
    }
  }
}

async function gitCommand(cwd, args, timeout = 3000) {
  const { stdout } = await runExec('git', ['-c', 'core.quotePath=false', ...args], {
    cwd, timeout, maxBuffer: 4 * 1024 * 1024
  });
  return stdout;
}

export async function workspaceChanges(cwd, touchedPaths = []) {
  const root = await realpath(cwd);
  const [treeRes, headRes, statusRes, numHeadRes] = await Promise.allSettled([
    gitCommand(root, ['rev-parse', '--is-inside-work-tree'], 3000),
    gitCommand(root, ['rev-parse', '--verify', 'HEAD'], 2000),
    gitCommand(root, ['status', '--porcelain=v1', '-uall', '-z'], 4000),
    gitCommand(root, ['diff', 'HEAD', '--numstat', '-z'], 4000)
  ]);
  const isGit = treeRes.status === 'fulfilled' && treeRes.value.trim() === 'true';

  if (!isGit) {
    const seen = new Set();
    const fallbackFiles = [];
    for (const raw of touchedPaths || []) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      try {
        const candidate = isAbsolute(raw) ? await realpath(raw) : await realpath(join(root, raw));
        const rel = relative(root, candidate);
        if (!rel || rel.startsWith('..') || isAbsolute(rel) || seen.has(rel)) continue;
        seen.add(rel);
        const st = await stat(candidate).catch(() => null);
        fallbackFiles.push({
          path: rel,
          status: st ? 'M' : 'D',
          added: 0,
          deleted: 0,
          diff: ''
        });
      } catch {}
    }
    return { isGit: false, files: fallbackFiles };
  }

  const hasHead = headRes.status === 'fulfilled';
  const statusRaw = statusRes.status === 'fulfilled' ? statusRes.value : '';
  const parts = statusRaw.split('\0');
  const changed = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const filePath = entry.slice(3);
    if (xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C') i++;
    const status = xy === '??' ? '?' : (xy.trim()[0] || 'M');
    changed.push({ path: filePath, status });
  }

  const statMap = new Map();
  if (hasHead) {
    const numOut = numHeadRes.status === 'fulfilled' ? numHeadRes.value : '';
    parseNumstatZ(numOut, statMap);
  } else {
    const stagedOut = await gitCommand(root, ['diff', '--cached', '--numstat', '-z'], 4000).catch(() => '');
    parseNumstatZ(stagedOut, statMap);
  }

  const limited = changed.slice(0, 60);
  const filesOut = new Array(limited.length);
  const CONCURRENCY = 6;
  let nextIdx = 0;
  const runDiffWorker = async () => {
    while (nextIdx < limited.length) {
      const idx = nextIdx++;
      const item = limited[idx];
      const counts = statMap.get(item.path) || { added: 0, deleted: 0 };
      let diff = '';
      if (item.status === '?') {
        try {
          const full = await realpath(join(root, item.path));
          const rel = relative(root, full);
          if (!rel.startsWith('..') && !isAbsolute(rel)) {
            const st = await stat(full);
            if (st.isFile() && st.size <= 256000) {
              const buf = await readFile(full);
              if (!buf.includes(0)) {
                const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
                const lines = text.split(/\r?\n/);
                counts.added = lines.length;
                diff = `--- /dev/null\n+++ b/${item.path}\n@@ -0,0 +1,${lines.length} @@\n` +
                  lines.map(l => '+' + l).join('\n');
              }
            }
          }
        } catch {}
      } else {
        const diffArgs = hasHead
          ? ['diff', 'HEAD', '--', item.path]
          : ['diff', '--cached', '--', item.path];
        diff = await gitCommand(root, diffArgs, 4000).catch(() => '');
      }
      if (diff.length > 65536) diff = diff.slice(0, 65536) + '\n...（Diff 过长已截断）';
      filesOut[idx] = {
        path: item.path,
        status: item.status,
        added: counts.added,
        deleted: counts.deleted,
        diff
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, limited.length) }, () => runDiffWorker()));

  return { isGit: true, files: filesOut, total: changed.length };
}

const MAX_SINGLE_TEXT_FILE_BYTES = 512_000;
const MAX_PROMPT_INLINE_CHARS = 200_000;

async function readTextWithBudget(path, remainingBudget) {
  const meta = await stat(path);
  if (!meta.isFile()) throw Error('请选择有效的文本文件。');
  if (meta.size > MAX_SINGLE_TEXT_FILE_BYTES) {
    const fdBuf = Buffer.alloc(Math.min(8192, meta.size));
    const full = await readFile(path);
    full.copy(fdBuf, 0, 0, fdBuf.length);
    if (fdBuf.includes(0)) throw Error('该文件不是可读取的文本。');
    const preview = new TextDecoder('utf-8', { fatal: false }).decode(fdBuf).slice(0, 3000);
    return {
      inlined: false,
      size: meta.size,
      text: `[文件体积较大（${meta.size} 字节），为保护上下文窗口仅展示开头预览；请使用 read_file 按需分段读取 ${path}]\n${preview}\n…`
    };
  }
  const buf = await readFile(path);
  if (buf.includes(0)) throw Error('该文件不是可读取的文本。');
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  if (decoded.length <= remainingBudget) {
    return { inlined: true, size: meta.size, text: decoded };
  }
  const previewLen = Math.max(800, Math.min(3000, remainingBudget));
  return {
    inlined: false,
    size: meta.size,
    text: `[单轮内联上下文已达预算上限，仅展示开头预览；完整文件共 ${meta.size} 字节，请使用 read_file 工具读取 ${path}]\n${decoded.slice(0, previewLen)}\n…`
  };
}

const METER_SKIP_SLASH_RE = /^\/(?:compact|usage|clear|help|model|status|login|logout|quit|exit)(?:\s|$)/i;

function formatTokenQty(n) {
  const num = Math.max(0, Number(n) || 0);
  if (num < 1000) return String(Math.round(num));
  if (num < 100_000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(num / 1000)}k`;
}

function formatMeterDuration(ms) {
  const sec = Math.max(1, Math.round(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return `${mins}m${remSec ? `${remSec}s` : ''}`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h${remMin ? `${remMin}m` : ''}`;
}

/**
 * Build a compact per-turn Resource Meter block so frontier models can self-regulate
 * context usage, latency, and turn budget without heavy harness rules.
 */
export function buildResourceMeterBlock(chat, text = '') {
  if (!chat || typeof chat !== 'object') return null;
  const trimmed = String(text || '').trim();
  if (METER_SKIP_SLASH_RE.test(trimmed)) return null;

  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  let priorUserTurns = 0;
  let totalDurationMs = 0;
  let lastDurationMs = 0;
  let timedAssistantCount = 0;
  for (const m of msgs) {
    if (!m) continue;
    if (m.role === 'user') {
      priorUserTurns++;
    } else if (m.role === 'assistant') {
      const dur = Number(m.meta?.durationMs);
      if (Number.isFinite(dur) && dur > 0 && dur < 3_600_000) {
        totalDurationMs += dur;
        lastDurationMs = dur;
        timedAssistantCount++;
      }
    }
  }

  const turnIndex = priorUserTurns + 1;
  const used = Number(chat.usage?.used);
  const size = Number(chat.usage?.size);
  const hasUsage = Number.isFinite(used) && used > 0 && Number.isFinite(size) && size > 0;

  if (turnIndex <= 1 && !hasUsage && totalDurationMs <= 0) return null;

  const parts = [`第 ${turnIndex} 轮`];
  let pct = 0;
  if (hasUsage) {
    pct = Math.min(100, Math.max(0, Math.round((used / size) * 100)));
    parts.push(`上下文 ${formatTokenQty(used)} / ${formatTokenQty(size)} (${pct}%)`);
  }
  if (totalDurationMs > 0) {
    const lastSuffix = timedAssistantCount >= 2 && lastDurationMs > 0 && lastDurationMs !== totalDurationMs
      ? `（上轮 ${formatMeterDuration(lastDurationMs)}）`
      : '';
    parts.push(`累计耗时 ${formatMeterDuration(totalDurationMs)}${lastSuffix}`);
  }
  if (hasUsage && pct >= 88) {
    parts.push('警告：上下文即将触顶，请立即精简动作、避免全量读大文件或长日志，尽快完成收尾并提示 /compact');
  } else if (hasUsage && pct >= 75) {
    parts.push('提示：上下文已过 75%，请优先分段或局部读取并减少冗余输出，必要时收尾或提示 /compact');
  }

  return { type: 'text', text: `[资源状态] ${parts.join(' | ')}` };
}

export async function makePrompt(chat, text, attachments = [], activeTools = null) {
  const blocks = [{ type: 'text', text }];
  let inlineBudgetLeft = MAX_PROMPT_INLINE_CHARS;
  const consumeBudget = (len) => {
    inlineBudgetLeft = Math.max(0, inlineBudgetLeft - len);
  };

  const names = new Set(await skillNames());
  const requested = new Set(Array.from(text.matchAll(/(?:^|\s)\/([^\s，。；]+)/gu), m => m[1]).filter(n => names.has(n)));
  if (Array.isArray(activeTools?.skills)) {
    for (const s of activeTools.skills) {
      const sName = String(s || '').trim().replace(/^\//, '');
      if (names.has(sName)) requested.add(sName);
    }
  }
  for (const n of requested) {
    let folder = join(skills, n);
    try { folder = await realpath(join(folder, 'origin')); } catch {}
    const path = await realpath(join(folder, 'SKILL.md'));
    const loaded = await readTextWithBudget(path, Math.min(inlineBudgetLeft, 64_000));
    consumeBudget(loaded.text.length);
    blocks.push({ type: 'text', text: '用户选择了技能 ' + n + '。请遵循下列技能正文，配套文件相对于 ' + path + '。\n' + loaded.text });
  }
  const mcpMatches = Array.from(text.matchAll(/\[MCP:\s*([^\]]+)\]/g), m => m[1].trim());
  const atMcpMatches = Array.from(text.matchAll(/@MCP\{([^}\n]+)\}/g), m => m[1].trim());
  const pillMcps = Array.isArray(activeTools?.mcps) ? activeTools.mcps.map(x => String(x || '').trim()).filter(Boolean) : [];
  if (mcpMatches.length || atMcpMatches.length || pillMcps.length) {
    const catalog = await mcpCatalog();
    const byId = new Map(catalog.map(item => [item.id, item]));
    const selectedMcps = new Set();
    for (const raw of mcpMatches) {
      const paren = raw.match(/\(([^()\s]+)\)\s*$/);
      const id = paren ? paren[1] : raw;
      if (byId.has(id)) selectedMcps.add(id);
    }
    for (const id of [...atMcpMatches, ...pillMcps]) {
      if (byId.has(id)) selectedMcps.add(id);
    }
    for (const id of selectedMcps) {
      const item = byId.get(id);
      const label = item.displayName && item.displayName !== id ? `「${item.displayName}」（${id}）` : `「${id}」`;
      blocks.push({
        type: 'text',
        text: `用户指定使用 MCP 插件${label}。请优先调用 MCP 服务器 ${id} 提供的工具完成当前任务。`
      });
    }
  }
  // @目录{relDir} folder references
  for (const dirRel of new Set(Array.from(text.matchAll(/@目录\{([^}\n]+)\}/g), m => m[1].trim()))) {
    try {
      const target = await realpath(join(chat.cwd, dirRel));
      const rel = relative(chat.cwd, target);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
      const entries = (await readdir(target, { withFileTypes: true }))
        .filter(e => !e.name.startsWith('.') && !ignored.has(e.name))
        .slice(0, 80)
        .map(e => (e.isDirectory() ? e.name + '/' : e.name));
      blocks.push({
        type: 'text',
        text: `用户引用了工作区文件夹 ${rel}/（绝对路径：${target}），包含条目：\n${entries.join('\n') || '（空目录）'}`
      });
    } catch {}
  }
  // @规则{AGENTS.md} explicit rule reference
  if (/@规则\{[^}\n]*\}/.test(text)) {
    try {
      const rulePath = join(chat.cwd, 'AGENTS.md');
      const loaded = await readTextWithBudget(rulePath, Math.min(inlineBudgetLeft, 40_000));
      consumeBudget(loaded.text.length);
      blocks.push({ type: 'text', text: `用户显式引用了项目规则（${rulePath}）：\n${loaded.text}` });
    } catch {}
  }
  for (const name of new Set(Array.from(text.matchAll(/@\{([^}\n]+)\}/g), m => m[1]))) {
    const path = await realpath(join(chat.cwd, name)); const rel = relative(chat.cwd, path);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split('/').some(x => x.startsWith('.'))) throw Error('引用超出了当前工作区。');
    const loaded = await readTextWithBudget(path, inlineBudgetLeft);
    consumeBudget(loaded.text.length);
    blocks.push({ type: 'text', text: '用户引用的文件 ' + rel + '\n' + loaded.text });
  }
  if (!Array.isArray(attachments)) throw Error('附件列表格式无效。');
  for (const f of attachments) {
    if (f.localPath) {
      blocks.push({
        type:'text',
        text:'用户附加了本地文件 ' + JSON.stringify(f.name) + '（' + f.size + ' 字节）。文件路径：' +
          f.localPath + '\n请根据当前任务使用文件工具按需读取或分析该文件。'
      });
      continue;
    }
    if (typeof f.name !== 'string' || typeof f.data !== 'string') throw Error('附件格式无效。');
    if (['image/png', 'image/jpeg', 'image/webp'].includes(f.mime)) {
      blocks.push({ type: 'image', mimeType: f.mime, data: f.data });
    } else if (f.mime === 'text/plain') {
      const txtAtt = f.data.length <= inlineBudgetLeft
        ? f.data
        : f.data.slice(0, Math.max(800, Math.min(3000, inlineBudgetLeft))) + `\n… [文本附件已按单轮总预算截断，原始长度 ${f.data.length} 字符]`;
      consumeBudget(txtAtt.length);
      blocks.push({ type: 'text', text: '用户添加的文本附件 ' + f.name + '\n' + txtAtt });
    }
    else if (f.mime === 'application/octet-stream') {
      const dir = await mkdtemp(join(chat.cwd, '.antigravity-upload-'));
      const name = basename(f.name).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 160);
      const path = join(dir, (!name || name === '.' || name === '..') ? '附件' : name);
      await writeFile(path, Buffer.from(f.data, 'base64'), { flag: 'wx', mode: 0o600 });
      blocks.push({ type: 'text', text: '用户添加的本地附件：' + path });
    } else throw Error('附件格式无效。');
  }
  const meterBlock = buildResourceMeterBlock(chat, text);
  if (meterBlock) blocks.push(meterBlock);
  return blocks;
}
