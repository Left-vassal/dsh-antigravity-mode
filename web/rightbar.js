import { icon } from './icons.js';
import { highlightCode, renderMarkdown } from './markdown.js';
import { createSwarmView } from './swarm-view.js';
import { createParkingView, createVehicleSprite } from './parking-view.js';
import { domEl, uiBadge } from './ui-kit.js';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return (bytes || 0) + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function parseDelimitedTable(text, ext) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  let delim = ',';
  if (ext === 'tsv') delim = '\t';
  else if (firstLine.includes('\t') && !firstLine.includes(',')) delim = '\t';
  else if (firstLine.includes(';') && !firstLine.includes(',')) delim = ';';

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  while (rows.length && rows[rows.length - 1].every(c => !c.trim())) rows.pop();
  if (!rows.length) return { headers: [], rows: [], delim };
  const headers = rows[0].map((h, idx) => (h.trim() || `列 ${idx + 1}`));
  const colCount = Math.max(headers.length, ...rows.slice(1, 50).map(r => r.length));
  while (headers.length < colCount) headers.push(`列 ${headers.length + 1}`);
  const dataRows = rows.slice(1).map((r) => {
    const out = r.slice(0, colCount);
    while (out.length < colCount) out.push('');
    return out;
  });
  return { headers, rows: dataRows, delim };
}

function renderCsvPreview(container, content, ext, state, { onCopyText }) {
  const parsed = parseDelimitedTable(content, ext);
  const wrap = document.createElement('div');
  wrap.className = 'rb-rich-wrap';

  const bar = document.createElement('div');
  bar.className = 'rb-rich-toolbar';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'rb-rich-search';
  searchInput.placeholder = '筛选行内容…';
  searchInput.value = state.csvQuery || '';

  const meta = document.createElement('span');
  meta.className = 'rb-rich-meta';

  bar.append(searchInput, meta);

  const tableScroll = document.createElement('div');
  tableScroll.className = 'rb-csv-scroll';

  const renderTable = () => {
    tableScroll.replaceChildren();
    const q = (state.csvQuery || '').trim().toLowerCase();
    let filtered = q
      ? parsed.rows.filter(r => r.some(c => String(c).toLowerCase().includes(q)))
      : parsed.rows.slice();

    if (Number.isInteger(state.csvSortCol) && state.csvSortCol >= 0) {
      const col = state.csvSortCol;
      const dir = state.csvSortDir === 'desc' ? -1 : 1;
      filtered.sort((a, b) => {
        const av = String(a[col] ?? '').trim();
        const bv = String(b[col] ?? '').trim();
        const an = Number(av.replace(/,/g, ''));
        const bn = Number(bv.replace(/,/g, ''));
        if (av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)) {
          return (an - bn) * dir;
        }
        return av.localeCompare(bv, 'zh-CN', { numeric: true, sensitivity: 'base' }) * dir;
      });
    }

    const MAX_DISPLAY = 1000;
    const shown = filtered.slice(0, MAX_DISPLAY);
    meta.textContent = q
      ? `匹配 ${filtered.length} / ${parsed.rows.length} 行 · ${parsed.headers.length} 列`
      : `共 ${parsed.rows.length} 行 · ${parsed.headers.length} 列` + (filtered.length > MAX_DISPLAY ? `（仅显示前 ${MAX_DISPLAY} 行）` : '');

    if (!parsed.headers.length) {
      const empty = document.createElement('p');
      empty.className = 'rb-empty';
      empty.textContent = '空表格文件';
      tableScroll.append(empty);
      return;
    }

    const table = document.createElement('table');
    table.className = 'rb-csv-table';
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');

    const idxTh = document.createElement('th');
    idxTh.className = 'rb-csv-idx';
    idxTh.textContent = '#';
    trHead.append(idxTh);

    parsed.headers.forEach((h, colIdx) => {
      const th = document.createElement('th');
      th.className = 'rb-csv-th' + (state.csvSortCol === colIdx ? ' is-sorted' : '');
      th.title = '点击按此列排序';
      const arrow = state.csvSortCol === colIdx ? (state.csvSortDir === 'desc' ? ' ↓' : ' ↑') : '';
      th.textContent = h + arrow;
      th.onclick = () => {
        if (state.csvSortCol === colIdx) {
          state.csvSortDir = state.csvSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.csvSortCol = colIdx;
          state.csvSortDir = 'asc';
        }
        renderTable();
      };
      trHead.append(th);
    });
    thead.append(trHead);

    const tbody = document.createElement('tbody');
    shown.forEach((r, rowIdx) => {
      const tr = document.createElement('tr');
      const idxTd = document.createElement('td');
      idxTd.className = 'rb-csv-idx';
      idxTd.textContent = String(rowIdx + 1);
      tr.append(idxTd);
      r.forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        td.title = val ? val + '（点击复制单元格）' : '';
        td.onclick = () => {
          if (val) onCopyText?.(val, '已复制单元格内容');
        };
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(thead, tbody);
    tableScroll.append(table);
  };

  searchInput.oninput = () => {
    state.csvQuery = searchInput.value;
    clearTimeout(state._csvSearchTimer);
    state._csvSearchTimer = setTimeout(() => renderTable(), 110);
  };

  renderTable();
  wrap.append(bar, tableScroll);
  container.append(wrap);
}

function renderJsonTreePreview(container, parsedValue, state, { onCopyText }) {
  const wrap = document.createElement('div');
  wrap.className = 'rb-rich-wrap';

  const bar = document.createElement('div');
  bar.className = 'rb-rich-toolbar';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'rb-rich-search';
  searchInput.placeholder = '搜索键名或值…';
  searchInput.value = state.jsonQuery || '';

  const expandAllBtn = document.createElement('button');
  expandAllBtn.type = 'button';
  expandAllBtn.className = 'rb-pill-btn';
  expandAllBtn.textContent = '展开';

  const collapseAllBtn = document.createElement('button');
  collapseAllBtn.type = 'button';
  collapseAllBtn.className = 'rb-pill-btn';
  collapseAllBtn.textContent = '折叠';

  bar.append(searchInput, expandAllBtn, collapseAllBtn);

  const treeScroll = document.createElement('div');
  treeScroll.className = 'rb-json-scroll';

  const matchesQuery = (key, val, q) => {
    if (!q) return true;
    if (key !== null && String(key).toLowerCase().includes(q)) return true;
    if (val === null || typeof val !== 'object') {
      return String(val).toLowerCase().includes(q);
    }
    if (Array.isArray(val)) return val.some((v, idx) => matchesQuery(String(idx), v, q));
    return Object.entries(val).some(([k, v]) => matchesQuery(k, v, q));
  };

  let renderedCount = 0;
  const MAX_NODES = 1800;

  const buildNode = (key, val, depth, q, forceExpand) => {
    if (renderedCount >= MAX_NODES) return null;
    if (q && !matchesQuery(key, val, q)) return null;
    renderedCount++;

    const isArr = Array.isArray(val);
    const isObj = val !== null && typeof val === 'object';

    if (!isObj) {
      const row = document.createElement('div');
      row.className = 'rb-json-leaf';
      row.style.setProperty('--depth', String(depth));
      if (key !== null) {
        const kEl = document.createElement('span');
        kEl.className = 'rb-json-key';
        kEl.textContent = String(key);
        const colon = document.createElement('span');
        colon.className = 'rb-json-colon';
        colon.textContent = ': ';
        row.append(kEl, colon);
      }
      const vEl = document.createElement('span');
      if (val === null) { vEl.className = 'rb-json-null'; vEl.textContent = 'null'; }
      else if (typeof val === 'boolean') { vEl.className = 'rb-json-bool'; vEl.textContent = String(val); }
      else if (typeof val === 'number') { vEl.className = 'rb-json-num'; vEl.textContent = String(val); }
      else { vEl.className = 'rb-json-str'; vEl.textContent = JSON.stringify(val); }
      row.append(vEl);
      row.title = '点击复制该值';
      row.onclick = () => onCopyText?.(typeof val === 'string' ? val : JSON.stringify(val), '已复制 JSON 值');
      return row;
    }

    const entries = isArr ? val.map((v, idx) => [String(idx), v]) : Object.entries(val);
    const det = document.createElement('details');
    det.className = 'rb-json-branch';
    det.style.setProperty('--depth', String(depth));
    if (forceExpand === true) det.open = true;
    else if (forceExpand === false) det.open = depth === 0;
    else det.open = Boolean(q) || depth < 2;

    const sum = document.createElement('summary');
    sum.className = 'rb-json-summary';
    if (key !== null) {
      const kEl = document.createElement('span');
      kEl.className = 'rb-json-key';
      kEl.textContent = String(key);
      const colon = document.createElement('span');
      colon.className = 'rb-json-colon';
      colon.textContent = ': ';
      sum.append(kEl, colon);
    }
    const badge = document.createElement('span');
    badge.className = 'rb-json-meta';
    badge.textContent = isArr ? `[ ${entries.length} 项 ]` : `{ ${entries.length} 键 }`;
    sum.append(badge);

    const copyNodeBtn = document.createElement('button');
    copyNodeBtn.type = 'button';
    copyNodeBtn.className = 'rb-json-copy';
    copyNodeBtn.title = '复制此节点 JSON';
    copyNodeBtn.textContent = '复制';
    copyNodeBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onCopyText?.(JSON.stringify(val, null, 2), '已复制 JSON 节点');
    };
    sum.append(copyNodeBtn);
    det.append(sum);

    const body = document.createElement('div');
    body.className = 'rb-json-children';
    for (const [ck, cv] of entries) {
      const child = buildNode(isArr ? `[${ck}]` : ck, cv, depth + 1, q, forceExpand);
      if (child) body.append(child);
    }
    det.append(body);
    return det;
  };

  const renderTree = (forceExpand = null) => {
    treeScroll.replaceChildren();
    renderedCount = 0;
    const q = (state.jsonQuery || '').trim().toLowerCase();
    const rootNode = buildNode(null, parsedValue, 0, q, forceExpand);
    if (!rootNode) {
      const empty = document.createElement('p');
      empty.className = 'rb-empty';
      empty.textContent = '没有匹配的 JSON 节点';
      treeScroll.append(empty);
      return;
    }
    treeScroll.append(rootNode);
    if (renderedCount >= MAX_NODES) {
      const note = document.createElement('p');
      note.className = 'rb-empty';
      note.textContent = `节点数量超过 ${MAX_NODES}，已截断显示；可切换「源码」或输入关键词筛选。`;
      treeScroll.append(note);
    }
  };

  searchInput.oninput = () => {
    state.jsonQuery = searchInput.value;
    clearTimeout(state._jsonSearchTimer);
    state._jsonSearchTimer = setTimeout(() => renderTree(null), 110);
  };
  expandAllBtn.onclick = () => renderTree(true);
  collapseAllBtn.onclick = () => renderTree(false);

  renderTree(null);
  wrap.append(bar, treeScroll);
  container.append(wrap);
}

