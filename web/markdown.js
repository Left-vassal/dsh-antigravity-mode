import { chatLink, chatLinks } from './chat-links.mjs';
import { icon } from './icons.js';

const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'finally', 'for', 'from', 'function',
  'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'of', 'package',
  'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw',
  'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'type', 'as', 'def', 'elif', 'except',
  'lambda', 'nonlocal', 'pass', 'raise', 'fn', 'impl', 'match', 'mod', 'mut', 'pub', 'struct',
  'trait', 'use', 'where', 'func', 'go', 'chan', 'defer', 'select', 'struct', 'range', 'SELECT',
  'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE',
  'IF', 'NOT', 'EXISTS', 'PRIMARY', 'KEY', 'ORDER', 'BY', 'LIMIT', 'JOIN', 'ON', 'AND', 'OR'
]);

const LITERALS = new Set(['true', 'false', 'null', 'undefined', 'None', 'True', 'False', 'nil', 'NaN', 'Infinity']);

function normalizeLang(lang) {
  const l = String(lang || '').trim().toLowerCase();
  if (!l) return '';
  if (['js', 'mjs', 'cjs', 'jsx'].includes(l)) return 'js';
  if (['ts', 'tsx'].includes(l)) return 'ts';
  if (['py', 'python'].includes(l)) return 'python';
  if (['sh', 'bash', 'zsh', 'shell'].includes(l)) return 'bash';
  if (['yml', 'yaml'].includes(l)) return 'yaml';
  if (['diff', 'patch'].includes(l)) return 'diff';
  return l;
}

export function highlightCode(code, lang) {
  const frag = document.createDocumentFragment();
  const norm = normalizeLang(lang);
  if (norm === 'diff') {
    const lines = code.split('\n');
    lines.forEach((line, idx) => {
      const span = document.createElement('span');
      if (line.startsWith('+++') || line.startsWith('---')) span.className = 'tok-comment';
      else if (line.startsWith('@@')) span.className = 'tok-function';
      else if (line.startsWith('+')) span.className = 'tok-diff-add';
      else if (line.startsWith('-')) span.className = 'tok-diff-del';
      span.textContent = line + (idx < lines.length - 1 ? '\n' : '');
      frag.append(span);
    });
    return frag;
  }

  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b|\b[A-Za-z_$][A-Za-z0-9_$]*\b)/g;
  let last = 0;
  for (const m of code.matchAll(re)) {
    if (m.index > last) frag.append(code.slice(last, m.index));
    const tok = m[0];
    let cls = '';
    if (tok.startsWith('//') || tok.startsWith('/*') || (tok.startsWith('#') && !['css', 'scss', 'html', 'markdown'].includes(norm))) {
      cls = 'tok-comment';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = 'tok-string';
    } else if (/^\d/.test(tok)) {
      cls = 'tok-constant';
    } else if (LITERALS.has(tok)) {
      cls = 'tok-constant';
    } else if (KEYWORDS.has(tok)) {
      cls = 'tok-keyword';
    } else if (code[m.index + tok.length] === '(') {
      cls = 'tok-function';
    }
    if (cls) {
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = tok;
      frag.append(s);
    } else {
      frag.append(tok);
    }
    last = m.index + tok.length;
  }
  if (last < code.length) frag.append(code.slice(last));
  return frag;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  if (text !== undefined) el.textContent = String(text);
  return el;
}

function parseMermaidNodeToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const patterns = [
    [/^([A-Za-z0-9_.-]+)\(\(([\s\S]+?)\)\)$/, 'circle'],
    [/^([A-Za-z0-9_.-]+)\[\(([\s\S]+?)\)\]$/, 'cylinder'],
    [/^([A-Za-z0-9_.-]+)\(\[([\s\S]+?)\]\)$/, 'stadium'],
    [/^([A-Za-z0-9_.-]+)\{([\s\S]+?)\}$/, 'diamond'],
    [/^([A-Za-z0-9_.-]+)\(([\s\S]+?)\)$/, 'round'],
    [/^([A-Za-z0-9_.-]+)\[([\s\S]+?)\]$/, 'rect'],
    [/^([A-Za-z0-9_.-]+)$/, 'rect']
  ];
  for (const [re, shape] of patterns) {
    const m = s.match(re);
    if (m) {
      const id = m[1];
      const rawLabel = (m[2] ?? id).trim().replace(/^["']|["']$/g, '').replace(/<br\s*\/?>/gi, '\n');
      return { id, label: rawLabel || id, shape };
    }
  }
  return null;
}

function renderFlowchartSvg(code) {
  const lines = code.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'));
  const head = lines[0]?.match(/^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i);
  if (!head) return null;
  const dir = head[1].toUpperCase();
  const isHoriz = dir === 'LR' || dir === 'RL';

  const nodes = new Map();
  const edges = [];
  const ensureNode = (tok) => {
    const parsed = parseMermaidNodeToken(tok);
    if (!parsed) return null;
    const prev = nodes.get(parsed.id);
    if (!prev) {
      nodes.set(parsed.id, { ...parsed, order: nodes.size });
    } else if (parsed.label !== parsed.id && prev.label === prev.id) {
      prev.label = parsed.label;
      prev.shape = parsed.shape;
    }
    return parsed.id;
  };

  for (let idx = 1; idx < lines.length; idx++) {
    const line = lines[idx].replace(/;+\s*$/, '');
    if (/^(?:subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(line)) continue;
    // Match edges like A[Label] -->|text| B(Next), A -- text --> B, A -.-> B, A ==> B
    const edgeRe = /^(.+?)\s*(?:--\s*([^->]+?)\s*(-->|==>|\.-?>)|(-->|==>|-\.->|---)(?:\|([^|]+)\|)?)\s*(.+)$/;
    const em = line.match(edgeRe);
    if (em) {
      const leftId = ensureNode(em[1]);
      const rightId = ensureNode(em[6]);
      const arrow = em[3] || em[4] || '-->';
      const label = (em[2] || em[5] || '').trim().replace(/^["']|["']$/g, '');
      if (leftId && rightId) {
        edges.push({ from: leftId, to: rightId, label, dashed: arrow.includes('.'), thick: arrow.includes('=') });
      }
      continue;
    }
    ensureNode(line);
  }

  if (!nodes.size) return null;

  // Compute topological layers (BFS from roots)
  const indeg = new Map();
  const adj = new Map();
  for (const id of nodes.keys()) { indeg.set(id, 0); adj.set(id, []); }
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
  }
  const layer = new Map();
  const queue = [];
  for (const [id, d] of indeg.entries()) {
    if (d === 0) { layer.set(id, 0); queue.push(id); }
  }
  if (!queue.length) {
    const first = nodes.keys().next().value;
    layer.set(first, 0);
    queue.push(first);
  }
  const visited = new Set(queue);
  while (queue.length) {
    const u = queue.shift();
    const lu = layer.get(u) || 0;
    for (const v of adj.get(u) || []) {
      const nextL = Math.max(layer.get(v) ?? 0, lu + 1);
      if (nextL <= nodes.size) layer.set(v, nextL);
      if (!visited.has(v)) {
        visited.add(v);
        queue.push(v);
      }
    }
  }
  for (const id of nodes.keys()) {
    if (!layer.has(id)) layer.set(id, 0);
  }

  const maxLayer = Math.max(0, ...layer.values());
  const byLayer = Array.from({ length: maxLayer + 1 }, () => []);
  for (const n of nodes.values()) {
    const l = (dir === 'BT' || dir === 'RL') ? (maxLayer - (layer.get(n.id) || 0)) : (layer.get(n.id) || 0);
    byLayer[l].push(n);
  }

  // Measure nodes
  const pos = new Map();
  const PAD = 24;
  const GAP_X = isHoriz ? 58 : 28;
  const GAP_Y = isHoriz ? 24 : 52;
  for (const n of nodes.values()) {
    const labelLines = n.label.split('\n');
    const maxChars = Math.max(...labelLines.map(s => [...s].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 1.85 : 1), 0)));
    n.w = Math.max(88, Math.min(240, Math.round(maxChars * 7.8 + 28)));
    n.h = Math.max(38, labelLines.length * 18 + 20);
    if (n.shape === 'diamond') { n.w = Math.max(n.w + 22, 108); n.h = Math.max(n.h + 14, 52); }
  }

  let totalW = 0;
  let totalH = 0;
  if (!isHoriz) {
    let curY = PAD;
    const rowWidths = byLayer.map(arr => arr.reduce((s, n) => s + n.w, 0) + Math.max(0, arr.length - 1) * GAP_X);
    totalW = Math.max(260, ...rowWidths) + PAD * 2;
    for (const arr of byLayer) {
      if (!arr.length) continue;
      const rowW = arr.reduce((s, n) => s + n.w, 0) + Math.max(0, arr.length - 1) * GAP_X;
      const rowH = Math.max(...arr.map(n => n.h));
      let curX = (totalW - rowW) / 2;
      for (const n of arr) {
        pos.set(n.id, { x: curX, y: curY + (rowH - n.h) / 2, w: n.w, h: n.h, cx: curX + n.w / 2, cy: curY + rowH / 2 });
        curX += n.w + GAP_X;
      }
      curY += rowH + GAP_Y;
    }
    totalH = curY - GAP_Y + PAD;
  } else {
    let curX = PAD;
    const colHeights = byLayer.map(arr => arr.reduce((s, n) => s + n.h, 0) + Math.max(0, arr.length - 1) * GAP_Y);
    totalH = Math.max(120, ...colHeights) + PAD * 2;
    for (const arr of byLayer) {
      if (!arr.length) continue;
      const colH = arr.reduce((s, n) => s + n.h, 0) + Math.max(0, arr.length - 1) * GAP_Y;
      const colW = Math.max(...arr.map(n => n.w));
      let curY = (totalH - colH) / 2;
      for (const n of arr) {
        pos.set(n.id, { x: curX + (colW - n.w) / 2, y: curY, w: n.w, h: n.h, cx: curX + colW / 2, cy: curY + n.h / 2 });
        curY += n.h + GAP_Y;
      }
      curX += colW + GAP_X;
    }
    totalW = curX - GAP_X + PAD;
  }

  const markerId = 'mm-arrow-' + Math.random().toString(36).slice(2, 8);
  const svg = svgEl('svg', {
    class: 'mm-svg',
    viewBox: `0 0 ${Math.ceil(totalW)} ${Math.ceil(totalH)}`,
    width: Math.ceil(totalW),
    height: Math.ceil(totalH)
  });
  const defs = svgEl('defs');
  const marker = svgEl('marker', {
    id: markerId, viewBox: '0 0 10 10', refX: '8.5', refY: '5',
    markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse'
  });
  marker.append(svgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', class: 'mm-arrow-fill' }));
  defs.append(marker);
  svg.append(defs);

  // Draw edges
  const edgesG = svgEl('g', { class: 'mm-edges' });
  for (const e of edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) continue;
    let x1, y1, x2, y2, d;
    if (!isHoriz) {
      const down = b.cy >= a.cy;
      x1 = a.cx; y1 = down ? a.y + a.h : a.y;
      x2 = b.cx; y2 = down ? b.y : b.y + b.h;
      const midY = (y1 + y2) / 2;
      d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
    } else {
      const right = b.cx >= a.cx;
      x1 = right ? a.x + a.w : a.x; y1 = a.cy;
      x2 = right ? b.x : b.x + b.w; y2 = b.cy;
      const midX = (x1 + x2) / 2;
      d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
    }
    edgesG.append(svgEl('path', {
      d,
      class: 'mm-edge' + (e.dashed ? ' is-dashed' : '') + (e.thick ? ' is-thick' : ''),
      'marker-end': `url(#${markerId})`
    }));
    if (e.label) {
      const lx = (x1 + x2) / 2;
      const ly = (y1 + y2) / 2;
      const lw = Math.max(30, e.label.length * 8 + 12);
      edgesG.append(svgEl('rect', { x: lx - lw / 2, y: ly - 10, width: lw, height: 20, rx: 6, class: 'mm-edge-label-bg' }));
      edgesG.append(svgEl('text', { x: lx, y: ly + 4, 'text-anchor': 'middle', class: 'mm-edge-label' }, e.label));
    }
  }
  svg.append(edgesG);

  // Draw nodes
  const nodesG = svgEl('g', { class: 'mm-nodes' });
  for (const n of nodes.values()) {
    const p = pos.get(n.id);
    if (!p) continue;
    const g = svgEl('g', { class: 'mm-node mm-shape-' + n.shape });
    if (n.shape === 'diamond') {
      const pts = `${p.cx},${p.y} ${p.x + p.w},${p.cy} ${p.cx},${p.y + p.h} ${p.x},${p.cy}`;
      g.append(svgEl('polygon', { points: pts, class: 'mm-node-box' }));
    } else {
      const rx = n.shape === 'circle' || n.shape === 'stadium' ? Math.round(p.h / 2) : n.shape === 'round' ? 12 : 7;
      g.append(svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx, class: 'mm-node-box' }));
    }
    const labelLines = n.label.split('\n');
    const startY = p.cy - ((labelLines.length - 1) * 16) / 2 + 4.5;
    labelLines.forEach((ln, idx) => {
      g.append(svgEl('text', { x: p.cx, y: startY + idx * 16, 'text-anchor': 'middle', class: 'mm-node-text' }, ln));
    });
    nodesG.append(g);
  }
  svg.append(nodesG);
  return { svg, kindLabel: 'Mermaid 流程图' };
}

