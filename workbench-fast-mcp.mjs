#!/usr/bin/env node
/**
 * Built-in Zero-Dependency Batch Acceleration MCP Server (`workbench_fast`).
 *
 * Consolidates multi-turn codebase exploration, reading, editing, and verification
 * into single-turn batch tool calls to cut LLM round-trips, latency, and quota usage:
 *   - batch_read_files: read up to 12 workspace files (with optional line ranges) in 1 call
 *   - batch_search: run multiple regex/literal searches across the workspace in 1 call
 *   - workspace_outline: get directory tree + symbol outlines (functions/classes/exports) in 1 call
 *   - batch_edit_and_check: atomic multi-file exact replacements (full rollback on failure) + optional verification command
 */
import { createInterface } from 'node:readline';
import { WORKBENCH_VERSION } from './config.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative } from 'node:path';
import {
  foldBatchReadFilesResult,
  foldBatchSearchResult,
  foldCheckCommandLogs,
  foldWorkspaceOutlineResult,
  isInsideScratchDir,
  serializeToolResult
} from './mcp-scratch.mjs';

const execFileAsync = promisify(execFile);
const RAW_ROOT = String(process.env.WORKBENCH_CHAT_CWD || process.cwd() || '').trim();
const WORKSPACE_ROOT = (() => {
  try { return realpathSync(RAW_ROOT); } catch { return RAW_ROOT; }
})();

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', '.next', '.nuxt', 'dist', 'build', '.cache',
  '__pycache__', '.venv', 'venv', 'target', '.idea', '.vscode', '对话记录'
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.icns', '.pdf', '.zip',
  '.tar', '.gz', '.7z', '.rar', '.dmg', '.mp3', '.wav', '.mp4', '.mov',
  '.sqlite', '.db', '.woff', '.woff2', '.ttf', '.otf', '.exe', '.dylib', '.so', '.bin'
]);

function writeMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  writeMessage({ jsonrpc: '2.0', id, error: err });
}

function resolveWorkspacePath(rawPath, { allowMissing = false } = {}) {
  if (!WORKSPACE_ROOT) throw new Error('未设置有效工作区目录。');
  const input = String(rawPath || '').trim();
  if (!input) return { abs: WORKSPACE_ROOT, rel: '.' };
  const candidate = isAbsolute(input) ? input : join(WORKSPACE_ROOT, input);
  let abs;
  try {
    abs = realpathSync(candidate);
  } catch (err) {
    if (!allowMissing) throw new Error(`找不到路径：${input}`);
    abs = candidate;
  }
  const rel = relative(WORKSPACE_ROOT, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`路径超出当前工作区边界：${input}`);
  }
  return { abs, rel: rel || '.' };
}

function resolveReadablePath(rawPath) {
  try {
    return resolveWorkspacePath(rawPath);
  } catch (wsErr) {
    const scratch = isInsideScratchDir(rawPath);
    if (scratch) return scratch;
    throw wsErr;
  }
}

function walkWorkspaceFiles(baseDir, { maxFiles = 600, maxDepth = 6 } = {}) {
  const out = [];
  const queue = [{ dir: baseDir, depth: 0 }];
  while (queue.length && out.length < maxFiles) {
    const { dir, depth } = queue.shift();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name !== '.env.example') continue;
      if (e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name) || depth >= maxDepth) continue;
        queue.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile()) {
        const ext = extname(e.name).toLowerCase();
        if (BINARY_EXTS.has(ext)) continue;
        out.push(full);
        if (out.length >= maxFiles) break;
      }
    }
  }
  return out;
}

function extractSymbols(content, ext) {
  const symbols = [];
  const lines = content.split(/\r?\n/);
  const maxLines = Math.min(lines.length, 3000);
  const patterns = ext === '.py'
    ? [/^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/, /^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)\b/]
    : ext === '.swift'
      ? [/^\s*(?:public|private|internal|fileprivate|open)?\s*(?:final\s+)?(?:class|struct|enum|protocol|actor)\s+([A-Za-z_][A-Za-z0-9_]*)/, /^\s*(?:public|private|internal|fileprivate|open)?\s*(?:static\s+)?func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/]
      : [
          /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/,
          /^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/,
          /^\s*export\s+(?:const|let|var|type|interface)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/
        ];

  for (let i = 0; i < maxLines; i++) {
    const line = lines[i];
    for (const re of patterns) {
      const m = line.match(re);
      if (m) {
        const name = m[2] || m[1];
        if (name && symbols.length < 60) {
          symbols.push({ line: i + 1, name, sig: line.trim().slice(0, 100) });
        }
        break;
      }
    }
  }
  return symbols;
}

