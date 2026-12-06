#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  MAX_CARD_BODY_CHARS,
  MemoryValidationError,
  buildCurationLlmPrompt,
  buildCurationPreview,
  buildMemoryCardPromptBlocks,
  buildMemoryCardPromptResult,
  charLen,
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
  upsertMemoryCard
} from '../memory-runtime.mjs';

const sandbox = mkdtempSync(join(tmpdir(), 'ag-memory-test-'));
const globalMemoryFile = join(sandbox, 'data', 'memory', 'global-cards.md');
const projRoot = join(sandbox, 'projects');
const projA = join(projRoot, 'ProjA');
const subB = join(projA, 'SubB');
const projParent = join(projRoot, 'ProjParent');
mkdirSync(subB, { recursive: true });
mkdirSync(projParent, { recursive: true });

try {
  // 1. 80-char single-card limit
  const ok80 = '一'.repeat(MAX_CARD_BODY_CHARS);
  const bad81 = '一'.repeat(MAX_CARD_BODY_CHARS + 1);
  assert.equal(charLen(ok80), 80);
  assert.throws(
    () => upsertMemoryCard({
      filePath: getFolderMemoryFile(projA),
      card: { scope: '.', topic: 'len-check', kind: 'preference', body: bad81 }
    }),
    err => err instanceof MemoryValidationError && err.code === 'CARD_TOO_LONG'
  );
  const r80 = upsertMemoryCard({
    filePath: getFolderMemoryFile(projA),
    card: { scope: '.', topic: 'len-check', kind: 'preference', body: ok80 }
  });
  assert.equal(r80.action, 'added');
  // Clean up test card via supersede so it doesn't clutter preference slot tests
  supersedeMemoryCard({ filePath: getFolderMemoryFile(projA), scope: '.', topic: 'len-check' });

  // 2. Global cards MUST require explicit humanConfirmed: true (reject auto / unconfirmed)
  assert.throws(
    () => upsertMemoryCard({
      filePath: globalMemoryFile,
      card: { scope: 'global', topic: 'secret-rule', kind: 'guardrail', body: '严禁外发敏感凭证' },
      isGlobalTarget: true,
      humanConfirmed: false
    }),
    err => err instanceof MemoryValidationError && err.code === 'GLOBAL_CONFIRM_REQUIRED' && err.httpStatus === 403
  );
  assert.throws(
    () => upsertMemoryCard({
      filePath: globalMemoryFile,
      card: { scope: 'global', topic: 'secret-rule', kind: 'guardrail', body: '严禁外发敏感凭证' },
      isGlobalTarget: true,
      humanConfirmed: true,
      source: 'auto'
    }),
    err => err instanceof MemoryValidationError && err.code === 'GLOBAL_CONFIRM_REQUIRED'
  );
  const g1 = upsertMemoryCard({
    filePath: globalMemoryFile,
    card: { scope: 'global', topic: 'secret-rule', kind: 'guardrail', body: '严禁外发账号凭证与恢复码。' },
    isGlobalTarget: true,
    humanConfirmed: true,
    source: 'human'
  });
  assert.equal(g1.action, 'added');
  upsertMemoryCard({
    filePath: globalMemoryFile,
    card: { scope: 'global', topic: 'reply-style', kind: 'preference', body: '回复简洁直接，流程配 Mermaid。' },
    isGlobalTarget: true,
    humanConfirmed: true,
    source: 'human'
  });

  // 3. Guardrail write validation: child cannot override global or parent guardrail topic; can only add new topic
  const rootGuard = upsertMemoryCard({
    filePath: getFolderMemoryFile(projA),
    card: { scope: '.', topic: 'no-local-patch', kind: 'guardrail', body: '视觉冲突必须全局统一，禁止局部打补丁。' },
    ancestorGuardrails: collectAncestorGuardrails({ globalMemoryFile, ancestorFolderPaths: [], rootProjectPath: projA })
  });
  assert.equal(rootGuard.action, 'added');

  const subAncestors = collectAncestorGuardrails({
    globalMemoryFile,
    ancestorFolderPaths: [projA],
    rootProjectPath: projA
  });
  assert.throws(
    () => upsertMemoryCard({
      filePath: getFolderMemoryFile(subB),
      card: { scope: 'SubB', topic: 'no-local-patch', kind: 'guardrail', body: '子模块允许临时打补丁。' },
      ancestorGuardrails: subAncestors
    }),
    err => err instanceof MemoryValidationError && err.code === 'GUARDRAIL_CONFLICT' && err.httpStatus === 409
  );
  assert.throws(
    () => upsertMemoryCard({
      filePath: getFolderMemoryFile(subB),
      card: { scope: 'SubB', topic: 'secret-rule', kind: 'guardrail', body: '测试环境可以明文打印。' },
      ancestorGuardrails: subAncestors
    }),
    err => err instanceof MemoryValidationError && err.code === 'GUARDRAIL_CONFLICT'
  );
  // Adding a distinct guardrail topic in child succeeds
  const subGuard = upsertMemoryCard({
    filePath: getFolderMemoryFile(subB),
    card: { scope: 'SubB', topic: 'isolated-test', kind: 'guardrail', body: '自动化测试必须使用临时目录隔离。' },
    ancestorGuardrails: subAncestors
  });
  assert.equal(subGuard.action, 'added');

  // 4. (scope, topic) dedupe & reversible supersede (run 3 times -> 1 active, 1 superseded)
  upsertMemoryCard({
    filePath: getFolderMemoryFile(subB),
    card: { scope: 'SubB', topic: 'reply-style', kind: 'preference', body: '子模块先给结论再给代码。' },
    now: 1000
  });
  const dup = upsertMemoryCard({
    filePath: getFolderMemoryFile(subB),
    card: { scope: 'SubB', topic: 'reply-style', kind: 'preference', body: '子模块先给结论再给代码。' },
    now: 2000
  });
  assert.equal(dup.action, 'unchanged');
  const rep = upsertMemoryCard({
    filePath: getFolderMemoryFile(subB),
    card: { scope: 'SubB', topic: 'reply-style', kind: 'preference', body: '子模块先给 diff 再给验证命令。' },
    now: 3000
  });
  assert.equal(rep.action, 'superseded');
  const subCardsAll = readMemoryCardsFile(getFolderMemoryFile(subB), 'SubB');
  const replyHistory = subCardsAll.filter(c => c.topic === 'reply-style');
  assert.equal(replyHistory.filter(c => c.status === 'active').length, 1);
  assert.equal(replyHistory.filter(c => c.status === 'superseded').length, 1);

  // Add 3 more preferences in SubB to verify max-3-cards & <=600-chars cap + nearest override
  upsertMemoryCard({ filePath: getFolderMemoryFile(subB), card: { scope: 'SubB', topic: 'pref-2', kind: 'preference', body: '单测用 node:assert/strict。' }, now: 4000 });
  upsertMemoryCard({ filePath: getFolderMemoryFile(subB), card: { scope: 'SubB', topic: 'pref-3', kind: 'preference', body: '报错直接返回明确 code。' }, now: 5000 });
  upsertMemoryCard({ filePath: getFolderMemoryFile(subB), card: { scope: 'SubB', topic: 'pref-4', kind: 'preference', body: '第四条超出上限不应注入。' }, now: 6000 });

  // 5. Deterministic prompt assembly: Global guardrails -> Project guardrails (pure addition) -> Nearest preferences (<=3 cards / <=600 chars)
  const blocks = buildMemoryCardPromptBlocks({
    globalMemoryFile,
    chain: [
      { path: projA, title: 'ProjA' },
      { path: subB, title: 'SubB' }
    ],
    rootProjectPath: projA
  });
  assert.equal(blocks.length, 1);
  const injected = blocks[0].text;
  const idxGlobal = injected.indexOf('【全局红线');
  const idxProj = injected.indexOf('【项目红线');
  const idxPref = injected.indexOf('【就近口味');
  assert.ok(idxGlobal >= 0 && idxProj > idxGlobal && idxPref > idxProj, '注入顺序必须是 全局红线 -> 项目红线 -> 就近口味');
  assert.ok(injected.includes('secret-rule'), '应包含全局红线');
  assert.ok(injected.includes('no-local-patch') && injected.includes('isolated-test'), '项目红线纯加法，父子红线应同时生效');
  const prefSection = injected.slice(idxPref);
  const prefLines = prefSection.split('\n').filter(l => l.startsWith('- ['));
  assert.equal(prefLines.length, 3, '就近口味最多注入 3 张卡片');
  assert.ok(charLen(prefLines.join('\n')) <= 600, '就近口味合计不得超过 600 字');
  assert.ok(!prefSection.includes('回复简洁直接'), '同 topic 口味应由就近项目覆盖全局');

  // 6. Curation preview diff: added / superseded / kept / suggestedGlobal / blocked
  const preview = buildCurationPreview({
    scope: 'SubB',
    existingCards: readMemoryCardsFile(getFolderMemoryFile(subB), 'SubB'),
    ancestorGuardrails: subAncestors,
    proposals: [
      { topic: 'new-pref', kind: 'preference', body: '新增一条极简偏好。', sourceChatId: 'chat-1' },
      { topic: 'pref-2', kind: 'preference', body: '单测统一走隔离临时目录。', sourceChatId: 'chat-1' },
      { topic: 'global-tone', kind: 'preference', body: '所有回复禁用空话。', suggestGlobal: true, sourceChatId: 'chat-1' },
      { topic: 'no-local-patch', kind: 'guardrail', body: '试图覆盖上级红线', sourceChatId: 'chat-1' },
      { topic: 'too-long', kind: 'preference', body: bad81, sourceChatId: 'chat-1' }
    ]
  });
  assert.equal(preview.summary.added, 1);
  assert.equal(preview.summary.superseded, 1);
  assert.equal(preview.summary.suggestedGlobal, 1);
  assert.equal(preview.summary.blocked, 2);
  assert.ok(preview.blocked.some(b => b.code === 'GUARDRAIL_CONFLICT'));
  assert.ok(preview.blocked.some(b => b.code === 'CARD_TOO_LONG'));

  // 7. Move folder: recompute scope from new root (NOT string replacement) + detect new ancestor guardrail conflict
  upsertMemoryCard({
    filePath: getFolderMemoryFile(projParent),
    card: { scope: '.', topic: 'isolated-test', kind: 'guardrail', body: '父项目已有同名红线。' }
  });
  // Simulate moving ProjA under ProjParent -> ProjParent/ProjA/SubB
  const movedProjA = join(projParent, 'ProjA');
  const movedSubB = join(movedProjA, 'SubB');
  mkdirSync(movedSubB, { recursive: true });
  // Copy existing cards files to moved location
  const copyCards = (srcDir, dstDir, fallback) => {
    const cards = readMemoryCardsFile(getFolderMemoryFile(srcDir), fallback);
    for (const c of cards) {
      if (c.status === 'active') {
        upsertMemoryCard({ filePath: getFolderMemoryFile(dstDir), card: { ...c, scope: fallback } });
      }
    }
  };
  copyCards(projA, movedProjA, '.');
  copyCards(subB, movedSubB, 'SubB');

  const syncRes = recomputeMovedMemoryScopes({
    movedRootDir: movedProjA,
    newRootProjectPath: projParent,
    globalMemoryFile,
    newAncestorPaths: [projParent]
  });
  assert.equal(syncRes.rewrittenFiles.length, 2, '两个层级卡片文件都应按新根重算 scope');
  assert.equal(readMemoryCardsFile(getFolderMemoryFile(movedProjA), 'ProjA')[0].scope, 'ProjA');
  assert.equal(readMemoryCardsFile(getFolderMemoryFile(movedSubB), 'ProjA/SubB')[0].scope, 'ProjA/SubB');
  assert.equal(syncRes.guardrailConflicts.length, 1, '应检测出移动后与新父级红线的 topic 冲突');
  assert.equal(syncRes.guardrailConflicts[0].childCard.topic, 'isolated-test');

  // Also verify promoting a subfolder to root recomputes scope to '.'
  assert.equal(computeScopeForDir(movedSubB, movedSubB), '.');

  // 8. SQLite chat_meta.lastCuratedAt migration & incremental pending filter
  const testDb = new DatabaseSync(join(sandbox, 'test-history.sqlite'));
  testDb.exec(`
    CREATE TABLE chat_meta(
      id TEXT PRIMARY KEY,
      cwd TEXT NOT NULL DEFAULT '',
      updatedAt INTEGER NOT NULL DEFAULT 0,
      messageCount INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO chat_meta(id, cwd, updatedAt, messageCount) VALUES ('c1', '${projA}', 1000, 4);
    INSERT INTO chat_meta(id, cwd, updatedAt, messageCount) VALUES ('c2', '${projA}', 2000, 6);
  `);
  const cols = testDb.prepare('PRAGMA table_info(chat_meta)').all();
  assert.equal(cols.some(c => c.name === 'lastCuratedAt'), false);
  testDb.exec('ALTER TABLE chat_meta ADD COLUMN lastCuratedAt INTEGER NOT NULL DEFAULT 0');
  const markStmt = testDb.prepare('UPDATE chat_meta SET lastCuratedAt = MAX(lastCuratedAt, ?) WHERE id=?');
  const pendingStmt = testDb.prepare('SELECT id FROM chat_meta WHERE messageCount > 0 AND updatedAt > lastCuratedAt ORDER BY id');
  assert.deepEqual(pendingStmt.all().map(r => r.id), ['c1', 'c2']);
  markStmt.run(1000, 'c1');
  assert.deepEqual(pendingStmt.all().map(r => r.id), ['c2']);
  // New message bumps updatedAt -> re-enters pending incrementally
  testDb.prepare('UPDATE chat_meta SET updatedAt = 3000 WHERE id = ?').run('c1');
  assert.deepEqual(pendingStmt.all().map(r => r.id), ['c1', 'c2']);
  testDb.close();

  // 9. LLM response parser MUST reject empty/malformed output instead of silently faking empty proposals
  assert.equal(parseCurationLlmResponse('').ok, false);
  assert.equal(parseCurationLlmResponse('抱歉，模型暂时不可用').ok, false);
  assert.equal(parseCurationLlmResponse('{"foo": 123}').ok, false);
  const validEmpty = parseCurationLlmResponse('{"proposals": []}');
  assert.equal(validEmpty.ok, true);
  assert.deepEqual(validEmpty.proposals, []);

  // 10. buildMemoryCardPromptResult trace + global/project switches + generateAutoTopic
  const autoTopic1 = generateAutoTopic('流程类问题优先画一张简洁 Mermaid 图', 'preference');
  const autoTopic2 = generateAutoTopic('流程类问题优先画一张简洁 Mermaid 图', 'preference');
  assert.equal(autoTopic1, autoTopic2);
  assert.ok(autoTopic1.length > 0 && autoTopic1.length <= 48);

  const traceBoth = buildMemoryCardPromptResult({
    globalMemoryFile,
    chain: [{ path: projA, title: 'ProjA' }],
    rootProjectPath: projA,
    includeGlobal: true,
    includeProject: true
  });
  assert.ok(traceBoth.trace.cards.some(c => c.isGlobal));
  assert.ok(traceBoth.trace.cards.some(c => !c.isGlobal));

  const traceNoGlobal = buildMemoryCardPromptResult({
    globalMemoryFile,
    chain: [{ path: projA, title: 'ProjA' }],
    rootProjectPath: projA,
    includeGlobal: false,
    includeProject: true
  });
  assert.equal(traceNoGlobal.trace.cards.some(c => c.isGlobal), false);
  assert.ok(traceNoGlobal.trace.cards.some(c => !c.isGlobal));

  const traceNoProj = buildMemoryCardPromptResult({
    globalMemoryFile,
    chain: [{ path: projA, title: 'ProjA' }],
    rootProjectPath: projA,
    includeGlobal: true,
    includeProject: false
  });
  assert.equal(traceNoProj.trace.cards.some(c => !c.isGlobal), false);
  assert.ok(traceNoProj.trace.cards.some(c => c.isGlobal));

  const curationPrompt = buildCurationLlmPrompt({ scope: '.', chats: [] });
  assert.ok(curationPrompt.includes('规则写法卫生'), '提炼提示词应强制包含规则写法防污染约束');

  // 11. Precision gate for cross-conversation history retrieval (prevents generic/recency noise)
  assert.equal(extractMemoryQueryText('[子对话分阶段推进 · 第 1/2 阶段]\n之前的问题'), '');
  assert.equal(extractMemoryQueryText('改[资源状态] 第 5 轮 | 上下文 221k / 1049k'), '改');
  assert.equal(shouldRetrieveMemoryHistory('改[资源状态] 第 5 轮', { isFirstTurn: true }), false);
  assert.equal(shouldRetrieveMemoryHistory('感觉有些变复杂了。', { isFirstTurn: false }), false);
  assert.equal(shouldRetrieveMemoryHistory('给我Gemini桌面端的下载地址。', { isFirstTurn: true }), true);
  assert.equal(shouldRetrieveMemoryHistory('之前报错 openChat is not defined 是怎么修的？', { isFirstTurn: false }), true);
  assert.equal(shouldRetrieveMemoryHistory('之前报错 openChat is not defined', { isFirstTurn: false, isCurationChat: true }), false);

  assert.equal(passesMemoryRetrievalGate({ raw: '桌面端下载', primaryTitleLower: '虚拟机', contentScore: 1.8, bestMsgScore: 1.8, snippet: '…桌面…' }), false);
  assert.equal(passesMemoryRetrievalGate({ raw: '桌面端下载', primaryTitleLower: '桌面端下载地址', contentScore: 20, bestMsgScore: 8, snippet: '' }), false);
  assert.equal(passesMemoryRetrievalGate({ raw: 'openchat is not defined', primaryTitleLower: '修复记忆依据抽屉崩溃', contentScore: 18, bestMsgScore: 9.2, snippet: '…openChat is not defined…' }), true);

  console.log('ALL MEMORY RUNTIME TESTS PASSED (11/11)');
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
