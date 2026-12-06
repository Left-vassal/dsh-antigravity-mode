/**
 * Direct runtime bridge between AI Workbench and local Gemini Desktop Bridge MCP server.
 *
 * Allows deterministic direct execution on Gemini Desktop (consuming Gemini Desktop's
 * separate quota with zero Antigravity token cost) and on-demand quota/model inspection.
 */
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export function getBridgePaths() {
  const home = homedir();
  const scriptPath = process.env.WORKBENCH_GEMINI_BRIDGE_SCRIPT ||
    join(home, 'Library/Application Support/Gemini Desktop Bridge/server.py');
  const helperAppPath = process.env.WORKBENCH_GEMINI_BRIDGE_APP ||
    join(home, 'Applications/Gemini Desktop Bridge.app');
  const pythonBin = process.env.WORKBENCH_GEMINI_BRIDGE_PYTHON || '/usr/bin/python3';
  return { scriptPath, helperAppPath, pythonBin };
}

export function isBridgeInstalled() {
  const { scriptPath, helperAppPath } = getBridgePaths();
  return Boolean(
    statSync(scriptPath, { throwIfNoEntry: false })?.isFile() &&
    statSync(helperAppPath, { throwIfNoEntry: false })?.isDirectory()
  );
}

let bridgeSerialTail = Promise.resolve();

function enqueueBridgeCall(fn) {
  const run = bridgeSerialTail.then(fn, fn);
  bridgeSerialTail = run.catch(() => {});
  return run;
}

/**
 * Call a single MCP tool on Gemini Desktop Bridge server.py over stdio JSON-RPC.
 */
export function callBridgeTool(toolName, args = {}, { timeoutMs = 45000, signal = null } = {}) {
  return enqueueBridgeCall(() => new Promise((resolve, reject) => {
    const { scriptPath, pythonBin } = getBridgePaths();
    if (!statSync(scriptPath, { throwIfNoEntry: false })?.isFile()) {
      return reject(new Error('未找到本机 Gemini Desktop Bridge 服务脚本，请先完成安装。'));
    }
    if (signal?.aborted) {
      return reject(Object.assign(new Error('已停止当前调用。'), { name: 'AbortError' }));
    }

    const proc = spawn(pythonBin, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    let finished = false;
    let stderrBuf = '';
    const replies = new Map();

    const cleanup = () => {
      clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const fail = (err) => {
      if (finished) return;
      finished = true;
      cleanup();
      try { proc.kill('SIGTERM'); } catch {}
      reject(err);
    };
    const succeed = (val) => {
      if (finished) return;
      finished = true;
      cleanup();
      try { proc.stdin.end(); } catch {}
      setTimeout(() => { try { proc.kill('SIGTERM'); } catch {} }, 100).unref?.();
      resolve(val);
    };

    const timer = setTimeout(() => {
      fail(new Error(`调用 Gemini 桌面端桥接超时（${Math.round(timeoutMs / 1000)}s）。`));
    }, timeoutMs);

    const onAbort = () => {
      fail(Object.assign(new Error('已停止当前 Gemini 桌面端请求。'), { name: 'AbortError' }));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    proc.stderr.on('data', (chunk) => {
      if (stderrBuf.length < 2000) stderrBuf += String(chunk || '');
    });

    createInterface({ input: proc.stdout }).on('line', (line) => {
      if (!line.trim()) return;
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg && msg.id !== undefined) replies.set(msg.id, msg);
      const callMsg = replies.get(2);
      if (!callMsg) return;
      if (callMsg.error) {
        return fail(new Error(callMsg.error.message || 'Gemini 桌面端桥接返回错误。'));
      }
      const result = callMsg.result || {};
      const textItem = Array.isArray(result.content) ? result.content.find(c => c?.type === 'text') : null;
      let parsed = null;
      if (textItem?.text) {
        try { parsed = JSON.parse(textItem.text); } catch { parsed = { raw: textItem.text }; }
      }
      if (result.isError) {
        return fail(new Error(parsed?.detail || parsed?.raw || 'Gemini 桌面端工具参数或状态错误。'));
      }
      succeed(parsed || {});
    });

    proc.once('error', (err) => fail(new Error(`无法启动 Gemini 桌面端桥接：${err.message}`)));
    proc.once('exit', (code) => {
      if (!finished) {
        fail(new Error(stderrBuf.trim() || `Gemini 桌面端桥接意外退出（code=${code}）。`));
      }
    });

    const initReq = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'ai-workbench', version: '1.0.0' } }
    };
    const toolReq = {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: toolName, arguments: args || {} }
    };
    proc.stdin.write(JSON.stringify(initReq) + '\n' + JSON.stringify(toolReq) + '\n');
  }));
}