function renderSequenceSvg(code) {
  const lines = code.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'));
  if (!/^sequenceDiagram\b/i.test(lines[0] || '')) return null;
  const participants = [];
  const pMap = new Map();
  const ensureP = (id, alias) => {
    const key = String(id || '').trim();
    if (!key) return null;
    if (!pMap.has(key)) {
      const item = { id: key, label: (alias || key).trim() };
      pMap.set(key, item);
      participants.push(item);
    } else if (alias) {
      pMap.get(key).label = alias.trim();
    }
    return key;
  };
  const messages = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const pm = line.match(/^(?:participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/i);
    if (pm) { ensureP(pm[1], pm[2]); continue; }
    const mm = line.match(/^([^:-]+?)\s*(-->>|->>|-->|->)\s*([^:]+?)\s*:\s*(.*)$/);
    if (mm) {
      const from = ensureP(mm[1]);
      const to = ensureP(mm[3]);
      if (from && to) messages.push({ from, to, dashed: mm[2].startsWith('--'), text: mm[4].trim() });
    }
  }
  if (!participants.length || !messages.length) return null;

  const COL_W = 148;
  const PAD = 24;
  const BOX_W = 112;
  const BOX_H = 34;
  const ROW_H = 44;
  const totalW = Math.max(320, participants.length * COL_W + PAD * 2);
  const topY = PAD;
  const lineStartY = topY + BOX_H;
  const lineEndY = lineStartY + messages.length * ROW_H + 24;
  const totalH = lineEndY + 20;

  const markerId = 'mm-seq-' + Math.random().toString(36).slice(2, 8);
  const svg = svgEl('svg', { class: 'mm-svg', viewBox: `0 0 ${totalW} ${totalH}`, width: totalW, height: totalH });
  const defs = svgEl('defs');
  const marker = svgEl('marker', { id: markerId, viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' });
  marker.append(svgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', class: 'mm-arrow-fill' }));
  defs.append(marker);
  svg.append(defs);

  const colX = new Map();
  participants.forEach((p, idx) => {
    const cx = PAD + COL_W * idx + COL_W / 2;
    colX.set(p.id, cx);
    svg.append(svgEl('line', { x1: cx, y1: lineStartY, x2: cx, y2: lineEndY, class: 'mm-lifeline' }));
    svg.append(svgEl('rect', { x: cx - BOX_W / 2, y: topY, width: BOX_W, height: BOX_H, rx: 7, class: 'mm-node-box' }));
    svg.append(svgEl('text', { x: cx, y: topY + 21, 'text-anchor': 'middle', class: 'mm-node-text' }, p.label.slice(0, 14)));
  });

  messages.forEach((m, idx) => {
    const x1 = colX.get(m.from);
    const x2 = colX.get(m.to);
    const y = lineStartY + 26 + idx * ROW_H;
    if (x1 === x2) {
      const d = `M ${x1} ${y - 8} C ${x1 + 42} ${y - 8}, ${x1 + 42} ${y + 10}, ${x1 + 4} ${y + 10}`;
      svg.append(svgEl('path', { d, class: 'mm-edge' + (m.dashed ? ' is-dashed' : ''), 'marker-end': `url(#${markerId})` }));
      svg.append(svgEl('text', { x: x1 + 46, y: y + 4, class: 'mm-edge-label' }, m.text.slice(0, 32)));
    } else {
      svg.append(svgEl('line', { x1, y1: y, x2, y2: y, class: 'mm-edge' + (m.dashed ? ' is-dashed' : ''), 'marker-end': `url(#${markerId})` }));
      svg.append(svgEl('text', { x: (x1 + x2) / 2, y: y - 7, 'text-anchor': 'middle', class: 'mm-edge-label' }, m.text.slice(0, 36)));
    }
  });

  return { svg, kindLabel: 'Mermaid 时序图' };
}

function createMermaidBlock(code, opts = {}) {
  const trimmed = String(code || '').trim();
  const rendered = !opts.streaming
    ? (renderFlowchartSvg(trimmed) || renderSequenceSvg(trimmed))
    : null;
  if (!rendered) return createCodeBlock(code, 'mermaid', opts);

  const card = document.createElement('div');
  card.className = 'md-mermaid-card';

  const head = document.createElement('div');
  head.className = 'md-mermaid-head';
  const title = document.createElement('span');
  title.className = 'md-mermaid-title';
  title.textContent = rendered.kindLabel;

  const actions = document.createElement('div');
  actions.className = 'md-code-actions';
  let showSource = false;
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'md-mermaid-toggle';
  toggleBtn.textContent = '源码';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'md-code-btn';
  copyBtn.title = '复制 Mermaid 源码';
  copyBtn.append(icon('copy-outline', { size: 14 }));
  copyBtn.onclick = async () => {
    let ok = false;
    if (opts.onCopy) ok = (await opts.onCopy(code)) !== false;
    else { try { await navigator.clipboard.writeText(code); ok = true; } catch {} }
    if (ok) {
      copyBtn.replaceChildren(icon('check-outline', { size: 14 }));
      setTimeout(() => copyBtn.replaceChildren(icon('copy-outline', { size: 14 })), 1600);
    }
  };

  actions.append(toggleBtn, copyBtn);
  head.append(title, actions);

  const stage = document.createElement('div');
  stage.className = 'md-mermaid-stage';
  stage.append(rendered.svg);

  const srcWrap = document.createElement('pre');
  srcWrap.className = 'md-code-pre';
  srcWrap.hidden = true;
  const srcCode = document.createElement('code');
  srcCode.textContent = code;
  srcWrap.append(srcCode);

  toggleBtn.onclick = () => {
    showSource = !showSource;
    toggleBtn.textContent = showSource ? '图表' : '源码';
    stage.hidden = showSource;
    srcWrap.hidden = !showSource;
  };

  card.append(head, stage, srcWrap);
  return card;
}

function createAgentEmbedBlock(rawSrc, opts = {}) {
  let cleanPath = String(rawSrc || '').trim();
  if (cleanPath.startsWith('file://')) {
    try { cleanPath = decodeURIComponent(new URL(cleanPath).pathname); } catch {}
  }
  const name = cleanPath.split('/').filter(Boolean).pop() || '交互组件';
  const card = document.createElement('div');
  card.className = 'md-embed-card';

  const head = document.createElement('div');
  head.className = 'md-embed-head';
  const label = document.createElement('span');
  label.className = 'md-embed-title';
  label.append(icon('layers-outline', { size: 13 }), document.createTextNode('交互组件 · ' + name));
  head.append(label);

  if (opts.onOpenArtifact) {
    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'md-mermaid-toggle';
    expandBtn.textContent = '在侧栏展开';
    expandBtn.onclick = () => opts.onOpenArtifact(cleanPath);
    head.append(expandBtn);
  }
  card.append(head);

  if (opts.chatId && opts.authKey && cleanPath) {
    const iframe = document.createElement('iframe');
    iframe.className = 'md-embed-frame';
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.loading = 'lazy';
    const qs = new URLSearchParams({
      path: cleanPath,
      theme: opts.theme === 'light' ? 'light' : 'dark',
      key: opts.authKey
    });
    iframe.src = `/api/chats/${encodeURIComponent(opts.chatId)}/artifact-raw?${qs}`;
    card.append(iframe);
  } else {
    const note = document.createElement('div');
    note.className = 'md-embed-fallback';
    note.textContent = cleanPath || '（无效的组件地址）';
    card.append(note);
  }
  return card;
}

export function createCodeBlock(code, lang = '', { onCopy } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'md-code-block';

  const bannerWrap = document.createElement('div');
  bannerWrap.className = 'md-code-banner-wrap';
  const banner = document.createElement('div');
  banner.className = 'md-code-banner';
  banner.setAttribute('data-code-block-banner', '');

  const langEl = document.createElement('span');
  langEl.className = 'md-code-lang';
  langEl.textContent = (lang || 'text').toLowerCase();

  const actions = document.createElement('div');
  actions.className = 'md-code-actions';

  const wrapBtn = document.createElement('button');
  wrapBtn.type = 'button';
  wrapBtn.className = 'md-code-btn';
  wrapBtn.title = '切换自动换行';
  wrapBtn.setAttribute('aria-pressed', 'false');
  wrapBtn.append(icon('wrap-lines-outline', { size: 14 }));

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'md-code-btn';
  copyBtn.title = '复制代码';
  copyBtn.append(icon('copy-outline', { size: 14 }));

  actions.append(wrapBtn, copyBtn);
  banner.append(langEl, actions);
  bannerWrap.append(banner);

  const pre = document.createElement('pre');
  pre.className = 'md-code-pre';
  const codeEl = document.createElement('code');
  codeEl.append(highlightCode(code, lang));
  pre.append(codeEl);

  wrapBtn.onclick = () => {
    const next = !pre.classList.contains('is-wrapped');
    pre.classList.toggle('is-wrapped', next);
    wrapBtn.setAttribute('aria-pressed', String(next));
  };
  copyBtn.onclick = async () => {
    let ok = false;
    if (onCopy) {
      ok = (await onCopy(code)) !== false;
    } else {
      try {
        await navigator.clipboard.writeText(code);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (ok) {
      copyBtn.replaceChildren(icon('check-outline', { size: 14 }));
      setTimeout(() => copyBtn.replaceChildren(icon('copy-outline', { size: 14 })), 1600);
    }
  };

  wrap.append(bannerWrap, pre);
  return wrap;
}

function parseFileHref(rawUrl) {
  if (/^(?:\/(?:Users|tmp|private|var|opt|Applications|Library|Volumes|etc|System)\/|~\/)/.test(rawUrl)) {
    let path = rawUrl;
    let line;
    const hashMatch = path.match(/#L(\d+)(?:-L?\d+)?$/i);
    if (hashMatch) {
      line = Number.parseInt(hashMatch[1], 10);
      path = path.slice(0, hashMatch.index);
    } else {
      const colonMatch = path.match(/:(\d+)(?::\d+)?$/);
      if (colonMatch) {
        line = Number.parseInt(colonMatch[1], 10);
        path = path.slice(0, colonMatch.index);
      }
    }
    return path ? { path, line } : null;
  }
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'file:') return null;
    const path = decodeURIComponent(u.pathname);
    let line;
    const lm = u.hash.match(/^#L(\d+)/i);
    if (lm) line = Number.parseInt(lm[1], 10);
    return { path, line };
  } catch {
    return null;
  }
}

function appendPlainWithRefs(node, text, opts) {
  const chats = opts.chats || [];
  // Combined regex for chat links, @file{...}, and bare https:// URLs
  const combined = new RegExp(
    '(' + chatLinks().source + ')' +
    '|@\\{([^}\\n]+)\\}' +
    '|(https?:\\/\\/[^\\s<>()\\[\\]"\']+)',
    'g'
  );
  let last = 0;
  for (const m of text.matchAll(combined)) {
    if (m.index > last) node.append(text.slice(last, m.index));
    const chatId = m[2] || m[3];
    const fileRef = m[4];
    const bareUrl = m[5];
    if (chatId) {
      const target = chats.find(c => c.id === chatId);
      const a = document.createElement('a');
      a.href = chatLink(chatId);
      a.className = 'md-chat-link';
      a.textContent = target?.title || '打开引用的会话';
      a.title = m[0];
      a.onclick = (e) => { e.preventDefault(); opts.onOpenChat?.(chatId); };
      node.append(a);
    } else if (fileRef) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'md-file-chip';
      btn.title = fileRef + '（点击预览 · 右键复制文件或地址）';
      btn.append(icon('deliver-doc', { size: 13 }), document.createTextNode(fileRef));
      btn.onclick = () => opts.onOpenFile?.(fileRef);
      btn.oncontextmenu = (e) => {
        if (!opts.onFileContextMenu) return;
        e.preventDefault();
        e.stopPropagation();
        opts.onFileContextMenu(e, fileRef);
      };
      node.append(btn);
    } else if (bareUrl) {
      const cleanUrl = bareUrl.replace(/[.,;:!?)]+$/, '');
      const trail = bareUrl.slice(cleanUrl.length);
      const a = document.createElement('a');
      a.href = cleanUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = cleanUrl;
      node.append(a);
      if (trail) node.append(trail);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) node.append(text.slice(last));
}

function findMatchingParen(str, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    } else if (ch === '\n') {
      return -1;
    }
  }
  return -1;
}

function renderInline(parent, text, opts) {
  let i = 0;
  let buf = '';
  const flush = () => {
    if (buf) { appendPlainWithRefs(parent, buf, opts); buf = ''; }
  };

  while (i < text.length) {
    // Escaped char
    if (text[i] === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~|>]/.test(text[i + 1])) {
      buf += text[i + 1];
      i += 2;
      continue;
    }

    // Inline code
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i) {
        flush();
        const code = document.createElement('code');
        code.textContent = text.slice(i + 1, end);
        parent.append(code);
        i = end + 1;
        continue;
      }
    }

    // Markdown link [label](url)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = findMatchingParen(text, closeBracket + 1);
        if (closeParen > closeBracket + 1) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, closeParen).trim();
          flush();
          const fileInfo = parseFileHref(rawUrl);
          const chatMatch = rawUrl.match(/^antigravity-chat:\/\/chat\/([a-f0-9-]+)$/i);
          if (chatMatch) {
            const a = document.createElement('a');
            a.href = rawUrl;
            a.textContent = label;
            a.onclick = (e) => { e.preventDefault(); opts.onOpenChat?.(chatMatch[1]); };
            parent.append(a);
          } else if (fileInfo) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'md-file-link';
            btn.title = fileInfo.path + (fileInfo.line ? ':' + fileInfo.line : '') + '（点击预览 · 右键复制文件或地址）';
            btn.append(icon('deliver-doc', { size: 13, className: 'md-link-icon' }));
            btn.append(document.createTextNode(label));
            btn.onclick = () => opts.onOpenFile?.(fileInfo.path, fileInfo.line);
            btn.oncontextmenu = (e) => {
              if (!opts.onFileContextMenu) return;
              e.preventDefault();
              e.stopPropagation();
              opts.onFileContextMenu(e, fileInfo.path, fileInfo.line);
            };
            parent.append(btn);
          } else if (/^https?:\/\//i.test(rawUrl) || /^mailto:/i.test(rawUrl)) {
            const a = document.createElement('a');
            a.href = rawUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            renderInline(a, label, opts);
            parent.append(a);
          } else {
            const span = document.createElement('span');
            span.className = 'md-safe-link';
            renderInline(span, label, opts);
            parent.append(span);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold+Italic ***...***
    if (text.startsWith('***', i)) {
      const end = text.indexOf('***', i + 3);
      if (end > i + 3) {
        flush();
        const strong = document.createElement('strong');
        const em = document.createElement('em');
        renderInline(em, text.slice(i + 3, end), opts);
        strong.append(em);
        parent.append(strong);
        i = end + 3;
        continue;
      }
    }

    // Bold **...** or __...__
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const delim = text.slice(i, i + 2);
      const end = text.indexOf(delim, i + 2);
      if (end > i + 2 && !text.slice(i + 2, end).includes('\n')) {
        flush();
        const strong = document.createElement('strong');
        renderInline(strong, text.slice(i + 2, end), opts);
        parent.append(strong);
        i = end + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (text.startsWith('~~', i)) {
      const end = text.indexOf('~~', i + 2);
      if (end > i + 2 && !text.slice(i + 2, end).includes('\n')) {
        flush();
        const del = document.createElement('del');
        renderInline(del, text.slice(i + 2, end), opts);
        parent.append(del);
        i = end + 2;
        continue;
      }
    }

    // Italic *...*
    if (text[i] === '*' && text[i + 1] !== ' ' && text[i + 1] !== '*') {
      const end = text.indexOf('*', i + 1);
      if (end > i + 1 && text[end - 1] !== ' ' && !text.slice(i + 1, end).includes('\n')) {
        flush();
        const em = document.createElement('em');
        renderInline(em, text.slice(i + 1, end), opts);
        parent.append(em);
        i = end + 1;
        continue;
      }
    }

    // Hard line break (two spaces before \n or \n)
    if (text[i] === '\n') {
      flush();
      parent.append(document.createElement('br'));
      i++;
      continue;
    }

    buf += text[i];
    i++;
  }
  flush();
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map(cell => cell.trim());
}

