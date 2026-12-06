#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(__dirname);
const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'ag-ephemeral-new-chat-')));
const dataDir = join(sandbox, 'data');
const projectsDir = join(sandbox, 'projects');
const managedProjectDir = join(projectsDir, 'demo-project');

mkdirSync(dataDir, { recursive: true });
mkdirSync(managedProjectDir, { recursive: true });
writeFileSync(join(managedProjectDir, 'AGENTS.md'), '# Demo Project Rules\n', 'utf8');

async function startServer() {
  const child = spawn(process.execPath, [join(rootDir, 'server.mjs')], {
    cwd: rootDir,
    env: {
      ...process.env,
      WORKBENCH_DATA: dataDir,
      WORKBENCH_PROJECTS: projectsDir
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let stdoutBuf = '';
  let stderrBuf = '';
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`server.mjs startup timeout. stderr:\n${stderrBuf}`));
    }, 15000);

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      const nl = stdoutBuf.indexOf('\n');
      if (nl >= 0) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.url && parsed.token) {
              clearTimeout(timer);
              resolve(parsed);
            }
          } catch {}
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`server.mjs exited early (${code ?? signal}). stderr:\n${stderrBuf}`));
    });
  });

  const baseUrl = new URL(ready.url).origin;
  const token = ready.token;

  const api = async (path, { method = 'GET', body } = {}) => {
    const res = await fetch(`${baseUrl}/api/${path}`, {
      method,
      headers: {
        'x-workbench-key': token,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, ok: res.ok, json, text };
  };

  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        resolve();
      }, 4000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try { child.stdin.end(); } catch {}
      try { child.kill('SIGTERM'); } catch {}
    });
  };

  return { baseUrl, token, api, stop };
}

