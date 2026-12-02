import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

export const CHAT_STORAGE_SCHEMA_VERSION = 2;
export const INLINE_FIELD_LIMIT_BYTES = 1024;
const MAX_PATCH_CHARS = 24_000;
const CONTEXT_LINES = 3;

function utf8Bytes(str) {
  return Buffer.byteLength(String(str || ''), 'utf8');
}

function safeJsonStringify(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export function extractInlineInputSummary(block) {
  if (block?.inputSummary) return String(block.inputSummary);
  if (Array.isArray(block?.locations) && block.locations.length) {
    return block.locations.map((l) => l.path + (l.line ? ':' + l.line : '')).join(', ').slice(0, 160);
  }
  const raw = block?.rawInput;
  if (!raw) return '';
  if (typeof raw === 'string') return raw.slice(0, 140);
  if (typeof raw === 'object') {
    for (const k of ['command', 'CommandLine', 'path', 'file_path', 'target_file', 'TargetFile', 'Path', 'query', 'url', 'pattern']) {
      if (typeof raw[k] === 'string' && raw[k].trim()) return raw[k].trim().slice(0, 140);
    }
    try {
      return JSON.stringify(raw).slice(0, 140);
    } catch {}
  }
  return '';
}

function dpOps(oldSlice, newSlice) {
  const m = oldSlice.length;
  const n = newSlice.length;
  const dp = new Uint16Array((m + 1) * (n + 1));
  const width = n + 1;
  for (let i = m - 1; i >= 0; i--) {
    const oLine = oldSlice[i];
    for (let j = n - 1; j >= 0; j--) {
      dp[i * width + j] = oLine === newSlice[j]
        ? dp[(i + 1) * width + (j + 1)] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + (j + 1)]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldSlice[i] === newSlice[j]) {
      ops.push({ type: 'eq', line: oldSlice[i], oldIdx: i, newIdx: j });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      ops.push({ type: 'del', line: oldSlice[i], oldIdx: i, newIdx: j });
      i++;
    } else {
      ops.push({ type: 'add', line: newSlice[j], oldIdx: i, newIdx: j });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: 'del', line: oldSlice[i], oldIdx: i, newIdx: j });
    i++;
  }
  while (j < n) {
    ops.push({ type: 'add', line: newSlice[j], oldIdx: i, newIdx: j });
    j++;
  }
  return ops;
}

function patienceWindowOps(oldSlice, newSlice, depth = 0) {
  const m = oldSlice.length;
  const n = newSlice.length;
  if (m === 0 && n === 0) return [];
  if (m === 0) return newSlice.map((line, j) => ({ type: 'add', line, oldIdx: 0, newIdx: j }));
  if (n === 0) return oldSlice.map((line, i) => ({ type: 'del', line, oldIdx: i, newIdx: 0 }));
  if (m * n <= 180_000) return dpOps(oldSlice, newSlice);

  // Anchor split on unique trimmed non-empty lines when window is large
  if (depth < 5) {
    const oldCounts = new Map();
    const oldPos = new Map();
    for (let i = 0; i < m; i++) {
      const l = oldSlice[i];
      if (!l.trim()) continue;
      oldCounts.set(l, (oldCounts.get(l) || 0) + 1);
      oldPos.set(l, i);
    }
    const newCounts = new Map();
    const newPos = new Map();
    for (let j = 0; j < n; j++) {
      const l = newSlice[j];
      if (!oldCounts.has(l)) continue;
      newCounts.set(l, (newCounts.get(l) || 0) + 1);
      newPos.set(l, j);
    }
    // Pick unique anchor closest to middle
    let bestAnchor = null;
    let bestDist = Infinity;
    const mid = m / 2;
    for (const [l, c] of oldCounts) {
      if (c === 1 && newCounts.get(l) === 1) {
        const oi = oldPos.get(l);
        const nj = newPos.get(l);
        const dist = Math.abs(oi - mid);
        if (dist < bestDist) {
          bestDist = dist;
          bestAnchor = { oi, nj, line: l };
        }
      }
    }
    if (bestAnchor) {
      const left = patienceWindowOps(oldSlice.slice(0, bestAnchor.oi), newSlice.slice(0, bestAnchor.nj), depth + 1);
      // Expand contiguous equal run around anchor
      let runEndO = bestAnchor.oi;
      let runEndN = bestAnchor.nj;
      const midEq = [];
      while (runEndO < m && runEndN < n && oldSlice[runEndO] === newSlice[runEndN]) {
        midEq.push({ type: 'eq', line: oldSlice[runEndO], oldIdx: runEndO, newIdx: runEndN });
        runEndO++;
        runEndN++;
      }
      const right = patienceWindowOps(oldSlice.slice(runEndO), newSlice.slice(runEndN), depth + 1).map((op) => ({
        ...op,
        oldIdx: op.oldIdx + runEndO,
        newIdx: op.newIdx + runEndN
      }));
      return [...left, ...midEq, ...right];
    }
  }

  // Fallback replacement hunk when two huge blocks share zero unique anchor lines
  const ops = [];
  for (let i = 0; i < m; i++) ops.push({ type: 'del', line: oldSlice[i], oldIdx: i, newIdx: 0 });
  for (let j = 0; j < n; j++) ops.push({ type: 'add', line: newSlice[j], oldIdx: m, newIdx: j });
  return ops;
}

