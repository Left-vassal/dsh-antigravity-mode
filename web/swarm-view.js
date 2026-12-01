import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '' && text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

// ---------------------------------------------------------------------------
// Pixel Bee Sprite Engine (ported from Antigravity native swarm_board/hive.js,
// pure Canvas 2D pixel shading, zero HTML string injection)
// ---------------------------------------------------------------------------

const HUE_PRESETS = { coordinator: 46, monitor: 205, narrator: 275 };
const PALETTE_HUES = [12, 150, 262, 330, 196, 228, 96, 28, 290, 175, 350, 60];

function hashName(str) {
  let h = 7;
  for (const ch of String(str || '')) {
    h = ((h * 31) + ch.charCodeAt(0)) >>> 0;
  }
  return h;
}

export function beeHueOf(name) {
  const key = String(name || '');
  if (Object.prototype.hasOwnProperty.call(HUE_PRESETS, key)) return HUE_PRESETS[key];
  const base = key.replace(/-\d+$/, '');
  if (Object.prototype.hasOwnProperty.call(HUE_PRESETS, base)) return HUE_PRESETS[base];
  return PALETTE_HUES[hashName(base) % PALETTE_HUES.length];
}

function hslToHex(h, s, l) {
  const hh = ((h % 360) + 360) % 360;
  const ss = s / 100;
  const ll = l / 100;
  const k = (n) => (n + hh / 30) % 12;
  const a = ss * Math.min(ll, 1 - ll);
  const f = (n) => ll - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

function shiftHue(h, target, amt) {
  const d = ((target - h + 540) % 360) - 180;
  return h + d * amt;
}

function beeRamp(name) {
  const h = beeHueOf(name);
  return {
    spec: hslToHex(shiftHue(h, 55, 0.28), 96, 90),
    hi: hslToHex(shiftHue(h, 55, 0.18), 90, 74),
    mid: hslToHex(h, 78, 60),
    sh: hslToHex(shiftHue(h, 265, 0.22), 58, 44),
    ol: hslToHex(shiftHue(h, 265, 0.35), 42, 19),
    skh: hslToHex(shiftHue(h, 265, 0.15), 20, 30),
    sk: hslToHex(shiftHue(h, 265, 0.3), 24, 18),
    skd: hslToHex(shiftHue(h, 265, 0.45), 32, 10)
  };
}

export function beeAccentColor(name) {
  return hslToHex(beeHueOf(name), 78, 58);
}

const LIGHT_DIR = (() => {
  const raw = [-0.42, -0.62, 0.66];
  const len = Math.hypot(...raw);
  return raw.map((v) => v / len);
})();
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function expandRows(spec) {
  const pts = [];
  for (const [y, x0, x1] of spec) {
    for (let x = x0; x <= x1; x++) pts.push([x, y]);
  }
  return pts;
}

export function drawBee(cv, name, state = 'working', frame = 0) {
  const W = 22;
  const H = 18;
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d');
  if (!c) return;
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, W, H);

  const R = beeRamp(name);
  const queen = name === 'coordinator';
  const landed = state === 'waiting' || state === 'parked' || state === 'landed' || state === 'killed';
  const asleep = state === 'waiting' || state === 'parked';

  const put = (x, y, col) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    c.fillStyle = col;
    c.fillRect(x, y, 1, 1);
  };

  const cx = 11;
  const cy = 10.5;
  const rx = 7.3;
  const ry = 4.8;
  const inside = (x, y) => {
    const nx = (x + 0.5 - cx) / rx;
    const ny = (y + 0.5 - cy) / ry;
    return nx * nx + ny * ny <= 1;
  };
  const isStripe = (x, y) => {
    const ny = (y + 0.5 - cy) / ry;
    const u = x + 0.5 + 1.15 * ny * ny;
    return (u > 10.6 && u < 12.5) || (u > 14.3 && u < 16.1) || u > 17.9;
  };

  const drawWing = (pts, glint) => {
    const set = new Set(pts.map((p) => p.join(',')));
    for (const [x, y] of pts) {
      const edge = N4.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`));
      put(x, y, edge ? 'rgba(140,160,192,0.9)' : 'rgba(255,255,255,0.75)');
    }
    if (glint) {
      const inner = pts
        .filter(([x, y]) => !N4.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`)))
        .sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
      if (inner[0]) put(inner[0][0], inner[0][1], '#FFFFFF');
    }
  };

  let backWing = null;
  let frontWing;
  if (landed) {
    frontWing = expandRows([[5, 14, 17], [6, 13, 18]]);
  } else if (frame === 0) {
    backWing = expandRows([[1, 16, 17], [2, 16, 18], [3, 15, 18], [4, 15, 17], [5, 15, 16]]);
    frontWing = expandRows([[0, 13, 14], [1, 12, 15], [2, 11, 15], [3, 11, 14], [4, 11, 13], [5, 11, 12]]);
  } else {
    backWing = expandRows([[3, 16, 18], [4, 15, 19], [5, 16, 18]]);
    frontWing = expandRows([[3, 13, 16], [4, 12, 17], [5, 12, 17], [6, 13, 15]]);
  }
  if (backWing) drawWing(backWing, false);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!inside(x, y)) continue;
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const rr = Math.min(1, nx * nx + ny * ny);
      const nz = Math.sqrt(1 - rr);
      const intensity = nx * LIGHT_DIR[0] + ny * LIGHT_DIR[1] + nz * LIGHT_DIR[2];
      const col = isStripe(x, y)
        ? (intensity > 0.8 ? R.skh : intensity > 0.3 ? R.sk : R.skd)
        : (intensity > 0.965 ? R.spec : intensity > 0.78 ? R.hi : intensity > 0.26 ? R.mid : R.sh);
      put(x, y, col);
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (inside(x, y)) continue;
      const nbs = N4.filter(([dx, dy]) => inside(x + dx, y + dy));
      if (!nbs.length) continue;
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const n = Math.hypot(nx, ny) || 1;
      const d = (nx / n) * LIGHT_DIR[0] + (ny / n) * LIGHT_DIR[1];
      const nextToStripe = nbs.some(([dx, dy]) => isStripe(x + dx, y + dy));
      put(x, y, (d > 0.5 && !nextToStripe) ? R.sh : R.ol);
    }
  }

  // Stinger & cheeks
  put(19, 10, R.ol);
  put(20, 10, R.ol);
  if (asleep || state === 'killed') {
    put(6, 10, R.ol);
    put(7, 10, R.ol);
  } else {
    put(6, 9, '#FFFFFF');
    put(7, 9, R.skd);
    put(6, 10, R.skd);
    put(7, 10, R.skd);
  }
  put(5, 11, 'rgba(255,128,150,0.55)');
  put(4, 11, 'rgba(255,128,150,0.35)');

  // Crown for queen coordinator, antennae for workers
  if (queen) {
    const g1 = '#F7CE5B';
    const g2 = '#FFE9A6';
    const g3 = '#C98A2B';
    for (const [x, y] of [[5, 5], [6, 5], [7, 5], [8, 5], [9, 5]]) put(x, y, g1);
    put(5, 4, g2);
    put(7, 4, g2);
    put(9, 4, g2);
    put(7, 3, g2);
    put(5, 5, g3);
    put(9, 5, g3);
    put(7, 5, '#E4566A');
  } else {
    for (const [x, y] of [[7, 5], [6, 4], [5, 3]]) put(x, y, R.ol);
    put(4, 3, R.sk);
    for (const [x, y] of [[9, 5], [9, 4], [9, 3]]) put(x, y, R.ol);
    put(8, 2, R.sk);
  }

  drawWing(frontWing, true);

  if (asleep) {
    const zCol = '#8C90A6';
    for (const [x, y] of [[0, 0], [1, 0], [2, 0], [3, 0], [2, 1], [1, 2], [0, 3], [1, 3], [2, 3], [3, 3]]) {
      put(x, y, zCol);
    }
  }
}

const spriteCache = new Map();
function getCachedBeeCanvas(name, state, frame) {
  const k = `${name}\0${state}\0${frame}`;
  let cv = spriteCache.get(k);
  if (!cv) {
    if (spriteCache.size > 512) spriteCache.clear();
    cv = document.createElement('canvas');
    drawBee(cv, name, state, frame);
    spriteCache.set(k, cv);
  }
  return cv;
}

