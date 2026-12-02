import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { join } from 'node:path';

export const HTTP_STATUS_CATALOG = Object.freeze({
  0: { text: 'Network Error', zh: '网络连接失败或本地服务未响应' },
  200: { text: 'OK', zh: '请求成功' },
  202: { text: 'Accepted', zh: '请求已受理（后台执行中）' },
  204: { text: 'No Content', zh: '请求成功（无返回内容）' },
  400: { text: 'Bad Request', zh: '请求参数有误' },
  401: { text: 'Unauthorized', zh: '身份认证失效或未登录' },
  403: { text: 'Forbidden', zh: '访问令牌无效或无权限' },
  404: { text: 'Not Found', zh: '请求的资源或接口不存在' },
  405: { text: 'Method Not Allowed', zh: '请求方法不支持' },
  408: { text: 'Request Timeout', zh: '请求等待超时' },
  409: { text: 'Conflict', zh: '当前状态冲突，请稍后重试' },
  412: { text: 'Precondition Failed', zh: '前置条件未就绪（如模型未下载）' },
  413: { text: 'Payload Too Large', zh: '请求数据体积超出限制' },
  415: { text: 'Unsupported Media Type', zh: '上传内容格式不受支持' },
  429: { text: 'Too Many Requests', zh: '请求过于频繁或账号额度受限' },
  500: { text: 'Internal Server Error', zh: '工作台后端服务内部异常' },
  502: { text: 'Bad Gateway', zh: '上游服务或本地后端进程异常退出' },
  503: { text: 'Service Unavailable', zh: '上游模型或后端服务暂时不可用' },
  504: { text: 'Gateway Timeout', zh: '上游服务或 CLI 启动响应超时' }
});