function handleBatchReadFiles(args = {}) {
  const list = Array.isArray(args.files) ? args.files.slice(0, 12) : [];
  if (!list.length) throw new Error('请提供至少一个待读取文件（files 数组）。');
  const maxBytesPerFile = Math.max(4096, Math.min(Number(args.maxBytesPerFile) || 40000, 120000));
  const results = [];
  for (const item of list) {
    const spec = typeof item === 'string' ? { path: item } : (item || {});
    const rawPath = String(spec.path || '').trim();
    if (!rawPath) continue;
    try {
      const { abs, rel } = resolveReadablePath(rawPath);
      const st = statSync(abs);
      if (!st.isFile()) {
        results.push({ path: rel, error: '目标不是普通文件。' });
        continue;
      }
      const ext = extname(abs).toLowerCase();
      if (BINARY_EXTS.has(ext) || st.size > 4 * 1024 * 1024) {
        results.push({ path: rel, size: st.size, error: '二进制文件或文件过大（>4MB），已跳过。' });
        continue;
      }
      const raw = readFileSync(abs, 'utf8');
      const allLines = raw.split(/\r?\n/);
      const totalLines = allLines.length;
      const startLine = Math.max(1, Number(spec.startLine) || 1);
      const endLine = Math.min(totalLines, Number(spec.endLine) || totalLines);
      let slice = allLines.slice(startLine - 1, endLine).map((l, idx) => `${startLine + idx}: ${l}`).join('\n');
      let truncated = false;
      if (Buffer.byteLength(slice, 'utf8') > maxBytesPerFile) {
        slice = slice.slice(0, maxBytesPerFile) + '\n... [truncated]';
        truncated = true;
      }
      results.push({ path: rel, totalLines, startLine, endLine, truncated, content: slice });
    } catch (err) {
      results.push({ path: rawPath, error: err?.message || String(err) });
    }
  }
  return { workspace: WORKSPACE_ROOT, count: results.length, files: results };
}

function handleBatchSearch(args = {}) {
  const queries = Array.isArray(args.queries) ? args.queries.slice(0, 8) : [];
  if (!queries.length) throw new Error('请提供 queries 数组（最多 8 条检索词或正则）。');
  const scopeDir = args.dir ? resolveWorkspacePath(args.dir).abs : WORKSPACE_ROOT;
  const maxMatchesPerQuery = Math.max(1, Math.min(Number(args.maxMatchesPerQuery) || 25, 80));
  const caseInsensitive = args.caseInsensitive !== false;
  const useRegex = Boolean(args.regex);
  const allFiles = walkWorkspaceFiles(scopeDir, { maxFiles: 700, maxDepth: 7 });

  const compiled = queries.map((q) => {
    const raw = String(q || '').trim();
    if (!raw) return null;
    try {
      const re = useRegex
        ? new RegExp(raw, caseInsensitive ? 'i' : '')
        : new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseInsensitive ? 'i' : '');
      return { query: raw, re, matches: [] };
    } catch (err) {
      return { query: raw, error: '正则表达式无效：' + err.message, matches: [] };
    }
  }).filter(Boolean);

  for (const abs of allFiles) {
    const active = compiled.filter(c => c.re && c.matches.length < maxMatchesPerQuery);
    if (!active.length) break;
    const st = statSync(abs, { throwIfNoEntry: false });
    if (!st || st.size > 512 * 1024) continue;
    let text;
    try { text = readFileSync(abs, 'utf8'); } catch { continue; }
    const rel = relative(WORKSPACE_ROOT, abs);
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const c of active) {
        if (c.matches.length >= maxMatchesPerQuery) continue;
        if (c.re.test(line)) {
          c.matches.push({ file: rel, line: i + 1, text: line.trim().slice(0, 180) });
        }
      }
    }
  }

  return {
    workspace: WORKSPACE_ROOT,
    scannedFiles: allFiles.length,
    results: compiled.map(({ query, error, matches }) => ({
      query,
      ...(error ? { error } : {}),
      matchCount: matches.length,
      matches
    }))
  };
}

