import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assembleGeminiBridgePrompt,
  buildBridgeContextDigest,
  fetchBridgeHealth,
  fetchBridgeModels,
  fetchBridgeQuota,
  normalizeBridgeQuota,
  releaseBridgeTask,
  runBridgeTurn
} from '../gemini-bridge-runtime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.dirname(__dirname);
const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-gemini-bridge-')));
const dataDir = path.join(tmpDir, 'data');
const projectsDir = path.join(tmpDir, 'projects');
const mockScript = path.join(tmpDir, 'mock_bridge.py');
const logFile = path.join(tmpDir, 'calls.jsonl');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(projectsDir, { recursive: true });

fs.writeFileSync(mockScript, `#!/usr/bin/env python3
import json, os, sys

log_path = ${JSON.stringify(logFile)}
state_path = ${JSON.stringify(path.join(tmpDir, 'state.json'))}

def load_state():
    if os.path.exists(state_path):
        with open(state_path, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {'polls': 0}

def save_state(st):
    with open(state_path, 'w', encoding='utf-8') as f:
        json.dump(st, f)

for line in sys.stdin:
    if not line.strip():
        continue
    msg = json.loads(line)
    mid = msg.get('id')
    method = msg.get('method')
    params = msg.get('params') or {}
    if method == 'initialize':
        print(json.dumps({'jsonrpc': '2.0', 'id': mid, 'result': {'protocolVersion': '2025-11-25', 'capabilities': {'tools': {}}}}), flush=True)
    elif method == 'tools/call':
        name = params.get('name')
        args = params.get('arguments') or {}
        with open(log_path, 'a', encoding='utf-8') as lf:
            lf.write(json.dumps({'name': name, 'args': args}, ensure_ascii=False) + '\\n')
        if name == 'gemini_health':
            out = {'status': 'ready', 'keyboard_events': True}
        elif name == 'gemini_get_weekly_quota':
            out = {
                'status': 'ready',
                'remaining_percent': 88,
                'used_percent': 12,
                'reset_display': '12月 9 17:20',
                'five_hour': {'status': 'ready', 'remaining_percent': 92, 'used_percent': 8, 'reset_display': '19:20'},
                'weekly': {'status': 'ready', 'remaining_percent': 88, 'used_percent': 12, 'reset_display': '12月 9 17:20'}
            }
        elif name == 'gemini_list_models':
            if args.get('mode') == 'task':
                out = {
                    'status': 'model_menu_unrecognized',
                    'detail': "Gemini's model rotation could not be verified."
                }
            else:
                out = {
                    'status': 'ready',
                    'mode': args.get('mode', 'chat'),
                    'selected': 'Gemini 3 Pro',
                    'models': [
                        {'label': 'Gemini 3 Flash', 'available': True, 'selected': False},
                        {'label': 'Gemini 3 Pro', 'available': True, 'selected': True}
                    ]
                }
        elif name == 'gemini_submit_chat':
            st = load_state()
            st['polls'] = 0
            save_state(st)
            out = {'status': 'running', 'task_id': args.get('task_id')}
        elif name == 'gemini_submit_task':
            out = {'status': 'completed', 'task_id': args.get('task_id'), 'reply': '任务目录分析完成'}
        elif name == 'gemini_get_result':
            st = load_state()
            st['polls'] += 1
            save_state(st)
            if st['polls'] >= 1:
                out = {'status': 'completed', 'task_id': args.get('task_id'), 'reply': '来自 Gemini 桌面端的回复'}
            else:
                out = {'status': 'running', 'phase': 'generating'}
        elif name == 'gemini_release':
            out = {'status': 'released', 'task_id': args.get('task_id')}
        else:
            out = {'status': 'unknown'}
        print(json.dumps({'jsonrpc': '2.0', 'id': mid, 'result': {'content': [{'type': 'text', 'text': json.dumps(out, ensure_ascii=False)}], 'isError': False}}), flush=True)
`, { mode: 0o755 });

process.env.WORKBENCH_GEMINI_BRIDGE_SCRIPT = mockScript;
process.env.WORKBENCH_GEMINI_BRIDGE_APP = tmpDir;