function blitBee(dst, name, state, frame) {
  const src = getCachedBeeCanvas(name, state, frame);
  dst.width = src.width;
  dst.height = src.height;
  const ctx = dst.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, src.width, src.height);
  ctx.drawImage(src, 0, 0);
}

export function createBeeSprite(name = 'coordinator', state = 'working', { size = 'md' } = {}) {
  const normalizedState = state === 'killed' ? 'killed' : (state === 'waiting' || state === 'parked' || state === 'landed' ? 'waiting' : 'working');
  const box = el('span', `sw-bee-box is-${size} is-${normalizedState}`);
  box.dataset.state = normalizedState;
  const wrap = el('span', 'sw-bee-wrap');
  const c0 = document.createElement('canvas');
  c0.className = 'sw-bee-frame sw-bee-f0';
  blitBee(c0, name, normalizedState, 0);
  wrap.append(c0);
  if (normalizedState === 'working') {
    const c1 = document.createElement('canvas');
    c1.className = 'sw-bee-frame sw-bee-f1';
    blitBee(c1, name, normalizedState, 1);
    wrap.append(c1);
  }
  box.append(wrap);
  return box;
}

// ---------------------------------------------------------------------------
// Formatting & Mention Rich Token Renderer (Zero HTML injection)
// ---------------------------------------------------------------------------

const ROLE_LABELS = {
  coordinator: '蜂后主控',
  worker: '工蜂',
  verifier: '验证蜂',
  monitor: '巡检蜂',
  narrator: '旁白蜂'
};

function roleLabelOf(member) {
  const r = String(member?.role || 'worker').toLowerCase();
  if (ROLE_LABELS[r]) return ROLE_LABELS[r];
  if (/verifier|review|check|audit|qa/i.test(member?.name || '')) return '验证蜂';
  return r || '工蜂';
}

function statusLabelOf(member) {
  if (member?.killed) return '已终止';
  if (member?.failure?.kind === 'quota') return '额度耗尽';
  if (member?.failure) return '步骤异常';
  return member?.status === 'working' ? '干活中' : '待命中';
}