export const ERROR_CATALOG = Object.freeze({
  AG_HTTP_400: {
    severity: 'error',
    title: '请求参数无效 (400)',
    suggestion: '请检查输入内容、路径或选项格式是否正确；若频繁出现请复制诊断信息排查。'
  },
  AG_HTTP_401: {
    severity: 'error',
    title: '账号登录已失效 (401)',
    suggestion: '请点击左侧「在终端打开 CLI」并执行 agy acp --login 重新登录账号。'
  },
  AG_HTTP_403: {
    severity: 'error',
    title: '访问鉴权失败 (403)',
    suggestion: '会话密钥可能已过期，请刷新 Antigravity 面板或重启 DeepSeek Harness。'
  },
  AG_HTTP_404: {
    severity: 'error',
    title: '目标资源或接口不存在 (404)',
    suggestion: '目标会话、文件可能已被删除，或前后端版本不一致。可尝试刷新列表或重启 DeepSeek Harness。'
  },
  AG_HTTP_405: {
    severity: 'error',
    title: '不支持的请求方式 (405)',
    suggestion: '接口调用方式不匹配，可能是前后端脚本未同步更新，请重启 DeepSeek Harness。'
  },
  AG_HTTP_408: {
    severity: 'error',
    title: '请求超时 (408)',
    suggestion: '请稍后重试；若持续超时请检查本机网络或 CLI 进程状态。'
  },
  AG_HTTP_409: {
    severity: 'warning',
    title: '操作状态冲突 (409)',
    suggestion: '当前会话正在运行或已在其他窗口更新，请等待当前轮次结束或刷新后再试。'
  },
  AG_HTTP_412: {
    severity: 'warning',
    title: '运行前置条件未就绪 (412)',
    suggestion: '所需依赖或本地模型尚未准备就绪，请按提示完成初始化后再试。'
  },
  AG_HTTP_413: {
    severity: 'error',
    title: '内容体积超过上限 (413)',
    suggestion: '请精简输入文本、分段发送或压缩附件后再试。'
  },
  AG_HTTP_415: {
    severity: 'error',
    title: '不支持的文件或数据格式 (415)',
    suggestion: '请确认上传格式符合接口要求后重试。'
  },
  AG_HTTP_429: {
    severity: 'error',
    title: '触发限流或额度不足 (429)',
    suggestion: '请查看左下角「账户额度」重置时间，稍后再试或切换其他模型。'
  },
  AG_HTTP_500: {
    severity: 'error',
    title: '工作台服务内部异常 (500)',
    suggestion: '请点击「一键复制给 AI 排查」，并将诊断信息发给 AI 或查看运行诊断日志。'
  },
  AG_HTTP_502: {
    severity: 'fatal',
    title: '后端服务连接异常 (502)',
    suggestion: 'Antigravity 本地服务进程可能异常退出，请点击「重试连接」或重启 DeepSeek Harness。'
  },
  AG_HTTP_503: {
    severity: 'error',
    title: '服务暂时不可用 (503)',
    suggestion: '上游模型服务暂时不可用或网络波动，请稍后重试并检查本机代理设置。'
  },
  AG_HTTP_504: {
    severity: 'error',
    title: '服务响应超时 (504)',
    suggestion: '后端或 CLI 响应超时，可尝试点击「重连 CLI」或检查网络代理。'
  },
  AG_NET_OFFLINE: {
    severity: 'fatal',
    title: '无法连接到本地工作台服务',
    suggestion: '本地 server.mjs 进程可能已退出或重启，请切回正常模式再切回 Antigravity，或重启 DeepSeek Harness。'
  },
  AG_SSE_DISCONNECTED: {
    severity: 'error',
    title: '实时事件流连接中断',
    suggestion: '工作台与后端的实时推送已断开，正在尝试重连；若持续失败请刷新或重启 DeepSeek Harness。'
  },
  AG_HOST_SPAWN_FAILED: {
    severity: 'fatal',
    title: 'Antigravity 服务进程启动失败',
    suggestion: '请检查 Node 运行时与脚本路径，可运行 scripts/doctor.mjs 定位原因。'
  },
  AG_HOST_START_TIMEOUT: {
    severity: 'fatal',
    title: 'Antigravity 服务启动超时',
    suggestion: 'server.mjs 未在 12 秒内就绪，可能存在数据库锁死或端口阻塞，请复制诊断包排查。'
  },
  AG_HOST_SERVER_EXIT: {
    severity: 'fatal',
    title: 'Antigravity 服务意外退出',
    suggestion: '后端服务进程异常终止，已记录 stderr 日志，可点击「重试连接」恢复。'
  },
  AG_HOST_INVALID_HANDSHAKE: {
    severity: 'fatal',
    title: 'Antigravity 服务握手异常',
    suggestion: '服务启动输出格式异常（可能打印了非预期日志到 stdout），请复制诊断包排查。'
  },
  AG_ACP_DISCONNECTED: {
    severity: 'error',
    title: 'Antigravity CLI (ACP) 连接中断',
    suggestion: '请点击右上角「重连 CLI」按钮恢复连接；若反复断开请检查 agy CLI 状态与日志。'
  },
  AG_ACP_TIMEOUT: {
    severity: 'error',
    title: 'Antigravity CLI 响应超时',
    suggestion: '模型或 CLI 长时间无响应，请检查网络代理后重试，或点击「重连 CLI」。'
  },
  AG_ACP_RPC_ERROR: {
    severity: 'error',
    title: 'Antigravity CLI 协议调用失败',
    suggestion: '底层 agy acp 返回了错误码，请查看技术详情或复制诊断信息给 AI 排查。'
  },
  AG_ACP_SPAWN_FAILED: {
    severity: 'fatal',
    title: '无法启动 agy CLI 进程',
    suggestion: '请确认 ~/Tools/antigravity-cli/bin/agy 存在且可执行。'
  },
  AG_ACP_AUTH_EXPIRED: {
    severity: 'error',
    title: 'Antigravity 账号认证失效',
    suggestion: '请点击左侧「在终端打开 CLI」，运行 agy acp --login 重新授权登录。'
  },
  AG_ACP_RATE_LIMIT: {
    severity: 'error',
    title: '账号额度耗尽或请求频率超限',
    suggestion: '请查看左下角「账户额度」，等待额度重置或切换到其他可用模型。'
  },
  AG_TURN_FAILED: {
    severity: 'error',
    title: '本轮对话执行失败',
    suggestion: '请查看详细错误信息与错误码；必要时点击「重连 CLI」后重新发送。'
  },
  AG_TURN_EMPTY_RESPONSE: {
    severity: 'warning',
    title: '模型未返回有效内容',
    suggestion: '可以尝试重新发送消息，或切换模型后再试。'
  },
  AG_SRV_UNCAUGHT: {
    severity: 'fatal',
    title: '后端服务发生未捕获异常（崩溃）',
    suggestion: '已自动保存崩溃快照到 logs/crashes/，请复制诊断包交由 AI 修复。'
  },
  AG_SRV_UNHANDLED_REJECTION: {
    severity: 'error',
    title: '后端异步任务发生未处理异常',
    suggestion: '已记录完整堆栈与上下文到异常日志，建议复制给 AI 排查隐患。'
  },
  AG_SRV_DB_CONFLICT: {
    severity: 'warning',
    title: '会话数据版本冲突',
    suggestion: '该会话已在其他窗口更新，请重新打开该会话即可同步最新内容。'
  },
  AG_SRV_FS_ERROR: {
    severity: 'error',
    title: '本地文件系统访问异常',
    suggestion: '请确认目标文件夹存在、未被移动且具有读写权限，并检查磁盘剩余空间。'
  },
  AG_UI_UNCAUGHT: {
    severity: 'fatal',
    title: '界面运行时发生未捕获错误',
    suggestion: '已自动捕获错误堆栈与操作轨迹，请复制给 AI 排查，必要时刷新界面。'
  },
  AG_UI_UNHANDLED_REJECTION: {
    severity: 'error',
    title: '界面异步逻辑发生未处理异常',
    suggestion: '已自动记录异常与堆栈信息，可点击「一键复制给 AI 排查」快速定位。'
  },
  AG_SPEECH_ERROR: {
    severity: 'error',
    title: '本地语音识别异常',
    suggestion: '请检查麦克风权限以及「设置 → 语音识别」中的本地模型状态。'
  }
});

