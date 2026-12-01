// Centralized Error, Crash & Diagnostics Center for Antigravity Workbench.
// Strict rule: zero innerHTML usage; pure DOM API only.

export const HTTP_STATUS_MAP = Object.freeze({
  0: { text: 'Network Error', zh: '网络连接失败或本地服务未响应' },
  200: { text: 'OK', zh: '请求成功' },
  201: { text: 'Created', zh: '创建成功' },
  202: { text: 'Accepted', zh: '已受理（后台执行）' },
  204: { text: 'No Content', zh: '请求成功（无内容）' },
  400: { text: 'Bad Request', zh: '请求参数有误' },
  401: { text: 'Unauthorized', zh: '账号登录已失效' },
  403: { text: 'Forbidden', zh: '访问鉴权失败或无权限' },
  404: { text: 'Not Found', zh: '请求的资源或接口不存在' },
  405: { text: 'Method Not Allowed', zh: '不支持的请求方式' },
  408: { text: 'Request Timeout', zh: '请求超时' },
  409: { text: 'Conflict', zh: '操作状态冲突' },
  412: { text: 'Precondition Failed', zh: '前置依赖尚未就绪' },
  413: { text: 'Payload Too Large', zh: '内容体积超出上限' },
  415: { text: 'Unsupported Media Type', zh: '不支持的上传格式' },
  429: { text: 'Too Many Requests', zh: '请求频率超限或额度不足' },
  500: { text: 'Internal Server Error', zh: '工作台后端内部异常' },
  502: { text: 'Bad Gateway', zh: '后端或上游进程异常' },
  503: { text: 'Service Unavailable', zh: '服务暂时不可用' },
  504: { text: 'Gateway Timeout', zh: '服务响应超时' }
});

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function httpStatusLabel(status) {
  if (status === null || status === undefined || status === '') return '';
  const n = Number(status);
  if (!Number.isFinite(n)) return String(status);
  const info = HTTP_STATUS_MAP[n];
  return info ? `${n} ${info.text}` : `HTTP ${n}`;
}

export function httpStatusMeaning(status) {
  const n = Number(status);
  if (!Number.isFinite(n)) return '';
  return HTTP_STATUS_MAP[n]?.zh || (n >= 500 ? '服务端异常' : (n >= 400 ? '客户端请求异常' : ''));
}

export class WorkbenchApiError extends Error {
  constructor(message, details = {}) {
    super(message || '请求未能完成。');
    this.name = 'WorkbenchApiError';
    this.code = details.code || (details.httpStatus !== undefined ? `AG_HTTP_${details.httpStatus}` : 'AG_HTTP_500');
    this.httpStatus = details.httpStatus ?? null;
    this.httpStatusText = details.httpStatusText || httpStatusLabel(details.httpStatus);
    this.httpStatusZh = details.httpStatusZh || httpStatusMeaning(details.httpStatus);
    this.incidentId = details.incidentId || null;
    this.requestId = details.requestId || null;
    this.severity = details.severity || ((details.httpStatus === 409 || details.httpStatus === 412) ? 'warning' : 'error');
    this.title = details.title || '';
    this.suggestion = details.suggestion || '';
    this.upstreamCode = details.upstreamCode || null;
    this.rawDetail = details.rawDetail || '';
    this.logPath = details.logPath || '';
    this.method = details.method || '';
    this.route = details.route || '';
    this.layer = details.layer || 'server';
    this.handledByErrorCenter = false;
  }
}