export function createRightbar({ root, api, getKey, status, onInsertReference, onInsertPrompt, onPreviewImage, onCopyImage, onDownloadImage, onOpenCli, onAddWorkspace, onCopyFile, onCopyPath, onCopyText, onFileContextMenu, onLayoutChange, onStartAiTidy, onRecycleChat, onOpenChat, onParkingStateChange }) {
  let chat = null;
  let open = false;
  let fullscreen = false;
  let activeTab = 'files';
  let showHidden = false;
  let treeQuery = '';
  let previewState = null; // { _id, path, data, line, mdRaw: false, htmlRaw: false, isArtifact: false, zoom: 1, _parsedJson? }
  let previewLoading = false;
  let previewRequestSeq = 0;
  let previewStateSeq = 0;
  let previewRenderedKey = '';
  let previewImgMetaEl = null;
  let previewImgEl = null;
  let activeCodeView = null;
  let swarmActive = false;
  let changesData = null;
  let changesFingerprint = '';
  let changesRenderedFingerprint = '';
  let changesLastFetchedAt = 0;
  let changesInFlight = null;
  let overviewData = null;
  let overviewFingerprint = '';
  let overviewRenderedFingerprint = '';
  let overviewLastFetchedAt = 0;
  let overviewInFlight = null;
  let filesCacheVersion = 0;
  let filesRenderedKey = '';
  let terminalRenderedKey = '';
  const expandedSubagents = new Set();
  const subagentTranscriptCache = new Map(); // subagentId -> { entries }
  const expandedDirsByChat = new Map(); // chatId -> Set(dirPath)
  const dirCache = new Map(); // `${chatId}:${dir}` -> entries
  const filesQueryCache = new Map(); // chatId -> string[]
  const expandedDiffs = new Set();
  const termHistoryByChat = new Map(); // chatId -> { items: [], cmds: [] }
  let termCmdIndex = -1;

  // Build static rightbar DOM
  root.replaceChildren();
  const panel = document.createElement('div');
  panel.className = 'rb-panel';

  const tabStrip = document.createElement('div');
  tabStrip.className = 'rb-strip';

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'rb-tabs';

  const tabButtons = {};
  const tabDefs = [
    { id: 'overview', label: '总览', ico: 'layers-outline' },
    { id: 'swarm', label: '蜂群', ico: 'agent-preset-outline' },
    { id: 'parking', label: '停车场', ico: 'archive-outline' },
    { id: 'files', label: '文件', ico: 'folder-open-outline' },
    { id: 'changes', label: '改动', ico: 'compare-split-outline' },
    { id: 'preview', label: '预览', ico: 'deliver-doc' },
    { id: 'terminal', label: '终端', ico: 'code-outline' }
  ];

  let overviewBadge = null;
  let swarmBadge = null;
  let parkingBadge = null;
  let parkingTabIconHost = null;
  let changesBadge = null;
  let previewTabLabel = null;
  let parkingManaged = false;
  for (const def of tabDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rb-tab';
    btn.dataset.tab = def.id;
    if (def.id === 'parking') {
      parkingTabIconHost = document.createElement('span');
      parkingTabIconHost.className = 'rb-tab-pixel-ico';
      parkingTabIconHost.append(createVehicleSprite('sedan', 'calm', { size: 'xs', tintByHeat: true }));
      btn.append(parkingTabIconHost);
    } else {
      btn.append(icon(def.ico, { size: 14 }));
    }
    const lbl = document.createElement('span');
    lbl.className = 'rb-tab-label';
    lbl.textContent = def.label;
    btn.append(lbl);
    if (def.id === 'preview') previewTabLabel = lbl;
    if (def.id === 'overview') {
      overviewBadge = document.createElement('span');
      overviewBadge.className = 'rb-badge';
      overviewBadge.hidden = true;
      btn.append(overviewBadge);
    }
    if (def.id === 'swarm') {
      swarmBadge = document.createElement('span');
      swarmBadge.className = 'rb-badge';
      swarmBadge.hidden = true;
      btn.append(swarmBadge);
    }
    if (def.id === 'parking') {
      parkingBadge = document.createElement('span');
      parkingBadge.className = 'rb-badge';
      parkingBadge.hidden = true;
      btn.append(parkingBadge);
    }
    if (def.id === 'changes') {
      changesBadge = document.createElement('span');
      changesBadge.className = 'rb-badge';
      changesBadge.hidden = true;
      btn.append(changesBadge);
    }
    btn.onclick = () => setTab(def.id);
    tabButtons[def.id] = btn;
    tabsWrap.append(btn);
  }

  const stripActions = document.createElement('div');
  stripActions.className = 'rb-strip-actions';

  const fsBtn = document.createElement('button');
  fsBtn.type = 'button';
  fsBtn.className = 'icon-btn';
  fsBtn.title = '全屏切换';
  fsBtn.setAttribute('aria-label', '全屏切换右侧栏');
  fsBtn.append(icon('fullscreen-outline', { size: 15 }));
  fsBtn.onclick = () => setFullscreen(!fullscreen);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn rb-close-btn';
  closeBtn.title = '收起右侧边栏 (⌘\\)';
  closeBtn.setAttribute('aria-label', '收起右侧边栏');
  closeBtn.append(icon('panel-left-outline', { size: 15 }));
  closeBtn.onclick = () => toggle(false);

  stripActions.append(fsBtn, closeBtn);
  tabStrip.append(tabsWrap, stripActions);

  const body = document.createElement('div');
  body.className = 'rb-body';

  const panes = {
    overview: document.createElement('div'),
    swarm: document.createElement('div'),
    parking: document.createElement('div'),
    files: document.createElement('div'),
    changes: document.createElement('div'),
    preview: document.createElement('div'),
    terminal: document.createElement('div')
  };
  for (const [k, el] of Object.entries(panes)) {
    el.className = 'rb-pane rb-pane-' + k;
    body.append(el);
  }

  panel.append(tabStrip, body);
  root.append(panel);

  function syncTabVisibility() {
    const hasOverview = ((overviewData?.artifacts?.length || 0) + (overviewData?.subagents?.length || 0)) > 0;
    const hasChanges = (changesData?.files?.length || 0) > 0;
    const hasPreview = Boolean(previewState) || previewLoading;
    tabButtons.overview.hidden = !hasOverview;
    tabButtons.swarm.hidden = !swarmActive;
    tabButtons.parking.hidden = !parkingManaged;
    tabButtons.changes.hidden = !hasChanges;
    tabButtons.preview.hidden = !hasPreview;
    tabButtons.files.hidden = false;
    tabButtons.terminal.hidden = false;
    if (tabButtons[activeTab]?.hidden) {
      setTab('files');
    }
  }

  function updateSwarmBadge(summary) {
    swarmActive = Boolean(summary?.active);
    if (!swarmBadge) return;
    if (!swarmActive) {
      swarmBadge.hidden = true;
      swarmBadge.classList.remove('is-live');
      syncTabVisibility();
      return;
    }
    const working = Number(summary.workingCount) || 0;
    const members = Number(summary.memberCount) || 0;
    swarmBadge.hidden = false;
    swarmBadge.textContent = working > 0 ? String(working) : String(members || summary.postCount || 1);
    swarmBadge.classList.toggle('is-live', working > 0);
    syncTabVisibility();
  }

  function updateParkingBadge(summary) {
    parkingManaged = Boolean(summary?.managed);
    if (parkingTabIconHost) {
      parkingTabIconHost.replaceChildren(createVehicleSprite('sedan', summary?.heat || 'calm', { size: 'xs', tintByHeat: true }));
    }
    if (parkingBadge) {
      const total = Number(summary?.total) || 0;
      parkingBadge.hidden = !parkingManaged || total <= 0;
      parkingBadge.textContent = total > 0 ? String(total) : '';
      parkingBadge.classList.toggle('is-live', summary?.heat === 'overheat');
    }
    syncTabVisibility();
  }

  const parkingView = createParkingView({
    container: panes.parking,
    api,
    status,
    onStartAiTidy,
    onRecycleChat,
    onOpenChat,
    onCopyText,
    onStateChange: (st) => {
      updateParkingBadge(st);
      onParkingStateChange?.(st);
    }
  });

  const swarmView = createSwarmView({
    container: panes.swarm,
    api,
    getKey: () => (typeof getKey === 'function' ? getKey() : ''),
    status,
    onInsertPrompt,
    onPreviewImage,
    onCopyText,
    onBadgeChange: (summary) => updateSwarmBadge(summary)
  });

  // --- Overview Pane (Antigravity 2.0 Artifacts & Subagents) ---
  const overviewHeader = document.createElement('div');
  overviewHeader.className = 'rb-toolbar rb-changes-head';
  const overviewTitle = document.createElement('span');
  overviewTitle.className = 'rb-changes-title';
  overviewTitle.textContent = '会话总览 · 产物与子代理';
  const refreshOverviewBtn = document.createElement('button');
  refreshOverviewBtn.type = 'button';
  refreshOverviewBtn.className = 'icon-btn';
  refreshOverviewBtn.title = '刷新产物与子代理';
  refreshOverviewBtn.append(icon('refresh-outline', { size: 15 }));
  refreshOverviewBtn.onclick = () => void refreshOverview(true, true);
  overviewHeader.append(overviewTitle, refreshOverviewBtn);
  const overviewScroll = document.createElement('div');
  overviewScroll.className = 'rb-overview-scroll';
  panes.overview.append(overviewHeader, overviewScroll);

  function updateOverviewBadge(data) {
    if (!overviewBadge) return;
    const total = (data?.artifacts?.length || 0) + (data?.subagents?.length || 0);
    overviewBadge.hidden = total === 0;
    overviewBadge.textContent = total > 99 ? '99+' : String(total);
    const anyRunning = (data?.subagents || []).some(s => s.status === 'running');
    overviewBadge.classList.toggle('is-live', anyRunning);
    syncTabVisibility();
  }

  function computeOverviewFingerprint(data) {
    if (!data) return 'null';
    const arts = (data.artifacts || []).map(a => `${a.path}:${a.mtime}:${a.size}`).join('|');
    const subs = (data.subagents || []).map(s => `${s.id}:${s.status}:${s.stepCount}:${s.updatedAt}`).join('|');
    return `${data.sessionId || ''}\n${arts}\n${subs}`;
  }

  function renderOverviewPane() {
    const nextFp = chat ? `${chat.id}:${computeOverviewFingerprint(overviewData)}:${[...expandedSubagents].sort().join(',')}:${expandedSubagents.size ? subagentTranscriptCache.size : 0}:${changesData?.files?.length || 0}` : 'no-chat';
    overviewRenderedFingerprint = nextFp;
    overviewScroll.replaceChildren();
    if (!chat) {
      const p = document.createElement('p');
      p.className = 'rb-empty';
      p.textContent = '请先选择一个会话';
      overviewScroll.append(p);
      return;
    }

    const artifacts = overviewData?.artifacts || [];
    const subagents = overviewData?.subagents || [];

    // 1. Artifacts section
    const artSec = document.createElement('section');
    artSec.className = 'rb-ov-section';
    const artHead = document.createElement('div');
    artHead.className = 'rb-ov-head';
    artHead.append(icon('deliver-doc', { size: 14 }));
    const artTitle = document.createElement('strong');
    artTitle.textContent = `交付产物 Artifacts (${artifacts.length})`;
    artHead.append(artTitle);
    artSec.append(artHead);

    if (!artifacts.length) {
      const empty = document.createElement('p');
      empty.className = 'rb-ov-empty';
      empty.textContent = '本会话暂未生成 Artifact 产物（Markdown 报告、HTML 交互组件或图表会自动汇总于此）。';
      artSec.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'rb-ov-list';
      for (const item of artifacts) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'rb-ov-card';
        const rowTop = document.createElement('div');
        rowTop.className = 'rb-ov-card-top';
        const kindTag = document.createElement('span');
        kindTag.className = 'rb-ov-kind is-' + (item.kind || 'text');
        kindTag.textContent = item.kind === 'html' ? 'HTML' : item.kind === 'markdown' ? 'MD' : item.kind === 'image' ? 'IMG' : (item.ext || 'FILE').toUpperCase();
        const nameEl = document.createElement('span');
        nameEl.className = 'rb-ov-name';
        nameEl.textContent = item.name;
        nameEl.title = item.path;
        const sizeEl = document.createElement('span');
        sizeEl.className = 'rb-ov-meta';
        sizeEl.textContent = formatBytes(item.size);
        rowTop.append(kindTag, nameEl, sizeEl);
        card.append(rowTop);
        if (item.summary) {
          const sum = document.createElement('div');
          sum.className = 'rb-ov-summary';
          sum.textContent = item.summary;
          card.append(sum);
        }
        card.onclick = () => void openArtifact(item.path);
        list.append(card);
      }
      artSec.append(list);
    }
    overviewScroll.append(artSec);

    // 2. Subagents section
    const subSec = document.createElement('section');
    subSec.className = 'rb-ov-section';
    const subHead = document.createElement('div');
    subHead.className = 'rb-ov-head';
    subHead.append(icon('agent-preset-outline', { size: 14 }));
    const subTitle = document.createElement('strong');
    subTitle.textContent = `子代理 Subagents (${subagents.length})`;
    subHead.append(subTitle);
    subSec.append(subHead);

    if (!subagents.length) {
      const empty = document.createElement('p');
      empty.className = 'rb-ov-empty';
      empty.textContent = '本会话尚未调用子代理。当 Agent 派发子任务（invoke_subagent）时，可在此实时追踪每个子代理的状态与轨迹。';
      subSec.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'rb-ov-list';
      for (const s of subagents) {
        const wrap = document.createElement('div');
        wrap.className = 'rb-sub-wrap';
        const headBtn = document.createElement('button');
        headBtn.type = 'button';
        headBtn.className = 'rb-ov-card rb-sub-card';
        const top = document.createElement('div');
        top.className = 'rb-ov-card-top';
        const statusDot = document.createElement('span');
        statusDot.className = 'rb-sub-status is-' + (s.status || 'completed');
        statusDot.textContent = s.status === 'running' ? '运行中' : s.status === 'failed' ? '失败' : '已完成';
        const nameEl = document.createElement('span');
        nameEl.className = 'rb-ov-name';
        nameEl.textContent = s.role || s.typeName || s.id.slice(0, 8);
        const stepEl = document.createElement('span');
        stepEl.className = 'rb-ov-meta';
        stepEl.textContent = `${s.stepCount || 0} 步`;
        top.append(statusDot, nameEl, stepEl);
        headBtn.append(top);
        if (s.latestText || s.prompt) {
          const snip = document.createElement('div');
          snip.className = 'rb-ov-summary';
          snip.textContent = s.latestText || s.prompt;
          headBtn.append(snip);
        }
        headBtn.onclick = async () => {
          if (expandedSubagents.has(s.id)) {
            expandedSubagents.delete(s.id);
            renderOverviewPane();
            return;
          }
          expandedSubagents.add(s.id);
          if (!subagentTranscriptCache.has(s.id) || s.status === 'running') {
            try {
              const qs = new URLSearchParams({ id: s.id, limit: '50' });
              const det = await (await api(`chats/${chat.id}/subagent?${qs}`)).json();
              subagentTranscriptCache.set(s.id, det);
            } catch (err) {
              subagentTranscriptCache.set(s.id, { error: err.message });
            }
          }
          renderOverviewPane();
        };
        wrap.append(headBtn);

        if (expandedSubagents.has(s.id)) {
          const drawer = document.createElement('div');
          drawer.className = 'rb-sub-transcript';
          const det = subagentTranscriptCache.get(s.id);
          if (!det) {
            drawer.textContent = '正在加载子代理轨迹…';
          } else if (det.error) {
            drawer.textContent = det.error;
          } else if (!(det.entries || []).length) {
            drawer.textContent = '暂无详细日志条目';
          } else {
            for (const ev of det.entries.slice(-24)) {
              const row = document.createElement('div');
              row.className = 'rb-sub-ev';
              const tag = document.createElement('span');
              tag.className = 'rb-sub-ev-tag';
              tag.textContent = ev.tool || ev.type || ev.source || 'step';
              const txt = document.createElement('span');
              txt.className = 'rb-sub-ev-txt';
              txt.textContent = ev.text || ev.status || '';
              row.append(tag, txt);
              drawer.append(row);
            }
          }
          wrap.append(drawer);
        }
        list.append(wrap);
      }
      subSec.append(list);
    }
    overviewScroll.append(subSec);

    // 3. Quick link to workspace changes
    const chFiles = changesData?.files || [];
    if (chFiles.length) {
      const chBtn = document.createElement('button');
      chBtn.type = 'button';
      chBtn.className = 'rb-ov-changes-cta';
      chBtn.append(icon('compare-split-outline', { size: 14 }), document.createTextNode(`查看工作区改动 (${chFiles.length} 个文件) →`));
      chBtn.onclick = () => setTab('changes');
      overviewScroll.append(chBtn);
    }
  }

  async function refreshOverview(clearSubCache = false, force = true) {
    if (!chat) return;
    if (!force && !clearSubCache && overviewInFlight) return overviewInFlight;
    const targetChatId = chat.id;
    if (clearSubCache) subagentTranscriptCache.clear();
    const run = (async () => {
      try {
        const next = await (await api(`chats/${targetChatId}/overview`)).json();
        if (chat?.id !== targetChatId) return;
        overviewLastFetchedAt = Date.now();
        const nextFp = computeOverviewFingerprint(next);
        const changed = nextFp !== overviewFingerprint;
        overviewData = next;
        overviewFingerprint = nextFp;
        updateOverviewBadge(overviewData);
        if (open && activeTab === 'overview' && (changed || !overviewRenderedFingerprint)) {
          renderOverviewPane();
        }
      } catch {
        if (chat?.id !== targetChatId) return;
        overviewData = null;
        overviewFingerprint = '';
        overviewRenderedFingerprint = '';
        updateOverviewBadge(null);
      }
    })();
    overviewInFlight = run;
    try {
      await run;
    } finally {
      if (overviewInFlight === run) overviewInFlight = null;
    }
  }

  // --- Files Pane ---
  const filesToolbar = document.createElement('div');
  filesToolbar.className = 'rb-toolbar';
  const filesSearchWrap = document.createElement('div');
  filesSearchWrap.className = 'rb-search-box';
  filesSearchWrap.append(icon('search-outline', { size: 14 }));
  const filesInput = document.createElement('input');
  filesInput.type = 'search';
  filesInput.placeholder = '筛选工作区文件…';
  filesInput.setAttribute('aria-label', '筛选工作区文件');
  filesSearchWrap.append(filesInput);

  const hiddenBtn = document.createElement('button');
  hiddenBtn.type = 'button';
  hiddenBtn.className = 'icon-btn';
  hiddenBtn.title = '显示/隐藏点文件';
  hiddenBtn.append(icon('eye-off-outline', { size: 15 }));
  hiddenBtn.onclick = () => {
    showHidden = !showHidden;
    hiddenBtn.replaceChildren(icon(showHidden ? 'eye-outline' : 'eye-off-outline', { size: 15 }));
    hiddenBtn.setAttribute('aria-pressed', String(showHidden));
    dirCache.clear();
    filesCacheVersion++;
    filesRenderedKey = '';
    void renderFilesPane(true);
  };

  const refreshFilesBtn = document.createElement('button');
  refreshFilesBtn.type = 'button';
  refreshFilesBtn.className = 'icon-btn';
  refreshFilesBtn.title = '刷新文件树';
  refreshFilesBtn.append(icon('refresh-outline', { size: 15 }));
  refreshFilesBtn.onclick = () => {
    dirCache.clear();
    filesQueryCache.clear();
    filesCacheVersion++;
    filesRenderedKey = '';
    void renderFilesPane(true);
  };

  filesToolbar.append(filesSearchWrap, hiddenBtn, refreshFilesBtn);
  const filesList = document.createElement('div');
  filesList.className = 'rb-tree-scroll';
  panes.files.append(filesToolbar, filesList);

  let searchTimer = 0;
  filesInput.oninput = () => {
    treeQuery = filesInput.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void renderFilesPane(false), 180);
  };

  function updateFilesActiveRow(activePath = previewState?.path || '') {
    for (const row of filesList.querySelectorAll('.rb-tree-row')) {
      row.classList.toggle('is-active', Boolean(activePath) && row.dataset.path === activePath);
    }
  }

  async function loadDir(dirPath, force = false) {
    if (!chat) return [];
    const cacheKey = `${chat.id}:${showHidden ? 1 : 0}:${dirPath}`;
    if (!force && dirCache.has(cacheKey)) return dirCache.get(cacheKey);
    const qs = new URLSearchParams({ dir: dirPath, hidden: showHidden ? '1' : '0' });
    const data = await (await api(`chats/${chat.id}/tree?${qs}`)).json();
    dirCache.set(cacheKey, data.entries || []);
    return data.entries || [];
  }

  function createFileActionButtons(relPath) {
    const actions = document.createElement('span');
    actions.className = 'rb-row-actions';
    const refBtn = document.createElement('button');
    refBtn.type = 'button';
    refBtn.className = 'rb-mini-btn';
    refBtn.title = '在输入框中引用此文件 (@)';
    refBtn.textContent = '@';
    refBtn.onclick = (e) => {
      e.stopPropagation();
      onInsertReference?.(relPath);
    };
    const finderBtn = document.createElement('button');
    finderBtn.type = 'button';
    finderBtn.className = 'rb-mini-btn';
    finderBtn.title = '在访达中显示';
    finderBtn.append(icon('right-up-outline', { size: 12 }));
    finderBtn.onclick = async (e) => {
      e.stopPropagation();
      try { await api(`chats/${chat.id}/open-in`, { target: 'finder', path: relPath }); }
      catch (err) { status(err.message, true); }
    };
    actions.append(refBtn, finderBtn);
    return actions;
  }

  async function renderTreeBranch(parentEl, dirPath, depth, force = false) {
    const entries = await loadDir(dirPath, force);
    if (!entries.length && depth === 0) {
      const empty = document.createElement('p');
      empty.className = 'rb-empty';
      empty.textContent = '空目录';
      parentEl.append(empty);
      return;
    }
    const expanded = expandedDirsByChat.get(chat.id) || new Set();
    expandedDirsByChat.set(chat.id, expanded);

    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'rb-tree-row' + (previewState?.path === entry.path ? ' is-active' : '');
      row.dataset.path = entry.path;
      row.style.setProperty('--depth', String(depth));

      const isOpen = entry.isDir && expanded.has(entry.path);
      const lead = document.createElement('span');
      lead.className = 'rb-tree-lead';
      if (entry.isDir) {
        lead.append(icon('chevron-right-outline', { size: 12, className: 'rb-dir-chev' + (isOpen ? ' is-open' : '') }));
      }

      const glyph = document.createElement('span');
      glyph.className = 'rb-tree-glyph';
      glyph.append(icon(entry.isDir ? (isOpen ? 'folder-open' : 'folder-close') : 'deliver-doc', { size: 14 }));

      const label = document.createElement('span');
      label.className = 'rb-tree-label';
      label.textContent = entry.name;
      label.title = entry.path;

      row.append(lead, glyph, label);
      if (!entry.isDir) row.append(createFileActionButtons(entry.path));

      row.onclick = () => {
        if (entry.isDir) {
          if (expanded.has(entry.path)) expanded.delete(entry.path);
          else expanded.add(entry.path);
          filesRenderedKey = '';
          void renderFilesPane(false);
        } else {
          void openFile(entry.path);
        }
      };
      row.oncontextmenu = (e) => {
        if (!onFileContextMenu) return;
        e.preventDefault();
        e.stopPropagation();
        onFileContextMenu(e, entry.path);
      };

      parentEl.append(row);
      if (entry.isDir && isOpen) {
        await renderTreeBranch(parentEl, entry.path, depth + 1, force);
      }
    }
  }

  async function renderFilesPane(force = false) {
    if (!chat) {
      filesRenderedKey = 'no-chat';
      filesList.replaceChildren();
      const p = document.createElement('p');
      p.className = 'rb-empty';
      p.textContent = '请先选择一个会话';
      filesList.append(p);
      return;
    }
    const expanded = expandedDirsByChat.get(chat.id);
    const expandedSig = expanded && expanded.size ? [...expanded].sort().join(',') : '';
    const nextKey = `${chat.id}:${showHidden ? 1 : 0}:${treeQuery}:${filesCacheVersion}:${expandedSig}`;
    if (!force && filesRenderedKey === nextKey && filesList.childElementCount > 0) {
      updateFilesActiveRow(previewState?.path || '');
      return;
    }
    const targetChatId = chat.id;
    try {
      if (treeQuery) {
        let allFiles = !force ? filesQueryCache.get(targetChatId) : null;
        if (!allFiles) {
          allFiles = await (await api(`chats/${targetChatId}/files`)).json();
          if (chat?.id !== targetChatId) return;
          filesQueryCache.set(targetChatId, allFiles);
        }
        const q = treeQuery.toLowerCase();
        const matched = allFiles.filter(f => f.toLowerCase().includes(q)).slice(0, 120);
        const frag = document.createDocumentFragment();
        if (!matched.length) {
          const empty = document.createElement('p');
          empty.className = 'rb-empty';
          empty.textContent = '无匹配文件';
          frag.append(empty);
        } else {
          for (const f of matched) {
            const row = document.createElement('div');
            row.className = 'rb-tree-row' + (previewState?.path === f ? ' is-active' : '');
            row.dataset.path = f;
            row.style.setProperty('--depth', '0');
            const glyph = document.createElement('span');
            glyph.className = 'rb-tree-glyph';
            glyph.append(icon('deliver-doc', { size: 14 }));
            const label = document.createElement('span');
            label.className = 'rb-tree-label';
            label.textContent = f;
            label.title = f;
            row.append(glyph, label, createFileActionButtons(f));
            row.onclick = () => void openFile(f);
            row.oncontextmenu = (e) => {
              if (!onFileContextMenu) return;
              e.preventDefault();
              e.stopPropagation();
              onFileContextMenu(e, f);
            };
            frag.append(row);
          }
        }
        filesList.replaceChildren(frag);
        filesRenderedKey = nextKey;
      } else {
        const frag = document.createDocumentFragment();
        await renderTreeBranch(frag, '', 0, force);
        if (chat?.id !== targetChatId) return;
        filesList.replaceChildren(frag);
        filesRenderedKey = nextKey;
      }
    } catch (err) {
      filesRenderedKey = '';
      filesList.replaceChildren();
      const p = document.createElement('p');
      p.className = 'rb-empty is-error';
      p.textContent = err.message;
      filesList.append(p);
    }
  }

  // --- Changes Pane ---
  const changesHeader = document.createElement('div');
  changesHeader.className = 'rb-toolbar rb-changes-head';
  const changesSummary = document.createElement('span');
  changesSummary.className = 'rb-changes-title';
  changesSummary.textContent = '工作区改动';
  const refreshChangesBtn = document.createElement('button');
  refreshChangesBtn.type = 'button';
  refreshChangesBtn.className = 'icon-btn';
  refreshChangesBtn.title = '刷新改动状态';
  refreshChangesBtn.append(icon('refresh-outline', { size: 15 }));
  refreshChangesBtn.onclick = () => void refreshChanges(true);
  changesHeader.append(changesSummary, refreshChangesBtn);
  const changesList = document.createElement('div');
  changesList.className = 'rb-changes-scroll';
  panes.changes.append(changesHeader, changesList);

  function computeChangesFingerprint(data) {
    if (!data) return 'null';
    const files = (data.files || []).map((f) => {
      const diffLen = f.diff ? f.diff.length : 0;
      const diffTail = diffLen > 24 ? f.diff.slice(-24) : (f.diff || '');
      return `${f.path}:${f.status}:${f.added}:${f.deleted}:${diffLen}:${diffTail}`;
    }).join('|');
    return `${data.isGit ? 1 : 0}:${data.total || 0}:${files}`;
  }

  function renderDiffLines(diffText) {
    const pre = document.createElement('div');
    pre.className = 'rb-diff-view';
    const lines = diffText.split('\n');
    const INITIAL_CAP = 420;
    const appendSlice = (start, end) => {
      const frag = document.createDocumentFragment();
      for (let i = start; i < end; i++) {
        const line = lines[i];
        if (line.startsWith('diff --git') || line.startsWith('index ')) continue;
        const row = document.createElement('div');
        row.className = 'rb-diff-line';
        if (line.startsWith('+++') || line.startsWith('---')) row.classList.add('is-meta');
        else if (line.startsWith('@@')) row.classList.add('is-hunk');
        else if (line.startsWith('+')) row.classList.add('is-add');
        else if (line.startsWith('-')) row.classList.add('is-del');
        row.textContent = line || ' ';
        frag.append(row);
      }
      pre.append(frag);
    };
    appendSlice(0, Math.min(lines.length, INITIAL_CAP));
    if (lines.length > INITIAL_CAP) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'rb-pill-btn';
      moreBtn.style.margin = '6px 10px';
      moreBtn.textContent = `展开剩余 ${lines.length - INITIAL_CAP} 行 Diff`;
      moreBtn.onclick = (e) => {
        e.stopPropagation();
        moreBtn.remove();
        appendSlice(INITIAL_CAP, lines.length);
      };
      pre.append(moreBtn);
    }
    return pre;
  }

  function renderChangesPane() {
    changesRenderedFingerprint = changesFingerprint || computeChangesFingerprint(changesData);
    changesList.replaceChildren();
    const files = changesData?.files || [];
    const total = files.length;
    if (changesBadge) {
      changesBadge.hidden = total === 0;
      changesBadge.textContent = total > 99 ? '99+' : String(total);
    }
    syncTabVisibility();
    changesSummary.textContent = changesData?.isGit
      ? (total ? `已改动 ${total} 个文件` : '工作区暂无未提交改动')
      : (total ? `本会话涉及 ${total} 个文件` : '暂无记录的改动文件');

    if (!files.length) {
      const empty = document.createElement('p');
      empty.className = 'rb-empty';
      empty.textContent = changesData?.isGit ? '当前 Git 工作区干净' : '当前目录不是 Git 仓库，且尚未记录修改文件';
      changesList.append(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of files) {
      const card = document.createElement('div');
      card.className = 'rb-change-card';

      const head = document.createElement('div');
      head.className = 'rb-change-head';

      const badge = document.createElement('span');
      badge.className = 'rb-status-badge status-' + (item.status === '?' ? 'U' : item.status);
      badge.textContent = item.status;

      const name = document.createElement('span');
      name.className = 'rb-change-path';
      name.textContent = item.path;
      name.title = item.path;

      const stats = document.createElement('span');
      stats.className = 'rb-diff-stats';
      if (item.added > 0) {
        const a = document.createElement('span');
        a.className = 'is-add';
        a.textContent = '+' + item.added;
        stats.append(a);
      }
      if (item.deleted > 0) {
        const d = document.createElement('span');
        d.className = 'is-del';
        d.textContent = '-' + item.deleted;
        stats.append(d);
      }

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'rb-mini-btn';
      openBtn.title = '在预览中打开';
      openBtn.append(icon('deliver-doc', { size: 13 }));
      openBtn.onclick = (e) => {
        e.stopPropagation();
        void openFile(item.path);
      };

      head.append(badge, name, stats, openBtn);
      card.append(head);

      const isExpanded = expandedDiffs.has(item.path);
      if (item.diff && isExpanded) {
        card.append(renderDiffLines(item.diff));
      }

      head.onclick = () => {
        if (!item.diff) { void openFile(item.path); return; }
        if (expandedDiffs.has(item.path)) {
          expandedDiffs.delete(item.path);
          const diffEl = card.querySelector('.rb-diff-view');
          if (diffEl) diffEl.remove();
        } else {
          expandedDiffs.add(item.path);
          card.append(renderDiffLines(item.diff));
        }
      };
      frag.append(card);
    }
    changesList.append(frag);
  }

  async function refreshChanges(force = true) {
    if (!chat) return;
    if (!force && changesInFlight) return changesInFlight;
    const targetChatId = chat.id;
    const run = (async () => {
      try {
        const next = await (await api(`chats/${targetChatId}/changes`)).json();
        if (chat?.id !== targetChatId) return;
        changesLastFetchedAt = Date.now();
        const nextFp = computeChangesFingerprint(next);
        const changed = nextFp !== changesFingerprint;
        changesData = next;
        changesFingerprint = nextFp;
        if (changed) {
          filesQueryCache.delete(targetChatId);
        }
        const total = next?.files?.length || 0;
        if (changesBadge) {
          changesBadge.hidden = total === 0;
          changesBadge.textContent = total > 99 ? '99+' : String(total);
        }
        syncTabVisibility();
        if (changed || !changesRenderedFingerprint) {
          if (open && activeTab === 'changes') {
            renderChangesPane();
          } else {
            changesRenderedFingerprint = '';
          }
        }
      } catch (err) {
        if (chat?.id !== targetChatId) return;
        changesSummary.textContent = '无法读取改动：' + err.message;
      }
    })();
    changesInFlight = run;
    try {
      await run;
    } finally {
      if (changesInFlight === run) changesInFlight = null;
    }
  }

  // --- Preview Pane ---
  const previewHeader = document.createElement('div');
  previewHeader.className = 'rb-preview-head';
  const previewBody = document.createElement('div');
  previewBody.className = 'rb-preview-body';
  panes.preview.append(previewHeader, previewBody);

  const CODE_CHUNK_LINES = 120;
  const CODE_LINE_HEIGHT = 19;

  function abortCodeRender() {
    if (!activeCodeView) return;
    activeCodeView.cancelled = true;
    activeCodeView.observer?.disconnect();
    if (activeCodeView.idleKind === 'ric' && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(activeCodeView.idleId);
    } else if (activeCodeView.idleId) {
      clearTimeout(activeCodeView.idleId);
    }
    activeCodeView = null;
  }

  function pauseCodeRender() {
    if (!activeCodeView || !activeCodeView.idleId) return;
    if (activeCodeView.idleKind === 'ric' && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(activeCodeView.idleId);
    } else {
      clearTimeout(activeCodeView.idleId);
    }
    activeCodeView.idleId = 0;
  }

  function showPreviewPlaceholder(text, isError = false) {
    previewHeader.replaceChildren();
    previewBody.replaceChildren();
    previewImgEl = null;
    previewImgMetaEl = null;
    const msg = document.createElement('p');
    msg.className = 'rb-empty' + (isError ? ' is-error' : '');
    msg.textContent = text;
    previewBody.append(msg);
  }

  function createProgressiveCodeView(container, data, initialLine, stateId) {
    abortCodeRender();
    const lines = String(data.content || '').split(/\r?\n/);
    const codeWrap = document.createElement('div');
    codeWrap.className = 'rb-code-view';
    codeWrap.style.setProperty('--rb-line-num-w', Math.max(4, String(lines.length).length) + 'ch');

    const chunkCount = Math.max(1, Math.ceil(lines.length / CODE_CHUNK_LINES));
    const chunks = new Array(chunkCount);
    const hydrated = new Uint8Array(chunkCount);
    let currentLine = initialLine;
    let highlightedRow = null;

    const fragAll = document.createDocumentFragment();
    for (let ci = 0; ci < chunkCount; ci++) {
      const start = ci * CODE_CHUNK_LINES;
      const end = Math.min(lines.length, start + CODE_CHUNK_LINES);
      const chunkEl = document.createElement('div');
      chunkEl.className = 'rb-code-chunk';
      chunkEl.dataset.chunk = String(ci);
      const h = (end - start) * CODE_LINE_HEIGHT;
      chunkEl.style.minHeight = h + 'px';
      chunkEl.style.setProperty('--rb-chunk-h', h + 'px');
      chunks[ci] = { el: chunkEl, start, end };
      fragAll.append(chunkEl);
    }
    codeWrap.append(fragAll);

    const ctrl = {
      stateId,
      codeWrap,
      chunks,
      hydrated,
      cancelled: false,
      observer: null,
      idleId: 0,
      idleKind: '',
      nextIdleIdx: 0,
      hydrateChunk(ci) {
        if (ctrl.cancelled || ci < 0 || ci >= chunkCount || hydrated[ci]) return;
        hydrated[ci] = 1;
        const { el, start, end } = chunks[ci];
        const frag = document.createDocumentFragment();
        for (let idx = start; idx < end; idx++) {
          const ln = idx + 1;
          const row = document.createElement('div');
          row.className = 'rb-code-line' + (currentLine === ln ? ' is-highlight' : '');
          const num = document.createElement('span');
          num.className = 'rb-line-num';
          num.textContent = String(ln);
          const code = document.createElement('span');
          code.className = 'rb-line-text';
          code.append(highlightCode(lines[idx] || ' ', data.ext));
          row.append(num, code);
          frag.append(row);
          if (currentLine === ln) highlightedRow = row;
        }
        el.append(frag);
        el.style.minHeight = '';
        ctrl.observer?.unobserve(el);
      },
      focusLine(nextLine) {
        if (highlightedRow) {
          highlightedRow.classList.remove('is-highlight');
          highlightedRow = null;
        }
        currentLine = nextLine;
        if (!Number.isInteger(nextLine) || nextLine < 1 || nextLine > lines.length) return;
        const ci = Math.floor((nextLine - 1) / CODE_CHUNK_LINES);
        ctrl.hydrateChunk(ci - 1);
        ctrl.hydrateChunk(ci);
        ctrl.hydrateChunk(ci + 1);
        const chunk = chunks[ci];
        const row = chunk?.el.children[(nextLine - 1) - chunk.start];
        if (row) {
          row.classList.add('is-highlight');
          highlightedRow = row;
          row.scrollIntoView({ block: 'center' });
        }
      },
      scheduleIdle() {
        if (ctrl.cancelled || ctrl.idleId || !open || activeTab !== 'preview' || !codeWrap.isConnected) return;
        while (ctrl.nextIdleIdx < chunkCount && hydrated[ctrl.nextIdleIdx]) ctrl.nextIdleIdx++;
        if (ctrl.nextIdleIdx >= chunkCount) {
          ctrl.observer?.disconnect();
          return;
        }
        const runSlice = () => {
          ctrl.idleId = 0;
          if (ctrl.cancelled || !open || activeTab !== 'preview' || !codeWrap.isConnected) return;
          const t0 = performance.now();
          while (ctrl.nextIdleIdx < chunkCount) {
            if (!hydrated[ctrl.nextIdleIdx]) {
              ctrl.hydrateChunk(ctrl.nextIdleIdx);
              if (performance.now() - t0 >= 4) {
                ctrl.nextIdleIdx++;
                break;
              }
            }
            ctrl.nextIdleIdx++;
          }
          if (ctrl.nextIdleIdx < chunkCount) {
            ctrl.scheduleIdle();
          } else {
            ctrl.observer?.disconnect();
          }
        };
        if (typeof requestIdleCallback === 'function') {
          ctrl.idleKind = 'ric';
          ctrl.idleId = requestIdleCallback(runSlice, { timeout: 220 });
        } else {
          ctrl.idleKind = 'timeout';
          ctrl.idleId = setTimeout(runSlice, 16);
        }
      },
      resume() {
        ctrl.scheduleIdle();
      }
    };

    if (typeof IntersectionObserver !== 'undefined' && chunkCount > 2) {
      ctrl.observer = new IntersectionObserver((entries) => {
        for (const ent of entries) {
          if (!ent.isIntersecting) continue;
          const idx = Number(ent.target.dataset.chunk);
          if (Number.isInteger(idx)) {
            ctrl.hydrateChunk(idx - 1);
            ctrl.hydrateChunk(idx);
            ctrl.hydrateChunk(idx + 1);
          }
        }
      }, { root: container, rootMargin: '800px 0px' });
      for (const ch of chunks) ctrl.observer.observe(ch.el);
    }

    container.append(codeWrap);

    if (Number.isInteger(initialLine) && initialLine >= 1 && initialLine <= lines.length) {
      ctrl.focusLine(initialLine);
    } else {
      ctrl.hydrateChunk(0);
      ctrl.hydrateChunk(1);
    }

    activeCodeView = ctrl;
    if (chunkCount > 2) ctrl.scheduleIdle();
  }

  function buildPreviewRenderKey(ps) {
    if (!ps) return '';
    const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    return `${ps._id || 0}:${ps.mdRaw ? 1 : 0}:${ps.htmlRaw ? 1 : 0}:${ps.svgRaw ? 1 : 0}:${ps.richRaw ? 1 : 0}:${theme}`;
  }

  function renderPreviewPane() {
    if (previewLoading && !previewState) {
      previewRenderedKey = '';
      showPreviewPlaceholder('正在读取文件…');
      return;
    }

    if (!previewState) {
      abortCodeRender();
      previewRenderedKey = '';
      previewImgEl = null;
      previewImgMetaEl = null;
      previewHeader.replaceChildren();
      previewBody.replaceChildren();
      previewTabLabel.textContent = '预览';
      const empty = document.createElement('p');
      empty.className = 'rb-empty';
      empty.textContent = '在左侧文件树或消息链接中点击任意文件，即可在此预览内容。';
      previewBody.append(empty);
      return;
    }

    const nextKey = buildPreviewRenderKey(previewState);
    if (previewRenderedKey === nextKey && previewBody.childElementCount > 0) {
      if (previewState.data?.kind === 'image' && previewImgEl && previewImgMetaEl) {
        const zoom = previewState.zoom || 1;
        previewImgMetaEl.textContent = `${(previewState.data.ext || 'IMG').toUpperCase()} · ${formatBytes(previewState.data.size)} · ${Math.round(zoom * 100)}%`;
        previewImgEl.style.transform = `scale(${zoom})`;
      } else if (activeCodeView && activeCodeView.stateId === previewState._id) {
        if (previewState.line) activeCodeView.focusLine(previewState.line);
        activeCodeView.resume();
      }
      return;
    }

    abortCodeRender();
    previewImgEl = null;
    previewImgMetaEl = null;
    previewHeader.replaceChildren();
    previewBody.replaceChildren();
    previewRenderedKey = nextKey;

    const { path, data, line, mdRaw, htmlRaw, svgRaw, richRaw, isArtifact, zoom = 1 } = previewState;
    const targetPath = data.absPath || path;
    previewTabLabel.textContent = path.split('/').filter(Boolean).pop() || '预览';

    const pathEl = document.createElement('span');
    pathEl.className = 'rb-preview-path';
    pathEl.textContent = path;
    pathEl.title = targetPath + '（右键复制文件或地址）';
    pathEl.oncontextmenu = (e) => {
      if (!onFileContextMenu) return;
      e.preventDefault();
      e.stopPropagation();
      onFileContextMenu(e, targetPath);
    };

    let outBadge = null;
    if (isArtifact) {
      outBadge = document.createElement('span');
      outBadge.className = 'rb-outside-badge is-artifact';
      outBadge.textContent = 'Artifact';
      outBadge.title = 'Antigravity 会话交付产物';
    } else if (data.restoredFromSnapshot) {
      outBadge = document.createElement('span');
      outBadge.className = 'rb-outside-badge is-artifact';
      outBadge.textContent = '定稿快照';
      outBadge.title = '磁盘原文件已移动或删除，当前展示本会话保存的 zstd 最终定稿';
    } else if (data.outsideWorkspace) {
      outBadge = document.createElement('span');
      outBadge.className = 'rb-outside-badge';
      outBadge.textContent = '工作区外';
      outBadge.title = '此路径位于当前会话工作区之外';
    }

    const tools = document.createElement('div');
    tools.className = 'rb-preview-tools';

    const extLower = String(data.ext || '').toLowerCase();
    const isMdFile = (data.kind === 'text' || data.kind === 'markdown') && (extLower === 'md' || extLower === 'markdown');
    const isHtmlFile = data.kind !== 'directory' && (data.kind === 'html' || extLower === 'html' || extLower === 'htm');
    const isSvgFile = data.kind === 'image' && extLower === 'svg' && typeof data.content === 'string';
    const isPdfFile = data.kind !== 'directory' && extLower === 'pdf';
    const isCsvFile = data.kind === 'text' && (extLower === 'csv' || extLower === 'tsv');
    let parsedJson = previewState._parsedJson;
    let isJsonFile = Boolean(previewState._isJsonFile);
    if (!previewState._jsonChecked && data.kind === 'text' && extLower === 'json' && typeof data.content === 'string') {
      previewState._jsonChecked = true;
      try {
        parsedJson = JSON.parse(data.content);
        isJsonFile = true;
        previewState._parsedJson = parsedJson;
        previewState._isJsonFile = true;
      } catch {}
    }

    if (isMdFile) {
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'rb-pill-btn';
      modeBtn.textContent = mdRaw ? '渲染' : '源码';
      modeBtn.onclick = () => { previewState.mdRaw = !previewState.mdRaw; renderPreviewPane(); };
      tools.append(modeBtn);
    }
    if (isHtmlFile) {
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'rb-pill-btn';
      modeBtn.textContent = htmlRaw ? '预览' : '源码';
      modeBtn.onclick = () => { previewState.htmlRaw = !previewState.htmlRaw; renderPreviewPane(); };
      tools.append(modeBtn);
    }
    if (isSvgFile) {
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'rb-pill-btn';
      modeBtn.textContent = svgRaw ? '预览' : '源码';
      modeBtn.onclick = () => { previewState.svgRaw = !previewState.svgRaw; renderPreviewPane(); };
      tools.append(modeBtn);
    }
    if (isCsvFile) {
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'rb-pill-btn';
      modeBtn.textContent = richRaw ? '表格' : '源码';
      modeBtn.onclick = () => { previewState.richRaw = !previewState.richRaw; renderPreviewPane(); };
      tools.append(modeBtn);
    }
    if (isJsonFile) {
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'rb-pill-btn';
      modeBtn.textContent = richRaw ? '树视图' : '源码';
      modeBtn.onclick = () => { previewState.richRaw = !previewState.richRaw; renderPreviewPane(); };
      tools.append(modeBtn);
    }

    if (!data.outsideWorkspace && data.kind !== 'directory') {
      const refBtn = document.createElement('button');
      refBtn.type = 'button';
      refBtn.className = 'icon-btn';
      refBtn.title = '插入引用到对话 (@)';
      refBtn.append(icon('link-outline', { size: 14 }));
      refBtn.onclick = () => onInsertReference?.(path);
      tools.append(refBtn);
    }

    const flashIcon = (btn, origName, size = 14) => {
      btn.replaceChildren(icon('check-outline', { size }));
      setTimeout(() => {
        if (btn.isConnected) btn.replaceChildren(icon(origName, { size }));
      }, 1500);
    };

    const copyFileBtn = document.createElement('button');
    copyFileBtn.type = 'button';
    copyFileBtn.className = 'icon-btn';
    copyFileBtn.title = '复制文件（可直接粘贴到访达/微信等）';
    copyFileBtn.append(icon('deliver-doc', { size: 14 }));
    copyFileBtn.onclick = async () => {
      const ok = await onCopyFile?.(targetPath);
      if (ok) flashIcon(copyFileBtn, 'deliver-doc', 14);
    };

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'icon-btn';
    copyBtn.title = '复制文件地址';
    copyBtn.append(icon('copy-outline', { size: 14 }));
    copyBtn.onclick = async () => {
      let ok = false;
      if (onCopyPath) {
        ok = (await onCopyPath(targetPath)) !== false;
      } else {
        try {
          await navigator.clipboard.writeText(targetPath);
          status('已复制文件地址');
          ok = true;
        } catch {}
      }
      if (ok) flashIcon(copyBtn, 'copy-outline', 14);
    };

    const finderBtn = document.createElement('button');
    finderBtn.type = 'button';
    finderBtn.className = 'icon-btn';
    finderBtn.title = '在访达中显示';
    finderBtn.append(icon('folder-open-outline', { size: 14 }));
    finderBtn.onclick = async () => {
      try { await api(`chats/${chat.id}/open-in`, { target: 'finder', path: targetPath }); }
      catch (err) { status(err.message, true); }
    };

    const openAppBtn = document.createElement('button');
    openAppBtn.type = 'button';
    openAppBtn.className = 'icon-btn';
    openAppBtn.title = '用默认应用打开';
    openAppBtn.append(icon('right-up-outline', { size: 14 }));
    openAppBtn.onclick = async () => {
      try { await api(`chats/${chat.id}/open-in`, { target: 'default', path: targetPath }); }
      catch (err) { status(err.message, true); }
    };

    const closePreviewBtn = document.createElement('button');
    closePreviewBtn.type = 'button';
    closePreviewBtn.className = 'icon-btn';
    closePreviewBtn.title = '关闭当前预览';
    closePreviewBtn.append(icon('close-outline', { size: 14 }));
    closePreviewBtn.onclick = () => {
      previewRequestSeq++;
      abortCodeRender();
      previewState = null;
      previewLoading = false;
      previewRenderedKey = '';
      previewImgEl = null;
      previewImgMetaEl = null;
      previewTabLabel.textContent = '预览';
      syncTabVisibility();
      updateFilesActiveRow('');
    };

    tools.append(copyFileBtn, copyBtn, finderBtn, openAppBtn, closePreviewBtn);
    previewHeader.append(pathEl);
    if (outBadge) previewHeader.append(outBadge);
    previewHeader.append(tools);

    if (data.kind === 'directory') {
      const dirBar = document.createElement('div');
      dirBar.className = 'rb-dir-bar';
      const note = document.createElement('span');
      note.textContent = `目录 · 共 ${data.entries?.length || 0} 项` + (data.truncated ? '（已截断）' : '');
      const dirActions = document.createElement('div');
      dirActions.className = 'rb-preview-tools';
      const openFinderBtn = document.createElement('button');
      openFinderBtn.type = 'button';
      openFinderBtn.className = 'rb-pill-btn';
      openFinderBtn.textContent = '在访达中打开';
      openFinderBtn.onclick = () => void api(`chats/${chat.id}/open-in`, { target: 'finder', path: targetPath }).catch(e => status(e.message, true));
      dirActions.append(openFinderBtn);
      if (data.outsideWorkspace && onAddWorkspace) {
        const addWsBtn = document.createElement('button');
        addWsBtn.type = 'button';
        addWsBtn.className = 'rb-pill-btn';
        addWsBtn.textContent = '添加为工作区';
        addWsBtn.onclick = () => void onAddWorkspace(targetPath);
        dirActions.append(addWsBtn);
      }
      dirBar.append(note, dirActions);
      previewBody.append(dirBar);

      if (!data.entries?.length) {
        const empty = document.createElement('p');
        empty.className = 'rb-empty';
        empty.textContent = '空目录';
        previewBody.append(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      for (const entry of data.entries) {
        const row = document.createElement('div');
        row.className = 'rb-tree-row';
        row.style.setProperty('--depth', '0');
        const glyph = document.createElement('span');
        glyph.className = 'rb-tree-glyph';
        glyph.append(icon(entry.isDir ? 'folder-close' : 'deliver-doc', { size: 14 }));
        const label = document.createElement('span');
        label.className = 'rb-tree-label';
        label.textContent = entry.name;
        label.title = entry.absPath || entry.path;
        row.append(glyph, label);
        row.onclick = () => void openFile(entry.path);
        row.oncontextmenu = (e) => {
          if (!onFileContextMenu) return;
          e.preventDefault();
          e.stopPropagation();
          onFileContextMenu(e, entry.absPath || entry.path);
        };
        frag.append(row);
      }
      previewBody.append(frag);
      return;
    }

    if (isHtmlFile && !htmlRaw) {
      const frame = document.createElement('iframe');
      frame.className = 'rb-html-frame';
      frame.setAttribute('sandbox', 'allow-scripts');
      const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
      const qs = new URLSearchParams({
        path: data.path || path,
        theme,
        key: typeof getKey === 'function' ? getKey() : ''
      });
      const endpoint = isArtifact ? 'artifact-raw' : 'file-raw';
      frame.src = `/api/chats/${encodeURIComponent(chat.id)}/${endpoint}?${qs}`;
      previewBody.append(frame);
      return;
    }

    if (isPdfFile) {
      const bar = document.createElement('div');
      bar.className = 'rb-image-toolbar';
      const meta = document.createElement('span');
      meta.textContent = `PDF 文档 · ${formatBytes(data.size)}`;
      const openDef = document.createElement('button');
      openDef.type = 'button';
      openDef.className = 'rb-pill-btn';
      openDef.textContent = '用预览应用打开';
      openDef.onclick = () => void api(`chats/${chat.id}/open-in`, { target: 'default', path: targetPath }).catch(e => status(e.message, true));
      bar.append(meta, openDef);

      const frame = document.createElement('iframe');
      frame.className = 'rb-pdf-frame';
      const qs = new URLSearchParams({
        path: data.path || path,
        key: typeof getKey === 'function' ? getKey() : ''
      });
      const endpoint = isArtifact ? 'artifact-raw' : 'file-raw';
      frame.src = `/api/chats/${encodeURIComponent(chat.id)}/${endpoint}?${qs}`;
      previewBody.append(bar, frame);
      return;
    }

    if (data.kind === 'image' && !(isSvgFile && svgRaw)) {
      const fileName = path.split('/').pop() || path;
      const localPath = data.path || path;
      const bar = document.createElement('div');
      bar.className = 'rb-image-toolbar';
      const meta = document.createElement('span');
      meta.textContent = `${(data.ext || 'IMG').toUpperCase()} · ${formatBytes(data.size)} · ${Math.round(zoom * 100)}%`;
      const outBtn = document.createElement('button');
      outBtn.type = 'button'; outBtn.className = 'rb-pill-btn'; outBtn.textContent = '−';
      outBtn.onclick = () => { previewState.zoom = Math.max(0.25, (previewState.zoom || 1) - 0.25); renderPreviewPane(); };
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button'; resetBtn.className = 'rb-pill-btn'; resetBtn.textContent = '100%';
      resetBtn.onclick = () => { previewState.zoom = 1; renderPreviewPane(); };
      const inBtn = document.createElement('button');
      inBtn.type = 'button'; inBtn.className = 'rb-pill-btn'; inBtn.textContent = '+';
      inBtn.onclick = () => { previewState.zoom = Math.min(3, (previewState.zoom || 1) + 0.25); renderPreviewPane(); };

      const stage = document.createElement('div');
      stage.className = 'rb-image-stage' + (isSvgFile ? ' is-svg-stage' : '');
      const img = document.createElement('img');
      if (data.dataUrl) {
        img.src = data.dataUrl;
      } else if (isArtifact) {
        const qs = new URLSearchParams({ path: localPath, key: typeof getKey === 'function' ? getKey() : '' });
        img.src = `/api/chats/${encodeURIComponent(chat.id)}/artifact-raw?${qs}`;
      } else {
        const qs = new URLSearchParams({ path: localPath, key: typeof getKey === 'function' ? getKey() : '' });
        img.src = `/api/chats/${encodeURIComponent(chat.id)}/file-raw?${qs}`;
      }
      img.alt = path;
      img.dataset.imgName = fileName;
      img.dataset.imgFilename = fileName;
      img.dataset.localPath = localPath;
      img.draggable = false;
      img.title = '点击放大 · 右键复制/下载';
      img.style.cursor = 'zoom-in';
      img.style.transform = `scale(${zoom})`;
      img.onclick = () => onPreviewImage?.(img.src, fileName, { localPath, filename: fileName });
      previewImgMetaEl = meta;
      previewImgEl = img;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button'; copyBtn.className = 'rb-pill-btn'; copyBtn.title = '复制图片到剪贴板';
      const copyLbl = document.createTextNode('复制');
      copyBtn.append(icon('copy-outline', { size: 13 }), copyLbl);
      let copyResetTimer = 0;
      copyBtn.onclick = async () => {
        if (!onCopyImage) return;
        const ok = await onCopyImage({ src: img.src, name: fileName, filename: fileName, localPath, imgEl: img });
        if (ok) {
          clearTimeout(copyResetTimer);
          copyBtn.replaceChildren(icon('check-outline', { size: 13 }), document.createTextNode('已复制'));
          copyResetTimer = setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.replaceChildren(icon('copy-outline', { size: 13 }), document.createTextNode('复制'));
          }, 1500);
        }
      };

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button'; dlBtn.className = 'rb-pill-btn'; dlBtn.title = '下载原图';
      dlBtn.append(icon('download-outline', { size: 13 }), document.createTextNode('下载'));
      dlBtn.onclick = () => void onDownloadImage?.({ src: img.src, name: fileName, filename: fileName, localPath, imgEl: img });

      bar.append(meta, outBtn, resetBtn, inBtn, copyBtn, dlBtn);
      stage.append(img);
      previewBody.append(bar, stage);
      return;
    }

    if (data.kind === 'binary') {
      const box = document.createElement('div');
      box.className = 'rb-binary-card';
      const p = document.createElement('p');
      p.textContent = `二进制文件或超过 500 KB（${formatBytes(data.size)}），无法在侧边栏直接文本预览。`;
      const row = document.createElement('div');
      row.className = 'rb-preview-tools';
      const copyFilePill = document.createElement('button');
      copyFilePill.type = 'button';
      copyFilePill.className = 'rb-pill-btn';
      copyFilePill.textContent = '复制文件';
      copyFilePill.onclick = () => onCopyFile?.(targetPath);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rb-pill-btn';
      btn.textContent = '在访达中显示';
      btn.onclick = () => void api(`chats/${chat.id}/open-in`, { target: 'finder', path: targetPath }).catch(e => status(e.message, true));
      const defBtn = document.createElement('button');
      defBtn.type = 'button';
      defBtn.className = 'rb-pill-btn';
      defBtn.textContent = '用默认应用打开';
      defBtn.onclick = () => void api(`chats/${chat.id}/open-in`, { target: 'default', path: targetPath }).catch(e => status(e.message, true));
      row.append(copyFilePill, btn, defBtn);
      box.append(p, row);
      previewBody.append(box);
      return;
    }

    if (isCsvFile && !richRaw) {
      renderCsvPreview(previewBody, data.content, extLower, previewState, { onCopyText });
      return;
    }

    if (isJsonFile && !richRaw) {
      renderJsonTreePreview(previewBody, parsedJson, previewState, { onCopyText });
      return;
    }

    if (isMdFile && !mdRaw) {
      const mdWrap = document.createElement('div');
      mdWrap.className = 'rb-md-preview';
      renderMarkdown(mdWrap, data.content, {
        chatId: chat?.id || '',
        authKey: typeof getKey === 'function' ? getKey() : '',
        basePath: data.path || path,
        theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
        onOpenFile: (p, l) => void openFile(p, l),
        onOpenArtifact: (p) => void openArtifact(p),
        onPreviewImage: (src, name, meta) => onPreviewImage?.(src, name, meta),
        onCopyImage,
        onDownloadImage,
        onFileContextMenu: (e, p, l) => onFileContextMenu?.(e, p, l),
        onCopy: (txt) => onCopyText ? onCopyText(txt, '已复制代码') : false
      });
      previewBody.append(mdWrap);
      return;
    }

    // Progressive viewport-first highlighted code view
    createProgressiveCodeView(previewBody, data, line, previewState._id);
  }

  async function openArtifact(rawPath) {
    if (!chat) return;
    const reqSeq = ++previewRequestSeq;
    const targetChatId = chat.id;
    const sameOpen = Boolean(
      previewState &&
      previewState.isArtifact &&
      (previewState.path === rawPath || previewState.absPath === rawPath || previewState.data?.path === rawPath)
    );
    if (!sameOpen) {
      abortCodeRender();
      previewState = null;
      previewRenderedKey = '';
      previewLoading = true;
      previewTabLabel.textContent = rawPath.split('/').filter(Boolean).pop() || '预览';
      syncTabVisibility();
      showPreviewPlaceholder('正在加载产物…');
    }
    activeTab = 'preview';
    if (!open) toggle(true);
    else setTab('preview');
    try {
      const qs = new URLSearchParams({ path: rawPath });
      const data = await (await api(`chats/${targetChatId}/artifact?${qs}`)).json();
      if (reqSeq !== previewRequestSeq || chat?.id !== targetChatId) return;
      previewLoading = false;
      if (
        sameOpen &&
        previewState?.data &&
        previewState.data.kind === data.kind &&
        previewState.data.ext === data.ext &&
        previewState.data.content === data.content &&
        previewState.data.size === data.size
      ) {
        return;
      }
      previewState = {
        _id: ++previewStateSeq,
        path: data.path || rawPath,
        absPath: data.absPath || rawPath,
        data,
        line: undefined,
        mdRaw: false,
        htmlRaw: false,
        isArtifact: true,
        zoom: 1
      };
      syncTabVisibility();
      if (activeTab === 'preview') renderPreviewPane();
    } catch (err) {
      if (reqSeq !== previewRequestSeq || chat?.id !== targetChatId) return;
      previewLoading = false;
      if (!sameOpen) {
        previewState = null;
        previewRenderedKey = '';
        syncTabVisibility();
        showPreviewPlaceholder(err.message, true);
      } else {
        status(err.message, true);
      }
    }
  }

  async function openFile(relPath, line) {
    if (!chat) return;
    const reqSeq = ++previewRequestSeq;
    const targetChatId = chat.id;
    const sameOpen = Boolean(
      previewState &&
      !previewState.isArtifact &&
      (previewState.path === relPath || previewState.absPath === relPath || previewState.data?.path === relPath)
    );
    if (!sameOpen) {
      abortCodeRender();
      previewState = null;
      previewRenderedKey = '';
      previewLoading = true;
      previewTabLabel.textContent = relPath.split('/').filter(Boolean).pop() || '预览';
      syncTabVisibility();
      showPreviewPlaceholder('正在读取文件…');
    } else if (line) {
      previewState.line = line;
      if (activeCodeView && activeCodeView.stateId === previewState._id) {
        activeCodeView.focusLine(line);
      }
    }
    activeTab = 'preview';
    if (!open) toggle(true);
    else setTab('preview');
    updateFilesActiveRow(relPath);
    try {
      const qs = new URLSearchParams({ path: relPath });
      const data = await (await api(`chats/${targetChatId}/file?${qs}`)).json();
      if (reqSeq !== previewRequestSeq || chat?.id !== targetChatId) return;
      previewLoading = false;
      if (
        sameOpen &&
        previewState?.data &&
        previewState.data.kind === data.kind &&
        previewState.data.ext === data.ext &&
        previewState.data.content === data.content &&
        previewState.data.size === data.size
      ) {
        previewState.line = line;
        if (activeCodeView && activeCodeView.stateId === previewState._id) {
          activeCodeView.focusLine(line);
        } else if (activeTab === 'preview') {
          renderPreviewPane();
        }
        return;
      }
      previewState = {
        _id: ++previewStateSeq,
        path: data.path || relPath,
        absPath: data.absPath || relPath,
        data,
        line,
        mdRaw: false,
        zoom: 1
      };
      syncTabVisibility();
      if (activeTab === 'preview') renderPreviewPane();
      updateFilesActiveRow(previewState.path);
    } catch (err) {
      if (reqSeq !== previewRequestSeq || chat?.id !== targetChatId) return;
      previewLoading = false;
      if (!sameOpen) {
        previewState = null;
        previewRenderedKey = '';
        syncTabVisibility();
        showPreviewPlaceholder(err.message, true);
      } else {
        status(err.message, true);
      }
    }
  }

  // --- Terminal Pane ---
  const termTop = document.createElement('div');
  termTop.className = 'rb-term-top';
  const termCwd = document.createElement('span');
  termCwd.className = 'rb-term-cwd';
  const termBtns = document.createElement('div');
  termBtns.className = 'rb-term-actions';

  const sysTermBtn = document.createElement('button');
  sysTermBtn.type = 'button';
  sysTermBtn.className = 'rb-pill-btn';
  sysTermBtn.textContent = '系统终端';
  sysTermBtn.title = '在 macOS 终端中打开工作区目录';
  sysTermBtn.onclick = () => {
    if (!chat) return;
    void api(`chats/${chat.id}/open-in`, { target: 'terminal' }).catch(e => status(e.message, true));
  };

  const cliTermBtn = document.createElement('button');
  cliTermBtn.type = 'button';
  cliTermBtn.className = 'rb-pill-btn';
  cliTermBtn.textContent = '打开 agy CLI';
  cliTermBtn.onclick = () => { onOpenCli?.(chat?.cwd); };

  const clearTermBtn = document.createElement('button');
  clearTermBtn.type = 'button';
  clearTermBtn.className = 'icon-btn';
  clearTermBtn.title = '清空终端记录';
  clearTermBtn.append(icon('trash-outline', { size: 14 }));

  termBtns.append(sysTermBtn, cliTermBtn, clearTermBtn);
  termTop.append(termCwd, termBtns);

  const termLog = document.createElement('div');
  termLog.className = 'rb-term-log';

  const termForm = document.createElement('form');
  termForm.className = 'rb-term-form';
  const termPrompt = document.createElement('span');
  termPrompt.className = 'rb-term-prompt';
  termPrompt.textContent = '$';
  const termInput = document.createElement('input');
  termInput.type = 'text';
  termInput.placeholder = '输入 shell 命令并按 Enter 执行…';
  termInput.autocomplete = 'off';
  termInput.spellcheck = false;
  termForm.append(termPrompt, termInput);
  panes.terminal.append(termTop, termLog, termForm);

  function getTermStore() {
    if (!chat) return { items: [], cmds: [] };
    if (!termHistoryByChat.has(chat.id)) termHistoryByChat.set(chat.id, { items: [], cmds: [] });
    return termHistoryByChat.get(chat.id);
  }

  function renderTerminalPane() {
    termCwd.textContent = chat?.cwd || '';
    termCwd.title = chat?.cwd || '';
    const store = getTermStore();
    const last = store.items[store.items.length - 1];
    const nextKey = `${chat?.id || ''}:${store.items.length}:${last ? (last.pending ? 'p' : `${last.code}:${last.durationMs}`) : ''}`;
    if (terminalRenderedKey === nextKey && termLog.childElementCount > 0) return;
    terminalRenderedKey = nextKey;
    termLog.replaceChildren();
    if (!store.items.length) {
      const empty = document.createElement('p');
      empty.className = 'rb-empty';
      empty.textContent = '在当前工作区目录运行快捷命令（每次命令在独立 zsh 子进程中执行，限时 30s）。';
      termLog.append(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const entry of store.items) {
      const item = document.createElement('div');
      item.className = 'rb-term-entry';
      const head = document.createElement('div');
      head.className = 'rb-term-entry-head';
      const cmdSpan = document.createElement('code');
      cmdSpan.textContent = '$ ' + entry.command;
      const badge = document.createElement('span');
      badge.className = 'rb-exit-badge ' + (entry.pending ? 'is-pending' : entry.code === 0 ? 'is-ok' : 'is-err');
      badge.textContent = entry.pending ? '运行中…' : `exit ${entry.code} · ${entry.durationMs}ms`;
      head.append(cmdSpan, badge);
      item.append(head);
      if (entry.stdout) {
        const out = document.createElement('pre');
        out.className = 'rb-term-out';
        out.textContent = entry.stdout;
        item.append(out);
      }
      if (entry.stderr) {
        const err = document.createElement('pre');
        err.className = 'rb-term-out is-err';
        err.textContent = entry.stderr;
        item.append(err);
      }
      frag.append(item);
    }
    termLog.append(frag);
    termLog.scrollTop = termLog.scrollHeight;
  }

  clearTermBtn.onclick = () => {
    const store = getTermStore();
    store.items = [];
    terminalRenderedKey = '';
    renderTerminalPane();
  };

  termInput.onkeydown = (e) => {
    const store = getTermStore();
    if (e.key === 'ArrowUp' && store.cmds.length) {
      e.preventDefault();
      if (termCmdIndex < store.cmds.length - 1) termCmdIndex++;
      termInput.value = store.cmds[store.cmds.length - 1 - termCmdIndex] || '';
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (termCmdIndex > 0) {
        termCmdIndex--;
        termInput.value = store.cmds[store.cmds.length - 1 - termCmdIndex] || '';
      } else {
        termCmdIndex = -1;
        termInput.value = '';
      }
    }
  };

  termForm.onsubmit = async (e) => {
    e.preventDefault();
    if (!chat) return;
    const command = termInput.value.trim();
    if (!command) return;
    const store = getTermStore();
    store.cmds.push(command);
    termCmdIndex = -1;
    termInput.value = '';
    const record = { command, pending: true, stdout: '', stderr: '', code: 0, durationMs: 0 };
    store.items.push(record);
    renderTerminalPane();
    try {
      const res = await (await api(`chats/${chat.id}/exec`, { command })).json();
      record.pending = false;
      record.code = res.code;
      record.stdout = res.stdout || '';
      record.stderr = res.stderr || '';
      record.durationMs = res.durationMs || 0;
    } catch (err) {
      record.pending = false;
      record.code = 1;
      record.stderr = err.message;
    }
    renderTerminalPane();
    void refreshChanges(true);
  };

  function setTab(tab) {
    activeTab = tab;
    for (const [id, btn] of Object.entries(tabButtons)) {
      btn.setAttribute('aria-selected', String(id === tab));
    }
    for (const [id, el] of Object.entries(panes)) {
      el.hidden = id !== tab;
    }
    if (!open || tab !== 'preview') {
      pauseCodeRender();
    }
    swarmView.setVisible(open && tab === 'swarm');
    parkingView.setVisible(open && tab === 'parking');
    if (tab === 'overview') {
      if (overviewData && !overviewRenderedFingerprint) renderOverviewPane();
      if (!overviewData || Date.now() - overviewLastFetchedAt > 2000) {
        void refreshOverview(false, false);
      }
    } else if (tab === 'files') {
      void renderFilesPane(false);
    } else if (tab === 'changes') {
      if (changesData && !changesRenderedFingerprint) renderChangesPane();
      if (!changesData || Date.now() - changesLastFetchedAt > 2000) {
        void refreshChanges(false);
      }
    } else if (tab === 'preview') {
      renderPreviewPane();
    } else if (tab === 'terminal') {
      renderTerminalPane();
      requestAnimationFrame(() => {
        if (open && activeTab === 'terminal') termInput.focus();
      });
    }
  }

  function toggle(force) {
    const nextOpen = force === undefined ? !open : !!force;
    const nextFullscreen = nextOpen ? fullscreen : false;
    if (nextOpen === open && nextFullscreen === fullscreen) return;
    open = nextOpen;
    fullscreen = nextFullscreen;
    if (!open) fsBtn.setAttribute('aria-pressed', 'false');
    onLayoutChange?.({ open, fullscreen });
    if (!open) {
      pauseCodeRender();
      swarmView.setVisible(false);
      parkingView.setVisible(false);
      return;
    }
    setTab(activeTab);
  }

  function setFullscreen(force) {
    const nextFullscreen = force === undefined ? !fullscreen : !!force;
    const nextOpen = nextFullscreen ? true : open;
    if (nextFullscreen === fullscreen && nextOpen === open) return;
    fullscreen = nextFullscreen;
    open = nextOpen;
    fsBtn.setAttribute('aria-pressed', String(fullscreen));
    onLayoutChange?.({ open, fullscreen });
    if (open) {
      swarmView.setVisible(activeTab === 'swarm');
      parkingView.setVisible(activeTab === 'parking');
    }
  }

  function setChat(nextChat) {
    const changed = chat?.id !== nextChat?.id;
    const cwdChanged = (chat?.cwd || '') !== (nextChat?.cwd || '');
    chat = nextChat;
    if (changed || cwdChanged) {
      previewRequestSeq++;
      abortCodeRender();
      previewState = null;
      previewLoading = false;
      previewRenderedKey = '';
      previewImgEl = null;
      previewImgMetaEl = null;
      changesData = null;
      changesFingerprint = '';
      changesRenderedFingerprint = '';
      changesLastFetchedAt = 0;
      changesInFlight = null;
      overviewData = null;
      overviewFingerprint = '';
      overviewRenderedFingerprint = '';
      overviewLastFetchedAt = 0;
      overviewInFlight = null;
      filesRenderedKey = '';
      terminalRenderedKey = '';
      if (previewTabLabel) previewTabLabel.textContent = '预览';
      if (overviewBadge) overviewBadge.hidden = true;
      if (changesBadge) changesBadge.hidden = true;
      expandedSubagents.clear();
      subagentTranscriptCache.clear();
      expandedDiffs.clear();
      termCmdIndex = -1;
      if (changed && nextChat?.swarm?.active && activeTab === 'files') {
        activeTab = 'swarm';
      }
    }
    updateSwarmBadge(nextChat?.swarm || null);
    updateParkingBadge(nextChat?.parking || null);
    swarmView.setChat(nextChat);
    parkingView.setProject(nextChat?.cwd || '', '');
    syncTabVisibility();
    if (open && (changed || cwdChanged)) {
      setTab(activeTab);
    }
    if (chat && (changed || cwdChanged)) {
      if (activeTab !== 'changes') void refreshChanges(true);
      if (activeTab !== 'overview') void refreshOverview(false, true);
    }
  }

  function openSwarm(subTab) {
    swarmActive = true;
    activeTab = 'swarm';
    syncTabVisibility();
    if (!open) toggle(true);
    else setTab('swarm');
    if (subTab) swarmView.openSubTab(subTab);
  }

  function openParking(cwd, title = '') {
    parkingManaged = true;
    activeTab = 'parking';
    if (cwd) parkingView.setProject(cwd, title);
    syncTabVisibility();
    if (!open) toggle(true);
    else setTab('parking');
  }

  function notifySwarmUpdate(summary) {
    updateSwarmBadge(summary || null);
    swarmView.notifyUpdate();
  }

  syncTabVisibility();
  setTab('files');

  return {
    setChat,
    openFile,
    openArtifact,
    openSwarm,
    openParking,
    refreshParking: () => parkingView.refresh(),
    markParkingTidyStarted: (cwd, chatId, snapshotKeys) => parkingView.markTidyStarted(cwd, chatId, snapshotKeys),
    notifyParkingChatDone: (chatId, hasError) => parkingView.notifyChatTurnDone(chatId, hasError),
    notifySwarmUpdate,
    refreshChanges: () => refreshChanges(true),
    refreshOverview: (clearSubCache = false) => refreshOverview(clearSubCache, true),
    refreshTree: () => {
      dirCache.clear();
      filesQueryCache.clear();
      filesCacheVersion++;
      filesRenderedKey = '';
      return renderFilesPane(true);
    },
    setTab,
    activeTab: () => activeTab,
    toggle,
    isOpen: () => open,
    isFullscreen: () => fullscreen,
    setFullscreen
  };
}