async function startIsolatedServer() {
  const mcpConfigPath = path.join(tmpDir, 'mcp_config.json');
  fs.writeFileSync(mcpConfigPath, JSON.stringify({
    mcpServers: {
      'gemini-desktop': { command: '/usr/bin/python3', args: [mockScript], disabled: false }
    }
  }), 'utf8');
  const child = spawn(process.execPath, [path.join(rootDir, 'server.mjs')], {
    cwd: rootDir,
    env: {
      ...process.env,
      WORKBENCH_DATA: dataDir,
      WORKBENCH_PROJECTS: projectsDir,
      WORKBENCH_MCP_CONFIG: mcpConfigPath,
      WORKBENCH_GEMINI_BRIDGE_SCRIPT: mockScript,
      WORKBENCH_GEMINI_BRIDGE_APP: tmpDir
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let stdoutBuf = '';
  let stderrBuf = '';
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server startup timeout:\n${stderrBuf}`)), 15000);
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
    child.stderr.on('data', (chunk) => { stderrBuf += chunk.toString('utf8'); });
    child.once('exit', (code, sig) => {
      clearTimeout(timer);
      reject(new Error(`server exited early (${code ?? sig}):\n${stderrBuf}`));
    });
  });
  return { child, baseUrl: new URL(ready.url).origin, token: ready.token };
}

let serverHandle = null;
try {
  // 1. Unit tests on gemini-bridge-runtime
  const qNorm = normalizeBridgeQuota({
    status: 'ready',
    five_hour: { status: 'ready', remaining_percent: 95, used_percent: 5, reset_display: '20:00' },
    weekly: { status: 'ready', remaining_percent: 98, used_percent: 2, reset_display: '12月 9 17:20' }
  });
  assert.equal(qNorm.fiveHour.remainingPercent, 95);
  assert.equal(qNorm.weekly.remainingPercent, 98);

  const health = await fetchBridgeHealth();
  assert.equal(health.status, 'ready');

  const quota = await fetchBridgeQuota();
  assert.equal(quota.status, 'ready');
  assert.equal(quota.fiveHour.remainingPercent, 92);
  assert.equal(quota.weekly.remainingPercent, 88);

  const modelsRes = await fetchBridgeModels('chat');
  assert.equal(modelsRes.selected, 'Gemini 3 Pro');
  assert.equal(modelsRes.models.length, 2);

  const polls = [];
  const turn1 = await runBridgeTurn({
    taskId: 'wb_test_1',
    message: '你好 Gemini',
    mode: 'chat',
    model: 'Gemini 3 Pro',
    onPoll: (p) => polls.push(p)
  });
  assert.equal(turn1.status, 'completed');
  assert.equal(turn1.reply, '来自 Gemini 桌面端的回复');
  assert.ok(polls.length >= 1);

  const turn2 = await runBridgeTurn({
    taskId: 'wb_test_2',
    message: '继续看当前目录',
    mode: 'task',
    directory: tmpDir,
    continueFromTaskId: 'wb_test_1'
  });
  assert.equal(turn2.reply, '任务目录分析完成');

  const digest = buildBridgeContextDigest({
    title: '测试话题',
    messages: [{ role: 'user', text: '旧问题' }, { role: 'assistant', text: '旧回答' }]
  });
  assert.match(digest, /测试话题/);

  const assembled = assembleGeminiBridgePrompt({
    promptBlocks: [
      { type: 'text', text: '[资源状态] skip me' },
      { type: 'text', text: '【记忆卡片】永远先写大白话结论' }
    ],
    projectAgentsText: '# 项目红线\n禁止硬编码密钥',
    historyText: '用户：之前的目标\n助手：之前的结论',
    userText: '继续写下一步',
    maxChars: 14500
  });
  assert.match(assembled, /永远先写大白话结论/);
  assert.match(assembled, /禁止硬编码密钥/);
  assert.match(assembled, /之前的目标/);
  assert.match(assembled, /继续写下一步/);
  assert.ok(!assembled.includes('[资源状态]'));

  const rel = await releaseBridgeTask('wb_test_1');
  assert.equal(rel.status, 'released');

  // 2. End-to-end HTTP routes + direct turn routing on isolated server.mjs
  serverHandle = await startIsolatedServer();
  const { baseUrl, token } = serverHandle;
  const api = async (p, { method = 'GET', body } = {}) => {
    const r = await fetch(`${baseUrl}/api/${p}`, {
      method,
      headers: { 'x-workbench-key': token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    return { status: r.status, data: await r.json() };
  };

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /id="gemini-direct-chip"/);
  assert.match(html, /id="quota-dock-btn"/);

  const uiJsRes = await fetch(`${baseUrl}/ui.js`);
  assert.equal(uiJsRes.status, 200);
  const uiCssRes = await fetch(`${baseUrl}/ui.css`);
  assert.equal(uiCssRes.status, 200);

  const st0 = await api('gemini-bridge/status');
  assert.equal(st0.status, 200);
  assert.equal(st0.data.installed, true);

  const stQuota = await api('gemini-bridge/quota', { method: 'POST', body: {} });
  assert.equal(stQuota.status, 200);
  assert.equal(stQuota.data.quota.fiveHour.remainingPercent, 92);
  assert.equal(stQuota.data.quota.weekly.remainingPercent, 88);

  const stModels = await api('gemini-bridge/models', { method: 'POST', body: { mode: 'chat' } });
  assert.equal(stModels.status, 200);
  assert.equal(stModels.data.modelsByMode.chat.models.length, 2);
  assert.equal(stModels.data.modelsByMode.chat.error, '');

  const stModelsErr = await api('gemini-bridge/models', { method: 'POST', body: { mode: 'task' } });
  assert.equal(stModelsErr.status, 200);
  assert.match(stModelsErr.data.modelsByMode.task.error, /model rotation could not be verified/);

  const created = await api('chats', { method: 'POST', body: { cwd: projectsDir } });
  assert.equal(created.status, 201);
  const chatId = created.data.id || created.data.chat?.id;
  assert.ok(chatId);
  fs.writeFileSync(path.join(projectsDir, 'AGENTS.md'), '# 测试项目规则\n必守大白话结论', 'utf8');

  const toggleRes = await api(`chats/${chatId}/gemini-direct`, {
    method: 'POST',
    body: { enabled: true, mode: 'chat', model: 'Gemini 3 Pro' }
  });
  assert.equal(toggleRes.status, 200);
  assert.equal(toggleRes.data.geminiDirect.enabled, true);

  const sendRes = await api(`chats/${chatId}/send`, {
    method: 'POST',
    body: { text: '用 Gemini 桌面端算力测试', background: true }
  });
  assert.equal(sendRes.status, 202);

  let snap = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 250));
    const res = await api(`chats/${chatId}/snapshot`);
    if (!res.data.working && res.data.chat?.messages?.some(m => m.role === 'assistant')) {
      snap = res.data;
      break;
    }
  }
  assert.ok(snap, 'expected direct Gemini turn to finish');
  const replyMsg = snap.chat.messages.find(m => m.role === 'assistant');
  assert.equal(replyMsg.text, '来自 Gemini 桌面端的回复');
  assert.equal(replyMsg.meta.source, 'gemini-desktop');
  assert.equal(replyMsg.meta.quotaSource, 'gemini-desktop');
  const firstTaskId = snap.chat.geminiDirect.lastTaskId;
  assert.ok(firstTaskId);

  const callLines1 = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const chatSubmit1 = callLines1.reverse().find(c => c.name === 'gemini_submit_chat');
  assert.match(chatSubmit1.args.message, /必守大白话结论/);
  assert.match(chatSubmit1.args.message, /用 Gemini 桌面端算力测试/);

  // Turn 2 on the same 1-to-1 Gemini Desktop thread: must NOT resend AGENTS.md or memory blocks
  const sendRes2 = await api(`chats/${chatId}/send`, {
    method: 'POST',
    body: { text: '只问一个简短跟进问题', background: true }
  });
  assert.equal(sendRes2.status, 202);

  let snap2 = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 250));
    const res = await api(`chats/${chatId}/snapshot`);
    if (!res.data.working && res.data.chat?.messages?.filter(m => m.role === 'assistant').length >= 2) {
      snap2 = res.data;
      break;
    }
  }
  assert.ok(snap2, 'expected follow-up direct Gemini turn to finish');
  const callLines2 = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const chatSubmit2 = callLines2.reverse().find(c => c.name === 'gemini_submit_chat');
  assert.equal(chatSubmit2.args.continue_from_task_id, firstTaskId);
  assert.equal(chatSubmit2.args.message, '只问一个简短跟进问题');

  // Archiving a chat disconnects its Gemini Desktop link (clears lastTaskId & disables direct mode)
  const archRes = await api(`chats/${chatId}/flags`, {
    method: 'POST',
    body: { archived: true }
  });
  assert.equal(archRes.status, 200);
  assert.equal(archRes.data.archived, true);
  assert.equal(archRes.data.geminiDirect.enabled, false);
  assert.equal(archRes.data.geminiDirect.lastTaskId, '');
  assert.equal(archRes.data.geminiDirect.pendingReleaseTaskId, '');

  // Unarchiving + re-enabling starts a fresh Gemini Desktop conversation (no continue_from_task_id)
  await api(`chats/${chatId}/flags`, { method: 'POST', body: { archived: false } });
  await api(`chats/${chatId}/gemini-direct`, { method: 'POST', body: { enabled: true, mode: 'chat' } });
  const sendRes3 = await api(`chats/${chatId}/send`, {
    method: 'POST',
    body: { text: '归档重开后的新链接', background: true }
  });
  assert.equal(sendRes3.status, 202);
  let snap3 = null;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 250));
    const res = await api(`chats/${chatId}/snapshot`);
    if (!res.data.working && res.data.chat?.messages?.filter(m => m.role === 'assistant').length >= 3) {
      snap3 = res.data;
      break;
    }
  }
  assert.ok(snap3, 'expected Turn 3 after unarchive to finish');
  const callLines3 = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const chatSubmit3 = callLines3.reverse().find(c => c.name === 'gemini_submit_chat');
  assert.equal(chatSubmit3.args.continue_from_task_id, undefined);
  assert.match(chatSubmit3.args.message, /归档重开后的新链接/);

  // Batch archiving also disconnects the Gemini Desktop link
  const batchArchRes = await api('chats/batch-flags', {
    method: 'POST',
    body: { chatIds: [chatId], archived: true }
  });
  assert.equal(batchArchRes.status, 200);
  assert.equal(batchArchRes.data.updated[0].geminiDirect.enabled, false);
  assert.equal(batchArchRes.data.updated[0].geminiDirect.lastTaskId, '');

  console.log('ALL GEMINI BRIDGE RUNTIME + HTTP E2E TESTS PASSED');
} finally {
  if (serverHandle?.child) {
    serverHandle.child.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 300));
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
