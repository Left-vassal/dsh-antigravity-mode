#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, HISTORY_DB } from '../config.mjs';
import { createPayloadStore } from '../payload-store.mjs';

const MIN_FREE_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB safety floor

function fmtMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sizeOfFile(p) {
  return fs.statSync(p, { throwIfNoEntry: false })?.size || 0;
}

if (!fs.existsSync(HISTORY_DB)) {
  console.log(`未找到数据库文件: ${HISTORY_DB}`);
  process.exit(0);
}

const st = fs.statfsSync(DATA_DIR);
const freeBytes = Number(st.bavail) * Number(st.bsize);
if (freeBytes < MIN_FREE_BYTES) {
  console.error(`[中止] 磁盘剩余空间不足 5 GB（当前 ${(freeBytes / 1024 ** 3).toFixed(2)} GB）。`);
  process.exit(1);
}

const beforeDb = sizeOfFile(HISTORY_DB);
const beforeWal = sizeOfFile(`${HISTORY_DB}-wal`);
const beforeTotal = beforeDb + beforeWal;
console.log(`瘦身前体积: history.sqlite=${fmtMB(beforeDb)}, WAL=${fmtMB(beforeWal)}, 合计=${fmtMB(beforeTotal)}`);

// Ensure today's cold backup exists before touching records
const bakDir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(bakDir, { recursive: true, mode: 0o700 });
const dayTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const bakPath = path.join(bakDir, `history-pre-slim-${dayTag}.sqlite`);

const db = new DatabaseSync(HISTORY_DB);
db.exec('PRAGMA busy_timeout=10000;');

if (!fs.existsSync(bakPath)) {
  console.log(`正在创建一致性备份: ${bakPath} ...`);
  const escaped = bakPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);
  const verifyDb = new DatabaseSync(bakPath, { open: true, readOnly: true });
  const chk = verifyDb.prepare('PRAGMA quick_check').get()?.quick_check;
  verifyDb.close();
  if (chk !== 'ok') {
    console.error(`[中止] 备份完整性校验未通过: ${chk}`);
    process.exit(1);
  }
  console.log(`备份校验通过 (${fmtMB(sizeOfFile(bakPath))})`);
} else {
  console.log(`已存在今日验证备份: ${bakPath} (${fmtMB(sizeOfFile(bakPath))})`);
}

const payloadStore = createPayloadStore(db);
const headers = db.prepare('SELECT id, rev FROM chats').all();
const getStmt = db.prepare('SELECT record, rev FROM chats WHERE id=?');
const putStmt = db.prepare('UPDATE chats SET record=?, rev=rev+1 WHERE id=? AND rev=?');

let migrated = 0;
for (const h of headers) {
  const row = getStmt.get(h.id);
  if (!row) continue;
  let chat;
  try {
    chat = JSON.parse(row.record);
  } catch {
    continue;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    if (payloadStore.slimAndPersistChat(chat, { forceCheck: true })) {
      if (putStmt.run(JSON.stringify(chat), h.id, row.rev).changes === 1) {
        migrated++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    console.error(`迁移会话 ${h.id} 失败: ${err.message}`);
  }
}

console.log(`已完成会话瘦身更新: ${migrated} / ${headers.length} 条`);

try {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.exec('VACUUM;');
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
} catch (err) {
  console.warn(`提示: VACUUM 阶段受活跃连接限制暂缓 (${err.message})，关闭工作台后重跑本脚本即可彻底回收磁盘文件块。`);
}
db.close();

const afterDb = sizeOfFile(HISTORY_DB);
const afterWal = sizeOfFile(`${HISTORY_DB}-wal`);
const afterTotal = afterDb + afterWal;
console.log(`瘦身后体积: history.sqlite=${fmtMB(afterDb)}, WAL=${fmtMB(afterWal)}, 合计=${fmtMB(afterTotal)} (已释放 ${fmtMB(Math.max(0, beforeTotal - afterTotal))})`);