function handleWorkspaceOutline(args = {}) {
  const scopeDir = args.dir ? resolveWorkspacePath(args.dir).abs : WORKSPACE_ROOT;
  const maxDepth = Math.max(1, Math.min(Number(args.maxDepth) || 3, 6));
  const includeSymbols = args.includeSymbols !== false;
  const maxFiles = Math.max(5, Math.min(Number(args.maxFiles) || 80, 200));
  const files = walkWorkspaceFiles(scopeDir, { maxFiles, maxDepth });
  const entries = files.map((abs) => {
    const rel = relative(WORKSPACE_ROOT, abs);
    const st = statSync(abs, { throwIfNoEntry: false });
    const ext = extname(abs).toLowerCase();
    const item = { path: rel, size: st?.size || 0 };
    if (includeSymbols && st && st.size <= 300 * 1024 && ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.swift'].includes(ext)) {
      try {
        const content = readFileSync(abs, 'utf8');
        item.lines = content.split(/\r?\n/).length;
        const syms = extractSymbols(content, ext);
        if (syms.length) item.symbols = syms;
      } catch {}
    }
    return item;
  });
  return { workspace: WORKSPACE_ROOT, dir: relative(WORKSPACE_ROOT, scopeDir) || '.', fileCount: entries.length, files: entries };
}

async function handleBatchEditAndCheck(args = {}) {
  const edits = Array.isArray(args.edits) ? args.edits.slice(0, 20) : [];
  if (!edits.length) throw new Error('请提供 edits 数组（每项包含 path、target、replacement）。');

  // Stage all file contents in memory first for atomic validation & rollback
  const staged = new Map(); // abs -> { rel, original, current, count }
  for (let idx = 0; idx < edits.length; idx++) {
    const e = edits[idx] || {};
    const { abs, rel } = resolveWorkspacePath(e.path);
    const target = String(e.target ?? '');
    const replacement = String(e.replacement ?? '');
    if (!target) throw new Error(`第 ${idx + 1} 项编辑缺少 target 文本。`);
    if (!staged.has(abs)) {
      const orig = readFileSync(abs, 'utf8');
      staged.set(abs, { rel, original: orig, current: orig, applied: 0 });
    }
    const rec = staged.get(abs);
    if (!rec.current.includes(target)) {
      throw new Error(`原子编辑中止（未修改任何文件）：在 ${rel} 中未找到第 ${idx + 1} 项匹配的 target。`);
    }
    rec.current = e.replaceAll ? rec.current.split(target).join(replacement) : rec.current.replace(target, replacement);
    rec.applied++;
  }

  // Write all modified files; rollback on write failure
  const written = [];
  try {
    for (const [abs, rec] of staged.entries()) {
      writeFileSync(abs, rec.current, 'utf8');
      written.push(abs);
    }
  } catch (err) {
    for (const abs of written) {
      try { writeFileSync(abs, staged.get(abs).original, 'utf8'); } catch {}
    }
    throw new Error('写入失败并已回滚全部改动：' + err.message);
  }

  const summary = {
    ok: true,
    editedFiles: [...staged.values()].map(r => ({ path: r.rel, editsApplied: r.applied }))
  };

  // Optional single-turn verification command (e.g. `node --check server.mjs`)
  const checkCmd = String(args.checkCommand || '').trim();
  if (checkCmd) {
    try {
      const { stdout, stderr } = await execFileAsync('/bin/zsh', ['-lc', checkCmd], {
        cwd: WORKSPACE_ROOT,
        timeout: 25000,
        maxBuffer: 512 * 1024
      });
      const foldedLogs = foldCheckCommandLogs(stdout, stderr);
      summary.check = {
        ok: true,
        command: checkCmd,
        stdout: foldedLogs.stdout,
        stderr: foldedLogs.stderr,
        ...(foldedLogs.folded ? { folded: true, fullLogPath: foldedLogs.fullLogPath, totalLogBytes: foldedLogs.totalLogBytes } : {})
      };
    } catch (err) {
      const rawOut = String(err.stdout || '');
      const rawErr = String(err.stderr || err.message || '');
      const foldedLogs = foldCheckCommandLogs(rawOut, rawErr);
      summary.check = {
        ok: false,
        command: checkCmd,
        code: err.code ?? 1,
        stdout: foldedLogs.stdout,
        stderr: foldedLogs.stderr,
        ...(foldedLogs.folded ? { folded: true, fullLogPath: foldedLogs.fullLogPath, totalLogBytes: foldedLogs.totalLogBytes } : {})
      };
    }
  }
  return summary;
}

