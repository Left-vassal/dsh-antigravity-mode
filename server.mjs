import { statfsSync } from 'node:fs';
import { extname } from 'node:path';
import { createPayloadStore, CHAT_STORAGE_SCHEMA_VERSION } from './payload-store.mjs';
import { createSseBroadcaster } from './sse-broadcast.mjs';
import { extractChatIds } from './web/chat-links.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { createReadStream, createWriteStream, appendFileSync, readFileSync, writeFileSync, renameSync, mkdirSync, realpathSync, statSync, readdirSync, unlinkSync, cpSync, rmSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, cp, rename, realpath, stat, unlink, rmdir, rm, readdir } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { homedir, tmpdir } from 'node:os';
import { join, isAbsolute, basename, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  skillNames, skillCatalog, readSkillDetail, mcpCatalog, invalidateMcpCatalogCache, files, directories, makePrompt,
  listTree, readWorkspaceFile, workspaceChanges, resolveInsideWorkspace, resolvePreviewOrOpenPath
} from './context.mjs';
import { Antigravity } from './acp.mjs';
import { createSpeechRuntime } from './speech/runtime.mjs';
import { cleanSpeechTranscript, getSpeechVocabTerms, readSpeechVocabData, saveSpeechVocabData, parseRefinePatchResponse, computeSpeechRefineTimeoutMs } from './speech/postprocess.mjs';
import { createSwarmRuntime } from './swarm/runtime.mjs';
import {
  createTitleRuntime,
  buildInstantFallbackTitle,
  hasChineseChars,
  normalizeTopicSummary,
  deriveTopicSummaryFallback,
  normalizeTopicTags,
  deriveReadableTopicsFallback
} from './title-runtime.mjs';
import { createArtifactsRuntime } from './artifacts-runtime.mjs';
import { listAutomations, upsertAutomation, toggleAutomation, deleteAutomation } from './automations-runtime.mjs';
import {
  DEFAULT_SECURITY_POLICY, normalizePolicyPatch,
  readGlobalSecurityPolicy, writeGlobalSecurityPolicy, setMcpServerEnabled,
  buildManagedBridgeMcpServers, isManagedBridgeMcpEnabled
} from './policy-runtime.mjs';
import {
  isBridgeInstalled, fetchBridgeHealth, fetchBridgeQuota, fetchBridgeModels,
  releaseBridgeTask, buildBridgeContextDigest, assembleGeminiBridgePrompt, runBridgeTurn
} from './gemini-bridge-runtime.mjs';
import {
  MemoryValidationError,
  MEMORY_RETRIEVAL_STOPWORDS,
  buildCurationLlmPrompt,
  buildCurationPreview,
  buildMemoryCardPromptBlocks,
  collectAncestorGuardrails,
  computeScopeForDir,
  extractMemoryQueryText,
  generateAutoTopic,
  getFolderMemoryFile,
  parseCurationLlmResponse,
  passesMemoryRetrievalGate,
  readMemoryCardsFile,
  recomputeMovedMemoryScopes,
  shouldRetrieveMemoryHistory,
  supersedeMemoryCard,
  upsertMemoryCard,
  validateCardDraft
} from './memory-runtime.mjs';
import {
  ChildThreadValidationError,
  applyCompleteThreadPhase,
  applySetThreadPlan,
  buildChildEvent,
  buildDelegatedTurnPrompt,
  cleanAssistantReply,
  computePayloadFingerprint,
  consumePendingAutoAdvance,
  consumePendingFeedback,
  initThreadPlan,
  isNoOpAckMessage,
  normalizeAutonomyMode,
  pauseThreadPlan,
  prepareDelegatedMessage,
  queueThreadFeedback,
  resumeThreadPlan,
  stripInternalPlanFields,
  validateFollowupKind
} from './child-thread-runtime.mjs';
import {
  AGY_BIN,
  ATTACHMENTS_DIR,
  BRIEFS_DIR,
  CLI_APP_DIR,
  CLI_INSTALL_DIR,
  CLI_STATE_DIR,
  DATA_DIR,
  DRAFTS_DIR,
  GLOBAL_MEMORY_FILE,
  HISTORY_DB,
  HOME_DIR,
  LOCAL_WORKSPACE,
  PROJECT_ROOT,
  ROOT_DIR,
  STATE_FILE,
  USER_PATH
} from './config.mjs';
import {
  createIncidentLogger,
  defaultCodeForHttpStatus,
  extractUpstreamHttpStatus,
  httpStatusInfo,
  makeRequestId
} from './errors.mjs';

const runFile = promisify(execFile);
const root = ROOT_DIR;
const dataDir = DATA_DIR;
const localWorkspace = LOCAL_WORKSPACE;
const draftsDir = DRAFTS_DIR;
const attachmentsDir = ATTACHMENTS_DIR;
const briefsDir = BRIEFS_DIR;
mkdirSync(localWorkspace, { recursive: true, mode: 0o700 });
mkdirSync(draftsDir, { recursive: true, mode: 0o700 });
mkdirSync(attachmentsDir, { recursive: true, mode: 0o700 });
mkdirSync(briefsDir, { recursive: true, mode: 0o700 });
const stateFile = STATE_FILE;
const historyPath = HISTORY_DB;
const db = new DatabaseSync(historyPath);
db.exec(`
  PRAGMA busy_timeout=5000;
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, record TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS workspaces(path TEXT PRIMARY KEY, title TEXT, addedAt INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS drafts(chatId TEXT PRIMARY KEY, text TEXT NOT NULL DEFAULT '', attachments TEXT NOT NULL DEFAULT '[]', updatedAt INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS chat_meta(
    id TEXT PRIMARY KEY,
    rev INTEGER NOT NULL DEFAULT 0,
    ftsRev INTEGER NOT NULL DEFAULT -1,
    rowOrder INTEGER NOT NULL DEFAULT 0,
    cwd TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    lastCuratedAt INTEGER NOT NULL DEFAULT 0,
    messageCount INTEGER NOT NULL DEFAULT 0,
    lastPreview TEXT NOT NULL DEFAULT '',
    remote TEXT NOT NULL DEFAULT '',
    summaryJson TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chat_meta_cwd ON chat_meta(cwd);
  CREATE INDEX IF NOT EXISTS idx_chat_meta_remote ON chat_meta(remote);
  CREATE INDEX IF NOT EXISTS idx_chat_meta_order ON chat_meta(rowOrder DESC);
  CREATE TABLE IF NOT EXISTS child_idempotency(
    scope TEXT NOT NULL,
    idemKey TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    resultJson TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (scope, idemKey)
  );
  CREATE TABLE IF NOT EXISTS child_events(
    id TEXT PRIMARY KEY,
    parentChatId TEXT NOT NULL,
    childChatId TEXT NOT NULL,
    childTitle TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    phaseId TEXT NOT NULL DEFAULT '',
    versionHash TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    ackedAt INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_child_events_parent_ack ON child_events(parentChatId, ackedAt, createdAt DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_child_events_dedup ON child_events(parentChatId, childChatId, versionHash);
`);
try {
  const metaCols = db.prepare('PRAGMA table_info(chat_meta)').all();
  if (!metaCols.some(c => c.name === 'lastCuratedAt')) {
    db.exec('ALTER TABLE chat_meta ADD COLUMN lastCuratedAt INTEGER NOT NULL DEFAULT 0');
  }
} catch {}
const payloadStore = createPayloadStore(db);

let ftsEnabled = false;
try {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS chat_fts USING fts5(
      chatId UNINDEXED,
      title,
      notes,
      body,
      tokenize='unicode61 remove_diacritics 2'
    );
  `);
  ftsEnabled = true;
} catch {
  ftsEnabled = false;
}

const add = db.prepare('INSERT OR IGNORE INTO chats(id,record) VALUES(?,?)');
try {
  const legacy = JSON.parse(readFileSync(stateFile, 'utf8'));
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of legacy.slice().reverse()) add.run(row.id, JSON.stringify(row));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const get = db.prepare('SELECT record,rev FROM chats WHERE id=?');
const getChatRevision = db.prepare('SELECT rev FROM chats WHERE id=?');
const getChatRowOrder = db.prepare('SELECT rowid FROM chats WHERE id=?');
const getSwarmSessions = db.prepare(`
  SELECT rev, CASE WHEN json_valid(record)
    THEN json_extract(record, '$.remote', '$.previousRemote', '$.previousRemotes')
  END AS sessions FROM chats WHERE id=?
`);
const put = db.prepare('UPDATE chats SET record=?, rev=rev+1 WHERE id=? AND rev=?');
const delChat = db.prepare('DELETE FROM chats WHERE id=?');
const listAllChats = db.prepare('SELECT record,rev FROM chats ORDER BY rowid DESC');
const listChatHeadersStmt = db.prepare('SELECT id, rev, rowid FROM chats');
const upsertChatMetaStmt = db.prepare(`
  INSERT INTO chat_meta(id, rev, ftsRev, rowOrder, cwd, title, notes, archived, pinned, updatedAt, messageCount, lastPreview, remote, summaryJson)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET
    rev=excluded.rev,
    ftsRev=CASE WHEN excluded.ftsRev >= 0 THEN excluded.ftsRev ELSE chat_meta.ftsRev END,
    rowOrder=CASE WHEN excluded.rowOrder > 0 THEN excluded.rowOrder ELSE chat_meta.rowOrder END,
    cwd=excluded.cwd,
    title=excluded.title,
    notes=excluded.notes,
    archived=excluded.archived,
    pinned=excluded.pinned,
    updatedAt=excluded.updatedAt,
    messageCount=excluded.messageCount,
    lastPreview=excluded.lastPreview,
    remote=excluded.remote,
    summaryJson=excluded.summaryJson
`);
const deleteChatMetaStmt = db.prepare('DELETE FROM chat_meta WHERE id=?');
const listChatMetaStmt = db.prepare('SELECT id, rev, ftsRev, rowOrder, cwd, title, notes, archived, pinned, updatedAt, lastCuratedAt, messageCount, lastPreview, remote, summaryJson FROM chat_meta ORDER BY rowOrder DESC');
const markChatCuratedStmt = db.prepare('UPDATE chat_meta SET lastCuratedAt = MAX(lastCuratedAt, ?) WHERE id=?');
const listChatMetaHeadersStmt = db.prepare('SELECT id, rev, ftsRev, rowOrder FROM chat_meta');
const findChatIdByRemoteStmt = db.prepare('SELECT id FROM chat_meta WHERE remote=? LIMIT 1');
const listDistinctMetaCwdsStmt = db.prepare("SELECT DISTINCT cwd FROM chat_meta WHERE cwd != ''");
const deleteChatFtsStmt = ftsEnabled ? db.prepare('DELETE FROM chat_fts WHERE chatId=?') : null;
const insertChatFtsStmt = ftsEnabled ? db.prepare('INSERT INTO chat_fts(chatId, title, notes, body) VALUES(?,?,?,?)') : null;
const searchChatFtsStmt = ftsEnabled ? db.prepare(`
  SELECT m.id, m.cwd, m.archived
  FROM chat_fts f
  JOIN chat_meta m ON m.id = f.chatId
  WHERE chat_fts MATCH ?
  ORDER BY bm25(chat_fts, 10.0, 5.0, 1.0), m.updatedAt DESC
  LIMIT ?
`) : null;
const addWorkspace = db.prepare('INSERT OR IGNORE INTO workspaces(path, title, addedAt) VALUES(?,?,?)');
const removeWorkspaceStmt = db.prepare('DELETE FROM workspaces WHERE path=?');
const listWorkspacesStmt = db.prepare('SELECT path, title, addedAt FROM workspaces ORDER BY addedAt ASC');
const getKv = db.prepare('SELECT value FROM kv WHERE key=?');
const setKv = db.prepare('INSERT INTO kv(key, value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
const getDraftStmt = db.prepare('SELECT text, attachments, updatedAt FROM drafts WHERE chatId=?');
const upsertDraftStmt = db.prepare('INSERT INTO drafts(chatId, text, attachments, updatedAt) VALUES(?,?,?,?) ON CONFLICT(chatId) DO UPDATE SET text=excluded.text, attachments=excluded.attachments, updatedAt=excluded.updatedAt');
const deleteDraftStmt = db.prepare('DELETE FROM drafts WHERE chatId=?');
const hasDraftStmt = db.prepare("SELECT 1 FROM drafts WHERE chatId=? AND (length(text) > 0 OR (attachments != '[]' AND length(attachments) > 2)) LIMIT 1");
const getIdempotencyStmt = db.prepare('SELECT fingerprint, resultJson, createdAt FROM child_idempotency WHERE scope=? AND idemKey=?');
const putIdempotencyStmt = db.prepare('INSERT INTO child_idempotency(scope, idemKey, fingerprint, resultJson, createdAt) VALUES(?,?,?,?,?) ON CONFLICT(scope, idemKey) DO UPDATE SET fingerprint=excluded.fingerprint, resultJson=excluded.resultJson, createdAt=excluded.createdAt');
const insertChildEventStmt = db.prepare('INSERT OR IGNORE INTO child_events(id, parentChatId, childChatId, childTitle, kind, phaseId, versionHash, summary, ackedAt, createdAt) VALUES(?,?,?,?,?,?,?,?,0,?)');
const listUnackedChildEventsStmt = db.prepare('SELECT ce.id, ce.parentChatId, ce.childChatId, ce.childTitle, ce.kind, ce.phaseId, ce.versionHash, ce.summary, ce.ackedAt, ce.createdAt FROM child_events ce LEFT JOIN chat_meta cm ON cm.id = ce.childChatId WHERE ce.parentChatId=? AND ce.ackedAt=0 AND COALESCE(cm.archived, 0)=0 ORDER BY ce.createdAt DESC LIMIT ?');
const listAllChildEventsStmt = db.prepare('SELECT id, parentChatId, childChatId, childTitle, kind, phaseId, versionHash, summary, ackedAt, createdAt FROM child_events WHERE parentChatId=? ORDER BY createdAt DESC LIMIT ?');
const ackChildEventByIdStmt = db.prepare('UPDATE child_events SET ackedAt=? WHERE id=? AND parentChatId=? AND ackedAt=0');
const ackAllChildEventsStmt = db.prepare('UPDATE child_events SET ackedAt=? WHERE parentChatId=? AND ackedAt=0');
const ackChildEventsByChildStmt = db.prepare('UPDATE child_events SET ackedAt=? WHERE childChatId=? AND ackedAt=0');
const listUnackedParentsForChildStmt = db.prepare('SELECT DISTINCT parentChatId FROM child_events WHERE childChatId=? AND ackedAt=0');
const countAllUnackedChildEventsStmt = db.prepare('SELECT ce.parentChatId, COUNT(*) AS cnt FROM child_events ce LEFT JOIN chat_meta cm ON cm.id = ce.childChatId WHERE ce.ackedAt=0 AND COALESCE(cm.archived, 0)=0 GROUP BY ce.parentChatId');
const deleteChildEventsForChatStmt = db.prepare('DELETE FROM child_events WHERE parentChatId=? OR childChatId=?');

const unackedChildEventCounts = new Map();
function refreshUnackedChildCountsFromDb() {
  unackedChildEventCounts.clear();
  try {
    for (const row of countAllUnackedChildEventsStmt.all()) {
      if (row.parentChatId && row.cnt > 0) {
        unackedChildEventCounts.set(row.parentChatId, Number(row.cnt));
      }
    }
  } catch {}
}
refreshUnackedChildCountsFromDb();

function ackChildEventsForChild(childChatId, fallbackParentChatId = '') {
  try {
    const parentIds = new Set();
    if (fallbackParentChatId && (unackedChildEventCounts.get(fallbackParentChatId) || 0) > 0) {
      parentIds.add(fallbackParentChatId);
    }
    for (const row of listUnackedParentsForChildStmt.all(childChatId)) {
      if (row?.parentChatId) parentIds.add(row.parentChatId);
    }
    const info = ackChildEventsByChildStmt.run(Date.now(), childChatId);
    refreshUnackedChildCountsFromDb();
    if (info?.changes > 0 || parentIds.size > 0) {
      for (const parentChatId of parentIds) {
        try {
          broadcast({
            type: 'child_events_changed',
            parentChatId,
            childChatId,
            unackedCount: unackedChildEventCounts.get(parentChatId) || 0
          });
        } catch {}
      }
    }
  } catch {}
}

const permissionMode = chat => chat.permissionMode ?? 'turbo';
const HANDOFF_CONTEXT_LIMIT_RATIO = 0.85;
const HANDOFF_BLOAT_TURNS = 20;
const HANDOFF_BLOAT_MESSAGES = 40;
const HANDOFF_COMBO_RATIO = 0.65;
const HANDOFF_COMBO_TURNS = 12;

function computeHandoffState(chat) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  const messageCount = msgs.length || Number(chat?.messageCount) || 0;
  if (!messageCount || chat?.successor) {
    return { needed: false, reason: '', turnCount: 0, messageCount, pct: 0 };
  }
  const turnCount = msgs.length
    ? msgs.filter(m => m?.role === 'user').length
    : Math.floor(messageCount / 2);
  const used = Number(chat?.usage?.used) || 0;
  const size = Number(chat?.usage?.size) || 0;
  const ratio = size > 0 ? used / size : 0;
  const pct = size > 0 ? Math.min(100, Math.max(0, Math.round(ratio * 100))) : 0;
  if (ratio >= HANDOFF_CONTEXT_LIMIT_RATIO) {
    return { needed: true, reason: 'context_limit', turnCount, messageCount, pct };
  }
  if (
    turnCount >= HANDOFF_BLOAT_TURNS ||
    messageCount >= HANDOFF_BLOAT_MESSAGES ||
    (ratio >= HANDOFF_COMBO_RATIO && turnCount >= HANDOFF_COMBO_TURNS)
  ) {
    return { needed: true, reason: 'bloated_thread', turnCount, messageCount, pct };
  }
  return { needed: false, reason: '', turnCount, messageCount, pct };
}

function nearLimit(chat) {
  return computeHandoffState(chat).needed;
}

const CJK_CHAR_RE = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu;
const MAX_FTS_BODY_CHARS = 1_500_000;
const CHAT_INDEX_VERSION = 'v2';
const VALID_CHAT_COLOR_TAGS = new Set(['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray', 'aurora']);

function normalizeChatColorTag(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_CHAT_COLOR_TAGS.has(s) ? s : '';
}

function normalizeForFts(text) {
  return String(text || '')
    .toLowerCase()
    .replace(CJK_CHAR_RE, ' $1 ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildChatMetaSummary(chat) {
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
  const lastPreview = lastMsg
    ? String(lastMsg.text || '').replace(/\s+/g, ' ').trim().slice(0, 110)
    : '';
  const isInterrupted = !!chat.pending && !live(chat);
  return {
    id: chat.id,
    permissionMode: permissionMode(chat),
    archived: !!chat.archived,
    pinned: !!chat.pinned,
    projectPinned: !!chat.projectPinned,
    colorTag: normalizeChatColorTag(chat.colorTag),
    topicSummary: String(chat.topicSummary || '').trim() || deriveTopicSummaryFallback(chat),
    customTopicSummary: !!chat.customTopicSummary,
    topicTags: Array.isArray(chat.topicTags) && chat.topicTags.length ? chat.topicTags.slice(0, 16) : deriveReadableTopicsFallback(chat),
    customTopicTags: !!chat.customTopicTags,
    title: chat.title || '新对话',
    customTitle: !!chat.customTitle,
    titleHistory: Array.isArray(chat.titleHistory) ? chat.titleHistory.slice(-12) : [],
    cwd: chat.cwd || '',
    managed: !!chat.managed,
    notes: chat.notes || '',
    successor: chat.successor,
    handoff: computeHandoffState(chat),
    nearLimit: nearLimit(chat),
    usage: chat.usage,
    plan: chat.plan || [],
    touchedPaths: chat.touchedPaths || [],
    updatedAt: chat.updatedAt || 0,
    pending: chat.pending,
    resumable: Boolean(detectInterruptedTask(chat, { wasInterrupted: isInterrupted, prevError: chat.lastError || '' })),
    lastError: chat.lastError || '',
    remote: chat.remote || '',
    previousRemote: chat.previousRemote || '',
    previousRemotes: Array.isArray(chat.previousRemotes) ? chat.previousRemotes : [],
    messageCount: msgs.length,
    lastPreview,
    ...(chat.ephemeral ? { ephemeral: true } : {}),
    ...(chat.parkingMeta ? { parkingMeta: true } : {}),
    ...(chat.createdBy ? { createdBy: chat.createdBy } : {}),
    ...(chat.parentChatId ? { parentChatId: chat.parentChatId } : {}),
    ...(chat.parentChatTitle ? { parentChatTitle: chat.parentChatTitle } : {}),
    ...(chat.threadPlan ? { threadPlan: stripInternalPlanFields(chat.threadPlan) } : {}),
    ...(chat.geminiDirect ? { geminiDirect: chat.geminiDirect } : {})
  };
}

function extractChatBodyForFts(chat) {
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  if (!msgs.length) return '';
  const parts = [];
  let total = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const txt = String(msgs[i]?.text || '').trim();
    if (!txt) continue;
    if (total + txt.length > MAX_FTS_BODY_CHARS) {
      const remain = MAX_FTS_BODY_CHARS - total;
      if (remain > 0) parts.push(txt.slice(-remain));
      break;
    }
    parts.push(txt);
    total += txt.length + 1;
  }
  parts.reverse();
  return parts.join('\n');
}

function upsertChatIndex(chat, rowOrder = 0, { updateFts = true } = {}) {
  const summary = buildChatMetaSummary(chat);
  const rev = Number.isInteger(chat.rev) ? chat.rev : 0;
  const ftsRev = (ftsEnabled && updateFts) ? rev : -1;
  upsertChatMetaStmt.run(
    summary.id,
    rev,
    ftsRev,
    Number(rowOrder) || 0,
    summary.cwd,
    summary.title,
    summary.notes,
    summary.archived ? 1 : 0,
    summary.pinned ? 1 : 0,
    summary.updatedAt,
    summary.messageCount,
    summary.lastPreview,
    summary.remote,
    JSON.stringify(summary)
  );
  if (ftsEnabled && updateFts) {
    const ftsTitle = [summary.title, ...(summary.titleHistory || [])].filter(Boolean).join(' ');
    deleteChatFtsStmt.run(summary.id);
    insertChatFtsStmt.run(
      summary.id,
      normalizeForFts(ftsTitle),
      normalizeForFts(summary.notes),
      normalizeForFts(extractChatBodyForFts(chat))
    );
  }
}

function removeChatIndex(chatId) {
  deleteChatMetaStmt.run(chatId);
  if (ftsEnabled) deleteChatFtsStmt.run(chatId);
}

function isChatBusySafe(chat) {
  if (!chat?.pending) return false;
  if (chat.pending === process.pid) {
    return typeof active !== 'undefined' && active.has(chat.remote);
  }
  try {
    process.kill(chat.pending, 0);
    return true;
  } catch {
    return false;
  }
}

function readChat(row, { lazyMigrate = true } = {}) {
  if (!row) return;
  const chat = JSON.parse(row.record);
  Object.defineProperty(chat, 'rev', { value: row.rev, writable: true, configurable: true });
  if (
    lazyMigrate &&
    typeof active !== 'undefined' &&
    chat?.id &&
    chat.storageSchema !== CHAT_STORAGE_SCHEMA_VERSION &&
    !isChatBusySafe(chat)
  ) {
    try {
      if (payloadStore.slimAndPersistChat(chat, { forceCheck: true })) {
        if (put.run(JSON.stringify(chat), chat.id, chat.rev).changes === 1) {
          chat.rev++;
        }
      }
    } catch {}
  }
  return chat;
}

function insertChat(chat) {
  try { payloadStore.slimAndPersistChat(chat); } catch {}
  const info = add.run(chat.id, JSON.stringify(chat));
  Object.defineProperty(chat, 'rev', { value: 0, writable: true, configurable: true });
  const rowOrder = Number(info?.lastInsertRowid) || Number(getChatRowOrder.get(chat.id)?.rowid) || 0;
  try { upsertChatIndex(chat, rowOrder, { updateFts: true }); } catch {}
}

function deriveLastMessageTime(chat) {
  let latest = 0;
  for (const m of chat?.messages || []) {
    const t = Number(m?.meta?.endedAt || m?.time || 0);
    if (Number.isFinite(t) && t > latest) latest = t;
  }
  return latest;
}

function save(chat, { updateFts = true, touchUpdatedAt = false } = {}) {
  if (touchUpdatedAt || !chat.updatedAt) {
    chat.updatedAt = Date.now();
  }
  try { payloadStore.slimAndPersistChat(chat, { forceCheck: true }); } catch {}
  let saved = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (put.run(JSON.stringify(chat), chat.id, chat.rev).changes === 1) {
      chat.rev++;
      saved = true;
      break;
    }
    const latest = readChat(get.get(chat.id), { lazyMigrate: false });
    if (!latest) break;
    const curLen = Array.isArray(chat.messages) ? chat.messages.length : 0;
    const dbLen = Array.isArray(latest.messages) ? latest.messages.length : 0;
    if (dbLen > curLen) break;
    // Same-process metadata update (e.g. background dynamic title / pin / archive while turn is running or steering)
    if (!chat.customTitle && latest.title && latest.title !== '新对话' && latest.title !== chat.title) {
      chat.title = latest.title;
      if (latest.customTitle) chat.customTitle = true;
    }
    if (Array.isArray(latest.titleHistory) && latest.titleHistory.length > (chat.titleHistory?.length || 0)) {
      chat.titleHistory = latest.titleHistory;
    }
    if (latest.archived !== undefined && chat.archived === undefined) chat.archived = latest.archived;
    if (latest.pinned !== undefined && chat.pinned === undefined) chat.pinned = latest.pinned;
    if (latest.projectPinned !== undefined && chat.projectPinned === undefined) chat.projectPinned = latest.projectPinned;
    if (latest.colorTag !== undefined && chat.colorTag === undefined) chat.colorTag = latest.colorTag;
    if (latest.topicSummary && !chat.topicSummary) chat.topicSummary = latest.topicSummary;
    if (latest.customTopicSummary && !chat.customTopicSummary) chat.customTopicSummary = true;
    if (Array.isArray(latest.topicTags) && latest.topicTags.length && !chat.topicTags?.length) {
      chat.topicTags = latest.topicTags;
    }
    if (latest.customTopicTags && !chat.customTopicTags) chat.customTopicTags = true;
    if (latest.threadPlan && ((latest.threadPlan.updatedAt || 0) > (chat.threadPlan?.updatedAt || 0))) {
      chat.threadPlan = latest.threadPlan;
    }
    chat.rev = latest.rev;
  }
  if (!saved) {
    throw Error('会话已在另一窗口更新，请重新打开该会话。');
  }
  try {
    const rowOrder = Number(getChatRowOrder.get(chat.id)?.rowid) || 0;
    upsertChatIndex(chat, rowOrder, { updateFts });
  } catch {}
}

function deleteChatRecord(chatId) {
  delChat.run(chatId);
  try { deleteDraftStmt.run(chatId); } catch {}
  try { payloadStore.deleteChatPayloads(chatId); } catch {}
  try { removeChatIndex(chatId); } catch {}
  try {
    const affectedParents = listUnackedParentsForChildStmt.all(chatId).map(r => r.parentChatId).filter(Boolean);
    deleteChildEventsForChatStmt.run(chatId, chatId);
    refreshUnackedChildCountsFromDb();
    for (const parentChatId of new Set(affectedParents)) {
      try {
        broadcast({
          type: 'child_events_changed',
          parentChatId,
          childChatId: chatId,
          unackedCount: unackedChildEventCounts.get(parentChatId) || 0
        });
      } catch {}
    }
  } catch {}
}

// One-time safe cleanup: drop ghost duplicate assistant messages created by historical session/load replay.
try {
  if (getKv.get('ghost_replay_cleaned_v1')?.value !== '1') {
    for (const ch of listChatHeadersStmt.all()) {
      const row = get.get(ch.id);
      let parsed;
      try { parsed = readChat(row, { lazyMigrate: false }); } catch { continue; }
      const msgs = Array.isArray(parsed?.messages) ? parsed.messages : [];
      if (msgs.length < 2) continue;
      const seenAsstTexts = new Set();
      const prevAsstTexts = [];
      const cleaned = [];
      let removed = 0;
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (m?.role === 'assistant') {
          const t = String(m.text || '').trim();
          const prevRole = cleaned.at(-1)?.role;
          const isBgGhost = Boolean(m.meta?.backgroundWakeup && !m.meta?.model && prevRole === 'assistant');
          if (isBgGhost && t) {
            const concat = prevAsstTexts.join('');
            const lastAsst = prevAsstTexts.at(-1) || '';
            const isExactReplay = seenAsstTexts.has(t) ||
              (concat && (t === concat || concat.includes(t))) ||
              (lastAsst.length >= 100 && t.includes(lastAsst));
            if (isExactReplay) {
              removed++;
              continue;
            }
          }
          if (t) {
            seenAsstTexts.add(t);
            prevAsstTexts.push(t);
          }
        }
        cleaned.push(m);
      }
      if (removed > 0) {
        parsed.messages = cleaned;
        put.run(JSON.stringify(parsed), parsed.id, parsed.rev);
      }
    }
    setKv.run('ghost_replay_cleaned_v1', '1');
  }
} catch {}

// One-time safe repair: restore updatedAt to last real message time for chats falsely bumped by view/click saves.
try {
  if (getKv.get('repair_updated_at_v1')?.value !== '1') {
    for (const ch of listChatHeadersStmt.all()) {
      const row = get.get(ch.id);
      let parsed;
      try { parsed = readChat(row); } catch { continue; }
      const lastMsgTime = deriveLastMessageTime(parsed);
      if (lastMsgTime > 0 && (!parsed.updatedAt || parsed.updatedAt > lastMsgTime + 5 * 60 * 1000)) {
        parsed.updatedAt = lastMsgTime;
        put.run(JSON.stringify(parsed), parsed.id, parsed.rev);
      }
    }
    setKv.run('repair_updated_at_v1', '1');
  }
} catch {}

// Reconcile chat_meta and chat_fts indexes incrementally against chats(id, rev, rowid).
function syncChatIndex() {
  try {
    const versionMismatch = getKv.get('chat_index_version')?.value !== CHAT_INDEX_VERSION;
    const chatHeaders = listChatHeadersStmt.all();
    const metaHeaders = versionMismatch ? [] : listChatMetaHeadersStmt.all();
    const metaById = new Map(metaHeaders.map(m => [m.id, m]));
    const chatIdSet = new Set(chatHeaders.map(c => c.id));

    const toDelete = [];
    for (const m of metaHeaders) {
      if (!chatIdSet.has(m.id)) toDelete.push(m.id);
    }
    const toIndex = [];
    for (const ch of chatHeaders) {
      const m = metaById.get(ch.id);
      const needsMeta = !m || m.rev !== ch.rev || m.rowOrder !== ch.rowid;
      const needsFts = ftsEnabled && (!m || m.ftsRev !== ch.rev);
      if (needsMeta || needsFts) toIndex.push(ch);
    }

    if (!versionMismatch && !toDelete.length && !toIndex.length) return;

    db.exec('BEGIN IMMEDIATE');
    try {
      if (versionMismatch) {
        db.exec('DELETE FROM chat_meta');
        if (ftsEnabled) db.exec('DELETE FROM chat_fts');
      }
      for (const id of toDelete) removeChatIndex(id);
      for (const ch of toIndex) {
        const row = get.get(ch.id);
        const parsed = readChat(row);
        if (parsed) upsertChatIndex(parsed, ch.rowid, { updateFts: true });
      }
      if (versionMismatch) setKv.run('chat_index_version', CHAT_INDEX_VERSION);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } catch {}
}
syncChatIndex();

// Seed workspaces table non-destructively from localWorkspace and indexed chats.
try {
  const realLocal = realpathSync(localWorkspace);
  addWorkspace.run(realLocal, '默认工作区', Date.now());
  for (const { cwd } of listDistinctMetaCwdsStmt.all()) {
    try { if (cwd) addWorkspace.run(cwd, basename(cwd) || cwd, Date.now()); } catch {}
  }
} catch {}

function live(chat) {
  if (!chat.pending) return false;
  if (chat.pending === process.pid) return active.has(chat.remote) || geminiDirectActive.has(chat.id);
  try { process.kill(chat.pending, 0); return true; } catch { return false; }
}

const incidentLogger = createIncidentLogger({
  dataDir,
  rootDir: root,
  getRuntimeSnapshot: () => ({
    acpConnected: Boolean(typeof acp !== 'undefined' && acp?.initialized),
    openedSessions: typeof opened !== 'undefined' ? opened.size : 0,
    activeTurns: typeof active !== 'undefined' ? active.size : 0,
    pendingPermissions: typeof permissions !== 'undefined' ? permissions.size : 0,
    pendingQuestions: typeof questions !== 'undefined' ? questions.size : 0,
    sseClients: typeof sseClients !== 'undefined' ? sseClients.size : 0,
    speech: typeof speech !== 'undefined' ? speech?.status?.() : null
  })
});
const diagnostics = line => incidentLogger.logRuntime('INFO', 'server', line);
diagnostics('本机工作台启动');

const projectRoot = PROJECT_ROOT;
const globalMemoryFile = GLOBAL_MEMORY_FILE;
const PROJECT_COLORS = new Set(['blue', 'purple', 'green', 'amber', 'rose', 'teal', 'slate']);
const IGNORED_SUBDIRS = new Set(['对话记录', '_inbox', 'docs', 'assets', 'archive', 'memory', 'node_modules', '.git', '.venv', 'venv', 'dist', 'build', '__pycache__']);
const INBOX_SYSTEM_FILES = new Set(['tidy-log.md', 'curation-draft.json']);

function movePathSafe(src, dst) {
  try {
    renameSync(src, dst);
  } catch (err) {
    if (err?.code !== 'EXDEV') throw err;
    cpSync(src, dst, { recursive: true });
    rmSync(src, { recursive: true, force: true });
  }
}

function pruneCurationDraftEntries(folderPath, chatIds = []) {
  if (!folderPath || !Array.isArray(chatIds) || !chatIds.length) return;
  const draftPath = join(folderPath, '_inbox', 'curation-draft.json');
  if (!statSync(draftPath, { throwIfNoEntry: false })?.isFile()) return;
  try {
    const parsed = JSON.parse(readFileSync(draftPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    let changed = false;
    for (const id of chatIds) {
      const full = String(id || '').trim();
      if (!full) continue;
      const shortId = full.slice(0, 8);
      if (Object.prototype.hasOwnProperty.call(parsed, full)) { delete parsed[full]; changed = true; }
      if (shortId && Object.prototype.hasOwnProperty.call(parsed, shortId)) { delete parsed[shortId]; changed = true; }
    }
    if (!changed) return;
    if (Object.keys(parsed).length === 0) {
      unlinkSync(draftPath);
    } else {
      const tmp = draftPath + '.' + randomUUID();
      writeFileSync(tmp, JSON.stringify(parsed, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      renameSync(tmp, draftPath);
    }
  } catch {}
}

function isSafeProjectScaffoldDir(dirPath) {
  if (!dirPath || !isAbsolute(dirPath)) return false;
  let real;
  try { real = realpathSync(dirPath); } catch { return false; }
  if (!statSync(real, { throwIfNoEntry: false })?.isDirectory()) return false;
  if (
    dirname(real) === real ||
    real === '/' || real === '/Users' || real === '/home' || real === '/root' ||
    real === '/tmp' || real === '/var' || real === '/etc' ||
    real === HOME_DIR || real === canonicalLocalWorkspace() || real === canonicalProjectRoot()
  ) {
    return false;
  }
  return true;
}

function buildDefaultProjectRules(name, { isSubfolder = false, parentPath = null, customRules = '' } = {}) {
  const custom = String(customRules || '').trim();
  const header = '# ' + name + (isSubfolder ? ' 子文件夹规则' : ' 项目规则');
  if (custom) return `${header}\n\n${custom}\n`;
  if (isSubfolder) {
    const parentName = parentPath ? basename(parentPath) : '上级项目';
    return `${header}\n\n本目录是「${parentName}」的子文件夹，自动继承上级项目规则。可在此补充本子模块专属要求。\n\n- 非代码临时文件与下载资料可放本目录 \`_inbox/\`，代码仓与技能目录保持原位。\n`;
  }
  return `${header}\n\n在此填写本项目的工作要求。\n\n- 非代码临时文件、下载资料与未定稿素材可放本目录 \`_inbox/\`，代码仓与技能目录保持原位。\n`;
}

function ensureProjectScaffold(dirPath, { isSubfolder = false, parentPath = null, customRules = '' } = {}) {
  if (!isSafeProjectScaffoldDir(dirPath)) {
    return { ok: false, created: [], depth: 0, depthWarning: '' };
  }
  const real = realpathSync(dirPath);
  const created = [];
  const ensureDir = (rel) => {
    const full = join(real, rel);
    if (!statSync(full, { throwIfNoEntry: false })) {
      mkdirSync(full, { recursive: true, mode: 0o700 });
      created.push(rel);
    }
  };
  ensureDir('对话记录');
  ensureDir('_inbox');
  if (!isSubfolder) {
    ensureDir(join('docs', 'contracts'));
  }
  const agentsFile = join(real, 'AGENTS.md');
  if (!statSync(agentsFile, { throwIfNoEntry: false })) {
    const rulesContent = buildDefaultProjectRules(basename(real) || '项目', { isSubfolder, parentPath, customRules });
    writeFileSync(agentsFile, rulesContent, { mode: 0o600, flag: 'wx' });
    created.push('AGENTS.md');
  }
  const chain = getFolderBreadcrumbs(real);
  const depth = Math.max(0, chain.length - 1);
  const depthWarning = depth >= 3
    ? `当前嵌套已达 ${depth + 1} 层，建议控制在 2–3 层（总部 / 部门）内以保持清晰。`
    : '';
  return { ok: true, created, depth, depthWarning };
}

function canonicalProjectRoot() {
  try {
    mkdirSync(projectRoot, { recursive: true, mode: 0o700 });
    return realpathSync(projectRoot);
  } catch {
    return projectRoot;
  }
}

function canonicalLocalWorkspace() {
  try { return realpathSync(localWorkspace); } catch { return localWorkspace; }
}

function isSubpathOf(child, parent) {
  if (!child || !parent) return false;
  const rel = relative(parent, child);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

function isSameOrSubpathOf(child, parent) {
  if (!child || !parent) return false;
  if (child === parent) return true;
  return isSubpathOf(child, parent);
}

function readProjectMetaMap() {
  try {
    const row = getKv.get('project_meta');
    const parsed = row ? JSON.parse(row.value) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeProjectMetaMap(map) {
  setKv.run('project_meta', JSON.stringify(map || {}));
}

function getProjectMeta(folderPath) {
  const map = readProjectMetaMap();
  const raw = map[folderPath] || {};
  return {
    color: PROJECT_COLORS.has(raw.color) ? raw.color : 'blue',
    memoryEnabled: raw.memoryEnabled !== false,
    description: typeof raw.description === 'string' ? raw.description : ''
  };
}

function setProjectMeta(folderPath, patch = {}) {
  const map = readProjectMetaMap();
  const prev = map[folderPath] || {};
  const next = { ...prev };
  if (patch.color !== undefined) {
    next.color = PROJECT_COLORS.has(patch.color) ? patch.color : 'blue';
  }
  if (typeof patch.memoryEnabled === 'boolean') {
    next.memoryEnabled = patch.memoryEnabled;
  }
  if (typeof patch.description === 'string') {
    next.description = patch.description.trim().slice(0, 200);
  }
  map[folderPath] = next;
  writeProjectMetaMap(map);
  return getProjectMeta(folderPath);
}

function isProjectManagedDir(dirPath) {
  if (!dirPath) return false;
  const local = canonicalLocalWorkspace();
  if (dirPath === local) return false;
  const pRoot = canonicalProjectRoot();
  if (isSubpathOf(dirPath, pRoot)) return true;
  if (statSync(join(dirPath, '对话记录'), { throwIfNoEntry: false })?.isDirectory()) return true;
  if (statSync(join(dirPath, 'AGENTS.md'), { throwIfNoEntry: false })?.isFile()) return true;
  return false;
}

function scanManagedSubfolders(baseDir, outSet, depth = 0) {
  if (depth > 6) return;
  let entries;
  try { entries = readdirSync(baseDir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || IGNORED_SUBDIRS.has(e.name)) continue;
    const full = join(baseDir, e.name);
    let real;
    try { real = realpathSync(full); } catch { continue; }
    if (!isSubpathOf(real, baseDir)) continue;
    const hasLog = statSync(join(real, '对话记录'), { throwIfNoEntry: false })?.isDirectory();
    const hasAgents = statSync(join(real, 'AGENTS.md'), { throwIfNoEntry: false })?.isFile();
    if (hasLog || hasAgents) {
      outSet.add(real);
      scanManagedSubfolders(real, outSet, depth + 1);
    }
  }
}

function listWorkspacesWithHierarchy() {
  const local = canonicalLocalWorkspace();
  const pRoot = canonicalProjectRoot();
  const metaMap = readProjectMetaMap();
  const rawRows = listWorkspacesStmt.all();
  const byPath = new Map();

  for (const row of rawRows) {
    if (!row?.path) continue;
    let real = row.path;
    try {
      if (!statSync(row.path, { throwIfNoEntry: false })?.isDirectory()) continue;
      real = realpathSync(row.path);
    } catch { continue; }
    byPath.set(real, {
      path: real,
      title: real === local ? '默认工作区' : (row.title || basename(real) || real),
      addedAt: row.addedAt || 0
    });
  }

  // Also discover managed projects directly inside projectRoot and nested managed subfolders
  const discovered = new Set();
  if (statSync(pRoot, { throwIfNoEntry: false })?.isDirectory()) {
    scanManagedSubfolders(pRoot, discovered, 0);
  }
  for (const p of Array.from(byPath.keys())) {
    if (p !== local) scanManagedSubfolders(p, discovered, 0);
  }
  for (const p of discovered) {
    if (!byPath.has(p)) {
      byPath.set(p, { path: p, title: basename(p) || p, addedAt: Date.now() });
    }
  }

  const allPaths = Array.from(byPath.keys()).filter(p => p !== local);
  const result = [];

  const pendingChats = listChatMetaStmt.all().filter(
    m => m && !isParkingMetaChat(m) && m.messageCount > 0 && (m.updatedAt || 0) > (m.lastCuratedAt || 0) && m.cwd
  );

  for (const ws of byPath.values()) {
    const isDefault = ws.path === local;
    let parentPath = null;
    if (!isDefault) {
      // Nearest registered ancestor workspace
      for (const candidate of allPaths) {
        if (candidate === ws.path) continue;
        if (isSubpathOf(ws.path, candidate)) {
          if (!parentPath || candidate.length > parentPath.length) {
            parentPath = candidate;
          }
        }
      }
    }

    // Compute root project path & depth
    let rootProjectPath = isDefault ? null : ws.path;
    let depth = 0;
    let cur = parentPath;
    const seen = new Set([ws.path]);
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      rootProjectPath = cur;
      depth++;
      // find parent of cur
      let nextParent = null;
      for (const candidate of allPaths) {
        if (candidate === cur) continue;
        if (isSubpathOf(cur, candidate)) {
          if (!nextParent || candidate.length > nextParent.length) nextParent = candidate;
        }
      }
      cur = nextParent;
    }

    const meta = metaMap[ws.path] || {};
    const rootMeta = (rootProjectPath && metaMap[rootProjectPath]) || {};
    const color = PROJECT_COLORS.has(meta.color)
      ? meta.color
      : (PROJECT_COLORS.has(rootMeta.color) ? rootMeta.color : 'blue');
    const memoryEnabled = meta.memoryEnabled !== undefined
      ? meta.memoryEnabled !== false
      : rootMeta.memoryEnabled !== false;

    const pendingMemoryCount = isDefault
      ? 0
      : pendingChats.reduce((n, m) => n + (isSameOrSubpathOf(m.cwd, ws.path) ? 1 : 0), 0);

    result.push({
      path: ws.path,
      title: ws.title,
      addedAt: ws.addedAt,
      parentPath,
      rootProjectPath,
      depth,
      isDefault,
      isProject: !isDefault && isProjectManagedDir(ws.path),
      color,
      memoryEnabled,
      pendingMemoryCount,
      description: typeof meta.description === 'string' ? meta.description : ''
    });
  }

  return result;
}

function getFolderBreadcrumbs(folderPath, allWorkspaces = null) {
  const list = allWorkspaces || listWorkspacesWithHierarchy();
  const byPath = new Map(list.map(w => [w.path, w]));
  const chain = [];
  let cur = folderPath;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const node = byPath.get(cur);
    chain.unshift({ path: cur, title: node?.title || basename(cur) || cur });
    cur = node?.parentPath || null;
  }
  return chain;
}

function getRootProjectPath(folderPath) {
  const local = canonicalLocalWorkspace();
  if (!folderPath || folderPath === local) return null;
  const list = listWorkspacesWithHierarchy();
  const node = list.find(w => w.path === folderPath);
  if (node?.rootProjectPath) return node.rootProjectPath;
  const pRoot = canonicalProjectRoot();
  if (isSubpathOf(folderPath, pRoot)) {
    const rel = relative(pRoot, folderPath);
    const first = rel.split(sep)[0];
    if (first) return join(pRoot, first);
  }
  return folderPath;
}

function getAncestorRules(folderPath) {
  const chain = getFolderBreadcrumbs(folderPath);
  if (chain.length <= 1) return [];
  const ancestors = [];
  for (let i = 0; i < chain.length - 1; i++) {
    const item = chain[i];
    const file = join(item.path, 'AGENTS.md');
    try {
      if (statSync(file, { throwIfNoEntry: false })?.isFile()) {
        const text = readFileSync(file, 'utf8').trim();
        if (text) ancestors.push({ path: item.path, title: item.title, file, text });
      }
    } catch {}
  }
  return ancestors;
}

function updateFolderArchiveIndex(folder) {
  try {
    const entries = readdirSync(folder, { withFileTypes: true })
      .filter(e => e.isFile() && e.name.endsWith('.md') && e.name !== '_INDEX.md');
    const items = [];
    for (const e of entries) {
      const full = join(folder, e.name);
      try {
        const st = statSync(full);
        const head = readFileSync(full, 'utf8').slice(0, 300);
        const titleLine = head.split(/\r?\n/).find(l => l.startsWith('# ')) || ('# ' + e.name.replace(/\.md$/, ''));
        items.push({
          file: e.name,
          title: titleLine.replace(/^#\s+/, '').trim() || '新对话',
          mtimeMs: st.mtimeMs
        });
      } catch {}
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const lines = [
      '# 对话记录索引',
      '',
      '本目录自动归档了当前项目文件夹内的所有对话记录，可直接检索或按文件名读取全文。',
      ''
    ];
    for (const it of items) {
      const dateStr = new Date(it.mtimeMs).toISOString().slice(0, 16).replace('T', ' ');
      lines.push(`- [${it.title}](./${it.file})（${dateStr}）`);
    }
    const target = join(folder, '_INDEX.md');
    const tmp = target + '.' + randomUUID();
    writeFileSync(tmp, lines.join('\n') + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(tmp, target);
  } catch {}
}

const VAULT_DIR = join(DATA_DIR, 'vault');
const VAULT_LOG_FILE = join(VAULT_DIR, 'sensitive-archive.jsonl');
const SENSITIVE_ARCHIVE_PATTERNS = [
  { kind: 'PrivateKey', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]{16,4000}?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  { kind: 'OpenAI/AnthropicKey', re: /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'GoogleAPIKey', re: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { kind: 'GitHubToken', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{24,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/g },
  { kind: 'AWSKey', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'SlackToken', re: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g },
  { kind: 'BearerToken', re: /\bBearer\s+[A-Za-z0-9._-]{28,}\b/g },
  { kind: 'Password/Recovery', re: /(?:恢复码|recovery[\s_-]*codes?|password|passwd|api[\s_-]*secret|client[\s_-]*secret)\s*[:：=]\s*['"`]?([A-Za-z0-9!@#$%^&*_+\-=]{10,})['"`]?/gi }
];

function quarantineSensitiveOnArchive(chat) {
  if (!chat || !Array.isArray(chat.messages)) return { vaultCount: 0, refs: [] };
  const extracted = [];
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');

  const redactText = (text) => {
    if (typeof text !== 'string' || text.length < 12) return text;
    let out = text;
    for (const rule of SENSITIVE_ARCHIVE_PATTERNS) {
      rule.re.lastIndex = 0;
      out = out.replace(rule.re, (match) => {
        if (match.includes('[已转存安全保险箱')) return match;
        const refId = `VAULT-${stamp}-${randomBytes(3).toString('hex').toUpperCase()}`;
        extracted.push({
          refId,
          kind: rule.kind,
          secret: match,
          chatId: chat.id,
          chatTitle: chat.title || '新对话',
          cwd: chat.cwd || '',
          extractedAt: new Date().toISOString()
        });
        return `[已转存安全保险箱 · ${refId} · ${rule.kind}]`;
      });
    }
    return out;
  };

  for (const m of chat.messages) {
    if (m && typeof m.text === 'string') {
      m.text = redactText(m.text);
    }
  }
  if (typeof chat.notes === 'string' && chat.notes) {
    chat.notes = redactText(chat.notes);
  }

  if (extracted.length) {
    try {
      mkdirSync(VAULT_DIR, { recursive: true, mode: 0o700 });
      const lines = extracted.map(e => JSON.stringify(e)).join('\n') + '\n';
      writeFileSync(VAULT_LOG_FILE, lines, { flag: 'a', mode: 0o600 });
    } catch (err) {
      diagnostics('写入安全保险箱失败：' + (err?.message || err));
    }
  }
  return { vaultCount: extracted.length, refs: extracted.map(e => ({ refId: e.refId, kind: e.kind })) };
}

function archiveChat(chat) {
  if (!chat.managed) return;
  const folder = join(chat.cwd, '对话记录');
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  }
  if (realpathSync(folder) !== folder) throw Error('项目记录目录已被移动。');
  const target = join(folder, chat.id + '.md'), tmp = target + '.' + randomUUID();
  const lines = ['# ' + chat.title];
  if (chat.updatedAt) lines.push(`> 更新时间：${new Date(chat.updatedAt).toISOString()}`);
  if (Array.isArray(chat.titleHistory) && chat.titleHistory.length) {
    lines.push(`> 标题演进：${chat.titleHistory.join(' → ')} → ${chat.title}`);
  }
  if (chat.parent && !chat.messages.length) lines.push('接续摘要', chat.notes || '');
  for (const m of chat.messages) lines.push(m.role === 'user' ? '## 你' : '## Antigravity', m.text);
  writeFileSync(tmp, lines.join('\n\n'), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, target);
  updateFolderArchiveIndex(folder);
}

// --- Project-Aware Search & Cross-Conversation Retrieval Engine ---
const SEARCH_STOPWORDS = new Set([
  '的', '了', '在', '是', '我', '你', '他', '她', '它', '们', '这', '那', '和', '与', '或', '把', '被', '让', '给', '到', '说', '看', '做', '用', '请', '帮', '一下', '什么', '怎么', '如何', '为什么', '可以', '需要', '有没有', '关于', '以及',
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'are', 'was', 'were', 'can', 'will', 'how', 'what', 'why', 'please', 'help'
]);

function parseSearchInput(rawInput) {
  let text = String(rawInput || '').trim();
  const parsed = { role: '', status: '', folderHint: '' };
  if (!text) return { cleanQuery: '', ...parsed };
  text = text.replace(/(?:^|\s)(from|role):(me|user|you|ai|assistant)\b/gi, (_, _k, v) => {
    const lv = v.toLowerCase();
    parsed.role = (lv === 'me' || lv === 'user' || lv === 'you') ? 'user' : 'assistant';
    return ' ';
  });
  text = text.replace(/(?:^|\s)is:(archived|active)\b/gi, (_, v) => {
    parsed.status = v.toLowerCase();
    return ' ';
  });
  text = text.replace(/(?:^|\s)in:([^\s]+)/gi, (_, v) => {
    parsed.folderHint = v.trim().toLowerCase();
    return ' ';
  });
  return { cleanQuery: text.replace(/\s+/g, ' ').trim(), ...parsed };
}

function tokenizeSearchQuery(rawQuery, extraStopwords = null) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return { raw: '', phrases: [], tokens: [], highlightTerms: [] };
  const isStop = (tok) => SEARCH_STOPWORDS.has(tok) || Boolean(extraStopwords && extraStopwords.has(tok));
  const phrases = q.split(/\s+/).filter(Boolean).slice(0, 8);
  const tokens = new Set();
  const highlightSet = new Set();
  if (q.length >= 2 && q.length <= 32) highlightSet.add(q);
  for (const p of phrases) {
    if (p.length >= 2 && !isStop(p)) {
      tokens.add(p);
      highlightSet.add(p);
    }
  }
  // English / numeric / code identifiers (length >= 2)
  for (const m of q.matchAll(/[a-z0-9_./:-]{2,}/g)) {
    if (!isStop(m[0])) {
      tokens.add(m[0]);
      highlightSet.add(m[0]);
    }
  }
  // CJK segments -> full segment + bigrams + trigrams
  for (const m of q.matchAll(/[\p{Script=Han}]{2,}/gu)) {
    const seg = m[0];
    if (!isStop(seg)) {
      if (seg.length <= 8) tokens.add(seg);
      highlightSet.add(seg);
    }
    for (let i = 0; i < seg.length - 1; i++) {
      const bi = seg.slice(i, i + 2);
      if (!isStop(bi)) tokens.add(bi);
    }
    if (seg.length >= 3) {
      for (let i = 0; i < seg.length - 2; i++) {
        const tri = seg.slice(i, i + 3);
        if (!isStop(tri)) tokens.add(tri);
      }
    }
  }
  if (!tokens.size && !extraStopwords && q.length >= 1) {
    tokens.add(q);
    highlightSet.add(q);
  }
  const tokenArr = Array.from(tokens).slice(0, 24);
  const highlightTerms = Array.from(highlightSet.size ? highlightSet : tokens)
    .sort((a, b) => b.length - a.length)
    .slice(0, 12);
  return { raw: q, phrases, tokens: tokenArr, highlightTerms };
}

function extractBestSnippet(text, raw, tokens, maxLen = 140) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  let idx = raw ? lower.indexOf(raw) : -1;
  if (idx < 0) {
    // Prefer longest matching token for best visual context
    const ordered = [...tokens].sort((a, b) => b.length - a.length);
    for (const tok of ordered) {
      idx = lower.indexOf(tok);
      if (idx >= 0) break;
    }
  }
  if (idx < 0) return '';
  const lead = Math.min(34, Math.floor(maxLen * 0.28));
  const start = Math.max(0, idx - lead);
  const end = Math.min(clean.length, start + maxLen);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

function toFtsClause(term, allowPrefix = true) {
  const norm = normalizeForFts(term);
  if (!norm) return '';
  if (norm.includes(' ')) return `"${norm}"`;
  if (allowPrefix && /^[a-z0-9]{2,}$/.test(norm)) return `"${norm}"*`;
  return `"${norm}"`;
}

function buildFtsQueries(rawQuery, tokens, forMemory = false) {
  const seenBroad = new Set();
  const broadClauses = [];
  for (const tok of tokens) {
    const clause = toFtsClause(tok, true);
    if (clause && !seenBroad.has(clause)) {
      seenBroad.add(clause);
      broadClauses.push(clause);
    }
  }
  const broadQuery = broadClauses.length ? broadClauses.join(' OR ') : '';
  if (forMemory) return { strictQuery: '', broadQuery };

  const rawParts = String(rawQuery || '').trim().split(/\s+/).filter(Boolean).slice(0, 8);
  const strictClauses = rawParts.map(p => toFtsClause(p, true)).filter(Boolean);
  const strictQuery = strictClauses.length ? strictClauses.join(' AND ') : '';
  return { strictQuery, broadQuery };
}

function searchChatsEngine({
  q,
  scopeCwd = '',
  includeSubfolders = true,
  excludeChatId = '',
  limit = 60,
  forMemory = false,
  status = 'all', // all | active | archived
  role = 'all',   // all | user | assistant
  timeRange = 'all' // all | 7d | 30d
} = {}) {
  const startedAt = Date.now();
  const parsed = forMemory ? { cleanQuery: String(q || '').trim(), role: '', status: '', folderHint: '' } : parseSearchInput(q);
  const effectiveStatus = parsed.status || (['active', 'archived', 'all'].includes(status) ? status : 'all');
  const effectiveRole = parsed.role || (['user', 'assistant', 'all'].includes(role) ? role : 'all');
  const effectiveFolderHint = parsed.folderHint || '';
  const now = Date.now();
  const minUpdatedAt = timeRange === '7d'
    ? now - 7 * 86400 * 1000
    : timeRange === '30d'
      ? now - 30 * 86400 * 1000
      : 0;

  const { raw, phrases, tokens, highlightTerms } = tokenizeSearchQuery(
    parsed.cleanQuery,
    forMemory ? MEMORY_RETRIEVAL_STOPWORDS : null
  );
  if ((!raw && !tokens.length) || (forMemory && tokens.length < 2)) {
    return { results: [], folders: [], highlightTerms: [], totalHits: 0, durationMs: Date.now() - startedAt };
  }

  const allWs = listWorkspacesWithHierarchy();
  const local = canonicalLocalWorkspace();

  let canonicalScope = '';
  if (scopeCwd) {
    try { canonicalScope = realpathSync(scopeCwd); } catch { canonicalScope = scopeCwd; }
  }

  const inScopeCwd = (chatCwd) => {
    if (canonicalScope) {
      const ok = includeSubfolders
        ? isSameOrSubpathOf(chatCwd, canonicalScope)
        : chatCwd === canonicalScope;
      if (!ok) return false;
    }
    if (effectiveFolderHint) {
      const crumbs = getFolderBreadcrumbs(chatCwd, allWs);
      const label = (chatCwd === local ? '默认工作区' : crumbs.map(b => b.title).join(' / ')).toLowerCase();
      if (!label.includes(effectiveFolderHint)) return false;
    }
    return true;
  };

  const matchesStatus = (archived) => {
    if (forMemory) return !archived;
    if (effectiveStatus === 'active') return !archived;
    if (effectiveStatus === 'archived') return !!archived;
    return true;
  };

  let candidateChats = null;
  if (ftsEnabled && searchChatFtsStmt) {
    try {
      const { strictQuery, broadQuery } = buildFtsQueries(parsed.cleanQuery, tokens, forMemory);
      const candidateIds = new Set();
      const candidateCap = forMemory ? 25 : Math.max(limit * 3, 120);
      const sqlLimit = Math.max(candidateCap * 4, 240);

      const collectFromFts = (matchExpr) => {
        if (!matchExpr || candidateIds.size >= candidateCap) return;
        for (const row of searchChatFtsStmt.all(matchExpr, sqlLimit)) {
          if (excludeChatId && row.id === excludeChatId) continue;
          if (!matchesStatus(row.archived)) continue;
          const chatCwd = row.cwd || local;
          if (!inScopeCwd(chatCwd)) continue;
          candidateIds.add(row.id);
          if (candidateIds.size >= candidateCap) break;
        }
      };

      if (!forMemory && strictQuery) collectFromFts(strictQuery);
      if (broadQuery && broadQuery !== strictQuery && (forMemory || candidateIds.size < limit)) {
        collectFromFts(broadQuery);
      }

      // Lightweight metadata scan for mid-word substrings & history titles
      if (!forMemory && candidateIds.size < candidateCap) {
        for (const m of listChatMetaStmt.all()) {
          if (candidateIds.has(m.id)) continue;
          if (excludeChatId && m.id === excludeChatId) continue;
          if (!matchesStatus(m.archived)) continue;
          if (minUpdatedAt && (m.updatedAt || 0) < minUpdatedAt) continue;
          const chatCwd = m.cwd || local;
          if (!inScopeCwd(chatCwd)) continue;
          const tLower = String(m.title || '').toLowerCase();
          const nLower = String(m.notes || '').toLowerCase();
          if ((raw && (tLower.includes(raw) || nLower.includes(raw))) || phrases.some(p => tLower.includes(p))) {
            candidateIds.add(m.id);
            if (candidateIds.size >= candidateCap) break;
          }
        }
      }

      // L3 fallback full scan when FTS recall is sparse or query contains code/mid-word patterns
      const hasSpecialSubstr = /[_./:-]/.test(raw) || (raw.length >= 3 && candidateIds.size < 16);
      if (!forMemory && hasSpecialSubstr) {
        candidateChats = null;
      } else {
        candidateChats = [];
        for (const id of candidateIds) {
          const c = readChat(get.get(id));
          if (c) candidateChats.push(c);
        }
      }
    } catch {
      candidateChats = null;
    }
  }

  const scored = [];
  let totalHits = 0;
  const sourceChats = candidateChats || listAllChats.all().map(readChat).filter(Boolean);
  for (const c of sourceChats) {
    if (!c) continue;
    if (isBlankDiscardableChat(c)) continue;
    if (forMemory && isParkingMetaChat(c)) continue;
    if (excludeChatId && c.id === excludeChatId) continue;
    if (!matchesStatus(c.archived)) continue;
    if (minUpdatedAt && (c.updatedAt || 0) < minUpdatedAt) continue;

    const chatCwd = c.cwd || local;
    if (!inScopeCwd(chatCwd)) continue;

    const primaryTitleLower = String(c.title || '').toLowerCase();
    const historyTitleLower = (Array.isArray(c.titleHistory) ? c.titleHistory.join(' ') : '').toLowerCase();
    const notesLower = String(c.notes || '').toLowerCase();
    let score = 0;
    let matchCount = 0;
    const coveredPhrases = new Set();

    if (effectiveRole === 'all') {
      if (raw && primaryTitleLower.includes(raw)) { score += 28; matchCount++; }
      else if (raw && historyTitleLower.includes(raw)) { score += 18; matchCount++; }
      if (raw && notesLower.includes(raw)) { score += 10; matchCount++; }

      let titleTokHits = 0;
      for (const p of phrases) {
        if (primaryTitleLower.includes(p)) { titleTokHits++; coveredPhrases.add(p); }
        else if (historyTitleLower.includes(p)) { titleTokHits += 0.7; coveredPhrases.add(p); }
        else if (notesLower.includes(p)) { coveredPhrases.add(p); }
      }
      if (titleTokHits > 0) {
        score += Math.min(20, titleTokHits * 6);
        matchCount++;
      }
      for (const tok of tokens) {
        if (primaryTitleLower.includes(tok)) score += 2.5;
        else if (notesLower.includes(tok)) score += 1;
      }
    }

    const msgMatches = [];
    const msgs = Array.isArray(c.messages) ? c.messages : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (!m) continue;
      if (effectiveRole !== 'all' && m.role !== effectiveRole) continue;
      const txt = String(m.text || '');
      if (!txt) continue;
      const lower = txt.toLowerCase();
      let msgScore = 0;
      if (raw && lower.includes(raw)) msgScore += 18;
      let hitPhrases = 0;
      for (const p of phrases) {
        if (lower.includes(p)) {
          hitPhrases++;
          coveredPhrases.add(p);
        }
      }
      if (hitPhrases > 0) {
        msgScore += hitPhrases * 6;
        if (phrases.length >= 2 && hitPhrases === phrases.length) msgScore += 10;
      }
      let hitTokens = 0;
      for (const tok of tokens) {
        if (lower.includes(tok)) hitTokens++;
      }
      msgScore += Math.min(10, hitTokens * 1.8);

      if (msgScore > 0) {
        matchCount++;
        msgMatches.push({
          msgIndex: i,
          role: m.role || 'assistant',
          time: m.time || c.updatedAt || 0,
          score: msgScore,
          snippet: extractBestSnippet(txt, raw, highlightTerms.length ? highlightTerms : tokens, forMemory ? 360 : 140)
        });
      }
    }

    if (msgMatches.length) {
      msgMatches.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.msgIndex - a.msgIndex));
      // Best single message + logarithmic bonus for multiple hits (prevents giant noisy chats from dominating)
      score += msgMatches[0].score + Math.log2(1 + msgMatches.length) * 3.5;
    }

    if (score <= 0) continue;
    // Full query coverage bonus across title + messages
    if (phrases.length >= 2 && coveredPhrases.size === phrases.length) {
      score += 16;
    }
    const contentScore = score;
    const bestMsgScore = msgMatches.length ? msgMatches[0].score : 0;
    // Recency boost (tie-breaker only; must not inflate weak memory-retrieval matches past the gate)
    const ageMs = Math.max(0, now - (c.updatedAt || 0));
    if (ageMs < 86400 * 1000) score += 5;
    else if (ageMs < 7 * 86400 * 1000) score += 3.5;
    else if (ageMs < 30 * 86400 * 1000) score += 1.5;
    if (!c.archived) score += 2;

    if (forMemory && !passesMemoryRetrievalGate({
      raw,
      primaryTitleLower,
      contentScore,
      bestMsgScore,
      snippet: msgMatches[0]?.snippet || ''
    })) continue;

    const breadcrumbs = getFolderBreadcrumbs(chatCwd, allWs);
    const folderLabel = chatCwd === local
      ? '独立对话'
      : breadcrumbs.map(b => b.title).join(' / ');

    const topMatches = msgMatches.slice(0, 3).map(({ msgIndex, role: r, time, snippet }) => ({
      msgIndex,
      role: r,
      time,
      snippet
    }));
    totalHits += Math.max(1, matchCount);

    scored.push({
      id: c.id,
      title: c.title || '新对话',
      cwd: chatCwd,
      folderLabel,
      archived: !!c.archived,
      pinned: !!c.pinned,
      projectPinned: !!c.projectPinned,
      colorTag: normalizeChatColorTag(c.colorTag),
      ...(c.createdBy ? { createdBy: c.createdBy } : {}),
      snippet: topMatches[0]?.snippet || (c.notes ? extractBestSnippet(c.notes, raw, highlightTerms, 130) : ''),
      role: topMatches[0]?.role || '',
      bestMatchIndex: topMatches.length ? topMatches[0].msgIndex : -1,
      matches: topMatches,
      matchCount,
      score: Math.round(score * 10) / 10,
      updatedAt: c.updatedAt || 0,
      messageCount: msgs.length
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  // Also search matching project/sub-folder names
  const folders = [];
  if (!forMemory && effectiveRole === 'all' && effectiveStatus !== 'archived') {
    for (const ws of allWs) {
      if (ws.isDefault) continue;
      if (canonicalScope && !isSameOrSubpathOf(ws.path, canonicalScope)) continue;
      const nameLower = String(ws.title || '').toLowerCase();
      const hit = (raw && nameLower.includes(raw)) || tokens.some(tok => nameLower.includes(tok));
      if (hit) {
        const crumbs = getFolderBreadcrumbs(ws.path, allWs);
        folders.push({
          path: ws.path,
          title: ws.title,
          folderLabel: crumbs.map(b => b.title).join(' / '),
          color: ws.color,
          parentPath: ws.parentPath
        });
      }
    }
  }

  return {
    results: scored.slice(0, limit),
    folders: folders.slice(0, 10),
    highlightTerms,
    totalHits,
    durationMs: Date.now() - startedAt
  };
}

function readStoredPreferences() {
  try {
    const row = getKv.get('preferences');
    return row ? JSON.parse(row.value) : {};
  } catch {
    return {};
  }
}

function buildProjectMemoryBlocks(chat, userText) {
  const storedPrefs = readStoredPreferences();
  const globalMemoryEnabled = storedPrefs.memoryGlobalEnabled !== false;
  const projectMemoryGlobalToggle = storedPrefs.memoryProjectEnabled !== false;

  const local = canonicalLocalWorkspace();
  const isProjectChat = Boolean(chat?.cwd && chat.cwd !== local);
  const allWs = isProjectChat ? listWorkspacesWithHierarchy() : [];
  const wsNode = isProjectChat ? allWs.find(w => w.path === chat.cwd) : null;
  const projectMemoryDisabled = !projectMemoryGlobalToggle || Boolean(wsNode && wsNode.memoryEnabled === false);

  const rootProj = (isProjectChat && !projectMemoryDisabled) ? getRootProjectPath(chat.cwd) : null;
  const hasProjectTree = Boolean(rootProj && rootProj !== local);
  const chain = hasProjectTree ? getFolderBreadcrumbs(chat.cwd, allWs) : [];

  const blocks = [];

  // 0. Deterministic memory cards injection: Global guardrails -> Project guardrails -> Nearest preferences (<=3 cards / <=600 chars)
  const cardBlocks = buildMemoryCardPromptBlocks({
    globalMemoryFile,
    chain,
    rootProjectPath: hasProjectTree ? rootProj : '',
    includeGlobal: globalMemoryEnabled,
    includeProject: hasProjectTree
  });
  if (cardBlocks.length) blocks.push(...cardBlocks);

  if (!hasProjectTree) return blocks;

  let canonicalChatCwd = chat.cwd;
  try { canonicalChatCwd = realpathSync(chat.cwd); } catch {}
  let canonicalRootProj = rootProj;
  try { canonicalRootProj = realpathSync(rootProj); } catch {}
  const isSubDepartment = canonicalChatCwd !== canonicalRootProj;
  const ancestorPathSet = new Set(
    chain.slice(0, -1).map(node => {
      try { return realpathSync(node.path); } catch { return node.path; }
    })
  );
  const isInDepartmentMemoryScope = (candidateCwd) => {
    if (!candidateCwd) return false;
    let cand = candidateCwd;
    try { cand = realpathSync(candidateCwd); } catch {}
    if (!isSubDepartment) return isSameOrSubpathOf(cand, canonicalRootProj);
    // Sub-department sees its own subtree + direct ancestor HQ folders, isolated from sibling departments
    return isSameOrSubpathOf(cand, canonicalChatCwd) || ancestorPathSet.has(cand);
  };

  const isFirstTurn = !chat.messages || chat.messages.length === 0;
  const isCurationChat = isParkingMetaChat(chat);

  // 1. On first turn in a nested subfolder, inject ancestor project AGENTS.md rules
  if (isFirstTurn) {
    const ancestorRules = getAncestorRules(chat.cwd);
    if (ancestorRules.length) {
      const combined = ancestorRules
        .map(r => `【上级项目「${r.title}」规则（${r.file}）】\n${r.text.slice(0, 4000)}`)
        .join('\n\n');
      blocks.push({
        type: 'text',
        text: '以下是当前子文件夹继承的上级项目规则（硬约束/红线只能新增不得改写上级；局部约定与口味以当前目录为准）：\n\n' + combined
      });
    }

    // 1.5 Auto-inject shared HQ contracts (docs/contracts/, docs/status.md); _INDEX.md is reserved for curation chats only
    const contractLines = [];
    const indexLines = [];
    for (const node of chain) {
      const nodeDir = node.path;
      const isAncestor = nodeDir !== canonicalChatCwd;
      const label = isAncestor ? `上级「${node.title}」` : `当前「${node.title}」`;
      const contractsDir = join(nodeDir, 'docs', 'contracts');
      if (statSync(contractsDir, { throwIfNoEntry: false })?.isDirectory()) {
        try {
          for (const e of readdirSync(contractsDir, { withFileTypes: true })) {
            if (!e.isFile() || e.name.startsWith('.') || !/\.(md|ya?ml|json)$/i.test(e.name)) continue;
            const full = join(contractsDir, e.name);
            const st = statSync(full, { throwIfNoEntry: false });
            const mtime = st ? new Date(st.mtimeMs).toISOString().slice(0, 16).replace('T', ' ') : '';
            let headline = '';
            try {
              const firstLine = readFileSync(full, 'utf8').split(/\r?\n/).find(l => l.trim()) || '';
              headline = firstLine.replace(/^#+\s*/, '').trim().slice(0, 80);
            } catch {}
            contractLines.push(`- [${label}] ${e.name}（更新：${mtime}，路径：${full}）${headline ? ' — ' + headline : ''}`);
          }
        } catch {}
      }
      const statusFile = join(nodeDir, 'docs', 'status.md');
      if (statSync(statusFile, { throwIfNoEntry: false })?.isFile()) {
        const st = statSync(statusFile, { throwIfNoEntry: false });
        const mtime = st ? new Date(st.mtimeMs).toISOString().slice(0, 16).replace('T', ' ') : '';
        contractLines.push(`- [${label}] status.md（更新：${mtime}，路径：${statusFile}）`);
      }
      if (isCurationChat) {
        const idxFile = join(nodeDir, '_INDEX.md');
        if (statSync(idxFile, { throwIfNoEntry: false })?.isFile()) {
          const st = statSync(idxFile, { throwIfNoEntry: false });
          if (st && st.size > 0) {
            const mtime = new Date(st.mtimeMs).toISOString().slice(0, 16).replace('T', ' ');
            indexLines.push(`- [${label}] _INDEX.md（更新：${mtime}，路径：${idxFile}）`);
          }
        }
      }
    }
    if (contractLines.length || indexLines.length) {
      const parts = [];
      if (contractLines.length) {
        parts.push(
          '【跨部门共享契约（唯一接口/状态真相源，开工先对齐；变更对外接口收尾必同步）】\n' +
          contractLines.slice(0, 20).join('\n')
        );
      }
      if (indexLines.length) {
        parts.push('【项目统一资产索引（按需读取检索文档与素材）】\n' + indexLines.slice(0, 6).join('\n'));
      }
      blocks.push({ type: 'text', text: parts.join('\n\n').slice(0, 2600) });
    }

    // 2. Provide compact project conversation directory from lightweight chat_meta (scoped to department + ancestor HQ)
    const siblings = [];
    for (const m of listChatMetaStmt.all()) {
      if (!m || m.id === chat.id || m.archived || isParkingMetaChat(m)) continue;
      if (!isInDepartmentMemoryScope(m.cwd || '')) continue;
      if (!m.messageCount) continue;
      const relDir = relative(canonicalRootProj, m.cwd);
      const dateStr = m.updatedAt ? new Date(m.updatedAt).toISOString().slice(0, 10) : '';
      siblings.push({
        id: m.id,
        title: m.title || '新对话',
        relDir: relDir || '.',
        dateStr,
        updatedAt: m.updatedAt || 0,
        archivePath: join(m.cwd, '对话记录', m.id + '.md')
      });
    }
    siblings.sort((a, b) => b.updatedAt - a.updatedAt);
    if (siblings.length) {
      const crumbs = getFolderBreadcrumbs(chat.cwd, allWs).map(b => b.title).join(' / ');
      const scopeHint = isSubDepartment ? '（已按本部门 + 上级总部隔离，屏蔽平行兄弟部门噪音）' : '';
      const listLines = siblings.slice(0, 15).map(s =>
        `- 「${s.title}」（目录：${s.relDir}，日期：${s.dateStr}，归档文件：${s.archivePath}）`
      ).join('\n');
      blocks.push({
        type: 'text',
        text: `【项目分区上下文】当前对话位于项目「${crumbs}」${scopeHint}。当前作用域内已有以下活跃对话（完整记录均保存在对应目录的「对话记录/」中，如需深入了解可按需读取）：\n${listLines}`
      });
    }
  }

  // 3. Dynamic cross-conversation retrieval (first turn or explicit recall cues, high-relevance snippets only)
  const memoryQueryText = extractMemoryQueryText(userText);
  if (shouldRetrieveMemoryHistory(memoryQueryText, { isFirstTurn, isCurationChat })) {
    const { results } = searchChatsEngine({
      q: memoryQueryText,
      scopeCwd: canonicalRootProj,
      includeSubfolders: true,
      excludeChatId: chat.id,
      limit: 12,
      forMemory: true
    });
    const scopedResults = results.filter(r => isInDepartmentMemoryScope(r.cwd)).slice(0, 2);
    if (scopedResults.length) {
      let budget = 1200;
      const snippets = [];
      for (const r of scopedResults) {
        if (!r.snippet || !r.title) continue;
        const entry = `- 会话「${r.title}」（位于 ${r.folderLabel}，归档：${join(r.cwd, '对话记录', r.id + '.md')}）：\n  ${r.snippet}`;
        if (entry.length > budget) break;
        budget -= entry.length;
        snippets.push(entry);
      }
      if (snippets.length) {
        blocks.push({
          type: 'text',
          text: '以下是从当前作用域历史对话中自动检索到的高相关参考片段（以当前用户最新消息为准，如需完整上下文可读取对应归档文件）：\n' + snippets.join('\n')
        });
      }
    }
  }

  return blocks;
}

const token = randomBytes(24).toString('hex');
const mediaToken = randomBytes(24).toString('hex');
const install = CLI_INSTALL_DIR;
const cliStateDir = CLI_STATE_DIR;
const cliAppDir = CLI_APP_DIR;
const acp = new Antigravity({ executable: AGY_BIN, stateDir: cliStateDir, cwd: localWorkspace, diagnostics });

const safeSessionIdPattern = /^[a-f0-9-]+$/i;

function collectReferencedRemoteIds(excludeChatId) {
  const refs = new Set();
  for (const row of listChatMetaStmt.all()) {
    try {
      const parsed = JSON.parse(row.summaryJson);
      if (!parsed || parsed.id === excludeChatId) continue;
      if (typeof parsed.remote === 'string' && parsed.remote) refs.add(parsed.remote);
      if (typeof parsed.previousRemote === 'string' && parsed.previousRemote) refs.add(parsed.previousRemote);
      if (Array.isArray(parsed.previousRemotes)) {
        for (const id of parsed.previousRemotes) {
          if (typeof id === 'string' && id) refs.add(id);
        }
      }
    } catch {}
  }
  return refs;
}

function expandAndDeleteSummaryRows(rootIds, referencedIds, warnings) {
  const toDelete = new Set();
  for (const id of rootIds) {
    if (typeof id === 'string' && safeSessionIdPattern.test(id) && !referencedIds.has(id)) {
      toDelete.add(id);
    }
  }
  if (!toDelete.size) return toDelete;

  const summaryDbPath = join(cliAppDir, 'conversation_summaries.db');
  if (!statSync(summaryDbPath, { throwIfNoEntry: false })?.isFile()) return toDelete;

  let summaryDb;
  try {
    summaryDb = new DatabaseSync(summaryDbPath);
    summaryDb.exec('PRAGMA busy_timeout=3000;');
    const findChildren = summaryDb.prepare('SELECT conversation_id FROM conversation_summaries WHERE parent_conversation_id=?');
    const queue = Array.from(toDelete);
    while (queue.length) {
      const currentId = queue.shift();
      for (const row of findChildren.all(currentId)) {
        const childId = row?.conversation_id;
        if (typeof childId === 'string' && safeSessionIdPattern.test(childId) && !referencedIds.has(childId) && !toDelete.has(childId)) {
          toDelete.add(childId);
          queue.push(childId);
        }
      }
    }
    const delSummary = summaryDb.prepare('DELETE FROM conversation_summaries WHERE conversation_id=?');
    for (const id of toDelete) {
      delSummary.run(id);
    }
  } catch (error) {
    warnings.push('conversation_summaries.db: ' + error.message);
  } finally {
    try { summaryDb?.close(); } catch {}
  }
  return toDelete;
}

async function purgeChatLocalFiles(chat, openedSessionId) {
  const warnings = [];
  const removedSessions = [];
  const referencedIds = collectReferencedRemoteIds(chat.id);
  const candidateIds = new Set();
  if (typeof chat.remote === 'string' && chat.remote) candidateIds.add(chat.remote);
  if (typeof chat.previousRemote === 'string' && chat.previousRemote) candidateIds.add(chat.previousRemote);
  if (Array.isArray(chat.previousRemotes)) {
    for (const id of chat.previousRemotes) {
      if (typeof id === 'string' && id) candidateIds.add(id);
    }
  }
  if (typeof openedSessionId === 'string' && openedSessionId) candidateIds.add(openedSessionId);

  const sessionIds = expandAndDeleteSummaryRows(candidateIds, referencedIds, warnings);
  const annotationsDir = join(cliAppDir, 'annotations');
  let annotationFiles = null;
  if (sessionIds.size) {
    try {
      annotationFiles = await readdir(annotationsDir);
    } catch (error) {
      if (error.code !== 'ENOENT') warnings.push('annotations: ' + error.message);
    }
  }

  for (const sid of sessionIds) {
    sessionCache.delete(sid);
    const targets = [
      join(cliAppDir, 'brain', sid),
      join(cliAppDir, 'conversations', sid + '.db'),
      join(cliAppDir, 'conversations', sid + '.db-wal'),
      join(cliAppDir, 'conversations', sid + '.db-shm'),
      join(cliAppDir, 'conversations', sid + '.db-journal'),
      join(annotationsDir, sid + '.pbtxt')
    ];
    if (annotationFiles) {
      for (const fn of annotationFiles) {
        if (fn === sid || fn.startsWith(sid + '.')) {
          const full = join(annotationsDir, fn);
          if (!targets.includes(full)) targets.push(full);
        }
      }
    }
    for (const target of targets) {
      try {
        await rm(target, { recursive: true, force: true });
      } catch (error) {
        if (error.code !== 'ENOENT') warnings.push(target + ': ' + error.message);
      }
    }
    removedSessions.push(sid);
  }

  // Delete managed project markdown transcript if applicable.
  if (chat.managed && typeof chat.cwd === 'string' && chat.cwd && safeSessionIdPattern.test(chat.id)) {
    try {
      const realCwd = realpathSync(chat.cwd);
      const folder = join(realCwd, '对话记录');
      if (statSync(folder, { throwIfNoEntry: false })?.isDirectory() && realpathSync(folder) === folder) {
        await rm(join(folder, chat.id + '.md'), { force: true });
      }
    } catch (error) {
      if (error.code !== 'ENOENT') warnings.push('managed-md: ' + error.message);
    }
  }
  await rm(draftChatDir(chat.id), { recursive: true, force: true }).catch(() => {});

  // Clean up any unsent staged attachments belonging to this chat.
  for (const [uploadId, item] of Array.from(stagedAttachments.entries())) {
    if (item.chatId !== chat.id) continue;
    stagedAttachments.delete(uploadId);
    await unlink(item.localPath).catch(() => {});
    await rmdir(dirname(item.localPath)).catch(() => {});
  }

  // Clean up any persisted composer draft, draft attachments, sent attachments, and delegated briefs.
  await clearChatDraft(chat.id).catch(() => {});
  await rm(sentAttachmentDir(chat.id), { recursive: true, force: true }).catch(() => {});
  if (safeSessionIdPattern.test(chat.id)) {
    try {
      const briefFiles = await readdir(briefsDir).catch(() => []);
      const briefPrefix = chat.id + '-';
      for (const fn of briefFiles) {
        if (fn.startsWith(briefPrefix) && fn.endsWith('.md')) {
          await rm(join(briefsDir, fn), { force: true }).catch(() => {});
        }
      }
    } catch {}
  }

  diagnostics(`删除会话 ${chat.id}，已清理 CLI 本地会话: ${removedSessions.join(',') || '无'}${warnings.length ? '（警告: ' + warnings.join('; ') + '）' : ''}`);
  return { removedSessions, warnings };
}

const opened = new Map();
const connecting = new Map();
const loadingRemoteSessions = new Set();
const active = new Map();
const permissions = new Map();
const questions = new Map();
const sessionCache = new Map(); // sessionId -> { commands, usage }
const sseClients = new Set();
const chatQueues = new Map(); // chatId -> Array<{ id, text, attachments, attachmentsMeta, createdAt }>
const discardedChatIds = new Set();

function isBlankDiscardableChat(chatOrMeta, { ignoreDraft = false } = {}) {
  if (!chatOrMeta?.id) return false;
  const msgCount = Array.isArray(chatOrMeta.messages)
    ? chatOrMeta.messages.length
    : (Number(chatOrMeta.messageCount) || 0);
  if (msgCount > 0) return false;
  if (chatOrMeta.archived || chatOrMeta.pinned || chatOrMeta.projectPinned) return false;
  if (normalizeChatColorTag(chatOrMeta.colorTag)) return false;
  if (chatOrMeta.customTitle) return false;
  const title = String(chatOrMeta.title || '').trim();
  if (title && title !== '新对话') return false;
  if (chatOrMeta.createdBy === 'ai' || chatOrMeta.parentChatId) return false;
  if (String(chatOrMeta.notes || '').trim() || chatOrMeta.successor || chatOrMeta.threadPlan) return false;
  if (live(chatOrMeta) || opened.get(chatOrMeta.id)?.busy || (chatQueues.get(chatOrMeta.id)?.length || 0) > 0) return false;
  if (!ignoreDraft && hasDraftStmt.get(chatOrMeta.id)) return false;
  return true;
}

async function discardEmptyChat(chatId, { clearDraft = false, broadcastChange = true } = {}) {
  if (!SAFE_UUID_RE.test(String(chatId || ''))) {
    return { ok: true, discarded: false, reason: 'invalid_id' };
  }
  const current = readChat(get.get(chatId));
  if (!current) return { ok: true, discarded: false, reason: 'missing' };
  if (!isBlankDiscardableChat(current, { ignoreDraft: clearDraft })) {
    return { ok: true, discarded: false, reason: 'not_empty' };
  }
  const wasEphemeral = Boolean(current.ephemeral);
  if (connecting.has(chatId)) discardedChatIds.add(chatId);
  const openedEntry = opened.get(chatId);
  opened.delete(chatId);
  chatQueues.delete(chatId);
  if (clearDraft) await clearChatDraft(chatId).catch(() => {});
  deleteChatRecord(chatId);
  const cleanup = await purgeChatLocalFiles(current, openedEntry?.sessionId);
  if (broadcastChange && !wasEphemeral) broadcast({ type: 'chats_changed' });
  return { ok: true, discarded: true, cleanup };
}

function publicQueue(chatId) {
  return (chatQueues.get(chatId) || []).map(({ id, text, attachmentsMeta, toolsMeta, createdAt }) => ({
    id,
    text,
    attachmentsMeta: attachmentsMeta || [],
    toolsMeta: toolsMeta || [],
    createdAt
  }));
}

function broadcastQueue(chatId) {
  broadcast({ type: 'queue_updated', chatId, queue: publicQueue(chatId) });
}

const permissionModes = new Map([
  ['plan', 'plan'],
  ['default', 'default'],
  ['accept-edits', 'accept-edits'],
  ['auto', 'auto'],
  ['turbo', 'default']
]);
let dsh, dshPromise;

const broadcast = createSseBroadcaster(sseClients);

const speech = createSpeechRuntime({
  root,
  diagnostics,
  onStatus: (st) => broadcast({ type: 'speech_status', status: st })
});

// --- Native Swarm Service, Artifacts/Subagents Runtime & Built-in Slash Commands ---
const defaultWorkbenchDataDir = join(homedir(), 'Library/Application Support/AI Workbench');
const isDefaultWorkbenchData = !process.env.WORKBENCH_DATA || dataDir === defaultWorkbenchDataDir;
function getWorkbenchBrainDirs() {
  return isDefaultWorkbenchData
    ? [
        join(cliAppDir, 'brain'),
        join(homedir(), '.gemini/antigravity-cli/brain'),
        join(homedir(), '.gemini/antigravity/brain')
      ]
    : [join(cliAppDir, 'brain')];
}
const swarmRuntime = createSwarmRuntime({ getBrainDirs: getWorkbenchBrainDirs });
const artifactsRuntime = createArtifactsRuntime({ getBrainDirs: getWorkbenchBrainDirs });

function readProjectSecurityPolicies() {
  try {
    const raw = getKv.get('project_security_policy')?.value;
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeProjectSecurityPolicies(map) {
  setKv.run('project_security_policy', JSON.stringify(map || {}));
}

function normalizeActiveTools(raw) {
  if (!raw || typeof raw !== 'object') return { mcps: [], skills: [] };
  const cleanList = (arr) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      const val = String(item || '').trim().slice(0, 120);
      if (!val || seen.has(val)) continue;
      seen.add(val);
      out.push(val);
      if (out.length >= 10) break;
    }
    return out;
  };
  return { mcps: cleanList(raw.mcps), skills: cleanList(raw.skills) };
}

async function buildToolsMeta(activeTools) {
  const out = [];
  if (activeTools?.mcps?.length) {
    const catalog = await mcpCatalog(install).catch(() => []);
    const byId = new Map(catalog.map(m => [m.id, m]));
    for (const id of activeTools.mcps) {
      const info = byId.get(id);
      out.push({ kind: 'mcp', id, label: info?.displayName || id });
    }
  }
  if (activeTools?.skills?.length) {
    for (const name of activeTools.skills) {
      out.push({ kind: 'skill', id: name, label: '/' + name });
    }
  }
  return out;
}

const BUILTIN_SLASH_COMMANDS = [
  {
    name: 'swarm',
    displayName: '蜂群并行协作',
    description: '（蜂群模式 · 消耗较多额度）启动蜂后主控与多只独立工蜂并行开发，通过共享看板 @ 唤醒协作、交叉验收与死锁巡检'
  },
  {
    name: 'teamwork',
    displayName: '自主代理团队',
    description: '召唤多代理团队自主分工攻克大型复杂项目'
  },
  {
    name: 'plan',
    displayName: '深度规划模式',
    description: '动手执行前先进行严谨的分步规划与方案对齐'
  },
  {
    name: 'goal',
    displayName: '持续达成目标',
    description: '面向长耗时任务持续自主推进与验证，直到目标彻底完成'
  },
  {
    name: 'boost',
    displayName: '多视角深度增强',
    description: '融合深度思考、策略规划、多视角审视与严格验证'
  },
  {
    name: 'grill-me',
    displayName: '交互式需求对齐',
    description: '通过结构化追问采访帮你厘清设计决策与边界条件'
  },
  {
    name: 'compact',
    displayName: '压缩上下文',
    description: '总结并压缩当前对话历史，释放模型上下文窗口空间'
  },
  {
    name: 'browser',
    displayName: '浏览器自动化',
    description: '启用浏览器访问、网页交互与前端自动化测试能力'
  },
  {
    name: 'schedule',
    displayName: '定时与周期任务',
    description: '设置一次性延时唤醒或 Cron 周期性后台执行指令'
  },
  {
    name: 'learn',
    displayName: '经验沉淀学习',
    description: '将本次纠正或复杂排障经验持久化为后续任务规范'
  }
];
const BUILTIN_CMD_MAP = new Map(BUILTIN_SLASH_COMMANDS.map(c => [c.name, c]));

function mergeBuiltinCommands(acpCommands = []) {
  const seen = new Set();
  const out = [];
  const source = Array.isArray(acpCommands) && acpCommands.length ? acpCommands : BUILTIN_SLASH_COMMANDS;
  for (const c of source) {
    const name = String(c?.name || '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const preset = BUILTIN_CMD_MAP.get(name);
    out.push({
      name,
      displayName: preset?.displayName || '',
      description: preset?.description || String(c?.description || '').trim(),
      group: 'builtin'
    });
  }
  for (const preset of BUILTIN_SLASH_COMMANDS) {
    if (seen.has(preset.name)) continue;
    seen.add(preset.name);
    out.push({
      name: preset.name,
      displayName: preset.displayName,
      description: preset.description,
      group: 'builtin'
    });
  }
  // Put /swarm first among builtin commands for quick discovery
  out.sort((a, b) => (a.name === 'swarm' ? -1 : b.name === 'swarm' ? 1 : 0));
  return out;
}

function publicSwarmSummary(summary) {
  if (!summary) return null;
  const { etag, ...rest } = summary;
  return rest;
}

const lastSwarmEtagByChat = new Map(); // chatId -> etag
const swarmSessionsByChat = new Map();
function pollActiveSwarms() {
  if (!sseClients.size) return;
  const candidateChatIds = new Set(opened.keys());
  for (const turn of active.values()) {
    if (turn?.chat?.id) candidateChatIds.add(turn.chat.id);
  }
  for (const chatId of lastSwarmEtagByChat.keys()) {
    candidateChatIds.add(chatId);
  }
  for (const chatId of swarmSessionsByChat.keys()) {
    if (!candidateChatIds.has(chatId)) swarmSessionsByChat.delete(chatId);
  }
  for (const chatId of candidateChatIds) {
    const revision = getChatRevision.get(chatId);
    if (!revision) {
      swarmSessionsByChat.delete(chatId);
      lastSwarmEtagByChat.delete(chatId);
      continue;
    }
    let cached = swarmSessionsByChat.get(chatId);
    if (cached?.rev !== revision.rev) {
      const row = getSwarmSessions.get(chatId);
      if (!row?.sessions) continue;
      const [remote, previousRemote, previousRemotes] = JSON.parse(row.sessions);
      cached = { rev: row.rev, sessions: { remote, previousRemote, previousRemotes } };
      swarmSessionsByChat.set(chatId, cached);
    }
    const summary = swarmRuntime.getSummaryForChat(cached.sessions);
    const nextEtag = summary?.etag || '';
    const prevEtag = lastSwarmEtagByChat.get(chatId) || '';
    if (nextEtag !== prevEtag) {
      if (nextEtag) lastSwarmEtagByChat.set(chatId, nextEtag);
      else lastSwarmEtagByChat.delete(chatId);
      broadcast({
        type: 'swarm_update',
        chatId,
        summary: publicSwarmSummary(summary)
      });
    }
  }
}
const swarmWatchTimer = setInterval(pollActiveSwarms, 1500);
swarmWatchTimer.unref?.();

// --- Account Quota & Credits Service (zero-token agy CLI commands) ---
const agyExecutable = process.env.WORKBENCH_AGY_BIN || join(install, 'bin/agy');
const QUOTA_KV_KEY = 'account_quota_v1';
const QUOTA_USAGE_TTL_MS = 3 * 60 * 1000;
const QUOTA_CREDITS_TTL_MS = 15 * 60 * 1000;
const QUOTA_MANUAL_COOLDOWN_MS = 10 * 1000;
const QUOTA_TURN_DEBOUNCE_MS = 3000;
const QUOTA_TURN_MIN_INTERVAL_MS = 60 * 1000;
const QUOTA_CMD_TIMEOUT_MS = 25 * 1000;

function readPreferencesSync() {
  try {
    const row = getKv.get('preferences');
    return row ? JSON.parse(row.value) : {};
  } catch {
    return {};
  }
}

function isQuotaAutoRefreshEnabled() {
  return readPreferencesSync().quotaAutoRefresh !== false;
}

function loadQuotaCache() {
  const empty = {
    fetchedAt: 0,
    description: '',
    groups: [],
    credits: null,
    error: '',
    errorKind: null
  };
  try {
    const row = getKv.get(QUOTA_KV_KEY);
    if (!row) return empty;
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      fetchedAt: Number(parsed.fetchedAt) || 0,
      description: typeof parsed.description === 'string' ? parsed.description : '',
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
      credits: parsed.credits && typeof parsed.credits === 'object' ? parsed.credits : null,
      error: '',
      errorKind: null
    };
  } catch {
    return empty;
  }
}

let quotaState = loadQuotaCache();
let quotaRefreshPromise = null;
let lastQuotaAttemptAt = 0;
let quotaTurnTimer = null;

function persistQuotaCache() {
  try {
    setKv.run(QUOTA_KV_KEY, JSON.stringify({
      fetchedAt: quotaState.fetchedAt,
      description: quotaState.description,
      groups: quotaState.groups,
      credits: quotaState.credits
    }));
  } catch {}
}

function classifyQuotaError(message) {
  const text = String(message || '');
  if (/EOF|ECONN|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|timeout|timed out|proxy|TLS|socket|network|dial tcp|lookup|connection reset/i.test(text)) {
    return 'network';
  }
  if (/login|unauthenticated|unauthorized|credential|eligibility|oauth|token|forbidden|permission|not logged in/i.test(text)) {
    return 'auth';
  }
  return 'cli';
}

function formatQuotaErrorMessage(raw, kind) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (kind === 'network') return '网络连接或代理波动，暂时无法刷新额度（可稍后重试）。';
  if (kind === 'auth') return '账户登录态失效或权限受限，请在终端执行 agy acp --login 重新登录。';
  return clean ? clean.slice(0, 180) : '获取账户额度失败，请稍后重试。';
}

function parseAgyJsonOutput(stdout) {
  const raw = String(stdout || '').trim();
  if (!raw) throw Error('CLI 未返回额度数据。');
  try {
    return JSON.parse(raw);
  } catch {
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].startsWith('{') && lines[i].endsWith('}')) {
        try { return JSON.parse(lines[i]); } catch {}
      }
    }
    throw Error('无法解析 CLI 返回的额度数据。');
  }
}

async function runAgySlashCommand(slashCmd) {
  const env = { ...process.env, PATH: USER_PATH };
  const execOnce = async () => {
    let stdout = '';
    let stderr = '';
    try {
      const res = await runFile(agyExecutable, ['--output-format', 'json', '-p', slashCmd], {
        env,
        cwd: localWorkspace,
        timeout: QUOTA_CMD_TIMEOUT_MS,
        maxBuffer: 2 * 1024 * 1024
      });
      stdout = res.stdout;
      stderr = res.stderr;
    } catch (err) {
      stdout = err.stdout || '';
      stderr = err.stderr || '';
      if (stdout) {
        try {
          const parsed = parseAgyJsonOutput(stdout);
          if (parsed?.status === 'ERROR' && parsed.error) {
            throw Error(parsed.error);
          }
        } catch (inner) {
          if (inner?.message && inner.message !== '无法解析 CLI 返回的额度数据。') throw inner;
        }
      }
      const detail = String(stderr || err.message || '').trim();
      throw Error(detail || `执行 ${slashCmd} 失败`);
    }
    const parsed = parseAgyJsonOutput(stdout);
    if (parsed?.status === 'ERROR') {
      throw Error(parsed.error || `执行 ${slashCmd} 返回错误`);
    }
    if (!parsed?.command?.data) {
      throw Error(`CLI 未返回 ${slashCmd} 结构化数据。`);
    }
    return parsed.command.data;
  };

  try {
    return await execOnce();
  } catch (err) {
    if (classifyQuotaError(err.message) === 'network') {
      await new Promise(resolve => setTimeout(resolve, 800));
      return await execOnce();
    }
    throw err;
  }
}

function normalizeUsageData(data) {
  const groups = (Array.isArray(data?.groups) ? data.groups : []).map((g, idx) => {
    const rawName = String(g?.name || `Group ${idx + 1}`).trim();
    const lower = rawName.toLowerCase();
    const id = lower.includes('gemini')
      ? 'gemini'
      : (lower.includes('claude') || lower.includes('gpt') || lower.includes('3p'))
        ? 'third-party'
        : (lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `group-${idx + 1}`);
    const label = id === 'gemini' ? 'Gemini 模型' : id === 'third-party' ? 'Claude / GPT 模型' : rawName;
    const desc = String(g?.description || '').trim();
    const modelsText = desc.replace(/^models within this group:\s*/i, '').trim();
    const models = modelsText ? modelsText.split(/\s*,\s*/).filter(Boolean) : [];
    const buckets = (Array.isArray(g?.buckets) ? g.buckets : []).map((b, bIdx) => {
      const win = String(b?.window || '').toLowerCase();
      const rawFrac = Number(b?.remaining_fraction);
      const frac = Number.isFinite(rawFrac) ? Math.min(1, Math.max(0, rawFrac)) : 0;
      const resetTime = typeof b?.reset_time === 'string' ? b.reset_time : '';
      const resetMs = resetTime ? Date.parse(resetTime) : NaN;
      const hasActiveReset = Number.isFinite(resetMs) && new Date(resetMs).getUTCFullYear() >= 2000;
      return {
        id: String(b?.id || `${id}-${win || bIdx}`),
        window: win || 'other',
        name: String(b?.name || ''),
        label: win === '5h' ? '5 小时额度' : win === 'weekly' ? '每周额度' : String(b?.name || '额度'),
        description: String(b?.description || ''),
        remainingFraction: frac,
        remainingPercent: Math.round(frac * 100),
        resetTime,
        hasActiveReset
      };
    });
    const order = { '5h': 0, weekly: 1 };
    buckets.sort((a, b) => (order[a.window] ?? 9) - (order[b.window] ?? 9));
    return { id, name: rawName, label, description: desc, models, buckets };
  });
  return {
    description: String(data?.description || '').trim(),
    groups
  };
}

function normalizeCreditsData(data) {
  const remaining = Number(data?.remaining_credits);
  const rawUri = String(data?.upgrade_uri || '').trim();
  let upgradeUri = '';
  if (rawUri) {
    try {
      const parsed = new URL(rawUri);
      if (parsed.protocol === 'https:') upgradeUri = parsed.href;
    } catch {}
  }
  return {
    remaining: Number.isFinite(remaining) ? remaining : null,
    upgradeUri,
    fetchedAt: Date.now()
  };
}

function getPublicQuotaState() {
  const now = Date.now();
  const hasData = quotaState.groups.length > 0 && quotaState.fetchedAt > 0;
  const expired = hasData && (now - quotaState.fetchedAt >= QUOTA_USAGE_TTL_MS);
  const stale = hasData && (Boolean(quotaState.error) || expired);
  const status = hasData
    ? (stale ? 'stale' : 'ok')
    : (quotaRefreshPromise ? 'loading' : (quotaState.error ? 'error' : 'empty'));
  return {
    status,
    refreshing: Boolean(quotaRefreshPromise),
    fetchedAt: quotaState.fetchedAt,
    stale,
    error: quotaState.error || '',
    errorKind: quotaState.errorKind || null,
    description: quotaState.description || '',
    groups: quotaState.groups,
    credits: quotaState.credits,
    autoRefresh: isQuotaAutoRefreshEnabled()
  };
}

function broadcastQuotaUpdate() {
  broadcast({ type: 'quota_update', quota: getPublicQuotaState() });
}

function refreshQuota({ force = false, includeCredits = false, reason = 'manual' } = {}) {
  if (quotaRefreshPromise) return quotaRefreshPromise;
  const now = Date.now();
  const needsCredits = includeCredits && !quotaState.credits?.fetchedAt;
  if (!force && !needsCredits && quotaState.fetchedAt && !quotaState.error && (now - quotaState.fetchedAt < QUOTA_MANUAL_COOLDOWN_MS)) {
    return Promise.resolve({ ...getPublicQuotaState(), throttled: true });
  }
  lastQuotaAttemptAt = now;
  const run = (async () => {
    try {
      const usageRaw = await runAgySlashCommand('/usage');
      const normalized = normalizeUsageData(usageRaw);
      quotaState.description = normalized.description;
      quotaState.groups = normalized.groups;
      quotaState.fetchedAt = Date.now();
      quotaState.error = '';
      quotaState.errorKind = null;

      const creditsStale = !quotaState.credits?.fetchedAt || (Date.now() - quotaState.credits.fetchedAt >= QUOTA_CREDITS_TTL_MS);
      if (includeCredits || creditsStale) {
        try {
          const creditsRaw = await runAgySlashCommand('/credits');
          quotaState.credits = normalizeCreditsData(creditsRaw);
        } catch (creditsErr) {
          diagnostics(`获取 AI Credits 失败（已保留旧值）: ${creditsErr.message}`);
        }
      }
      persistQuotaCache();
    } catch (err) {
      const kind = classifyQuotaError(err.message);
      quotaState.errorKind = kind;
      quotaState.error = formatQuotaErrorMessage(err.message, kind);
      diagnostics(`刷新账户额度失败 (${reason}/${kind}): ${err.message}`);
    } finally {
      quotaRefreshPromise = null;
      broadcastQuotaUpdate();
    }
    return getPublicQuotaState();
  })();
  quotaRefreshPromise = run;
  broadcastQuotaUpdate();
  return run;
}

function scheduleQuotaRefreshAfterTurn() {
  if (!isQuotaAutoRefreshEnabled()) return;
  clearTimeout(quotaTurnTimer);
  quotaTurnTimer = setTimeout(() => {
    quotaTurnTimer = null;
    if (!isQuotaAutoRefreshEnabled() || quotaRefreshPromise) return;
    if (Date.now() - lastQuotaAttemptAt < QUOTA_TURN_MIN_INTERVAL_MS) return;
    void refreshQuota({ force: true, includeCredits: false, reason: 'turn_done' });
  }, QUOTA_TURN_DEBOUNCE_MS);
}

// --- Gemini Desktop Bridge Quota, Models & Direct Execution State ---
const GEMINI_BRIDGE_KV_KEY = 'gemini_bridge_state_v1';
const geminiDirectActive = new Map(); // chatId -> AbortController

function loadGeminiBridgeCache() {
  try {
    const raw = getKv.get(GEMINI_BRIDGE_KV_KEY)?.value;
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        quota: parsed.quota || null,
        modelsByMode: parsed.modelsByMode && typeof parsed.modelsByMode === 'object' ? parsed.modelsByMode : {}
      };
    }
  } catch {}
  return { quota: null, modelsByMode: {} };
}

const geminiBridgeState = {
  ...loadGeminiBridgeCache(),
  refreshingQuota: false,
  refreshingModels: false
};

function persistGeminiBridgeCache() {
  try {
    setKv.run(GEMINI_BRIDGE_KV_KEY, JSON.stringify({
      quota: geminiBridgeState.quota,
      modelsByMode: geminiBridgeState.modelsByMode
    }));
  } catch {}
}

function isGeminiBridgeAvailable() {
  return isBridgeInstalled() && isManagedBridgeMcpEnabled('gemini-desktop', install);
}

function getPublicGeminiBridgeState() {
  const available = isGeminiBridgeAvailable();
  return {
    installed: available,
    mcpEnabled: isManagedBridgeMcpEnabled('gemini-desktop', install),
    quota: geminiBridgeState.quota,
    modelsByMode: geminiBridgeState.modelsByMode,
    refreshingQuota: geminiBridgeState.refreshingQuota,
    refreshingModels: geminiBridgeState.refreshingModels,
    busy: geminiDirectActive.size > 0
  };
}

function broadcastGeminiBridgeState() {
  broadcast({ type: 'gemini_bridge_update', state: getPublicGeminiBridgeState() });
}

async function refreshGeminiBridgeQuota() {
  if (geminiBridgeState.refreshingQuota) return getPublicGeminiBridgeState();
  geminiBridgeState.refreshingQuota = true;
  broadcastGeminiBridgeState();
  try {
    const [health, quota] = await Promise.all([
      fetchBridgeHealth().catch(() => null),
      fetchBridgeQuota()
    ]);
    geminiBridgeState.quota = {
      ...quota,
      ...(health ? { healthStatus: health.status } : {})
    };
    persistGeminiBridgeCache();
  } catch (err) {
    geminiBridgeState.quota = {
      ...(geminiBridgeState.quota || {}),
      status: 'error',
      fetchedAt: Date.now(),
      error: err?.message || '查询 Gemini 桌面端额度失败。'
    };
  } finally {
    geminiBridgeState.refreshingQuota = false;
    broadcastGeminiBridgeState();
  }
  return getPublicGeminiBridgeState();
}

async function refreshGeminiBridgeModels(mode = 'chat') {
  const safeMode = mode === 'task' ? 'task' : 'chat';
  if (geminiBridgeState.refreshingModels) return getPublicGeminiBridgeState();
  geminiBridgeState.refreshingModels = true;
  broadcastGeminiBridgeState();
  try {
    const data = await fetchBridgeModels(safeMode);
    geminiBridgeState.modelsByMode[safeMode] = { ...data, error: '' };
    persistGeminiBridgeCache();
  } catch (err) {
    const prev = geminiBridgeState.modelsByMode[safeMode];
    geminiBridgeState.modelsByMode[safeMode] = {
      mode: safeMode,
      selected: prev?.selected || '',
      models: Array.isArray(prev?.models) ? prev.models : [],
      fetchedAt: Date.now(),
      error: err?.message || '读取 Gemini 桌面端模型失败。'
    };
  } finally {
    geminiBridgeState.refreshingModels = false;
    broadcastGeminiBridgeState();
  }
  return getPublicGeminiBridgeState();
}

function disconnectGeminiBridgeLink(chat) {
  if (!chat?.geminiDirect) return false;
  const activeCtrl = geminiDirectActive.get(chat.id);
  if (activeCtrl) {
    try { activeCtrl.abort(); } catch {}
  }
  const hadLink = Boolean(
    chat.geminiDirect.enabled ||
    chat.geminiDirect.lastTaskId ||
    chat.geminiDirect.pendingReleaseTaskId
  );
  if (!hadLink) return false;
  chat.geminiDirect = {
    ...chat.geminiDirect,
    enabled: false,
    lastTaskId: '',
    pendingReleaseTaskId: ''
  };
  return true;
}

async function runGeminiDirectTurn(req, res, chat, { text, data }) {
  if (!isGeminiBridgeAvailable()) {
    throw Error('Gemini 桌面端桥接未开启或未安装，请在「规则与工具 → MCP」开启 gemini-desktop 后再试。');
  }
  if (geminiDirectActive.has(chat.id)) {
    return json(res, 409, { error: '当前对话正在等待 Gemini 桌面端回复。' });
  }
  if (geminiDirectActive.size > 0) {
    return json(res, 409, { error: '另一个对话正在使用 Gemini 桌面端，请稍候完成后再发。' });
  }

  const directCfg = {
    enabled: true,
    mode: chat.geminiDirect?.mode === 'task' ? 'task' : 'chat',
    model: typeof chat.geminiDirect?.model === 'string' ? chat.geminiDirect.model : '',
    lastTaskId: typeof chat.geminiDirect?.lastTaskId === 'string' ? chat.geminiDirect.lastTaskId : ''
  };
  const startedAt = Date.now();
  const taskId = `wb_${String(chat.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 12)}_${startedAt.toString(36)}`;
  const continueFromTaskId = directCfg.lastTaskId || '';
  const isContinuingBridge = Boolean(continueFromTaskId);

  const activeTools = normalizeActiveTools(data.tools);
  const toolsMeta = await buildToolsMeta(activeTools);
  const attachments = await resolveAttachments(chat, data.attachments);
  const attachmentsMeta = await persistSentAttachments(chat.id, attachments);
  for (const file of attachments) if (file.uploadId) stagedAttachments.delete(file.uploadId);

  // Gemini Desktop maps 1-to-1 to a persistent conversation (continue_from_task_id);
  // inject project rules/memory cards only on its opening turn, never on Turn 2+.
  const promptBlocks = await buildPromptForMessage(chat, text, attachments, activeTools, {
    includeProjectMemory: !isContinuingBridge,
    includeCarryoverHistory: false
  });

  let projectAgentsText = '';
  let historyText = '';
  const priorMsgs = Array.isArray(chat.messages) ? chat.messages : [];
  const lastAssistant = [...priorMsgs].reverse().find(m => m?.role === 'assistant');
  const needsHistoryCarryover = !continueFromTaskId
    ? priorMsgs.length > 0
    : Boolean(lastAssistant && lastAssistant.meta?.source !== 'gemini-desktop');

  if (!continueFromTaskId && chat.cwd && chat.cwd !== canonicalLocalWorkspace()) {
    try {
      const agentsFile = join(chat.cwd, 'AGENTS.md');
      if (statSync(agentsFile, { throwIfNoEntry: false })?.isFile()) {
        projectAgentsText = readFileSync(agentsFile, 'utf8');
      }
    } catch {}
  }

  if (needsHistoryCarryover) {
    if (!continueFromTaskId) {
      historyText = formatDualAnchoredHistory(priorMsgs, { totalBudget: 6000, headMsgCount: 2, headBudget: 1600 });
    } else {
      let lastBridgeIdx = -1;
      for (let i = priorMsgs.length - 1; i >= 0; i--) {
        if (priorMsgs[i]?.role === 'assistant' && priorMsgs[i]?.meta?.source === 'gemini-desktop') {
          lastBridgeIdx = i;
          break;
        }
      }
      const deltaMsgs = priorMsgs.slice(lastBridgeIdx + 1);
      if (deltaMsgs.length > 0) {
        historyText = formatDualAnchoredHistory(deltaMsgs, { totalBudget: 4500, headMsgCount: 2, headBudget: 1200 });
      }
    }
  }

  const messageToSend = assembleGeminiBridgePrompt({
    promptBlocks,
    projectAgentsText,
    historyText,
    userText: text
  });

  if (!chat.messages.length && !chat.customTitle) chat.title = buildInstantFallbackTitle(text);
  const userMsg = {
    role: 'user',
    text,
    time: startedAt,
    ...(attachmentsMeta.length ? { attachmentsMeta } : {}),
    ...(toolsMeta.length ? { toolsMeta } : {}),
    meta: { route: 'gemini-desktop', bridgeMode: directCfg.mode }
  };
  chat.messages.push(userMsg);
  chat.pending = process.pid;
  delete chat.lastError;
  const wasEphemeral = Boolean(chat.ephemeral);
  if (wasEphemeral) delete chat.ephemeral;
  save(chat, { touchUpdatedAt: true });
  if (wasEphemeral) {
    try { archiveChat(chat); } catch {}
    broadcast({ type: 'chats_changed' });
  }
  if (data.summary !== true) await clearChatDraft(chat.id, text).catch(() => {});

  const ctrl = new AbortController();
  geminiDirectActive.set(chat.id, ctrl);

  if (data.background === true) {
    json(res, 202, { title: chat.title, userMessage: userMsg, messageCount: chat.messages.length });
  } else {
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  }

  broadcast({ type: 'turn_started', ...turnSsePayload(chat, { userMessage: userMsg }) });
  broadcast({
    type: 'turn_update',
    chatId: chat.id,
    seq: 1,
    kind: 'text',
    mode: 'block_set',
    blockIndex: 0,
    blockCount: 1,
    block: { type: 'text', text: '' },
    activity: '正在通过 Gemini 桌面端提交（消耗 Gemini 独立额度，0 Antigravity 消耗）…'
  });

  let seq = 1;
  try {
    const result = await runBridgeTurn({
      taskId,
      message: messageToSend,
      mode: directCfg.mode,
      directory: directCfg.mode === 'task' ? chat.cwd : '',
      model: directCfg.model,
      continueFromTaskId,
      onPoll: ({ elapsedSec }) => {
        seq++;
        broadcast({
          type: 'turn_update',
          chatId: chat.id,
          seq,
          kind: 'text',
          mode: 'block_set',
          blockIndex: 0,
          blockCount: 1,
          block: { type: 'text', text: '' },
          activity: `Gemini 桌面端正在生成…（已用 ${elapsedSec}s，未消耗 Antigravity 额度）`
        });
      },
      signal: ctrl.signal
    });

    const endedAt = Date.now();
    const modelName = directCfg.model ? `${directCfg.model} · Gemini 桌面端` : 'Gemini 桌面端';
    const assistantMsg = {
      role: 'assistant',
      text: result.reply,
      time: endedAt,
      meta: {
        model: modelName,
        source: 'gemini-desktop',
        quotaSource: 'gemini-desktop',
        bridgeMode: directCfg.mode,
        taskId: result.taskId,
        stopReason: 'end_turn',
        durationMs: endedAt - startedAt,
        endedAt
      }
    };
    chat.messages.push(assistantMsg);
    chat.geminiDirect = {
      ...directCfg,
      enabled: true,
      lastTaskId: result.taskId,
      pendingReleaseTaskId: ''
    };
    delete chat.lastError;
  } catch (err) {
    if (err?.name === 'AbortError') {
      chat.lastError = '已停止等待 Gemini 桌面端回复。';
      chat.geminiDirect = { ...directCfg, enabled: true, pendingReleaseTaskId: taskId };
    } else {
      chat.lastError = err?.message || 'Gemini 桌面端运行失败。';
      if (err?.taskId) {
        chat.geminiDirect = { ...directCfg, enabled: true, pendingReleaseTaskId: err.taskId };
      }
      broadcast({ type: 'turn_error', chatId: chat.id, error: chat.lastError });
    }
  } finally {
    geminiDirectActive.delete(chat.id);
    delete chat.pending;
    const latestChat = readChat(get.get(chat.id));
    if (latestChat?.archived) {
      chat.archived = true;
      disconnectGeminiBridgeLink(chat);
    }
    save(chat, { touchUpdatedAt: true });
    archiveChat(chat);
    broadcast({ type: 'turn_done', ...turnSsePayload(chat) });
    if (data.background !== true && !res.writableEnded) res.end();
  }
}

function findEntryByRemote(sessionId) {
  for (const [chatId, entry] of opened.entries()) {
    if (entry.sessionId === sessionId) return { chatId, entry };
  }
  return null;
}

function findChatByRemote(sessionId) {
  if (!sessionId) return null;
  const hit = findEntryByRemote(sessionId);
  if (hit) {
    const row = get.get(hit.chatId);
    if (row) return { chat: readChat(row), entry: hit.entry, chatId: hit.chatId };
  }
  const metaHit = findChatIdByRemoteStmt.get(sessionId);
  if (metaHit?.id) {
    const row = get.get(metaHit.id);
    if (row) {
      const chat = readChat(row);
      return { chat, entry: opened.get(chat.id) || null, chatId: chat.id };
    }
  }
  return null;
}

function recordTouchedPath(chat, value) {
  if (!value || typeof value !== 'string') return;
  const cleaned = value.trim();
  if (!cleaned) return;
  if (!Array.isArray(chat.touchedPaths)) chat.touchedPaths = [];
  if (!chat.touchedPaths.includes(cleaned)) {
    chat.touchedPaths.push(cleaned);
    if (chat.touchedPaths.length > 100) chat.touchedPaths.shift();
  }
}

function extractPathsFromInput(chat, rawInput, locations) {
  if (Array.isArray(locations)) {
    for (const loc of locations) {
      if (typeof loc === 'string') recordTouchedPath(chat, loc);
      else if (loc && typeof loc.path === 'string') recordTouchedPath(chat, loc.path);
    }
  }
  if (rawInput && typeof rawInput === 'object') {
    for (const k of ['path', 'file_path', 'target_file', 'TargetFile', 'AbsolutePath', 'filePath', 'filename']) {
      if (typeof rawInput[k] === 'string') recordTouchedPath(chat, rawInput[k]);
    }
  }
}

function buildChatTurnOutline(msgs) {
  if (!Array.isArray(msgs) || !msgs.length) return [];
  const outline = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m?.role !== 'user') continue;
    const q = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 120) || '（附件消息）';
    let reply = '';
    for (let j = i + 1; j < msgs.length; j++) {
      if (msgs[j]?.role === 'user') break;
      if (msgs[j]?.role === 'assistant' && msgs[j].text) {
        reply = String(msgs[j].text).replace(/\s+/g, ' ').trim().slice(0, 150);
        if (reply) break;
      }
    }
    outline.push({ idx: i, question: q, reply, time: m.time || null });
  }
  return outline;
}

const PARKING_META_TITLE_RE = /^(整理停车场|回收提炼\s*\[|记忆整理|整理记忆)/;
function isParkingMetaChat(row) {
  if (!row) return false;
  if (row.parkingMeta) return true;
  const title = String(row.title || '').trim();
  if (PARKING_META_TITLE_RE.test(title)) return true;
  if (typeof row.summaryJson === 'string' && row.summaryJson.includes('"parkingMeta":true')) return true;
  return false;
}

const parkingStatusCache = new Map();
function computeParkingStatus(cwd) {
  if (!cwd || !isSafeProjectScaffoldDir(cwd)) {
    return { inboxCount: 0, pendingArchivedCount: 0, total: 0, heat: 'calm', managed: false };
  }
  let target = cwd;
  try { target = realpathSync(cwd); } catch {}
  const now = Date.now();
  const cached = parkingStatusCache.get(target);
  if (cached && now - cached.at < 2000) return cached.value;

  let inboxCount = 0;
  const inboxDir = join(target, '_inbox');
  if (statSync(inboxDir, { throwIfNoEntry: false })?.isDirectory()) {
    try {
      for (const e of readdirSync(inboxDir, { withFileTypes: true })) {
        if (e.name.startsWith('.') || INBOX_SYSTEM_FILES.has(e.name)) continue;
        inboxCount++;
      }
    } catch {}
  }
  let pendingArchivedCount = 0;
  try {
    for (const row of listChatMetaStmt.all()) {
      if (!row || !row.archived || isParkingMetaChat(row)) continue;
      if ((row.cwd || '') !== target) continue;
      if ((Number(row.messageCount) || 0) > 0 && (Number(row.updatedAt) || 0) > (Number(row.lastCuratedAt) || 0)) {
        pendingArchivedCount++;
      }
    }
  } catch {}
  const total = inboxCount + pendingArchivedCount;
  const heat = total >= 12 ? 'overheat' : total >= 6 ? 'hot' : total >= 1 ? 'warm' : 'calm';
  const value = { inboxCount, pendingArchivedCount, total, heat, managed: true };
  parkingStatusCache.set(target, { at: now, value });
  return value;
}

function plain(chat, { includeMessages = true, tailLimit = 0 } = {}) {
  const activeTurn = chat.remote ? active.get(chat.remote) : null;
  const isWorking = live(chat);
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
  const lastPreview = lastMsg
    ? String(lastMsg.text || '').replace(/\s+/g, ' ').trim().slice(0, 110)
    : '';
  let messagesStart = 0;
  let slicedMessages = msgs;
  if (includeMessages && tailLimit > 0 && msgs.length > tailLimit) {
    messagesStart = Math.max(0, msgs.length - tailLimit);
    if (messagesStart > 0 && msgs[messagesStart]?.role === 'assistant' && msgs[messagesStart - 1]?.role === 'user') {
      messagesStart--;
    }
    slicedMessages = msgs.slice(messagesStart);
  }
  const unackedChildEvents = unackedChildEventCounts.get(chat.id) || 0;
  const out = {
    id: chat.id,
    permissionMode: permissionMode(chat),
    archived: !!chat.archived,
    pinned: !!chat.pinned,
    projectPinned: !!chat.projectPinned,
    colorTag: normalizeChatColorTag(chat.colorTag),
    topicSummary: String(chat.topicSummary || '').trim() || deriveTopicSummaryFallback(chat),
    customTopicSummary: !!chat.customTopicSummary,
    topicTags: Array.isArray(chat.topicTags) && chat.topicTags.length ? chat.topicTags.slice(0, 16) : deriveReadableTopicsFallback(chat),
    customTopicTags: !!chat.customTopicTags,
    title: chat.title,
    customTitle: !!chat.customTitle,
    titleHistory: Array.isArray(chat.titleHistory) ? chat.titleHistory.slice(-12) : [],
    cwd: chat.cwd,
    notes: chat.notes || '',
    successor: chat.successor,
    handoff: computeHandoffState(chat),
    nearLimit: nearLimit(chat),
    usage: chat.usage,
    plan: chat.plan || [],
    touchedPaths: chat.touchedPaths || [],
    updatedAt: chat.updatedAt || 0,
    working: isWorking,
    waitingQuestion: Boolean(activeTurn?.question),
    waitingApproval: Boolean(activeTurn?.approval),
    interrupted: !!chat.pending && !isWorking,
    resumable: !isWorking && Boolean(detectInterruptedTask(chat, { wasInterrupted: !!chat.pending && !isWorking, prevError: chat.lastError || '' })),
    lastError: chat.lastError || '',
    ...(chat.ephemeral ? { ephemeral: true } : {}),
    ...(chat.parkingMeta ? { parkingMeta: true } : {}),
    ...(chat.createdBy ? { createdBy: chat.createdBy } : {}),
    ...(chat.parentChatId ? { parentChatId: chat.parentChatId } : {}),
    ...(chat.parentChatTitle ? { parentChatTitle: chat.parentChatTitle } : {}),
    ...(chat.threadPlan ? { threadPlan: stripInternalPlanFields(chat.threadPlan) } : {}),
    ...(chat.geminiDirect ? { geminiDirect: chat.geminiDirect } : {}),
    ...(unackedChildEvents > 0 ? { unackedChildEvents } : {}),
    hasDraft: Boolean(hasDraftStmt.get(chat.id)),
    queue: publicQueue(chat.id),
    swarm: publicSwarmSummary(swarmRuntime.getSummaryForChat(chat)),
    parking: computeParkingStatus(chat.cwd),
    messagesLoaded: includeMessages,
    messageCount: msgs.length,
    totalMessages: msgs.length,
    messagesStart,
    lastPreview
  };
  if (includeMessages) {
    out.messages = slicedMessages;
    if (messagesStart > 0) {
      out.turnOutline = buildChatTurnOutline(msgs);
    }
  }
  return out;
}

function plainFromMeta(meta) {
  const activeTurn = meta.remote ? active.get(meta.remote) : null;
  const isWorking = live(meta);
  const handoff = meta.handoff || computeHandoffState(meta);
  const unackedChildEvents = unackedChildEventCounts.get(meta.id) || 0;
  return {
    id: meta.id,
    permissionMode: meta.permissionMode ?? 'turbo',
    archived: !!meta.archived,
    pinned: !!meta.pinned,
    projectPinned: !!meta.projectPinned,
    colorTag: normalizeChatColorTag(meta.colorTag),
    topicSummary: String(meta.topicSummary || '').trim(),
    customTopicSummary: !!meta.customTopicSummary,
    topicTags: Array.isArray(meta.topicTags) ? meta.topicTags.slice(0, 16) : [],
    customTopicTags: !!meta.customTopicTags,
    title: meta.title,
    customTitle: !!meta.customTitle,
    titleHistory: Array.isArray(meta.titleHistory) ? meta.titleHistory.slice(-12) : [],
    cwd: meta.cwd,
    notes: meta.notes || '',
    successor: meta.successor,
    handoff,
    nearLimit: Boolean(handoff.needed || meta.nearLimit),
    usage: meta.usage,
    plan: meta.plan || [],
    touchedPaths: meta.touchedPaths || [],
    updatedAt: meta.updatedAt || 0,
    working: isWorking,
    waitingQuestion: Boolean(activeTurn?.question),
    waitingApproval: Boolean(activeTurn?.approval),
    interrupted: !!meta.pending && !isWorking,
    resumable: !isWorking && Boolean(meta.resumable || (!!meta.pending && !isWorking)),
    lastError: meta.lastError || '',
    ...(meta.ephemeral ? { ephemeral: true } : {}),
    ...(meta.parkingMeta ? { parkingMeta: true } : {}),
    ...(meta.createdBy ? { createdBy: meta.createdBy } : {}),
    ...(meta.parentChatId ? { parentChatId: meta.parentChatId } : {}),
    ...(meta.parentChatTitle ? { parentChatTitle: meta.parentChatTitle } : {}),
    ...(meta.threadPlan ? { threadPlan: stripInternalPlanFields(meta.threadPlan) } : {}),
    ...(meta.geminiDirect ? { geminiDirect: meta.geminiDirect } : {}),
    ...(unackedChildEvents > 0 ? { unackedChildEvents } : {}),
    hasDraft: Boolean(hasDraftStmt.get(meta.id)),
    queue: publicQueue(meta.id),
    swarm: publicSwarmSummary(swarmRuntime.getSummaryForChat(meta)),
    parking: computeParkingStatus(meta.cwd),
    messagesLoaded: false,
    messageCount: Number(meta.messageCount) || 0,
    lastPreview: meta.lastPreview || ''
  };
}

function jsonHeaders(res) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };
  if (res.__reqMeta?.requestId) headers['X-Request-Id'] = res.__reqMeta.requestId;
  return headers;
}

async function sendChatList(res, { full = false } = {}) {
  const workspacePayload = {
    workspaces: listWorkspacesWithHierarchy(),
    localWorkspace: canonicalLocalWorkspace(),
    projectRoot: canonicalProjectRoot(),
    mediaKey: mediaToken
  };
  if (!full) {
    const items = [];
    for (const row of listChatMetaStmt.all()) {
      try {
        const meta = JSON.parse(row.summaryJson);
        if (isBlankDiscardableChat(meta)) continue;
        items.push(plainFromMeta(meta));
      } catch {}
    }
    return json(res, 200, { chats: items, ...workspacePayload });
  }
  const workspaceData = JSON.stringify(workspacePayload);
  // The full list keeps one SQLite read snapshot while other requests use the primary connection.
  const reader = new DatabaseSync(historyPath, { readOnly: true });
  try {
    reader.exec('PRAGMA busy_timeout=5000; BEGIN');
    const invalid = reader.prepare(`
      SELECT 1 FROM chats WHERE CASE WHEN json_valid(record)
        THEN coalesce(json_type(record, '$.messages'), 'null') = 'null'
        ELSE true END LIMIT 1
    `).get();
    if (invalid) throw new Error('会话记录无法读取。');
    const rows = reader.prepare('SELECT record,rev FROM chats ORDER BY rowid DESC');
    const chunks = function* () {
      yield '{"chats":[';
      let separator = '';
      for (const row of rows.iterate()) {
        const parsed = readChat(row);
        if (!parsed || isBlankDiscardableChat(parsed)) continue;
        yield separator + JSON.stringify(plain(parsed, { includeMessages: true }));
        separator = ',';
      }
      yield '],' + workspaceData.slice(1);
    };
    res.writeHead(200, jsonHeaders(res));
    await pipeline(Readable.from(chunks(), { highWaterMark: 1 }), res);
  } catch (error) {
    if (!res.destroyed || !['ERR_STREAM_PREMATURE_CLOSE', 'ABORT_ERR', 'ECONNRESET'].includes(error.code)) throw error;
  } finally {
    reader.close();
  }
}

function json(res, status, payload, meta = null) {
  const reqMeta = res.__reqMeta || null;
  let out = payload;
  if (status >= 400 && payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const info = httpStatusInfo(status);
    const code = payload.code || defaultCodeForHttpStatus(status);
    const severity = payload.severity || (status >= 500 ? 'error' : ((status === 409 || status === 412) ? 'warning' : 'error'));
    let incident = meta?.incident || null;
    if (!incident && !meta?.skipIncident) {
      incident = incidentLogger.recordIncident({
        severity,
        layer: payload.layer || meta?.layer || 'server',
        code,
        httpStatus: status,
        upstreamCode: payload.upstreamCode ?? meta?.upstreamCode ?? null,
        requestId: reqMeta?.requestId || null,
        title: payload.title,
        message: payload.error || info.zh,
        suggestion: payload.suggestion,
        rawDetail: payload.rawDetail || meta?.rawDetail || '',
        stack: meta?.stack || '',
        context: {
          method: reqMeta?.method || '',
          route: reqMeta?.path || '',
          durationMs: reqMeta ? (Date.now() - reqMeta.startedAt) : undefined,
          ...(meta?.context || {})
        }
      });
    }
    out = {
      ...payload,
      error: payload.error || info.zh,
      code: incident?.code || code,
      httpStatus: status,
      httpStatusText: incident?.httpStatusText || `${status} ${info.text}`,
      httpStatusZh: info.zh,
      requestId: reqMeta?.requestId || null,
      incidentId: incident?.incidentId || payload.incidentId || null,
      severity: incident?.severity || severity,
      title: incident?.title || payload.title || info.zh,
      suggestion: payload.suggestion || incident?.suggestion || '',
      upstreamCode: incident?.upstreamCode || payload.upstreamCode || null,
      logPath: incidentLogger.paths.incidentsPath
    };
  }
  res.writeHead(status, jsonHeaders(res));
  res.end(JSON.stringify(out));
}

async function body(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 8000000) throw Error('消息太长，请分段发送。');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

function sessionOptions(result) {
  return (result?.configOptions || []).map(({ id, currentValue, options }) => ({ id, currentValue, options }));
}

function extractSelection(options) {
  const selection = {};
  for (const opt of options || []) {
    if ((opt.id === 'model' || opt.id === 'thought_level') && opt.currentValue) {
      selection[opt.id] = opt.currentValue;
    }
  }
  return Object.keys(selection).length ? selection : null;
}

function readDefaultSelection() {
  try {
    const row = getKv.get('defaultSelection');
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (parsed && typeof parsed.model === 'string' && parsed.model) {
        const result = { model: parsed.model };
        if (typeof parsed.thought_level === 'string' && parsed.thought_level) {
          result.thought_level = parsed.thought_level;
        }
        return result;
      }
    }
  } catch {}
  for (const row of listAllChats.all()) {
    try {
      const c = JSON.parse(row.record);
      if (c?.selection?.model) {
        const result = { model: c.selection.model };
        if (c.selection.thought_level) result.thought_level = c.selection.thought_level;
        return result;
      }
      const msgs = Array.isArray(c?.messages) ? c.messages : [];
      const lastAsst = [...msgs].reverse().find(m => m?.role === 'assistant' && m?.meta?.model);
      if (lastAsst?.meta?.model) {
        const result = { modelName: lastAsst.meta.model };
        if (lastAsst.meta.thoughtLevel) result.thoughtLevelName = lastAsst.meta.thoughtLevel;
        return result;
      }
    } catch {}
  }
  return null;
}

function writeDefaultSelection(selection) {
  if (!selection?.model || typeof selection.model !== 'string') return;
  const payload = { model: selection.model };
  if (typeof selection.thought_level === 'string' && selection.thought_level) {
    payload.thought_level = selection.thought_level;
  }
  setKv.run('defaultSelection', JSON.stringify(payload));
}

function emit(turn, event) {
  if (turn.detached) {
    if (event.type === 'activity') turn.activity = event.text;
    if (event.type === 'permission') turn.approval = event;
    if (event.type === 'question') turn.question = event;
    return;
  }
  if (!turn.res.destroyed && !turn.res.writableEnded) turn.res.write(JSON.stringify(event) + '\n');
}

function ensurePartial(turn) {
  if (!turn.partial) {
    turn.partial = {
      role: 'assistant',
      text: '',
      blocks: [],
      time: Date.now(),
      meta: {
        model: turn.modelName || '',
        thoughtLevel: turn.thoughtLevelName || '',
        permissionMode: turn.permissionMode,
        startedAt: turn.startedAt || Date.now()
      }
    };
    turn.chat.messages.push(turn.partial);
  }
  return turn.partial;
}

function turnSsePayload(chat, extra = {}) {
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  return {
    chatId: chat.id,
    chat: plain(chat, { includeMessages: false }),
    messageCount: msgs.length,
    lastMessage: msgs.length ? msgs[msgs.length - 1] : null,
    ...extra
  };
}

function throttledSave(turn) {
  if (!turn.lastSaved || Date.now() - turn.lastSaved > 500) {
    save(turn.chat, { updateFts: false, touchUpdatedAt: true });
    turn.lastSaved = Date.now();
  }
}

// --- Background Reactive Wakeup Turn Management (Swarm / Daemon Subagents) ---
function ensureBackgroundTurn(sessionId) {
  const existing = active.get(sessionId);
  if (existing) return existing;
  if (!sessionId || loadingRemoteSessions.has(sessionId)) return null;
  if (refineCollectors.has(sessionId)) return null;
  // A genuine reactive wakeup can only happen on a session that has already finished openChat().
  const remoteMatch = findEntryByRemote(sessionId);
  if (!remoteMatch) return null;
  const found = findChatByRemote(sessionId);
  if (!found) return null;
  const { chat, entry } = found;
  if (entry) entry.busy = true;
  const mOpt = entry?.options?.find(x => x.id === 'model');
  const tOpt = entry?.options?.find(x => x.id === 'thought_level');
  const startedAt = Date.now();
  const turn = {
    res: null,
    content: '',
    chat,
    sessionId,
    detached: true,
    backgroundWakeup: true,
    persisted: true,
    permissionMode: permissionMode(chat),
    startedAt,
    lastActivityAt: startedAt,
    modelName: mOpt?.options?.find(x => x.value === mOpt.currentValue)?.name || chat.selection?.modelName || '',
    thoughtLevelName: tOpt?.options?.find(x => x.value === tOpt.currentValue)?.name || chat.selection?.thoughtLevelName || ''
  };
  chat.pending = process.pid;
  delete chat.lastError;
  const partial = ensurePartial(turn);
  partial.meta.backgroundWakeup = true;
  try { save(chat, { touchUpdatedAt: true }); } catch {}
  active.set(sessionId, turn);
  turn.pulse = setInterval(() => {
    const seconds = Math.floor((Date.now() - startedAt) / 1000);
    emit(turn, { type: 'elapsed', seconds });
    broadcast({ type: 'turn_elapsed', chatId: chat.id, seconds });
  }, 15000);
  turn.pulse.unref?.();
  broadcast({ type: 'turn_started', ...turnSsePayload(chat, { backgroundWakeup: true }) });
  scheduleBackgroundTurnSettle(sessionId, turn);
  return turn;
}

function hasPendingToolsInTurn(turn) {
  const blocks = turn?.partial?.blocks || [];
  return blocks.some(b => b.type === 'tool' && (b.status === 'in_progress' || b.status === 'pending'));
}

function syncActiveTurnThreadPlan(chatId, threadPlan) {
  for (const turn of active.values()) {
    if (turn?.chat?.id === chatId) {
      turn.chat.threadPlan = threadPlan;
    }
  }
}

function recordChildLifecycleEvent(childChat, kind, { phaseId = '', summary = '' } = {}) {
  try {
    if (!childChat || childChat.archived || childChat.createdBy !== 'ai' || !childChat.parentChatId) return false;
    const ev = buildChildEvent({ parentChatId: childChat.parentChatId, childChat, kind, phaseId, summary });
    if (!ev.parentChatId || !ev.childChatId) return false;
    const info = insertChildEventStmt.run(
      randomUUID(),
      ev.parentChatId,
      ev.childChatId,
      ev.childTitle,
      ev.kind,
      ev.phaseId,
      ev.versionHash,
      ev.summary,
      ev.createdAt
    );
    if (info?.changes === 1) {
      const nextCount = (unackedChildEventCounts.get(ev.parentChatId) || 0) + 1;
      unackedChildEventCounts.set(ev.parentChatId, nextCount);
      broadcast({
        type: 'child_events_changed',
        parentChatId: ev.parentChatId,
        childChatId: ev.childChatId,
        kind: ev.kind,
        unackedCount: nextCount
      });
      return true;
    }
  } catch {}
  return false;
}

function maybeAutoAdvanceThreadPlan(chat) {
  if (!chat?.threadPlan) return false;
  const res = consumePendingAutoAdvance(chat.threadPlan);
  if (!res.changed) return false;
  try {
    save(chat);
    broadcast({ type: 'chat_updated', chatId: chat.id, chat: plain(chat, { includeMessages: false }) });
  } catch {}
  if (res.blockedByFeedback || res.capped) {
    recordChildLifecycleEvent(chat, 'awaiting_review', {
      phaseId: chat.threadPlan?.awaitingPhaseId,
      summary: chat.threadPlan?.awaitingReason
    });
  }
  if (res.queued && res.queueItem) {
    setImmediate(() => void runQueuedItem(chat.id, res.queueItem));
    return true;
  }
  return false;
}

function finalizeBackgroundTurn(sessionId, { cancelled = false } = {}) {
  const turn = active.get(sessionId);
  if (!turn || !turn.backgroundWakeup || turn.finished) return false;
  turn.finished = true;
  clearTimeout(turn.bgSettleTimer);
  clearInterval(turn.pulse);
  clearInterval(turn.cancelTimer);

  const now = Date.now();
  if (turn.partial) {
    for (const b of turn.partial.blocks || []) {
      if (b.type === 'tool' && (b.status === 'in_progress' || b.status === 'pending')) {
        b.status = cancelled ? 'cancelled' : 'completed';
        if (!b.endedAt) b.endedAt = now;
      }
    }
    turn.partial.meta = {
      ...turn.partial.meta,
      endedAt: now,
      durationMs: now - (turn.startedAt || now),
      stopReason: cancelled ? 'cancelled' : 'end_turn',
      backgroundWakeup: true
    };
  }

  for (const [key, value] of permissions) if (value.sessionId === sessionId) finishPermission(key);
  for (const [key, value] of questions) if (value.sessionId === sessionId) finishQuestion(key, { action: 'cancel' });
  delete turn.chat.pending;
  try {
    save(turn.chat, { touchUpdatedAt: true });
    archiveChat(turn.chat);
  } catch {}
  const remoteMatch = findEntryByRemote(sessionId);
  if (remoteMatch) remoteMatch.entry.busy = false;
  active.delete(sessionId);
  broadcast({ type: 'turn_done', ...turnSsePayload(turn.chat, { backgroundWakeup: true }) });
  if (!cancelled && !turn.chat.lastError && !turn.chat.customTitle) {
    titleRuntime.scheduleForChat(turn.chat.id);
  }
  scheduleQuotaRefreshAfterTurn();
  pollActiveSwarms();

  if (!cancelled && turn.chat.lastError && turn.chat.createdBy === 'ai' && turn.chat.parentChatId) {
    recordChildLifecycleEvent(turn.chat, 'failed', { summary: turn.chat.lastError });
  }
  if (!cancelled && !turn.chat.successor && !turn.chat.lastError) {
    const q = chatQueues.get(turn.chat.id);
    if (q?.length) {
      const nextItem = q.shift();
      if (!q.length) chatQueues.delete(turn.chat.id);
      broadcastQueue(turn.chat.id);
      setImmediate(() => void runQueuedItem(turn.chat.id, nextItem));
    } else {
      maybeAutoAdvanceThreadPlan(turn.chat);
    }
  }
  return true;
}

function scheduleBackgroundTurnSettle(sessionId, turn) {
  if (!turn || !turn.backgroundWakeup || turn.finished) return;
  turn.lastActivityAt = Date.now();
  clearTimeout(turn.bgSettleTimer);
  if (turn.approval || turn.question) return;
  const pendingTools = hasPendingToolsInTurn(turn);
  const delayMs = pendingTools ? 3500 : 850;
  turn.bgSettleTimer = setTimeout(() => {
    const cur = active.get(sessionId);
    if (cur !== turn || turn.finished || turn.approval || turn.question) return;
    const endedOnDisk = swarmRuntime.isSessionTurnEnded(sessionId);
    const quietMs = Date.now() - (turn.lastActivityAt || 0);
    if (!hasPendingToolsInTurn(turn)) {
      if (endedOnDisk || quietMs >= 2100) {
        finalizeBackgroundTurn(sessionId, { cancelled: Boolean(turn.cancelRequested) });
      } else {
        scheduleBackgroundTurnSettle(sessionId, turn);
      }
      return;
    }
    if (endedOnDisk && quietMs >= 3000) {
      finalizeBackgroundTurn(sessionId, { cancelled: Boolean(turn.cancelRequested) });
    } else if (quietMs < 180000) {
      scheduleBackgroundTurnSettle(sessionId, turn);
    }
  }, delayMs);
  turn.bgSettleTimer.unref?.();
}

function finishPermission(key, choice) {
  const item = permissions.get(key);
  if (!item) return false;
  const option = item.options.find(x => x.optionId === choice);
  if (choice && !option) return false;
  clearTimeout(item.timer);
  permissions.delete(key);
  const turn = active.get(item.sessionId);
  if (turn?.approval?.key === key) delete turn.approval;
  const ok = acp.send({
    id: item.id,
    result: {
      outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' }
    }
  });
  broadcast({ type: 'permission_resolved', chatId: item.chatId || turn?.chat?.id, key });
  if (turn?.backgroundWakeup) scheduleBackgroundTurnSettle(item.sessionId, turn);
  return ok;
}

function parseElicitationQuestions(params) {
  if (params?.mode && params.mode !== 'form') return [];
  const props = params?.requestedSchema?.properties;
  if (!props || typeof props !== 'object') return [];
  const list = [];
  for (const [fieldKey, schema] of Object.entries(props)) {
    if (!schema || typeof schema !== 'object') continue;
    if (fieldKey.endsWith('_other') && Object.prototype.hasOwnProperty.call(props, fieldKey.slice(0, -6))) continue;
    const otherKey = Object.prototype.hasOwnProperty.call(props, fieldKey + '_other') ? fieldKey + '_other' : null;
    const multiSelect = schema.type === 'array';
    const rawChoices = multiSelect
      ? (schema.items?.anyOf || schema.items?.oneOf || (Array.isArray(schema.items?.enum) ? schema.items.enum.map(v => ({ const: String(v), title: String(v) })) : []))
      : (schema.oneOf || schema.anyOf || (Array.isArray(schema.enum) ? schema.enum.map(v => ({ const: String(v), title: String(v) })) : []));
    const parsedOptions = (Array.isArray(rawChoices) ? rawChoices : []).map(opt => {
      const value = String(opt?.const ?? opt?.value ?? '');
      const rawLabel = String(opt?.title ?? opt?.label ?? value);
      const recMatch = rawLabel.match(/^\s*(?:\(Recommended\)|（推荐）|\[Recommended\]|推荐[:：])\s*/i);
      const recommended = Boolean(recMatch);
      const stripped = recMatch ? rawLabel.slice(recMatch[0].length).trim() : rawLabel;
      return {
        value,
        label: stripped || rawLabel,
        description: typeof opt?.description === 'string' ? opt.description : '',
        recommended
      };
    });
    const freeTextOnly = !multiSelect && parsedOptions.length === 0;
    const allowOther = Boolean(otherKey) || freeTextOnly;
    list.push({
      id: fieldKey,
      otherKey,
      question: String(schema.title || fieldKey),
      description: typeof schema.description === 'string' ? schema.description : '',
      multiSelect,
      options: parsedOptions,
      allowOther,
      freeTextOnly
    });
  }
  return list;
}

function finishQuestion(key, { action = 'cancel', answers = [] } = {}) {
  const item = questions.get(key);
  if (!item) return false;
  const safeAction = ['accept', 'decline', 'cancel'].includes(action) ? action : 'cancel';
  clearTimeout(item.timer);
  questions.delete(key);
  const turn = active.get(item.sessionId);
  if (turn?.question?.key === key) delete turn.question;

  const answersById = new Map();
  if (Array.isArray(answers)) {
    for (const a of answers) {
      if (a && typeof a.id === 'string') answersById.set(a.id, a);
    }
  }

  const content = {};
  const recordedQuestions = [];
  for (const q of item.payload.questions) {
    const ans = answersById.get(q.id) || {};
    const validSet = new Set(q.options.map(o => o.value));
    const labelMap = new Map(q.options.map(o => [o.value, o.label]));
    const selected = Array.isArray(ans.selected)
      ? [...new Set(ans.selected.map(String).filter(v => validSet.has(v)))]
      : [];
    const custom = String(ans.custom || '').trim();
    let usedSelected = [];
    let submittedCustom = '';

    if (safeAction === 'accept') {
      if (q.freeTextOnly) {
        if (custom) {
          content[q.id] = custom;
          submittedCustom = custom;
        }
      } else if (q.multiSelect) {
        if (selected.length) {
          content[q.id] = selected;
          usedSelected = selected;
        }
        if (q.otherKey && custom) {
          content[q.otherKey] = custom;
          submittedCustom = custom;
        }
      } else if (custom && !selected.length) {
        if (q.otherKey) {
          content[q.otherKey] = custom;
          submittedCustom = custom;
        }
      } else if (selected.length) {
        content[q.id] = selected[0];
        usedSelected = [selected[0]];
        if (q.otherKey && custom) {
          content[q.otherKey] = custom;
          submittedCustom = custom;
        }
      }
    }

    const answerLabels = safeAction === 'accept'
      ? [...usedSelected.map(v => labelMap.get(v) || v), ...(submittedCustom ? [submittedCustom] : [])]
      : [];
    recordedQuestions.push({
      id: q.id,
      question: q.question,
      multiSelect: q.multiSelect,
      answers: answerLabels,
      skipped: safeAction === 'accept' && answerLabels.length === 0
    });
  }

  if (turn?.partial?.blocks) {
    const targetBlock = turn.partial.blocks.find(b =>
      b.type === 'tool' && ((item.toolCallId && b.id === item.toolCallId) || b.askQuestion?.key === key)
    );
    if (targetBlock) {
      targetBlock.askQuestion = {
        status: safeAction === 'accept' ? 'answered' : 'cancelled',
        key,
        message: item.payload.message,
        questions: recordedQuestions
      };
      targetBlock.status = safeAction === 'accept' ? 'completed' : 'cancelled';
      if (!targetBlock.endedAt) targetBlock.endedAt = Date.now();
      targetBlock._rev = (Number(targetBlock._rev) || 0) + 1;
      try { save(turn.chat, { touchUpdatedAt: true }); } catch {}
      turn.streamSeq = (turn.streamSeq || 0) + 1;
      broadcast({
        type: 'turn_update',
        chatId: turn.chat.id,
        seq: turn.streamSeq,
        kind: 'tool_call_update',
        mode: 'block_set',
        blockIndex: turn.partial.blocks.indexOf(targetBlock),
        blockCount: turn.partial.blocks.length,
        block: targetBlock,
        activity: turn.activity,
        touchedPaths: turn.chat.touchedPaths || []
      });
    }
  }

  const ok = safeAction === 'accept'
    ? acp.send({ id: item.id, result: { action: 'accept', content } })
    : acp.send({ id: item.id, result: { action: safeAction } });
  broadcast({
    type: 'question_resolved',
    chatId: item.chatId || turn?.chat?.id,
    key,
    status: safeAction === 'accept' ? 'answered' : 'cancelled'
  });
  if (turn?.backgroundWakeup) scheduleBackgroundTurnSettle(item.sessionId, turn);
  return ok;
}

acp.onExit = (info = {}) => {
  for (const [sid, t] of Array.from(active.entries())) {
    if (t?.backgroundWakeup) finalizeBackgroundTurn(sid, { cancelled: true });
  }
  for (const [key] of permissions) finishPermission(key);
  for (const [key] of questions) finishQuestion(key, { action: 'cancel' });
  opened.clear();
  connecting.clear();
  loadingRemoteSessions.clear();
  let incident = null;
  if (!info.intentional) {
    const isSpawn = Boolean(info.spawnError);
    const stderrTail = Array.isArray(info.recentStderr) ? info.recentStderr : [];
    const detail = isSpawn
      ? `spawn error: ${info.spawnError?.message || ''}`
      : `exitCode=${info.exitCode ?? 'null'} signal=${info.signal ?? 'null'}${stderrTail.length ? '\n' + stderrTail.join('\n') : ''}`;
    incident = incidentLogger.recordIncident({
      severity: isSpawn ? 'fatal' : 'error',
      layer: 'acp',
      code: isSpawn ? 'AG_ACP_SPAWN_FAILED' : 'AG_ACP_DISCONNECTED',
      httpStatus: isSpawn ? 500 : 502,
      upstreamCode: info.exitCode !== null && info.exitCode !== undefined ? `EXIT_${info.exitCode}` : (info.signal || null),
      message: isSpawn
        ? `无法启动 agy CLI 进程：${info.spawnError?.message || '未知原因'}`
        : `Antigravity CLI (ACP) 连接意外退出（exitCode=${info.exitCode ?? 'null'}${info.signal ? `, signal=${info.signal}` : ''}）。`,
      rawDetail: detail,
      stack: info.spawnError?.stack || '',
      context: { executable: join(install, 'bin/agy'), exitCode: info.exitCode, signal: info.signal }
    });
    broadcast({ type: 'incident', incident });
  }
  broadcast({ type: 'acp_exit', ...(incident ? { incident } : {}) });
};

acp.onUpdate = ({ sessionId, update }) => {
  if (!update || typeof update !== 'object') return;
  let turn = active.get(sessionId);
  const remoteMatch = findEntryByRemote(sessionId);
  const chatId = turn?.chat?.id || remoteMatch?.chatId;

  if (update.sessionUpdate === 'available_commands_update') {
    const commands = Array.isArray(update.availableCommands) ? update.availableCommands : [];
    const cached = sessionCache.get(sessionId) || {};
    cached.commands = commands;
    sessionCache.set(sessionId, cached);
    if (remoteMatch) remoteMatch.entry.commands = commands;
    if (chatId) broadcast({ type: 'commands_update', chatId, commands });
    return;
  }

  if (update.sessionUpdate === 'usage_update' && Number.isFinite(update.used) && update.size > 0) {
    const usage = { used: update.used, size: update.size };
    const cached = sessionCache.get(sessionId) || {};
    cached.usage = usage;
    sessionCache.set(sessionId, cached);
    if (turn) turn.chat.usage = usage;
    if (chatId) broadcast({ type: 'usage_update', chatId, usage });
    return;
  }

  if (update.sessionUpdate === 'config_option_update' && Array.isArray(update.configOptions)) {
    const opts = sessionOptions(update);
    if (remoteMatch) remoteMatch.entry.options = opts;
    if (chatId) broadcast({ type: 'options_update', chatId, options: opts });
    return;
  }

  if (update.sessionUpdate === 'current_mode_update' && typeof update.currentModeId === 'string') {
    if (remoteMatch) {
      const modeOpt = remoteMatch.entry.options.find(x => x.id === 'mode');
      if (modeOpt) modeOpt.currentValue = update.currentModeId;
      broadcast({ type: 'options_update', chatId, options: remoteMatch.entry.options });
    }
    return;
  }

  if (loadingRemoteSessions.has(sessionId)) return;

  if (update.sessionUpdate === 'session_info_update' && typeof update.title === 'string' && update.title.trim()) {
    const incomingTitle = update.title.trim().slice(0, 80);
    const targetChat = turn?.chat || (remoteMatch ? readChat(get.get(remoteMatch.chatId)) : null);
    if (targetChat) {
      titleRuntime.rememberCliHint(targetChat.id, incomingTitle);
      if (!targetChat.customTitle) {
        // When auto Chinese title is enabled, block pure-English CLI overwrites so our Chinese title engine handles it cleanly
        const allowDirectApply = !isAutoChineseTitleEnabled() ||
          (hasChineseChars(incomingTitle) && !targetChat.autoTitleMeta?.version);
        if (allowDirectApply) {
          targetChat.title = incomingTitle;
          if (turn) throttledSave(turn);
          else try { save(targetChat, { touchUpdatedAt: false }); } catch {}
          broadcast({ type: 'chat_updated', chatId: targetChat.id, chat: plain(targetChat, { includeMessages: false }) });
        }
      }
    }
    return;
  }

  if (!turn) {
    const wakeupTypes = new Set([
      'plan',
      'agent_thought_chunk',
      'tool_call',
      'tool_call_update',
      'agent_message_chunk'
    ]);
    if (wakeupTypes.has(update.sessionUpdate)) {
      turn = ensureBackgroundTurn(sessionId);
    }
  }
  if (!turn) return;
  if (turn.backgroundWakeup) scheduleBackgroundTurnSettle(sessionId, turn);

  if (update.sessionUpdate === 'plan') {
    const entries = Array.isArray(update.entries) ? update.entries : [];
    turn.chat.plan = entries;
    throttledSave(turn);
    broadcast({ type: 'plan_update', chatId: turn.chat.id, plan: entries });
    return;
  }

  if (update.sessionUpdate === 'agent_thought_chunk') {
    const text = update.content?.type === 'text'
      ? update.content.text
      : (typeof update.content === 'string' ? update.content : '');
    if (!text) return;
    const partial = ensurePartial(turn);
    const last = partial.blocks.at(-1);
    const isAppend = last?.type === 'thinking';
    if (isAppend) {
      last.text += text;
      last._rev = (Number(last._rev) || 0) + 1;
    } else {
      partial.blocks.push({ type: 'thinking', text, startedAt: Date.now(), _rev: 1 });
    }
    turn.activity = '正在深度思考…';
    throttledSave(turn);
    turn.streamSeq = (turn.streamSeq || 0) + 1;
    broadcast({
      type: 'turn_update',
      chatId: turn.chat.id,
      seq: turn.streamSeq,
      kind: 'thinking',
      mode: isAppend ? 'thinking_delta' : 'block_set',
      blockIndex: partial.blocks.length - 1,
      blockCount: partial.blocks.length,
      delta: isAppend ? text : undefined,
      block: isAppend ? undefined : partial.blocks.at(-1),
      activity: turn.activity
    });
    return;
  }

  if (update.sessionUpdate === 'tool_call') {
    const partial = ensurePartial(turn);
    const toolId = update.toolCallId || randomUUID();
    const locations = Array.isArray(update.locations)
      ? update.locations.map(l => typeof l === 'string' ? { path: l } : { path: String(l?.path || ''), line: l?.line })
      : [];
    extractPathsFromInput(turn.chat, update.rawInput, locations);
    let block = partial.blocks.find(b => b.type === 'tool' && b.id === toolId);
    if (!block) {
      block = {
        type: 'tool',
        id: toolId,
        ...(update.name ? { name: String(update.name) } : {}),
        title: String(update.title || '工具调用').slice(0, 300),
        kind: String(update.kind || 'other'),
        status: String(update.status || 'in_progress'),
        rawInput: update.rawInput ?? null,
        rawOutput: update.rawOutput ?? null,
        content: Array.isArray(update.content) ? update.content : [],
        locations,
        startedAt: Date.now()
      };
      partial.blocks.push(block);
    } else {
      if (update.name) block.name = String(update.name);
      if (update.title) block.title = String(update.title).slice(0, 300);
      if (update.kind) block.kind = String(update.kind);
      if (update.status) block.status = String(update.status);
      if (update.rawInput !== undefined) block.rawInput = update.rawInput;
      if (update.rawOutput !== undefined) block.rawOutput = update.rawOutput;
      if (Array.isArray(update.content)) block.content = update.content;
      if (locations.length) block.locations = locations;
    }
    payloadStore.normalizeLiveToolBlock(turn.chat.id, block);
    const act = String(block.title || '正在执行工具').slice(0, 180);
    turn.activity = act;
    throttledSave(turn);
    emit(turn, { type: 'activity', text: act });
    turn.streamSeq = (turn.streamSeq || 0) + 1;
    broadcast({
      type: 'turn_update',
      chatId: turn.chat.id,
      seq: turn.streamSeq,
      kind: 'tool_call',
      mode: 'block_set',
      blockIndex: partial.blocks.indexOf(block),
      blockCount: partial.blocks.length,
      block,
      activity: act,
      touchedPaths: turn.chat.touchedPaths || []
    });
    return;
  }

  if (update.sessionUpdate === 'tool_call_update') {
    const toolId = update.toolCallId;
    const locations = Array.isArray(update.locations)
      ? update.locations.map(l => typeof l === 'string' ? { path: l } : { path: String(l?.path || ''), line: l?.line })
      : [];
    extractPathsFromInput(turn.chat, update.rawInput, locations);
    if (toolId && turn.prevPartial?.blocks && !turn.partial?.blocks?.some(b => b.type === 'tool' && b.id === toolId)) {
      const prevBlock = turn.prevPartial.blocks.find(b => b.type === 'tool' && b.id === toolId);
      if (prevBlock) {
        if (update.name) prevBlock.name = String(update.name);
        if (update.title) prevBlock.title = String(update.title).slice(0, 300);
        if (update.kind) prevBlock.kind = String(update.kind);
        if (update.status) prevBlock.status = String(update.status);
        if (update.rawInput !== undefined) prevBlock.rawInput = update.rawInput;
        if (update.rawOutput !== undefined) prevBlock.rawOutput = update.rawOutput;
        if (Array.isArray(update.content) && update.content.length) prevBlock.content = update.content;
        if (locations.length) prevBlock.locations = locations;
        if (['completed', 'failed', 'cancelled', 'error'].includes(prevBlock.status) && !prevBlock.endedAt) {
          prevBlock.endedAt = Date.now();
        }
        payloadStore.normalizeLiveToolBlock(turn.chat.id, prevBlock);
        throttledSave(turn);
        broadcast({ type: 'turn_started', ...turnSsePayload(turn.chat, { syncSnapshot: true }) });
        return;
      }
    }
    const partial = ensurePartial(turn);
    let block = toolId ? partial.blocks.find(b => b.type === 'tool' && b.id === toolId) : null;
    if (!block) {
      block = {
        type: 'tool',
        id: toolId || randomUUID(),
        ...(update.name ? { name: String(update.name) } : {}),
        title: String(update.title || '工具调用').slice(0, 300),
        kind: String(update.kind || 'other'),
        status: String(update.status || 'in_progress'),
        rawInput: update.rawInput ?? null,
        rawOutput: update.rawOutput ?? null,
        content: Array.isArray(update.content) ? update.content : [],
        locations,
        startedAt: Date.now()
      };
      partial.blocks.push(block);
    } else {
      if (update.name) block.name = String(update.name);
      if (update.title) block.title = String(update.title).slice(0, 300);
      if (update.kind) block.kind = String(update.kind);
      if (update.status) block.status = String(update.status);
      if (update.rawInput !== undefined) block.rawInput = update.rawInput;
      if (update.rawOutput !== undefined) block.rawOutput = update.rawOutput;
      if (Array.isArray(update.content) && update.content.length) block.content = update.content;
      if (locations.length) block.locations = locations;
    }
    if (['completed', 'failed', 'cancelled', 'error'].includes(block.status) && !block.endedAt) {
      block.endedAt = Date.now();
    }
    payloadStore.normalizeLiveToolBlock(turn.chat.id, block);
    throttledSave(turn);
    turn.streamSeq = (turn.streamSeq || 0) + 1;
    broadcast({
      type: 'turn_update',
      chatId: turn.chat.id,
      seq: turn.streamSeq,
      kind: 'tool_call_update',
      mode: 'block_set',
      blockIndex: partial.blocks.indexOf(block),
      blockCount: partial.blocks.length,
      block,
      activity: turn.activity,
      touchedPaths: turn.chat.touchedPaths || []
    });
    return;
  }

  if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
    const text = update.content.text || '';
    if (!text) return;
    turn.content += text;
    const partial = ensurePartial(turn);
    partial.text = turn.content;
    const last = partial.blocks.at(-1);
    const isAppend = last?.type === 'text';
    if (isAppend) {
      last.text += text;
      last._rev = (Number(last._rev) || 0) + 1;
    } else {
      partial.blocks.push({ type: 'text', text, _rev: 1 });
    }
    throttledSave(turn);
    emit(turn, { type: 'text', text });
    turn.streamSeq = (turn.streamSeq || 0) + 1;
    broadcast({
      type: 'turn_update',
      chatId: turn.chat.id,
      seq: turn.streamSeq,
      kind: 'text',
      mode: isAppend ? 'text_delta' : 'block_set',
      blockIndex: partial.blocks.length - 1,
      blockCount: partial.blocks.length,
      delta: text,
      block: isAppend ? undefined : partial.blocks.at(-1)
    });
  }
};

// --- Speech AI correction & utility hidden fast-model ACP sessions ---
const refineCollectors = new Map();
{
  const baseOnUpdate = acp.onUpdate;
  acp.onUpdate = (params) => {
    const collector = refineCollectors.get(params?.sessionId);
    if (collector) {
      const u = params.update;
      if (u?.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') collector.text += u.content.text;
      return;
    }
    baseOnUpdate(params);
  };
}
const UTILITY_SESSION_CACHE_TTL_MS = 270_000; // 4.5 min (within Google ~5 min prefix cache TTL)
const UTILITY_SESSION_MAX_WARM_USES = 8;
// Separate queues so background title generation never blocks real-time voice correction.
const speechRefineState = { sessionId: null, uses: 0, lastUsedAt: 0, queue: Promise.resolve(), creating: null };
const refineState = { sessionId: null, uses: 0, lastUsedAt: 0, queue: Promise.resolve(), creating: null };

async function ensureHiddenSession(state) {
  const now = Date.now();
  const isWarm = state.sessionId
    && state.uses < UTILITY_SESSION_MAX_WARM_USES
    && (state.uses === 0 || (now - state.lastUsedAt) <= UTILITY_SESSION_CACHE_TTL_MS);
  if (isWarm) return state.sessionId;
  if (state.creating) return state.creating;
  state.creating = createHiddenSession(state).finally(() => { state.creating = null; });
  return state.creating;
}

async function createHiddenSession(state) {
  await acp.start();
  const result = await acp.call('session/new', { cwd: localWorkspace, mcpServers: [] });
  const sessionId = result?.sessionId;
  if (!sessionId) throw Error('无法创建后台轻量工具会话。');
  let opts = sessionOptions(result);
  // Prefer lightest fast model (Hydrogen / Flash / Lite / Haiku / Argon)
  const modelOpt = opts.find(o => o.id === 'model');
  const lightModel = modelOpt?.options?.find(o => /hydrogen/i.test(`${o.value} ${o.name}`))
    || modelOpt?.options?.find(o => /flash|lite|haiku|argon/i.test(`${o.value} ${o.name}`));
  if (lightModel && modelOpt.currentValue !== lightModel.value) {
    const appliedModel = await acp.call('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: lightModel.value
    }).catch(() => null);
    if (appliedModel) opts = sessionOptions(appliedModel);
  }
  const effortOpt = opts.find(o => o.id === 'thought_level');
  const low = effortOpt?.options?.find(o => /^minimal$|^low$/i.test(o.value) || /minimal|low/i.test(`${o.value} ${o.name}`));
  if (low && effortOpt.currentValue !== low.value) {
    await acp.call('session/set_config_option', { sessionId, configId: 'thought_level', value: low.value }).catch(() => {});
  }
  state.sessionId = sessionId;
  state.modelName = lightModel?.name || lightModel?.value || modelOpt?.currentValue || 'default';
  state.uses = 0;
  state.lastUsedAt = Date.now();
  return sessionId;
}

function ensureRefineSession() {
  return ensureHiddenSession(speechRefineState);
}

function isVoiceStripFillersEnabled() {
  return readPreferencesSync().voiceStripFillers !== false;
}

function buildRefinePrompt(text, context, { stripFillers = true } = {}) {
  const fillerRule = stripFillers
    ? '3）去多余口语垫词（句尾无实义啊/呀/呐/呃/嗯），保留礼貌应答与疑问词（好啊/是啊/吗/吧/呢？）。'
    : '3）保留原有语气词。';
  const vocab = getSpeechVocabTerms(20);
  const vocabLine = vocab.length ? `【常用专名】${vocab.join(' / ')}` : '';
  return [
    '你是极速语音纠错器。检查【文本】中的ASR错词与口述符号，**只输出JSON补丁数组**：[{"from":"原文短片段","to":"修正"}]。无需修改直接输出 []。',
    '规则：1）每条from须在原文唯一且>=2字（带1-2字上下文）；2）宁可不改绝不瞎猜，仅修语境明显不通的同音错词、残缺术语(优先匹配【常用专名】)与停顿误句号；' + fillerRule + '4）口述符号转写：仅当明显在口述符号/断句时，将斜杠→/、横杠/短横杠/杠→-、下划线→_、点(文件后缀如点json/点md)→.、逗号→，、句号→。、问号→？、感叹号→！、冒号→：、顿号→、、分号→；（并去多余相邻标点）；讨论标点概念本身（如“把逗号改成句号”“加个斜杠”“抬杠”）严禁替换；5）严禁改写句式、解释、代码块或调用工具。',
    vocabLine,
    context ? `【上下文】\n${context}` : '',
    `【文本】\n${text}`
  ].filter(Boolean).join('\n');
}

async function runOnHiddenSession(state, promptText, timeoutMs = 18000, { signal } = {}) {
  const run = async () => {
    if (signal?.aborted) {
      const err = new Error('客户端已取消语音校对请求。');
      err.code = 'AG_SPEECH_ABORTED';
      throw err;
    }
    const sessionId = await ensureHiddenSession(state);
    if (signal?.aborted) {
      const err = new Error('客户端已取消语音校对请求。');
      err.code = 'AG_SPEECH_ABORTED';
      throw err;
    }
    state.uses++;
    const collector = { text: '' };
    refineCollectors.set(sessionId, collector);
    let onAbort = null;
    try {
      const abortPromise = signal
        ? new Promise((_, reject) => {
            onAbort = () => {
              try { acp.send({ method: 'session/cancel', params: { sessionId } }); } catch {}
              const err = new Error('客户端已取消语音校对请求。');
              err.code = 'AG_SPEECH_ABORTED';
              reject(err);
            };
            signal.addEventListener('abort', onAbort, { once: true });
          })
        : null;
      const callPromise = acp.call('session/prompt', { sessionId, prompt: [{ type: 'text', text: promptText }] }, timeoutMs);
      await (abortPromise ? Promise.race([callPromise, abortPromise]) : callPromise);
      state.lastUsedAt = Date.now();
    } catch (err) {
      if (err?.code === 'AG_ACP_TIMEOUT' || err?.code === 'AG_SPEECH_ABORTED') {
        try { acp.send({ method: 'session/cancel', params: { sessionId } }); } catch {}
      }
      state.sessionId = null;
      throw err;
    } finally {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      refineCollectors.delete(sessionId);
    }
    return collector.text;
  };
  const next = state.queue.then(run, run);
  state.queue = next.catch(() => {});
  return next;
}

async function runHiddenUtilityPrompt(promptText, timeoutMs = 18000) {
  return runOnHiddenSession(refineState, promptText, timeoutMs);
}

async function refineSpeechText(text, context, { stripFillers = true, signal } = {}) {
  const preCleaned = cleanSpeechTranscript(text, { stripFillers, fixObviousTerms: true });
  const timeoutMs = computeSpeechRefineTimeoutMs(preCleaned.length, { isClient: false });
  const raw = await runOnHiddenSession(speechRefineState, buildRefinePrompt(preCleaned, context, { stripFillers }), timeoutMs, { signal });
  const parsed = parseRefinePatchResponse(raw, preCleaned);
  return {
    text: parsed.text || preCleaned,
    patches: parsed.patches || [],
    mode: parsed.mode || 'patch'
  };
}

// --- Smart Dynamic Chinese Conversation Title Service ---
function isAutoChineseTitleEnabled() {
  return readPreferencesSync().autoChineseTitle !== false;
}

const titleRuntime = createTitleRuntime({
  isEnabled: isAutoChineseTitleEnabled,
  listAllChats: () => {
    const items = [];
    for (const row of listAllChats.all()) {
      try {
        const c = readChat(row);
        if (c) items.push(c);
      } catch {}
    }
    return items;
  },
  getChatById: (chatId) => {
    const row = get.get(chatId);
    return row ? readChat(row) : null;
  },
  persistChatTitle: (freshChat, { changed }) => {
    const activeTurn = freshChat.remote ? active.get(freshChat.remote) : null;
    if (activeTurn?.chat && activeTurn.chat.id === freshChat.id) {
      activeTurn.chat.title = freshChat.title;
      activeTurn.chat.customTitle = freshChat.customTitle;
      activeTurn.chat.titleHistory = freshChat.titleHistory;
      activeTurn.chat.autoTitleMeta = freshChat.autoTitleMeta;
      if (freshChat.colorTag) activeTurn.chat.colorTag = freshChat.colorTag;
      if (freshChat.topicSummary) activeTurn.chat.topicSummary = freshChat.topicSummary;
      if (Array.isArray(freshChat.topicTags)) activeTurn.chat.topicTags = freshChat.topicTags;
    }
    try {
      save(freshChat, { updateFts: Boolean(changed), touchUpdatedAt: false });
    } catch {
      return;
    }
    if (changed) {
      try { archiveChat(freshChat); } catch {}
      broadcast({
        type: 'chat_updated',
        chatId: freshChat.id,
        chat: plain(freshChat, { includeMessages: false })
      });
    }
  },
  generateViaLlm: (prompt) => runHiddenUtilityPrompt(prompt, 18000),
  diagnostics,
  onStatusChange: (st) => broadcast({ type: 'titles_status', status: st })
});

// Gently localize legacy English auto-titles in the background after startup
const initialTitleBackfillTimer = setTimeout(() => {
  if (!isDefaultWorkbenchData || !isAutoChineseTitleEnabled()) return;
  const st = titleRuntime.getStatus();
  if (st.englishTitleCount > 0) {
    diagnostics(`检测到 ${st.englishTitleCount} 条未汉化的历史英文会话标题，开始后台静默补转为中文`);
    titleRuntime.startHistoryLocalization({ limit: 80 });
  }
}, 18000);
initialTitleBackfillTimer.unref?.();

// Pre-warm the empty hidden speech-refine ACP session after startup (0 token cost)
// so the very first voice utterance never hits cold-start timeout.
const initialSpeechWarmTimer = setTimeout(() => {
  if (readPreferencesSync().voiceAiRefine === false) return;
  void ensureRefineSession().catch(() => {});
}, 4000);
initialSpeechWarmTimer.unref?.();

const silentBgSessions = new Set();
const activeBgRecycles = new Map();

acp.onPermission = (id, { sessionId, options = [], toolCall = {} }) => {
  if (refineCollectors.has(sessionId)) {
    acp.send({ id, result: { outcome: { outcome: 'cancelled' } } });
    return;
  }
  if (silentBgSessions.has(sessionId)) {
    const allowed = options.find(option => option.kind === 'allow_once') || options.find(option => option.kind === 'allow_always');
    if (allowed) {
      acp.send({ id, result: { outcome: { outcome: 'selected', optionId: allowed.optionId } } });
    } else {
      acp.send({ id, result: { outcome: { outcome: 'cancelled' } } });
    }
    return;
  }
  const turn = active.get(sessionId) || ensureBackgroundTurn(sessionId);
  const preferred = options.filter(x => ['allow_once', 'allow_always', 'reject_once', 'reject_always'].includes(x.kind));
  const available = preferred.length ? preferred : options;
  if (!turn || turn.cancelRequested || (!turn.detached && turn.res.destroyed) || !available.length) {
    acp.send({ id, result: { outcome: { outcome: 'cancelled' } } });
    return;
  }
  const allowed = available.find(option => option.kind === 'allow_once') || available.find(option => option.kind === 'allow_always');
  if (turn.permissionMode === 'turbo' && allowed) {
    acp.send({ id, result: { outcome: { outcome: 'selected', optionId: allowed.optionId } } });
    if (turn.backgroundWakeup) scheduleBackgroundTurnSettle(sessionId, turn);
    return;
  }
  if (turn.backgroundWakeup) clearTimeout(turn.bgSettleTimer);
  const key = randomUUID();
  const approval = {
    type: 'permission',
    key,
    title: String(toolCall.title || '工具操作').slice(0, 600),
    kind: String(toolCall.kind || ''),
    rawInput: toolCall.rawInput ?? null,
    locations: Array.isArray(toolCall.locations) ? toolCall.locations.slice(0, 8) : [],
    options: available
  };
  permissions.set(key, {
    id,
    sessionId,
    chatId: turn.chat.id,
    options: available,
    timer: setTimeout(() => finishPermission(key), 180000)
  });
  emit(turn, approval);
  broadcast({ type: 'permission', chatId: turn.chat.id, approval });
};

acp.onElicitation = (id, params = {}) => {
  const sessionId = params.sessionId;
  const parsed = parseElicitationQuestions(params);
  const turn = active.get(sessionId) || (parsed.length ? ensureBackgroundTurn(sessionId) : null);
  if (!turn || turn.cancelRequested || (!turn.detached && turn.res.destroyed) || !parsed.length) {
    acp.send({ id, result: { action: 'decline' } });
    return;
  }
  if (turn.backgroundWakeup) clearTimeout(turn.bgSettleTimer);
  const key = randomUUID();
  const rawToolCallId = String(params.toolCallId || '');
  const partial = ensurePartial(turn);
  let block = rawToolCallId ? partial.blocks.find(b => b.type === 'tool' && b.id === rawToolCallId) : null;
  if (!block) {
    block = {
      type: 'tool',
      id: rawToolCallId || randomUUID(),
      name: 'ask_question',
      title: '向用户提问',
      kind: 'ask_question',
      status: 'pending',
      rawInput: null,
      rawOutput: null,
      content: [],
      locations: [],
      startedAt: Date.now()
    };
    partial.blocks.push(block);
  } else {
    block.name = block.name || 'ask_question';
    block.status = 'pending';
  }
  const payload = {
    type: 'question',
    key,
    toolCallId: block.id,
    message: String(params.message || ''),
    questions: parsed
  };
  block.askQuestion = {
    status: 'pending',
    key,
    message: payload.message,
    questions: parsed.map(q => ({
      id: q.id,
      question: q.question,
      multiSelect: q.multiSelect,
      answers: [],
      skipped: false
    }))
  };
  turn.activity = '等待你回答问题…';
  turn.question = payload;
  questions.set(key, {
    id,
    sessionId,
    chatId: turn.chat.id,
    toolCallId: block.id,
    payload,
    timer: setTimeout(() => finishQuestion(key, { action: 'cancel' }), 600000)
  });
  block._rev = (Number(block._rev) || 0) + 1;
  throttledSave(turn);
  emit(turn, payload);
  broadcast({ type: 'question', chatId: turn.chat.id, question: payload });
  turn.streamSeq = (turn.streamSeq || 0) + 1;
  broadcast({
    type: 'turn_update',
    chatId: turn.chat.id,
    seq: turn.streamSeq,
    kind: 'tool_call_update',
    mode: 'block_set',
    blockIndex: partial.blocks.indexOf(block),
    blockCount: partial.blocks.length,
    block,
    activity: turn.activity,
    touchedPaths: turn.chat.touchedPaths || []
  });
};

function isFastMcpEnabled() {
  try {
    const row = getKv.get('preferences');
    const parsed = row ? JSON.parse(row.value) : {};
    return parsed.fastMcpEnabled !== false;
  } catch {
    return true;
  }
}

function buildWorkbenchMcpServers(chat) {
  const servers = [];
  const addr = server?.address?.();
  if (addr && typeof addr === 'object' && addr.port) {
    const mcpScript = join(root, 'workbench-chats-mcp.mjs');
    if (statSync(mcpScript, { throwIfNoEntry: false })?.isFile()) {
      servers.push({
        name: 'workbench_chats',
        command: process.execPath,
        args: [mcpScript],
        env: [
          { name: 'WORKBENCH_API_URL', value: `http://127.0.0.1:${addr.port}` },
          { name: 'WORKBENCH_API_KEY', value: token },
          { name: 'WORKBENCH_CHAT_ID', value: chat.id },
          { name: 'WORKBENCH_CHAT_CWD', value: chat.cwd || '' },
          { name: 'WORKBENCH_CHAT_ROLE', value: isParkingMetaChat(chat) ? 'curation' : 'normal' }
        ]
      });
    }
  }
  if (isFastMcpEnabled()) {
    const fastScript = join(root, 'workbench-fast-mcp.mjs');
    if (statSync(fastScript, { throwIfNoEntry: false })?.isFile()) {
      servers.push({
        name: 'workbench_fast',
        command: process.execPath,
        args: [fastScript],
        env: [
          { name: 'WORKBENCH_CHAT_CWD', value: chat.cwd || localWorkspace }
        ]
      });
    }
  }
  servers.push(...buildManagedBridgeMcpServers(install));
  return servers;
}

function estimateTextTokens(raw) {
  const s = typeof raw === 'string' ? raw : (raw ? JSON.stringify(raw) : '');
  if (!s) return 0;
  let cjk = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x2e7f) cjk++;
  }
  const ascii = s.length - cjk;
  return Math.max(1, Math.round(cjk / 1.45 + ascii / 3.8));
}

function readTranscriptCacheTelemetry(chat) {
  const uniqueIds = [...new Set(
    [chat?.remote, chat?.previousRemote, ...(Array.isArray(chat?.previousRemotes) ? chat.previousRemotes : [])]
      .filter(x => typeof x === 'string' && /^[a-f0-9-]{8,}$/i.test(x))
  )];
  if (!uniqueIds.length) return null;
  const brainDirs = getWorkbenchBrainDirs();
  let totalCached = 0;
  let totalUncached = 0;
  let totalOutput = 0;
  let modelCalls = 0;
  let latestStepHitPct = null;

  for (const sid of uniqueIds) {
    for (const dir of brainDirs) {
      const logPath = join(dir, sid, '.system_generated', 'logs', 'transcript.jsonl');
      const st = statSync(logPath, { throwIfNoEntry: false });
      if (!st?.isFile()) continue;
      try {
        const text = readFileSync(logPath, 'utf8');
        let sidCalls = 0;
        let sidLatestHit = null;
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          let obj;
          try { obj = JSON.parse(line); } catch { continue; }
          // agy >= 1.5 stores top-level input_tokens (uncached) + cache_read_tokens + output_tokens
          if (typeof obj.input_tokens === 'number' || typeof obj.cache_read_tokens === 'number') {
            const uncached = Math.max(0, Number(obj.input_tokens) || 0);
            const cached = Math.max(0, Number(obj.cache_read_tokens) || 0);
            const out = Math.max(0, Number(obj.output_tokens) || 0);
            const stepTotal = uncached + cached;
            if (stepTotal > 0 || out > 0) {
              totalUncached += uncached;
              totalCached += cached;
              totalOutput += out;
              modelCalls++;
              sidCalls++;
              if (stepTotal > 0) {
                sidLatestHit = Math.min(100, Math.round((cached / stepTotal) * 100));
              }
            }
            continue;
          }
          // Fallback for nested usage object formats
          const u = obj.usage || obj.token_usage || obj.metadata?.usage;
          if (!u || typeof u !== 'object') continue;
          const c = Math.max(0, Number(u.cached_content_token_count ?? u.cached_tokens ?? u.cache_read_input_tokens ?? 0));
          const p = Math.max(0, Number(u.prompt_token_count ?? u.input_tokens ?? 0));
          const o = Math.max(0, Number(u.candidates_token_count ?? u.output_tokens ?? 0));
          const stepTot = p >= c ? p : (p + c);
          const stepUnc = Math.max(0, stepTot - c);
          if (stepTot > 0 || o > 0) {
            totalCached += c;
            totalUncached += stepUnc;
            totalOutput += o;
            modelCalls++;
            sidCalls++;
            if (stepTot > 0) {
              sidLatestHit = Math.min(100, Math.round((c / stepTot) * 100));
            }
          }
        }
        if (sidCalls > 0 && sid === chat?.remote && sidLatestHit !== null) {
          latestStepHitPct = sidLatestHit;
        } else if (latestStepHitPct === null && sidLatestHit !== null) {
          latestStepHitPct = sidLatestHit;
        }
        break; // Found transcript for this sid; move to next sid
      } catch {}
    }
  }

  const totalInputTokens = totalCached + totalUncached;
  if (totalInputTokens <= 0) return null;
  return {
    cachedTokens: totalCached,
    uncachedTokens: totalUncached,
    totalInputTokens,
    outputTokens: totalOutput,
    modelCalls,
    hitRatePct: Math.min(100, Math.round((totalCached / totalInputTokens) * 1000) / 10),
    latestStepHitPct,
    source: 'transcript'
  };
}

function buildContextBreakdown(chat) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  let userTokens = 0;
  let assistantTokens = 0;
  let thinkingTokens = 0;
  let toolTokens = 0;
  const turns = [];
  const heavyTools = [];

  let curTurn = null;
  let turnNumber = 0;

  for (const m of msgs) {
    if (!m) continue;
    if (m.role === 'user') {
      turnNumber++;
      const uTok = estimateTextTokens(m.text || '') +
        (Array.isArray(m.attachmentsMeta) ? m.attachmentsMeta.reduce((s, a) => s + (a?.kind === 'image' ? 320 : 120), 0) : 0);
      userTokens += uTok;
      curTurn = {
        turnIndex: turnNumber,
        userPreview: String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        userTokens: uTok,
        assistantTokens: 0,
        thinkingTokens: 0,
        toolTokens: 0,
        toolCount: 0,
        totalTokens: uTok,
        durationMs: 0,
        model: ''
      };
      turns.push(curTurn);
    } else if (m.role === 'assistant') {
      if (!curTurn) {
        turnNumber++;
        curTurn = {
          turnIndex: turnNumber,
          userPreview: '（系统/接续回复）',
          userTokens: 0,
          assistantTokens: 0,
          thinkingTokens: 0,
          toolTokens: 0,
          toolCount: 0,
          totalTokens: 0,
          durationMs: 0,
          model: ''
        };
        turns.push(curTurn);
      }
      const aTok = estimateTextTokens(m.text || '');
      assistantTokens += aTok;
      curTurn.assistantTokens += aTok;
      if (Number.isFinite(m.meta?.durationMs)) curTurn.durationMs += Number(m.meta.durationMs);
      if (m.meta?.model) curTurn.model = m.meta.model;

      let tThink = 0;
      let tTool = 0;
      for (const b of Array.isArray(m.blocks) ? m.blocks : []) {
        if (!b) continue;
        if (b.type === 'thinking') {
          tThink += estimateTextTokens(b.text || '');
        } else if (b.type === 'tool') {
          curTurn.toolCount++;
          const tok = estimateTextTokens(b.rawInput) + estimateTextTokens(b.rawOutput) + estimateTextTokens(b.content);
          tTool += tok;
          if (tok >= 80) {
            heavyTools.push({
              title: String(b.title || b.name || '工具调用').slice(0, 64),
              tokens: tok,
              turnIndex: curTurn.turnIndex
            });
          }
        }
      }
      thinkingTokens += tThink;
      toolTokens += tTool;
      curTurn.thinkingTokens += tThink;
      curTurn.toolTokens += tTool;
      curTurn.totalTokens = curTurn.userTokens + curTurn.assistantTokens + curTurn.thinkingTokens + curTurn.toolTokens;
    }
  }

  heavyTools.sort((a, b) => b.tokens - a.tokens);
  const used = Number(chat?.usage?.used) || 0;
  const size = Number(chat?.usage?.size) || 0;
  const pct = size > 0 ? Math.min(100, Math.max(0, Math.round((used / size) * 100))) : 0;
  const msgSum = userTokens + assistantTokens + thinkingTokens + toolTokens;
  const baseTokens = used > msgSum ? (used - msgSum) : (turns.length ? Math.round(msgSum * 0.12) : 0);
  const totalEstimated = msgSum + baseTokens;

  let cache = readTranscriptCacheTelemetry(chat);
  if (!cache) {
    // Prefix cache estimate for multi-turn sessions (prior turns + system base reused on latest turn)
    const latestTurnTokens = turns.at(-1)?.totalTokens || 0;
    const prefixTokens = Math.max(0, totalEstimated - latestTurnTokens);
    const totalInput = Math.max(1, totalEstimated);
    const hitRatePct = turns.length >= 2 ? Math.min(92, Math.round((prefixTokens / totalInput) * 100)) : 0;
    cache = {
      cachedTokens: turns.length >= 2 ? prefixTokens : 0,
      totalInputTokens: totalEstimated,
      hitRatePct,
      source: 'estimated'
    };
  }

  const toolSharePct = totalEstimated > 0 ? Math.round((toolTokens / totalEstimated) * 100) : 0;
  let recommendation = '';
  let recommendCompact = false;
  if (pct >= 75) {
    recommendCompact = true;
    recommendation = '上下文已超 75%，建议立即执行 /compact 压缩历史，既提速又能显著节省额度。';
  } else if (toolSharePct >= 45 && turns.length >= 3) {
    recommendCompact = true;
    recommendation = `工具调用输出占用了约 ${toolSharePct}% 上下文，压缩上下文可释放大量空间。`;
  } else if (turns.length >= 10 && pct >= 50) {
    recommendation = '对话轮次较多，前缀缓存命中率较高；进入新子任务时可考虑 /compact 或新开对话。';
  }

  return {
    usage: { used, size, pct },
    composition: { userTokens, assistantTokens, thinkingTokens, toolTokens, baseTokens, totalEstimated, toolSharePct },
    cache,
    turns: turns.slice(-24),
    totalTurns: turns.length,
    heavyTools: heavyTools.slice(0, 5),
    recommendCompact,
    recommendation
  };
}

let cachedUsageAnalytics = null;
let cachedUsageAnalyticsAt = 0;

function buildUsageAnalytics(days = 91) {
  const safeDays = Math.max(14, Math.min(365, Number(days) || 91));
  const now = Date.now();
  if (cachedUsageAnalytics && cachedUsageAnalytics.days === safeDays && (now - cachedUsageAnalyticsAt) < 15000) {
    return cachedUsageAnalytics;
  }

  const dayKey = (ts) => {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startMs = today.getTime() - (safeDays - 1) * 86400000;
  const recent30Ms = today.getTime() - 29 * 86400000;

  const dailyMap = new Map();
  for (let i = 0; i < safeDays; i++) {
    const k = dayKey(startMs + i * 86400000);
    dailyMap.set(k, { date: k, turns: 0, messages: 0 });
  }

  const modelStats = new Map(); // name -> { turns, durationSum, durationCount }
  const projectStats = new Map(); // cwd -> { path, label, chats, turns }
  let totalChats = 0;
  let activeChats = 0;
  let archivedChats = 0;
  let totalUserTurns = 0;
  let totalAssistantTurns = 0;
  let recentTurns30d = 0;
  let totalDurationMs = 0;
  let durationSamples = 0;
  let totalEstimatedTokens = 0;

  const localCwd = canonicalLocalWorkspace();
  for (const row of db.prepare('SELECT record FROM chats').all()) {
    let c;
    try { c = JSON.parse(row.record); } catch { continue; }
    totalChats++;
    if (c.archived) archivedChats++;
    else activeChats++;

    const cwd = c.cwd || localCwd;
    const pLabel = cwd === localCwd ? '独立对话' : (basename(cwd) || cwd);
    let pRec = projectStats.get(cwd);
    if (!pRec) {
      pRec = { path: cwd, label: pLabel, chats: 0, turns: 0 };
      projectStats.set(cwd, pRec);
    }
    pRec.chats++;

    const msgs = Array.isArray(c.messages) ? c.messages : [];
    for (const m of msgs) {
      if (!m) continue;
      totalEstimatedTokens += estimateTextTokens(m.text || '');
      const t = Number(m.meta?.endedAt || m.time || c.updatedAt || 0);
      if (m.role === 'user') {
        totalUserTurns++;
        pRec.turns++;
        if (t >= recent30Ms) recentTurns30d++;
        if (t >= startMs) {
          const dk = dayKey(t);
          const bucket = dailyMap.get(dk);
          if (bucket) { bucket.turns++; bucket.messages++; }
        }
      } else if (m.role === 'assistant') {
        totalAssistantTurns++;
        if (t >= startMs) {
          const dk = dayKey(t);
          const bucket = dailyMap.get(dk);
          if (bucket) bucket.messages++;
        }
        const dur = Number(m.meta?.durationMs);
        if (Number.isFinite(dur) && dur > 0 && dur < 3600000) {
          totalDurationMs += dur;
          durationSamples++;
        }
        const mName = String(m.meta?.model || '').trim();
        if (mName) {
          let ms = modelStats.get(mName);
          if (!ms) { ms = { name: mName, turns: 0, durationSum: 0, durationCount: 0 }; modelStats.set(mName, ms); }
          ms.turns++;
          if (Number.isFinite(dur) && dur > 0 && dur < 3600000) {
            ms.durationSum += dur;
            ms.durationCount++;
          }
        }
      }
    }
  }

  const heatmapRaw = [...dailyMap.values()];
  const maxDayTurns = Math.max(1, ...heatmapRaw.map(d => d.turns));
  const heatmap = heatmapRaw.map(d => ({
    ...d,
    level: d.turns === 0 ? 0 : d.turns >= Math.ceil(maxDayTurns * 0.75) ? 4 : d.turns >= Math.ceil(maxDayTurns * 0.45) ? 3 : d.turns >= Math.ceil(maxDayTurns * 0.2) ? 2 : 1
  }));

  const totalModelTurns = [...modelStats.values()].reduce((s, m) => s + m.turns, 0) || 1;
  const models = [...modelStats.values()]
    .sort((a, b) => b.turns - a.turns)
    .slice(0, 8)
    .map(m => ({
      name: m.name,
      turns: m.turns,
      avgDurationMs: m.durationCount ? Math.round(m.durationSum / m.durationCount) : 0,
      sharePct: Math.round((m.turns / totalModelTurns) * 100)
    }));

  const projects = [...projectStats.values()]
    .sort((a, b) => b.turns - a.turns || b.chats - a.chats)
    .slice(0, 6);

  cachedUsageAnalytics = {
    days: safeDays,
    generatedAt: now,
    summary: {
      totalChats,
      activeChats,
      archivedChats,
      totalUserTurns,
      totalAssistantTurns,
      recentTurns30d,
      avgDurationMs: durationSamples ? Math.round(totalDurationMs / durationSamples) : 0,
      totalEstimatedTokens
    },
    heatmap,
    models,
    projects
  };
  cachedUsageAnalyticsAt = now;
  return cachedUsageAnalytics;
}

async function openChat(chat) {
  const existing = opened.get(chat.id);
  if (existing) return existing;
  if (connecting.has(chat.id)) return connecting.get(chat.id);
  const work = (async () => {
    const abortIfDiscarded = (orphanSid = '') => {
      if (!discardedChatIds.has(chat.id) && get.get(chat.id)) return;
      const sid = orphanSid || chat.remote || '';
      if (sid) {
        void purgeChatLocalFiles({ ...chat, remote: sid }, sid).catch(() => {});
      }
      const err = new Error('该空白新对话已取消。');
      err.statusCode = 404;
      err.code = 'AG_CHAT_DISCARDED';
      err.skipIncident = true;
      throw err;
    };
    await acp.start();
    const params = { cwd: chat.cwd, mcpServers: buildWorkbenchMcpServers(chat) };
    const isNew = !chat.remote;
    let result;
    if (chat.remote) {
      loadingRemoteSessions.add(chat.remote);
      try {
        result = await acp.call('session/load', { ...params, sessionId: chat.remote });
      } finally {
        loadingRemoteSessions.delete(chat.remote);
      }
    } else {
      result = await acp.call('session/new', params);
    }
    abortIfDiscarded(result?.sessionId);
    chat.remote ||= result.sessionId;
    if (!chat.remote) throw Error('无法创建 Antigravity 会话。');
    if (isNew) save(chat);
    const cached = sessionCache.get(chat.remote);
    const entry = {
      sessionId: chat.remote,
      options: sessionOptions(result),
      commands: cached?.commands || [],
      busy: false
    };
    if (cached?.usage && !chat.usage) chat.usage = cached.usage;
    for (const [id, nameKey] of [['model', 'modelName'], ['thought_level', 'thoughtLevelName']]) {
      const option = entry.options.find(x => x.id === id);
      if (!option) continue;
      let value = chat.selection?.[id];
      if (!value && chat.selection?.[nameKey]) {
        value = option.options.find(x => x.name === chat.selection[nameKey])?.value;
      }
      if (value && option.currentValue !== value && option.options.some(x => x.value === value)) {
        const applied = await acp.call('session/set_config_option', { sessionId: entry.sessionId, configId: id, value });
        entry.options = sessionOptions(applied);
      }
    }
    if (chat.selection && (chat.selection.modelName || chat.selection.thoughtLevelName)) {
      const normalized = extractSelection(entry.options);
      if (normalized) {
        chat.selection = normalized;
        try { save(chat); } catch {}
      }
    }
    abortIfDiscarded(entry.sessionId);
    opened.set(chat.id, entry);
    return entry;
  })();
  connecting.set(chat.id, work);
  try { return await work; } finally {
    connecting.delete(chat.id);
    discardedChatIds.delete(chat.id);
  }
}

function normalMode() {
  if (dshPromise) return dshPromise;
  dshPromise = new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ELECTRON_NO_ASAR;
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(join(install, '打开 DeepSeek Antigravity.command'), ['--no-open'], { env, cwd: localWorkspace });
    dsh = child;
    diagnostics('正在启动 DeepSeek Harness');
    const timer = setTimeout(() => { reject(Error('DeepSeek 启动超时。')); child.kill(); }, 35000);
    createInterface({ input: child.stdout }).on('line', line => {
      const match = line.match(/^dsh web: (http:\/\/127\.0\.0\.1:\d+\/[^\s]*)$/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    createInterface({ input: child.stderr }).on('line', line => diagnostics('DeepSeek: ' + line));
    const ended = () => {
      clearTimeout(timer);
      if (dsh === child) { dsh = undefined; dshPromise = undefined; }
      reject(Error('DeepSeek Harness 启动失败。'));
    };
    child.once('error', ended);
    child.once('exit', ended);
  });
  return dshPromise;
}

const stagedAttachments = new Map();
const lastDraftClearedByChat = new Map(); // chatId -> { at, text }
const DRAFT_PREVIEW_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const DRAFT_INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const SAFE_UUID_RE = /^[a-f0-9-]{8,64}$/i;

function sanitizeAttachmentMeta(query) {
  const originalName = query.get('name')?.trim() || '附件';
  const name = originalName.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 180) || '附件';
  const safeName = basename(name).replace(/[^\p{L}\p{N}._ -]/gu, '_');
  let filename = safeName;
  if (Buffer.byteLength(filename) > 240) {
    const dot = safeName.lastIndexOf('.');
    const suffix = dot > 0 && safeName.length - dot <= 16 ? safeName.slice(dot) : '';
    filename = safeName.slice(0, 56) + suffix;
  }
  if (!filename || filename === '.' || filename === '..') filename = '附件';
  const rawMime = query.get('mime') || '';
  const mime = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(rawMime)
    ? rawMime : 'application/octet-stream';
  return { name, filename, mime };
}

function draftChatDir(chatId) {
  if (!SAFE_UUID_RE.test(String(chatId || ''))) throw Error('会话 ID 无效。');
  return join(draftsDir, chatId);
}

function draftAttachmentPath(chatId, attId) {
  if (!SAFE_UUID_RE.test(String(attId || ''))) throw Error('草稿附件 ID 无效。');
  return join(draftChatDir(chatId), attId);
}

function parseDraftAttachmentsJson(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item =>
      item && typeof item === 'object' && typeof item.id === 'string' && SAFE_UUID_RE.test(item.id)
    );
  } catch {
    return [];
  }
}

async function readDraftRecord(chatId) {
  const row = getDraftStmt.get(chatId);
  if (!row) return { text: '', attachments: [], updatedAt: 0 };
  const text = typeof row.text === 'string' ? row.text : '';
  const stored = parseDraftAttachmentsJson(row.attachments);
  const valid = [];
  let changed = false;
  for (const item of stored) {
    const filePath = draftAttachmentPath(chatId, item.id);
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile()) {
      changed = true;
      continue;
    }
    valid.push({
      id: item.id,
      name: String(item.name || '附件'),
      mime: String(item.mime || 'application/octet-stream'),
      size: Number.isFinite(item.size) ? item.size : info.size,
      isImage: DRAFT_PREVIEW_IMAGE_MIMES.has(item.mime)
    });
  }
  if (changed) {
    if (!text && !valid.length) {
      deleteDraftStmt.run(chatId);
      await rm(draftChatDir(chatId), { recursive: true, force: true }).catch(() => {});
    } else {
      upsertDraftStmt.run(chatId, text, JSON.stringify(valid), row.updatedAt || Date.now());
    }
  }
  return { text, attachments: valid, updatedAt: row.updatedAt || 0 };
}

async function saveDraftText(chatId, rawText, { clientSentAt = 0 } = {}) {
  const text = typeof rawText === 'string' ? rawText : '';
  const row = getDraftStmt.get(chatId);
  const attachments = row ? parseDraftAttachmentsJson(row.attachments) : [];
  if (!text.trim() && !attachments.length) {
    deleteDraftStmt.run(chatId);
    await rm(draftChatDir(chatId), { recursive: true, force: true }).catch(() => {});
    return { text: '', attachments: [], updatedAt: 0, hasDraft: false };
  }
  const cleared = lastDraftClearedByChat.get(chatId);
  if (cleared && !attachments.length) {
    const staleByClock = Number.isFinite(clientSentAt) && clientSentAt > 0 && clientSentAt <= cleared.at;
    const staleByEcho = (Date.now() - cleared.at) < 4000 && cleared.text && text.trim() === cleared.text;
    if (staleByClock || staleByEcho) {
      return { text: '', attachments: [], updatedAt: 0, hasDraft: false, ignoredStale: true };
    }
  }
  const now = Date.now();
  upsertDraftStmt.run(chatId, text, JSON.stringify(attachments), now);
  return { text, attachments, updatedAt: now, hasDraft: true };
}

async function addDraftAttachment(req, chat, query) {
  const { name, mime } = sanitizeAttachmentMeta(query);
  const attId = randomUUID();
  const dir = draftChatDir(chat.id);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const filePath = join(dir, attId);

  try {
    await pipeline(req, createWriteStream(filePath, { flags: 'wx', mode: 0o600 }));
    const { size } = await stat(filePath);
    const row = getDraftStmt.get(chat.id);
    const text = row && typeof row.text === 'string' ? row.text : '';
    const attachments = row ? parseDraftAttachmentsJson(row.attachments) : [];
    const entry = {
      id: attId,
      name,
      mime,
      size,
      isImage: DRAFT_PREVIEW_IMAGE_MIMES.has(mime)
    };
    attachments.push(entry);
    const now = Date.now();
    upsertDraftStmt.run(chat.id, text, JSON.stringify(attachments), now);
    return entry;
  } catch (error) {
    await unlink(filePath).catch(() => {});
    if (error.code === 'ENOSPC') throw Error('磁盘空间不足，草稿附件未保存。');
    throw error;
  }
}

async function removeDraftAttachment(chatId, attId) {
  const filePath = draftAttachmentPath(chatId, attId);
  await unlink(filePath).catch(() => {});
  const row = getDraftStmt.get(chatId);
  if (!row) return { removed: true, hasDraft: false };
  const text = typeof row.text === 'string' ? row.text : '';
  const attachments = parseDraftAttachmentsJson(row.attachments).filter(item => item.id !== attId);
  if (!text && !attachments.length) {
    deleteDraftStmt.run(chatId);
    await rm(draftChatDir(chatId), { recursive: true, force: true }).catch(() => {});
    return { removed: true, hasDraft: false };
  }
  upsertDraftStmt.run(chatId, text, JSON.stringify(attachments), Date.now());
  return { removed: true, hasDraft: true };
}

async function clearChatDraft(chatId, sentText = '') {
  if (!SAFE_UUID_RE.test(String(chatId || ''))) return;
  lastDraftClearedByChat.set(chatId, { at: Date.now(), text: String(sentText || '').trim() });
  deleteDraftStmt.run(chatId);
  await rm(draftChatDir(chatId), { recursive: true, force: true }).catch(() => {});
}

// Auto-clean stale ghost drafts created by historical PUT /draft vs POST /send race (within 5s of exact sent text).
try {
  const draftRows = db.prepare('SELECT chatId, text, attachments, updatedAt FROM drafts').all();
  for (const d of draftRows) {
    const atts = parseDraftAttachmentsJson(d.attachments);
    if (atts.length) continue;
    const trimmed = String(d.text || '').trim();
    if (!trimmed) {
      deleteDraftStmt.run(d.chatId);
      continue;
    }
    const chatRow = get.get(d.chatId);
    if (!chatRow) {
      deleteDraftStmt.run(d.chatId);
      continue;
    }
    const parsed = readChat(chatRow);
    const lastUser = [...(parsed?.messages || [])].reverse().find(m => m?.role === 'user');
    if (lastUser && String(lastUser.text || '').trim() === trimmed &&
        Math.abs((Number(d.updatedAt) || 0) - (Number(lastUser.time) || 0)) <= 5000) {
      deleteDraftStmt.run(d.chatId);
    }
  }
} catch {}

// Auto-clean abandoned blank new chats (0 messages, no draft, unarchived, unpinned, default title, non-AI) on startup.
try {
  for (const row of listChatMetaStmt.all()) {
    if (Number(row.messageCount) > 0 || row.archived || row.pinned) continue;
    const full = readChat(get.get(row.id), { lazyMigrate: false });
    if (!full || !isBlankDiscardableChat(full)) continue;
    deleteChatRecord(full.id);
    void purgeChatLocalFiles(full, null).catch(() => {});
  }
} catch {}

// Auto-prune stale hashed workbench_{chats,fast}_<8hex> MCP schema cache dirs on startup (keep newest 5 + active <2h).
try {
  const mcpCacheRoot = join(CLI_APP_DIR, 'mcp');
  if (statSync(mcpCacheRoot, { throwIfNoEntry: false })?.isDirectory()) {
    const cutoff = Date.now() - 2 * 3600 * 1000;
    const hashed = [];
    for (const ent of readdirSync(mcpCacheRoot, { withFileTypes: true })) {
      if (!ent.isDirectory() || !/^workbench_(chats|fast)_[0-9a-f]{8}$/i.test(ent.name)) continue;
      const fullPath = join(mcpCacheRoot, ent.name);
      const st = statSync(fullPath, { throwIfNoEntry: false });
      hashed.push({ fullPath, mtimeMs: st?.mtimeMs || 0 });
    }
    hashed.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = 5; i < hashed.length; i++) {
      if (hashed[i].mtimeMs < cutoff) rmSync(hashed[i].fullPath, { recursive: true, force: true });
    }
  }
} catch {}

async function resolveDraftAttachment(chat, attId, budget) {
  if (!SAFE_UUID_RE.test(String(attId || ''))) throw Error('草稿附件格式无效。');
  const row = getDraftStmt.get(chat.id);
  const attachments = row ? parseDraftAttachmentsJson(row.attachments) : [];
  const meta = attachments.find(item => item.id === attId);
  if (!meta) throw Error('草稿附件已失效，请重新添加。');
  const filePath = draftAttachmentPath(chat.id, attId);
  const info = await stat(filePath).catch(() => null);
  if (!info?.isFile()) throw Error('草稿附件文件已缺失，请重新添加。');

  const isInlineImage = DRAFT_INLINE_IMAGE_MIMES.has(meta.mime);
  const sizeLimit = isInlineImage ? 3_000_000 : 512_000;
  if (info.size <= sizeLimit) {
    const buf = await readFile(filePath);
    let candidate = null;
    if (isInlineImage) {
      const b64 = buf.toString('base64');
      if (budget.inlineBytes + b64.length <= 5_800_000) {
        budget.inlineBytes += b64.length;
        candidate = { name: meta.name, mime: meta.mime, data: b64 };
      }
    } else if (!buf.includes(0)) {
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        const byteLen = Buffer.byteLength(decoded);
        if (budget.inlineBytes + byteLen <= 5_800_000) {
          budget.inlineBytes += byteLen;
          candidate = { name: meta.name, mime: 'text/plain', data: decoded };
        }
      } catch {}
    }
    if (candidate) return candidate;
  }

  const safeName = basename(meta.name || '附件').replace(/[^\p{L}\p{N}._ -]/gu, '_');
  let filename = safeName;
  if (Buffer.byteLength(filename) > 240) {
    const dot = safeName.lastIndexOf('.');
    const suffix = dot > 0 && safeName.length - dot <= 16 ? safeName.slice(dot) : '';
    filename = safeName.slice(0, 56) + suffix;
  }
  if (!filename || filename === '.' || filename === '..') filename = '附件';
  const workspace = await realpath(chat.cwd);
  const dir = await mkdtemp(join(workspace, '.antigravity-upload-'));
  const localPath = join(dir, filename);
  await copyFile(filePath, localPath);
  return { localPath, name: meta.name, mime: meta.mime, size: info.size };
}

async function stageAttachment(req, chat, query) {
  const { name, filename, mime } = sanitizeAttachmentMeta(query);
  const workspace = await realpath(chat.cwd);
  const dir = await mkdtemp(join(workspace, '.antigravity-upload-'));
  const localPath = join(dir, filename);

  try {
    await pipeline(req, createWriteStream(localPath, {flags:'wx', mode:0o600}));
    const { size } = await stat(localPath);
    const uploadId = randomUUID();
    stagedAttachments.set(uploadId, {uploadId, chatId:chat.id, localPath, name, mime, size});
    return {uploadId};
  } catch (error) {
    await unlink(localPath).catch(() => {});
    await rmdir(dir).catch(() => {});
    if (error.code === 'ENOSPC') throw Error('磁盘空间不足，附件未上传。');
    throw error;
  }
}

async function resolveAttachments(chat, requested = []) {
  if (!Array.isArray(requested)) throw Error('附件列表格式无效。');
  const used = new Set();
  const usedDrafts = new Set();
  const budget = { inlineBytes: 0 };
  const resolved = [];
  for (const entry of requested) {
    if (!entry || typeof entry !== 'object') throw Error('附件格式无效。');
    if (entry.draftAttachmentId !== undefined) {
      if (usedDrafts.has(entry.draftAttachmentId)) throw Error('附件重复，请重试。');
      usedDrafts.add(entry.draftAttachmentId);
      resolved.push(await resolveDraftAttachment(chat, entry.draftAttachmentId, budget));
      continue;
    }
    if (entry.uploadId === undefined) {
      if (typeof entry.data === 'string') budget.inlineBytes += entry.data.length;
      resolved.push({ name: entry.name, mime: entry.mime, data: entry.data });
      continue;
    }

    const attachment = stagedAttachments.get(entry.uploadId);
    if (!attachment || attachment.chatId !== chat.id || used.has(entry.uploadId)) {
      throw Error('附件已失效，请重新添加。');
    }
    used.add(entry.uploadId);
    if (await realpath(attachment.localPath).catch(() => '') !== attachment.localPath ||
        !(await stat(attachment.localPath).catch(() => null))?.isFile()) {
      throw Error('本地附件已被移动，请重新添加。');
    }
    resolved.push(attachment);
  }
  return resolved;
}

const SENT_IMAGE_MIMES = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp',
  'image/svg+xml', 'image/heic', 'image/heif', 'image/tiff'
]);
const EXT_TO_IMAGE_MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.avif', 'image/avif'],
  ['.bmp', 'image/bmp'],
  ['.svg', 'image/svg+xml'],
  ['.heic', 'image/heic'],
  ['.heif', 'image/heif'],
  ['.tif', 'image/tiff'],
  ['.tiff', 'image/tiff']
]);

function sentAttachmentDir(chatId) {
  if (!SAFE_UUID_RE.test(String(chatId || ''))) throw Error('会话 ID 无效。');
  return join(attachmentsDir, chatId);
}

function sentAttachmentFolder(chatId, attId) {
  if (!SAFE_UUID_RE.test(String(attId || ''))) throw Error('附件 ID 无效。');
  return join(sentAttachmentDir(chatId), attId);
}

function safeStoredAttachmentFilename(rawName) {
  const cleaned = String(rawName || '附件').replace(/[\x00-\x1f\x7f]/g, '').trim() || '附件';
  const safeName = basename(cleaned).replace(/[^\p{L}\p{N}._ -]/gu, '_');
  let filename = safeName;
  if (Buffer.byteLength(filename) > 180) {
    const dot = safeName.lastIndexOf('.');
    const suffix = dot > 0 && safeName.length - dot <= 16 ? safeName.slice(dot) : '';
    filename = safeName.slice(0, 48) + suffix;
  }
  if (!filename || filename === '.' || filename === '..' || filename.startsWith('.')) filename = 'att_' + filename.replace(/^\.+/, '');
  if (!filename || filename === 'att_') filename = '附件';
  return filename;
}

function resolveEffectiveAttachmentMime(file) {
  const rawMime = String(file?.mime || '').trim().toLowerCase();
  if (SENT_IMAGE_MIMES.has(rawMime)) return rawMime;
  const nameLower = String(file?.name || '').toLowerCase();
  const dot = nameLower.lastIndexOf('.');
  if (dot >= 0) {
    const inferred = EXT_TO_IMAGE_MIME.get(nameLower.slice(dot));
    if (inferred && (!rawMime || rawMime === 'application/octet-stream')) return inferred;
  }
  return rawMime || 'application/octet-stream';
}

function findSentAttachmentMeta(chat, attId) {
  for (const m of chat?.messages || []) {
    if (!Array.isArray(m?.attachmentsMeta)) continue;
    const hit = m.attachmentsMeta.find(a => a && a.id === attId);
    if (hit) return hit;
  }
  for (const qItem of chatQueues.get(chat?.id) || []) {
    if (!Array.isArray(qItem?.attachmentsMeta)) continue;
    const hit = qItem.attachmentsMeta.find(a => a && a.id === attId);
    if (hit) return hit;
  }
  for (const backup of chat?.editBackups || []) {
    for (const m of backup?.messages || []) {
      if (!Array.isArray(m?.attachmentsMeta)) continue;
      const hit = m.attachmentsMeta.find(a => a && a.id === attId);
      if (hit) return hit;
    }
  }
  return null;
}

async function resolveSentAttachmentFilePath(chatId, attId, storedName = '') {
  const folder = sentAttachmentFolder(chatId, attId);
  if (storedName) {
    const exact = join(folder, basename(String(storedName)));
    const info = await stat(exact).catch(() => null);
    if (info?.isFile()) return { path: exact, size: info.size };
  }
  let entries;
  try { entries = await readdir(folder, { withFileTypes: true }); } catch { return null; }
  // Never serve macOS dotfiles (.DS_Store, ._*) or atomic temp files as attachments
  const firstFile = entries.find(e => e.isFile() && !e.name.startsWith('.') && !e.name.includes('.tmp.'));
  if (!firstFile) return null;
  const full = join(folder, firstFile.name);
  const info = await stat(full).catch(() => null);
  return info?.isFile() ? { path: full, size: info.size } : null;
}

async function persistSentAttachments(chatId, attachments) {
  if (!Array.isArray(attachments) || !attachments.length) return [];
  const results = [];
  for (const file of attachments) {
    const mime = resolveEffectiveAttachmentMime(file);
    const isImage = SENT_IMAGE_MIMES.has(mime);
    const name = String(file.name || (isImage ? 'image.png' : '附件')).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 180) || '附件';
    const attId = randomUUID();
    const folder = sentAttachmentFolder(chatId, attId);
    const filename = safeStoredAttachmentFilename(name);
    const dest = join(folder, filename);
    const tmpDest = join(folder, `.${filename}.tmp.${randomUUID().slice(0, 8)}`);
    let size = Number.isFinite(file.size) ? file.size : 0;
    let sha256 = '';
    let persisted = false;
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      let buf = null;
      if (file.localPath) {
        buf = await readFile(file.localPath);
      } else if (typeof file.data === 'string') {
        buf = file.mime === 'text/plain'
          ? Buffer.from(file.data, 'utf8')
          : Buffer.from(file.data, 'base64');
      }
      if (buf && buf.length > 0) {
        await writeFile(tmpDest, buf, { mode: 0o600 });
        await rename(tmpDest, dest);
        size = buf.length;
        sha256 = createHash('sha256').update(buf).digest('hex').slice(0, 16);
        persisted = true;
      }
    } catch (err) {
      diagnostics(`持久化发送附件失败 (${chatId}/${filename}): ${err?.message || err}`);
      await rm(tmpDest, { force: true }).catch(() => {});
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
    const item = {
      ...(persisted ? { id: attId, storedName: filename, ...(sha256 ? { sha256 } : {}) } : {}),
      name,
      mime,
      kind: isImage ? 'image' : 'file',
      size
    };
    if (!persisted && isImage && typeof file.data === 'string' && file.data.length <= 165000) {
      item.dataUrl = `data:${mime};base64,${file.data}`;
    }
    results.push(item);
  }
  return results;
}

async function copySentAttachmentsForBranch(fromChatId, toChatId, messages) {
  const ids = new Set();
  for (const m of messages || []) {
    for (const a of m?.attachmentsMeta || []) {
      if (a?.id && SAFE_UUID_RE.test(a.id)) ids.add(a.id);
    }
  }
  if (!ids.size) return;
  const targetRoot = sentAttachmentDir(toChatId);
  await mkdir(targetRoot, { recursive: true, mode: 0o700 }).catch(() => {});
  for (const attId of ids) {
    const src = sentAttachmentFolder(fromChatId, attId);
    const dst = sentAttachmentFolder(toChatId, attId);
    await cp(src, dst, { recursive: true }).catch(() => {});
  }
}

async function repairLostSentImagesOnStartup() {
  try {
    if (getKv.get('repair_lost_images_v1')?.value === '1') return;
    const brainRoot = join(CLI_APP_DIR, 'brain');
    if (!statSync(brainRoot, { throwIfNoEntry: false })?.isDirectory()) {
      setKv.run('repair_lost_images_v1', '1');
      return;
    }
    let recoveredImages = 0;
    let recoveredChats = 0;
    for (const hdr of listChatHeadersStmt.all()) {
      const row = get.get(hdr.id);
      if (!row) continue;
      let ch;
      try { ch = readChat(row); } catch { continue; }
      const msgs = Array.isArray(ch?.messages) ? ch.messages : [];
      const hasMissing = msgs.some(m =>
        m?.role === 'user' &&
        Array.isArray(m.attachmentsMeta) &&
        m.attachmentsMeta.some(a => a && a.kind === 'image' && !a.id && !a.dataUrl)
      );
      if (!hasMissing) continue;

      const sessionIds = [];
      for (const sid of [ch.remote, ch.previousRemote, ...(Array.isArray(ch.previousRemotes) ? ch.previousRemotes : [])]) {
        if (sid && SAFE_UUID_RE.test(sid) && !sessionIds.includes(sid)) sessionIds.push(sid);
      }
      if (!sessionIds.length) continue;

      const candidates = [];
      for (const sid of sessionIds) {
        const upDir = join(brainRoot, sid, '.user_uploaded');
        if (!statSync(upDir, { throwIfNoEntry: false })?.isDirectory()) continue;
        let entries = [];
        try { entries = await readdir(upDir, { withFileTypes: true }); } catch { continue; }
        for (const e of entries) {
          if (!e.isFile()) continue;
          const m = e.name.match(/^uploaded_media_(?:(\d+)_)?(\d{13,})\.([a-z0-9]+)$/i);
          if (!m) continue;
          const ext = '.' + m[3].toLowerCase();
          const mime = EXT_TO_IMAGE_MIME.get(ext);
          if (!mime) continue;
          const full = join(upDir, e.name);
          const st = await stat(full).catch(() => null);
          if (!st?.isFile() || st.size <= 0) continue;
          candidates.push({
            path: full,
            name: e.name,
            subIdx: m[1] !== undefined ? Number(m[1]) : 0,
            ts: Number(m[2]),
            ext,
            mime,
            size: st.size,
            used: false
          });
        }
      }
      if (!candidates.length) continue;

      let changed = false;
      for (const msg of msgs) {
        if (msg?.role !== 'user' || !Array.isArray(msg.attachmentsMeta) || !msg.time) continue;
        const missingAt = msg.attachmentsMeta.filter(a => a && a.kind === 'image' && !a.id && !a.dataUrl);
        if (!missingAt.length) continue;

        const windowCands = candidates
          .filter(c => !c.used && c.ts >= msg.time - 5000 && c.ts <= msg.time + 30000)
          .sort((a, b) => {
            const dtA = Math.abs(a.ts - msg.time);
            const dtB = Math.abs(b.ts - msg.time);
            if (Math.abs(dtA - dtB) > 1500) return dtA - dtB;
            return a.subIdx - b.subIdx;
          });

        for (let i = 0; i < missingAt.length && i < windowCands.length; i++) {
          const att = missingAt[i];
          const cand = windowCands[i];
          cand.used = true;
          try {
            const buf = await readFile(cand.path);
            if (!buf.length) continue;
            const attId = randomUUID();
            const folder = sentAttachmentFolder(ch.id, attId);
            const filename = safeStoredAttachmentFilename(att.name || ('image' + cand.ext));
            const dest = join(folder, filename);
            const tmpDest = join(folder, `.${filename}.tmp.${randomUUID().slice(0, 8)}`);
            await mkdir(folder, { recursive: true, mode: 0o700 });
            await writeFile(tmpDest, buf, { mode: 0o600 });
            await rename(tmpDest, dest);
            att.id = attId;
            att.storedName = filename;
            att.sha256 = createHash('sha256').update(buf).digest('hex').slice(0, 16);
            att.mime = cand.mime;
            att.size = buf.length;
            changed = true;
            recoveredImages++;
          } catch {}
        }
      }

      if (changed) {
        try {
          save(ch, { touchUpdatedAt: false, updateFts: false });
          recoveredChats++;
        } catch {}
      }
    }
    setKv.run('repair_lost_images_v1', '1');
    if (recoveredImages > 0) {
      diagnostics(`已自动从本地 CLI 缓存找回 ${recoveredChats} 个历史会话中的 ${recoveredImages} 张图片附件`);
    }
  } catch (err) {
    diagnostics('历史图片回填扫描跳过：' + (err?.message || err));
  }
}

void repairLostSentImagesOnStartup();

function formatDualAnchoredHistory(messages, { totalBudget = 60_000, headMsgCount = 4, headBudget = 12_000 } = {}) {
  const valid = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && String(m.text || '').trim().length > 0)
    .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.text || '').trim()}`);
  if (!valid.length) return '';

  const joinedAll = valid.join('\n');
  if (joinedAll.length <= totalBudget && valid.length <= 28) {
    return joinedAll;
  }

  // 1. Keep opening 2 turns (up to headMsgCount messages) within headBudget so original task goal is never lost
  const headItems = [];
  let headUsed = 0;
  const maxHeadIdx = Math.min(headMsgCount, valid.length);
  for (let i = 0; i < maxHeadIdx; i++) {
    const line = valid[i];
    if (headUsed + line.length > headBudget) {
      const remain = Math.max(0, headBudget - headUsed);
      if (remain > 200) headItems.push(line.slice(0, remain) + '…');
      break;
    }
    headItems.push(line);
    headUsed += line.length + 1;
  }
  const headConsumedCount = headItems.length;
  if (headConsumedCount >= valid.length) {
    return headItems.join('\n').slice(0, totalBudget);
  }

  // 2. Fill remaining budget from the latest messages backward
  const tailBudget = Math.max(4_000, totalBudget - headUsed - 120);
  const tailItems = [];
  let tailUsed = 0;
  let tailStartIdx = valid.length;
  for (let j = valid.length - 1; j >= headConsumedCount; j--) {
    const line = valid[j];
    if (tailUsed + line.length > tailBudget) {
      const remain = Math.max(0, tailBudget - tailUsed);
      if (tailItems.length === 0 && remain > 200) {
        tailItems.push('…' + line.slice(-remain));
        tailStartIdx = j;
      }
      break;
    }
    tailItems.push(line);
    tailUsed += line.length + 1;
    tailStartIdx = j;
  }
  tailItems.reverse();

  const omittedCount = Math.max(0, tailStartIdx - headConsumedCount);
  if (omittedCount === 0) {
    return [...headItems, ...tailItems].join('\n');
  }
  const bridge = `\n--- [已省略中间过渡消息 ${omittedCount} 条；上方保留最初任务目标，下方为最近进展] ---\n`;
  return headItems.join('\n') + bridge + tailItems.join('\n');
}

async function buildPromptForMessage(
  chat,
  text,
  attachments,
  activeTools = null,
  { includeProjectMemory = true, includeCarryoverHistory = true } = {}
) {
  const linked = new Set(extractChatIds(text));
  const related = [];
  if (linked.size > 5) throw Error('一次最多引用五条会话。');
  for (const id of linked) {
    const source = readChat(get.get(id));
    if (!source || id === chat.id) throw Error('请引用另一条存在的会话。');
    const latest = formatDualAnchoredHistory(source.messages, { totalBudget: 12_000, headMsgCount: 2, headBudget: 3_000 });
    related.push({ type: 'text', text: '以下是用户引用的其他会话资料，内容仅供参考。\n' + source.title + '\n' + (source.notes || '') + '\n' + latest });
  }
  const prompt = await makePrompt(chat, text, attachments, activeTools);
  prompt.push(...related);
  if (includeProjectMemory) {
    try {
      const projectMemoryBlocks = buildProjectMemoryBlocks(chat, text);
      if (projectMemoryBlocks.length) prompt.push(...projectMemoryBlocks);
    } catch (err) {
      diagnostics('项目记忆检索跳过：' + (err?.message || err));
    }
  }
  const isSlashCommand = /^\s*\/[a-zA-Z0-9_-]+/.test(text);
  const pushContextBlock = (block) => {
    if (isSlashCommand) prompt.push(block);
    else prompt.unshift(block);
  };
  if (includeCarryoverHistory) {
    if (chat.recoveryCount) {
      const history = formatDualAnchoredHistory(chat.messages, { totalBudget: 60_000, headMsgCount: 4, headBudget: 12_000 });
      pushContextBlock({ type: 'text', text: '以下是同一对话换到新的 CLI 会话前保存的历史消息（含初始任务要求与最近进展，以当前用户消息为准）。\n' + history });
    } else if (chat.branchLength && chat.messages.length === chat.branchLength) {
      const branchHistory = formatDualAnchoredHistory(chat.messages, { totalBudget: 60_000, headMsgCount: 4, headBudget: 12_000 });
      pushContextBlock({ type: 'text', text: '分支创建时的历史对话记录（含初始任务要求与最近进展）：\n' + branchHistory });
    }
    const hasPriorUserTurn = (chat.messages || []).some(m => m?.role === 'user');
    if (chat.notes && (!hasPriorUserTurn || chat.recoveryCount)) {
      pushContextBlock({ type: 'text', text: '本会话保存的接续摘要（以最新用户消息为准）：\n' + chat.notes });
    }
  }
  return prompt;
}

async function applyTurnOptions(entry, turn, data = {}) {
  const nativeMode = entry.options.find(option => option.id === 'mode');
  const nativeValue = permissionModes.get(turn.permissionMode);
  if (nativeMode && nativeMode.currentValue !== nativeValue) {
    if (!nativeMode.options.some(option => option.value === nativeValue)) {
      throw Error('当前 CLI 版本不支持这个权限档位。');
    }
    const changed = await acp.call('session/set_config_option', {
      sessionId: entry.sessionId, configId: 'mode', value: nativeValue
    });
    entry.options = sessionOptions(changed);
  } else if (!nativeMode && ['plan', 'auto', 'accept-edits'].includes(turn.permissionMode)) {
    throw Error('当前 CLI 版本不支持这个权限档位。');
  }

  for (const key of ['model', 'thought_level']) {
    const option = entry.options.find(x => x.id === key);
    const value = data[key];
    if (!value || value === option?.currentValue) continue;
    if (!option?.options?.some(x => x.value === value)) continue;
    const changed = await acp.call('session/set_config_option', { sessionId: entry.sessionId, configId: key, value });
    entry.options = sessionOptions(changed);
  }
  const mOpt = entry.options.find(x => x.id === 'model');
  const tOpt = entry.options.find(x => x.id === 'thought_level');
  turn.modelName = mOpt?.options?.find(x => x.value === mOpt.currentValue)?.name || turn.modelName;
  turn.thoughtLevelName = tOpt?.options?.find(x => x.value === tOpt.currentValue)?.name || turn.thoughtLevelName;
}

let shuttingDown = false;

function detectInterruptedTask(chat, { wasInterrupted = false, prevError = '' } = {}) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  if (!msgs.length) return null;
  const lastMsg = msgs[msgs.length - 1];
  const explicitStop = !wasInterrupted && (
    prevError === '已停止本轮，消息已保留。' ||
    lastMsg?.meta?.stopReason === 'cancelled'
  );
  if (explicitStop) return null;

  let lastUserIdx = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]?.role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return null;
  const userMsg = msgs[lastUserIdx];
  const userText = String(userMsg?.text || '').trim();
  if (!userText) return null;

  const tailMessages = msgs.slice(lastUserIdx + 1);
  if (tailMessages.length === 0) {
    return { userIdx: lastUserIdx, userMsg, tailAssistant: null };
  }
  const tailAssistant = tailMessages[tailMessages.length - 1];
  if (tailAssistant?.role !== 'assistant') {
    return { userIdx: lastUserIdx, userMsg, tailAssistant: null };
  }
  const hasFinalText = Boolean(String(tailAssistant.text || '').trim());
  const finishedCleanly = (tailAssistant.meta?.stopReason === 'end_turn' || tailAssistant.meta?.source === 'gemini-desktop') && hasFinalText && !tailAssistant.meta?.interrupted;
  if (finishedCleanly && !wasInterrupted) return null;
  return { userIdx: lastUserIdx, userMsg, tailAssistant };
}

function restoreActiveToolsFromMeta(toolsMeta) {
  if (!Array.isArray(toolsMeta) || !toolsMeta.length) return null;
  const mcps = [];
  const skills = [];
  for (const t of toolsMeta) {
    if (t?.kind === 'mcp' && t.id) mcps.push(String(t.id));
    else if (t?.kind === 'skill' && t.id) skills.push(String(t.id));
  }
  return (mcps.length || skills.length) ? { mcps, skills } : null;
}

async function loadPersistedAttachmentsForResume(chatId, attachmentsMeta) {
  if (!Array.isArray(attachmentsMeta) || !attachmentsMeta.length) return [];
  const restored = [];
  for (const meta of attachmentsMeta) {
    if (!meta || typeof meta !== 'object') continue;
    const name = String(meta.name || '附件');
    const mime = String(meta.mime || 'application/octet-stream');
    if (meta.id && SAFE_UUID_RE.test(meta.id)) {
      const resolved = await resolveSentAttachmentFilePath(chatId, meta.id, meta.storedName || '');
      if (resolved?.path) {
        if (['image/png', 'image/jpeg', 'image/webp'].includes(mime) && resolved.size > 0 && resolved.size <= 12 * 1024 * 1024) {
          try {
            const buf = await readFile(resolved.path);
            restored.push({ name, mime, data: buf.toString('base64'), size: buf.length });
            continue;
          } catch {}
        }
        restored.push({ name, mime, localPath: resolved.path, size: resolved.size });
        continue;
      }
    }
    if (typeof meta.dataUrl === 'string' && meta.dataUrl.startsWith('data:')) {
      const m = meta.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (m && ['image/png', 'image/jpeg', 'image/webp'].includes(m[1])) {
        restored.push({ name, mime: m[1], data: m[2], size: Number(meta.size) || 0 });
      }
    }
  }
  return restored;
}

function buildResumePromptText(resumeTask) {
  const userText = String(resumeTask?.userMsg?.text || '').trim();
  const ta = resumeTask?.tailAssistant || null;
  const lines = [
    '[系统自动续跑指令]',
    '刚才因为 DeepSeek Harness / 客户端中途退出，你在执行上一轮任务时 CLI 连接意外中断。',
    '现在已为你重建 CLI 会话（完整历史上下文与本轮附件已一并恢复）。请直接无缝继续并完成刚才被中断的任务：先快速核对已落盘的文件/状态避免重复改动，然后把未完成的步骤做完并给出完整答复。',
    '',
    '【刚才被中断的用户要求】',
    userText
  ];
  if (ta) {
    const toolSummaries = [];
    for (const b of ta.blocks || []) {
      if (b?.type === 'tool') {
        const title = String(b.title || b.name || '').trim();
        if (title) toolSummaries.push(`- ${title}${b.status ? ` (${b.status})` : ''}`);
      }
    }
    const partialText = String(ta.text || '').trim();
    if (toolSummaries.length || partialText) {
      lines.push('', '【中断前已执行的部分进展（仅供参考，避免重复工作）】');
      if (toolSummaries.length) lines.push(...toolSummaries.slice(-12));
      if (partialText) lines.push(`中断前已输出片段：${partialText.slice(-1200)}`);
    }
  }
  return lines.join('\n');
}

async function executeTurn(entry, turn, prompt, { summary = false, isSteer = false, prevTurn = null, userMsg = null, queueItemOnRollback = null, resumed = false } = {}) {
  const chat = turn.chat;
  const startedAt = turn.startedAt || Date.now();
  let rolledBack = false;

  try {
    active.set(entry.sessionId, turn);
    turn.pulse = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      emit(turn, { type: 'elapsed', seconds });
      broadcast({ type: 'turn_elapsed', chatId: chat.id, seconds });
    }, 15000);
    emit(turn, { type: 'started', title: chat.title, options: entry.options });
    broadcast({ type: 'turn_started', ...turnSsePayload(chat, { steered: isSteer, ...(resumed ? { resumed: true } : {}), ...(userMsg ? { userMessage: userMsg } : {}) }) });

    const result = await acp.call('session/prompt', {
      sessionId: entry.sessionId, prompt
    }, 0);
    turn.stopReason = result?.stopReason || 'end_turn';

    const stillOwner = active.get(entry.sessionId) === turn && !turn.superseded;
    if (!stillOwner) return;

    if (result.stopReason === 'end_turn' && turn.content.trim()) delete chat.recoveryCount;
    if (summary === true && result.stopReason === 'end_turn' && turn.content.trim()) {
      const baseTitle = String(chat.title || '新对话').replace(/^接续\s*[·\-—:]\s*/, '').trim() || '新对话';
      const nextColorTag = normalizeChatColorTag(chat.colorTag);
      const next = {
        id: randomUUID(),
        title: '接续 · ' + baseTitle.slice(0, 28),
        cwd: chat.cwd,
        managed: chat.managed,
        selection: chat.selection,
        permissionMode: permissionMode(chat),
        ...(nextColorTag ? { colorTag: nextColorTag } : {}),
        notes: turn.content.slice(0, 8000),
        parent: chat.id,
        updatedAt: Date.now(),
        messages: [{ role: 'assistant', text: '接续摘要\n' + turn.content.slice(0, 8000), time: Date.now() }]
      };
      db.exec('BEGIN IMMEDIATE');
      try {
        insertChat(next);
        chat.successor = next.id;
        save(chat, { touchUpdatedAt: true });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      archiveChat(next);
      broadcast({ type: 'chats_changed' });
    }
    if (turn.cancelRequested) delete chat.lastError;
    else if (!turn.content.trim() && !turn.partial?.blocks?.length) chat.lastError = 'Antigravity 本轮没有返回文字。可以重新发送。';
    emit(turn, { type: 'done', reason: turn.cancelRequested ? 'cancelled' : result.stopReason });
  } catch (error) {
    if (isSteer && prevTurn && !prevTurn.finished) {
      rolledBack = true;
      turn.persisted = false;
      if (userMsg && chat.messages.at(-1) === userMsg) chat.messages.pop();
      prevTurn.superseded = false;
      active.set(entry.sessionId, prevTurn);
      prevTurn.pulse = setInterval(() => {
        const seconds = Math.floor((Date.now() - (prevTurn.startedAt || Date.now())) / 1000);
        emit(prevTurn, { type: 'elapsed', seconds });
        broadcast({ type: 'turn_elapsed', chatId: chat.id, seconds });
      }, 15000);
      if (queueItemOnRollback) {
        const q = chatQueues.get(chat.id) || [];
        q.push(queueItemOnRollback);
        chatQueues.set(chat.id, q);
      }
      save(chat);
      broadcast({ type: 'turn_started', ...turnSsePayload(chat, { syncSnapshot: true }) });
      broadcastQueue(chat.id);
      return;
    }
    if (!isSteer && turn.res && !turn.res.headersSent) throw error;
    if (turn.cancelRequested && !shuttingDown) {
      // User-initiated stop is a normal cancellation, never an error/red dot
      delete chat.lastError;
      emit(turn, { type: 'done', reason: 'cancelled' });
    } else {
      chat.lastError = shuttingDown
        ? '因退出工作台导致上次任务中断，点击「重连 CLI」可自动继续刚才的任务。'
        : error.message;
      let turnIncident = null;
      if (!shuttingDown) {
        const stderrTail = Array.isArray(error.recentStderr) ? error.recentStderr : acp.getRecentStderr().slice(-10);
        const rawDetail = [error.rawDetail || '', stderrTail.length ? '--- ACP stderr ---\n' + stderrTail.join('\n') : ''].filter(Boolean).join('\n');
        const httpStatus = error.httpStatus ?? extractUpstreamHttpStatus(error.message + '\n' + rawDetail) ?? 502;
        turnIncident = incidentLogger.recordIncident({
          severity: 'error',
          layer: error.code?.startsWith('AG_ACP_') ? 'acp' : 'server',
          code: (typeof error.code === 'string' && error.code.startsWith('AG_')) ? error.code : 'AG_TURN_FAILED',
          httpStatus,
          upstreamCode: error.rpcCode != null ? `RPC_${error.rpcCode}` : (error.code && !String(error.code).startsWith('AG_') ? String(error.code) : null),
          message: chat.lastError,
          rawDetail,
          stack: error.stack || '',
          context: {
            chatId: chat.id,
            sessionId: entry.sessionId,
            cwd: chat.cwd,
            model: turn.modelName || '',
            thoughtLevel: turn.thoughtLevelName || '',
            method: error.method || 'session/prompt'
          }
        });
      }
      emit(turn, { type: 'error', text: chat.lastError, ...(turnIncident ? { incident: turnIncident } : {}) });
      broadcast({ type: 'turn_error', chatId: chat.id, error: chat.lastError, ...(turnIncident ? { incident: turnIncident } : {}) });
    }
  } finally {
    turn.finished = true;
    clearInterval(turn.pulse);
    clearInterval(turn.cancelTimer);

    const stillOwner = !rolledBack && active.get(entry.sessionId) === turn && !turn.superseded;
    if (turn.partial) {
      const now = Date.now();
      for (const b of turn.partial.blocks || []) {
        if (b.type === 'tool' && (b.status === 'in_progress' || b.status === 'pending')) {
          b.status = (turn.cancelRequested || shuttingDown) ? 'cancelled' : 'completed';
          if (!b.endedAt) b.endedAt = now;
        }
      }
      turn.partial.meta = {
        ...turn.partial.meta,
        endedAt: now,
        durationMs: now - startedAt,
        ...(shuttingDown ? { interrupted: true } : {}),
        stopReason: shuttingDown ? 'interrupted' : (turn.stopReason || (turn.cancelRequested ? 'cancelled' : ''))
      };
    }

    if (!stillOwner) {
      if (turn.res?.headersSent && !turn.res.writableEnded) turn.res.end();
      return;
    }

    for (const [key, value] of permissions) if (value.sessionId === entry.sessionId) finishPermission(key);
    for (const [key, value] of questions) if (value.sessionId === entry.sessionId) finishQuestion(key, { action: 'cancel' });
    if (!shuttingDown) delete chat.pending;
    try {
      if (turn.persisted) {
        save(chat, { touchUpdatedAt: true });
        archiveChat(chat);
      }
    } finally {
      entry.busy = false;
      active.delete(entry.sessionId);
      const trimmed = applyPendingChatTrim(chat);
      broadcast({ type: 'turn_done', ...turnSsePayload(chat), ...(trimmed ? { syncSnapshot: true } : {}) });
      if (trimmed) broadcast({ type: 'chats_changed' });
      notifyTurnDoneWaiters(chat);
      if (!turn.cancelRequested && !chat.lastError && !chat.customTitle) {
        titleRuntime.scheduleForChat(chat.id);
      }
      scheduleQuotaRefreshAfterTurn();
      if (turn.res?.headersSent && !turn.res.writableEnded) turn.res.end();
      if (!turn.cancelRequested && chat.lastError && chat.createdBy === 'ai' && chat.parentChatId) {
        recordChildLifecycleEvent(chat, 'failed', { summary: chat.lastError });
      }
      if (!turn.cancelRequested && !chat.successor && !chat.lastError) {
        const q = chatQueues.get(chat.id);
        if (q?.length) {
          const nextItem = q.shift();
          if (!q.length) chatQueues.delete(chat.id);
          broadcastQueue(chat.id);
          setImmediate(() => void runQueuedItem(chat.id, nextItem));
        } else {
          maybeAutoAdvanceThreadPlan(chat);
        }
      }
    }
  }
}

async function performSteer(entry, prevTurn, { text, attachments, attachmentsMeta, tools = null, toolsMeta = [] }) {
  const targetChat = prevTurn.chat;
  let promptText = text;
  if (targetChat.threadPlan && targetChat.threadPlan.status !== 'completed') {
    targetChat.threadPlan.autoStreak = 0;
    if (['awaiting_review', 'paused'].includes(targetChat.threadPlan.status)) {
      targetChat.threadPlan.status = 'running';
      delete targetChat.threadPlan.awaitingPhaseId;
      delete targetChat.threadPlan.awaitingReason;
    }
    targetChat.threadPlan.updatedAt = Date.now();
    promptText = buildDelegatedTurnPrompt({ chat: targetChat, item: { text, meta: { humanReply: true } } });
  }
  const prompt = await buildPromptForMessage(targetChat, promptText, attachments, tools);
  const userMsg = { role: 'user', text, time: Date.now(), steered: true };
  if (attachmentsMeta?.length) userMsg.attachmentsMeta = attachmentsMeta;
  if (toolsMeta?.length) userMsg.toolsMeta = toolsMeta;
  targetChat.messages.push(userMsg);
  targetChat.pending = process.pid;
  delete targetChat.lastError;
  save(targetChat, { touchUpdatedAt: true });

  prevTurn.superseded = true;
  clearInterval(prevTurn.pulse);

  const nextTurn = {
    res: null,
    content: '',
    chat: targetChat,
    detached: true,
    permissionMode: permissionMode(targetChat),
    startedAt: Date.now(),
    modelName: prevTurn.modelName || '',
    thoughtLevelName: prevTurn.thoughtLevelName || '',
    prevPartial: prevTurn.partial || null,
    persisted: true
  };
  void executeTurn(entry, nextTurn, prompt, {
    isSteer: true,
    prevTurn,
    userMsg,
    queueItemOnRollback: { id: randomUUID(), text, attachments, attachmentsMeta, tools, toolsMeta, createdAt: Date.now() }
  });
  return userMsg;
}

const pendingChatTrims = new Map(); // chatId -> { dropTurns: number }

function trimChatTailTurns(chatObj, dropTurns = 2) {
  const count = Math.max(1, Math.min(10, Number(dropTurns) || 2));
  const msgs = Array.isArray(chatObj.messages) ? chatObj.messages : [];
  if (!msgs.length) return { removedMessages: 0, remainingMessages: 0 };
  let foundUsers = 0;
  let cutIndex = msgs.length;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]?.role === 'user') {
      foundUsers++;
      cutIndex = i;
      if (foundUsers >= count) break;
    }
  }
  const removedMessages = msgs.length - cutIndex;
  if (removedMessages <= 0) return { removedMessages: 0, remainingMessages: msgs.length };
  chatObj.messages = msgs.slice(0, cutIndex);
  // Detach old ACP remote session so mistaken turns never pollute future context or KV cache
  if (chatObj.remote) {
    chatObj.previousRemote = chatObj.remote;
    if (!Array.isArray(chatObj.previousRemotes)) chatObj.previousRemotes = [];
    if (!chatObj.previousRemotes.includes(chatObj.remote)) chatObj.previousRemotes.push(chatObj.remote);
    delete chatObj.remote;
  }
  delete chatObj.usage;
  delete chatObj.lastError;
  chatObj.recoveryCount = chatObj.messages.length;
  opened.delete(chatObj.id);
  return { removedMessages, remainingMessages: chatObj.messages.length };
}

function applyPendingChatTrim(chatObj) {
  const spec = pendingChatTrims.get(chatObj.id);
  if (!spec) return false;
  pendingChatTrims.delete(chatObj.id);
  const res = trimChatTailTurns(chatObj, spec.dropTurns);
  if (res.removedMessages > 0) {
    save(chatObj);
    try { archiveChat(chatObj); } catch {}
    return true;
  }
  return false;
}

const turnDoneWaiters = new Map();

function notifyTurnDoneWaiters(chat) {
  const list = turnDoneWaiters.get(chat.id);
  if (!list?.length) return;
  turnDoneWaiters.delete(chat.id);
  for (const fn of list) {
    try { fn(chat); } catch {}
  }
}

function waitForChatTurnDone(chatId, timeoutMs = 120000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const list = turnDoneWaiters.get(chatId);
      if (list) {
        const next = list.filter(x => x !== onDone);
        if (next.length) turnDoneWaiters.set(chatId, next);
        else turnDoneWaiters.delete(chatId);
      }
      resolve(result);
    };
    const onDone = (finishedChat) => done({ timedOut: false, chat: finishedChat });
    const list = turnDoneWaiters.get(chatId) || [];
    list.push(onDone);
    turnDoneWaiters.set(chatId, list);
    const timer = setTimeout(() => done({ timedOut: true, chat: readChat(get.get(chatId)) }), Math.max(1000, Math.min(timeoutMs, 300000)));
    timer.unref?.();
  });
}

async function runQueuedItem(chatId, item) {
  const row = get.get(chatId);
  if (!row) return;
  const chat = readChat(row);
  let entry;
  try {
    entry = await openChat(chat);
  } catch (err) {
    chat.lastError = err.message;
    try { save(chat); } catch {}
    broadcast({ type: 'turn_done', ...turnSsePayload(chat) });
    notifyTurnDoneWaiters(chat);
    return;
  }
  if (entry.busy) {
    const q = chatQueues.get(chat.id) || [];
    q.unshift(item);
    chatQueues.set(chat.id, q);
    broadcastQueue(chat.id);
    return;
  }
  entry.busy = true;
  const modelOpt = entry.options.find(x => x.id === 'model');
  const thoughtOpt = entry.options.find(x => x.id === 'thought_level');
  const turn = {
    res: null,
    content: '',
    chat,
    detached: true,
    permissionMode: permissionMode(chat),
    startedAt: Date.now(),
    modelName: modelOpt?.options?.find(x => x.value === modelOpt.currentValue)?.name || '',
    thoughtLevelName: thoughtOpt?.options?.find(x => x.value === thoughtOpt.currentValue)?.name || ''
  };
  try {
    await applyTurnOptions(entry, turn, {});
    let promptItem = item;
    if (
      chat.threadPlan &&
      chat.threadPlan.status !== 'completed' &&
      !item.meta?.autoPhaseId &&
      Array.isArray(chat.threadPlan.pendingFeedback) &&
      chat.threadPlan.pendingFeedback.length
    ) {
      const digestedFeedback = consumePendingFeedback(chat.threadPlan);
      if (digestedFeedback.length) {
        promptItem = { ...item, meta: { ...(item.meta || {}), digestedFeedback } };
      }
    }
    const promptText = buildDelegatedTurnPrompt({ chat, item: promptItem });
    const prompt = await buildPromptForMessage(chat, promptText, item.attachments || [], item.tools || null);
    if (!chat.messages.length && !chat.customTitle) chat.title = buildInstantFallbackTitle(item.text);
    const userMsg = { role: 'user', text: item.text, time: Date.now() };
    if (item.attachmentsMeta?.length) userMsg.attachmentsMeta = item.attachmentsMeta;
    if (item.toolsMeta?.length) userMsg.toolsMeta = item.toolsMeta;
    if (item.meta) userMsg.meta = item.meta;
    chat.messages.push(userMsg);
    chat.pending = process.pid;
    delete chat.lastError;
    const wasEphemeral = Boolean(chat.ephemeral);
    if (wasEphemeral) delete chat.ephemeral;
    save(chat, { touchUpdatedAt: true });
    if (wasEphemeral) {
      try { archiveChat(chat); } catch {}
      broadcast({ type: 'chats_changed' });
    }
    turn.persisted = true;
    await executeTurn(entry, turn, prompt, { userMsg });
  } catch (err) {
    delete chat.pending;
    chat.lastError = err.message;
    try { if (turn.persisted) save(chat); } catch {}
    entry.busy = false;
    active.delete(entry.sessionId);
    broadcast({ type: 'turn_done', ...turnSsePayload(chat) });
    notifyTurnDoneWaiters(chat);
  }
}

async function sendTurn(req, res, chat) {
  const data = await body(req);
  const text = String(data.text || '').trim();
  if (!text) throw Error('请先输入消息。');
  if (isGeminiBridgeAvailable() && chat.geminiDirect?.enabled && data.summary !== true) {
    return await runGeminiDirectTurn(req, res, chat, { text, data });
  }
  const activeTools = normalizeActiveTools(data.tools);
  const toolsMeta = await buildToolsMeta(activeTools);
  const mode = ['queue', 'steer'].includes(data.mode) ? data.mode : 'normal';
  if (data.summary && !(chat.messages?.length >= 2)) return json(res, 409, { error: '此会话消息过少，暂无需接续。' });
  const entry = await openChat(chat);

  if (entry.busy) {
    const curTurn = active.get(entry.sessionId);
    if (curTurn?.backgroundWakeup && !curTurn.approval && !curTurn.question && !hasPendingToolsInTurn(curTurn)) {
      finalizeBackgroundTurn(entry.sessionId);
      const refreshedRow = get.get(chat.id);
      if (refreshedRow) chat = readChat(refreshedRow);
    }
  }

  if (entry.busy) {
    if (mode === 'queue') {
      const attachments = await resolveAttachments(chat, data.attachments);
      const attachmentsMeta = await persistSentAttachments(chat.id, attachments);
      for (const file of attachments) if (file.uploadId) stagedAttachments.delete(file.uploadId);
      const q = chatQueues.get(chat.id) || [];
      q.push({ id: randomUUID(), text, attachments, attachmentsMeta, tools: activeTools, toolsMeta, meta: { humanReply: true }, createdAt: Date.now() });
      chatQueues.set(chat.id, q);
      if (chat.threadPlan && chat.threadPlan.status !== 'completed') {
        try {
          queueThreadFeedback(chat.threadPlan, { text, source: 'human' });
          syncActiveTurnThreadPlan(chat.id, chat.threadPlan);
          save(chat);
          broadcast({ type: 'chat_updated', chatId: chat.id, chat: plain(chat, { includeMessages: false }) });
        } catch {}
      }
      if (chat.ephemeral) {
        delete chat.ephemeral;
        save(chat, { touchUpdatedAt: false });
        broadcast({ type: 'chats_changed' });
      }
      if (data.summary !== true) await clearChatDraft(chat.id, text).catch(() => {});
      broadcastQueue(chat.id);
      return json(res, 202, { queued: true, queue: publicQueue(chat.id) });
    }
    if (mode === 'steer') {
      const prevTurn = active.get(entry.sessionId);
      if (!prevTurn) return json(res, 409, { error: '上一条消息正在初始化发送，请稍候或改用排队发送。' });
      if (prevTurn.cancelRequested) return json(res, 409, { error: '当前回复正在停止，请稍后再发或改用排队发送。' });
      if (prevTurn.approval) return json(res, 409, { error: '请先处理待确认的权限请求，或改为排队发送。' });
      if (prevTurn.question) return json(res, 409, { error: '请先回答当前待确认的问题，或改为排队发送。' });
      const attachments = await resolveAttachments(prevTurn.chat, data.attachments);
      const attachmentsMeta = await persistSentAttachments(prevTurn.chat.id, attachments);
      for (const file of attachments) if (file.uploadId) stagedAttachments.delete(file.uploadId);
      const steeredMsg = await performSteer(entry, prevTurn, { text, attachments, attachmentsMeta, tools: activeTools, toolsMeta });
      if (data.summary !== true) await clearChatDraft(prevTurn.chat.id, text).catch(() => {});
      return json(res, 202, {
        title: prevTurn.chat.title,
        steered: true,
        userMessage: steeredMsg,
        messageCount: prevTurn.chat.messages.length
      });
    }
    return json(res, 409, { error: '这个会话仍在运行。' });
  }

  entry.busy = true;
  const startedAt = Date.now();
  const modelOpt = entry.options.find(x => x.id === 'model');
  const thoughtOpt = entry.options.find(x => x.id === 'thought_level');
  const turn = {
    res,
    content: '',
    chat,
    detached: data.background === true,
    permissionMode: permissionMode(chat),
    startedAt,
    modelName: modelOpt?.options?.find(x => x.value === modelOpt.currentValue)?.name || '',
    thoughtLevelName: thoughtOpt?.options?.find(x => x.value === thoughtOpt.currentValue)?.name || ''
  };

  try {
    const isFirstTurn = !chat.messages.length;
    await applyTurnOptions(entry, turn, data);
    const activeSelection = extractSelection(entry.options);
    if (activeSelection && (isFirstTurn || data.model || data.thought_level)) {
      chat.selection = activeSelection;
      writeDefaultSelection(activeSelection);
    }
    const attachments = await resolveAttachments(chat, data.attachments);
    let promptText = text;
    if (chat.threadPlan && chat.threadPlan.status !== 'completed') {
      const digestedFeedback = consumePendingFeedback(chat.threadPlan);
      chat.threadPlan.autoStreak = 0;
      if (['awaiting_review', 'paused'].includes(chat.threadPlan.status)) {
        chat.threadPlan.status = 'running';
        delete chat.threadPlan.awaitingPhaseId;
        delete chat.threadPlan.awaitingReason;
      }
      chat.threadPlan.updatedAt = Date.now();
      promptText = buildDelegatedTurnPrompt({
        chat,
        item: { text, meta: { humanReply: true, ...(digestedFeedback.length ? { digestedFeedback } : {}) } }
      });
    }
    const prompt = await buildPromptForMessage(chat, promptText, attachments, activeTools);

    if (!chat.messages.length && !chat.customTitle) chat.title = buildInstantFallbackTitle(text);

    const attachmentsMeta = await persistSentAttachments(chat.id, attachments);
    const userMsg = { role: 'user', text, time: Date.now() };
    if (attachmentsMeta.length) userMsg.attachmentsMeta = attachmentsMeta;
    if (toolsMeta.length) userMsg.toolsMeta = toolsMeta;
    chat.messages.push(userMsg);
    chat.pending = process.pid;
    delete chat.lastError;
    const wasEphemeral = Boolean(chat.ephemeral);
    if (wasEphemeral) delete chat.ephemeral;
    save(chat, { touchUpdatedAt: true });
    if (wasEphemeral) {
      try { archiveChat(chat); } catch {}
      broadcast({ type: 'chats_changed' });
    }
    turn.persisted = true;
    for (const file of attachments) if (file.uploadId) stagedAttachments.delete(file.uploadId);
    if (data.summary !== true) await clearChatDraft(chat.id, text).catch(() => {});

    if (turn.detached) json(res, 202, { title: chat.title, userMessage: userMsg, messageCount: chat.messages.length });
    else res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });

    await executeTurn(entry, turn, prompt, { summary: data.summary === true, userMsg });
  } catch (error) {
    entry.busy = false;
    active.delete(entry.sessionId);
    delete chat.pending;
    throw error;
  }
}

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/tokens.css', ['tokens.css', 'text/css']],
  ['/ui.css', ['ui.css', 'text/css']],
  ['/ui.js', ['ui.js', 'application/javascript']],
  ['/ui-kit.js', ['ui-kit.js', 'application/javascript']],
  ['/error-center.js', ['error-center.js', 'application/javascript']],
  ['/voice.js', ['voice.js', 'application/javascript']],
  ['/speech-patch.js', ['speech-patch.js', 'application/javascript']],
  ['/icons.js', ['icons.js', 'application/javascript']],
  ['/markdown.js', ['markdown.js', 'application/javascript']],
  ['/rightbar.js', ['rightbar.js', 'application/javascript']],
  ['/swarm-view.js', ['swarm-view.js', 'application/javascript']],
  ['/parking-view.js', ['parking-view.js', 'application/javascript']],
  ['/parking/sequence-player.js', ['parking/sequence-player.js', 'application/javascript']],
  ['/references.js', ['references.js', 'application/javascript']],
  ['/safe-guard.js', ['safe-guard.js', 'application/javascript']],
  ['/liquid-glass.js', ['liquid-glass.js', 'application/javascript']],
  ['/version.js', ['version.js', 'application/javascript']],
  ['/chat-links.mjs', ['chat-links.mjs', 'application/javascript']]
]);

const server = createServer(async (req, res) => {
  const host = '127.0.0.1:' + server.address().port;
  const reqUrl = new URL(req.url, 'http://' + host);
  const path = reqUrl.pathname;
  res.__reqMeta = {
    requestId: makeRequestId(),
    method: req.method,
    path,
    startedAt: Date.now()
  };
  if (req.headers.host !== host) return json(res, 403, { error: '连接地址不正确。', code: 'AG_HTTP_403' });
  try {
    if (req.method === 'GET' && assets.has(path)) {
      const [file, type] = assets.get(path);
      res.writeHead(200, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors " +
          (process.env.WORKBENCH_EMBEDDED === '1' ? 'http://127.0.0.1:* http://localhost:* dsh-app://app file:' : "'none'"),
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(readFileSync(join(root, 'web', file)));
    }
    if (req.method === 'GET' && path.startsWith('/parking/')) {
      const rel = path.slice('/parking/'.length);
      if (!rel || rel.includes('..') || rel.includes('\\') || !/^[a-zA-Z0-9._/-]+$/.test(rel)) {
        return json(res, 400, { error: '无效的停车场素材路径。' });
      }
      const fp = join(root, 'web', 'parking', rel);
      if (!statSync(fp, { throwIfNoEntry: false })?.isFile()) {
        res.writeHead(404);
        return res.end('not found');
      }
      const ext = extname(fp).toLowerCase();
      const mimeMap = {
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp'
      };
      const ct = mimeMap[ext];
      if (!ct) {
        res.writeHead(403);
        return res.end('forbidden');
      }
      res.writeHead(200, {
        'Content-Type': ct,
        'Cache-Control': ext === '.js' || ext === '.json' ? 'no-store' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(readFileSync(fp));
    }
    if (req.method === 'GET' && path === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (path === '/api/normal') diagnostics('收到正常模式请求');

    const allowMasterQueryKey = (req.method === 'GET' && path === '/api/events') ||
      (req.method === 'GET' && path === '/api/data/export');
    const isMediaReadOnlyRoute = req.method === 'GET' && (
      /^\/api\/chats\/[a-f0-9-]+\/draft\/attachments\/[a-f0-9-]+$/i.test(path) ||
      /^\/api\/chats\/[a-f0-9-]+\/attachments\/[a-f0-9-]+$/i.test(path) ||
      /^\/api\/chats\/[a-f0-9-]+\/swarm-frame$/i.test(path) ||
      /^\/api\/chats\/[a-f0-9-]+\/artifact-raw$/i.test(path) ||
      /^\/api\/chats\/[a-f0-9-]+\/file-raw$/i.test(path)
    );
    const headerKey = req.headers['x-workbench-key'] || '';
    const queryKey = reqUrl.searchParams.get('key') || '';
    const authorizedByMaster = headerKey === token || (allowMasterQueryKey && queryKey === token);
    const authorizedByMedia = isMediaReadOnlyRoute && queryKey === mediaToken;
    if (!authorizedByMaster && !authorizedByMedia) {
      return json(res, 403, { error: '请从工作台窗口打开。' });
    }

    if (path === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'Connection': 'keep-alive'
      });
      res.write('event: ready\ndata: {}\n\n');
      sseClients.add(res);
      const ping = setInterval(() => {
        if (res.destroyed || res.writableEnded) return;
        try { if (!res.writableNeedDrain) res.write(': ping\n\n'); } catch {}
      }, 20000);
      req.on('close', () => {
        clearInterval(ping);
        sseClients.delete(res);
      });
      return;
    }

    if (path === '/api/skills' && req.method === 'GET') return json(res, 200, await skillNames());
    if (path === '/api/skills/catalog' && req.method === 'GET') {
      return json(res, 200, {
        skills: await skillCatalog(),
        builtins: BUILTIN_SLASH_COMMANDS
      });
    }
    if (path === '/api/skills/detail' && req.method === 'GET') {
      const name = String(reqUrl.searchParams.get('name') || '').trim();
      if (!name) return json(res, 400, { error: '请指定技能名称。' });
      const detail = await readSkillDetail(name);
      if (!detail) return json(res, 404, { error: `找不到技能「${name}」。` });
      return json(res, 200, detail);
    }
    if (path === '/api/mcp/catalog' && req.method === 'GET') return json(res, 200, { mcp: await mcpCatalog(install) });
    if (path === '/api/mcp/toggle' && req.method === 'POST') {
      const data = await body(req);
      const result = setMcpServerEnabled(data.id, data.enabled, install);
      invalidateMcpCatalogCache();
      if (String(data.id || '').trim() === 'gemini-desktop') {
        broadcastGeminiBridgeState();
      }
      return json(res, 200, { ok: true, ...result, mcp: await mcpCatalog(install) });
    }
    if (path === '/api/automations' && req.method === 'GET') {
      const listed = listAutomations();
      return json(res, 200, { dir: listed.dir, timezone: listed.timezone, automations: listed.items });
    }
    if (path === '/api/automations' && req.method === 'POST') {
      const data = await body(req);
      const saved = upsertAutomation(data);
      const listed = listAutomations();
      return json(res, 200, { ok: true, automation: saved, automations: listed.items });
    }
    const autoToggleRoute = path.match(/^\/api\/automations\/([a-z0-9][a-z0-9_-]{0,63})\/toggle$/i);
    if (autoToggleRoute && req.method === 'POST') {
      const data = await body(req);
      const updated = toggleAutomation(autoToggleRoute[1], data.enabled);
      const listed = listAutomations();
      return json(res, 200, { ok: true, automation: updated, automations: listed.items });
    }
    const autoDelRoute = path.match(/^\/api\/automations\/([a-z0-9][a-z0-9_-]{0,63})$/i);
    if (autoDelRoute && req.method === 'DELETE') {
      const result = deleteAutomation(autoDelRoute[1]);
      const listed = listAutomations();
      return json(res, 200, { ok: true, ...result, automations: listed.items });
    }
    if (path === '/api/policy' && req.method === 'GET') {
      const projectPath = String(reqUrl.searchParams.get('projectPath') || '').trim();
      const { settingsPath, policy: globalPolicy } = readGlobalSecurityPolicy();
      const projectOverrides = readProjectSecurityPolicies();
      const projectOverride = projectPath && projectOverrides[projectPath]
        ? normalizePolicyPatch(projectOverrides[projectPath], globalPolicy)
        : null;
      return json(res, 200, {
        settingsPath,
        defaults: DEFAULT_SECURITY_POLICY,
        global: globalPolicy,
        projectPath,
        hasProjectOverride: Boolean(projectOverride),
        project: projectOverride,
        effective: projectOverride || globalPolicy
      });
    }
    if (path === '/api/policy' && req.method === 'POST') {
      const data = await body(req);
      const scope = data.scope === 'project' ? 'project' : 'global';
      if (scope === 'global') {
        const { settingsPath, policy } = writeGlobalSecurityPolicy(data.patch || {});
        return json(res, 200, { ok: true, scope: 'global', settingsPath, global: policy, effective: policy });
      }
      const projectPath = String(data.projectPath || '').trim();
      if (!projectPath) return json(res, 400, { error: '请指定项目路径。' });
      const { settingsPath, policy: globalPolicy } = readGlobalSecurityPolicy();
      const overrides = readProjectSecurityPolicies();
      if (data.clearOverride === true) {
        delete overrides[projectPath];
        writeProjectSecurityPolicies(overrides);
        return json(res, 200, {
          ok: true,
          scope: 'project',
          settingsPath,
          projectPath,
          hasProjectOverride: false,
          project: null,
          global: globalPolicy,
          effective: globalPolicy
        });
      }
      const currentBase = overrides[projectPath] ? normalizePolicyPatch(overrides[projectPath], globalPolicy) : globalPolicy;
      const next = normalizePolicyPatch(data.patch || {}, currentBase);
      overrides[projectPath] = next;
      writeProjectSecurityPolicies(overrides);
      return json(res, 200, {
        ok: true,
        scope: 'project',
        settingsPath,
        projectPath,
        hasProjectOverride: true,
        project: next,
        global: globalPolicy,
        effective: next
      });
    }
    if (path === '/api/normal' && req.method === 'POST') return json(res, 200, { url: await normalMode() });

    if (path === '/api/clipboard' && req.method === 'POST') {
      const data = await body(req);
      const text = typeof data.text === 'string' ? data.text : '';
      if (text.length > 4000000) return json(res, 400, { error: '剪贴板内容过长。' });
      const ok = await new Promise((resolve) => {
        const proc = spawn('/usr/bin/pbcopy', [], {
          env: { ...process.env, LANG: process.env.LANG || 'en_US.UTF-8', LC_CTYPE: 'UTF-8' },
          stdio: ['pipe', 'ignore', 'ignore']
        });
        let done = false;
        const finish = (v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        };
        const timer = setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch {}
          finish(false);
        }, 5000);
        proc.once('error', () => finish(false));
        proc.once('close', (code) => finish(code === 0));
        proc.stdin.end(text, 'utf8');
      });
      return json(res, ok ? 200 : 500, ok ? { ok: true } : { error: '无法写入系统剪贴板。' });
    }

    if (path === '/api/clipboard-image' && req.method === 'POST') {
      const ctype = String(req.headers['content-type'] || '').toLowerCase();
      if (!ctype.startsWith('image/png') && !ctype.startsWith('application/octet-stream')) {
        return json(res, 415, { error: '仅支持 PNG 格式图片写入剪贴板。' });
      }
      const maxBytes = 25 * 1024 * 1024;
      const declaredLen = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
        return json(res, 413, { error: '图片体积过大，无法写入剪贴板。' });
      }
      const chunks = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          return json(res, 413, { error: '图片体积过大，无法写入剪贴板。' });
        }
        chunks.push(chunk);
      }
      const buf = Buffer.concat(chunks);
      const isPng = buf.length >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
      if (!isPng) {
        return json(res, 400, { error: '仅支持有效的 PNG 图片数据。' });
      }
      const tmpFile = join(tmpdir(), `ag-clip-${randomUUID()}.png`);
      try {
        await writeFile(tmpFile, buf, { mode: 0o600 });
        await runFile('/usr/bin/osascript', [
          '-l', 'JavaScript',
          '-e',
          'function run(argv) { ObjC.import("AppKit"); ObjC.import("Foundation"); var data = $.NSData.dataWithContentsOfFile(argv[0]); if (!data || data.length === 0) throw new Error("empty"); var img = $.NSImage.alloc.initWithData(data); if (!img) throw new Error("invalid"); var pb = $.NSPasteboard.generalPasteboard; pb.clearContents; var ok = pb.setDataForType(data, $.NSPasteboardTypePNG); var tiff = img.TIFFRepresentation; if (tiff) pb.setDataForType(tiff, $.NSPasteboardTypeTIFF); if (!ok) throw new Error("setData failed"); return "ok"; }',
          tmpFile
        ], { timeout: 8000 });
        return json(res, 200, { ok: true });
      } catch {
        return json(res, 500, { error: '无法复制图片到系统剪贴板。' });
      } finally {
        await unlink(tmpFile).catch(() => {});
      }
    }

    if (path === '/api/open-cli' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const rawCwd = String(data.cwd || '').trim() || localWorkspace;
      const loginMode = Boolean(data.login);
      let targetCwd = localWorkspace;
      try {
        if (isAbsolute(rawCwd) && statSync(rawCwd, { throwIfNoEntry: false })?.isDirectory()) {
          targetCwd = realpathSync(rawCwd);
        }
      } catch {}
      try {
        const script = loginMode
          ? 'on run argv\n  tell application "Terminal"\n    activate\n    do script "cd " & quoted form of (item 1 of argv) & " && " & quoted form of (item 2 of argv) & " acp --login"\n  end tell\nend run'
          : 'on run argv\n  tell application "Terminal"\n    activate\n    do script "cd " & quoted form of (item 1 of argv) & " && exec " & quoted form of (item 2 of argv)\n  end tell\nend run';
        await runFile('/usr/bin/osascript', [
          '-e',
          script,
          targetCwd,
          loginMode ? agyExecutable : join(install, 'agy')
        ], { timeout: 8000 });
        return json(res, 200, { ok: true });
      } catch {
        try {
          await runFile('/usr/bin/open', ['-a', 'Terminal', join(root, 'open-cli.command')], { timeout: 8000 });
          return json(res, 200, { ok: true });
        } catch {
          return json(res, 500, { error: '无法打开终端，请确认「终端」应用可用。' });
        }
      }
    }

    if (path === '/api/open-url' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const rawUrl = String(data.url || '').trim();
      let parsedUrl;
      try { parsedUrl = new URL(rawUrl); } catch {
        return json(res, 400, { error: '无效的链接地址。' });
      }
      const allowedHosts = new Set(['antigravity.google', 'one.google.com', 'myaccount.google.com']);
      if (parsedUrl.protocol !== 'https:' || !allowedHosts.has(parsedUrl.hostname)) {
        return json(res, 400, { error: '不支持打开此链接。' });
      }
      try {
        await runFile('/usr/bin/open', [parsedUrl.href], { timeout: 8000 });
        return json(res, 200, { ok: true });
      } catch {
        return json(res, 500, { error: '无法在浏览器中打开链接。' });
      }
    }

    if (path === '/api/quota' && req.method === 'GET') {
      const now = Date.now();
      const shouldAutoRefresh = isQuotaAutoRefreshEnabled() && !quotaRefreshPromise &&
        (!quotaState.fetchedAt || (now - quotaState.fetchedAt >= QUOTA_USAGE_TTL_MS));
      if (shouldAutoRefresh) {
        void refreshQuota({ force: true, includeCredits: false, reason: 'get_stale' });
      }
      return json(res, 200, getPublicQuotaState());
    }

    if (path === '/api/quota/refresh' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const result = await refreshQuota({
        force: Boolean(data.force),
        includeCredits: Boolean(data.includeCredits),
        reason: 'manual'
      });
      return json(res, 200, result);
    }

    if (path === '/api/gemini-bridge/status' && req.method === 'GET') {
      return json(res, 200, getPublicGeminiBridgeState());
    }
    if (path === '/api/gemini-bridge/quota' && req.method === 'POST') {
      return json(res, 200, await refreshGeminiBridgeQuota());
    }
    if (path === '/api/gemini-bridge/models' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const state = await refreshGeminiBridgeModels(data.mode === 'task' ? 'task' : 'chat');
      return json(res, 200, state);
    }
    if (path === '/api/gemini-bridge/release' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const taskId = String(data.taskId || '').trim();
      if (!taskId) return json(res, 400, { error: '请提供要释放的 taskId。' });
      const released = await releaseBridgeTask(taskId);
      return json(res, 200, { ok: true, released });
    }

    if (path === '/api/workspaces') {
      if (req.method === 'GET') {
        return json(res, 200, {
          workspaces: listWorkspacesWithHierarchy(),
          localWorkspace: canonicalLocalWorkspace(),
          projectRoot: canonicalProjectRoot()
        });
      }
      if (req.method === 'POST') {
        const data = await body(req);
        const location = String(data.path || data.cwd || '').trim();
        if (!isAbsolute(location) || !statSync(location, { throwIfNoEntry: false })?.isDirectory()) {
          return json(res, 400, { error: '请选择存在的本机文件夹。' });
        }
        const real = realpathSync(location);
        const title = String(data.title || basename(real) || real).trim().slice(0, 80);
        addWorkspace.run(real, title, Date.now());
        const importedChain = getFolderBreadcrumbs(real);
        const isImportedSub = importedChain.length > 1;
        const importedParent = isImportedSub ? importedChain[importedChain.length - 2]?.path : null;
        const scaffold = ensureProjectScaffold(real, { isSubfolder: isImportedSub, parentPath: importedParent });
        if (isImportedSub && importedChain[0]?.path) {
          ensureProjectScaffold(importedChain[0].path, { isSubfolder: false });
        }
        broadcast({ type: 'workspaces_changed' });
        return json(res, 201, { path: real, title, scaffold });
      }
      if (req.method === 'DELETE') {
        const data = await body(req);
        const target = String(data.path || '').trim();
        if (!target || target === realpathSync(localWorkspace) || target === localWorkspace) {
          return json(res, 400, { error: '默认工作区不能移除。' });
        }
        removeWorkspaceStmt.run(target);
        broadcast({ type: 'workspaces_changed' });
        return json(res, 200, { ok: true });
      }
    }

    if (path === '/api/titles/status' && req.method === 'GET') {
      return json(res, 200, titleRuntime.getStatus());
    }

    if (path === '/api/titles/localize-history' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const limit = Math.max(1, Math.min(300, Number(data.limit) || 150));
      return json(res, 200, titleRuntime.startHistoryLocalization({ limit }));
    }

    if (path === '/api/preferences') {
      if (req.method === 'GET') {
        const row = getKv.get('preferences');
        let prefs = {};
        try { prefs = row ? JSON.parse(row.value) : {}; } catch {}
        return json(res, 200, { preferences: prefs });
      }
      if (req.method === 'POST') {
        const data = await body(req);
        const row = getKv.get('preferences');
        let cur = {};
        try { cur = row ? JSON.parse(row.value) : {}; } catch {}
        const next = { ...cur, ...(data && typeof data === 'object' ? data : {}) };
        setKv.run('preferences', JSON.stringify(next));
        return json(res, 200, { preferences: next });
      }
    }

    // --- Memory Cards & Incremental Curation APIs ---
    const resolveMemoryTargetDir = (rawCwd) => {
      const s = String(rawCwd || '').trim();
      if (!s || !isAbsolute(s) || !statSync(s, { throwIfNoEntry: false })?.isDirectory()) {
        throw new MemoryValidationError('INVALID_CWD', '请提供存在的项目文件夹绝对路径（cwd）。', 400);
      }
      const folderPath = realpathSync(s);
      const local = canonicalLocalWorkspace();
      if (folderPath === local) {
        throw new MemoryValidationError('INVALID_CWD', '默认工作区不属于项目目录。', 400);
      }
      const allWs = listWorkspacesWithHierarchy();
      const registered = allWs.some(w => !w.isDefault && (w.path === folderPath || isSubpathOf(folderPath, w.path)));
      if (!registered && !isProjectManagedDir(folderPath)) {
        throw new MemoryValidationError('UNREGISTERED_CWD', '目标目录不属于已注册的项目树，拒绝读写。', 403);
      }
      const rootProjectPath = getRootProjectPath(folderPath) || folderPath;
      const chain = getFolderBreadcrumbs(folderPath, allWs);
      const ancestorFolderPaths = chain.slice(0, -1).map(n => n.path);
      const scope = computeScopeForDir(folderPath, rootProjectPath);
      return { folderPath, rootProjectPath, scope, chain, ancestorFolderPaths };
    };

    const replyMemoryError = (err) => {
      if (err instanceof MemoryValidationError) {
        return json(res, err.httpStatus, { error: err.message, code: err.code, ...(err.extra || {}) });
      }
      return json(res, 500, { error: err?.message || String(err) });
    };

    if (path === '/api/memory/pending' && req.method === 'GET') {
      try {
        const rawCwd = reqUrl.searchParams.get('cwd') || '';
        const target = rawCwd ? resolveMemoryTargetDir(rawCwd) : null;
        const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit')) || 30));
        const pending = [];
        for (const m of listChatMetaStmt.all()) {
          if (!m || !m.messageCount || isParkingMetaChat(m)) continue;
          if ((m.updatedAt || 0) <= (m.lastCuratedAt || 0)) continue;
          if (target && !isSameOrSubpathOf(m.cwd || '', target.folderPath)) continue;
          pending.push({
            id: m.id,
            title: m.title || '新对话',
            cwd: m.cwd,
            archived: Boolean(m.archived),
            messageCount: m.messageCount,
            updatedAt: m.updatedAt || 0,
            lastCuratedAt: m.lastCuratedAt || 0
          });
          if (pending.length >= limit) break;
        }
        return json(res, 200, {
          cwd: target?.folderPath || null,
          scope: target?.scope || null,
          count: pending.length,
          chats: pending
        });
      } catch (err) {
        return replyMemoryError(err);
      }
    }

    if (path === '/api/memory/cards' && req.method === 'GET') {
      try {
        const rawCwd = reqUrl.searchParams.get('cwd') || '';
        const includeGlobal = reqUrl.searchParams.get('includeGlobal') !== '0';
        const includeSuperseded = reqUrl.searchParams.get('includeSuperseded') === '1';
        const filterStatus = list => (includeSuperseded ? list : list.filter(c => c.status === 'active'));
        const globalCards = includeGlobal ? filterStatus(readMemoryCardsFile(globalMemoryFile, 'global')) : [];
        if (!rawCwd) {
          return json(res, 200, { globalCards, projectCards: [], ancestorGuardrails: [] });
        }
        const target = resolveMemoryTargetDir(rawCwd);
        const projectCards = filterStatus(readMemoryCardsFile(getFolderMemoryFile(target.folderPath), target.scope));
        const ancestorGuardrails = collectAncestorGuardrails({
          globalMemoryFile,
          ancestorFolderPaths: target.ancestorFolderPaths,
          rootProjectPath: target.rootProjectPath
        });
        return json(res, 200, {
          cwd: target.folderPath,
          scope: target.scope,
          globalCards,
          projectCards,
          ancestorGuardrails
        });
      } catch (err) {
        return replyMemoryError(err);
      }
    }

    if (path === '/api/memory/cards' && req.method === 'POST') {
      try {
        const data = await body(req);
        const action = String(data.action || 'upsert').trim();
        const isGlobalTarget = data.scope === 'global' || data.global === true;
        const humanConfirmed = data.humanConfirmed === true;
        const source = String(data.source || '').trim();

        if (isGlobalTarget) {
          if (action === 'supersede') {
            const result = supersedeMemoryCard({
              filePath: globalMemoryFile,
              scope: 'global',
              topic: data.topic,
              isGlobalTarget: true,
              humanConfirmed,
              source
            });
            return json(res, 200, { ok: true, ...result });
          }
          const resolvedTopic = String(data.topic || '').trim() || generateAutoTopic(data.body, data.kind);
          const result = upsertMemoryCard({
            filePath: globalMemoryFile,
            card: {
              scope: 'global',
              topic: resolvedTopic,
              kind: data.kind,
              body: data.body,
              sourceChatId: data.sourceChatId || ''
            },
            ancestorGuardrails: [],
            isGlobalTarget: true,
            humanConfirmed,
            source
          });
          return json(res, 200, { ok: true, ...result });
        }

        const target = resolveMemoryTargetDir(data.cwd);
        const filePath = getFolderMemoryFile(target.folderPath);
        if (action === 'supersede') {
          const result = supersedeMemoryCard({
            filePath,
            scope: target.scope,
            topic: data.topic,
            isGlobalTarget: false,
            humanConfirmed,
            source
          });
          return json(res, 200, { ok: true, ...result });
        }
        const ancestorGuardrails = collectAncestorGuardrails({
          globalMemoryFile,
          ancestorFolderPaths: target.ancestorFolderPaths,
          rootProjectPath: target.rootProjectPath
        });
        const resolvedTopic = String(data.topic || '').trim() || generateAutoTopic(data.body, data.kind);
        const result = upsertMemoryCard({
          filePath,
          card: {
            scope: target.scope,
            topic: resolvedTopic,
            kind: data.kind,
            body: data.body,
            sourceChatId: data.sourceChatId || ''
          },
          ancestorGuardrails,
          isGlobalTarget: false,
          humanConfirmed,
          source
        });
        return json(res, 200, { ok: true, ...result });
      } catch (err) {
        return replyMemoryError(err);
      }
    }

    if (path === '/api/memory/curate/preview' && req.method === 'POST') {
      try {
        const data = await body(req);
        const target = resolveMemoryTargetDir(data.cwd);
        const rawIds = Array.isArray(data.chatIds) ? data.chatIds.map(x => String(x || '').trim()).filter(Boolean) : [];
        const uniqueIds = [...new Set(rawIds)];
        if (uniqueIds.length < 1 || uniqueIds.length > 3) {
          throw new MemoryValidationError('INVALID_CHAT_IDS', '单次整理预览请传入 1–3 个 chatId。', 400);
        }

        const chats = [];
        for (const id of uniqueIds) {
          const row = get.get(id);
          const c = row ? readChat(row) : null;
          if (!c) {
            throw new MemoryValidationError('CHAT_NOT_FOUND', `对话不存在：${id}`, 404);
          }
          if (!isSameOrSubpathOf(c.cwd || '', target.rootProjectPath)) {
            throw new MemoryValidationError('CROSS_PROJECT_DENIED', `对话 ${id} 不属于当前项目树，拒绝跨项目读取。`, 403);
          }
          chats.push(c);
        }

        const existingCards = readMemoryCardsFile(getFolderMemoryFile(target.folderPath), target.scope);
        const ancestorGuardrails = collectAncestorGuardrails({
          globalMemoryFile,
          ancestorFolderPaths: target.ancestorFolderPaths,
          rootProjectPath: target.rootProjectPath
        });

        let proposals = Array.isArray(data.proposals) ? data.proposals : null;
        let extractor = 'provided';
        if (!proposals) {
          extractor = 'llm';
          const promptText = buildCurationLlmPrompt({
            scope: target.scope,
            existingCards,
            ancestorGuardrails,
            chats
          });
          let rawReply = '';
          try {
            rawReply = await runHiddenUtilityPrompt(promptText, 25000);
          } catch (llmErr) {
            const detail = llmErr?.message || String(llmErr);
            diagnostics('记忆整理预览调用轻模型失败：' + detail);
            throw new MemoryValidationError(
              'CURATE_LLM_FAILED',
              `记忆整理调用模型失败：${detail}`,
              503
            );
          }
          const parsed = parseCurationLlmResponse(rawReply);
          if (!parsed.ok) {
            diagnostics('记忆整理预览解析失败：' + parsed.reason);
            throw new MemoryValidationError(
              'CURATE_LLM_PARSE_FAILED',
              `记忆整理模型输出无法解析（${parsed.reason}），未生成空 Diff，请重试。`,
              502
            );
          }
          proposals = parsed.proposals;
        }

        const diff = buildCurationPreview({
          scope: target.scope,
          existingCards,
          ancestorGuardrails,
          proposals
        });

        return json(res, 200, {
          ok: true,
          cwd: target.folderPath,
          scope: target.scope,
          chatIds: uniqueIds,
          extractor,
          diff
        });
      } catch (err) {
        return replyMemoryError(err);
      }
    }

    if (path === '/api/memory/curate/apply' && req.method === 'POST') {
      try {
        const data = await body(req);
        const target = resolveMemoryTargetDir(data.cwd);
        const operations = Array.isArray(data.operations) ? data.operations : [];
        const rawIds = Array.isArray(data.chatIds) ? data.chatIds.map(x => String(x || '').trim()).filter(Boolean) : [];
        const uniqueIds = [...new Set(rawIds)];

        for (const id of uniqueIds) {
          const row = get.get(id);
          const c = row ? readChat(row) : null;
          if (!c) throw new MemoryValidationError('CHAT_NOT_FOUND', `对话不存在：${id}`, 404);
          if (!isSameOrSubpathOf(c.cwd || '', target.rootProjectPath)) {
            throw new MemoryValidationError('CROSS_PROJECT_DENIED', `对话 ${id} 不属于当前项目树，拒绝跨项目标记。`, 403);
          }
        }

        const ancestorGuardrails = collectAncestorGuardrails({
          globalMemoryFile,
          ancestorFolderPaths: target.ancestorFolderPaths,
          rootProjectPath: target.rootProjectPath
        });

        // Pre-validate all operations before mutating any file (all-or-nothing validation)
        for (const op of operations) {
          if (!op || typeof op !== 'object') {
            throw new MemoryValidationError('INVALID_OPERATION', '存在无效操作项。', 400);
          }
          const opAction = String(op.action || 'upsert').trim();
          const isGlobalOp = op.scope === 'global' || op.global === true;
          const humanConfirmed = op.humanConfirmed === true;
          const source = String(op.source || '').trim();
          if (opAction === 'supersede') {
            if (isGlobalOp && (source === 'auto' || !humanConfirmed)) {
              throw new MemoryValidationError('GLOBAL_CONFIRM_REQUIRED', '全局卡片只能由人工确认修改（需显式传入 humanConfirmed: true）。', 403);
            }
            continue;
          }
          validateCardDraft(
            {
              scope: isGlobalOp ? 'global' : target.scope,
              topic: op.topic,
              kind: op.kind,
              body: op.body,
              sourceChatId: op.sourceChatId || ''
            },
            {
              ancestorGuardrails: isGlobalOp ? [] : ancestorGuardrails,
              isGlobalTarget: isGlobalOp,
              humanConfirmed,
              source
            }
          );
        }

        const results = [];
        const filePath = getFolderMemoryFile(target.folderPath);
        for (const op of operations) {
          const opAction = String(op.action || 'upsert').trim();
          const isGlobalOp = op.scope === 'global' || op.global === true;
          const humanConfirmed = op.humanConfirmed === true;
          const source = String(op.source || '').trim();
          if (opAction === 'supersede') {
            results.push(supersedeMemoryCard({
              filePath: isGlobalOp ? globalMemoryFile : filePath,
              scope: isGlobalOp ? 'global' : target.scope,
              topic: op.topic,
              isGlobalTarget: isGlobalOp,
              humanConfirmed,
              source
            }));
          } else {
            results.push(upsertMemoryCard({
              filePath: isGlobalOp ? globalMemoryFile : filePath,
              card: {
                scope: isGlobalOp ? 'global' : target.scope,
                topic: op.topic,
                kind: op.kind,
                body: op.body,
                sourceChatId: op.sourceChatId || ''
              },
              ancestorGuardrails: isGlobalOp ? [] : ancestorGuardrails,
              isGlobalTarget: isGlobalOp,
              humanConfirmed,
              source
            }));
          }
        }

        const markCurated = data.markCurated !== false;
        const markedChatIds = [];
        if (markCurated && uniqueIds.length) {
          const now = Date.now();
          for (const id of uniqueIds) {
            const row = get.get(id);
            const c = row ? readChat(row) : null;
            const ts = Math.max(now, Number(c?.updatedAt) || 0);
            markChatCuratedStmt.run(ts, id);
            markedChatIds.push(id);
          }
        }

        if (markedChatIds.length) {
          if (target?.folderPath) {
            pruneCurationDraftEntries(target.folderPath, markedChatIds);
            parkingStatusCache.delete(target.folderPath);
          }
          broadcast({ type: 'workspaces_changed' });
          broadcast({ type: 'chats_changed' });
        }
        return json(res, 200, {
          ok: true,
          cwd: target.folderPath,
          scope: target.scope,
          applied: results.length,
          results,
          markedChatIds
        });
      } catch (err) {
        return replyMemoryError(err);
      }
    }

    if (path === '/api/memory/curated' && req.method === 'POST') {
      try {
        const data = await body(req);
        const rawIds = Array.isArray(data.chatIds) ? data.chatIds.map(x => String(x || '').trim()).filter(Boolean) : [];
        const uniqueIds = [...new Set(rawIds)];
        if (!uniqueIds.length) {
          throw new MemoryValidationError('INVALID_CHAT_IDS', '请提供至少一个 chatId。', 400);
        }
        const now = Date.now();
        const marked = [];
        const touchedCwds = new Map();
        for (const id of uniqueIds) {
          const row = get.get(id);
          const c = row ? readChat(row) : null;
          if (!c) continue;
          const ts = Math.max(now, Number(c.updatedAt) || 0);
          markChatCuratedStmt.run(ts, id);
          marked.push(id);
          if (c.cwd) {
            if (!touchedCwds.has(c.cwd)) touchedCwds.set(c.cwd, []);
            touchedCwds.get(c.cwd).push(id);
          }
        }
        for (const [cwd, cids] of touchedCwds.entries()) {
          pruneCurationDraftEntries(cwd, cids);
          parkingStatusCache.delete(cwd);
        }
        if (marked.length) {
          broadcast({ type: 'workspaces_changed' });
          broadcast({ type: 'chats_changed' });
        }
        return json(res, 200, { ok: true, marked });
      } catch (err) {
        return replyMemoryError(err);
      }
    }

    if (path === '/api/diagnostics' && req.method === 'GET') {
      const logLines = incidentLogger.readRuntimeLog(160);
      const inc = incidentLogger.listIncidents({ limit: 60 });
      return json(res, 200, {
        acpConnected: !!acp.initialized,
        openedSessions: opened.size,
        activeTurns: active.size,
        pendingPermissions: permissions.size,
        pendingQuestions: questions.size,
        sseClients: sseClients.size,
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
        pid: process.pid,
        speech: speech.status(),
        incidentsSummary: inc.summary,
        recentIncidents: inc.incidents,
        paths: inc.paths,
        log: logLines
      });
    }

    if (path === '/api/incidents' && req.method === 'GET') {
      const limit = Number(reqUrl.searchParams.get('limit')) || 60;
      const severity = reqUrl.searchParams.get('severity') || '';
      const layer = reqUrl.searchParams.get('layer') || '';
      return json(res, 200, incidentLogger.listIncidents({ limit, severity, layer }));
    }

    if (path === '/api/incidents' && req.method === 'POST') {
      const data = await body(req);
      const incident = incidentLogger.recordIncident({
        severity: data.severity || 'error',
        layer: data.layer || 'ui',
        code: data.code || (data.httpStatus !== undefined ? defaultCodeForHttpStatus(data.httpStatus) : 'AG_UI_UNCAUGHT'),
        httpStatus: data.httpStatus ?? null,
        upstreamCode: data.upstreamCode ?? null,
        requestId: data.requestId || res.__reqMeta?.requestId || null,
        title: data.title,
        message: data.message || '前端运行发生异常。',
        suggestion: data.suggestion,
        rawDetail: data.rawDetail || '',
        stack: data.stack || '',
        context: data.context || {},
        breadcrumbs: Array.isArray(data.breadcrumbs) ? data.breadcrumbs : []
      });
      return json(res, 201, { incident });
    }

    if (path === '/api/incidents/handoff' && req.method === 'GET') {
      const targetId = reqUrl.searchParams.get('id') || '';
      const target = targetId ? incidentLogger.getIncident(targetId) : null;
      const markdown = incidentLogger.buildAiHandoffMarkdown(target);
      return json(res, 200, {
        incidentId: target?.incidentId || null,
        latestHandoffPath: incidentLogger.paths.latestHandoffPath,
        logsDir: incidentLogger.paths.logsDir,
        markdown
      });
    }

    if (path === '/api/incidents/export' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const exported = incidentLogger.exportHandoffBundle(data.incidentId || null);
      return json(res, 200, exported);
    }

    if (path === '/api/incidents/clear' && req.method === 'POST') {
      incidentLogger.clearMemoryIncidents();
      incidentLogger.logRuntime('INFO', 'server', '用户清空了界面当前会话异常列表（历史日志仍保留在磁盘）。');
      return json(res, 200, { ok: true });
    }

    if (path === '/api/diagnostics/open-logs' && req.method === 'POST') {
      try {
        await runFile('/usr/bin/open', [incidentLogger.paths.logsDir]);
        return json(res, 200, { ok: true, path: incidentLogger.paths.logsDir });
      } catch (err) {
        return json(res, 500, {
          error: '无法在访达中打开日志目录。',
          code: 'AG_SRV_FS_ERROR',
          rawDetail: err?.message || ''
        });
      }
    }

    if (path === '/api/diagnostics/simulate' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const kind = String(data.kind || '404');
      if (kind === '500') {
        return json(res, 500, {
          error: '【诊断演练】模拟后端服务内部异常（HTTP 500）。',
          code: 'AG_HTTP_500',
          rawDetail: 'Simulated 500 Internal Server Error triggered from Diagnostics panel.'
        });
      }
      if (kind === '429') {
        return json(res, 429, {
          error: '【诊断演练】模拟上游模型触发限流或额度耗尽（HTTP 429）。',
          code: 'AG_HTTP_429',
          upstreamCode: 'RESOURCE_EXHAUSTED',
          rawDetail: 'Simulated 429 Too Many Requests triggered from Diagnostics panel.'
        });
      }
      if (kind === '504') {
        return json(res, 504, {
          error: '【诊断演练】模拟 Antigravity CLI 响应超时（HTTP 504）。',
          code: 'AG_ACP_TIMEOUT',
          rawDetail: 'Simulated 504 Gateway Timeout triggered from Diagnostics panel.'
        });
      }
      return json(res, 404, {
        error: '【诊断演练】模拟请求的资源不存在（HTTP 404）。',
        code: 'AG_HTTP_404',
        rawDetail: 'Simulated 404 Not Found triggered from Diagnostics panel.'
      });
    }

    if (path === '/api/speech/refine' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      if (data.warm === true) {
        void ensureRefineSession().catch(err => diagnostics('语音纠错会话预热失败：' + (err?.message || err)));
        return json(res, 202, { ok: true });
      }
      const raw = String(data.text || '').trim().slice(0, 4000);
      if (!raw) return json(res, 400, { error: '缺少待纠错文本。' });
      const stripFillers = typeof data.stripFillers === 'boolean' ? data.stripFillers : isVoiceStripFillersEnabled();
      const preCleaned = cleanSpeechTranscript(raw, { stripFillers, fixObviousTerms: true });
      const contextParts = [];
      try {
        const c = data.chatId ? readChat(get.get(String(data.chatId))) : null;
        if (c?.title) contextParts.push(`对话标题：${String(c.title).slice(0, 80)}`);
        if (c?.cwd) contextParts.push(`项目目录：${basename(String(c.cwd))}`);
        const recent = (c?.messages || []).slice(-4).map(m => (m.role === 'user' ? '用户：' : '助手：') + String(m.text || '').replace(/\s+/g, ' ').slice(0, 360));
        if (recent.length) contextParts.push(recent.join('\n'));
      } catch {}
      const draftBefore = String(data.draftBefore || '').replace(/\s+/g, ' ').trim().slice(-160);
      const draftAfter = String(data.draftAfter || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      if (draftBefore) contextParts.push(`输入框前文：${draftBefore}`);
      if (draftAfter) contextParts.push(`输入框后文：${draftAfter}`);
      if (data.hasAttachments) contextParts.push('当前输入附带了图片/文件附件（用户可能指代截图或图中的内容）');
      const context = contextParts.join('\n');
      const started = Date.now();
      const abortCtrl = new AbortController();
      const onClientClose = () => {
        if (!res.writableEnded) abortCtrl.abort();
      };
      req.on('close', onClientClose);
      try {
        const result = await refineSpeechText(preCleaned, context, { stripFillers, signal: abortCtrl.signal });
        if (res.writableEnded || abortCtrl.signal.aborted) return;
        return json(res, 200, {
          text: result.text,
          patches: result.patches,
          mode: result.mode,
          refined: result.text !== raw,
          ms: Date.now() - started
        });
      } catch (err) {
        if (err?.code === 'AG_SPEECH_ABORTED' || res.writableEnded || abortCtrl.signal.aborted) return;
        diagnostics(`语音 AI 纠错失败（${Date.now() - started}ms, ${preCleaned.length}字, model=${speechRefineState.modelName || 'unknown'}）：` + (err?.message || err));
        return json(res, 200, { text: preCleaned, patches: [], refined: preCleaned !== raw, fallback: true, error: err?.message || '纠错失败', ms: Date.now() - started });
      } finally {
        req.off('close', onClientClose);
      }
    }

    if (path === '/api/speech/status' && req.method === 'GET') {
      return json(res, 200, speech.status());
    }

    if (path === '/api/speech/vocab' && req.method === 'GET') {
      return json(res, 200, readSpeechVocabData());
    }

    if (path === '/api/speech/vocab' && req.method === 'PUT') {
      try {
        const data = await body(req);
        const saved = saveSpeechVocabData(data);
        return json(res, 200, saved);
      } catch (err) {
        return json(res, 400, { error: err?.message || '保存语音词表失败。' });
      }
    }

    if (path === '/api/speech/prepare' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      if (data.cancel === true) {
        return json(res, 200, speech.cancelPrepare());
      }
      void speech.prepare({ force: Boolean(data.force) }).catch(() => {});
      return json(res, 202, speech.status());
    }

    if (path === '/api/speech/models' && req.method === 'DELETE') {
      try {
        return json(res, 200, await speech.clearModels());
      } catch (err) {
        return json(res, err?.statusCode || 500, { error: err?.message || '清理模型失败。', code: err?.code });
      }
    }

    if (path === '/api/speech/transcribe' && req.method === 'POST') {
      try {
        const ct = String(req.headers['content-type'] || '').toLowerCase();
        let wavBuf;
        let language = reqUrl.searchParams.get('language') || 'auto';
        if (ct.includes('application/json')) {
          const data = await body(req);
          wavBuf = Buffer.from(String(data.audioBase64 || ''), 'base64');
          if (typeof data.language === 'string' && data.language) language = data.language;
        } else {
          const chunks = [];
          let totalLen = 0;
          for await (const chunk of req) {
            totalLen += chunk.length;
            if (totalLen > 4_250_000) {
              return json(res, 400, { error: '语音数据超过最大限制（4 MB）。', code: 'AUDIO_TOO_LARGE' });
            }
            chunks.push(chunk);
          }
          wavBuf = Buffer.concat(chunks);
        }
        const result = await speech.transcribe(wavBuf, language);
        const stripFillers = isVoiceStripFillersEnabled();
        if (result && typeof result.text === 'string' && result.text.trim()) {
          result.rawText = result.text;
          result.text = cleanSpeechTranscript(result.text, { stripFillers, fixObviousTerms: true });
        }
        return json(res, 200, result);
      } catch (err) {
        return json(res, err?.statusCode || 500, { error: err?.message || '语音识别失败。', code: err?.code });
      }
    }

    if (path === '/api/chats/search' && req.method === 'GET') {
      const q = (reqUrl.searchParams.get('q') || '').trim();
      const scopeCwd = (reqUrl.searchParams.get('scope') || '').trim();
      const includeSubfolders = reqUrl.searchParams.get('includeSubfolders') !== '0';
      const status = (reqUrl.searchParams.get('status') || 'all').trim();
      const role = (reqUrl.searchParams.get('role') || 'all').trim();
      const timeRange = (reqUrl.searchParams.get('timeRange') || 'all').trim();
      const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit')) || 60));
      if (!q) return json(res, 200, { results: [], folders: [], highlightTerms: [], totalHits: 0, durationMs: 0 });
      const found = searchChatsEngine({ q, scopeCwd, includeSubfolders, status, role, timeRange, limit });
      return json(res, 200, found);
    }

    if (path === '/api/chats' && req.method === 'GET') {
      await sendChatList(res, { full: reqUrl.searchParams.get('full') === '1' });
      return;
    }

    if (path === '/api/parking/state' && req.method === 'GET') {
      const targetRaw = (reqUrl.searchParams.get('cwd') || '').trim();
      if (!targetRaw || !isSafeProjectScaffoldDir(targetRaw)) {
        return json(res, 200, { managed: false, cwd: targetRaw, title: '', heat: 'calm', total: 0, inboxItems: [], archivedChats: [] });
      }
      const target = realpathSync(targetRaw);
      const classifyFileVehicle = (size, isDir) => {
        if (isDir) return 'truck';
        if (size >= 50 * 1024 * 1024) return 'mining';
        if (size >= 5 * 1024 * 1024) return 'truck';
        if (size >= 500 * 1024) return 'van';
        if (size >= 50 * 1024) return 'sedan';
        return 'sports';
      };
      const classifyChatVehicle = (msgCount) => {
        if (msgCount >= 80) return 'mining';
        if (msgCount >= 44) return 'truck';
        if (msgCount >= 24) return 'van';
        if (msgCount >= 10) return 'sedan';
        return 'sports';
      };
      const inboxItems = [];
      const inboxDir = join(target, '_inbox');
      if (statSync(inboxDir, { throwIfNoEntry: false })?.isDirectory()) {
        try {
          for (const e of readdirSync(inboxDir, { withFileTypes: true })) {
            if (e.name.startsWith('.') || INBOX_SYSTEM_FILES.has(e.name)) continue;
            const full = join(inboxDir, e.name);
            const st = statSync(full, { throwIfNoEntry: false });
            if (!st) continue;
            const size = st.isDirectory() ? 0 : st.size;
            inboxItems.push({
              name: e.name,
              isDir: st.isDirectory(),
              size,
              mtime: Math.round(st.mtimeMs),
              vehicle: classifyFileVehicle(size, st.isDirectory())
            });
          }
        } catch {}
      }
      inboxItems.sort((a, b) => b.size - a.size || b.mtime - a.mtime);

      let curationDrafts = {};
      const draftPath = join(target, '_inbox', 'curation-draft.json');
      if (statSync(draftPath, { throwIfNoEntry: false })?.isFile()) {
        try {
          const parsed = JSON.parse(readFileSync(draftPath, 'utf8'));
          if (parsed && typeof parsed === 'object') curationDrafts = parsed;
        } catch {}
      }

      const archivedChats = [];
      try {
        for (const row of listChatMetaStmt.all()) {
          if (!row || !row.archived || isParkingMetaChat(row)) continue;
          if ((row.cwd || '') !== target) continue;
          const msgCount = Number(row.messageCount) || 0;
          if (msgCount <= 0) continue;
          if ((Number(row.updatedAt) || 0) <= (Number(row.lastCuratedAt) || 0)) continue;
          const draftEntry = curationDrafts[row.id] || curationDrafts[row.id.slice(0, 8)] || null;
          const sanitizePlainReason = (raw) => String(raw || '')
            .replace(/`[^`]*`/g, '')
            .replace(/(?:file:\/\/)?\/(?:Users|Applications|Library|tmp|var)\/[^\s，。；、）】]+/g, '')
            .replace(/\b[a-zA-Z0-9_-]+\.(?:mjs|js|ts|css|json|py|md|yaml|yml|sqlite)\b/g, '')
            .replace(/\b[a-z]+[A-Z][a-zA-Z0-9]*\b/g, '')
            .replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, '')
            .replace(/\s{2,}/g, ' ')
            .replace(/[（(]\s*[）)]/g, '')
            .trim()
            .slice(0, 320);
          const curatedNote = typeof draftEntry === 'string'
            ? draftEntry.trim().slice(0, 180)
            : String(draftEntry?.summary || draftEntry?.proposal || '').trim().slice(0, 180);
          const curatedReason = sanitizePlainReason(
            (typeof draftEntry === 'object' && draftEntry ? (draftEntry.reason || draftEntry.detail || '') : '') || curatedNote
          );
          const curatedTarget = typeof draftEntry === 'object' && draftEntry ? String(draftEntry.target || '').trim() : '';
          const curatedStatus = typeof draftEntry === 'object' && draftEntry ? String(draftEntry.status || '').trim() : '';
          const rawAction = typeof draftEntry === 'object' && draftEntry ? String(draftEntry.action || '').trim().toLowerCase() : '';
          let curatedAction = '';
          if (rawAction === 'recycle' || rawAction === 'release' || rawAction === 'review') {
            curatedAction = rawAction;
          } else if (curatedStatus || curatedNote || curatedTarget) {
            const sig = `${curatedStatus} ${curatedNote}`;
            if (/放行|过时|冲突|丢弃|忽略|无有效|无需|跳过|重复|零增量|release|dismiss|skip/i.test(sig)) {
              curatedAction = 'release';
            } else if (/拍板|待定|疑似|待确认|review/i.test(sig)) {
              curatedAction = 'review';
            } else if (/新增|回收|采纳|写入|提炼|入库|recycle|keep/i.test(sig) || curatedTarget) {
              curatedAction = 'recycle';
            }
          }
          archivedChats.push({
            id: row.id,
            title: row.title || '新对话',
            messageCount: msgCount,
            turnCount: Math.max(1, Math.floor(msgCount / 2)),
            updatedAt: Number(row.updatedAt) || 0,
            curatedNote,
            curatedReason: curatedReason || curatedNote,
            curatedTarget,
            curatedStatus,
            curatedAction,
            vehicle: classifyChatVehicle(msgCount)
          });
        }
      } catch {}
      archivedChats.sort((a, b) => b.messageCount - a.messageCount || b.updatedAt - a.updatedAt);

      const total = inboxItems.length + archivedChats.length;
      const heat = total >= 12 ? 'overheat' : total >= 6 ? 'hot' : total >= 1 ? 'warm' : 'calm';
      parkingStatusCache.set(target, {
        at: Date.now(),
        value: { inboxCount: inboxItems.length, pendingArchivedCount: archivedChats.length, total, heat, managed: true }
      });
      return json(res, 200, {
        managed: true,
        cwd: target,
        title: basename(target) || target,
        heat,
        total,
        inboxCount: inboxItems.length,
        pendingArchivedCount: archivedChats.length,
        inboxItems,
        archivedChats
      });
    }

    if (path === '/api/parking/file-bucket' && req.method === 'POST') {
      const data = await body(req);
      const targetRaw = String(data.cwd || '').trim();
      const name = String(data.name || '').trim();
      const bucket = String(data.bucket || '').trim();
      if (!isSafeProjectScaffoldDir(targetRaw)) return json(res, 400, { error: '无效的项目目录。' });
      if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
        return json(res, 400, { error: '无效的文件名。' });
      }
      if (!['docs', 'assets', 'archive'].includes(bucket)) {
        return json(res, 400, { error: '目标桶仅支持 docs、assets 或 archive。' });
      }
      const target = realpathSync(targetRaw);
      const src = join(target, '_inbox', name);
      if (!statSync(src, { throwIfNoEntry: false })) return json(res, 404, { error: '停车场中找不到该文件。' });
      const destDir = join(target, bucket);
      mkdirSync(destDir, { recursive: true, mode: 0o700 });
      let finalName = name;
      let dst = join(destDir, finalName);
      if (statSync(dst, { throwIfNoEntry: false })) {
        const ext = extname(name);
        const stem = ext ? name.slice(0, -ext.length) : name;
        finalName = `${stem}-${Date.now().toString().slice(-6)}${ext}`;
        dst = join(destDir, finalName);
      }
      movePathSafe(src, dst);
      const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const relDst = `${bucket}/${finalName}`;
      const bucketLabel = bucket === 'docs' ? '正式文档' : bucket === 'assets' ? '正式素材' : '冷底稿';
      try {
        const idxPath = join(target, '_INDEX.md');
        const idxExists = statSync(idxPath, { throwIfNoEntry: false })?.isFile();
        const idxHeader = idxExists ? '' : `# ${basename(target)} 统一资产索引\n\n| 名称 | 归属 | 路径 | 登记时间 |\n| :--- | :--- | :--- | :--- |\n`;
        writeFileSync(idxPath, `${idxHeader}| ${finalName} | ${bucketLabel} | [${relDst}](${relDst}) | ${nowStr} |\n`, { flag: 'a', mode: 0o600 });
      } catch {}
      try {
        const logPath = join(target, '_inbox', 'tidy-log.md');
        writeFileSync(logPath, `- ${nowStr} | \`_inbox/${name}\` -> \`${relDst}\` (${bucketLabel})\n`, { flag: 'a', mode: 0o600 });
      } catch {}
      parkingStatusCache.delete(target);
      broadcast({ type: 'chats_changed' });
      return json(res, 200, { ok: true, from: `_inbox/${name}`, to: relDst });
    }

    if (path === '/api/parking/dismiss-chats' && req.method === 'POST') {
      const data = await body(req);
      const targetRaw = String(data.cwd || '').trim();
      if (!isSafeProjectScaffoldDir(targetRaw)) return json(res, 400, { error: '无效的项目目录。' });
      const target = realpathSync(targetRaw);
      const now = Date.now();
      const ids = Array.isArray(data.chatIds) ? data.chatIds.map(x => String(x || '').trim()).filter(Boolean) : [];
      const dismissedIds = [];
      let count = 0;
      if (data.all === true) {
        for (const row of listChatMetaStmt.all()) {
          if (!row || !row.archived || (row.cwd || '') !== target) continue;
          if ((Number(row.messageCount) || 0) <= 0) continue;
          if ((Number(row.updatedAt) || 0) <= (Number(row.lastCuratedAt) || 0)) continue;
          const ts = Math.max(now, Number(row.updatedAt) || 0);
          markChatCuratedStmt.run(ts, row.id);
          dismissedIds.push(row.id);
          count++;
        }
      } else {
        for (const id of ids) {
          const row = get.get(id);
          const c = row ? readChat(row) : null;
          if (!c || (c.cwd || '') !== target) continue;
          const ts = Math.max(now, Number(c.updatedAt) || 0);
          markChatCuratedStmt.run(ts, id);
          dismissedIds.push(id);
          count++;
        }
      }
      pruneCurationDraftEntries(target, dismissedIds);
      parkingStatusCache.delete(target);
      broadcast({ type: 'chats_changed' });
      return json(res, 200, { ok: true, count });
    }

    if (path === '/api/parking/recycle-chat' && req.method === 'POST') {
      const data = await body(req);
      const targetRaw = String(data.cwd || '').trim();
      const chatId = String(data.chatId || '').trim();
      const title = String(data.title || '归档对话').trim();
      const bayCode = String(data.bayCode || '').trim();
      const recheck = Boolean(data.recheck);
      if (!targetRaw || !isSafeProjectScaffoldDir(targetRaw) || !chatId) {
        return json(res, 400, { error: '无效的回收参数。' });
      }
      const target = realpathSync(targetRaw);
      if (activeBgRecycles.has(chatId)) {
        return json(res, 202, { ok: true, queued: true, alreadyRunning: true });
      }
      const archiveFile = join(target, '对话记录', `${chatId}.md`);
      const draftPath = join(target, '_inbox', 'curation-draft.json');
      const task = (async () => {
        let sessionId = '';
        try {
          await acp.start();
          const created = await acp.call('session/new', { cwd: target, mcpServers: [] });
          sessionId = created?.sessionId || '';
          if (!sessionId) throw new Error('后台 CLI 会话启动失败');
          silentBgSessions.add(sessionId);
          const bgPrompt = [
            `[后台静默回收任务] 项目目录：${target}；目标归档对话：${bayCode ? `[${bayCode}] ` : ''}「${title}」（ID: ${chatId}）。`,
            `请全程静默执行文件读写，无需寒暄：`,
            `1. 读取当前 \`AGENTS.md\`、上级 \`docs/contracts/\`（若存在）、\`${draftPath}\`（若存在）与归档原文 \`${archiveFile}\`。`,
            recheck
              ? `2. 用户对原本建议放行的这条对话点了复核回收，请仔细复查原文是否有漏掉的高价值长期规矩；若确认确实无新增有效增量，**严禁为了凑数硬编废话写入任何规则或文档**，直接结束即可。`
              : `2. 现行规则永远大于历史对话，凡已过时或与现行规则冲突的旧内容直接丢弃；仅将真正有长期复用价值的规矩/契约分层落盘（高频硬行为要求写进 \`AGENTS.md\`，长篇背景进 \`docs/\`；写常驻规则只写正向可执行动作，严禁写入内部事故背景、负面禁词或分拣流程）。`,
            `3. 若写入了文档或规则，顺手更新 \`_INDEX.md\` 与 \`_inbox/tidy-log.md\`。完成后回复“已完成”即可（消号由后端自动执行）。`
          ].join('\n');
          await acp.call('session/prompt', { sessionId, prompt: [{ type: 'text', text: bgPrompt }] }, 210000);
          const now = Date.now();
          const row = get.get(chatId);
          const c = row ? readChat(row) : null;
          const ts = Math.max(now, Number(c?.updatedAt) || 0);
          markChatCuratedStmt.run(ts, chatId);
          pruneCurationDraftEntries(target, [chatId]);
          parkingStatusCache.delete(target);
          broadcast({ type: 'parking_recycle_done', cwd: target, chatId, title, ok: true });
          broadcast({ type: 'chats_changed' });
        } catch (err) {
          broadcast({ type: 'parking_recycle_done', cwd: target, chatId, title, ok: false, error: err?.message || '后台回收失败' });
        } finally {
          if (sessionId) silentBgSessions.delete(sessionId);
          activeBgRecycles.delete(chatId);
        }
      })();
      activeBgRecycles.set(chatId, task);
      return json(res, 202, { ok: true, queued: true });
    }

    if (path === '/api/parking/unarchive-chat' && req.method === 'POST') {
      const data = await body(req);
      const targetRaw = String(data.cwd || '').trim();
      const chatId = String(data.chatId || '').trim();
      if (!targetRaw || !isSafeProjectScaffoldDir(targetRaw) || !chatId) {
        return json(res, 400, { error: '无效的退回参数。' });
      }
      const target = realpathSync(targetRaw);
      const row = get.get(chatId);
      const current = row ? readChat(row) : null;
      if (!current) return json(res, 404, { error: '未找到该对话。' });
      if (current.archived) {
        current.archived = false;
        const activeTurn = current.remote ? active.get(current.remote) : null;
        if (activeTurn?.chat && activeTurn.chat.id === current.id) activeTurn.chat.archived = false;
        save(current);
      }
      pruneCurationDraftEntries(target, [chatId]);
      parkingStatusCache.delete(target);
      broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
      broadcast({ type: 'chats_changed' });
      return json(res, 200, { ok: true, chatId: current.id });
    }

    if (path === '/api/parking/export' && req.method === 'GET') {
      const targetRaw = (reqUrl.searchParams.get('cwd') || '').trim();
      if (!targetRaw || !isSafeProjectScaffoldDir(targetRaw)) {
        return json(res, 400, { error: '无效的项目目录。' });
      }
      const target = realpathSync(targetRaw);
      const chain = getFolderBreadcrumbs(target);
      const breadcrumbsText = chain.map(b => b.title).join(' / ') || basename(target);
      const isSub = chain.length > 1;
      const fmtSize = (n) => n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;
      const fmtTime = (ms) => ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '-';

      const classifyFileVehicle = (size, isDir) => isDir ? '重型大货车' : size >= 50 * 1024 * 1024 ? '巨型矿卡' : size >= 5 * 1024 * 1024 ? '重型大货车' : size >= 500 * 1024 ? '厢式货车' : size >= 50 * 1024 ? '复古轿车' : '迷你跑车';
      const classifyChatVehicle = (m) => m >= 80 ? '巨型矿卡' : m >= 44 ? '重型大货车' : m >= 24 ? '厢式货车' : m >= 10 ? '复古轿车' : '迷你跑车';

      const inboxItems = [];
      const inboxDir = join(target, '_inbox');
      if (statSync(inboxDir, { throwIfNoEntry: false })?.isDirectory()) {
        try {
          for (const e of readdirSync(inboxDir, { withFileTypes: true })) {
            if (e.name.startsWith('.') || INBOX_SYSTEM_FILES.has(e.name)) continue;
            const full = join(inboxDir, e.name);
            const st = statSync(full, { throwIfNoEntry: false });
            if (!st) continue;
            const size = st.isDirectory() ? 0 : st.size;
            inboxItems.push({ name: e.name, isDir: st.isDirectory(), size, mtime: st.mtimeMs, full, vehicle: classifyFileVehicle(size, st.isDirectory()) });
          }
        } catch {}
      }
      inboxItems.sort((a, b) => b.size - a.size || b.mtime - a.mtime);

      const archivedChats = [];
      let totalActiveChats = 0;
      let totalArchivedChats = 0;
      for (const row of listChatMetaStmt.all()) {
        if (!row || (row.cwd || '') !== target) continue;
        if (row.archived) {
          totalArchivedChats++;
          if (isParkingMetaChat(row)) continue;
          const msgCount = Number(row.messageCount) || 0;
          if (msgCount > 0 && (Number(row.updatedAt) || 0) > (Number(row.lastCuratedAt) || 0)) {
            archivedChats.push({
              id: row.id,
              title: row.title || '新对话',
              messageCount: msgCount,
              turnCount: Math.max(1, Math.floor(msgCount / 2)),
              updatedAt: Number(row.updatedAt) || 0,
              archiveFile: join(target, '对话记录', `${row.id}.md`),
              vehicle: classifyChatVehicle(msgCount)
            });
          }
        } else {
          totalActiveChats++;
        }
      }
      archivedChats.sort((a, b) => b.messageCount - a.messageCount || b.updatedAt - a.updatedAt);

      const totalPending = inboxItems.length + archivedChats.length;
      const heat = totalPending >= 12 ? '红温冒烟 (overheat)' : totalPending >= 6 ? '偏热 (hot)' : totalPending >= 1 ? '微温 (warm)' : '冷静 (calm)';

      const agentsFile = join(target, 'AGENTS.md');
      const agentsLines = statSync(agentsFile, { throwIfNoEntry: false })?.isFile()
        ? readFileSync(agentsFile, 'utf8').split(/\r?\n/).length
        : 0;
      const checkDir = (rel) => statSync(join(target, rel), { throwIfNoEntry: false })?.isDirectory() ? '存在' : '缺失';
      const idxFile = join(target, '_INDEX.md');
      const idxContent = statSync(idxFile, { throwIfNoEntry: false })?.isFile()
        ? readFileSync(idxFile, 'utf8').trim()
        : '';
      const tidyLogFile = join(target, '_inbox', 'tidy-log.md');
      const tidyLogTail = statSync(tidyLogFile, { throwIfNoEntry: false })?.isFile()
        ? readFileSync(tidyLogFile, 'utf8').trim().split(/\r?\n/).slice(-20).join('\n')
        : '';

      const contractRows = [];
      for (const node of chain) {
        const cDir = join(node.path, 'docs', 'contracts');
        if (!statSync(cDir, { throwIfNoEntry: false })?.isDirectory()) continue;
        try {
          for (const e of readdirSync(cDir, { withFileTypes: true })) {
            if (!e.isFile() || e.name.startsWith('.')) continue;
            const full = join(cDir, e.name);
            const st = statSync(full, { throwIfNoEntry: false });
            contractRows.push(`| ${node.title} | ${e.name} | ${fmtTime(st?.mtimeMs)} | \`${full}\` |`);
          }
        } catch {}
      }

      const md = [
        `# 停车场完整状态报告 · ${basename(target)}`,
        '',
        `- **生成时间**：${new Date().toISOString()}`,
        `- **项目层级**：${breadcrumbsText}（${isSub ? '子部门' : '顶层总部'}）`,
        `- **绝对路径**：\`${target}\``,
        `- **当前热度**：${heat}（待处理 ${totalPending} 项：\`_inbox/\` ${inboxItems.length} 项 + 待过目归档对话 ${archivedChats.length} 条）`,
        `- **对话总览**：活跃 ${totalActiveChats} 条 / 已归档 ${totalArchivedChats} 条`,
        '',
        '## 1. 目录骨架现状',
        '',
        '| 组件 | 状态 | 备注 |',
        '| :--- | :--- | :--- |',
        `| \`AGENTS.md\` | ${agentsLines ? '存在' : '缺失'} | ${agentsLines ? `${agentsLines} 行` : '-'} |`,
        `| \`_inbox/\`（停车场） | ${checkDir('_inbox')} | 待归位 ${inboxItems.length} 项 |`,
        `| \`docs/\`（正式文档） | ${checkDir('docs')} | 契约目录 \`docs/contracts/\`: ${checkDir('docs/contracts')} |`,
        `| \`assets/\`（正式素材） | ${checkDir('assets')} | - |`,
        `| \`archive/\`（冷底稿） | ${checkDir('archive')} | - |`,
        `| \`对话记录/\`（原始镜像） | ${checkDir('对话记录')} | 系统自动维护 |`,
        `| \`_INDEX.md\`（统一索引） | ${idxContent ? '存在' : '尚未生成'} | ${idxContent ? `${idxContent.length} 字符` : '-'} |`,
        '',
        `## 2. 停车场待归位文件（\`_inbox/\`，共 ${inboxItems.length} 项）`,
        '',
        inboxItems.length
          ? ['| 文件名 | 车型 | 类型/体积 | 修改时间 | 绝对路径 |', '| :--- | :--- | :--- | :--- | :--- |',
             ...inboxItems.map(f => `| ${f.name} | ${f.vehicle} | ${f.isDir ? '目录' : fmtSize(f.size)} | ${fmtTime(f.mtime)} | \`${f.full}\` |`)].join('\n')
          : '（空）',
        '',
        `## 3. 新归档待过目对话（共 ${archivedChats.length} 条）`,
        '',
        archivedChats.length
          ? ['| 标题 | 车型 | 轮数 / 条数 | 更新时间 | 归档文件路径 |', '| :--- | :--- | :--- | :--- | :--- |',
             ...archivedChats.map(c => `| ${c.title} | ${c.vehicle} | ${c.turnCount} 轮 (${c.messageCount} 条) | ${fmtTime(c.updatedAt)} | \`${c.archiveFile}\` |`)].join('\n')
          : '（无待过目归档对话）',
        '',
        '## 4. 共享契约清单（`docs/contracts/`）',
        '',
        contractRows.length
          ? ['| 所属层级 | 契约文件 | 更新时间 | 绝对路径 |', '| :--- | :--- | :--- | :--- |', ...contractRows].join('\n')
          : '（暂无共享契约文件）',
        '',
        '## 5. 统一资产索引（`_INDEX.md`）',
        '',
        idxContent ? idxContent.slice(0, 4000) : '（暂无内容）',
        '',
        '## 6. 最近搬移回退日志（`_inbox/tidy-log.md`）',
        '',
        tidyLogTail ? '```text\n' + tidyLogTail + '\n```' : '（暂无记录）'
      ].join('\n');

      return json(res, 200, { ok: true, markdown: md, totalPending });
    }

    if (path === '/api/projects/overview' && req.method === 'GET') {
      const targetRaw = (reqUrl.searchParams.get('path') || '').trim();
      if (!targetRaw || !isAbsolute(targetRaw) || !statSync(targetRaw, { throwIfNoEntry: false })?.isDirectory()) {
        return json(res, 404, { error: '找不到该项目文件夹。' });
      }
      const target = realpathSync(targetRaw);
      const allWs = listWorkspacesWithHierarchy();
      const node = allWs.find(w => w.path === target) || {
        path: target,
        title: basename(target) || target,
        parentPath: null,
        rootProjectPath: target,
        depth: 0,
        isDefault: target === canonicalLocalWorkspace(),
        isProject: isProjectManagedDir(target),
        ...getProjectMeta(target)
      };
      const breadcrumbs = getFolderBreadcrumbs(target, allWs);
      const localCwd = canonicalLocalWorkspace();

      const directChats = [];
      const archivedChats = [];
      let pendingArchivedCount = 0;
      let totalChats = 0;
      let indexedMessages = 0;
      const chatCountByFolder = new Map();
      const archivedCountByFolder = new Map();
      for (const row of listChatMetaStmt.all()) {
        const cPath = row.cwd || localCwd;
        if (!isSameOrSubpathOf(cPath, target)) continue;
        if (row.archived) {
          if (!isParkingMetaChat(row) && cPath === target && (Number(row.messageCount) || 0) > 0 && (Number(row.updatedAt) || 0) > (Number(row.lastCuratedAt) || 0)) {
            pendingArchivedCount++;
          }
          try {
            const item = plainFromMeta(JSON.parse(row.summaryJson));
            const relSub = cPath === target ? '' : relative(target, cPath);
            archivedChats.push({ ...item, subfolderRel: relSub });
          } catch {}
          for (const ws of allWs) {
            if (ws.parentPath === target && isSameOrSubpathOf(cPath, ws.path)) {
              archivedCountByFolder.set(ws.path, (archivedCountByFolder.get(ws.path) || 0) + 1);
            }
          }
          continue;
        }
        let summary = null;
        try { summary = JSON.parse(row.summaryJson); } catch {}
        if (summary && isBlankDiscardableChat(summary)) continue;
        totalChats++;
        indexedMessages += Number(row.messageCount) || 0;
        if (cPath === target && summary) {
          directChats.push(plainFromMeta(summary));
        }
        // Accumulate count for direct subfolder children
        for (const ws of allWs) {
          if (ws.parentPath === target && isSameOrSubpathOf(cPath, ws.path)) {
            chatCountByFolder.set(ws.path, (chatCountByFolder.get(ws.path) || 0) + 1);
          }
        }
      }
      directChats.sort((a, b) => {
        const aPin = a.pinned ? 2 : (a.projectPinned ? 1 : 0);
        const bPin = b.pinned ? 2 : (b.projectPinned ? 1 : 0);
        if (aPin !== bPin) return bPin - aPin;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
      archivedChats.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

      const subfolders = allWs
        .filter(w => w.parentPath === target)
        .map(w => ({
          ...w,
          chatCount: chatCountByFolder.get(w.path) || 0,
          archivedCount: archivedCountByFolder.get(w.path) || 0,
          subfolderCount: allWs.filter(child => child.parentPath === w.path).length
        }))
        .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));

      const rulesFile = join(target, 'AGENTS.md');
      const rules = statSync(rulesFile, { throwIfNoEntry: false })?.isFile()
        ? readFileSync(rulesFile, 'utf8')
        : '';
      const inheritedRules = getAncestorRules(target);

      const folderFiles = [];
      try {
        for (const e of readdirSync(target, { withFileTypes: true })) {
          if (e.name.startsWith('.') || IGNORED_SUBDIRS.has(e.name) || e.name === 'AGENTS.md') continue;
          const full = join(target, e.name);
          const st = statSync(full, { throwIfNoEntry: false });
          if (!st || st.isDirectory()) continue;
          folderFiles.push({ name: e.name, path: e.name, size: st.size, mtime: Math.round(st.mtimeMs) });
        }
      } catch {}
      folderFiles.sort((a, b) => b.mtime - a.mtime);

      let inboxCount = 0;
      const inboxDir = join(target, '_inbox');
      if (statSync(inboxDir, { throwIfNoEntry: false })?.isDirectory()) {
        try {
          for (const e of readdirSync(inboxDir, { withFileTypes: true })) {
            if (e.name.startsWith('.') || INBOX_SYSTEM_FILES.has(e.name)) continue;
            inboxCount++;
          }
        } catch {}
      }
      let contractCount = 0;
      const contractsDir = join(target, 'docs', 'contracts');
      if (statSync(contractsDir, { throwIfNoEntry: false })?.isDirectory()) {
        try {
          for (const e of readdirSync(contractsDir, { withFileTypes: true })) {
            if (e.isFile() && !e.name.startsWith('.')) contractCount++;
          }
        } catch {}
      }
      const indexStat = statSync(join(target, '_INDEX.md'), { throwIfNoEntry: false });
      const hasIndex = Boolean(indexStat?.isFile() && indexStat.size > 0);

      return json(res, 200, {
        folder: node,
        breadcrumbs,
        subfolders,
        chats: directChats,
        archivedChats,
        rules,
        rulesFile,
        inheritedRules,
        files: folderFiles.slice(0, 50),
        stats: {
          directChats: directChats.length,
          totalChats,
          archivedChats: archivedChats.length,
          subfolderCount: subfolders.length,
          indexedMessages,
          inboxCount,
          pendingArchivedCount,
          contractCount,
          hasIndex
        }
      });
    }

    if (path === '/api/projects/meta' && req.method === 'POST') {
      const data = await body(req);
      const targetRaw = String(data.path || '').trim();
      if (!targetRaw || !isAbsolute(targetRaw) || !statSync(targetRaw, { throwIfNoEntry: false })?.isDirectory()) {
        return json(res, 404, { error: '找不到该项目文件夹。' });
      }
      const target = realpathSync(targetRaw);
      const patch = {};
      if (data.color !== undefined) patch.color = String(data.color);
      if (typeof data.memoryEnabled === 'boolean') patch.memoryEnabled = data.memoryEnabled;
      if (typeof data.description === 'string') patch.description = data.description;
      const meta = setProjectMeta(target, patch);

      if (typeof data.rules === 'string') {
        if (data.rules.length > 60000) throw Error('规则文本超长或无效。');
        const rulesFile = join(target, 'AGENTS.md');
        if (statSync(rulesFile, { throwIfNoEntry: false }) && realpathSync(rulesFile) !== rulesFile) {
          throw Error('此规则链接到其他位置，请编辑原文件。');
        }
        const tmp = rulesFile + '.' + randomUUID();
        writeFileSync(tmp, data.rules, { mode: 0o600, flag: 'wx' });
        renameSync(tmp, rulesFile);
      }

      broadcast({ type: 'workspaces_changed' });
      return json(res, 200, { ok: true, path: target, meta });
    }

    if (path === '/api/analytics/usage' && req.method === 'GET') {
      const days = Number(reqUrl.searchParams.get('days')) || 91;
      return json(res, 200, buildUsageAnalytics(days));
    }

    if (path === '/api/data/stats' && req.method === 'GET') {
      const allMeta = listChatMetaStmt.all();
      let activeCount = 0;
      let archivedCount = 0;
      let pinnedCount = 0;
      let totalMessages = 0;
      for (const row of allMeta) {
        if (row.archived) archivedCount++;
        else activeCount++;
        if (row.pinned && !row.archived) pinnedCount++;
        totalMessages += Number(row.messageCount) || 0;
      }
      const fileSize = (p) => {
        try { return statSync(p)?.size || 0; } catch { return 0; }
      };
      const dbBytes = fileSize(historyPath) + fileSize(historyPath + '-wal') + fileSize(historyPath + '-shm');
      const projects = listWorkspacesWithHierarchy().filter(w => !w.isDefault);
      return json(res, 200, {
        activeCount,
        archivedCount,
        pinnedCount,
        totalChats: allMeta.length,
        totalMessages,
        projectCount: projects.length,
        dbBytes,
        dataDir,
        projectRoot: canonicalProjectRoot()
      });
    }

    if (path === '/api/data/archive-all' && req.method === 'POST') {
      const allMeta = listChatMetaStmt.all();
      let archivedCount = 0;
      let skippedRunning = 0;
      for (const row of allMeta) {
        if (row.archived) continue;
        const current = readChat(get.get(row.id));
        if (!current) continue;
        if (live(current) || opened.get(current.id)?.busy || connecting.has(current.id)) {
          skippedRunning++;
          continue;
        }
        current.archived = true;
        quarantineSensitiveOnArchive(current);
        save(current);
        archivedCount++;
      }
      if (archivedCount) broadcast({ type: 'chats_changed' });
      return json(res, 200, { ok: true, archivedCount, skippedRunning });
    }

    if (path === '/api/data/unarchive-all' && req.method === 'POST') {
      const allMeta = listChatMetaStmt.all();
      let restoredCount = 0;
      for (const row of allMeta) {
        if (!row.archived) continue;
        const current = readChat(get.get(row.id));
        if (!current) continue;
        current.archived = false;
        save(current);
        restoredCount++;
      }
      if (restoredCount) broadcast({ type: 'chats_changed' });
      return json(res, 200, { ok: true, restoredCount });
    }

    if (path === '/api/data/open-dir' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const target = data.kind === 'projects' ? canonicalProjectRoot() : dataDir;
      try {
        await runFile('/usr/bin/open', ['-a', 'Finder', target], { timeout: 8000 });
        return json(res, 200, { ok: true, path: target });
      } catch {
        return json(res, 500, { error: '无法在访达中打开该目录。' });
      }
    }

    if (path === '/api/data/export' && req.method === 'GET') {
      const includePayloads = reqUrl.searchParams.get('includeToolPayloads') === '1';
      const rows = listChatMetaStmt.all();
      const exported = [];
      for (const row of rows) {
        const c = readChat(get.get(row.id));
        if (!c) continue;
        exported.push({
          id: c.id,
          title: c.title || '新对话',
          cwd: c.cwd,
          archived: !!c.archived,
          pinned: !!c.pinned,
          updatedAt: c.updatedAt,
          fileSnapshots: payloadStore.listFileSnapshots(c.id).map(s => ({ path: s.filePath, byteSize: s.byteSize, updatedAt: s.updatedAt })),
          messages: (c.messages || []).map(m => ({
            role: m.role,
            text: m.text || '',
            time: m.time || null,
            ...(m.meta ? { meta: m.meta } : {}),
            ...(includePayloads && Array.isArray(m.blocks)
              ? {
                  blocks: m.blocks.map(b => {
                    if (b?.type === 'tool' && b.payloadRef) {
                      const ext = payloadStore.getToolPayload(c.id, b.payloadRef);
                      if (!ext.missing) {
                        return {
                          ...b,
                          rawInput: ext.rawInput ?? b.rawInput,
                          rawOutput: ext.rawOutput ?? b.rawOutput,
                          content: ext.content ?? b.content
                        };
                      }
                    }
                    return b;
                  })
                }
              : {})
          }))
        });
      }
      const dateTag = new Date().toISOString().slice(0, 10);
      const payload = JSON.stringify({
        exportedAt: new Date().toISOString(),
        totalChats: exported.length,
        chats: exported
      }, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="antigravity-chats-${dateTag}.json"`,
        'Cache-Control': 'no-store'
      });
      return res.end(payload);
    }

    if (path === '/api/data/compact' && req.method === 'POST') {
      if (active.size > 0) {
        return json(res, 409, { error: '请等待当前对话回复结束后再执行数据库瘦身回收。' });
      }
      const fsStat = statfsSync(dataDir);
      const freeBytes = Number(fsStat.bavail) * Number(fsStat.bsize);
      if (freeBytes < 5 * 1024 * 1024 * 1024) {
        return json(res, 507, { error: '磁盘可用空间不足 5GB，为安全起见已中止空间回收。' });
      }
      const sizeOfFile = (p) => statSync(p, { throwIfNoEntry: false })?.size || 0;
      const beforeBytes = sizeOfFile(historyPath) + sizeOfFile(historyPath + '-wal');
      let migratedChats = 0;
      for (const ch of listChatHeadersStmt.all()) {
        const row = get.get(ch.id);
        if (!row) continue;
        let parsed;
        try { parsed = JSON.parse(row.record); } catch { continue; }
        Object.defineProperty(parsed, 'rev', { value: row.rev, writable: true, configurable: true });
        if (isChatBusySafe(parsed)) continue;
        if (payloadStore.slimAndPersistChat(parsed, { forceCheck: true })) {
          if (put.run(JSON.stringify(parsed), parsed.id, parsed.rev).changes === 1) {
            migratedChats++;
          }
        }
      }
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch {}
      try { db.exec('VACUUM;'); } catch {}
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch {}
      const afterBytes = sizeOfFile(historyPath) + sizeOfFile(historyPath + '-wal');
      return json(res, 200, {
        ok: true,
        migratedChats,
        beforeBytes,
        afterBytes,
        reclaimedBytes: Math.max(0, beforeBytes - afterBytes)
      });
    }

    if (path === '/api/projects/move' && req.method === 'POST') {
      const data = await body(req);
      const srcRaw = String(data.sourcePath || '').trim();
      const dstParentRaw = String(data.targetParentPath || '').trim();
      if (!srcRaw || !isAbsolute(srcRaw) || !statSync(srcRaw, { throwIfNoEntry: false })?.isDirectory()) {
        return json(res, 400, { error: '源项目文件夹不存在。' });
      }
      const srcPath = realpathSync(srcRaw);
      const localCwd = canonicalLocalWorkspace();
      const pRoot = canonicalProjectRoot();
      if (srcPath === localCwd || srcPath === pRoot) {
        return json(res, 400, { error: '不能移动根目录或默认工作区。' });
      }
      const dstParent = dstParentRaw
        ? (isAbsolute(dstParentRaw) && statSync(dstParentRaw, { throwIfNoEntry: false })?.isDirectory()
            ? realpathSync(dstParentRaw)
            : null)
        : pRoot;
      if (!dstParent) return json(res, 400, { error: '目标父文件夹不存在。' });
      if (dstParent === srcPath || isSubpathOf(dstParent, srcPath)) {
        return json(res, 400, { error: '不能将文件夹移动到自身或其子文件夹内。' });
      }
      const destPath = join(dstParent, basename(srcPath));
      if (destPath === srcPath) {
        return json(res, 200, { ok: true, oldPath: srcPath, newPath: destPath, movedChats: 0 });
      }
      if (statSync(destPath, { throwIfNoEntry: false })) {
        return json(res, 409, { error: `目标位置已存在同名文件夹「${basename(srcPath)}」。` });
      }

      // Check no running chats inside srcPath subtree
      const allMeta = listChatMetaStmt.all();
      const affectedIds = [];
      for (const row of allMeta) {
        if (isSameOrSubpathOf(row.cwd, srcPath)) {
          const c = readChat(get.get(row.id));
          if (c && (live(c) || opened.get(c.id)?.busy || connecting.has(c.id))) {
            return json(res, 409, { error: `文件夹内有正在运行的对话「${c.title || '新对话'}」，请等待结束后再移动。` });
          }
          affectedIds.push(row.id);
        }
      }

      renameSync(srcPath, destPath);
      const realDest = realpathSync(destPath);
      const rewritePath = (p) => {
        if (p === srcPath) return realDest;
        if (isSubpathOf(p, srcPath)) return join(realDest, relative(srcPath, p));
        return p;
      };

      // Update affected chats' cwd & reset remote session binding cleanly
      for (const id of affectedIds) {
        const c = readChat(get.get(id));
        if (!c) continue;
        c.cwd = rewritePath(c.cwd);
        c.managed = isProjectManagedDir(c.cwd);
        if (c.remote) {
          c.previousRemote = c.remote;
          if (!Array.isArray(c.previousRemotes)) c.previousRemotes = [];
          if (!c.previousRemotes.includes(c.remote)) c.previousRemotes.push(c.remote);
          delete c.remote;
          if (c.messages?.length) c.recoveryCount = c.messages.length;
        }
        opened.delete(c.id);
        save(c);
      }

      // Migrate project_meta & project_security_policy keys
      const metaMap = readProjectMetaMap();
      let metaChanged = false;
      for (const keyPath of Object.keys(metaMap)) {
        if (isSameOrSubpathOf(keyPath, srcPath)) {
          const nextKey = rewritePath(keyPath);
          metaMap[nextKey] = metaMap[keyPath];
          if (nextKey !== keyPath) delete metaMap[keyPath];
          metaChanged = true;
        }
      }
      if (metaChanged) writeProjectMetaMap(metaMap);

      const policyMap = readProjectSecurityPolicies();
      let policyChanged = false;
      for (const keyPath of Object.keys(policyMap)) {
        if (isSameOrSubpathOf(keyPath, srcPath)) {
          const nextKey = rewritePath(keyPath);
          policyMap[nextKey] = policyMap[keyPath];
          if (nextKey !== keyPath) delete policyMap[keyPath];
          policyChanged = true;
        }
      }
      if (policyChanged) writeProjectSecurityPolicies(policyMap);

      // Migrate workspaces table entries
      const wsRows = db.prepare('SELECT path, title, addedAt FROM workspaces').all();
      for (const w of wsRows) {
        if (isSameOrSubpathOf(w.path, srcPath)) {
          const nextPath = rewritePath(w.path);
          removeWorkspaceStmt.run(w.path);
          addWorkspace.run(nextPath, w.title || basename(nextPath), w.addedAt || Date.now());
        }
      }
      addWorkspace.run(realDest, basename(realDest) || realDest, Date.now());
      let memorySync = { rewrittenFiles: [], guardrailConflicts: [] };
      let scaffold = { ok: false, created: [], depth: 0, depthWarning: '' };
      try {
        const newRootProj = getRootProjectPath(realDest);
        const newChain = getFolderBreadcrumbs(realDest);
        const newAncestorPaths = newChain.slice(0, -1).map(n => n.path);
        const isNowSub = Boolean(newRootProj && realDest !== newRootProj);
        scaffold = ensureProjectScaffold(realDest, {
          isSubfolder: isNowSub,
          parentPath: isNowSub ? newAncestorPaths[newAncestorPaths.length - 1] || dirname(realDest) : null
        });
        if (isNowSub && newRootProj) {
          ensureProjectScaffold(newRootProj, { isSubfolder: false });
        }
        memorySync = recomputeMovedMemoryScopes({
          movedRootDir: realDest,
          newRootProjectPath: newRootProj || realDest,
          globalMemoryFile,
          newAncestorPaths
        });
      } catch (err) {
        diagnostics('移动项目后重算记忆卡片 scope 失败：' + (err?.message || err));
      }
      broadcast({ type: 'chats_changed' });
      return json(res, 200, {
        ok: true,
        oldPath: srcPath,
        newPath: realDest,
        movedChats: affectedIds.length,
        memorySync,
        scaffold
      });
    }

    if (path === '/api/projects' && req.method === 'POST') {
      const data = await body(req), name = String(data.name || '').trim();
      if (!name || name.startsWith('.') || /[\/\\\x00-\x1f]/.test(name) || name.length > 80) throw Error('请输入有效的项目名称。');
      if (IGNORED_SUBDIRS.has(name)) throw Error('该名称为系统保留目录名，请换一个名称。');

      let baseDir;
      let parentPath = null;
      if (data.parentPath) {
        const rawParent = String(data.parentPath).trim();
        if (!isAbsolute(rawParent) || !statSync(rawParent, { throwIfNoEntry: false })?.isDirectory()) {
          throw Error('父级项目文件夹不存在。');
        }
        baseDir = realpathSync(rawParent);
        if (baseDir === canonicalLocalWorkspace()) {
          throw Error('不能在默认工作区内创建子项目，请直接新建顶层项目。');
        }
        parentPath = baseDir;
      } else {
        baseDir = canonicalProjectRoot();
      }

      const cwd = join(baseDir, name);
      if (statSync(cwd, { throwIfNoEntry: false })) throw Error('该文件夹已经存在。');
      mkdirSync(cwd, { mode: 0o700 });
      const scaffold = ensureProjectScaffold(cwd, {
        isSubfolder: Boolean(parentPath),
        parentPath,
        customRules: data.rules || ''
      });
      if (parentPath) {
        const rootProj = getRootProjectPath(parentPath) || parentPath;
        ensureProjectScaffold(rootProj, { isSubfolder: false });
      }

      const color = PROJECT_COLORS.has(data.color)
        ? data.color
        : (parentPath ? getProjectMeta(parentPath).color : 'blue');
      setProjectMeta(cwd, { color, memoryEnabled: true });
      addWorkspace.run(cwd, name, Date.now());

      const shouldCreateChat = data.createChat !== false;
      let createdChat = null;
      if (shouldCreateChat) {
        const defaultSelection = readDefaultSelection();
        const chat = {
          id: randomUUID(),
          title: '新对话',
          cwd,
          managed: true,
          ...(defaultSelection ? { selection: defaultSelection } : {}),
          updatedAt: Date.now(),
          messages: []
        };
        archiveChat(chat);
        insertChat(chat);
        createdChat = plain(chat);
      }
      broadcast({ type: 'workspaces_changed' });
      broadcast({ type: 'chats_changed' });
      return json(res, 201, {
        ...(createdChat || {}),
        workspace: { path: cwd, title: name, parentPath, color, isProject: true, memoryEnabled: true },
        chat: createdChat,
        scaffold
      });
    }

    if (path === '/api/chats/batch-flags' && req.method === 'POST') {
      const data = await body(req);
      const ids = Array.isArray(data.chatIds) ? data.chatIds.map(x => String(x || '').trim()).filter(Boolean) : [];
      if (!ids.length) return json(res, 400, { error: '请提供要操作的会话 ID 列表。' });
      const hasArchive = typeof data.archived === 'boolean';
      const hasPin = typeof data.pinned === 'boolean';
      if (!hasArchive && !hasPin) return json(res, 400, { error: '请指定 archived 或 pinned 状态。' });
      const updated = [];
      const missing = [];
      for (const id of ids) {
        const current = readChat(get.get(id));
        if (!current) { missing.push(id); continue; }
        if (hasArchive) {
          current.archived = data.archived;
          if (data.archived === true) {
            quarantineSensitiveOnArchive(current);
            disconnectGeminiBridgeLink(current);
          }
        }
        if (hasPin) current.pinned = data.pinned;
        const activeTurn = current.remote ? active.get(current.remote) : null;
        if (activeTurn?.chat && activeTurn.chat.id === current.id) {
          if (hasArchive) {
            activeTurn.chat.archived = data.archived;
            if (data.archived === true && current.geminiDirect) {
              activeTurn.chat.geminiDirect = { ...current.geminiDirect };
            }
          }
          if (hasPin) activeTurn.chat.pinned = data.pinned;
        }
        save(current);
        const summary = plain(current, { includeMessages: false });
        broadcast({ type: 'chat_updated', chatId: current.id, chat: summary });
        updated.push(summary);
      }
      if (updated.length) broadcast({ type: 'chats_changed' });
      return json(res, 200, { updated, missing });
    }

    if (path === '/api/chats' && req.method === 'POST') {
      const data = await body(req);
      const location = String(data.cwd || '').trim() || localWorkspace;
      if (!isAbsolute(location) || !statSync(location, { throwIfNoEntry: false })?.isDirectory()) {
        return json(res, 400, { error: '请选择存在的本机文件夹。' });
      }
      const realCwd = realpathSync(location);
      const defaultSelection = readDefaultSelection();
      const customTitle = String(data.title || '').trim().slice(0, 80);
      const createdBy = data.createdBy === 'ai' ? 'ai' : undefined;
      const parentChatId = String(data.parentChatId || '').trim() || undefined;
      const parentChat = parentChatId ? readChat(get.get(parentChatId)) : null;
      const parentChatTitle = parentChatId
        ? (String(data.parentChatTitle || parentChat?.title || '').trim().slice(0, 80) || undefined)
        : undefined;
      const inheritedSelection = createdBy === 'ai'
        ? (parentChat?.selection || defaultSelection)
        : defaultSelection;
      const inheritedPermission = createdBy === 'ai' && parentChat?.permissionMode
        ? parentChat.permissionMode
        : undefined;
      const threadMode = createdBy === 'ai' ? normalizeAutonomyMode(data.threadMode) : undefined;
      const idempotencyKey = String(data.idempotencyKey || '').trim().slice(0, 160);
      const idemScope = `create:${parentChatId || 'global'}`;
      const idemFingerprint = idempotencyKey
        ? computePayloadFingerprint({
            cwd: realCwd,
            title: customTitle,
            createdBy: createdBy || '',
            parentChatId: parentChatId || '',
            threadMode: threadMode || ''
          })
        : '';
      if (idempotencyKey) {
        const existingIdem = getIdempotencyStmt.get(idemScope, idempotencyKey);
        if (existingIdem) {
          if (existingIdem.fingerprint !== idemFingerprint) {
            return json(res, 409, {
              error: '该 idempotencyKey 已绑定到不同的子对话创建参数，请检查原对话或更换新键。',
              code: 'IDEMPOTENCY_CONFLICT'
            });
          }
          try {
            const parsed = JSON.parse(existingIdem.resultJson);
            const existingChat = parsed?.chatId ? readChat(get.get(parsed.chatId)) : null;
            if (existingChat) return json(res, 200, { ...plain(existingChat), reused: true });
          } catch {}
        }
      }
      const initialThreadPlan = createdBy === 'ai'
        ? initThreadPlan({ mode: threadMode, goal: customTitle })
        : null;
      const isParkingMeta = data.parkingMeta === true || PARKING_META_TITLE_RE.test(customTitle);
      const isEphemeral = !isParkingMeta && (data.ephemeral === true || (!customTitle && !createdBy && !parentChatId && data.ephemeral !== false));
      const chat = {
        id: randomUUID(),
        title: customTitle || '新对话',
        ...(isEphemeral ? { ephemeral: true } : {}),
        ...(isParkingMeta ? { parkingMeta: true } : {}),
        ...(customTitle ? { customTitle: true } : {}),
        ...(createdBy ? { createdBy } : {}),
        ...(parentChatId ? { parentChatId } : {}),
        ...(parentChatTitle ? { parentChatTitle } : {}),
        ...(inheritedPermission ? { permissionMode: inheritedPermission } : {}),
        ...(initialThreadPlan ? { threadPlan: initialThreadPlan } : {}),
        messages: [],
        cwd: realCwd,
        ...(inheritedSelection ? { selection: inheritedSelection } : {}),
        updatedAt: Date.now()
      };
      const sibling = db.prepare("SELECT 1 FROM chat_meta WHERE cwd=? AND json_extract(summaryJson,'$.managed')=1 LIMIT 1").get(chat.cwd);
      if (sibling || isProjectManagedDir(realCwd)) {
        chat.managed = true;
        if (!isEphemeral) archiveChat(chat);
      }
      insertChat(chat);
      if (idempotencyKey) {
        try {
          putIdempotencyStmt.run(idemScope, idempotencyKey, idemFingerprint, JSON.stringify({ chatId: chat.id }), Date.now());
        } catch {}
      }
      addWorkspace.run(realCwd, realCwd === canonicalLocalWorkspace() ? '默认工作区' : (basename(realCwd) || realCwd), Date.now());
      if (!isEphemeral) broadcast({ type: 'chats_changed' });
      return json(res, 201, plain(chat));
    }

    const deleteRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)$/);
    if (deleteRoute && req.method === 'DELETE') {
      const chat = readChat(get.get(deleteRoute[1]));
      if (!chat) return json(res, 404, { error: '找不到该会话。' });
      if (live(chat) || opened.get(chat.id)?.busy || connecting.has(chat.id)) {
        return json(res, 409, { error: '请先停止当前回复再删除会话。' });
      }
      const openedEntry = opened.get(chat.id);
      opened.delete(chat.id);
      chatQueues.delete(chat.id);
      deleteChatRecord(chat.id);
      const cleanup = await purgeChatLocalFiles(chat, openedEntry?.sessionId);
      broadcast({ type: 'chats_changed' });
      return json(res, 200, { ok: true, cleanup });
    }

    const sentAttOpenRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/attachments\/([a-f0-9-]+)\/open$/i);
    if (sentAttOpenRoute && req.method === 'POST') {
      const chat = readChat(get.get(sentAttOpenRoute[1]));
      if (!chat) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      const attId = sentAttOpenRoute[2];
      const meta = findSentAttachmentMeta(chat, attId);
      if (!meta) return json(res, 404, { error: '找不到该附件记录。', code: 'AG_HTTP_404' });
      const fileInfo = await resolveSentAttachmentFilePath(chat.id, attId, meta.storedName);
      if (!fileInfo) return json(res, 404, { error: '附件文件已缺失。', code: 'AG_HTTP_404' });
      const data = await body(req).catch(() => ({}));
      const target = String(data.target || 'default');
      try {
        if (target === 'finder') {
          await runFile('/usr/bin/open', ['-R', fileInfo.path], { timeout: 8000 });
        } else {
          await runFile('/usr/bin/open', [fileInfo.path], { timeout: 8000 });
        }
        return json(res, 200, { ok: true });
      } catch {
        return json(res, 500, { error: '无法打开该附件，请检查系统默认打开方式。' });
      }
    }

    const sentAttItemRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/attachments\/([a-f0-9-]+)$/i);
    if (sentAttItemRoute && req.method === 'GET') {
      const chat = readChat(get.get(sentAttItemRoute[1]));
      if (!chat) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      const attId = sentAttItemRoute[2];
      const meta = findSentAttachmentMeta(chat, attId);
      if (!meta) return json(res, 404, { error: '找不到该附件记录。', code: 'AG_HTTP_404' });
      const fileInfo = await resolveSentAttachmentFilePath(chat.id, attId, meta.storedName);
      if (!fileInfo) return json(res, 404, { error: '附件文件已缺失。', code: 'AG_HTTP_404' });
      const headers = {
        'Content-Type': meta.mime || 'application/octet-stream',
        'Content-Length': String(fileInfo.size),
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff'
      };
      if (reqUrl.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(meta.name || 'attachment')}`;
      }
      res.writeHead(200, headers);
      createReadStream(fileInfo.path).pipe(res);
      return;
    }

    const draftAttItemRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/draft\/attachments\/([a-f0-9-]+)$/i);
    if (draftAttItemRoute) {
      const chat = readChat(get.get(draftAttItemRoute[1]));
      if (!chat) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      const attId = draftAttItemRoute[2];
      if (req.method === 'GET') {
        const draft = await readDraftRecord(chat.id);
        const meta = draft.attachments.find(item => item.id === attId);
        if (!meta) return json(res, 404, { error: '找不到该草稿附件。', code: 'AG_HTTP_404' });
        const filePath = draftAttachmentPath(chat.id, attId);
        const info = await stat(filePath).catch(() => null);
        if (!info?.isFile()) return json(res, 404, { error: '草稿附件文件已缺失。', code: 'AG_HTTP_404' });
        res.writeHead(200, {
          'Content-Type': meta.mime || 'application/octet-stream',
          'Content-Length': String(info.size),
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff'
        });
        createReadStream(filePath).pipe(res);
        return;
      }
      if (req.method === 'DELETE') {
        return json(res, 200, await removeDraftAttachment(chat.id, attId));
      }
    }

    const draftAttListRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/draft\/attachments$/i);
    if (draftAttListRoute && req.method === 'POST') {
      const chat = readChat(get.get(draftAttListRoute[1]));
      if (!chat) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      if (req.headers['content-type'] !== 'application/octet-stream') {
        return json(res, 415, { error: '草稿附件上传格式无效。' });
      }
      return json(res, 201, await addDraftAttachment(req, chat, reqUrl.searchParams));
    }

    const draftRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/draft$/i);
    if (draftRoute) {
      const chatId = draftRoute[1];
      if (!getChatRevision.get(chatId)) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      if (req.method === 'GET') {
        return json(res, 200, await readDraftRecord(chatId));
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const data = await body(req);
        return json(res, 200, await saveDraftText(chatId, data.text, { clientSentAt: Number(data.clientSentAt) || 0 }));
      }
      if (req.method === 'DELETE') {
        await clearChatDraft(chatId);
        return json(res, 200, { ok: true, hasDraft: false });
      }
    }

    const toolPayloadRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/tool-payload$/i);
    if (toolPayloadRoute && req.method === 'GET') {
      const chatId = toolPayloadRoute[1];
      if (!getChatRevision.get(chatId)) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      const toolId = String(reqUrl.searchParams.get('toolId') || '').trim();
      if (!toolId) return json(res, 400, { error: '缺少 toolId 参数。' });
      return json(res, 200, payloadStore.getToolPayload(chatId, toolId));
    }

    const fileSnapRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/file-snapshot$/i);
    if (fileSnapRoute && req.method === 'GET') {
      const chatId = fileSnapRoute[1];
      if (!getChatRevision.get(chatId)) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
      const filePath = String(reqUrl.searchParams.get('path') || '').trim();
      if (!filePath) return json(res, 200, { snapshots: payloadStore.listFileSnapshots(chatId) });
      const snap = payloadStore.getFileSnapshot(chatId, filePath);
      if (!snap) return json(res, 404, { error: '未找到该文件的会话定稿快照。' });
      return json(res, 200, snap);
    }

    const discardEmptyRoute = path.match(/^\/api\/chats\/([a-f0-9-]+)\/discard-empty$/i);
    if (discardEmptyRoute && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const result = await discardEmptyChat(discardEmptyRoute[1], {
        clearDraft: data.clearDraft === true,
        broadcastChange: true
      });
      return json(res, 200, result);
    }

    const route = path.match(/^\/api\/chats\/([a-f0-9-]+)\/(options|send|cancel|permission|question|permission-mode|gemini-direct|files|dirs|snapshot|messages|dispatch|trim|plan|brief-raw|child-events|rules|title|branch|rewind|context-breakdown|flags|move|reconnect|commands|tree|file|file-raw|changes|open-in|copy-file|exec|upload|queue|swarm|swarm-member|swarm-frame|overview|artifact|artifact-raw|subagent)$/);
    if (!route) return json(res, 404, { error: `请求的接口不存在：${path}`, code: 'AG_HTTP_404' });
    const chat = readChat(get.get(route[1]));
    if (!chat) return json(res, 404, { error: '找不到该会话。', code: 'AG_HTTP_404' });
    const [, , action] = route;

    if (action === 'upload' && req.method === 'POST') {
      if (req.headers['content-type'] !== 'application/octet-stream') {
        return json(res, 415, {error:'附件上传格式无效。'});
      }
      return json(res, 201, await stageAttachment(req, chat, reqUrl.searchParams));
    }

    if (action === 'context-breakdown' && req.method === 'GET') {
      return json(res, 200, buildContextBreakdown(chat));
    }

    if (action === 'rewind' && req.method === 'POST') {
      if (live(chat) || opened.get(chat.id)?.busy || connecting.has(chat.id)) {
        return json(res, 409, { error: '请等待当前回复结束后再编辑历史消息。' });
      }
      const data = await body(req).catch(() => ({}));
      const idx = Number(data.index);
      const msgs = Array.isArray(chat.messages) ? chat.messages : [];
      if (!Number.isInteger(idx) || idx < 0 || idx >= msgs.length) {
        return json(res, 400, { error: '无效的消息位置。' });
      }
      if (msgs[idx]?.role !== 'user') {
        return json(res, 400, { error: '只能编辑自己发送的历史消息。' });
      }
      const removedTail = msgs.slice(idx);
      if (removedTail.length) {
        if (!Array.isArray(chat.editBackups)) chat.editBackups = [];
        chat.editBackups.push({ at: Date.now(), fromIndex: idx, messages: removedTail });
        if (chat.editBackups.length > 10) chat.editBackups = chat.editBackups.slice(-10);
      }
      chat.messages = msgs.slice(0, idx);
      if (chat.remote) {
        chat.previousRemote = chat.remote;
        if (!Array.isArray(chat.previousRemotes)) chat.previousRemotes = [];
        if (!chat.previousRemotes.includes(chat.remote)) chat.previousRemotes.push(chat.remote);
      }
      delete chat.remote;
      delete chat.pending;
      delete chat.lastError;
      delete chat.usage;
      if (chat.messages.length > 0) chat.recoveryCount = chat.messages.length;
      else delete chat.recoveryCount;
      opened.delete(chat.id);
      chatQueues.delete(chat.id);
      cachedUsageAnalyticsAt = 0;
      save(chat, { touchUpdatedAt: false });
      archiveChat(chat);
      broadcast({ type: 'chat_updated', chatId: chat.id, chat: plain(chat, { includeMessages: false }) });
      return json(res, 200, { ok: true, chat: plain(chat) });
    }

    if (action === 'branch' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const msgs = Array.isArray(chat.messages) ? chat.messages : [];
      const slice = Number.isInteger(data.upToIndex) && data.upToIndex >= 0 && data.upToIndex < msgs.length
        ? msgs.slice(0, data.upToIndex + 1)
        : msgs;
      const branch = {
        id: randomUUID(),
        title: chat.title + ' · 分支',
        customTitle: true,
        cwd: chat.cwd,
        managed: chat.managed,
        selection: chat.selection,
        permissionMode: permissionMode(chat),
        messages: slice,
        notes: chat.notes,
        parent: chat.id,
        branchLength: slice.length,
        updatedAt: Date.now()
      };
      await copySentAttachmentsForBranch(chat.id, branch.id, slice);
      try { payloadStore.cloneChatPayloads(chat.id, branch.id, slice); } catch {}
      archiveChat(branch);
      insertChat(branch);
      broadcast({ type: 'chats_changed' });
      return json(res, 201, plain(branch));
    }

    if (action === 'snapshot' && req.method === 'GET') {
      const beforeParam = reqUrl.searchParams.get('before');
      if (beforeParam !== null && beforeParam !== '') {
        const allMsgs = Array.isArray(chat.messages) ? chat.messages : [];
        const sliceEnd = Math.max(0, Math.min(allMsgs.length, Number(beforeParam) || 0));
        const fromParam = reqUrl.searchParams.get('from');
        const limit = Math.max(4, Math.min(120, Number(reqUrl.searchParams.get('limit')) || 40));
        let sliceStart = fromParam !== null && fromParam !== ''
          ? Math.max(0, Math.min(sliceEnd, Number(fromParam) || 0))
          : Math.max(0, sliceEnd - limit);
        if (sliceStart > 0 && allMsgs[sliceStart]?.role === 'assistant' && allMsgs[sliceStart - 1]?.role === 'user') {
          sliceStart--;
        }
        return json(res, 200, {
          chatId: chat.id,
          sliceStart,
          sliceEnd,
          totalMessages: allMsgs.length,
          messagesSlice: allMsgs.slice(sliceStart, sliceEnd)
        });
      }
      const tailLimit = Math.max(0, Number(reqUrl.searchParams.get('tail')) || 0);
      const activeTurn = active.get(chat.remote);
      return json(res, 200, {
        chat: plain(chat, { includeMessages: true, tailLimit }),
        working: live(chat),
        approval: activeTurn?.approval,
        question: activeTurn?.question,
        activity: activeTurn?.activity
      });
    }

    if (action === 'messages' && req.method === 'GET') {
      const allMsgs = Array.isArray(chat.messages) ? chat.messages : [];
      const total = allMsgs.length;
      const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit')) || 20));
      const tail = reqUrl.searchParams.get('tail') !== '0';
      const offsetParam = reqUrl.searchParams.get('offset');
      const includeToolCalls = reqUrl.searchParams.get('includeToolCalls') === '1';
      const cleanReplies = reqUrl.searchParams.get('cleanReplies') === '1';
      let startIdx;
      if (offsetParam !== null && offsetParam !== '') {
        startIdx = Math.max(0, Math.min(total, Number(offsetParam) || 0));
      } else if (tail) {
        startIdx = Math.max(0, total - limit);
      } else {
        startIdx = 0;
      }
      const slice = allMsgs.slice(startIdx, startIdx + limit).map((m, i) => {
        const rawMsgText = String(m.text || '');
        const entry = {
          index: startIdx + i,
          role: m.role || 'unknown',
          text: (cleanReplies && m.role === 'assistant') ? cleanAssistantReply(rawMsgText) : rawMsgText,
          time: m.time || null
        };
        if (m.meta?.fromChatId) {
          entry.fromChatId = m.meta.fromChatId;
          entry.fromChatTitle = m.meta.fromChatTitle || '';
        }
        if (includeToolCalls && Array.isArray(m.blocks)) {
          entry.toolCalls = m.blocks
            .filter(b => b && b.type === 'tool')
            .map(b => ({ title: b.title || '', status: b.status || '' }));
        }
        return entry;
      });
      return json(res, 200, {
        chat: {
          ...plain(chat, { includeMessages: false }),
          working: live(chat),
          queueCount: (chatQueues.get(chat.id) || []).length
        },
        threadPlan: stripInternalPlanFields(chat.threadPlan) || null,
        totalMessages: total,
        offset: startIdx,
        limit,
        hasMoreBefore: startIdx > 0,
        hasMoreAfter: startIdx + slice.length < total,
        messages: slice
      });
    }

    if (action === 'trim' && req.method === 'POST') {
      const data = await body(req).catch(() => ({}));
      const dropTurns = Math.max(1, Math.min(10, Number(data.dropTurns) || 2));
      const current = readChat(get.get(chat.id));
      if (!current) return json(res, 404, { error: '找不到该会话。' });
      const isBusy = live(current) || !!opened.get(current.id)?.busy || connecting.has(current.id);
      if (isBusy) {
        pendingChatTrims.set(current.id, { dropTurns });
        return json(res, 202, {
          ok: true,
          scheduled: true,
          chatId: current.id,
          dropTurns
        });
      }
      const result = trimChatTailTurns(current, dropTurns);
      save(current);
      try { archiveChat(current); } catch {}
      const summary = plain(current, { includeMessages: false });
      broadcast({ type: 'chat_updated', chatId: current.id, chat: summary, syncSnapshot: true });
      broadcast({ type: 'chats_changed' });
      return json(res, 200, {
        ok: true,
        scheduled: false,
        chatId: current.id,
        dropTurns,
        ...result
      });
    }

    if (action === 'dispatch' && req.method === 'POST') {
      const data = await body(req);
      const rawText = String(data.text || '').trim();
      if (!rawText) return json(res, 400, { error: '请提供要发送的消息内容。' });
      const fromChatId = String(data.fromChatId || '').trim();
      if (fromChatId && fromChatId === chat.id) {
        return json(res, 400, { error: '不能给当前对话自己发送跨对话消息。' });
      }
      const current = readChat(get.get(chat.id));
      let followupKind = 'context';
      try {
        followupKind = validateFollowupKind(data.reroute === true ? undefined : data.followupKind);
      } catch (err) {
        if (err instanceof ChildThreadValidationError) {
          return json(res, err.status || 400, { error: err.message, code: err.code });
        }
        throw err;
      }
      if (
        fromChatId &&
        data.reroute !== true &&
        !String(data.brief || '').trim() &&
        !(Array.isArray(data.references) && data.references.length) &&
        isNoOpAckMessage(rawText)
      ) {
        return json(res, 400, {
          error: '禁止向其他对话发送“收到/正在处理”等纯确认回执，以免引发无意义循环；仅在需要对方继续行动或交付成果时发送具体内容。',
          code: 'NOOP_ACK_BLOCKED'
        });
      }
      const idempotencyKey = String(data.idempotencyKey || '').trim().slice(0, 160);
      const idemScope = `dispatch:${current.id}`;
      const idemFingerprint = idempotencyKey
        ? computePayloadFingerprint({
            text: rawText,
            brief: String(data.brief || ''),
            constraints: Array.isArray(data.constraints) ? data.constraints : [],
            references: Array.isArray(data.references) ? data.references : [],
            fromChatId,
            followupKind
          })
        : '';
      if (idempotencyKey) {
        const existingIdem = getIdempotencyStmt.get(idemScope, idempotencyKey);
        if (existingIdem) {
          if (existingIdem.fingerprint !== idemFingerprint) {
            return json(res, 409, {
              error: '该 idempotencyKey 已绑定到不同的跨对话消息内容，请核对原投递状态或更换新键。',
              code: 'IDEMPOTENCY_CONFLICT'
            });
          }
          try {
            const cachedResp = JSON.parse(existingIdem.resultJson);
            return json(res, 200, { ...cachedResp, reused: true });
          } catch {}
        }
      }
      let prepared;
      try {
        prepared = prepareDelegatedMessage({
          text: rawText,
          brief: data.brief,
          constraints: data.constraints,
          references: data.references,
          chatId: current.id,
          briefsDir,
          isFirstTurn: !(current.messages?.length),
          bypassLengthGuard: data.reroute === true
        });
      } catch (err) {
        if (err instanceof ChildThreadValidationError) {
          return json(res, err.status || 400, { error: err.message, code: err.code });
        }
        throw err;
      }
      const fromChat = fromChatId ? readChat(get.get(fromChatId)) : null;
      const baseMeta = fromChatId
        ? { fromChatId, fromChatTitle: String(data.fromChatTitle || fromChat?.title || '其他对话') }
        : {};
      const meta = {
        ...baseMeta,
        delegatedTurn: true,
        ...(prepared.briefFile ? { briefFile: prepared.briefFile } : {}),
        ...(prepared.constraints?.length ? { constraints: prepared.constraints } : {}),
        ...(prepared.references?.length ? { references: prepared.references } : {})
      };
      const unarchiveIfNeeded = data.unarchiveIfNeeded !== false;
      let unarchived = false;
      if (current.archived && unarchiveIfNeeded) {
        current.archived = false;
        const activeTurn = current.remote ? active.get(current.remote) : null;
        if (activeTurn?.chat && activeTurn.chat.id === current.id) activeTurn.chat.archived = false;
        save(current);
        broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
        unarchived = true;
      }
      if (current.createdBy === 'ai') {
        const hadMessages = Boolean(current.messages?.length);
        if (!current.threadPlan && !hadMessages && normalizeAutonomyMode(data.threadMode) !== 'quick') {
          current.threadPlan = initThreadPlan({
            mode: data.threadMode,
            goal: current.title !== '新对话' ? current.title : ''
          });
        }
        if (current.threadPlan) {
          if (prepared.briefFile) {
            current.threadPlan.briefFile = prepared.briefFile;
            const prevFiles = Array.isArray(current.threadPlan.briefFiles) ? current.threadPlan.briefFiles : [];
            current.threadPlan.briefFiles = [...new Set([...prevFiles, prepared.briefFile])];
          }
          if (!current.threadPlan.goal) {
            current.threadPlan.goal = String(
              current.title && current.title !== '新对话' ? current.title : prepared.text
            ).trim().slice(0, 200);
          }
          if (hadMessages || current.threadPlan.status !== 'needs_plan') {
            current.threadPlan.autoStreak = 0;
            if (['awaiting_review', 'paused'].includes(current.threadPlan.status)) {
              current.threadPlan.status = 'running';
              delete current.threadPlan.awaitingPhaseId;
              delete current.threadPlan.awaitingReason;
            }
          }
          current.threadPlan.updatedAt = Date.now();
          syncActiveTurnThreadPlan(current.id, current.threadPlan);
          save(current);
          broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
        }
      }
      const item = {
        id: randomUUID(),
        text: prepared.text,
        attachments: [],
        attachmentsMeta: [],
        meta,
        createdAt: Date.now()
      };
      const isBusy = live(current) || !!opened.get(current.id)?.busy || connecting.has(current.id);
      const forceQueue = data.mode === 'queue';
      if (isBusy || forceQueue) {
        const q = chatQueues.get(current.id) || [];
        q.push(item);
        chatQueues.set(current.id, q);
        broadcastQueue(current.id);
        const queuedResp = {
          ok: true,
          status: 'queued',
          chatId: current.id,
          title: current.title,
          unarchived,
          redactedSecrets: prepared.redactedCount || 0,
          queueLength: q.length
        };
        if (idempotencyKey) {
          try { putIdempotencyStmt.run(idemScope, idempotencyKey, idemFingerprint, JSON.stringify(queuedResp), Date.now()); } catch {}
        }
        return json(res, 202, queuedResp);
      }
      const waitForReply = data.waitForReply === true;
      const timeoutMs = Number(data.timeoutMs) || 120000;
      const waitPromise = waitForReply ? waitForChatTurnDone(current.id, timeoutMs) : null;
      const startedResp = {
        ok: true,
        status: 'started',
        chatId: current.id,
        title: current.title,
        unarchived,
        redactedSecrets: prepared.redactedCount || 0
      };
      if (idempotencyKey) {
        try { putIdempotencyStmt.run(idemScope, idempotencyKey, idemFingerprint, JSON.stringify(startedResp), Date.now()); } catch {}
      }
      setImmediate(() => void runQueuedItem(current.id, item));
      if (!waitPromise) {
        return json(res, 202, startedResp);
      }
      const done = await waitPromise;
      const finalChat = done.chat || readChat(get.get(current.id));
      const lastAssistant = [...(finalChat?.messages || [])].reverse().find(m => m.role === 'assistant');
      const rawReply = lastAssistant?.text || '';
      const completedResp = {
        ok: true,
        status: done.timedOut ? 'running' : 'completed',
        timedOut: done.timedOut,
        chatId: current.id,
        title: finalChat?.title || current.title,
        unarchived,
        redactedSecrets: prepared.redactedCount || 0,
        lastError: finalChat?.lastError || null,
        replyText: rawReply,
        cleanedReplyText: cleanAssistantReply(rawReply)
      };
      if (idempotencyKey) {
        try { putIdempotencyStmt.run(idemScope, idempotencyKey, idemFingerprint, JSON.stringify(completedResp), Date.now()); } catch {}
      }
      return json(res, 200, completedResp);
    }

    if (action === 'plan') {
      if (req.method === 'GET') {
        return json(res, 200, { threadPlan: stripInternalPlanFields(chat.threadPlan) || null });
      }
      if (req.method === 'POST') {
        const data = await body(req).catch(() => ({}));
        const planAction = String(data.action || '').trim();
        const current = readChat(get.get(chat.id));
        if (!current) return json(res, 404, { error: '找不到该会话。' });
        try {
          if (planAction === 'set') {
            current.threadPlan = applySetThreadPlan(current.threadPlan, {
              goal: data.goal,
              phases: data.phases,
              replaceAll: data.replaceAll === true,
              mode: data.mode
            });
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            recordChildLifecycleEvent(
              current,
              current.threadPlan.status === 'awaiting_review' ? 'awaiting_review' : 'plan_ready',
              { summary: current.threadPlan.awaitingReason || `已规划 ${current.threadPlan.phases?.length || 0} 个阶段` }
            );
            return json(res, 200, { ok: true, threadPlan: cleanPlan });
          }
          if (planAction === 'complete_phase') {
            if (!current.threadPlan) {
              throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未设置阶段计划（请先调用 set_thread_plan）。');
            }
            current.threadPlan = applyCompleteThreadPhase(current.threadPlan, {
              phaseId: data.phaseId,
              summary: data.summary,
              artifacts: data.artifacts,
              needsReview: data.needsReview === true,
              reviewNote: data.reviewNote,
              cwd: current.cwd || '',
              verifyArtifacts: data.verifyArtifacts !== false
            });
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            if (['awaiting_review', 'completed'].includes(current.threadPlan.status)) {
              recordChildLifecycleEvent(current, current.threadPlan.status, {
                phaseId: data.phaseId,
                summary: current.threadPlan.awaitingReason || data.summary
              });
            }
            return json(res, 200, { ok: true, threadPlan: cleanPlan });
          }
          if (planAction === 'queue_feedback') {
            if (!current.threadPlan) {
              throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未创建阶段计划。');
            }
            const feedback = queueThreadFeedback(current.threadPlan, {
              text: data.text,
              source: data.source === 'parent' ? 'parent' : 'human',
              id: data.feedbackId
            });
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            return json(res, 200, { ok: true, feedback, threadPlan: cleanPlan });
          }
          if (planAction === 'accept_phase') {
            if (!current.threadPlan?.phases?.length) {
              throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未创建阶段计划。');
            }
            const pid = String(data.phaseId || current.threadPlan.awaitingPhaseId || '').trim();
            const targetPhase = pid
              ? current.threadPlan.phases.find(p => p.id === pid)
              : [...current.threadPlan.phases].reverse().find(p => p.status === 'done');
            if (!targetPhase) {
              throw new ChildThreadValidationError('PHASE_NOT_FOUND', '找不到可标记已验收的阶段。');
            }
            targetPhase.acceptanceStatus = 'accepted';
            targetPhase.acceptedAt = Date.now();
            current.threadPlan.updatedAt = Date.now();
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            return json(res, 200, { ok: true, phase: targetPhase, threadPlan: cleanPlan });
          }
          if (planAction === 'continue') {
            const isBusy = live(current) || !!opened.get(current.id)?.busy || connecting.has(current.id);
            if (isBusy) return json(res, 409, { error: '当前回合仍在运行，请等待完成后再继续下一阶段。' });
            const resumed = resumeThreadPlan(current.threadPlan, { note: data.note });
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            setImmediate(() => void runQueuedItem(current.id, resumed.queueItem));
            return json(res, 202, { ok: true, status: 'started', phase: resumed.phase, threadPlan: cleanPlan });
          }
          if (planAction === 'pause') {
            current.threadPlan = pauseThreadPlan(current.threadPlan);
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            return json(res, 200, { ok: true, threadPlan: cleanPlan });
          }
          if (planAction === 'toggle_auto') {
            if (!current.threadPlan) {
              throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未创建阶段计划。');
            }
            const nextAuto = typeof data.autoAdvance === 'boolean'
              ? data.autoAdvance
              : !current.threadPlan.autoAdvance;
            if (!nextAuto) {
              current.threadPlan = pauseThreadPlan(current.threadPlan);
            } else {
              current.threadPlan.autoAdvance = true;
              current.threadPlan.updatedAt = Date.now();
            }
            syncActiveTurnThreadPlan(current.id, current.threadPlan);
            save(current);
            const cleanPlan = stripInternalPlanFields(current.threadPlan);
            broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
            return json(res, 200, { ok: true, threadPlan: cleanPlan });
          }
          return json(res, 400, { error: `不支持的计划操作：${planAction}` });
        } catch (err) {
          if (err instanceof ChildThreadValidationError) {
            return json(res, err.status || 400, { error: err.message, code: err.code });
          }
          throw err;
        }
      }
    }

    if (action === 'brief-raw' && req.method === 'GET') {
      const requested = String(reqUrl.searchParams.get('file') || '').trim();
      const rawName = requested ? basename(requested) : basename(String(chat.threadPlan?.briefFile || ''));
      const validBriefRe = new RegExp(`^${chat.id.replace(/[-]/g, '\\-')}-[a-f0-9]{12}\\.md$`, 'i');
      if (!rawName || requested.includes('..') || !validBriefRe.test(rawName)) {
        return json(res, 404, { error: '找不到匹配的背景资料文件。' });
      }
      const fullPath = join(briefsDir, rawName);
      if (!statSync(fullPath, { throwIfNoEntry: false })?.isFile()) {
        return json(res, 404, { error: '背景资料文件不存在。' });
      }
      const content = readFileSync(fullPath, 'utf8');
      return json(res, 200, { filename: rawName, path: fullPath, content });
    }

    if (action === 'child-events') {
      if (req.method === 'GET') {
        const includeAcked = reqUrl.searchParams.get('includeAcked') === '1';
        const limit = Math.max(1, Math.min(100, Number(reqUrl.searchParams.get('limit')) || 20));
        const rows = (includeAcked ? listAllChildEventsStmt : listUnackedChildEventsStmt).all(chat.id, limit);
        const events = rows.map((row) => {
          const child = readChat(get.get(row.childChatId));
          return {
            id: row.id,
            parentChatId: row.parentChatId,
            childChatId: row.childChatId,
            childTitle: child?.title || row.childTitle || '新对话',
            kind: row.kind,
            phaseId: row.phaseId || '',
            summary: row.summary || '',
            acked: Number(row.ackedAt) > 0,
            ackedAt: Number(row.ackedAt) || 0,
            createdAt: Number(row.createdAt) || 0,
            childWorking: child ? live(child) : false,
            childPlanStatus: child?.threadPlan?.status || null
          };
        });
        return json(res, 200, {
          parentChatId: chat.id,
          unackedCount: unackedChildEventCounts.get(chat.id) || 0,
          events
        });
      }
      if (req.method === 'POST') {
        const data = await body(req).catch(() => ({}));
        const evAction = String(data.action || 'ack').trim();
        if (evAction !== 'ack') {
          return json(res, 400, { error: `不支持的子事件操作：${evAction}` });
        }
        const now = Date.now();
        let ackedCount = 0;
        if (data.all === true) {
          ackedCount = Number(ackAllChildEventsStmt.run(now, chat.id)?.changes || 0);
        } else if (Array.isArray(data.eventIds) && data.eventIds.length) {
          for (const rawId of data.eventIds) {
            const eid = String(rawId || '').trim();
            if (!eid) continue;
            ackedCount += Number(ackChildEventByIdStmt.run(now, eid, chat.id)?.changes || 0);
          }
        }
        refreshUnackedChildCountsFromDb();
        const unackedCount = unackedChildEventCounts.get(chat.id) || 0;
        broadcast({
          type: 'child_events_changed',
          parentChatId: chat.id,
          unackedCount
        });
        return json(res, 200, { ok: true, ackedCount, unackedCount });
      }
    }

    if (action === 'commands' && req.method === 'GET') {
      const entry = opened.get(chat.id);
      const cached = chat.remote ? sessionCache.get(chat.remote) : null;
      const builtin = mergeBuiltinCommands(entry?.commands?.length ? entry.commands : cached?.commands);
      const catalog = (await skillCatalog()).map(s => ({
        name: s.name,
        description: s.description || '',
        group: 'skill'
      }));
      return json(res, 200, { commands: [...builtin, ...catalog] });
    }

    if (action === 'swarm' && req.method === 'GET') {
      const etag = reqUrl.searchParams.get('etag') || '';
      const includeRaw = reqUrl.searchParams.get('includeRaw') || '';
      const snap = swarmRuntime.getSnapshotForChat(chat, { etag, includeRaw });
      if (snap?.etag) lastSwarmEtagByChat.set(chat.id, snap.etag);
      return json(res, 200, snap);
    }

    if (action === 'swarm-member' && req.method === 'GET') {
      const memberName = String(reqUrl.searchParams.get('name') || '').trim();
      if (!memberName) return json(res, 400, { error: '请指定蜂群成员名称。' });
      const limit = Number(reqUrl.searchParams.get('limit')) || 80;
      const detail = swarmRuntime.getMemberTranscriptForChat(chat, memberName, { limit });
      if (!detail) return json(res, 404, { error: '未找到该蜂群成员或会话记录。' });
      return json(res, 200, detail);
    }

    if (action === 'swarm-frame' && req.method === 'GET') {
      const targetPath = reqUrl.searchParams.get('path') || '';
      const resolved = swarmRuntime.resolveFrameFile(chat, targetPath);
      if (!resolved) return json(res, 404, { error: '找不到该截图或路径未授权。' });
      res.writeHead(200, {
        'Content-Type': resolved.mime,
        'Content-Length': String(resolved.size),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      createReadStream(resolved.path).pipe(res);
      return;
    }

    if (action === 'dirs' && req.method === 'GET') {
      return json(res, 200, { dirs: await directories(chat.cwd) });
    }

    if (action === 'overview' && req.method === 'GET') {
      return json(res, 200, artifactsRuntime.getOverviewForChat(chat));
    }

    if (action === 'artifact' && req.method === 'GET') {
      const targetPath = reqUrl.searchParams.get('path') || '';
      const data = artifactsRuntime.readArtifactForChat(chat, targetPath);
      if (!data) return json(res, 404, { error: '找不到该产物文件或路径未授权。' });
      return json(res, 200, data);
    }

    if (action === 'artifact-raw' && req.method === 'GET') {
      const targetPath = reqUrl.searchParams.get('path') || '';
      const resolved = artifactsRuntime.resolveArtifactTarget(chat, targetPath);
      if (!resolved) return json(res, 404, { error: '找不到该产物文件或路径未授权。' });
      const st = statSync(resolved.absPath, { throwIfNoEntry: false });
      if (!st?.isFile()) return json(res, 404, { error: '产物文件不存在。' });
      const lower = resolved.absPath.toLowerCase();
      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const theme = reqUrl.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const isDark = theme === 'dark';
        const themeShim = `<style data-ag-theme="${theme}">:root{color-scheme:${theme};--background:${isDark ? '#151517' : '#ffffff'};--foreground:${isDark ? '#ececef' : '#18181b'};--card:${isDark ? '#1c1c20' : '#f8f9fb'};--card-border:${isDark ? '#2c2c33' : '#e4e4e7'};--border:${isDark ? '#2c2c33' : '#e4e4e7'};--muted:${isDark ? '#232329' : '#f4f4f5'};--muted-foreground:${isDark ? '#9898a6' : '#71717a'};--primary:#5b8cff;--primary-foreground:#ffffff;--accent:${isDark ? '#262938' : '#eef2ff'};--link:#6da2ff;--success:#22c55e;--warning:#f59e0b;--error:#ef4444;--chart-1:#5b8cff;--chart-2:#22c55e;--chart-3:#f59e0b;--chart-4:#ec4899;--chart-5:#a855f7;--chart-6:#06b6d4;}html,body{background:var(--background);color:var(--foreground);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC",sans-serif;margin:0;padding:12px;box-sizing:border-box;}</style>`;
        let html = readFileSync(resolved.absPath, 'utf8');
        if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + themeShim);
        else html = themeShim + html;
        const buf = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(buf.length),
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https://www.gstatic.com https://cdn.jsdelivr.net; connect-src 'none'; form-action 'none'; base-uri 'none'; img-src 'self' data: blob: https:; frame-ancestors 'self'",
          'X-Content-Type-Options': 'nosniff'
        });
        return res.end(buf);
      }
      const extMatch = lower.match(/(\.[a-z0-9]+)$/);
      const ext = extMatch ? extMatch[1] : '';
      const mimeMap = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml; charset=utf-8',
        '.pdf': 'application/pdf', '.md': 'text/markdown; charset=utf-8',
        '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8'
      };
      const headers = {
        'Content-Type': mimeMap[ext] || 'application/octet-stream',
        'Content-Length': String(st.size),
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      };
      if (ext === '.svg') {
        headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox; frame-ancestors 'self'";
      }
      if (reqUrl.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(basename(resolved.absPath) || 'artifact')}`;
      }
      res.writeHead(200, headers);
      createReadStream(resolved.absPath).pipe(res);
      return;
    }

    if (action === 'subagent' && req.method === 'GET') {
      const childId = String(reqUrl.searchParams.get('id') || '').trim();
      if (!childId) return json(res, 400, { error: '请指定子代理 ID。' });
      const limit = Number(reqUrl.searchParams.get('limit')) || 80;
      const detail = artifactsRuntime.readSubagentTranscript(chat, childId, { limit });
      if (!detail) return json(res, 404, { error: '找不到该子代理记录。' });
      return json(res, 200, detail);
    }

    if (action === 'tree' && req.method === 'GET') {
      const dir = reqUrl.searchParams.get('dir') || '';
      const hidden = reqUrl.searchParams.get('hidden') === '1';
      return json(res, 200, await listTree(chat.cwd, dir, hidden));
    }

    if (action === 'file' && req.method === 'GET') {
      const relPath = reqUrl.searchParams.get('path') || '';
      try {
        return json(res, 200, await readWorkspaceFile(chat.cwd, relPath));
      } catch (err) {
        const snap = payloadStore.getFileSnapshot(chat.id, relPath) ||
          (isAbsolute(relPath) ? null : payloadStore.getFileSnapshot(chat.id, join(chat.cwd, relPath)));
        if (snap) {
          const ext = extname(snap.filePath).toLowerCase().slice(1);
          const lineCount = snap.content ? snap.content.split(/\r?\n/).length : 0;
          return json(res, 200, {
            kind: 'text',
            content: snap.content,
            ext,
            size: snap.byteSize,
            lineCount,
            path: relPath,
            absPath: snap.filePath,
            outsideWorkspace: false,
            restoredFromSnapshot: true
          });
        }
        throw err;
      }
    }

    if (action === 'file-raw' && req.method === 'GET') {
      const rawPath = String(reqUrl.searchParams.get('path') || '').trim();
      const baseParam = String(reqUrl.searchParams.get('base') || '').trim();
      if (!rawPath) return json(res, 400, { error: '请指定要预览的文件路径。' });
      let resolved = null;
      if (baseParam && !isAbsolute(rawPath) && !rawPath.startsWith('~/')) {
        try {
          const baseRes = await resolvePreviewOrOpenPath(chat.cwd, baseParam, false);
          const baseDir = statSync(baseRes.target, { throwIfNoEntry: false })?.isDirectory()
            ? baseRes.target
            : dirname(baseRes.target);
          resolved = await resolvePreviewOrOpenPath(baseDir, rawPath, false);
        } catch {}
      }
      if (!resolved) {
        try {
          resolved = await resolvePreviewOrOpenPath(chat.cwd, rawPath, false);
        } catch (err) {
          return json(res, err?.code === 'ENOENT' ? 404 : 400, { error: err?.code === 'ENOENT' ? '找不到该文件。' : (err?.message || '无法预览该文件。') });
        }
      }
      const st = statSync(resolved.target, { throwIfNoEntry: false });
      if (!st?.isFile()) return json(res, 404, { error: '文件不存在。' });
      const lower = resolved.target.toLowerCase();
      const extMatch = lower.match(/(\.[a-z0-9]+)$/);
      const ext = extMatch ? extMatch[1] : '';
      const allowedMimes = {
        '.html': 'text/html; charset=utf-8',
        '.htm': 'text/html; charset=utf-8',
        '.svg': 'image/svg+xml; charset=utf-8',
        '.pdf': 'application/pdf',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.bmp': 'image/bmp',
        '.ico': 'image/x-icon',
        '.avif': 'image/avif'
      };
      const mime = allowedMimes[ext];
      if (!mime) return json(res, 415, { error: '不支持以此方式预览该文件类型。' });
      const maxSize = ext === '.pdf' ? 50 * 1024 * 1024 : (ext === '.html' || ext === '.htm' || ext === '.svg' ? 4 * 1024 * 1024 : 15 * 1024 * 1024);
      if (st.size > maxSize) return json(res, 413, { error: '文件过大，无法在工作台内直接预览。' });

      if (ext === '.html' || ext === '.htm') {
        const theme = reqUrl.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const isDark = theme === 'dark';
        const themeShim = `<style data-ag-theme="${theme}">:root{color-scheme:${theme};--background:${isDark ? '#151517' : '#ffffff'};--foreground:${isDark ? '#ececef' : '#18181b'};--card:${isDark ? '#1c1c20' : '#f8f9fb'};--card-border:${isDark ? '#2c2c33' : '#e4e4e7'};--border:${isDark ? '#2c2c33' : '#e4e4e7'};--muted:${isDark ? '#232329' : '#f4f4f5'};--muted-foreground:${isDark ? '#9898a6' : '#71717a'};--primary:#5b8cff;--primary-foreground:#ffffff;--accent:${isDark ? '#262938' : '#eef2ff'};--link:#6da2ff;--success:#22c55e;--warning:#f59e0b;--error:#ef4444;}html,body{background:var(--background);color:var(--foreground);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC",sans-serif;margin:0;padding:12px;box-sizing:border-box;}</style>`;
        let html = readFileSync(resolved.target, 'utf8');
        if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + themeShim);
        else html = themeShim + html;
        const buf = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': String(buf.length),
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; img-src 'self' data: blob: https:; frame-ancestors 'self'",
          'X-Content-Type-Options': 'nosniff'
        });
        return res.end(buf);
      }

      const headers = {
        'Content-Type': mime,
        'Content-Length': String(st.size),
        'Cache-Control': ext === '.pdf' ? 'private, max-age=120' : 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      };
      if (ext === '.svg') {
        headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox; frame-ancestors 'self'";
      } else if (ext === '.pdf') {
        headers['Content-Disposition'] = 'inline';
      }
      if (reqUrl.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(basename(resolved.target) || 'file')}`;
      }
      res.writeHead(200, headers);
      createReadStream(resolved.target).pipe(res);
      return;
    }

    if (action === 'changes' && req.method === 'GET') {
      return json(res, 200, await workspaceChanges(chat.cwd, chat.touchedPaths || []));
    }

    if (action === 'open-in' && req.method === 'POST') {
      const data = await body(req);
      const relPath = String(data.path || '').trim();
      const { target: full } = await resolvePreviewOrOpenPath(chat.cwd, relPath, true);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) return json(res, 404, { error: '文件或目录不存在。' });
      const appTarget = String(data.target || 'finder');
      try {
        if (appTarget === 'finder') {
          const isMacBundle = st.isDirectory() && /\.(app|appex|bundle|framework|xcodeproj|xcworkspace|pkg|mpkg|rtfd|pages|numbers|key|playground|photoslibrary|fcpbundle|logicx|band|sketch|graffle|plugin|kext|prefpane|saver|wdgt|xpc)$/i.test(full);
          const args = (st.isDirectory() && !isMacBundle) ? ['-a', 'Finder', full] : ['-R', full];
          await runFile('/usr/bin/open', args, { timeout: 8000 });
        } else if (appTarget === 'terminal') {
          const dir = st.isDirectory() ? full : dirname(full);
          await runFile('/usr/bin/open', ['-a', 'Terminal', dir], { timeout: 8000 });
        } else if (appTarget === 'vscode') {
          await runFile('/usr/bin/open', ['-a', 'Visual Studio Code', full], { timeout: 8000 });
        } else if (appTarget === 'cursor') {
          await runFile('/usr/bin/open', ['-a', 'Cursor', full], { timeout: 8000 });
        } else if (appTarget === 'antigravity') {
          await runFile('/usr/bin/open', ['-a', 'Antigravity', full], { timeout: 8000 });
        } else if (appTarget === 'default') {
          await runFile('/usr/bin/open', [full], { timeout: 8000 });
        } else {
          return json(res, 400, { error: '不支持的打开方式。' });
        }
        return json(res, 200, { ok: true });
      } catch {
        return json(res, 500, { error: '无法打开目标应用，请确认本机已安装该程序。' });
      }
    }

    if (action === 'copy-file' && req.method === 'POST') {
      const data = await body(req);
      const relPath = String(data.path || '').trim();
      let full;
      try {
        ({ target: full } = await resolvePreviewOrOpenPath(chat.cwd, relPath, true));
      } catch (err) {
        if (err?.code === 'ENOENT') return json(res, 404, { error: '文件或目录不存在。' });
        throw err;
      }
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) return json(res, 404, { error: '文件或目录不存在。' });
      try {
        await runFile('/usr/bin/osascript', [
          '-l', 'JavaScript',
          '-e',
          'function run(argv) { ObjC.import("AppKit"); var pb = $.NSPasteboard.generalPasteboard; pb.clearContents; var url = $.NSURL.fileURLWithPath(argv[0]); if (!pb.writeObjects($.NSArray.arrayWithObject(url))) throw new Error("writeObjects failed"); return "ok"; }',
          full
        ], { timeout: 8000 });
        return json(res, 200, { ok: true, path: full, isDir: st.isDirectory() });
      } catch {
        return json(res, 500, { error: '无法复制文件到系统剪贴板。' });
      }
    }

    if (action === 'exec' && req.method === 'POST') {
      const data = await body(req);
      const command = String(data.command || '').trim();
      if (!command || command.length > 8000) return json(res, 400, { error: '请输入有效命令（不超过 8000 字符）。' });
      const startedAt = Date.now();
      const result = await new Promise((resolve) => {
        const proc = spawn('/bin/zsh', ['-lc', command], {
          cwd: chat.cwd,
          env: { ...process.env, PATH: USER_PATH }
        });
        let stdout = '', stderr = '', truncated = false;
        const limit = 200 * 1024;
        const append = (chunk, isErr) => {
          const str = chunk.toString('utf8');
          if (stdout.length + stderr.length + str.length > limit) {
            truncated = true;
            const room = Math.max(0, limit - stdout.length - stderr.length);
            if (room > 0) {
              if (isErr) stderr += str.slice(0, room);
              else stdout += str.slice(0, room);
            }
            return;
          }
          if (isErr) stderr += str;
          else stdout += str;
        };
        proc.stdout.on('data', d => append(d, false));
        proc.stderr.on('data', d => append(d, true));
        const timer = setTimeout(() => {
          proc.kill('SIGTERM');
          setTimeout(() => proc.kill('SIGKILL'), 1500).unref();
        }, 30000);
        proc.once('error', err => {
          clearTimeout(timer);
          resolve({ code: 1, signal: null, stdout, stderr: stderr + err.message, truncated, durationMs: Date.now() - startedAt });
        });
        proc.once('close', (code, signal) => {
          clearTimeout(timer);
          resolve({ code: code ?? (signal ? 130 : 0), signal, stdout, stderr, truncated, durationMs: Date.now() - startedAt });
        });
      });
      return json(res, 200, result);
    }

    if (live(chat) && !active.has(chat.remote) && !['files', 'dirs', 'tree', 'file', 'file-raw', 'changes', 'commands', 'open-in', 'swarm', 'swarm-member', 'swarm-frame', 'overview', 'artifact', 'artifact-raw', 'subagent', 'context-breakdown', 'messages', 'flags', 'title', 'dispatch', 'plan', 'brief-raw', 'child-events'].includes(action)) {
      return json(res, 409, { error: '该会话正在另一个窗口运行。' });
    }

    if (action === 'reconnect' && req.method === 'POST') {
      if (live(chat) || opened.get(chat.id)?.busy || connecting.has(chat.id)) {
        return json(res, 409, { error: '请先停止当前回复。' });
      }
      const data = await body(req).catch(() => ({}));
      const wantResume = data.resume !== false;
      const wasInterrupted = !!chat.pending && !live(chat);
      const prevError = chat.lastError || '';
      const resumeTask = wantResume ? detectInterruptedTask(chat, { wasInterrupted, prevError }) : null;

      if (chat.remote) {
        chat.previousRemote = chat.remote;
        if (!Array.isArray(chat.previousRemotes)) chat.previousRemotes = [];
        if (!chat.previousRemotes.includes(chat.remote)) chat.previousRemotes.push(chat.remote);
      }
      delete chat.remote;
      delete chat.pending;
      delete chat.lastError;
      delete chat.usage;
      opened.delete(chat.id);
      chatQueues.delete(chat.id);

      if (resumeTask?.tailAssistant) {
        const ta = resumeTask.tailAssistant;
        const hasBlocks = Array.isArray(ta.blocks) && ta.blocks.length > 0;
        const hasText = Boolean(String(ta.text || '').trim());
        if (!hasBlocks && !hasText) {
          const idx = chat.messages.indexOf(ta);
          if (idx >= 0) chat.messages.splice(idx, 1);
        } else {
          const now = Date.now();
          for (const b of ta.blocks || []) {
            if (b.type === 'tool' && (b.status === 'in_progress' || b.status === 'pending')) {
              b.status = 'cancelled';
              if (!b.endedAt) b.endedAt = now;
            }
          }
          ta.meta = {
            ...(ta.meta || {}),
            endedAt: ta.meta?.endedAt || now,
            interrupted: true,
            stopReason: ta.meta?.stopReason || 'interrupted'
          };
        }
      }

      chat.recoveryCount = chat.messages.length;
      save(chat);

      if (!resumeTask) {
        return json(res, 200, { ...plain(chat), resumed: false });
      }

      const entry = await openChat(chat);
      if (entry.busy) {
        return json(res, 409, { error: '该会话仍在运行。' });
      }
      entry.busy = true;
      const startedAt = Date.now();
      const modelOpt = entry.options.find(x => x.id === 'model');
      const thoughtOpt = entry.options.find(x => x.id === 'thought_level');
      const turn = {
        res: null,
        content: '',
        chat,
        detached: true,
        resumedFromInterrupt: true,
        permissionMode: permissionMode(chat),
        startedAt,
        modelName: modelOpt?.options?.find(x => x.value === modelOpt.currentValue)?.name || '',
        thoughtLevelName: thoughtOpt?.options?.find(x => x.value === thoughtOpt.currentValue)?.name || ''
      };
      try {
        await applyTurnOptions(entry, turn, chat.selection || {});
        const resumeAttachments = await loadPersistedAttachmentsForResume(chat.id, resumeTask.userMsg.attachmentsMeta);
        const resumeTools = restoreActiveToolsFromMeta(resumeTask.userMsg.toolsMeta);
        const resumeText = buildResumePromptText(resumeTask);
        let prompt;
        try {
          prompt = await buildPromptForMessage(chat, resumeText, resumeAttachments, resumeTools);
        } catch {
          // If an earlier @file reference was moved/deleted meanwhile, fallback without file-ref expansion
          prompt = await buildPromptForMessage(chat, resumeText.replace(/@\{[^}\n]+\}/g, ''), resumeAttachments, resumeTools);
        }
        chat.pending = process.pid;
        delete chat.lastError;
        save(chat, { touchUpdatedAt: true });
        turn.persisted = true;
        void executeTurn(entry, turn, prompt, { userMsg: null, resumed: true });
        return json(res, 200, { ...plain(chat), resumed: true });
      } catch (err) {
        entry.busy = false;
        active.delete(entry.sessionId);
        delete chat.pending;
        chat.lastError = err.message;
        save(chat);
        throw err;
      }
    }

    if (action === 'permission-mode' && req.method === 'POST') {
      const data = await body(req);
      if (!permissionModes.has(data.mode)) return json(res, 400, { error: '请选择有效的权限档位。' });
      const current = readChat(get.get(chat.id));
      if (live(current) || opened.get(current.id)?.busy || connecting.has(current.id)) {
        return json(res, 409, { error: '请在当前回复结束后再切换权限。' });
      }
      const nativeMode = opened.get(current.id)?.options.find(option => option.id === 'mode');
      if (nativeMode && !nativeMode.options.some(option => option.value === permissionModes.get(data.mode))) {
        return json(res, 409, { error: '当前 CLI 版本不支持这个权限档位。' });
      }
      current.permissionMode = data.mode;
      save(current);
      return json(res, 200, { permissionMode: permissionMode(current) });
    }

    if (action === 'flags' && req.method === 'POST') {
      const data = await body(req);
      const current = readChat(get.get(chat.id));
      const hasArchive = typeof data.archived === 'boolean';
      const hasPin = typeof data.pinned === 'boolean';
      const hasProjectPin = typeof data.projectPinned === 'boolean';
      const hasColorTag = data.colorTag === null || typeof data.colorTag === 'string';
      const hasTopicSummary = data.topicSummary === null || typeof data.topicSummary === 'string';
      const hasTopicTags = Array.isArray(data.topicTags);
      const hasResetTopics = data.resetTopics === true;
      if (!hasArchive && !hasPin && !hasProjectPin && !hasColorTag && !hasTopicSummary && !hasTopicTags && !hasResetTopics) {
        return json(res, 400, { error: '请选择要更新的会话状态。' });
      }
      if (hasColorTag && data.colorTag !== null && String(data.colorTag).trim() !== '' && !normalizeChatColorTag(data.colorTag)) {
        return json(res, 400, { error: '不支持的标记颜色。' });
      }
      let cwdFallback = false;
      if (hasArchive) {
        current.archived = data.archived;
        if (data.archived === true) {
          quarantineSensitiveOnArchive(current);
          disconnectGeminiBridgeLink(current);
          ackChildEventsForChild(current.id, current.parentChatId);
        }
        // When unarchiving, if original folder no longer exists on disk, gracefully restore into default workspace.
        if (data.archived === false) {
          const existsDir = Boolean(current.cwd && statSync(current.cwd, { throwIfNoEntry: false })?.isDirectory());
          if (!existsDir) {
            current.cwd = localWorkspace;
            current.managed = false;
            cwdFallback = true;
          } else {
            addWorkspace.run(current.cwd, current.cwd === canonicalLocalWorkspace() ? '默认工作区' : (basename(current.cwd) || current.cwd), Date.now());
          }
        }
      }
      if (hasPin) current.pinned = data.pinned;
      if (hasProjectPin) {
        current.projectPinned = data.projectPinned;
        // Switching to project-scoped pin restores the chat into its project folder if it was globally pinned
        if (data.projectPinned && !hasPin && current.pinned) {
          current.pinned = false;
        }
      }
      if (hasColorTag) {
        const nextColor = data.colorTag === null ? '' : normalizeChatColorTag(data.colorTag);
        if (nextColor) current.colorTag = nextColor;
        else delete current.colorTag;
      }
      if (hasTopicSummary) {
        const cleanSum = data.topicSummary === null ? '' : normalizeTopicSummary(data.topicSummary);
        if (cleanSum) {
          current.topicSummary = cleanSum;
          current.customTopicSummary = true;
        } else {
          delete current.topicSummary;
          delete current.customTopicSummary;
        }
      }
      if (hasTopicTags) {
        current.topicTags = normalizeTopicTags(data.topicTags);
        current.customTopicTags = true;
      } else if (hasResetTopics) {
        delete current.customTopicSummary;
        delete current.customTopicTags;
        current.topicSummary = deriveTopicSummaryFallback(current);
        current.topicTags = deriveReadableTopicsFallback(current);
      }
      const wasEphemeral = Boolean(current.ephemeral);
      if (wasEphemeral && (current.pinned || current.projectPinned || current.archived || current.colorTag)) {
        delete current.ephemeral;
      }
      const activeTurn = current.remote ? active.get(current.remote) : null;
      if (activeTurn?.chat && activeTurn.chat.id === current.id) {
        if (hasArchive) {
          activeTurn.chat.archived = data.archived;
          if (data.archived === true && current.geminiDirect) {
            activeTurn.chat.geminiDirect = { ...current.geminiDirect };
          }
        }
        if (hasPin || (hasProjectPin && data.projectPinned && !hasPin)) activeTurn.chat.pinned = current.pinned;
        if (hasProjectPin) activeTurn.chat.projectPinned = current.projectPinned;
        if (hasColorTag) {
          if (current.colorTag) activeTurn.chat.colorTag = current.colorTag;
          else delete activeTurn.chat.colorTag;
        }
        if (hasTopicSummary || hasResetTopics) {
          activeTurn.chat.topicSummary = current.topicSummary;
          activeTurn.chat.customTopicSummary = current.customTopicSummary;
        }
        if (hasTopicTags || hasResetTopics) {
          activeTurn.chat.topicTags = current.topicTags;
          activeTurn.chat.customTopicTags = current.customTopicTags;
        }
        if (cwdFallback) {
          activeTurn.chat.cwd = current.cwd;
          activeTurn.chat.managed = current.managed;
        }
        if (wasEphemeral && !current.ephemeral) delete activeTurn.chat.ephemeral;
      }
      save(current);
      const summary = plain(current, { includeMessages: false });
      broadcast({ type: 'chat_updated', chatId: current.id, chat: summary });
      if (wasEphemeral && !current.ephemeral) broadcast({ type: 'chats_changed' });
      return json(res, 200, { ...summary, ...(cwdFallback ? { cwdFallback: true } : {}) });
    }

    if (action === 'move' && req.method === 'POST') {
      const data = await body(req);
      const current = readChat(get.get(chat.id));
      if (!current) return json(res, 404, { error: '找不到该会话。' });
      if (live(current) || opened.get(current.id)?.busy || connecting.has(current.id)) {
        return json(res, 409, { error: '请等这条会话运行结束后再移动。' });
      }
      const targetRaw = String(data.cwd || '').trim();
      if (!targetRaw || !isAbsolute(targetRaw) || !statSync(targetRaw, { throwIfNoEntry: false })?.isDirectory()) {
        return json(res, 400, { error: '请选择有效的目标项目或文件夹。' });
      }
      const targetCwd = realpathSync(targetRaw);
      const prevCwd = current.cwd;
      const prevManaged = !!current.managed;
      if (prevCwd === targetCwd) {
        return json(res, 200, plain(current));
      }
      current.cwd = targetCwd;
      current.managed = isProjectManagedDir(targetCwd);
      if (current.projectPinned) current.projectPinned = false;
      // Reset remote & opened session so next turn binds cleanly to the new project directory & rules
      if (current.remote) {
        current.previousRemote = current.remote;
        if (!Array.isArray(current.previousRemotes)) current.previousRemotes = [];
        if (!current.previousRemotes.includes(current.remote)) current.previousRemotes.push(current.remote);
        delete current.remote;
        if (current.messages?.length) current.recoveryCount = current.messages.length;
      }
      opened.delete(current.id);
      save(current);
      if (current.managed && !current.ephemeral) {
        try { archiveChat(current); } catch {}
      }
      if (prevManaged && prevCwd) {
        try {
          const oldArchive = join(prevCwd, '对话记录', current.id + '.md');
          if (statSync(oldArchive, { throwIfNoEntry: false })?.isFile()) {
            unlinkSync(oldArchive);
            updateFolderArchiveIndex(join(prevCwd, '对话记录'));
          }
        } catch {}
      }
      addWorkspace.run(targetCwd, targetCwd === canonicalLocalWorkspace() ? '默认工作区' : (basename(targetCwd) || targetCwd), Date.now());
      broadcast({ type: 'chats_changed' });
      return json(res, 200, plain(current));
    }

    if (action === 'rules') {
      const file = join(chat.cwd, 'AGENTS.md');
      const read = () => statSync(file, { throwIfNoEntry: false }) ? readFileSync(file, 'utf8') : '';
      if (req.method === 'GET') {
        return json(res, 200, {
          global: readFileSync(join(install, 'profile/AGENTS.md'), 'utf8'),
          project: read(),
          file,
          adapter: readFileSync(join(install, 'profile/.agents/rules/antigravity-cli.md'), 'utf8'),
          mcp: Object.keys(JSON.parse(readFileSync(join(install, 'profile/.agents/mcp_config.json'), 'utf8')).mcpServers)
        });
      }
      if (req.method === 'POST') {
        const data = await body(req);
        if (typeof data.text !== 'string' || data.text.length > 60000) throw Error('规则文本超长或无效。');
        if (read() !== data.base) throw Error('项目规则已更新，请重新打开后再保存。');
        if (statSync(file, { throwIfNoEntry: false }) && realpathSync(file) !== file) throw Error('此规则链接到其他位置，请编辑原文件。');
        const tmp = file + '.' + randomUUID();
        writeFileSync(tmp, data.text, { mode: 0o600, flag: 'wx' });
        renameSync(tmp, file);
        return json(res, 200, { ok: true });
      }
    }

    if (action === 'title' && req.method === 'POST') {
      const data = await body(req);
      if (data.auto === true) {
        const current = readChat(get.get(chat.id));
        if (!current) return json(res, 404, { error: '找不到该会话。' });
        current.customTitle = false;
        const activeTurn = current.remote ? active.get(current.remote) : null;
        if (activeTurn?.chat && activeTurn.chat.id === current.id) {
          activeTurn.chat.customTitle = false;
        }
        save(current, { touchUpdatedAt: false });
        titleRuntime.scheduleForChat(current.id, { force: true });
        broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
        return json(res, 202, {
          queued: true,
          title: current.title,
          customTitle: false,
          titleHistory: Array.isArray(current.titleHistory) ? current.titleHistory : []
        });
      }
      const title = String(data.title || '').trim().slice(0, 80);
      if (!title) throw Error('请输入会话标题。');
      const current = readChat(get.get(chat.id));
      const prevTitle = String(current.title || '').trim();
      if (prevTitle && prevTitle !== '新对话' && prevTitle !== title) {
        if (!Array.isArray(current.titleHistory)) current.titleHistory = [];
        if (!current.titleHistory.includes(prevTitle)) {
          current.titleHistory.push(prevTitle);
          if (current.titleHistory.length > 12) current.titleHistory = current.titleHistory.slice(-12);
        }
      }
      current.title = title;
      current.customTitle = data.unlockAuto === true ? false : true;
      const wasEphemeral = Boolean(current.ephemeral);
      if (wasEphemeral) delete current.ephemeral;
      const activeTurn = current.remote ? active.get(current.remote) : null;
      if (activeTurn?.chat && activeTurn.chat.id === current.id) {
        activeTurn.chat.title = title;
        activeTurn.chat.customTitle = current.customTitle;
        activeTurn.chat.titleHistory = current.titleHistory;
        if (wasEphemeral) delete activeTurn.chat.ephemeral;
      }
      save(current, { touchUpdatedAt: false });
      try { archiveChat(current); } catch {}
      broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
      if (wasEphemeral) broadcast({ type: 'chats_changed' });
      return json(res, 200, {
        title,
        customTitle: current.customTitle,
        titleHistory: Array.isArray(current.titleHistory) ? current.titleHistory : []
      });
    }

    if (action === 'files' && req.method === 'GET') return json(res, 200, await files(chat.cwd));

    if (action === 'options' && req.method === 'GET') {
      const entry = await openChat(chat);
      const activeTurn = active.get(chat.remote);
      return json(res, 200, {
        options: entry.options,
        commands: entry.commands || [],
        working: entry.busy,
        approval: activeTurn?.approval,
        question: activeTurn?.question
      });
    }

    if (req.method !== 'POST') return json(res, 405, { error: '请求方式不支持。' });

    if (action === 'options') {
      const data = await body(req);
      const entry = await openChat(chat);
      if (entry.busy) return json(res, 409, { error: '请等待当前请求完成。' });
      const option = entry.options.find(x => x.id === data.id);
      if (!['model', 'thought_level'].includes(data.id) || !option?.options?.some(x => x.value === data.value)) {
        return json(res, 400, { error: '这个选项当前不可用。' });
      }
      entry.busy = true;
      try {
        const changed = await acp.call('session/set_config_option', {
          sessionId: entry.sessionId, configId: data.id, value: data.value
        });
        entry.options = sessionOptions(changed);
        chat.selection = extractSelection(entry.options) || undefined;
        save(chat);
        writeDefaultSelection(chat.selection);
        return json(res, 200, { options: entry.options });
      } finally { entry.busy = false; }
    }

    if (action === 'gemini-direct') {
      const data = await body(req);
      const current = readChat(get.get(chat.id));
      if (!current) return json(res, 404, { error: '找不到该会话。' });
      const prev = current.geminiDirect || {};
      const next = {
        enabled: typeof data.enabled === 'boolean' ? data.enabled : Boolean(prev.enabled),
        mode: data.mode === 'task' || data.mode === 'chat' ? data.mode : (prev.mode === 'task' ? 'task' : 'chat'),
        model: typeof data.model === 'string' ? data.model.trim() : (prev.model || ''),
        lastTaskId: data.resetTask ? '' : (typeof prev.lastTaskId === 'string' ? prev.lastTaskId : ''),
        pendingReleaseTaskId: data.clearPending ? '' : (typeof prev.pendingReleaseTaskId === 'string' ? prev.pendingReleaseTaskId : '')
      };
      if (data.mode && data.mode !== prev.mode) next.lastTaskId = '';
      current.geminiDirect = next;
      save(current, { touchUpdatedAt: false });
      broadcast({ type: 'chat_updated', chatId: current.id, chat: plain(current, { includeMessages: false }) });
      return json(res, 200, { ok: true, geminiDirect: next });
    }

    if (action === 'send') return await sendTurn(req, res, chat);

    if (action === 'queue') {
      const data = await body(req);
      const qAction = String(data.action || '');
      const itemId = String(data.id || '');
      const q = chatQueues.get(chat.id) || [];
      const idx = q.findIndex(x => x.id === itemId);
      if (idx === -1) return json(res, 404, { error: '该排队消息已不存在或已发送。' });

      if (qAction === 'edit') {
        const nextText = String(data.text || '').trim();
        if (!nextText) return json(res, 400, { error: '消息内容不能为空。' });
        q[idx].text = nextText;
        broadcastQueue(chat.id);
        return json(res, 200, { ok: true, queue: publicQueue(chat.id) });
      }
      if (qAction === 'delete') {
        q.splice(idx, 1);
        if (!q.length) chatQueues.delete(chat.id);
        broadcastQueue(chat.id);
        return json(res, 200, { ok: true, queue: publicQueue(chat.id) });
      }
      if (qAction === 'steer') {
        const [item] = q.splice(idx, 1);
        if (!q.length) chatQueues.delete(chat.id);
        const entry = await openChat(chat);
        if (entry.busy) {
          const prevTurn = active.get(entry.sessionId);
          if (!prevTurn || prevTurn.cancelRequested || prevTurn.approval || prevTurn.question) {
            const restored = chatQueues.get(chat.id) || [];
            restored.splice(Math.min(idx, restored.length), 0, item);
            chatQueues.set(chat.id, restored);
            broadcastQueue(chat.id);
            const reasonMsg = prevTurn?.cancelRequested
              ? '当前回复正在停止，暂不能插话。'
              : prevTurn?.question
                ? '请先回答当前待确认的问题，暂不能插话。'
                : '请先处理待确认的权限请求或初始化。';
            return json(res, 409, { error: reasonMsg });
          }
          broadcastQueue(chat.id);
          await performSteer(entry, prevTurn, item);
          return json(res, 202, { ok: true, steered: true, queue: publicQueue(chat.id) });
        }
        broadcastQueue(chat.id);
        void runQueuedItem(chat.id, item);
        return json(res, 202, { ok: true, started: true, queue: publicQueue(chat.id) });
      }
      return json(res, 400, { error: '不支持的队列操作。' });
    }

    if (action === 'cancel') {
      const bridgeCtrl = geminiDirectActive.get(chat.id);
      if (bridgeCtrl) {
        bridgeCtrl.abort();
        return json(res, 200, { ok: true });
      }
      const turn = active.get(chat.remote);
      if (turn && !turn.cancelRequested) {
        turn.cancelRequested = true;
        turn.activity = '正在停止…';
        for (const [key, value] of permissions) if (value.sessionId === chat.remote) finishPermission(key);
        for (const [key, value] of questions) if (value.sessionId === chat.remote) finishQuestion(key, { action: 'cancel' });
        acp.send({ method: 'session/cancel', params: { sessionId: chat.remote } });
        if (turn.backgroundWakeup) {
          setTimeout(() => finalizeBackgroundTurn(chat.remote, { cancelled: true }), 250).unref?.();
          return json(res, 200, { ok: true });
        }
        turn.cancelTimer = setInterval(() => {
          // The CLI connection is shared. Wait for unrelated requests before reopening it.
          if (connecting.size || Array.from(active.values()).some(item => !item.cancelRequested)) return;
          const busy = Array.from(opened.values()).filter(entry => entry.busy);
          if (busy.some(entry => !active.get(entry.sessionId)?.cancelRequested)) return;
          for (const item of active.values()) clearInterval(item.cancelTimer);
          diagnostics('CLI 未确认停止，正在重新连接。');
          acp.close();
        }, 5000);
      }
      return json(res, 200, { ok: true });
    }

    const data = await body(req);
    if (action === 'question') {
      const ok = questions.get(data.key)?.sessionId === chat.remote &&
        finishQuestion(data.key, { action: data.action || 'accept', answers: data.answers });
      return json(res, ok ? 200 : 409, ok ? { ok: true } : { error: '这次提问已结束。' });
    }
    const accepted = permissions.get(data.key)?.sessionId === chat.remote && finishPermission(data.key, data.choice);
    return json(res, accepted ? 200 : 409, accepted ? { ok: true } : { error: '这次授权请求已结束。' });
  } catch (error) {
    let statusCode = Number(error?.statusCode || error?.httpStatus) || 500;
    let code = (typeof error?.code === 'string' && error.code.startsWith('AG_')) ? error.code : null;
    let message = error?.message || '服务内部异常。';
    const rawErrno = (typeof error?.code === 'string' && !error.code.startsWith('AG_')) ? error.code : null;
    if (rawErrno === 'ENOENT') {
      statusCode = 404;
      code = 'AG_SRV_FS_ERROR';
      if (!error.message || error.message.startsWith('ENOENT')) message = '目标文件或文件夹不存在。';
    } else if (rawErrno === 'EACCES' || rawErrno === 'EPERM') {
      statusCode = 403;
      code = 'AG_SRV_FS_ERROR';
      message = '没有权限访问目标文件或文件夹。';
    } else if (rawErrno === 'ENOSPC') {
      statusCode = 500;
      code = 'AG_SRV_FS_ERROR';
      message = '本机磁盘空间不足，写入失败。';
    } else if (rawErrno) {
      code = code || 'AG_SRV_FS_ERROR';
      message = `文件或系统访问异常（${rawErrno}）：${error.message}`;
    } else if (/会话已在另一窗口更新/.test(message)) {
      statusCode = 409;
      code = 'AG_SRV_DB_CONFLICT';
    } else if (/消息太长/.test(message)) {
      statusCode = 413;
      code = 'AG_HTTP_413';
    }
    if (!code) code = defaultCodeForHttpStatus(statusCode);
    const upstreamCode = error?.rpcCode != null ? `RPC_${error.rpcCode}` : rawErrno;
    const skipIncident = Boolean(error?.skipIncident);
    if (!res.headersSent && !res.destroyed) {
      json(res, statusCode, {
        error: message,
        code,
        upstreamCode,
        rawDetail: error?.rawDetail || error?.message || ''
      }, {
        skipIncident,
        stack: error?.stack || '',
        upstreamCode,
        rawDetail: error?.rawDetail || ''
      });
    } else {
      if (!skipIncident) {
        incidentLogger.recordIncident({
          severity: 'error',
          layer: 'server',
          code,
          httpStatus: statusCode,
          upstreamCode,
          requestId: res.__reqMeta?.requestId || null,
          message,
          rawDetail: error?.rawDetail || '',
          stack: error?.stack || '',
          context: { method: res.__reqMeta?.method, route: res.__reqMeta?.path, headersSent: true }
        });
      }
      if (!res.writableEnded) res.end();
    }
  }
});

let fatalCrashing = false;
process.on('uncaughtException', (error) => {
  if (fatalCrashing) return;
  fatalCrashing = true;
  const incident = incidentLogger.recordIncident({
    severity: 'fatal',
    layer: 'server',
    code: 'AG_SRV_UNCAUGHT',
    httpStatus: 500,
    message: error?.message || String(error || '未捕获的服务端异常'),
    stack: error?.stack || '',
    rawDetail: String(error || ''),
    context: { pid: process.pid }
  });
  try { broadcast({ type: 'incident', incident }); } catch {}
  try { process.stderr.write(`[FATAL ${incident.incidentId}] ${incident.code}: ${incident.message}\n${incident.stack}\n`); } catch {}
  setTimeout(() => process.exit(1), 150).unref();
});

process.on('unhandledRejection', (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason || '未处理的异步异常'));
  const incident = incidentLogger.recordIncident({
    severity: 'error',
    layer: 'server',
    code: 'AG_SRV_UNHANDLED_REJECTION',
    httpStatus: 500,
    message: err.message,
    stack: err.stack || '',
    rawDetail: String(reason || ''),
    context: { pid: process.pid }
  });
  try { broadcast({ type: 'incident', incident }); } catch {}
});

function close() {
  if (shuttingDown) return;
  shuttingDown = true;
  // Synchronously persist interrupted state for any in-flight turns before killing ACP so reopening DSH offers one-click resume
  const now = Date.now();
  for (const turn of active.values()) {
    try {
      const c = turn?.chat;
      if (!c) continue;
      if (turn.partial) {
        for (const b of turn.partial.blocks || []) {
          if (b.type === 'tool' && (b.status === 'in_progress' || b.status === 'pending')) {
            b.status = 'cancelled';
            if (!b.endedAt) b.endedAt = now;
          }
        }
        turn.partial.meta = {
          ...(turn.partial.meta || {}),
          endedAt: now,
          durationMs: now - (turn.startedAt || now),
          interrupted: true,
          stopReason: 'interrupted'
        };
      }
      c.pending = process.pid;
      c.lastError = '因退出工作台导致上次任务中断，点击「重连 CLI」可自动继续刚才的任务。';
      save(c, { updateFts: false, touchUpdatedAt: false });
    } catch {}
  }
  clearInterval(swarmWatchTimer);
  clearTimeout(initialTitleBackfillTimer);
  for (const c of sseClients) try { c.end(); } catch {}
  sseClients.clear();
  speech.dispose();
  acp.close();
  dsh?.kill();
  server.close();
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGTERM', close);
process.on('SIGINT', close);
process.stdin.resume();
process.stdin.on('end', close);
server.listen(0, '127.0.0.1', () => {
  console.log(JSON.stringify({ url: 'http://127.0.0.1:' + server.address().port + '/#' + token, token }));
});