export function httpStatusInfo(status) {
  const code = Number(status);
  if (Number.isFinite(code) && HTTP_STATUS_CATALOG[code]) {
    return HTTP_STATUS_CATALOG[code];
  }
  if (code >= 500) return { text: 'Server Error', zh: '服务端异常' };
  if (code >= 400) return { text: 'Client Error', zh: '客户端请求异常' };
  if (code >= 200 && code < 300) return { text: 'OK', zh: '请求成功' };
  return { text: 'Unknown', zh: '未知状态' };
}

export function defaultCodeForHttpStatus(status) {
  const s = Number(status);
  const key = `AG_HTTP_${s}`;
  if (ERROR_CATALOG[key]) return key;
  if (s === 0) return 'AG_NET_OFFLINE';
  if (s >= 500) return 'AG_HTTP_500';
  if (s >= 400) return 'AG_HTTP_400';
  return 'AG_HTTP_500';
}

export function extractUpstreamHttpStatus(text) {
  const s = String(text || '');
  if (!s) return null;
  const explicit = s.match(/(?:\bHTTP(?:\/[\d.]+)?\s+|\bstatus(?:\s*code)?[:=\s]+|\berror\s+code[:=\s]+)([45]\d{2})\b/i);
  if (explicit) return Number(explicit[1]);
  if (/\b429\b|too many requests|quota|rate\s*limit|RESOURCE_EXHAUSTED/i.test(s)) return 429;
  if (/\b401\b|unauthenticated|invalid\s+credentials|login\s+required/i.test(s)) return 401;
  if (/\b403\b|permission_denied|forbidden/i.test(s)) return 403;
  if (/\b404\b|not\s+found/i.test(s)) return 404;
  if (/\b502\b|bad\s+gateway/i.test(s)) return 502;
  if (/\b503\b|service\s+unavailable|overloaded/i.test(s)) return 503;
  if (/\b504\b|gateway\s+timeout|deadline_exceeded/i.test(s)) return 504;
  return null;
}