function normalizeQuotaBucket(raw, fallbackWindow) {
  if (!raw || typeof raw !== 'object') return null;
  const remaining = Number.isFinite(Number(raw.remaining_percent)) ? Number(raw.remaining_percent) : null;
  const used = Number.isFinite(Number(raw.used_percent)) ? Number(raw.used_percent) : null;
  return {
    window: fallbackWindow,
    status: String(raw.status || 'unavailable'),
    remainingPercent: remaining,
    usedPercent: used,
    resetDisplay: raw.reset_display ? String(raw.reset_display) : ''
  };
}

export function normalizeBridgeQuota(raw = {}) {
  const status = String(raw?.status || 'unavailable');
  const fiveHour = normalizeQuotaBucket(raw?.five_hour, '5h');
  const weekly = normalizeQuotaBucket(raw?.weekly || raw, 'weekly');
  const error = status === 'ready' ? '' : formatBridgeStatusError(raw);
  return {
    status,
    fetchedAt: Date.now(),
    fiveHour,
    weekly,
    error
  };
}

export function formatBridgeStatusError(res = {}) {
  const code = String(res?.code || res?.status || '');
  const detail = String(res?.detail || '').trim();
  if (code === 'accessibility_required') {
    return '请在系统设置 → 隐私与安全性 → 辅助功能中开启 Gemini Desktop Bridge。';
  }
  if (code === 'keyboard_unavailable') {
    return '请确保本机未锁屏且在系统设置中授予 Gemini Desktop Bridge 键盘控制权限。';
  }
  if (code === 'helper_missing') {
    return '未找到 Gemini Desktop Bridge 辅助应用，请先重新编译安装。';
  }
  if (code === 'busy') {
    return detail || `Gemini 桌面端当前正忙（活动任务：${res?.active_task_id || '未知'}），请稍候再试。`;
  }
  if (code === 'attention_required' || code === 'gemini_dialog') {
    return detail || 'Gemini 桌面端当前有弹窗需要你处理，请切换过去确认后重试。';
  }
  return detail || (code ? `Gemini 桌面端返回状态：${code}` : 'Gemini 桌面端暂不可用。');
}

export async function fetchBridgeHealth() {
  return callBridgeTool('gemini_health', {}, { timeoutMs: 12000 });
}

export async function fetchBridgeQuota() {
  const raw = await callBridgeTool('gemini_get_weekly_quota', {}, { timeoutMs: 35000 });
  return normalizeBridgeQuota(raw);
}

export async function fetchBridgeModels(mode = 'chat') {
  const safeMode = mode === 'task' ? 'task' : 'chat';
  const raw = await callBridgeTool('gemini_list_models', { mode: safeMode }, { timeoutMs: 35000 });
  if (raw?.status !== 'ready') {
    throw new Error(formatBridgeStatusError(raw));
  }
  const models = Array.isArray(raw.models)
    ? raw.models.map(m => ({
      label: String(m?.label || '').trim(),
      selected: Boolean(m?.selected),
      available: m?.available !== false
    })).filter(m => m.label)
    : [];
  return {
    mode: safeMode,
    selected: String(raw.selected || ''),
    models,
    fetchedAt: Date.now()
  };
}

export async function releaseBridgeTask(taskId) {
  return callBridgeTool('gemini_release', { task_id: String(taskId || ''), confirmed: true }, { timeoutMs: 12000 });
}

/**
 * Build a compact history preamble when transitioning an existing workbench chat
 * to Gemini Desktop for the first time so context does not drift.
 */
export function buildBridgeContextDigest(chat, maxChars = 2800) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  const valid = msgs.filter(m => m && String(m.text || '').trim().length > 0);
  if (!valid.length) return '';
  const recent = valid.slice(-4);
  const lines = recent.map((m) => {
    const role = m.role === 'user' ? '用户' : '此前回复';
    const clean = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 650);
    return `- ${role}：${clean}`;
  });
  const header = `[工作台上下文接续（仅参考背景，最终记忆留在工作台）：当前项目「${chat?.title || '未命名会话'}」]`;
  return (header + '\n' + lines.join('\n')).slice(0, maxChars);
}

/**
 * Assemble a single prompt string under Gemini Desktop Bridge's 16k limit
 * while preserving workbench memory cards, rules, references, history, and user text.
 */
