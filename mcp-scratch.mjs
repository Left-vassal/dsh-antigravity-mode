/**
 * Shared MCP Large-Output Scratch Offloader & Context Folding Utilities.
 *
 * Keeps normal-sized MCP responses 100% inline (zero extra round-trips),
 * while automatically offloading oversized logs, search dumps, outlines,
 * batch reads, and long thread histories to `<DATA_DIR>/mcp-scratch/`
 * with concise head/tail previews and safe readback pointers.
 */
import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { DATA_DIR } from './config.mjs';

const SCRATCH_SUBDIR = 'mcp-scratch';
const MAX_SCRATCH_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_SCRATCH_FILES = 120;
let writeCounter = 0;

export function getScratchDir() {
  const dir = join(DATA_DIR, SCRATCH_SUBDIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

export function isInsideScratchDir(candidatePath) {
  const raw = String(candidatePath || '').trim();
  if (!raw || !isAbsolute(raw)) return null;
  const root = getScratchDir();
  let target;
  try {
    target = realpathSync(raw);
  } catch {
    return null;
  }
  const rel = relative(root, target);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return { abs: target, rel: `${SCRATCH_SUBDIR}/${rel}` };
}

export function pruneScratchFiles({ maxAgeMs = MAX_SCRATCH_AGE_MS, maxFiles = MAX_SCRATCH_FILES } = {}) {
  try {
    const dir = getScratchDir();
    const now = Date.now();
    const entries = [];
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue;
      const full = join(dir, name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st?.isFile()) continue;
      if (now - st.mtimeMs > maxAgeMs) {
        try { unlinkSync(full); } catch {}
      } else {
        entries.push({ full, mtimeMs: st.mtimeMs });
      }
    }
    if (entries.length > maxFiles) {
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const toRemove = entries.length - maxFiles;
      for (let i = 0; i < toRemove; i++) {
        try { unlinkSync(entries[i].full); } catch {}
      }
    }
  } catch {}
}

export function writeScratchFile(prefix, ext, content) {
  const dir = getScratchDir();
  writeCounter++;
  if (writeCounter % 20 === 1) pruneScratchFiles();
  const safePrefix = String(prefix || 'output').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 32) || 'output';
  const safeExt = String(ext || 'txt').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'txt';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const rand = randomBytes(3).toString('hex');
  const fullPath = join(dir, `${safePrefix}-${stamp}-${rand}.${safeExt}`);
  const text = String(content ?? '');
  writeFileSync(fullPath, text, { encoding: 'utf8', mode: 0o600 });
  return {
    path: fullPath,
    bytes: Buffer.byteLength(text, 'utf8'),
    lines: text ? text.split(/\r?\n/).length : 0
  };
}

export function serializeToolResult(result, prettyThreshold = 4096) {
  const compact = JSON.stringify(result);
  if (compact.length <= prettyThreshold) {
    return JSON.stringify(result, null, 2);
  }
  return compact;
}

export function foldTextWithHeadTail(text, maxChars = 4000, headChars = 1600, tailChars = 2000, fullPath = '') {
  const raw = String(text ?? '');
  if (raw.length <= maxChars) return { text: raw, folded: false };
  const safeHead = Math.max(200, Math.min(headChars, Math.floor(maxChars * 0.45)));
  const safeTail = Math.max(200, Math.min(tailChars, maxChars - safeHead - 120));
  const omitted = Math.max(0, raw.length - safeHead - safeTail);
  const refNote = fullPath ? `，完整日志见 ${fullPath}` : '';
  return {
    text: `${raw.slice(0, safeHead)}\n... [已折叠中间 ${omitted} 字符${refNote}] ...\n${raw.slice(-safeTail)}`,
    folded: true
  };
}

export function foldCheckCommandLogs(stdout, stderr, maxPerStream = 3600) {
  const outRaw = String(stdout ?? '');
  const errRaw = String(stderr ?? '');
  if (outRaw.length <= maxPerStream && errRaw.length <= maxPerStream) {
    return { stdout: outRaw, stderr: errRaw, folded: false };
  }
  const combined = [
    outRaw ? `=== STDOUT (${outRaw.length} chars) ===\n${outRaw}` : '',
    errRaw ? `=== STDERR (${errRaw.length} chars) ===\n${errRaw}` : ''
  ].filter(Boolean).join('\n\n');
  const saved = writeScratchFile('check-log', 'txt', combined);
  const fOut = foldTextWithHeadTail(outRaw, maxPerStream, 1400, 1900, saved.path);
  const fErr = foldTextWithHeadTail(errRaw, maxPerStream, 1400, 1900, saved.path);
  return {
    stdout: fOut.text,
    stderr: fErr.text,
    folded: true,
    fullLogPath: saved.path,
    totalLogBytes: saved.bytes
  };
}