async function runTests() {
  let srv = null;
  try {
    srv = await startServer();

    // 1. Blank new chat in managed project dir must not create 对话记录/<id>.md or appear in list/overview/search
    const blankRes = await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir }
    });
    assert.equal(blankRes.status, 201);
    const blank = blankRes.json;
    assert.equal(blank.ephemeral, true);
    assert.equal(blank.title, '新对话');
    assert.equal(existsSync(join(managedProjectDir, '对话记录', `${blank.id}.md`)), false);

    const list1 = await srv.api('chats');
    assert.equal(list1.status, 200);
    assert.equal(list1.json.chats.some(c => c.id === blank.id), false);

    const fullList1 = await srv.api('chats?full=1');
    assert.equal(fullList1.status, 200);
    assert.equal(fullList1.json.chats.some(c => c.id === blank.id), false);

    const overview1 = await srv.api(`projects/overview?path=${encodeURIComponent(managedProjectDir)}`);
    assert.equal(overview1.status, 200);
    assert.equal(overview1.json.stats.totalChats, 0);
    assert.equal(overview1.json.stats.directChats, 0);
    assert.equal(overview1.json.chats.some(c => c.id === blank.id), false);

    const search1 = await srv.api('chats/search?q=' + encodeURIComponent('新对话'));
    assert.equal(search1.status, 200);
    assert.equal(search1.json.results.some(c => c.id === blank.id), false);

    // 2. POST /api/chats/:id/discard-empty deletes blank chat and is idempotent
    const discard1 = await srv.api(`chats/${blank.id}/discard-empty`, {
      method: 'POST',
      body: { clearDraft: false }
    });
    assert.equal(discard1.status, 200);
    assert.equal(discard1.json.ok, true);
    assert.equal(discard1.json.discarded, true);

    const snapMissing = await srv.api(`chats/${blank.id}/snapshot`);
    assert.equal(snapMissing.status, 404);

    const discardAgain = await srv.api(`chats/${blank.id}/discard-empty`, {
      method: 'POST',
      body: { clearDraft: false }
    });
    assert.equal(discardAgain.status, 200);
    assert.equal(discardAgain.json.ok, true);
    assert.equal(discardAgain.json.discarded, false);

    // 3. Draft text exposes chat with hasDraft=true and protects from discard-empty (unless clearDraft=true)
    const draftChat = (await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir }
    })).json;
    const putDraft = await srv.api(`chats/${draftChat.id}/draft`, {
      method: 'PUT',
      body: { text: '未发送的草稿内容', clientSentAt: Date.now() }
    });
    assert.equal(putDraft.status, 200);
    assert.equal(putDraft.json.hasDraft, true);

    const listWithDraft = await srv.api('chats');
    const foundDraft = listWithDraft.json.chats.find(c => c.id === draftChat.id);
    assert.ok(foundDraft, 'Chat with draft should appear in GET /api/chats');
    assert.equal(foundDraft.hasDraft, true);

    const blockedDiscard = await srv.api(`chats/${draftChat.id}/discard-empty`, {
      method: 'POST',
      body: { clearDraft: false }
    });
    assert.equal(blockedDiscard.status, 200);
    assert.equal(blockedDiscard.json.discarded, false);
    assert.equal(blockedDiscard.json.reason, 'not_empty');

    // Keep a second draft chat around to verify startup preservation, and discard this one with clearDraft=true
    const clearedDiscard = await srv.api(`chats/${draftChat.id}/discard-empty`, {
      method: 'POST',
      body: { clearDraft: true }
    });
    assert.equal(clearedDiscard.status, 200);
    assert.equal(clearedDiscard.json.discarded, true);
    assert.equal((await srv.api(`chats/${draftChat.id}/snapshot`)).status, 404);

    // Recreate a draft chat that persists across restart
    const survivingDraftChat = (await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir }
    })).json;
    await srv.api(`chats/${survivingDraftChat.id}/draft`, {
      method: 'PUT',
      body: { text: '重启后保留的草稿', clientSentAt: Date.now() }
    });

    // 4. Manual rename clears ephemeral, exposes chat, and protects from discard-empty
    const renamedChat = (await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir }
    })).json;
    const renameRes = await srv.api(`chats/${renamedChat.id}/title`, {
      method: 'POST',
      body: { title: '手动命名保留会话' }
    });
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.json.title, '手动命名保留会话');

    const listAfterRename = await srv.api('chats');
    const foundRenamed = listAfterRename.json.chats.find(c => c.id === renamedChat.id);
    assert.ok(foundRenamed, 'Renamed chat should appear in GET /api/chats');
    assert.equal(foundRenamed.ephemeral, undefined);

    const renameDiscardBlocked = await srv.api(`chats/${renamedChat.id}/discard-empty`, {
      method: 'POST',
      body: { clearDraft: true }
    });
    assert.equal(renameDiscardBlocked.json.discarded, false);

    // 5. AI-created child thread (createdBy: 'ai') is never ephemeral, hidden, or discardable
    const aiThread = (await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir, createdBy: 'ai' }
    })).json;
    assert.equal(aiThread.ephemeral, undefined);
    assert.equal(aiThread.createdBy, 'ai');
    const listWithAi = await srv.api('chats');
    assert.ok(listWithAi.json.chats.some(c => c.id === aiThread.id), 'AI thread must be visible in GET /api/chats');
    const aiDiscardBlocked = await srv.api(`chats/${aiThread.id}/discard-empty`, {
      method: 'POST',
      body: { clearDraft: true }
    });
    assert.equal(aiDiscardBlocked.json.discarded, false);

    // 6. Archived 0-message chat is preserved, while abandoned blank unarchived chat is purged on restart
    const archivedBlank = (await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir }
    })).json;
    await srv.api(`chats/${archivedBlank.id}/flags`, {
      method: 'POST',
      body: { archived: true }
    });

    const abandonedBlank = (await srv.api('chats', {
      method: 'POST',
      body: { cwd: managedProjectDir }
    })).json;
    assert.equal(abandonedBlank.ephemeral, true);
    assert.equal((await srv.api(`chats/${abandonedBlank.id}/snapshot`)).status, 200);

    // Restart server against the same WORKBENCH_DATA
    await srv.stop();
    srv = await startServer();

    // Abandoned blank chat must be purged on startup
    assert.equal((await srv.api(`chats/${abandonedBlank.id}/snapshot`)).status, 404);

    // Draft chat, renamed chat, archived 0-message chat, and AI thread must survive startup
    const afterRestart = await srv.api('chats');
    const ids = new Set(afterRestart.json.chats.map(c => c.id));
    assert.equal(ids.has(survivingDraftChat.id), true, 'Draft chat must survive restart');
    assert.equal(ids.has(renamedChat.id), true, 'Renamed chat must survive restart');
    assert.equal(ids.has(aiThread.id), true, 'AI thread must survive restart');
    assert.equal(ids.has(archivedBlank.id), true, 'Archived 0-message chat must survive restart');

    console.log('ephemeral-new-chat tests passed: 6/6');
  } finally {
    if (srv) await srv.stop();
    rmSync(sandbox, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