export function assembleGeminiBridgePrompt({
  promptBlocks = [],
  projectAgentsText = '',
  historyText = '',
  userText = '',
  maxChars = 14500
} = {}) {
  const cleanUser = String(userText || '').trim();
  const extraBlocks = [];
  let hasImages = false;

  for (const b of Array.isArray(promptBlocks) ? promptBlocks : []) {
    if (!b) continue;
    if (b.type === 'image') {
      hasImages = true;
      continue;
    }
    if (b.type !== 'text') continue;
    const txt = String(b.text || '').trim();
    if (!txt || txt === cleanUser || txt.startsWith('[资源状态]')) continue;
    extraBlocks.push(txt);
  }

  const sections = [];
  if (projectAgentsText && String(projectAgentsText).trim()) {
    sections.push(`【当前项目规则（必须遵守）】\n${String(projectAgentsText).trim().slice(0, 2600)}`);
  }
  for (const b of extraBlocks) {
    sections.push(b);
  }
  if (historyText && String(historyText).trim()) {
    sections.push(`【本对话历史上下文接续（以最新用户消息为准）】\n${String(historyText).trim()}`);
  }
  if (hasImages) {
    sections.push('（注：用户附带了图片，当前纯文本桥接通道未传图片像素；如有需要请提示用户改在项目目录中引用或切回 Antigravity 多模态通道。）');
  }

  const tail = `【当前用户请求】\n${cleanUser}`;
  if (!sections.length) return cleanUser.slice(0, maxChars);

  const budgetForContext = Math.max(1000, maxChars - tail.length - 40);
  const kept = [];
  let used = 0;
  for (const sec of sections) {
    const piece = sec.trim();
    if (!piece) continue;
    if (used + piece.length + 2 <= budgetForContext) {
      kept.push(piece);
      used += piece.length + 2;
    } else {
      const remain = budgetForContext - used - 32;
      if (remain > 240) {
        kept.push(piece.slice(0, remain) + '\n…（已按单轮上限裁剪）');
      }
      break;
    }
  }
  return kept.length ? `${kept.join('\n\n')}\n\n${tail}` : cleanUser.slice(0, maxChars);
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(Object.assign(new Error('已停止等待。'), { name: 'AbortError' }));
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('已停止等待。'), { name: 'AbortError' }));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Submit a prompt directly to Gemini Desktop via MCP bridge and poll until completion.
 */
export async function runBridgeTurn({
  taskId,
  message,
  mode = 'chat',
  directory = '',
  model = '',
  continueFromTaskId = '',
  timeoutSeconds = 300,
  onPoll = null,
  signal = null
}) {
  const useTask = mode === 'task' && Boolean(directory || continueFromTaskId);
  const toolName = useTask ? 'gemini_submit_task' : 'gemini_submit_chat';
  const submitArgs = {
    task_id: taskId,
    message,
    timeout_seconds: timeoutSeconds,
    ...(useTask && directory && !continueFromTaskId ? { directory } : {}),
    ...(model ? { model } : {}),
    ...(continueFromTaskId ? { continue_from_task_id: continueFromTaskId } : {})
  };

  let res = await callBridgeTool(toolName, submitArgs, { timeoutMs: 48000, signal });
  if (res?.status === 'busy' && res.active_task_id) {
    // Check once whether the previous active task already finished in Gemini Desktop.
    const probe = await callBridgeTool('gemini_get_result', { task_id: res.active_task_id }, { timeoutMs: 25000, signal }).catch(() => null);
    if (probe && ['completed', 'task_failed', 'released'].includes(probe.status)) {
      res = await callBridgeTool(toolName, submitArgs, { timeoutMs: 48000, signal });
    }
  }

  if (res?.status === 'completed') {
    return { status: 'completed', taskId, reply: String(res.reply || ''), model: model || '' };
  }
  if (res?.status === 'not_submitted' || res?.status === 'busy') {
    const err = new Error(formatBridgeStatusError(res));
    err.bridgeStatus = res.status;
    err.activeTaskId = res.active_task_id || '';
    throw err;
  }

  const startedAt = Date.now();
  const maxWaitMs = (timeoutSeconds + 15) * 1000;

  while (Date.now() - startedAt < maxWaitMs) {
    await sleepAbortable(2200, signal);
    const poll = await callBridgeTool('gemini_get_result', { task_id: taskId }, { timeoutMs: 25000, signal });
    const elapsedSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
    if (typeof onPoll === 'function') {
      onPoll({ elapsedSec, status: poll?.status || 'running', phase: poll?.phase || 'generating' });
    }
    if (poll?.status === 'completed') {
      return { status: 'completed', taskId, reply: String(poll.reply || ''), model: model || '' };
    }
    if (poll?.status === 'task_failed' || poll?.status === 'not_submitted') {
      const err = new Error(formatBridgeStatusError(poll));
      err.bridgeStatus = poll.status;
      throw err;
    }
    if (poll?.status === 'attention_required') {
      const err = new Error(formatBridgeStatusError(poll));
      err.bridgeStatus = 'attention_required';
      err.taskId = taskId;
      throw err;
    }
    if (poll?.status === 'timed_out') {
      const err = new Error('Gemini 桌面端生成超时，可在 Gemini 窗口确认结果或点击释放后再试。');
      err.bridgeStatus = 'timed_out';
      err.taskId = taskId;
      throw err;
    }
  }

  const err = new Error('等待 Gemini 桌面端回复超时。');
  err.bridgeStatus = 'timed_out';
  err.taskId = taskId;
  throw err;
}