export function createErrorCenter({
  icon,
  api,
  copyText,
  showToast,
  getPrefs,
  savePref,
  getAppContext,
  onReconnectCli,
  onOpenDiagnostics,
  onBadgeChange
}) {
  const breadcrumbs = [];
  const MAX_BREADCRUMBS = 35;
  const localIncidents = [];
  const MAX_LOCAL_INCIDENTS = 120;
  let unreadCount = 0;

  // Modal state (supports aggregating multiple errors cleanly while open)
  let modalItems = [];
  let modalIndex = 0;
  let lastPopupSignature = '';
  let lastPopupAt = 0;
  let reportingInFlight = false;

  function recordBreadcrumb(category, message, extra = {}) {
    breadcrumbs.push({
      ts: new Date().toISOString().slice(11, 23),
      category: String(category || 'event'),
      message: String(message || '').slice(0, 260),
      ...extra
    });
    if (breadcrumbs.length > MAX_BREADCRUMBS) {
      breadcrumbs.splice(0, breadcrumbs.length - MAX_BREADCRUMBS);
    }
  }

  function getBreadcrumbs() {
    return breadcrumbs.slice();
  }

  function emitBadge() {
    onBadgeChange?.({
      unreadCount,
      totalCount: localIncidents.length,
      latest: localIncidents[0] || null
    });
  }

  function severityLabel(sev) {
    if (sev === 'fatal') return '严重崩溃';
    if (sev === 'warning') return '状态警告';
    return '运行异常';
  }

  function layerLabel(layer) {
    const map = {
      host: '宿主插件 (Host)',
      server: '本地后端 (Server)',
      acp: 'Antigravity CLI (ACP)',
      ui: '工作台界面 (UI)',
      network: '网络通信 (Network)',
      speech: '本地语音 (Speech)'
    };
    return map[layer] || layer || '未知层级';
  }

  function normalizeClientIncident(input, meta = {}) {
    if (input && typeof input === 'object' && input.incidentId && input.code && !(input instanceof Error)) {
      return {
        ...input,
        breadcrumbs: Array.isArray(input.breadcrumbs) && input.breadcrumbs.length
          ? input.breadcrumbs
          : getBreadcrumbs()
      };
    }

    const isApiErr = input instanceof WorkbenchApiError;
    const isErrObj = input instanceof Error;
    const httpStatus = meta.httpStatus ?? (isApiErr ? input.httpStatus : (input?.httpStatus ?? null));
    const code = meta.code
      || (isApiErr ? input.code : null)
      || (typeof input?.code === 'string' && input.code ? input.code : null)
      || (httpStatus !== null ? (httpStatus === 0 ? 'AG_NET_OFFLINE' : `AG_HTTP_${httpStatus}`) : 'AG_UI_UNCAUGHT');

    const severity = meta.severity
      || (isApiErr ? input.severity : null)
      || input?.severity
      || (httpStatus === 0 || code === 'AG_UI_UNCAUGHT' || code.includes('HOST_') ? 'fatal'
        : ((httpStatus === 409 || httpStatus === 412) ? 'warning' : 'error'));

    const statusText = (isApiErr && input.httpStatusText) || httpStatusLabel(httpStatus);
    const statusZh = (isApiErr && input.httpStatusZh) || httpStatusMeaning(httpStatus);

    return {
      incidentId: meta.incidentId || (isApiErr ? input.incidentId : null) || input?.incidentId || ('UI-' + Date.now().toString(36).toUpperCase()),
      timestamp: meta.timestamp || input?.timestamp || new Date().toISOString(),
      severity,
      layer: meta.layer || (isApiErr ? input.layer : null) || input?.layer || (httpStatus === 0 ? 'network' : 'ui'),
      code,
      httpStatus,
      httpStatusText: statusText || null,
      httpStatusZh: statusZh || null,
      upstreamCode: meta.upstreamCode || (isApiErr ? input.upstreamCode : null) || input?.upstreamCode || null,
      requestId: meta.requestId || (isApiErr ? input.requestId : null) || input?.requestId || null,
      title: meta.title || (isApiErr ? input.title : '') || input?.title || (statusText ? `请求异常 (${statusText})` : '工作台运行异常'),
      message: meta.message || (isErrObj ? input.message : String(input || '发生未知错误。')),
      suggestion: meta.suggestion || (isApiErr ? input.suggestion : '') || input?.suggestion || '请点击「一键复制给 AI 排查」，把完整错误码和日志交给 AI 定位修复。',
      rawDetail: meta.rawDetail || (isApiErr ? input.rawDetail : '') || input?.rawDetail || '',
      stack: meta.stack || (isErrObj ? (input.stack || '') : (input?.stack || '')),
      context: {
        ...(getAppContext?.() || {}),
        ...(isApiErr ? { method: input.method, route: input.route } : {}),
        ...(meta.context || {}),
        ...(input?.context || {})
      },
      breadcrumbs: getBreadcrumbs(),
      logPaths: {
        incidentsPath: (isApiErr && input.logPath) || input?.logPaths?.incidentsPath || '~/Library/Application Support/AI Workbench/logs/incidents.jsonl'
      }
    };
  }

  function pushLocalIncident(incident, { countUnread = true } = {}) {
    const existingIdx = localIncidents.findIndex(x => x.incidentId === incident.incidentId);
    if (existingIdx >= 0) {
      localIncidents[existingIdx] = incident;
    } else {
      localIncidents.unshift(incident);
      if (localIncidents.length > MAX_LOCAL_INCIDENTS) {
        localIncidents.length = MAX_LOCAL_INCIDENTS;
      }
      if (countUnread && incident.severity !== 'warning') {
        unreadCount++;
      }
    }
    emitBadge();
  }

  async function reportClientIncidentToServer(incident) {
    if (reportingInFlight) return incident;
    if (incident.httpStatus === 0) return incident;
    // If server already assigned an ERR-* incidentId, no need to duplicate write.
    if (String(incident.incidentId || '').startsWith('ERR-')) return incident;
    reportingInFlight = true;
    try {
      const resp = await api('incidents', {
        severity: incident.severity,
        layer: incident.layer,
        code: incident.code,
        httpStatus: incident.httpStatus,
        upstreamCode: incident.upstreamCode,
        requestId: incident.requestId,
        title: incident.title,
        message: incident.message,
        suggestion: incident.suggestion,
        rawDetail: incident.rawDetail,
        stack: incident.stack,
        context: incident.context,
        breadcrumbs: incident.breadcrumbs
      }, 'POST', { silentError: true, skipBreadcrumb: true });
      const data = await resp.json();
      if (data?.incident) {
        const idx = localIncidents.findIndex(x => x.incidentId === incident.incidentId);
        Object.assign(incident, data.incident);
        if (idx >= 0) localIncidents[idx] = incident;
        if (modalItems.includes(incident)) renderErrorDialog();
        emitBadge();
      }
    } catch {
      // Never recurse on logging failures.
    } finally {
      reportingInFlight = false;
    }
    return incident;
  }

  function buildClientFallbackHandoff(incident) {
    const lines = [
      '# Antigravity 模式 · AI 故障排查交接包（前端快照）',
      '',
      `> 生成时间：${new Date().toISOString()}`,
      `> 给接手排查的 AI：请结合下述错误码、HTTP 状态码、堆栈与最近请求轨迹快速定位问题。`,
      '',
      '## 1. 异常详情',
      `- **事件 ID**: \`${incident.incidentId}\``,
      `- **严重级别**: \`${String(incident.severity || 'error').toUpperCase()}\``,
      `- **触发层级**: \`${incident.layer}\``,
      `- **规范错误码**: \`${incident.code}\``,
      ...(incident.httpStatus !== null && incident.httpStatus !== undefined
        ? [`- **HTTP 状态码**: \`${incident.httpStatusText || incident.httpStatus}\`${incident.httpStatusZh ? `（${incident.httpStatusZh}）` : ''}`]
        : []),
      ...(incident.upstreamCode ? [`- **底层 / 上游错误码**: \`${incident.upstreamCode}\``] : []),
      ...(incident.requestId ? [`- **请求 ID**: \`${incident.requestId}\``] : []),
      `- **发生时间**: \`${incident.timestamp}\``,
      `- **错误描述**: ${incident.message}`,
      `- **排查建议**: ${incident.suggestion}`,
      `- **本地日志路径**: \`${incident.logPaths?.incidentsPath || '~/Library/Application Support/AI Workbench/logs/incidents.jsonl'}\``,
      ''
    ];
    if (incident.context && Object.keys(incident.context).length) {
      lines.push('## 2. 上下文', '```json', JSON.stringify(incident.context, null, 2), '```', '');
    }
    if (incident.rawDetail) {
      lines.push('## 3. 原始详情', '```text', incident.rawDetail, '```', '');
    }
    if (incident.stack) {
      lines.push('## 4. 调用堆栈', '```text', incident.stack, '```', '');
    }
    if (incident.breadcrumbs?.length) {
      lines.push('## 5. 最近操作与 API 请求轨迹 (Breadcrumbs)', '```text');
      for (const b of incident.breadcrumbs) {
        const st = b.status !== undefined ? ` [HTTP ${b.status}]` : '';
        lines.push(`${b.ts || ''} [${b.category || 'event'}] ${b.message || ''}${st}`);
      }
      lines.push('```', '');
    }
    lines.push(
      '## 6. 维护入口',
      '- 维护手册：工作台安装目录下的 `RECOVERY_AND_MAINTENANCE.md`',
      '- 最新交接文件：`~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md`'
    );
    return lines.join('\n');
  }

  async function copyAiHandoff(incident = null) {
    let markdown = '';
    if (!incident || String(incident.incidentId || '').startsWith('ERR-')) {
      try {
        const qs = incident?.incidentId ? `?id=${encodeURIComponent(incident.incidentId)}` : '';
        const resp = await api('incidents/handoff' + qs, undefined, 'GET', { silentError: true, skipBreadcrumb: true });
        const data = await resp.json();
        if (data?.markdown) markdown = data.markdown;
      } catch {}
    }
    if (!markdown) {
      markdown = incident
        ? buildClientFallbackHandoff(incident)
        : buildClientFallbackHandoff(localIncidents[0] || normalizeClientIncident('手动导出诊断快照', { severity: 'warning', code: 'AG_MANUAL_SNAPSHOT' }));
    }
    await copyText(markdown, '已复制 AI 故障排查交接包，可直接粘贴发给 AI');
  }

  // --- Error Popup Dialog (#error-dialog) ---
  function renderErrorDialog() {
    const dlg = document.querySelector('#error-dialog');
    if (!dlg || !modalItems.length) return;
    const item = modalItems[Math.max(0, Math.min(modalIndex, modalItems.length - 1))];

    const iconHost = dlg.querySelector('#error-dialog-icon');
    const titleEl = dlg.querySelector('#error-dialog-title');
    const badgesEl = dlg.querySelector('#error-dialog-badges');
    const pagerEl = dlg.querySelector('#error-dialog-pager');
    const bodyEl = dlg.querySelector('#error-dialog-body');
    const actionsEl = dlg.querySelector('#error-dialog-actions');

    const sev = item.severity || 'error';
    dlg.dataset.severity = sev;

    iconHost.replaceChildren(icon(sev === 'warning' ? 'warning-triangle-outline' : 'warning-outline', { size: 20 }));
    titleEl.textContent = item.title || (sev === 'fatal' ? 'Antigravity 发生严重异常' : '操作未能完成');

    badgesEl.replaceChildren();
    badgesEl.append(el('span', `err-badge is-${sev}`, severityLabel(sev)));
    if (item.httpStatus !== null && item.httpStatus !== undefined) {
      const statusText = item.httpStatusText || httpStatusLabel(item.httpStatus);
      badgesEl.append(el('span', 'err-badge is-http', `HTTP ${statusText}`));
    }
    badgesEl.append(el('span', 'err-badge is-code', item.code || 'AG_UNKNOWN'));
    if (item.upstreamCode) {
      badgesEl.append(el('span', 'err-badge is-upstream', `底层 ${item.upstreamCode}`));
    }

    pagerEl.replaceChildren();
    if (modalItems.length > 1) {
      pagerEl.hidden = false;
      const prevBtn = el('button', 'icon-btn err-pager-btn');
      prevBtn.type = 'button';
      prevBtn.title = '上一条异常';
      prevBtn.disabled = modalIndex <= 0;
      prevBtn.append(icon('chevron-left-outline', { size: 14 }));
      prevBtn.onclick = () => { modalIndex = Math.max(0, modalIndex - 1); renderErrorDialog(); };

      const counter = el('span', 'err-pager-count', `${modalIndex + 1} / ${modalItems.length}`);

      const nextBtn = el('button', 'icon-btn err-pager-btn');
      nextBtn.type = 'button';
      nextBtn.title = '下一条异常';
      nextBtn.disabled = modalIndex >= modalItems.length - 1;
      nextBtn.append(icon('chevron-right-outline', { size: 14 }));
      nextBtn.onclick = () => { modalIndex = Math.min(modalItems.length - 1, modalIndex + 1); renderErrorDialog(); };

      pagerEl.append(prevBtn, counter, nextBtn);
    } else {
      pagerEl.hidden = true;
    }

    bodyEl.replaceChildren();

    const msgBox = el('div', 'err-message-box', item.message || '发生了未知错误。');
    bodyEl.append(msgBox);

    if (item.suggestion) {
      const sugBox = el('div', 'err-suggestion-box');
      const sugHead = el('div', 'err-suggestion-head');
      sugHead.append(icon('info-outline', { size: 14 }), el('span', '', '建议处理方式'));
      sugBox.append(sugHead, el('div', 'err-suggestion-text', item.suggestion));
      bodyEl.append(sugBox);
    }

    const metaGrid = el('dl', 'err-meta-grid');
    const addMeta = (k, v, mono = false) => {
      if (!v) return;
      metaGrid.append(el('dt', '', k), el('dd', mono ? 'is-mono' : '', v));
    };
    addMeta('事件追踪 ID', item.incidentId, true);
    addMeta('触发层级', layerLabel(item.layer));
    if (item.httpStatus !== null && item.httpStatus !== undefined) {
      addMeta('HTTP 状态', `${item.httpStatusText || httpStatusLabel(item.httpStatus)}${item.httpStatusZh ? ' · ' + item.httpStatusZh : ''}`, true);
    }
    if (item.context?.method || item.context?.route) {
      addMeta('请求接口', `${item.context.method || ''} ${item.context.route || ''}`.trim(), true);
    }
    if (item.requestId) addMeta('请求 ID', item.requestId, true);
    addMeta('发生时间', new Date(item.timestamp).toLocaleString('zh-CN', { hour12: false }), true);
    addMeta('本地日志', item.logPaths?.incidentsPath || '~/Library/Application Support/AI Workbench/logs/incidents.jsonl', true);
    bodyEl.append(metaGrid);

    // Collapsible technical details for developers / AI
    const details = document.createElement('details');
    details.className = 'err-tech-details';
    const summary = el('summary', 'err-tech-summary', '技术详情、堆栈与请求轨迹（已同步写入本地日志）');
    details.append(summary);

    const techContent = el('div', 'err-tech-content');
    const techBlocks = [];
    if (item.rawDetail) techBlocks.push('=== 原始错误详情 ===\n' + item.rawDetail);
    if (item.stack) techBlocks.push('=== 调用堆栈 ===\n' + item.stack);
    if (item.context && Object.keys(item.context).length) {
      techBlocks.push('=== 上下文 ===\n' + JSON.stringify(item.context, null, 2));
    }
    if (Array.isArray(item.breadcrumbs) && item.breadcrumbs.length) {
      const crumbs = item.breadcrumbs.slice(-15).map(b => {
        const st = b.status !== undefined ? ` [HTTP ${b.status}]` : '';
        return `${b.ts || ''} [${b.category || 'event'}] ${b.message || ''}${st}`;
      }).join('\n');
      techBlocks.push('=== 最近操作与请求轨迹 (Breadcrumbs) ===\n' + crumbs);
    }
    techContent.append(el('pre', 'err-tech-pre', techBlocks.join('\n\n') || '无额外堆栈信息'));
    details.append(techContent);
    bodyEl.append(details);

    actionsEl.replaceChildren();

    const leftActions = el('div', 'err-actions-left');
    const diagBtn = el('button', 'pill-btn', '运行诊断中心');
    diagBtn.type = 'button';
    diagBtn.onclick = () => {
      dlg.close();
      onOpenDiagnostics?.();
    };
    leftActions.append(diagBtn);

    if (item.layer === 'acp' || String(item.code || '').includes('ACP') || String(item.code || '').includes('TURN')) {
      const reconBtn = el('button', 'pill-btn', '重连 CLI');
      reconBtn.type = 'button';
      reconBtn.onclick = () => {
        dlg.close();
        onReconnectCli?.();
      };
      leftActions.append(reconBtn);
    } else if (item.severity === 'fatal' && (item.layer === 'ui' || item.layer === 'network')) {
      const reloadBtn = el('button', 'pill-btn', '刷新界面');
      reloadBtn.type = 'button';
      reloadBtn.onclick = () => window.location.reload();
      leftActions.append(reloadBtn);
    }

    const rightActions = el('div', 'err-actions-right');
    const copyBtn = el('button', 'pill-btn is-primary err-copy-ai-btn');
    copyBtn.type = 'button';
    copyBtn.append(icon('copy-outline', { size: 14 }), el('span', '', '一键复制给 AI 排查'));
    copyBtn.onclick = () => void copyAiHandoff(item);

    const closeBtn = el('button', 'pill-btn', '关闭');
    closeBtn.type = 'button';
    closeBtn.onclick = () => dlg.close();

    rightActions.append(closeBtn, copyBtn);
    actionsEl.append(leftActions, rightActions);
  }

  function openErrorDialog(incident) {
    const dlg = document.querySelector('#error-dialog');
    if (!dlg) return;
    if (!dlg.open) {
      modalItems = [incident];
      modalIndex = 0;
      renderErrorDialog();
      dlg.showModal();
    } else {
      const existing = modalItems.findIndex(x => x.incidentId === incident.incidentId);
      if (existing >= 0) {
        modalItems[existing] = incident;
        modalIndex = existing;
      } else {
        modalItems.push(incident);
        modalIndex = modalItems.length - 1;
      }
      renderErrorDialog();
    }
    unreadCount = 0;
    emitBadge();
  }

  function shouldAutoPopup(incident, forceModal) {
    if (forceModal === true) return true;
    if (forceModal === false) return false;
    const mode = getPrefs?.()?.errorPopupMode || 'all';
    if (incident.severity === 'fatal') return true;
    if (mode === 'fatal-only') {
      return Boolean(incident.httpStatus !== null && incident.httpStatus >= 500);
    }
    return incident.severity !== 'warning';
  }

  function handleError(err, opts = {}) {
    if (!err) return null;
    if (err?.name === 'AbortError') return null;

    const incident = normalizeClientIncident(err, opts);
    if (err instanceof WorkbenchApiError) err.handledByErrorCenter = true;

    pushLocalIncident(incident, { countUnread: !opts.silent });
    recordBreadcrumb('error', `[${incident.code}] ${incident.message}`, {
      status: incident.httpStatus ?? undefined,
      incidentId: incident.incidentId
    });

    if (opts.reportToServer !== false) {
      void reportClientIncidentToServer(incident);
    }

    if (opts.silent) return incident;

    const sig = `${incident.code}|${incident.httpStatus}|${incident.message}`;
    const now = Date.now();
    const isDuplicateBurst = (sig === lastPopupSignature && (now - lastPopupAt) < 1800);

    if (shouldAutoPopup(incident, opts.modal) && !isDuplicateBurst) {
      lastPopupSignature = sig;
      lastPopupAt = now;
      openErrorDialog(incident);
    } else {
      const codePrefix = incident.httpStatus !== null && incident.httpStatus !== undefined
        ? `[${incident.httpStatus} · ${incident.code}] `
        : `[${incident.code}] `;
      showToast(codePrefix + incident.message, 'error', {
        actionLabel: '查看详情',
        onAction: () => openErrorDialog(incident)
      });
    }
    return incident;
  }

  function ingestServerIncident(incident, { popup = true } = {}) {
    if (!incident || typeof incident !== 'object') return;
    const normalized = normalizeClientIncident(incident);
    pushLocalIncident(normalized, { countUnread: true });
    recordBreadcrumb('server-incident', `[${normalized.code}] ${normalized.message}`, {
      status: normalized.httpStatus ?? undefined,
      incidentId: normalized.incidentId
    });
    if (popup && shouldAutoPopup(normalized, undefined)) {
      openErrorDialog(normalized);
    }
  }

  function bindGlobalHandlers() {
    const dlg = document.querySelector('#error-dialog');
    const closeIcon = document.querySelector('#close-error-dialog');
    if (closeIcon && dlg) {
      closeIcon.replaceChildren(icon('close-outline', { size: 16 }));
      closeIcon.onclick = () => dlg.close();
    }
    if (dlg) {
      dlg.addEventListener('close', () => {
        modalItems = [];
        modalIndex = 0;
      });
    }

    window.addEventListener('error', (event) => {
      const errObj = event.error instanceof Error
        ? event.error
        : new Error(event.message || '脚本执行发生未捕获错误');
      handleError(errObj, {
        severity: 'fatal',
        layer: 'ui',
        code: 'AG_UI_UNCAUGHT',
        title: '界面运行时发生未捕获错误',
        context: {
          filename: event.filename || '',
          lineno: event.lineno || 0,
          colno: event.colno || 0
        },
        modal: true
      });
    });

    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      if (reason?.name === 'AbortError') return;
      if (reason instanceof WorkbenchApiError && reason.handledByErrorCenter) return;
      const errObj = reason instanceof Error ? reason : new Error(String(reason || '未处理的异步异常'));
      handleError(errObj, {
        severity: 'error',
        layer: 'ui',
        code: (reason instanceof WorkbenchApiError ? reason.code : 'AG_UI_UNHANDLED_REJECTION'),
        title: reason instanceof WorkbenchApiError ? reason.title : '界面异步任务发生未处理异常',
        modal: true
      });
    });

    // Track coarse user click breadcrumbs for crash context
    document.addEventListener('click', (event) => {
      const btn = event.target?.closest?.('button, a, [role="menuitem"]');
      if (!btn) return;
      const id = btn.id ? `#${btn.id}` : '';
      const label = (btn.getAttribute('aria-label') || btn.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      if (id || label) {
        recordBreadcrumb('ui-click', `${id} ${label}`.trim());
      }
    }, true);
  }

  // --- Diagnostics Tab Renderer ---
  async function renderDiagnosticsTab(body) {
    body.replaceChildren(el('div', 'popup-empty', '正在读取运行诊断与异常日志…'));
    let logFilter = 'ALL';
    try {
      const d = await (await api('diagnostics', undefined, 'GET', { skipBreadcrumb: true })).json();
      body.replaceChildren();

      // 1. Health metrics strip
      const summary = d.incidentsSummary || { total: 0, last24h: 0, fatal: 0, error: 0, warning: 0 };
      const grid = el('div', 'diag-kpi-grid');
      const makeKpi = (label, value, sub, tone = '') => {
        const card = el('div', 'diag-kpi-card' + (tone ? ' is-' + tone : ''));
        card.append(
          el('div', 'diag-kpi-label', label),
          el('div', 'diag-kpi-value', value),
          el('div', 'diag-kpi-sub', sub)
        );
        return card;
      };
      grid.append(
        makeKpi('ACP 后端', d.acpConnected ? '已连接' : '空闲待命', `会话 ${d.openedSessions} · 运行中 ${d.activeTurns}`, d.acpConnected ? 'ok' : ''),
        makeKpi('24h 严重崩溃', String(summary.fatal || 0), '自动写入 crashes/ 快照', (summary.fatal || 0) > 0 ? 'danger' : 'ok'),
        makeKpi('24h 运行异常', String(summary.error || 0), `警告 ${summary.warning || 0} 条`, (summary.error || 0) > 0 ? 'warn' : 'ok'),
        makeKpi('服务运行时长', `${Math.floor((d.uptimeSeconds || 0) / 60)} 分钟`, `Node ${d.nodeVersion || ''} · PID ${d.pid || ''}`)
      );
      body.append(grid);

      // 2. Quick Actions Bar
      const toolbar = el('div', 'diag-toolbar');
      const copyBundleBtn = el('button', 'pill-btn is-primary');
      copyBundleBtn.type = 'button';
      copyBundleBtn.append(icon('copy-outline', { size: 14 }), el('span', '', '一键复制 AI 诊断包'));
      copyBundleBtn.onclick = () => void copyAiHandoff(null);

      const exportBtn = el('button', 'pill-btn', '导出报告文件');
      exportBtn.type = 'button';
      exportBtn.onclick = async () => {
        try {
          const res = await (await api('incidents/export', {})).json();
          showToast(`已导出诊断报告：${res.filePath}`, 'success');
        } catch (err) {
          handleError(err);
        }
      };

      const openDirBtn = el('button', 'pill-btn', '打开日志目录');
      openDirBtn.type = 'button';
      openDirBtn.onclick = async () => {
        try {
          await api('diagnostics/open-logs', {});
        } catch (err) {
          handleError(err);
        }
      };

      const refreshBtn = el('button', 'pill-btn', '刷新');
      refreshBtn.type = 'button';
      refreshBtn.onclick = () => void renderDiagnosticsTab(body);

      toolbar.append(copyBundleBtn, exportBtn, openDirBtn, refreshBtn);
      body.append(toolbar);

      // 3. Log paths info card
      const pathCard = el('div', 'diag-path-note');
      pathCard.append(
        el('strong', '', 'AI 接手排查日志路径'),
        el('div', 'diag-path-line', `最新交接文档：${d.paths?.latestHandoffPath || '~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md'}`),
        el('div', 'diag-path-line', `结构化异常流：${d.paths?.incidentsPath || '~/Library/Application Support/AI Workbench/logs/incidents.jsonl'}`)
      );
      body.append(pathCard);

      // 4. Popup Policy Switch
      const policyRow = el('div', 'setting-row');
      const policyInfo = el('div', 'setting-info');
      policyInfo.append(
        el('strong', '', '异常弹窗策略'),
        el('small', '', '选择出现 404/500、接口错误或崩溃时是否立即弹窗提醒（所有异常均会写入日志）')
      );
      const currentMode = getPrefs?.()?.errorPopupMode || 'all';
      const policyBtns = el('div', 'diag-policy-group');
      for (const opt of [
        { val: 'all', label: '全部异常弹窗' },
        { val: 'fatal-only', label: '仅崩溃/5xx 弹窗' }
      ]) {
        const b = el('button', 'pill-btn' + (currentMode === opt.val ? ' is-primary' : ''), opt.label);
        b.type = 'button';
        b.onclick = () => {
          savePref?.('errorPopupMode', opt.val);
          void renderDiagnosticsTab(body);
        };
        policyBtns.append(b);
      }
      policyRow.append(policyInfo, policyBtns);
      body.append(policyRow);

      // 5. Recent Incidents List
      const incHeader = el('div', 'diag-section-head');
      const incidents = Array.isArray(d.recentIncidents) ? d.recentIncidents : [];
      incHeader.append(el('strong', '', `最近异常与崩溃记录（${incidents.length}）`));
      const incActions = el('div', 'diag-section-actions');

      // Simulation test buttons so user can verify popup + log pipeline anytime
      for (const sim of [
        { kind: '404', label: '演练 404' },
        { kind: '500', label: '演练 500' },
        { kind: '429', label: '演练 429' }
      ]) {
        const sb = el('button', 'pill-btn diag-mini-btn', sim.label);
        sb.type = 'button';
        sb.title = `触发一次安全的模拟 HTTP ${sim.kind} 异常，验证弹窗与日志记录`;
        sb.onclick = async () => {
          try {
            await api('diagnostics/simulate', { kind: sim.kind });
          } catch (err) {
            handleError(err, { modal: true });
            void renderDiagnosticsTab(body);
          }
        };
        incActions.append(sb);
      }

      if (incidents.length) {
        const clearBtn = el('button', 'pill-btn diag-mini-btn', '清空列表');
        clearBtn.type = 'button';
        clearBtn.onclick = async () => {
          try {
            await api('incidents/clear', {});
            localIncidents.length = 0;
            unreadCount = 0;
            emitBadge();
            void renderDiagnosticsTab(body);
          } catch (err) {
            handleError(err);
          }
        };
        incActions.append(clearBtn);
      }
      incHeader.append(incActions);
      body.append(incHeader);

      const listWrap = el('div', 'diag-incident-list');
      if (!incidents.length) {
        listWrap.append(el('div', 'popup-empty', '当前无异常记录，系统运行健康。你可以点击上方「演练 404 / 500」测试弹窗与日志链路。'));
      } else {
        for (const item of incidents.slice(0, 30)) {
          const row = el('button', `diag-incident-row is-${item.severity || 'error'}`);
          row.type = 'button';
          const top = el('div', 'diag-incident-top');
          top.append(el('span', `err-badge is-${item.severity || 'error'}`, severityLabel(item.severity)));
          if (item.httpStatus !== null && item.httpStatus !== undefined) {
            top.append(el('span', 'err-badge is-http', `HTTP ${item.httpStatus}`));
          }
          top.append(el('span', 'err-badge is-code', item.code || 'AG_UNKNOWN'));
          top.append(el('span', 'diag-incident-time', new Date(item.timestamp).toLocaleString('zh-CN', { hour12: false })));

          const msg = el('div', 'diag-incident-msg', item.message || item.title);
          const foot = el('div', 'diag-incident-foot', `${item.incidentId} · ${layerLabel(item.layer)}${item.context?.route ? ' · ' + item.context.route : ''}`);
          row.append(top, msg, foot);
          row.onclick = () => openErrorDialog(item);
          listWrap.append(row);
        }
      }
      body.append(listWrap);

      // 6. Structured Runtime Log Viewer with filter
      const logHead = el('div', 'diag-section-head');
      logHead.append(el('strong', '', '实时运行日志 (runtime.log)'));
      const filterGroup = el('div', 'diag-section-actions');
      const pre = el('pre', 'rules-pre diag-log-pre');
      const allLines = Array.isArray(d.log) ? d.log : [];

      const renderLogLines = () => {
        const filtered = logFilter === 'ALL'
          ? allLines
          : allLines.filter(l => logFilter === 'ERROR'
            ? /\[(ERROR|FATAL)\]/.test(l)
            : /\[WARN\]/.test(l));
        pre.textContent = filtered.join('\n') || '当前筛选条件下暂无日志';
      };

      for (const f of [
        { id: 'ALL', label: '全部' },
        { id: 'ERROR', label: '仅错误/崩溃' },
        { id: 'WARN', label: '仅警告' }
      ]) {
        const fb = el('button', 'pill-btn diag-mini-btn' + (logFilter === f.id ? ' is-primary' : ''), f.label);
        fb.type = 'button';
        fb.onclick = () => {
          logFilter = f.id;
          for (const sib of filterGroup.querySelectorAll('button')) {
            sib.classList.toggle('is-primary', sib === fb);
          }
          renderLogLines();
        };
        filterGroup.append(fb);
      }
      logHead.append(filterGroup);
      renderLogLines();
      body.append(logHead, pre);

      unreadCount = 0;
      emitBadge();
    } catch (err) {
      body.replaceChildren(el('div', 'popup-empty', '加载运行诊断失败：' + (err?.message || '未知错误')));
      handleError(err, { modal: false });
    }
  }

  return {
    bindGlobalHandlers,
    recordBreadcrumb,
    getBreadcrumbs,
    handleError,
    ingestServerIncident,
    openErrorDialog,
    copyAiHandoff,
    renderDiagnosticsTab,
    getUnreadCount: () => unreadCount,
    getLatestIncident: () => localIncidents[0] || null
  };
}