export function foldBatchSearchResult(result, maxChars = 24000) {
  const compactLen = JSON.stringify(result).length;
  if (compactLen <= maxChars) return result;

  const saved = writeScratchFile('batch-search', 'json', JSON.stringify(result, null, 2));
  const rawResults = Array.isArray(result.results) ? result.results : [];
  for (const perQueryLimit of [8, 4, 2, 1, 0]) {
    const folded = {
      workspace: result.workspace,
      scannedFiles: result.scannedFiles,
      folded: true,
      fullOutputPath: saved.path,
      totalChars: compactLen,
      note: '检索命中较长，已折叠为每条查询的前置样例；可用 batch_read_files 或 read_file 按需查阅 fullOutputPath。',
      results: rawResults.map((r) => {
        const matches = Array.isArray(r.matches) ? r.matches : [];
        const shown = matches.slice(0, perQueryLimit);
        return {
          query: r.query,
          ...(r.error ? { error: r.error } : {}),
          matchCount: r.matchCount ?? matches.length,
          shownCount: shown.length,
          ...(matches.length > shown.length ? { truncatedCount: matches.length - shown.length } : {}),
          matches: shown
        };
      })
    };
    if (JSON.stringify(folded).length <= maxChars || perQueryLimit === 0) {
      return folded;
    }
  }
  return result;
}

export function foldWorkspaceOutlineResult(result, maxChars = 24000) {
  const compactLen = JSON.stringify(result).length;
  if (compactLen <= maxChars) return result;

  const saved = writeScratchFile('workspace-outline', 'json', JSON.stringify(result, null, 2));
  const rawFiles = Array.isArray(result.files) ? result.files : [];
  for (const maxSymbolsPerFile of [5, 2, 0]) {
    const folded = {
      workspace: result.workspace,
      dir: result.dir,
      fileCount: result.fileCount ?? rawFiles.length,
      folded: true,
      fullOutputPath: saved.path,
      totalChars: compactLen,
      note: '目录与符号大纲较长，已保留全量文件列表并精简符号预览；完整符号见 fullOutputPath。',
      files: rawFiles.map((f) => {
        const syms = Array.isArray(f.symbols) ? f.symbols : [];
        const base = { path: f.path, size: f.size, ...(f.lines ? { lines: f.lines } : {}) };
        if (syms.length) {
          base.symbolCount = syms.length;
          if (maxSymbolsPerFile > 0) base.symbols = syms.slice(0, maxSymbolsPerFile);
        }
        return base;
      })
    };
    if (JSON.stringify(folded).length <= maxChars || maxSymbolsPerFile === 0) {
      return folded;
    }
  }
  return result;
}

export function foldBatchReadFilesResult(result, maxChars = 48000) {
  const compactLen = JSON.stringify(result).length;
  if (compactLen <= maxChars) return result;

  const rawFiles = Array.isArray(result.files) ? result.files : [];
  const dump = rawFiles.map((f) => {
    if (f.error) return `=== FILE: ${f.path} [ERROR: ${f.error}] ===`;
    return `=== FILE: ${f.path} (lines ${f.startLine}..${f.endLine} / ${f.totalLines}) ===\n${f.content || ''}`;
  }).join('\n\n');
  const saved = writeScratchFile('batch-read', 'txt', dump);

  const inlineBudget = Math.max(12000, Math.floor(maxChars * 0.72));
  let usedBudget = 0;
  const files = rawFiles.map((f) => {
    if (f.error || typeof f.content !== 'string') return f;
    const cost = f.content.length;
    if (cost <= 6000 && usedBudget + cost <= inlineBudget) {
      usedBudget += cost;
      return f;
    }
    const lines = f.content.split('\n');
    const head = lines.slice(0, 20).join('\n');
    const tail = lines.length > 26 ? lines.slice(-6).join('\n') : '';
    const lineSummary = tail ? `${head}\n... [已折叠中间 ${lines.length - 26} 行] ...\n${tail}` : head;
    const preview = lineSummary.length > 2400
      ? foldTextWithHeadTail(lineSummary, 2400, 1200, 800, saved.path).text
      : lineSummary;
    return {
      path: f.path,
      totalLines: f.totalLines,
      startLine: f.startLine,
      endLine: f.endLine,
      folded: true,
      originalChars: cost,
      contentPreview: preview
    };
  });

  return {
    workspace: result.workspace,
    count: result.count ?? files.length,
    folded: true,
    fullOutputPath: saved.path,
    totalChars: compactLen,
    note: '批量读取总内容超出内联上限，已将完整输出落盘至 fullOutputPath；可对目标文件指定 startLine/endLine 精准读取或查看 fullOutputPath。',
    files
  };
}