/**
 * Converts { path, oldText, newText } full-file snapshots into a compact unified patch.
 */
export function buildUnifiedPatch(filePath, oldText, newText) {
  const oldStr = String(oldText ?? '');
  const newStr = String(newText ?? '');
  if (oldStr === newStr) {
    return {
      type: 'patch',
      path: String(filePath || ''),
      added: 0,
      removed: 0,
      patch: `--- a/${filePath || 'file'}\n+++ b/${filePath || 'file'}\n(文件内容无变化)`
    };
  }

  const oldLines = oldStr ? oldStr.split('\n') : [];
  const newLines = newStr ? newStr.split('\n') : [];

  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const midOps = patienceWindowOps(oldLines.slice(prefix, oldEnd), newLines.slice(prefix, newEnd));
  let added = 0;
  let removed = 0;
  for (const op of midOps) {
    if (op.type === 'add') added++;
    else if (op.type === 'del') removed++;
  }

  // Group changed ranges in midOps with CONTEXT_LINES
  const changeIndices = [];
  for (let k = 0; k < midOps.length; k++) {
    if (midOps[k].type !== 'eq') changeIndices.push(k);
  }

  const groups = [];
  for (const idx of changeIndices) {
    const last = groups.at(-1);
    if (last && idx - last.end <= CONTEXT_LINES * 2 + 1) {
      last.end = idx;
    } else {
      groups.push({ start: idx, end: idx });
    }
  }

  const headerPath = String(filePath || 'file');
  const out = [`--- a/${headerPath}`, `+++ b/${headerPath}`];

  for (const g of groups) {
    const preInMid = Math.max(0, g.start - CONTEXT_LINES);
    const postInMid = Math.min(midOps.length, g.end + 1 + CONTEXT_LINES);
    const needOuterPre = g.start < CONTEXT_LINES ? Math.min(prefix, CONTEXT_LINES - g.start) : 0;
    const postAvailAfterMid = oldLines.length - oldEnd;
    const tailEqInMid = midOps.length - (g.end + 1);
    const needOuterPost = tailEqInMid < CONTEXT_LINES
      ? Math.min(postAvailAfterMid, CONTEXT_LINES - tailEqInMid)
      : 0;

    const sliceOps = midOps.slice(preInMid, postInMid);
    const firstMid = sliceOps[0];
    const oldStartLine = prefix + (firstMid ? firstMid.oldIdx : 0) - needOuterPre + 1;
    const newStartLine = prefix + (firstMid ? firstMid.newIdx : 0) - needOuterPre + 1;

    let hunkOldLen = needOuterPre + needOuterPost;
    let hunkNewLen = needOuterPre + needOuterPost;
    const hunkLines = [];

    for (let p = prefix - needOuterPre; p < prefix; p++) {
      hunkLines.push(' ' + oldLines[p]);
    }
    for (const op of sliceOps) {
      if (op.type === 'eq') {
        hunkOldLen++;
        hunkNewLen++;
        hunkLines.push(' ' + op.line);
      } else if (op.type === 'del') {
        hunkOldLen++;
        hunkLines.push('-' + op.line);
      } else {
        hunkNewLen++;
        hunkLines.push('+' + op.line);
      }
    }
    for (let s = 0; s < needOuterPost; s++) {
      hunkLines.push(' ' + oldLines[oldEnd + s]);
    }

    out.push(`@@ -${Math.max(1, oldStartLine)},${hunkOldLen} +${Math.max(1, newStartLine)},${hunkNewLen} @@`);
    for (const hl of hunkLines) out.push(hl);
    if (out.join('\n').length > MAX_PATCH_CHARS) break;
  }

  let patchText = out.join('\n');
  if (patchText.length > MAX_PATCH_CHARS) {
    patchText = patchText.slice(0, MAX_PATCH_CHARS) + `\n... (补丁过长已截断，共 +${added} / -${removed} 行；该会话最终定稿已压缩保存)`;
  }

  return {
    type: 'patch',
    path: headerPath,
    added,
    removed,
    patch: patchText
  };
}