function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every(c => /^:?-{2,}:?$/.test(c));
}

function parseTableAlignments(line) {
  return splitTableRow(line).map((c) => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

function isBlockStart(line, nextLine) {
  const t = line.trim();
  if (!t) return true;
  if (/^(`{3,}|~{3,})/.test(t)) return true;
  if (/^<agent-embed\b/i.test(t)) return true;
  if (/^#{1,6}\s+/.test(t)) return true;
  if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(t)) return true;
  if (/^>\s?/.test(t)) return true;
  if (/^\s*([-*+]|\d+\.)\s+/.test(line)) return true;
  if (line.includes('|') && nextLine !== undefined && isTableSeparator(nextLine)) return true;
  return false;
}

function parseBlocks(container, lines, opts) {
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }

    // Antigravity 2.0 inline HTML widget: <agent-embed src="..."></agent-embed>
    const embedMatch = trimmed.match(/^<agent-embed\b[^>]*\bsrc=["']([^"']+)["'][^>]*>(?:<\/agent-embed>)?$/i);
    if (embedMatch) {
      container.append(createAgentEmbedBlock(embedMatch[1], opts));
      i++;
      continue;
    }

    // Fenced code block (supports unclosed fence during streaming)
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`]*)/);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = fenceMatch[2] || '';
      const codeLines = [];
      i++;
      while (i < lines.length) {
        const closeRe = new RegExp(`^\\s*${fenceChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`);
        if (closeRe.test(lines[i])) { i++; break; }
        codeLines.push(lines[i]);
        i++;
      }
      const codeStr = codeLines.join('\n');
      if (lang.toLowerCase() === 'mermaid') {
        container.append(createMermaidBlock(codeStr, opts));
      } else {
        container.append(createCodeBlock(codeStr, lang, opts));
      }
      continue;
    }

    // Horizontal rule
    if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(trimmed)) {
      container.append(document.createElement('hr'));
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const lvl = headingMatch[1].length;
      const h = document.createElement('h' + lvl);
      renderInline(h, headingMatch[2].replace(/\s+#+\s*$/, ''), opts);
      container.append(h);
      i++;
      continue;
    }

    // Blockquote / GitHub Alert
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && (/^\s*>\s?/.test(lines[i]) || (lines[i].trim() !== '' && !isBlockStart(lines[i], lines[i + 1])))) {
        if (/^\s*>\s?/.test(lines[i])) quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        else quoteLines.push(lines[i]);
        i++;
      }
      const firstLine = (quoteLines[0] || '').trim();
      const alertMatch = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i);
      if (alertMatch) {
        const kind = alertMatch[1].toLowerCase();
        const alertTitles = { note: '说明', tip: '提示', important: '重要', warning: '警告', caution: '注意' };
        const box = document.createElement('div');
        box.className = `md-alert md-alert-${kind}`;
        const title = document.createElement('div');
        title.className = 'md-alert-title';
        title.append(icon(kind === 'warning' || kind === 'caution' ? 'warning-triangle-outline' : 'info-outline', { size: 14 }));
        title.append(document.createTextNode(alertTitles[kind] || alertMatch[1]));
        box.append(title);
        const body = document.createElement('div');
        body.className = 'md-alert-body';
        parseBlocks(body, quoteLines.slice(1), opts);
        box.append(body);
        container.append(box);
      } else {
        const bq = document.createElement('blockquote');
        parseBlocks(bq, quoteLines, opts);
        container.append(bq);
      }
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = parseTableAlignments(lines[i + 1]);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !/^\s*(`{3,}|~{3,}|#{1,6}\s)/.test(lines[i])) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const scroll = document.createElement('div');
      scroll.className = 'md-table-scroll' + (headers.length >= 4 ? ' md-table-wide' : '');
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const trHead = document.createElement('tr');
      headers.forEach((cell, idx) => {
        const th = document.createElement('th');
        if (aligns[idx] && aligns[idx] !== 'left') th.style.textAlign = aligns[idx];
        renderInline(th, cell, opts);
        trHead.append(th);
      });
      thead.append(trHead);
      const tbody = document.createElement('tbody');
      for (const r of bodyRows) {
        const tr = document.createElement('tr');
        for (let idx = 0; idx < headers.length; idx++) {
          const td = document.createElement('td');
          if (aligns[idx] && aligns[idx] !== 'left') td.style.textAlign = aligns[idx];
          renderInline(td, r[idx] ?? '', opts);
          tr.append(td);
        }
        tbody.append(tr);
      }
      table.append(thead, tbody);
      scroll.append(table);
      container.append(scroll);
      continue;
    }

    // Lists (unordered / ordered / task)
    const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const rootIndent = listMatch[1].length;
      const isOrdered = /\d+\./.test(listMatch[2]);
      const listEl = document.createElement(isOrdered ? 'ol' : 'ul');
      if (isOrdered) {
        const startNum = Number.parseInt(listMatch[2], 10);
        if (startNum !== 1) listEl.start = startNum;
      }

      while (i < lines.length) {
        const cur = lines[i];
        const m = cur.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
        if (!m) break;
        const indent = m[1].length;
        const itemOrdered = /\d+\./.test(m[2]);
        if (indent < rootIndent) break;
        if (indent === rootIndent && itemOrdered !== isOrdered) break;
        if (indent > rootIndent) {
          // Nested list attached to previous li
          const prevLi = listEl.lastElementChild;
          const subLines = [];
          while (i < lines.length) {
            const subM = lines[i].match(/^(\s*)/);
            if (!lines[i].trim()) { subLines.push(''); i++; continue; }
            if (subM[1].length > rootIndent) { subLines.push(lines[i]); i++; }
            else break;
          }
          if (prevLi) parseBlocks(prevLi, subLines, opts);
          continue;
        }

        const li = document.createElement('li');
        let itemText = m[3];
        const taskMatch = itemText.match(/^\[( |x|X)\]\s+(.*)$/);
        if (taskMatch) {
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = taskMatch[1].toLowerCase() === 'x';
          cb.disabled = true;
          li.append(cb);
          itemText = taskMatch[2];
        }
        i++;
        // Continuation indented text lines
        const contLines = [itemText];
        while (i < lines.length && lines[i].trim() && !/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) && !isBlockStart(lines[i], lines[i + 1])) {
          contLines.push(lines[i].trim());
          i++;
        }
        renderInline(li, contLines.join('\n'), opts);
        listEl.append(li);
      }
      container.append(listEl);
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i], lines[i + 1])) {
      paraLines.push(lines[i]);
      i++;
    }
    if (!paraLines.length) { paraLines.push(lines[i]); i++; }
    const p = document.createElement('p');
    renderInline(p, paraLines.join('\n'), opts);
    container.append(p);
  }
}

export function renderMarkdown(container, text, options = {}) {
  container.replaceChildren();
  container.classList.add('md-root');
  if (options.compact) container.classList.add('md-compact');
  else container.classList.remove('md-compact');
  if (!text) return;
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  parseBlocks(container, lines, options);
}