export function sanitizeText(value, maxLen = 4000) {
  let str = String(value ?? '');
  str = str
    .replace(/(?:\\?["'])?(x-workbench-key|x-api-key|authorization|bearer|cookie|set-cookie|token|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|secret|password)(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?[A-Za-z0-9._~+/=-]{8,}(?:\\?["'])?/gi, '$1=[REDACTED]')
    .replace(/([?&](?:key|mkey|token|api_key|access_token)=)[^&\s"'`]+/gi, '$1[REDACTED]')
    .replace(/(https?:\/\/127\.0\.0\.1:\d+\/#)[a-f0-9]{16,}/gi, '$1[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]');
  if (str.length > maxLen) {
    str = str.slice(0, maxLen) + '… [truncated]';
  }
  return str;
}

export function sanitizeObject(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeText(value, 2000);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 4) return '[max-depth]';
  if (Array.isArray(value)) {
    return value.slice(0, 40).map(item => sanitizeObject(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(value)) {
      if (count >= 40) break;
      if (/^(?:x-workbench-key|x-api-key|authorization|cookie|set-cookie|token|access_token|refresh_token|secret|password|apikey|api_key|private_key)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeObject(v, depth + 1);
      }
      count++;
    }
    return out;
  }
  return String(value);
}

export function makeIncidentId(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join('');
  const rand = randomBytes(2).toString('hex').toUpperCase();
  return `ERR-${stamp}-${rand}`;
}

export function makeRequestId() {
  return 'req_' + randomBytes(6).toString('hex');
}

function rotateIfNeeded(filePath, maxBytes = 5 * 1024 * 1024, maxFiles = 3) {
  try {
    const st = statSync(filePath, { throwIfNoEntry: false });
    if (!st || st.size < maxBytes) return;
    for (let i = maxFiles - 1; i >= 1; i--) {
      const from = `${filePath}.${i}`;
      const to = `${filePath}.${i + 1}`;
      if (existsSync(from)) {
        try { renameSync(from, to); } catch {}
      }
    }
    try { renameSync(filePath, `${filePath}.1`); } catch {}
  } catch {}
}

function pruneOldFiles(dirPath, keepCount = 30) {
  try {
    const entries = readdirSync(dirPath)
      .map(name => {
        const full = join(dirPath, name);
        const st = statSync(full, { throwIfNoEntry: false });
        return st?.isFile() ? { full, mtimeMs: st.mtimeMs } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const item of entries.slice(keepCount)) {
      try { unlinkSync(item.full); } catch {}
    }
  } catch {}
}

export function createIncidentLogger({
  dataDir,
  rootDir = '',
  getRuntimeSnapshot = () => ({})
}) {
  const logsDir = join(dataDir, 'logs');
  const crashesDir = join(logsDir, 'crashes');
  const exportsDir = join(logsDir, 'exports');
  const incidentsPath = join(logsDir, 'incidents.jsonl');
  const runtimeLogPath = join(logsDir, 'runtime.log');
  const legacyDiagPath = join(dataDir, 'diagnostics.log');
  const latestHandoffPath = join(logsDir, 'LATEST_AI_HANDOFF.md');

  function ensureDirs() {
    try {
      mkdirSync(logsDir, { recursive: true, mode: 0o700 });
      mkdirSync(crashesDir, { recursive: true, mode: 0o700 });
      mkdirSync(exportsDir, { recursive: true, mode: 0o700 });
    } catch {}
  }
  ensureDirs();

  const recentIncidents = [];
  const MAX_MEMORY_INCIDENTS = 200;

  // Hydrate latest incidents from disk on startup (non-fatal if empty/corrupt).
  try {
    if (existsSync(incidentsPath)) {
      const lines = readFileSync(incidentsPath, 'utf8').trim().split('\n').filter(Boolean);
      for (const line of lines.slice(-MAX_MEMORY_INCIDENTS)) {
        try {
          const parsed = JSON.parse(line);
          if (parsed && parsed.incidentId) recentIncidents.push(parsed);
        } catch {}
      }
    }
  } catch {}

  function logRuntime(level, layer, message, meta = null) {
    ensureDirs();
    const ts = new Date().toISOString();
    const lvl = String(level || 'INFO').toUpperCase();
    const lyr = String(layer || 'server').toLowerCase();
    const cleanMsg = sanitizeText(message, 900).replace(/\r?\n/g, ' ');
    const metaSuffix = meta ? ' ' + sanitizeText(JSON.stringify(sanitizeObject(meta)), 600) : '';
    const structuredLine = `${ts} [${lvl}] [${lyr}] ${cleanMsg}${metaSuffix}\n`;

    try {
      rotateIfNeeded(runtimeLogPath);
      appendFileSync(runtimeLogPath, structuredLine, { mode: 0o600 });
    } catch {}

    try {
      rotateIfNeeded(legacyDiagPath, 3 * 1024 * 1024, 2);
      const legacyLine = `${ts} ${cleanMsg}\n`;
      appendFileSync(legacyDiagPath, legacyLine, { mode: 0o600 });
    } catch {}
  }

  function normalizeIncident(input = {}) {
    const now = new Date();
    const httpStatus = input.httpStatus !== undefined && input.httpStatus !== null && input.httpStatus !== ''
      ? Number(input.httpStatus)
      : null;
    // Stack traces can contain URL names such as ui.js?v=quota2.
    const rawText = [input.message, input.rawDetail].filter(Boolean).join('\n');
    const inferredUpstream = input.upstreamHttpStatus ?? extractUpstreamHttpStatus(rawText);

    let code = String(input.code || '').trim();
    if (!code) {
      code = httpStatus !== null ? defaultCodeForHttpStatus(httpStatus) : 'AG_HTTP_500';
    }
    const catalogEntry = ERROR_CATALOG[code] || (httpStatus !== null ? ERROR_CATALOG[defaultCodeForHttpStatus(httpStatus)] : null);
    const severity = ['fatal', 'error', 'warning'].includes(input.severity)
      ? input.severity
      : (catalogEntry?.severity || (httpStatus !== null && httpStatus >= 500 ? 'error' : 'error'));

    const statusMeta = httpStatus !== null ? httpStatusInfo(httpStatus) : null;
    const incident = {
      incidentId: input.incidentId || makeIncidentId(now),
      timestamp: input.timestamp || now.toISOString(),
      severity,
      layer: String(input.layer || 'server'),
      code,
      httpStatus,
      httpStatusText: statusMeta ? `${httpStatus} ${statusMeta.text}` : (input.httpStatusText || null),
      httpStatusZh: statusMeta ? statusMeta.zh : null,
      upstreamCode: input.upstreamCode !== undefined && input.upstreamCode !== null ? String(input.upstreamCode) : (inferredUpstream ? `HTTP_${inferredUpstream}` : null),
      requestId: input.requestId ? String(input.requestId) : null,
      title: sanitizeText(input.title || catalogEntry?.title || '工作台发生异常', 160),
      message: sanitizeText(input.message || catalogEntry?.title || '发生了未知错误。', 1200),
      suggestion: sanitizeText(input.suggestion || catalogEntry?.suggestion || '请复制诊断信息给 AI 排查，或查看运行诊断日志。', 600),
      rawDetail: input.rawDetail ? sanitizeText(input.rawDetail, 4000) : '',
      stack: input.stack ? sanitizeText(input.stack, 5000) : '',
      context: sanitizeObject(input.context || {}),
      breadcrumbs: Array.isArray(input.breadcrumbs)
        ? input.breadcrumbs.slice(-25).map(b => sanitizeObject(b))
        : [],
      env: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid
      },
      logPaths: {
        logsDir,
        incidentsPath,
        runtimeLogPath,
        latestHandoffPath
      }
    };
    return incident;
  }

  function readRuntimeLog(limit = 120) {
    const target = existsSync(runtimeLogPath) ? runtimeLogPath : legacyDiagPath;
    try {
      const raw = readFileSync(target, 'utf8');
      return raw.trimEnd().split('\n').filter(Boolean).slice(-limit);
    } catch {
      return [];
    }
  }

  function buildAiHandoffMarkdown(primaryIncident = null) {
    const snapshot = (() => {
      try { return sanitizeObject(getRuntimeSnapshot() || {}); } catch { return {}; }
    })();
    const recent = recentIncidents.slice(-10).reverse();
    const target = primaryIncident || recent[0] || null;
    const runtimeTail = readRuntimeLog(45);
    const lines = [];

    lines.push('# Antigravity 模式 · AI 故障排查交接包');
    lines.push('');
    lines.push(`> 生成时间：${new Date().toISOString()}`);
    lines.push(`> 给接手排查的 AI：本报告已自动脱敏（不含会话令牌与密钥），包含完整错误码、HTTP 状态码、堆栈、操作轨迹与日志路径。请优先结合下述上下文定位源码问题，必要时运行只读体检脚本。`);
    lines.push('');

    if (target) {
      lines.push('## 1. 当前核心异常摘要');
      lines.push('');
      lines.push(`- **事件 ID (Incident ID)**: \`${target.incidentId}\``);
      lines.push(`- **严重级别**: \`${target.severity.toUpperCase()}\``);
      lines.push(`- **触发层级**: \`${target.layer}\``);
      lines.push(`- **规范错误码**: \`${target.code}\``);
      if (target.httpStatus !== null && target.httpStatus !== undefined) {
        lines.push(`- **HTTP 状态码**: \`${target.httpStatusText || target.httpStatus}\`${target.httpStatusZh ? `（${target.httpStatusZh}）` : ''}`);
      }
      if (target.upstreamCode) {
        lines.push(`- **底层 / 上游错误码**: \`${target.upstreamCode}\``);
      }
      if (target.requestId) {
        lines.push(`- **请求追踪 ID**: \`${target.requestId}\``);
      }
      lines.push(`- **发生时间**: \`${target.timestamp}\``);
      lines.push(`- **错误标题**: ${target.title}`);
      lines.push(`- **错误描述**: ${target.message}`);
      lines.push(`- **排查建议**: ${target.suggestion}`);
      lines.push('');

      if (target.context && Object.keys(target.context).length) {
        lines.push('### 上下文信息 (Context)');
        lines.push('```json');
        lines.push(JSON.stringify(target.context, null, 2));
        lines.push('```');
        lines.push('');
      }

      if (target.rawDetail) {
        lines.push('### 原始错误详情 / Stderr');
        lines.push('```text');
        lines.push(target.rawDetail);
        lines.push('```');
        lines.push('');
      }

      if (target.stack) {
        lines.push('### 调用堆栈 (Stack Trace)');
        lines.push('```text');
        lines.push(target.stack);
        lines.push('```');
        lines.push('');
      }

      if (Array.isArray(target.breadcrumbs) && target.breadcrumbs.length) {
        lines.push('### 崩溃前操作与请求轨迹 (Breadcrumbs)');
        lines.push('```text');
        for (const b of target.breadcrumbs) {
          const ts = b.ts || b.timestamp || '';
          const cat = b.category || b.type || 'event';
          const msg = b.message || '';
          const status = b.status !== undefined ? ` [status=${b.status}]` : '';
          lines.push(`${ts} [${cat}] ${msg}${status}`);
        }
        lines.push('```');
        lines.push('');
      }
    } else {
      lines.push('## 1. 当前核心异常摘要');
      lines.push('');
      lines.push('当前未记录到异常事件，以下为工作台运行环境与最近日志快照。');
      lines.push('');
    }

    lines.push('## 2. 运行环境与实时状态快照');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify({
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      nodeVersion: process.version,
      pid: process.pid,
      uptimeSeconds: Math.floor(process.uptime()),
      workbenchRoot: rootDir || '(unknown)',
      dataDir,
      logsDir,
      incidentsLog: incidentsPath,
      runtimeLog: runtimeLogPath,
      crashesDir,
      snapshot
    }, null, 2));
    lines.push('```');
    lines.push('');

    lines.push('## 3. 最近异常记录 (最多 10 条)');
    lines.push('');
    if (recent.length) {
      lines.push('| 时间 | 级别 | 层级 | HTTP | 错误码 | Incident ID | 摘要 |');
      lines.push('|---|---|---|---|---|---|---|');
      for (const item of recent) {
        const httpCol = item.httpStatus !== null && item.httpStatus !== undefined ? String(item.httpStatus) : '-';
        const msgCol = String(item.message || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').slice(0, 90);
        lines.push(`| ${item.timestamp} | ${item.severity} | ${item.layer} | ${httpCol} | \`${item.code}\` | \`${item.incidentId}\` | ${msgCol} |`);
      }
    } else {
      lines.push('暂无历史异常记录。');
    }
    lines.push('');

    lines.push('## 4. 最近运行日志尾部 (runtime.log)');
    lines.push('');
    lines.push('```text');
    lines.push(runtimeTail.length ? runtimeTail.join('\n') : '(空)');
    lines.push('```');
    lines.push('');

    lines.push('## 5. 给接手 AI 的快速排查入口');
    lines.push('');
    if (rootDir) {
      lines.push(`- 工作台源码目录：\`${rootDir}\``);
      lines.push(`- 完整维护手册：\`${join(rootDir, 'RECOVERY_AND_MAINTENANCE.md')}\``);
      lines.push(`- 一键只读体检命令：\`"$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" "${join(rootDir, 'scripts/doctor.mjs')}" --online\``);
    }
    lines.push(`- 结构化异常流：\`${incidentsPath}\``);
    lines.push(`- 崩溃快照目录：\`${crashesDir}\``);
    lines.push(`- 最新交接文档：\`${latestHandoffPath}\``);
    lines.push('');

    return lines.join('\n');
  }

  function writeLatestHandoff(incident = null) {
    ensureDirs();
    try {
      const md = buildAiHandoffMarkdown(incident);
      writeFileSync(latestHandoffPath, md, { mode: 0o600 });
      return md;
    } catch {
      return '';
    }
  }

  function recordIncident(input = {}) {
    ensureDirs();
    const incident = normalizeIncident(input);

    recentIncidents.push(incident);
    if (recentIncidents.length > MAX_MEMORY_INCIDENTS) {
      recentIncidents.splice(0, recentIncidents.length - MAX_MEMORY_INCIDENTS);
    }

    try {
      rotateIfNeeded(incidentsPath);
      appendFileSync(incidentsPath, JSON.stringify(incident) + '\n', { mode: 0o600 });
    } catch {}

    const httpPart = incident.httpStatus !== null ? ` HTTP=${incident.httpStatus}` : '';
    const upPart = incident.upstreamCode ? ` UPSTREAM=${incident.upstreamCode}` : '';
    logRuntime(
      incident.severity === 'warning' ? 'WARN' : (incident.severity === 'fatal' ? 'FATAL' : 'ERROR'),
      incident.layer,
      `[${incident.code}]${httpPart}${upPart} (${incident.incidentId}) ${incident.message}`,
      incident.context?.route ? { route: incident.context.route, method: incident.context.method } : null
    );

    if (incident.severity === 'fatal') {
      const baseName = `crash-${incident.incidentId}`;
      try {
        writeFileSync(join(crashesDir, `${baseName}.json`), JSON.stringify(incident, null, 2), { mode: 0o600 });
        const md = buildAiHandoffMarkdown(incident);
        writeFileSync(join(crashesDir, `${baseName}.md`), md, { mode: 0o600 });
        writeFileSync(latestHandoffPath, md, { mode: 0o600 });
        pruneOldFiles(crashesDir, 60);
      } catch {}
    } else if (incident.severity === 'error') {
      writeLatestHandoff(incident);
    }

    return incident;
  }

  function listIncidents({ limit = 50, severity = '', layer = '' } = {}) {
    let items = recentIncidents.slice().reverse();
    if (severity) items = items.filter(x => x.severity === severity);
    if (layer) items = items.filter(x => x.layer === layer);
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const summary = { total: recentIncidents.length, last24h: 0, fatal: 0, error: 0, warning: 0 };
    for (const item of recentIncidents) {
      const t = Date.parse(item.timestamp);
      if (Number.isFinite(t) && t >= cutoff24h) {
        summary.last24h++;
        if (item.severity === 'fatal') summary.fatal++;
        else if (item.severity === 'error') summary.error++;
        else summary.warning++;
      }
    }
    return {
      incidents: items.slice(0, Math.max(1, Math.min(200, Number(limit) || 50))),
      summary,
      paths: {
        logsDir,
        incidentsPath,
        runtimeLogPath,
        crashesDir,
        exportsDir,
        latestHandoffPath
      }
    };
  }

  function getIncident(incidentId) {
    if (!incidentId) return null;
    for (let i = recentIncidents.length - 1; i >= 0; i--) {
      if (recentIncidents[i].incidentId === incidentId) return recentIncidents[i];
    }
    return null;
  }

  function exportHandoffBundle(incidentId = null) {
    ensureDirs();
    const target = incidentId ? getIncident(incidentId) : (recentIncidents.at(-1) || null);
    const md = buildAiHandoffMarkdown(target);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const suffix = target ? `-${target.incidentId}` : '';
    const filePath = join(exportsDir, `ai-handoff-${stamp}${suffix}.md`);
    writeFileSync(filePath, md, { mode: 0o600 });
    try { writeFileSync(latestHandoffPath, md, { mode: 0o600 }); } catch {}
    pruneOldFiles(exportsDir, 30);
    return { filePath, latestHandoffPath, markdown: md, incidentId: target?.incidentId || null };
  }

  function clearMemoryIncidents() {
    recentIncidents.length = 0;
  }

  return {
    paths: {
      logsDir,
      crashesDir,
      exportsDir,
      incidentsPath,
      runtimeLogPath,
      legacyDiagPath,
      latestHandoffPath
    },
    logRuntime,
    recordIncident,
    listIncidents,
    getIncident,
    readRuntimeLog,
    buildAiHandoffMarkdown,
    writeLatestHandoff,
    exportHandoffBundle,
    clearMemoryIncidents
  };
}