function isStructuredInteractiveTool(block) {
  if (!block || block.type !== 'tool') return false;
  if (block.askQuestion || block.name === 'ask_question' || block.title === 'Run ask_question') return true;
  if (block.name === 'update_steps' || block.rawInput?.questions || block.rawInput?.steps) return true;
  return false;
}

function formatContentPreview(contentItems) {
  if (!Array.isArray(contentItems) || !contentItems.length) return '';
  const parts = [];
  for (const item of contentItems) {
    if (!item) continue;
    if (typeof item === 'string') parts.push(item);
    else if (item.type === 'patch' && item.patch) parts.push(item.patch);
    else if (item.type === 'content' && item.content?.text) parts.push(item.content.text);
    else if (item.text) parts.push(item.text);
  }
  return parts.join('\n').trim();
}

export function createPayloadStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_tool_payloads(
      chatId TEXT NOT NULL,
      toolId TEXT NOT NULL,
      zstdPayload BLOB NOT NULL,
      byteSize INTEGER NOT NULL DEFAULT 0,
      updatedAt INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(chatId, toolId)
    );
    CREATE INDEX IF NOT EXISTS idx_chat_tool_payloads_chat ON chat_tool_payloads(chatId);

    CREATE TABLE IF NOT EXISTS chat_file_snapshots(
      chatId TEXT NOT NULL,
      filePath TEXT NOT NULL,
      zstdContent BLOB NOT NULL,
      byteSize INTEGER NOT NULL DEFAULT 0,
      updatedAt INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(chatId, filePath)
    );
    CREATE INDEX IF NOT EXISTS idx_chat_file_snapshots_chat ON chat_file_snapshots(chatId);
  `);

  const upsertToolPayloadStmt = db.prepare(`
    INSERT INTO chat_tool_payloads(chatId, toolId, zstdPayload, byteSize, updatedAt)
    VALUES(?, ?, ?, ?, ?)
    ON CONFLICT(chatId, toolId) DO UPDATE SET
      zstdPayload=excluded.zstdPayload,
      byteSize=excluded.byteSize,
      updatedAt=excluded.updatedAt
  `);
  const getToolPayloadStmt = db.prepare('SELECT zstdPayload, byteSize, updatedAt FROM chat_tool_payloads WHERE chatId=? AND toolId=?');
  const listChatToolPayloadsStmt = db.prepare('SELECT toolId, zstdPayload, byteSize, updatedAt FROM chat_tool_payloads WHERE chatId=?');
  const deleteChatToolPayloadsStmt = db.prepare('DELETE FROM chat_tool_payloads WHERE chatId=?');

  const upsertFileSnapshotStmt = db.prepare(`
    INSERT INTO chat_file_snapshots(chatId, filePath, zstdContent, byteSize, updatedAt)
    VALUES(?, ?, ?, ?, ?)
    ON CONFLICT(chatId, filePath) DO UPDATE SET
      zstdContent=excluded.zstdContent,
      byteSize=excluded.byteSize,
      updatedAt=excluded.updatedAt
  `);
  const getFileSnapshotStmt = db.prepare('SELECT zstdContent, byteSize, updatedAt FROM chat_file_snapshots WHERE chatId=? AND filePath=?');
  const listFileSnapshotsStmt = db.prepare('SELECT filePath, byteSize, updatedAt FROM chat_file_snapshots WHERE chatId=? ORDER BY updatedAt DESC');
  const listFullFileSnapshotsStmt = db.prepare('SELECT filePath, zstdContent, byteSize, updatedAt FROM chat_file_snapshots WHERE chatId=?');
  const deleteChatFileSnapshotsStmt = db.prepare('DELETE FROM chat_file_snapshots WHERE chatId=?');

  function compressJson(obj) {
    const raw = Buffer.from(JSON.stringify(obj), 'utf8');
    return { zstd: zstdCompressSync(raw), byteSize: raw.length };
  }

  function compressText(text) {
    const raw = Buffer.from(String(text ?? ''), 'utf8');
    return { zstd: zstdCompressSync(raw), byteSize: raw.length };
  }

  /**
   * Slims a single tool block in-place:
   * 1. Converts any { type: 'diff', path, oldText, newText } items into compact unified patches,
   *    recording the latest file full text into `latestFiles` map (per chat).
   * 2. Externalizes >2KB rawInput / rawOutput / content into `pendingPayloads` (zstd-compressed),
   *    while keeping interactive fields (ask_question) and inline summary/preview on the block skeleton.
   */
  function slimToolBlock(block, latestFiles, pendingPayloads, fallbackIdx = 0) {
    if (!block || block.type !== 'tool') return false;
    let changed = false;
    if (!block.id) {
      block.id = `tool-mig-${fallbackIdx}`;
      changed = true;
    }

    // 1. Convert full-file diff snapshots into unified patches & capture latest file state
    if (Array.isArray(block.content) && block.content.length > 0) {
      const nextContent = [];
      let contentConverted = false;
      for (const item of block.content) {
        if (item && typeof item === 'object' && item.type === 'diff' && ('oldText' in item || 'newText' in item)) {
          const fPath = String(item.path || '').trim();
          if (fPath && typeof item.newText === 'string' && item.newText.length > 0) {
            latestFiles.set(fPath, item.newText);
          }
          nextContent.push(buildUnifiedPatch(fPath, item.oldText, item.newText));
          contentConverted = true;
        } else {
          nextContent.push(item);
        }
      }
      if (contentConverted) {
        block.content = nextContent;
        changed = true;
      }
    }

    // 2. Preserve inline inputSummary before externalizing heavy rawInput
    const inlineSummary = extractInlineInputSummary(block);
    if (inlineSummary && !block.inputSummary) {
      block.inputSummary = inlineSummary;
    }

    const keepStructuredInput = isStructuredInteractiveTool(block);
    const inBytes = block.rawInput != null ? utf8Bytes(safeJsonStringify(block.rawInput)) : 0;
    const outStr = block.rawOutput != null ? safeJsonStringify(block.rawOutput) : '';
    const outBytes = outStr ? utf8Bytes(outStr) : 0;
    const contentJson = Array.isArray(block.content) && block.content.length ? JSON.stringify(block.content) : '';
    const contentBytes = contentJson ? utf8Bytes(contentJson) : 0;
    const combinedHeavyBytes = (keepStructuredInput ? 0 : inBytes) + outBytes + contentBytes;

    const shouldExternalize = combinedHeavyBytes > INLINE_FIELD_LIMIT_BYTES;
    const extInput = shouldExternalize && !keepStructuredInput && inBytes > 256;
    const extOutput = shouldExternalize && outBytes > 256;
    const extContent = shouldExternalize && contentBytes > 256;

    if (extInput || extOutput || extContent) {
      const existingPayload = pendingPayloads.get(block.id) || {};
      const payloadRecord = {
        rawInput: extInput ? block.rawInput : (existingPayload.rawInput ?? null),
        rawOutput: extOutput ? block.rawOutput : (existingPayload.rawOutput ?? null),
        content: extContent ? block.content : (existingPayload.content ?? null)
      };
      pendingPayloads.set(block.id, payloadRecord);

      if (extInput) {
        block.rawInput = null;
        block.hasExternalInput = true;
      }
      if (extOutput) {
        block.outputPreview = outStr.slice(0, 100);
        block.rawOutput = null;
        block.hasExternalOutput = true;
      }
      if (extContent) {
        const prev = formatContentPreview(block.content);
        if (prev && !block.outputPreview) block.outputPreview = prev.slice(0, 100);
        const patchStubs = (block.content || [])
          .filter((c) => c && c.type === 'patch')
          .map((c) => ({ type: 'patch_ref', path: c.path, added: c.added, removed: c.removed }));
        block.content = patchStubs;
        block.hasExternalContent = true;
      }
      block.payloadRef = block.id;
      changed = true;
    }

    return changed;
  }

  function walkMessagesAndSlim(messages, latestFiles, pendingPayloads, prefix = 'm') {
    if (!Array.isArray(messages)) return false;
    let mutated = false;
    for (let mi = 0; mi < messages.length; mi++) {
      const msg = messages[mi];
      if (!Array.isArray(msg?.blocks)) continue;
      for (let bi = 0; bi < msg.blocks.length; bi++) {
        if (slimToolBlock(msg.blocks[bi], latestFiles, pendingPayloads, `${prefix}-${mi}-${bi}`)) {
          mutated = true;
        }
      }
    }
    return mutated;
  }

  /**
   * Slims an entire chat object (both `messages` and `editBackups`) and persists any externalized
   * tool payloads + per-file latest zstd snapshots into SQLite.
   * Safe to call on every `save(chat)` (already-slimmed blocks are O(1) no-ops) and for lazy migration.
   */
  function slimAndPersistChat(chat, { forceCheck = false } = {}) {
    if (!chat?.id) return false;
    if (!forceCheck && chat.storageSchema === CHAT_STORAGE_SCHEMA_VERSION && chat._slimClean) {
      return false;
    }

    const latestFiles = new Map();
    const pendingPayloads = new Map();
    let mutated = false;

    // Process editBackups first so active `chat.messages` wins for `latestFiles`
    if (Array.isArray(chat.editBackups)) {
      for (let bi = 0; bi < chat.editBackups.length; bi++) {
        const bkp = chat.editBackups[bi];
        if (walkMessagesAndSlim(bkp?.messages, latestFiles, pendingPayloads, `bkp${bi}`)) {
          mutated = true;
        }
      }
    }

    if (walkMessagesAndSlim(chat.messages, latestFiles, pendingPayloads, 'msg')) {
      mutated = true;
    }

    const now = Date.now();
    if (pendingPayloads.size > 0 || latestFiles.size > 0) {
      for (const [toolId, payloadObj] of pendingPayloads) {
        // Merge with existing DB payload if block was partially externalized earlier
        let merged = payloadObj;
        const prevRow = getToolPayloadStmt.get(chat.id, toolId);
        if (prevRow?.zstdPayload) {
          try {
            const prev = JSON.parse(zstdDecompressSync(prevRow.zstdPayload).toString('utf8'));
            merged = {
              rawInput: payloadObj.rawInput ?? prev.rawInput ?? null,
              rawOutput: payloadObj.rawOutput ?? prev.rawOutput ?? null,
              content: payloadObj.content ?? prev.content ?? null
            };
          } catch {}
        }
        const { zstd, byteSize } = compressJson(merged);
        upsertToolPayloadStmt.run(chat.id, toolId, zstd, byteSize, now);
      }

      for (const [filePath, fullText] of latestFiles) {
        const { zstd, byteSize } = compressText(fullText);
        upsertFileSnapshotStmt.run(chat.id, filePath, zstd, byteSize, now);
      }
    }

    if (chat.storageSchema !== CHAT_STORAGE_SCHEMA_VERSION) {
      chat.storageSchema = CHAT_STORAGE_SCHEMA_VERSION;
      mutated = true;
    }
    Object.defineProperty(chat, '_slimClean', { value: true, writable: true, configurable: true, enumerable: false });
    return mutated;
  }

  /**
   * Sanitizes a single live tool block during an active streaming turn so `partial.blocks`
   * never accumulates 50MB of full-file oldText/newText in memory or SSE frames.
   */
  function normalizeLiveToolBlock(chatId, block) {
    if (!block || block.type !== 'tool') return block;
    const latestFiles = new Map();
    const pendingPayloads = new Map();
    slimToolBlock(block, latestFiles, pendingPayloads, block.id || 'live');
    const now = Date.now();
    for (const [toolId, payloadObj] of pendingPayloads) {
      let merged = payloadObj;
      if (chatId) {
        const prevRow = getToolPayloadStmt.get(chatId, toolId);
        if (prevRow?.zstdPayload) {
          try {
            const prev = JSON.parse(zstdDecompressSync(prevRow.zstdPayload).toString('utf8'));
            merged = {
              rawInput: payloadObj.rawInput ?? prev.rawInput ?? null,
              rawOutput: payloadObj.rawOutput ?? prev.rawOutput ?? null,
              content: payloadObj.content ?? prev.content ?? null
            };
          } catch {}
        }
        const { zstd, byteSize } = compressJson(merged);
        upsertToolPayloadStmt.run(chatId, toolId, zstd, byteSize, now);
      }
    }
    if (chatId) {
      for (const [filePath, fullText] of latestFiles) {
        const { zstd, byteSize } = compressText(fullText);
        upsertFileSnapshotStmt.run(chatId, filePath, zstd, byteSize, now);
      }
    }
    block._rev = (Number(block._rev) || 0) + 1;
    return block;
  }

  function getToolPayload(chatId, toolId) {
    if (!chatId || !toolId) return { missing: true };
    const row = getToolPayloadStmt.get(chatId, toolId);
    if (!row?.zstdPayload) return { missing: true };
    try {
      const decoded = JSON.parse(zstdDecompressSync(row.zstdPayload).toString('utf8'));
      return {
        missing: false,
        byteSize: row.byteSize,
        updatedAt: row.updatedAt,
        rawInput: decoded.rawInput ?? null,
        rawOutput: decoded.rawOutput ?? null,
        content: decoded.content ?? null
      };
    } catch (err) {
      return { missing: true, error: err.message };
    }
  }

  function getFileSnapshot(chatId, filePath) {
    if (!chatId || !filePath) return null;
    const row = getFileSnapshotStmt.get(chatId, filePath);
    if (!row?.zstdContent) return null;
    try {
      return {
        filePath,
        content: zstdDecompressSync(row.zstdContent).toString('utf8'),
        byteSize: row.byteSize,
        updatedAt: row.updatedAt
      };
    } catch {
      return null;
    }
  }

  function listFileSnapshots(chatId) {
    if (!chatId) return [];
    return listFileSnapshotsStmt.all(chatId);
  }

  function cloneChatPayloads(srcChatId, dstChatId, sliceMessages = null) {
    if (!srcChatId || !dstChatId) return;
    let allowedTools = null;
    if (Array.isArray(sliceMessages)) {
      allowedTools = new Set();
      for (const m of sliceMessages) {
        for (const b of m?.blocks || []) {
          if (b?.type === 'tool' && (b.payloadRef || b.id)) {
            allowedTools.add(b.payloadRef || b.id);
          }
        }
      }
    }
    for (const row of listChatToolPayloadsStmt.all(srcChatId)) {
      if (allowedTools && !allowedTools.has(row.toolId)) continue;
      upsertToolPayloadStmt.run(dstChatId, row.toolId, row.zstdPayload, row.byteSize, row.updatedAt);
    }
    for (const row of listFullFileSnapshotsStmt.all(srcChatId)) {
      upsertFileSnapshotStmt.run(dstChatId, row.filePath, row.zstdContent, row.byteSize, row.updatedAt);
    }
  }

  function deleteChatPayloads(chatId) {
    if (!chatId) return;
    deleteChatToolPayloadsStmt.run(chatId);
    deleteChatFileSnapshotsStmt.run(chatId);
  }

  return {
    slimAndPersistChat,
    normalizeLiveToolBlock,
    getToolPayload,
    getFileSnapshot,
    listFileSnapshots,
    cloneChatPayloads,
    deleteChatPayloads
  };
}