export function foldThreadReadResult(result, maxChars = 24000) {
  const compactLen = JSON.stringify(result).length;
  if (compactLen <= maxChars) return result;

  const msgs = Array.isArray(result.messages) ? result.messages : [];
  const mdLines = [
    `# 对话记录：${result.thread?.title || result.thread?.threadId || ''}`,
    `总消息数：${result.totalMessages ?? msgs.length} | 当前片段：${result.offset ?? 0}..${(result.offset ?? 0) + msgs.length}`,
    ''
  ];
  for (const m of msgs) {
    const timeStr = m.time ? new Date(m.time).toISOString() : '';
    mdLines.push(`## [${m.index ?? ''}] ${m.role}${timeStr ? ` (${timeStr})` : ''}`);
    mdLines.push(String(m.text || ''));
    if (Array.isArray(m.toolCalls) && m.toolCalls.length) {
      mdLines.push('\n工具调用：' + m.toolCalls.map(t => `${t.title}(${t.status})`).join(', '));
    }
    mdLines.push('');
  }
  const saved = writeScratchFile('thread-read', 'md', mdLines.join('\n'));

  const budget = Math.max(10000, maxChars - 3500);
  const kept = [];
  let used = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    const text = String(m.text || '');
    const foldedText = text.length > 2400
      ? foldTextWithHeadTail(text, 2400, 1000, 1100, saved.path).text
      : text;
    const candidate = {
      ...m,
      text: foldedText,
      ...(foldedText !== text ? { folded: true } : {}),
      ...(Array.isArray(m.toolCalls) && m.toolCalls.length > 15 ? { toolCalls: m.toolCalls.slice(-15), toolCallsTruncated: m.toolCalls.length - 15 } : {})
    };
    const cost = JSON.stringify(candidate).length;
    if (kept.length > 0 && used + cost > budget) break;
    kept.push(candidate);
    used += cost;
  }
  kept.reverse();

  return {
    ...result,
    folded: true,
    fullOutputPath: saved.path,
    totalChars: compactLen,
    omittedEarlierInSlice: Math.max(0, msgs.length - kept.length),
    note: '对话消息过长，已保留最近片段并折叠超长正文；完整记录已存至 fullOutputPath（可用 read_file 分段阅读）。',
    messages: kept
  };
}

export function foldThreadListResult(result, maxChars = 24000) {
  const compactLen = JSON.stringify(result).length;
  if (compactLen <= maxChars) return result;

  const saved = writeScratchFile('thread-list', 'json', JSON.stringify(result, null, 2));
  const rawThreads = Array.isArray(result.threads) ? result.threads : [];
  const trimmedThreads = [];
  let used = 0;
  const budget = Math.max(8000, maxChars - 2500);
  for (const t of rawThreads) {
    const slim = { ...t };
    if (typeof slim.lastPreview === 'string' && slim.lastPreview.length > 90) {
      slim.lastPreview = slim.lastPreview.slice(0, 90) + '…';
    }
    if (typeof slim.snippet === 'string' && slim.snippet.length > 160) {
      slim.snippet = slim.snippet.slice(0, 160) + '…';
    }
    const cost = JSON.stringify(slim).length;
    if (trimmedThreads.length > 0 && used + cost > budget) break;
    trimmedThreads.push(slim);
    used += cost;
  }

  return {
    ...result,
    folded: true,
    fullOutputPath: saved.path,
    totalChars: compactLen,
    shownCount: trimmedThreads.length,
    note: '对话列表结果较长，已精简预览并截断；完整列表已存至 fullOutputPath。',
    threads: trimmedThreads
  };
}