function formatBoardClock(timeStr, ts) {
  const ms = Number.isFinite(ts) ? ts : (timeStr ? Date.parse(String(timeStr).replace(' ', 'T')) : NaN);
  if (!Number.isFinite(ms)) return timeStr || '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hm = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (sameDay) return hm;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function renderRichBoardText(container, text, { memberNames = new Set(), onJumpSeq, onFilterMember }) {
  container.replaceChildren();
  const raw = String(text || '');
  // Split fenced code blocks first
  const fenceParts = raw.split(/(```[\s\S]*?```)/g);
  for (const part of fenceParts) {
    if (!part) continue;
    if (part.startsWith('```') && part.endsWith('```')) {
      const pre = el('pre', 'sw-msg-codeblock');
      const inner = part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '');
      pre.textContent = inner;
      container.append(pre);
      continue;
    }
    const lines = part.split('\n');
    lines.forEach((line, lineIdx) => {
      if (lineIdx > 0) container.append(document.createElement('br'));
      // Tokenize inline `code`, @mentions, @#channel, #seq, [done], [stall]
      const tokenRe = /(`[^`\n]+`)|(\[(?:done|stall|blocked)\])|(@#[a-z0-9-]+)|(@[a-zA-Z0-9_-]+)|(#\d+\b)/gi;
      let lastIdx = 0;
      for (const m of line.matchAll(tokenRe)) {
        const idx = m.index ?? 0;
        if (idx > lastIdx) {
          container.append(document.createTextNode(line.slice(lastIdx, idx)));
        }
        const tok = m[0];
        if (m[1]) {
          container.append(el('code', 'sw-inline-code', tok.slice(1, -1)));
        } else if (m[2]) {
          const tag = tok.toLowerCase();
          const cls = tag === '[done]' ? 'is-done' : tag === '[stall]' ? 'is-stall' : 'is-warn';
          container.append(el('span', `sw-tag-pill ${cls}`, tok));
        } else if (m[3]) {
          container.append(el('span', 'sw-mention-pill is-channel', tok));
        } else if (m[4]) {
          const targetName = tok.slice(1);
          const lower = targetName.toLowerCase();
          const isAll = lower === 'all';
          const known = isAll || memberNames.has(lower);
          if (known) {
            const pill = el('button', `sw-mention-pill ${isAll ? 'is-all' : ''}`, tok);
            pill.type = 'button';
            if (!isAll && onFilterMember) {
              pill.title = `筛选 ${targetName} 相关消息`;
              pill.onclick = (e) => {
                e.stopPropagation();
                onFilterMember(targetName);
              };
            }
            if (!isAll) pill.style.setProperty('--bee-col', beeAccentColor(targetName));
            container.append(pill);
          } else {
            container.append(document.createTextNode(tok));
          }
        } else if (m[5]) {
          const seqNum = Number(tok.slice(1));
          if (seqNum > 0 && onJumpSeq) {
            const seqBtn = el('button', 'sw-seq-pill', tok);
            seqBtn.type = 'button';
            seqBtn.title = `跳转到看板第 ${seqNum} 条消息`;
            seqBtn.onclick = (e) => {
              e.stopPropagation();
              onJumpSeq(seqNum);
            };
            container.append(seqBtn);
          } else {
            container.append(document.createTextNode(tok));
          }
        }
        lastIdx = idx + tok.length;
      }
      if (lastIdx < line.length) {
        container.append(document.createTextNode(line.slice(lastIdx)));
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Main Swarm Pane Component
// ---------------------------------------------------------------------------

const SWARM_TEMPLATES = [
  {
    title: '并行开发 + 独立验收',
    desc: '蜂后拆解模块边界，多只工蜂各自编码，验证蜂跑测试交叉把关',
    prompt: '/swarm 请把以下任务拆分为互不冲突的模块并行实现，并安排一只 verifier 工蜂运行测试与代码审查：\n'
  },
  {
    title: '多路排查复杂 Bug',
    desc: '派多只调研工蜂分别从前端、后端、日志不同假设并行排查汇总',
    prompt: '/swarm 请针对以下问题派出多只独立工蜂从不同假设方向并行排查根因，在看板交叉比对证据后给出修复方案：\n'
  },
  {
    title: '全库审查与文档补齐',
    desc: '按目录分片并行扫描安全隐患、边界缺陷并输出结构化报告',
    prompt: '/swarm 请按模块分片派出多只审查工蜂并行扫描当前项目的潜在缺陷、边界情况与优化点，汇总核实后输出报告：\n'
  }
];

export function createSwarmView({ container, api, getKey, status, onInsertPrompt, onPreviewImage, onCopyText, onBadgeChange }) {
  let chat = null;
  let visible = false;
  let snap = null;
  let etag = '';
  let subTab = 'overview'; // overview | board | members | graph | raw
  let subTabChosen = false;
  let channelFilter = '';
  let memberFilter = '';
  let searchQuery = '';
  let stickBottom = true;
  let showKilled = false;
  let expandedSeqs = new Set();
  let highlightedSeq = 0;

  // Member transcript drawer state
  let inspectedMember = null; // { name, loading, data, error }

  // Graph replay state
  let graphHideInactive = false;
  let graphExpandAll = false;
  let graphReplayIdx = -1; // -1 = Live
  let graphPlaying = false;
  let graphTimer = 0;

  // Raw file viewer state
  let rawKind = 'members';
  let rawCache = null;
  let rawLoading = false;

  let pollTimer = 0;
  let inFlight = false;

  container.replaceChildren();
  const root = el('div', 'sw-root');
  container.append(root);

  function stopGraphPlay() {
    graphPlaying = false;
    if (graphTimer) {
      clearInterval(graphTimer);
      graphTimer = 0;
    }
  }

  function resetForChat() {
    stopGraphPlay();
    snap = null;
    etag = '';
    channelFilter = '';
    memberFilter = '';
    searchQuery = '';
    stickBottom = true;
    expandedSeqs = new Set();
    highlightedSeq = 0;
    inspectedMember = null;
    graphReplayIdx = -1;
    rawCache = null;
    rawLoading = false;
    subTabChosen = false;
  }

  function syncPollLoop() {
    clearInterval(pollTimer);
    pollTimer = 0;
    if (!visible || !chat) return;
    pollTimer = setInterval(() => {
      void refresh(false);
    }, snap ? 1800 : 3200);
  }

  async function refresh(force = false) {
    if (!chat || inFlight) return;
    inFlight = true;
    const targetChatId = chat.id;
    try {
      const qs = new URLSearchParams();
      if (!force && etag) qs.set('etag', etag);
      const res = await api(`chats/${targetChatId}/swarm${qs.toString() ? '?' + qs : ''}`, undefined, 'GET', { skipBreadcrumb: true, silentError: true });
      const data = await res.json();
      if (chat?.id !== targetChatId) return;

      if (!data?.swarm) {
        const hadSwarm = Boolean(snap);
        snap = null;
        etag = '';
        onBadgeChange?.(null);
        if (hadSwarm || force || !root.childElementCount) render();
        syncPollLoop();
        return;
      }

      if (data.unchanged && snap) {
        onBadgeChange?.(data.summary || snap.summary);
        return;
      }

      const wasEmpty = !snap;
      snap = data;
      etag = data.etag || '';
      rawCache = null;

      if (wasEmpty && !subTabChosen) {
        const hasOverviewData = Boolean(snap.plan || snap.view?.json || (snap.members && snap.members.length > 0));
        subTab = hasOverviewData ? 'overview' : 'board';
      }

      onBadgeChange?.(snap.summary || null);
      render();
      syncPollLoop();
    } catch {
      // Silent retry on next poll
    } finally {
      inFlight = false;
    }
  }

  async function loadMemberTranscript(memberName) {
    if (!chat || !memberName) return;
    inspectedMember = { name: memberName, loading: true, data: null, error: '' };
    render();
    const targetChatId = chat.id;
    try {
      const qs = new URLSearchParams({ name: memberName, limit: '90' });
      const res = await api(`chats/${targetChatId}/swarm-member?${qs}`, undefined, 'GET', { silentError: true });
      const data = await res.json();
      if (chat?.id !== targetChatId || inspectedMember?.name !== memberName) return;
      inspectedMember = { name: memberName, loading: false, data, error: '' };
      render();
    } catch (err) {
      if (inspectedMember?.name !== memberName) return;
      inspectedMember = { name: memberName, loading: false, data: null, error: err?.message || '读取成员记录失败' };
      render();
    }
  }

  async function ensureRawLoaded() {
    if (!chat || rawLoading || rawCache) return;
    rawLoading = true;
    render();
    const targetChatId = chat.id;
    try {
      const res = await api(`chats/${targetChatId}/swarm?includeRaw=1`, undefined, 'GET', { silentError: true });
      const data = await res.json();
      if (chat?.id !== targetChatId) return;
      rawCache = data?.raw || { members: '', board: '', plan: '', view: '' };
    } catch {
      rawCache = { members: '', board: '', plan: '', view: '' };
    } finally {
      rawLoading = false;
      render();
    }
  }

  function jumpToBoardSeq(seq) {
    inspectedMember = null;
    channelFilter = '';
    memberFilter = '';
    searchQuery = '';
    subTab = 'board';
    subTabChosen = true;
    highlightedSeq = Number(seq) || 0;
    render();
    requestAnimationFrame(() => {
      const row = root.querySelector(`[data-seq="${highlightedSeq}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(() => {
        if (highlightedSeq === seq) {
          highlightedSeq = 0;
          row?.classList.remove('is-highlighted');
        }
      }, 2400);
    });
  }

  // --- Empty State ---
  function renderEmptyState() {
    root.replaceChildren();
    const wrap = el('div', 'sw-empty');

    const hero = el('div', 'sw-empty-hero');
    const stage = el('div', 'sw-empty-stage');
    stage.append(
      createBeeSprite('parser', 'working', { size: 'md' }),
      createBeeSprite('coordinator', 'working', { size: 'lg' }),
      createBeeSprite('verifier', 'waiting', { size: 'md' })
    );
    const title = el('h3', 'sw-empty-title', '当前会话尚未启动蜂群');
    const desc = el(
      'p',
      'sw-empty-desc',
      '蜂群模式（/swarm）会将当前对话变为「蜂后主控」，自动孵化多只独立工蜂、验证蜂与死锁巡检蜂，通过本地共享看板 @ 唤醒并行推进复杂任务。'
    );
    hero.append(stage, title, desc);

    const startBtn = el('button', 'sw-primary-btn');
    startBtn.type = 'button';
    startBtn.append(icon('sparkle', { size: 14 }), el('span', '', '在输入框填入 /swarm 立即启动'));
    startBtn.onclick = () => {
      onInsertPrompt?.('/swarm ', { replace: false });
    };
    hero.append(startBtn);

    const tplHeader = el('div', 'sw-section-label', '常用蜂群协作模板');
    const tplList = el('div', 'sw-tpl-list');
    for (const tpl of SWARM_TEMPLATES) {
      const card = el('button', 'sw-tpl-card');
      card.type = 'button';
      const head = el('div', 'sw-tpl-card-head');
      head.append(createBeeSprite(tpl.title, 'landed', { size: 'sm' }), el('strong', '', tpl.title));
      const body = el('span', 'sw-tpl-card-desc', tpl.desc);
      card.append(head, body);
      card.onclick = () => {
        onInsertPrompt?.(tpl.prompt, { replace: true });
      };
      tplList.append(card);
    }

    const tips = el('div', 'sw-empty-tips');
    tips.append(
      el('div', 'sw-tip-item', '• 蜂后只负责拆解边界与调度验收，绝不亲自改代码，防止多代理改同一文件冲突'),
      el('div', 'sw-tip-item', '• 只有被 @名字 呼叫的蜜蜂才会唤醒运行，待命中的蜜蜂零 Token 消耗'),
      el('div', 'sw-tip-item', '• 随时点击右上角全屏图标，将本看板展开为宽屏指挥台')
    );

    wrap.append(hero, tplHeader, tplList, tips);
    root.append(wrap);
  }

  // --- Member Sub-conversation Drawer ---
  function renderMemberInspector() {
    root.replaceChildren();
    const mInfo = snap?.members?.find((m) => m.name === inspectedMember.name);
    const wrap = el('div', 'sw-inspector');

    const topBar = el('div', 'sw-inspector-bar');
    const backBtn = el('button', 'sw-back-btn');
    backBtn.type = 'button';
    backBtn.append(icon('chevron-left-outline', { size: 14 }), el('span', '', '返回蜂群'));
    backBtn.onclick = () => {
      inspectedMember = null;
      render();
    };

    const who = el('div', 'sw-inspector-who');
    who.append(
      createBeeSprite(inspectedMember.name, mInfo?.killed ? 'killed' : (mInfo?.status || 'waiting'), { size: 'sm' }),
      el('strong', 'sw-inspector-name', inspectedMember.name),
      el('span', 'sw-role-badge', roleLabelOf(mInfo || { name: inspectedMember.name }))
    );

    const refreshBtn = el('button', 'icon-btn');
    refreshBtn.type = 'button';
    refreshBtn.title = '刷新该成员对话记录';
    refreshBtn.append(icon('refresh-outline', { size: 14 }));
    refreshBtn.onclick = () => void loadMemberTranscript(inspectedMember.name);

    topBar.append(backBtn, who, refreshBtn);
    wrap.append(topBar);

    if (mInfo) {
      const metaStrip = el('div', 'sw-inspector-meta');
      metaStrip.append(
        el('span', '', `状态：${statusLabelOf(mInfo)}`),
        mInfo.model ? el('span', '', `模型：${mInfo.model}`) : '',
        el('span', '', `已执行 ${mInfo.steps || 0} 步`),
        mInfo.workspace_mode ? el('span', '', `工作区：${mInfo.workspace_mode}`) : ''
      );
      wrap.append(metaStrip);
    }

    const scroll = el('div', 'sw-inspector-scroll');
    if (inspectedMember.loading) {
      scroll.append(el('div', 'sw-pane-empty', '正在读取成员子会话轨迹…'));
    } else if (inspectedMember.error) {
      scroll.append(el('div', 'sw-pane-empty is-error', inspectedMember.error));
    } else {
      const entries = inspectedMember.data?.entries || [];
      if (!entries.length) {
        scroll.append(el('div', 'sw-pane-empty', '该成员暂无详细步骤记录。'));
      } else {
        if (inspectedMember.data?.truncated) {
          scroll.append(el('div', 'sw-trunc-note', '仅展示最近活跃步骤记录'));
        }
        for (const item of entries) {
          if (item.kind === 'user') {
            const card = el('div', 'sw-tr-card is-user');
            card.append(el('div', 'sw-tr-label', '收到的任务书 / 唤醒消息'));
            const txt = el('div', 'sw-tr-user-text');
            renderRichBoardText(txt, item.text, {
              memberNames: new Set((snap?.members || []).map((x) => x.name.toLowerCase())),
              onJumpSeq: jumpToBoardSeq
            });
            card.append(txt);
            scroll.append(card);
          } else if (item.kind === 'error') {
            const card = el('div', 'sw-tr-card is-error');
            card.append(el('div', 'sw-tr-label', '步骤异常'), el('div', 'sw-tr-err-text', item.error));
            scroll.append(card);
          } else {
            const card = el('div', 'sw-tr-card is-assistant');
            if (item.thinking) {
              const det = document.createElement('details');
              det.className = 'sw-tr-think';
              const sum = el('summary', '', '思考：' + (item.thinking.split('\n')[0] || '展开查看').slice(0, 68));
              const body = el('div', 'sw-tr-think-body', item.thinking);
              det.append(sum, body);
              card.append(det);
            }
            if (item.toolCalls?.length) {
              const toolsWrap = el('div', 'sw-tr-tools');
              for (const tc of item.toolCalls) {
                const chip = el('span', 'sw-tr-tool-chip');
                chip.append(icon('code-outline', { size: 12 }), el('span', '', tc.summary || tc.name));
                toolsWrap.append(chip);
              }
              card.append(toolsWrap);
            }
            if (item.text) {
              const md = el('div', 'sw-tr-md md-content');
              renderMarkdown(md, item.text, { compact: true });
              card.append(md);
            }
            scroll.append(card);
          }
        }
      }
    }

    const foot = el('div', 'sw-inspector-foot');
    const askBtn = el('button', 'sw-secondary-btn');
    askBtn.type = 'button';
    askBtn.append(icon('paper-plane-outline', { size: 13 }), el('span', '', `通过蜂后向 @${inspectedMember.name} 下达补充指令`));
    askBtn.onclick = () => {
      onInsertPrompt?.(`请通过看板通知 @${inspectedMember.name}：`, { replace: false });
    };
    foot.append(askBtn);

    wrap.append(scroll, foot);
    root.append(wrap);
    requestAnimationFrame(() => {
      scroll.scrollTop = scroll.scrollHeight;
    });
  }

  // --- Subview 1: Overview ---
  function renderOverviewPane(pane) {
    const viewJson = snap.view?.json;
    const plan = snap.plan;

    // Goal / Headline Card
    const goalCard = el('div', 'sw-card sw-goal-card');
    const goalTop = el('div', 'sw-goal-top');
    const goalTitle = plan?.goal?.title || snap.title || '蜂群并行任务';
    const goalLine = viewJson?.headline || plan?.goal?.line || snap.summary?.lastPostPreview || '蜂后正在协调各工蜂推进任务…';
    goalTop.append(createBeeSprite('coordinator', snap.members?.[0]?.status || 'working', { size: 'md' }));
    const goalTexts = el('div', 'sw-goal-texts');
    goalTexts.append(el('strong', 'sw-goal-title', goalTitle), el('p', 'sw-goal-line', goalLine));
    goalTop.append(goalTexts);
    goalCard.append(goalTop);

    if (viewJson?.phase && Number.isFinite(Number(viewJson.phase.total)) && Number(viewJson.phase.total) > 0) {
      const idx = Math.max(1, Number(viewJson.phase.index) || 1);
      const total = Math.max(idx, Number(viewJson.phase.total));
      const pct = Math.round((idx / total) * 100);
      const phaseWrap = el('div', 'sw-phase-wrap');
      const phaseRow = el('div', 'sw-phase-row');
      phaseRow.append(
        el('span', 'sw-phase-label', `当前阶段：${viewJson.phase.label || '推进中'}`),
        el('span', 'sw-phase-step', `${idx} / ${total}`)
      );
      const bar = el('div', 'sw-progress-track');
      const fill = el('div', 'sw-progress-fill');
      fill.style.width = `${pct}%`;
      bar.append(fill);
      phaseWrap.append(phaseRow, bar);
      goalCard.append(phaseWrap);
    }
    pane.append(goalCard);

    // Narrator Attention Items
    if (Array.isArray(viewJson?.attention) && viewJson.attention.length) {
      pane.append(el('div', 'sw-section-label', `待关注事项 (${viewJson.attention.length})`));
      const attList = el('div', 'sw-stack');
      for (const att of viewJson.attention) {
        const card = el('div', `sw-card sw-att-card is-${att.severity || 'med'}`);
        const head = el('div', 'sw-att-head');
        head.append(
          el('span', 'sw-att-kind', String(att.kind || '提示').toUpperCase()),
          el('strong', 'sw-att-title', att.title || '')
        );
        card.append(head);
        if (att.why) card.append(el('p', 'sw-att-why', att.why));
        const acts = el('div', 'sw-card-actions');
        if (Array.isArray(att.refs)) {
          for (const r of att.refs) {
            if (r?.seq) {
              const b = el('button', 'sw-seq-pill', `#${r.seq}`);
              b.type = 'button';
              b.onclick = () => jumpToBoardSeq(r.seq);
              acts.append(b);
            } else if (r?.member) {
              const b = el('button', 'sw-mini-link', `@${r.member}`);
              b.type = 'button';
              b.onclick = () => void loadMemberTranscript(r.member);
              acts.append(b);
            }
          }
        }
        if (acts.childElementCount) card.append(acts);
        attList.append(card);
      }
      pane.append(attList);
    }

    // Workstreams / Plan Threads / Live Member Cards
    const memberMap = new Map((snap.members || []).map((m) => [m.name, m]));
    if (Array.isArray(viewJson?.workstreams) && viewJson.workstreams.length) {
      pane.append(el('div', 'sw-section-label', `工作流进展 (${viewJson.workstreams.length})`));
      const wsList = el('div', 'sw-stack');
      for (const ws of viewJson.workstreams) {
        const st = String(ws.state || 'active');
        const card = el('div', `sw-card sw-ws-card is-${st}`);
        const top = el('div', 'sw-ws-top');
        top.append(el('strong', 'sw-ws-title', ws.title || ws.id || '工作流'), el('span', `sw-state-pill is-${st}`, st));
        card.append(top);
        if (ws.note) card.append(el('p', 'sw-ws-note', ws.note));
        if (Array.isArray(ws.owners) && ws.owners.length) {
          const ownersRow = el('div', 'sw-owners-row');
          for (const ownerName of ws.owners) {
            const m = memberMap.get(ownerName);
            const chip = el('button', 'sw-owner-chip');
            chip.type = 'button';
            chip.append(
              createBeeSprite(ownerName, m?.killed ? 'killed' : (m?.status || 'waiting'), { size: 'xs' }),
              el('span', '', ownerName)
            );
            if (m?.activity && m.status === 'working') {
              chip.append(el('span', 'sw-owner-act', `· ${m.activity}`));
            }
            chip.onclick = () => void loadMemberTranscript(ownerName);
            ownersRow.append(chip);
          }
          card.append(ownersRow);
        }
        wsList.append(card);
      }
      pane.append(wsList);
    } else if (Array.isArray(plan?.threads) && plan.threads.length) {
      pane.append(el('div', 'sw-section-label', `并行任务组 (${plan.threads.length})`));
      const thList = el('div', 'sw-stack');
      for (const th of plan.threads) {
        const card = el('div', 'sw-card sw-ws-card');
        card.append(el('strong', 'sw-ws-title', th.title || '任务组'));
        if (th.goal) card.append(el('p', 'sw-ws-note', th.goal));
        const tasks = Array.isArray(th.tasks) ? th.tasks : [];
        if (tasks.length) {
          const ownersRow = el('div', 'sw-owners-row');
          for (const workerName of tasks) {
            const m = memberMap.get(workerName);
            const taskDesc = plan?.tasks?.[workerName] || '';
            const chip = el('button', 'sw-owner-chip');
            chip.type = 'button';
            chip.title = taskDesc || workerName;
            chip.append(
              createBeeSprite(workerName, m?.killed ? 'killed' : (m?.status || 'waiting'), { size: 'xs' }),
              el('span', '', workerName),
              el('span', 'sw-owner-act', m?.status === 'working' && m.activity ? `· ${m.activity}` : (taskDesc ? `· ${taskDesc}` : ''))
            );
            chip.onclick = () => void loadMemberTranscript(workerName);
            ownersRow.append(chip);
          }
          card.append(ownersRow);
        }
        thList.append(card);
      }
      pane.append(thList);
    } else {
      // Auto-generated live bee squad grid when neither plan.json nor view.json exists yet
      const activeSquad = (snap.members || []).filter((m) => !m.killed && !m.roleWorker);
      pane.append(el('div', 'sw-section-label', `蜂群小队实时动态 (${activeSquad.length})`));
      const grid = el('div', 'sw-squad-grid');
      for (const m of activeSquad) {
        const card = el('button', `sw-squad-card is-${m.status}`);
        card.type = 'button';
        card.style.setProperty('--bee-col', beeAccentColor(m.name));
        const head = el('div', 'sw-squad-head');
        head.append(
          createBeeSprite(m.name, m.status, { size: 'sm' }),
          el('div', 'sw-squad-id', m.name),
          el('span', 'sw-role-badge', roleLabelOf(m))
        );
        const act = el(
          'div',
          `sw-squad-act ${m.status === 'working' ? 'is-shimmer' : ''}`,
          m.status === 'working'
            ? (m.activity || '正在思考与推进…')
            : (m.lastPostPreview ? `最新发帖：${m.lastPostPreview}` : '待命等待 @ 唤醒')
        );
        const foot = el('div', 'sw-squad-foot');
        foot.append(
          el('span', '', `${m.steps || 0} 步`),
          el('span', '', `${m.posts || 0} 帖`),
          m.unread > 0 ? el('span', 'sw-unread-pill', `${m.unread} 未读`) : ''
        );
        card.append(head, act, foot);
        card.onclick = () => void loadMemberTranscript(m.name);
        grid.append(card);
      }
      pane.append(grid);
    }

    // Recent Board Highlights preview (newest 4 posts)
    const recentPosts = (snap.messages || []).filter((m) => !m.control).slice(-4).reverse();
    if (recentPosts.length) {
      const hdrRow = el('div', 'sw-section-row');
      hdrRow.append(el('span', 'sw-section-label', '最新看板动态'));
      const moreBtn = el('button', 'sw-link-btn', `查看全部 ${snap.summary?.postCount || recentPosts.length} 条 →`);
      moreBtn.type = 'button';
      moreBtn.onclick = () => {
        subTab = 'board';
        subTabChosen = true;
        render();
      };
      hdrRow.append(moreBtn);
      pane.append(hdrRow);

      const miniFeed = el('div', 'sw-mini-feed');
      for (const post of recentPosts) {
        const item = el('button', 'sw-mini-post');
        item.type = 'button';
        item.append(
          el('span', 'sw-seq-badge', `#${post.seq}`),
          el('strong', 'sw-mini-author', post.agent),
          el('span', 'sw-mini-text', post.text.replace(/\s+/g, ' ').slice(0, 95))
        );
        item.onclick = () => jumpToBoardSeq(post.seq);
        miniFeed.append(item);
      }
      pane.append(miniFeed);
    }

    // Screenshot Timeline Frames
    const frames = snap.frames || [];
    if (frames.length && chat) {
      pane.append(el('div', 'sw-section-label', `截图时间线 (${frames.length})`));
      const reel = el('div', 'sw-frames-reel');
      for (const fr of frames) {
        const src = `/api/chats/${chat.id}/swarm-frame?path=${encodeURIComponent(fr.path)}&key=${encodeURIComponent(getKey())}`;
        const fCard = el('button', 'sw-frame-card');
        fCard.type = 'button';
        const img = document.createElement('img');
        img.src = src;
        img.alt = fr.caption || `Screenshot #${fr.seq}`;
        img.loading = 'lazy';
        const cap = el('span', 'sw-frame-cap', `#${fr.seq} ${fr.caption || fr.agent || ''}`);
        fCard.append(img, cap);
        fCard.onclick = () => onPreviewImage?.(src, fr.caption || `看板 #${fr.seq}`);
        reel.append(fCard);
      }
      pane.append(reel);
    }
  }

  // --- Subview 2: Shared Message Board ---
  function renderBoardPane(pane) {
    const memberNamesLower = new Set((snap.members || []).map((m) => m.name.toLowerCase()));
    const toolbar = el('div', 'sw-board-toolbar');

    const searchBox = el('div', 'sw-search-wrap');
    searchBox.append(icon('search-outline', { size: 13 }));
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.placeholder = '搜索看板消息、@成员或 #楼层…';
    searchInput.value = searchQuery;
    searchInput.oninput = () => {
      searchQuery = searchInput.value;
      renderBoardListOnly();
    };
    searchBox.append(searchInput);

    const followBtn = el('button', `sw-chip-toggle ${stickBottom ? 'is-active' : ''}`, '跟随最新');
    followBtn.type = 'button';
    followBtn.onclick = () => {
      stickBottom = !stickBottom;
      followBtn.classList.toggle('is-active', stickBottom);
      if (stickBottom) scrollFeedToBottom();
    };
    toolbar.append(searchBox, followBtn);
    pane.append(toolbar);

    // Filter chips (Channels + Members)
    const filterBar = el('div', 'sw-filter-chips');
    const channels = snap.channels || [];
    if (channels.length) {
      const allChBtn = el('button', `sw-filter-chip ${!channelFilter ? 'is-active' : ''}`, '全部频道');
      allChBtn.type = 'button';
      allChBtn.onclick = () => { channelFilter = ''; render(); };
      filterBar.append(allChBtn);

      const mainBtn = el('button', `sw-filter-chip ${channelFilter === 'main' ? 'is-active' : ''}`, '#main');
      mainBtn.type = 'button';
      mainBtn.onclick = () => { channelFilter = 'main'; render(); };
      filterBar.append(mainBtn);

      for (const ch of channels) {
        const chBtn = el('button', `sw-filter-chip ${channelFilter === ch.name ? 'is-active' : ''}`, `#${ch.name}`);
        chBtn.type = 'button';
        if (ch.topic) chBtn.title = ch.topic;
        chBtn.onclick = () => { channelFilter = ch.name; render(); };
        filterBar.append(chBtn);
      }
    }

    const posters = (snap.members || []).filter((m) => (m.posts || 0) > 0 || m.role === 'coordinator');
    if (posters.length > 1) {
      if (memberFilter) {
        const clearM = el('button', 'sw-filter-chip is-active', `成员: @${memberFilter} ✕`);
        clearM.type = 'button';
        clearM.onclick = () => { memberFilter = ''; render(); };
        filterBar.append(clearM);
      } else {
        for (const m of posters.slice(0, 8)) {
          const mBtn = el('button', 'sw-filter-chip', `@${m.name}`);
          mBtn.type = 'button';
          mBtn.onclick = () => { memberFilter = m.name; render(); };
          filterBar.append(mBtn);
        }
      }
    }
    if (filterBar.childElementCount) pane.append(filterBar);

    const feedScroll = el('div', 'sw-board-feed');
    feedScroll.addEventListener('scroll', () => {
      const nearBottom = feedScroll.scrollHeight - feedScroll.scrollTop - feedScroll.clientHeight < 36;
      stickBottom = nearBottom;
      followBtn.classList.toggle('is-active', stickBottom);
    }, { passive: true });
    pane.append(feedScroll);

    function scrollFeedToBottom() {
      requestAnimationFrame(() => {
        feedScroll.scrollTop = feedScroll.scrollHeight;
      });
    }

    function renderBoardListOnly() {
      feedScroll.replaceChildren();
      const q = searchQuery.trim().toLowerCase();
      const mLower = memberFilter.toLowerCase();
      const filtered = (snap.messages || []).filter((msg) => {
        if (msg.control) return false;
        const ch = msg.channel || 'main';
        if (channelFilter && ch !== channelFilter) return false;
        if (mLower) {
          const isAuthor = String(msg.agent || '').toLowerCase() === mLower;
          const isMentioned = msg.all || (msg.mentions || []).some((x) => x.toLowerCase() === mLower);
          if (!isAuthor && !isMentioned) return false;
        }
        if (q) {
          const hay = `#${msg.seq} ${msg.agent} ${msg.text}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (!filtered.length) {
        const empty = el('div', 'sw-pane-empty', (snap.messages || []).length ? '没有匹配的看板消息' : '看板暂无消息，等待蜂后派发任务…');
        if (q || channelFilter || memberFilter) {
          const clr = el('button', 'sw-secondary-btn', '清除筛选条件');
          clr.type = 'button';
          clr.onclick = () => {
            searchQuery = '';
            channelFilter = '';
            memberFilter = '';
            render();
          };
          empty.append(document.createElement('br'), clr);
        }
        feedScroll.append(empty);
        return;
      }

      const memberObjMap = new Map((snap.members || []).map((m) => [m.name, m]));
      for (const msg of filtered.slice(-220)) {
        const mInfo = memberObjMap.get(msg.agent);
        const row = el('div', `sw-post-card ${highlightedSeq === msg.seq ? 'is-highlighted' : ''}`);
        row.dataset.seq = String(msg.seq);
        row.style.setProperty('--bee-col', beeAccentColor(msg.agent));

        const hdr = el('div', 'sw-post-head');
        const authorBtn = el('button', 'sw-post-author');
        authorBtn.type = 'button';
        authorBtn.title = `查看 ${msg.agent} 的子会话`;
        authorBtn.append(
          createBeeSprite(msg.agent, mInfo?.killed ? 'killed' : 'landed', { size: 'xs' }),
          el('strong', '', msg.agent)
        );
        authorBtn.onclick = () => void loadMemberTranscript(msg.agent);
        hdr.append(authorBtn);

        if (msg.channel && msg.channel !== 'main') {
          hdr.append(el('span', 'sw-chan-tag', `#${msg.channel}`));
        }
        if (msg.all) {
          hdr.append(el('span', 'sw-rcpt-label', '→ @all'));
        } else if (msg.mentions?.length) {
          hdr.append(el('span', 'sw-rcpt-label', '→ ' + msg.mentions.map((x) => `@${x}`).join(' ')));
        }

        const rightMeta = el('div', 'sw-post-meta');
        rightMeta.append(
          el('span', 'sw-post-seq', `#${msg.seq}`),
          el('span', 'sw-post-time', formatBoardClock(msg.time, msg.ts))
        );
        hdr.append(rightMeta);
        row.append(hdr);

        const isLong = msg.text.length > 460 && !expandedSeqs.has(msg.seq);
        const displayStr = isLong ? msg.text.slice(0, 440) + '…' : msg.text;
        const body = el('div', 'sw-post-body');
        renderRichBoardText(body, displayStr, {
          memberNames: memberNamesLower,
          onJumpSeq: jumpToBoardSeq,
          onFilterMember: (name) => {
            memberFilter = memberFilter === name ? '' : name;
            render();
          }
        });
        row.append(body);

        if (msg.text.length > 460) {
          const toggleMore = el('button', 'sw-more-btn', isLong ? '展开全文' : '收起');
          toggleMore.type = 'button';
          toggleMore.onclick = () => {
            if (expandedSeqs.has(msg.seq)) expandedSeqs.delete(msg.seq);
            else expandedSeqs.add(msg.seq);
            renderBoardListOnly();
          };
          row.append(toggleMore);
        }

        feedScroll.append(row);
      }

      if (stickBottom && !highlightedSeq) {
        scrollFeedToBottom();
      }
    }

    renderBoardListOnly();
  }

  // --- Subview 3: Members Roster ---
  function renderMembersPane(pane) {
    const allMembers = snap.members || [];
    const killedMembers = allMembers.filter((m) => m.killed);
    const liveMembers = allMembers.filter((m) => !m.killed);

    if (killedMembers.length > 0) {
      const bar = el('div', 'sw-members-toolbar');
      const toggleKilled = el(
        'button',
        `sw-chip-toggle ${showKilled ? 'is-active' : ''}`,
        `${showKilled ? '隐藏' : '显示'}已结束成员 (${killedMembers.length})`
      );
      toggleKilled.type = 'button';
      toggleKilled.onclick = () => {
        showKilled = !showKilled;
        render();
      };
      bar.append(toggleKilled);
      pane.append(bar);
    }

    const list = el('div', 'sw-members-list');
    const ordered = [
      ...liveMembers.filter((m) => m.role === 'coordinator'),
      ...liveMembers.filter((m) => m.role !== 'coordinator' && !m.roleWorker && m.status === 'working'),
      ...liveMembers.filter((m) => m.role !== 'coordinator' && !m.roleWorker && m.status !== 'working'),
      ...liveMembers.filter((m) => m.roleWorker),
      ...(showKilled ? killedMembers : [])
    ];

    for (const m of ordered) {
      const row = el('div', `sw-member-card is-${m.killed ? 'killed' : m.status}`);
      row.style.setProperty('--bee-col', beeAccentColor(m.name));

      const top = el('div', 'sw-member-top');
      const left = el('div', 'sw-member-id');
      left.append(
        createBeeSprite(m.name, m.killed ? 'killed' : m.status, { size: 'md' }),
        el('strong', 'sw-member-name', m.name),
        el('span', 'sw-role-badge', roleLabelOf(m))
      );
      if (snap.member === m.name) {
        left.append(el('span', 'sw-you-badge', '当前会话'));
      }

      const statusPill = el('span', `sw-status-pill is-${m.killed ? 'killed' : (m.failure ? 'error' : m.status)}`, statusLabelOf(m));
      top.append(left, statusPill);
      row.append(top);

      const statsLine = el('div', 'sw-member-stats');
      if (m.model) statsLine.append(el('span', 'sw-stat-chip', m.model));
      statsLine.append(
        el('span', '', `${m.steps || 0} 步`),
        el('span', '', `${m.posts || 0} 帖`),
        m.unread > 0 ? el('span', 'sw-unread-pill', `${m.unread} 未读`) : el('span', '', '全部已读')
      );
      if (m.workspace_mode && m.workspace_mode !== 'inherit') {
        statsLine.append(el('span', 'sw-ws-badge', `隔离: ${m.workspace_mode}`));
      }
      row.append(statsLine);

      if (m.failure) {
        row.append(el('div', 'sw-member-err', m.failure.text));
      } else if (!m.killed && m.status === 'working' && m.activity) {
        row.append(el('div', 'sw-member-act is-shimmer', `正在执行：${m.activity}`));
      } else if (!m.killed && m.lastPostPreview) {
        row.append(el('div', 'sw-member-act', `最近发言 (#${m.lastPostSeq})：${m.lastPostPreview}`));
      }

      const actions = el('div', 'sw-member-actions');
      const inspectBtn = el('button', 'sw-mini-action');
      inspectBtn.type = 'button';
      inspectBtn.append(icon('eye-outline', { size: 13 }), el('span', '', '查看子会话'));
      inspectBtn.onclick = () => void loadMemberTranscript(m.name);
      actions.append(inspectBtn);

      if (m.posts > 0) {
        const filterPostsBtn = el('button', 'sw-mini-action');
        filterPostsBtn.type = 'button';
        filterPostsBtn.append(icon('search-outline', { size: 13 }), el('span', '', '看它的帖子'));
        filterPostsBtn.onclick = () => {
          memberFilter = m.name;
          subTab = 'board';
          subTabChosen = true;
          render();
        };
        actions.append(filterPostsBtn);
      }

      if (!m.killed && m.role !== 'coordinator') {
        const nudgeBtn = el('button', 'sw-mini-action');
        nudgeBtn.type = 'button';
        nudgeBtn.append(icon('paper-plane-outline', { size: 13 }), el('span', '', '@调度'));
        nudgeBtn.onclick = () => {
          onInsertPrompt?.(`请通过看板通知 @${m.name}：`, { replace: false });
        };
        actions.append(nudgeBtn);
      }

      row.append(actions);
      list.append(row);
    }

    pane.append(list);
  }

  // --- Subview 4: Collaboration Graph + Replay ---
  function renderGraphPane(pane) {
    const nonControl = (snap.messages || []).filter((m) => !m.control);
    const totalPosts = nonControl.length;
    if (graphReplayIdx >= totalPosts) graphReplayIdx = -1;

    const controls = el('div', 'sw-graph-toolbar');
    const hideBtn = el('button', `sw-chip-toggle ${graphHideInactive ? 'is-active' : ''}`, '隐藏空闲');
    hideBtn.type = 'button';
    hideBtn.onclick = () => {
      graphHideInactive = !graphHideInactive;
      render();
    };
    const expandAllBtn = el('button', `sw-chip-toggle ${graphExpandAll ? 'is-active' : ''}`, '展开 @all 连线');
    expandAllBtn.type = 'button';
    expandAllBtn.onclick = () => {
      graphExpandAll = !graphExpandAll;
      render();
    };
    controls.append(hideBtn, expandAllBtn);
    pane.append(controls);

    // Filter members for graph nodes
    let nodes = (snap.members || []).filter((m) => !m.roleWorker);
    const sliceMsgs = graphReplayIdx >= 0 ? nonControl.slice(0, graphReplayIdx + 1) : nonControl;
    const currentPost = graphReplayIdx >= 0 ? nonControl[graphReplayIdx] : nonControl.at(-1);

    if (graphHideInactive) {
      const activeNames = new Set();
      for (const m of sliceMsgs) {
        if (m.agent) activeNames.add(m.agent);
        for (const t of (m.mentions || [])) activeNames.add(t);
      }
      nodes = nodes.filter((n) => (!n.killed && n.status === 'working') || activeNames.has(n.name) || n.role === 'coordinator');
    }

    if (!nodes.length) {
      pane.append(el('div', 'sw-pane-empty', '暂无可绘制的蜂群协作节点'));
      return;
    }

    // Build edges up to sliceMsgs
    const nodeSet = new Set(nodes.map((n) => n.name));
    const edgeCounts = new Map();
    const allBroadcastCount = new Map();
    const bump = (from, to, viaAll) => {
      if (!nodeSet.has(from) || !nodeSet.has(to) || from === to) return;
      const k = `${from}\0${to}`;
      const cur = edgeCounts.get(k) || { from, to, direct: 0, viaAll: 0 };
      if (viaAll) cur.viaAll++;
      else cur.direct++;
      edgeCounts.set(k, cur);
    };

    for (const m of sliceMsgs) {
      if (!m.agent || !nodeSet.has(m.agent)) continue;
      if (m.all) {
        allBroadcastCount.set(m.agent, (allBroadcastCount.get(m.agent) || 0) + 1);
        if (graphExpandAll) {
          for (const target of nodeSet) bump(m.agent, target, !(m.mentions || []).includes(target));
        }
      }
      for (const target of (m.mentions || [])) {
        bump(m.agent, target, false);
      }
    }

    // Layout: Coordinator at center/top, workers in a balanced ring
    const W = 420;
    const H = 300;
    const pos = new Map();
    const coord = nodes.find((n) => n.role === 'coordinator');
    const others = nodes.filter((n) => n !== coord);

    if (coord && others.length <= 2) {
      pos.set(coord.name, { x: W / 2, y: 66 });
      others.forEach((n, idx) => {
        const x = others.length === 1 ? W / 2 : (idx === 0 ? 115 : W - 115);
        pos.set(n.name, { x, y: 215 });
      });
    } else if (coord) {
      pos.set(coord.name, { x: W / 2, y: H / 2 });
      const rx = 152;
      const ry = 108;
      others.forEach((n, idx) => {
        const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, others.length);
        pos.set(n.name, {
          x: Math.round(W / 2 + rx * Math.cos(angle)),
          y: Math.round(H / 2 + ry * Math.sin(angle))
        });
      });
    } else {
      nodes.forEach((n, idx) => {
        const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, nodes.length);
        pos.set(n.name, {
          x: Math.round(W / 2 + 145 * Math.cos(angle)),
          y: Math.round(H / 2 + 102 * Math.sin(angle))
        });
      });
    }

    const svgWrap = el('div', 'sw-graph-canvas');
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sw-graph-svg' });
    const defs = svgEl('defs');
    const marker = svgEl('marker', {
      id: 'sw-arrow',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse'
    });
    marker.append(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: 'currentColor' }));
    const activeMarker = svgEl('marker', {
      id: 'sw-arrow-active',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse'
    });
    activeMarker.append(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: 'var(--accent, #3b82f6)' }));
    defs.append(marker, activeMarker);
    svg.append(defs);

    const edgesGroup = svgEl('g', { class: 'sw-graph-edges' });
    for (const e of edgeCounts.values()) {
      const total = e.direct + (graphExpandAll ? e.viaAll : 0);
      if (total <= 0) continue;
      const p1 = pos.get(e.from);
      const p2 = pos.get(e.to);
      if (!p1 || !p2) continue;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      const trimStart = 28;
      const trimEnd = 32;
      if (dist <= trimStart + trimEnd) continue;
      const sx = p1.x + (dx / dist) * trimStart;
      const sy = p1.y + (dy / dist) * trimStart;
      const ex = p2.x - (dx / dist) * trimEnd;
      const ey = p2.y - (dy / dist) * trimEnd;
      // Slight curve so bidirectional edges separate cleanly
      const nx = -dy / dist;
      const ny = dx / dist;
      const cx = (sx + ex) / 2 + nx * 14;
      const cy = (sy + ey) / 2 + ny * 14;

      const isCurrent = Boolean(
        currentPost &&
        currentPost.agent === e.from &&
        ((currentPost.mentions || []).includes(e.to) || (graphExpandAll && currentPost.all))
      );
      const strokeW = Math.min(3.4, 1.2 + Math.log2(total + 1) * 0.65);
      const pathEl = svgEl('path', {
        d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
        fill: 'none',
        'stroke-width': strokeW.toFixed(2),
        'stroke-dasharray': e.direct === 0 ? '4 3' : '',
        'marker-end': isCurrent ? 'url(#sw-arrow-active)' : 'url(#sw-arrow)',
        class: `sw-graph-edge ${isCurrent ? 'is-current' : ''}`
      });
      edgesGroup.append(pathEl);
    }
    svg.append(edgesGroup);

    const nodesGroup = svgEl('g', { class: 'sw-graph-nodes' });
    for (const n of nodes) {
      const p = pos.get(n.name);
      if (!p) continue;
      const g = svgEl('g', {
        transform: `translate(${p.x}, ${p.y})`,
        class: `sw-graph-node is-${n.killed ? 'killed' : n.status}`,
        style: 'cursor:pointer'
      });
      g.addEventListener('click', () => void loadMemberTranscript(n.name));

      const labelText = n.name.length > 12 ? n.name.slice(0, 11) + '…' : n.name;
      const pillW = Math.max(68, labelText.length * 7 + 28);
      const rect = svgEl('rect', {
        x: String(-pillW / 2),
        y: '-14',
        width: String(pillW),
        height: '28',
        rx: '14',
        class: 'sw-graph-pill'
      });
      const dotCol = n.killed ? '#8c90a6' : (n.status === 'working' ? '#22c55e' : beeAccentColor(n.name));
      const dot = svgEl('circle', {
        cx: String(-pillW / 2 + 12),
        cy: '0',
        r: '4.2',
        fill: dotCol
      });
      const txt = svgEl('text', {
        x: '5',
        y: '4',
        'text-anchor': 'middle',
        class: 'sw-graph-label'
      });
      txt.textContent = labelText;
      g.append(rect, dot, txt);

      const bcast = allBroadcastCount.get(n.name) || 0;
      if (bcast > 0 && !graphExpandAll) {
        const badge = svgEl('text', {
          x: String(pillW / 2 - 4),
          y: '-17',
          'text-anchor': 'end',
          class: 'sw-graph-all-badge'
        });
        badge.textContent = `@all ×${bcast}`;
        g.append(badge);
      }
      nodesGroup.append(g);
    }
    svg.append(nodesGroup);
    svgWrap.append(svg);
    pane.append(svgWrap);

    // Replay bar
    if (totalPosts > 0) {
      const replayBar = el('div', 'sw-replay-bar');
      const playBtn = el('button', 'icon-btn');
      playBtn.type = 'button';
      playBtn.title = graphPlaying ? '暂停回放' : '按顺序回放协作过程';
      playBtn.append(icon(graphPlaying ? 'pause-outline' : 'play-outline', { size: 14 }));
      playBtn.onclick = () => {
        if (graphPlaying) {
          stopGraphPlay();
          render();
          return;
        }
        if (graphReplayIdx < 0 || graphReplayIdx >= totalPosts - 1) graphReplayIdx = 0;
        graphPlaying = true;
        graphTimer = setInterval(() => {
          const msgsNow = (snap?.messages || []).filter((m) => !m.control);
          if (graphReplayIdx < msgsNow.length - 1) {
            graphReplayIdx++;
            render();
          } else {
            stopGraphPlay();
            graphReplayIdx = -1;
            render();
          }
        }, 900);
        render();
      };

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'sw-replay-slider';
      slider.min = '0';
      slider.max = String(Math.max(0, totalPosts - 1));
      slider.value = String(graphReplayIdx < 0 ? totalPosts - 1 : graphReplayIdx);
      slider.oninput = () => {
        stopGraphPlay();
        const v = Number(slider.value);
        graphReplayIdx = v >= totalPosts - 1 ? -1 : v;
        render();
      };

      const liveBtn = el('button', `sw-live-pill ${graphReplayIdx < 0 ? 'is-live' : ''}`, graphReplayIdx < 0 ? '● 实时' : `#${currentPost?.seq || ''}`);
      liveBtn.type = 'button';
      liveBtn.onclick = () => {
        stopGraphPlay();
        graphReplayIdx = -1;
        render();
      };

      replayBar.append(playBtn, slider, liveBtn);
      pane.append(replayBar);

      if (currentPost) {
        const curCard = el('button', 'sw-mini-post sw-replay-caption');
        curCard.type = 'button';
        curCard.append(
          el('span', 'sw-seq-badge', `#${currentPost.seq}`),
          el('strong', 'sw-mini-author', currentPost.agent),
          el('span', 'sw-mini-text', currentPost.text.replace(/\s+/g, ' ').slice(0, 110))
        );
        curCard.onclick = () => jumpToBoardSeq(currentPost.seq);
        pane.append(curCard);
      }
    }
  }

  // --- Subview 5: Raw Files ---
  function renderRawPane(pane) {
    if (!rawCache && !rawLoading) {
      void ensureRawLoaded();
      pane.append(el('div', 'sw-pane-empty', '正在读取蜂群原始状态文件…'));
      return;
    }
    if (rawLoading) {
      pane.append(el('div', 'sw-pane-empty', '正在读取蜂群原始状态文件…'));
      return;
    }

    const bar = el('div', 'sw-raw-toolbar');
    const kinds = [
      { id: 'members', label: 'members.json' },
      { id: 'board', label: 'board.jsonl' },
      { id: 'plan', label: 'plan.json' },
      { id: 'view', label: 'view.json' }
    ];
    const tabs = el('div', 'sw-filter-chips');
    for (const k of kinds) {
      const b = el('button', `sw-filter-chip ${rawKind === k.id ? 'is-active' : ''}`, k.label);
      b.type = 'button';
      b.onclick = () => {
        rawKind = k.id;
        render();
      };
      tabs.append(b);
    }

    const content = String(rawCache?.[rawKind] || '');
    const copyBtn = el('button', 'sw-mini-action');
    copyBtn.type = 'button';
    copyBtn.append(icon('copy-outline', { size: 13 }), el('span', '', '复制'));
    copyBtn.onclick = () => {
      onCopyText?.(content, `已复制 ${rawKind} 内容`);
    };
    bar.append(tabs, copyBtn);
    pane.append(bar);

    const pre = el('pre', 'sw-raw-pre', content || '（该文件暂未生成或为空）');
    pane.append(pre);
  }

  // --- Top-Level Render ---
  function render() {
    if (!chat) {
      root.replaceChildren(el('div', 'sw-pane-empty', '请先选择或新建一个会话'));
      return;
    }
    if (!snap) {
      renderEmptyState();
      return;
    }
    if (inspectedMember) {
      renderMemberInspector();
      return;
    }

    root.replaceChildren();

    // Header
    const header = el('div', 'sw-header');
    const titleRow = el('div', 'sw-header-top');
    const titleCluster = el('div', 'sw-title-cluster');
    const s = snap.summary || {};
    const queenState = s.workingCount > 0 ? 'working' : 'waiting';
    titleCluster.append(
      createBeeSprite('coordinator', queenState, { size: 'sm' }),
      el('strong', 'sw-title-text', snap.title || '蜂群协作')
    );
    if (s.workingCount > 0) {
      titleCluster.append(el('span', 'sw-live-dot', '运行中'));
    }

    const hdrActions = el('div', 'sw-header-actions');
    const reloadBtn = el('button', 'icon-btn');
    reloadBtn.type = 'button';
    reloadBtn.title = '立即刷新蜂群看板';
    reloadBtn.append(icon('refresh-outline', { size: 14 }));
    reloadBtn.onclick = () => void refresh(true);
    hdrActions.append(reloadBtn);

    titleRow.append(titleCluster, hdrActions);

    const metaRow = el('div', 'sw-header-meta');
    metaRow.append(
      el('span', s.workingCount > 0 ? 'is-working' : '', `${s.workingCount || 0} 干活中`),
      el('span', '', `· ${s.waitingCount || 0} 待命`),
      s.killedCount > 0 ? el('span', '', `· ${s.killedCount} 已终止`) : '',
      el('span', '', `· 共 ${s.postCount || 0} 条看板消息`)
    );
    header.append(titleRow, metaRow);

    // System Attention Strip (Quota / Error / Stuck)
    if (Array.isArray(snap.systemAttention) && snap.systemAttention.length) {
      const sysStrip = el('div', 'sw-sys-strip');
      for (const item of snap.systemAttention) {
        const row = el('div', `sw-sys-item is-${item.kind}`);
        const txt = el('div', 'sw-sys-text');
        txt.append(icon('warning-triangle-outline', { size: 13 }), el('span', '', item.text));
        const actBtn = el('button', 'sw-sys-btn', item.kind === 'quota' ? '让蜂后切模型' : '查看');
        actBtn.type = 'button';
        actBtn.onclick = () => {
          if (item.kind === 'quota') {
            onInsertPrompt?.(`成员 ${item.member} 的模型额度已耗尽，请为它切换到当前可用模型并继续任务。`, { replace: false });
          } else {
            void loadMemberTranscript(item.member);
          }
        };
        row.append(txt, actBtn);
        sysStrip.append(row);
      }
      header.append(sysStrip);
    }

    // Sub-tabs Navigation
    const nav = el('div', 'sw-subtabs');
    const tabsDef = [
      { id: 'overview', label: '概览', badge: s.attentionCount > 0 ? String(s.attentionCount) : '' },
      { id: 'board', label: '看板', count: s.postCount || 0 },
      { id: 'members', label: '成员', count: s.memberCount || 0 },
      { id: 'graph', label: '协作图' },
      { id: 'raw', label: '源文件' }
    ];
    for (const t of tabsDef) {
      const btn = el('button', `sw-subtab ${subTab === t.id ? 'is-active' : ''}`);
      btn.type = 'button';
      btn.append(el('span', '', t.label));
      if (t.badge) {
        btn.append(el('span', 'sw-subtab-alert', t.badge));
      } else if (Number.isFinite(t.count) && t.count > 0) {
        btn.append(el('span', 'sw-subtab-count', String(t.count)));
      }
      btn.onclick = () => {
        if (t.id !== 'graph') stopGraphPlay();
        inspectedMember = null;
        subTab = t.id;
        subTabChosen = true;
        render();
      };
      nav.append(btn);
    }
    header.append(nav);
    root.append(header);

    const bodyPane = el('div', `sw-body sw-body-${subTab}`);
    root.append(bodyPane);

    if (subTab === 'overview') renderOverviewPane(bodyPane);
    else if (subTab === 'board') renderBoardPane(bodyPane);
    else if (subTab === 'members') renderMembersPane(bodyPane);
    else if (subTab === 'graph') renderGraphPane(bodyPane);
    else if (subTab === 'raw') renderRawPane(bodyPane);
  }

  return {
    setChat(nextChat) {
      const changed = chat?.id !== nextChat?.id;
      chat = nextChat || null;
      if (changed) {
        resetForChat();
        if (visible) {
          render();
          void refresh(true);
        }
      }
      syncPollLoop();
    },
    setVisible(nextVisible) {
      visible = Boolean(nextVisible);
      if (!visible) stopGraphPlay();
      if (visible) {
        if (!snap) render();
        void refresh(true);
      }
      syncPollLoop();
    },
    openSubTab(targetTab) {
      if (targetTab) {
        inspectedMember = null;
        subTab = targetTab;
        subTabChosen = true;
      }
      if (visible) {
        render();
        void refresh(true);
      }
    },
    notifyUpdate() {
      if (visible && chat) void refresh(false);
    },
    refresh: () => refresh(true)
  };
}
