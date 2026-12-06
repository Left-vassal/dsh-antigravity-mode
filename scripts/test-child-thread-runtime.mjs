#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  ChildThreadValidationError,
  FOLLOWUP_SOFT_LIMIT_CHARS,
  MAX_CONSECUTIVE_AUTO_PHASES,
  OPENING_SOFT_LIMIT_CHARS,
  applyCompleteThreadPhase,
  applySetThreadPlan,
  buildChildEvent,
  buildDelegatedTurnPrompt,
  charLen,
  cleanAssistantReply,
  computePayloadFingerprint,
  consumePendingAutoAdvance,
  consumePendingFeedback,
  detectMandatoryCheckpoint,
  initThreadPlan,
  isNoOpAckMessage,
  isSensitiveFilePath,
  pauseThreadPlan,
  prepareDelegatedMessage,
  queueThreadFeedback,
  redactSecretsInBrief,
  resumeThreadPlan,
  stripInternalPlanFields,
  summarizeThreadPlan,
  validateFollowupKind,
  validateOpeningText,
  verifyPhaseArtifacts
} from '../child-thread-runtime.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(__dirname);
const sandbox = mkdtempSync(join(tmpdir(), 'ag-child-thread-test-'));
const briefsDir = join(sandbox, 'briefs');

async function runTests() {
  try {
    // 1. Short natural opening passes without creating brief files
    const shortRes = prepareDelegatedMessage({
      text: '帮我新建独立仓库 pixel-parking，先摸底规范和源码结构再定计划。',
      constraints: ['零 npm 依赖', '严禁硬编码私人路径'],
      references: ['/Users/demo/docs/rules.md'],
      chatId: '11111111-1111-1111-1111-111111111111',
      briefsDir,
      isFirstTurn: true
    });
    assert.equal(shortRes.briefFile, null);
    assert.ok(shortRes.text.includes('红线约束：'));
    assert.ok(shortRes.text.includes('参考入口：'));
    assert.equal(existsSync(briefsDir), false);

    // 2. Oversized initialMessage (> 1000 chars) rejected cleanly BEFORE creating briefsDir
    const tooLongInitial = '需求流水账'.repeat(260); // 1300 chars
    assert.ok(charLen(tooLongInitial) > OPENING_SOFT_LIMIT_CHARS);
    assert.throws(
      () =>
        prepareDelegatedMessage({
          text: tooLongInitial,
          chatId: '22222222-2222-2222-2222-222222222222',
          briefsDir,
          isFirstTurn: true
        }),
      (err) => err instanceof ChildThreadValidationError && err.code === 'OPENING_TOO_LONG'
    );
    assert.equal(existsSync(briefsDir), false);

    // 3. Short opening + 5,000-char brief creates 0o600 brief.md with lossless content
    const heavyBrief = '背景原话与详细规格。'.repeat(500); // 5000 chars
    const briefRes = prepareDelegatedMessage({
      text: '请先摸底现有停车场源码并制定独立仓重构计划。',
      brief: heavyBrief,
      constraints: ['不改原生数据库'],
      references: ['/tmp/src/a.mjs'],
      chatId: '33333333-3333-3333-3333-333333333333',
      briefsDir,
      isFirstTurn: true
    });
    assert.ok(briefRes.briefFile);
    assert.equal(briefRes.text, '请先摸底现有停车场源码并制定独立仓重构计划。');
    assert.equal(existsSync(briefRes.briefFile), true);
    const savedBrief = readFileSync(briefRes.briefFile, 'utf8');
    assert.ok(savedBrief.includes(heavyBrief));
    assert.ok(savedBrief.includes('不改原生数据库'));
    assert.ok(savedBrief.includes('/tmp/src/a.mjs'));
    const modeBits = statSync(briefRes.briefFile).mode & 0o777;
    assert.equal(modeBits, 0o600);

    // 4. Follow-up message guard (<= 1200 allowed, > 1200 rejected)
    assert.equal(validateOpeningText('补'.repeat(FOLLOWUP_SOFT_LIMIT_CHARS), { isFirstTurn: false }).length, FOLLOWUP_SOFT_LIMIT_CHARS);
    assert.throws(
      () => validateOpeningText('补'.repeat(FOLLOWUP_SOFT_LIMIT_CHARS + 1), { isFirstTurn: false }),
      (err) => err instanceof ChildThreadValidationError && err.code === 'OPENING_TOO_LONG'
    );

    // 5. Mandatory checkpoint detector for publish & visual/copy phases
    assert.equal(detectMandatoryCheckpoint({ title: '建仓库并推送 GitHub Release', goal: 'gh release create v1.0.0' }).forced, true);
    assert.equal(detectMandatoryCheckpoint({ title: '生成官网像素配图与首页文案', goal: '调用生图并改写 README' }).forced, true);
    assert.equal(detectMandatoryCheckpoint({ title: '搭建核心适配层', goal: '完成只读数据库读取与单测' }).forced, false);

    // 6. Full 方案 A lifecycle: needs_plan -> set_thread_plan -> auto Phase 1 -> complete P1 -> auto Phase 2 (checkpoint) -> pause -> resume -> Phase 3 -> completed
    let plan = initThreadPlan({ mode: 'phased_auto', goal: '打造独立仓库', briefFile: briefRes.briefFile });
    assert.equal(plan.status, 'needs_plan');
    assert.equal(plan.autoAdvance, true);

    plan = applySetThreadPlan(plan, {
      phases: [
        { id: 'P1', title: '搭核心底座', goal: '实现引擎并跑通单测', checkpoint: false },
        { id: 'P2', title: '生图与官网文案', goal: '先做好首屏文案与配图看效果', checkpoint: false }, // auto-forced checkpoint!
        { id: 'P3', title: '创建仓库并发布', goal: 'git push 并发 Release', checkpoint: false } // auto-forced checkpoint!
      ]
    });
    assert.equal(plan.status, 'running');
    assert.equal(plan.phases[1].checkpoint, true);
    assert.equal(plan.phases[1].checkpointAutoForced, true);
    assert.equal(plan.phases[2].checkpoint, true);
    assert.equal(stripInternalPlanFields(plan)._pendingAutoAdvancePhaseId, undefined);

    const adv1 = consumePendingAutoAdvance(plan);
    assert.equal(adv1.queued, true);
    assert.equal(adv1.phase.id, 'P1');
    assert.equal(adv1.queueItem.meta.autoPhaseId, 'P1');

    // Complete P1 (non-checkpoint) -> auto-queues P2
    plan = applyCompleteThreadPhase(plan, { phaseId: 'P1', summary: '完成底座并过单测', artifacts: ['src/engine.mjs'] });
    assert.equal(plan.status, 'running');
    assert.equal(plan.activePhaseId, 'P2');
    const adv2 = consumePendingAutoAdvance(plan);
    assert.equal(adv2.queued, true);
    assert.equal(adv2.phase.id, 'P2');

    // Complete P2 (mandatory checkpoint!) -> MUST pause in awaiting_review and NOT auto-advance
    plan = applyCompleteThreadPhase(plan, { phaseId: 'P2', summary: '已出 2 张配图和首页草稿' });
    assert.equal(plan.status, 'awaiting_review');
    assert.equal(plan.awaitingPhaseId, 'P2');
    const advBlocked = consumePendingAutoAdvance(plan);
    assert.equal(advBlocked.queued, false);

    // 7. Dynamic replan preserves done phases and replaces pending phases
    plan = applySetThreadPlan(plan, {
      phases: [
        { id: 'P3', title: '根据反馈微调配图后发布', goal: '重画配图再推送', checkpoint: true }
      ]
    });
    assert.equal(plan.phases.length, 3);
    assert.equal(plan.phases[0].status, 'done');
    assert.equal(plan.phases[1].status, 'done');
    assert.equal(plan.phases[2].id, 'P3');

    // Resume P3 and complete
    const resumed = resumeThreadPlan(plan, { note: '先把跨线小车重画再推送' });
    assert.equal(resumed.phase.id, 'P3');
    assert.ok(resumed.queueItem.text.includes('先把跨线小车重画再推送'));
    plan = applyCompleteThreadPhase(plan, { phaseId: 'P3', summary: '全部完成并发布' });
    assert.equal(plan.status, 'completed');

    // 8. needsReview: true pauses even a non-checkpoint phase
    let revPlan = initThreadPlan({ mode: 'phased_auto', goal: '测试中途请示' });
    revPlan = applySetThreadPlan(revPlan, {
      phases: [
        { id: 'S1', title: '调研接口', goal: '读取代码结构', checkpoint: false },
        { id: 'S2', title: '改写逻辑', goal: '实现新模块', checkpoint: false }
      ]
    });
    consumePendingAutoAdvance(revPlan);
    revPlan = applyCompleteThreadPhase(revPlan, {
      phaseId: 'S1',
      summary: '发现两种写法差异较大',
      needsReview: true,
      reviewNote: '请先拍板走路径 1 还是路径 2'
    });
    assert.equal(revPlan.status, 'awaiting_review');
    assert.ok(revPlan.awaitingReason.includes('路径 1'));

    // 9. MAX_CONSECUTIVE_AUTO_PHASES safety cap
    let capPlan = initThreadPlan({ mode: 'phased_auto', goal: '连跑上限保护' });
    capPlan = applySetThreadPlan(capPlan, {
      phases: [
        { id: 'C1', title: '步骤一', goal: '做一', checkpoint: false },
        { id: 'C2', title: '步骤二', goal: '做二', checkpoint: false }
      ]
    });
    capPlan.autoStreak = MAX_CONSECUTIVE_AUTO_PHASES;
    const capped = consumePendingAutoAdvance(capPlan);
    assert.equal(capped.queued, false);
    assert.equal(capped.capped, true);
    assert.equal(capPlan.status, 'awaiting_review');

    // 10. plan_first pauses after Turn 0; quick returns null; pauseThreadPlan pauses cleanly
    let pfPlan = initThreadPlan({ mode: 'plan_first', goal: '先审计划' });
    pfPlan = applySetThreadPlan(pfPlan, {
      phases: [{ id: 'A1', title: '分析需求', goal: '整理重点', checkpoint: false }]
    });
    assert.equal(pfPlan.status, 'awaiting_review');
    assert.equal(pfPlan.autoAdvance, false);
    assert.equal(initThreadPlan({ mode: 'quick', goal: '快问快答' }), null);

    let pauseTest = initThreadPlan({ mode: 'phased_auto', goal: '暂停测试' });
    pauseTest = applySetThreadPlan(pauseTest, { phases: [{ id: 'X1', title: '摸底', goal: '看代码', checkpoint: false }] });
    pauseThreadPlan(pauseTest);
    assert.equal(pauseTest.status, 'paused');
    assert.equal(pauseTest.autoAdvance, false);

    // 10b. Reroute bypasses length guard & applySetThreadPlan handles null + quick mode cleanly
    const longUserReroute = '用户长原话'.repeat(400); // 2000 chars
    const rerouteRes = prepareDelegatedMessage({
      text: longUserReroute,
      chatId: '44444444-4444-4444-4444-444444444444',
      briefsDir,
      isFirstTurn: false,
      bypassLengthGuard: true
    });
    assert.equal(rerouteRes.text, longUserReroute);
    assert.equal(rerouteRes.briefFile, null);

    const nullQuickPlan = applySetThreadPlan(null, {
      mode: 'quick',
      phases: [{ title: 'T', goal: 'G' }]
    });
    assert.equal(nullQuickPlan.phases.length, 1);
    assert.equal(nullQuickPlan.mode, 'phased_auto');

    // 11. buildDelegatedTurnPrompt & summarizeThreadPlan
    const turn0Prompt = buildDelegatedTurnPrompt({
      chat: { threadPlan: initThreadPlan({ mode: 'phased_auto', goal: '测试', briefFile: briefRes.briefFile }) },
      item: { text: '先摸底并定计划', meta: { fromChatId: 'p1', fromChatTitle: '父对话', briefFile: briefRes.briefFile } }
    });
    assert.ok(turn0Prompt.includes('子对话自主规划协议'));
    assert.ok(turn0Prompt.includes('正常自然回复用户'));
    assert.ok(turn0Prompt.includes(briefRes.briefFile));

    const phasePrompt = buildDelegatedTurnPrompt({
      chat: { threadPlan: revPlan },
      item: { text: '推进阶段', meta: { autoPhaseId: 'S2', autoPhaseIndex: 2, autoPhaseTotal: 2 } }
    });
    assert.ok(phasePrompt.includes('本轮唯一聚焦阶段'));
    assert.ok(phasePrompt.includes('complete_thread_phase'));
    assert.ok(phasePrompt.includes('自然人话表达'));
    assert.ok(phasePrompt.includes('严禁出现任何代码变量名'));

    const ongoingPrompt = buildDelegatedTurnPrompt({
      chat: { threadPlan: revPlan },
      item: { text: '顺便把按钮改清晰些', meta: { fromChatId: 'p1', fromChatTitle: '父对话' } }
    });
    assert.ok(ongoingPrompt.includes('正文正常自然回复'));
    assert.ok(ongoingPrompt.includes('严禁写代码变量名或文件路径'));

    const summary = summarizeThreadPlan(plan);
    assert.equal(summary.completedCount, 3);
    assert.equal(summary.totalCount, 3);
    assert.equal(summary.status, 'completed');

    // 12. Gem #1: Mid-run feedback buffer halts blind auto-advance & injects into next turn
    let fbPlan = initThreadPlan({ mode: 'phased_auto', goal: '运行中收反馈' });
    fbPlan = applySetThreadPlan(fbPlan, {
      phases: [
        { id: 'F1', title: '搭框架', goal: '建基础结构', checkpoint: false },
        { id: 'F2', title: '写界面', goal: '写页面交互', checkpoint: false }
      ]
    });
    consumePendingAutoAdvance(fbPlan);
    const queuedFb = queueThreadFeedback(fbPlan, { text: '顺便把按钮改用像素边框', source: 'human' });
    assert.ok(queuedFb.id);
    assert.equal(fbPlan.pendingFeedback.length, 1);
    fbPlan = applyCompleteThreadPhase(fbPlan, { phaseId: 'F1', summary: '框架搭好了' });
    assert.equal(fbPlan.status, 'awaiting_review');
    assert.ok(fbPlan.awaitingReason.includes('1 条新反馈'));
    assert.equal(consumePendingAutoAdvance(fbPlan).queued, false);
    const resumedFb = resumeThreadPlan(fbPlan);
    assert.equal(resumedFb.digestedFeedback.length, 1);
    assert.equal(fbPlan.pendingFeedback.length, 0);
    const fbPrompt = buildDelegatedTurnPrompt({ chat: { threadPlan: fbPlan }, item: resumedFb.queueItem });
    assert.ok(fbPrompt.includes('顺便把按钮改用像素边框'));
    assert.ok(fbPrompt.includes('运行期间收到的新反馈'));

    // 13. Gem #2: Real artifact verification + acceptanceStatus transition
    const realArtifactPath = join(sandbox, 'deliverable.txt');
    writeFileSync(realArtifactPath, 'ok', 'utf8');
    const verifiedCheck = verifyPhaseArtifacts(['deliverable.txt', 'https://example.com/docs'], { cwd: sandbox });
    assert.equal(verifiedCheck.allLocalVerified, true);
    assert.equal(verifiedCheck.verifiedArtifacts[0].kind, 'file');
    assert.equal(verifiedCheck.verifiedArtifacts[1].kind, 'url');

    let artPlan = initThreadPlan({ mode: 'phased_auto', goal: '产物核验' });
    artPlan = applySetThreadPlan(artPlan, {
      phases: [
        { id: 'R1', title: '产出文件', goal: '写 deliverable.txt', checkpoint: true },
        { id: 'R2', title: '收尾', goal: '完成收尾', checkpoint: false }
      ]
    });
    consumePendingAutoAdvance(artPlan);
    assert.throws(
      () =>
        applyCompleteThreadPhase(artPlan, {
          phaseId: 'R1',
          summary: '声称写了文件',
          artifacts: ['not-exist.txt'],
          cwd: sandbox
        }),
      (err) => err instanceof ChildThreadValidationError && err.code === 'ARTIFACT_NOT_FOUND'
    );
    artPlan = applyCompleteThreadPhase(artPlan, {
      phaseId: 'R1',
      summary: '真实落盘 deliverable.txt',
      artifacts: ['deliverable.txt'],
      cwd: sandbox
    });
    assert.equal(artPlan.phases[0].acceptanceStatus, 'reported');
    assert.equal(artPlan.phases[0].artifactChecks[0].verified, true);
    resumeThreadPlan(artPlan);
    assert.equal(artPlan.phases[0].acceptanceStatus, 'accepted');

    // 14. Gem #3 & #4: Idempotency fingerprint invariance, no-op ack block, followupKind guard
    const fp1 = computePayloadFingerprint({ b: 2, a: 1, idempotencyKey: 'k1', nested: { y: 2, x: 1 } });
    const fp2 = computePayloadFingerprint({ a: 1, b: 2, idempotencyKey: 'k2', nested: { x: 1, y: 2 } });
    assert.equal(fp1, fp2);
    assert.equal(isNoOpAckMessage('收到！'), true);
    assert.equal(isNoOpAckMessage('正在处理...'), true);
    assert.equal(isNoOpAckMessage('OK'), true);
    assert.equal(isNoOpAckMessage('收到，但我发现第2章图片跨格了请重画'), false);
    assert.equal(validateFollowupKind('context'), 'context');
    assert.throws(
      () => validateFollowupKind('new_task'),
      (err) => err instanceof ChildThreadValidationError && err.code === 'NEW_TASK_REQUIRES_NEW_THREAD'
    );

    // 15. Gem #5: Quiet child event builder deterministic dedup hash
    const childSnap = {
      id: 'c-1',
      title: '子任务',
      createdBy: 'ai',
      parentChatId: 'p-1',
      threadPlan: artPlan
    };
    const evA = buildChildEvent({ parentChatId: 'p-1', childChat: childSnap, kind: 'awaiting_review', phaseId: 'R1' });
    const evB = buildChildEvent({ parentChatId: 'p-1', childChat: childSnap, kind: 'awaiting_review', phaseId: 'R1' });
    assert.equal(evA.versionHash, evB.versionHash);
    const evC = buildChildEvent({ parentChatId: 'p-1', childChat: childSnap, kind: 'completed', phaseId: 'R2', summary: 'done' });
    assert.notEqual(evA.versionHash, evC.versionHash);

    // 16. Gem #6: Sensitive path blocker, secret redaction BEFORE brief.md write, and cleanAssistantReply
    assert.equal(isSensitiveFilePath('/Users/demo/project/.env'), true);
    assert.equal(isSensitiveFilePath('/Users/demo/.ssh/id_rsa'), true);
    assert.equal(isSensitiveFilePath('/Users/demo/github-recovery-codes.txt'), true);
    assert.equal(isSensitiveFilePath('/Users/demo/project/src/server.mjs'), false);
    assert.throws(
      () =>
        prepareDelegatedMessage({
          text: '读取项目配置并排查问题。',
          references: ['/Users/demo/project/.env.local'],
          chatId: '55555555-5555-5555-5555-555555555555',
          briefsDir
        }),
      (err) => err instanceof ChildThreadValidationError && err.code === 'SENSITIVE_REFERENCE_BLOCKED'
    );

    const fakeSecret = 'sk-' + 'proj-TestSecretToken1234567890abcdef';
    const fakeGhToken = 'ghp_' + 'AbCdEfGhIjKlMnOpQrStUvWxYz123456';
    const redactedBriefRes = prepareDelegatedMessage({
      text: '排查认证流程问题，详情见 brief。',
      brief: `附带测试片段：\nkey=${fakeSecret}\ntoken=${fakeGhToken}\n`,
      chatId: '66666666-6666-6666-6666-666666666666',
      briefsDir
    });
    assert.equal(redactedBriefRes.redactedCount, 2);
    const briefOnDisk = readFileSync(redactedBriefRes.briefFile, 'utf8');
    assert.equal(briefOnDisk.includes(fakeSecret), false);
    assert.equal(briefOnDisk.includes(fakeGhToken), false);
    assert.ok(briefOnDisk.includes('[已自动脱敏 · OpenAI/AnthropicKey]'));
    assert.ok(briefOnDisk.includes('[已自动脱敏 · GitHubToken]'));
    assert.equal(redactSecretsInBrief('普通内容').redactedCount, 0);

    const messyReply = '这是完整设计说明。\n\n```js\nconst a = 1;\n```\n\n如果你需要，我可以帮你整理成 Markdown 表格？';
    assert.equal(cleanAssistantReply(messyReply), '这是完整设计说明。\n\n```js\nconst a = 1;\n```');
    const keptQuestion = '方案已完成初稿。\n\n如果你需要继续发布，请先确认是否允许覆盖线上仓库？';
    assert.equal(cleanAssistantReply(keptQuestion), keptQuestion);

    // 17. MCP stdio JSON-RPC handshake + client-side validation BEFORE API call
    await testMcpStdio();

    // 18. Archived child threads never keep parent unackedChildEvents badge
    {
      const db = new DatabaseSync(':memory:');
      db.exec(`
        CREATE TABLE chat_meta(id TEXT PRIMARY KEY, archived INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE child_events(id TEXT PRIMARY KEY, parentChatId TEXT NOT NULL, childChatId TEXT NOT NULL, kind TEXT NOT NULL, ackedAt INTEGER NOT NULL DEFAULT 0);
      `);
      const countStmt = db.prepare(
        'SELECT ce.parentChatId, COUNT(*) AS cnt FROM child_events ce LEFT JOIN chat_meta cm ON cm.id = ce.childChatId WHERE ce.ackedAt=0 AND COALESCE(cm.archived, 0)=0 GROUP BY ce.parentChatId'
      );
      const listStmt = db.prepare(
        'SELECT ce.id FROM child_events ce LEFT JOIN chat_meta cm ON cm.id = ce.childChatId WHERE ce.parentChatId=? AND ce.ackedAt=0 AND COALESCE(cm.archived, 0)=0'
      );
      const ackByChildStmt = db.prepare('UPDATE child_events SET ackedAt=? WHERE childChatId=? AND ackedAt=0');

      db.prepare('INSERT INTO chat_meta(id, archived) VALUES (?, ?)').run('parent-1', 0);
      db.prepare('INSERT INTO chat_meta(id, archived) VALUES (?, ?)').run('child-1', 0);
      db.prepare('INSERT INTO child_events(id, parentChatId, childChatId, kind, ackedAt) VALUES (?, ?, ?, ?, 0)').run(
        'ev-1',
        'parent-1',
        'child-1',
        'completed'
      );
      assert.equal(countStmt.all()[0]?.cnt, 1);
      assert.equal(listStmt.all('parent-1').length, 1);

      // Even before acking, archiving the child excludes it from unacked count & list
      db.prepare('UPDATE chat_meta SET archived=1 WHERE id=?').run('child-1');
      assert.equal(countStmt.all().length, 0);
      assert.equal(listStmt.all('parent-1').length, 0);

      // And ackChildEventsByChildStmt also permanently marks the rows acked
      db.prepare('UPDATE chat_meta SET archived=0 WHERE id=?').run('child-1');
      ackByChildStmt.run(Date.now(), 'child-1');
      assert.equal(countStmt.all().length, 0);
      db.close();
    }

    console.log('child-thread-runtime tests passed: 18/18');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

function createMcpClient(mcpPath, extraEnv = {}) {
  const child = spawn(process.execPath, [mcpPath], {
    env: {
      ...process.env,
      WORKBENCH_API_URL: 'http://127.0.0.1:9',
      WORKBENCH_API_KEY: 'test-key',
      WORKBENCH_CHAT_ID: 'parent-test-id',
      WORKBENCH_CHAT_CWD: rootDir,
      ...extraEnv
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const responses = new Map();
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const parsed = JSON.parse(line);
      if (parsed.id !== undefined) responses.set(parsed.id, parsed);
    }
  });
  const rpc = (id, method, params = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}`)), 5000);
      const check = setInterval(() => {
        if (responses.has(id)) {
          clearTimeout(timer);
          clearInterval(check);
          resolve(responses.get(id));
        }
      }, 20);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  return { child, rpc };
}

async function testMcpStdio() {
  const mcpPath = join(rootDir, 'workbench-chats-mcp.mjs');
  const { child, rpc } = createMcpClient(mcpPath);

  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
    assert.equal(init.result.serverInfo.name, 'workbench-chats');

    const listed = await rpc(2, 'tools/list');
    const toolNames = listed.result.tools.map((t) => t.name);
    for (const expected of ['create_thread', 'send_message_to_thread', 'set_thread_plan', 'complete_thread_phase', 'list_child_events']) {
      assert.ok(toolNames.includes(expected), `Missing MCP tool ${expected}`);
    }
    const createTool = listed.result.tools.find((t) => t.name === 'create_thread');
    assert.ok(createTool.inputSchema.properties.brief);
    assert.ok(createTool.inputSchema.properties.mode);
    assert.ok(createTool.inputSchema.properties.idempotencyKey);
    const sendTool = listed.result.tools.find((t) => t.name === 'send_message_to_thread');
    assert.ok(sendTool.inputSchema.properties.idempotencyKey);
    assert.ok(sendTool.inputSchema.properties.followupKind);

    // Oversized initialMessage must fail cleanly via local pre-validation (no HTTP call to closed port 9)
    const rejected = await rpc(3, 'tools/call', {
      name: 'create_thread',
      arguments: {
        title: '超长拦截测试',
        initialMessage: '废话'.repeat(700)
      }
    });
    assert.equal(rejected.result.isError, true);
    const errMsg = rejected.result.content[0].text;
    assert.ok(errMsg.includes('超过 1000 字保护上限'), `Unexpected MCP error: ${errMsg}`);
    assert.ok(errMsg.includes('brief'), 'Error guidance should mention brief parameter');

    // No-op ack blocked locally before API call
    const ackBlocked = await rpc(4, 'tools/call', {
      name: 'send_message_to_thread',
      arguments: { threadId: 'child-1', message: '收到' }
    });
    assert.equal(ackBlocked.result.isError, true);
    assert.ok(ackBlocked.result.content[0].text.includes('纯确认回执'));

    // new_task followupKind blocked locally before API call
    const newTaskBlocked = await rpc(5, 'tools/call', {
      name: 'send_message_to_thread',
      arguments: { threadId: 'child-1', message: '改做一个全新网站', followupKind: 'new_task' }
    });
    assert.equal(newTaskBlocked.result.isError, true);
    assert.ok(newTaskBlocked.result.content[0].text.includes('create_thread'));

    // Sensitive reference blocked locally before API call
    const refBlocked = await rpc(6, 'tools/call', {
      name: 'create_thread',
      arguments: { title: '敏感文件测试', initialMessage: '看看配置', references: ['/tmp/.env'] }
    });
    assert.equal(refBlocked.result.isError, true);
    assert.ok(refBlocked.result.content[0].text.includes('敏感凭证或私钥'));
  } finally {
    child.kill();
  }

  // 17b. Normal-role MCP isolation MUST hide curation/memory tools & reject direct calls
  const curationTools = ['list_pending_memory_threads', 'list_memory_cards', 'save_memory_card', 'preview_memory_curation', 'apply_memory_curation'];
  const normalClient = createMcpClient(mcpPath, { WORKBENCH_CHAT_ID: 'normal-test-id', WORKBENCH_CHAT_ROLE: 'normal' });
  try {
    await normalClient.rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
    const normalListed = await normalClient.rpc(2, 'tools/list');
    const normalToolNames = normalListed.result.tools.map((t) => t.name);
    for (const allowed of ['list_threads', 'create_thread', 'reroute_mistaken_turn']) {
      assert.ok(normalToolNames.includes(allowed), `Normal role missing ${allowed}`);
    }
    for (const hidden of curationTools) {
      assert.equal(normalToolNames.includes(hidden), false, `Normal role MUST hide ${hidden}`);
    }
    const blockedCall = await normalClient.rpc(3, 'tools/call', {
      name: 'save_memory_card',
      arguments: { topic: 'leak', kind: 'preference', body: 'test' }
    });
    assert.equal(blockedCall.result.isError, true);
    assert.ok(blockedCall.result.content[0].text.includes('普通对话不开放记忆卡片与规则整理工具'));
  } finally {
    normalClient.child.kill();
  }

  // 17c. Curation-role MCP MUST expose all curation/memory tools
  const curationClient = createMcpClient(mcpPath, { WORKBENCH_CHAT_ID: 'curation-test-id', WORKBENCH_CHAT_ROLE: 'curation' });
  try {
    await curationClient.rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
    const curationListed = await curationClient.rpc(2, 'tools/list');
    const curationNames = curationListed.result.tools.map((t) => t.name);
    for (const toolName of curationTools) {
      assert.ok(curationNames.includes(toolName), `Curation role missing ${toolName}`);
    }
  } finally {
    curationClient.child.kill();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