const TOOLS = [
  {
    name: 'batch_read_files',
    description: '一次性批量读取工作区内最多 12 个文件（支持逐文件指定 startLine/endLine），合并多轮读文件调用以大幅提速并节省额度。',
    inputSchema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          description: '文件路径字符串或 { path, startLine?, endLine? } 对象列表（最多 12 项）。',
          items: {
            oneOf: [
              { type: 'string' },
              {
                type: 'object',
                required: ['path'],
                properties: {
                  path: { type: 'string' },
                  startLine: { type: 'number' },
                  endLine: { type: 'number' }
                }
              }
            ]
          }
        },
        maxBytesPerFile: { type: 'number', description: '单文件最大返回字节数，默认 40000。' }
      }
    }
  },
  {
    name: 'batch_search',
    description: '一次性在工作区内并发执行多组关键词或正则检索（最多 8 个查询），自动忽略 node_modules/.git/对话记录/二进制文件，减少来回 grep 轮次。',
    inputSchema: {
      type: 'object',
      required: ['queries'],
      properties: {
        queries: { type: 'array', items: { type: 'string' }, description: '关键词或正则表达式列表（最多 8 项）。' },
        dir: { type: 'string', description: '可选子目录相对路径，默认整个工作区。' },
        regex: { type: 'boolean', description: '是否按正则表达式匹配，默认 false（字面匹配）。' },
        caseInsensitive: { type: 'boolean', description: '是否忽略大小写，默认 true。' },
        maxMatchesPerQuery: { type: 'number', description: '每条查询最多返回匹配数，默认 25。' }
      }
    }
  },
  {
    name: 'workspace_outline',
    description: '一次性获取工作区目录结构与代码文件符号大纲（函数/类/导出声明），快速摸清项目架构，避免多轮 ls + read 探索。',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: '可选起始子目录相对路径。' },
        maxDepth: { type: 'number', description: '最大目录深度（1-6），默认 3。' },
        maxFiles: { type: 'number', description: '最多扫描文件数，默认 80。' },
        includeSymbols: { type: 'boolean', description: '是否提取函数/类/导出符号大纲，默认 true。' }
      }
    }
  },
  {
    name: 'batch_edit_and_check',
    description: '原子化一次性应用多文件精确替换，并可选立即执行校验命令（如 node --check 或单元测试）；任意一处匹配失败均自动回滚不改动磁盘，把「改多文件 + 校验」压成 1 轮。',
    inputSchema: {
      type: 'object',
      required: ['edits'],
      properties: {
        edits: {
          type: 'array',
          description: '编辑操作列表（最多 20 项），按顺序原子校验与写入。',
          items: {
            type: 'object',
            required: ['path', 'target', 'replacement'],
            properties: {
              path: { type: 'string' },
              target: { type: 'string' },
              replacement: { type: 'string' },
              replaceAll: { type: 'boolean' }
            }
          }
        },
        checkCommand: { type: 'string', description: '可选：写入完成后立即在工作区执行的验证命令（限时 25s）。' }
      }
    }
  }
];

async function callTool(name, args) {
  switch (name) {
    case 'batch_read_files': return foldBatchReadFilesResult(handleBatchReadFiles(args));
    case 'batch_search': return foldBatchSearchResult(handleBatchSearch(args));
    case 'workspace_outline': return foldWorkspaceOutlineResult(handleWorkspaceOutline(args));
    case 'batch_edit_and_check': return await handleBatchEditAndCheck(args);
    default: throw new Error(`未知批处理工具：${name}`);
  }
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;
  if (!method) return;

  if (method === 'initialize') {
    const clientVersion = params?.protocolVersion || '2024-11-05';
    return sendResult(id, {
      protocolVersion: clientVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'workbench-fast', version: WORKBENCH_VERSION }
    });
  }
  if (method === 'notifications/initialized' || method.startsWith('notifications/')) return;
  if (method === 'ping') return hasId ? sendResult(id, {}) : undefined;
  if (method === 'tools/list') return sendResult(id, { tools: TOOLS });
  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const toolArgs = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};
    try {
      const result = await callTool(toolName, toolArgs);
      return sendResult(id, {
        content: [{ type: 'text', text: serializeToolResult(result) }]
      });
    } catch (err) {
      return sendResult(id, {
        isError: true,
        content: [{ type: 'text', text: err?.message || String(err) }]
      });
    }
  }
  if (hasId) sendError(id, -32601, `Method not found: ${method}`);
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try { msg = JSON.parse(trimmed); } catch { return; }
  void handleRequest(msg).catch((err) => {
    if (msg?.id !== undefined && msg?.id !== null) {
      sendError(msg.id, -32603, err?.message || 'Internal error');
    }
  });
});
