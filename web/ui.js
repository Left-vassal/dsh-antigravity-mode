import { chatLink, extractChatIds } from './chat-links.mjs';
import {
  icon, sparkIcon, permissionIcon, sendArrowIcon, stopSquareIcon, spinnerIcon,
  globalPinIcon, projectPinIcon,
  ensureFallbackSprite, installHostSprite
} from './icons.js';
import { renderMarkdown } from './markdown.js';
import { references } from './references.js';
import { createRightbar } from './rightbar.js';
import { createBeeSprite } from './swarm-view.js';
import { createVehicleSprite } from './parking-view.js';
import { createVoiceController } from './voice.js';
import { createErrorCenter, WorkbenchApiError } from './error-center.js';
import { createSafeGuard } from './safe-guard.js';
import { initLiquidGlass } from './liquid-glass.js';
import { WORKBENCH_RELEASE } from './version.js';
import { domEl, uiBadge, uiInfoHint } from './ui-kit.js';

const guard = createSafeGuard({
  onError: (moduleName, err) => {
    try {
      showToast(`${moduleName} 临时异常（不影响对话）：${err?.message || '请重试'}`, 'error');
    } catch {}
  }
});
guard.safeSync('液态玻璃交互', () => initLiquidGlass());

const $ = sel => document.querySelector(sel);
const key = location.hash.slice(1) || sessionStorage.getItem('workbench-key') || '';
let mediaKey = '';
if (location.hash && key) {
  sessionStorage.setItem('workbench-key', key);
  history.replaceState(null, '', location.pathname);
}

// --- Static Icons Initialization ---
ensureFallbackSprite();
$('#leading-toggle-sidebar').append(icon('panel-left-outline', { size: 16 }));
$('#leading-new-chat').append(icon('new-chat-outline', { size: 16 }));
$('#toggle-sessions-top').append(icon('panel-left-outline', { size: 16 }));
$('#toggle-sessions-inline').append(icon('panel-left-outline', { size: 16 }));
$('#brand-spark').append(sparkIcon(22));
$('#new-chat-icon').append(icon('new-chat-outline', { size: 14, weight: 'medium' }));
$('#nav-skills-icon')?.append(icon('skill-outline', { size: 16 }));
$('#nav-automations-icon')?.append(icon('alarm-clock-outline', { size: 16 }));
$('#tools-picker-icon').append(icon('layers-outline', { size: 13 }));
$('#search-toggle').append(icon('search-outline', { size: 15 }));
$('#search-clear').append(icon('close-fill', { size: 14 }));
$('#view-options-btn').append(icon('sliders-two-outline', { size: 15 }));
$('#add-workspace-btn').append(icon('project-add-outline', { size: 15 }));
$('#open-cli-icon').append(icon('code-outline', { size: 16 }));
$('#settings-icon').append(icon('settings-outline', { size: 16 }));
$('#header-ws-icon').append(icon('folder-open', { size: 13 }));
$('#open-in-chev').append(icon('chevron-down-outline', { size: 12 }));
$('#transcript-mode-chev').append(icon('chevron-down-outline', { size: 12 }));
$('#error-indicator-icon').append(icon('warning-outline', { size: 14 }));
$('#recover-icon').append(icon('refresh-outline', { size: 14 }));
$('#toggle-rightbar').append(icon('panel-left-outline', { size: 16 }));
$('#hero-spark').append(sparkIcon(34));
$('#hero-ws-chev').append(icon('chevron-down-outline', { size: 12 }));
$('#scroll-bottom-btn').append(icon('chevron-down-outline', { size: 16 }));
$('#add-file').append(icon('plus-outline', { size: 14, weight: 'medium' }));
$('#perm-chev').append(icon('chevron-down-outline', { size: 12 }));
$('#gemini-direct-icon')?.append(sparkIcon(13));
$('#model-chev').append(icon('chevron-down-outline', { size: 12 }));
$('#drop-icon').append(icon('upload-outline', { size: 32 }));
$('#close-settings')?.append(icon('close-outline', { size: 16 }));
$('#settings-back-icon')?.append(icon('chevron-left-outline', { size: 14 }));
$('#stop-action').append(stopSquareIcon(13));
for (const span of document.querySelectorAll('#add-menu [data-mi]')) {
  span.append(icon(span.dataset.mi, { size: 15 }));
}

// --- Constants ---
const PERMISSION_MODES = [
  { id: 'plan', name: '仅规划', short: '仅规划', description: '只制定方案并分析代码，不修改工作区文件或执行高危命令。' },
  { id: 'default', name: '默认确认', short: '默认确认', description: 'CLI 执行编辑或终端命令时弹窗请求你授权。' },
  { id: 'accept-edits', name: '自动接受编辑', short: '自动编辑', description: '自动批准工作区内的文件修改，执行终端命令仍需确认。' },
  { id: 'auto', name: '自动审批', short: '自动', description: '自动批准常规编辑和安全命令，高风险操作前询问。' },
  { id: 'turbo', name: 'Turbo 全自动', short: 'Turbo', description: '自动批准 CLI 提交的所有工具调用与文件操作请求。' }
];

const HERO_QUICK_ITEMS = [
  { label: '蜂群协作 /swarm', text: '/swarm ', ico: 'agent-preset-outline' },
  { label: '制定方案 /plan', text: '/plan ', ico: 'plan-outline' },
  { label: '长程目标 /goal', text: '/goal ', ico: 'goal-outline' },
  { label: '多代理增强 /boost', text: '/boost ', ico: 'enhance-outline' },
  { label: '压缩上下文 /compact', text: '/compact', ico: 'compact-outline', autoSend: false },
  { label: '浏览项目文件', action: 'files', ico: 'folder-open-outline' }
];

const DEFAULT_PREFS = {
  theme: 'system', // system | light | dark
  fontSize: 14,
  transcriptView: 'standard', // compact | standard | detailed
  enterBehavior: 'enter', // enter | cmd-enter
  busyEnter: 'queue', // queue | steer
  groupBy: 'workspace', // workspace | flat
  orderBy: 'updated', // updated | manual
  archiveFilter: 'hide', // hide | all | only
  voiceLanguage: 'auto', // auto | zh | en
  voiceDeviceId: '',
  voiceAiRefine: true,
  voiceStripFillers: true,
  quotaAutoRefresh: true,
  fastMcpEnabled: true,
  autoChineseTitle: true,
  memoryGlobalEnabled: true,
  memoryProjectEnabled: true,
  memoryPendingThreshold: 3, // 0 = off, 3, 5
  errorPopupMode: 'all', // all | fatal-only
  favoriteSkills: [],
  favoriteMcps: [],
  recentTools: [], // [{ kind: 'mcp'|'skill', id, label }]
  turnBookmarks: {}, // { [chatId]: number[] }
  auroraEasterUnlocked: false,
  projectOrder: {}, // { [parentPath || '__root__']: string[] }
  partitionOrder: ['pinned', 'projects', 'chats'],
  customPartitions: [], // [{ id: string, name: string }]
  folderPartitionMap: {}, // { [folderPath]: partitionId }
  chatPartitionMap: {} // { [chatId]: partitionId }
};
const dismissedMemoryChats = new Set();

// --- State ---
let chats = [];
let workspaces = [];
let localWorkspace = '';
let chat = null;
let options = [];
let running = false;
let configuring = false;
let creatingChat = false;
let loadingChatOptions = false;
let chatOpenSequence = 0;
let submitting = false;
let midTurnUploadController = null;
let queueCollapsed = true;
let editingQueueId = null;
let editingQueueDraft = null;
let editingQueueOriginalText = '';
let queueBusyId = null;
let prefs = { ...DEFAULT_PREFS };
let hostTheme = { theme: {}, dark: false };
let sidebarCollapsed = localStorage.getItem('aw.sidebarCollapsed') === '1';
let sidebarWidth = Number(localStorage.getItem('aw.sidebarWidth')) || 240;
let rightbarWidth = Number(localStorage.getItem('aw.rightbarWidth')) || 380;
let searchExpanded = false;
let searchResults = null;
let searchFolders = [];
let renameTarget = null;
let activeProjectHubPath = null;
let activeColorFilter = '';
let activeProjectHubData = null;
let projectHubSearchQuery = '';
let projectHubSearchResults = null;
let projectHubIncludeSubfolders = true;
let projectDialogParentPath = null;
let projectDialogSelectedColor = 'blue';
let projectRulesTargetPath = null;
let moveChatTarget = null;
let todoExpanded = true;
let threadPlanExpanded = true;
let threadPlanFeedbackOpen = false;
let threadPlanFeedbackDraft = '';
let briefPreviewDlg = null;
let livePollingTimer = 0;
let accountQuota = null;
let geminiBridgeState = null;
let quotaCountdownTimer = 0;
let titlesStatus = null;
let titlesStatusHook = null;

const PROJECT_COLOR_OPTIONS = [
  { id: 'blue', label: '海蓝', hex: '#3b82f6' },
  { id: 'purple', label: '暮紫', hex: '#8b5cf6' },
  { id: 'green', label: '翠绿', hex: '#10b981' },
  { id: 'amber', label: '琥珀', hex: '#f59e0b' },
  { id: 'rose', label: '绯红', hex: '#f43f5e' },
  { id: 'teal', label: '青碧', hex: '#14b8a6' },
  { id: 'slate', label: '石板', hex: '#64748b' }
];
const PROJECT_COLOR_MAP = new Map(PROJECT_COLOR_OPTIONS.map(c => [c.id, c.hex]));

const jobs = new Map(); // chatId -> { approval?, question?, activity?, startedAt? }
const completedChats = new Set(); // chatIds that recently completed a turn without error
const failedChats = new Set(); // chatIds that recently failed in this session
const collapsedWorkspaces = new Set(JSON.parse(localStorage.getItem('aw.collapsedWs') || '[]'));
const expandedWatermarkWorkspaces = new Set();
const expandedDisclosures = new Set(); // `${chatId}:${msgIdx}:${blockIdx}`
const expandedProcessGroups = new Set(); // `${chatId}:${msgIdx}:g${segIdx}`
const collapsedQuestionBlocks = new Set(); // `${chatId}:${msgIdx}:${blockIdx}`
const questionDrafts = new Map(); // key -> { index, minimized, submitting, feedback, answers }
const openPopovers = new Set();

// --- Toast & Status ---
let lastHandledErrorToast = { text: '', at: 0 };
function showToast(text, tone = 'info', opts = {}) {
  if (tone === 'error' && !opts.force && !opts.actionLabel) {
    if (lastHandledErrorToast.text && text === lastHandledErrorToast.text && (Date.now() - lastHandledErrorToast.at) < 800) {
      return;
    }
  }
  const host = $('#toast-host');
  const item = document.createElement('div');
  item.className = 'toast-item' + (tone === 'error' ? ' is-error' : '');
  item.append(icon(tone === 'success' ? 'check-circle-fill' : tone === 'error' ? 'warning-outline' : 'info-outline', { size: 16 }));
  const span = document.createElement('span');
  span.className = 'toast-text';
  span.textContent = text;
  item.append(span);
  if (opts.actionLabel && typeof opts.onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = opts.actionLabel;
    btn.onclick = () => {
      item.remove();
      opts.onAction();
    };
    item.append(btn);
  }
  host.append(item);
  setTimeout(() => item.remove(), opts.actionLabel ? 5600 : 3200);
}

let statusAutoHideTimer = 0;
function status(text = '', error = false) {
  const bar = $('#status-bar');
  const el = $('#status');
  clearTimeout(statusAutoHideTimer);
  el.textContent = text;
  el.classList.toggle('is-error', error);
  bar.hidden = !text;
  if (text && !error) {
    statusAutoHideTimer = setTimeout(() => {
      if (el.textContent === text) {
        el.textContent = '';
        bar.hidden = true;
      }
    }, 3600);
  }
}

// --- API ---
let errorCenter = null;

async function api(path, payload, methodOverride, opts = {}) {
  const method = methodOverride || (payload === undefined ? 'GET' : 'POST');
  const fullPath = '/api/' + path;
  let response;
  try {
    response = await fetch(fullPath, {
      method,
      headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      ...(opts.signal ? { signal: opts.signal } : {})
    });
  } catch (netErr) {
    if (netErr?.name === 'AbortError') throw netErr;
    if (!opts.skipBreadcrumb) {
      errorCenter?.recordBreadcrumb('api', `${method} ${fullPath}`, { status: 0 });
    }
    const apiErr = new WorkbenchApiError(
      '无法连接到 Antigravity 本地服务（网络连接中断或服务已停止）。',
      {
        code: 'AG_NET_OFFLINE',
        httpStatus: 0,
        severity: 'fatal',
        layer: 'network',
        title: '无法连接到本地工作台服务 (HTTP 0)',
        suggestion: '本地服务进程可能已重启或异常退出，请切回正常模式后重新进入 Antigravity，或重启 DeepSeek Harness。',
        rawDetail: netErr?.message || String(netErr || ''),
        method,
        route: fullPath
      }
    );
    if (!opts.silentError && errorCenter) {
      lastHandledErrorToast = { text: apiErr.message, at: Date.now() };
      errorCenter.handleError(apiErr);
    }
    throw apiErr;
  }

  if (!opts.skipBreadcrumb) {
    errorCenter?.recordBreadcrumb('api', `${method} ${fullPath}`, { status: response.status });
  }

  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    const msg = data.error || `请求未能完成（HTTP ${response.status}）。`;
    const apiErr = new WorkbenchApiError(msg, {
      code: data.code,
      httpStatus: data.httpStatus ?? response.status,
      httpStatusText: data.httpStatusText,
      httpStatusZh: data.httpStatusZh,
      incidentId: data.incidentId,
      requestId: data.requestId || response.headers.get('x-request-id'),
      severity: data.severity,
      title: data.title,
      suggestion: data.suggestion,
      upstreamCode: data.upstreamCode,
      rawDetail: data.rawDetail,
      logPath: data.logPath,
      method,
      route: fullPath,
      layer: data.layer || 'server'
    });
    if (!opts.silentError && errorCenter) {
      lastHandledErrorToast = { text: apiErr.message, at: Date.now() };
      errorCenter.handleError(apiErr);
    }
    throw apiErr;
  }
  return response;
}

const chatPath = action => 'chats/' + chat.id + '/' + action;

function notifyHostStatus() {
  if (window.parent === window) return;
  let runningCount = 0;
  let pendingApprovalCount = 0;
  let pendingQuestionCount = 0;
  for (const [cid, job] of jobs.entries()) {
    runningCount++;
    const item = chats.find(c => c.id === cid);
    if (job.question || item?.waitingQuestion) pendingQuestionCount++;
    else if (job.approval || item?.waitingApproval) pendingApprovalCount++;
  }
  for (const item of chats) {
    if (jobs.has(item.id)) continue;
    if (item.waitingQuestion) pendingQuestionCount++;
    else if (item.waitingApproval) pendingApprovalCount++;
    if (item.working) runningCount++;
  }
  if (running && !jobs.has(chat?.id) && !chat?.working) runningCount++;
  const completedCount = completedChats.size;
  const errorCount = failedChats.size;
  window.parent.postMessage({
    type: 'workbench-status',
    runningCount,
    pendingApprovalCount,
    pendingQuestionCount,
    errorCount,
    completedCount
  }, '*');
}

// --- Theme & Preferences ---
function applyPreferences() {
  const root = document.documentElement;
  const body = document.body;
  root.style.setProperty('--dsh-content-font-size', (prefs.fontSize || 14) + 'px');

  // Always use our unified Apple Pure Light / Pure OLED Black palette.
  // "system" follows the host's dark/light polarity without letting gray host variables override our pure surfaces.
  for (const prop of [...root.style]) {
    if (prop.startsWith('--dsw-') || prop.startsWith('--ds-')) root.style.removeProperty(prop);
  }
  const isDark = prefs.theme === 'system'
    ? Boolean(hostTheme.dark)
    : prefs.theme === 'dark';
  root.toggleAttribute('data-ds-dark-theme', isDark);
  body.toggleAttribute('data-ds-dark-theme', isDark);
  root.dataset.theme = isDark ? 'dark' : 'light';
  root.style.colorScheme = isDark ? 'dark' : 'light';
  root.style.backgroundColor = isDark ? '#000000' : '#ffffff';
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'workbench-theme', dark: isDark }, '*');
  }

  $('#messages').dataset.transcript = prefs.transcriptView || 'standard';
  updateTranscriptIcon();
  updateControls();
}

async function savePreferences(patch) {
  prefs = { ...prefs, ...patch };
  applyPreferences();
  renderSidebar();
  if (chat) renderMessages(true);
  try {
    await api('preferences', prefs);
    if ($('#settings-dialog')?.open) {
      flashSettingsSaved();
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'fontSize')) {
        requestAnimationFrame(() => syncAllSegmentedThumbs(false));
      }
    }
  } catch {}
}

window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'harness-theme') {
    hostTheme = { theme: data.theme || {}, dark: Boolean(data.dark) };
    if (data.platform) document.documentElement.dataset.platform = data.platform;
    document.documentElement.toggleAttribute('data-fullscreen', Boolean(data.fullscreen));
    if (data.spriteHtml) installHostSprite(data.spriteHtml);
    applyPreferences();
    lastDragRegionsKey = '';
    scheduleWindowDragSync();
  } else if (data.type === 'dsh-pick-directory-result') {
    const resolver = pendingPickResolvers.get(data.requestId);
    if (resolver) {
      pendingPickResolvers.delete(data.requestId);
      resolver(data);
    }
  } else if (data.type === 'workbench-host-focus') {
    lastWindowResumeAt = Date.now();
    windowWasBlurred = false;
    composerUserExplicitZero = false;
    scheduleComposerReturnRepair({ focusIfWasActive: true });
  } else if (data.type === 'workbench-activated') {
    lastWindowResumeAt = Date.now();
    windowWasBlurred = false;
    composerUserExplicitZero = false;
    const ta = $('#input');
    if (window.innerWidth >= 760 && !editingQueueId && !isAnyModalOrOtherFieldActive(ta)) {
      focusComposerAtEnd({ scroll: true });
    } else {
      scheduleComposerReturnRepair({ focusIfWasActive: false });
    }
  } else {
    voice.handleHostMessage(data);
  }
});

const pendingPickResolvers = new Map();
async function pickDirectory(onPicked) {
  if (window.parent && window.parent !== window) {
    const requestId = Math.random().toString(36).slice(2);
    const res = await new Promise((resolve) => {
      pendingPickResolvers.set(requestId, resolve);
      window.parent.postMessage({ type: 'dsh-pick-directory', requestId }, '*');
      setTimeout(() => {
        if (pendingPickResolvers.has(requestId)) {
          pendingPickResolvers.delete(requestId);
          resolve({ supported: false, path: null });
        }
      }, 60000);
    });
    if (res.supported) {
      if (res.path) await onPicked(res.path);
      return;
    }
  }
  if (window.webkit?.messageHandlers?.chooseFolder) {
    window._pendingSwiftFolderCb = onPicked;
    window.webkit.messageHandlers.chooseFolder.postMessage({});
    return;
  }
  window._pendingManualFolderCb = onPicked;
  $('#folder-input').value = chat?.cwd || localWorkspace || '';
  $('#folder-dialog').showModal();
}

window.workbenchFolderSelected = (cwd) => {
  if (!cwd) return;
  const cb = window._pendingSwiftFolderCb;
  window._pendingSwiftFolderCb = null;
  if (cb) void cb(cwd);
  else void createChat(cwd);
};

// --- Layout & Resize Geometry ---
const frame = $('#app-frame');
let frameAnimTimer = 0;
function applyFrameLayout(animate = false) {
  const vw = window.innerWidth;
  const drawer = vw < 760;
  const wasFullscreen = frame.classList.contains('is-rightbar-fullscreen');
  const isFullscreenNow = rightbar.isFullscreen();
  frame.classList.toggle('is-drawer', drawer);
  frame.classList.toggle('is-sidebar-collapsed', sidebarCollapsed);
  frame.classList.toggle('is-rightbar-open', rightbar.isOpen());
  frame.classList.toggle('is-rightbar-fullscreen', isFullscreenNow);

  clearTimeout(frameAnimTimer);
  if (animate && !wasFullscreen && !isFullscreenNow) {
    frame.classList.add('is-animating');
    frameAnimTimer = setTimeout(() => frame.classList.remove('is-animating'), 320);
  } else {
    frame.classList.remove('is-animating');
  }

  const effectiveSidebar = drawer || sidebarCollapsed ? 0 : Math.max(200, Math.min(360, sidebarWidth));
  const effectiveRightbar = rightbar.isOpen()
    ? (rightbar.isFullscreen() ? vw : Math.max(280, Math.min(Math.floor(vw * 0.56), rightbarWidth)))
    : 0;
  frame.style.setProperty('--sidebar-w', effectiveSidebar + 'px');
  frame.style.setProperty('--rightbar-w', effectiveRightbar + 'px');
  $('#leading-seat').hidden = !(drawer || sidebarCollapsed);
  $('#drawer-mask').hidden = !(drawer && !sidebarCollapsed);
  $('#handle-rightbar').hidden = !rightbar.isOpen() || rightbar.isFullscreen();
  const toggleRb = $('#toggle-rightbar');
  toggleRb.hidden = rightbar.isOpen();
  toggleRb.setAttribute('aria-pressed', String(rightbar.isOpen()));
  scheduleWindowDragSync();
}

// --- Dynamic Host Window Drag Regions (macOS hiddenInset titlebar) ---
let dragSyncRaf = 0;
let lastDragRegionsKey = '';
function syncWindowDragRegions() {
  dragSyncRaf = 0;
  if (window.parent === window) return;
  const regions = [];
  const openDialogs = [...document.querySelectorAll('dialog[open]')];
  const settingsOnlyOpen = openDialogs.length === 1 && openDialogs[0]?.id === 'settings-dialog';
  const blocked = Boolean(
    (openDialogs.length > 0 && !settingsOnlyOpen) ||
    openPopovers.size > 0 ||
    ($('#drop-overlay') && !$('#drop-overlay').hidden) ||
    frame.classList.contains('is-dragging')
  );
  if (settingsOnlyOpen && !blocked) {
    const pushSpan = (x1, x2, h = 44) => {
      const left = Math.ceil(Math.max(0, x1));
      const right = Math.floor(Math.min(window.innerWidth, x2));
      if (right - left >= 24) regions.push({ x: left, y: 0, w: right - left, h });
    };
    const sideRect = $('#settings-dialog')?.querySelector('.settings-sidebar')?.getBoundingClientRect();
    const mainRect = $('#settings-dialog')?.querySelector('.settings-main')?.getBoundingClientRect();
    if (sideRect && sideRect.width > 0) {
      pushSpan(Math.max(sideRect.left, 78), sideRect.right - 8, 36);
    }
    if (mainRect && mainRect.width > 0) {
      pushSpan(mainRect.left + 8, mainRect.right - 12, 44);
    }
  } else if (!blocked) {
    const pushSpan = (x1, x2, h = 48) => {
      const left = Math.ceil(Math.max(0, x1));
      const right = Math.floor(Math.min(window.innerWidth, x2));
      if (right - left >= 24) regions.push({ x: left, y: 0, w: right - left, h });
    };

    // 1. Sidebar top strip empty space (between macOS traffic lights and sidebar collapse button)
    const sbStrip = $('#sidebar-top-strip');
    if (sbStrip && !frame.classList.contains('is-sidebar-collapsed') && !frame.classList.contains('is-drawer')) {
      const stripRect = sbStrip.getBoundingClientRect();
      const sbBtn = $('#toggle-sessions-top')?.getBoundingClientRect();
      if (stripRect.width > 0 && stripRect.height > 0) {
        const rightEdge = sbBtn && sbBtn.width > 0 ? sbBtn.left - 6 : stripRect.right - 6;
        pushSpan(Math.max(stripRect.left, 78), rightEdge, Math.min(50, Math.round(stripRect.bottom)));
      }
    }

    // 2. Conversation header empty middle space (between title/workspace cluster and right action buttons)
    const convHeader = document.querySelector('.conv-header');
    if (convHeader && !frame.classList.contains('is-rightbar-fullscreen')) {
      const hdrRect = convHeader.getBoundingClientRect();
      if (hdrRect.width > 0 && hdrRect.height > 0) {
        const hdrH = Math.min(50, Math.round(hdrRect.bottom));
        let leftBound = hdrRect.left + 12;
        const leadingSeat = $('#leading-seat');
        if (leadingSeat && !leadingSeat.hidden) {
          const lr = leadingSeat.getBoundingClientRect();
          if (lr.width > 0) leftBound = Math.max(leftBound, lr.right + 8);
        }
        const titleCluster = document.querySelector('.conv-title-cluster');
        if (titleCluster) {
          for (const child of titleCluster.children) {
            if (child.hidden) continue;
            const r = child.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) leftBound = Math.max(leftBound, r.right + 8);
          }
        }
        let rightBound = hdrRect.right - 12;
        const actions = document.querySelector('.conv-header-actions');
        if (actions) {
          for (const child of actions.children) {
            if (child.hidden) continue;
            const r = child.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) rightBound = Math.min(rightBound, r.left - 8);
          }
        }
        pushSpan(leftBound, rightBound, hdrH);
      }
    }

    // 3. Rightbar header empty gap (between tabs and rightbar action buttons)
    const rbStrip = document.querySelector('.rb-strip');
    if (rbStrip && rightbar.isOpen()) {
      const rbRect = rbStrip.getBoundingClientRect();
      if (rbRect.width > 0 && rbRect.height > 0) {
        const tabsRect = rbStrip.querySelector('.rb-tabs')?.getBoundingClientRect();
        const actsRect = rbStrip.querySelector('.rb-strip-actions')?.getBoundingClientRect();
        if (tabsRect && actsRect) {
          pushSpan(tabsRect.right + 8, actsRect.left - 8, Math.min(50, Math.round(rbRect.bottom)));
        }
      }
    }
  }
  const keyStr = JSON.stringify(regions);
  if (keyStr === lastDragRegionsKey) return;
  lastDragRegionsKey = keyStr;
  window.parent.postMessage({ type: 'workbench-drag-regions', regions }, '*');
}

function scheduleWindowDragSync() {
  if (window.parent === window || dragSyncRaf) return;
  dragSyncRaf = requestAnimationFrame(syncWindowDragRegions);
}

if (window.parent !== window) {
  const dragObserver = new MutationObserver(() => scheduleWindowDragSync());
  dragObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ['open', 'hidden', 'class'],
    subtree: true,
    childList: false
  });
  const headerEl = document.querySelector('.conv-header');
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => scheduleWindowDragSync());
    for (const el of [headerEl, document.querySelector('.conv-title-cluster'), document.querySelector('.conv-header-actions'), $('#sidebar-top-strip'), $('#rightbar')]) {
      if (el) ro.observe(el);
    }
  }
}

let layoutSaveTimer = 0;
function persistLayoutPrefs() {
  const layout = {
    sidebarCollapsed: Boolean(sidebarCollapsed),
    sidebarWidth: Math.round(sidebarWidth),
    rightbarWidth: Math.round(rightbarWidth),
    collapsedWorkspaces: [...collapsedWorkspaces]
  };
  prefs = { ...prefs, layout };
  try {
    localStorage.setItem('aw.sidebarCollapsed', layout.sidebarCollapsed ? '1' : '0');
    localStorage.setItem('aw.sidebarWidth', String(layout.sidebarWidth));
    localStorage.setItem('aw.rightbarWidth', String(layout.rightbarWidth));
    localStorage.setItem('aw.collapsedWs', JSON.stringify(layout.collapsedWorkspaces));
  } catch {}
  clearTimeout(layoutSaveTimer);
  layoutSaveTimer = setTimeout(() => {
    void api('preferences', { layout }, 'POST', { silentError: true, skipBreadcrumb: true }).catch(() => {});
  }, 250);
}

function hydrateLayoutFromPrefs() {
  const layout = prefs?.layout;
  if (!layout || typeof layout !== 'object') return;
  if (typeof layout.sidebarCollapsed === 'boolean') sidebarCollapsed = layout.sidebarCollapsed;
  if (Number.isFinite(Number(layout.sidebarWidth)) && Number(layout.sidebarWidth) >= 200) {
    sidebarWidth = Math.max(200, Math.min(360, Number(layout.sidebarWidth)));
  }
  if (Number.isFinite(Number(layout.rightbarWidth)) && Number(layout.rightbarWidth) >= 280) {
    rightbarWidth = Math.max(280, Math.min(900, Number(layout.rightbarWidth)));
  }
  if (Array.isArray(layout.collapsedWorkspaces)) {
    collapsedWorkspaces.clear();
    for (const p of layout.collapsedWorkspaces) {
      if (typeof p === 'string' && p) collapsedWorkspaces.add(p);
    }
  }
}

function toggleSidebar(force) {
  sidebarCollapsed = force === undefined ? !sidebarCollapsed : !!force;
  persistLayoutPrefs();
  applyFrameLayout(true);
}

$('#toggle-sessions-top').onclick = () => toggleSidebar(true);
$('#toggle-sessions-inline').onclick = () => toggleSidebar(true);
$('#leading-toggle-sidebar').onclick = () => toggleSidebar(false);
$('#drawer-mask').onclick = () => toggleSidebar(true);
window.addEventListener('resize', () => applyFrameLayout(false));

function installResizeHandle(el, side) {
  let startX = 0, baseW = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    startX = e.clientX;
    baseW = side === 'sidebar' ? sidebarWidth : rightbarWidth;
    frame.classList.add('is-dragging');
    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (side === 'sidebar') {
        sidebarWidth = Math.max(200, Math.min(360, baseW + dx));
      } else {
        rightbarWidth = Math.max(280, Math.min(Math.floor(window.innerWidth * 0.6), baseW - dx));
      }
      applyFrameLayout(false);
    };
    const onUp = () => {
      frame.classList.remove('is-dragging');
      persistLayoutPrefs();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  });
}
installResizeHandle($('#handle-sidebar'), 'sidebar');
installResizeHandle($('#handle-rightbar'), 'rightbar');

// Quiet scrollbars in sidebar
const sidebarEl = $('#session-sidebar');
let lingerTimer = 0;
sidebarEl.addEventListener('pointerenter', () => {
  clearTimeout(lingerTimer);
  sidebarEl.classList.remove('quiet-bars');
});
sidebarEl.addEventListener('pointerleave', () => {
  clearTimeout(lingerTimer);
  lingerTimer = setTimeout(() => sidebarEl.classList.add('quiet-bars'), 1600);
});

// --- Popover Management ---
function closePopovers(except) {
  for (const el of openPopovers) {
    if (el === except) continue;
    el.hidden = true;
    openPopovers.delete(el);
    if (el._trigger) el._trigger.setAttribute('aria-expanded', 'false');
    delete el._onEscape;
  }
  if (!except || except.id !== 'model-menu') hideModelInfoTooltip();
}

function positionPopover(el, anchor, { align = 'left', prefer = 'down' } = {}) {
  const rect = anchor ? anchor.getBoundingClientRect() : { left: 20, right: 20, top: 20, bottom: 20 };
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const availUp = Math.max(160, rect.top - 20);
  const availDown = Math.max(160, vh - rect.bottom - 20);
  const openUp = prefer === 'up'
    ? (availUp >= 200 || availUp >= availDown)
    : (availDown < 200 && availUp > availDown);

  if (el.classList.contains('tools-popover')) {
    el.style.maxHeight = Math.min(440, openUp ? availUp : availDown) + 'px';
  }

  el.style.left = '0px';
  el.style.top = '0px';
  const menuRect = el.getBoundingClientRect();

  let left = align === 'right' ? rect.right - menuRect.width : rect.left;
  left = Math.max(12, Math.min(left, vw - menuRect.width - 12));

  let top;
  if (openUp) {
    top = Math.max(12, rect.top - menuRect.height - 8);
  } else {
    top = Math.min(vh - menuRect.height - 12, rect.bottom + 8);
    top = Math.max(12, top);
  }
  el.style.left = left + 'px';
  el.style.top = top + 'px';
}

function openPopover(el, anchor, { align = 'left', prefer = 'down' } = {}) {
  const wasOpen = !el.hidden && openPopovers.has(el);
  closePopovers();
  if (wasOpen) return false;
  el.hidden = false;
  el._trigger = anchor;
  anchor?.setAttribute('aria-expanded', 'true');
  openPopovers.add(el);
  positionPopover(el, anchor, { align, prefer });
  return true;
}

document.addEventListener('pointerdown', (e) => {
  const tip = $('#model-info-tooltip');
  if (tip && !tip.hidden && tip.contains(e.target)) return;
  for (const el of openPopovers) {
    if (el.contains(e.target) || el._trigger?.contains(e.target)) return;
  }
  closePopovers();
}, true);

function insertComposerPrompt(promptText, { replace = false } = {}) {
  const ta = $('#input');
  if (!ta) return;
  let next = ta.value;
  if (replace || !ta.value.trim()) {
    next = promptText;
  } else if (!ta.value.includes(promptText.trim())) {
    next = promptText + ta.value;
  }
  setComposerText(next, { focus: true, scroll: true });
  if (chat) recordDraftText(chat.id, ta.value);
  updateControls();
}

function createParkingSprite(heat = 'calm') {
  return createVehicleSprite('sedan', heat, { size: 'sm', tintByHeat: true });
}

function pickLatestTidyModelAndEffort() {
  const modelOpt = getOption('model');
  const effortOpt = getOption('thought_level');
  const allModels = Array.isArray(modelOpt?.options) ? modelOpt.options : [];
  const candidates = allModels.filter(m => {
    const t = `${m.value || ''} ${m.name || ''}`.toLowerCase();
    return !t.includes('orchestrator') && t.includes('gemini');
  });
  const pool = candidates.length ? candidates : allModels;
  const parseGen = (m) => {
    const t = `${m.value || ''} ${m.name || ''}`.toLowerCase();
    const match = t.match(/gemini[\s\-_]*(\d+(?:\.\d+)?)/);
    return match ? parseFloat(match[1]) : 0;
  };
  const tierRank = (m) => {
    const t = `${m.value || ''} ${m.name || ''}`.toLowerCase();
    if (t.includes('neon') || (t.includes('pro') && !t.includes('lite'))) return 4;
    if (t.includes('carbon')) return 3;
    if (t.includes('hydrogen') || t.includes('flash')) return 2;
    return 1;
  };
  const sorted = [...pool].sort((a, b) => (parseGen(b) - parseGen(a)) || (tierRank(b) - tierRank(a)));
  const bestModel = sorted[0] || null;

  const efforts = Array.isArray(effortOpt?.options) ? effortOpt.options : [];
  const bestEffort = efforts.find(e => {
    const t = `${e.value || ''} ${e.name || ''}`.toLowerCase();
    return t.includes('medium') || t.includes('med') || t.includes('中');
  }) || efforts[Math.floor(efforts.length / 2)] || null;

  return { modelOpt, effortOpt, bestModel, bestEffort };
}

async function startTidyParkingLot(folderPath, folderTitle, tidyOpts = null) {
  if (!folderPath) return;
  const label = folderTitle || basenameOf(folderPath);
  const onlyNew = Boolean(tidyOpts?.onlyNew);
  const cars = Array.isArray(tidyOpts?.cars) ? tidyOpts.cars : [];
  const rosterLines = cars.length
    ? cars.map(v => v.kind === 'file'
        ? `- [${v.bayCode}] 文件：\`_inbox/${v.title}\`（${v.meta}）`
        : `- [${v.bayCode}] 已归档对话：「${v.title}」（ID: \`${v.id}\`，${v.meta}）`
      ).join('\n')
    : '（请现场扫描本目录 `_inbox/` 与未过目已归档对话）';
  try {
    const created = await (await api('chats', {
      cwd: folderPath,
      parkingMeta: true,
      title: onlyNew ? `整理停车场（新车）· ${label}` : `整理停车场 · ${label}`
    })).json();
    draftHydrated.add(created.id);
    draftTextByChat.set(created.id, '');
    if (!chats.some(c => c.id === created.id)) chats.unshift(created);
    activeProjectHubPath = null;
    await openChatItem(created);
    // Dynamically lock to latest-generation flagship Gemini + Medium reasoning (auto-upgrades with CLI models)
    const { modelOpt, effortOpt, bestModel, bestEffort } = pickLatestTidyModelAndEffort();
    if (bestModel && modelOpt?.currentValue !== bestModel.value) {
      await changeOption('model', bestModel.value);
    }
    if (bestEffort && effortOpt?.currentValue !== bestEffort.value) {
      await changeOption('thought_level', bestEffort.value);
    }
    rightbar.markParkingTidyStarted(folderPath, created.id, tidyOpts?.snapshotKeys || null);
    const tidyPrompt = [
      `请作为「分拣管理员」整理当前项目「${label}」（目录：${folderPath}）的停车场${onlyNew ? '（仅处理以下新进车辆，不重复处理旧项）' : ''}：`,
      '',
      '### 本次场内车辆清单（请严格沿用左侧车位编号 `[A01]`/`[A02]` 等，方便我一眼对照停车场）：',
      rosterLines,
      '',
      '### 必须遵守的 5 条硬规则：',
      '1. **先读现行基准（防旧覆盖新）**：先读当前 `AGENTS.md`、上级 `docs/contracts/` 与现行记忆卡片；**现行规则永远大于历史对话**，凡旧内容与现行规则冲突或已过时，一律标「冲突拦截·已过时」直接丢弃，严禁回流覆盖。',
      '2. **输出表格第一列必须写车位号（如 `A01`、`A02`）**：每项写清拟去向（文件仅进 `docs/`、`assets/`、`archive/`；对话提炼须分层：**高频硬行为要求必须写入常驻层 `AGENTS.md` 或 `guardrail` 记忆卡片，长篇说明/背景才进 `docs/`**）与状态（`新增` / `冲突拦截·已过时` / `无有效增量·建议放行` / `疑似更新·需拍板`），并同步把**每一辆车**（包括无有效内容或已过时的车）的极简判断写入 `_inbox/curation-draft.json`（格式：`{ "<chatId>": { "action": "recycle" | "release" | "review", "summary": "一句人话结论", "reason": "2-3句日常大白话，直接说清能解决什么麻烦、带来什么实际好处，用结果导向的自然表达，不带代码名、路径或专业术语", "target": "AGENTS.md 或 docs/...（放行项留空）", "status": "新增 / 建议放行 / 需拍板" } }`），这样停车场列表就会按你的判断亮起对应颜色的提示框，鼠标放到「回收」上还能弹出易懂的人话理由。',
      '3. **规则写法防火墙（严禁污染普通对话 AI）**：凡写入 `AGENTS.md` 或记忆卡片的规则，**只写正向可执行的动作要求**（例：只写「改动后提示用户退出重开应用即可生效」），**严禁写入内部技术背景、事故原因或“严禁按某按键/某词”等负面禁词**；严禁把停车场三桶/分拣/规则治理流程写入普通项目或全局 `AGENTS.md`。',
      '4. **未经我确认绝不落盘**：先停在方案表等我拍板（绝不触碰未归档活跃对话，绝不挪动代码仓/MCP/Skill）。',
      '5. **确认与拒绝闭环**：我确认采纳的项才落盘并更新 `_INDEX.md` 与 `_inbox/tidy-log.md`；**我明确说「不采纳」的车位（如 A02），绝不写入任何文档或规则，但仍调用 `apply_memory_curation(markCurated: true)` 消号让小车开走**，防止以后再冒出来造成错乱。'
    ].join('\n');
    void sendDirectText(tidyPrompt, false, 'normal');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function recycleParkingCar(folderPath, folderTitle, car, existingTidyChatId = '') {
  if (!folderPath || !car?.id) return;
  const label = folderTitle || basenameOf(folderPath);
  const existing = existingTidyChatId ? chats.find(c => c.id === existingTidyChatId && !c.archived) : null;
  try {
    if (existing) {
      activeProjectHubPath = null;
      await openChatItem(existing);
      rightbar.markParkingTidyStarted(folderPath, existing.id, null);
      const confirmMsg = car.recheck
        ? `用户对车位 [${car.bayCode}]「${car.title}」（ID: \`${car.id}\`）点了**复核回收**（此前建议放行，但用户怀疑可能遗漏了干货）：请重新精读该对话再深挖一次；如果确实找到此前漏掉的高价值规矩/契约再经防旧覆盖校验后落盘，**如果复核后确认确实没有任何值得沉淀的新内容，请如实说明并直接调用 \`apply_memory_curation(chatIds: ["${car.id}"], operations: [], markCurated: true)\` 消号，严禁为了凑数硬编废话写入规则或文档**；其他车位保持不动。`
        : `确认**回收并采纳落盘**车位 [${car.bayCode}]「${car.title}」（ID: \`${car.id}\`）：请仅将这一项经防旧覆盖校验后的有效规则/契约落盘（严禁覆盖更新的现行规则；若核查后确认无有效增量则如实说明且不写入任何文件），更新 \`_INDEX.md\` 与 \`_inbox/tidy-log.md\`，并调用 \`apply_memory_curation(chatIds: ["${car.id}"], operations: [], markCurated: true)\` 完成消号；其他未点击的车位先保持不动。`;
      void sendDirectText(confirmMsg, false, 'normal');
      return;
    }
    const created = await (await api('chats', {
      cwd: folderPath,
      parkingMeta: true,
      title: `回收提炼 [${car.bayCode}] · ${car.title.slice(0, 18)}`
    })).json();
    draftHydrated.add(created.id);
    draftTextByChat.set(created.id, '');
    if (!chats.some(c => c.id === created.id)) chats.unshift(created);
    activeProjectHubPath = null;
    await openChatItem(created);
    const { modelOpt, effortOpt, bestModel, bestEffort } = pickLatestTidyModelAndEffort();
    if (bestModel && modelOpt?.currentValue !== bestModel.value) {
      await changeOption('model', bestModel.value);
    }
    if (bestEffort && effortOpt?.currentValue !== bestEffort.value) {
      await changeOption('thought_level', bestEffort.value);
    }
    rightbar.markParkingTidyStarted(folderPath, created.id, null);
    const recyclePrompt = [
      `我已点击**回收**车位 [${car.bayCode}]「${car.title}」（ID: \`${car.id}\`，项目「${label}」，目录：${folderPath}），请直接执行拆解入库：`,
      '1. 先读当前 `AGENTS.md` 与上级 `docs/contracts/` 作为现行基准；**现行规则永远大于历史对话**，凡冲突或已过时的旧结论一律丢弃不写入。',
      '2. 仅提炼未写进代码的 5% 隐性规矩或跨部门契约，严格分层落盘：**高频硬行为要求进常驻层（`AGENTS.md` 或 `guardrail` 记忆卡片），长篇说明进 `docs/`**；写入常驻层时**必须遵守规则写法防火墙：只写正面动作，严禁写入内部技术原因、负面禁词（避免后续对话复读）或后台分拣流程**；同步更新 `_INDEX.md` 与 `_inbox/tidy-log.md`；若确认确实无新增有效规矩则说明即可。',
      `3. 完成后调用 \`apply_memory_curation(chatIds: ["${car.id}"], operations: [], markCurated: true)\` 完成消号。`
    ].join('\n');
    void sendDirectText(recyclePrompt, false, 'normal');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderParkingHeaderBtn() {
  const btn = $('#parking-header-btn');
  const icoEl = $('#parking-header-icon');
  const lblEl = $('#parking-header-label');
  if (!btn || !icoEl || !lblEl) return;
  const pk = chat?.parking;
  if (!chat?.cwd || !pk?.managed) {
    btn.hidden = true;
    return;
  }
  btn.hidden = false;
  const heat = pk.heat || 'calm';
  const total = Number(pk.total) || 0;
  const inboxCount = Number(pk.inboxCount) || 0;
  const pendingArchivedCount = Number(pk.pendingArchivedCount) || 0;
  btn.classList.remove('is-heat-calm', 'is-heat-warm', 'is-heat-hot', 'is-heat-overheat');
  btn.classList.add(`is-heat-${heat}`);
  icoEl.replaceChildren(createParkingSprite(heat));
  const heatLabel = heat === 'overheat' ? '红温冒烟 · 建议立即整理' : heat === 'hot' ? '偏热 · 建议整理' : heat === 'warm' ? '微温' : '冷静';
  lblEl.textContent = total > 0 ? `停车场 · ${total}` : '停车场';
  btn.title = `当前项目停车场（${heatLabel}）：_inbox/ ${inboxCount} 项 + 新归档待过目对话 ${pendingArchivedCount} 条，点击一键整理`;
}

function renderSwarmHeaderBtn() {
  renderParkingHeaderBtn();
  const btn = $('#swarm-header-btn');
  const icoEl = $('#swarm-header-icon');
  const lblEl = $('#swarm-header-label');
  if (!btn || !icoEl || !lblEl) return;
  const sw = chat?.swarm;
  if (sw?.active) {
    const working = Number(sw.workingCount) || 0;
    const members = Number(sw.memberCount) || 0;
    btn.classList.add('is-swarm-active');
    btn.classList.toggle('is-swarm-working', working > 0);
    icoEl.replaceChildren(createBeeSprite('coordinator', working > 0 ? 'working' : 'waiting', { size: 'xs' }));
    lblEl.textContent = working > 0
      ? `蜂群 · ${working} 活跃`
      : `蜂群 · ${members} 成员`;
    btn.title = `${sw.title || '蜂群协作'}（${working} 干活 · ${sw.waitingCount || 0} 待命 · ${sw.postCount || 0} 条看板消息）`;
  } else {
    btn.classList.remove('is-swarm-active', 'is-swarm-working');
    icoEl.replaceChildren(createBeeSprite('coordinator', 'waiting', { size: 'xs' }));
    lblEl.textContent = '蜂群';
    btn.title = '打开蜂群协作看板 (/swarm)';
  }
}

// --- Rightbar ---
const rightbar = createRightbar({
  root: $('#rightbar'),
  api,
  getKey: () => mediaKey,
  status: (msg, isErr) => isErr ? showToast(msg, 'error') : status(msg, false),
  onInsertReference: (relPath) => {
    refs.insertFileReference(relPath);
    showToast('已插入文件引用 @{' + relPath + '}', 'success');
  },
  onInsertPrompt: (txt, opts) => insertComposerPrompt(txt, opts),
  onPreviewImage: (src, name, meta) => openLightbox(src, name, meta || {}),
  onCopyImage: (info) => copyImageToClipboard(info),
  onDownloadImage: (info) => downloadImage(info),
  onOpenCli: (cwd) => void openCliInTerminal(cwd),
  onAddWorkspace: async (dirPath) => {
    try {
      await api('workspaces', { path: dirPath });
      await loadWorkspacesList();
      renderSidebar();
      showToast('已添加到工作区列表', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  },
  onCopyFile: (p) => copyFileToClipboard(p),
  onCopyPath: (p) => copyText(resolveDisplayFilePath(p), '已复制文件地址'),
  onCopyText: (txt, msg) => copyText(txt, msg),
  onFileContextMenu: (e, p) => showFileMenu(e, p),
  onLayoutChange: () => applyFrameLayout(true),
  onStartAiTidy: (cwd, title, tidyOpts) => void startTidyParkingLot(cwd, title, tidyOpts),
  onRecycleChat: (cwd, title, car, existingChatId) => void recycleParkingCar(cwd, title, car, existingChatId),
  onOpenChat: (id) => void openLinkedChat(id),
  onParkingStateChange: (pk) => {
    if (chat && pk && chat.cwd === pk.cwd) {
      chat.parking = {
        inboxCount: pk.inboxCount || 0,
        pendingArchivedCount: pk.pendingArchivedCount || 0,
        total: pk.total || 0,
        heat: pk.heat || 'calm',
        managed: !!pk.managed
      };
      renderParkingHeaderBtn();
    }
    if (activeProjectHubPath && pk && activeProjectHubPath === pk.cwd) {
      void openProjectHub(activeProjectHubPath, { silent: true });
    }
  }
});
$('#toggle-rightbar').onclick = () => rightbar.toggle();
$('#parking-header-btn').onclick = () => {
  if (!chat?.cwd) return;
  if (rightbar.isOpen() && rightbar.activeTab() === 'parking') {
    rightbar.toggle(false);
  } else {
    const ws = workspaces.find(w => w.path === chat.cwd);
    rightbar.openParking(chat.cwd, ws?.title || basenameOf(chat.cwd));
  }
};
$('#swarm-header-btn').onclick = () => {
  if (rightbar.isOpen() && rightbar.activeTab() === 'swarm') {
    rightbar.toggle(false);
  } else {
    rightbar.openSwarm();
  }
};
renderSwarmHeaderBtn();

// --- GPT-Style Active Skill/MCP Composer Tools & Quick Picker ---
const activeToolsByChat = new Map(); // chatId -> { mcps: Map<id, label>, skills: Map<name, label> }
let cachedMcpCatalog = null;
let cachedSkillCatalog = null;

function ensureActiveTools(cid = chat?.id) {
  if (!cid) return { mcps: new Map(), skills: new Map() };
  let box = activeToolsByChat.get(cid);
  if (!box) {
    box = { mcps: new Map(), skills: new Map() };
    activeToolsByChat.set(cid, box);
  }
  return box;
}

function getActiveToolsList(cid = chat?.id) {
  const box = cid ? activeToolsByChat.get(cid) : null;
  if (!box) return [];
  const list = [];
  for (const [id, label] of box.mcps.entries()) list.push({ kind: 'mcp', id, label });
  for (const [id, label] of box.skills.entries()) list.push({ kind: 'skill', id, label });
  return list;
}

function serializeActiveTools(cid = chat?.id) {
  const box = cid ? activeToolsByChat.get(cid) : null;
  if (!box) return { mcps: [], skills: [] };
  return {
    mcps: [...box.mcps.keys()],
    skills: [...box.skills.keys()]
  };
}

function buildOptimisticToolsMeta(cid = chat?.id) {
  return getActiveToolsList(cid).map(t => ({
    kind: t.kind,
    id: t.id,
    label: t.kind === 'skill' ? ('/' + t.id) : (t.label || t.id)
  }));
}

function renderActiveToolsBar() {
  const rail = $('#active-tools');
  const countBadge = $('#tools-picker-count');
  const pickerBtn = $('#tools-picker-btn');
  if (!rail) return;
  const list = getActiveToolsList(chat?.id);
  rail.replaceChildren();
  rail.hidden = list.length === 0;
  if (countBadge) {
    countBadge.textContent = String(list.length);
    countBadge.hidden = list.length === 0;
  }
  if (pickerBtn) pickerBtn.classList.toggle('is-active', list.length > 0);
  for (const item of list) {
    const pill = domEl('span', 'active-tool-pill is-' + item.kind);
    pill.append(
      icon(item.kind === 'mcp' ? 'layers-outline' : 'skill-outline', { size: 12 }),
      domEl('span', 'active-tool-label', item.kind === 'skill' ? ('/' + item.id) : (item.label || item.id))
    );
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'active-tool-remove';
    rm.title = '取消挂载 ' + (item.label || item.id);
    rm.setAttribute('aria-label', rm.title);
    rm.append(icon('close-outline', { size: 11 }));
    rm.onclick = () => unmountToolFromChat(item.kind, item.id);
    pill.append(rm);
    rail.append(pill);
  }
}

function mountToolToChat(kind, id, label, cid = chat?.id) {
  if (!cid || !id) return false;
  const box = ensureActiveTools(cid);
  const map = kind === 'mcp' ? box.mcps : box.skills;
  if (map.has(id)) return false;
  if (map.size >= 8) {
    showToast('单条消息最多挂载 8 个同类工具', 'info');
    return false;
  }
  map.set(id, label || id);
  if (cid === chat?.id) renderActiveToolsBar();
  return true;
}

function unmountToolFromChat(kind, id, cid = chat?.id) {
  if (!cid || !id) return;
  const box = activeToolsByChat.get(cid);
  if (!box) return;
  const map = kind === 'mcp' ? box.mcps : box.skills;
  map.delete(id);
  if (cid === chat?.id) renderActiveToolsBar();
}

function clearActiveToolsForChat(cid = chat?.id) {
  if (!cid) return;
  activeToolsByChat.delete(cid);
  if (cid === chat?.id) renderActiveToolsBar();
}

function toggleFavoriteTool(kind, id) {
  const keyName = kind === 'mcp' ? 'favoriteMcps' : 'favoriteSkills';
  const cur = Array.isArray(prefs[keyName]) ? [...prefs[keyName]] : [];
  const idx = cur.indexOf(id);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.unshift(id);
  void savePreferences({ [keyName]: cur.slice(0, 40) });
  return idx < 0;
}

function recordRecentTools(items) {
  if (!Array.isArray(items) || !items.length) return;
  const existing = Array.isArray(prefs.recentTools) ? prefs.recentTools : [];
  const next = [];
  const seen = new Set();
  for (const item of [...items, ...existing]) {
    if (!item?.kind || !item?.id) continue;
    const k = item.kind + ':' + item.id;
    if (seen.has(k)) continue;
    seen.add(k);
    next.push({ kind: item.kind, id: item.id, label: item.label || item.id });
    if (next.length >= 12) break;
  }
  void savePreferences({ recentTools: next });
}

async function ensureToolsCatalogLoaded(force = false) {
  const tasks = [];
  if (force || !cachedMcpCatalog) {
    tasks.push(api('mcp/catalog').then(r => r.json()).then(d => { cachedMcpCatalog = d?.mcp || []; }).catch(() => { cachedMcpCatalog = cachedMcpCatalog || []; }));
  }
  if (force || !cachedSkillCatalog) {
    tasks.push(api('skills/catalog').then(r => r.json()).then(d => { cachedSkillCatalog = d || { skills: [], builtins: [] }; }).catch(() => { cachedSkillCatalog = cachedSkillCatalog || { skills: [], builtins: [] }; }));
  }
  if (tasks.length) await Promise.all(tasks);
}

async function openToolsPickerPopover(anchor) {
  const pop = $('#tools-menu');
  if (!pop) return;
  if (!pop.hidden) {
    closePopovers();
    return;
  }
  pop.replaceChildren(domEl('div', 'popup-empty', '正在加载 MCP 与技能…'));
  openPopover(pop, anchor, { align: 'left', prefer: 'up' });
  await ensureToolsCatalogLoaded(false);
  if (pop.hidden) return;

  let query = '';
  const wrap = domEl('div', 'tools-pop-wrap');
  const searchRow = domEl('div', 'tools-pop-search');
  searchRow.append(icon('search-outline', { size: 13 }));
  const inp = document.createElement('input');
  inp.type = 'search';
  inp.placeholder = '搜索 MCP 插件或技能…';
  searchRow.append(inp);

  const listBox = domEl('div', 'tools-pop-list');
  const foot = domEl('div', 'tools-pop-foot');
  const manageMcpBtn = domEl('button', 'tools-pop-foot-btn', '管理 MCP');
  manageMcpBtn.type = 'button';
  manageMcpBtn.onclick = () => { closePopovers(); void openSettings('mcp'); };
  const manageSkillsBtn = domEl('button', 'tools-pop-foot-btn', '管理技能');
  manageSkillsBtn.type = 'button';
  manageSkillsBtn.onclick = () => { closePopovers(); void openSettings('skills'); };
  foot.append(manageMcpBtn, manageSkillsBtn);

  wrap.append(searchRow, listBox, foot);
  pop.replaceChildren(wrap);

  function renderList() {
    listBox.replaceChildren();
    const q = query.trim().toLowerCase();
    const box = ensureActiveTools(chat?.id);
    const favMcps = new Set(prefs.favoriteMcps || []);
    const favSkills = new Set(prefs.favoriteSkills || []);
    const enabledMcps = (cachedMcpCatalog || []).filter(m => m && m.enabled !== false);
    const allSkills = (cachedSkillCatalog?.skills || []);
    const allBuiltins = (cachedSkillCatalog?.builtins || []);

    const makeRow = (kind, id, label, desc, isFav) => {
      const mounted = kind === 'mcp' ? box.mcps.has(id) : box.skills.has(id);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'tools-pop-row' + (mounted ? ' is-mounted' : '');
      const ico = domEl('span', 'tools-pop-ico');
      ico.append(icon(kind === 'mcp' ? 'layers-outline' : 'skill-outline', { size: 14 }));
      const copy = domEl('div', 'tools-pop-copy');
      const titleLine = domEl('div', 'tools-pop-title', (isFav ? '★ ' : '') + label);
      copy.append(titleLine);
      if (desc) copy.append(domEl('div', 'tools-pop-desc', desc));
      const checkSlot = domEl('span', 'tools-pop-check');
      if (mounted) checkSlot.append(icon('check-outline', { size: 13 }));
      row.append(ico, copy, checkSlot);
      row.onclick = () => {
        if (mounted) unmountToolFromChat(kind, id);
        else mountToolToChat(kind, id, label);
        renderList();
        focusComposerAtEnd({ scroll: true });
      };
      return row;
    };

    const mcpById = new Map(enabledMcps.map(m => [m.id, m]));
    const skillByName = new Map([...allBuiltins, ...allSkills].map(s => [s.name, s]));

    if (!q) {
      const quickItems = [];
      const seen = new Set();
      for (const id of favMcps) {
        const m = mcpById.get(id);
        if (m && !seen.has('mcp:' + id)) {
          seen.add('mcp:' + id);
          quickItems.push({ kind: 'mcp', id, label: m.displayName || id, desc: m.description || '', fav: true });
        }
      }
      for (const name of favSkills) {
        const s = skillByName.get(name);
        if (s && !seen.has('skill:' + name)) {
          seen.add('skill:' + name);
          quickItems.push({ kind: 'skill', id: name, label: '/' + name, desc: s.description || '', fav: true });
        }
      }
      for (const r of (prefs.recentTools || [])) {
        if (seen.has(r.kind + ':' + r.id)) continue;
        if (r.kind === 'mcp' && mcpById.has(r.id)) {
          const m = mcpById.get(r.id);
          seen.add('mcp:' + r.id);
          quickItems.push({ kind: 'mcp', id: r.id, label: m.displayName || r.id, desc: m.description || '', fav: false });
        } else if (r.kind === 'skill' && skillByName.has(r.id)) {
          const s = skillByName.get(r.id);
          seen.add('skill:' + r.id);
          quickItems.push({ kind: 'skill', id: r.id, label: '/' + r.id, desc: s.description || '', fav: false });
        }
      }
      if (quickItems.length) {
        listBox.append(domEl('div', 'menu-group-header', '收藏与最近使用'));
        for (const it of quickItems.slice(0, 6)) {
          listBox.append(makeRow(it.kind, it.id, it.label, it.desc, it.fav));
        }
      }
    }

    const matchedMcps = enabledMcps.filter(m =>
      !q || m.id.toLowerCase().includes(q) || (m.displayName || '').toLowerCase().includes(q) || (m.description || '').toLowerCase().includes(q)
    );
    if (matchedMcps.length) {
      listBox.append(domEl('div', 'menu-group-header', `MCP 插件 (${matchedMcps.length})`));
      for (const m of matchedMcps) {
        listBox.append(makeRow('mcp', m.id, m.displayName || m.id, m.description || m.id, favMcps.has(m.id)));
      }
    }

    const combinedSkills = [...allBuiltins, ...allSkills].filter(s =>
      !q || s.name.toLowerCase().includes(q) || (s.displayName || '').toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q)
    );
    if (combinedSkills.length) {
      listBox.append(domEl('div', 'menu-group-header', `技能与命令 (${combinedSkills.length})`));
      for (const s of combinedSkills.slice(0, 24)) {
        const lbl = '/' + s.name + (s.displayName ? ' · ' + s.displayName : '');
        listBox.append(makeRow('skill', s.name, lbl, s.description || '', favSkills.has(s.name)));
      }
    }

    if (!listBox.hasChildNodes()) {
      listBox.append(domEl('div', 'popup-empty', '没有匹配的 MCP 或技能'));
    }
    if (!pop.hidden) {
      positionPopover(pop, anchor, { align: 'left', prefer: 'up' });
    }
  }

  inp.oninput = () => { query = inp.value; renderList(); };
  renderList();
  requestAnimationFrame(() => {
    if (!pop.hidden) positionPopover(pop, anchor, { align: 'left', prefer: 'up' });
    inp.focus();
  });
}

$('#tools-picker-btn').onclick = () => void openToolsPickerPopover($('#tools-picker-btn'));

// --- References & Attachments ---
const refs = references({
  input: $('#input'),
  chatId: () => chat?.id,
  key,
  getMediaKey: () => mediaKey,
  load: async path => (await api(path)).json(),
  status: (msg, isErr) => { if (isErr) showToast(msg, 'error'); else status(msg); },
  getChats: () => chats,
  getFavoriteSkills: () => prefs.favoriteSkills || [],
  getFavoriteMcps: () => prefs.favoriteMcps || [],
  onMountTool: (kind, id, label) => {
    const added = mountToolToChat(kind, id, label);
    if (added) showToast(`已挂载 ${kind === 'mcp' ? 'MCP 插件' : '技能'}：${label}`, 'success');
  },
  onOpenLinkDialog: () => openLinkDialog(),
  onPreviewImage: (src, name) => openLightbox(src, name),
  onAttachmentsChange: (ownerId) => syncChatDraftFlag(ownerId),
  getActiveChatDrag: () => (sidebarDrag?.kind === 'chat' ? sidebarDrag : null),
  getTargetChatId: () => (activeProjectHubPath ? '' : (chat?.id || '')),
  canDropToComposer: () => Boolean(activeProjectHubPath || chat?.id)
});

// --- Persistent Composer Drafts (SQLite + Disk via server.mjs) ---
const draftTextByChat = new Map(); // chatId -> string
const draftHydrated = new Set(); // chatIds loaded from server in this session
const draftDirtyText = new Set(); // chatIds with un-flushed text edits
const draftSaveTimers = new Map(); // chatId -> timeoutId
const draftAbortByChat = new Map(); // chatId -> AbortController
const draftHydrateInFlight = new Map(); // chatId -> Promise
const discardingChatIds = new Set();

function hasLocalOrServerDraft(item) {
  if (!item?.id) return false;
  const id = item.id;
  if (refs.pendingFor(id).length > 0) return true;
  if (chat?.id === id && !activeProjectHubPath) {
    const liveVal = $('#input')?.value;
    if (String(liveVal || '').trim().length > 0) return true;
    if (draftHydrated.has(id)) return false;
  } else if (draftHydrated.has(id) || draftDirtyText.has(id)) {
    return String(draftTextByChat.get(id) || '').trim().length > 0;
  }
  return Boolean(item.hasDraft);
}

function isBlankDiscardableNewChat(item) {
  if (!item?.id) return false;
  const msgCount = Math.max(item.messages?.length || 0, Number(item.messageCount) || 0);
  if (msgCount > 0) return false;
  if (item.archived || item.pinned || item.projectPinned) return false;
  if (item.colorTag) return false;
  if (item.customTitle) return false;
  const title = String(item.title || '').trim();
  if (title && title !== '新对话') return false;
  if (item.createdBy === 'ai' || item.parentChatId) return false;
  if (String(item.notes || '').trim() || item.successor || item.threadPlan) return false;
  if (item.working || jobs.has(item.id) || (item.queue?.length || 0) > 0) return false;
  if (hasLocalOrServerDraft(item)) return false;
  return true;
}

function isHiddenInSidebar(item) {
  if (!item?.id) return true;
  if (isBlankDiscardableNewChat(item)) return true;
  if (item._unlistedNew && item.id === chat?.id && !activeProjectHubPath &&
      (Number(item.messageCount) || 0) === 0 && !(item.messages?.length > 0) &&
      !item.working && !jobs.has(item.id) &&
      !item.customTitle && !item.pinned && !item.projectPinned && !item.archived && !item.colorTag) {
    return true;
  }
  return false;
}

function discardEmptyChat(targetChat, { keepalive = false, removeLocal = true } = {}) {
  const id = targetChat?.id;
  if (!id || discardingChatIds.has(id)) return;
  discardingChatIds.add(id);
  const clearDraft = draftHydrated.has(id);
  cancelPendingDraftSave(id);
  if (removeLocal) {
    draftTextByChat.delete(id);
    draftHydrated.delete(id);
    refs.reset(id);
    activeToolsByChat.delete(id);
    completedChats.delete(id);
    failedChats.delete(id);
    chats = chats.filter(c => c.id !== id);
  }
  if (keepalive) {
    try {
      void fetch('/api/chats/' + id + '/discard-empty', {
        method: 'POST',
        headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearDraft }),
        keepalive: true
      }).catch(() => {});
    } catch {}
    return;
  }
  void api('chats/' + id + '/discard-empty', { clearDraft }, 'POST', {
    silentError: true,
    skipBreadcrumb: true
  }).catch(() => {}).finally(() => {
    discardingChatIds.delete(id);
  });
}

function cancelPendingDraftSave(chatId) {
  if (!chatId) return;
  const timer = draftSaveTimers.get(chatId);
  if (timer) {
    clearTimeout(timer);
    draftSaveTimers.delete(chatId);
  }
  draftDirtyText.delete(chatId);
  const ctrl = draftAbortByChat.get(chatId);
  if (ctrl) {
    draftAbortByChat.delete(chatId);
    try { ctrl.abort(); } catch {}
  }
}

function syncChatDraftFlag(chatId) {
  if (!chatId) return;
  const item = chats.find(c => c.id === chatId);
  if (!item) return;
  const text = draftTextByChat.get(chatId) || '';
  const hasAtt = refs.pendingFor(chatId).length > 0;
  const next = Boolean(text.trim().length > 0 || hasAtt);
  if (Boolean(item.hasDraft) !== next) {
    item.hasDraft = next;
    renderSidebar();
  }
}

function flushDraftText(chatId, { keepalive = false } = {}) {
  if (!chatId) return;
  const timer = draftSaveTimers.get(chatId);
  if (timer) {
    clearTimeout(timer);
    draftSaveTimers.delete(chatId);
  }
  if (!draftDirtyText.has(chatId)) return;
  draftDirtyText.delete(chatId);
  const text = draftTextByChat.get(chatId) || '';
  const clientSentAt = Date.now();
  const prevCtrl = draftAbortByChat.get(chatId);
  if (prevCtrl) {
    draftAbortByChat.delete(chatId);
    try { prevCtrl.abort(); } catch {}
  }
  if (keepalive) {
    try {
      void fetch('/api/chats/' + chatId + '/draft', {
        method: 'PUT',
        headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, clientSentAt }),
        keepalive: true
      }).catch(() => {});
    } catch {}
    return;
  }
  const ctrl = new AbortController();
  draftAbortByChat.set(chatId, ctrl);
  void api('chats/' + chatId + '/draft', { text, clientSentAt }, 'PUT', {
    silentError: true,
    skipBreadcrumb: true,
    signal: ctrl.signal
  }).catch(() => {}).finally(() => {
    if (draftAbortByChat.get(chatId) === ctrl) draftAbortByChat.delete(chatId);
  });
}

function flushAllDirtyDrafts({ keepalive = false } = {}) {
  if (chat?.id && !discardingChatIds.has(chat.id) && !activeProjectHubPath) {
    const curVal = $('#input').value;
    if (draftTextByChat.get(chat.id) !== curVal) {
      draftTextByChat.set(chat.id, curVal);
      draftDirtyText.add(chat.id);
    }
  }
  for (const id of Array.from(draftDirtyText)) {
    if (discardingChatIds.has(id)) continue;
    flushDraftText(id, { keepalive });
  }
}

function recordDraftText(chatId, value) {
  if (!chatId) return;
  const str = String(value ?? '');
  const prev = draftTextByChat.get(chatId);
  draftTextByChat.set(chatId, str);
  if (prev === str && !draftDirtyText.has(chatId)) return;
  draftDirtyText.add(chatId);
  syncChatDraftFlag(chatId);
  const oldTimer = draftSaveTimers.get(chatId);
  if (oldTimer) clearTimeout(oldTimer);
  draftSaveTimers.set(chatId, setTimeout(() => {
    draftSaveTimers.delete(chatId);
    flushDraftText(chatId);
  }, 250));
}

async function hydrateDraft(chatId) {
  if (!chatId || draftHydrated.has(chatId)) return;
  if (draftHydrateInFlight.has(chatId)) return draftHydrateInFlight.get(chatId);
  const p = (async () => {
    try {
      const data = await (await api('chats/' + chatId + '/draft', undefined, 'GET', { silentError: true, skipBreadcrumb: true })).json();
      draftHydrated.add(chatId);
      const serverText = typeof data?.text === 'string' ? data.text : '';
      if (!draftDirtyText.has(chatId)) {
        draftTextByChat.set(chatId, serverText);
        if (chat?.id === chatId) {
          const inp = $('#input');
          if (inp && inp.value !== serverText) {
            setComposerText(serverText, { focus: document.activeElement === inp, scroll: true });
          } else {
            repairComposerCaretIfAtStart({ reason: 'hydrate' });
          }
        }
      }
      if (Array.isArray(data?.attachments) && data.attachments.length) {
        refs.hydrate(chatId, data.attachments);
      }
      syncChatDraftFlag(chatId);
      if (chat?.id === chatId) updateControls();
    } catch {}
    finally {
      draftHydrateInFlight.delete(chatId);
    }
  })();
  draftHydrateInFlight.set(chatId, p);
  return p;
}

function clearLocalDraft(chatId) {
  if (!chatId) return;
  cancelPendingDraftSave(chatId);
  draftTextByChat.set(chatId, '');
  draftHydrated.add(chatId);
  refs.reset(chatId);
  syncChatDraftFlag(chatId);
}

function handlePageUnload() {
  if (chat && isBlankDiscardableNewChat(chat)) {
    discardEmptyChat(chat, { keepalive: true, removeLocal: false });
  }
  flushAllDirtyDrafts({ keepalive: true });
}
window.addEventListener('pagehide', handlePageUnload);
window.addEventListener('beforeunload', handlePageUnload);
window.addEventListener('blur', () => {
  windowWasBlurred = true;
  composerUserExplicitZero = false;
});
window.addEventListener('focus', () => {
  if (windowWasBlurred) {
    lastWindowResumeAt = Date.now();
  }
  windowWasBlurred = false;
  composerUserExplicitZero = false;
  scheduleComposerReturnRepair({ focusIfWasActive: true });
});
window.addEventListener('pageshow', () => {
  windowWasBlurred = false;
  composerUserExplicitZero = false;
  scheduleComposerReturnRepair({ focusIfWasActive: false });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    windowWasBlurred = true;
    composerUserExplicitZero = false;
    flushAllDirtyDrafts({ keepalive: true });
  } else if (document.visibilityState === 'visible') {
    lastWindowResumeAt = Date.now();
    windowWasBlurred = false;
    composerUserExplicitZero = false;
    scheduleComposerReturnRepair({ focusIfWasActive: true });
  }
});

// --- Voice Input (Local Offline SenseVoice + Silero VAD) ---
const voice = createVoiceController({
  api,
  key,
  icon,
  spinnerIcon,
  onInsertText: (text) => {
    const field = $('#input');
    const wasFocused = document.activeElement === field;
    const rawStart = typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length;
    const rawEnd = typeof field.selectionEnd === 'number' ? field.selectionEnd : rawStart;
    const useEndFallback = !wasFocused && rawStart === 0 && rawEnd === 0 && field.value.length > 0 && !composerUserExplicitZero;
    const start = useEndFallback ? field.value.length : rawStart;
    const end = useEndFallback ? field.value.length : rawEnd;
    const before = field.value.slice(0, start);
    const after = field.value.slice(end);
    const padLeft = before && /[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(text) ? ' ' : '';
    const padRight = after && /[A-Za-z0-9]$/.test(text) && /^[A-Za-z0-9]/.test(after) ? ' ' : '';
    field.setRangeText(padLeft + text + padRight, start, end, 'end');
    const nextCaret = typeof field.selectionEnd === 'number' ? field.selectionEnd : field.value.length;
    autoResizeInput();
    if (chat) recordDraftText(chat.id, field.value);
    updateControls();
    field.focus();
    try { field.setSelectionRange(nextCaret, nextCaret); } catch {}
    if (nextCaret >= field.value.length) field.scrollTop = field.scrollHeight;
  },
  onToast: (msg, tone, opts) => showToast(msg, tone, opts),
  onInputChanged: () => {
    autoResizeInput();
    if (chat) recordDraftText(chat.id, $('#input').value);
    updateControls();
  },
  onSend: () => {
    focusComposerAtEnd({ scroll: true });
    void submitCurrent(false, running ? prefs.busyEnter : 'normal');
  },
  onSendToTarget: async ({ chatId, hubPath, text }) => {
    const cleanText = String(text || '').trim();
    if (hubPath) {
      if (activeProjectHubPath === hubPath) {
        if (cleanText) {
          setComposerText(cleanText, { focus: true, scroll: true });
        } else {
          focusComposerAtEnd({ scroll: true });
        }
        await submitCurrent(false, 'normal');
        return;
      }
      if (!cleanText) return;
      try {
        const created = await (await api('chats', { cwd: hubPath })).json();
        draftHydrated.add(created.id);
        draftTextByChat.set(created.id, '');
        if (!chats.some(c => c.id === created.id)) chats.unshift(created);
        renderSidebar();
        await sendDirectText(cleanText, false, 'normal', created);
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }
    if (!chatId) return;
    if (chat?.id === chatId && !activeProjectHubPath) {
      if (cleanText && !$('#input').value.trim()) {
        setComposerText(cleanText, { focus: true, scroll: true });
      } else {
        focusComposerAtEnd({ scroll: true });
      }
      await submitCurrent(false, running ? prefs.busyEnter : 'normal');
      return;
    }
    const target = chats.find(c => c.id === chatId);
    if (!target) return;
    const finalText = cleanText || (refs.pendingFor(chatId).length ? '请查看附件。' : '');
    if (!finalText) return;
    const targetRunning = jobs.has(target.id) || Boolean(target.working);
    const chosenMode = targetRunning ? prefs.busyEnter : 'normal';
    await sendDirectText(finalText, false, chosenMode, target);
    api(`chats/${target.id}/draft`, undefined, 'DELETE', { silentError: true, skipBreadcrumb: true }).catch(() => {});
  },
  onUpdateDraft: (chatId, oldText, newText, fallbackFullText) => {
    if (!chatId) return;
    const prev = draftTextByChat.get(chatId) || '';
    let next;
    if (oldText) {
      const idx = prev.lastIndexOf(oldText);
      next = idx >= 0
        ? prev.slice(0, idx) + newText + prev.slice(idx + oldText.length)
        : (fallbackFullText ?? newText);
    } else {
      next = String(newText ?? '');
    }
    if (next === prev) return;
    recordDraftText(chatId, next);
    if (chat?.id === chatId && !activeProjectHubPath) {
      const field = $('#input');
      const preserveMidCaret = field && document.activeElement === field &&
        field.selectionStart > 0 && field.selectionStart < field.value.length;
      if (preserveMidCaret) {
        const prevStart = field.selectionStart;
        const prevEnd = field.selectionEnd;
        field.value = next;
        autoResizeInput();
        try { field.setSelectionRange(Math.min(prevStart, next.length), Math.min(prevEnd, next.length)); } catch {}
      } else {
        setComposerText(next, { focus: document.activeElement === field, scroll: true });
      }
      updateControls();
    }
  },
  getChatId: () => chat?.id || '',
  getTarget: () => ({ chatId: activeProjectHubPath ? '' : (chat?.id || ''), hubPath: activeProjectHubPath || '' }),
  hasAttachments: (chatId) => {
    try { return Boolean(refs.pendingFor(chatId || chat?.id || '').length); } catch { return false; }
  },
  onError: (err, meta) => {
    lastHandledErrorToast = { text: err?.message || '', at: Date.now() };
    errorCenter?.handleError(err, meta);
  },
  getPrefs: () => prefs,
  savePrefs: (patch) => savePreferences(patch)
});

// --- Error, Crash & Diagnostics Center ---
errorCenter = createErrorCenter({
  icon,
  api,
  copyText: (txt, msg) => copyText(txt, msg),
  showToast: (txt, tone, opts) => showToast(txt, tone, opts),
  getPrefs: () => prefs,
  savePref: (k, v) => void savePreferences({ [k]: v }),
  getAppContext: () => ({
    chatId: chat?.id || '',
    cwd: chat?.cwd || '',
    running,
    model: getOption('model')?.currentValue || '',
    thoughtLevel: getOption('thought_level')?.currentValue || '',
    embedded: window.parent !== window
  }),
  onReconnectCli: () => {
    const btn = $('#recover-session');
    if (btn && typeof btn.onclick === 'function') void btn.onclick();
  },
  onOpenDiagnostics: () => void openSettings('diagnostics'),
  onBadgeChange: ({ unreadCount, totalCount }) => {
    const btn = $('#error-indicator-btn');
    const lbl = $('#error-indicator-label');
    if (!btn || !lbl) return;
    if (unreadCount > 0) {
      btn.hidden = false;
      lbl.textContent = unreadCount > 1 ? `异常 (${unreadCount})` : '异常';
    } else if (totalCount > 0) {
      btn.hidden = true;
    } else {
      btn.hidden = true;
    }
  }
});
errorCenter.bindGlobalHandlers();
$('#error-indicator-btn').onclick = () => {
  const latest = errorCenter.getLatestIncident();
  if (latest) errorCenter.openErrorDialog(latest);
  else void openSettings('diagnostics');
};

let lightboxState = { gallery: [], index: 0, zoomed: false };
let lightboxCopyTimer = 0;

function initLightboxIcons() {
  const zoomBtn = $('#lightbox-zoom');
  const copyBtn = $('#lightbox-copy');
  const dlBtn = $('#lightbox-download');
  const closeBtn = $('#close-lightbox');
  const prevBtn = $('#lightbox-prev');
  const nextBtn = $('#lightbox-next');
  if (zoomBtn && !zoomBtn.hasChildNodes()) zoomBtn.append(icon('fullscreen-outline', { size: 15 }));
  if (copyBtn && !copyBtn.hasChildNodes()) copyBtn.append(icon('copy-outline', { size: 15 }));
  if (dlBtn && !dlBtn.hasChildNodes()) dlBtn.append(icon('download-outline', { size: 15 }));
  if (closeBtn && !closeBtn.hasChildNodes()) closeBtn.append(icon('close-outline', { size: 16 }));
  if (prevBtn && !prevBtn.hasChildNodes()) prevBtn.append(icon('chevron-left-outline', { size: 18 }));
  if (nextBtn && !nextBtn.hasChildNodes()) nextBtn.append(icon('chevron-right-outline', { size: 18 }));
}
initLightboxIcons();

function formatAttachmentSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 ** 3) return (bytes / (1024 ** 2)).toFixed(1) + ' MB';
  return (bytes / (1024 ** 3)).toFixed(1) + ' GB';
}

function sentAttachmentUrl(chatId, attId, { download = false } = {}) {
  if (!chatId || !attId) return '';
  const base = `/api/chats/${chatId}/attachments/${attId}?key=${encodeURIComponent(mediaKey)}`;
  return download ? `${base}&download=1` : base;
}

function resolveAttachmentImageSrc(chatId, att) {
  if (!att) return '';
  if (att.id && chatId) return sentAttachmentUrl(chatId, att.id);
  return att.dataUrl || '';
}

function classifySentFile(att) {
  const name = String(att?.name || '').toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  const mime = String(att?.mime || '').toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') return { tone: 'pdf', label: 'PDF', ico: 'deliver-doc' };
  if (['xls', 'xlsx', 'csv', 'tsv', 'numbers'].includes(ext) || mime.includes('spreadsheet') || mime === 'text/csv') {
    return { tone: 'sheet', label: ext ? ext.toUpperCase() : '表格', ico: 'layers-outline' };
  }
  if (['doc', 'docx', 'pages', 'rtf', 'md', 'markdown', 'txt'].includes(ext) || mime.includes('word')) {
    return { tone: 'doc', label: ext ? ext.toUpperCase() : '文档', ico: 'deliver-doc' };
  }
  if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'cpp', 'h', 'cs', 'php', 'sh', 'zsh', 'bash', 'json', 'yml', 'yaml', 'toml', 'xml', 'html', 'css', 'scss', 'sql'].includes(ext)) {
    return { tone: 'code', label: ext.toUpperCase(), ico: 'code-outline' };
  }
  if (['zip', 'tar', 'gz', 'tgz', 'bz2', '7z', 'rar', 'dmg'].includes(ext)) {
    return { tone: 'archive', label: ext.toUpperCase(), ico: 'folder-open-outline' };
  }
  if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mov', 'webm', 'mkv'].includes(ext) || mime.startsWith('audio/') || mime.startsWith('video/')) {
    return { tone: 'media', label: ext ? ext.toUpperCase() : '媒体', ico: 'eye-outline' };
  }
  if (att?.kind === 'image' || mime.startsWith('image/')) {
    return { tone: 'image', label: ext ? ext.toUpperCase() : '图片', ico: 'eye-outline' };
  }
  return { tone: 'generic', label: ext ? ext.toUpperCase().slice(0, 6) : '文件', ico: 'deliver-doc' };
}

async function openSentAttachment(chatId, att, target = 'default') {
  if (!chatId || !att?.id) return;
  try {
    await api(`chats/${chatId}/attachments/${att.id}/open`, { target });
  } catch (err) {
    showToast(err.message || '无法打开附件', 'error');
  }
}

function renderLightboxCurrent() {
  const item = lightboxState.gallery[lightboxState.index];
  if (!item) return;
  const img = $('#lightbox-img');
  const stage = $('#lightbox-stage');
  const captionEl = $('#lightbox-caption');
  const counterEl = $('#lightbox-counter');
  const prevBtn = $('#lightbox-prev');
  const nextBtn = $('#lightbox-next');
  const copyBtn = $('#lightbox-copy');
  const dlBtn = $('#lightbox-download');
  const zoomBtn = $('#lightbox-zoom');

  clearTimeout(lightboxCopyTimer);
  lightboxState.zoomed = false;
  stage.classList.remove('is-zoomed');
  zoomBtn?.setAttribute('aria-pressed', 'false');

  const sizeText = formatAttachmentSize(item.size);
  const baseCaption = [item.name || '图片', sizeText].filter(Boolean).join(' · ');
  captionEl.textContent = baseCaption;
  img.onload = () => {
    if (lightboxState.gallery[lightboxState.index] !== item) return;
    const dim = (img.naturalWidth && img.naturalHeight) ? `${img.naturalWidth}×${img.naturalHeight}` : '';
    captionEl.textContent = [item.name || '图片', dim, sizeText].filter(Boolean).join(' · ');
  };
  img.src = item.src;
  img.alt = item.name || '图片预览';
  img.draggable = false;
  img.dataset.imgName = item.name || '图片';
  if (item.filename) img.dataset.imgFilename = item.filename;
  else delete img.dataset.imgFilename;
  if (item.localPath) img.dataset.localPath = item.localPath;
  else delete img.dataset.localPath;
  if (item.downloadUrl) img.dataset.downloadUrl = item.downloadUrl;
  else delete img.dataset.downloadUrl;

  const multi = lightboxState.gallery.length > 1;
  counterEl.hidden = !multi;
  if (multi) counterEl.textContent = `${lightboxState.index + 1} / ${lightboxState.gallery.length}`;
  prevBtn.hidden = !multi;
  nextBtn.hidden = !multi;
  prevBtn.disabled = lightboxState.index <= 0;
  nextBtn.disabled = lightboxState.index >= lightboxState.gallery.length - 1;

  if (copyBtn) {
    copyBtn.hidden = !item.src;
    copyBtn.classList.remove('is-copied');
    copyBtn.replaceChildren(icon('copy-outline', { size: 15 }));
    copyBtn.onclick = async (e) => {
      e.stopPropagation();
      const ok = await copyImageToClipboard({
        src: item.src,
        name: item.name,
        filename: item.filename,
        localPath: item.localPath,
        imgEl: img
      });
      if (ok && lightboxState.gallery[lightboxState.index] === item) {
        clearTimeout(lightboxCopyTimer);
        copyBtn.classList.add('is-copied');
        copyBtn.replaceChildren(icon('check-outline', { size: 15 }));
        lightboxCopyTimer = setTimeout(() => {
          copyBtn.classList.remove('is-copied');
          copyBtn.replaceChildren(icon('copy-outline', { size: 15 }));
        }, 1500);
      }
    };
  }

  const dlHref = item.downloadUrl || item.src;
  dlBtn.hidden = !dlHref;
  dlBtn.onclick = (e) => {
    e.stopPropagation();
    void downloadImage({
      src: item.src,
      downloadUrl: item.downloadUrl,
      name: item.name,
      filename: item.filename,
      localPath: item.localPath,
      imgEl: img
    });
  };
}

function openLightbox(src, name = '', opts = {}) {
  const gallery = Array.isArray(opts.gallery) && opts.gallery.length
    ? opts.gallery
    : [{
      src,
      name,
      size: opts.size || 0,
      downloadUrl: opts.downloadUrl || '',
      localPath: opts.localPath || '',
      filename: opts.filename || ''
    }];
  const idx = Number.isInteger(opts.index) ? Math.max(0, Math.min(gallery.length - 1, opts.index)) : 0;
  lightboxState = { gallery, index: idx, zoomed: false };
  renderLightboxCurrent();
  const dlg = $('#lightbox-dialog');
  if (!dlg.open) dlg.showModal();
}

function toggleLightboxZoom() {
  const stage = $('#lightbox-stage');
  if (!stage) return;
  lightboxState.zoomed = !lightboxState.zoomed;
  stage.classList.toggle('is-zoomed', lightboxState.zoomed);
  $('#lightbox-zoom')?.setAttribute('aria-pressed', String(lightboxState.zoomed));
}

$('#close-lightbox').onclick = () => {
  closePopovers();
  $('#lightbox-dialog').close();
};
$('#lightbox-zoom').onclick = () => toggleLightboxZoom();
$('#lightbox-img').onclick = (e) => { e.stopPropagation(); toggleLightboxZoom(); };
$('#lightbox-prev').onclick = (e) => {
  e.stopPropagation();
  if (lightboxState.index > 0) { lightboxState.index--; renderLightboxCurrent(); }
};
$('#lightbox-next').onclick = (e) => {
  e.stopPropagation();
  if (lightboxState.index < lightboxState.gallery.length - 1) { lightboxState.index++; renderLightboxCurrent(); }
};
$('#lightbox-dialog').onclick = (e) => {
  const ctxMenu = $('#lightbox-context-menu');
  if (ctxMenu && !ctxMenu.hidden && ctxMenu.contains(e.target)) return;
  closePopovers();
  if (e.target === $('#lightbox-dialog') || e.target === $('#lightbox-stage')) $('#lightbox-dialog').close();
};
$('#lightbox-dialog').addEventListener('close', () => closePopovers());
$('#lightbox-dialog').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openPopovers.size) {
    e.preventDefault();
    closePopovers();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'c' || e.key === 'C')) {
    if (!window.getSelection()?.toString()) {
      e.preventDefault();
      $('#lightbox-copy')?.click();
      return;
    }
  }
  if (e.key === 'ArrowLeft' && lightboxState.index > 0) {
    e.preventDefault();
    lightboxState.index--;
    renderLightboxCurrent();
  } else if (e.key === 'ArrowRight' && lightboxState.index < lightboxState.gallery.length - 1) {
    e.preventDefault();
    lightboxState.index++;
    renderLightboxCurrent();
  }
});

// --- Helpers ---
function formatChatTitleTooltip(item, { forHeader = false } = {}) {
  const cur = String(item?.title || '新对话').trim() || '新对话';
  const history = Array.isArray(item?.titleHistory) ? item.titleHistory.filter(Boolean) : [];
  const lines = [cur];
  if (history.length > 0) {
    lines.push(`标题演进：${[...history.slice(-4), cur].join(' → ')}`);
  }
  if (item?.customTitle) {
    lines.push('已手动锁定标题（可在重命名弹窗或右键菜单恢复智能演进）');
  }
  if (forHeader) {
    lines.push('点击修改或重新拟定中文标题');
  }
  return lines.join('\n');
}

async function regenerateAutoTitle(item) {
  if (!item?.id) return;
  try {
    const res = await (await api('chats/' + item.id + '/title', { auto: true })).json();
    item.customTitle = false;
    if (res.title) item.title = res.title;
    renderSidebar();
    showToast(res.queued ? '正在智能提炼中文标题…' : '已更新中文标题', 'info');
  } catch (err) {
    showToast(err.message || '智能重拟标题失败', 'error');
  }
}

function basenameOf(p) {
  if (!p) return '默认工作区';
  if (localWorkspace && (p === localWorkspace || p.endsWith('/AI Workbench/Workspace'))) return '默认工作区';
  return p.split('/').filter(Boolean).pop() || p;
}

function getOption(id) {
  return options.find(x => x.id === id);
}

const TRANSCRIPT_MODES = [
  { id: 'compact', short: '精简', name: '精简过程', desc: '思考与工具默认收起为单行摘要，展开保留精简摘要', ico: 'inspect-outline' },
  { id: 'standard', short: '标准', name: '标准过程', desc: '思考与工具默认收起为单行摘要，点击可按需展开', ico: 'inspect-outline' },
  { id: 'detailed', short: '详细', name: '详细过程', desc: '默认展开所有思考过程与工具调用详情', ico: 'layers-outline' }
];

function updateTranscriptIcon() {
  const btn = $('#transcript-mode-btn');
  const modeId = prefs.transcriptView || 'standard';
  const current = TRANSCRIPT_MODES.find(m => m.id === modeId) || TRANSCRIPT_MODES[1];
  btn.title = `${current.name}（${current.desc}）`;
  btn.classList.toggle('is-active', modeId === 'detailed');
  const labelHost = $('#transcript-mode-label');
  if (labelHost) labelHost.textContent = current.short;
}

function setTranscriptView(modeId, { toast = false } = {}) {
  expandedProcessGroups.clear();
  expandedDisclosures.clear();
  void savePreferences({ transcriptView: modeId });
  if (toast) {
    const info = TRANSCRIPT_MODES.find(m => m.id === modeId);
    showToast(`已切换为${info ? info.name : modeId}视图`);
  }
}

$('#transcript-mode-btn').onclick = () => {
  const pop = $('#transcript-menu');
  pop.replaceChildren();
  const current = prefs.transcriptView || 'standard';

  for (const m of TRANSCRIPT_MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'perm-option';
    btn.setAttribute('aria-pressed', String(m.id === current));
    const ic = icon(m.ico, { size: 15 });
    ic.style.flex = 'none';
    ic.style.marginTop = '2px';
    btn.append(ic);

    const txt = document.createElement('div');
    txt.className = 'perm-option-text';
    const title = document.createElement('div');
    title.className = 'perm-option-title';
    title.textContent = m.name;
    const desc = document.createElement('div');
    desc.className = 'perm-option-desc';
    desc.textContent = m.desc;
    txt.append(title, desc);
    btn.append(txt);

    if (m.id === current) {
      const chk = document.createElement('span');
      chk.className = 'menu-item-check';
      chk.append(icon('check-outline', { size: 14 }));
      btn.append(chk);
    }

    btn.onclick = () => {
      closePopovers();
      setTranscriptView(m.id, { toast: true });
    };
    pop.append(btn);
  }
  openPopover(pop, $('#transcript-mode-btn'), { align: 'right', prefer: 'down' });
};

// --- Auto-grow textarea & Composer Caret Protection ---
function autoResizeInput() {
  const ta = $('#input');
  ta.style.height = 'auto';
  ta.style.height = Math.min(220, Math.max(28, ta.scrollHeight)) + 'px';
}

let windowWasBlurred = typeof document.hasFocus === 'function' ? !document.hasFocus() : false;
let lastWindowResumeAt = 0;
let composerLastActiveInWindow = false;
let composerUserExplicitZero = false;
let composerPointerDownAt = 0;
let composerWasFocusedBeforePointer = false;
let composerReturnCheckRaf = 0;
let composerReturnCheckTimer = 0;

function moveComposerCaretToEnd(ta = $('#input'), { scroll = true } = {}) {
  if (!ta) return;
  const len = (ta.value || '').length;
  const activeBefore = document.activeElement;
  try {
    if (typeof ta.setSelectionRange === 'function') {
      ta.setSelectionRange(len, len);
    }
  } catch {}
  if (activeBefore && activeBefore !== ta && document.activeElement === ta) {
    if (activeBefore !== document.body && typeof activeBefore.focus === 'function') {
      try { activeBefore.focus({ preventScroll: true }); } catch {}
    } else {
      try { ta.blur(); } catch {}
    }
  }
  if (scroll) {
    ta.scrollTop = ta.scrollHeight;
  }
}

function focusComposerAtEnd({ scroll = true, preventScroll = false } = {}) {
  const ta = $('#input');
  if (!ta) return;
  composerUserExplicitZero = false;
  try {
    ta.focus({ preventScroll });
  } catch {
    try { ta.focus(); } catch {}
  }
  moveComposerCaretToEnd(ta, { scroll });
}

function setComposerText(text, { focus = false, scroll = true } = {}) {
  const ta = $('#input');
  if (!ta) return;
  const next = String(text ?? '');
  composerUserExplicitZero = false;
  if (ta.value !== next) {
    ta.value = next;
    autoResizeInput();
  }
  if (focus) {
    focusComposerAtEnd({ scroll });
  } else {
    moveComposerCaretToEnd(ta, { scroll });
  }
}

function isAnyModalOrOtherFieldActive(ta) {
  if (document.querySelector('dialog[open]')) return true;
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement || active === ta) return false;
  if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable) {
    return true;
  }
  return false;
}

function repairComposerCaretIfAtStart() {
  const ta = $('#input');
  if (!ta || !ta.value.length) return;
  if (composerUserExplicitZero) return;
  if (ta.selectionStart === 0 && ta.selectionEnd === 0) {
    moveComposerCaretToEnd(ta, { scroll: true });
  }
}

function scheduleComposerReturnRepair({ focusIfWasActive = false } = {}) {
  const ta = $('#input');
  if (!ta) return;
  if (focusIfWasActive && composerLastActiveInWindow && !isAnyModalOrOtherFieldActive(ta) && !editingQueueId) {
    focusComposerAtEnd({ scroll: true });
  } else {
    repairComposerCaretIfAtStart();
  }
  if (composerReturnCheckRaf) cancelAnimationFrame(composerReturnCheckRaf);
  if (composerReturnCheckTimer) clearTimeout(composerReturnCheckTimer);
  composerReturnCheckRaf = requestAnimationFrame(() => {
    composerReturnCheckRaf = 0;
    if (document.activeElement === ta || !isAnyModalOrOtherFieldActive(ta)) {
      repairComposerCaretIfAtStart();
    }
  });
  composerReturnCheckTimer = setTimeout(() => {
    composerReturnCheckTimer = 0;
    if (document.activeElement === ta) {
      repairComposerCaretIfAtStart();
    }
  }, 45);
}

// --- Controls State ---
function updateControls() {
  const showingHub = Boolean(activeProjectHubPath);
  const hasMessages = (chat?.messages?.length || 0) > 0 || (chat?.messagesLoaded === false && (chat?.messageCount || 0) > 0);
  $('#center-col').classList.toggle('is-empty', !showingHub && !hasMessages);
  $('#center-col').classList.toggle('is-project-hub', showingHub);
  $('#project-hub').hidden = !showingHub;
  $('#messages').hidden = showingHub;
  $('#welcome').hidden = showingHub || hasMessages;
  const inputEl = $('#input');
  if (inputEl) {
    if (showingHub) {
      const folderName = activeProjectHubData?.folder?.title || basenameOf(activeProjectHubPath);
      inputEl.placeholder = `在「${folderName}」中发起新对话，/ 选命令与技能，@ 引用文件…`;
    } else {
      inputEl.placeholder = '输入消息，/ 选命令与技能，@ 引用文件…';
    }
  }

  // Memory banner: ONLY show subtle dismissible bar when context actually approaches limit (>=85%),
  // never nag on low-usage multi-turn chats (those live quietly inside the Context Ring popover)
  const changingView = configuring || loadingChatOptions;
  for (const id of ['#new-chat', '#leading-new-chat']) $(id).disabled = configuring || creatingChat;
  const handoff = chat?.handoff;
  const isContextUrgent = Boolean(handoff?.reason === 'context_limit' && !chat?.successor);
  const dismissedForChat = Boolean(chat?.id && dismissedMemoryChats.has(chat.id));
  $('#memory').hidden = !isContextUrgent || dismissedForChat || running || changingView;
  if (isContextUrgent && !dismissedForChat) {
    const pct = Number.isFinite(handoff?.pct)
      ? handoff.pct
      : (chat?.usage?.size > 0 ? Math.round(100 * chat.usage.used / chat.usage.size) : 85);
    $('#notes').textContent = `上下文已用 ${pct}%，接近窗口上限（也可点右下角圆环原地压缩）`;
  } else {
    $('#notes').textContent = '';
  }

  // Permission mode & Plan chip
  const directOn = isGeminiDirectOn();
  const modeId = chat?.permissionMode || 'turbo';
  const modeObj = PERMISSION_MODES.find(m => m.id === modeId) || PERMISSION_MODES[4];
  $('#perm-icon').replaceChildren(permissionIcon(modeObj.id, 14));
  $('#perm-label').textContent = modeObj.short;
  $('#permission-mode').disabled = !chat || running || changingView || (!options.length && !directOn) || directOn;
  $('#plan-chip').hidden = modeId !== 'plan' || directOn;
  if (!$('#plan-chip').hidden && !$('#plan-chip-icon').hasChildNodes()) {
    const rest = icon('plan-outline', { size: 14, className: 'plan-rest-icon' });
    const hov = icon('close-circle-fill', { size: 14, className: 'plan-hover-icon' });
    $('#plan-chip-icon').append(rest, hov);
  }

  const directBtn = $('#gemini-direct-chip');
  const directLbl = $('#gemini-direct-label');
  const bridgeAvailable = Boolean(geminiBridgeState?.installed);
  if (directBtn && directLbl) {
    directBtn.hidden = !bridgeAvailable;
    directBtn.setAttribute('aria-pressed', directOn ? 'true' : 'false');
    directBtn.disabled = !bridgeAvailable || !chat || running || changingView;
    directLbl.textContent = directOn ? 'Gemini 桌面端 · 直连' : 'Gemini 桌面端';
  }
  const inputBox = $('#input');
  if (inputBox) {
    inputBox.placeholder = directOn
      ? '当前直连 Gemini 桌面端（消耗 Gemini 独立额度，不扣 Antigravity 额度）…'
      : '发消息，输入 / 命令或 @ 引用…';
  }

  // Model
  $('#model').disabled = !chat || running || changingView || (!options.length && !directOn);

  // Primary Send / Stop button & secondary mid-turn Stop button
  const btn = $('#primary-action');
  const stopBtn = $('#stop-action');
  const hasTextOrAtt = Boolean($('#input').value.trim() || refs.pending().length);
  const primaryStops = running && !submitting && !hasTextOrAtt;
  const uploading = Boolean(midTurnUploadController || jobs.get(chat?.id)?.uploadController);
  btn.classList.toggle('is-sending', submitting && !uploading);
  btn.classList.toggle('is-stop', uploading || primaryStops);
  stopBtn.hidden = !(running && !submitting && hasTextOrAtt && !uploading);

  const busyDefault = prefs.busyEnter === 'steer' ? 'steer' : 'queue';
  const busyAlt = busyDefault === 'steer' ? 'queue' : 'steer';
  const modeLabel = (m) => m === 'steer' ? '插话发送' : '排队发送';

  if (uploading) {
    btn.disabled = false;
    btn.setAttribute('aria-label', '停止上传');
    btn.title = '停止上传';
    btn.replaceChildren(stopSquareIcon(15));
  } else if (submitting) {
    btn.disabled = true;
    btn.setAttribute('aria-label', '正在发送…');
    btn.replaceChildren(spinnerIcon(16, 'spin-svg'));
  } else if (primaryStops) {
    btn.disabled = false;
    btn.setAttribute('aria-label', '停止回复 (Esc)');
    btn.title = '停止当前回复';
    btn.replaceChildren(stopSquareIcon(15));
  } else if (running && hasTextOrAtt) {
    btn.disabled = changingView || (!options.length && !directOn);
    const tip = `${modeLabel(busyDefault)}（⌘+Enter ${modeLabel(busyAlt)}）`;
    btn.setAttribute('aria-label', tip);
    btn.title = tip;
    btn.replaceChildren(sendArrowIcon(15));
  } else {
    btn.disabled = running || changingView || (!options.length && !directOn) || !hasTextOrAtt;
    btn.setAttribute('aria-label', '发送消息');
    btn.title = '发送消息';
    btn.replaceChildren(sendArrowIcon(15));
  }

  const recoverBtn = $('#recover-session');
  const canResume = Boolean(chat?.interrupted || chat?.resumable);
  recoverBtn.hidden = running || changingView || !(canResume || chat?.lastError);
  recoverBtn.title = canResume ? '重建 CLI 连接并继续刚才中断的任务' : '重建 CLI 连接';
  if (inputEl) {
    if (inputEl.readOnly) inputEl.readOnly = false;
    if (!showingHub) {
      const nextPlaceholder = running
        ? `输入消息可${modeLabel(busyDefault)}，⌘+Enter ${modeLabel(busyAlt)}…`
        : '输入消息，/ 选命令与技能，@ 引用文件…';
      if (inputEl.placeholder !== nextPlaceholder) inputEl.placeholder = nextPlaceholder;
    }
  }
  $('#dock-hint').textContent = running
    ? `运行中：Enter ${modeLabel(busyDefault)} · ⌘+Enter ${modeLabel(busyAlt)} · Shift+Enter 换行`
    : (prefs.enterBehavior === 'cmd-enter' ? '⌘+Enter 发送 · Enter 换行' : 'Enter 发送 · Shift+Enter 换行');

  renderContextMeter();
  renderThreadPlanDock();
  renderTodoDock();
  renderApprovalDock();
  renderQuestionDock();
  renderQueueDock();
  notifyHostStatus();
}

// --- Context Meter ---
function renderContextMeter() {
  const meter = $('#context-meter');
  const u = chat?.usage;
  if (!u || !u.size) { meter.hidden = true; return; }
  meter.hidden = false;
  const pct = Math.min(100, Math.max(0, Math.round((u.used / u.size) * 100)));
  const circ = 37.7;
  const offset = circ * (1 - pct / 100);
  $('#context-ring-fill').setAttribute('stroke-dashoffset', offset.toFixed(2));
  const handoff = chat?.handoff;
  const hasHandoffHint = Boolean(handoff?.needed && !chat?.successor);
  $('#context-ring-fill').style.stroke = (pct >= 85 || hasHandoffHint)
    ? 'var(--dsw-alias-state-warn-primary)'
    : 'var(--dsw-alias-label-tertiary)';
  $('#context-pct').textContent = pct + '%';
  const trigger = $('#context-trigger');
  if (trigger) {
    trigger.classList.toggle('is-handoff-hint', hasHandoffHint);
    const turns = Number(handoff?.turnCount) || Math.floor((chat?.messageCount || chat?.messages?.length || 0) / 2);
    trigger.title = hasHandoffHint
      ? `当前已 ${turns} 轮（上下文 ${pct}%），点此可随时交接到新对话（不急可忽略）`
      : `上下文使用率 ${pct}%`;
  }
}

function formatCompactTokens(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(v);
  if (v < 1000000) return (v / 1000).toFixed(v >= 100000 ? 0 : 1) + 'K';
  return (v / 1000000).toFixed(2) + 'M';
}

const contextBreakdownCache = new Map();
let contextPopLoading = false;

$('#context-trigger').onclick = async () => {
  const u = chat?.usage;
  if (!u || !u.size || !chat) return;
  const pop = $('#context-popover');
  const trigger = $('#context-trigger');

  // Toggle off cleanly if already open
  if (!pop.hidden) {
    closePopovers();
    return;
  }
  if (contextPopLoading) return;

  const pct = Math.min(100, Math.round((u.used / u.size) * 100));

  const renderPop = (bd) => {
    pop.replaceChildren();
    const head = domEl('div', 'ctx-pop-head');
    head.append(domEl('strong', '', '上下文构成与缓存分析'), domEl('span', 'ctx-pop-pct', `${pct}%`));

    const sub = domEl('div', 'ctx-pop-sub', `${u.used.toLocaleString()} / ${u.size.toLocaleString()} Tokens`);

    // Stacked composition bar
    const comp = bd?.composition || null;
    const totalEst = Math.max(1, comp?.totalEstimated || 1);
    const bar = domEl('div', 'ctx-bar is-stacked');
    if (comp) {
      const segs = [
        { cls: 'is-user', val: comp.userTokens, label: '提问' },
        { cls: 'is-assistant', val: comp.assistantTokens, label: '回复' },
        { cls: 'is-thinking', val: comp.thinkingTokens, label: '思考' },
        { cls: 'is-tool', val: comp.toolTokens, label: '工具' },
        { cls: 'is-base', val: comp.baseTokens, label: '系统' }
      ];
      for (const s of segs) {
        if (!s.val) continue;
        const part = domEl('span', 'ctx-bar-seg ' + s.cls);
        part.style.width = ((s.val / totalEst) * 100).toFixed(1) + '%';
        part.title = `${s.label}：~${formatCompactTokens(s.val)}`;
        bar.append(part);
      }
    } else {
      const fill = domEl('div', 'ctx-bar-fill');
      fill.style.width = pct + '%';
      bar.append(fill);
    }
    pop.append(head, sub, bar);

    if (!bd) {
      pop.append(domEl('div', 'ctx-loading', '正在分析每轮 Token 与缓存命中…'));
    } else {
      // Composition legend
      const legend = domEl('div', 'ctx-legend');
      for (const [cls, lbl, val] of [
        ['is-user', '提问', comp.userTokens],
        ['is-assistant', '回复', comp.assistantTokens],
        ['is-thinking', '思考', comp.thinkingTokens],
        ['is-tool', '工具', comp.toolTokens],
        ['is-base', '系统/规则', comp.baseTokens]
      ]) {
        const item = domEl('span', 'ctx-legend-item');
        item.append(domEl('span', 'ctx-dot ' + cls), domEl('span', '', `${lbl} ${formatCompactTokens(val)}`));
        legend.append(item);
      }
      pop.append(legend);

      // Prompt Cache Hit Rate & Real Transcript Token Bill
      if (bd.cache) {
        const cacheWrap = domEl('div', 'ctx-cache-card');
        const cacheHead = domEl('div', 'ctx-cache-head');
        const isReal = bd.cache.source === 'transcript';
        const cLeft = domEl('span', 'ctx-cache-label', isReal ? '前缀缓存命中率（实测）' : '前缀缓存命中率（估算）');
        const cRight = domEl('strong', 'ctx-cache-val', `${bd.cache.hitRatePct}%`);
        cacheHead.append(cLeft, cRight);
        cacheWrap.append(cacheHead);
        if (isReal) {
          const parts = [
            `缓存命中 ${formatCompactTokens(bd.cache.cachedTokens)}`,
            `未缓存 ${formatCompactTokens(bd.cache.uncachedTokens ?? Math.max(0, bd.cache.totalInputTokens - bd.cache.cachedTokens))}`
          ];
          if (bd.cache.outputTokens > 0) parts.push(`输出 ${formatCompactTokens(bd.cache.outputTokens)}`);
          if (bd.cache.modelCalls > 0) parts.push(`${bd.cache.modelCalls} 次调用`);
          if (Number.isFinite(bd.cache.latestStepHitPct)) parts.push(`最新一步 ${bd.cache.latestStepHitPct}%`);
          cacheWrap.append(domEl('div', 'ctx-cache-meta', parts.join(' · ')));
        }
        pop.append(cacheWrap);
      }

      // Per-turn token spark bars (latest 8 turns)
      const recentTurns = (bd.turns || []).slice(-8);
      if (recentTurns.length) {
        const secTitle = domEl('div', 'ctx-sec-label', `最近 ${recentTurns.length} 轮消耗分布（共 ${bd.totalTurns} 轮）`);
        const turnList = domEl('div', 'ctx-turns-list');
        const maxTurnTok = Math.max(1, ...recentTurns.map(t => t.totalTokens || 0));
        for (const t of recentTurns) {
          const row = domEl('div', 'ctx-turn-row');
          row.title = `#${t.turnIndex} ${t.userPreview}\n提问 ${formatCompactTokens(t.userTokens)} · 回复 ${formatCompactTokens(t.assistantTokens)} · 思考 ${formatCompactTokens(t.thinkingTokens)} · 工具 ${formatCompactTokens(t.toolTokens)}`;
          row.append(domEl('span', 'ctx-turn-idx', `#${t.turnIndex}`));
          const track = domEl('span', 'ctx-turn-track');
          const fill = domEl('span', 'ctx-turn-fill');
          fill.style.width = Math.max(6, Math.round(((t.totalTokens || 0) / maxTurnTok) * 100)) + '%';
          track.append(fill);
          row.append(track, domEl('span', 'ctx-turn-val', formatCompactTokens(t.totalTokens)));
          turnList.append(row);
        }
        pop.append(secTitle, turnList);
      }

      // Top heavy tool calls
      if (bd.heavyTools?.length) {
        const hTitle = domEl('div', 'ctx-sec-label', '最占上下文的工具调用');
        const hList = domEl('div', 'ctx-heavy-list');
        for (const ht of bd.heavyTools.slice(0, 3)) {
          const r = domEl('div', 'ctx-row');
          r.append(domEl('span', 'ctx-heavy-name', `#${ht.turnIndex} ${ht.title}`), domEl('span', '', `~${formatCompactTokens(ht.tokens)}`));
          hList.append(r);
        }
        pop.append(hTitle, hList);
      }

      if (bd.recommendation) {
        pop.append(domEl('div', 'ctx-tip' + (bd.recommendCompact ? ' is-warn' : ''), bd.recommendation));
      }
    }

    if (!running && chat.messages?.length >= 2 && !chat?.successor) {
      const handoffBtn = document.createElement('button');
      handoffBtn.type = 'button';
      handoffBtn.className = 'pill-btn' + (chat?.handoff?.needed ? ' is-primary' : '');
      handoffBtn.style.cssText = 'width:100%;margin-top:8px';
      handoffBtn.textContent = '交接到新对话';
      handoffBtn.title = '生成摘要（含风格约束与关键文件）并自动开启干净新对话（无 AI 标签）';
      handoffBtn.onclick = () => {
        closePopovers();
        void submitCurrent(true);
      };
      pop.append(handoffBtn);
    }
  };

  const targetId = chat.id;
  const cacheKey = `${targetId}:${chat.messages?.length || 0}:${u.used}`;
  let bd = contextBreakdownCache.get(cacheKey) || null;
  if (!bd) {
    contextPopLoading = true;
    try {
      bd = await (await api(`chats/${targetId}/context-breakdown`, undefined, 'GET', { silentError: true, skipBreadcrumb: true })).json();
      if (bd) {
        if (contextBreakdownCache.size > 20) contextBreakdownCache.clear();
        contextBreakdownCache.set(cacheKey, bd);
      }
    } catch {} finally {
      contextPopLoading = false;
    }
  }
  if (chat?.id !== targetId) return;
  renderPop(bd);
  openPopover(pop, trigger, { align: 'left', prefer: 'up' });
};

// --- Account Quota Meter & Popover ---
function getActiveQuotaGroupId() {
  const modelOpt = getOption('model');
  const raw = String(modelOpt?.currentValue || $('#model-name')?.textContent || '').toLowerCase();
  if (/claude|gpt|oss/.test(raw)) return 'third-party';
  return 'gemini';
}

function getQuotaTone(pct) {
  if (!Number.isFinite(pct)) return 'muted';
  if (pct <= 10) return 'danger';
  if (pct <= 30) return 'warn';
  return 'ok';
}

function worstQuotaTone(buckets) {
  let worst = 'ok';
  for (const b of buckets || []) {
    const t = getQuotaTone(b.remainingPercent);
    if (t === 'danger') return 'danger';
    if (t === 'warn') worst = 'warn';
  }
  return worst;
}

function formatQuotaRelativeUpdated(ts) {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}小时前`;
  return `${Math.floor(diffHr / 24)}天前`;
}

function formatQuotaResetClock(resetMs) {
  const target = new Date(resetMs);
  const now = new Date();
  const hh = String(target.getHours()).padStart(2, '0');
  const mm = String(target.getMinutes()).padStart(2, '0');
  const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((dayStart(target) - dayStart(now)) / 86400000);
  if (dayDiff === 0) return `今天 ${hh}:${mm}`;
  if (dayDiff === 1) return `明天 ${hh}:${mm}`;
  return `${target.getMonth() + 1}月${target.getDate()}日 ${hh}:${mm}`;
}

function formatQuotaResetCountdown(bucket) {
  if (!bucket) return '';
  if (bucket.resetDisplay) return `重置时间：${bucket.resetDisplay}`;
  if (!bucket.hasActiveReset) {
    return bucket.remainingPercent >= 99 ? '当前周期未使用（满额）' : '等待周期计算';
  }
  const resetMs = Date.parse(bucket.resetTime);
  if (!Number.isFinite(resetMs)) return '';
  const diffMs = resetMs - Date.now();
  if (diffMs <= 0) return '周期已重置（点击刷新）';
  const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  let span = '';
  if (days > 0) span = hours > 0 ? `${days}天${hours}小时后` : `${days}天后`;
  else if (hours > 0) span = mins > 0 ? `${hours}小时${mins}分后` : `${hours}小时后`;
  else span = `${mins}分钟后`;
  return `${span}重置 · ${formatQuotaResetClock(resetMs)}`;
}

function orderedQuotaGroups(q) {
  const groups = Array.isArray(q?.groups) ? q.groups : [];
  const activeId = getActiveQuotaGroupId();
  return [...groups].sort((a, b) => {
    const aActive = a.id === activeId ? 0 : 1;
    const bActive = b.id === activeId ? 0 : 1;
    return aActive - bActive;
  });
}

function pickPrimaryQuotaGroup(q) {
  const groups = orderedQuotaGroups(q);
  return groups[0] || null;
}

async function openExternalUrl(url) {
  if (!url) return;
  try {
    await api('open-url', { url });
  } catch (err) {
    showToast(err.message || '无法打开链接', 'error');
  }
}

async function triggerQuotaRefresh({ force = true, includeCredits = false, silent = false } = {}) {
  try {
    if (accountQuota) {
      accountQuota = { ...accountQuota, refreshing: true };
      renderQuotaDisplays();
    }
    const res = await (await api('quota/refresh', { force, includeCredits })).json();
    accountQuota = res;
    renderQuotaDisplays();
    if (!silent) {
      if (res.error) showToast(res.error, 'error');
      else if (res.throttled) showToast('额度刚刚已更新', 'info');
      else showToast('账户额度已更新', 'success');
    }
  } catch (err) {
    if (accountQuota) {
      accountQuota = { ...accountQuota, refreshing: false };
      renderQuotaDisplays();
    }
    if (!silent) showToast(err.message || '刷新额度失败', 'error');
  }
}

async function loadInitialQuota() {
  try {
    accountQuota = await (await api('quota')).json();
  } catch (err) {
    accountQuota = {
      status: 'error',
      refreshing: false,
      fetchedAt: 0,
      stale: false,
      error: err.message || '无法读取额度',
      errorKind: 'cli',
      groups: [],
      credits: null
    };
  }
  renderQuotaDisplays();
  if (!quotaCountdownTimer) {
    quotaCountdownTimer = setInterval(() => {
      if (accountQuota?.fetchedAt) renderQuotaDisplays();
    }, 60000);
  }
}

function isGeminiDirectOn(target = chat) {
  return Boolean(geminiBridgeState?.installed && target?.geminiDirect?.enabled);
}

async function loadInitialGeminiBridge() {
  try {
    geminiBridgeState = await (await api('gemini-bridge/status', undefined, 'GET', { silentError: true })).json();
  } catch {
    geminiBridgeState = null;
  }
  updateControls();
  renderQuotaDisplays();
  displayModel();
}

async function triggerGeminiBridgeQuotaRefresh({ silent = false } = {}) {
  try {
    if (geminiBridgeState) {
      geminiBridgeState = { ...geminiBridgeState, refreshingQuota: true };
      renderQuotaDisplays();
    }
    const res = await (await api('gemini-bridge/quota', {})).json();
    geminiBridgeState = res;
    renderQuotaDisplays();
    if (!silent) {
      if (res?.quota?.error) showToast(res.quota.error, 'error');
      else showToast('已更新 Gemini 桌面端实时额度', 'success');
    }
  } catch (err) {
    if (geminiBridgeState) {
      geminiBridgeState = { ...geminiBridgeState, refreshingQuota: false };
      renderQuotaDisplays();
    }
    if (!silent) showToast(err.message || '查询 Gemini 桌面端额度失败', 'error');
  }
}

async function triggerGeminiBridgeModelsRefresh(mode = 'chat') {
  const safeMode = mode === 'task' ? 'task' : 'chat';
  try {
    if (geminiBridgeState) {
      geminiBridgeState = { ...geminiBridgeState, refreshingModels: true };
    }
    const res = await (await api('gemini-bridge/models', { mode: safeMode })).json();
    geminiBridgeState = res;
    const modeErr = res?.modelsByMode?.[safeMode]?.error;
    if (modeErr) showToast(modeErr, 'error');
    else showToast('已更新 Gemini 桌面端模型列表', 'success');
    return res;
  } catch (err) {
    if (geminiBridgeState) {
      geminiBridgeState = { ...geminiBridgeState, refreshingModels: false };
    }
    showToast(err.message || '读取 Gemini 桌面端模型失败', 'error');
    return null;
  }
}

async function setGeminiDirectConfig(patch) {
  if (!chat || running || configuring) return null;
  configuring = true;
  updateControls();
  try {
    const res = await (await api(chatPath('gemini-direct'), patch)).json();
    if (res?.geminiDirect) {
      chat.geminiDirect = res.geminiDirect;
    }
    displayModel();
    renderQuotaDisplays();
    return res?.geminiDirect || null;
  } catch (err) {
    showToast(err.message || '切换 Gemini 桌面端模式失败', 'error');
    return null;
  } finally {
    configuring = false;
    updateControls();
  }
}

$('#gemini-direct-chip')?.addEventListener('click', async () => {
  if (!chat || running || configuring) return;
  const nextOn = !isGeminiDirectOn();
  const updated = await setGeminiDirectConfig({ enabled: nextOn });
  if (!updated) return;
  showToast(
    updated.enabled
      ? '已开启「Gemini 桌面端 · 直连」：本对话发送将直接走 Gemini 桌面端额度，0 Antigravity 消耗'
      : '已切回 Antigravity 引擎',
    updated.enabled ? 'success' : 'info'
  );
});

function buildGeminiBridgeQuotaCard({ compact = false } = {}) {
  const st = geminiBridgeState;
  const q = st?.quota;
  const refreshing = Boolean(st?.refreshingQuota);
  const directOn = isGeminiDirectOn();

  const card = domEl('div', (compact ? 'quota-group-card' : 'quota-settings-card') + ' gemini-quota-card' + (directOn ? ' is-active' : ''));
  const head = domEl('div', 'quota-group-head');

  const left = domEl('div', 'gemini-quota-head-left');
  left.append(sparkIcon(14), domEl('span', 'quota-group-name', 'Gemini 桌面端（独立额度）'));

  const right = domEl('div', 'gemini-quota-head-right');
  if (directOn) {
    right.append(domEl('span', 'quota-active-badge', '直连中'));
  }
  const checkBtn = domEl('button', 'quota-link-btn', refreshing ? '查询中…' : (q?.fetchedAt ? '刷新' : '查额度'));
  checkBtn.type = 'button';
  checkBtn.disabled = refreshing;
  checkBtn.title = '读取本机已登录 Gemini 桌面端的 5 小时与每周剩余额度（不消耗 Antigravity 额度）';
  checkBtn.onclick = () => void triggerGeminiBridgeQuotaRefresh();
  right.append(checkBtn);

  head.append(left, right);
  card.append(head);

  if (q?.error) {
    const errBox = domEl('div', 'quota-error-banner');
    const row = domEl('div', 'quota-error-row');
    row.append(icon('warning-triangle-outline', { size: 13 }), domEl('span', '', q.error));
    errBox.append(row);
    card.append(errBox);
  }

  const buckets = [];
  if (q?.fiveHour && Number.isFinite(q.fiveHour.remainingPercent)) {
    buckets.push({
      label: '5 小时滚动额度',
      remainingPercent: q.fiveHour.remainingPercent,
      resetDisplay: q.fiveHour.resetDisplay || ''
    });
  }
  if (q?.weekly && Number.isFinite(q.weekly.remainingPercent)) {
    buckets.push({
      label: '每周总额度',
      remainingPercent: q.weekly.remainingPercent,
      resetDisplay: q.weekly.resetDisplay || ''
    });
  }

  if (buckets.length) {
    const list = domEl('div', 'quota-buckets-list');
    for (const b of buckets) list.append(buildQuotaBucketNode(b, { compact }));
    card.append(list);
    if (q?.fetchedAt) {
      card.append(domEl('div', 'gemini-quota-hint', `上次查询：${formatQuotaRelativeUpdated(q.fetchedAt)}更新（不扣 Antigravity 额度）`));
    }
  } else {
    const msg = refreshing
      ? '正在从本机 Gemini 桌面端读取实时额度（期间会短暂打开一下 Gemini 设置窗口）…'
      : '尚未读取 Gemini 桌面端余额，点击右上角「查额度」立即获取 5 小时与每周剩余比例。';
    card.append(domEl('div', 'gemini-quota-hint', msg));
  }
  return card;
}

function buildQuotaBucketNode(bucket, { compact = false } = {}) {
  const tone = getQuotaTone(bucket.remainingPercent);
  const item = domEl('div', 'quota-bucket' + (compact ? ' is-compact' : ''));
  const head = domEl('div', 'quota-bucket-head');
  const pctWrap = domEl('span', 'quota-bucket-pct-wrap');
  pctWrap.append(
    domEl('span', `quota-bucket-pct is-${tone}`, `${bucket.remainingPercent}%`),
    domEl('span', 'quota-bucket-pct-unit', '剩余')
  );
  head.append(
    domEl('span', 'quota-bucket-label', bucket.label || bucket.name),
    pctWrap
  );

  const track = domEl('div', 'quota-bar-track');
  const fill = domEl('div', `quota-bar-fill is-${tone}`);
  fill.style.width = `${Math.min(100, Math.max(0, bucket.remainingPercent))}%`;
  track.append(fill);

  item.append(head, track);
  const resetText = formatQuotaResetCountdown(bucket);
  if (resetText) {
    const resetEl = domEl('div', 'quota-bucket-reset');
    resetEl.append(icon('clock-outline', { size: 11 }), domEl('span', '', resetText));
    item.append(resetEl);
  }
  return item;
}

function renderQuotaPopoverContent(pop) {
  pop.replaceChildren();
  const q = accountQuota;

  const head = domEl('div', 'quota-pop-head');
  const titleWrap = domEl('div', 'quota-pop-title-wrap');
  const titleLead = domEl('span', 'quota-pop-title-lead');
  titleLead.append(icon('gauge-outline', { size: 15 }), domEl('strong', 'quota-pop-title', '账户额度'));
  const subText = q?.refreshing
    ? '同步中…'
    : q?.fetchedAt
      ? `${formatQuotaRelativeUpdated(q.fetchedAt)}更新`
      : '尚未获取';
  titleWrap.append(titleLead, domEl('span', 'quota-pop-sub', subText));

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'icon-btn quota-refresh-btn';
  refreshBtn.title = '立即刷新账户额度与 Credits';
  refreshBtn.setAttribute('aria-label', '刷新账户额度');
  refreshBtn.disabled = Boolean(q?.refreshing);
  refreshBtn.append(icon('refresh-outline', { size: 14, className: q?.refreshing ? 'spin-svg' : '' }));
  refreshBtn.onclick = () => void triggerQuotaRefresh({ force: false, includeCredits: true });
  head.append(titleWrap, refreshBtn);
  pop.append(head);

  if (q?.error) {
    const banner = domEl('div', 'quota-error-banner' + (q.errorKind === 'auth' ? ' is-auth' : ''));
    const row = domEl('div', 'quota-error-row');
    row.append(icon('warning-triangle-outline', { size: 14 }), domEl('span', '', q.error));
    banner.append(row);
    const actions = domEl('div', 'quota-error-actions');
    const retryBtn = domEl('button', 'quota-inline-btn', '重试');
    retryBtn.type = 'button';
    retryBtn.onclick = () => void triggerQuotaRefresh({ force: true, includeCredits: false });
    actions.append(retryBtn);
    if (q.errorKind === 'auth') {
      const loginBtn = domEl('button', 'quota-inline-btn is-primary', '在终端重新登录');
      loginBtn.type = 'button';
      loginBtn.onclick = () => {
        closePopovers();
        void openCliInTerminal(undefined, { login: true });
      };
      actions.append(loginBtn);
    }
    banner.append(actions);
    pop.append(banner);
  }

  const groups = orderedQuotaGroups(q);
  const activeGroupId = getActiveQuotaGroupId();
  if (!groups.length) {
    const empty = domEl('div', 'quota-pop-empty', q?.refreshing ? '正在同步当前账户额度…' : '暂无额度数据，点击右上角刷新获取。');
    pop.append(empty);
  } else {
    const list = domEl('div', 'quota-groups-list');
    for (const group of groups) {
      const isActive = group.id === activeGroupId;
      const card = domEl('div', 'quota-group-card' + (isActive ? ' is-active' : ''));
      const gHead = domEl('div', 'quota-group-head');
      const nameEl = domEl('span', 'quota-group-name', group.label || group.name);
      if (group.models?.length) {
        gHead.title = '包含模型：' + group.models.join('、');
      }
      gHead.append(nameEl);
      if (isActive) {
        gHead.append(domEl('span', 'quota-active-badge', '当前'));
      }
      card.append(gHead);
      const bucketList = domEl('div', 'quota-buckets-list');
      for (const b of group.buckets || []) {
        bucketList.append(buildQuotaBucketNode(b));
      }
      card.append(bucketList);
      list.append(card);
    }
    pop.append(list);
  }

  if (geminiBridgeState?.installed) {
    pop.append(buildGeminiBridgeQuotaCard({ compact: true }));
  }

  const foot = domEl('div', 'quota-pop-foot');
  const creditsBox = domEl('div', 'quota-credits-row');
  const creditsVal = q?.credits && Number.isFinite(q.credits.remaining)
    ? q.credits.remaining.toLocaleString()
    : '—';
  creditsBox.append(
    domEl('span', 'quota-credits-label', 'AI Credits'),
    domEl('span', 'quota-credits-val', creditsVal)
  );

  const linkRow = domEl('div', 'quota-foot-actions');
  const detailBtn = domEl('button', 'quota-link-btn', '明细');
  detailBtn.type = 'button';
  detailBtn.onclick = () => {
    closePopovers();
    void openSettings('quota');
  };
  linkRow.append(detailBtn);

  if (q?.credits?.upgradeUri) {
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'quota-link-btn';
    upBtn.append(document.createTextNode('升级'), icon('right-up-outline', { size: 11 }));
    upBtn.onclick = () => {
      closePopovers();
      void openExternalUrl(q.credits.upgradeUri);
    };
    linkRow.append(upBtn);
  }
  foot.append(creditsBox, linkRow);
  pop.append(foot);
}

function renderQuotaDisplays() {
  const dockBtn = $('#quota-dock-btn');
  const dockDot = $('#quota-dock-dot');
  const dockText = $('#quota-dock-text');
  if (!dockBtn) return;

  const q = accountQuota;
  const gq = geminiBridgeState?.quota;
  let tone = 'muted';

  if (isGeminiDirectOn()) {
    const g5 = gq?.fiveHour;
    const gw = gq?.weekly;
    const gBuckets = [g5, gw].filter(b => b && Number.isFinite(b.remainingPercent));
    if (geminiBridgeState?.refreshingQuota) {
      dockText.textContent = 'Gemini 额度查询中…';
      tone = 'muted';
    } else if (gBuckets.length) {
      tone = worstQuotaTone(gBuckets);
      const parts = [];
      if (g5 && Number.isFinite(g5.remainingPercent)) parts.push(`5h ${g5.remainingPercent}%`);
      if (gw && Number.isFinite(gw.remainingPercent)) parts.push(`周 ${gw.remainingPercent}%`);
      dockText.textContent = `Gemini ${parts.join(' · ')}`;
    } else if (gq?.error) {
      dockText.textContent = 'Gemini 额度异常';
      tone = 'danger';
    } else {
      dockText.textContent = 'Gemini 额度（点击查余额）';
      tone = 'muted';
    }
    dockDot.className = `quota-dot is-${tone}` + (geminiBridgeState?.refreshingQuota ? ' is-pulse' : '');
    dockBtn.dataset.tone = tone;
  } else {
    const primary = pickPrimaryQuotaGroup(q);
    const b5h = primary?.buckets?.find(b => b.window === '5h');
    const bWeek = primary?.buckets?.find(b => b.window === 'weekly');

    if (!q || (!primary && q.refreshing)) {
      dockText.textContent = '额度 同步中…';
      tone = 'muted';
    } else if (!primary && q.error) {
      dockText.textContent = q.errorKind === 'auth' ? '额度 需登录' : '额度 异常';
      tone = 'danger';
    } else if (primary) {
      tone = worstQuotaTone(primary.buckets);
      const parts = [];
      if (b5h) parts.push(`5h ${b5h.remainingPercent}%`);
      if (bWeek) parts.push(`周 ${bWeek.remainingPercent}%`);
      dockText.textContent = parts.length ? `额度 ${parts.join(' · ')}` : '账户额度';
    } else {
      dockText.textContent = '账户额度';
    }

    dockDot.className = `quota-dot is-${tone}` + (q?.refreshing ? ' is-pulse' : '');
    dockBtn.dataset.tone = tone;
  }

  const pop = $('#quota-popover');
  if (pop && !pop.hidden && openPopovers.has(pop)) {
    renderQuotaPopoverContent(pop);
    repositionQuotaPopover(pop);
  }
  if ($('#settings-dialog')?.open && activeSettingsTab === 'quota') {
    void renderSettingsTab('quota');
  }
}

function repositionQuotaPopover(pop) {
  const anchor = pop?._trigger;
  if (!anchor) return;
  const rect = anchor.getBoundingClientRect();
  const menuRect = pop.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(12, Math.min(rect.left, vw - menuRect.width - 12));
  let top = rect.top - menuRect.height - 8;
  if (top < 12) top = Math.min(vh - menuRect.height - 12, rect.bottom + 8);
  pop.style.left = left + 'px';
  pop.style.top = Math.max(12, top) + 'px';
}

function openQuotaPopover(anchor) {
  const pop = $('#quota-popover');
  if (!pop.hidden && openPopovers.has(pop) && pop._trigger && pop._trigger !== anchor) {
    closePopovers();
  }
  renderQuotaPopoverContent(pop);
  const opened = openPopover(pop, anchor, { align: 'left', prefer: 'up' });
  if (
    opened &&
    prefs.quotaAutoRefresh !== false &&
    (!accountQuota?.fetchedAt || Date.now() - accountQuota.fetchedAt >= 60000) &&
    !accountQuota?.refreshing
  ) {
    void triggerQuotaRefresh({ force: false, includeCredits: false, silent: true });
  }
}

$('#quota-dock-btn').onclick = () => openQuotaPopover($('#quota-dock-btn'));

// --- Self-Planning Child Thread Dock & Brief Preview ---
async function openBriefPreviewModal(chatId, briefFile) {
  const fileName = String(briefFile || '').split(/[\\/]/).pop() || '';
  if (!chatId || !fileName) return;
  if (!briefPreviewDlg) {
    briefPreviewDlg = document.createElement('dialog');
    briefPreviewDlg.id = 'brief-preview-dialog';
    briefPreviewDlg.className = 'brief-preview-dialog';
    briefPreviewDlg.onclick = (e) => {
      if (e.target === briefPreviewDlg) briefPreviewDlg.close();
    };
    document.body.append(briefPreviewDlg);
  }
  const dlg = briefPreviewDlg;
  dlg.replaceChildren();

  const shell = domEl('div', 'brief-preview-shell');
  const head = domEl('div', 'brief-preview-head');
  const titleWrap = domEl('div', 'brief-preview-title-wrap');
  titleWrap.append(
    icon('deliver-doc', { size: 15 }),
    domEl('span', 'brief-preview-title', '任务完整背景资料'),
    domEl('span', 'brief-preview-sub', fileName)
  );
  const actions = domEl('div', 'brief-preview-actions');
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'pill-btn';
  copyBtn.textContent = '复制原文';
  copyBtn.disabled = true;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn';
  closeBtn.title = '关闭';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.append(icon('close-outline', { size: 16 }));
  closeBtn.onclick = () => dlg.close();
  actions.append(copyBtn, closeBtn);
  head.append(titleWrap, actions);

  const pre = domEl('pre', 'brief-preview-body', '正在读取完整背景资料…');
  shell.append(head, pre);
  dlg.append(shell);
  if (!dlg.open) dlg.showModal();

  try {
    const res = await api(`chats/${encodeURIComponent(chatId)}/brief-raw?file=${encodeURIComponent(fileName)}`);
    const data = await res.json();
    const content = String(data?.content || '');
    pre.textContent = content || '（文件为空）';
    copyBtn.disabled = !content;
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(content);
        showToast('已复制完整背景资料', 'success');
      } catch {
        showToast('复制失败，请手动选中复制', 'error');
      }
    };
  } catch (err) {
    pre.textContent = err?.message || '读取背景资料失败。';
  }
}

function renderThreadPlanDock() {
  const dock = $('#thread-plan-dock');
  if (!dock) return;
  const plan = !activeProjectHubPath ? chat?.threadPlan : null;
  if (!plan) {
    dock.hidden = true;
    dock.replaceChildren();
    return;
  }
  dock.hidden = false;
  dock.replaceChildren();

  const phases = Array.isArray(plan.phases) ? plan.phases : [];
  const doneCount = phases.filter(p => p.status === 'done' || p.status === 'skipped').length;
  const hasRemaining = phases.some(p => p.status === 'pending' || p.status === 'in_progress');
  const st = plan.status || 'needs_plan';

  const statusMeta = st === 'awaiting_review'
    ? { label: '待你验收', tone: 'warn' }
    : st === 'completed'
      ? { label: '已完成', tone: 'success' }
      : st === 'paused'
        ? { label: '已暂停', tone: 'neutral' }
        : st === 'needs_plan'
          ? { label: '自主规划中', tone: 'info' }
          : { label: plan.autoAdvance ? '自动推进中' : '执行中', tone: 'info' };

  const head = document.createElement('div');
  head.className = 'thread-plan-head';
  head.setAttribute('role', 'button');
  head.tabIndex = 0;
  head.onclick = () => {
    threadPlanExpanded = !threadPlanExpanded;
    renderThreadPlanDock();
  };
  head.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      head.click();
    }
  };

  const left = domEl('span', 'thread-plan-head-left');
  left.append(
    icon('plan-outline', { size: 14 }),
    domEl('span', 'thread-plan-head-title', phases.length ? `分步进度 · ${doneCount} / ${phases.length}` : '分步进度 · 制定计划中'),
    uiBadge(statusMeta.label, { tone: statusMeta.tone })
  );

  const right = domEl('span', 'thread-plan-head-right');
  const targetChatId = chat.id;

  if (plan.briefFile) {
    const briefBtn = document.createElement('button');
    briefBtn.type = 'button';
    briefBtn.className = 'pill-btn thread-plan-action-btn';
    briefBtn.title = '查看派发时的完整背景资料 (brief.md)';
    briefBtn.append(icon('deliver-doc', { size: 12 }), document.createTextNode('背景资料'));
    briefBtn.onclick = (e) => {
      e.stopPropagation();
      void openBriefPreviewModal(targetChatId, plan.briefFile);
    };
    right.append(briefBtn);
  }

  if ((st === 'awaiting_review' || st === 'paused') && !running && hasRemaining) {
    const contBtn = document.createElement('button');
    contBtn.type = 'button';
    contBtn.className = 'pill-btn is-primary thread-plan-action-btn';
    contBtn.textContent = '确认并继续下一步';
    contBtn.onclick = async (e) => {
      e.stopPropagation();
      contBtn.disabled = true;
      try {
        const res = await api(`chats/${encodeURIComponent(targetChatId)}/plan`, { action: 'continue' });
        const data = await res.json();
        if (chat?.id === targetChatId && data?.threadPlan) {
          chat.threadPlan = data.threadPlan;
          renderThreadPlanDock();
        }
      } catch (err) {
        showToast(err?.message || '继续下一阶段失败', 'error');
        contBtn.disabled = false;
      }
    };
    right.append(contBtn);
  } else if (st === 'running' && plan.autoAdvance) {
    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'pill-btn thread-plan-action-btn';
    pauseBtn.textContent = '暂停自动推进';
    pauseBtn.onclick = async (e) => {
      e.stopPropagation();
      pauseBtn.disabled = true;
      try {
        const res = await api(`chats/${encodeURIComponent(targetChatId)}/plan`, { action: 'pause' });
        const data = await res.json();
        if (chat?.id === targetChatId && data?.threadPlan) {
          chat.threadPlan = data.threadPlan;
          renderThreadPlanDock();
        }
        showToast('已暂停自动推进，本阶段完成后将停下等你', 'info');
      } catch (err) {
        showToast(err?.message || '暂停失败', 'error');
        pauseBtn.disabled = false;
      }
    };
    right.append(pauseBtn);
  }

  if (running && st !== 'completed') {
    const fbBtn = document.createElement('button');
    fbBtn.type = 'button';
    fbBtn.className = 'pill-btn thread-plan-action-btn';
    fbBtn.title = '暂存一条反馈或新想法，当前阶段结束后将暂停推进并优先消化';
    fbBtn.textContent = threadPlanFeedbackOpen ? '收起反馈' : '留条反馈';
    fbBtn.onclick = (e) => {
      e.stopPropagation();
      threadPlanFeedbackOpen = !threadPlanFeedbackOpen;
      renderThreadPlanDock();
      if (threadPlanFeedbackOpen) dock.querySelector('.thread-plan-feedback-input')?.focus();
    };
    right.append(fbBtn);
  }

  right.append(icon(threadPlanExpanded ? 'chevron-down-outline' : 'chevron-right-outline', { size: 12 }));
  head.append(left, right);
  dock.append(head);

  if (plan.awaitingReason && (st === 'awaiting_review' || st === 'paused')) {
    const reasonRow = domEl('div', 'thread-plan-reason');
    reasonRow.append(
      icon('warning-outline', { size: 13 }),
      domEl('span', '', `${plan.awaitingReason}（有新想法可直接回复，没问题点「确认并继续下一步」）`)
    );
    dock.append(reasonRow);
  }

  const pendingFb = Array.isArray(plan.pendingFeedback) ? plan.pendingFeedback : [];
  if (pendingFb.length) {
    const latestFb = pendingFb.at(-1);
    const fbNotice = domEl('div', 'thread-plan-feedback-notice');
    fbNotice.append(
      icon('info-outline', { size: 13 }),
      domEl('span', '', `待消化反馈 (${pendingFb.length})：${String(latestFb?.text || '').slice(0, 90)}`)
    );
    dock.append(fbNotice);
  }

  if (threadPlanFeedbackOpen && st !== 'completed') {
    const fbBar = domEl('form', 'thread-plan-feedback-bar');
    const fbInput = document.createElement('input');
    fbInput.type = 'text';
    fbInput.className = 'thread-plan-feedback-input';
    fbInput.placeholder = '输入新想法或纠偏要求（当前阶段收口后会暂停优先消化）…';
    fbInput.value = threadPlanFeedbackDraft;
    fbInput.oninput = () => { threadPlanFeedbackDraft = fbInput.value; };
    const fbSubmit = document.createElement('button');
    fbSubmit.type = 'submit';
    fbSubmit.className = 'pill-btn is-primary thread-plan-action-btn';
    fbSubmit.textContent = '暂存';
    fbBar.onsubmit = async (e) => {
      e.preventDefault();
      const val = fbInput.value.trim();
      if (!val) return;
      fbSubmit.disabled = true;
      try {
        const res = await api(`chats/${encodeURIComponent(targetChatId)}/plan`, {
          action: 'queue_feedback',
          text: val
        });
        const data = await res.json();
        threadPlanFeedbackDraft = '';
        threadPlanFeedbackOpen = false;
        if (chat?.id === targetChatId && data?.threadPlan) {
          chat.threadPlan = data.threadPlan;
        }
        renderThreadPlanDock();
        showToast('已暂存反馈，将在当前阶段收口后优先消化', 'success');
      } catch (err) {
        showToast(err?.message || '暂存反馈失败', 'error');
        fbSubmit.disabled = false;
      }
    };
    fbBar.append(fbInput, fbSubmit);
    dock.append(fbBar);
  }

  if (threadPlanExpanded && phases.length) {
    const list = domEl('div', 'thread-plan-list');
    phases.forEach((p, idx) => {
      const pst = p.status || 'pending';
      const itemRow = domEl(
        'div',
        'thread-plan-item' + (pst === 'done' ? ' is-done' : pst === 'in_progress' ? ' is-active' : '')
      );
      const top = domEl('div', 'thread-plan-item-head');
      const icoName = pst === 'done' ? 'check-circle-fill' : pst === 'in_progress' ? 'loading-outline' : 'check-circle-outline';
      top.append(
        icon(icoName, { size: 14, className: pst === 'in_progress' ? 'spin-svg' : '' }),
        domEl('span', 'thread-plan-item-title', `${idx + 1}. ${p.title || ''}`)
      );
      if (pst === 'done' && p.acceptanceStatus === 'accepted') {
        top.append(uiBadge('已验收', { tone: 'success', className: 'thread-plan-verified-badge' }));
      } else if (pst === 'done' && Array.isArray(p.artifactChecks) && p.artifactChecks.length) {
        top.append(uiBadge(`已核实 ${p.artifactChecks.length} 份文件`, { tone: 'neutral', className: 'thread-plan-verified-badge' }));
      }
      if (p.checkpoint) {
        top.append(
          uiBadge('需拍板', {
            tone: p.checkpointAutoForced ? 'warn' : 'info',
            className: 'thread-plan-cp-badge',
            title: p.checkpointReason || '到达此处后暂停等待验收'
          })
        );
      }
      itemRow.append(top);
      if (p.goal && (pst !== 'done' || !p.summary)) {
        itemRow.append(domEl('div', 'thread-plan-item-goal', p.goal));
      }
      if (p.summary) {
        itemRow.append(domEl('div', 'thread-plan-item-summary', `结果：${p.summary}`));
      }
      list.append(itemRow);
    });
    dock.append(list);
  }
}

// --- Todo / Plan Dock ---
function renderTodoDock() {
  const dock = $('#todo-dock');
  const entries = chat?.plan || [];
  if (!entries.length) { dock.hidden = true; dock.replaceChildren(); return; }
  dock.hidden = false;
  dock.replaceChildren();

  const doneCount = entries.filter(e => e.status === 'completed').length;
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'todo-head';
  const left = document.createElement('span');
  left.style.cssText = 'display:inline-flex;align-items:center;gap:6px';
  left.append(icon('checklist-outline', { size: 14 }), document.createTextNode(`执行计划 · 已完成 ${doneCount} / ${entries.length}`));
  const chev = icon(todoExpanded ? 'chevron-down-outline' : 'chevron-right-outline', { size: 12 });
  head.append(left, chev);
  head.onclick = () => { todoExpanded = !todoExpanded; renderTodoDock(); };
  dock.append(head);

  if (todoExpanded) {
    const list = document.createElement('div');
    list.className = 'todo-list';
    for (const item of entries) {
      const row = document.createElement('div');
      const st = item.status || 'pending';
      row.className = 'todo-item' + (st === 'completed' ? ' is-done' : st === 'in_progress' ? ' is-active' : '');
      const ico = st === 'completed' ? 'check-circle-fill' : st === 'in_progress' ? 'loading-outline' : 'check-circle-outline';
      row.append(icon(ico, { size: 14, className: st === 'in_progress' ? 'spin-svg' : '' }));
      const txt = document.createElement('span');
      txt.textContent = item.content || item.title || '';
      row.append(txt);
      list.append(row);
    }
    dock.append(list);
  }
}

// --- Inline Approval Dock ---
function renderApprovalDock() {
  const dock = $('#approval-dock');
  const job = chat ? jobs.get(chat.id) : null;
  const ap = job?.approval;
  if (!ap) { dock.hidden = true; dock.replaceChildren(); return; }
  dock.hidden = false;
  dock.replaceChildren();

  const card = document.createElement('div');
  card.className = 'approval-card';

  const strip = document.createElement('div');
  strip.className = 'approval-strip';
  strip.append(icon('warning-outline', { size: 16 }), document.createTextNode('需要授权执行工具操作'));

  const body = document.createElement('div');
  body.className = 'approval-body';
  const title = document.createElement('div');
  title.className = 'approval-title';
  title.textContent = ap.title || '工具调用授权';
  body.append(title);

  if (ap.rawInput) {
    const pre = document.createElement('pre');
    pre.className = 'approval-cmd';
    pre.textContent = typeof ap.rawInput === 'string'
      ? ap.rawInput
      : JSON.stringify(ap.rawInput, null, 2);
    body.append(pre);
  }

  const actions = document.createElement('div');
  actions.className = 'approval-actions';
  for (const opt of ap.options || []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isAllow = opt.kind === 'allow_once' || opt.kind === 'allow_always';
    const isReject = opt.kind === 'reject_once' || opt.kind === 'reject_always';
    btn.className = 'pill-btn' + (opt.kind === 'allow_once' ? ' is-primary' : isReject ? ' is-danger' : '');
    btn.textContent = opt.name || (isAllow ? '允许' : '拒绝');
    btn.onclick = () => void answerPermission(ap.key, opt.optionId);
    actions.append(btn);
  }
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'pill-btn is-danger';
  cancelBtn.textContent = '拒绝';
  if (!(ap.options || []).some(o => o.kind?.startsWith('reject'))) {
    actions.append(cancelBtn);
    cancelBtn.onclick = () => void answerPermission(ap.key, undefined);
  }

  card.append(strip, body, actions);
  dock.append(card);
}

// --- Inline Question Composer Dock (DSH QuestionComposer parity) ---
function getQuestionDraft(qPayload) {
  let draft = questionDrafts.get(qPayload.key);
  if (!draft) {
    draft = {
      index: 0,
      minimized: false,
      submitting: false,
      feedback: '',
      answers: new Map()
    };
    for (const q of qPayload.questions || []) {
      draft.answers.set(q.id, { selected: [], custom: '' });
    }
    questionDrafts.set(qPayload.key, draft);
  }
  return draft;
}

function renderQuestionDock(forceRebuild = false) {
  const dock = $('#question-dock');
  if (!dock) return;
  const job = chat ? jobs.get(chat.id) : null;
  const qPayload = job?.question;
  if (!qPayload || !(qPayload.questions || []).length) {
    dock.hidden = true;
    delete dock.dataset.renderSig;
    dock.replaceChildren();
    return;
  }

  const questionsList = qPayload.questions;
  const draft = getQuestionDraft(qPayload);
  if (draft.index >= questionsList.length) draft.index = Math.max(0, questionsList.length - 1);

  const renderSig = `${qPayload.key}|${draft.index}|${draft.minimized ? 1 : 0}|${draft.submitting ? 1 : 0}`;
  if (!forceRebuild && !dock.hidden && dock.dataset.renderSig === renderSig) {
    const fb = dock.querySelector('.q-feedback');
    if (fb) fb.textContent = draft.feedback || '';
    return;
  }
  dock.dataset.renderSig = renderSig;
  dock.hidden = false;
  dock.replaceChildren();

  const total = questionsList.length;
  const idx = draft.index;
  const curQ = questionsList[idx];
  const ans = draft.answers.get(curQ.id) || { selected: [], custom: '' };
  if (!draft.answers.has(curQ.id)) draft.answers.set(curQ.id, ans);

  const card = domEl('div', 'q-card' + (draft.minimized ? ' is-minimized' : ''));
  const header = domEl('div', 'q-header');
  const heading = domEl('div', 'q-heading');
  const eyebrowText = (total > 1 ? `Antigravity 提问 · 第 ${idx + 1} / ${total} 题` : 'Antigravity 提问') +
    (curQ.multiSelect ? ' · 可多选' : '');
  heading.append(
    domEl('div', 'q-eyebrow', eyebrowText),
    domEl('h3', 'q-title', curQ.question || '')
  );

  const headerActions = domEl('div', 'q-header-actions');
  const minBtn = domEl('button', 'q-icon-btn q-min-btn');
  minBtn.type = 'button';
  minBtn.title = draft.minimized ? '展开问题卡片' : '收起问题卡片';
  minBtn.setAttribute('aria-label', minBtn.title);
  minBtn.append(icon(draft.minimized ? 'chevron-up-outline' : 'chevron-down-outline', { size: 15 }));
  minBtn.onclick = () => {
    draft.minimized = !draft.minimized;
    renderQuestionDock(true);
  };

  const closeBtn = domEl('button', 'q-icon-btn q-close-btn');
  closeBtn.type = 'button';
  closeBtn.title = '放弃整组问题';
  closeBtn.setAttribute('aria-label', closeBtn.title);
  closeBtn.disabled = draft.submitting;
  closeBtn.append(icon('close-outline', { size: 15 }));
  closeBtn.onclick = () => void submitQuestionAnswer(qPayload.key, 'cancel');

  headerActions.append(minBtn, closeBtn);
  header.append(heading, headerActions);
  card.append(header);

  if (!draft.minimized) {
    const body = domEl('div', 'q-body');
    const optionRows = [];
    const optionsWrap = domEl('div', 'q-options');

    curQ.options.forEach((opt, optIdx) => {
      const isSel = ans.selected.includes(opt.value);
      const row = domEl('div', 'q-option-row' + (isSel ? ' is-selected' : ''));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-option-btn';
      btn.disabled = draft.submitting;
      btn.setAttribute('aria-pressed', String(isSel));

      if (curQ.multiSelect) {
        const cb = domEl('span', 'q-checkbox' + (isSel ? ' is-checked' : ''));
        cb.append(icon('check-outline', { size: 11, weight: 'medium' }));
        btn.append(cb);
      } else {
        btn.append(domEl('span', 'q-number', String(optIdx + 1)));
      }

      const copy = domEl('div', 'q-option-copy');
      const line = domEl('div', 'q-option-line');
      line.append(domEl('span', 'q-option-label', opt.label || opt.value));
      if (opt.recommended) line.append(domEl('span', 'q-badge', '推荐'));
      copy.append(line);
      if (opt.description) copy.append(domEl('div', 'q-option-desc', opt.description));
      btn.append(copy);

      btn.onclick = () => {
        if (draft.submitting) return;
        if (curQ.multiSelect) {
          const pos = ans.selected.indexOf(opt.value);
          if (pos >= 0) ans.selected.splice(pos, 1);
          else ans.selected.push(opt.value);
        } else {
          ans.selected = [opt.value];
          ans.custom = '';
        }
        draft.feedback = '';
        renderQuestionDock(true);
      };

      row.append(btn);
      optionsWrap.append(row);
      optionRows.push({ row, btn });
    });

    if (curQ.allowOther) {
      const hasCustom = Boolean(ans.custom.trim());
      const customRow = domEl(
        'div',
        'q-custom-row' + (curQ.freeTextOnly ? ' is-block' : '') + (hasCustom ? ' is-active' : '')
      );
      let customCheck = null;
      if (!curQ.freeTextOnly) {
        if (curQ.multiSelect) {
          customCheck = domEl('span', 'q-checkbox' + (hasCustom ? ' is-checked' : ''));
          customCheck.append(icon('check-outline', { size: 11, weight: 'medium' }));
          customRow.append(customCheck);
        } else {
          customRow.append(domEl('span', 'q-number', String(curQ.options.length + 1)));
        }
      }

      const ta = document.createElement('textarea');
      ta.className = 'q-custom-input';
      ta.rows = curQ.freeTextOnly ? 2 : 1;
      ta.disabled = draft.submitting;
      ta.placeholder = curQ.freeTextOnly ? '输入你的回答…' : '其他（输入自定义回答）…';
      ta.value = ans.custom;

      const syncTaHeight = () => {
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
      };

      customRow.addEventListener('click', (e) => {
        if (e.target !== ta && !draft.submitting) ta.focus();
      });
      ta.oninput = () => {
        ans.custom = ta.value;
        draft.feedback = '';
        const fbEl = card.querySelector('.q-feedback');
        if (fbEl) fbEl.textContent = '';
        const activeTxt = Boolean(ta.value.trim());
        customRow.classList.toggle('is-active', activeTxt);
        if (customCheck) customCheck.classList.toggle('is-checked', activeTxt);
        if (!curQ.multiSelect && activeTxt && ans.selected.length) {
          ans.selected = [];
          for (const { row: rEl, btn: bEl } of optionRows) {
            rEl.classList.remove('is-selected');
            bEl.setAttribute('aria-pressed', 'false');
          }
        }
        syncTaHeight();
      };
      ta.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          if (idx < total - 1) {
            draft.index++;
            draft.feedback = '';
            renderQuestionDock(true);
          } else {
            void submitQuestionAnswer(qPayload.key, 'accept');
          }
        }
      };

      customRow.append(ta);
      if (curQ.freeTextOnly) {
        if (curQ.options.length) body.append(optionsWrap);
        body.append(customRow);
      } else {
        optionsWrap.append(customRow);
        body.append(optionsWrap);
      }
      requestAnimationFrame(syncTaHeight);
    } else if (curQ.options.length) {
      body.append(optionsWrap);
    }

    card.append(body);

    const footer = domEl('div', 'q-footer');
    if (total > 1) {
      const pager = domEl('div', 'q-pager');
      const prevBtn = domEl('button', 'q-icon-btn');
      prevBtn.type = 'button';
      prevBtn.title = '上一题';
      prevBtn.setAttribute('aria-label', '上一题');
      prevBtn.disabled = idx <= 0 || draft.submitting;
      prevBtn.append(icon('chevron-left-outline', { size: 14 }));
      prevBtn.onclick = () => {
        if (idx > 0) {
          draft.index--;
          draft.feedback = '';
          renderQuestionDock(true);
        }
      };

      const nextPageBtn = domEl('button', 'q-icon-btn');
      nextPageBtn.type = 'button';
      nextPageBtn.title = '下一题';
      nextPageBtn.setAttribute('aria-label', '下一题');
      nextPageBtn.disabled = idx >= total - 1 || draft.submitting;
      nextPageBtn.append(icon('chevron-right-outline', { size: 14 }));
      nextPageBtn.onclick = () => {
        if (idx < total - 1) {
          draft.index++;
          draft.feedback = '';
          renderQuestionDock(true);
        }
      };

      pager.append(prevBtn, domEl('span', 'q-progress', `${idx + 1} / ${total}`), nextPageBtn);
      footer.append(pager);
    }

    footer.append(domEl('span', 'q-feedback', draft.feedback || ''));

    const actions = domEl('div', 'q-footer-actions');
    if (idx < total - 1) {
      const skipBtn = domEl('button', 'pill-btn', '跳过');
      skipBtn.type = 'button';
      skipBtn.disabled = draft.submitting;
      skipBtn.onclick = () => {
        ans.selected = [];
        ans.custom = '';
        draft.index++;
        draft.feedback = '';
        renderQuestionDock(true);
      };

      const nextBtn = domEl('button', 'pill-btn is-primary', '下一题');
      nextBtn.type = 'button';
      nextBtn.disabled = draft.submitting;
      nextBtn.onclick = () => {
        draft.index++;
        draft.feedback = '';
        renderQuestionDock(true);
      };
      actions.append(skipBtn, nextBtn);
    } else {
      const cancelBtn = domEl('button', 'pill-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.disabled = draft.submitting;
      cancelBtn.onclick = () => void submitQuestionAnswer(qPayload.key, 'cancel');

      const submitBtn = domEl('button', 'pill-btn is-primary', draft.submitting ? '提交中…' : '提交回答');
      submitBtn.type = 'button';
      submitBtn.disabled = draft.submitting;
      submitBtn.onclick = () => void submitQuestionAnswer(qPayload.key, 'accept');
      actions.append(cancelBtn, submitBtn);
    }

    footer.append(actions);
    card.append(footer);
  }

  dock.append(card);
}

async function submitQuestionAnswer(qKey, action) {
  if (!chat) return;
  const job = jobs.get(chat.id);
  const qPayload = job?.question;
  if (!qPayload || qPayload.key !== qKey) return;
  const draft = getQuestionDraft(qPayload);
  if (draft.submitting) return;

  const answers = [];
  if (action === 'accept') {
    let anyAnswered = false;
    for (const q of qPayload.questions || []) {
      const ans = draft.answers.get(q.id) || { selected: [], custom: '' };
      const custom = String(ans.custom || '').trim();
      const selected = Array.isArray(ans.selected) ? [...ans.selected] : [];
      if (selected.length > 0 || custom.length > 0) anyAnswered = true;
      answers.push({ id: q.id, selected, custom });
    }
    if (!anyAnswered) {
      draft.feedback = '请至少选择一项或输入自定义回答，或点击取消';
      const fbEl = $('#question-dock')?.querySelector('.q-feedback');
      if (fbEl) fbEl.textContent = draft.feedback;
      return;
    }
  }

  draft.feedback = '';
  draft.submitting = true;
  renderQuestionDock(true);

  try {
    await api(chatPath('question'), { key: qKey, action, answers });
    if (job.question?.key === qKey) delete job.question;
    questionDrafts.delete(qKey);
    renderQuestionDock();
    renderSidebar();
    notifyHostStatus();
  } catch (err) {
    draft.submitting = false;
    showToast(err.message, 'error');
    renderQuestionDock(true);
  }
}

// --- Queue Dock (DSH QueueDock parity) ---
function clearQueueEditState() {
  editingQueueId = null;
  editingQueueDraft = null;
  editingQueueOriginalText = '';
}

function startQueueEdit(item) {
  if (!item?.id) return;
  editingQueueId = item.id;
  editingQueueOriginalText = item.text || '';
  editingQueueDraft = item.text || '';
  renderQueueDock(true);
}

function salvageInterruptedQueueEdit() {
  const draft = typeof editingQueueDraft === 'string' ? editingQueueDraft : '';
  const orig = typeof editingQueueOriginalText === 'string' ? editingQueueOriginalText : '';
  clearQueueEditState();
  if (!draft.trim() || draft.trim() === orig.trim()) return;
  const supplement = (orig && draft.startsWith(orig))
    ? draft.slice(orig.length).trim()
    : draft.trim();
  if (!supplement) return;
  const field = $('#input');
  if (field && !field.value.trim()) {
    setComposerText(supplement, { focus: false, scroll: true });
    if (chat) recordDraftText(chat.id, field.value);
    queueMicrotask(() => updateControls());
    showToast('原排队消息已自动发出，未保存的补充内容已保留到下方输入框', 'info');
  } else {
    showToast('原排队消息已自动发出，编辑模式已关闭', 'info');
  }
}

function buildQueueRenderSig(queue) {
  const itemsSig = queue.map((item) => {
    const attsSig = Array.isArray(item.attachmentsMeta)
      ? item.attachmentsMeta.map(a => `${a?.id || ''}:${a?.kind || ''}:${a?.name || ''}:${a?.dataUrl ? 1 : 0}`).join(',')
      : '';
    return `${item.id}\x1f${item.text || ''}\x1f${attsSig}`;
  }).join('\x1e');
  return [
    chat?.id || '',
    queueCollapsed ? 1 : 0,
    editingQueueId || '',
    queueBusyId || '',
    running ? 1 : 0,
    itemsSig
  ].join('\x1d');
}

async function updateQueueItem(itemId, payload) {
  if (!chat) return;
  queueBusyId = itemId;
  renderQueueDock();
  try {
    const res = await (await api(chatPath('queue'), { id: itemId, ...payload })).json();
    if (Array.isArray(res.queue)) chat.queue = res.queue;
    if (payload.action === 'edit') clearQueueEditState();
    if (res.steered) showToast('已插话发送给当前轮次');
    else if (res.started) showToast('已开始发送该排队消息');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    queueBusyId = null;
    renderQueueDock();
  }
}

function renderQueueDock(forceRebuild = false) {
  const dock = $('#queue-dock');
  if (!dock) return;
  const queue = Array.isArray(chat?.queue) ? chat.queue : [];
  if (!queue.length) {
    queueCollapsed = true;
    if (editingQueueId) salvageInterruptedQueueEdit();
    else clearQueueEditState();
    dock.hidden = true;
    delete dock.dataset.renderSig;
    dock.replaceChildren();
    return;
  }
  if (editingQueueId && !queue.some(item => item.id === editingQueueId)) {
    salvageInterruptedQueueEdit();
  }

  const renderSig = buildQueueRenderSig(queue);
  if (!forceRebuild && !dock.hidden && dock.dataset.renderSig === renderSig) {
    return;
  }

  let rebuildingSameEdit = false;
  let prevFocused = false;
  let prevSelStart = null;
  let prevSelEnd = null;
  if (editingQueueId) {
    const prevInp = Array.from(dock.querySelectorAll('.queue-row'))
      .find(r => r.dataset.queueId === editingQueueId)
      ?.querySelector('.queue-edit-input') || null;
    if (prevInp) {
      rebuildingSameEdit = true;
      editingQueueDraft = prevInp.value;
      prevFocused = document.activeElement === prevInp;
      prevSelStart = prevInp.selectionStart;
      prevSelEnd = prevInp.selectionEnd;
    }
  }

  dock.dataset.renderSig = renderSig;
  dock.hidden = false;
  dock.replaceChildren();

  const panel = document.createElement('div');
  panel.className = 'queue-panel';
  const rowCount = queue.length;
  const expanded = !queueCollapsed || editingQueueId !== null || queueBusyId !== null;
  const listVisible = rowCount === 1 || expanded;

  if (rowCount > 1) {
    const hdr = document.createElement('button');
    hdr.type = 'button';
    hdr.className = 'queue-header';
    hdr.setAttribute('aria-expanded', String(expanded));
    hdr.disabled = editingQueueId !== null || queueBusyId !== null;
    hdr.onclick = () => {
      queueCollapsed = !queueCollapsed;
      renderQueueDock();
    };
    const lead = domEl('span', 'queue-lead');
    lead.append(icon('queue-outline', { size: 14 }));
    const cnt = domEl('span', 'queue-count', `已排队 ${rowCount} 条消息`);
    const chev = domEl('span', 'queue-chev');
    chev.append(icon(expanded ? 'chevron-down-outline' : 'chevron-up-outline', { size: 14 }));
    hdr.append(lead, cnt, chev);
    panel.append(hdr);
  }

  let activeEditInput = null;
  let activeEditItemId = null;

  if (listVisible) {
    const ul = document.createElement('ul');
    ul.className = 'queue-list';
    for (const item of queue) {
      const li = document.createElement('li');
      li.className = 'queue-row';
      li.dataset.queueId = item.id;
      const isEditing = editingQueueId === item.id;
      const rowDisabled = queueBusyId !== null;

      if (rowCount === 1 && !isEditing) {
        const lead = domEl('span', 'queue-lead');
        lead.append(icon('queue-outline', { size: 14 }));
        li.append(lead);
      }

      if (!isEditing && Array.isArray(item.attachmentsMeta) && item.attachmentsMeta.length) {
        const atts = domEl('span', 'queue-attachments');
        for (const a of item.attachmentsMeta) {
          const imgSrc = a.kind === 'image' ? resolveAttachmentImageSrc(chat?.id, a) : '';
          if (imgSrc) {
            const img = document.createElement('img');
            img.className = 'queue-thumb';
            img.src = imgSrc;
            img.alt = a.name || '图片';
            img.dataset.imgName = a.name || '图片';
            img.dataset.imgFilename = a.name || '';
            if (a.id && chat?.id) img.dataset.downloadUrl = sentAttachmentUrl(chat.id, a.id, { download: true });
            img.draggable = false;
            img.onclick = (e) => {
              e.stopPropagation();
              openLightbox(imgSrc, a.name || '图片', {
                size: a.size || 0,
                filename: a.name || '',
                downloadUrl: a.id ? sentAttachmentUrl(chat?.id, a.id, { download: true }) : ''
              });
            };
            atts.append(img);
          } else {
            const chip = domEl('span', 'queue-file');
            chip.title = a.name || '文件';
            chip.append(icon('deliver-doc', { size: 13 }), domEl('span', 'queue-file-name', a.name || '文件'));
            atts.append(chip);
          }
        }
        li.append(atts);
      }

      if (isEditing) {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'queue-edit-input';
        inp.autocomplete = 'off';
        inp.value = editingQueueDraft !== null ? editingQueueDraft : (item.text || '');
        inp.disabled = rowDisabled;
        inp.oninput = () => {
          editingQueueDraft = inp.value;
        };
        const commitEdit = () => {
          const val = inp.value.trim();
          if (!val) { showToast('消息内容不能为空', 'error'); return; }
          if (val === (item.text || '').trim()) { clearQueueEditState(); renderQueueDock(true); return; }
          editingQueueDraft = inp.value;
          void updateQueueItem(item.id, { action: 'edit', text: val });
        };
        inp.onkeydown = (e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitEdit(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearQueueEditState(); renderQueueDock(true); }
        };
        li.append(inp);
        activeEditInput = inp;
        activeEditItemId = item.id;

        const acts = domEl('div', 'queue-actions');
        const saveBtn = domEl('button', 'queue-action-btn');
        saveBtn.type = 'button'; saveBtn.title = '保存修改'; saveBtn.setAttribute('aria-label', '保存修改'); saveBtn.disabled = rowDisabled;
        saveBtn.append(icon('check-outline', { size: 14 }));
        saveBtn.onclick = commitEdit;
        const cancelBtn = domEl('button', 'queue-action-btn');
        cancelBtn.type = 'button'; cancelBtn.title = '取消编辑'; cancelBtn.setAttribute('aria-label', '取消编辑'); cancelBtn.disabled = rowDisabled;
        cancelBtn.append(icon('close-outline', { size: 14 }));
        cancelBtn.onclick = () => { clearQueueEditState(); renderQueueDock(true); };
        acts.append(saveBtn, cancelBtn);
        li.append(acts);
      } else {
        const preview = domEl('span', 'queue-preview', (item.text || '').replace(/\s+/g, ' '));
        preview.title = item.text || '';
        li.append(preview);

        const acts = domEl('div', 'queue-actions');
        const editBtn = domEl('button', 'queue-action-btn');
        editBtn.type = 'button'; editBtn.title = '编辑'; editBtn.setAttribute('aria-label', '编辑');
        editBtn.disabled = rowDisabled;
        editBtn.append(icon('edit-outline', { size: 14 }));
        editBtn.onclick = () => startQueueEdit(item);

        const delBtn = domEl('button', 'queue-action-btn');
        delBtn.type = 'button'; delBtn.title = '删除'; delBtn.setAttribute('aria-label', '删除');
        delBtn.disabled = rowDisabled;
        delBtn.append(icon('trash-outline', { size: 14 }));
        delBtn.onclick = () => void updateQueueItem(item.id, { action: 'delete' });

        const steerBtn = domEl('button', 'queue-action-btn');
        steerBtn.type = 'button';
        steerBtn.title = running ? '插话发送' : '立即发送';
        steerBtn.setAttribute('aria-label', running ? '插话发送' : '立即发送');
        steerBtn.disabled = rowDisabled;
        steerBtn.append(icon('send-outline', { size: 14 }));
        steerBtn.onclick = () => void updateQueueItem(item.id, { action: 'steer' });

        acts.append(editBtn, delBtn, steerBtn);
        li.append(acts);
      }

      ul.append(li);
    }
    panel.append(ul);
  }

  dock.append(panel);

  if (activeEditInput && !activeEditInput.disabled) {
    if (rebuildingSameEdit) {
      if (prevFocused) {
        activeEditInput.focus();
        if (typeof prevSelStart === 'number' && typeof prevSelEnd === 'number') {
          const len = activeEditInput.value.length;
          activeEditInput.setSelectionRange(Math.min(prevSelStart, len), Math.min(prevSelEnd, len));
        }
      }
    } else {
      const targetInp = activeEditInput;
      const targetId = activeEditItemId;
      setTimeout(() => {
        if (!targetInp.isConnected || editingQueueId !== targetId || targetInp.disabled) return;
        targetInp.focus();
        targetInp.setSelectionRange(targetInp.value.length, targetInp.value.length);
      }, 20);
    }
  }
}

async function answerPermission(permKey, choice) {
  if (!chat) return;
  const job = jobs.get(chat.id);
  if (job) delete job.approval;
  renderApprovalDock();
  notifyHostStatus();
  try {
    await api(chatPath('permission'), { key: permKey, choice });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- Hero Quick Actions ---
function renderHeroQuickActions() {
  const wrap = $('#hero-quick-actions');
  wrap.replaceChildren();
  for (const item of HERO_QUICK_ITEMS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hero-quick-chip';
    btn.append(icon(item.ico, { size: 13 }), document.createTextNode(item.label));
    btn.onclick = () => {
      if (item.action === 'files') {
        rightbar.toggle(true);
        rightbar.setTab('files');
        return;
      }
      setComposerText(item.text, { focus: true, scroll: true });
      if (chat) recordDraftText(chat.id, $('#input').value);
      updateControls();
    };
    wrap.append(btn);
  }
}
renderHeroQuickActions();

// --- Tool & Reasoning Disclosures ---
function toolIconName(kind, title, name = '') {
  const n = String(name || '').toLowerCase();
  const k = String(kind || '').toLowerCase();
  const t = String(title || '').toLowerCase();
  if (n === 'swarm' || n === 'post_message' || n === 'read_board' || n === 'swarm_wait' || t.includes('swarm')) {
    return 'agent-preset-outline';
  }
  if (k.includes('read') || t.includes('read')) return 'deliver-doc';
  if (k.includes('edit') || k.includes('write') || t.includes('edit') || t.includes('write')) return 'edit-outline';
  if (k.includes('search') || k.includes('grep') || t.includes('search') || t.includes('find')) return 'search-outline';
  if (k.includes('execute') || k.includes('bash') || k.includes('shell') || t.includes('run')) return 'code-outline';
  if (k.includes('fetch') || k.includes('web') || t.includes('web') || t.includes('browser')) return 'globe-outline';
  return 'inspect-outline';
}

function summarizeToolInput(block) {
  if (block.inputSummary) return block.inputSummary;
  if (block.locations?.length) {
    return block.locations.map(l => l.path + (l.line ? ':' + l.line : '')).join(', ');
  }
  const raw = block.rawInput;
  if (!raw) return '';
  if (typeof raw === 'string') return raw.slice(0, 120);
  if (typeof raw === 'object') {
    for (const k of ['command', 'CommandLine', 'path', 'file_path', 'target_file', 'TargetFile', 'query', 'url', 'pattern']) {
      if (typeof raw[k] === 'string') return raw[k].slice(0, 140);
    }
    try { return JSON.stringify(raw).slice(0, 140); } catch {}
  }
  return '';
}

function createDisclosureElement(discKey, { kind, title, summary, ico, statusState, isRunning, renderBody }) {
  const row = document.createElement('div');
  const isDetailed = prefs.transcriptView === 'detailed';
  const open = expandedDisclosures.has(discKey) || (isDetailed && !expandedDisclosures.has('closed:' + discKey));
  row.className = 'disc-row' + (open ? ' is-open' : '') + (isRunning ? ' is-running' : '');
  row.dataset.discKey = discKey;

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'disc-header';
  head.setAttribute('aria-expanded', String(open));

  const lead = document.createElement('span');
  lead.className = 'disc-leading';
  lead.append(
    icon(ico, { size: 14, className: 'disc-icon' }),
    icon('chevron-right-outline', { size: 12, className: 'disc-chev' })
  );

  const titleEl = document.createElement('span');
  titleEl.className = 'disc-title';
  titleEl.textContent = title;

  const sep = document.createElement('span');
  sep.className = 'disc-sep';
  sep.hidden = !summary;

  const sumEl = document.createElement('span');
  sumEl.className = 'disc-summary';
  sumEl.textContent = summary || '';

  head.append(lead, titleEl, sep, sumEl);

  if (statusState) {
    const dot = document.createElement('span');
    dot.className = 'disc-state-dot is-' + statusState;
    head.append(dot);
  }

  const body = document.createElement('div');
  body.className = 'disc-body';
  body.hidden = !open;
  if (open) renderBody(body);

  head.onclick = () => {
    const nextOpen = !row.classList.contains('is-open');
    if (nextOpen) {
      expandedDisclosures.add(discKey);
      expandedDisclosures.delete('closed:' + discKey);
    } else {
      expandedDisclosures.delete(discKey);
      if (isDetailed) expandedDisclosures.add('closed:' + discKey);
    }
    row.classList.toggle('is-open', nextOpen);
    head.setAttribute('aria-expanded', String(nextOpen));
    body.hidden = !nextOpen;
    if (nextOpen && !body.hasChildNodes()) renderBody(body);
  };

  row.append(head, body);
  return row;
}

function formatBlockContent(content) {
  if (!Array.isArray(content)) return '';
  const out = [];
  for (const item of content) {
    if (!item) continue;
    if (typeof item === 'string') out.push(item);
    else if (item.type === 'patch' && item.patch) out.push(item.patch);
    else if (item.type === 'patch_ref') out.push(`[文件变更] ${item.path || 'file'} (+${item.added || 0} / -${item.removed || 0} 行)`);
    else if (item.type === 'content' && item.content?.text) out.push(item.content.text);
    else if (item.type === 'diff') out.push(`--- ${item.path || ''}\n${item.oldText || ''}\n+++ ${item.path || ''}\n${item.newText || ''}`);
    else if (item.text) out.push(item.text);
  }
  return out.join('\n').trim();
}

function isAskQuestionBlock(b) {
  return b?.type === 'tool' && Boolean(b.askQuestion || b.name === 'ask_question' || b.title === 'Run ask_question');
}

function normalizeTranscriptQuestionData(block) {
  if (block.askQuestion && Array.isArray(block.askQuestion.questions)) {
    return block.askQuestion;
  }
  const rawQs = Array.isArray(block.rawInput?.questions) ? block.rawInput.questions : [];
  const st = block.status === 'cancelled' || block.status === 'failed' ? 'cancelled' : 'pending';
  return {
    status: st,
    key: '',
    questions: rawQs.map((q, i) => ({
      id: 'q' + (i + 1),
      question: String(q?.question || ''),
      multiSelect: Boolean(q?.is_multi_select ?? q?.multiSelect),
      answers: [],
      skipped: false
    }))
  };
}

function renderQuestionTranscriptBlock(block, chatObj, msgIdx, bIdx) {
  const data = normalizeTranscriptQuestionData(block);
  const qList = data.questions || [];
  const qKey = `${chatObj.id}:${msgIdx}:${bIdx}`;
  const isOpen = !collapsedQuestionBlocks.has(qKey);

  const wrap = domEl('div', 'q-transcript' + (isOpen ? ' is-open' : ''));
  const top = domEl('div', 'q-row-top');
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'q-row-head';
  head.setAttribute('aria-expanded', String(isOpen));

  const lead = domEl('span', 'q-row-lead');
  lead.append(icon('question-outline', { size: 15 }));

  const count = qList.length;
  const titleText = data.status === 'pending'
    ? `正在询问 ${count} 个问题`
    : data.status === 'cancelled'
      ? `已取消提问（${count} 个问题）`
      : `已询问 ${count} 个问题`;
  const title = domEl('span', 'q-row-title', titleText);
  const chev = domEl('span', 'q-row-chev');
  chev.append(icon('chevron-down-outline', { size: 13 }));
  head.append(lead, title, chev);
  top.append(head);

  const activeQ = jobs.get(chatObj.id)?.question;
  if (data.status === 'pending' && activeQ && (!data.key || activeQ.key === data.key)) {
    const openBtn = domEl('button', 'q-row-action', '去回答');
    openBtn.type = 'button';
    openBtn.onclick = () => {
      const draft = getQuestionDraft(activeQ);
      draft.minimized = false;
      renderQuestionDock(true);
      $('#question-dock')?.querySelector('.q-custom-input')?.focus();
    };
    top.append(openBtn);
  }

  const list = domEl('dl', 'q-transcript-list');
  list.hidden = !isOpen;
  for (const q of qList) {
    const item = domEl('div', 'q-transcript-item');
    const dt = domEl('dt', 'q-transcript-q');
    const qText = q.question || '';
    const hasMultiHint = /多选/.test(qText);
    dt.textContent = qText + (q.multiSelect && !hasMultiHint ? '  （可多选）' : '');

    const dd = domEl('dd', 'q-transcript-a');
    if (data.status === 'pending') {
      dd.append(domEl('span', 'q-transcript-skipped', '等待回答…'));
    } else if (data.status === 'cancelled') {
      dd.append(domEl('span', 'q-transcript-skipped', '已取消'));
    } else if (Array.isArray(q.answers) && q.answers.length) {
      dd.append(domEl('span', 'q-transcript-a-line', q.answers.join('、')));
    } else {
      dd.append(domEl('span', 'q-transcript-skipped', '已跳过'));
    }
    item.append(dt, dd);
    list.append(item);
  }

  head.onclick = () => {
    const nextOpen = collapsedQuestionBlocks.has(qKey);
    if (nextOpen) collapsedQuestionBlocks.delete(qKey);
    else collapsedQuestionBlocks.add(qKey);
    wrap.classList.toggle('is-open', nextOpen);
    head.setAttribute('aria-expanded', String(nextOpen));
    list.hidden = !nextOpen;
  };

  wrap.append(top, list);
  return wrap;
}

function groupMessageBlocks(blocks) {
  const segments = [];
  let curProcess = null;
  blocks.forEach((block, bIdx) => {
    if (isAskQuestionBlock(block)) {
      curProcess = null;
      segments.push({ kind: 'question', block, bIdx });
    } else if (block && (block.type === 'thinking' || block.type === 'tool')) {
      if (!curProcess) {
        curProcess = { kind: 'process', startIdx: bIdx, items: [] };
        segments.push(curProcess);
      }
      curProcess.items.push({ block, bIdx });
    } else {
      curProcess = null;
      segments.push({ kind: 'text', block, bIdx });
    }
  });
  return segments;
}

function formatProcessDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 60000) return Math.max(0.1, ms / 1000).toFixed(1) + 's';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}分${secs}秒`;
}

function buildProcessHeaderContent(leadEl, labelEl, currentEl, items, msg, isLiveGroup, totalProcessGroups) {
  let thinkCount = 0;
  let toolCount = 0;
  let errCount = 0;
  let minStart = Infinity;
  let maxEnd = 0;

  for (const { block } of items) {
    if (block.type === 'thinking') thinkCount++;
    else if (block.type === 'tool') {
      toolCount++;
      if (block.status === 'failed' || block.status === 'error') errCount++;
    }
    if (Number.isFinite(block.startedAt) && block.startedAt < minStart) minStart = block.startedAt;
    if (Number.isFinite(block.endedAt) && block.endedAt > maxEnd) maxEnd = block.endedAt;
  }

  let durMs = 0;
  if (!isLiveGroup) {
    if (totalProcessGroups === 1 && Number.isFinite(msg.meta?.durationMs) && msg.meta.durationMs > 0) {
      durMs = msg.meta.durationMs;
    } else if (minStart < Infinity && maxEnd > minStart) {
      durMs = maxEnd - minStart;
    }
  }

  labelEl.replaceChildren();
  currentEl.textContent = '';

  if (isLiveGroup) {
    const dot = domEl('span', 'disc-state-dot is-running');
    dot.style.marginLeft = '0';
    leadEl.replaceChildren(dot);

    labelEl.append(document.createTextNode('正在思考与执行'));
    labelEl.append(domEl('span', '', ` · 已进行 ${items.length} 步`));

    const latest = items.at(-1)?.block;
    if (latest?.type === 'thinking') {
      const firstLine = (latest.text || '').split('\n').find(l => l.trim())?.replaceAll('**', '') || '深度思考中…';
      currentEl.textContent = '· 思考过程：' + firstLine;
    } else if (latest?.type === 'tool') {
      currentEl.textContent = '· ' + (latest.title || '工具调用');
    }
    return;
  }

  leadEl.replaceChildren(icon(errCount > 0 ? 'warning-outline' : 'think-outline', { size: 14 }));

  const stopped = msg.meta?.stopReason === 'cancelled';
  const prefix = stopped
    ? '已停止'
    : (toolCount === 0 ? '思考完成' : '思考与执行过程');
  labelEl.append(document.createTextNode(prefix));

  const durText = formatProcessDuration(durMs);
  if (durText) {
    labelEl.append(document.createTextNode(' · 用时 '));
    labelEl.append(domEl('span', 'turn-process-num', durText));
  }

  const parts = [];
  if (thinkCount > 0) parts.push(`${thinkCount} 次思考`);
  if (toolCount > 0) parts.push(`${toolCount} 次工具调用`);
  if (errCount > 0) parts.push(`${errCount} 个异常`);
  if (parts.length) {
    labelEl.append(document.createTextNode(' · ' + parts.join(' · ')));
  }
}

function renderProcessBlockItem(b, chatObj, msgIdx, bIdx, isLive, isLastBlock) {
  const discKey = `${chatObj.id}:${msgIdx}:${bIdx}`;
  if (b.type === 'thinking') {
    const firstLine = (b.text || '').split('\n').find(l => l.trim())?.replaceAll('**', '') || '';
    const isStreamThink = isLive && isLastBlock;
    return createDisclosureElement(discKey, {
      kind: 'thinking',
      title: '思考过程',
      summary: firstLine,
      ico: 'think-outline',
      statusState: isStreamThink ? 'running' : null,
      isRunning: isStreamThink,
      renderBody: (body) => {
        renderMarkdown(body, b.text || '', {
          compact: true,
          chats,
          chatId: chatObj?.id || chat?.id || '',
          authKey: mediaKey,
          onOpenChat: id => void openLinkedChat(id),
          onOpenFile: (p, l) => void openFileFromChat(p, l),
          onPreviewImage: (src, name, meta) => openLightbox(src, name, meta || {}),
          onCopyImage: info => copyImageToClipboard(info),
          onDownloadImage: info => downloadImage(info),
          onFileContextMenu: (e, p, l) => showFileMenu(e, p, l)
        });
      }
    });
  }

  const st = b.status === 'failed' || b.status === 'error'
    ? 'error'
    : (b.status === 'in_progress' || b.status === 'pending') && isLive
      ? 'running'
      : 'ok';
  return createDisclosureElement(discKey, {
    kind: 'tool',
    title: b.title || '工具调用',
    summary: summarizeToolInput(b),
    ico: toolIconName(b.kind, b.title, b.name),
    statusState: st,
    isRunning: st === 'running',
    renderBody: (body) => {
      const renderSectionContents = (sec, { rawInput, rawOutput, content, loading, missing }) => {
        sec.replaceChildren();
        if (b.locations?.length) {
          const locs = document.createElement('div');
          locs.className = 'tool-locs';
          for (const loc of b.locations) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'tool-loc-chip';
            const chipLabel = loc.path + (loc.line ? ':' + loc.line : '');
            btn.textContent = chipLabel;
            btn.title = chipLabel + '（点击预览 · 右键复制文件或地址）';
            btn.onclick = () => void openFileFromChat(loc.path, loc.line);
            btn.oncontextmenu = (e) => {
              e.preventDefault();
              e.stopPropagation();
              showFileMenu(e, loc.path, loc.line);
            };
            locs.append(btn);
          }
          sec.append(locs);
        }
        if (rawInput) {
          const lbl = document.createElement('div');
          lbl.className = 'tool-detail-label';
          lbl.textContent = '参数';
          const pre = document.createElement('pre');
          pre.className = 'tool-detail-pre';
          pre.textContent = typeof rawInput === 'string' ? rawInput : JSON.stringify(rawInput, null, 2);
          sec.append(lbl, pre);
        } else if (missing && b.inputSummary) {
          const lbl = document.createElement('div');
          lbl.className = 'tool-detail-label';
          lbl.textContent = '参数摘要';
          const pre = document.createElement('pre');
          pre.className = 'tool-detail-pre';
          pre.textContent = b.inputSummary;
          sec.append(lbl, pre);
        }
        const outTxt = rawOutput
          ? (typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput, null, 2))
          : (formatBlockContent(content) || (b.outputPreview || ''));
        if (outTxt) {
          const lbl = document.createElement('div');
          lbl.className = 'tool-detail-label';
          lbl.textContent = '输出 / 变更补丁';
          const pre = document.createElement('pre');
          pre.className = 'tool-detail-pre';
          pre.textContent = outTxt.slice(0, 12000);
          sec.append(lbl, pre);
        }
        if (loading) {
          const note = domEl('div', 'tool-detail-label', '正在按需加载完整工具详情…');
          sec.append(note);
        } else if (missing) {
          const note = domEl('div', 'tool-detail-label', '原始长输出已归档清理（上方可点击文件标签查看会话保存的最终定稿）');
          sec.append(note);
        } else if (!sec.hasChildNodes()) {
          const empty = document.createElement('span');
          empty.textContent = st === 'running' ? '正在执行…' : '无额外输出参数';
          sec.append(empty);
        }
      };

      const sec = document.createElement('div');
      sec.className = 'tool-detail-section';
      body.append(sec);

      if (b.payloadRef && !b._payloadHydrated && chatObj?.id) {
        renderSectionContents(sec, {
          rawInput: b.rawInput,
          rawOutput: b.rawOutput,
          content: b.content,
          loading: true,
          missing: false
        });
        void api(`chats/${encodeURIComponent(chatObj.id)}/tool-payload?toolId=${encodeURIComponent(b.payloadRef)}`)
          .then(r => r.json())
          .then((det) => {
            b._payloadHydrated = true;
            if (det && !det.missing) {
              b._hydratedInput = det.rawInput ?? b.rawInput;
              b._hydratedOutput = det.rawOutput ?? b.rawOutput;
              b._hydratedContent = det.content ?? b.content;
              b._payloadMissing = false;
            } else {
              b._payloadMissing = true;
            }
            if (sec.isConnected) {
              renderSectionContents(sec, {
                rawInput: b._hydratedInput ?? b.rawInput,
                rawOutput: b._hydratedOutput ?? b.rawOutput,
                content: b._hydratedContent ?? b.content,
                loading: false,
                missing: Boolean(b._payloadMissing)
              });
            }
          })
          .catch(() => {
            b._payloadHydrated = true;
            b._payloadMissing = true;
            if (sec.isConnected) {
              renderSectionContents(sec, {
                rawInput: b.rawInput,
                rawOutput: b.rawOutput,
                content: b.content,
                loading: false,
                missing: true
              });
            }
          });
      } else {
        renderSectionContents(sec, {
          rawInput: b._hydratedInput ?? b.rawInput,
          rawOutput: b._hydratedOutput ?? b.rawOutput,
          content: b._hydratedContent ?? b.content,
          loading: false,
          missing: Boolean(b._payloadMissing)
        });
      }
    }
  });
}

function fastBlockSig(b) {
  if (!b) return 'null';
  if (b.type === 'text' || b.type === 'thinking') {
    const t = b.text || '';
    const len = t.length;
    return `${b.type}:${b._rev || 0}:${len}:${len ? t.charCodeAt(0) : 0}:${len ? t.charCodeAt(len - 1) : 0}`;
  }
  const qPart = b.askQuestion
    ? `${b.askQuestion.status || ''}:${(b.askQuestion.questions || []).map(q => `${q.skipped ? 1 : 0}:${(q.answers || []).join(',')}`).join(';')}`
    : '';
  return `tool:${b.id || ''}:${b._rev || 0}:${b.status || ''}:${b.title || ''}:${b.endedAt || 0}:${b.payloadRef || ''}:${qPart}`;
}

function syncProcessBody(bodyEl, tpEl, items, msg, chatObj, msgIdx, isLive, totalBlocks, onCollapse) {
  const existingFoot = bodyEl.querySelector(':scope > .turn-process-collapse-foot');
  if (existingFoot) existingFoot.remove();

  while (bodyEl.children.length > items.length) {
    bodyEl.lastElementChild.remove();
  }

  items.forEach(({ block, bIdx }, idx) => {
    const isLastBlock = bIdx === totalBlocks - 1;
    const itemSig = fastBlockSig(block);
    const itemLive = isLive && isLastBlock;
    let itemSlot = bodyEl.children[idx];
    if (itemSlot && itemSlot.dataset.sig === itemSig && (!itemLive || itemSlot.dataset.live === 'true')) {
      return;
    }
    if (!itemSlot) {
      itemSlot = domEl('div', 'block-slot');
      bodyEl.append(itemSlot);
    }
    itemSlot.dataset.sig = itemSig;
    itemSlot.dataset.live = String(itemLive);
    itemSlot.replaceChildren(renderProcessBlockItem(block, chatObj, msgIdx, bIdx, isLive, isLastBlock));
  });

  if (items.length >= 5) {
    const collapseBtn = domEl('button', 'turn-process-collapse-foot', '收起过程');
    collapseBtn.type = 'button';
    collapseBtn.onclick = onCollapse;
    bodyEl.append(collapseBtn);
  }
}

function createOrUpdateTurnProcess(existingEl, groupKey, items, msg, chatObj, msgIdx, isLiveGroup, isLiveMsg, totalBlocks, totalProcessGroups) {
  const isDetailed = prefs.transcriptView === 'detailed';
  const isOpen = expandedProcessGroups.has(groupKey) || (isDetailed && !expandedProcessGroups.has('closed:' + groupKey));

  let tp = existingEl?.classList?.contains('turn-process') ? existingEl : null;
  if (!tp) {
    tp = domEl('div', 'turn-process');
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'turn-process-head';

    const lead = domEl('span', 'turn-process-lead');
    const label = domEl('span', 'turn-process-label');
    const current = domEl('span', 'turn-process-current');
    const chev = domEl('span', 'turn-process-chev');
    chev.append(icon('chevron-down-outline', { size: 14 }));

    head.append(lead, label, current, chev);
    const body = domEl('div', 'turn-process-body');
    tp.append(head, body);

    const toggleOpen = (force) => {
      const curState = tp._state;
      if (!curState) return;
      const curOpen = tp.classList.contains('is-open');
      const nextOpen = force === undefined ? !curOpen : !!force;
      const detailed = prefs.transcriptView === 'detailed';
      if (nextOpen) {
        expandedProcessGroups.add(curState.groupKey);
        expandedProcessGroups.delete('closed:' + curState.groupKey);
      } else {
        expandedProcessGroups.delete(curState.groupKey);
        if (detailed) expandedProcessGroups.add('closed:' + curState.groupKey);
      }
      tp.classList.toggle('is-open', nextOpen);
      head.setAttribute('aria-expanded', String(nextOpen));
      body.hidden = !nextOpen;
      if (nextOpen) {
        syncProcessBody(body, tp, curState.items, curState.msg, curState.chatObj, curState.msgIdx, curState.isLiveMsg, curState.totalBlocks, () => toggleOpen(false));
      }
    };

    head.onclick = () => toggleOpen();
    tp._head = head;
    tp._lead = lead;
    tp._label = label;
    tp._current = current;
    tp._body = body;
    tp._toggleOpen = toggleOpen;
  }

  tp._state = { groupKey, items, msg, chatObj, msgIdx, isLiveMsg, totalBlocks };
  tp.dataset.groupKey = groupKey;
  tp.classList.toggle('is-open', isOpen);
  tp.classList.toggle('is-running', isLiveGroup);
  tp._head.setAttribute('aria-expanded', String(isOpen));
  tp._body.hidden = !isOpen;

  buildProcessHeaderContent(tp._lead, tp._label, tp._current, items, msg, isLiveGroup, totalProcessGroups);
  if (isOpen) {
    syncProcessBody(tp._body, tp, items, msg, chatObj, msgIdx, isLiveMsg, totalBlocks, () => tp._toggleOpen(false));
  }
  return tp;
}

function renderBlocksInto(container, msg, chatObj, msgIdx, isLive) {
  const blocks = Array.isArray(msg.blocks) && msg.blocks.length
    ? msg.blocks
    : (msg.text ? [{ type: 'text', text: msg.text }] : []);

  const segments = groupMessageBlocks(blocks);
  const totalProcessGroups = segments.filter(s => s.kind === 'process').length;

  // Ensure exact number of slot wrappers matching segment index
  while (container.children.length > segments.length) {
    container.lastElementChild.remove();
  }

  segments.forEach((seg, segIdx) => {
    let slot = container.children[segIdx];
    if (!slot) {
      slot = document.createElement('div');
      slot.className = 'block-slot';
      container.append(slot);
    }

    if (seg.kind === 'process') {
      const groupKey = `${chatObj.id}:${msgIdx}:g${segIdx}`;
      const isLiveGroup = isLive && segIdx === segments.length - 1;
      const sig = seg.items.map(x => fastBlockSig(x.block)).join('^') + '|view:' + (prefs.transcriptView || 'standard') +
        '|live:' + isLiveGroup + '|pg:' + totalProcessGroups + '|stop:' + (msg.meta?.stopReason || '');
      const existingTp = slot.firstElementChild?.classList?.contains('turn-process') ? slot.firstElementChild : null;

      if (existingTp && slot.dataset.sig === sig && slot.dataset.live === String(isLiveGroup)) {
        // Still sync open state in case transcriptView didn't change dataset.sig
        return;
      }
      slot.dataset.sig = sig;
      slot.dataset.live = String(isLiveGroup);
      const tp = createOrUpdateTurnProcess(
        existingTp,
        groupKey,
        seg.items,
        msg,
        chatObj,
        msgIdx,
        isLiveGroup,
        isLive,
        blocks.length,
        totalProcessGroups
      );
      if (existingTp !== tp) slot.replaceChildren(tp);
      return;
    }

    if (seg.kind === 'question') {
      const qKey = `${chatObj.id}:${msgIdx}:${seg.bIdx}`;
      const hasActiveQ = Boolean(jobs.get(chatObj.id)?.question);
      const sig = fastBlockSig(seg.block) + '|qopen:' + String(!collapsedQuestionBlocks.has(qKey)) + '|active:' + String(hasActiveQ);
      if (slot.firstElementChild?.classList?.contains('q-transcript') && slot.dataset.sig === sig) {
        return;
      }
      slot.dataset.sig = sig;
      slot.dataset.live = String(isLive);
      slot.replaceChildren(renderQuestionTranscriptBlock(seg.block, chatObj, msgIdx, seg.bIdx));
      return;
    }

    const b = seg.block;
    const rawText = String(b.text || '');
    const cleanedText = rawText
      .replace(/^\s*(?:\/swarm\s+board|sidecar:\/\/[^\s]+)\s*$/gim, '')
      .trimEnd();
    const hasBoardMarker = /(?:^|\n)\s*(?:\/swarm\s+board|sidecar:\/\/[^\s]+)\s*(?:\n|$)/i.test(rawText) ||
      (Array.isArray(msg.blocks) && msg.blocks.some(tb => tb?.type === 'tool' && tb.name === 'swarm' && segIdx === segments.length - 1));
    const sig = fastBlockSig(b) + '|sw:' + String(hasBoardMarker);
    if (slot.firstElementChild && !slot.firstElementChild.classList.contains('turn-process')) {
      if (slot.dataset.sig === sig && (!isLive || slot.dataset.live === 'true')) return;
    }
    slot.dataset.sig = sig;
    slot.dataset.live = String(isLive);

    const mdBox = document.createElement('div');
    const resolvedTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    renderMarkdown(mdBox, cleanedText || rawText, {
      streaming: isLive && segIdx === segments.length - 1,
      chats,
      chatId: chatObj?.id || chat?.id || '',
      authKey: mediaKey,
      theme: resolvedTheme,
      onOpenChat: id => void openLinkedChat(id),
      onOpenFile: (p, l) => void openFileFromChat(p, l),
      onOpenArtifact: p => void rightbar.openArtifact(p),
      onPreviewImage: (src, name, meta) => openLightbox(src, name, meta || {}),
      onCopyImage: info => copyImageToClipboard(info),
      onDownloadImage: info => downloadImage(info),
      onFileContextMenu: (e, p, l) => showFileMenu(e, p, l),
      onCopy: txt => copyText(txt, '已复制代码')
    });
    if (hasBoardMarker) {
      const cardBtn = document.createElement('button');
      cardBtn.type = 'button';
      cardBtn.className = 'msg-swarm-board-cta';
      cardBtn.append(
        createBeeSprite('coordinator', 'working', { size: 'xs' }),
        domEl('span', 'msg-swarm-cta-title', '打开蜂群实时看板'),
        domEl('span', 'msg-swarm-cta-sub', '查看成员状态、共享消息流与协作拓扑 →')
      );
      cardBtn.onclick = () => rightbar.openSwarm();
      mdBox.append(cardBtn);
    }
    slot.replaceChildren(mdBox);
  });
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 1000) return ms + 'ms';
  return (ms / 1000).toFixed(1) + 's';
}

let editingMessageKey = null; // `${chatId}:${msgIdx}`
let editingBubbleWidth = 0;
let turnNavHoverIdx = -1;
let turnNavCandidateIdx = -1;
let turnNavRailEngaged = false;
let turnNavPreviewOpened = false;
let turnNavRailDelayTimer = null;
let turnNavCardDelayTimer = null;
let turnNavHideTimer = null;
let turnNavEdgeScrollRaf = 0;
let turnNavEdgeVelocity = 0;
let turnNavLastPointer = null;
let turnNavTurns = [];
let activeTurnMsgIdx = -1;

function createBookmarkSvg(filled = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4 2.5h8a1 1 0 0 1 1 1v10l-5-3-5 3v-10a1 1 0 0 1 1-1z');
  svg.append(path);
  return svg;
}

function getChatTurnBookmarks(chatId) {
  const map = prefs.turnBookmarks && typeof prefs.turnBookmarks === 'object' ? prefs.turnBookmarks : {};
  const arr = Array.isArray(map[chatId]) ? map[chatId] : [];
  return new Set(arr.filter(n => Number.isInteger(n)));
}

function toggleChatTurnBookmark(chatId, msgIdx) {
  if (!chatId || !Number.isInteger(msgIdx)) return false;
  const map = prefs.turnBookmarks && typeof prefs.turnBookmarks === 'object' ? { ...prefs.turnBookmarks } : {};
  const set = new Set(Array.isArray(map[chatId]) ? map[chatId].filter(n => Number.isInteger(n)) : []);
  let added = false;
  if (set.has(msgIdx)) {
    set.delete(msgIdx);
  } else {
    set.add(msgIdx);
    added = true;
  }
  if (set.size) map[chatId] = [...set].sort((a, b) => a - b);
  else delete map[chatId];
  void savePreferences({ turnBookmarks: map });
  return added;
}

function stripMarkdownPreview(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+>]\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAssistantReplyPreview(msgs, userIdx) {
  const parts = [];
  for (let i = userIdx + 1; i < msgs.length; i++) {
    const m = msgs[i];
    if (!m) continue;
    if (m.role === 'user') break;
    if (m.role === 'assistant') {
      if (m.text) {
        parts.push(m.text);
      } else if (Array.isArray(m.blocks)) {
        for (const b of m.blocks) {
          if (b && b.type === 'text' && b.text) parts.push(b.text);
        }
      }
    }
  }
  const clean = stripMarkdownPreview(parts.join(' '));
  return clean.slice(0, 180);
}

async function jumpToTurnMessage(msgIdx) {
  if (chat && msgIdx < (chat.messagesStart || 0)) {
    await loadOlderMessagesPage(chat, { fromIdx: Math.max(0, msgIdx - 4) });
  }
  activeTurnMsgIdx = msgIdx;
  const targetEl = $('#messages')?.querySelector(`article[data-idx="${msgIdx}"]`);
  if (targetEl) {
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    targetEl.classList.remove('is-jump-flash');
    void targetEl.offsetWidth;
    targetEl.classList.add('is-jump-flash');
  }
  applyTurnTickStyles();
}

function applyTurnTickStyles() {
  const host = $('#turn-nav');
  if (!host || host.hidden) return;
  const ticks = host.querySelectorAll('.turn-tick');
  if (!ticks.length) return;
  const bookmarks = chat ? getChatTurnBookmarks(chat.id) : new Set();
  const activePos = turnNavTurns.findIndex(t => t.idx === activeTurnMsgIdx);
  const effectiveHoverIdx = turnNavRailEngaged ? turnNavHoverIdx : -1;
  const focusPos = effectiveHoverIdx >= 0 ? effectiveHoverIdx : activePos;

  ticks.forEach((btn, i) => {
    const t = turnNavTurns[i];
    const isActive = t && t.idx === activeTurnMsgIdx;
    const isHover = i === effectiveHoverIdx;
    const isBookmarked = t && bookmarks.has(t.idx);
    btn.classList.toggle('is-active', Boolean(isActive));
    btn.classList.toggle('is-hover', isHover);
    btn.classList.toggle('is-bookmarked', Boolean(isBookmarked));

    const dist = focusPos >= 0 ? Math.abs(i - focusPos) : 99;
    let w = 8;
    let op = 0.24;
    if (effectiveHoverIdx >= 0) {
      if (dist === 0) { w = 24; op = 0.96; }
      else if (dist === 1) { w = 17; op = 0.58; }
      else if (dist === 2) { w = 12; op = 0.40; }
      else if (dist === 3) { w = 9.5; op = 0.30; }
      else { w = isBookmarked ? 12 : 8; op = isBookmarked ? 0.62 : 0.22; }
    } else {
      if (isActive) { w = 18; op = 0.72; }
      else if (dist === 1) { w = 11; op = 0.36; }
      else if (isBookmarked) { w = 13; op = 0.62; }
      else { w = 8; op = 0.22; }
    }
    btn.style.setProperty('--tick-w', `${w}px`);
    btn.style.setProperty('--tick-op', String(op));
  });
}

function clearTurnNavPendingTimers() {
  if (turnNavRailDelayTimer) {
    clearTimeout(turnNavRailDelayTimer);
    turnNavRailDelayTimer = null;
  }
  if (turnNavCardDelayTimer) {
    clearTimeout(turnNavCardDelayTimer);
    turnNavCardDelayTimer = null;
  }
}

function stopTurnNavEdgeScroll() {
  if (turnNavEdgeScrollRaf) {
    cancelAnimationFrame(turnNavEdgeScrollRaf);
    turnNavEdgeScrollRaf = 0;
  }
  turnNavEdgeVelocity = 0;
  turnNavLastPointer = null;
}

function hideTurnPreviewCard() {
  clearTurnNavPendingTimers();
  stopTurnNavEdgeScroll();
  turnNavHoverIdx = -1;
  turnNavCandidateIdx = -1;
  turnNavRailEngaged = false;
  turnNavPreviewOpened = false;
  const host = $('#turn-nav');
  const rail = host?.querySelector('.turn-rail');
  if (rail) rail.classList.remove('is-engaged');
  const card = host?.querySelector('.turn-preview-card');
  if (card) {
    card.classList.remove('is-visible');
    card.hidden = true;
  }
  applyTurnTickStyles();
}

function scheduleHideTurnPreview() {
  clearTurnNavPendingTimers();
  if (turnNavHideTimer) clearTimeout(turnNavHideTimer);
  turnNavHideTimer = setTimeout(() => {
    turnNavHideTimer = null;
    hideTurnPreviewCard();
  }, 140);
}

function cancelHideTurnPreview() {
  if (turnNavHideTimer) {
    clearTimeout(turnNavHideTimer);
    turnNavHideTimer = null;
  }
}

function handleTurnTickEnter(posIdx, { immediate = false } = {}) {
  cancelHideTurnPreview();
  turnNavCandidateIdx = posIdx;

  const host = $('#turn-nav');
  if (!host || host.hidden) return;
  const rail = host.querySelector('.turn-rail');

  if (immediate) {
    clearTurnNavPendingTimers();
    turnNavRailEngaged = true;
    turnNavHoverIdx = posIdx;
    rail?.classList.add('is-engaged');
    applyTurnTickStyles();
    showTurnPreviewAt(posIdx);
    return;
  }

  // 1. Left tick-rail feedback: wait 300ms before engaging wave expansion
  if (turnNavRailEngaged) {
    turnNavHoverIdx = posIdx;
    rail?.classList.add('is-engaged');
    applyTurnTickStyles();
  } else if (!turnNavRailDelayTimer) {
    turnNavRailDelayTimer = setTimeout(() => {
      turnNavRailDelayTimer = null;
      if (turnNavCandidateIdx < 0) return;
      turnNavRailEngaged = true;
      turnNavHoverIdx = turnNavCandidateIdx;
      host.querySelector('.turn-rail')?.classList.add('is-engaged');
      applyTurnTickStyles();
    }, 300);
  }

  // 2. Preview popup card: wait 520ms (>= 0.5s) before popping open
  if (turnNavPreviewOpened) {
    showTurnPreviewAt(posIdx);
  } else {
    if (turnNavCardDelayTimer) clearTimeout(turnNavCardDelayTimer);
    turnNavCardDelayTimer = setTimeout(() => {
      turnNavCardDelayTimer = null;
      if (turnNavCandidateIdx < 0) return;
      showTurnPreviewAt(turnNavCandidateIdx);
    }, 520);
  }
}

function showTurnPreviewAt(posIdx) {
  cancelHideTurnPreview();
  const host = $('#turn-nav');
  if (!host || host.hidden) return;
  const t = turnNavTurns[posIdx];
  if (!t) return;
  turnNavRailEngaged = true;
  turnNavHoverIdx = posIdx;
  host.querySelector('.turn-rail')?.classList.add('is-engaged');
  applyTurnTickStyles();

  const card = host.querySelector('.turn-preview-card');
  const tickBtn = host.querySelectorAll('.turn-tick')[posIdx];
  if (!card || !tickBtn) return;

  const wasAlreadyOpen = turnNavPreviewOpened && !card.hidden;
  turnNavPreviewOpened = true;

  const isBookmarked = chat ? getChatTurnBookmarks(chat.id).has(t.idx) : false;
  card.replaceChildren();

  const head = domEl('div', 'turn-preview-head');
  const qEl = domEl('div', 'turn-preview-q', t.question);
  const bmBtn = document.createElement('button');
  bmBtn.type = 'button';
  bmBtn.className = 'turn-preview-bookmark' + (isBookmarked ? ' is-bookmarked' : '');
  bmBtn.title = isBookmarked ? '取消书签标记' : '添加书签标记';
  bmBtn.setAttribute('aria-pressed', String(isBookmarked));
  bmBtn.append(createBookmarkSvg(isBookmarked));
  bmBtn.onclick = (e) => {
    e.stopPropagation();
    if (!chat) return;
    const nowBookmarked = toggleChatTurnBookmark(chat.id, t.idx);
    bmBtn.classList.toggle('is-bookmarked', nowBookmarked);
    bmBtn.setAttribute('aria-pressed', String(nowBookmarked));
    bmBtn.title = nowBookmarked ? '取消书签标记' : '添加书签标记';
    bmBtn.replaceChildren(createBookmarkSvg(nowBookmarked));
    applyTurnTickStyles();
  };
  head.append(qEl, bmBtn);
  card.append(head);

  const replyEl = domEl('div', 'turn-preview-reply', t.reply || '等待回复…');
  card.append(replyEl);

  card.onclick = () => {
    void jumpToTurnMessage(t.idx);
    hideTurnPreviewCard();
  };

  card.hidden = false;
  if (wasAlreadyOpen) {
    card.classList.add('is-visible');
  } else {
    card.classList.remove('is-visible');
    requestAnimationFrame(() => {
      if (!card.hidden) card.classList.add('is-visible');
    });
  }

  // Position card vertically aligned with the hovered tick, clamped inside .center-col
  const hostRect = host.getBoundingClientRect();
  const tickRect = tickBtn.getBoundingClientRect();
  const colRect = host.parentElement?.getBoundingClientRect();
  const cardH = card.offsetHeight || 110;
  let desiredTop = (tickRect.top - hostRect.top) + (tickRect.height / 2) - Math.min(42, cardH / 2);
  if (colRect) {
    const minTop = colRect.top + 58 - hostRect.top;
    const maxTop = colRect.bottom - 120 - cardH - hostRect.top;
    if (maxTop >= minTop) {
      desiredTop = Math.max(minTop, Math.min(maxTop, desiredTop));
    }
  }
  card.style.top = `${Math.round(desiredTop)}px`;
}

async function editAndResendAt(msgIdx, newText) {
  const clean = String(newText || '').trim();
  if (!chat || !clean) {
    showToast('编辑后的消息不能为空', 'info');
    return;
  }
  if (running || submitting || configuring) {
    showToast('请等待当前回复结束后再编辑重发', 'info');
    return;
  }
  const targetChat = chat;
  const origMsg = targetChat.messages?.[msgIdx];
  if (!origMsg || origMsg.role !== 'user') return;
  editingMessageKey = null;
  configuring = true;
  updateControls();
  try {
    const res = await (await api(`chats/${targetChat.id}/rewind`, { index: msgIdx })).json();
    if (res?.chat) mergeChatData(targetChat, res.chat);
    delete targetChat.usage;
    options = options || [];
    configuring = false;
    renderMessages(true);
    renderContextMeter();
    updateControls();
    showToast('已保留原分支备份并重新发送', 'success');
    await sendDirectText(clean, false, 'normal', targetChat);
  } catch (err) {
    configuring = false;
    renderMessages(true);
    updateControls();
    showToast(err.message || '编辑重发失败', 'error');
  }
}

function renderTurnNavigator() {
  const host = $('#turn-nav');
  if (!host) return;
  const msgs = chat?.messages || [];
  const outlineMap = new Map((chat?.turnOutline || []).map(o => [o.idx, o]));
  const userTurns = [];
  for (let i = 0; i < msgs.length; i++) {
    if (msgs[i]?.role === 'user') {
      const qRaw = String(msgs[i].text || '').trim();
      const question = qRaw ? stripMarkdownPreview(qRaw) : '（附件消息）';
      const reply = extractAssistantReplyPreview(msgs, i);
      userTurns.push({ idx: i, num: userTurns.length + 1, question, reply, time: msgs[i].time });
    } else if (!msgs[i] && outlineMap.has(i)) {
      const o = outlineMap.get(i);
      userTurns.push({
        idx: i,
        num: userTurns.length + 1,
        question: o.question || '（历史消息）',
        reply: o.reply || '',
        time: o.time || null
      });
    }
  }
  turnNavTurns = userTurns;
  if (activeProjectHubPath || userTurns.length < 2) {
    clearTurnNavPendingTimers();
    stopTurnNavEdgeScroll();
    host.hidden = true;
    host.replaceChildren();
    turnNavHoverIdx = -1;
    turnNavCandidateIdx = -1;
    turnNavRailEngaged = false;
    turnNavPreviewOpened = false;
    return;
  }
  stopTurnNavEdgeScroll();
  host.hidden = false;
  host.replaceChildren();

  const rail = domEl('div', 'turn-rail' + (turnNavRailEngaged ? ' is-engaged' : ''));
  userTurns.forEach((t, posIdx) => {
    const tick = document.createElement('button');
    tick.type = 'button';
    tick.className = 'turn-tick';
    tick.dataset.pos = String(posIdx);
    tick.setAttribute('aria-label', `第 ${t.num} 轮：${t.question.slice(0, 40)}`);
    tick.append(domEl('span', 'turn-tick-bar'));
    tick.onmouseenter = () => handleTurnTickEnter(posIdx);
    tick.onfocus = () => handleTurnTickEnter(posIdx, { immediate: true });
    tick.onclick = () => {
      void jumpToTurnMessage(t.idx);
      hideTurnPreviewCard();
    };
    rail.append(tick);
  });

  const stepEdgeScroll = () => {
    turnNavEdgeScrollRaf = 0;
    if (!rail.isConnected || !turnNavEdgeVelocity) {
      stopTurnNavEdgeScroll();
      return;
    }
    const prevTop = rail.scrollTop;
    rail.scrollTop = prevTop + turnNavEdgeVelocity;
    if (rail.scrollTop === prevTop) {
      stopTurnNavEdgeScroll();
      return;
    }
    if (turnNavLastPointer) {
      const hit = document.elementFromPoint(turnNavLastPointer.x, turnNavLastPointer.y)?.closest?.('.turn-tick');
      if (hit && rail.contains(hit)) {
        const nextPos = Number(hit.dataset.pos);
        if (Number.isInteger(nextPos) && nextPos >= 0 && nextPos !== turnNavCandidateIdx) {
          handleTurnTickEnter(nextPos);
        }
      }
    }
    turnNavEdgeScrollRaf = requestAnimationFrame(stepEdgeScroll);
  };

  rail.onmousemove = (e) => {
    const maxScroll = rail.scrollHeight - rail.clientHeight;
    if (maxScroll <= 2) {
      stopTurnNavEdgeScroll();
      return;
    }
    const rect = rail.getBoundingClientRect();
    const edgeZone = Math.min(56, rect.height * 0.22);
    const distTop = e.clientY - rect.top;
    const distBottom = rect.bottom - e.clientY;
    let velocity = 0;
    if (distBottom < edgeZone && rail.scrollTop < maxScroll - 1) {
      const ratio = Math.max(0, Math.min(1, (edgeZone - distBottom) / edgeZone));
      velocity = 1.4 + ratio * ratio * 6.5;
    } else if (distTop < edgeZone && rail.scrollTop > 1) {
      const ratio = Math.max(0, Math.min(1, (edgeZone - distTop) / edgeZone));
      velocity = -(1.4 + ratio * ratio * 6.5);
    }
    if (!velocity) {
      stopTurnNavEdgeScroll();
      return;
    }
    turnNavEdgeVelocity = velocity;
    turnNavLastPointer = { x: e.clientX, y: e.clientY };
    if (!turnNavEdgeScrollRaf) {
      turnNavEdgeScrollRaf = requestAnimationFrame(stepEdgeScroll);
    }
  };

  const card = domEl('div', 'turn-preview-card');
  card.hidden = true;
  card.onmouseenter = () => {
    stopTurnNavEdgeScroll();
    cancelHideTurnPreview();
  };
  card.onmouseleave = () => scheduleHideTurnPreview();

  rail.onmouseenter = () => {
    cancelHideTurnPreview();
    if (!turnNavRailEngaged && !turnNavRailDelayTimer) {
      turnNavRailDelayTimer = setTimeout(() => {
        turnNavRailDelayTimer = null;
        turnNavRailEngaged = true;
        if (turnNavCandidateIdx >= 0) turnNavHoverIdx = turnNavCandidateIdx;
        rail.classList.add('is-engaged');
        applyTurnTickStyles();
      }, 300);
    }
  };
  rail.onmouseleave = () => {
    stopTurnNavEdgeScroll();
    scheduleHideTurnPreview();
  };

  host.append(rail, card);

  if (activeTurnMsgIdx < 0 && userTurns.length) {
    activeTurnMsgIdx = userTurns[userTurns.length - 1].idx;
  }
  applyTurnTickStyles();
  const activePos = userTurns.findIndex(t => t.idx === activeTurnMsgIdx);
  if (activePos >= 0 && rail.scrollHeight > rail.clientHeight) {
    rail.querySelectorAll('.turn-tick')[activePos]?.scrollIntoView({ block: 'nearest' });
  }
  if (turnNavPreviewOpened && turnNavHoverIdx >= 0 && turnNavHoverIdx < userTurns.length) {
    showTurnPreviewAt(turnNavHoverIdx);
  }
}

let turnScrollRaf = 0;
function syncActiveTurnFromScroll() {
  if (turnScrollRaf) return;
  turnScrollRaf = requestAnimationFrame(() => {
    turnScrollRaf = 0;
    const host = $('#turn-nav');
    if (!host || host.hidden || !turnNavTurns.length) return;
    const tl = $('#timeline');
    const msgsEl = $('#messages');
    if (!tl || !msgsEl) return;
    const tlRect = tl.getBoundingClientRect();
    const anchorY = tlRect.top + Math.min(140, tlRect.height * 0.28);
    let best = turnNavTurns[0].idx;
    for (const el of msgsEl.querySelectorAll('article[data-role="user"]')) {
      const r = el.getBoundingClientRect();
      if (r.top <= anchorY) best = Number(el.dataset.idx);
      else break;
    }
    if (best >= 0 && best !== activeTurnMsgIdx) {
      activeTurnMsgIdx = best;
      applyTurnTickStyles();
    }
  });
}

function createMessageActions(msg, msgIdx, isLatest, isUser) {
  const row = document.createElement('div');
  row.className = 'msg-actions-row';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'msg-action-btn';
  copyBtn.title = '复制内容';
  copyBtn.append(icon('copy-outline', { size: 15 }));
  copyBtn.onclick = async () => {
    await copyText(msg.text || '');
    copyBtn.replaceChildren(icon('check-outline', { size: 15 }));
    setTimeout(() => copyBtn.replaceChildren(icon('copy-outline', { size: 15 })), 1500);
  };

  if (isUser) {
    if (msg.steered) {
      row.append(domEl('span', 'msg-steered-tag', '插话'));
    }
    if (msg.time) {
      const t = document.createElement('span');
      t.className = 'msg-time';
      t.textContent = new Date(msg.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      row.append(t);
    }
    if (!msg._optimistic && !running) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'msg-action-btn';
      editBtn.title = '原地编辑并重新发送（自动备份原分支）';
      editBtn.append(icon('edit-outline', { size: 15 }));
      editBtn.onclick = () => {
        if (!chat || running) return;
        const bubbleEl = editBtn.closest('.msg-user-row, article')?.querySelector('.msg-user-bubble');
        editingBubbleWidth = bubbleEl ? Math.max(220, Math.ceil(bubbleEl.getBoundingClientRect().width)) : 0;
        editingMessageKey = `${chat.id}:${msgIdx}`;
        renderMessages(false);
      };
      row.append(editBtn);
    }
    row.append(copyBtn);
  } else {
    row.append(copyBtn);
    const branchBtn = document.createElement('button');
    branchBtn.type = 'button';
    branchBtn.className = 'msg-action-btn';
    branchBtn.title = '从此处创建聊天分支';
    branchBtn.append(icon('branch-outline', { size: 15 }));
    branchBtn.onclick = () => void branchChatAt(msgIdx);
    row.append(branchBtn);

    const wrenchBtn = document.createElement('button');
    wrenchBtn.type = 'button';
    wrenchBtn.className = 'msg-action-btn';
    wrenchBtn.title = '快捷工具（待配置）';
    wrenchBtn.setAttribute('aria-label', '快捷工具');
    wrenchBtn.append(icon('wrench-outline', { size: 15 }));
    wrenchBtn.onclick = () => {
      // Reserved placeholder for future per-message tool actions
    };
    row.append(wrenchBtn);

    if (msg.meta?.model || msg.meta?.durationMs) {
      const meta = document.createElement('span');
      const isGeminiDirect = msg.meta?.source === 'gemini-desktop';
      meta.className = 'msg-meta-pill' + (isGeminiDirect ? ' is-gemini-direct' : '');
      const parts = isGeminiDirect
        ? [`${msg.meta.model || 'Gemini 桌面端'} · 独立额度`, formatDuration(msg.meta.durationMs)].filter(Boolean)
        : [msg.meta.model, formatDuration(msg.meta.durationMs)].filter(Boolean);
      meta.textContent = parts.join(' · ');
      row.append(meta);
    }
    if (msg.time) {
      const t = document.createElement('span');
      t.className = 'msg-time';
      t.textContent = new Date(msg.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      row.append(t);
    }
  }
  return row;
}

function userMessageSignature(msg, msgIdx) {
  const attSig = Array.isArray(msg?.attachmentsMeta)
    ? msg.attachmentsMeta.map(a => `${a?.id || ''}:${a?.kind || ''}:${a?.dataUrl ? 1 : 0}`).join(',')
    : '';
  const toolSig = Array.isArray(msg?.toolsMeta)
    ? msg.toolsMeta.map(t => `${t?.kind || ''}:${t?.id || ''}`).join(',')
    : '';
  const isEditing = Boolean(chat && editingMessageKey === `${chat.id}:${msgIdx}`);
  return `${msg?.time || 0}:${String(msg?.text || '').length}:${attSig}:${toolSig}:${msg?.steered ? 1 : 0}:${msg?._optimistic ? 1 : 0}:${msg?.meta?.fromChatId || ''}:${msg?.meta?.briefFile || ''}:${msg?.meta?.autoPhaseId || ''}:e${isEditing ? 1 : 0}:r${running ? 1 : 0}`;
}

function createMessageArticle(msg, msgIdx, isLatest, isLiveAssistant) {
  if (msg.role === 'user') {
    if (msg.meta?.autoPhaseId) {
      const stepRow = document.createElement('article');
      stepRow.className = 'msg-phase-step-row' + (isLatest ? ' is-latest' : '');
      stepRow.dataset.idx = String(msgIdx);
      stepRow.dataset.role = 'user';
      stepRow.dataset.userSig = userMessageSignature(msg, msgIdx);
      const pill = domEl('div', 'msg-phase-step-pill');
      const idxLabel = msg.meta.autoPhaseIndex && msg.meta.autoPhaseTotal
        ? `阶段 ${msg.meta.autoPhaseIndex}/${msg.meta.autoPhaseTotal} · ${msg.meta.autoPhaseTitle || msg.text}`
        : String(msg.text || '');
      pill.append(icon('plan-outline', { size: 12 }), domEl('span', '', idxLabel));
      stepRow.append(pill);
      return stepRow;
    }

    const article = document.createElement('article');
    article.className = 'msg-user-row' + (isLatest ? ' is-latest' : '');
    article.dataset.idx = String(msgIdx);
    article.dataset.role = 'user';
    article.dataset.userSig = userMessageSignature(msg, msgIdx);

    if (msg.meta?.fromChatId || msg.meta?.briefFile) {
      const metaRow = domEl('div', 'msg-meta-row');
      if (msg.meta?.fromChatId) {
        const fromBtn = document.createElement('button');
        fromBtn.type = 'button';
        fromBtn.className = 'msg-from-chat-badge';
        fromBtn.title = '点击切换到来源对话';
        fromBtn.append(icon('link-outline', { size: 12 }), document.createTextNode(`来自对话「${msg.meta.fromChatTitle || '其他对话'}」`));
        fromBtn.onclick = () => {
          const target = chats.find(c => c.id === msg.meta.fromChatId);
          if (target) void openChatItem(target);
          else showToast('找不到该来源对话（可能已删除）', 'info');
        };
        metaRow.append(fromBtn);
      }
      if (msg.meta?.briefFile) {
        const briefBtn = document.createElement('button');
        briefBtn.type = 'button';
        briefBtn.className = 'msg-brief-badge';
        briefBtn.title = '查看完整背景资料 (brief.md)';
        briefBtn.append(icon('deliver-doc', { size: 12 }), document.createTextNode('背景资料'));
        briefBtn.onclick = () => {
          if (chat?.id) void openBriefPreviewModal(chat.id, msg.meta.briefFile);
        };
        metaRow.append(briefBtn);
      }
      article.append(metaRow);
    }

    if (Array.isArray(msg.toolsMeta) && msg.toolsMeta.length) {
      const toolsRow = domEl('div', 'msg-tools-row');
      for (const t of msg.toolsMeta) {
        const pill = domEl('span', 'msg-tool-pill is-' + (t.kind === 'skill' ? 'skill' : 'mcp'));
        pill.append(
          icon(t.kind === 'skill' ? 'skill-outline' : 'layers-outline', { size: 11 }),
          domEl('span', '', t.label || t.id || '')
        );
        toolsRow.append(pill);
      }
      article.append(toolsRow);
    }

    if (Array.isArray(msg.attachmentsMeta) && msg.attachmentsMeta.length) {
      const ownerId = chat?.id || '';
      const imageEntries = [];
      const fileEntries = [];
      for (const a of msg.attachmentsMeta) {
        const imgSrc = a?.kind === 'image' ? resolveAttachmentImageSrc(ownerId, a) : '';
        if (imgSrc) {
          imageEntries.push({
            att: a,
            src: imgSrc,
            name: a.name || '图片',
            size: a.size || 0,
            downloadUrl: a.id ? sentAttachmentUrl(ownerId, a.id, { download: true }) : ''
          });
        } else if (a) {
          fileEntries.push(a);
        }
      }

      if (imageEntries.length) {
        const layoutCls = imageEntries.length === 1
          ? 'is-single'
          : imageEntries.length === 2
            ? 'is-pair'
            : 'is-grid';
        const galleryWrap = domEl('div', `msg-user-images ${layoutCls}`);
        const galleryItems = imageEntries.map(({ src, name, size, downloadUrl }) => ({
          src, name, size, downloadUrl, filename: name
        }));
        imageEntries.forEach((entry, idx) => {
          const btn = document.createElement('div');
          btn.setAttribute('role', 'button');
          btn.tabIndex = 0;
          btn.className = 'msg-user-img-card';
          const sizeStr = formatAttachmentSize(entry.size);
          btn.title = sizeStr ? `${entry.name} (${sizeStr}) · 点击放大 · 右键复制/下载` : `${entry.name} · 点击放大 · 右键复制/下载`;
          const img = document.createElement('img');
          img.className = 'msg-user-img';
          img.src = entry.src;
          img.alt = entry.name;
          img.dataset.imgName = entry.name || '图片';
          img.dataset.imgFilename = entry.name || '';
          if (entry.downloadUrl) img.dataset.downloadUrl = entry.downloadUrl;
          img.draggable = false;
          img.loading = 'lazy';
          img.decoding = 'async';
          const openGallery = () => openLightbox(entry.src, entry.name, { gallery: galleryItems, index: idx });
          btn._openLightbox = openGallery;
          const badge = domEl('span', 'msg-user-img-overlay');
          badge.append(icon('fullscreen-outline', { size: 13 }));

          const cardActions = domEl('div', 'msg-user-img-actions');
          const copyImgBtn = document.createElement('button');
          copyImgBtn.type = 'button';
          copyImgBtn.className = 'msg-user-img-action-btn';
          copyImgBtn.title = '复制图片';
          copyImgBtn.setAttribute('aria-label', '复制图片');
          copyImgBtn.append(icon('copy-outline', { size: 13 }));
          let cardCopyTimer = 0;
          copyImgBtn.onclick = async (ev) => {
            ev.stopPropagation();
            const ok = await copyImageToClipboard({
              src: entry.src,
              name: entry.name,
              filename: entry.name,
              imgEl: img
            });
            if (ok) {
              clearTimeout(cardCopyTimer);
              copyImgBtn.classList.add('is-copied');
              copyImgBtn.replaceChildren(icon('check-outline', { size: 13 }));
              cardCopyTimer = setTimeout(() => {
                copyImgBtn.classList.remove('is-copied');
                copyImgBtn.replaceChildren(icon('copy-outline', { size: 13 }));
              }, 1500);
            }
          };

          const dlImgBtn = document.createElement('button');
          dlImgBtn.type = 'button';
          dlImgBtn.className = 'msg-user-img-action-btn';
          dlImgBtn.title = '下载图片';
          dlImgBtn.setAttribute('aria-label', '下载图片');
          dlImgBtn.append(icon('download-outline', { size: 13 }));
          dlImgBtn.onclick = (ev) => {
            ev.stopPropagation();
            void downloadImage({
              src: entry.src,
              downloadUrl: entry.downloadUrl,
              name: entry.name,
              filename: entry.name,
              imgEl: img
            });
          };
          cardActions.append(copyImgBtn, dlImgBtn);

          let imgRetryCount = 0;
          img.onerror = () => {
            if (imgRetryCount < 1 && entry.att?.id && ownerId) {
              imgRetryCount++;
              const sepChar = entry.src.includes('?') ? '&' : '?';
              img.src = `${entry.src}${sepChar}retry=${Date.now()}`;
              return;
            }
            btn.classList.add('is-broken');
            btn.replaceChildren();
            const brokenBox = domEl('div', 'msg-user-img-broken');
            brokenBox.append(
              icon('warning-outline', { size: 15 }),
              domEl('span', '', entry.name || '图片暂不可用'),
              domEl('small', '', '点击重新加载')
            );
            btn.append(brokenBox);
            btn.onclick = (ev) => {
              ev.stopPropagation();
              btn.classList.remove('is-broken');
              btn.replaceChildren(img, badge, cardActions);
              const sepChar = entry.src.includes('?') ? '&' : '?';
              img.src = `${entry.src}${sepChar}retry=${Date.now()}`;
              btn.onclick = openGallery;
            };
          };
          btn.append(img, badge, cardActions);
          btn.onclick = openGallery;
          btn.onkeydown = (ev) => {
            if (ev.target === btn && (ev.key === 'Enter' || ev.key === ' ')) {
              ev.preventDefault();
              openGallery();
            }
          };
          galleryWrap.append(btn);
        });
        article.append(galleryWrap);
      }

      if (fileEntries.length) {
        const filesWrap = domEl('div', 'msg-user-files');
        for (const a of fileEntries) {
          const info = classifySentFile(a);
          const card = document.createElement(a.id ? 'button' : 'div');
          if (a.id) card.type = 'button';
          card.className = 'msg-user-file-card' + (a.id ? ' is-clickable' : '');
          const sizeStr = formatAttachmentSize(a.size);
          card.title = a.id
            ? `${a.name}${sizeStr ? ' (' + sizeStr + ')' : ''} · 点击打开`
            : `${a.name}${sizeStr ? ' (' + sizeStr + ')' : ''}`;

          const badge = domEl('span', `att-file-badge is-${info.tone}`);
          badge.append(icon(info.ico, { size: 16 }));

          const meta = domEl('span', 'msg-user-file-meta');
          meta.append(
            domEl('span', 'msg-user-file-name', a.name || '附件'),
            domEl('span', 'msg-user-file-sub', [info.label, sizeStr].filter(Boolean).join(' · '))
          );
          card.append(badge, meta);

          if (a.id) {
            card.onclick = () => void openSentAttachment(ownerId, a, 'default');
            card.oncontextmenu = (e) => {
              e.preventDefault();
              const menu = $('#file-menu');
              if (!menu) return;
              populateMenuItems(menu, [
                { label: '用默认应用打开', ico: 'right-up-outline', run: () => openSentAttachment(ownerId, a, 'default') },
                { label: '在访达中显示', ico: 'folder-open-outline', run: () => openSentAttachment(ownerId, a, 'finder') },
                {
                  label: '下载文件',
                  ico: 'download-outline',
                  run: () => {
                    const link = document.createElement('a');
                    link.href = sentAttachmentUrl(ownerId, a.id, { download: true });
                    link.download = a.name || 'attachment';
                    document.body.append(link);
                    link.click();
                    link.remove();
                  }
                }
              ]);
              positionMenuAtCursor(menu, e);
            };
          }
          filesWrap.append(card);
        }
        article.append(filesWrap);
      }
    }

    const isEditing = Boolean(chat && editingMessageKey === `${chat.id}:${msgIdx}`);
    if (isEditing) {
      const editBox = domEl('div', 'msg-edit-box');
      if (editingBubbleWidth > 0) editBox.style.width = `${editingBubbleWidth}px`;
      const ta = document.createElement('textarea');
      ta.className = 'msg-edit-textarea';
      ta.value = msg.text || '';
      ta.rows = 1;
      const syncHeight = () => {
        ta.style.height = 'auto';
        ta.style.height = ta.scrollHeight + 'px';
      };
      ta.addEventListener('input', syncHeight);
      const hintRow = domEl('div', 'msg-edit-foot');
      const btnRow = domEl('div', 'msg-edit-actions');
      const cancelBtn = domEl('button', 'msg-edit-icon-btn is-cancel');
      cancelBtn.type = 'button';
      cancelBtn.title = '取消编辑 (Esc)';
      cancelBtn.setAttribute('aria-label', '取消编辑');
      const closeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      closeSvg.setAttribute('viewBox', '0 0 16 16');
      closeSvg.setAttribute('width', '14');
      closeSvg.setAttribute('height', '14');
      closeSvg.setAttribute('fill', 'none');
      closeSvg.setAttribute('stroke', 'currentColor');
      closeSvg.setAttribute('stroke-width', '1.8');
      closeSvg.setAttribute('stroke-linecap', 'round');
      const closePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      closePath.setAttribute('d', 'M4.2 4.2L11.8 11.8M11.8 4.2L4.2 11.8');
      closeSvg.append(closePath);
      cancelBtn.append(closeSvg);
      cancelBtn.onclick = () => {
        editingMessageKey = null;
        editingBubbleWidth = 0;
        renderMessages(false);
      };
      const sendBtn = domEl('button', 'msg-edit-icon-btn is-send');
      sendBtn.type = 'button';
      sendBtn.title = '保存并重新发送 (⌘Enter)';
      sendBtn.setAttribute('aria-label', '保存并重新发送');
      sendBtn.append(sendArrowIcon());
      sendBtn.onclick = () => void editAndResendAt(msgIdx, ta.value);
      ta.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          editingMessageKey = null;
          renderMessages(false);
        } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void editAndResendAt(msgIdx, ta.value);
        }
      };
      btnRow.append(cancelBtn, sendBtn);
      hintRow.append(btnRow);
      editBox.append(ta, hintRow);
      article.append(editBox);
      requestAnimationFrame(() => {
        syncHeight();
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      });
    } else {
      const bubble = document.createElement('div');
      bubble.className = 'msg-user-bubble';
      bubble.textContent = msg.text || '';
      article.append(bubble, createMessageActions(msg, msgIdx, isLatest, true));
    }
    return article;
  }

  const article = document.createElement('article');
  article.className = 'msg-assistant' + (isLatest ? ' is-latest' : '');
  article.dataset.idx = String(msgIdx);
  article.dataset.role = 'assistant';

  const blocksWrap = document.createElement('div');
  blocksWrap.className = 'msg-blocks';
  renderBlocksInto(blocksWrap, msg, chat, msgIdx, isLiveAssistant);
  article.append(blocksWrap);

  if (!isLiveAssistant) {
    article.append(createMessageActions(msg, msgIdx, isLatest, false));
  }
  return article;
}

function scrollTimelineToBottom() {
  const tl = $('#timeline');
  tl.scrollTop = tl.scrollHeight;
  updateScrollBottomBtn();
}

function scrollTimelineToLatestReply() {
  const tl = $('#timeline');
  const container = $('#messages');
  if (!tl || !container) return;
  const replies = container.querySelectorAll('article[data-role="assistant"]');
  const latest = replies[replies.length - 1];
  if (!latest) {
    scrollTimelineToBottom();
    return;
  }
  const tlRect = tl.getBoundingClientRect();
  const elRect = latest.getBoundingClientRect();
  const maxScroll = Math.max(0, tl.scrollHeight - tl.clientHeight);
  const targetTop = tl.scrollTop + (elRect.top - tlRect.top) - 18;
  tl.scrollTop = Math.max(0, Math.min(maxScroll, targetTop));
  updateScrollBottomBtn();
  syncActiveTurnFromScroll();
}

function ensureOlderTurnsBanner() {
  const tl = $('#timeline');
  const msgsEl = $('#messages');
  if (!tl || !msgsEl) return null;
  let banner = document.getElementById('older-turns-banner');
  if (!banner) {
    banner = domEl('div', 'older-turns-banner');
    banner.id = 'older-turns-banner';
    banner.hidden = true;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn is-ghost';
    btn.onclick = () => {
      if (chat) void loadOlderMessagesPage(chat);
    };
    banner.append(btn);
    tl.insertBefore(banner, msgsEl);
  }
  return banner;
}

const olderPageInFlight = new Map();
async function loadOlderMessagesPage(targetChat, { fromIdx = null } = {}) {
  if (!targetChat?.id) return;
  const curStart = Number(targetChat.messagesStart) || 0;
  if (curStart <= 0) return;
  if (olderPageInFlight.has(targetChat.id)) return olderPageInFlight.get(targetChat.id);

  const banner = chat?.id === targetChat.id ? ensureOlderTurnsBanner() : null;
  const btn = banner?.querySelector('button');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '正在加载更早记录…';
  }

  const p = (async () => {
    try {
      const qs = new URLSearchParams({ before: String(curStart) });
      if (fromIdx !== null && Number.isFinite(fromIdx)) qs.set('from', String(Math.max(0, fromIdx)));
      else qs.set('limit', '40');
      const snap = await (await api(`chats/${targetChat.id}/snapshot?${qs}`, undefined, 'GET', { silentError: true, skipBreadcrumb: true })).json();
      if (!Array.isArray(snap?.messagesSlice)) return;
      if (!Array.isArray(targetChat.messages)) {
        targetChat.messages = new Array(snap.totalMessages || snap.sliceEnd).fill(null);
      }
      for (let k = 0; k < snap.messagesSlice.length; k++) {
        targetChat.messages[snap.sliceStart + k] = snap.messagesSlice[k];
      }
      targetChat.messagesStart = snap.sliceStart;

      if (chat?.id === targetChat.id) {
        const tl = $('#timeline');
        const prevHeight = tl.scrollHeight;
        const prevTop = tl.scrollTop;
        renderMessages(true, { scrollToBottom: false, preserveScrollAnchor: true });
        tl.scrollTop = Math.max(0, prevTop + (tl.scrollHeight - prevHeight));
      }
    } catch {}
    finally {
      olderPageInFlight.delete(targetChat.id);
      if (btn) btn.disabled = false;
    }
  })();
  olderPageInFlight.set(targetChat.id, p);
  return p;
}

function renderMessages(forceRebuild = false, { scrollToBottom = false, scrollToLatestReply = false, preserveScrollAnchor = false } = {}) {
  const container = $('#messages');
  const msgs = chat?.messages || [];
  const banner = ensureOlderTurnsBanner();
  if (!msgs.length) {
    if (banner) banner.hidden = true;
    container.replaceChildren();
    container._renderedStart = 0;
    renderTurnNavigator();
    updateControls();
    return;
  }

  const startIdx = Math.max(0, Math.min(msgs.length, Number(chat?.messagesStart) || 0));
  if (banner) {
    banner.hidden = startIdx <= 0;
    if (startIdx > 0) {
      const btn = banner.querySelector('button');
      if (btn && !olderPageInFlight.has(chat.id)) {
        btn.textContent = `↑ 向上滚动或点击加载更早的 ${startIdx} 条消息`;
      }
    }
  }

  const timeline = $('#timeline');
  const shouldScroll = !preserveScrollAnchor && (scrollToBottom || (timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 90));
  const expectedChildren = msgs.length - startIdx;

  if (forceRebuild || container._renderedStart !== startIdx || container.children.length > expectedChildren) {
    container.replaceChildren();
    container._renderedStart = startIdx;
  }

  for (let i = startIdx; i < msgs.length; i++) {
    const msg = msgs[i];
    if (!msg) continue;
    const domIdx = i - startIdx;
    const isLast = i === msgs.length - 1;
    const isLiveAssistant = running && isLast && msg.role === 'assistant';
    const existing = container.children[domIdx];

    if (existing && existing.dataset.role === msg.role && Number(existing.dataset.idx) === i && (msg.role !== 'user' || existing.dataset.userSig === userMessageSignature(msg, i))) {
      existing.classList.toggle('is-latest', isLast || i === msgs.length - 2);
      if (msg.role === 'assistant') {
        const blocksWrap = existing.querySelector('.msg-blocks');
        renderBlocksInto(blocksWrap, msg, chat, i, isLiveAssistant);
        const existingFooter = existing.querySelector('.msg-actions-row');
        if (isLiveAssistant) {
          if (existingFooter) existingFooter.remove();
        } else {
          if (!existingFooter) existing.append(createMessageActions(msg, i, isLast, false));
          else existingFooter.replaceWith(createMessageActions(msg, i, isLast, false));
        }
      }
    } else {
      const node = createMessageArticle(msg, i, isLast || i === msgs.length - 2, isLiveAssistant);
      if (existing) existing.replaceWith(node);
      else container.append(node);
    }
  }

  updateControls();
  renderTurnNavigator();
  if (scrollToLatestReply && !preserveScrollAnchor) {
    scrollTimelineToLatestReply();
    const targetChatId = chat?.id;
    requestAnimationFrame(() => {
      if (chat?.id === targetChatId) scrollTimelineToLatestReply();
    });
  } else if (shouldScroll) {
    scrollTimelineToBottom();
    if (scrollToBottom) {
      const targetChatId = chat?.id;
      requestAnimationFrame(() => {
        if (chat?.id === targetChatId) scrollTimelineToBottom();
      });
    }
  } else if (!preserveScrollAnchor) {
    updateScrollBottomBtn();
  }
}

function updateScrollBottomBtn() {
  const tl = $('#timeline');
  const far = tl.scrollHeight - tl.scrollTop - tl.clientHeight > 160;
  $('#scroll-bottom-btn').hidden = !far || !(chat?.messages?.length);
  if (tl.scrollTop < 140 && (chat?.messagesStart || 0) > 0 && chat && !olderPageInFlight.has(chat.id)) {
    void loadOlderMessagesPage(chat);
  }
  syncActiveTurnFromScroll();
}
$('#timeline').addEventListener('scroll', updateScrollBottomBtn);
$('#scroll-bottom-btn').onclick = () => { $('#timeline').scrollTo({ top: $('#timeline').scrollHeight, behavior: 'smooth' }); };

// --- Relative Path, Copy & Context Menu Helpers ---
function resolveDisplayFilePath(rawPath) {
  const p = String(rawPath || '').trim();
  if (!p) return '';
  if (p.startsWith('/')) return p;
  if (p.startsWith('~/')) {
    const home = (localWorkspace || chat?.cwd || '').match(/^(\/Users\/[^/]+)/)?.[1];
    return home ? home + p.slice(1) : p;
  }
  const base = (chat?.cwd || '').replace(/\/+$/, '');
  const rel = p.replace(/^\.\/+/, '');
  return base && rel ? base + '/' + rel : base || p;
}

async function openFileFromChat(rawPath, line) {
  if (!chat || !rawPath) return;
  let target = rawPath;
  if (chat.cwd && rawPath.startsWith(chat.cwd + '/')) {
    target = rawPath.slice(chat.cwd.length + 1);
  }
  await rightbar.openFile(target, line);
}

// --- Copy Helper ---
async function copyText(value, toastMessage = '已复制到剪贴板') {
  const text = String(value ?? '');
  try {
    await navigator.clipboard.writeText(text);
    showToast(toastMessage, 'success');
    return true;
  } catch {}

  try {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (copied) {
      showToast(toastMessage, 'success');
      return true;
    }
  } catch {}

  try {
    await api('clipboard', { text });
    showToast(toastMessage, 'success');
    return true;
  } catch {
    showToast('复制失败，请重试', 'error');
    return false;
  }
}

async function copyFileToClipboard(rawPath) {
  if (!chat || !rawPath) return false;
  try {
    const data = await (await api(chatPath('copy-file'), { path: rawPath })).json();
    showToast(
      data.isDir ? '已复制文件夹，可直接粘贴到访达等应用' : '已复制文件，可直接粘贴到访达、微信等应用',
      'success'
    );
    return true;
  } catch (err) {
    showToast(err.message || '复制文件失败', 'error');
    return false;
  }
}

const IMAGE_MIME_EXT_MAP = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico'
};

function extractLocalPathFromImgSrc(src) {
  if (!src || typeof src !== 'string') return '';
  if (/^(?:data|blob):/i.test(src)) return '';
  try {
    const origin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : 'http://localhost';
    const u = new URL(src, origin);
    if (typeof window !== 'undefined' && window.location?.origin && u.origin !== window.location.origin) return '';
    if (/^\/api\/chats\/[^/]+\/file-raw$/i.test(u.pathname)) {
      return u.searchParams.get('path') || '';
    }
  } catch {}
  return '';
}

function resolveImageDownloadFilename({ src = '', name = '', filename = '', localPath = '', mime = '' } = {}) {
  const fromSrcPath = extractLocalPathFromImgSrc(src);
  const pickBase = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    const parts = s.split(/[\\/]/).filter(Boolean);
    return parts.pop() || s;
  };
  const candidate = String(filename || '').trim() ||
    pickBase(localPath) ||
    pickBase(fromSrcPath) ||
    String(name || '').trim() ||
    'image';
  let sanitized = candidate
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (!sanitized) sanitized = 'image';

  const knownExtMatch = sanitized.match(/(\.(?:png|jpe?g|webp|gif|svg|bmp|avif|ico))$/i);
  if (knownExtMatch) {
    const ext = knownExtMatch[1].toLowerCase();
    const stem = sanitized.slice(0, -ext.length).slice(0, 80).trim() || 'image';
    return stem + ext;
  }

  let inferredExt = '';
  const cleanMime = String(mime || '').split(';')[0].trim().toLowerCase();
  if (IMAGE_MIME_EXT_MAP[cleanMime]) {
    inferredExt = IMAGE_MIME_EXT_MAP[cleanMime];
  } else if (/^data:(image\/[a-z0-9.+-]+)/i.test(src)) {
    const dataMime = src.match(/^data:(image\/[a-z0-9.+-]+)/i)[1].toLowerCase();
    inferredExt = IMAGE_MIME_EXT_MAP[dataMime] || '';
  } else if (src && !/^(?:data|blob):/i.test(src)) {
    try {
      const origin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : 'http://localhost';
      const u = new URL(src, origin);
      const urlExtMatch = u.pathname.match(/(\.(?:png|jpe?g|webp|gif|svg|bmp|avif|ico))$/i);
      if (urlExtMatch) inferredExt = urlExtMatch[1].toLowerCase();
    } catch {}
  }

  const finalExt = inferredExt || '.png';
  const stem = sanitized.slice(0, 80).trim() || 'image';
  return stem + finalExt;
}

async function imageToPngBlob(src, imgEl = null) {
  const drawToPng = (source, width, height) => new Promise((resolve) => {
    try {
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(null); return; }
      ctx.drawImage(source, 0, 0, w, h);
      canvas.toBlob((out) => resolve(out || null), 'image/png');
    } catch {
      resolve(null);
    }
  });

  const canFetch = Boolean(src) && (
    src.startsWith('/') ||
    (typeof window !== 'undefined' && window.location?.origin && src.startsWith(window.location.origin)) ||
    /^(?:data|blob):/i.test(src)
  );

  if (canFetch) {
    try {
      const resp = await fetch(src);
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob.type === 'image/png') return blob;
        const isSvg = blob.type === 'image/svg+xml' || /\.svg(?:[?#]|$)/i.test(src);
        if (!isSvg && typeof createImageBitmap === 'function') {
          let bitmap = null;
          try {
            bitmap = await createImageBitmap(blob);
            const png = await drawToPng(bitmap, bitmap.width, bitmap.height);
            if (png) return png;
          } catch {}
          finally { bitmap?.close?.(); }
        }
        const objUrl = URL.createObjectURL(blob);
        try {
          const decoded = await new Promise((resolve, reject) => {
            const tmp = new Image();
            tmp.onload = () => resolve(tmp);
            tmp.onerror = () => reject(new Error('decode failed'));
            tmp.src = objUrl;
          });
          let w = decoded.naturalWidth || (isSvg ? (imgEl?.clientWidth || 1024) : 0);
          let h = decoded.naturalHeight || (isSvg ? (imgEl?.clientHeight || 768) : 0);
          if (isSvg && w > 0 && h > 0 && Math.max(w, h) < 800) {
            const scale = Math.min(2, Math.max(1, Math.ceil(800 / Math.max(w, h))));
            w *= scale;
            h *= scale;
          }
          if (w > 0 && h > 0) {
            const png = await drawToPng(decoded, w, h);
            if (png) return png;
          }
        } catch {}
        finally {
          URL.revokeObjectURL(objUrl);
        }
      }
    } catch {}
  }

  if (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
    const png = await drawToPng(imgEl, imgEl.naturalWidth, imgEl.naturalHeight);
    if (png) return png;
  }
  return null;
}

async function copyImageToClipboard(info = {}) {
  const src = info.src || info.imgEl?.currentSrc || info.imgEl?.src || '';
  const localPath = info.localPath || extractLocalPathFromImgSrc(src);
  if (!src && !localPath) {
    showToast('未找到可复制的图片', 'error');
    return false;
  }

  const pngPromise = src ? imageToPngBlob(src, info.imgEl) : Promise.resolve(null);
  let copied = false;

  if (src && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    const itemPromise = pngPromise.then((blob) => {
      if (!blob) throw new Error('empty');
      return blob;
    });
    itemPromise.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': itemPromise })]);
      copied = true;
    } catch {}
  }

  const pngBlob = await pngPromise.catch(() => null);
  if (!copied && pngBlob && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      copied = true;
    } catch {}
  }

  if (!copied && pngBlob) {
    try {
      const resp = await fetch('/api/clipboard-image', {
        method: 'POST',
        headers: { 'x-workbench-key': key, 'Content-Type': 'image/png' },
        body: pngBlob
      });
      if (resp.ok) copied = true;
    } catch {}
  }

  if (!copied && localPath && chat) {
    try {
      await api(chatPath('copy-file'), { path: localPath });
      copied = true;
    } catch {}
  }

  if (copied) {
    showToast('已复制图片，可直接粘贴到输入框或其他应用', 'success');
    return true;
  }
  const isExternal = /^https?:\/\//i.test(src) &&
    (typeof window === 'undefined' || !window.location?.origin || !src.startsWith(window.location.origin));
  showToast(isExternal ? '外部图片受跨域限制无法直接复制，请尝试右键下载' : '复制图片失败，请重试', 'error');
  return false;
}

async function downloadImage(info = {}) {
  const src = info.src || info.imgEl?.currentSrc || info.imgEl?.src || '';
  const downloadUrl = info.downloadUrl || '';
  const localPath = info.localPath || extractLocalPathFromImgSrc(src);
  if (!src && !downloadUrl) {
    showToast('未找到可下载的图片', 'error');
    return false;
  }

  const fetchTarget = downloadUrl || src;
  const canFetch = Boolean(fetchTarget) && (
    fetchTarget.startsWith('/') ||
    (typeof window !== 'undefined' && window.location?.origin && fetchTarget.startsWith(window.location.origin)) ||
    /^(?:data|blob):/i.test(fetchTarget)
  );
  const triggerAnchor = (href, fname, { external = false } = {}) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = fname;
    if (external) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    document.body.append(a);
    a.click();
    a.remove();
  };

  if (canFetch) {
    try {
      const resp = await fetch(fetchTarget);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const fname = resolveImageDownloadFilename({
        src: fetchTarget,
        name: info.name,
        filename: info.filename,
        localPath,
        mime: blob.type
      });
      const objUrl = URL.createObjectURL(blob);
      triggerAnchor(objUrl, fname);
      setTimeout(() => URL.revokeObjectURL(objUrl), 10000);
      showToast('已开始下载：' + fname, 'success');
      return true;
    } catch {}
  }

  const fallbackUrl = downloadUrl || src;
  const fallbackName = resolveImageDownloadFilename({
    src: fallbackUrl,
    name: info.name,
    filename: info.filename,
    localPath
  });
  triggerAnchor(fallbackUrl, fallbackName, { external: /^https?:\/\//i.test(fallbackUrl) });
  showToast('已开始下载：' + fallbackName, 'success');
  return true;
}

function showImageMenu(e, info = {}) {
  const inLightbox = Boolean(info.inLightbox || $('#lightbox-dialog')?.open);
  const menu = inLightbox ? $('#lightbox-context-menu') : $('#file-menu');
  if (!menu) return;
  const src = info.src || info.imgEl?.currentSrc || info.imgEl?.src || '';
  const localPath = info.localPath || extractLocalPathFromImgSrc(src);
  const resolvedInfo = { ...info, src, localPath };
  const actions = [
    {
      label: '复制',
      ico: 'copy-outline',
      title: '复制图片到剪贴板，可粘贴到输入框或其他应用',
      run: () => copyImageToClipboard(resolvedInfo)
    },
    {
      label: '下载',
      ico: 'download-outline',
      title: '下载原图到本地',
      run: () => downloadImage(resolvedInfo)
    }
  ];
  if (!inLightbox && src) {
    actions.push({
      label: '查看大图',
      ico: 'fullscreen-outline',
      run: () => {
        if (typeof info.openPreview === 'function') info.openPreview();
        else openLightbox(src, info.name || '图片', {
          localPath,
          filename: info.filename || '',
          downloadUrl: info.downloadUrl || ''
        });
      }
    });
  }
  if (localPath && chat) {
    actions.push({
      label: '在访达中显示',
      ico: 'folder-open-outline',
      run: () => api(chatPath('open-in'), { target: 'finder', path: localPath })
    });
  }
  populateMenuItems(menu, actions);
  positionMenuAtCursor(menu, e);
}

document.addEventListener('contextmenu', (e) => {
  const hit = e.target?.closest?.(
    'img.md-inline-img, img.msg-user-img, .msg-user-img-card, img#lightbox-img, .rb-image-stage img, img.queue-thumb, .att-thumb-preview img, .sw-frame-card img'
  );
  if (!hit) return;
  const card = hit.classList.contains('msg-user-img-card') ? hit : hit.closest('.msg-user-img-card');
  const imgEl = hit.tagName === 'IMG' ? hit : card?.querySelector('img.msg-user-img');
  if (!imgEl) return;
  e.preventDefault();
  e.stopPropagation();
  if (imgEl.id === 'lightbox-img') {
    const item = lightboxState.gallery[lightboxState.index];
    showImageMenu(e, {
      inLightbox: true,
      src: item?.src || imgEl.currentSrc || imgEl.src,
      name: item?.name || imgEl.dataset.imgName || imgEl.alt || '图片',
      filename: item?.filename || imgEl.dataset.imgFilename || '',
      downloadUrl: item?.downloadUrl || imgEl.dataset.downloadUrl || '',
      localPath: item?.localPath || imgEl.dataset.localPath || '',
      imgEl
    });
    return;
  }
  showImageMenu(e, {
    src: imgEl.currentSrc || imgEl.src,
    name: imgEl.dataset.imgName || imgEl.alt || '图片',
    filename: imgEl.dataset.imgFilename || '',
    downloadUrl: imgEl.dataset.downloadUrl || '',
    localPath: imgEl.dataset.localPath || '',
    imgEl,
    openPreview: typeof card?._openLightbox === 'function' ? card._openLightbox : null
  });
});

function positionMenuAtCursor(menu, e) {
  closePopovers();
  menu.hidden = false;
  openPopovers.add(menu);
  const vw = window.innerWidth, vh = window.innerHeight;
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(e.clientX, vw - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(e.clientY, vh - r.height - 8)) + 'px';
}

function populateMenuItems(menu, actions) {
  menu.replaceChildren();
  for (const act of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item';
    if (act.danger) b.style.color = 'var(--dsw-alias-state-error-primary)';
    if (act.title) b.title = act.title;
    b.append(act.iconNode || icon(act.ico, { size: 15 }), document.createTextNode(act.label));
    b.onclick = async () => {
      closePopovers();
      try { await act.run(); } catch (err) { showToast(err.message, 'error'); }
    };
    menu.append(b);
  }
}

function showFileMenu(e, rawPath, line) {
  if (!chat || !rawPath) return;
  const menu = $('#file-menu');
  if (!menu) return;
  const fullPath = resolveDisplayFilePath(rawPath);
  const actions = [
    { label: '复制文件', ico: 'deliver-doc', title: '复制实体文件，可直接粘贴到访达/微信', run: () => copyFileToClipboard(rawPath) },
    { label: '复制文件地址', ico: 'copy-outline', title: fullPath, run: () => copyText(fullPath, '已复制文件地址') },
    { label: '在侧栏预览', ico: 'eye-outline', run: () => openFileFromChat(rawPath, line) },
    { label: '在访达中显示', ico: 'folder-open-outline', run: () => api(chatPath('open-in'), { target: 'finder', path: rawPath }) },
    { label: '用默认应用打开', ico: 'right-up-outline', run: () => api(chatPath('open-in'), { target: 'default', path: rawPath }) }
  ];
  populateMenuItems(menu, actions);
  positionMenuAtCursor(menu, e);
}

// --- Project Partitioning & Nested Folder Tree Helpers ---
function getWorkspaceMap() {
  const map = new Map();
  for (const ws of workspaces) {
    if (ws?.path) map.set(ws.path, ws);
  }
  return map;
}

function getWorkspaceColorHex(wsPath) {
  const ws = workspaces.find(w => w.path === wsPath);
  return PROJECT_COLOR_MAP.get(ws?.color || 'blue') || '#3b82f6';
}

function formatRelativeDateBucket(ts) {
  if (!ts) return '更早';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86400000;
  if (ts >= startOfToday) return '今天';
  if (ts >= startOfToday - dayMs) return '昨天';
  if (ts >= startOfToday - 7 * dayMs) return '7 天内';
  return '更早';
}

function formatShortTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function renderProjectColorPicker(selectedColor, onSelect) {
  const wrap = $('#project-color-picker');
  if (!wrap) return;
  wrap.replaceChildren();
  for (const opt of PROJECT_COLOR_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'project-color-dot' + (opt.id === selectedColor ? ' is-selected' : '');
    btn.style.setProperty('--swatch', opt.hex);
    btn.title = opt.label;
    btn.setAttribute('aria-label', opt.label);
    btn.setAttribute('aria-checked', String(opt.id === selectedColor));
    btn.setAttribute('role', 'radio');
    btn.onclick = () => {
      onSelect(opt.id);
      renderProjectColorPicker(opt.id, onSelect);
    };
    wrap.append(btn);
  }
}

let projectDialogTargetPartitionId = null;

function openCreateProjectDialog(parentPath = null, targetPartitionId = null) {
  projectDialogParentPath = parentPath || null;
  projectDialogTargetPartitionId = parentPath ? null : (targetPartitionId || null);
  const parentWs = parentPath ? workspaces.find(w => w.path === parentPath) : null;
  projectDialogSelectedColor = parentWs?.color || 'blue';

  const isSub = Boolean(projectDialogParentPath);
  $('#project-title').textContent = isSub ? '新建子文件夹' : '新建项目分区';
  $('#project-name-label').textContent = isSub ? '子文件夹名称' : '项目名称';
  $('#project-name').placeholder = isSub ? '例如：需求分析、代码实现、参考资料' : '例如：产品规划、论文写作';
  $('#submit-project').textContent = isSub ? '创建子文件夹' : '创建项目';

  const parentWrap = $('#project-parent-wrap');
  if (isSub) {
    parentWrap.hidden = false;
    $('#project-parent-label').textContent = parentWs?.title || basenameOf(parentPath);
    $('#project-parent-label').title = parentPath;
  } else {
    parentWrap.hidden = true;
    $('#project-parent-label').textContent = '';
  }

  $('#project-name').value = '';
  $('#project-rules').value = '';
  renderProjectColorPicker(projectDialogSelectedColor, (c) => { projectDialogSelectedColor = c; });
  $('#project-dialog').showModal();
  setTimeout(() => $('#project-name').focus(), 20);
}

async function openProjectRulesDialog(folderPath) {
  projectRulesTargetPath = folderPath;
  try {
    const data = await (await api('projects/overview?path=' + encodeURIComponent(folderPath))).json();
    $('#project-rules-dialog-title').textContent = `编辑指令 · ${data.folder?.title || basenameOf(folderPath)}`;
    $('#project-rules-path').textContent = data.rulesFile || (folderPath + '/AGENTS.md');
    $('#project-rules-editor').value = data.rules || '';
    $('#project-rules-dialog').showModal();
    setTimeout(() => $('#project-rules-editor').focus(), 20);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openMoveChatDialog(item) {
  moveChatTarget = item;
  $('#move-chat-sub').textContent = `将「${item.title || '新对话'}」移动到：`;
  const listEl = $('#move-chat-list');
  listEl.replaceChildren();

  const buildOrderedTargets = () => {
    const out = [];
    const byParent = new Map();
    const projectNodes = workspaces.filter(w => !w.isDefault && w.path !== localWorkspace);
    for (const w of projectNodes) {
      const p = w.parentPath && projectNodes.some(x => x.path === w.parentPath) ? w.parentPath : '__root__';
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(w);
    }
    const visit = (parentKey, depth) => {
      const children = (byParent.get(parentKey) || []).slice().sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
      for (const child of children) {
        out.push({ path: child.path, title: child.title, depth, color: child.color, isDefault: false });
        visit(child.path, depth + 1);
      }
    };
    visit('__root__', 0);
    out.push({ path: localWorkspace, title: '默认工作区（普通对话）', depth: 0, color: 'slate', isDefault: true });
    return out;
  };

  for (const target of buildOrderedTargets()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'move-chat-option' + (item.cwd === target.path ? ' is-current' : '');
    btn.style.paddingLeft = `${12 + target.depth * 18}px`;
    const ico = icon(target.isDefault ? 'new-chat-outline' : 'folder-open', { size: 15 });
    if (!target.isDefault) ico.style.color = PROJECT_COLOR_MAP.get(target.color) || '#3b82f6';
    const label = domEl('span', 'move-chat-option-label', target.title);
    btn.append(ico, label);
    if (item.cwd === target.path) {
      btn.append(domEl('span', 'move-chat-current-tag', '当前'));
    }
    btn.onclick = async () => {
      if (item.cwd === target.path) {
        $('#move-chat-dialog').close();
        return;
      }
      try {
        const updated = await (await api(`chats/${item.id}/move`, { cwd: target.path })).json();
        mergeChatData(item, updated);
        if (chat?.id === item.id) {
          chat = item;
          rightbar.setChat(item);
        }
        $('#move-chat-dialog').close();
        await loadWorkspacesList();
        renderSidebar();
        if (activeProjectHubPath) void openProjectHub(activeProjectHubPath, { silent: true });
        showToast(`已移动到「${target.title}」`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    listEl.append(btn);
  }
  $('#move-chat-dialog').showModal();
}

function showProjectMenu(e, wsNode, anchorBtn) {
  const menu = $('#project-menu');
  const folderPath = wsNode.path;
  const actions = [
    { label: '打开项目概览', ico: 'layers-outline', run: () => void openProjectHub(folderPath) },
    { label: '在此新建对话', ico: 'new-chat-outline', run: () => void createChat(folderPath) },
    { label: '新建子文件夹…', ico: 'project-add-outline', run: () => openCreateProjectDialog(folderPath) },
    { label: '记忆卡片与整理', ico: 'sparkle', run: () => void openMemoryCardsDialog(folderPath) },
    { label: '编辑项目指令 (AGENTS.md)', ico: 'edit-outline', run: () => void openProjectRulesDialog(folderPath) },
    {
      label: wsNode.memoryEnabled === false ? '开启项目内跨对话检索' : '关闭项目内跨对话检索',
      ico: 'sparkle',
      run: async () => {
        try {
          await api('projects/meta', { path: folderPath, memoryEnabled: wsNode.memoryEnabled === false });
          await loadWorkspacesList();
          renderSidebar();
          if (activeProjectHubPath === folderPath) void openProjectHub(folderPath, { silent: true });
          showToast(wsNode.memoryEnabled === false ? '已开启项目记忆与跨对话检索' : '已关闭项目跨对话检索', 'success');
        } catch (err) { showToast(err.message, 'error'); }
      }
    },
    {
      label: '在访达中打开',
      ico: 'folder-open-outline',
      run: async () => {
        try {
          if (chat) await api(chatPath('open-in'), { target: 'finder', path: folderPath });
        } catch (err) { showToast(err.message, 'error'); }
      }
    }
  ];
  if (folderPath !== localWorkspace) {
    actions.push({
      label: '从列表移除（保留本地文件）',
      ico: 'close-outline',
      danger: true,
      run: async () => {
        await api('workspaces', { path: folderPath }, 'DELETE');
        workspaces = workspaces.filter(w => w.path !== folderPath);
        if (activeProjectHubPath === folderPath) {
          activeProjectHubPath = null;
          activeProjectHubData = null;
          updateControls();
        }
        renderSidebar();
        showToast('已移除工作区入口');
      }
    });
  }
  populateMenuItems(menu, actions);
  if (anchorBtn) {
    openPopover(menu, anchorBtn, { align: 'left', prefer: 'down' });
  } else {
    positionMenuAtCursor(menu, e);
  }
}

// --- ChatGPT-Style Project Hub / Overview ---
let projectHubSearchTimer = 0;

async function openProjectHub(folderPath, { silent = false } = {}) {
  if (!folderPath || folderPath === localWorkspace) return;
  const changedFolder = activeProjectHubPath !== folderPath;
  activeProjectHubPath = folderPath;
  if (changedFolder) {
    projectHubSearchQuery = '';
    projectHubSearchResults = null;
  }
  collapsedWorkspaces.delete(folderPath);
  persistLayoutPrefs();
  if (frame.classList.contains('is-drawer')) toggleSidebar(true);

  if (!silent) {
    voice.onViewChanged?.();
    updateControls();
    renderSidebar();
  }

  try {
    const data = await (await api('projects/overview?path=' + encodeURIComponent(folderPath))).json();
    if (activeProjectHubPath !== folderPath) return;
    activeProjectHubData = data;
    $('#chat-title').textContent = data.folder?.title || basenameOf(folderPath);
    $('#folder-label').textContent = data.folder?.title || basenameOf(folderPath);
    $('#header-workspace-chip').title = folderPath;
    renderProjectHub();
    updateControls();
  } catch (err) {
    if (!silent) showToast(err.message, 'error');
  }
}

function renderProjectHub() {
  const host = $('#project-hub');
  if (!host) return;
  if (!activeProjectHubPath || !activeProjectHubData) {
    host.replaceChildren();
    return;
  }
  const data = activeProjectHubData;
  const folder = data.folder || { path: activeProjectHubPath, title: basenameOf(activeProjectHubPath), color: 'blue', memoryEnabled: true };
  const colorHex = PROJECT_COLOR_MAP.get(folder.color) || '#3b82f6';

  const wrap = domEl('div', 'project-hub-inner');

  // 1. Breadcrumbs (for nested folders!)
  if (Array.isArray(data.breadcrumbs) && data.breadcrumbs.length > 1) {
    const crumbs = domEl('nav', 'project-breadcrumbs');
    crumbs.setAttribute('aria-label', '项目路径');
    data.breadcrumbs.forEach((b, idx) => {
      if (idx > 0) crumbs.append(domEl('span', 'project-crumb-sep', '/'));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'project-crumb-btn' + (idx === data.breadcrumbs.length - 1 ? ' is-current' : '');
      btn.textContent = b.title;
      btn.onclick = () => {
        if (b.path !== activeProjectHubPath) void openProjectHub(b.path);
      };
      crumbs.append(btn);
    });
    wrap.append(crumbs);
  }

  // 2. Hero Header (ChatGPT Project style)
  const header = domEl('div', 'project-hub-header');
  const titleRow = domEl('div', 'project-hub-title-row');
  const badge = domEl('span', 'project-hub-icon-badge');
  badge.style.setProperty('--proj-color', colorHex);
  badge.append(icon('folder-open', { size: 22 }));

  const titleCol = domEl('div', 'project-hub-title-col');
  const h1 = domEl('h1', 'project-hub-title', folder.title);
  const subRow = domEl('div', 'project-hub-sub');
  const stats = data.stats || {};
  subRow.append(
    domEl('span', 'project-hub-stat', `${stats.totalChats || 0} 条对话`),
    domEl('span', 'project-hub-dot', '·'),
    domEl('span', 'project-hub-stat', `${stats.subfolderCount || 0} 个子文件夹`),
    domEl('span', 'project-hub-dot', '·'),
    domEl('span', 'project-hub-stat', `已索引 ${stats.indexedMessages || 0} 条交流消息`)
  );
  titleCol.append(h1, subRow);
  titleRow.append(badge, titleCol);

  const headActions = domEl('div', 'project-hub-actions');
  const memBtn = document.createElement('button');
  memBtn.type = 'button';
  memBtn.className = 'pill-btn project-mem-pill' + (folder.memoryEnabled !== false ? ' is-on' : '');
  memBtn.title = '开启后，本项目及子文件夹内的对话可相互检索上下文';
  memBtn.append(icon('sparkle', { size: 13 }), domEl('span', '', folder.memoryEnabled !== false ? '项目记忆已开启' : '项目记忆已关闭'));
  memBtn.onclick = async () => {
    try {
      await api('projects/meta', { path: folder.path, memoryEnabled: folder.memoryEnabled === false });
      await loadWorkspacesList();
      renderSidebar();
      await openProjectHub(folder.path, { silent: true });
      showToast(folder.memoryEnabled === false ? '已开启项目内跨对话检索' : '已关闭项目内跨对话检索', 'success');
    } catch (err) { showToast(err.message, 'error'); }
  };

  const cardsBtn = document.createElement('button');
  cardsBtn.type = 'button';
  cardsBtn.className = 'pill-btn';
  cardsBtn.append(icon('layers-outline', { size: 14 }), domEl('span', '', '记忆卡片'));
  cardsBtn.onclick = () => void openMemoryCardsDialog(folder.path);

  const inboxCount = Number(stats?.inboxCount) || 0;
  const pendingArchivedCount = Number(stats?.pendingArchivedCount) || 0;
  const tidyPendingTotal = inboxCount + pendingArchivedCount;
  const tidyHeat = tidyPendingTotal >= 12 ? 'overheat' : tidyPendingTotal >= 6 ? 'hot' : tidyPendingTotal >= 1 ? 'warm' : 'calm';
  const tidyBtn = document.createElement('button');
  tidyBtn.type = 'button';
  tidyBtn.className = `pill-btn parking-pill-btn is-heat-${tidyHeat}`;
  tidyBtn.title = `待整理：_inbox/ ${inboxCount} 项 + 新归档待过目对话 ${pendingArchivedCount} 条（固定 3 桶归位、更新 _INDEX.md 并按需同步父级契约）`;
  tidyBtn.append(
    createParkingSprite(tidyHeat),
    domEl('span', '', tidyPendingTotal > 0 ? `整理停车场 (${tidyPendingTotal})` : '整理停车场')
  );
  tidyBtn.onclick = () => {
    rightbar.openParking(folder.path, folder.title || basenameOf(folder.path));
  };

  const newSubBtn = document.createElement('button');
  newSubBtn.type = 'button';
  newSubBtn.className = 'pill-btn';
  newSubBtn.append(icon('project-add-outline', { size: 14 }), domEl('span', '', '新建子文件夹'));
  newSubBtn.onclick = () => openCreateProjectDialog(folder.path);

  const newChatBtn = document.createElement('button');
  newChatBtn.type = 'button';
  newChatBtn.className = 'pill-btn is-primary';
  newChatBtn.append(icon('new-chat-outline', { size: 14 }), domEl('span', '', '新建对话'));
  newChatBtn.onclick = () => {
    activeProjectHubPath = null;
    void createChat(folder.path);
  };

  headActions.append(memBtn, cardsBtn, tidyBtn, newSubBtn, newChatBtn);
  header.append(titleRow, headActions);
  wrap.append(header);

  // 3. Project-scoped Search Bar (检索本项目及子文件夹内的对话与交流)
  const searchBar = domEl('div', 'project-hub-search');
  const searchLead = domEl('span', 'project-hub-search-ico');
  searchLead.append(icon('search-outline', { size: 15 }));
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'project-hub-search-input';
  searchInput.placeholder = `检索「${folder.title}」及子文件夹内的所有对话与交流…`;
  searchInput.value = projectHubSearchQuery;

  const scopeToggle = document.createElement('label');
  scopeToggle.className = 'project-hub-scope-toggle';
  const scopeCheck = document.createElement('input');
  scopeCheck.type = 'checkbox';
  scopeCheck.checked = projectHubIncludeSubfolders;
  scopeCheck.onchange = () => {
    projectHubIncludeSubfolders = scopeCheck.checked;
    if (projectHubSearchQuery) runProjectHubSearch(folder.path, projectHubSearchQuery);
  };
  scopeToggle.append(scopeCheck, domEl('span', '', '含子文件夹'));

  searchInput.oninput = () => {
    const q = searchInput.value.trim();
    projectHubSearchQuery = q;
    clearTimeout(projectHubSearchTimer);
    if (!q) {
      projectHubSearchResults = null;
      renderProjectHubResultsSection(folder);
      return;
    }
    projectHubSearchTimer = setTimeout(() => {
      void runProjectHubSearch(folder.path, q);
    }, 200);
  };
  searchBar.append(searchLead, searchInput, scopeToggle);
  wrap.append(searchBar);

  // 4. Info Cards Row: Project Instructions + Subfolders + Files
  const cardsGrid = domEl('div', 'project-hub-cards');

  // Card A: Project Instructions (AGENTS.md)
  const rulesCard = domEl('div', 'project-hub-card');
  const rulesHead = domEl('div', 'project-hub-card-head');
  const rulesTitle = domEl('div', 'project-hub-card-title');
  rulesTitle.append(icon('edit-outline', { size: 14 }), domEl('span', '', '项目指令 (AGENTS.md)'));
  const editRulesBtn = document.createElement('button');
  editRulesBtn.type = 'button';
  editRulesBtn.className = 'project-hub-card-action';
  editRulesBtn.textContent = '编辑';
  editRulesBtn.onclick = () => void openProjectRulesDialog(folder.path);
  rulesHead.append(rulesTitle, editRulesBtn);
  const rulesBody = domEl('div', 'project-hub-card-body');
  const rulesPreview = (data.rules || '').trim();
  rulesBody.textContent = rulesPreview ? rulesPreview.slice(0, 220) + (rulesPreview.length > 220 ? '…' : '') : '尚未设置项目指令，点击编辑添加专属约束或背景。';
  rulesCard.append(rulesHead, rulesBody);
  if (Array.isArray(data.inheritedRules) && data.inheritedRules.length) {
    const inh = domEl('div', 'project-hub-inherited', `已自动继承 ${data.inheritedRules.length} 层上级项目规则`);
    rulesCard.append(inh);
  }

  // Card B: Subfolders (Nested folders)
  const subCard = domEl('div', 'project-hub-card');
  const subHead = domEl('div', 'project-hub-card-head');
  const subTitle = domEl('div', 'project-hub-card-title');
  subTitle.append(icon('folder-open', { size: 14 }), domEl('span', '', `子文件夹 (${(data.subfolders || []).length})`));
  const addSubMini = document.createElement('button');
  addSubMini.type = 'button';
  addSubMini.className = 'project-hub-card-action';
  addSubMini.textContent = '+ 新建';
  addSubMini.onclick = () => openCreateProjectDialog(folder.path);
  subHead.append(subTitle, addSubMini);
  const subBody = domEl('div', 'project-hub-subfolders');
  if (data.subfolders && data.subfolders.length) {
    for (const sf of data.subfolders) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'project-subfolder-chip';
      const fIco = icon('folder-open', { size: 14 });
      fIco.style.color = PROJECT_COLOR_MAP.get(sf.color || folder.color) || colorHex;
      const metaText = sf.subfolderCount > 0 ? `${sf.chatCount} 对话 · ${sf.subfolderCount} 子夹` : `${sf.chatCount} 对话`;
      chip.append(fIco, domEl('span', 'project-subfolder-name', sf.title), domEl('span', 'project-subfolder-count', metaText));
      chip.onclick = () => void openProjectHub(sf.path);
      subBody.append(chip);
    }
  } else {
    subBody.append(domEl('div', 'project-hub-empty-inline', '可在当前项目内继续创建子文件夹，实现多层级分类管理。'));
  }
  subCard.append(subHead, subBody);

  cardsGrid.append(rulesCard, subCard);
  wrap.append(cardsGrid);

  // 5. Conversations / Search Results List container
  const listSection = domEl('div', 'project-hub-list-section');
  listSection.id = 'project-hub-list-section';
  wrap.append(listSection);

  host.replaceChildren(wrap);
  renderProjectHubResultsSection(folder);
}

async function runProjectHubSearch(folderPath, q) {
  try {
    const url = `chats/search?q=${encodeURIComponent(q)}&scope=${encodeURIComponent(folderPath)}&includeSubfolders=${projectHubIncludeSubfolders ? '1' : '0'}`;
    const res = await (await api(url)).json();
    if (activeProjectHubPath !== folderPath || projectHubSearchQuery !== q) return;
    projectHubSearchResults = res;
    renderProjectHubResultsSection(activeProjectHubData?.folder || { path: folderPath, title: basenameOf(folderPath) });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderProjectHubResultsSection(folder) {
  const sec = $('#project-hub-list-section');
  if (!sec) return;
  sec.replaceChildren();

  if (projectHubSearchQuery && projectHubSearchResults) {
    const hits = projectHubSearchResults.results || [];
    const folderHits = projectHubSearchResults.folders || [];
    sec.append(domEl('div', 'project-hub-section-title', `检索结果 · 共匹配 ${hits.length} 条对话` + (folderHits.length ? ` / ${folderHits.length} 个子文件夹` : '')));

    if (folderHits.length) {
      const fWrap = domEl('div', 'project-hub-subfolders');
      for (const fh of folderHits) {
        if (fh.path === folder.path) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'project-subfolder-chip';
        const fIco = icon('folder-open', { size: 14 });
        fIco.style.color = PROJECT_COLOR_MAP.get(fh.color) || '#3b82f6';
        btn.append(fIco, domEl('span', 'project-subfolder-name', fh.folderLabel || fh.title));
        btn.onclick = () => void openProjectHub(fh.path);
        fWrap.append(btn);
      }
      if (fWrap.children.length) sec.append(fWrap);
    }

    if (!hits.length) {
      sec.append(domEl('div', 'project-hub-empty', `在「${folder.title}」中未找到包含「${projectHubSearchQuery}」的对话或交流记录。`));
      return;
    }

    const list = domEl('div', 'project-hub-chat-list');
    for (const item of hits) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'project-hub-chat-row';
      bindChatDragSource(row, item, { allowButtonDrag: true });
      const top = domEl('div', 'project-hub-chat-top');
      top.append(
        icon('new-chat-outline', { size: 15 }),
        domEl('span', 'project-hub-chat-title', item.title || '新对话'),
        domEl('span', 'project-hub-chat-badge', item.folderLabel || basenameOf(item.cwd)),
        domEl('span', 'project-hub-chat-time', formatShortTime(item.updatedAt))
      );
      row.append(top);
      if (item.snippet) {
        row.append(domEl('div', 'project-hub-chat-preview', item.snippet));
      }
      row.onclick = () => {
        const full = chats.find(c => c.id === item.id);
        if (full) void openChatItem(full);
        else void openLinkedChat(item.id);
      };
      list.append(row);
    }
    sec.append(list);
    return;
  }

  // Default: list conversations in this folder
  const directChats = activeProjectHubData?.chats || [];
  const archivedInSubtree = activeProjectHubData?.archivedChats || [];
  sec.append(domEl('div', 'project-hub-section-title', `本目录对话 (${directChats.length})`));
  if (!directChats.length) {
    sec.append(domEl('div', 'project-hub-empty', '当前文件夹还没有活跃对话，在下方输入框直接发消息即可开始。'));
  } else {
    const list = domEl('div', 'project-hub-chat-list');
    for (const item of directChats) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'project-hub-chat-row';
      bindChatDragSource(row, item, { allowButtonDrag: true });
      attachRowColorTag(row, item.colorTag);
      const top = domEl('div', 'project-hub-chat-top');
      const leadIco = item.pinned
        ? globalPinIcon({ size: 15, filled: true, className: 'row-pin-global' })
        : item.projectPinned
          ? projectPinIcon({ size: 15, filled: true, className: 'row-pin-project' })
          : icon('new-chat-outline', { size: 15 });
      top.append(
        leadIco,
        domEl('span', 'project-hub-chat-title', item.title || '新对话'),
        ...(item.pinned ? [domEl('span', 'project-hub-chat-badge', '全局置顶')] : item.projectPinned ? [domEl('span', 'project-hub-chat-badge', '项目置顶')] : []),
        domEl('span', 'project-hub-chat-time', formatShortTime(item.updatedAt))
      );
      row.append(top);
      if (item.lastPreview) {
        row.append(domEl('div', 'project-hub-chat-preview', item.lastPreview));
      }
      row.onclick = () => {
        const full = chats.find(c => c.id === item.id);
        if (full) void openChatItem(full);
        else void openLinkedChat(item.id);
      };
      row.oncontextmenu = (e) => {
        const full = chats.find(c => c.id === item.id) || item;
        e.preventDefault();
        showSessionMenu(e, full);
      };
      list.append(row);
    }
    sec.append(list);
  }

  // Folder-scoped archived conversations (includes nested subfolders with subfolder badge)
  if (archivedInSubtree.length) {
    const archDetails = document.createElement('details');
    archDetails.className = 'project-hub-archived-details';
    const summary = document.createElement('summary');
    summary.className = 'project-hub-archived-summary';
    summary.append(
      icon('archive-outline', { size: 14 }),
      domEl('span', '', `本项目已归档对话 (${archivedInSubtree.length})`),
      domEl('small', 'project-hub-archived-hint', '含子文件夹归档 · 点击展开查看或恢复')
    );
    archDetails.append(summary);

    const archList = domEl('div', 'project-hub-chat-list is-archived');
    for (const item of archivedInSubtree) {
      const row = domEl('div', 'project-hub-arch-row');
      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'project-hub-arch-main';
      bindChatDragSource(mainBtn, item, { allowButtonDrag: true });
      const top = domEl('div', 'project-hub-chat-top');
      top.append(
        icon('archive-outline', { size: 14 }),
        domEl('span', 'project-hub-chat-title', item.title || '新对话')
      );
      if (item.subfolderRel) {
        top.append(domEl('span', 'project-hub-chat-badge', item.subfolderRel));
      }
      top.append(domEl('span', 'project-hub-chat-time', formatShortTime(item.updatedAt)));
      mainBtn.append(top);
      mainBtn.onclick = () => {
        const full = chats.find(c => c.id === item.id);
        if (full) void openChatItem(full);
        else void openLinkedChat(item.id);
      };

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'data-arch-op-btn';
      restoreBtn.title = '恢复到原文件夹活跃列表';
      restoreBtn.append(icon('unarchive-outline', { size: 13 }), domEl('span', '', '恢复'));
      restoreBtn.onclick = async () => {
        const target = chats.find(c => c.id === item.id) || item;
        await updateFlags(target, { archived: false });
        if (activeProjectHubPath) await openProjectHub(activeProjectHubPath, { silent: true });
      };

      row.append(mainBtn, restoreBtn);
      archList.append(row);
    }
    archDetails.append(archList);
    sec.append(archDetails);
  }
}

// --- Sidebar Rendering (ChatGPT-Style Partitioned Projects Tree + Chats + Content Search) ---
// --- Sidebar Drag & Drop State (Chat / Folder / Partition) ---
let sidebarDrag = null;
let sidebarDragExpandTimer = 0;

function clearSidebarDropIndicators() {
  clearTimeout(sidebarDragExpandTimer);
  sidebarDragExpandTimer = 0;
  for (const el of document.querySelectorAll('.is-drop-into, .is-drop-before, .is-drop-after, .is-dragging')) {
    el.classList.remove('is-drop-into', 'is-drop-before', 'is-drop-after', 'is-dragging');
  }
}

function isSameOrDescendantPath(candidate, ancestor) {
  if (!candidate || !ancestor) return false;
  if (candidate === ancestor) return true;
  const norm = ancestor.endsWith('/') ? ancestor : ancestor + '/';
  return candidate.startsWith(norm);
}

async function moveChatByDrag(chatId, targetCwd, { unpin = false } = {}) {
  const item = chats.find(c => c.id === chatId);
  if (!item) return;
  try {
    let changed = false;
    if ((item.cwd || localWorkspace) !== targetCwd) {
      await api(`chats/${item.id}/move`, { cwd: targetCwd });
      changed = true;
    }
    if (unpin && item.pinned) {
      await api(`chats/${item.id}/flags`, { pinned: false });
      changed = true;
    }
    if (!changed) return;
    await refreshChatsList();
    const targetName = targetCwd === localWorkspace ? '独立对话' : basenameOf(targetCwd);
    showToast(`已将「${item.title || '新对话'}」移动到「${targetName}」`, 'success');
  } catch (err) {
    showToast(err.message || '移动对话失败', 'error');
  }
}

async function moveProjectFolderByDrag(sourcePath, targetParentPath) {
  try {
    const res = await (await api('projects/move', { sourcePath, targetParentPath })).json();
    if (activeProjectHubPath && isSameOrDescendantPath(activeProjectHubPath, sourcePath)) {
      activeProjectHubPath = activeProjectHubPath === sourcePath
        ? res.newPath
        : res.newPath + activeProjectHubPath.slice(sourcePath.length);
    }
    await refreshChatsList();
    const targetLabel = targetParentPath ? basenameOf(targetParentPath) : '顶级项目';
    const warn = res?.scaffold?.depthWarning ? `（${res.scaffold.depthWarning}）` : '';
    showToast(`已将文件夹「${basenameOf(sourcePath)}」移动到「${targetLabel}」${warn}`, 'success');
  } catch (err) {
    showToast(err.message || '移动文件夹失败', 'error');
  }
}

function reorderProjectsInParent(parentKey, sourcePath, targetPath, position) {
  const siblings = [...(document.querySelectorAll(`.ws-row[data-parent-key="${CSS.escape(parentKey)}"]`))].map(el => el.dataset.folderPath).filter(Boolean);
  const baseOrder = Array.isArray(prefs.projectOrder?.[parentKey]) && prefs.projectOrder[parentKey].length
    ? [...new Set([...prefs.projectOrder[parentKey], ...siblings])]
    : siblings;
  const filtered = baseOrder.filter(p => p !== sourcePath);
  const idx = filtered.indexOf(targetPath);
  if (idx === -1) return;
  filtered.splice(position === 'after' ? idx + 1 : idx, 0, sourcePath);
  const nextMap = { ...(prefs.projectOrder || {}), [parentKey]: filtered };
  void savePreferences({ projectOrder: nextMap });
  renderSidebar();
}

let editingPartitionId = null;

function getCustomPartitions() {
  return Array.isArray(prefs.customPartitions)
    ? prefs.customPartitions.filter(p => p && typeof p.id === 'string' && p.id && typeof p.name === 'string' && p.name.trim())
    : [];
}

function getEffectivePartitionOrder() {
  const customIds = getCustomPartitions().map(p => p.id);
  const allIds = ['pinned', 'projects', ...customIds, 'chats'];
  const validSet = new Set(allIds);
  const cur = Array.isArray(prefs.partitionOrder) ? prefs.partitionOrder.filter(k => validSet.has(k)) : [];
  return [...new Set([...cur, ...allIds])];
}

function openPartitionDialog(partitionId = null) {
  editingPartitionId = partitionId || null;
  const existing = editingPartitionId ? getCustomPartitions().find(p => p.id === editingPartitionId) : null;
  $('#partition-dialog-title').textContent = existing ? '重命名分区' : '新建分区';
  $('#submit-partition').textContent = existing ? '保存' : '创建分区';
  $('#partition-name-input').value = existing ? existing.name : '';
  $('#partition-dialog').showModal();
  setTimeout(() => {
    const inp = $('#partition-name-input');
    inp.focus();
    inp.select();
  }, 20);
}

function saveCustomPartition(name, editId = null) {
  const trimmed = String(name || '').trim().slice(0, 40);
  if (!trimmed) return;
  const list = getCustomPartitions();
  if (editId) {
    const next = list.map(p => p.id === editId ? { ...p, name: trimmed } : p);
    void savePreferences({ customPartitions: next });
    renderSidebar();
    return;
  }
  const id = 'sec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  const nextList = [...list, { id, name: trimmed }];
  const curOrder = getEffectivePartitionOrder();
  const projIdx = curOrder.indexOf('projects');
  const nextOrder = [...curOrder];
  if (projIdx !== -1) nextOrder.splice(projIdx + 1, 0, id);
  else nextOrder.push(id);
  void savePreferences({ customPartitions: nextList, partitionOrder: nextOrder });
  renderSidebar();
}

function deleteCustomPartition(partitionId) {
  if (!partitionId) return;
  const nextList = getCustomPartitions().filter(p => p.id !== partitionId);
  const nextOrder = getEffectivePartitionOrder().filter(k => k !== partitionId);
  const nextFolderMap = { ...(prefs.folderPartitionMap || {}) };
  for (const [k, v] of Object.entries(nextFolderMap)) {
    if (v === partitionId) delete nextFolderMap[k];
  }
  const nextChatMap = { ...(prefs.chatPartitionMap || {}) };
  for (const [k, v] of Object.entries(nextChatMap)) {
    if (v === partitionId) delete nextChatMap[k];
  }
  void savePreferences({
    customPartitions: nextList,
    partitionOrder: nextOrder,
    folderPartitionMap: nextFolderMap,
    chatPartitionMap: nextChatMap
  });
  renderSidebar();
}

function assignFolderToPartition(folderPath, partitionId) {
  if (!folderPath) return;
  const nextMap = { ...(prefs.folderPartitionMap || {}) };
  if (partitionId) nextMap[folderPath] = partitionId;
  else delete nextMap[folderPath];
  void savePreferences({ folderPartitionMap: nextMap });
  renderSidebar();
}

function assignChatToPartition(chatId, partitionId) {
  if (!chatId) return;
  const nextMap = { ...(prefs.chatPartitionMap || {}) };
  if (partitionId) nextMap[chatId] = partitionId;
  else delete nextMap[chatId];
  void savePreferences({ chatPartitionMap: nextMap });
  renderSidebar();
}

function openPartitionMenu(e, partition, anchorBtn) {
  const menu = $('#project-menu');
  const actions = [
    {
      label: '在此新建项目文件夹…',
      ico: 'project-add-outline',
      run: () => openCreateProjectDialog(null, partition.id)
    },
    {
      label: '重命名分区',
      ico: 'edit-outline',
      run: () => openPartitionDialog(partition.id)
    },
    {
      label: '删除分区（内容将保留）',
      ico: 'trash-outline',
      danger: true,
      run: () => deleteCustomPartition(partition.id)
    }
  ];
  populateMenuItems(menu, actions);
  if (anchorBtn) {
    openPopover(menu, anchorBtn, { align: 'left', prefer: 'down' });
  } else {
    positionMenuAtCursor(menu, e);
  }
}

function reorderPartitions(sourceId, targetId, position) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const cur = getEffectivePartitionOrder();
  const filtered = cur.filter(k => k !== sourceId);
  const idx = filtered.indexOf(targetId);
  if (idx === -1) return;
  filtered.splice(position === 'after' ? idx + 1 : idx, 0, sourceId);
  void savePreferences({ partitionOrder: filtered });
  renderSidebar();
}

function bindPartitionDrag(sectionEl, handleEl, partitionId) {
  sectionEl.dataset.partitionId = partitionId;
  handleEl.draggable = true;
  handleEl.addEventListener('dragstart', (e) => {
    if (e.target.closest('button')) { e.preventDefault(); return; }
    sidebarDrag = { kind: 'partition', partitionId };
    sectionEl.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', 'partition:' + partitionId); } catch {}
  });
  handleEl.addEventListener('dragend', () => {
    sidebarDrag = null;
    clearSidebarDropIndicators();
  });
  sectionEl.addEventListener('dragover', (e) => {
    if (!sidebarDrag || sidebarDrag.kind !== 'partition' || sidebarDrag.partitionId === partitionId) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = sectionEl.getBoundingClientRect();
    const pos = (e.clientY - rect.top) < rect.height / 2 ? 'before' : 'after';
    sectionEl.classList.toggle('is-drop-before', pos === 'before');
    sectionEl.classList.toggle('is-drop-after', pos === 'after');
  });
  sectionEl.addEventListener('dragleave', (e) => {
    if (!sectionEl.contains(e.relatedTarget)) {
      sectionEl.classList.remove('is-drop-before', 'is-drop-after');
    }
  });
  sectionEl.addEventListener('drop', (e) => {
    if (!sidebarDrag || sidebarDrag.kind !== 'partition' || sidebarDrag.partitionId === partitionId) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = sectionEl.getBoundingClientRect();
    const pos = (e.clientY - rect.top) < rect.height / 2 ? 'before' : 'after';
    const srcId = sidebarDrag.partitionId;
    sidebarDrag = null;
    clearSidebarDropIndicators();
    reorderPartitions(srcId, partitionId, pos);
  });
}

function renderSidebar() {
  if (activeProjectHubPath) {
    const hubWs = workspaces.find(w => w.path === activeProjectHubPath);
    const hubName = hubWs?.title || basenameOf(activeProjectHubPath);
    $('#chat-title').textContent = hubName;
    $('#chat-title').title = activeProjectHubPath;
    $('#folder-label').textContent = hubName;
    $('#header-workspace-chip').title = activeProjectHubPath;
  } else {
    $('#chat-title').textContent = chat?.title || '新对话';
    $('#chat-title').title = formatChatTitleTooltip(chat, { forHeader: true });
    const cwdName = basenameOf(chat?.cwd);
    $('#folder-label').textContent = cwdName;
    $('#header-workspace-chip').title = chat?.cwd || '';
    $('#hero-ws-label').textContent = cwdName;
    $('#hero-ws-icon').replaceChildren(icon(chat?.cwd ? 'folder-open' : 'folder-close', { size: 15 }));
  }

  const nav = $('#sessions');
  nav.replaceChildren();

  $('#workspace-section-label').textContent = prefs.groupBy === 'flat' ? '全部会话' : '项目与对话';

  const viewOptionsBtn = $('#view-options-btn');
  if (viewOptionsBtn) {
    if (activeColorFilter && CHAT_COLOR_LABEL_MAP.has(activeColorFilter)) {
      viewOptionsBtn.dataset.colorTag = activeColorFilter;
      viewOptionsBtn.classList.add('is-color-filtered');
      viewOptionsBtn.title = `视图选项（正在筛选：${CHAT_COLOR_LABEL_MAP.get(activeColorFilter)}）`;
    } else {
      delete viewOptionsBtn.dataset.colorTag;
      viewOptionsBtn.classList.remove('is-color-filtered');
      viewOptionsBtn.title = '视图选项';
    }
  }

  // If searching with server content results
  if (searchResults !== null) {
    if (!searchResults.length && !searchFolders.length) {
      nav.replaceChildren(domEl('div', 'sidebar-empty', '无匹配项目或会话'));
      return;
    }
    if (searchFolders.length) {
      nav.append(domEl('div', 'sidebar-partition-label', '匹配的项目 / 文件夹'));
      for (const f of searchFolders) {
        const fBtn = document.createElement('button');
        fBtn.type = 'button';
        fBtn.className = 'search-result-row is-folder';
        const head = domEl('div', 'search-result-head');
        const fIco = icon('folder-open', { size: 14 });
        fIco.style.color = PROJECT_COLOR_MAP.get(f.color) || '#3b82f6';
        head.append(fIco, domEl('span', 'search-result-title', f.folderLabel || f.title));
        fBtn.append(head);
        fBtn.onclick = () => {
          closeSearch();
          void openProjectHub(f.path);
        };
        nav.append(fBtn);
      }
    }
    if (searchResults.length) {
      if (searchFolders.length) nav.append(domEl('div', 'sidebar-partition-label', '匹配的对话与交流'));
      for (const item of searchResults) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-result-row';
        btn.setAttribute('aria-current', String(!activeProjectHubPath && item.id === chat?.id));
        const head = document.createElement('div');
        head.className = 'search-result-head';
        head.append(icon('new-chat-outline', { size: 14 }));
        const t = document.createElement('span');
        t.className = 'search-result-title';
        t.textContent = item.title || '新对话';
        head.append(t);

        const meta = document.createElement('div');
        meta.className = 'search-result-meta';
        const ws = document.createElement('span');
        ws.className = 'search-result-ws';
        ws.textContent = item.folderLabel || basenameOf(item.cwd);
        meta.append(ws);
        if (item.snippet) {
          const sn = document.createElement('span');
          sn.className = 'search-result-snippet';
          sn.textContent = item.snippet;
          meta.append(sn);
        }
        btn.append(head, meta);
        btn.onclick = () => {
          const full = chats.find(c => c.id === item.id);
          if (full) void openChatItem(full);
          else void openLinkedChat(item.id);
        };
        nav.append(btn);
      }
    }
    return;
  }

  // Active Color Tag Filter (Apple Finder Tag style: show all matching non-archived chats across all projects)
  if (activeColorFilter && CHAT_COLOR_LABEL_MAP.has(activeColorFilter)) {
    const colorLabel = CHAT_COLOR_LABEL_MAP.get(activeColorFilter);
    const filtered = chats.filter(c => !c.archived && c.colorTag === activeColorFilter);
    filtered.sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (!!a.projectPinned !== !!b.projectPinned) return a.projectPinned ? -1 : 1;
      if (prefs.orderBy === 'updated') return (b.updatedAt || 0) - (a.updatedAt || 0);
      return 0;
    });

    const filterBar = domEl('div', 'sidebar-color-filter-bar');
    filterBar.dataset.colorTag = activeColorFilter;
    const dot = domEl('span', 'sidebar-color-filter-dot' + (activeColorFilter === CHAT_COLOR_AURORA.id ? ' is-aurora' : ''));
    dot.setAttribute('aria-hidden', 'true');
    const lbl = domEl('span', 'sidebar-color-filter-label', `${colorLabel}标签`);
    const cnt = domEl('span', 'sidebar-color-filter-count', String(filtered.length));
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'sidebar-color-filter-clear';
    clearBtn.title = '退出颜色筛选';
    clearBtn.setAttribute('aria-label', '退出颜色筛选');
    clearBtn.append(icon('close-outline', { size: 12 }));
    clearBtn.onclick = () => {
      activeColorFilter = '';
      renderSidebar();
    };
    filterBar.append(dot, lbl, cnt, clearBtn);
    nav.append(filterBar);

    if (!filtered.length) {
      nav.append(domEl('div', 'sidebar-empty', `暂无「${colorLabel}」标签的活跃对话（已排除归档）`));
      return;
    }
    appendSessionTree(nav, filtered, 0);
    return;
  }

  // Filter by archive preference
  let list = chats.filter((c) => {
    if (isHiddenInSidebar(c)) return false;
    if (prefs.archiveFilter === 'only') return !!c.archived;
    if (prefs.archiveFilter === 'all') return true;
    return !c.archived;
  });

  // Order: global pinned first, then project-scoped pinned, then updatedAt or manual
  list.sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    if (!!a.projectPinned !== !!b.projectPinned) return a.projectPinned ? -1 : 1;
    if (prefs.orderBy === 'updated') return (b.updatedAt || 0) - (a.updatedAt || 0);
    return 0;
  });

  if (prefs.groupBy === 'flat') {
    if (!list.length) {
      nav.replaceChildren(domEl('div', 'sidebar-empty', prefs.archiveFilter === 'only' ? '暂无已归档会话' : '暂无会话'));
      return;
    }
    appendSessionTree(nav, list, 0);
    return;
  }

  // Partitioned layout (ChatGPT style): 1. Pinned -> 2. Projects (Recursive Folder Tree) -> 3. Standalone Chats (Default Workspace)
  const pinnedChats = list.filter(c => c.pinned);
  const unpinnedChats = list.filter(c => !c.pinned);

  const customPartitions = getCustomPartitions();
  const customPartitionIds = new Set(customPartitions.map(p => p.id));
  const folderPartitionMap = prefs.folderPartitionMap && typeof prefs.folderPartitionMap === 'object' ? prefs.folderPartitionMap : {};
  const chatPartitionMap = prefs.chatPartitionMap && typeof prefs.chatPartitionMap === 'object' ? prefs.chatPartitionMap : {};

  const customChatsByPartition = new Map(customPartitions.map(p => [p.id, []]));
  const chatsByCwd = new Map();
  for (const item of unpinnedChats) {
    const targetPartId = chatPartitionMap[item.id];
    if (targetPartId && customPartitionIds.has(targetPartId)) {
      customChatsByPartition.get(targetPartId).push(item);
      continue;
    }
    const k = item.cwd || localWorkspace;
    if (!chatsByCwd.has(k)) chatsByCwd.set(k, []);
    chatsByCwd.get(k).push(item);
  }

  // 1. Pinned Partition
  const partitionNodes = {};
  if (pinnedChats.length) {
    const pinGroup = domEl('div', 'ws-group sidebar-partition-block');
    const isCollapsed = collapsedWorkspaces.has('__pinned__');
    const wsBtn = document.createElement('div');
    wsBtn.className = 'ws-row' + (!isCollapsed ? ' is-open' : '');
    wsBtn.setAttribute('role', 'button');
    wsBtn.tabIndex = 0;
    const lead = domEl('span', 'row-slot');
    lead.append(
      globalPinIcon({ size: 14, filled: true, className: 'ws-folder row-pin-global' }),
      icon('chevron-right-outline', { size: 12, className: 'ws-chevron' })
    );
    wsBtn.append(lead, domEl('span', 'row-title', '已置顶'));
    wsBtn.onclick = () => {
      if (collapsedWorkspaces.has('__pinned__')) collapsedWorkspaces.delete('__pinned__');
      else collapsedWorkspaces.add('__pinned__');
      persistLayoutPrefs();
      renderSidebar();
    };
    bindPartitionDrag(pinGroup, wsBtn, 'pinned');
    pinGroup.addEventListener('dragover', (e) => {
      if (sidebarDrag?.kind !== 'chat' || sidebarDrag.pinned) return;
      e.preventDefault();
      e.stopPropagation();
      pinGroup.classList.add('is-drop-into');
    });
    pinGroup.addEventListener('dragleave', (e) => {
      if (!pinGroup.contains(e.relatedTarget)) pinGroup.classList.remove('is-drop-into');
    });
    pinGroup.addEventListener('drop', (e) => {
      if (sidebarDrag?.kind !== 'chat') return;
      e.preventDefault();
      e.stopPropagation();
      const target = chats.find(c => c.id === sidebarDrag.chatId);
      sidebarDrag = null;
      clearSidebarDropIndicators();
      if (target && !target.pinned) void updateFlags(target, { pinned: true });
    });
    pinGroup.append(wsBtn);
    if (!isCollapsed) {
      appendSessionTree(pinGroup, pinnedChats, 1);
    }
    partitionNodes.pinned = pinGroup;
  }

  // 2. Projects Partition (ChatGPT Projects + Nested Sub-folders)
  const projectMap = new Map();
  for (const ws of workspaces) {
    if (!ws?.path || ws.isDefault || ws.path === localWorkspace) continue;
    projectMap.set(ws.path, ws);
  }
  // Ensure any chat cwd outside localWorkspace also appears as a project folder
  for (const cwd of chatsByCwd.keys()) {
    if (cwd && cwd !== localWorkspace && !projectMap.has(cwd)) {
      projectMap.set(cwd, {
        path: cwd,
        title: basenameOf(cwd),
        parentPath: null,
        color: 'blue',
        memoryEnabled: true,
        isProject: true
      });
    }
  }

  const childrenByParent = new Map();
  for (const ws of projectMap.values()) {
    const pKey = (ws.parentPath && projectMap.has(ws.parentPath)) ? ws.parentPath : '__root__';
    if (!childrenByParent.has(pKey)) childrenByParent.set(pKey, []);
    childrenByParent.get(pKey).push(ws);
  }
  for (const [pKey, arr] of childrenByParent.entries()) {
    const customOrder = Array.isArray(prefs.projectOrder?.[pKey]) ? prefs.projectOrder[pKey] : [];
    const orderIdx = new Map(customOrder.map((p, idx) => [p, idx]));
    arr.sort((a, b) => {
      const ia = orderIdx.has(a.path) ? orderIdx.get(a.path) : Number.MAX_SAFE_INTEGER;
      const ib = orderIdx.has(b.path) ? orderIdx.get(b.path) : Number.MAX_SAFE_INTEGER;
      if (ia !== ib) return ia - ib;
      return (a.title || basenameOf(a.path)).localeCompare(b.title || basenameOf(b.path), 'zh-CN');
    });
  }

  const projSection = domEl('div', 'sidebar-partition sidebar-partition-block');
  const projHeader = domEl('div', 'sidebar-partition-head');
  projHeader.append(domEl('span', 'sidebar-partition-label', '项目'));
  const newPartBtn = document.createElement('button');
  newPartBtn.type = 'button';
  newPartBtn.className = 'partition-add-btn';
  newPartBtn.title = '新建分区（用于归类项目文件夹或对话）';
  newPartBtn.append(icon('plus-outline', { size: 12 }), domEl('span', '', '新建分区'));
  newPartBtn.onclick = () => openPartitionDialog(null);
  projHeader.append(newPartBtn);
  bindPartitionDrag(projSection, projHeader, 'projects');
  const canDropFolderToDefaultProjects = () => (
    sidebarDrag?.kind === 'folder' && (
      sidebarDrag.parentPath !== '__root__' ||
      Boolean(folderPartitionMap[sidebarDrag.path])
    )
  );
  projHeader.addEventListener('dragover', (e) => {
    if (canDropFolderToDefaultProjects()) {
      e.preventDefault();
      e.stopPropagation();
      projHeader.classList.add('is-drop-into');
    }
  });
  projHeader.addEventListener('dragleave', (e) => {
    if (!projHeader.contains(e.relatedTarget)) projHeader.classList.remove('is-drop-into');
  });
  projHeader.addEventListener('drop', (e) => {
    if (canDropFolderToDefaultProjects()) {
      e.preventDefault();
      e.stopPropagation();
      const srcPath = sidebarDrag.path;
      const wasNested = sidebarDrag.parentPath !== '__root__';
      sidebarDrag = null;
      clearSidebarDropIndicators();
      assignFolderToPartition(srcPath, null);
      if (wasNested) void moveProjectFolderByDrag(srcPath, '');
    }
  });
  projSection.append(projHeader);

  const allRootProjects = childrenByParent.get('__root__') || [];
  const rootProjects = [];
  const customFoldersByPartition = new Map(customPartitions.map(p => [p.id, []]));
  for (const ws of allRootProjects) {
    const pid = folderPartitionMap[ws.path];
    if (pid && customPartitionIds.has(pid)) {
      customFoldersByPartition.get(pid).push(ws);
    } else {
      rootProjects.push(ws);
    }
  }

  const renderFolderNode = (wsNode, depth) => {
      const groupKey = wsNode.path;
      const groupChats = chatsByCwd.get(groupKey) || [];
      const childFolders = childrenByParent.get(groupKey) || [];
      const isCollapsed = collapsedWorkspaces.has(groupKey);
      const isHubActive = activeProjectHubPath === groupKey;
      const colorHex = PROJECT_COLOR_MAP.get(wsNode.color) || '#3b82f6';

      const groupEl = domEl('div', 'ws-group' + (depth > 0 ? ' is-nested' : ''));
      groupEl.style.setProperty('--depth', String(depth));

      const parentKey = (wsNode.parentPath && projectMap.has(wsNode.parentPath)) ? wsNode.parentPath : '__root__';
      const wsBtn = document.createElement('div');
      wsBtn.className = 'ws-row' + (!isCollapsed ? ' is-open' : '') + (isHubActive ? ' is-hub-active' : '');
      wsBtn.dataset.folderPath = groupKey;
      wsBtn.dataset.parentKey = parentKey;
      wsBtn.draggable = true;
      wsBtn.setAttribute('role', 'button');
      wsBtn.tabIndex = 0;

      wsBtn.addEventListener('dragstart', (e) => {
        if (e.target.closest('button')) { e.preventDefault(); return; }
        e.stopPropagation();
        sidebarDrag = {
          kind: 'folder',
          path: groupKey,
          parentPath: parentKey,
          title: wsNode.title || basenameOf(groupKey)
        };
        wsBtn.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', 'folder:' + groupKey); } catch {}
      });
      wsBtn.addEventListener('dragend', () => {
        sidebarDrag = null;
        clearSidebarDropIndicators();
      });
      wsBtn.addEventListener('dragover', (e) => {
        if (!sidebarDrag) return;
        if (sidebarDrag.kind === 'chat') {
          e.preventDefault();
          e.stopPropagation();
          wsBtn.classList.add('is-drop-into');
          if (isCollapsed && !sidebarDragExpandTimer) {
            sidebarDragExpandTimer = setTimeout(() => {
              sidebarDragExpandTimer = 0;
              if (collapsedWorkspaces.has(groupKey)) {
                collapsedWorkspaces.delete(groupKey);
                persistLayoutPrefs();
                renderSidebar();
              }
            }, 500);
          }
          return;
        }
        if (sidebarDrag.kind === 'folder') {
          if (isSameOrDescendantPath(groupKey, sidebarDrag.path)) return;
          e.preventDefault();
          e.stopPropagation();
          const rect = wsBtn.getBoundingClientRect();
          const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
          const sameParent = sidebarDrag.parentPath === parentKey;
          let mode = 'into';
          if (sameParent && ratio < 0.26) mode = 'before';
          else if (sameParent && ratio > 0.74) mode = 'after';
          wsBtn.classList.toggle('is-drop-before', mode === 'before');
          wsBtn.classList.toggle('is-drop-after', mode === 'after');
          wsBtn.classList.toggle('is-drop-into', mode === 'into');
          if (mode === 'into' && isCollapsed && !sidebarDragExpandTimer) {
            sidebarDragExpandTimer = setTimeout(() => {
              sidebarDragExpandTimer = 0;
              if (collapsedWorkspaces.has(groupKey)) {
                collapsedWorkspaces.delete(groupKey);
                persistLayoutPrefs();
                renderSidebar();
              }
            }, 500);
          }
        }
      });
      wsBtn.addEventListener('dragleave', (e) => {
        if (!wsBtn.contains(e.relatedTarget)) {
          wsBtn.classList.remove('is-drop-into', 'is-drop-before', 'is-drop-after');
          clearTimeout(sidebarDragExpandTimer);
          sidebarDragExpandTimer = 0;
        }
      });
      wsBtn.addEventListener('drop', (e) => {
        if (!sidebarDrag) return;
        if (sidebarDrag.kind === 'chat') {
          e.preventDefault();
          e.stopPropagation();
          const cid = sidebarDrag.chatId;
          sidebarDrag = null;
          clearSidebarDropIndicators();
          if (chatPartitionMap[cid]) assignChatToPartition(cid, null);
          void moveChatByDrag(cid, groupKey);
          return;
        }
        if (sidebarDrag.kind === 'folder') {
          if (isSameOrDescendantPath(groupKey, sidebarDrag.path)) return;
          e.preventDefault();
          e.stopPropagation();
          const rect = wsBtn.getBoundingClientRect();
          const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
          const sameParent = sidebarDrag.parentPath === parentKey;
          const srcPath = sidebarDrag.path;
          sidebarDrag = null;
          clearSidebarDropIndicators();
          if (sameParent && ratio < 0.26) {
            if (parentKey === '__root__') {
              const targetPid = folderPartitionMap[groupKey] || null;
              if ((folderPartitionMap[srcPath] || null) !== targetPid) assignFolderToPartition(srcPath, targetPid);
            }
            reorderProjectsInParent(parentKey, srcPath, groupKey, 'before');
          } else if (sameParent && ratio > 0.74) {
            if (parentKey === '__root__') {
              const targetPid = folderPartitionMap[groupKey] || null;
              if ((folderPartitionMap[srcPath] || null) !== targetPid) assignFolderToPartition(srcPath, targetPid);
            }
            reorderProjectsInParent(parentKey, srcPath, groupKey, 'after');
          } else {
            if (folderPartitionMap[srcPath]) assignFolderToPartition(srcPath, null);
            void moveProjectFolderByDrag(srcPath, groupKey);
          }
        }
      });
      if (depth > 0) {
        wsBtn.style.paddingLeft = `calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + ${depth * 14}px)`;
      }

      const lead = domEl('span', 'row-slot ws-toggle-slot');
      lead.title = isCollapsed ? '展开文件夹' : '收起文件夹';
      const folderIco = icon(isCollapsed ? 'folder-close' : 'folder-open', { size: 15, className: 'ws-folder' });
      folderIco.style.color = colorHex;
      lead.append(folderIco, icon('chevron-right-outline', { size: 12, className: 'ws-chevron' }));
      lead.onclick = (e) => {
        e.stopPropagation();
        if (collapsedWorkspaces.has(groupKey)) collapsedWorkspaces.delete(groupKey);
        else collapsedWorkspaces.add(groupKey);
        persistLayoutPrefs();
        renderSidebar();
      };

      const title = domEl('span', 'row-title', wsNode.title || basenameOf(groupKey));
      title.title = groupKey;

      const actions = domEl('span', 'row-actions');
      const newSubBtn = document.createElement('button');
      newSubBtn.type = 'button';
      newSubBtn.className = 'row-mini-btn';
      newSubBtn.title = '在此新建子文件夹';
      newSubBtn.append(icon('project-add-outline', { size: 13 }));
      newSubBtn.onclick = (e) => {
        e.stopPropagation();
        openCreateProjectDialog(groupKey);
      };

      const newInWs = document.createElement('button');
      newInWs.type = 'button';
      newInWs.className = 'row-mini-btn';
      newInWs.title = '在此新建对话';
      newInWs.append(icon('new-chat-outline', { size: 13 }));
      newInWs.onclick = (e) => {
        e.stopPropagation();
        activeProjectHubPath = null;
        void createChat(groupKey);
      };

      const moreWs = document.createElement('button');
      moreWs.type = 'button';
      moreWs.className = 'row-mini-btn';
      moreWs.title = '项目更多操作';
      moreWs.append(icon('ellipsis-outline', { size: 13 }));
      moreWs.onclick = (e) => {
        e.stopPropagation();
        showProjectMenu(e, wsNode, moreWs);
      };

      actions.append(newSubBtn, newInWs, moreWs);
      wsBtn.append(lead, title, actions);

      wsBtn.onclick = (e) => {
        if (e.target.closest('button')) return;
        if (collapsedWorkspaces.has(groupKey)) collapsedWorkspaces.delete(groupKey);
        else collapsedWorkspaces.add(groupKey);
        persistLayoutPrefs();
        renderSidebar();
      };
      wsBtn.oncontextmenu = (e) => {
        e.preventDefault();
        showProjectMenu(e, wsNode);
      };
      wsBtn.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); wsBtn.click(); }
      };
      groupEl.append(wsBtn);

      if (!isCollapsed) {
        const childrenWrap = domEl('div', 'ws-children');
        // Render nested subfolders first
        for (const sf of childFolders) {
          childrenWrap.append(renderFolderNode(sf, depth + 1));
        }

        // Render conversations in this folder (AI-spawned child threads stay attached beneath their parent)
        const groupIdSet = new Set(groupChats.map(c => c.id));
        const topLevelChats = groupChats.filter(c => !(c.createdBy === 'ai' && c.parentChatId && groupIdSet.has(c.parentChatId)));
        const watermark = 5;
        const expandedAll = expandedWatermarkWorkspaces.has(groupKey);
        let visibleTop = topLevelChats;
        let hiddenCount = 0;
        if (!expandedAll && topLevelChats.length > watermark) {
          const top = topLevelChats.slice(0, watermark);
          const extraAttention = topLevelChats.slice(watermark).filter(c =>
            c.id === chat?.id || jobs.has(c.id) || c.working || c.waitingQuestion || c.waitingApproval ||
            Boolean(c.lastError) || Boolean(c.interrupted) || failedChats.has(c.id) || completedChats.has(c.id)
          );
          visibleTop = [...top, ...extraAttention];
          hiddenCount = topLevelChats.length - visibleTop.length;
        }
        const visibleTopIds = new Set(visibleTop.map(c => c.id));
        const visibleSet = new Set(visibleTopIds);
        let added = true;
        while (added) {
          added = false;
          for (const c of groupChats) {
            if (!visibleSet.has(c.id) && c.createdBy === 'ai' && c.parentChatId && visibleSet.has(c.parentChatId)) {
              visibleSet.add(c.id);
              added = true;
            }
          }
        }
        const visible = groupChats.filter(c => visibleSet.has(c.id));
        appendSessionTree(childrenWrap, visible, depth + 1);

        if (hiddenCount > 0) {
          const more = document.createElement('button');
          more.type = 'button';
          more.className = 'show-more-btn';
          more.style.paddingLeft = `${24 + depth * 14}px`;
          more.textContent = `展开其余 ${hiddenCount} 个会话`;
          more.onclick = () => { expandedWatermarkWorkspaces.add(groupKey); renderSidebar(); };
          childrenWrap.append(more);
        } else if (expandedAll && topLevelChats.length > watermark) {
          const less = document.createElement('button');
          less.type = 'button';
          less.className = 'show-more-btn';
          less.style.paddingLeft = `${24 + depth * 14}px`;
          less.textContent = '收起';
          less.onclick = () => { expandedWatermarkWorkspaces.delete(groupKey); renderSidebar(); };
          childrenWrap.append(less);
        }

        if (childrenWrap.children.length) groupEl.append(childrenWrap);
      }
      return groupEl;
    };

  if (!rootProjects.length) {
    const emptyProj = document.createElement('button');
    emptyProj.type = 'button';
    emptyProj.className = 'sidebar-empty-action';
    emptyProj.append(icon('project-add-outline', { size: 14 }), domEl('span', '', '创建第一个项目…'));
    emptyProj.onclick = () => openCreateProjectDialog(null);
    projSection.append(emptyProj);
  } else {
    for (const rootWs of rootProjects) {
      projSection.append(renderFolderNode(rootWs, 0));
    }
  }
  partitionNodes.projects = projSection;

  // 2.5 Custom Partitions (GPT-style sections that can hold project folders and/or chats)
  for (const part of customPartitions) {
    const partSection = domEl('div', 'sidebar-partition sidebar-partition-block');
    const collapseKey = '__part__:' + part.id;
    const isCollapsed = collapsedWorkspaces.has(collapseKey);

    const partHead = domEl('div', 'sidebar-partition-head is-custom' + (!isCollapsed ? ' is-open' : ''));
    const titleWrap = domEl('div', 'sidebar-partition-title-wrap');
    titleWrap.append(
      icon('chevron-right-outline', { size: 11, className: 'sidebar-partition-chev' }),
      domEl('span', 'sidebar-partition-label', part.name)
    );
    const headActions = domEl('div', 'partition-head-actions');
    const addFolderBtn = document.createElement('button');
    addFolderBtn.type = 'button';
    addFolderBtn.className = 'partition-action-btn';
    addFolderBtn.title = '在此分区新建项目文件夹';
    addFolderBtn.setAttribute('aria-label', '在此分区新建项目文件夹');
    addFolderBtn.append(icon('project-add-outline', { size: 13 }));
    addFolderBtn.onclick = (e) => {
      e.stopPropagation();
      openCreateProjectDialog(null, part.id);
    };
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'partition-action-btn';
    moreBtn.title = '分区操作';
    moreBtn.setAttribute('aria-label', '分区操作');
    moreBtn.append(icon('ellipsis-outline', { size: 13 }));
    moreBtn.onclick = (e) => {
      e.stopPropagation();
      openPartitionMenu(e, part, moreBtn);
    };
    headActions.append(addFolderBtn, moreBtn);
    partHead.append(titleWrap, headActions);
    partHead.onclick = (e) => {
      if (e.target.closest('button')) return;
      if (collapsedWorkspaces.has(collapseKey)) collapsedWorkspaces.delete(collapseKey);
      else collapsedWorkspaces.add(collapseKey);
      persistLayoutPrefs();
      renderSidebar();
    };
    partHead.oncontextmenu = (e) => {
      e.preventDefault();
      openPartitionMenu(e, part, null);
    };
    bindPartitionDrag(partSection, partHead, part.id);

    partSection.addEventListener('dragover', (e) => {
      if (!sidebarDrag) return;
      if (sidebarDrag.kind !== 'folder' && sidebarDrag.kind !== 'chat') return;
      if (e.target instanceof Element && e.target.closest('.ws-row')) {
        partSection.classList.remove('is-drop-into');
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      partSection.classList.add('is-drop-into');
    });
    partSection.addEventListener('dragleave', (e) => {
      if (!partSection.contains(e.relatedTarget)) partSection.classList.remove('is-drop-into');
    });
    partSection.addEventListener('drop', (e) => {
      if (!sidebarDrag) return;
      if (e.target instanceof Element && e.target.closest('.ws-row')) return;
      if (sidebarDrag.kind === 'folder') {
        e.preventDefault();
        e.stopPropagation();
        const srcPath = sidebarDrag.path;
        const wasNested = sidebarDrag.parentPath !== '__root__';
        sidebarDrag = null;
        clearSidebarDropIndicators();
        assignFolderToPartition(srcPath, part.id);
        if (wasNested) void moveProjectFolderByDrag(srcPath, '');
      } else if (sidebarDrag.kind === 'chat') {
        e.preventDefault();
        e.stopPropagation();
        const cid = sidebarDrag.chatId;
        const wasPinned = Boolean(sidebarDrag.pinned);
        sidebarDrag = null;
        clearSidebarDropIndicators();
        assignChatToPartition(cid, part.id);
        if (wasPinned) {
          const target = chats.find(c => c.id === cid);
          if (target) void updateFlags(target, { pinned: false });
        }
      }
    });

    partSection.append(partHead);
    if (!isCollapsed) {
      const partFolders = customFoldersByPartition.get(part.id) || [];
      const partChats = customChatsByPartition.get(part.id) || [];
      if (!partFolders.length && !partChats.length) {
        partSection.append(domEl('div', 'sidebar-partition-empty-hint', '可拖入项目文件夹或对话'));
      } else {
        for (const wsNode of partFolders) {
          partSection.append(renderFolderNode(wsNode, 0));
        }
        if (partChats.length) {
          appendSessionTree(partSection, partChats, 0);
        }
      }
    }
    partitionNodes[part.id] = partSection;
  }

  // 3. Standalone Chats Partition (Default Workspace, grouped by time like ChatGPT)
  const defaultChats = chatsByCwd.get(localWorkspace) || [];
  const chatsSection = domEl('div', 'sidebar-partition sidebar-partition-block');
  const chatsHead = domEl('div', 'sidebar-partition-head');
  chatsHead.append(domEl('span', 'sidebar-partition-label', '对话'));
  const newDefaultBtn = document.createElement('button');
  newDefaultBtn.type = 'button';
  newDefaultBtn.className = 'partition-add-btn';
  newDefaultBtn.title = '在默认工作区新建对话';
  newDefaultBtn.append(icon('new-chat-outline', { size: 12 }));
  newDefaultBtn.onclick = () => {
    activeProjectHubPath = null;
    void createChat(localWorkspace);
  };
  chatsHead.append(newDefaultBtn);
  bindPartitionDrag(chatsSection, chatsHead, 'chats');
  chatsSection.addEventListener('dragover', (e) => {
    if (sidebarDrag?.kind !== 'chat') return;
    if (sidebarDrag.cwd === localWorkspace && !sidebarDrag.pinned && !chatPartitionMap[sidebarDrag.chatId]) return;
    e.preventDefault();
    e.stopPropagation();
    chatsSection.classList.add('is-drop-into');
  });
  chatsSection.addEventListener('dragleave', (e) => {
    if (!chatsSection.contains(e.relatedTarget)) chatsSection.classList.remove('is-drop-into');
  });
  chatsSection.addEventListener('drop', (e) => {
    if (sidebarDrag?.kind !== 'chat') return;
    e.preventDefault();
    e.stopPropagation();
    const cid = sidebarDrag.chatId;
    sidebarDrag = null;
    clearSidebarDropIndicators();
    if (chatPartitionMap[cid]) assignChatToPartition(cid, null);
    void moveChatByDrag(cid, localWorkspace, { unpin: true });
  });
  chatsSection.append(chatsHead);

  if (!defaultChats.length) {
    chatsSection.append(domEl('div', 'sidebar-empty', '暂无独立对话'));
  } else {
    const bucketOrder = ['今天', '昨天', '7 天内', '更早'];
    const buckets = new Map(bucketOrder.map(k => [k, []]));
    const defaultById = new Map(defaultChats.map(c => [c.id, c]));
    const bucketForChat = (c, depth = 0) => {
      if (depth < 4 && c.createdBy === 'ai' && c.parentChatId && defaultById.has(c.parentChatId)) {
        return bucketForChat(defaultById.get(c.parentChatId), depth + 1);
      }
      return formatRelativeDateBucket(c.updatedAt);
    };
    for (const item of defaultChats) {
      const b = bucketForChat(item);
      buckets.get(b).push(item);
    }
    for (const label of bucketOrder) {
      const items = buckets.get(label);
      if (!items.length) continue;
      chatsSection.append(domEl('div', 'sidebar-time-bucket', label));
      appendSessionTree(chatsSection, items, 0);
    }
  }
  partitionNodes.chats = chatsSection;

  const order = getEffectivePartitionOrder();
  for (const key of order) {
    if (partitionNodes[key]) nav.append(partitionNodes[key]);
  }
}

function appendSessionTree(container, items, baseDepth) {
  if (!Array.isArray(items) || !items.length) return;
  const byId = new Set(items.map(c => c.id));
  const childrenByParent = new Map();
  const roots = [];
  for (const item of items) {
    if (item.createdBy === 'ai' && item.parentChatId && item.parentChatId !== item.id && byId.has(item.parentChatId)) {
      const arr = childrenByParent.get(item.parentChatId) || [];
      arr.push(item);
      childrenByParent.set(item.parentChatId, arr);
    } else {
      roots.push(item);
    }
  }
  const visited = new Set();
  const walk = (node, aiSubDepth) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    container.append(createSessionRow(node, baseDepth, { aiSubDepth }));
    const kids = childrenByParent.get(node.id);
    if (kids?.length) {
      for (const child of kids) walk(child, aiSubDepth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  // Safety fallback in case of unexpected parent cycles
  for (const item of items) {
    if (!visited.has(item.id)) walk(item, 0);
  }
}

const CHAT_COLOR_TAGS = [
  { id: 'red', label: '红色' },
  { id: 'orange', label: '橙色' },
  { id: 'yellow', label: '黄色' },
  { id: 'green', label: '绿色' },
  { id: 'blue', label: '蓝色' },
  { id: 'purple', label: '紫色' },
  { id: 'gray', label: '灰色' }
];
const CHAT_COLOR_AURORA = { id: 'aurora', label: '极光' };
const ANIMATED_COLOR_TAGS = new Set([CHAT_COLOR_AURORA.id]);
const COLOR_ANIM_CYCLE_MS = 7200; // Matches CSS --ag-color-anim-duration (7.2s)
const CHAT_COLOR_LABEL_MAP = new Map([
  ...CHAT_COLOR_TAGS.map(c => [c.id, c.label]),
  [CHAT_COLOR_AURORA.id, CHAT_COLOR_AURORA.label]
]);
let justTaggedColorChatId = null;
let justTaggedColorTimer = 0;
let colorEasterSeqIndex = 0;

// Shared global clock phase so all animated color bars stay seamlessly synced across re-renders & multiple rows
function getSyncedColorAnimDelay() {
  const now = typeof document.timeline?.currentTime === 'number'
    ? document.timeline.currentTime
    : performance.now();
  return `-${(now % COLOR_ANIM_CYCLE_MS).toFixed(1)}ms`;
}

// Single shared color-bar builder for sidebar rows, Project Hub rows, and future animated tags
function attachRowColorTag(row, colorTag, { justTagged = false } = {}) {
  const tag = CHAT_COLOR_LABEL_MAP.has(colorTag) ? colorTag : '';
  if (!tag) return '';
  row.classList.add('has-color-tag');
  row.dataset.colorTag = tag;
  const bar = document.createElement('span');
  bar.className = 'row-color-bar' + (justTagged ? ' is-just-tagged' : '');
  bar.setAttribute('aria-hidden', 'true');
  bar.title = `颜色标记：${CHAT_COLOR_LABEL_MAP.get(tag)}`;
  if (ANIMATED_COLOR_TAGS.has(tag)) {
    bar.style.setProperty('--ag-color-anim-delay', getSyncedColorAnimDelay());
  }
  row.append(bar);
  return tag;
}

// Single shared color-swatch strip builder reused by both Session Context Menu (tagging) and View Options Menu (filtering)
function buildColorSwatchSection({
  title = '颜色标记',
  defaultName = '无',
  selectedId = '',
  includeAurora = false,
  countsByTag = null,
  getTitle,
  getHoverText,
  onPick,
  onClear,
  clearTitle = '清除颜色标记',
  clearHoverText = '清除'
}) {
  const sec = domEl('div', 'menu-color-section');
  const head = domEl('div', 'menu-color-head');
  head.append(domEl('span', 'menu-color-title', title));
  const nameEl = domEl('span', 'menu-color-name', defaultName);
  head.append(nameEl);

  const visibleTags = includeAurora
    ? [...CHAT_COLOR_TAGS, CHAT_COLOR_AURORA]
    : CHAT_COLOR_TAGS;

  const swatchRow = domEl('div', 'menu-color-swatches');
  for (const tag of visibleTags) {
    const count = countsByTag ? (countsByTag.get(tag.id) || 0) : null;
    const isSelected = selectedId === tag.id;
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'menu-color-swatch'
      + (isSelected ? ' is-selected' : '')
      + (tag.id === CHAT_COLOR_AURORA.id ? ' is-aurora' : '')
      + (count === 0 && !isSelected ? ' is-empty' : '');
    sw.dataset.colorTag = tag.id;
    sw.title = getTitle ? getTitle(tag, isSelected, count) : tag.label;
    sw.setAttribute('aria-label', sw.title);
    sw.setAttribute('aria-pressed', String(isSelected));
    sw.onmouseenter = () => { nameEl.textContent = getHoverText ? getHoverText(tag, isSelected, count) : tag.label; };
    sw.onmouseleave = () => { nameEl.textContent = defaultName; };
    sw.onclick = (ev) => {
      ev.stopPropagation();
      onPick(tag, isSelected);
    };
    swatchRow.append(sw);
  }
  if (selectedId && onClear) {
    const clearSw = document.createElement('button');
    clearSw.type = 'button';
    clearSw.className = 'menu-color-clear';
    clearSw.title = clearTitle;
    clearSw.setAttribute('aria-label', clearTitle);
    clearSw.append(icon('close-outline', { size: 11 }));
    clearSw.onmouseenter = () => { nameEl.textContent = clearHoverText; };
    clearSw.onmouseleave = () => { nameEl.textContent = defaultName; };
    clearSw.onclick = (ev) => {
      ev.stopPropagation();
      onClear();
    };
    swatchRow.append(clearSw);
  }
  sec.append(head, swatchRow);
  return sec;
}

function advanceColorEasterEgg(pickedColorId) {
  if (pickedColorId === CHAT_COLOR_TAGS[colorEasterSeqIndex]?.id) {
    colorEasterSeqIndex++;
    if (colorEasterSeqIndex >= CHAT_COLOR_TAGS.length) {
      colorEasterSeqIndex = 0;
      return true;
    }
    return false;
  }
  colorEasterSeqIndex = pickedColorId === CHAT_COLOR_TAGS[0].id ? 1 : 0;
  return false;
}

function bindChatDragSource(el, item, { allowButtonDrag = false } = {}) {
  if (!el || !item?.id) return;
  el.dataset.chatId = item.id;
  el.dataset.chatDrag = '1';
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    if (!allowButtonDrag && e.target.closest('button')) { e.preventDefault(); return; }
    e.stopPropagation();
    const chatTitle = item.title || '新对话';
    sidebarDrag = {
      kind: 'chat',
      chatId: item.id,
      title: chatTitle,
      cwd: item.cwd || localWorkspace,
      pinned: !!item.pinned,
      archived: !!item.archived
    };
    el.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'copyMove';
    try {
      e.dataTransfer.setData('application/x-dsh-chat', JSON.stringify({
        id: item.id,
        title: chatTitle,
        cwd: item.cwd || localWorkspace,
        archived: !!item.archived
      }));
      e.dataTransfer.setData('text/plain', 'chat:' + item.id);
    } catch {}
  });
  el.addEventListener('dragend', () => {
    sidebarDrag = null;
    clearSidebarDropIndicators();
  });
}

function createSessionRow(item, indentLevel, { aiSubDepth = 0 } = {}) {
  const depth = typeof indentLevel === 'number' ? indentLevel : (indentLevel ? 1 : 0);
  const isAiCreated = item.createdBy === 'ai';
  const isAiChild = aiSubDepth > 0;
  const clampedAiDepth = Math.min(aiSubDepth, 3);
  const row = document.createElement('div');
  row.className = 'session-row'
    + (depth > 0 ? ' is-indented' : '')
    + (isAiCreated ? ' is-ai-created' : '')
    + (isAiChild ? ' is-ai-child' : '');
  bindChatDragSource(row, item);
  const baseIndentPx = depth > 0 ? (depth * 14 + 4) : 0;
  const aiIndentPx = clampedAiDepth * 16;
  if (baseIndentPx + aiIndentPx > 0) {
    row.style.paddingLeft = `calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + ${baseIndentPx + aiIndentPx}px)`;
    if (isAiChild) {
      row.style.setProperty('--ai-branch-left', `calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + ${baseIndentPx + aiIndentPx - 10}px)`);
    }
  }
  row.setAttribute('role', 'button');
  row.tabIndex = 0;
  row.setAttribute('aria-current', String(!activeProjectHubPath && item.id === chat?.id));

  const job = jobs.get(item.id);
  const slot = document.createElement('span');
  slot.className = 'row-slot';
  const waitingQuestion = Boolean(job?.question || item.waitingQuestion);
  const waitingApproval = Boolean(job?.approval || item.waitingApproval);
  const realLastError = item.lastError && item.lastError !== '已停止本轮，消息已保留。' ? item.lastError : '';
  if (waitingQuestion || waitingApproval) {
    const dot = document.createElement('span');
    dot.className = 'row-dot is-approval';
    dot.title = waitingQuestion ? '等待你回答问题' : '等待确认工具操作';
    slot.append(dot);
  } else if (job || item.working) {
    const dot = document.createElement('span');
    dot.className = 'row-dot is-running';
    dot.title = '正在运行';
    slot.append(dot);
  } else if (realLastError || item.interrupted || item.resumable || failedChats.has(item.id)) {
    const dot = document.createElement('span');
    dot.className = 'row-dot is-error';
    dot.title = realLastError || ((item.interrupted || item.resumable) ? '上次任务异常中断，点「重连 CLI」可自动继续' : '运行失败');
    slot.append(dot);
  } else if (item.threadPlan?.status === 'awaiting_review') {
    const dot = document.createElement('span');
    dot.className = 'row-dot is-approval';
    dot.title = item.threadPlan?.awaitingReason || '子对话停在检查点，等待验收或继续';
    slot.append(dot);
  } else if (completedChats.has(item.id)) {
    const dot = document.createElement('span');
    dot.className = 'row-dot is-done';
    dot.title = '对话已完成';
    slot.append(dot);
  } else if (item.pinned) {
    const pinIco = globalPinIcon({ size: 13, filled: true, className: 'row-pin-global' });
    pinIco.setAttribute('title', '全局置顶');
    slot.title = '全局置顶';
    slot.append(pinIco);
  } else if (item.projectPinned) {
    const pinIco = projectPinIcon({ size: 13, filled: true, className: 'row-pin-project' });
    pinIco.setAttribute('title', '当前项目内置顶');
    slot.title = '当前项目内置顶';
    slot.append(pinIco);
  }

  const title = document.createElement('span');
  title.className = 'row-title';
  title.textContent = item.title || '新对话';

  let swarmBadge = null;
  if (item.swarm?.active) {
    const isLive = item.swarm.workingCount > 0;
    swarmBadge = uiBadge(isLive ? `蜂群·${item.swarm.workingCount}` : '蜂群', {
      tone: isLive ? 'success' : 'warn',
      className: 'row-swarm-badge' + (isLive ? ' is-live' : ''),
      title: `${item.swarm.title || '蜂群会话'}（${item.swarm.memberCount || 0} 成员 · ${item.swarm.postCount || 0} 条看板消息）`
    });
  }

  let draftBadge = null;
  if (item.hasDraft) {
    draftBadge = uiBadge('草稿', {
      tone: 'neutral',
      className: 'row-draft-badge',
      title: '此对话有未发送的草稿内容'
    });
  }

  const actions = document.createElement('span');
  actions.className = 'row-actions';
  const archiveBtn = document.createElement('button');
  archiveBtn.type = 'button';
  archiveBtn.className = 'row-mini-btn';
  archiveBtn.title = item.archived ? '恢复到会话列表' : '归档会话';
  archiveBtn.setAttribute('aria-label', archiveBtn.title);
  archiveBtn.append(icon(item.archived ? 'unarchive-outline' : 'archive-outline', { size: 13 }));
  archiveBtn.onclick = (e) => {
    e.stopPropagation();
    void updateFlags(item, { archived: !item.archived });
  };
  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'row-mini-btn';
  moreBtn.title = '更多操作';
  moreBtn.append(icon('ellipsis-outline', { size: 14 }));
  moreBtn.onclick = (e) => {
    e.stopPropagation();
    showSessionMenu(e, item, moreBtn);
  };
  actions.append(archiveBtn, moreBtn);

  let aiBadge = null;
  if (isAiCreated) {
    const aiSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    aiSvg.setAttribute('viewBox', '0 0 12 12');
    aiSvg.setAttribute('width', '10');
    aiSvg.setAttribute('height', '10');
    aiSvg.setAttribute('fill', 'none');
    aiSvg.setAttribute('stroke', 'currentColor');
    aiSvg.setAttribute('stroke-width', '1.4');
    aiSvg.setAttribute('stroke-linecap', 'round');
    aiSvg.setAttribute('stroke-linejoin', 'round');
    aiSvg.setAttribute('aria-hidden', 'true');
    const aiPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    aiPath.setAttribute('d', 'M6 1.2l1.1 2.9 2.9 1.1-2.9 1.1L6 9.2 4.9 6.3 2 5.2l2.9-1.1z');
    aiSvg.append(aiPath);
    aiBadge = uiBadge('AI', {
      tone: 'info',
      className: 'row-ai-tag',
      leadNode: aiSvg,
      title: item.parentChatTitle
        ? `由 AI 从对话「${item.parentChatTitle}」创建`
        : '由 AI 自动创建的对话'
    });
  }

  let phaseBadge = null;
  if (!item.working && item.threadPlan?.status === 'awaiting_review') {
    phaseBadge = uiBadge('待验收', {
      tone: 'warn',
      className: 'row-phase-badge',
      title: item.threadPlan.awaitingReason || '子对话停在检查点，等待你检视后继续'
    });
  } else if (Array.isArray(item.threadPlan?.phases) && item.threadPlan.phases.length) {
    const done = item.threadPlan.phases.filter(p => p.status === 'done' || p.status === 'skipped').length;
    const total = item.threadPlan.phases.length;
    if (done < total) {
      phaseBadge = uiBadge(`${done}/${total}`, {
        tone: 'neutral',
        className: 'row-phase-badge',
        title: `阶段进度 ${done}/${total}`
      });
    }
  } else if (!item.archived && Number(item.unackedChildEvents) > 0) {
    phaseBadge = uiBadge(`子任务·${item.unackedChildEvents}`, {
      tone: 'warn',
      className: 'row-phase-badge',
      title: `有 ${item.unackedChildEvents} 条子对话状态更新待查看`
    });
  }

  attachRowColorTag(row, item.colorTag, { justTagged: justTaggedColorChatId === item.id });
  row.append(slot);
  if (aiBadge) row.append(aiBadge);
  if (phaseBadge) row.append(phaseBadge);
  if (swarmBadge) row.append(swarmBadge);
  if (draftBadge) row.append(draftBadge);
  row.append(title, actions);
  row.onclick = () => {
    hoverCardSuppressedChatId = item.id;
    hideSessionHoverCard(true);
    if (frame.classList.contains('is-drawer')) toggleSidebar(true);
    if (!activeProjectHubPath && chat?.id === item.id && item.messagesLoaded !== false) {
      if (window.innerWidth >= 760) focusComposerAtEnd({ scroll: true });
      return;
    }
    void openChatItem(item);
  };
  row.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); }
  };
  row.oncontextmenu = (e) => {
    e.preventDefault();
    hoverCardSuppressedChatId = item.id;
    hideSessionHoverCard(true);
    showSessionMenu(e, item);
  };
  row.addEventListener('pointerenter', () => scheduleSessionHoverCard(row, item));
  row.addEventListener('pointerleave', () => {
    if (row.isConnected && hoverCardSuppressedChatId === item.id) {
      hoverCardSuppressedChatId = '';
    }
    scheduleHideSessionHoverCard();
  });
  return row;
}

// --- Session Liquid Glass Hover Card & Plain-Language Topics Editor ---
let hoverCardShowTimer = 0;
let hoverCardHideTimer = 0;
let hoverCardChatId = '';
let hoverCardSuppressedChatId = '';
let topicsEditTarget = null;
let topicsEditDraft = [];

function getDisplayTopics(item) {
  if (Array.isArray(item?.topicTags) && item.topicTags.length) {
    return item.topicTags.filter(Boolean);
  }
  const raw = [];
  const seen = new Set();
  const sources = [
    ...(item?.title && item.title !== '新对话' ? [item.title] : []),
    ...(Array.isArray(item?.titleHistory) ? item.titleHistory.slice().reverse() : [])
  ];
  const fillerRe = /^(?:(?:反重力|工作台|界面|系统|功能|对话)?(?:多项|全面|持续)?(?:优化|修复|改进|调整|升级|扩展))$/;
  for (const src of sources) {
    for (const part of String(src || '').split(/[与及、和/]+/).map(s => s.trim()).filter(Boolean)) {
      if (fillerRe.test(part) || /多项(?:优化|修复|改进|调整|升级)$/.test(part) || part === '新对话') continue;
      const k = part.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      raw.push(part);
    }
  }
  const deduped = [];
  for (const t of raw) {
    if (!deduped.some(prev => prev === t || prev.includes(t) || t.includes(prev))) {
      deduped.push(t);
    }
  }
  return deduped;
}

function hideSessionHoverCard(immediate = false) {
  clearTimeout(hoverCardShowTimer);
  clearTimeout(hoverCardHideTimer);
  const card = $('#session-hover-card');
  if (!card) return;
  if (immediate) {
    card.hidden = true;
    card.classList.remove('is-open');
    hoverCardChatId = '';
  } else {
    scheduleHideSessionHoverCard();
  }
}

function scheduleHideSessionHoverCard() {
  clearTimeout(hoverCardShowTimer);
  clearTimeout(hoverCardHideTimer);
  hoverCardHideTimer = setTimeout(() => {
    const card = $('#session-hover-card');
    if (!card) return;
    card.hidden = true;
    card.classList.remove('is-open');
    hoverCardChatId = '';
  }, 150);
}

function scheduleSessionHoverCard(row, item) {
  clearTimeout(hoverCardHideTimer);
  clearTimeout(hoverCardShowTimer);
  if (hoverCardSuppressedChatId && hoverCardSuppressedChatId !== item.id) {
    hoverCardSuppressedChatId = '';
  }
  if (hoverCardSuppressedChatId === item.id) return;
  if (openPopovers.size > 0 || sidebarDrag) return;
  hoverCardShowTimer = setTimeout(() => {
    if (!row.isConnected || hoverCardSuppressedChatId === item.id || openPopovers.size > 0 || sidebarDrag) return;
    showSessionHoverCard(row, item);
  }, 260);
}

function getDisplayTopicSummary(item) {
  const s = String(item?.topicSummary || '').trim();
  if (s) return s;
  const title = String(item?.title || '').trim();
  if (title && title !== '新对话') {
    const firstSeg = title.split(/[与及、和/]+/)[0]?.trim() || title;
    return firstSeg.length >= 4 ? firstSeg : title;
  }
  return '';
}

function formatRelativeTimeAgo(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return '刚刚';
  const diffSec = Math.max(0, Math.floor((Date.now() - num) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay}天前`;
  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 5) return `${diffWeek}周前`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth}个月前`;
  return `${Math.floor(diffDay / 365)}年前`;
}

function showSessionHoverCard(row, item) {
  const card = $('#session-hover-card');
  if (!card || !item) return;
  const fresh = chats.find(c => c.id === item.id) || item;
  const colorTag = CHAT_COLOR_LABEL_MAP.has(fresh.colorTag) ? fresh.colorTag : '';
  const summary = getDisplayTopicSummary(fresh);
  const topics = getDisplayTopics(fresh);

  card.replaceChildren();
  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'shc-edit-btn';
  editBtn.textContent = formatRelativeTimeAgo(fresh.updatedAt || fresh.createdAt);
  editBtn.title = '上一次对话时间（点击可编辑概览）';
  editBtn.onclick = (e) => {
    e.stopPropagation();
    hideSessionHoverCard(true);
    openTopicsEditor(fresh);
  };

  if (colorTag) {
    const head = domEl('div', 'shc-head');
    const cat = domEl('span', 'shc-cat');
    cat.dataset.colorTag = colorTag;
    const dot = domEl('span', 'shc-dot' + (colorTag === CHAT_COLOR_AURORA.id ? ' is-aurora' : ''));
    dot.setAttribute('aria-hidden', 'true');
    cat.append(dot, document.createTextNode(CHAT_COLOR_LABEL_MAP.get(colorTag) || ''));
    head.append(cat, editBtn);
    card.append(head);
    if (summary) {
      card.append(domEl('div', 'shc-summary', summary));
    }
  } else if (summary) {
    const head = domEl('div', 'shc-head is-summary-head');
    head.append(domEl('div', 'shc-summary', summary), editBtn);
    card.append(head);
  }

  const tagsWrap = domEl('div', 'shc-tags' + (!colorTag && !summary ? ' is-headless' : ''));
  if (topics.length) {
    for (const t of topics) {
      tagsWrap.append(domEl('span', 'shc-pill', t));
    }
  } else if (!summary) {
    tagsWrap.append(domEl('span', 'shc-empty', '暂未归类具体事项'));
  }
  if (!colorTag && !summary) {
    const topRow = domEl('div', 'shc-headless-row');
    topRow.append(tagsWrap, editBtn);
    card.append(topRow);
  } else if (tagsWrap.hasChildNodes()) {
    card.append(tagsWrap);
  }

  hoverCardChatId = fresh.id;
  card.hidden = false;
  card.classList.remove('is-open');

  const rowRect = row.getBoundingClientRect();
  const sbRect = $('#session-sidebar')?.getBoundingClientRect();
  const leftBase = Math.max(rowRect.right + 10, (sbRect?.right || rowRect.right) + 8);
  const cardRect = card.getBoundingClientRect();
  const left = Math.min(leftBase, window.innerWidth - cardRect.width - 14);
  const top = Math.max(12, Math.min(rowRect.top - 6, window.innerHeight - cardRect.height - 14));
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
  requestAnimationFrame(() => card.classList.add('is-open'));
}

$('#session-hover-card')?.addEventListener('pointerenter', () => {
  clearTimeout(hoverCardHideTimer);
});
$('#session-hover-card')?.addEventListener('pointerleave', () => {
  scheduleHideSessionHoverCard();
});
$('#sidebar-scroll')?.addEventListener('scroll', () => hideSessionHoverCard(true), { passive: true });

function renderTopicsEditorChips() {
  const host = $('#topics-chip-list');
  if (!host) return;
  host.replaceChildren();
  if (!topicsEditDraft.length) {
    host.append(domEl('span', 'topics-chip-empty', '还没有事项标签，在下方输入一句大白话添加'));
    return;
  }
  topicsEditDraft.forEach((tag, idx) => {
    const chip = domEl('span', 'topics-chip');
    chip.append(domEl('span', '', tag));
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'topics-chip-rm';
    rm.title = '移除';
    rm.setAttribute('aria-label', `移除 ${tag}`);
    rm.append(icon('close-outline', { size: 11 }));
    rm.onclick = () => {
      topicsEditDraft.splice(idx, 1);
      renderTopicsEditorChips();
    };
    chip.append(rm);
    host.append(chip);
  });
}

function appendTopicDraftFromInput() {
  const inp = $('#topics-input');
  if (!inp) return;
  const parts = String(inp.value || '')
    .split(/[|｜、,，;；]+/)
    .map(s => s.trim().slice(0, 16))
    .filter(s => s.length >= 2);
  if (!parts.length) return;
  const existing = new Set(topicsEditDraft.map(x => x.toLowerCase()));
  for (const p of parts) {
    if (!existing.has(p.toLowerCase()) && topicsEditDraft.length < 16) {
      topicsEditDraft.push(p);
      existing.add(p.toLowerCase());
    }
  }
  inp.value = '';
  renderTopicsEditorChips();
}

function openTopicsEditor(item) {
  topicsEditTarget = item;
  topicsEditDraft = [...getDisplayTopics(item)];
  renderTopicsEditorChips();
  const sumInp = $('#topics-summary-input');
  if (sumInp) sumInp.value = getDisplayTopicSummary(item);
  const inp = $('#topics-input');
  if (inp) inp.value = '';
  $('#topics-dialog')?.showModal();
  sumInp?.focus();
  sumInp?.select();
}

$('#topics-add-btn')?.addEventListener('click', () => appendTopicDraftFromInput());
$('#topics-input')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    appendTopicDraftFromInput();
  }
});
$('#close-topics')?.addEventListener('click', () => $('#topics-dialog')?.close());
$('#topics-reset-btn')?.addEventListener('click', async () => {
  if (!topicsEditTarget) return;
  const target = topicsEditTarget;
  $('#topics-dialog')?.close();
  try {
    await updateFlags(target, { resetTopics: true });
  } catch (err) {
    showToast(err.message, 'error');
  }
});
$('#topics-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  appendTopicDraftFromInput();
  if (!topicsEditTarget) return;
  const target = topicsEditTarget;
  const nextSummary = String($('#topics-summary-input')?.value || '').trim();
  const nextTopics = [...topicsEditDraft];
  $('#topics-dialog')?.close();
  try {
    await updateFlags(target, { topicSummary: nextSummary, topicTags: nextTopics });
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// --- Session Context Menu ---
function showSessionMenu(e, item, anchorBtn) {
  const menu = $('#session-menu');
  const inProjectFolder = Boolean(item.cwd && item.cwd !== localWorkspace);
  const actions = [
    { label: '重命名', ico: 'edit-outline', run: () => showRename(item) },
    { label: item.customTitle ? '智能重拟中文标题（解除锁定）' : '智能重拟中文标题', ico: 'sparkle', run: () => regenerateAutoTitle(item) },
    { label: '移动到项目 / 文件夹…', ico: 'folder-open-outline', run: () => openMoveChatDialog(item) },
    { label: '创建分支会话', ico: 'branch-outline', run: () => branchChat(item) },
    { label: '复制深度链接', ico: 'link-outline', run: () => copyText(chatLink(item.id)) },
    { label: '复制会话引用', ico: 'copy-outline', run: () => copyText('@会话{' + item.id + '}') },
    { label: item.archived ? '恢复到会话列表' : '归档会话', ico: item.archived ? 'unarchive-outline' : 'archive-outline', title: '归档并保留本地对话文件', run: () => updateFlags(item, { archived: !item.archived }) },
    { label: '删除会话', ico: 'trash-outline', danger: true, title: '彻底删除会话及对应本地记录文件', run: () => deleteChatItem(item) }
  ];
  populateMenuItems(menu, actions);

  // Top Compact Pin Icon Strip (placed right at top above Rename, matching bottom color strip rhythm)
  const pinBar = domEl('div', 'menu-pin-bar');
  const pinIconsWrap = domEl('div', 'menu-pin-icons');
  const defaultPinHint = item.pinned ? '已全局置顶' : item.projectPinned ? '已项目置顶' : '置顶';
  const pinHintEl = domEl('span', 'menu-pin-hint', defaultPinHint);

  let pinExpanded = false;
  const collapsePinStrip = () => {
    if (!pinExpanded) return;
    pinExpanded = false;
    renderPinStrip(true);
  };
  const renderPinStrip = (animate = false) => {
    pinIconsWrap.replaceChildren();
    pinBar.classList.toggle('is-expanded', pinExpanded);
    if (!inProjectFolder) {
      const singleBtn = document.createElement('button');
      singleBtn.type = 'button';
      singleBtn.className = 'menu-pin-icon-btn' + (item.pinned ? ' is-active' : '');
      singleBtn.title = item.pinned ? '取消全局置顶' : '全局置顶';
      singleBtn.setAttribute('aria-label', singleBtn.title);
      singleBtn.setAttribute('aria-pressed', String(Boolean(item.pinned)));
      singleBtn.append(globalPinIcon({ size: 15, filled: Boolean(item.pinned) }));
      singleBtn.onmouseenter = () => { pinHintEl.textContent = item.pinned ? '取消全局置顶' : '全局置顶'; };
      singleBtn.onmouseleave = () => { pinHintEl.textContent = defaultPinHint; };
      singleBtn.onclick = async (ev) => {
        ev.stopPropagation();
        closePopovers();
        try { await updateFlags(item, { pinned: !item.pinned }); } catch (err) { showToast(err.message, 'error'); }
      };
      pinIconsWrap.append(singleBtn);
      return;
    }

    if (!pinExpanded) {
      pinHintEl.textContent = defaultPinHint;
      const triggerBtn = document.createElement('button');
      triggerBtn.type = 'button';
      triggerBtn.className = 'menu-pin-icon-btn'
        + (animate ? ' is-reveal' : '')
        + ((item.pinned || item.projectPinned) ? ' is-active' : '');
      triggerBtn.title = '选择置顶方式（全局 / 当前项目）';
      triggerBtn.setAttribute('aria-label', triggerBtn.title);
      triggerBtn.setAttribute('aria-expanded', 'false');
      const trigIcon = item.pinned
        ? globalPinIcon({ size: 15, filled: true })
        : item.projectPinned
          ? projectPinIcon({ size: 15, filled: true })
          : icon('pin-outline', { size: 15 });
      triggerBtn.append(trigIcon);
      triggerBtn.onmouseenter = () => { pinHintEl.textContent = '选择置顶方式'; };
      triggerBtn.onmouseleave = () => { pinHintEl.textContent = defaultPinHint; };
      triggerBtn.onclick = (ev) => {
        ev.stopPropagation();
        pinExpanded = true;
        renderPinStrip(true);
      };
      pinIconsWrap.append(triggerBtn);
      return;
    }

    pinHintEl.textContent = '选择置顶方式';
    const globalBtn = document.createElement('button');
    globalBtn.type = 'button';
    globalBtn.className = 'menu-pin-icon-btn is-reveal' + (item.pinned ? ' is-active' : '');
    globalBtn.title = item.pinned ? '取消全局置顶' : '全局置顶';
    globalBtn.setAttribute('aria-label', globalBtn.title);
    globalBtn.setAttribute('aria-pressed', String(Boolean(item.pinned)));
    globalBtn.append(globalPinIcon({ size: 15, filled: Boolean(item.pinned) }));
    globalBtn.onmouseenter = () => { pinHintEl.textContent = item.pinned ? '取消全局置顶' : '全局置顶'; };
    globalBtn.onmouseleave = () => { pinHintEl.textContent = '选择置顶方式'; };
    globalBtn.onclick = async (ev) => {
      ev.stopPropagation();
      closePopovers();
      try { await updateFlags(item, { pinned: !item.pinned }); } catch (err) { showToast(err.message, 'error'); }
    };

    const projBtn = document.createElement('button');
    projBtn.type = 'button';
    projBtn.className = 'menu-pin-icon-btn is-reveal' + (item.projectPinned ? ' is-active' : '');
    projBtn.style.animationDelay = '30ms';
    projBtn.title = item.projectPinned ? '取消项目内置顶' : '在当前项目中置顶';
    projBtn.setAttribute('aria-label', projBtn.title);
    projBtn.setAttribute('aria-pressed', String(Boolean(item.projectPinned)));
    projBtn.append(projectPinIcon({ size: 15, filled: Boolean(item.projectPinned) }));
    projBtn.onmouseenter = () => { pinHintEl.textContent = item.projectPinned ? '取消项目置顶' : '项目内置顶'; };
    projBtn.onmouseleave = () => { pinHintEl.textContent = '选择置顶方式'; };
    projBtn.onclick = async (ev) => {
      ev.stopPropagation();
      closePopovers();
      try { await updateFlags(item, { projectPinned: !item.projectPinned }); } catch (err) { showToast(err.message, 'error'); }
    };

    pinIconsWrap.append(globalBtn, projBtn);
  };
  renderPinStrip(false);
  pinBar.append(pinIconsWrap, pinHintEl);
  menu.prepend(pinBar);

  // Clicking any blank area inside the pin strip or menu while pin options are expanded returns to level 1
  menu.onclick = (ev) => {
    if (!pinExpanded) return;
    if (ev.target && ev.target.closest('button')) return;
    ev.stopPropagation();
    collapsePinStrip();
  };
  menu._onEscape = () => {
    if (!pinExpanded) return false;
    collapsePinStrip();
    return true;
  };

  // Restrained macOS-style 7-color tag strip (+ secret Aurora Prism Easter Egg once unlocked)
  const curColor = CHAT_COLOR_LABEL_MAP.has(item.colorTag) ? item.colorTag : '';
  const colorSec = buildColorSwatchSection({
    title: '颜色标记',
    defaultName: curColor ? CHAT_COLOR_LABEL_MAP.get(curColor) : '无',
    selectedId: curColor,
    includeAurora: Boolean(prefs.auroraEasterUnlocked || curColor === CHAT_COLOR_AURORA.id),
    getTitle: (tag, isSelected) => isSelected ? `${tag.label}（点击取消标记）` : `标记为${tag.label}`,
    getHoverText: (tag) => tag.label,
    onPick: async (tag, isSelected) => {
      closePopovers();
      try {
        if (tag.id !== CHAT_COLOR_AURORA.id && advanceColorEasterEgg(tag.id)) {
          if (!prefs.auroraEasterUnlocked) {
            void savePreferences({ auroraEasterUnlocked: true });
          }
          await updateFlags(item, { colorTag: CHAT_COLOR_AURORA.id, _easterEgg: true });
          return;
        }
        await updateFlags(item, { colorTag: isSelected ? '' : tag.id });
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    onClear: async () => {
      closePopovers();
      try {
        await updateFlags(item, { colorTag: '' });
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
  menu.append(colorSec);

  if (anchorBtn) {
    openPopover(menu, anchorBtn, { align: 'left', prefer: 'down' });
  } else {
    positionMenuAtCursor(menu, e);
  }
}

async function updateFlags(item, flags) {
  const { _easterEgg, ...payload } = flags || {};
  const updated = await (await api('chats/' + item.id + '/flags', payload)).json();
  mergeChatData(item, updated);
  if (payload.colorTag) {
    justTaggedColorChatId = item.id;
    clearTimeout(justTaggedColorTimer);
    justTaggedColorTimer = setTimeout(() => { justTaggedColorChatId = null; }, 320);
  }
  renderSidebar();
  if (activeProjectHubPath) {
    void openProjectHub(activeProjectHubPath);
  }
  let toastText = '已更新会话状态';
  if (_easterEgg) toastText = '✨ 彩蛋解锁：极光霓虹';
  else if (payload.archived === true) toastText = '已归档会话';
  else if (payload.archived === false) toastText = '已恢复会话';
  else if (payload.pinned === true) toastText = '已全局置顶';
  else if (payload.pinned === false) toastText = '已取消全局置顶';
  else if (payload.projectPinned === true) toastText = '已在当前项目中置顶';
  else if (payload.projectPinned === false) toastText = '已取消项目内置顶';
  else if (payload.topicTags !== undefined) {
    toastText = '已更新对话话题';
  } else if (payload.resetTopics) {
    toastText = '已恢复自动话题汇总';
  } else if (payload.colorTag !== undefined) {
    const label = CHAT_COLOR_LABEL_MAP.get(payload.colorTag);
    toastText = label ? `已标记为${label}` : '已清除颜色标记';
  }
  showToast(toastText, 'success');
}

async function deleteChatItem(item) {
  await api('chats/' + item.id, undefined, 'DELETE');
  clearLocalDraft(item.id);
  draftTextByChat.delete(item.id);
  draftHydrated.delete(item.id);
  completedChats.delete(item.id);
  failedChats.delete(item.id);
  chats = chats.filter(c => c.id !== item.id);
  if (chat?.id === item.id) {
    chat = null;
    const next = chats.find(c => !c.archived && !isBlankDiscardableNewChat(c));
    if (next) await openChatItem(next);
    else await createChat();
  } else {
    renderSidebar();
  }
  notifyHostStatus();
  showToast('会话及本地文件已删除');
}

async function branchChat(item) {
  const branch = await (await api('chats/' + item.id + '/branch', {})).json();
  chats.unshift(branch);
  await openChatItem(branch);
  showToast('已创建分支会话', 'success');
}

async function branchChatAt(msgIdx) {
  if (!chat) return;
  const branch = await (await api(chatPath('branch'), { upToIndex: msgIdx })).json();
  chats.unshift(branch);
  await openChatItem(branch);
  showToast('已从该消息创建分支', 'success');
}

// --- Global Command Search Modal (ChatGPT / Antigravity Style, Cmd+K) ---
let searchDebounce = 0;
let gsearchSeq = 0;
let gsearchCursor = 0;
let gsearchFlatActions = [];
const gsearchState = {
  status: 'all',
  role: 'all',
  timeRange: 'all',
  currentProjectOnly: false
};

function appendHighlightedText(container, text, terms) {
  const src = String(text || '');
  if (!src) return;
  const cleanTerms = (Array.isArray(terms) ? terms : []).filter(t => t && t.length >= 1);
  if (!cleanTerms.length) {
    container.append(document.createTextNode(src));
    return;
  }
  const escaped = cleanTerms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  let last = 0;
  for (const m of src.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) container.append(document.createTextNode(src.slice(last, idx)));
    const mark = document.createElement('mark');
    mark.className = 'gsearch-hl';
    mark.textContent = m[0];
    container.append(mark);
    last = idx + m[0].length;
  }
  if (last < src.length) container.append(document.createTextNode(src.slice(last)));
}

async function openChatAndJumpToMessage(chatId, msgIndex = -1) {
  const existing = chats.find(c => c.id === chatId);
  if (existing) await openChatItem(existing);
  else await openLinkedChat(chatId);

  if (typeof msgIndex !== 'number' || msgIndex < 0) return;
  if (chat && msgIndex < (chat.messagesStart || 0)) {
    await loadOlderMessagesPage(chat, { fromIdx: Math.max(0, msgIndex - 4) });
  }
  // Wait a frame for renderMessages to finish DOM layout
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const targetEl = $('#messages')?.querySelector(`article[data-idx="${msgIndex}"]`);
  if (!targetEl) return;
  targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  targetEl.classList.remove('is-search-jump-flash');
  void targetEl.offsetWidth;
  targetEl.classList.add('is-search-jump-flash');
  setTimeout(() => targetEl.classList.remove('is-search-jump-flash'), 2400);
}

function setGlobalSearchCursor(nextIdx) {
  if (!gsearchFlatActions.length) { gsearchCursor = 0; return; }
  gsearchCursor = (nextIdx + gsearchFlatActions.length) % gsearchFlatActions.length;
  const rows = $('#gsearch-results').querySelectorAll('[data-gsearch-idx]');
  for (const r of rows) {
    const active = Number(r.dataset.gsearchIdx) === gsearchCursor;
    r.setAttribute('aria-selected', String(active));
    if (active) r.scrollIntoView({ block: 'nearest' });
  }
}

function renderGlobalSearchEmptyState() {
  const listEl = $('#gsearch-results');
  const statsEl = $('#gsearch-stats');
  listEl.replaceChildren();
  gsearchFlatActions = [];
  gsearchCursor = 0;

  const visibleForSearch = chats.filter(c => !isHiddenInSidebar(c));
  const recent = visibleForSearch
    .filter(c => {
      if (gsearchState.status === 'active' && c.archived) return false;
      if (gsearchState.status === 'archived' && !c.archived) return false;
      if (gsearchState.currentProjectOnly && chat?.cwd && c.cwd !== chat.cwd) return false;
      return true;
    })
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 14);

  if (!recent.length) {
    listEl.append(domEl('div', 'gsearch-empty', '当前筛选条件下暂无对话'));
    statsEl.textContent = '0 个对话';
    return;
  }

  const bucketOrder = ['今天', '昨天', '7 天内', '更早'];
  const buckets = new Map(bucketOrder.map(k => [k, []]));
  for (const c of recent) buckets.get(formatRelativeDateBucket(c.updatedAt)).push(c);

  for (const label of bucketOrder) {
    const items = buckets.get(label);
    if (!items.length) continue;
    listEl.append(domEl('div', 'gsearch-section-label', label));
    for (const item of items) {
      const idx = gsearchFlatActions.length;
      const run = () => {
        closeSearch();
        void openChatAndJumpToMessage(item.id, -1);
      };
      gsearchFlatActions.push(run);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gsearch-row is-recent';
      btn.dataset.gsearchIdx = String(idx);
      btn.setAttribute('aria-selected', String(idx === 0));

      const lead = domEl('span', 'gsearch-row-ico');
      lead.append(icon('new-chat-outline', { size: 14 }));
      const title = domEl('span', 'gsearch-row-title', item.title || '新对话');
      const badges = domEl('span', 'gsearch-row-badges');
      if (item.createdBy === 'ai') badges.append(domEl('span', 'gsearch-pill is-ai', 'AI'));
      if (item.archived) badges.append(domEl('span', 'gsearch-pill is-archived', '已归档'));
      const meta = domEl('span', 'gsearch-row-folder', item.cwd === localWorkspace ? '独立对话' : basenameOf(item.cwd));

      btn.append(lead, title, badges, meta);
      btn.onmouseenter = () => setGlobalSearchCursor(idx);
      btn.onclick = run;
      listEl.append(btn);
    }
  }
  statsEl.textContent = `最近对话 · 共 ${visibleForSearch.length} 个会话可检索（含归档与全部交流内容）`;
}

async function runGlobalSearch() {
  const inputEl = $('#gsearch-input');
  const q = inputEl.value.trim();
  $('#gsearch-clear').hidden = !q;

  const matchedIds = extractChatIds(q);
  if (matchedIds.length === 1) {
    const targetId = matchedIds[0];
    closeSearch();
    void openLinkedChat(targetId);
    return;
  }

  if (!q) {
    renderGlobalSearchEmptyState();
    return;
  }

  const seq = ++gsearchSeq;
  const qs = new URLSearchParams({
    q,
    status: gsearchState.status,
    role: gsearchState.role,
    timeRange: gsearchState.timeRange,
    limit: '40'
  });
  const activeScope = activeProjectHubPath || (chat?.cwd && chat.cwd !== localWorkspace ? chat.cwd : '');
  if (gsearchState.currentProjectOnly && activeScope) {
    qs.set('scope', activeScope);
    qs.set('includeSubfolders', '1');
  }

  try {
    const data = await (await api('chats/search?' + qs.toString())).json();
    if (seq !== gsearchSeq) return;
    renderGlobalSearchResults(q, data);
  } catch (err) {
    if (seq !== gsearchSeq) return;
    $('#gsearch-results').replaceChildren(domEl('div', 'gsearch-empty', '检索失败：' + (err?.message || '请重试')));
  }
}

function renderGlobalSearchResults(q, data) {
  const listEl = $('#gsearch-results');
  const statsEl = $('#gsearch-stats');
  listEl.replaceChildren();
  gsearchFlatActions = [];
  gsearchCursor = 0;

  const folders = Array.isArray(data?.folders) ? data.folders : [];
  const results = Array.isArray(data?.results) ? data.results : [];
  const terms = Array.isArray(data?.highlightTerms) ? data.highlightTerms : [q];

  if (!folders.length && !results.length) {
    listEl.append(domEl('div', 'gsearch-empty', `未找到与「${q}」相关的对话或交流内容`));
    statsEl.textContent = `0 条结果 · ${data?.durationMs ?? 0}ms`;
    return;
  }

  if (folders.length) {
    listEl.append(domEl('div', 'gsearch-section-label', `匹配项目 (${folders.length})`));
    for (const f of folders) {
      const idx = gsearchFlatActions.length;
      const run = () => {
        closeSearch();
        void openProjectHub(f.path);
      };
      gsearchFlatActions.push(run);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gsearch-row is-folder';
      btn.dataset.gsearchIdx = String(idx);
      btn.setAttribute('aria-selected', String(idx === 0));

      const fIco = icon('folder-open', { size: 15 });
      fIco.style.color = PROJECT_COLOR_MAP.get(f.color) || '#3b82f6';
      const title = domEl('span', 'gsearch-row-title');
      appendHighlightedText(title, f.folderLabel || f.title, terms);
      btn.append(fIco, title, domEl('span', 'gsearch-row-folder', '打开项目主页'));
      btn.onmouseenter = () => setGlobalSearchCursor(idx);
      btn.onclick = run;
      listEl.append(btn);
    }
  }

  if (results.length) {
    listEl.append(domEl('div', 'gsearch-section-label', `匹配的对话与交流内容 (${results.length})`));
    for (const item of results) {
      const idx = gsearchFlatActions.length;
      const jumpDefault = () => {
        closeSearch();
        void openChatAndJumpToMessage(item.id, typeof item.bestMatchIndex === 'number' ? item.bestMatchIndex : -1);
      };
      gsearchFlatActions.push(jumpDefault);

      const card = document.createElement('div');
      card.className = 'gsearch-card';
      card.dataset.gsearchIdx = String(idx);
      card.setAttribute('aria-selected', String(idx === 0));
      card.onmouseenter = () => setGlobalSearchCursor(idx);

      const headBtn = document.createElement('button');
      headBtn.type = 'button';
      headBtn.className = 'gsearch-card-head';
      headBtn.onclick = jumpDefault;

      const titleWrap = domEl('div', 'gsearch-card-title-wrap');
      const titleEl = domEl('span', 'gsearch-card-title');
      appendHighlightedText(titleEl, item.title || '新对话', terms);
      titleWrap.append(titleEl);
      if (item.createdBy === 'ai') titleWrap.append(domEl('span', 'gsearch-pill is-ai', 'AI'));
      if (item.archived) titleWrap.append(domEl('span', 'gsearch-pill is-archived', '已归档'));

      const metaRight = domEl('div', 'gsearch-card-meta');
      metaRight.append(
        domEl('span', 'gsearch-card-folder', item.folderLabel || basenameOf(item.cwd)),
        domEl('span', 'gsearch-card-dot', '·'),
        domEl('span', 'gsearch-card-time', formatRelativeDateBucket(item.updatedAt))
      );
      if (item.matchCount > 1) {
        metaRight.append(domEl('span', 'gsearch-hit-count', `${item.matchCount} 处匹配`));
      }
      headBtn.append(titleWrap, metaRight);
      card.append(headBtn);

      const matches = Array.isArray(item.matches) && item.matches.length
        ? item.matches.slice(0, 2)
        : (item.snippet ? [{ msgIndex: item.bestMatchIndex ?? -1, role: item.role || '', snippet: item.snippet }] : []);

      if (matches.length) {
        const snWrap = domEl('div', 'gsearch-snippets');
        for (const m of matches) {
          const snBtn = document.createElement('button');
          snBtn.type = 'button';
          snBtn.className = 'gsearch-snippet-row';
          snBtn.title = '点击直达该条消息';
          snBtn.onclick = (e) => {
            e.stopPropagation();
            closeSearch();
            void openChatAndJumpToMessage(item.id, m.msgIndex);
          };
          if (m.role) {
            snBtn.append(domEl('span', 'gsearch-role-tag ' + (m.role === 'user' ? 'is-user' : 'is-ai'), m.role === 'user' ? '你' : 'AI'));
          }
          const snText = domEl('span', 'gsearch-snippet-text');
          appendHighlightedText(snText, m.snippet, terms);
          snBtn.append(snText);
          snWrap.append(snBtn);
        }
        card.append(snWrap);
      }

      listEl.append(card);
    }
  }

  statsEl.textContent = `找到 ${results.length} 个对话 · ${data?.totalHits || results.length} 处匹配 · ${data?.durationMs ?? 0}ms`;
}

function openSearch() {
  const dlg = $('#global-search-dialog');
  if (!dlg) return;
  searchExpanded = true;
  const activeScope = activeProjectHubPath || (chat?.cwd && chat.cwd !== localWorkspace ? chat.cwd : '');
  const scopeBtn = $('#gsearch-scope-btn');
  if (scopeBtn) {
    scopeBtn.hidden = !activeScope;
    if (!activeScope) {
      gsearchState.currentProjectOnly = false;
      scopeBtn.setAttribute('aria-pressed', 'false');
    } else {
      scopeBtn.textContent = `仅「${basenameOf(activeScope)}」`;
    }
  }
  if (!dlg.open) dlg.showModal();
  const inp = $('#gsearch-input');
  inp.focus();
  inp.select();
  if (inp.value.trim()) void runGlobalSearch();
  else renderGlobalSearchEmptyState();
}

function closeSearch() {
  searchExpanded = false;
  searchResults = null;
  searchFolders = [];
  const dlg = $('#global-search-dialog');
  if (dlg?.open) dlg.close();
  const sq = $('#session-query');
  if (sq) sq.value = '';
  const sc = $('#search-clear');
  if (sc) sc.hidden = true;
  $('.workspace-header')?.classList.remove('is-searching');
}

$('#search-toggle').onclick = () => guard.safeSync('全局检索', () => openSearch());
$('#sidebar-search-btn')?.addEventListener('click', () => guard.safeSync('全局检索', () => openSearch()));
$('#gsearch-clear').onclick = () => {
  $('#gsearch-input').value = '';
  $('#gsearch-clear').hidden = true;
  renderGlobalSearchEmptyState();
  $('#gsearch-input').focus();
};
$('#global-search-dialog').addEventListener('click', (e) => {
  if (e.target === $('#global-search-dialog')) closeSearch();
});
$('#global-search-dialog').addEventListener('close', () => {
  searchExpanded = false;
});
$('#gsearch-input').addEventListener('input', () => {
  const q = $('#gsearch-input').value.trim();
  $('#gsearch-clear').hidden = !q;
  clearTimeout(searchDebounce);
  if (!q) { renderGlobalSearchEmptyState(); return; }
  searchDebounce = setTimeout(() => void runGlobalSearch(), 140);
});
$('#gsearch-input').addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); closeSearch(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); setGlobalSearchCursor(gsearchCursor + 1); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); setGlobalSearchCursor(gsearchCursor - 1); return; }
  if (e.key === 'Enter') {
    e.preventDefault();
    const fn = gsearchFlatActions[gsearchCursor];
    if (fn) fn();
  }
});
$('#gsearch-filters').addEventListener('click', (e) => {
  const btn = e.target.closest('button.gsearch-chip');
  if (!btn) return;
  if (btn.id === 'gsearch-scope-btn') {
    gsearchState.currentProjectOnly = !gsearchState.currentProjectOnly;
    btn.setAttribute('aria-pressed', String(gsearchState.currentProjectOnly));
  } else {
    const grp = btn.closest('[data-fgroup]');
    const keyName = grp?.dataset.fgroup;
    if (!keyName) return;
    gsearchState[keyName] = btn.dataset.fval;
    for (const sib of grp.querySelectorAll('button.gsearch-chip')) {
      sib.setAttribute('aria-pressed', String(sib === btn));
    }
  }
  void runGlobalSearch();
  $('#gsearch-input').focus();
});

$('#search-clear').onclick = closeSearch;
$('#session-query').oninput = () => {
  const q = $('#session-query').value.trim();
  if (q) {
    $('#gsearch-input').value = q;
    $('#session-query').value = '';
    openSearch();
  }
};
$('#session-query').onkeydown = (e) => {
  if (e.key === 'Escape') closeSearch();
};

// --- View Options Popover ---
$('#view-options-btn').onclick = () => {
  const pop = $('#view-options-menu');
  pop.replaceChildren();
  const sections = [
    {
      title: '分组方式',
      key: 'groupBy',
      items: [
        { val: 'workspace', label: '按工作区', ico: 'workspace-tree-outline' },
        { val: 'flat', label: '单列表', ico: 'flat-list-outline' }
      ]
    },
    {
      title: '排序方式',
      key: 'orderBy',
      items: [
        { val: 'updated', label: '最近更新', ico: 'clock-outline' },
        { val: 'manual', label: '创建时间', ico: 'chevrons-up-down-outline' }
      ]
    },
    {
      title: '筛选会话',
      key: 'archiveFilter',
      items: [
        { val: 'hide', label: '隐藏已归档', ico: 'archive-off-outline' },
        { val: 'all', label: '全部对话', ico: 'archive-outline' },
        { val: 'only', label: '仅显示已归档', ico: 'archive-check-outline' }
      ]
    }
  ];
  sections.forEach((sec, idx) => {
    if (idx > 0) {
      const sep = document.createElement('div');
      sep.className = 'menu-sep';
      pop.append(sep);
    }
    const hdr = document.createElement('div');
    hdr.className = 'menu-group-header';
    hdr.textContent = sec.title;
    pop.append(hdr);
    for (const item of sec.items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-item';
      const active = prefs[sec.key] === item.val;
      b.append(icon(item.ico, { size: 15 }), document.createTextNode(item.label));
      if (active) {
        const chk = document.createElement('span');
        chk.className = 'menu-item-check';
        chk.append(icon('check-outline', { size: 14 }));
        b.append(chk);
      }
      b.onclick = () => {
        closePopovers();
        if (sec.key === 'archiveFilter' && item.val === 'only' && activeColorFilter) {
          activeColorFilter = '';
        }
        void savePreferences({ [sec.key]: item.val });
      };
      pop.append(b);
    }
  });

  // Apple-style Color Tag Filter (excludes archived chats)
  const countsByTag = new Map();
  for (const c of chats) {
    if (c.archived || !c.colorTag || !CHAT_COLOR_LABEL_MAP.has(c.colorTag)) continue;
    countsByTag.set(c.colorTag, (countsByTag.get(c.colorTag) || 0) + 1);
  }
  const hasAuroraActive = (countsByTag.get(CHAT_COLOR_AURORA.id) || 0) > 0;
  const activeColorLabel = activeColorFilter ? CHAT_COLOR_LABEL_MAP.get(activeColorFilter) : '';
  const activeColorCount = activeColorFilter ? (countsByTag.get(activeColorFilter) || 0) : 0;
  const filterColorSec = buildColorSwatchSection({
    title: '按颜色筛选',
    defaultName: activeColorLabel ? `${activeColorLabel} · ${activeColorCount}` : '全部',
    selectedId: activeColorFilter,
    includeAurora: Boolean(prefs.auroraEasterUnlocked || activeColorFilter === CHAT_COLOR_AURORA.id || hasAuroraActive),
    countsByTag,
    getTitle: (tag, isSelected, count) => isSelected
      ? `${tag.label}（点击退出颜色筛选）`
      : `筛选${tag.label}标签（${count} 个活跃对话，不含已归档）`,
    getHoverText: (tag, _isSelected, count) => `${tag.label} · ${count}`,
    onPick: (tag, isSelected) => {
      closePopovers();
      activeColorFilter = isSelected ? '' : tag.id;
      renderSidebar();
    },
    onClear: () => {
      closePopovers();
      activeColorFilter = '';
      renderSidebar();
    },
    clearTitle: '退出颜色筛选',
    clearHoverText: '显示全部'
  });
  pop.append(filterColorSec);

  openPopover(pop, $('#view-options-btn'), { align: 'left', prefer: 'down' });
};

// --- Add Workspace / Hero Workspace Switcher ---
$('#add-workspace-btn').onclick = () => {
  const pop = $('#workspace-add-menu');
  pop.replaceChildren();
  const pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.className = 'menu-item';
  pickBtn.append(icon('folder-open-outline', { size: 15 }), document.createTextNode('选择本机文件夹打开…'));
  pickBtn.onclick = () => {
    closePopovers();
    void pickDirectory(async (dir) => {
      await api('workspaces', { path: dir });
      await createChat(dir);
    });
  };
  const projBtn = document.createElement('button');
  projBtn.type = 'button';
  projBtn.className = 'menu-item';
  projBtn.append(icon('project-add-outline', { size: 15 }), document.createTextNode('新建项目分区…'));
  projBtn.onclick = () => {
    closePopovers();
    openCreateProjectDialog(null);
  };
  pop.append(pickBtn, projBtn);
  openPopover(pop, $('#add-workspace-btn'), { align: 'left', prefer: 'down' });
};

function openWorkspaceSwitcher(anchor) {
  const pop = $('#hero-workspace-menu');
  pop.replaceChildren();
  const hdr = document.createElement('div');
  hdr.className = 'menu-group-header';
  hdr.textContent = '切换新对话工作区';
  pop.append(hdr);

  for (const ws of workspaces) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item';
    b.append(icon('folder-open', { size: 15 }), document.createTextNode(basenameOf(ws.path)));
    if (chat?.cwd === ws.path) {
      const chk = document.createElement('span');
      chk.className = 'menu-item-check';
      chk.append(icon('check-outline', { size: 14 }));
      b.append(chk);
    }
    b.onclick = () => {
      closePopovers();
      void createChat(ws.path);
    };
    pop.append(b);
  }
  const sep = document.createElement('div');
  sep.className = 'menu-sep';
  const pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.className = 'menu-item';
  pickBtn.append(icon('project-add-outline', { size: 15 }), document.createTextNode('浏览其他文件夹…'));
  pickBtn.onclick = () => {
    closePopovers();
    void pickDirectory(async (dir) => {
      await api('workspaces', { path: dir });
      await createChat(dir);
    });
  };
  pop.append(sep, pickBtn);
  openPopover(pop, anchor, { align: 'left', prefer: 'down' });
}

$('#hero-workspace-btn').onclick = () => openWorkspaceSwitcher($('#hero-workspace-btn'));
$('#header-workspace-chip').onclick = () => {
  rightbar.toggle(true);
  rightbar.setTab('files');
};

// --- Open In External App Menu ---
$('#open-in-btn').onclick = () => {
  if (!chat) return;
  const pop = $('#open-in-menu');
  pop.replaceChildren();
  const targets = [
    { id: 'finder', label: '在访达中显示', ico: 'folder-open-outline' },
    { id: 'terminal', label: '在终端打开目录', ico: 'code-outline' },
    { id: 'vscode', label: '在 VS Code 中打开', ico: 'right-up-outline' },
    { id: 'cursor', label: '在 Cursor 中打开', ico: 'right-up-outline' },
    { id: 'antigravity', label: '在 Antigravity IDE 中打开', ico: 'right-up-outline' }
  ];
  for (const t of targets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item';
    b.append(icon(t.ico, { size: 15 }), document.createTextNode(t.label));
    b.onclick = async () => {
      closePopovers();
      try { await api(chatPath('open-in'), { target: t.id }); }
      catch (err) { showToast(err.message, 'error'); }
    };
    pop.append(b);
  }
  openPopover(pop, $('#open-in-btn'), { align: 'right', prefer: 'down' });
};

// --- Permission Mode Popover & Plan Chip ---
$('#permission-mode').onclick = () => {
  if (!chat) return;
  const pop = $('#permission-menu');
  pop.replaceChildren();
  const current = chat.permissionMode || 'turbo';

  for (const m of PERMISSION_MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'perm-option';
    btn.setAttribute('aria-pressed', String(m.id === current));
    btn.append(permissionIcon(m.id, 16));

    const txt = document.createElement('div');
    txt.className = 'perm-option-text';
    const title = document.createElement('div');
    title.className = 'perm-option-title';
    title.textContent = m.name;
    const desc = document.createElement('div');
    desc.className = 'perm-option-desc';
    desc.textContent = m.description;
    txt.append(title, desc);
    btn.append(txt);

    if (m.id === current) {
      const chk = document.createElement('span');
      chk.className = 'menu-item-check';
      chk.append(icon('check-outline', { size: 14 }));
      btn.append(chk);
    }

    btn.onclick = () => {
      closePopovers();
      void setPermissionMode(m.id);
    };
    pop.append(btn);
  }
  openPopover(pop, $('#permission-mode'), { align: 'left', prefer: 'up' });
};

async function setPermissionMode(modeId) {
  if (!chat || configuring || loadingChatOptions || running) return;
  const prev = chat.permissionMode || 'turbo';
  if (modeId === 'plan' && prev !== 'plan') {
    localStorage.setItem('aw.lastNonPlanMode', prev);
  }
  configuring = true;
  updateControls();
  try {
    const res = await (await api(chatPath('permission-mode'), { mode: modeId })).json();
    chat.permissionMode = res.permissionMode;
    showToast('权限模式已切换为：' + (PERMISSION_MODES.find(m => m.id === res.permissionMode)?.name || res.permissionMode));
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    configuring = false;
    updateControls();
  }
}

$('#plan-chip').onclick = () => {
  const restore = localStorage.getItem('aw.lastNonPlanMode') || 'turbo';
  void setPermissionMode(restore === 'plan' ? 'turbo' : restore);
};

// --- Model & Effort Popover ---
const GEMINI_DESKTOP_PRESET_MODELS = [
  { label: '自动、根据需求调整回答', display: '自动（根据需求调整回答）' },
  { label: '日常帮助、4 Hydrogen', display: '4 Hydrogen（日常帮助）' },
  { label: '更深入的分析、4 Neon', display: '4 Neon（更深入的分析）' },
  { label: '代码和复杂工作、4 Carbon', display: '4 Carbon（代码和复杂工作）' }
];

function shortGeminiDesktopModelName(rawLabel = '') {
  const s = String(rawLabel || '').trim();
  if (!s) return 'Gemini 桌面端';
  const preset = GEMINI_DESKTOP_PRESET_MODELS.find(p => p.label === s);
  if (preset) return preset.display.split('（')[0];
  const parts = s.split('、');
  return parts.length > 1 ? parts[parts.length - 1].trim() : s;
}

function displayModel() {
  if (isGeminiDirectOn()) {
    $('#model-name').textContent = shortGeminiDesktopModelName(chat?.geminiDirect?.model);
    $('#effort-name').textContent = chat?.geminiDirect?.mode === 'task' ? '项目目录模式' : '静默对话';
    renderQuotaDisplays();
    return;
  }
  const model = getOption('model');
  const effort = getOption('thought_level');
  $('#model-name').textContent = model?.options?.find(x => x.value === model.currentValue)?.name || '正在连接';
  $('#effort-name').textContent = effort?.options?.find(x => x.value === effort.currentValue)?.name || '';
  renderQuotaDisplays();
}

function modelGroupName(opt) {
  const v = String(opt.value || '').toLowerCase();
  const n = String(opt.name || '').toLowerCase();
  if (v.includes('orchestrator') || n.includes('orchestrator')) return 'Orchestrator 多智能体编排';
  if (v.includes('gemini-4') || n.includes('gemini 4')) return 'Gemini 4 系列';
  if (v.includes('gemini-3') || n.includes('gemini 3')) return 'Gemini 3 系列';
  if (v.includes('claude') || n.includes('claude')) return 'Claude 系列';
  return '其他模型';
}

const MODEL_TOOLTIP_DELAY_MS = 500;
let modelTipShowTimer = 0;
let modelTipHideTimer = 0;
let modelTipActiveTrigger = null;

const modelInfoTooltipEl = $('#model-info-tooltip');
if (modelInfoTooltipEl) {
  modelInfoTooltipEl.addEventListener('pointerenter', () => {
    clearTimeout(modelTipHideTimer);
    modelTipHideTimer = 0;
  });
  modelInfoTooltipEl.addEventListener('pointerleave', () => {
    scheduleHideModelInfoTooltip();
  });
}

function hideModelInfoTooltip() {
  clearTimeout(modelTipShowTimer);
  clearTimeout(modelTipHideTimer);
  modelTipShowTimer = 0;
  modelTipHideTimer = 0;
  if (modelTipActiveTrigger) {
    modelTipActiveTrigger.removeAttribute('data-active');
    modelTipActiveTrigger = null;
  }
  if (modelInfoTooltipEl) modelInfoTooltipEl.hidden = true;
}

function scheduleHideModelInfoTooltip() {
  clearTimeout(modelTipShowTimer);
  modelTipShowTimer = 0;
  clearTimeout(modelTipHideTimer);
  modelTipHideTimer = setTimeout(() => hideModelInfoTooltip(), 140);
}

function showModelInfoTooltip(trigger, guide, anchorMenu) {
  if (!modelInfoTooltipEl || !guide || !trigger?.isConnected) return;
  clearTimeout(modelTipShowTimer);
  clearTimeout(modelTipHideTimer);
  modelTipShowTimer = 0;
  modelTipHideTimer = 0;

  if (modelTipActiveTrigger && modelTipActiveTrigger !== trigger) {
    modelTipActiveTrigger.removeAttribute('data-active');
  }
  modelTipActiveTrigger = trigger;
  trigger.setAttribute('data-active', 'true');

  modelInfoTooltipEl.replaceChildren();
  const header = document.createElement('div');
  header.className = 'model-tip-header';
  const title = document.createElement('span');
  title.className = 'model-tip-title';
  title.textContent = guide.title;
  header.append(title);
  if (guide.badge) {
    const badge = document.createElement('span');
    badge.className = 'model-tip-badge';
    badge.textContent = guide.badge;
    header.append(badge);
  }
  modelInfoTooltipEl.append(header);

  const sections = document.createElement('div');
  sections.className = 'model-tip-sections';
  for (const sec of guide.sections || []) {
    const row = document.createElement('div');
    row.className = 'model-tip-row' + (sec.highlight ? ' model-tip-when' : '');
    const lbl = document.createElement('div');
    lbl.className = 'model-tip-label';
    lbl.textContent = sec.label;
    const txt = document.createElement('div');
    txt.className = 'model-tip-text';
    txt.textContent = sec.text;
    row.append(lbl, txt);
    sections.append(row);
  }
  modelInfoTooltipEl.append(sections);

  modelInfoTooltipEl.hidden = false;
  modelInfoTooltipEl.style.left = '0px';
  modelInfoTooltipEl.style.top = '0px';

  const tipRect = modelInfoTooltipEl.getBoundingClientRect();
  const trigRect = trigger.getBoundingClientRect();
  const menuRect = anchorMenu ? anchorMenu.getBoundingClientRect() : trigRect;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let left;
  let sidePlaced = true;
  if (menuRect.left - tipRect.width - 10 >= 12) {
    left = menuRect.left - tipRect.width - 10;
  } else if (menuRect.right + 10 + tipRect.width <= vw - 12) {
    left = menuRect.right + 10;
  } else {
    sidePlaced = false;
    left = Math.max(12, Math.min(trigRect.right - tipRect.width, vw - tipRect.width - 12));
  }

  let top;
  if (sidePlaced) {
    top = Math.max(12, Math.min(trigRect.top - 12, vh - tipRect.height - 12));
  } else if (menuRect.top - tipRect.height - 8 >= 12) {
    top = menuRect.top - tipRect.height - 8;
  } else {
    top = Math.max(12, Math.min(trigRect.bottom + 8, vh - tipRect.height - 12));
  }

  modelInfoTooltipEl.style.left = Math.round(left) + 'px';
  modelInfoTooltipEl.style.top = Math.round(top) + 'px';
}

function attachModelInfoHover(trigger, guide, anchorMenu, { clickToggle = false } = {}) {
  trigger.addEventListener('pointerenter', () => {
    clearTimeout(modelTipHideTimer);
    modelTipHideTimer = 0;
    clearTimeout(modelTipShowTimer);
    modelTipShowTimer = setTimeout(() => {
      showModelInfoTooltip(trigger, guide, anchorMenu);
    }, MODEL_TOOLTIP_DELAY_MS);
  });
  trigger.addEventListener('pointerleave', () => {
    scheduleHideModelInfoTooltip();
  });
  if (clickToggle) {
    trigger.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (modelTipActiveTrigger === trigger && modelInfoTooltipEl && !modelInfoTooltipEl.hidden) {
        hideModelInfoTooltip();
      } else {
        showModelInfoTooltip(trigger, guide, anchorMenu);
      }
    });
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (modelTipActiveTrigger === trigger && modelInfoTooltipEl && !modelInfoTooltipEl.hidden) {
          hideModelInfoTooltip();
        } else {
          showModelInfoTooltip(trigger, guide, anchorMenu);
        }
      }
    });
  }
}

function getModelGuide(item) {
  const v = String(item?.value || '').toLowerCase();
  const n = String(item?.name || '').toLowerCase();
  const text = v + ' ' + n;
  const title = item?.name || item?.value || '模型说明';

  if (text.includes('orchestrator')) {
    if (text.includes('neon')) {
      return {
        tag: '（主力编排 · 省额提速）',
        title,
        badge: 'Neon 规划 + Hydrogen 执行',
        sections: [
          { label: '什么时候用', text: '大多数多步骤中大型开发任务——既需要写/改较多代码并跑测试，又想保持 Neon 的高准确度，同时比纯 Neon 更省额度、更快跑完。', highlight: true },
          { label: '工作方式', text: '动态分工：Neon 负责需求分析、方案设计与关键卡点纠偏，Hydrogen 负责具体写代码、改文件与执行测试，在单会话内无缝交接。' },
          { label: '编排偏向', text: '面向日常中大型工程落地的多智能体路由编排，在保证高准确率的同时显著压缩耗时与 Token 消耗。' }
        ]
      };
    }
    if (text.includes('carbon')) {
      return {
        tag: '（顶配规划 · 高速执行）',
        title,
        badge: 'Carbon 规划 + Hydrogen 执行',
        sections: [
          { label: '什么时候用', text: '超大型重构或高难度新项目从零搭建——既想要 Carbon 级别的顶配架构规划，又不想让 Carbon 逐行写样板代码拖慢速度或狂烧额度。', highlight: true },
          { label: '工作方式', text: 'Carbon 先深度分析依赖并制定严密蓝图，Hydrogen 按蓝图高速写码与测试；一旦遇阻或出现歧义，自动切回 Carbon 重新决策。' },
          { label: '编排偏向', text: '面向超复杂长周期工程的多智能体编排模式，以更低消耗、更快速度拿到接近纯 Carbon 的最终效果。' }
        ]
      };
    }
    if (text.includes('argon')) {
      return {
        tag: '（高效编排 · 快速落地）',
        title,
        badge: 'Argon 规划 + Hydrogen 执行',
        sections: [
          { label: '什么时候用', text: '需要较快节奏完成的多步开发或分析任务，兼顾前沿推理与高速批量执行。', highlight: true },
          { label: '工作方式', text: 'Argon 负责快速梳理逻辑与决策，Hydrogen 负责具体执行与验证。' },
          { label: '编排偏向', text: '偏重高响应效率的多智能体动态编排模式。' }
        ]
      };
    }
    return {
      tag: '（多智能体动态编排）',
      title,
      badge: '强脑规划 + 快手执行',
      sections: [
        { label: '什么时候用', text: '包含复杂规划与大量执行步骤的工程任务，兼顾高层决策质量与执行速度。', highlight: true },
        { label: '工作方式', text: '在重型规划模型与高速执行模型之间自动切换，节省额度并缩短完成时间。' }
      ]
    };
  }

  if (text.includes('neon')) {
    return {
      tag: '（日常主力 · 复杂编码）',
      title,
      badge: '中高阶主力',
      sections: [
        { label: '什么时候用', text: '日常主力开发、中大型项目多文件编码与 Debug、需要高可控性和低幻觉的复杂交互任务（拿不准选啥时优先选它）。', highlight: true },
        { label: '擅长点', text: '跨文件代码实战极强、多步骤指令遵循度高、幻觉/编造率极低；对话中途打断纠偏跟进最顺滑，速度与智力最均衡。' },
        { label: '训练偏向', text: '在 Carbon 底座上针对 Coding Agent（编程智能体）与企业级工作流专项后训练，重点强化工具调用、减少冗余读文件及长会话上下文压缩。' }
      ]
    };
  }

  if (text.includes('carbon')) {
    return {
      tag: '（极难架构 · 深度推理）',
      title,
      badge: '旗舰重型推理',
      sections: [
        { label: '什么时候用', text: '极难的顶层架构设计、超大规模跨模块重构、深度安全审计、前沿科研/复杂数学推理，且不急着秒回的硬骨头任务。', highlight: true },
        { label: '擅长点', text: '全系列能力上限最高，最擅长长周期（Long-Horizon）复杂规划、深层 Bug 根因排查、多维度权衡与严密逻辑验证。' },
        { label: '训练偏向', text: '偏向极致推理深度与详尽假设检验，思考阶段投入大量思维链推演方案并反复核验边界条件，以更高耗时和算力换取最高准确率。' }
      ]
    };
  }

  if (text.includes('argon')) {
    return {
      tag: '（高效推理 · 干脆利落）',
      title,
      badge: '高效前沿推理',
      sections: [
        { label: '什么时候用', text: '需要前沿逻辑推理但更看重出字快/回复干脆、单文件审查、金融/法务/企业文档分析，或视觉/多模态推理任务。', highlight: true },
        { label: '擅长点', text: '同属前沿推理档位，但单轮响应比 Carbon 更快、思考 Token 更省，适合需要快速给出高质量判断的复杂分析与多模态理解。' },
        { label: '训练偏向', text: '偏向高效前沿推理与低延迟输出，压缩了冗余思考链让回答更凝练（超长周期重度多工具 Agent 场景下稳健度不如专项强化的 Neon / Carbon）。' }
      ]
    };
  }

  if (text.includes('hydrogen')) {
    return {
      tag: '（极速省额 · 轻量日常）',
      title,
      badge: '高速轻量执行',
      sections: [
        { label: '什么时候用', text: '日常轻度问答、写简单脚本/样板代码、改小 Bug、文本润色翻译、批量处理杂活，或者追求极速响应和省额度时。', highlight: true },
        { label: '擅长点', text: '响应速度最快、消耗成本最低，同时依然保留百万级上下文窗口，日常轻中度代码与问答完全够用。' },
        { label: '训练偏向', text: '偏向高吞吐、低延迟与高频执行效率，主打快速落地明确指令，也是多智能体编排中负责干脏活累活的“快手”。' }
      ]
    };
  }

  if (item?.description) {
    return {
      tag: '',
      title,
      badge: modelGroupName(item),
      sections: [
        { label: '模型说明', text: item.description, highlight: true }
      ]
    };
  }

  return null;
}

function getEffortGuide(ef) {
  const key = (String(ef?.value || '') + ' ' + String(ef?.name || '')).toLowerCase();
  if (key.includes('extra') || key.includes('xhigh') || key.includes('max')) {
    return {
      title: '推理深度：Extra',
      badge: '极限深度',
      sections: [
        { label: '什么时候用', text: '死磕疑难杂症、硬核数学/算法、顶层架构或安全评审，愿意多等一会儿换取最高质量。', highlight: true }
      ]
    };
  }
  if (key.includes('high')) {
    return {
      title: '推理深度：High',
      badge: '默认推荐',
      sections: [
        { label: '什么时候用', text: '日常复杂开发、多文件排错与中大型任务，质量与速度的推荐默认档位。', highlight: true }
      ]
    };
  }
  if (key.includes('medium') || key.includes('med')) {
    return {
      title: '推理深度：Medium',
      badge: '均衡档',
      sections: [
        { label: '什么时候用', text: '常规功能开发、普通代码阅读、方案整理与一般文档编写。', highlight: true }
      ]
    };
  }
  if (key.includes('low') || key.includes('min')) {
    return {
      title: '推理深度：Low',
      badge: '极速档',
      sections: [
        { label: '什么时候用', text: '简单问答、微调改字、快速查资料，追求秒回与最低消耗。', highlight: true }
      ]
    };
  }
  return null;
}

const EFFORT_OVERVIEW_GUIDE = {
  title: '推理深度搭配指南',
  badge: '按需切换',
  sections: [
    { label: 'Low（极速）', text: '简单问答、微调改字、追求秒回。' },
    { label: 'Medium（均衡）', text: '常规功能开发、普通代码阅读与文档整理。' },
    { label: 'High（推荐默认）', text: '日常复杂开发、多文件排错，综合表现最稳。', highlight: true },
    { label: 'Extra（极限思考）', text: '死磕疑难杂症、硬核数学/算法/架构评审，愿意多等一会儿换最高质量。' }
  ]
};

function effortShortTitle(ef) {
  const key = (String(ef?.value || '') + ' ' + String(ef?.name || '')).toLowerCase();
  if (key.includes('extra') || key.includes('xhigh') || key.includes('max')) return '极高';
  if (key.includes('high')) return '高度';
  if (key.includes('medium') || key.includes('med')) return '中度';
  if (key.includes('low') || key.includes('min')) return '轻度';
  return ef?.name || '默认';
}

function positionModelPopover(pop, anchor) {
  if (!pop || pop.hidden) return;
  const rect = anchor ? anchor.getBoundingClientRect() : { left: 20, right: 20, top: 20, bottom: 20 };
  pop.style.left = '0px';
  pop.style.top = '0px';
  const menuRect = pop.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = rect.right - menuRect.width;
  left = Math.max(12, Math.min(left, vw - menuRect.width - 12));
  let top = rect.top - menuRect.height - 8;
  if (top < 12) top = Math.min(vh - menuRect.height - 12, rect.bottom + 8);
  pop.style.left = Math.round(left) + 'px';
  pop.style.top = Math.round(top) + 'px';
}

$('#model').onclick = () => {
  if (isGeminiDirectOn()) {
    const pop = $('#model-menu');
    const anchor = $('#model');
    function renderGeminiDirectMenu() {
      pop.setAttribute('data-view', 'models');
      pop.replaceChildren();
      const wrap = domEl('div', 'model-list-view');
      const hdr = domEl('div', 'gemini-direct-menu-head');
      hdr.append(domEl('span', 'model-list-heading', 'Gemini 桌面端配置'));
      const curMode = chat?.geminiDirect?.mode === 'task' ? 'task' : 'chat';
      const rfModelsBtn = domEl('button', 'quota-link-btn', geminiBridgeState?.refreshingModels ? '读取中…' : '刷新模型');
      rfModelsBtn.type = 'button';
      rfModelsBtn.disabled = Boolean(geminiBridgeState?.refreshingModels);
      rfModelsBtn.onclick = async () => {
        rfModelsBtn.disabled = true;
        rfModelsBtn.textContent = '读取中…';
        await triggerGeminiBridgeModelsRefresh(curMode);
        if (!pop.hidden) renderGeminiDirectMenu();
      };
      hdr.append(rfModelsBtn);
      wrap.append(hdr);
      wrap.append(domEl('div', 'gemini-direct-menu-sub', '当前消耗本机 Gemini 桌面端额度，不消耗 Antigravity 额度。'));

      const listBox = domEl('div', 'model-list-scroll');
      listBox.append(domEl('div', 'menu-group-header', '运行模式'));
      for (const [mId, mTitle] of [
        ['chat', '静默对话模式（推荐 · 不弹窗）'],
        ['task', '项目目录模式（授权当前文件夹）']
      ]) {
        const row = domEl('button', 'menu-item model-menu-item');
        row.type = 'button';
        row.setAttribute('aria-pressed', String(curMode === mId));
        row.append(domEl('span', 'model-item-main', mTitle));
        const chk = domEl('span', 'model-item-check-slot');
        if (curMode === mId) chk.append(icon('check-outline', { size: 13 }));
        row.append(chk);
        row.onclick = async () => {
          closePopovers();
          await setGeminiDirectConfig({ mode: mId, model: '' });
        };
        listBox.append(row);
      }

      listBox.append(domEl('div', 'menu-group-header', '桌面端模型（Gemini 4 系列）'));
      const cached = geminiBridgeState?.modelsByMode?.[curMode];
      const liveModels = Array.isArray(cached?.models) ? cached.models : [];
      const curModel = chat?.geminiDirect?.model || '';

      const defRow = domEl('button', 'menu-item model-menu-item');
      defRow.type = 'button';
      defRow.setAttribute('aria-pressed', String(!curModel));
      defRow.append(domEl('span', 'model-item-main', '跟随 Gemini 桌面端当前默认'));
      const defChk = domEl('span', 'model-item-check-slot');
      if (!curModel) defChk.append(icon('check-outline', { size: 13 }));
      defRow.append(defChk);
      defRow.onclick = async () => {
        closePopovers();
        await setGeminiDirectConfig({ model: '' });
      };
      listBox.append(defRow);

      const displayList = liveModels.length
        ? liveModels.map(m => {
            const p = GEMINI_DESKTOP_PRESET_MODELS.find(x => x.label === m.label);
            return { label: m.label, display: (p ? p.display : m.label) + (m.selected ? '（桌面当前）' : '') };
          })
        : GEMINI_DESKTOP_PRESET_MODELS;

      for (const m of displayList) {
        const row = domEl('button', 'menu-item model-menu-item');
        row.type = 'button';
        row.setAttribute('aria-pressed', String(curModel === m.label));
        row.append(domEl('span', 'model-item-main', m.display));
        const chk = domEl('span', 'model-item-check-slot');
        if (curModel === m.label) chk.append(icon('check-outline', { size: 13 }));
        row.append(chk);
        row.onclick = async () => {
          closePopovers();
          await setGeminiDirectConfig({ model: m.label });
        };
        listBox.append(row);
      }
      if (cached?.error) {
        listBox.append(domEl('div', 'gemini-direct-menu-sub', cached.error));
      } else if (!liveModels.length) {
        listBox.append(domEl('div', 'gemini-direct-menu-sub', '已预置 Gemini 桌面端常用模型可直接点选；点右上角「刷新模型」可校验桌面端实时状态（Claude / GPT 仅在 Antigravity 模式下可用）。'));
      } else {
        listBox.append(domEl('div', 'gemini-direct-menu-sub', '提示：Gemini 桌面端支持其自有 Gemini 模型；如需使用 Claude / GPT，点左下角关闭「Gemini 桌面端」即可切回。'));
      }

      wrap.append(listBox);
      pop.append(wrap);
      positionModelPopover(pop, anchor);
    }
    renderGeminiDirectMenu();
    openPopover(pop, anchor, { align: 'right', prefer: 'up' });
    return;
  }
  const modelOpt = getOption('model');
  if (!modelOpt) return;
  const pop = $('#model-menu');
  const anchor = $('#model');
  let view = 'effort';
  let query = '';
  let highlightIdx = 0;

  function renderCurrentView({ reposition = false, anim = '' } = {}) {
    hideModelInfoTooltip();
    pop.setAttribute('data-view', view);
    pop.replaceChildren();
    if (view === 'models') renderModelListView();
    else renderEffortCardView({ anim });
    if (reposition) positionModelPopover(pop, anchor);
  }

  function renderEffortCardView({ anim = '' } = {}) {
    const curModelOpt = getOption('model') || modelOpt;
    const effortOpt = getOption('thought_level');
    const allModels = curModelOpt?.options || [];
    const curModel = allModels.find(m => m.value === curModelOpt.currentValue);
    const effortOptions = effortOpt?.options || [];
    let currentEffortIdx = Math.max(0, effortOptions.findIndex(e => e.value === effortOpt?.currentValue));
    const currentEffort = effortOptions[currentEffortIdx];

    const card = document.createElement('div');
    card.className = 'model-effort-card';
    if (anim) card.setAttribute('data-anim', anim);

    const head = document.createElement('div');
    head.className = 'model-effort-head';

    // Left symmetric spacer (no fake fast-mode button)
    const leftSpacer = document.createElement('span');
    leftSpacer.setAttribute('aria-hidden', 'true');

    // Center: Effort title + clickable model selector link
    const center = document.createElement('div');
    center.className = 'model-head-center';
    const titleEl = document.createElement('div');
    titleEl.className = 'model-effort-title';
    titleEl.textContent = currentEffort ? effortShortTitle(currentEffort) : '标准';

    const modelBtn = document.createElement('button');
    modelBtn.type = 'button';
    modelBtn.className = 'model-switch-link';
    const modelLabel = document.createElement('span');
    modelLabel.className = 'model-switch-link-name';
    modelLabel.textContent = curModel?.name || '选择模型';
    const chev = document.createElement('span');
    chev.className = 'model-switch-link-chev';
    chev.append(icon('chevron-right-outline', { size: 11 }));
    modelBtn.append(modelLabel, chev);
    modelBtn.onclick = () => {
      view = 'models';
      query = '';
      highlightIdx = 0;
      renderCurrentView({ reposition: true });
    };
    center.append(titleEl, modelBtn);

    // Right: Quiet reset-to-default button
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'model-head-icon-btn';
    resetBtn.setAttribute('aria-label', '恢复默认模型与推理深度');
    resetBtn.append(icon('refresh-outline', { size: 13 }));
    attachModelInfoHover(resetBtn, {
      title: '恢复默认推荐',
      badge: '一键重置',
      sections: [
        { label: '默认配置', text: '重置为日常主力推荐：Gemini 4 Neon · 高度（High）。', highlight: true }
      ]
    }, pop);
    resetBtn.onclick = async () => {
      hideModelInfoTooltip();
      const defModel = allModels.find(m => {
        const t = (String(m.value || '') + ' ' + String(m.name || '')).toLowerCase();
        return !t.includes('orchestrator') && t.includes('neon');
      }) || allModels[0];
      const defEffort = effortOptions.find(e => {
        const t = (String(e.value || '') + ' ' + String(e.name || '')).toLowerCase();
        return t.includes('high') && !t.includes('xhigh') && !t.includes('extra');
      }) || effortOptions[Math.min(1, effortOptions.length - 1)];

      const needModel = defModel && defModel.value !== curModelOpt.currentValue;
      const needEffort = defEffort && defEffort.value !== effortOpt?.currentValue;
      if (!needModel && !needEffort) {
        showToast('已是默认推荐配置');
        return;
      }
      if (needModel) await changeOption('model', defModel.value);
      if (needEffort) await changeOption('thought_level', defEffort.value);
      if (!pop.hidden) renderCurrentView({ reposition: true });
    };

    head.append(leftSpacer, center, resetBtn);
    card.append(head);

    // Bottom: Compact Apple-style capsule slider with continuous fluid drag + spring snap
    if (effortOptions.length > 0) {
      const count = effortOptions.length;
      const slider = document.createElement('div');
      slider.className = 'effort-slider';
      slider.setAttribute('role', 'slider');
      slider.setAttribute('aria-label', '推理深度');
      slider.setAttribute('aria-valuemin', '0');
      slider.setAttribute('aria-valuemax', String(count - 1));
      slider.setAttribute('aria-valuenow', String(currentEffortIdx));
      slider.setAttribute('aria-valuetext', effortShortTitle(currentEffort));
      slider.tabIndex = 0;

      const thumb = document.createElement('div');
      thumb.className = 'effort-slider-thumb';
      slider.append(thumb);

      const stopsWrap = document.createElement('div');
      stopsWrap.className = 'effort-slider-stops';
      const stopEls = [];

      function ratioFor(idx) {
        return count > 1 ? idx / (count - 1) : 0.5;
      }

      let lastLabelText = titleEl.textContent;
      function setTitleWithTick(text) {
        if (text === lastLabelText) return;
        lastLabelText = text;
        titleEl.textContent = text;
        titleEl.removeAttribute('data-tick');
        void titleEl.offsetWidth;
        titleEl.setAttribute('data-tick', 'true');
      }

      function applyRatioVisual(ratio, activeIdx) {
        const r = Math.max(0, Math.min(1, ratio));
        thumb.style.left = `calc(3px + (100% - 28px) * ${r})`;
        const clamped = Math.max(0, Math.min(count - 1, activeIdx));
        setTitleWithTick(effortShortTitle(effortOptions[clamped]));
        slider.setAttribute('aria-valuenow', String(clamped));
        slider.setAttribute('aria-valuetext', effortShortTitle(effortOptions[clamped]));
        stopEls.forEach((s, i) => s.setAttribute('data-active', String(i === clamped)));
      }

      effortOptions.forEach((ef, idx) => {
        const stop = document.createElement('div');
        stop.className = 'effort-slider-stop';
        const r = ratioFor(idx);
        stop.style.left = `calc(14px + (100% - 28px) * ${r})`;
        const dot = document.createElement('span');
        dot.className = 'effort-slider-dot';
        stop.append(dot);
        const efGuide = getEffortGuide(ef);
        if (efGuide) attachModelInfoHover(stop, efGuide, pop);
        stopsWrap.append(stop);
        stopEls.push(stop);
      });

      slider.append(stopsWrap);
      applyRatioVisual(ratioFor(currentEffortIdx), currentEffortIdx);

      let dragging = false;
      let previewIdx = currentEffortIdx;

      function ratioFromClientX(clientX) {
        const rect = slider.getBoundingClientRect();
        const span = Math.max(1, rect.width - 28);
        return Math.max(0, Math.min(1, (clientX - (rect.left + 14)) / span));
      }

      function idxFromRatio(t) {
        return count > 1 ? Math.round(t * (count - 1)) : 0;
      }

      async function commitIndex(idx) {
        const target = effortOptions[idx];
        if (!target) return;
        currentEffortIdx = idx;
        applyRatioVisual(ratioFor(idx), idx);
        const latestEffort = getOption('thought_level');
        if (latestEffort && target.value === latestEffort.currentValue) return;
        await changeOption('thought_level', target.value);
        if (!pop.hidden && view === 'effort') {
          const refreshed = getOption('thought_level');
          const syncedIdx = Math.max(0, (refreshed?.options || effortOptions).findIndex(e => e.value === refreshed?.currentValue));
          currentEffortIdx = syncedIdx;
          applyRatioVisual(ratioFor(syncedIdx), syncedIdx);
        }
      }

      slider.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        hideModelInfoTooltip();
        dragging = true;
        slider.setAttribute('data-dragging', 'true');
        slider.setPointerCapture(e.pointerId);
        const t = ratioFromClientX(e.clientX);
        previewIdx = idxFromRatio(t);
        applyRatioVisual(t, previewIdx);
      });

      slider.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const t = ratioFromClientX(e.clientX);
        previewIdx = idxFromRatio(t);
        applyRatioVisual(t, previewIdx);
      });

      const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        slider.removeAttribute('data-dragging');
        if (slider.hasPointerCapture(e.pointerId)) slider.releasePointerCapture(e.pointerId);
        void commitIndex(previewIdx);
      };
      slider.addEventListener('pointerup', endDrag);
      slider.addEventListener('pointercancel', endDrag);

      slider.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          void commitIndex(Math.max(0, currentEffortIdx - 1));
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          void commitIndex(Math.min(count - 1, currentEffortIdx + 1));
        }
      });

      card.append(slider);
    } else {
      const empty = document.createElement('div');
      empty.className = 'effort-slider-empty';
      empty.textContent = '当前模型不支持调节推理深度';
      card.append(empty);
    }

    pop.append(card);
  }

  function renderModelListView() {
    const curModelOpt = getOption('model') || modelOpt;
    const allModels = curModelOpt?.options || [];

    const wrap = document.createElement('div');
    wrap.className = 'model-list-view';

    const header = document.createElement('div');
    header.className = 'model-list-header';
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'model-list-back';
    backBtn.setAttribute('aria-label', '返回推理深度');
    backBtn.append(icon('chevron-left-outline', { size: 12 }));
    backBtn.onclick = () => {
      view = 'effort';
      renderCurrentView({ reposition: true, anim: 'back' });
    };
    const heading = document.createElement('span');
    heading.className = 'model-list-heading';
    heading.textContent = '选择模型';
    header.append(backBtn, heading);
    wrap.append(header);

    let listBox;
    if (allModels.length > 10) {
      const searchRow = document.createElement('div');
      searchRow.className = 'model-search-row';
      searchRow.append(icon('search-outline', { size: 13 }));
      const inp = document.createElement('input');
      inp.type = 'search';
      inp.placeholder = '搜索模型…';
      inp.value = query;
      inp.oninput = () => {
        query = inp.value;
        highlightIdx = 0;
        drawList();
      };
      inp.onkeydown = (e) => {
        const rows = [...listBox.querySelectorAll('.menu-item')];
        if (e.key === 'ArrowDown') { e.preventDefault(); highlightIdx = (highlightIdx + 1) % Math.max(1, rows.length); updateHi(rows); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); highlightIdx = (highlightIdx - 1 + rows.length) % Math.max(1, rows.length); updateHi(rows); }
        else if (e.key === 'Enter' && rows[highlightIdx]) { e.preventDefault(); rows[highlightIdx].click(); }
      };
      searchRow.append(inp);
      wrap.append(searchRow);
      setTimeout(() => inp.focus(), 20);
    }

    listBox = document.createElement('div');
    listBox.className = 'model-list-scroll';
    listBox.addEventListener('scroll', () => hideModelInfoTooltip());
    wrap.append(listBox);

    function updateHi(rows) {
      rows.forEach((r, idx) => r.setAttribute('aria-pressed', String(idx === highlightIdx)));
      rows[highlightIdx]?.scrollIntoView({ block: 'nearest' });
    }

    function drawList() {
      hideModelInfoTooltip();
      listBox.replaceChildren();
      const q = query.trim().toLowerCase();
      const filtered = allModels.filter(m => {
        if (!q) return true;
        const guide = getModelGuide(m);
        return m.name.toLowerCase().includes(q)
          || m.value.toLowerCase().includes(q)
          || (guide?.tag || '').toLowerCase().includes(q)
          || (guide?.badge || '').toLowerCase().includes(q);
      });
      if (!filtered.length) {
        listBox.replaceChildren(domEl('div', 'popup-empty', '没有匹配的模型'));
        return;
      }
      const grouped = new Map();
      for (const m of filtered) {
        const g = modelGroupName(m);
        if (!grouped.has(g)) grouped.set(g, []);
        grouped.get(g).push(m);
      }
      for (const [group, items] of grouped.entries()) {
        const hdr = document.createElement('div');
        hdr.className = 'menu-group-header';
        hdr.textContent = group;
        listBox.append(hdr);
        for (const item of items) {
          const guide = getModelGuide(item);
          const row = document.createElement('div');
          row.className = 'menu-item model-menu-item';
          row.setAttribute('role', 'button');
          row.tabIndex = 0;
          row.setAttribute('aria-pressed', String(item.value === curModelOpt.currentValue));

          const main = document.createElement('span');
          main.className = 'model-item-main';
          const nameEl = document.createElement('span');
          nameEl.className = 'model-item-name';
          nameEl.textContent = item.name;
          main.append(nameEl);
          row.append(main);

          if (guide) {
            const helpBtn = document.createElement('span');
            helpBtn.className = 'model-info-trigger';
            helpBtn.setAttribute('role', 'button');
            helpBtn.tabIndex = 0;
            helpBtn.setAttribute('aria-label', '查看 ' + item.name + ' 详细信息');
            helpBtn.append(icon('question-outline', { size: 13 }));
            attachModelInfoHover(helpBtn, guide, pop, { clickToggle: true });
            row.append(helpBtn);
          }

          const chk = document.createElement('span');
          chk.className = 'model-item-check-slot';
          if (item.value === curModelOpt.currentValue) {
            chk.append(icon('check-outline', { size: 13 }));
          }
          row.append(chk);

          row.onclick = () => {
            closePopovers();
            void changeOption('model', item.value);
          };
          row.onkeydown = (e) => {
            if (e.target !== row) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              row.click();
            }
          };
          listBox.append(row);
        }
      }
    }
    drawList();
    pop.append(wrap);
  }

  renderCurrentView({ reposition: false });
  openPopover(pop, anchor, { align: 'right', prefer: 'up' });
};

async function changeOption(id, value) {
  if (configuring || loadingChatOptions || running || !chat) return;
  configuring = true;
  status('正在切换模型配置…');
  updateControls();
  try {
    options = (await (await api(chatPath('options'), { id, value })).json()).options;
    displayModel();
    status('');
  } catch (err) {
    showToast(err.message, 'error');
    status('');
  } finally {
    configuring = false;
    updateControls();
  }
}

function mergeChatData(target, incoming) {
  if (!target || !incoming) return target;
  const hadLoadedMessages = Boolean(target.messagesLoaded && Array.isArray(target.messages));
  const prevMessages = target.messages;
  const prevStart = Number(target.messagesStart) || 0;
  const prevOutline = target.turnOutline;
  const prevUpdatedAt = target.updatedAt;
  const prevMsgCount = Array.isArray(prevMessages) ? prevMessages.length : (target.messageCount || 0);
  const incomingHasMessages = incoming.messagesLoaded !== false && Array.isArray(incoming.messages);
  Object.assign(target, incoming);
  if (!('unackedChildEvents' in incoming) || !(Number(incoming.unackedChildEvents) > 0)) {
    delete target.unackedChildEvents;
  }
  if (incomingHasMessages) {
    const startOffset = Math.max(0, Number(incoming.messagesStart) || 0);
    const totalCount = Math.max(startOffset + incoming.messages.length, Number(incoming.totalMessages) || 0);
    if (startOffset > 0 && totalCount > incoming.messages.length) {
      const fullArr = new Array(totalCount).fill(null);
      if (hadLoadedMessages && Array.isArray(prevMessages) && prevMessages.length === totalCount) {
        for (let k = 0; k < startOffset; k++) fullArr[k] = prevMessages[k] || null;
      }
      for (let k = 0; k < incoming.messages.length; k++) {
        fullArr[startOffset + k] = incoming.messages[k];
      }
      target.messages = fullArr;
      target.messagesStart = hadLoadedMessages && prevStart < startOffset ? prevStart : startOffset;
      target.messageCount = totalCount;
    } else {
      target.messagesStart = 0;
      target.messageCount = target.messages.length;
    }
    if (!Array.isArray(incoming.turnOutline) && Array.isArray(prevOutline)) {
      target.turnOutline = prevOutline;
    }
    target.messagesLoaded = true;
  } else if (hadLoadedMessages) {
    const isCurrent = chat?.id === target.id;
    const changedRemotely = !isCurrent && (
      (incoming.updatedAt && prevUpdatedAt && incoming.updatedAt !== prevUpdatedAt) ||
      (Number.isFinite(incoming.messageCount) && incoming.messageCount !== prevMsgCount)
    );
    if (changedRemotely) {
      delete target.messages;
      target.messagesStart = 0;
      target.messagesLoaded = false;
    } else {
      target.messages = prevMessages;
      target.messagesStart = prevStart;
      target.turnOutline = prevOutline;
      target.messagesLoaded = true;
    }
  } else {
    target.messagesLoaded = false;
  }
  return target;
}

const snapshotSyncInFlight = new Map();
async function syncChatSnapshot(chatId, { scrollToBottom = false } = {}) {
  if (!chatId) return;
  if (snapshotSyncInFlight.has(chatId)) return snapshotSyncInFlight.get(chatId);
  const p = (async () => {
    try {
      const snap = await (await api('chats/' + chatId + '/snapshot?tail=40', undefined, 'GET', { silentError: true, skipBreadcrumb: true })).json();
      const target = chats.find(c => c.id === chatId);
      if (target && snap?.chat) {
        mergeChatData(target, snap.chat);
        if (chat?.id === chatId) {
          renderSwarmHeaderBtn();
          renderMessages(false, { scrollToBottom });
          updateControls();
        }
      }
    } catch {}
    finally {
      snapshotSyncInFlight.delete(chatId);
    }
  })();
  snapshotSyncInFlight.set(chatId, p);
  return p;
}

function stripOptimisticMessages(targetChat) {
  if (!Array.isArray(targetChat?.messages)) return false;
  let removed = false;
  for (let i = targetChat.messages.length - 1; i >= 0; i--) {
    if (targetChat.messages[i]?._optimistic) {
      targetChat.messages.splice(i, 1);
      removed = true;
    }
  }
  return removed;
}

function applyIncomingMessage(targetChat, msg, expectedCount) {
  if (!targetChat || !Array.isArray(targetChat.messages)) return;
  stripOptimisticMessages(targetChat);
  if (msg && typeof msg === 'object') {
    const msgs = targetChat.messages;
    if (msg.role === 'user') {
      let existingIdx = -1;
      for (let i = msgs.length - 1; i >= Math.max(0, msgs.length - 4); i--) {
        const m = msgs[i];
        if (m?.role === 'user' && m.time === msg.time && m.text === msg.text) {
          existingIdx = i;
          break;
        }
      }
      if (existingIdx >= 0) msgs[existingIdx] = msg;
      else msgs.push(msg);
    } else {
      const last = msgs.at(-1);
      const sameLiveAssistant = msg.role === 'assistant' && last?.role === 'assistant' && (
        !last.meta?.endedAt || (last.time && msg.time && last.time === msg.time)
      );
      if (sameLiveAssistant) msgs[msgs.length - 1] = msg;
      else msgs.push(msg);
    }
  }
  targetChat.messageCount = targetChat.messages.length;
  const assistantAlreadyStreaming = msg?.role === 'user' && targetChat.messages.at(-1)?.role === 'assistant';
  if (Number.isFinite(expectedCount) && targetChat.messages.length !== expectedCount &&
      !(assistantAlreadyStreaming && targetChat.messages.length === expectedCount + 1)) {
    void syncChatSnapshot(targetChat.id);
  }
}

function buildOptimisticAttachmentsMeta(items) {
  return (items || []).map(f => {
    const isImg = Boolean(f.previewUrl) || (['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.mime) && Boolean(f.data));
    const entry = { name: f.name || '附件', mime: f.mime || 'application/octet-stream', kind: isImg ? 'image' : 'file' };
    if (isImg) entry.dataUrl = f.previewUrl || `data:${f.mime};base64,${f.data}`;
    return entry;
  });
}

let streamRenderRaf = 0;
function scheduleStreamRender() {
  if (streamRenderRaf) return;
  streamRenderRaf = requestAnimationFrame(() => {
    streamRenderRaf = 0;
    if (chat && Array.isArray(chat.messages)) {
      renderMessages(false);
    }
  });
}
function flushStreamRenderCancel() {
  if (streamRenderRaf) {
    cancelAnimationFrame(streamRenderRaf);
    streamRenderRaf = 0;
  }
}
// --- Opening, Creating & Following Chats ---
let activeOpenChatAbort = null;

async function openChatItem(item) {
  const sequence = ++chatOpenSequence;
  if (activeOpenChatAbort) {
    try { activeOpenChatAbort.abort(); } catch {}
  }
  const openCtrl = new AbortController();
  activeOpenChatAbort = openCtrl;
  const wasInHub = Boolean(activeProjectHubPath);
  let badgeChanged = false;
  if (chat) {
    const prevChat = chat;
    const prevId = prevChat.id;
    if (!wasInHub) {
      const prevVal = $('#input').value;
      if (draftTextByChat.get(prevId) !== prevVal) {
        draftTextByChat.set(prevId, prevVal);
        draftDirtyText.add(prevId);
        syncChatDraftFlag(prevId);
      }
    }
    if (prevId !== item.id) {
      if (isBlankDiscardableNewChat(prevChat)) {
        discardEmptyChat(prevChat);
      } else {
        delete prevChat._unlistedNew;
        flushDraftText(prevId);
      }
      if (completedChats.delete(prevId)) badgeChanged = true;
      if (failedChats.delete(prevId)) badgeChanged = true;
    } else {
      flushDraftText(prevId);
    }
  }
  activeProjectHubPath = null;
  activeProjectHubData = null;
  const wasUnreadCompleted = completedChats.delete(item.id);
  if (wasUnreadCompleted) badgeChanged = true;
  if (badgeChanged) notifyHostStatus();
  chat = item;
  editingMessageKey = null;
  hideTurnPreviewCard();
  activeTurnMsgIdx = -1;
  clearQueueEditState();
  queueBusyId = null;
  running = jobs.has(item.id) || Boolean(item.working);
  const openScrollOpts = (wasUnreadCompleted && !running)
    ? { scrollToLatestReply: true }
    : { scrollToBottom: true };
  refs.switchChat();
  renderActiveToolsBar();
  composerUserExplicitZero = false;
  setComposerText(draftTextByChat.get(item.id) || '', { focus: false, scroll: true });
  voice.onViewChanged?.();
  options = [];
  loadingChatOptions = true;
  renderSidebar();
  rightbar.setChat(item);
  renderSwarmHeaderBtn();
  const hasLocalMessages = Boolean(item.messagesLoaded && Array.isArray(item.messages));
  const needsMessages = !hasLocalMessages || running || Boolean(item.working);
  if (!hasLocalMessages) {
    $('#messages').replaceChildren();
    status('正在加载会话记录…');
  } else {
    renderMessages(true, openScrollOpts);
    status('');
  }
  displayModel();
  updateControls();

  try {
    // 1. View Channel First: uncontested tail-window snapshot so UI paints immediately
    if (needsMessages) {
      const snap = await (await api('chats/' + item.id + '/snapshot?tail=40', undefined, 'GET', { signal: openCtrl.signal })).json();
      if (sequence !== chatOpenSequence || openCtrl.signal.aborted) return;
      if (snap?.chat) mergeChatData(item, snap.chat);
      running = jobs.has(item.id) || Boolean(snap?.working);
      renderMessages(true, (wasUnreadCompleted && !running) ? { scrollToLatestReply: true } : { scrollToBottom: true });
      renderSwarmHeaderBtn();
      status('');
    }

    // Yield one frame so browser paints the conversation before waking background executor / draft
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (sequence !== chatOpenSequence || openCtrl.signal.aborted) return;

    if (!draftHydrated.has(item.id)) {
      void hydrateDraft(item.id);
    }

    // 2. Executor Channel Second: wake/load ACP session options silently in background
    const state = await (await api(chatPath('options'), undefined, 'GET', { signal: openCtrl.signal, silentError: true })).json();
    if (sequence !== chatOpenSequence || openCtrl.signal.aborted) return;
    options = state.options || [];
    displayModel();
    running = jobs.has(item.id) || Boolean(state.working);
    item.waitingApproval = Boolean(state.approval);
    item.waitingQuestion = Boolean(state.question);
    if (running || state.approval || state.question) {
      const job = jobs.get(item.id) || {};
      if (state.approval) job.approval = state.approval;
      else delete job.approval;
      if (state.question) job.question = state.question;
      else delete job.question;
      jobs.set(item.id, job);
      if (state.approval || state.question) running = true;
      if (state.question) renderMessages(false);
    }
    status(
      running
        ? (jobs.get(item.id)?.activity || '正在回复…')
        : (item.interrupted || item.resumable)
          ? '上次任务已中断，点击右上角「重连 CLI」即可重建连接并自动继续刚才的任务。'
          : (item.lastError || '')
    );
  } catch (err) {
    if (err?.name === 'AbortError' || openCtrl.signal.aborted || sequence !== chatOpenSequence) return;
    item.lastError = err.message;
    failedChats.add(item.id);
    completedChats.delete(item.id);
    status(err.message, true);
    if (!isGeminiDirectOn(item)) $('#model-name').textContent = '连接失败';
    notifyHostStatus();
  } finally {
    if (sequence === chatOpenSequence) {
      const tl = $('#timeline');
      const keepBottom = (chat?.messages?.length || 0) > 0 && (tl.scrollHeight - tl.scrollTop - tl.clientHeight < 120);
      loadingChatOptions = false;
      displayModel();
      updateControls();
      if (keepBottom) scrollTimelineToBottom();
      renderSidebar();
      if (window.innerWidth >= 760 && !editingQueueId) focusComposerAtEnd({ scroll: true });
    }
  }
}

async function openLinkedChat(id) {
  if (configuring) {
    showToast('会话正在加载，请稍后重试');
    return;
  }
  try {
    const { chat: fresh } = await (await api('chats/' + id + '/snapshot')).json();
    let item = chats.find(c => c.id === id);
    if (item) mergeChatData(item, fresh);
    else { item = fresh; chats.unshift(item); }
    await openChatItem(item);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function createChat(cwd) {
  if (configuring || creatingChat) return;
  const targetCwd = cwd || activeProjectHubPath || chat?.cwd || localWorkspace;
  if (chat && isBlankDiscardableNewChat(chat) && (!targetCwd || chat.cwd === targetCwd)) {
    activeProjectHubPath = null;
    activeProjectHubData = null;
    if (frame.classList.contains('is-drawer') && !sidebarCollapsed) toggleSidebar(true);
    renderSidebar();
    renderMessages(true);
    updateControls();
    if (window.innerWidth >= 760 && !editingQueueId) focusComposerAtEnd({ scroll: true });
    return;
  }
  creatingChat = true;
  updateControls();
  try {
    const item = await (await api('chats', { cwd: targetCwd, ephemeral: true })).json();
    item.ephemeral = true;
    item._unlistedNew = true;
    draftHydrated.add(item.id);
    draftTextByChat.set(item.id, '');
    if (!chats.some(candidate => candidate.id === item.id)) chats.unshift(item);
    void openChatItem(item);
    void loadWorkspacesList().then(renderSidebar);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    creatingChat = false;
    updateControls();
  }
}

async function loadWorkspacesList() {
  try {
    const data = await (await api('workspaces')).json();
    workspaces = data.workspaces || [];
    localWorkspace = data.localWorkspace || localWorkspace;
  } catch {}
}

// --- Sending, Compacting & Cancelling ---
async function prepareAttachments(owner, items, signal) {
  const attachments = [];
  for (const item of items) {
    signal?.throwIfAborted();
    if (!item.draftId && item.savePromise) {
      await item.savePromise.catch(() => null);
      signal?.throwIfAborted();
    }
    if (item.draftId) {
      attachments.push({ draftAttachmentId: item.draftId });
      continue;
    }
    if (!item.file) {
      attachments.push({ name: item.name, mime: item.mime, data: item.data });
      continue;
    }

    if (!item.uploadId) {
      if (chat?.id === owner.id) status('正在保存附件：' + item.name);
      const query = new URLSearchParams({name:item.name, mime:item.mime});
      const uploadPath = '/api/chats/' + owner.id + '/upload?' + query;
      const response = await fetch(uploadPath, {
        method: 'POST',
        headers: {'x-workbench-key':key, 'Content-Type':'application/octet-stream'},
        body: item.file,
        signal
      });
      errorCenter?.recordBreadcrumb('api', `POST /api/chats/${owner.id}/upload`, { status: response.status });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        const apiErr = new WorkbenchApiError(errData.error || `附件上传失败（HTTP ${response.status}）。`, {
          code: errData.code,
          httpStatus: errData.httpStatus ?? response.status,
          httpStatusText: errData.httpStatusText,
          incidentId: errData.incidentId,
          requestId: errData.requestId || response.headers.get('x-request-id'),
          severity: errData.severity,
          title: errData.title,
          suggestion: errData.suggestion,
          method: 'POST',
          route: uploadPath
        });
        lastHandledErrorToast = { text: apiErr.message, at: Date.now() };
        errorCenter?.handleError(apiErr);
        throw apiErr;
      }
      item.uploadId = (await response.json()).uploadId;
    }
    attachments.push({uploadId:item.uploadId});
  }
  return attachments;
}

async function sendDirectText(text, summary = false, mode = 'normal', targetOwner = null) {
  const owner = targetOwner || chat;
  if (!owner) return;
  const isOwnerActive = chat?.id === owner.id && !activeProjectHubPath;
  const directOn = isGeminiDirectOn(owner);
  if (isOwnerActive && (configuring || (!directOn && (loadingChatOptions || !options.length)))) return;
  const ownerRunning = isOwnerActive ? running : (jobs.has(owner.id) || Boolean(owner.working));
  const effectiveMode = ownerRunning ? (mode === 'steer' ? 'steer' : 'queue') : 'normal';
  if (ownerRunning && effectiveMode === 'normal') return;

  const items = summary ? [] : [...refs.pendingFor(owner.id)];
  const activeToolsPayload = summary ? { mcps: [], skills: [] } : serializeActiveTools(owner.id);
  const optToolsMeta = summary ? [] : buildOptimisticToolsMeta(owner.id);
  const hasActiveTools = activeToolsPayload.mcps.length > 0 || activeToolsPayload.skills.length > 0;
  const hasUploadFiles = items.some(item => item.file && !item.draftId);
  const wasEphemeral = Boolean(owner.ephemeral);

  if (effectiveMode !== 'normal') {
    delete owner._unlistedNew;
    delete owner.ephemeral;
    cancelPendingDraftSave(owner.id);
    const setSubmitting = isOwnerActive;
    if (setSubmitting) submitting = true;
    const ctrl = hasUploadFiles ? new AbortController() : null;
    if (ctrl && isOwnerActive) midTurnUploadController = ctrl;
    let optimisticSteerMsg = null;
    if (effectiveMode === 'steer' && !summary) {
      if (!Array.isArray(owner.messages)) owner.messages = [];
      const optAtts = buildOptimisticAttachmentsMeta(items);
      optimisticSteerMsg = {
        role: 'user',
        text,
        time: Date.now(),
        steered: true,
        ...(optAtts.length ? { attachmentsMeta: optAtts } : {}),
        ...(optToolsMeta.length ? { toolsMeta: optToolsMeta } : {}),
        _optimistic: true
      };
      if (owner.messagesLoaded || (owner.messageCount || 0) === 0) {
        owner.messages.push(optimisticSteerMsg);
        owner.messagesLoaded = true;
        owner.messageCount = owner.messages.length;
      }
      if (chat?.id === owner.id) renderMessages(false, { scrollToBottom: true });
    }
    updateControls();
    try {
      const attachments = items.length ? await prepareAttachments(owner, items, ctrl?.signal) : [];
      if (midTurnUploadController === ctrl) midTurnUploadController = null;
      updateControls();
      const resp = await api('chats/' + owner.id + '/send', {
        text,
        attachments,
        ...(hasActiveTools ? { tools: activeToolsPayload } : {}),
        mode: effectiveMode,
        background: true
      });
      const payload = await resp.json();
      if (hasActiveTools) {
        recordRecentTools(optToolsMeta);
        clearActiveToolsForChat(owner.id);
      }
      clearLocalDraft(owner.id);
      if (chat?.id === owner.id) {
        $('#input').value = '';
        autoResizeInput();
      }
      if (payload.queued) {
        if (Array.isArray(payload.queue)) owner.queue = payload.queue;
        showToast(chat?.id === owner.id ? '已加入发送队列' : `已加入「${owner.title || '原对话'}」发送队列`);
      } else if (payload.steered) {
        if (payload.userMessage) {
          applyIncomingMessage(owner, payload.userMessage, payload.messageCount);
          if (chat?.id === owner.id) renderMessages(false, { scrollToBottom: true });
        }
        showToast(chat?.id === owner.id ? '已插话发送给当前轮次' : `已发送至「${owner.title || '原对话'}」`);
      }
    } catch (err) {
      if (midTurnUploadController === ctrl) midTurnUploadController = null;
      if (optimisticSteerMsg && Array.isArray(owner.messages)) {
        const idx = owner.messages.indexOf(optimisticSteerMsg);
        if (idx >= 0) {
          owner.messages.splice(idx, 1);
          owner.messageCount = owner.messages.length;
          if (chat?.id === owner.id) renderMessages(true);
        }
      }
      if (err.name === 'AbortError') showToast('已停止上传，附件可重新发送。');
      else showToast(err.message, 'error');
    } finally {
      if (midTurnUploadController === ctrl) midTurnUploadController = null;
      if (setSubmitting) submitting = false;
      updateControls();
    }
    return;
  }

  const setSubmitting = isOwnerActive;
  if (setSubmitting) submitting = true;
  if (chat?.id === owner.id) running = true;
  owner.working = true;
  delete owner.lastError;
  owner.interrupted = false;
  completedChats.delete(owner.id);
  failedChats.delete(owner.id);
  const job = hasUploadFiles ? { uploadController: new AbortController() } : {};
  jobs.set(owner.id, job);

  let optimisticMsg = null;
  const prevInputVal = chat?.id === owner.id ? $('#input').value : (draftTextByChat.get(owner.id) || text);
  const prevUpdatedAt = owner.updatedAt;
  if (!summary) {
    delete owner._unlistedNew;
    delete owner.ephemeral;
    cancelPendingDraftSave(owner.id);
    draftTextByChat.set(owner.id, '');
    syncChatDraftFlag(owner.id);
    if (!Array.isArray(owner.messages)) owner.messages = [];
    const optAtts = buildOptimisticAttachmentsMeta(items);
    optimisticMsg = {
      role: 'user',
      text,
      time: Date.now(),
      ...(optAtts.length ? { attachmentsMeta: optAtts } : {}),
      ...(optToolsMeta.length ? { toolsMeta: optToolsMeta } : {}),
      _optimistic: true
    };
    if (owner.messagesLoaded || (owner.messageCount || 0) === 0) {
      owner.messages.push(optimisticMsg);
      owner.messagesLoaded = true;
      owner.messageCount = owner.messages.length;
    }
    owner.updatedAt = optimisticMsg.time;
    if (chat?.id === owner.id) {
      $('#input').value = '';
      autoResizeInput();
      renderMessages(false, { scrollToBottom: true });
    }
  }

  updateControls();
  renderSidebar();
  notifyHostStatus();
  if (chat?.id === owner.id) status(directOn ? '正在通过 Gemini 桌面端生成（0 Antigravity 消耗）…' : '正在等待 Antigravity 响应…');

  try {
    const attachments = items.length
      ? await prepareAttachments(owner, items, job.uploadController?.signal)
      : [];
    delete job.uploadController;
    if (chat?.id === owner.id) status(directOn ? '正在通过 Gemini 桌面端生成（0 Antigravity 消耗）…' : '正在等待 Antigravity 响应…');
    updateControls();
    const resp = await api('chats/' + owner.id + '/send', {
      text,
      attachments,
      ...(hasActiveTools ? { tools: activeToolsPayload } : {}),
      summary,
      background: true
    });
    const sendPayload = await resp.json();
    if (sendPayload.title) owner.title = sendPayload.title;
    if (sendPayload.userMessage) {
      applyIncomingMessage(owner, sendPayload.userMessage, sendPayload.messageCount);
    } else if (optimisticMsg) {
      delete optimisticMsg._optimistic;
    }
    if (!summary) {
      if (hasActiveTools) {
        recordRecentTools(optToolsMeta);
        clearActiveToolsForChat(owner.id);
      }
      clearLocalDraft(owner.id);
      if (chat?.id === owner.id) {
        $('#input').value = '';
        autoResizeInput();
      }
    }
    if (setSubmitting) submitting = false;
    if (chat?.id === owner.id) renderMessages(false, { scrollToBottom: true });
    updateControls();
    renderSidebar();
    scheduleSafetyPoll();
  } catch (err) {
    if (setSubmitting) submitting = false;
    owner.working = false;
    jobs.delete(owner.id);
    if (optimisticMsg && Array.isArray(owner.messages)) {
      const idx = owner.messages.indexOf(optimisticMsg);
      if (idx >= 0) {
        owner.messages.splice(idx, 1);
        owner.messageCount = owner.messages.length;
      }
      owner.updatedAt = prevUpdatedAt;
      if (chat?.id === owner.id && !$('#input').value && prevInputVal) {
        setComposerText(prevInputVal, { focus: document.activeElement === $('#input'), scroll: true });
        recordDraftText(owner.id, prevInputVal);
      } else if (chat?.id !== owner.id && prevInputVal) {
        recordDraftText(owner.id, prevInputVal);
      }
    }
    if (wasEphemeral && !(owner.messages?.length > 0)) {
      owner.ephemeral = true;
    }
    if (err.name !== 'AbortError') {
      owner.lastError = err.message;
      failedChats.add(owner.id);
    }
    if (chat?.id === owner.id) {
      running = false;
      renderMessages(true);
      status(err.name === 'AbortError' ? '已停止上传，附件可重新发送。' : err.message, err.name !== 'AbortError');
    }
    updateControls();
    renderSidebar();
    notifyHostStatus();
  }
}

let waitingVoiceRefine = false;

async function submitCurrent(summary = false, mode) {
  if (!summary && voice.hasPendingRefine?.()) {
    if (waitingVoiceRefine) return;
    waitingVoiceRefine = true;
    try {
      await voice.waitForPendingRefine();
    } finally {
      waitingVoiceRefine = false;
    }
  }
  const text = summary
    ? '请根据当前对话写一份不超过 1200 字的接续摘要，保留目标、已确认决定、重要文件、已验证结果和待办；若涉及视觉/生图/写作风格，务必保留已磨合好的风格基调、参考图路径、配色与约束参数，确保新对话无缝延续同一风格。说明不确定项，不要调用工具。'
    : ($('#input').value.trim() || (refs.pending().length ? '请查看附件。' : ''));
  if (!text) return;
  if (activeProjectHubPath && !summary) {
    const hubPath = activeProjectHubPath;
    const prevOwnerId = chat?.id || '';
    const carriedFiles = refs.pending().map(x => x?.file).filter(Boolean);
    try {
      const created = await (await api('chats', { cwd: hubPath })).json();
      draftHydrated.add(created.id);
      draftTextByChat.set(created.id, '');
      if (!chats.some(c => c.id === created.id)) chats.unshift(created);
      await openChatItem(created);
      if (carriedFiles.length) {
        if (prevOwnerId && prevOwnerId !== created.id) {
          refs.reset(prevOwnerId);
          api(`chats/${prevOwnerId}/draft`, undefined, 'DELETE', { silentError: true, skipBreadcrumb: true }).catch(() => {});
        }
        await refs.attach(carriedFiles);
      }
      setComposerText(text, { focus: false, scroll: true });
    } catch (err) {
      showToast(err.message, 'error');
      return;
    }
  }
  const chosenMode = mode || (running ? prefs.busyEnter : 'normal');
  await sendDirectText(text, summary, chosenMode);
}

$('#compose').onsubmit = (e) => {
  e.preventDefault();
  void submitCurrent(false);
};

async function cancelRunningTurn() {
  if (!running || !chat) return;
  status('正在停止…');
  try { await api(chatPath('cancel'), {}); }
  catch (err) { showToast(err.message, 'error'); }
}

$('#stop-action').onclick = () => void cancelRunningTurn();

$('#primary-action').onclick = async () => {
  const upload = midTurnUploadController || jobs.get(chat?.id)?.uploadController;
  if (upload) {
    upload.abort();
    return;
  }
  const hasTextOrAtt = Boolean($('#input').value.trim() || refs.pending().length);
  if (running && !submitting && !hasTextOrAtt && chat) {
    await cancelRunningTurn();
    return;
  }
  void submitCurrent(false, running ? prefs.busyEnter : 'normal');
};

$('#summarize').onclick = () => void submitCurrent(true);
if ($('#dismiss-memory')) {
  $('#dismiss-memory').onclick = () => {
    if (chat?.id) dismissedMemoryChats.add(chat.id);
    updateControls();
  };
}

const composerTa = $('#input');
const composeCardEl = $('#compose');

composeCardEl?.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (e.target === composeCardEl || e.target?.classList?.contains('composer-editor-wrap')) {
    e.preventDefault();
    focusComposerAtEnd({ scroll: true });
  }
});

composerTa.addEventListener('pointerdown', () => {
  composerPointerDownAt = Date.now();
  const justResumed = windowWasBlurred || (composerPointerDownAt - lastWindowResumeAt) < 350;
  composerWasFocusedBeforePointer = !justResumed && (document.activeElement === composerTa);
  if (!composerWasFocusedBeforePointer) {
    composerUserExplicitZero = false;
  }
});

composerTa.addEventListener('focus', () => {
  composerLastActiveInWindow = true;
  const fromPointer = (Date.now() - composerPointerDownAt) < 250;
  if (!fromPointer) {
    if (composerTa.value.length > 0 && composerTa.selectionStart === 0 && composerTa.selectionEnd === 0 && !composerUserExplicitZero) {
      moveComposerCaretToEnd(composerTa, { scroll: true });
    }
    requestAnimationFrame(() => {
      if (document.activeElement === composerTa && composerTa.value.length > 0 &&
          composerTa.selectionStart === 0 && composerTa.selectionEnd === 0 && !composerUserExplicitZero) {
        moveComposerCaretToEnd(composerTa, { scroll: true });
      }
    });
    return;
  }
  requestAnimationFrame(() => {
    if (document.activeElement !== composerTa || !composerTa.value.length) return;
    if (composerTa.selectionStart === 0 && composerTa.selectionEnd === 0) {
      if (composerWasFocusedBeforePointer) {
        composerUserExplicitZero = true;
      } else if (!composerUserExplicitZero) {
        moveComposerCaretToEnd(composerTa, { scroll: true });
      }
    } else {
      composerUserExplicitZero = false;
    }
  });
});

composerTa.addEventListener('mouseup', () => {
  if (document.activeElement !== composerTa) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== composerTa || !composerTa.value.length) return;
    if (composerTa.selectionStart === 0 && composerTa.selectionEnd === 0) {
      if (composerWasFocusedBeforePointer) {
        composerUserExplicitZero = true;
      } else if (!composerUserExplicitZero) {
        moveComposerCaretToEnd(composerTa, { scroll: true });
      }
    } else {
      composerUserExplicitZero = false;
    }
  });
});

composerTa.addEventListener('keyup', (e) => {
  if (document.activeElement !== composerTa) return;
  if (composerTa.value.length > 0 && composerTa.selectionStart === 0 && composerTa.selectionEnd === 0) {
    if (['ArrowLeft', 'ArrowUp', 'Home', 'Backspace', 'Delete'].includes(e.key) || e.metaKey || e.ctrlKey) {
      composerUserExplicitZero = true;
    }
  } else {
    composerUserExplicitZero = false;
  }
});

composerTa.addEventListener('blur', (e) => {
  const movedInsidePage = Boolean(e.relatedTarget && e.relatedTarget !== window);
  if (movedInsidePage) {
    composerLastActiveInWindow = false;
  } else if (typeof document.hasFocus === 'function' && document.hasFocus()) {
    // Clicked a non-focusable area inside the same window; defer check so document.activeElement settles
    queueMicrotask(() => {
      if (typeof document.hasFocus === 'function' && document.hasFocus() && document.activeElement !== composerTa) {
        composerLastActiveInWindow = false;
      }
    });
  }
  composerUserExplicitZero = false;
});

document.addEventListener('focusin', (e) => {
  if (e.target && e.target !== composerTa && (!windowWasBlurred && (typeof document.hasFocus !== 'function' || document.hasFocus()))) {
    composerLastActiveInWindow = false;
  }
});

composerTa.addEventListener('input', () => {
  if (composerTa.selectionStart > 0 || composerTa.value.length === 0) {
    composerUserExplicitZero = false;
  }
  autoResizeInput();
  if (chat) recordDraftText(chat.id, composerTa.value);
  updateControls();
});

$('#input').addEventListener('keydown', (e) => {
  if (e.isComposing || e.defaultPrevented) return;
  if (e.key === 'Enter') {
    if (running) {
      if (e.shiftKey) return;
      e.preventDefault();
      if ($('#primary-action').disabled) return;
      const busyMode = (e.metaKey || e.ctrlKey)
        ? (prefs.busyEnter === 'queue' ? 'steer' : 'queue')
        : prefs.busyEnter;
      void submitCurrent(false, busyMode);
      return;
    }
    const needMod = prefs.enterBehavior === 'cmd-enter';
    if (needMod ? (e.metaKey || e.ctrlKey) : !e.shiftKey) {
      e.preventDefault();
      if (!$('#primary-action').disabled) void submitCurrent(false, 'normal');
    }
  }
});

// --- Real-time SSE + Safety Poll ---
let sseSource = null;
let sseErrorStreak = 0;
function connectSSE() {
  if (sseSource) sseSource.close();
  sseSource = new EventSource('/api/events?key=' + encodeURIComponent(key));
  sseSource.addEventListener('ready', () => {
    sseErrorStreak = 0;
    errorCenter?.recordBreadcrumb('sse', 'SSE connected');
  });
  sseSource.onmessage = (ev) => {
    sseErrorStreak = 0;
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleServerEvent(msg);
  };
  sseSource.onerror = () => {
    sseErrorStreak++;
    errorCenter?.recordBreadcrumb('sse', `SSE connection error (#${sseErrorStreak})`, { status: 0 });
    if (sseErrorStreak === 3 && window.parent !== window) {
      window.parent.postMessage({ type: 'workbench-reconnect' }, '*');
    } else if (sseErrorStreak === 3) {
      errorCenter?.handleError(new Error('与本地 Antigravity 服务的实时事件流连续断开，正在尝试自动重连。'), {
        severity: 'error',
        layer: 'network',
        code: 'AG_SSE_DISCONNECTED',
        httpStatus: 0,
        title: '实时事件流连接中断 (SSE)',
        modal: true,
        reportToServer: false
      });
    }
    if (sseSource?.readyState === EventSource.CLOSED) {
      setTimeout(connectSSE, 3000);
    }
  };
}

function handleServerEvent(ev) {
  if (!ev || !ev.type) return;

  if (ev.type === 'incident' && ev.incident) {
    errorCenter?.ingestServerIncident(ev.incident, { popup: true });
    return;
  }

  if (ev.type === 'acp_exit') {
    if (ev.incident) errorCenter?.ingestServerIncident(ev.incident, { popup: true });
    return;
  }

  if (ev.type === 'parking_recycle_done') {
    rightbar.notifyParkingChatDone(ev.chatId, !ev.ok);
    rightbar.refreshParking();
    showToast(
      ev.ok ? `已完成「${ev.title || '归档对话'}」后台回收并入库` : `后台回收失败：${ev.error || '请稍后重试'}`,
      ev.ok ? 'success' : 'error'
    );
    return;
  }

  if (ev.type === 'chats_changed' || ev.type === 'workspaces_changed') {
    void refreshChatsList();
    if (activeProjectHubPath) void openProjectHub(activeProjectHubPath, { silent: true });
    return;
  }

  if (ev.type === 'speech_status') {
    voice.handleServerStatus(ev.status);
    return;
  }

  if (ev.type === 'titles_status' && ev.status) {
    titlesStatus = ev.status;
    if ($('#settings-dialog')?.open && activeSettingsTab === 'general' && typeof titlesStatusHook === 'function') {
      titlesStatusHook(ev.status);
    }
    return;
  }

  if (ev.type === 'quota_update' && ev.quota) {
    accountQuota = ev.quota;
    renderQuotaDisplays();
    return;
  }

  if (ev.type === 'gemini_bridge_update' && ev.state) {
    geminiBridgeState = ev.state;
    updateControls();
    displayModel();
    renderQuotaDisplays();
    return;
  }

  const targetChat = chats.find(c => c.id === ev.chatId);

  if (ev.type === 'commands_update' && ev.chatId) {
    refs.invalidateCommands(ev.chatId);
    return;
  }

  if (ev.type === 'options_update' && ev.chatId === chat?.id) {
    options = ev.options || options;
    displayModel();
    updateControls();
    return;
  }

  if (ev.type === 'usage_update' && targetChat) {
    targetChat.usage = ev.usage;
    if (chat?.id === targetChat.id) renderContextMeter();
    return;
  }

  if (ev.type === 'plan_update' && targetChat) {
    targetChat.plan = ev.plan || [];
    if (chat?.id === targetChat.id) renderTodoDock();
    return;
  }

  if (ev.type === 'queue_updated' && targetChat) {
    targetChat.queue = ev.queue || [];
    if (chat?.id === targetChat.id) renderQueueDock();
    return;
  }

  if (ev.type === 'swarm_update' && targetChat) {
    targetChat.swarm = ev.summary || null;
    if (chat?.id === targetChat.id) {
      renderSwarmHeaderBtn();
      rightbar.notifySwarmUpdate(targetChat.swarm);
    }
    renderSidebar();
    return;
  }

  if (ev.type === 'turn_started' && targetChat) {
    completedChats.delete(targetChat.id);
    failedChats.delete(targetChat.id);
    mergeChatData(targetChat, ev.chat);
    const incomingFull = ev.chat?.messagesLoaded !== false && Array.isArray(ev.chat?.messages);
    if (!incomingFull && Array.isArray(targetChat.messages)) {
      if (ev.syncSnapshot) {
        void syncChatSnapshot(targetChat.id, { scrollToBottom: true });
      } else {
        const incMsg = ev.userMessage || ev.lastMessage || null;
        if (incMsg) applyIncomingMessage(targetChat, incMsg, ev.messageCount);
      }
    }
    if (!jobs.has(targetChat.id)) jobs.set(targetChat.id, {});
    if (chat?.id === targetChat.id) {
      running = true;
      if (ev.steered) status('已收到插话指令，正在调整思考…');
      else if (ev.resumed) status('已重连 CLI，正在继续刚才中断的任务…');
      else if (ev.backgroundWakeup) status('蜂群主控已被后台唤醒，正在协调进展…');
      renderSwarmHeaderBtn();
      rightbar.notifySwarmUpdate(targetChat.swarm);
      renderMessages(false, { scrollToBottom: true });
      updateControls();
    }
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'turn_update' && targetChat) {
    const job = jobs.get(targetChat.id) || {};
    if (ev.activity) job.activity = ev.activity;
    jobs.set(targetChat.id, job);

    if (Array.isArray(targetChat.messages)) {
      let last = targetChat.messages.at(-1);
      if (!last || last.role !== 'assistant' || Boolean(last.meta?.endedAt)) {
        last = { role: 'assistant', text: '', blocks: [], time: Date.now() };
        targetChat.messages.push(last);
      }
      if (!Array.isArray(last.blocks)) last.blocks = [];

      if (ev.mode === 'text_delta') {
        const delta = String(ev.delta || '');
        last.text = (last.text || '') + delta;
        const tail = last.blocks.at(-1);
        if (tail?.type === 'text') {
          tail.text = (tail.text || '') + delta;
          tail._rev = (Number(tail._rev) || 0) + 1;
        } else {
          last.blocks.push({ type: 'text', text: delta, _rev: 1 });
        }
      } else if (ev.mode === 'thinking_delta') {
        const delta = String(ev.delta || '');
        const tail = last.blocks.at(-1);
        if (tail?.type === 'thinking') {
          tail.text = (tail.text || '') + delta;
          tail._rev = (Number(tail._rev) || 0) + 1;
        } else {
          last.blocks.push({ type: 'thinking', text: delta, startedAt: Date.now(), _rev: 1 });
        }
      } else if (ev.mode === 'block_set' && ev.block) {
        const idx = Number.isInteger(ev.blockIndex) && ev.blockIndex >= 0 ? ev.blockIndex : last.blocks.length;
        if (idx > last.blocks.length) {
          // Client joined mid-stream and missed earlier blocks; pull tail snapshot once
          void syncChatSnapshot(targetChat.id);
        } else if (idx === last.blocks.length) {
          last.blocks.push(ev.block);
        } else {
          last.blocks[idx] = ev.block;
        }
        if (ev.block.type === 'text' && typeof ev.block.text === 'string') {
          last.text = last.blocks.filter(b => b?.type === 'text').map(b => b.text || '').join('');
        }
      } else {
        // Legacy full-frame fallback
        last.text = ev.text ?? last.text;
        if (Array.isArray(ev.blocks)) last.blocks = ev.blocks;
      }
      targetChat.messageCount = targetChat.messages.length;
    }
    if (Array.isArray(ev.touchedPaths)) targetChat.touchedPaths = ev.touchedPaths;

    if (chat?.id === targetChat.id) {
      if (ev.activity) status(ev.activity);
      if (Array.isArray(targetChat.messages)) scheduleStreamRender();
    }
    return;
  }

  if (ev.type === 'permission' && targetChat) {
    const job = jobs.get(targetChat.id) || {};
    job.approval = ev.approval;
    jobs.set(targetChat.id, job);
    targetChat.waitingApproval = true;
    if (chat?.id === targetChat.id) {
      status('等待确认工具操作…');
      renderApprovalDock();
    }
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'permission_resolved' && targetChat) {
    const job = jobs.get(targetChat.id);
    if (job?.approval?.key === ev.key) delete job.approval;
    targetChat.waitingApproval = Boolean(job?.approval);
    if (chat?.id === targetChat.id) renderApprovalDock();
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'question' && targetChat) {
    const job = jobs.get(targetChat.id) || {};
    job.question = ev.question;
    jobs.set(targetChat.id, job);
    targetChat.waitingQuestion = true;
    if (chat?.id === targetChat.id) {
      status('等待你回答问题…');
      renderMessages(false);
      renderQuestionDock();
    }
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'question_resolved' && targetChat) {
    const job = jobs.get(targetChat.id);
    if (job?.question?.key === ev.key) delete job.question;
    targetChat.waitingQuestion = Boolean(job?.question);
    questionDrafts.delete(ev.key);
    if (chat?.id === targetChat.id) {
      renderQuestionDock();
      status(ev.status === 'cancelled' ? '已取消提问，正在继续…' : '已提交回答，正在继续…');
    }
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'turn_error' && targetChat) {
    targetChat.lastError = ev.error || '运行失败';
    failedChats.add(targetChat.id);
    completedChats.delete(targetChat.id);
    if (chat?.id === targetChat.id) status(targetChat.lastError, true);
    if (ev.incident) {
      errorCenter?.ingestServerIncident(ev.incident, { popup: true });
    } else {
      errorCenter?.handleError(new Error(targetChat.lastError), {
        severity: 'error',
        layer: 'acp',
        code: 'AG_TURN_FAILED',
        context: { chatId: targetChat.id }
      });
    }
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'turn_done' && targetChat) {
    const staleQKey = jobs.get(targetChat.id)?.question?.key;
    if (staleQKey) questionDrafts.delete(staleQKey);
    jobs.delete(targetChat.id);
    mergeChatData(targetChat, ev.chat);
    const incomingFull = ev.chat?.messagesLoaded !== false && Array.isArray(ev.chat?.messages);
    if (!incomingFull && Array.isArray(targetChat.messages)) {
      if (ev.lastMessage) applyIncomingMessage(targetChat, ev.lastMessage, ev.messageCount);
      else if (Number.isFinite(ev.messageCount) && targetChat.messages.length !== ev.messageCount) {
        void syncChatSnapshot(targetChat.id);
      }
    }
    const realDoneErr = targetChat.lastError && targetChat.lastError !== '已停止本轮，消息已保留。' ? targetChat.lastError : '';
    if (realDoneErr) {
      failedChats.add(targetChat.id);
      completedChats.delete(targetChat.id);
    } else if (!(targetChat.queue?.length)) {
      completedChats.add(targetChat.id);
      failedChats.delete(targetChat.id);
    } else {
      completedChats.delete(targetChat.id);
      failedChats.delete(targetChat.id);
    }
    if (chat?.id === targetChat.id) {
      flushStreamRenderCancel();
      running = false;
      submitting = false;
      status(targetChat.lastError || '', Boolean(targetChat.lastError));
      renderSwarmHeaderBtn();
      rightbar.notifySwarmUpdate(targetChat.swarm);
      renderMessages(false);
      updateControls();
      void rightbar.refreshChanges();
      void rightbar.refreshOverview(true);
      if (targetChat.successor) {
        showToast('已将上下文交接至新对话，可以继续聊了');
        void openLinkedChat(targetChat.successor);
      }
    }
    const tidyHandled = rightbar.notifyParkingChatDone(targetChat.id, Boolean(realDoneErr));
    if (tidyHandled) {
      showToast(realDoneErr ? '停车场 AI 整理中断，请查看详情' : '停车场 AI 整理已完成，可查看结果或一键放行', realDoneErr ? 'error' : 'success');
    }
    renderSidebar();
    notifyHostStatus();
    return;
  }

  if (ev.type === 'child_events_changed' && ev.parentChatId) {
    const parent = chats.find(c => c.id === ev.parentChatId);
    if (parent) {
      if (Number(ev.unackedCount) > 0) parent.unackedChildEvents = Number(ev.unackedCount);
      else delete parent.unackedChildEvents;
      renderSidebar();
    }
    return;
  }

  if (ev.type === 'chat_updated' && targetChat) {
    mergeChatData(targetChat, ev.chat);
    renderSidebar();
    if (!activeProjectHubPath && chat?.id === targetChat.id) {
      $('#chat-title').textContent = targetChat.title || '新对话';
      $('#chat-title').title = formatChatTitleTooltip(targetChat, { forHeader: true });
      renderThreadPlanDock();
      displayModel();
      updateControls();
    }
    if (activeProjectHubPath && targetChat.cwd === activeProjectHubPath) {
      void openProjectHub(activeProjectHubPath, { silent: true });
    }
  }
}

function scheduleSafetyPoll() {
  clearTimeout(livePollingTimer);
  if (!jobs.size) return;
  livePollingTimer = setTimeout(async () => {
    for (const cid of [...jobs.keys()]) {
      try {
        const snap = await (await api(`chats/${cid}/snapshot?tail=40`)).json();
        const target = chats.find(c => c.id === cid);
        if (target && snap.chat) {
          mergeChatData(target, snap.chat);
          if (!snap.working) {
            const staleQKey = jobs.get(cid)?.question?.key;
            if (staleQKey) questionDrafts.delete(staleQKey);
            jobs.delete(cid);
            if (target.lastError) {
              failedChats.add(cid);
              completedChats.delete(cid);
            } else if (!(target.queue?.length)) {
              completedChats.add(cid);
              failedChats.delete(cid);
            } else {
              completedChats.delete(cid);
              failedChats.delete(cid);
            }
            if (chat?.id === cid) {
              running = false;
              status(target.lastError || '', Boolean(target.lastError));
              renderMessages(false);
              updateControls();
              void rightbar.refreshChanges();
            }
            renderSidebar();
            notifyHostStatus();
          } else {
            const job = jobs.get(cid) || {};
            const changed = (job.approval?.key !== snap.approval?.key) || (job.question?.key !== snap.question?.key);
            if (snap.approval) job.approval = snap.approval; else delete job.approval;
            if (snap.question) job.question = snap.question; else delete job.question;
            if (snap.activity) job.activity = snap.activity;
            target.waitingApproval = Boolean(snap.approval);
            target.waitingQuestion = Boolean(snap.question);
            jobs.set(cid, job);
            if (chat?.id === cid) {
              if (snap.activity) status(snap.activity);
              renderMessages(false);
              if (changed) updateControls();
            }
            if (changed) {
              renderSidebar();
              notifyHostStatus();
            }
          }
        }
      } catch {}
    }
    if (jobs.size) scheduleSafetyPoll();
  }, 6000);
}

async function refreshChatsList() {
  try {
    const data = await (await api('chats')).json();
    const freshList = data.chats || [];
    workspaces = data.workspaces || workspaces;
    localWorkspace = data.localWorkspace || localWorkspace;
    // Merge preserving current chat reference if open
    const byId = new Map(chats.map(c => [c.id, c]));
    chats = freshList.map(f => {
      const ex = byId.get(f.id);
      if (ex) {
        if (chat?.id === f.id && running) return ex;
        const wasUnlistedNew = Boolean(ex._unlistedNew);
        const localHasDraft = draftDirtyText.has(f.id)
          ? Boolean((draftTextByChat.get(f.id) || '').trim().length > 0 || refs.pendingFor(f.id).length > 0)
          : null;
        mergeChatData(ex, f);
        if (wasUnlistedNew && (Number(f.messageCount) || 0) === 0 && !f.customTitle &&
            !f.pinned && !f.projectPinned && !f.archived && !f.colorTag) {
          ex._unlistedNew = true;
        } else {
          delete ex._unlistedNew;
        }
        if (localHasDraft !== null) {
          ex.hasDraft = localHasDraft;
        } else if (chat?.id === f.id && draftHydrated.has(f.id) && ex.hasDraft &&
            !(draftTextByChat.get(f.id) || '').trim() && !refs.pendingFor(f.id).length) {
          ex.hasDraft = false;
          void api('chats/' + f.id + '/draft', undefined, 'DELETE', { silentError: true, skipBreadcrumb: true }).catch(() => {});
        }
        return ex;
      }
      return f;
    });
    if (chat && !chats.some(c => c.id === chat.id) && !discardingChatIds.has(chat.id) &&
        (chat.ephemeral || chat._unlistedNew || running || isBlankDiscardableNewChat(chat))) {
      chats.unshift(chat);
    }
    const validIds = new Set(chats.map(c => c.id));
    let badgeChanged = false;
    for (const cid of [...completedChats]) {
      const target = chats.find(c => c.id === cid);
      if (!validIds.has(cid) || target?.working || target?.lastError) {
        completedChats.delete(cid);
        badgeChanged = true;
      }
    }
    for (const cid of [...failedChats]) {
      const target = chats.find(c => c.id === cid);
      if (!validIds.has(cid) || target?.working || (!target?.lastError && !target?.interrupted)) {
        failedChats.delete(cid);
        badgeChanged = true;
      }
    }
    renderSidebar();
    if (badgeChanged) notifyHostStatus();
  } catch {}
}

// --- Navigation & Modals ---
async function openCliInTerminal(cwd, { login = false } = {}) {
  try {
    await api('open-cli', { cwd: cwd || chat?.cwd || localWorkspace, login });
    showToast(login ? '已在终端打开登录流程 (agy acp --login)' : '已在终端打开 Antigravity CLI', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

$('#open-cli').onclick = () => void openCliInTerminal();
$('#new-chat').onclick = () => void createChat();
$('#leading-new-chat').onclick = () => void createChat();
$('#chat-title').onclick = () => { if (chat) showRename(chat); };

$('#recover-session').onclick = async () => {
  if (!chat || configuring || loadingChatOptions || running) return;
  const item = chat;
  configuring = true;
  updateControls();
  try {
    const fresh = await (await api(chatPath('reconnect'), { resume: true })).json();
    mergeChatData(item, fresh);
    configuring = false;
    if (fresh.resumed) {
      failedChats.delete(item.id);
      completedChats.delete(item.id);
      if (!jobs.has(item.id)) jobs.set(item.id, { activity: '已重连 CLI，正在继续刚才中断的任务…' });
      running = true;
      renderMessages(false, { scrollToBottom: true });
      updateControls();
      renderSidebar();
      notifyHostStatus();
      status('已重连 CLI，正在继续刚才中断的任务…');
      showToast('已重连 CLI，正在继续刚才中断的任务', 'success');
      void api(chatPath('options'), undefined, 'GET', { silentError: true })
        .then(r => r.json())
        .then((state) => {
          if (chat?.id !== item.id) return;
          if (Array.isArray(state?.options)) {
            options = state.options;
            displayModel();
          }
        })
        .catch(() => {});
    } else {
      await openChatItem(item);
      showToast('已重建 CLI 连接', 'success');
    }
  } catch (err) {
    configuring = false;
    updateControls();
    showToast(err.message, 'error');
  }
};

function showRename(item) {
  renameTarget = item;
  $('#rename-value').value = item.title || '';
  const histEl = $('#rename-history-hint');
  if (histEl) {
    const hist = Array.isArray(item?.titleHistory) ? item.titleHistory.filter(Boolean) : [];
    if (hist.length > 0) {
      histEl.hidden = false;
      histEl.textContent = `历史演进：${[...hist.slice(-3), item.title || '新对话'].join(' → ')}`;
    } else {
      histEl.hidden = true;
      histEl.textContent = '';
    }
  }
  const autoBtn = $('#rename-auto-btn');
  if (autoBtn) {
    autoBtn.textContent = item?.customTitle ? '恢复智能拟题' : '智能重拟中文';
  }
  $('#rename-dialog').showModal();
  $('#rename-value').select();
}
$('#close-rename').onclick = () => $('#rename-dialog').close();
if ($('#rename-auto-btn')) {
  $('#rename-auto-btn').onclick = () => {
    const target = renameTarget;
    $('#rename-dialog').close();
    if (target) void regenerateAutoTitle(target);
  };
}
$('#rename-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!renameTarget) return;
  try {
    const res = await (await api('chats/' + renameTarget.id + '/title', { title: $('#rename-value').value })).json();
    renameTarget.title = res.title;
    delete renameTarget._unlistedNew;
    delete renameTarget.ephemeral;
    if (typeof res.customTitle === 'boolean') renameTarget.customTitle = res.customTitle;
    if (Array.isArray(res.titleHistory)) renameTarget.titleHistory = res.titleHistory;
    renderSidebar();
    showToast('已手动保存标题（后续不再自动覆盖，可随时恢复智能拟题）', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    $('#rename-dialog').close();
  }
};

$('#close-partition').onclick = () => $('#partition-dialog').close();
$('#partition-form').onsubmit = (e) => {
  e.preventDefault();
  const val = $('#partition-name-input').value.trim();
  if (!val) return;
  saveCustomPartition(val, editingPartitionId);
  editingPartitionId = null;
  $('#partition-dialog').close();
};

// Quiet piano-black ambient sheen across the entire sidebar (~5% soft cursor reflection)
(() => {
  const pianoTargets = document.querySelectorAll('.sidebar, .settings-sidebar');
  if (!pianoTargets.length) return;
  pianoTargets.forEach((sidebarEl) => {
    let rafId = 0;
    let lastEvent = null;
    const applySheen = () => {
      rafId = 0;
      if (!lastEvent) return;
      const rect = sidebarEl.getBoundingClientRect();
      sidebarEl.style.setProperty('--piano-rect-top', `${rect.top}px`);
      sidebarEl.style.setProperty('--piano-rect-left', `${rect.left}px`);
      sidebarEl.style.setProperty('--piano-rect-w', `${rect.width}px`);
      sidebarEl.style.setProperty('--piano-rect-h', `${rect.height}px`);
      sidebarEl.style.setProperty('--piano-x', `${lastEvent.clientX - rect.left}px`);
      sidebarEl.style.setProperty('--piano-y', `${lastEvent.clientY - rect.top}px`);
      sidebarEl.classList.add('is-piano-lit');
    };
    sidebarEl.addEventListener('pointermove', (e) => {
      lastEvent = e;
      if (!rafId) rafId = requestAnimationFrame(applySheen);
    }, { passive: true });
    sidebarEl.addEventListener('pointerleave', () => {
      lastEvent = null;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      sidebarEl.classList.remove('is-piano-lit');
    });
  });
})();

$('#cancel-project').onclick = () => $('#project-dialog').close();
$('#project-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const dialog = $('#project-dialog');
  const btn = form.querySelector('[type=submit]');
  const parentPath = projectDialogParentPath;
  const targetPartitionId = projectDialogTargetPartitionId;
  btn.disabled = true;
  try {
    const res = await (await api('projects', {
      name: $('#project-name').value,
      rules: $('#project-rules').value,
      parentPath: parentPath || undefined,
      color: projectDialogSelectedColor,
      createChat: false
    })).json();
    const createdPath = res?.workspace?.path || res?.cwd;
    if (res?.chat && !chats.some(candidate => candidate.id === res.chat.id)) {
      chats.unshift(res.chat);
    }
    form.reset();
    projectDialogParentPath = null;
    projectDialogTargetPartitionId = null;
    if (dialog.open) dialog.close();
    if (parentPath) collapsedWorkspaces.delete(parentPath);
    if (createdPath) collapsedWorkspaces.delete(createdPath);
    if (createdPath && targetPartitionId) {
      assignFolderToPartition(createdPath, targetPartitionId);
    }
    persistLayoutPrefs();
    await loadWorkspacesList();
    renderSidebar();
    if (createdPath) {
      await openProjectHub(createdPath);
    }
    const warn = res?.scaffold?.depthWarning ? `（${res.scaffold.depthWarning}）` : '';
    showToast((parentPath ? '已创建子文件夹' : '已创建项目分区') + warn, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
};

$('#cancel-project-rules').onclick = () => $('#project-rules-dialog').close();

// --- Memory Cards & Incremental Curation Dialog ---
let memoryDialogCwd = null;
let memorySelectedPendingIds = new Set();
let memoryLastPreview = null;

function updateMemoryTargetUi() {
  const isGlobal = $('#memory-card-target')?.value === 'global';
  const wrap = $('#memory-global-confirm-wrap');
  if (wrap) wrap.hidden = !isGlobal;
  if (!isGlobal && $('#memory-global-confirm')) $('#memory-global-confirm').checked = false;
}

function updateMemoryCharCount() {
  const len = Array.from($('#memory-card-body')?.value || '').length;
  const el = $('#memory-body-count');
  if (el) el.textContent = `${len} / 80`;
}

function updateMemoryPendingButtons() {
  const count = memorySelectedPendingIds.size;
  const previewBtn = $('#memory-preview-btn');
  const markBtn = $('#memory-mark-only-btn');
  if (previewBtn) previewBtn.disabled = count < 1 || count > 3;
  if (markBtn) markBtn.disabled = count < 1;
}

function renderMemoryCardRow(card, { isGlobal = false, readonly = false } = {}) {
  const row = domEl('div', 'mem-card-row');
  const main = domEl('div', 'mem-card-main');
  const meta = domEl('div', 'mem-card-meta');
  const [badgeLabel, badgeTone] = isGlobal
    ? (card.kind === 'guardrail' ? ['通用底线', 'warn'] : ['通用习惯', 'info'])
    : (readonly ? ['上级底线', 'neutral'] : (card.kind === 'guardrail' ? ['本项目底线', 'danger'] : ['本项目习惯', 'info']));
  const kindBadge = uiBadge(badgeLabel, badgeTone);
  const scopeDesc = isGlobal ? '跨所有项目生效' : (readonly ? '继承自上级项目' : '仅当前项目生效');
  meta.append(kindBadge, domEl('span', '', scopeDesc));
  main.append(meta, domEl('div', 'mem-card-text', card.body));
  row.append(main);
  if (!readonly) {
    const retireBtn = document.createElement('button');
    retireBtn.type = 'button';
    retireBtn.className = 'mem-act-btn is-danger';
    retireBtn.textContent = '忘掉';
    retireBtn.onclick = async () => {
      if (isGlobal && !confirm(`确认忘掉这条跨项目通用记忆？\n「${card.body}」`)) return;
      try {
        await api('memory/cards', {
          action: 'supersede',
          cwd: isGlobal ? undefined : memoryDialogCwd,
          scope: isGlobal ? 'global' : undefined,
          topic: card.topic,
          humanConfirmed: isGlobal ? true : false
        });
        showToast('已标记忘掉（保留历史记录，随时可找回）', 'success');
        await refreshMemoryDialogData();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    row.append(retireBtn);
  }
  return row;
}

async function refreshMemoryDialogData() {
  if (!memoryDialogCwd) return;
  const cardsList = $('#memory-cards-list');
  const pendingList = $('#memory-pending-list');
  cardsList.replaceChildren(domEl('div', 'mem-empty', '加载中…'));
  pendingList.replaceChildren(domEl('div', 'mem-empty', '加载中…'));
  $('#memory-curate-error').hidden = true;
  $('#memory-diff-box').hidden = true;
  memoryLastPreview = null;
  memorySelectedPendingIds.clear();
  updateMemoryPendingButtons();

  try {
    const [cardsRes, pendingRes] = await Promise.all([
      api('memory/cards?cwd=' + encodeURIComponent(memoryDialogCwd) + '&includeGlobal=1').then(r => r.json()),
      api('memory/pending?cwd=' + encodeURIComponent(memoryDialogCwd) + '&limit=30').then(r => r.json())
    ]);
    $('#memory-cards-scope').textContent = `项目目录：${memoryDialogCwd}`;

    cardsList.replaceChildren();
    const globalCards = Array.isArray(cardsRes.globalCards) ? cardsRes.globalCards : [];
    const projectCards = Array.isArray(cardsRes.projectCards) ? cardsRes.projectCards : [];
    const ancestorGuardrails = (Array.isArray(cardsRes.ancestorGuardrails) ? cardsRes.ancestorGuardrails : [])
      .filter(g => g.scope !== 'global');

    for (const c of globalCards) cardsList.append(renderMemoryCardRow(c, { isGlobal: true }));
    for (const c of ancestorGuardrails) cardsList.append(renderMemoryCardRow(c, { readonly: true }));
    for (const c of projectCards) cardsList.append(renderMemoryCardRow(c, { isGlobal: false }));
    if (!cardsList.childElementCount) {
      cardsList.append(domEl('div', 'mem-empty', '暂无生效卡片。可直接在下方手写，或勾选待整理对话生成 Diff。'));
    }

    pendingList.replaceChildren();
    const pendingChats = Array.isArray(pendingRes.chats) ? pendingRes.chats : [];
    if (!pendingChats.length) {
      pendingList.append(domEl('div', 'mem-empty', '本项目暂无未整理或有新更新的对话。'));
    } else {
      for (const item of pendingChats) {
        const label = domEl('label', 'mem-pending-row');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.onchange = () => {
          if (cb.checked) {
            if (memorySelectedPendingIds.size >= 3) {
              cb.checked = false;
              showToast('单次预览最多选择 3 条对话', 'error');
              return;
            }
            memorySelectedPendingIds.add(item.id);
          } else {
            memorySelectedPendingIds.delete(item.id);
          }
          updateMemoryPendingButtons();
        };
        const title = domEl('span', 'mem-pending-title', item.title || '新对话');
        const meta = domEl('span', 'mem-char-count', `${item.messageCount || 0} 条消息`);
        label.append(cb, title, meta);
        pendingList.append(label);
      }
    }
  } catch (err) {
    cardsList.replaceChildren(domEl('div', 'mem-empty', '加载失败：' + err.message));
    pendingList.replaceChildren();
  }
}

function renderMemoryDiffBox(previewData) {
  const box = $('#memory-diff-box');
  box.replaceChildren();
  const diff = previewData?.diff;
  if (!diff) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.append(domEl(
    'div',
    'mem-diff-group-title',
    `整理提案摘要：新增 ${diff.summary.added} · 替代 ${diff.summary.superseded} · 保留 ${diff.summary.kept} · 建议上提全局 ${diff.summary.suggestedGlobal} · 拦截 ${diff.summary.blocked}`
  ));

  for (const c of diff.added || []) {
    const item = domEl('div', 'mem-diff-item');
    item.append(uiBadge(c.kind === 'guardrail' ? '新增底线' : '新增习惯', 'success'), domEl('span', 'mem-card-text', c.body));
    box.append(item);
  }
  for (const s of diff.superseded || []) {
    const item = domEl('div', 'mem-diff-item');
    item.append(uiBadge('更新替换', 'info'), domEl('span', 'mem-card-text', `「${s.previous.body}」→「${s.next.body}」`));
    box.append(item);
  }
  for (const g of diff.suggestedGlobal || []) {
    const row = domEl('div', 'mem-card-row');
    const left = domEl('div', 'mem-settings-item-l');
    left.append(uiBadge('建议跨项目', 'warn'), domEl('span', 'mem-card-text', g.body));
    const fillBtn = document.createElement('button');
    fillBtn.type = 'button';
    fillBtn.className = 'mem-act-btn';
    fillBtn.textContent = '填入人工确认区';
    fillBtn.onclick = () => {
      $('#memory-card-target').value = 'global';
      $('#memory-card-kind').value = g.kind;
      $('#memory-card-topic').value = g.topic;
      $('#memory-card-body').value = g.body;
      updateMemoryTargetUi();
      updateMemoryCharCount();
      $('#memory-global-confirm').focus();
    };
    row.append(left, fillBtn);
    box.append(row);
  }
  for (const b of diff.blocked || []) {
    const item = domEl('div', 'mem-error-banner');
    item.append(uiBadge('已拦截', 'danger'), document.createTextNode(` ${b.reason}`));
    box.append(item);
  }

  const ops = [
    ...(diff.added || []).map(c => ({ action: 'upsert', topic: c.topic, kind: c.kind, body: c.body, sourceChatId: c.sourceChatId })),
    ...(diff.superseded || []).map(s => ({ action: 'upsert', topic: s.next.topic, kind: s.next.kind, body: s.next.body, sourceChatId: s.next.sourceChatId }))
  ];
  const foot = domEl('div', 'mem-curate-actions');
  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'pill-btn is-primary';
  applyBtn.textContent = ops.length ? `确认落盘 ${ops.length} 条并标记已整理` : '无新增卡片，确认标记已整理';
  applyBtn.onclick = async () => {
    applyBtn.disabled = true;
    try {
      await api('memory/curate/apply', {
        cwd: memoryDialogCwd,
        chatIds: previewData.chatIds,
        operations: ops,
        markCurated: true
      });
      showToast(ops.length ? `已记住 ${ops.length} 条新记忆并更新整理进度` : '已标记所选对话无需提炼', 'success');
      await refreshMemoryDialogData();
      void refreshChatsList();
    } catch (err) {
      showToast(err.message, 'error');
      applyBtn.disabled = false;
    }
  };
  foot.append(applyBtn);
  box.append(foot);
}

async function openMemoryCardsDialog(folderPath) {
  memoryDialogCwd = folderPath;
  $('#memory-cards-dialog-title').textContent = `项目记忆与整理 · ${basenameOf(folderPath)}`;
  $('#memory-card-target').value = 'project';
  $('#memory-card-kind').value = 'preference';
  $('#memory-card-topic').value = '';
  $('#memory-card-body').value = '';
  updateMemoryTargetUi();
  updateMemoryCharCount();
  $('#memory-cards-dialog').showModal();
  await refreshMemoryDialogData();
}

$('#close-memory-cards').onclick = () => $('#memory-cards-dialog').close();
$('#memory-card-target').onchange = updateMemoryTargetUi;
$('#memory-card-body').oninput = updateMemoryCharCount;
$('#memory-refresh-pending').onclick = () => void refreshMemoryDialogData();

$('#memory-card-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!memoryDialogCwd) return;
  const isGlobal = $('#memory-card-target').value === 'global';
  const humanConfirmed = $('#memory-global-confirm').checked;
  if (isGlobal && !humanConfirmed) {
    showToast('全局卡只能人工确认写入，请先勾选确认框', 'error');
    return;
  }
  const btn = $('#memory-card-submit');
  btn.disabled = true;
  try {
    await api('memory/cards', {
      cwd: isGlobal ? undefined : memoryDialogCwd,
      scope: isGlobal ? 'global' : undefined,
      kind: $('#memory-card-kind').value,
      topic: $('#memory-card-topic').value,
      body: $('#memory-card-body').value,
      humanConfirmed
    });
    $('#memory-card-topic').value = '';
    $('#memory-card-body').value = '';
    if ($('#memory-global-confirm')) $('#memory-global-confirm').checked = false;
    updateMemoryCharCount();
    showToast('记忆卡片已保存', 'success');
    await refreshMemoryDialogData();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
};

$('#memory-preview-btn').onclick = async () => {
  if (!memoryDialogCwd || !memorySelectedPendingIds.size) return;
  const btn = $('#memory-preview-btn');
  const errEl = $('#memory-curate-error');
  const diffBox = $('#memory-diff-box');
  btn.disabled = true;
  btn.textContent = '整理中…';
  errEl.hidden = true;
  diffBox.hidden = true;
  try {
    const res = await api('memory/curate/preview', {
      cwd: memoryDialogCwd,
      chatIds: Array.from(memorySelectedPendingIds)
    });
    const data = await res.json();
    memoryLastPreview = data;
    renderMemoryDiffBox(data);
  } catch (err) {
    errEl.textContent = `整理预览失败（未落盘，非空 Diff）：${err.message}`;
    errEl.hidden = false;
  } finally {
    btn.textContent = '预览可提炼记忆';
    updateMemoryPendingButtons();
  }
};

$('#memory-mark-only-btn').onclick = async () => {
  if (!memorySelectedPendingIds.size) return;
  try {
    await api('memory/curated', { chatIds: Array.from(memorySelectedPendingIds) });
    showToast('已标记所选对话无需提炼', 'success');
    await refreshMemoryDialogData();
    void refreshChatsList();
  } catch (err) {
    showToast(err.message, 'error');
  }
};
$('#project-rules-form').onsubmit = async (e) => {
  e.preventDefault();
  const dialog = $('#project-rules-dialog');
  const btn = e.currentTarget.querySelector('[type=submit]');
  const targetPath = projectRulesTargetPath;
  if (!targetPath) return;
  btn.disabled = true;
  try {
    await api('projects/meta', { path: targetPath, rules: $('#project-rules-editor').value });
    if (dialog.open) dialog.close();
    if (activeProjectHubPath === targetPath) await openProjectHub(targetPath, { silent: true });
    showToast('项目指令已保存', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
};

$('#close-move-chat').onclick = () => $('#move-chat-dialog').close();

$('#close-folder').onclick = () => $('#folder-dialog').close();
$('#folder-form').onsubmit = (e) => {
  e.preventDefault();
  const pathVal = $('#folder-input').value.trim();
  $('#folder-dialog').close();
  if (!pathVal) return;
  const cb = window._pendingManualFolderCb;
  window._pendingManualFolderCb = null;
  if (cb) void cb(pathVal);
  else void createChat(pathVal);
};

function openLinkDialog() {
  const list = $('#link-target');
  list.replaceChildren();
  for (const c of chats.filter(x => x.id !== chat?.id && !isHiddenInSidebar(x))) {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = (c.title || '新对话') + (c.archived ? '（已归档）' : '') + ' · ' + basenameOf(c.cwd);
    list.append(opt);
  }
  $('#insert-link').disabled = !list.options.length;
  $('#link-dialog').showModal();
}
$('#link-chat').onclick = () => { $('#add-menu').hidden = true; openLinkDialog(); };
$('#close-link').onclick = () => $('#link-dialog').close();
$('#insert-link').onclick = () => {
  const field = $('#input');
  const rawStart = typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length;
  const rawEnd = typeof field.selectionEnd === 'number' ? field.selectionEnd : rawStart;
  const useEnd = rawStart === 0 && rawEnd === 0 && field.value.length > 0 && !composerUserExplicitZero;
  const s = useEnd ? field.value.length : rawStart;
  const e = useEnd ? field.value.length : rawEnd;
  field.setRangeText(' @会话{' + $('#link-target').value + '} ', s, e, 'end');
  const nextCaret = typeof field.selectionEnd === 'number' ? field.selectionEnd : field.value.length;
  $('#link-dialog').close();
  field.focus();
  try { field.setSelectionRange(nextCaret, nextCaret); } catch {}
  if (nextCaret >= field.value.length) field.scrollTop = field.scrollHeight;
  field.dispatchEvent(new Event('input'));
};

// --- Multi-Tab Settings Modal (ChatGPT Minimalist Style) ---
const SETTINGS_NAV_ICONS = {
  general: 'settings-outline',
  memory: 'personalization-outline',
  data: 'database-outline',
  model: 'sliders-two-outline',
  skills: 'skill-outline',
  mcp: 'layers-outline',
  rules: 'shield-outline',
  automations: 'alarm-clock-outline',
  voice: 'microphone-outline',
  quota: 'gauge-outline',
  diagnostics: 'warning-outline'
};

const SETTINGS_TAB_TITLES = {
  general: '常规',
  memory: '记忆与个性化',
  data: '数据管理',
  model: '模型与权限',
  skills: '技能与命令',
  mcp: 'MCP 与工具',
  rules: '指令与规则',
  automations: '定时任务',
  voice: '语音',
  quota: '账户与额度',
  diagnostics: '运行诊断'
};

const SETTINGS_TAB_SUBTITLES = {
  quota: '查看滚动额度、AI Credits 余额与本地使用统计',
  general: '管理外观主题、阅读排版与消息发送偏好',
  memory: '控制 AI 如何记住你的通用习惯与各项目经验；项目资料始终严格隔离，不会跨项目泄露',
  model: '查看与调整默认推理模型、思考深度及执行权限',
  voice: '配置离线语音识别、AI 语境纠错与麦克风设备',
  automations: '管理定时自动运行的任务计划与执行日志',
  skills: '浏览、搜索并挂载个人与内置技能包',
  mcp: '管理已连接的 MCP 服务器与外部工具扩展',
  rules: '编辑全局与项目级 AGENTS.md 协作指令',
  data: '管理本地存储占用、已归档对话与数据备份',
  diagnostics: '查看异常日志、弹窗策略与本地运行体检'
};

const SETTINGS_TAB_KEYWORDS = {
  quota: '账户 额度 credits 用量 热力图 统计 余额 套餐 刷新',
  general: '常规 外观 主题 纯白 纯黑 字号 字体 过程展示 发送按键 回车 排队 插话 中文标题 重置 默认',
  memory: '记忆 个性化 习惯 底线 偏好 红线 卡片 整理 提炼 隔离 跨项目 忘掉',
  model: '模型 权限 思考深度 turbo plan auto',
  voice: '语音 麦克风 识别 离线 sensevoice 纠错 语言',
  automations: '定时 计划 任务 自动化 cron',
  skills: '技能 命令 skill 插件 收藏 挂载',
  mcp: 'mcp 插件 工具 服务器 扩展',
  rules: '指令 规则 安全 agents.md 规范',
  data: '数据 管理 存储 归档 导出 压缩 sqlite 备份 目录',
  diagnostics: '诊断 异常 报错 崩溃 日志 弹窗 体检'
};

for (const el of $('#settings-nav').querySelectorAll('.snav-ico[data-sico]')) {
  const icoName = SETTINGS_NAV_ICONS[el.dataset.sico];
  if (icoName) el.replaceChildren(icon(icoName, { size: 15 }));
}

function filterSettingsNav(rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  const nav = $('#settings-nav');
  if (!nav) return;
  let totalVisible = 0;
  for (const grp of nav.querySelectorAll('.snav-group')) {
    let anyVisible = false;
    for (const btn of grp.querySelectorAll('button[data-stab]')) {
      const id = btn.dataset.stab || '';
      const hay = (btn.textContent + ' ' + (SETTINGS_TAB_SUBTITLES[id] || '') + ' ' + (SETTINGS_TAB_KEYWORDS[id] || '')).toLowerCase();
      const match = !q || hay.includes(q);
      btn.hidden = !match;
      if (match) {
        anyVisible = true;
        totalVisible++;
      }
    }
    grp.hidden = !anyVisible;
  }
  let emptyEl = nav.querySelector('.snav-empty');
  if (totalVisible === 0) {
    if (!emptyEl) {
      emptyEl = domEl('div', 'snav-empty', '无匹配设置项');
      nav.append(emptyEl);
    }
    emptyEl.hidden = false;
  } else if (emptyEl) {
    emptyEl.hidden = true;
  }
}

$('#settings-search')?.addEventListener('input', (e) => {
  filterSettingsNav(e.target.value);
});
$('#settings-search')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const firstVisible = $('#settings-nav')?.querySelector('button[data-stab]:not([hidden])');
    if (firstVisible) {
      e.preventDefault();
      void openSettings(firstVisible.dataset.stab);
    }
  }
});

function renderSettingsVersionBadge() {
  const pill = $('#settings-version-pill');
  const pop = $('#settings-version-popover');
  if (!pill || !pop || !WORKBENCH_RELEASE) return;
  pill.textContent = WORKBENCH_RELEASE.version;
  const head = domEl('div', 'ver-pop-head');
  head.append(
    domEl('strong', 'ver-pop-ver', WORKBENCH_RELEASE.version),
    domEl('span', 'ver-pop-date', WORKBENCH_RELEASE.date)
  );
  const sub = domEl('div', 'ver-pop-summary', WORKBENCH_RELEASE.summary);
  const list = domEl('ul', 'ver-pop-list');
  for (const item of WORKBENCH_RELEASE.notes || []) {
    list.append(domEl('li', '', item));
  }
  pop.replaceChildren(head, sub, list);
}
renderSettingsVersionBadge();

let activeSettingsTab = 'general';
async function openSettings(tab = 'general') {
  activeSettingsTab = tab;
  const searchInp = $('#settings-search');
  if (searchInp && searchInp.value) {
    searchInp.value = '';
    filterSettingsNav('');
  }
  for (const b of $('#settings-nav').querySelectorAll('button[data-stab]')) {
    b.setAttribute('aria-selected', String(b.dataset.stab === tab));
  }
  const dlg = $('#settings-dialog');
  if (!dlg.open) dlg.showModal();
  await renderSettingsTab(tab);
  const mainEl = dlg.querySelector('.settings-main');
  if (mainEl) mainEl.scrollTop = 0;
}

$('#settings-nav').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-stab]');
  if (!btn) return;
  void openSettings(btn.dataset.stab);
});
$('#close-settings').onclick = () => $('#settings-dialog').close();
$('#settings-back-btn')?.addEventListener('click', () => $('#settings-dialog').close());
$('#settings-btn').onclick = () => void openSettings('general');
$('#nav-skills').onclick = () => void openSettings('skills');
$('#nav-automations').onclick = () => void openSettings('automations');

function formatDataBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 ** 3) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  return (n / (1024 ** 3)).toFixed(2) + ' GB';
}

async function renderSettingsTab(tab) {
  titlesStatusHook = null;
  const bodyRoot = $('#settings-body');
  const savedBadge = $('#settings-saved-badge');
  bodyRoot.replaceChildren();
  bodyRoot.dataset.layout = ['skills', 'mcp', 'quota', 'memory'].includes(tab) ? 'wide' : 'standard';
  const pageHeader = domEl('div', 'settings-page-header');
  const headerCopy = domEl('div', 'settings-page-header-copy');
  headerCopy.append(domEl('h3', 'settings-page-title', SETTINGS_TAB_TITLES[tab] || '设置'));
  if (SETTINGS_TAB_SUBTITLES[tab]) {
    headerCopy.append(domEl('p', 'settings-page-sub', SETTINGS_TAB_SUBTITLES[tab]));
  }
  pageHeader.append(headerCopy);
  if (savedBadge) {
    if (!savedBadge.childNodes.length) {
      savedBadge.replaceChildren(icon('check-outline', { size: 12 }), document.createTextNode('已自动保存'));
    }
    savedBadge.classList.add('is-visible');
    pageHeader.append(savedBadge);
  }
  const body = domEl('div', 'settings-tab-content');
  bodyRoot.append(pageHeader, body);

  if (tab === 'general') {
    const appearanceCard = domEl('div', 'settings-rows-card');
    appearanceCard.append(
      settingSegmentedRow('外观', '纯白与 OLED 纯黑双主题；可跟随宿主自动切换', [
        { label: '跟随系统', val: 'system' },
        { label: '纯白', val: 'light' },
        { label: '纯黑', val: 'dark' }
      ], prefs.theme, val => void savePreferences({ theme: val })),

      settingSegmentedRow('过程展示', '精简与标准默认收起思考与工具为单行摘要（点击可展开）；详细默认全部展开', [
        { label: '精简', val: 'compact' },
        { label: '标准', val: 'standard' },
        { label: '详细', val: 'detailed' }
      ], prefs.transcriptView, val => setTranscriptView(val)),

      settingSegmentedRow('正文字号', '调整对话正文与代码块的阅读字号', [
        { label: '13px', val: 13 },
        { label: '14px', val: 14 },
        { label: '15px', val: 15 },
        { label: '16px', val: 16 }
      ], prefs.fontSize, val => void savePreferences({ fontSize: val }))
    );

    const interactionCard = domEl('div', 'settings-rows-card');
    interactionCard.append(
      settingSegmentedRow('动态中文标题', '新对话自动拟定中文标题，长对话跨任务兼顾演进，旧标题仍保留供检索', [
        { label: '开启', val: true },
        { label: '关闭', val: false }
      ], prefs.autoChineseTitle !== false, val => void savePreferences({ autoChineseTitle: val })),

      settingSegmentedRow('发送按键', '自定义消息输入框的默认发送快捷键', [
        { label: 'Enter', val: 'enter' },
        { label: '⌘ Enter', val: 'cmd-enter' }
      ], prefs.enterBehavior, val => void savePreferences({ enterBehavior: val })),

      settingSegmentedRow('运行中发送', 'AI 回复时按发送键的行为（另一行为可用 ⌘+Enter 触发）', [
        { label: '排队', val: 'queue' },
        { label: '插话', val: 'steer' }
      ], prefs.busyEnter, val => void savePreferences({ busyEnter: val }))
    );

    body.append(
      domEl('div', 'settings-section-title', '外观与展示'),
      appearanceCard,
      domEl('div', 'settings-section-title', '交互与发送'),
      interactionCard,
      domEl('div', 'settings-section-title', '历史与维护')
    );

    const maintenanceCard = domEl('div', 'settings-rows-card');

    const locRow = domEl('div', 'setting-row');
    const locInfo = domEl('div', 'setting-info');
    const locTitle = domEl('strong', '', '历史英文标题汉化');
    const locDesc = domEl('small', '', '正在检查旧对话中的英文自动标题…');
    locInfo.append(locTitle, locDesc);
    const locBtn = document.createElement('button');
    locBtn.type = 'button';
    locBtn.className = 'pill-btn';
    locBtn.textContent = '一键转为中文';
    locBtn.disabled = true;

    const applyTitlesStatusView = (st) => {
      if (!st) return;
      titlesStatus = st;
      const busy = Boolean(st.backfillRunning) || (Number(st.queuedBackfill) || 0) > 0;
      const remaining = Number(st.englishTitleCount) || 0;
      const done = Number(st.backfillStats?.completed) || 0;
      const total = Number(st.backfillStats?.total) || 0;
      if (busy && total > 0) {
        locDesc.textContent = `正在后台低优汉化（${Math.min(done, total)} / ${total}），不打乱对话原有时间排序…`;
        locBtn.textContent = '转换中…';
        locBtn.disabled = true;
      } else if (remaining > 0) {
        locDesc.textContent = `检测到 ${remaining} 条旧对话仍为纯英文自动标题（手动改名已自动跳过，转换不改变时间排序）`;
        locBtn.textContent = `一键汉化 (${remaining})`;
        locBtn.disabled = false;
      } else {
        locDesc.textContent = '当前所有自动标题均已为中文，无需转换';
        locBtn.textContent = '已全部中文化';
        locBtn.disabled = true;
      }
    };
    titlesStatusHook = applyTitlesStatusView;
    if (titlesStatus) applyTitlesStatusView(titlesStatus);
    void api('titles/status', undefined, 'GET', { silentError: true, skipBreadcrumb: true })
      .then(r => r.json())
      .then(st => { if (titlesStatusHook === applyTitlesStatusView) applyTitlesStatusView(st); })
      .catch(() => { locDesc.textContent = '可将历史遗留的纯英文自动标题批量提炼为中文，且不改变侧边栏排序'; locBtn.disabled = false; });

    locBtn.onclick = async () => {
      locBtn.disabled = true;
      locBtn.textContent = '排队中…';
      try {
        const res = await (await api('titles/localize-history', { limit: 120 })).json();
        if (res.status) applyTitlesStatusView(res.status);
        if ((res.queued || 0) > 0) {
          showToast(`已加入后台汉化队列（共 ${res.queued} 条会话）`, 'success');
        } else {
          showToast('没有需要转换的纯英文自动标题', 'info');
        }
      } catch (err) {
        locBtn.disabled = false;
        locBtn.textContent = '一键转为中文';
        showToast(err.message || '启动历史标题汉化失败', 'error');
      }
    };
    locRow.append(locInfo, locBtn);
    maintenanceCard.append(locRow);

    const resetRow = domEl('div', 'setting-row');
    const resetInfo = domEl('div', 'setting-info');
    resetInfo.append(domEl('strong', '', '侧边栏排序布局'), domEl('small', '', '可自由拖拽侧边栏的对话、项目文件夹与区域；随时可恢复默认顺序'));
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'pill-btn';
    resetBtn.textContent = '恢复默认顺序';
    resetBtn.onclick = () => {
      void savePreferences({ projectOrder: {}, partitionOrder: ['pinned', 'projects', 'chats'] });
      renderSidebar();
      showToast('已恢复侧边栏默认排序', 'success');
    };
    resetRow.append(resetInfo, resetBtn);
    maintenanceCard.append(resetRow);
    body.append(maintenanceCard);
    return;
  }

  if (tab === 'memory') {
    const switchesCard = domEl('div', 'settings-rows-card mem-switches-card');
    switchesCard.append(
      settingSegmentedRow(
        '参考我的通用习惯',
        '在所有项目中复用你的沟通与排版习惯（仅含个人习惯与安全底线，绝不含项目业务）',
        [
          { label: '开启', val: true },
          { label: '关闭', val: false }
        ],
        prefs.memoryGlobalEnabled !== false,
        val => void savePreferences({ memoryGlobalEnabled: val })
      ),
      settingSegmentedRow(
        '参考项目历史记忆',
        '自动结合当前项目的记忆卡片与相关历史对话（可在各项目内单独开关）',
        [
          { label: '开启', val: true },
          { label: '关闭', val: false }
        ],
        prefs.memoryProjectEnabled !== false,
        val => void savePreferences({ memoryProjectEnabled: val })
      )
    );

    body.append(
      domEl('div', 'settings-section-title', '核心开关'),
      switchesCard,
      domEl('div', 'settings-section-title', '管理我的记忆')
    );

    const manageBox = domEl('div', 'mem-settings-box');
    const projectList = workspaces.filter(w => !w.isDefault);
    let viewMode = 'global'; // 'global' | 'project'
    let selectedProjPath = (chat?.cwd && chat.cwd !== localWorkspace)
      ? chat.cwd
      : (projectList[0]?.path || '');
    let showSuperseded = false;

    const getSelectedProjectNode = () => projectList.find(w => w.path === selectedProjPath) || projectList[0] || null;

    const topBar = domEl('div', 'mem-settings-top');
    const tabGroup = domEl('div', 'mem-settings-tabs');
    const globalTabBtn = document.createElement('button');
    globalTabBtn.type = 'button';
    globalTabBtn.className = 'mem-settings-tab is-active';
    globalTabBtn.textContent = '我的通用习惯与底线（跨项目）';

    const projTabWrap = domEl('div', 'mem-settings-proj-tab');
    const projTabBtn = document.createElement('button');
    projTabBtn.type = 'button';
    projTabBtn.className = 'mem-settings-tab';
    const projTabLabel = domEl('span', '', selectedProjPath ? `按项目查看：${basenameOf(selectedProjPath)}` : '按项目查看');
    projTabBtn.append(projTabLabel);
    if (projectList.length) projTabBtn.append(icon('chevron-down-outline', { size: 12 }));
    projTabBtn.disabled = projectList.length === 0;

    const projSelectWrap = domEl('span', 'mem-select-wrap');
    projSelectWrap.hidden = true;
    const projSelect = document.createElement('select');
    projSelect.className = 'mem-settings-select';
    projSelect.setAttribute('aria-label', '选择项目');
    for (const w of projectList) {
      const opt = document.createElement('option');
      opt.value = w.path;
      const pendingSuffix = (Number(w.pendingMemoryCount) || 0) > 0 ? `（${w.pendingMemoryCount} 条待整理）` : '';
      opt.textContent = `按项目查看：${w.title || basenameOf(w.path)}${pendingSuffix}`;
      if (w.path === selectedProjPath) opt.selected = true;
      projSelect.append(opt);
    }
    const projSelectChev = domEl('span', 'mem-select-chev');
    projSelectChev.append(icon('chevron-down-outline', { size: 12 }));
    projSelectWrap.append(projSelect, projSelectChev);
    projTabWrap.append(projTabBtn, projSelectWrap);
    tabGroup.append(globalTabBtn, projTabWrap);

    const curateOpenBtn = document.createElement('button');
    curateOpenBtn.type = 'button';
    curateOpenBtn.className = 'mem-curate-cta';
    curateOpenBtn.disabled = !selectedProjPath;
    const curateCountBadge = domEl('span', 'mem-curate-count', '');
    const syncCurateBtn = () => {
      const node = getSelectedProjectNode();
      const cnt = Number(node?.pendingMemoryCount) || 0;
      curateOpenBtn.disabled = !node;
      curateCountBadge.textContent = String(cnt);
      curateCountBadge.hidden = cnt <= 0;
      curateOpenBtn.title = node ? `打开「${node.title || basenameOf(node.path)}」从最近对话提炼记忆` : '暂无项目';
    };
    curateOpenBtn.append(icon('sparkle', { size: 13 }), domEl('span', '', '从最近对话提炼记忆'), curateCountBadge);
    syncCurateBtn();
    curateOpenBtn.onclick = () => {
      const node = getSelectedProjectNode();
      if (!node) return;
      $('#settings-dialog')?.close();
      void openMemoryCardsDialog(node.path);
    };
    topBar.append(tabGroup, curateOpenBtn);

    // Quick one-line add card (matches Reference Image ②)
    const addForm = document.createElement('form');
    addForm.className = 'mem-settings-add';
    const addRow = domEl('div', 'mem-settings-add-row');
    const addInput = document.createElement('input');
    addInput.type = 'text';
    addInput.maxLength = 80;
    addInput.required = true;
    addInput.placeholder = '用一句话写下希望 AI 记住的习惯或底线（最多 80 字，无需填写英文标识）…';

    const kindSelectWrap = domEl('span', 'mem-select-wrap');
    const kindSelect = document.createElement('select');
    kindSelect.setAttribute('aria-label', '记忆类型');
    const optPref = document.createElement('option');
    optPref.value = 'preference';
    optPref.textContent = '我的习惯';
    const optGuard = document.createElement('option');
    optGuard.value = 'guardrail';
    optGuard.textContent = '我的底线';
    kindSelect.append(optPref, optGuard);
    const kindSelectChev = domEl('span', 'mem-select-chev');
    kindSelectChev.append(icon('chevron-down-outline', { size: 12 }));
    kindSelectWrap.append(kindSelect, kindSelectChev);

    const addSubmit = document.createElement('button');
    addSubmit.type = 'submit';
    addSubmit.className = 'mem-add-submit';
    addSubmit.textContent = '记住';
    addRow.append(addInput, kindSelectWrap, addSubmit);

    const addFoot = domEl('div', 'mem-settings-add-foot');
    const confirmLabel = domEl('label', 'mem-check-inline');
    const confirmBox = document.createElement('input');
    confirmBox.type = 'checkbox';
    confirmLabel.append(confirmBox, domEl('span', '', '确认不含项目资料、客户信息或账号凭证，允许跨项目生效'));
    const charCounter = domEl('span', 'mem-char-count', '0 / 80 字');
    addInput.oninput = () => {
      charCounter.textContent = `${Array.from(addInput.value || '').length} / 80 字`;
    };
    addFoot.append(confirmLabel, charCounter);
    addForm.append(addRow, addFoot);

    const cardsListEl = domEl('div', 'mem-settings-list');
    const footBar = domEl('div', 'mem-settings-foot');
    const footHint = domEl('span', '', '被「忘掉」的记忆不会立刻粉碎，可在「已忘掉记录」中随时找回');
    const toggleRetiredBtn = document.createElement('button');
    toggleRetiredBtn.type = 'button';
    toggleRetiredBtn.className = 'msg-memory-link';
    const toggleRetiredLabel = domEl('span', '', '查看已忘掉记录 (0)');
    const toggleRetiredChev = icon('chevron-right-outline', { size: 12 });
    toggleRetiredBtn.append(toggleRetiredLabel, toggleRetiredChev);
    footBar.append(footHint, toggleRetiredBtn);
    const retiredListEl = domEl('div', 'mem-settings-retired');
    retiredListEl.hidden = true;

    manageBox.append(topBar, addForm, cardsListEl, footBar, retiredListEl);
    body.append(manageBox);

    const renderEditableCardItem = (c, isGlobalCard) => {
      const row = domEl('div', 'mem-settings-item');
      const left = domEl('div', 'mem-settings-item-l');
      const [bLabel, bTone] = isGlobalCard
        ? (c.kind === 'guardrail' ? ['通用底线', 'warn'] : ['通用习惯', 'info'])
        : (c.kind === 'guardrail' ? ['本项目底线', 'danger'] : ['本项目习惯', 'info']);
      const badgeEl = uiBadge(bLabel, bTone);

      const textCol = domEl('div', 'mem-settings-item-text');
      const bodyEl = domEl('div', 'mem-settings-item-body', c.body);
      const dateStr = c.updatedAt ? new Date(c.updatedAt).toLocaleDateString('zh-CN') : '';
      const desc = isGlobalCard
        ? (c.kind === 'guardrail' ? '跨所有项目强制生效 · 子项目不可改写' : '跨项目默认生效 · 子项目可按需覆盖')
        : '仅当前项目生效';
      const metaEl = domEl('div', 'mem-settings-item-meta', dateStr ? `${desc} · ${dateStr}` : desc);
      textCol.append(bodyEl, metaEl);
      left.append(badgeEl, textCol);

      const acts = domEl('div', 'mem-settings-item-acts');
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'mem-act-btn';
      editBtn.textContent = '修改';
      editBtn.onclick = () => {
        const editWrap = domEl('form', 'mem-inline-edit');
        const editInput = document.createElement('input');
        editInput.type = 'text';
        editInput.maxLength = 80;
        editInput.required = true;
        editInput.value = c.body;
        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'mem-act-btn is-accent';
        saveBtn.textContent = '保存';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'mem-act-btn';
        cancelBtn.textContent = '取消';
        cancelBtn.onclick = () => void loadMemorySettingsList();
        editWrap.onsubmit = async (ev) => {
          ev.preventDefault();
          const nextBody = editInput.value.trim();
          if (!nextBody || nextBody === c.body) {
            await loadMemorySettingsList();
            return;
          }
          if (isGlobalCard && !confirm(`确认修改这条跨项目通用记忆（确保不含项目业务资料）？\n「${nextBody}」`)) return;
          saveBtn.disabled = true;
          try {
            await api('memory/cards', {
              cwd: isGlobalCard ? undefined : selectedProjPath,
              scope: isGlobalCard ? 'global' : undefined,
              topic: c.topic,
              kind: c.kind,
              body: nextBody,
              humanConfirmed: isGlobalCard
            });
            showToast('已更新记忆（旧版本已保留在历史记录中）', 'success');
            await loadMemorySettingsList();
          } catch (err) {
            saveBtn.disabled = false;
            showToast(err.message, 'error');
          }
        };
        editWrap.append(editInput, saveBtn, cancelBtn);
        row.replaceChildren(badgeEl, editWrap);
        editInput.focus();
        editInput.select();
      };

      const forgetBtn = document.createElement('button');
      forgetBtn.type = 'button';
      forgetBtn.className = 'mem-act-btn is-danger';
      forgetBtn.textContent = '忘掉';
      forgetBtn.onclick = async () => {
        if (isGlobalCard && !confirm(`确认忘掉这条跨项目通用记忆？\n「${c.body}」`)) return;
        forgetBtn.disabled = true;
        try {
          await api('memory/cards', {
            action: 'supersede',
            cwd: isGlobalCard ? undefined : selectedProjPath,
            scope: isGlobalCard ? 'global' : undefined,
            topic: c.topic,
            humanConfirmed: isGlobalCard
          });
          showToast('已标记忘掉（已保留在历史记录中）', 'success');
          await loadMemorySettingsList();
        } catch (err) {
          forgetBtn.disabled = false;
          showToast(err.message, 'error');
        }
      };

      if (c.kind === 'preference' || !isGlobalCard) acts.append(editBtn);
      acts.append(forgetBtn);
      row.append(left, acts);
      return row;
    };

    const loadMemorySettingsList = async () => {
      cardsListEl.replaceChildren(domEl('div', 'mem-empty', '加载中…'));
      confirmLabel.hidden = viewMode !== 'global';
      if (viewMode !== 'global') confirmBox.checked = false;
      projSelectWrap.hidden = viewMode !== 'project';
      projTabBtn.hidden = viewMode === 'project';
      globalTabBtn.classList.toggle('is-active', viewMode === 'global');
      projTabBtn.classList.toggle('is-active', viewMode === 'project');
      projTabLabel.textContent = selectedProjPath ? `按项目查看：${basenameOf(selectedProjPath)}` : '按项目查看';
      syncCurateBtn();

      try {
        const qs = viewMode === 'project' && selectedProjPath
          ? `cwd=${encodeURIComponent(selectedProjPath)}&includeGlobal=1&includeSuperseded=1`
          : 'includeGlobal=1&includeSuperseded=1';
        const res = await api('memory/cards?' + qs);
        const data = await res.json();
        const globalActiveCount = (Array.isArray(data.globalCards) ? data.globalCards : []).filter(c => c.status === 'active').length;
        globalTabBtn.textContent = `我的通用习惯与底线（跨项目 · ${globalActiveCount}）`;

        const rawCards = viewMode === 'project'
          ? (Array.isArray(data.projectCards) ? data.projectCards : [])
          : (Array.isArray(data.globalCards) ? data.globalCards : []);
        const ancestors = viewMode === 'project'
          ? (Array.isArray(data.ancestorGuardrails) ? data.ancestorGuardrails : []).filter(g => g.scope !== 'global')
          : [];
        const activeCards = rawCards.filter(c => c.status === 'active');
        const retiredCards = rawCards.filter(c => c.status !== 'active');

        cardsListEl.replaceChildren();
        for (const anc of ancestors) {
          const row = domEl('div', 'mem-settings-item');
          const left = domEl('div', 'mem-settings-item-l');
          const textCol = domEl('div', 'mem-settings-item-text');
          textCol.append(
            domEl('div', 'mem-settings-item-body', anc.body),
            domEl('div', 'mem-settings-item-meta', '继承自上级项目 · 不可在子项目改写')
          );
          left.append(uiBadge('上级底线', 'neutral'), textCol);
          row.append(left);
          cardsListEl.append(row);
        }
        for (const c of activeCards) {
          cardsListEl.append(renderEditableCardItem(c, viewMode === 'global'));
        }

        if (!cardsListEl.childElementCount) {
          cardsListEl.append(domEl(
            'div',
            'mem-empty',
            viewMode === 'global'
              ? '还没有跨项目通用记忆。可以在上方写下你的个人习惯或安全底线。'
              : '当前项目暂无生效记忆。可以在上方添加，或点击右上角「从最近对话提炼记忆」。'
          ));
        }

        toggleRetiredLabel.textContent = showSuperseded
          ? `收起已忘掉记录 (${retiredCards.length})`
          : `查看已忘掉记录 (${retiredCards.length})`;
        toggleRetiredChev.classList.toggle('is-rotated', showSuperseded);
        retiredListEl.hidden = !showSuperseded;
        retiredListEl.replaceChildren();
        if (showSuperseded) {
          if (!retiredCards.length) {
            retiredListEl.append(domEl('div', 'mem-empty', '暂无已忘掉的历史记录'));
          } else {
            for (const rc of retiredCards) {
              const rRow = domEl('div', 'mem-settings-item is-retired');
              const rLeft = domEl('div', 'mem-settings-item-l');
              const rText = domEl('div', 'mem-settings-item-text');
              rText.append(
                domEl('div', 'mem-settings-item-body', rc.body),
                domEl('div', 'mem-settings-item-meta', rc.kind === 'guardrail' ? '已忘掉的底线记录' : '已忘掉的习惯记录')
              );
              rLeft.append(uiBadge('已忘掉', 'neutral'), rText);
              rRow.append(rLeft);
              retiredListEl.append(rRow);
            }
          }
        }
      } catch (err) {
        cardsListEl.replaceChildren(domEl('div', 'mem-empty', '加载失败：' + err.message));
      }
    };

    globalTabBtn.onclick = () => {
      if (viewMode === 'global') return;
      viewMode = 'global';
      showSuperseded = false;
      void loadMemorySettingsList();
    };
    projTabBtn.onclick = () => {
      if (viewMode === 'project' || !projectList.length) return;
      viewMode = 'project';
      showSuperseded = false;
      if (!selectedProjPath) selectedProjPath = projectList[0].path;
      void loadMemorySettingsList();
    };
    projSelect.onchange = () => {
      selectedProjPath = projSelect.value;
      showSuperseded = false;
      void loadMemorySettingsList();
    };
    toggleRetiredBtn.onclick = () => {
      showSuperseded = !showSuperseded;
      void loadMemorySettingsList();
    };
    addForm.onsubmit = async (e) => {
      e.preventDefault();
      const bodyText = addInput.value.trim();
      if (!bodyText) return;
      const isGlobal = viewMode === 'global';
      if (isGlobal && !confirmBox.checked) {
        showToast('写入跨项目通用记忆前，请先勾选防泄漏确认框', 'error');
        return;
      }
      addSubmit.disabled = true;
      try {
        await api('memory/cards', {
          cwd: isGlobal ? undefined : selectedProjPath,
          scope: isGlobal ? 'global' : undefined,
          kind: kindSelect.value,
          body: bodyText,
          humanConfirmed: isGlobal
        });
        addInput.value = '';
        confirmBox.checked = false;
        charCounter.textContent = '0 / 80 字';
        showToast('已记住这条记忆', 'success');
        await loadMemorySettingsList();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        addSubmit.disabled = false;
      }
    };

    await loadMemorySettingsList();
    return;
  }

  if (tab === 'data') {
    const statsWrap = domEl('div', 'data-stats-strip');
    statsWrap.append(domEl('div', 'data-stat-loading', '正在读取本机数据概览…'));
    body.append(statsWrap);

    let stats = null;
    try {
      stats = await (await api('data/stats')).json();
    } catch {}
    statsWrap.replaceChildren();
    if (stats) {
      const metrics = [
        { label: '活跃对话', value: String(stats.activeCount || 0) },
        { label: '已归档', value: String(stats.archivedCount || 0) },
        { label: '项目分区', value: String(stats.projectCount || 0) },
        { label: '本地存储', value: formatDataBytes(stats.dbBytes) }
      ];
      for (const m of metrics) {
        const cell = domEl('div', 'data-stat-cell');
        cell.append(domEl('span', 'data-stat-val', m.value), domEl('span', 'data-stat-lbl', m.label));
        statsWrap.append(cell);
      }
    }

    // 1. Folder-Partitioned Hierarchical Archived Chats (ChatGPT Project-Archive Style)
    const archivedSection = domEl('div', 'data-archived-block');
    const archHead = domEl('div', 'setting-row is-compact-head');
    const archInfo = domEl('div', 'setting-info');
    const archivedChatsInit = chats.filter(c => c.archived);
    const archTitle = domEl('strong', '', `已归档对话 (${archivedChatsInit.length})`);
    archInfo.append(archTitle, domEl('small', '', '按项目与子文件夹树状分区归档；移动或嵌套文件夹时，其内归档对话会自动随目录迁移'));
    archHead.append(archInfo);
    archivedSection.append(archHead);

    const archSearch = document.createElement('input');
    archSearch.type = 'search';
    archSearch.className = 'data-arch-search';
    archSearch.placeholder = '搜索已归档对话标题或项目文件夹…';

    const archFilterBar = domEl('div', 'mgmt-filter-pills data-arch-filters');
    const archList = domEl('div', 'data-arch-tree');
    let selectedRootFilter = '__all__';
    const collapsedArchGroups = new Set();

    const buildArchiveHierarchy = (filteredItems) => {
      const wsByPath = new Map();
      for (const w of workspaces || []) {
        if (w?.path) wsByPath.set(w.path, w);
      }

      const nodes = new Map(); // pathKey -> { key, title, color, depth, parentKey, isStandalone, missingDir, direct: [], children: [] }
      const ensureWsNode = (wsPath) => {
        if (nodes.has(wsPath)) return nodes.get(wsPath);
        const ws = wsByPath.get(wsPath);
        const isStandalone = !wsPath || wsPath === localWorkspace || Boolean(ws?.isDefault);
        if (isStandalone) {
          const key = '__standalone__';
          if (!nodes.has(key)) {
            nodes.set(key, {
              key,
              path: localWorkspace,
              title: '独立对话',
              color: 'slate',
              parentKey: null,
              isStandalone: true,
              missingDir: false,
              direct: [],
              children: [],
              totalCount: 0
            });
          }
          return nodes.get(key);
        }
        const parentPath = ws?.parentPath && wsByPath.has(ws.parentPath) ? ws.parentPath : null;
        const node = {
          key: wsPath,
          path: wsPath,
          title: ws?.title || basenameOf(wsPath),
          color: ws?.color || 'blue',
          parentKey: parentPath,
          isStandalone: false,
          missingDir: !ws,
          direct: [],
          children: [],
          totalCount: 0
        };
        nodes.set(wsPath, node);
        if (parentPath) {
          const parentNode = ensureWsNode(parentPath);
          if (!parentNode.children.includes(node)) parentNode.children.push(node);
        }
        return node;
      };

      for (const item of filteredItems) {
        const node = ensureWsNode(item.cwd || localWorkspace);
        node.direct.push(item);
      }

      // Sort chats & compute recursive totals
      const roots = [];
      for (const node of nodes.values()) {
        node.direct.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        if (!node.parentKey) roots.push(node);
      }

      const computeTotals = (node) => {
        node.children.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
        let sum = node.direct.length;
        for (const ch of node.children) sum += computeTotals(ch);
        node.totalCount = sum;
        return sum;
      };
      for (const r of roots) computeTotals(r);

      roots.sort((a, b) => {
        if (a.isStandalone !== b.isStandalone) return a.isStandalone ? 1 : -1;
        if (a.missingDir !== b.missingDir) return a.missingDir ? 1 : -1;
        return a.title.localeCompare(b.title, 'zh-CN');
      });
      return roots;
    };

    const renderArchiveChatRow = (item, missingDir) => {
      const row = domEl('div', 'data-arch-row');
      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'data-arch-main';
      main.title = '点击查看该对话';
      const t = domEl('span', 'data-arch-title', item.title || '新对话');
      const dateTxt = item.updatedAt ? new Date(item.updatedAt).toLocaleDateString('zh-CN') : '';
      const metaParts = [dateTxt, missingDir ? '原目录已移除（恢复时移入独立对话）' : ''].filter(Boolean);
      const sub = domEl('span', 'data-arch-meta', metaParts.join(' · '));
      main.append(t, sub);
      main.onclick = () => {
        $('#settings-dialog').close();
        void openChatItem(item);
      };

      const ops = domEl('div', 'data-arch-ops');
      const unarchBtn = document.createElement('button');
      unarchBtn.type = 'button';
      unarchBtn.className = 'data-arch-op-btn';
      unarchBtn.title = missingDir ? '恢复到独立对话' : '恢复到原项目文件夹';
      unarchBtn.append(icon('unarchive-outline', { size: 14 }), domEl('span', '', '恢复'));
      unarchBtn.onclick = async () => {
        await updateFlags(item, { archived: false });
        await refreshChatsList();
        renderArchivedRows();
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'data-arch-op-btn is-danger';
      delBtn.title = '永久删除对话';
      delBtn.append(icon('trash-outline', { size: 14 }));
      delBtn.onclick = async () => {
        if (!confirm(`确定永久删除已归档对话「${item.title || '新对话'}」？此操作不可撤销。`)) return;
        try {
          await api(`chats/${item.id}`, undefined, 'DELETE');
          await refreshChatsList();
          showToast('已删除对话', 'success');
          renderArchivedRows();
        } catch (err) { showToast(err.message, 'error'); }
      };

      ops.append(unarchBtn, delBtn);
      row.append(main, ops);
      return row;
    };

    const renderArchiveNode = (node, depth, forceExpand) => {
      const wrap = domEl('div', 'data-arch-group' + (depth > 0 ? ' is-nested' : ''));
      const isCollapsed = !forceExpand && collapsedArchGroups.has(node.key);

      const headBtn = document.createElement('button');
      headBtn.type = 'button';
      headBtn.className = 'data-arch-group-head';
      headBtn.setAttribute('aria-expanded', String(!isCollapsed));
      const chev = icon(isCollapsed ? 'chevron-right-outline' : 'chevron-down-outline', { size: 12 });
      const fIco = icon(node.isStandalone ? 'new-chat-outline' : 'folder-open', { size: 14 });
      if (!node.isStandalone && !node.missingDir) {
        fIco.style.color = PROJECT_COLOR_MAP.get(node.color) || '#3b82f6';
      }
      const nameSpan = domEl('span', 'data-arch-group-name', node.missingDir ? `原目录：${node.title}` : node.title);
      const badge = domEl('span', 'data-arch-group-count', node.children.length ? `共 ${node.totalCount} 条` : `${node.totalCount} 条`);
      headBtn.append(chev, fIco, nameSpan, badge);
      headBtn.onclick = () => {
        if (collapsedArchGroups.has(node.key)) collapsedArchGroups.delete(node.key);
        else collapsedArchGroups.add(node.key);
        renderArchivedRows();
      };
      wrap.append(headBtn);

      if (!isCollapsed) {
        const bodyWrap = domEl('div', 'data-arch-group-body');
        for (const item of node.direct) {
          bodyWrap.append(renderArchiveChatRow(item, node.missingDir));
        }
        if (node.children.length) {
          const childrenWrap = domEl('div', 'data-arch-children');
          for (const ch of node.children) {
            childrenWrap.append(renderArchiveNode(ch, depth + 1, forceExpand));
          }
          bodyWrap.append(childrenWrap);
        }
        wrap.append(bodyWrap);
      }
      return wrap;
    };

    const renderArchivedRows = () => {
      const q = archSearch.value.trim().toLowerCase();
      const allArchived = chats.filter(c => c.archived);
      const allRoots = buildArchiveHierarchy(allArchived);
      archTitle.textContent = `已归档对话 (${allArchived.length})`;

      // Render top-level project partition filter pills
      archFilterBar.replaceChildren();
      if (allRoots.length > 1) {
        archFilterBar.hidden = false;
        const filterOptions = [
          { key: '__all__', label: `全部 (${allArchived.length})` },
          ...allRoots.map(r => ({ key: r.key, label: `${r.title} (${r.totalCount})` }))
        ];
        if (!filterOptions.some(o => o.key === selectedRootFilter)) selectedRootFilter = '__all__';
        for (const opt of filterOptions) {
          const pill = domEl('button', 'mgmt-pill' + (selectedRootFilter === opt.key ? ' is-active' : ''), opt.label);
          pill.type = 'button';
          pill.onclick = () => { selectedRootFilter = opt.key; renderArchivedRows(); };
          archFilterBar.append(pill);
        }
      } else {
        archFilterBar.hidden = true;
        selectedRootFilter = '__all__';
      }

      const items = allArchived.filter(c => {
        if (!q) return true;
        const titleStr = String(c.title || '').toLowerCase();
        const histStr = Array.isArray(c.titleHistory) ? c.titleHistory.join(' ').toLowerCase() : '';
        const cwdStr = String(c.cwd || '').toLowerCase();
        const folderStr = (c.cwd === localWorkspace ? '独立对话' : basenameOf(c.cwd)).toLowerCase();
        return titleStr.includes(q) || histStr.includes(q) || folderStr.includes(q) || cwdStr.includes(q);
      });

      const roots = buildArchiveHierarchy(items).filter(r =>
        selectedRootFilter === '__all__' || r.key === selectedRootFilter
      );

      archList.replaceChildren();
      if (!roots.length) {
        archList.append(domEl('div', 'data-arch-empty', q ? '没有匹配的已归档对话' : '当前没有已归档的对话'));
        return;
      }
      for (const rootNode of roots) {
        archList.append(renderArchiveNode(rootNode, 0, Boolean(q)));
      }
    };
    archSearch.addEventListener('input', renderArchivedRows);
    archivedSection.append(archSearch, archFilterBar, archList);
    renderArchivedRows();
    body.append(archivedSection);

    // 2. Export All Chats Data
    const exportRow = domEl('div', 'setting-row');
    const exportInfo = domEl('div', 'setting-info');
    exportInfo.append(domEl('strong', '', '导出对话数据'), domEl('small', '', '将全部对话（含活跃与已归档）导出为结构化 JSON 文件备份'));
    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'pill-btn';
    exportBtn.textContent = '导出 JSON';
    exportBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = `/api/data/export?key=${encodeURIComponent(key)}`;
      a.download = `antigravity-chats-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      showToast('正在导出对话数据…', 'success');
    };
    exportRow.append(exportInfo, exportBtn);
    body.append(exportRow);

    // 3. Database Compaction & Space Reclamation
    const compactRow = domEl('div', 'setting-row');
    const compactInfo = domEl('div', 'setting-info');
    compactInfo.append(
      domEl('strong', '', '历史数据库瘦身与空间回收'),
      domEl('small', '', '将旧对话中的冗余整文件快照转为差异补丁 + zstd 定稿快照，并执行 WAL 整理与 VACUUM 释放磁盘体积')
    );
    const compactBtn = document.createElement('button');
    compactBtn.type = 'button';
    compactBtn.className = 'pill-btn';
    compactBtn.textContent = '一键瘦身回收';
    compactBtn.onclick = async () => {
      compactBtn.disabled = true;
      compactBtn.textContent = '正在压缩整理…';
      try {
        const res = await (await api('data/compact', {})).json();
        const savedMB = ((res.reclaimedBytes || 0) / (1024 * 1024)).toFixed(1);
        const afterMB = ((res.afterBytes || 0) / (1024 * 1024)).toFixed(1);
        showToast(`空间回收完成：释放 ${savedMB} MB（当前库体积 ${afterMB} MB）`, 'success');
      } catch (err) {
        showToast(err.message || '数据库瘦身失败', 'error');
      } finally {
        compactBtn.disabled = false;
        compactBtn.textContent = '一键瘦身回收';
      }
    };
    compactRow.append(compactInfo, compactBtn);
    body.append(compactRow);

    // 4. Local Storage Folders
    const dirRow = domEl('div', 'setting-row');
    const dirInfo = domEl('div', 'setting-info');
    dirInfo.append(domEl('strong', '', '本地数据与项目目录'), domEl('small', '', stats?.projectRoot || '在访达中打开本地数据库或项目文件夹'));
    const dirOps = domEl('div', 'data-inline-actions');
    const openProjBtn = document.createElement('button');
    openProjBtn.type = 'button';
    openProjBtn.className = 'pill-btn';
    openProjBtn.textContent = '项目目录';
    openProjBtn.onclick = () => void api('data/open-dir', { kind: 'projects' }).catch(err => showToast(err.message, 'error'));
    const openDataBtn = document.createElement('button');
    openDataBtn.type = 'button';
    openDataBtn.className = 'pill-btn';
    openDataBtn.textContent = '数据目录';
    openDataBtn.onclick = () => void api('data/open-dir', { kind: 'data' }).catch(err => showToast(err.message, 'error'));
    dirOps.append(openProjBtn, openDataBtn);
    dirRow.append(dirInfo, dirOps);
    body.append(dirRow);
    return;
  }

  if (tab === 'model') {
    const modelCard = domEl('div', 'settings-rows-card');
    const info = document.createElement('div');
    info.className = 'setting-row';
    const infoText = document.createElement('div');
    infoText.className = 'setting-info';
    const mStrong = document.createElement('strong');
    mStrong.textContent = '当前模型与推理深度';
    const mSmall = document.createElement('small');
    mSmall.textContent = `${$('#model-name').textContent} ${$('#effort-name').textContent}`.trim();
    infoText.append(mStrong, mSmall);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pill-btn'; btn.textContent = '在输入框中切换';
    btn.onclick = () => { $('#settings-dialog').close(); $('#model').click(); };
    info.append(infoText, btn);

    const pInfo = document.createElement('div');
    pInfo.className = 'setting-row';
    const pText = document.createElement('div');
    pText.className = 'setting-info';
    const pStrong = document.createElement('strong');
    pStrong.textContent = '当前权限档位';
    const pSmall = document.createElement('small');
    pSmall.textContent = PERMISSION_MODES.find(m => m.id === (chat?.permissionMode || 'turbo'))?.description || '';
    pText.append(pStrong, pSmall);
    const pBtn = document.createElement('button');
    pBtn.type = 'button'; pBtn.className = 'pill-btn'; pBtn.textContent = '调整权限';
    pBtn.onclick = () => { $('#settings-dialog').close(); $('#permission-mode').click(); };
    pInfo.append(pText, pBtn);
    modelCard.append(info, pInfo);
    body.append(modelCard);
    return;
  }

  if (tab === 'voice') {
    await voice.renderSettingsSection(body);
    return;
  }

  if (tab === 'rules') {
    body.replaceChildren(domEl('div', 'popup-empty', '正在读取指令与安全策略…'));
    try {
      const projectPath = chat?.cwd || '';
      const [info, policyData] = await Promise.all([
        chat ? api(chatPath('rules')).then(r => r.json()).catch(() => null) : Promise.resolve(null),
        api('policy' + (projectPath ? '?projectPath=' + encodeURIComponent(projectPath) : '')).then(r => r.json()).catch(() => null)
      ]);
      body.replaceChildren();

      // --- Section 1: AGENTS.md Project & Global Rules ---
      const rulesCard = domEl('section', 'mgmt-section');
      const rulesHead = domEl('div', 'mgmt-section-head');
      rulesHead.append(
        domEl('strong', 'mgmt-section-title', info ? `项目指令 (${info.file})` : '项目指令 (AGENTS.md)'),
        domEl('small', 'mgmt-section-sub', '定义当前工作区的背景、代码规范与回复偏好')
      );
      rulesCard.append(rulesHead);

      if (info && chat) {
        const baseText = info.project || '';
        const ta = document.createElement('textarea');
        ta.className = 'rules-textarea';
        ta.value = baseText;
        const saveRow = domEl('div', 'mgmt-actions-end');
        const saveBtn = domEl('button', 'pill-btn is-primary', '保存项目 AGENTS.md');
        saveBtn.type = 'button';
        saveBtn.onclick = async () => {
          try {
            await api(chatPath('rules'), { base: baseText, text: ta.value });
            flashSettingsSaved('项目规则已保存');
            showToast('项目规则已保存', 'success');
          } catch (err) { showToast(err.message, 'error'); }
        };
        saveRow.append(saveBtn);

        const d1 = document.createElement('details');
        d1.className = 'mgmt-details';
        d1.append(domEl('summary', '', '全局 AGENTS.md（只读预览）'), domEl('pre', 'rules-pre', info.global || '（空）'));
        const d2 = document.createElement('details');
        d2.className = 'mgmt-details';
        d2.append(domEl('summary', '', 'Antigravity CLI 适配规则'), domEl('pre', 'rules-pre', info.adapter || '（空）'));
        rulesCard.append(ta, saveRow, d1, d2);
      } else {
        rulesCard.append(domEl('div', 'popup-empty', '打开任意会话后可编辑该项目专属 AGENTS.md'));
      }
      body.append(rulesCard);

      // --- Section 2: Antigravity 2.0 Security & Permission Policy ---
      if (policyData) {
        let scope = (projectPath && policyData.hasProjectOverride) ? 'project' : 'global';
        const secCard = domEl('section', 'mgmt-section');

        function renderPolicyEditor() {
          secCard.replaceChildren();
          const activePolicy = scope === 'project'
            ? (policyData.project || policyData.global || policyData.defaults)
            : (policyData.global || policyData.defaults);

          const head = domEl('div', 'mgmt-section-head');
          const headLeft = domEl('div', '');
          headLeft.append(
            domEl('strong', 'mgmt-section-title', '安全与执行权限策略（Antigravity 2.0）'),
            domEl('small', 'mgmt-section-sub', scope === 'global'
              ? `全局配置文件：${policyData.settingsPath || '~/.gemini/antigravity-cli/settings.json'}`
              : `当前项目覆盖：${projectPath}${policyData.hasProjectOverride ? '（已启用项目独立策略）' : '（当前继承全局策略）'}`)
          );
          head.append(headLeft);

          if (projectPath) {
            const scopeSeg = domEl('div', 'mgmt-filter-pills');
            for (const [id, lbl] of [['global', '全局默认'], ['project', policyData.hasProjectOverride ? '当前项目（已覆盖）' : '当前项目']]) {
              const b = domEl('button', 'mgmt-pill' + (scope === id ? ' is-active' : ''), lbl);
              b.type = 'button';
              b.onclick = () => { scope = id; renderPolicyEditor(); };
              scopeSeg.append(b);
            }
            head.append(scopeSeg);
          }
          secCard.append(head);

          const formGrid = domEl('div', 'policy-grid');
          const makeSelectRow = (label, hint, value, opts) => {
            const row = domEl('div', 'policy-field');
            row.append(domEl('label', 'policy-label', label));
            const sel = document.createElement('select');
            sel.className = 'policy-select';
            for (const [v, t] of opts) {
              const o = document.createElement('option');
              o.value = v; o.textContent = t;
              if (v === value) o.selected = true;
              sel.append(o);
            }
            row.append(sel);
            if (hint) row.append(domEl('small', 'policy-hint', hint));
            return { row, sel };
          };

          const execField = makeSelectRow(
            '工具执行策略 (toolExecutionPolicy)',
            '决定 Agent 调用终端或修改文件时的默认审批方式',
            activePolicy.toolExecutionPolicy || 'request-review',
            [
              ['always-proceed', '始终自动执行 (always-proceed)'],
              ['proceed-in-sandbox', '沙箱内自动放行 (proceed-in-sandbox)'],
              ['request-review', '默认请求审核 (request-review)'],
              ['strict', '严格逐项确认 (strict)']
            ]
          );
          const nonWsField = makeSelectRow(
            '工作区外文件访问 (nonWorkspaceFileAccess)',
            '读写当前项目目录之外文件时的安全策略',
            activePolicy.nonWorkspaceFileAccess || 'ask',
            [
              ['allow', '允许访问 (allow)'],
              ['ask', '每次询问 (ask)'],
              ['deny', '禁止访问 (deny)']
            ]
          );
          const netField = makeSelectRow(
            '网络访问策略 (internetAccessPolicy)',
            '控制 Agent 联网检索与抓取网页的权限',
            activePolicy.internetAccessPolicy || 'allow',
            [
              ['allow', '允许联网 (allow)'],
              ['ask', '每次询问 (ask)'],
              ['deny', '离线禁止 (deny)']
            ]
          );

          const sandboxRow = domEl('div', 'policy-field is-toggle');
          const sandboxCopy = domEl('div', '');
          sandboxCopy.append(
            domEl('label', 'policy-label', '终端沙箱隔离 (terminalSandbox)'),
            domEl('small', 'policy-hint', '限制终端命令写入工作区外目录与高危系统路径')
          );
          const sandboxInput = document.createElement('input');
          sandboxInput.type = 'checkbox';
          sandboxInput.className = 'mgmt-switch';
          sandboxInput.checked = Boolean(activePolicy.terminalSandbox);
          sandboxRow.append(sandboxCopy, sandboxInput);

          formGrid.append(execField.row, nonWsField.row, netField.row, sandboxRow);

          const makeListField = (label, placeholder, arr) => {
            const row = domEl('div', 'policy-field is-full');
            row.append(domEl('label', 'policy-label', label));
            const ta = document.createElement('textarea');
            ta.className = 'policy-list-textarea';
            ta.rows = 2;
            ta.placeholder = placeholder;
            ta.value = (Array.isArray(arr) ? arr : []).join('\n');
            row.append(ta);
            return { row, ta };
          };
          const allowField = makeListField('命令白名单（每行一条前缀）', '例如：\ngit status\nnpm test', activePolicy.commandAllowlist);
          const denyField = makeListField('命令黑名单（每行一条前缀，始终拦截）', '例如：\nrm -rf /\nsudo', activePolicy.commandDenylist);
          const browserField = makeListField('浏览器域名白名单（留空表示不限）', '例如：\nlocalhost\ngithub.com', activePolicy.browserAllowlist);
          formGrid.append(allowField.row, denyField.row, browserField.row);
          secCard.append(formGrid);

          const parseLines = (v) => String(v || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          const actions = domEl('div', 'mgmt-actions-end');
          if (scope === 'project' && policyData.hasProjectOverride) {
            const clearBtn = domEl('button', 'pill-btn', '清除项目覆盖（恢复继承全局）');
            clearBtn.type = 'button';
            clearBtn.onclick = async () => {
              try {
                const res = await (await api('policy', { scope: 'project', projectPath, clearOverride: true })).json();
                policyData.hasProjectOverride = false;
                policyData.project = null;
                policyData.effective = res.effective;
                flashSettingsSaved('已恢复继承全局');
                renderPolicyEditor();
              } catch (err) { showToast(err.message, 'error'); }
            };
            actions.append(clearBtn);
          }
          const savePolicyBtn = domEl('button', 'pill-btn is-primary', scope === 'global' ? '保存全局安全策略' : '保存当前项目安全策略');
          savePolicyBtn.type = 'button';
          savePolicyBtn.onclick = async () => {
            const patch = {
              toolExecutionPolicy: execField.sel.value,
              terminalSandbox: sandboxInput.checked,
              nonWorkspaceFileAccess: nonWsField.sel.value,
              internetAccessPolicy: netField.sel.value,
              commandAllowlist: parseLines(allowField.ta.value),
              commandDenylist: parseLines(denyField.ta.value),
              browserAllowlist: parseLines(browserField.ta.value)
            };
            try {
              const res = await (await api('policy', { scope, projectPath, patch })).json();
              if (scope === 'global') policyData.global = res.global;
              else {
                policyData.hasProjectOverride = true;
                policyData.project = res.project;
              }
              policyData.effective = res.effective;
              flashSettingsSaved('安全策略已保存');
              showToast('安全策略已保存', 'success');
              renderPolicyEditor();
            } catch (err) { showToast(err.message, 'error'); }
          };
          actions.append(savePolicyBtn);
          secCard.append(actions);
        }

        renderPolicyEditor();
        body.append(secCard);
      }
    } catch (err) {
      body.textContent = '读取失败：' + err.message;
    }
    return;
  }

  if (tab === 'skills') {
    body.replaceChildren(domEl('div', 'popup-empty', '正在加载技能与命令…'));
    try {
      const skData = await (await api('skills/catalog')).json();
      cachedSkillCatalog = skData;
      const builtins = (Array.isArray(skData?.builtins) ? skData.builtins : []).map(item => ({
        ...item,
        source: 'antigravity',
        sourceLabel: '反重力官方',
        isSlashBuiltin: true
      }));
      const GPT_OFFICIAL_SKILL_FALLBACK = new Set([
        'create-statusline', 'documents', 'excel-live-control', 'imagegen',
        'openai-docs', 'pdf', 'presentations', 'review-agent',
        'skill-creator', 'skill-installer', 'spreadsheets', 'template-creator', 'visualize'
      ]);
      const skills = (Array.isArray(skData?.skills) ? skData.skills : []).map(item => {
        const src = item.source || (GPT_OFFICIAL_SKILL_FALLBACK.has(item.name) ? 'gpt' : 'personal');
        return {
          ...item,
          source: src,
          sourceLabel: item.sourceLabel || (src === 'antigravity' ? '反重力官方' : src === 'gpt' ? 'GPT官方' : '个人'),
          isSlashBuiltin: false
        };
      });

      const personalSkills = skills.filter(x => x.source === 'personal');
      const agyItems = [...builtins, ...skills.filter(x => x.source === 'antigravity')];
      const gptSkills = skills.filter(x => x.source === 'gpt');

      let filter = 'all'; // all | personal | antigravity | gpt | fav
      let query = '';
      let expandedSkill = '';
      const detailCache = new Map();

      const toolbar = domEl('div', 'mgmt-toolbar');
      const searchWrap = domEl('div', 'mgmt-search-box');
      searchWrap.append(icon('search-outline', { size: 14 }));
      const searchInp = document.createElement('input');
      searchInp.type = 'search';
      searchInp.placeholder = '搜索技能名称、来源标签或用途描述…';
      searchWrap.append(searchInp);

      const filterPills = domEl('div', 'mgmt-filter-pills');
      const contentHost = domEl('div', 'mgmt-content-host');
      toolbar.append(searchWrap, filterPills);
      body.replaceChildren(toolbar, contentHost);

      const filters = [
        ['all', `全部 (${builtins.length + skills.length})`],
        ['personal', `个人 (${personalSkills.length})`],
        ['antigravity', `反重力官方 (${agyItems.length})`],
        ['gpt', `GPT官方 (${gptSkills.length})`],
        ['fav', '收藏 ★']
      ];

      function renderFilters() {
        filterPills.replaceChildren();
        for (const [id, label] of filters) {
          const b = domEl('button', 'mgmt-pill' + (filter === id ? ' is-active' : ''), label);
          b.type = 'button';
          b.onclick = () => { filter = id; renderFilters(); renderList(); };
          filterPills.append(b);
        }
      }

      function makeSkillCard(item) {
        const isSlashBuiltin = Boolean(item.isSlashBuiltin);
        const src = item.source || 'personal';
        const srcLabel = item.sourceLabel || (src === 'antigravity' ? '反重力官方' : src === 'gpt' ? 'GPT官方' : '个人');
        const favs = new Set(prefs.favoriteSkills || []);
        const isFav = favs.has(item.name);
        const card = domEl('div', 'mgmt-card' + (item.name === 'swarm' ? ' is-swarm-highlight' : ''));
        const top = domEl('div', 'mgmt-card-top');
        const titleGroup = domEl('div', 'mgmt-card-title-group');
        if (item.name === 'swarm') titleGroup.append(createBeeSprite('coordinator', 'working', { size: 'xs' }));
        titleGroup.append(
          domEl('strong', 'mgmt-card-title', '/' + item.name + (item.displayName ? ' · ' + item.displayName : '')),
          domEl('span', `mgmt-badge is-src-${src}`, srcLabel)
        );
        if (isSlashBuiltin) {
          titleGroup.append(domEl('span', 'mgmt-badge is-builtin', '核心命令'));
        }

        const topBtns = domEl('div', 'mgmt-card-actions');
        const favBtn = domEl('button', 'mgmt-icon-btn' + (isFav ? ' is-fav' : ''), isFav ? '★' : '☆');
        favBtn.type = 'button';
        favBtn.title = isFav ? '取消收藏' : '收藏到常用快捷面板';
        favBtn.onclick = () => {
          const added = toggleFavoriteTool('skill', item.name);
          showToast(added ? `已收藏 /${item.name}` : `已取消收藏 /${item.name}`);
          renderList();
        };
        topBtns.append(favBtn);
        top.append(titleGroup, topBtns);

        const desc = domEl('p', 'mgmt-card-desc', item.description || '点击挂载到对话或直接插入输入框使用');
        const foot = domEl('div', 'mgmt-card-foot');

        if (!isSlashBuiltin) {
          const previewBtn = domEl('button', 'pill-btn', expandedSkill === item.name ? '收起说明' : '查看 SKILL.md');
          previewBtn.type = 'button';
          previewBtn.onclick = async () => {
            if (expandedSkill === item.name) {
              expandedSkill = '';
              renderList();
              return;
            }
            expandedSkill = item.name;
            if (!detailCache.has(item.name)) {
              try {
                const d = await (await api('skills/detail?name=' + encodeURIComponent(item.name))).json();
                detailCache.set(item.name, d);
              } catch (err) {
                detailCache.set(item.name, { error: err.message });
              }
            }
            renderList();
          };
          foot.append(previewBtn);
        }

        const mountBtn = domEl('button', 'pill-btn is-primary', isSlashBuiltin ? '插入到输入框' : '挂载到对话');
        mountBtn.type = 'button';
        mountBtn.onclick = () => {
          $('#settings-dialog').close();
          if (isSlashBuiltin) {
            insertComposerPrompt('/' + item.name + ' ', { replace: false });
          } else {
            mountToolToChat('skill', item.name, '/' + item.name);
            showToast(`已挂载技能 /${item.name}，直接输入你的问题即可`, 'success');
            focusComposerAtEnd({ scroll: true });
          }
        };
        foot.append(mountBtn);

        card.append(top, desc, foot);

        if (!isSlashBuiltin && expandedSkill === item.name) {
          const det = detailCache.get(item.name);
          const drawer = domEl('div', 'mgmt-preview-drawer');
          if (!det) drawer.append(domEl('div', 'popup-empty', '正在读取 SKILL.md…'));
          else if (det.error) drawer.append(domEl('div', 'popup-empty', det.error));
          else {
            drawer.append(domEl('div', 'mgmt-preview-path', det.path || ''));
            const pre = domEl('pre', 'rules-pre', det.body || det.content || '（无正文）');
            drawer.append(pre);
          }
          card.append(drawer);
        }
        return card;
      }

      function renderList() {
        contentHost.replaceChildren();
        const q = query.trim().toLowerCase();
        const favs = new Set(prefs.favoriteSkills || []);
        const matchFn = (x) => !q
          || x.name.toLowerCase().includes(q)
          || (x.displayName || '').toLowerCase().includes(q)
          || (x.description || '').toLowerCase().includes(q)
          || (x.sourceLabel || '').toLowerCase().includes(q);
        const sortFav = (arr) => [...arr].sort((a, b) => (favs.has(b.name) ? 1 : 0) - (favs.has(a.name) ? 1 : 0));

        const filterGroup = (arr, srcKey) => {
          if (filter !== 'all' && filter !== 'fav' && filter !== srcKey) return [];
          return sortFav(arr.filter(x => matchFn(x) && (filter !== 'fav' || favs.has(x.name))));
        };

        const showPersonal = filterGroup(personalSkills, 'personal');
        const showAgy = filterGroup(agyItems, 'antigravity');
        const showGpt = filterGroup(gptSkills, 'gpt');

        if (!showPersonal.length && !showAgy.length && !showGpt.length) {
          contentHost.append(domEl('div', 'popup-empty', filter === 'fav' ? '还没有收藏任何技能，点击卡片右上角 ☆ 即可收藏' : '没有匹配的技能或命令'));
          return;
        }
        const sections = [
          [showPersonal, `个人 Skills (${showPersonal.length})`],
          [showAgy, `反重力官方 · 内置命令与 Skills (${showAgy.length})`],
          [showGpt, `GPT官方 · 内置 Skills (${showGpt.length})`]
        ];
        for (const [items, heading] of sections) {
          if (!items.length) continue;
          contentHost.append(domEl('div', 'mgmt-group-label', heading));
          const g = domEl('div', 'mgmt-grid');
          for (const item of items) g.append(makeSkillCard(item));
          contentHost.append(g);
        }
      }

      searchInp.oninput = () => { query = searchInp.value; renderList(); };
      renderFilters();
      renderList();
    } catch (err) {
      body.textContent = '加载失败：' + err.message;
    }
    return;
  }

  if (tab === 'mcp') {
    body.replaceChildren(domEl('div', 'popup-empty', '正在加载本机 MCP 插件…'));
    try {
      const mcpData = await (await api('mcp/catalog')).json();
      let mcpList = Array.isArray(mcpData?.mcp) ? mcpData.mcp : [];
      cachedMcpCatalog = mcpList;

      function buildBuiltinMcps() {
        const fastOn = prefs.fastMcpEnabled !== false;
        return [
          {
            id: 'workbench_fast',
            displayName: '批处理提速插件',
            description: '零外部依赖内置 MCP，提供 batch_read_files（一次读 12 文件）、batch_search（并发多词搜索）、workspace_outline（目录+符号大纲）与 batch_edit_and_check（原子多文件修改+校验），把多轮探索合并成 1 轮。',
            source: 'antigravity',
            sourceLabel: '反重力官方',
            enabled: fastOn,
            transport: 'stdio',
            builtinType: 'workbench_fast'
          },
          {
            id: 'workbench_chats',
            displayName: '跨会话协作与历史检索',
            description: '工作台内置 MCP，支持列出/搜索/读取历史对话，并可跨会话发送消息、创建与归档对话，实现多对话协作。',
            source: 'antigravity',
            sourceLabel: '反重力官方',
            enabled: true,
            transport: 'stdio',
            builtinType: 'workbench_chats'
          }
        ];
      }

      function allMcpItems() {
        const normalizedConfigured = mcpList.map(m => ({
          ...m,
          source: m.source || 'personal',
          sourceLabel: m.sourceLabel || (m.source === 'antigravity' ? '反重力官方' : m.source === 'gpt' ? 'GPT官方' : '个人')
        }));
        return [...normalizedConfigured, ...buildBuiltinMcps()];
      }

      let filter = 'all'; // all | personal | antigravity | gpt | enabled | disabled | fav
      let query = '';

      const toolbar = domEl('div', 'mgmt-toolbar');
      const searchWrap = domEl('div', 'mgmt-search-box');
      searchWrap.append(icon('search-outline', { size: 14 }));
      const searchInp = document.createElement('input');
      searchInp.type = 'search';
      searchInp.placeholder = '搜索 MCP 中文名、ID、来源标签或功能描述…';
      searchWrap.append(searchInp);

      const filterPills = domEl('div', 'mgmt-filter-pills');
      const hintBar = domEl('div', 'mgmt-tip-banner', '已按来源自动分类为「个人」「反重力官方」「GPT官方」。可直接通过开关启停，或点击「挂载到对话」调用（也可在输入框按 @ 或点左下角「工具」）。');

      const contentHost = domEl('div', 'mgmt-content-host');
      toolbar.append(searchWrap, filterPills);
      body.replaceChildren(hintBar, toolbar, contentHost);

      function renderFilters() {
        const items = allMcpItems();
        const personalCnt = items.filter(m => m.source === 'personal').length;
        const agyCnt = items.filter(m => m.source === 'antigravity').length;
        const gptCnt = items.filter(m => m.source === 'gpt').length;
        const enabledCnt = items.filter(m => m.enabled !== false).length;
        const disabledCnt = items.length - enabledCnt;
        filterPills.replaceChildren();
        for (const [id, label] of [
          ['all', `全部 (${items.length})`],
          ['personal', `个人 (${personalCnt})`],
          ['antigravity', `反重力官方 (${agyCnt})`],
          ['gpt', `GPT官方 (${gptCnt})`],
          ['enabled', `已启用 (${enabledCnt})`],
          ['disabled', `已停用 (${disabledCnt})`],
          ['fav', '收藏 ★']
        ]) {
          const b = domEl('button', 'mgmt-pill' + (filter === id ? ' is-active' : ''), label);
          b.type = 'button';
          b.onclick = () => { filter = id; renderFilters(); renderList(); };
          filterPills.append(b);
        }
      }

      function makeMcpCard(item, favs) {
        const enabled = item.enabled !== false;
        const isFav = favs.has(item.id);
        const src = item.source || 'personal';
        const srcLabel = item.sourceLabel || (src === 'antigravity' ? '反重力官方' : src === 'gpt' ? 'GPT官方' : '个人');
        const isBuiltin = Boolean(item.builtinType);
        const card = domEl('div', 'mgmt-card' + (isBuiltin ? ' is-builtin-fast' : '') + (enabled ? '' : ' is-disabled'));

        const top = domEl('div', 'mgmt-card-top');
        const titleGroup = domEl('div', 'mgmt-card-title-group');
        titleGroup.append(
          domEl('strong', 'mgmt-card-title', item.displayName || item.id),
          domEl('span', `mgmt-badge is-src-${src}`, srcLabel),
          domEl('span', 'mgmt-badge ' + (enabled ? 'is-ok' : 'is-muted'), isBuiltin ? (enabled ? '已自动挂载' : '已关闭') : (enabled ? '已启用' : '已停用')),
          domEl('span', 'mgmt-badge is-transport', (item.transport || 'stdio').toUpperCase())
        );

        const controls = domEl('div', 'mgmt-card-actions');
        if (!isBuiltin) {
          const favBtn = domEl('button', 'mgmt-icon-btn' + (isFav ? ' is-fav' : ''), isFav ? '★' : '☆');
          favBtn.type = 'button';
          favBtn.title = isFav ? '取消收藏' : '收藏到常用工具';
          favBtn.onclick = () => {
            const added = toggleFavoriteTool('mcp', item.id);
            showToast(added ? `已收藏 ${item.displayName || item.id}` : `已取消收藏 ${item.displayName || item.id}`);
            renderList();
          };
          controls.append(favBtn);
        }

        if (item.builtinType === 'workbench_fast') {
          const fastSw = document.createElement('input');
          fastSw.type = 'checkbox';
          fastSw.className = 'mgmt-switch';
          fastSw.checked = enabled;
          fastSw.title = '开启后新会话将自动挂载批处理读/搜/改/验工具';
          fastSw.onchange = () => {
            void savePreferences({ fastMcpEnabled: fastSw.checked });
            showToast(fastSw.checked ? '已开启批处理加速 MCP（新会话生效）' : '已关闭批处理加速 MCP（新会话生效）', 'success');
            renderFilters();
            renderList();
          };
          controls.append(fastSw);
        } else if (!isBuiltin) {
          const sw = document.createElement('input');
          sw.type = 'checkbox';
          sw.className = 'mgmt-switch';
          sw.checked = enabled;
          sw.title = enabled ? '停用此 MCP 服务器' : '启用此 MCP 服务器';
          sw.onchange = async () => {
            sw.disabled = true;
            try {
              const res = await (await api('mcp/toggle', { id: item.id, enabled: sw.checked })).json();
              mcpList = Array.isArray(res.mcp) ? res.mcp : mcpList;
              cachedMcpCatalog = mcpList;
              refs.invalidateMcp();
              flashSettingsSaved(sw.checked ? '已启用' : '已停用');
              showToast(`${item.displayName || item.id} 已${sw.checked ? '启用' : '停用'}（新会话或重连后生效）`, 'success');
              renderFilters();
              renderList();
            } catch (err) {
              sw.checked = !sw.checked;
              showToast(err.message, 'error');
            } finally {
              sw.disabled = false;
            }
          };
          controls.append(sw);
        }

        top.append(titleGroup, controls);

        const idLine = domEl('code', 'mcp-card-id', item.id);
        const desc = domEl('p', 'mgmt-card-desc', item.description || '本地 MCP 工具服务');
        card.append(top, idLine, desc);

        if (!isBuiltin) {
          const foot = domEl('div', 'mgmt-card-foot');
          const mountBtn = domEl('button', 'pill-btn is-primary', '挂载到对话');
          mountBtn.type = 'button';
          mountBtn.disabled = !enabled;
          mountBtn.onclick = () => {
            $('#settings-dialog').close();
            mountToolToChat('mcp', item.id, item.displayName || item.id);
            showToast(`已挂载 MCP：${item.displayName || item.id}，直接发消息即可调用`, 'success');
            focusComposerAtEnd({ scroll: true });
          };
          foot.append(mountBtn);
          card.append(foot);
        }

        return card;
      }

      function renderList() {
        contentHost.replaceChildren();
        const q = query.trim().toLowerCase();
        const favs = new Set(prefs.favoriteMcps || []);
        const filtered = allMcpItems()
          .filter(m => {
            if (filter === 'personal' && m.source !== 'personal') return false;
            if (filter === 'antigravity' && m.source !== 'antigravity') return false;
            if (filter === 'gpt' && m.source !== 'gpt') return false;
            if (filter === 'enabled' && m.enabled === false) return false;
            if (filter === 'disabled' && m.enabled !== false) return false;
            if (filter === 'fav' && !favs.has(m.id)) return false;
            if (!q) return true;
            return m.id.toLowerCase().includes(q)
              || (m.displayName || '').toLowerCase().includes(q)
              || (m.description || '').toLowerCase().includes(q)
              || (m.sourceLabel || '').toLowerCase().includes(q);
          })
          .sort((a, b) => (favs.has(b.id) ? 1 : 0) - (favs.has(a.id) ? 1 : 0));

        if (!filtered.length) {
          contentHost.append(domEl('div', 'popup-empty', filter === 'fav' ? '还没有收藏任何 MCP 插件，点击 ☆ 即可置顶' : '没有匹配的 MCP 插件'));
          return;
        }

        const groups = [
          ['personal', '个人 MCP 插件'],
          ['antigravity', '反重力官方 · 内置 MCP'],
          ['gpt', 'GPT官方 · 内置 MCP']
        ];
        for (const [srcKey, label] of groups) {
          const items = filtered.filter(m => m.source === srcKey);
          if (!items.length) continue;
          contentHost.append(domEl('div', 'mgmt-group-label', `${label} (${items.length})`));
          const grid = domEl('div', 'mgmt-grid');
          for (const item of items) grid.append(makeMcpCard(item, favs));
          contentHost.append(grid);
        }
      }

      searchInp.oninput = () => { query = searchInp.value; renderList(); };
      renderFilters();
      renderList();
    } catch (err) {
      body.textContent = '加载失败：' + err.message;
    }
    return;
  }

  if (tab === 'automations') {
    body.replaceChildren(domEl('div', 'popup-empty', '正在加载定时任务…'));
    try {
      let list = (await (await api('automations')).json()).automations || [];
      let editing = null; // null | { id?, name, cron, timezone, prompt, enabled, reuseConversation }

      const host = domEl('div', 'mgmt-content-host');
      body.replaceChildren(host);

      const PRESETS = [
        { label: '每小时', cron: '0 * * * *' },
        { label: '每天 09:00', cron: '0 9 * * *' },
        { label: '工作日 09:00', cron: '0 9 * * 1-5' },
        { label: '每周一 09:00', cron: '0 9 * * 1' }
      ];

      function renderAutoView() {
        host.replaceChildren();
        const head = domEl('div', 'mgmt-section-head');
        const left = domEl('div', '');
        left.append(
          domEl('strong', 'mgmt-section-title', `定时任务 / 自动化 (${list.length})`),
          domEl('small', 'mgmt-section-sub', '与 Antigravity 原生 ~/.gemini/config/sidecars 同步，按 Cron 计划自动触发 Agent 任务')
        );
        const newBtn = domEl('button', 'pill-btn is-primary', editing ? '收起表单' : '+ 新建定时任务');
        newBtn.type = 'button';
        newBtn.onclick = () => {
          editing = editing ? null : { name: '', cron: '0 9 * * *', timezone: 'Asia/Shanghai', prompt: '', enabled: true, reuseConversation: false };
          renderAutoView();
        };
        head.append(left, newBtn);
        host.append(head);

        if (editing) {
          const form = domEl('form', 'auto-form');
          const row1 = domEl('div', 'auto-form-grid');
          const nameWrap = domEl('div', 'policy-field');
          nameWrap.append(domEl('label', 'policy-label', '任务名称'));
          const nameInp = document.createElement('input');
          nameInp.className = 'policy-select';
          nameInp.required = true;
          nameInp.placeholder = '例如：每日舆情汇总、每周代码巡检';
          nameInp.value = editing.name || '';
          nameWrap.append(nameInp);

          const cronWrap = domEl('div', 'policy-field');
          cronWrap.append(domEl('label', 'policy-label', 'Cron 表达式（分 时 日 月 周）'));
          const cronInp = document.createElement('input');
          cronInp.className = 'policy-select';
          cronInp.required = true;
          cronInp.placeholder = '0 9 * * *';
          cronInp.value = editing.cron || '0 9 * * *';
          const presetRow = domEl('div', 'auto-presets');
          for (const p of PRESETS) {
            const pb = domEl('button', 'mgmt-pill', p.label);
            pb.type = 'button';
            pb.onclick = () => { cronInp.value = p.cron; };
            presetRow.append(pb);
          }
          cronWrap.append(cronInp, presetRow);
          row1.append(nameWrap, cronWrap);

          const promptWrap = domEl('div', 'policy-field is-full');
          promptWrap.append(domEl('label', 'policy-label', '触发时执行的指令 Prompt'));
          const promptTa = document.createElement('textarea');
          promptTa.className = 'rules-textarea';
          promptTa.rows = 4;
          promptTa.required = true;
          promptTa.placeholder = '填写定时触发时交给 Antigravity 执行的完整指令…';
          promptTa.value = editing.prompt || '';
          promptWrap.append(promptTa);

          const optRow = domEl('div', 'auto-opt-row');
          const reuseLbl = domEl('label', 'auto-check-label');
          const reuseCb = document.createElement('input');
          reuseCb.type = 'checkbox';
          reuseCb.checked = Boolean(editing.reuseConversation);
          reuseLbl.append(reuseCb, document.createTextNode('复用同一会话继续执行 (--reuse-conversation)'));

          const btnGroup = domEl('div', 'mgmt-actions-end');
          const cancelBtn = domEl('button', 'pill-btn', '取消');
          cancelBtn.type = 'button';
          cancelBtn.onclick = () => { editing = null; renderAutoView(); };
          const saveBtn = domEl('button', 'pill-btn is-primary', editing.id ? '保存修改' : '创建定时任务');
          saveBtn.type = 'submit';
          btnGroup.append(cancelBtn, saveBtn);
          optRow.append(reuseLbl, btnGroup);

          form.append(row1, promptWrap, optRow);
          form.onsubmit = async (e) => {
            e.preventDefault();
            saveBtn.disabled = true;
            try {
              const res = await (await api('automations', {
                ...(editing.id ? { id: editing.id } : {}),
                name: nameInp.value.trim(),
                cron: cronInp.value.trim(),
                timezone: editing.timezone || 'Asia/Shanghai',
                prompt: promptTa.value.trim(),
                enabled: editing.enabled !== false,
                reuseConversation: reuseCb.checked
              })).json();
              list = res.automations || list;
              editing = null;
              flashSettingsSaved('定时任务已保存');
              showToast('定时任务已保存到 sidecars', 'success');
              renderAutoView();
            } catch (err) {
              showToast(err.message, 'error');
            } finally {
              saveBtn.disabled = false;
            }
          };
          host.append(form);
        }

        if (!list.length) {
          host.append(domEl('div', 'popup-empty', '暂无定时任务。点击右上角「+ 新建定时任务」创建每日汇总、巡检或自动追踪任务。'));
          return;
        }

        const grid = domEl('div', 'mgmt-grid is-single');
        for (const item of list) {
          const card = domEl('div', 'mgmt-card' + (item.enabled ? '' : ' is-disabled'));
          const top = domEl('div', 'mgmt-card-top');
          const titleGroup = domEl('div', 'mgmt-card-title-group');
          titleGroup.append(
            domEl('strong', 'mgmt-card-title', item.name || item.id),
            domEl('span', 'mgmt-badge ' + (item.enabled ? 'is-ok' : 'is-muted'), item.enabled ? '运行中' : '已暂停'),
            domEl('span', 'mgmt-badge is-transport', item.cronLabel || item.cron)
          );

          const sw = document.createElement('input');
          sw.type = 'checkbox';
          sw.className = 'mgmt-switch';
          sw.checked = Boolean(item.enabled);
          sw.onchange = async () => {
            sw.disabled = true;
            try {
              const res = await (await api(`automations/${encodeURIComponent(item.id)}/toggle`, { enabled: sw.checked })).json();
              list = res.automations || list;
              flashSettingsSaved(sw.checked ? '已开启' : '已暂停');
              renderAutoView();
            } catch (err) {
              sw.checked = !sw.checked;
              showToast(err.message, 'error');
            } finally {
              sw.disabled = false;
            }
          };
          top.append(titleGroup, sw);

          const meta = domEl('div', 'auto-meta', `Cron: ${item.cron} · 时区: ${item.timezone || 'Asia/Shanghai'}${item.reuseConversation ? ' · 复用会话' : ' · 每次新建会话'}`);
          const promptEl = domEl('p', 'mgmt-card-desc', item.prompt || '（无指令）');

          const foot = domEl('div', 'mgmt-card-foot');
          const runBtn = domEl('button', 'pill-btn is-primary', '在当前对话试跑');
          runBtn.type = 'button';
          runBtn.onclick = () => {
            $('#settings-dialog').close();
            if (item.prompt) {
              insertComposerPrompt(item.prompt, { replace: true });
              showToast(`已填入定时任务「${item.name || item.id}」的指令，按 Enter 立即运行`, 'success');
            }
          };
          const editBtn = domEl('button', 'pill-btn', '编辑');
          editBtn.type = 'button';
          editBtn.onclick = () => { editing = { ...item }; renderAutoView(); };
          const delBtn = domEl('button', 'pill-btn is-danger', '删除');
          delBtn.type = 'button';
          delBtn.onclick = async () => {
            try {
              const res = await (await api('automations/' + encodeURIComponent(item.id), undefined, 'DELETE')).json();
              list = res.automations || [];
              showToast('已删除定时任务', 'success');
              renderAutoView();
            } catch (err) { showToast(err.message, 'error'); }
          };
          foot.append(runBtn, editBtn, delBtn);

          card.append(top, meta, promptEl, foot);
          grid.append(card);
        }
        host.append(grid);
      }

      renderAutoView();
    } catch (err) {
      body.textContent = '加载失败：' + err.message;
    }
    return;
  }

  if (tab === 'quota') {
    const q = accountQuota;
    const summary = domEl('div', 'setting-row');
    const infoBox = domEl('div', 'setting-info');
    const updatedDesc = q?.refreshing
      ? '正在通过 agy CLI 实时同步账户额度…'
      : q?.fetchedAt
        ? `上次同步：${new Date(q.fetchedAt).toLocaleString()}（${formatQuotaRelativeUpdated(q.fetchedAt)}）`
        : '尚未获取账户额度快照';
    infoBox.append(
      domEl('strong', '', '当前账户额度与 AI Credits'),
      domEl('small', '', updatedDesc)
    );
    const btnGroup = domEl('div', 'quota-settings-actions');
    const rfBtn = domEl('button', 'pill-btn is-primary', q?.refreshing ? '刷新中…' : '立即刷新');
    rfBtn.type = 'button';
    rfBtn.disabled = Boolean(q?.refreshing);
    rfBtn.onclick = () => void triggerQuotaRefresh({ force: false, includeCredits: true });
    const loginBtn = domEl('button', 'pill-btn', '终端登录 / 切换账号');
    loginBtn.type = 'button';
    loginBtn.onclick = () => void openCliInTerminal(undefined, { login: true });
    btnGroup.append(rfBtn, loginBtn);
    summary.append(infoBox, btnGroup);
    body.append(summary);

    body.append(
      settingSegmentedRow('自动刷新额度', '开启后在打开工作台及对话结束后自动静默同步，0 Token 消耗', [
        { label: '自动刷新', val: true },
        { label: '仅手动刷新', val: false }
      ], prefs.quotaAutoRefresh !== false, val => void savePreferences({ quotaAutoRefresh: val }))
    );

    if (q?.error) {
      const errBanner = domEl('div', 'quota-error-banner' + (q.errorKind === 'auth' ? ' is-auth' : ''));
      const errRow = domEl('div', 'quota-error-row');
      errRow.append(icon('warning-triangle-outline', { size: 15 }), domEl('span', '', q.error));
      errBanner.append(errRow);
      body.append(errBanner);
    }

    const groups = orderedQuotaGroups(q);
    const activeGroupId = getActiveQuotaGroupId();
    if (!groups.length) {
      body.append(domEl('div', 'popup-empty', q?.refreshing ? '正在获取实时额度，请稍候…' : '暂无缓存额度，请点击上方「立即刷新」。'));
    } else {
      const grid = domEl('div', 'quota-settings-grid');
      for (const group of groups) {
        const card = domEl('div', 'quota-settings-card' + (group.id === activeGroupId ? ' is-active' : ''));
        const gHead = domEl('div', 'quota-group-head');
        gHead.append(domEl('strong', 'quota-group-name', group.label || group.name));
        if (group.id === activeGroupId) gHead.append(domEl('span', 'quota-active-badge', '当前模型组'));
        card.append(gHead);
        for (const b of group.buckets || []) {
          card.append(buildQuotaBucketNode(b));
        }
        if (group.models?.length) {
          card.append(domEl('div', 'quota-settings-models', '包含模型：' + group.models.join('、')));
        }
        grid.append(card);
      }
      body.append(grid);
    }

    const creditRow = domEl('div', 'setting-row');
    const cInfo = domEl('div', 'setting-info');
    const cVal = q?.credits && Number.isFinite(q.credits.remaining)
      ? `${q.credits.remaining.toLocaleString()} Credits`
      : '尚未获取（点击上方「立即刷新」同步）';
    cInfo.append(
      domEl('strong', '', `AI Credits 余额：${cVal}`),
      domEl('small', '', '当标准订阅额度耗尽且开启 Credits 回退时将使用此处余额。')
    );
    creditRow.append(cInfo);
    if (q?.credits?.upgradeUri) {
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'pill-btn';
      upBtn.append(document.createTextNode('升级 / 购买 Credits '), icon('right-up-outline', { size: 12 }));
      upBtn.onclick = () => void openExternalUrl(q.credits.upgradeUri);
      creditRow.append(upBtn);
    }
    body.append(creditRow);

    if (geminiBridgeState?.installed) {
      body.append(buildGeminiBridgeQuotaCard({ compact: false }));
    }

    const ruleNote = domEl('div', 'quota-rule-note');
    ruleNote.append(
      domEl('strong', '', '配额机制说明'),
      domEl('p', '', '同一模型分组内的所有模型共享「5 小时滚动额度」与「每周额度」，消耗量与任务复杂度及 Token 成本成正比；使用更轻量模型或及时压缩上下文可显著延长额度。')
    );
    if (q?.description) {
      ruleNote.append(domEl('small', '', q.description));
    }
    body.append(ruleNote);

    // Local Read-Only Visual Usage Analytics (0 Token Cost)
    const analyticsCard = domEl('section', 'mgmt-section analytics-section');
    const anaHead = domEl('div', 'mgmt-section-head');
    anaHead.append(
      domEl('strong', 'mgmt-section-title', '本地用量统计与活跃热力图（近 13 周）'),
      domEl('small', 'mgmt-section-sub', '纯本地 SQLite 只读聚合，0 额度消耗')
    );
    const anaBody = domEl('div', 'analytics-body');
    anaBody.append(domEl('div', 'popup-empty', '正在统计本地对话数据…'));
    analyticsCard.append(anaHead, anaBody);
    body.append(analyticsCard);

    void api('analytics/usage?days=91', undefined, 'GET', { silentError: true, skipBreadcrumb: true })
      .then(r => r.json())
      .then((ana) => {
        if (activeSettingsTab !== 'quota' || !anaBody.isConnected) return;
        anaBody.replaceChildren();
        const s = ana?.summary || {};
        const kpis = domEl('div', 'data-stats-strip');
        for (const [val, lbl] of [
          [String(s.totalChats || 0), '总对话数'],
          [String(s.recentTurns30d || 0), '近 30 天提问'],
          [s.avgDurationMs ? formatDuration(s.avgDurationMs) : '-', '平均单轮耗时'],
          [formatCompactTokens(s.totalEstimatedTokens || 0), '累计估算 Token']
        ]) {
          const cell = domEl('div', 'data-stat-cell');
          cell.append(domEl('span', 'data-stat-val', val), domEl('span', 'data-stat-lbl', lbl));
          kpis.append(cell);
        }
        anaBody.append(kpis);

        // 13-week SVG Heatmap (pure createElementNS, zero innerHTML)
        const hm = Array.isArray(ana?.heatmap) ? ana.heatmap : [];
        if (hm.length) {
          const hmWrap = domEl('div', 'ana-heatmap-wrap');
          const SVG_NS = 'http://www.w3.org/2000/svg';
          const cols = Math.ceil(hm.length / 7);
          const cellSize = 13;
          const gap = 3;
          const svgW = cols * (cellSize + gap) + 4;
          const svgH = 7 * (cellSize + gap) + 4;
          const svg = document.createElementNS(SVG_NS, 'svg');
          svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
          svg.setAttribute('class', 'ana-heatmap-svg');
          hm.forEach((day, idx) => {
            const col = Math.floor(idx / 7);
            const row = idx % 7;
            const rect = document.createElementNS(SVG_NS, 'rect');
            rect.setAttribute('x', String(2 + col * (cellSize + gap)));
            rect.setAttribute('y', String(2 + row * (cellSize + gap)));
            rect.setAttribute('width', String(cellSize));
            rect.setAttribute('height', String(cellSize));
            rect.setAttribute('rx', '3');
            rect.setAttribute('class', `ana-hm-cell is-l${day.level || 0}`);
            const titleEl = document.createElementNS(SVG_NS, 'title');
            titleEl.textContent = `${day.date} · ${day.turns || 0} 轮提问 / ${day.messages || 0} 条消息`;
            rect.append(titleEl);
            svg.append(rect);
          });
          const hmFoot = domEl('div', 'ana-heatmap-foot');
          hmFoot.append(domEl('span', '', hm[0]?.date || ''), domEl('span', '', '少 □ ▤ ▦ ■ 多'), domEl('span', '', hm.at(-1)?.date || '今天'));
          hmWrap.append(svg, hmFoot);
          anaBody.append(hmWrap);
        }

        // Model distribution & Top Projects side-by-side
        const split = domEl('div', 'ana-split');
        if (ana?.models?.length) {
          const mBox = domEl('div', 'ana-subcard');
          mBox.append(domEl('div', 'ana-subcard-title', '模型使用分布'));
          for (const m of ana.models.slice(0, 6)) {
            const row = domEl('div', 'ana-bar-row');
            const top = domEl('div', 'ana-bar-head');
            top.append(
              domEl('span', 'ana-bar-name', m.name),
              domEl('span', 'ana-bar-meta', `${m.turns} 轮 · ${m.avgDurationMs ? formatDuration(m.avgDurationMs) : '-'} (${m.sharePct}%)`)
            );
            const track = domEl('div', 'ana-bar-track');
            const fill = domEl('div', 'ana-bar-fill');
            fill.style.width = Math.max(4, m.sharePct || 0) + '%';
            track.append(fill);
            row.append(top, track);
            mBox.append(row);
          }
          split.append(mBox);
        }

        if (ana?.projects?.length) {
          const pBox = domEl('div', 'ana-subcard');
          pBox.append(domEl('div', 'ana-subcard-title', '最活跃项目分区'));
          const maxProjTurns = Math.max(1, ...ana.projects.map(p => p.turns || 0));
          for (const p of ana.projects) {
            const row = domEl('div', 'ana-bar-row');
            const top = domEl('div', 'ana-bar-head');
            top.append(
              domEl('span', 'ana-bar-name', p.label),
              domEl('span', 'ana-bar-meta', `${p.turns} 轮 · ${p.chats} 对话`)
            );
            const track = domEl('div', 'ana-bar-track');
            const fill = domEl('div', 'ana-bar-fill is-project');
            fill.style.width = Math.max(4, Math.round(((p.turns || 0) / maxProjTurns) * 100)) + '%';
            track.append(fill);
            row.append(top, track);
            pBox.append(row);
          }
          split.append(pBox);
        }
        if (split.hasChildNodes()) anaBody.append(split);
      })
      .catch(() => {
        if (anaBody.isConnected) anaBody.replaceChildren(domEl('div', 'popup-empty', '暂时无法加载本地统计'));
      });
    return;
  }

  if (tab === 'diagnostics') {
    await errorCenter.renderDiagnosticsTab(body);
  }
}

let settingsSavedTimer = 0;
function flashSettingsSaved(text = '已自动保存') {
  const badge = $('#settings-saved-badge');
  if (!badge) return;
  badge.replaceChildren(icon('check-outline', { size: 12 }), document.createTextNode(text));
  badge.classList.add('is-visible');
  clearTimeout(settingsSavedTimer);
  settingsSavedTimer = setTimeout(() => {
    badge.replaceChildren(icon('check-outline', { size: 12 }), document.createTextNode('已自动保存'));
  }, 1600);
}

function positionSegmentedThumb(seg, animate = true) {
  const thumb = seg.querySelector('.segmented-thumb');
  const active = seg.querySelector('button[aria-pressed="true"]');
  if (!thumb || !active) return;
  const w = active.offsetWidth;
  if (!w) return;
  if (!animate) seg.classList.add('no-anim');
  thumb.style.transform = `translateX(${active.offsetLeft}px)`;
  thumb.style.width = `${w}px`;
  seg.classList.add('is-ready');
  if (!animate) {
    void thumb.offsetWidth;
    seg.classList.remove('no-anim');
  }
}

function syncAllSegmentedThumbs(animate = false) {
  for (const seg of $('#settings-body')?.querySelectorAll('.segmented-control') || []) {
    positionSegmentedThumb(seg, animate);
  }
}

function createInfoHint(detailText) {
  return uiInfoHint(detailText);
}

function createSettingLabel(title, detailText) {
  const info = document.createElement('div');
  info.className = 'setting-info';
  const st = document.createElement('strong');
  st.textContent = title;
  info.append(st);
  const sub = String(detailText || '').trim();
  if (sub) {
    const sm = document.createElement('small');
    sm.textContent = sub;
    info.append(sm);
  }
  return info;
}

function settingSegmentedRow(title, subtitle, items, currentVal, onSelect) {
  const row = document.createElement('div');
  row.className = 'setting-row';
  const info = createSettingLabel(title, subtitle);

  const seg = document.createElement('div');
  seg.className = 'segmented-control';
  const thumb = domEl('span', 'segmented-thumb');
  thumb.setAttribute('aria-hidden', 'true');
  seg.append(thumb);
  for (const item of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = item.label;
    b.setAttribute('aria-pressed', String(item.val === currentVal));
    b.onclick = () => {
      for (const btn of seg.querySelectorAll('button')) {
        btn.setAttribute('aria-pressed', String(btn === b));
      }
      positionSegmentedThumb(seg, true);
      onSelect(item.val);
    };
    seg.append(b);
  }
  row.append(info, seg);
  requestAnimationFrame(() => positionSegmentedThumb(seg, false));
  return row;
}

// --- Global Keyboard Shortcuts ---
document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey && (e.key === 'r' || e.key === 'R')) {
    e.preventDefault();
    flushAllDirtyDrafts({ keepalive: true });
    window.location.reload();
    return;
  }
  if (e.key === 'Escape') {
    if (e.isComposing || e.keyCode === 229) return;
    if (voice.isActive()) { e.preventDefault(); void voice.cancel(); return; }
    if (openPopovers.size) {
      for (const pop of openPopovers) {
        if (typeof pop._onEscape === 'function' && pop._onEscape()) {
          e.preventDefault();
          return;
        }
      }
      closePopovers();
      return;
    }
    if (editingQueueId) { clearQueueEditState(); renderQueueDock(true); return; }
    const qDock = $('#question-dock');
    const activeQ = chat ? jobs.get(chat.id)?.question : null;
    if (qDock && !qDock.hidden && activeQ && document.activeElement && qDock.contains(document.activeElement)) {
      const draft = getQuestionDraft(activeQ);
      if (!draft.minimized) {
        draft.minimized = true;
        renderQuestionDock(true);
        return;
      }
    }
    if (running && chat && document.activeElement === $('#input') && !$('#input').value.trim()) {
      void cancelRunningTurn();
    }
    return;
  }
  const activeTag = document.activeElement?.tagName;
  if (!mod && !e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key) &&
      activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && !document.activeElement?.isContentEditable) {
    const qDock = $('#question-dock');
    const activeQ = chat ? jobs.get(chat.id)?.question : null;
    if (qDock && !qDock.hidden && activeQ && !$('#settings-dialog')?.open) {
      const draft = getQuestionDraft(activeQ);
      if (!draft.minimized && !draft.submitting) {
        const curQ = (activeQ.questions || [])[draft.index];
        const numIdx = Number(e.key) - 1;
        if (curQ && numIdx >= 0 && numIdx < curQ.options.length) {
          e.preventDefault();
          qDock.querySelectorAll('.q-option-btn')[numIdx]?.click();
          return;
        }
        if (curQ && curQ.allowOther && numIdx === curQ.options.length) {
          e.preventDefault();
          qDock.querySelector('.q-custom-input')?.focus();
          return;
        }
      }
    }
  }
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === 'n') { e.preventDefault(); void createChat(); }
  else if (k === 'b') { e.preventDefault(); toggleSidebar(); }
  else if (k === '\\' || e.key === '.') { e.preventDefault(); rightbar.toggle(); }
  else if (k === 'k') { e.preventDefault(); if (sidebarCollapsed) toggleSidebar(false); openSearch(); }
  else if (k === ',') { e.preventDefault(); void openSettings('general'); }
});

// --- Bootstrap ---
(async function boot() {
  applyFrameLayout(false);
  try {
    const [prefRes, chatRes] = await Promise.all([
      api('preferences').then(r => r.json()).catch(() => ({ preferences: {} })),
      api('chats').then(r => r.json())
    ]);
    prefs = { ...DEFAULT_PREFS, ...(prefRes.preferences || {}) };
    hydrateLayoutFromPrefs();
    applyFrameLayout(false);
    chats = chatRes.chats || [];
    workspaces = chatRes.workspaces || [];
    localWorkspace = chatRes.localWorkspace || '';
    mediaKey = chatRes.mediaKey || '';
    applyPreferences();
    connectSSE();
    void voice.init();
    void loadInitialQuota();
    void loadInitialGeminiBridge();

    for (const c of chats) {
      if (c.working) jobs.set(c.id, {});
    }
    if (jobs.size) scheduleSafetyPoll();
    notifyHostStatus();

    const first = chats.find(c => !c.archived && !isBlankDiscardableNewChat(c));
    if (first) await openChatItem(first);
    else await createChat();
  } catch (err) {
    status(err.message, true);
  } finally {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'workbench-ready' }, '*');
    }
  }
})();
