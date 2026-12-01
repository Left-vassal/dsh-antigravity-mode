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

const PIE_PALETTE = ['#5b8cff', '#22c55e', '#f59e0b', '#ec4899', '#a855f7', '#06b6d4', '#f97316', '#84cc16', '#14b8a6', '#e11d48'];

function renderPieSvg(code) {
  const lines = code.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'));
  if (!/^pie\b/i.test(lines[0] || '')) return null;
  let titleText = '';
  const showData = /\bshowData\b/i.test(lines[0]);
  const slices = [];
  for (let i = 1; i < lines.length; i++) {
    const ln = lines[i];
    const tm = ln.match(/^title\s+(.+)$/i);
    if (tm) { titleText = tm[1].trim(); continue; }
    const sm = ln.match(/^["'](.+?)["']\s*:\s*([+-]?\d+(?:\.\d+)?)/);
    if (sm) {
      const val = Number(sm[2]);
      if (Number.isFinite(val) && val > 0) slices.push({ label: sm[1].trim(), value: val });
    }
  }
  if (!slices.length) return null;
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return null;

  const r = 74;
  const cx = 108;
  const titleOffset = titleText ? 26 : 6;
  const cy = titleOffset + r + 18;
  const legendX = cx + r + 34;
  const legendRowH = 22;
  const legendStartY = titleOffset + 22;
  const totalW = Math.max(400, legendX + 210);
  const totalH = Math.max(cy + r + 24, legendStartY + slices.length * legendRowH + 18);

  const svg = svgEl('svg', { class: 'mm-svg mm-pie-svg', viewBox: `0 0 ${totalW} ${totalH}`, width: totalW, height: totalH });
  if (titleText) {
    svg.append(svgEl('text', { x: totalW / 2, y: 20, 'text-anchor': 'middle', class: 'mm-pie-title' }, titleText.slice(0, 48)));
  }

  let angle = -Math.PI / 2;
  slices.forEach((sl, idx) => {
    const frac = sl.value / total;
    const sweep = frac * Math.PI * 2;
    const color = PIE_PALETTE[idx % PIE_PALETTE.length];
    if (slices.length === 1 || frac >= 0.9999) {
      svg.append(svgEl('circle', { cx, cy, r, fill: color, class: 'mm-pie-slice' }));
    } else {
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(angle + sweep);
      const y2 = cy + r * Math.sin(angle + sweep);
      const largeArc = sweep > Math.PI ? 1 : 0;
      const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
      svg.append(svgEl('path', { d, fill: color, class: 'mm-pie-slice' }));
    }
    if (frac >= 0.06) {
      const mid = angle + sweep / 2;
      const lx = cx + r * 0.62 * Math.cos(mid);
      const ly = cy + r * 0.62 * Math.sin(mid) + 4;
      svg.append(svgEl('text', { x: lx.toFixed(1), y: ly.toFixed(1), 'text-anchor': 'middle', class: 'mm-pie-pct' }, `${Math.round(frac * 100)}%`));
    }
    angle += sweep;

    const ly = legendStartY + idx * legendRowH;
    svg.append(svgEl('rect', { x: legendX, y: ly - 10, width: 11, height: 11, rx: 3, fill: color }));
    const pctText = `${(frac * 100).toFixed(1).replace(/\.0$/, '')}%`;
    const legendLabel = showData
      ? `${sl.label.slice(0, 18)} (${sl.value} · ${pctText})`
      : `${sl.label.slice(0, 20)} (${pctText})`;
    svg.append(svgEl('text', { x: legendX + 18, y: ly, class: 'mm-pie-legend' }, legendLabel));
  });

  return { svg, kindLabel: 'Mermaid 饼图' };
}

function renderStateSvg(code) {
  const lines = code.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'));
  if (!/^stateDiagram(?:-v2)?\b/i.test(lines[0] || '')) return null;
  let isHoriz = false;
  const nodes = new Map();
  const edges = [];
  let startCount = 0;
  let endCount = 0;

  const ensureState = (rawId, labelOpt, shapeOpt) => {
    const id = String(rawId || '').trim();
    if (!id) return null;
    if (!nodes.has(id)) {
      nodes.set(id, { id, label: labelOpt || id, shape: shapeOpt || 'round' });
    } else if (labelOpt && nodes.get(id).label === id) {
      nodes.get(id).label = labelOpt;
    }
    return nodes.get(id);
  };

  for (let i = 1; i < lines.length; i++) {
    const ln = lines[i];
    if (/^direction\s+(LR|RL)\b/i.test(ln)) { isHoriz = true; continue; }
    if (/^direction\s+(TD|TB|BT)\b/i.test(ln)) { isHoriz = false; continue; }
    if (/^(note|end\s+note|classDef|class|style)\b/i.test(ln)) continue;

    const aliasM = ln.match(/^state\s+["'](.+?)["']\s+as\s+([A-Za-z0-9_.-]+)$/i);
    if (aliasM) { ensureState(aliasM[2], aliasM[1], 'round'); continue; }

    const transM = ln.match(/^(\[\*\]|[A-Za-z0-9_.\u4e00-\u9fa5-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_.\u4e00-\u9fa5-]+)(?:\s*:\s*(.+))?$/);
    if (transM) {
      let fromId = transM[1];
      let toId = transM[2];
      const label = (transM[3] || '').trim();
      if (fromId === '[*]') {
        fromId = `__start_${++startCount}`;
        ensureState(fromId, '', 'state-start');
      } else {
        ensureState(fromId, fromId, 'round');
      }
      if (toId === '[*]') {
        toId = `__end_${++endCount}`;
        ensureState(toId, '', 'state-end');
      } else {
        ensureState(toId, toId, 'round');
      }
      edges.push({ from: fromId, to: toId, label });
      continue;
    }

    const descM = ln.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.+)$/);
    if (descM) {
      const existing = ensureState(descM[1], descM[1], 'round');
      if (existing && existing.label === existing.id) {
        existing.label = `${descM[1]}\n${descM[2].trim()}`;
      }
    }
  }
  if (!nodes.size || !edges.length) return null;

  // Layered layout (BFS from zero-indegree states)
  const indeg = new Map();
  const adj = new Map();
  for (const id of nodes.keys()) { indeg.set(id, 0); adj.set(id, []); }
  for (const e of edges) {
    if (e.from !== e.to) {
      adj.get(e.from)?.push(e.to);
      indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
    }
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
  const visited = new Set();
  while (queue.length) {
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    const cl = layer.get(cur) || 0;
    for (const nxt of adj.get(cur) || []) {
      if (!layer.has(nxt) || layer.get(nxt) < cl + 1) {
        if (cl + 1 <= nodes.size) layer.set(nxt, cl + 1);
      }
      if (!visited.has(nxt)) queue.push(nxt);
    }
  }
  for (const id of nodes.keys()) { if (!layer.has(id)) layer.set(id, 0); }

  const groups = new Map();
  for (const [id, lv] of layer.entries()) {
    if (!groups.has(lv)) groups.set(lv, []);
    groups.get(lv).push(id);
  }
  const sortedLevels = [...groups.keys()].sort((a, b) => a - b);

  const PAD = 28;
  const GAP_X = 56;
  const GAP_Y = 52;
  const pos = new Map();
  for (const n of nodes.values()) {
    if (n.shape === 'state-start' || n.shape === 'state-end') {
      n.w = 24;
      n.h = 24;
    } else {
      const textLines = n.label.split('\n');
      const maxChars = Math.max(...textLines.map(s => [...s].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 1.7 : 1), 0)), 4);
      n.w = Math.min(200, Math.max(82, Math.round(maxChars * 8.2 + 28)));
      n.h = Math.max(36, textLines.length * 17 + 16);
    }
  }

  let totalW = 0;
  let totalH = 0;
  if (isHoriz) {
    let curX = PAD;
    for (const lv of sortedLevels) {
      const ids = groups.get(lv);
      const colW = Math.max(...ids.map(id => nodes.get(id).w));
      let curY = PAD;
      for (const id of ids) {
        const n = nodes.get(id);
        pos.set(id, { x: curX + (colW - n.w) / 2, y: curY, w: n.w, h: n.h });
        curY += n.h + GAP_Y;
      }
      totalH = Math.max(totalH, curY - GAP_Y + PAD);
      curX += colW + GAP_X;
    }
    totalW = curX - GAP_X + PAD;
  } else {
    let curY = PAD;
    for (const lv of sortedLevels) {
      const ids = groups.get(lv);
      const rowH = Math.max(...ids.map(id => nodes.get(id).h));
      let curX = PAD;
      for (const id of ids) {
        const n = nodes.get(id);
        pos.set(id, { x: curX, y: curY + (rowH - n.h) / 2, w: n.w, h: n.h });
        curX += n.w + GAP_X;
      }
      totalW = Math.max(totalW, curX - GAP_X + PAD);
      curY += rowH + GAP_Y;
    }
    totalH = curY - GAP_Y + PAD;
    // Center each row horizontally
    for (const lv of sortedLevels) {
      const ids = groups.get(lv);
      const rowMaxX = Math.max(...ids.map(id => pos.get(id).x + pos.get(id).w));
      const rowMinX = Math.min(...ids.map(id => pos.get(id).x));
      const shift = Math.max(0, (totalW - (rowMaxX - rowMinX)) / 2 - rowMinX);
      for (const id of ids) pos.get(id).x += shift;
    }
  }

  const markerId = 'mm-st-' + Math.random().toString(36).slice(2, 8);
  const svg = svgEl('svg', { class: 'mm-svg', viewBox: `0 0 ${Math.ceil(totalW)} ${Math.ceil(totalH)}`, width: Math.ceil(totalW), height: Math.ceil(totalH) });
  const defs = svgEl('defs');
  const marker = svgEl('marker', { id: markerId, viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' });
  marker.append(svgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', class: 'mm-arrow-fill' }));
  defs.append(marker);
  svg.append(defs);

  for (const e of edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) continue;
    let d, lx, ly;
    if (e.from === e.to) {
      const rx = a.x + a.w;
      const ry = a.y + a.h / 2;
      d = `M ${rx} ${ry - 8} C ${rx + 36} ${ry - 24}, ${rx + 36} ${ry + 24}, ${rx} ${ry + 8}`;
      lx = rx + 32;
      ly = ry;
    } else if (isHoriz) {
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      const mx = (x1 + x2) / 2;
      d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
      lx = mx;
      ly = (y1 + y2) / 2 - 6;
    } else {
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      const my = (y1 + y2) / 2;
      d = `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
      lx = (x1 + x2) / 2;
      ly = my - 5;
    }
    svg.append(svgEl('path', { d, class: 'mm-edge', 'marker-end': `url(#${markerId})` }));
    if (e.label) {
      svg.append(svgEl('text', { x: lx, y: ly, 'text-anchor': 'middle', class: 'mm-edge-label' }, e.label.slice(0, 24)));
    }
  }

  for (const [id, n] of nodes.entries()) {
    const p = pos.get(id);
    if (!p) continue;
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    if (n.shape === 'state-start') {
      svg.append(svgEl('circle', { cx, cy, r: 9, class: 'mm-state-start' }));
    } else if (n.shape === 'state-end') {
      svg.append(svgEl('circle', { cx, cy, r: 10, class: 'mm-state-end-outer' }));
      svg.append(svgEl('circle', { cx, cy, r: 5.5, class: 'mm-state-start' }));
    } else {
      svg.append(svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 10, class: 'mm-node-box' }));
      const tLines = n.label.split('\n');
      const startY = cy - ((tLines.length - 1) * 16) / 2 + 4;
      tLines.forEach((tl, idx) => {
        svg.append(svgEl('text', { x: cx, y: startY + idx * 16, 'text-anchor': 'middle', class: 'mm-node-text' }, tl.slice(0, 24)));
      });
    }
  }

  return { svg, kindLabel: 'Mermaid 状态图' };
}

let mermaidModalDialog = null;

function openMermaidModal(svgNode, titleLabel, rawCode, opts = {}) {
  if (!mermaidModalDialog) {
    const dlg = document.createElement('dialog');
    dlg.className = 'md-mermaid-modal';
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
    mermaidModalDialog = dlg;
  }
  const dlg = mermaidModalDialog;
  dlg.replaceChildren();
  let zoom = 1;

  const box = document.createElement('div');
  box.className = 'md-mermaid-modal-box';

  const head = document.createElement('div');
  head.className = 'md-mermaid-modal-head';
  const titleEl = document.createElement('strong');
  titleEl.textContent = titleLabel || 'Mermaid 图表';

  const controls = document.createElement('div');
  controls.className = 'md-mermaid-modal-controls';

  const zoomOutBtn = document.createElement('button');
  zoomOutBtn.type = 'button';
  zoomOutBtn.className = 'md-mermaid-toggle';
  zoomOutBtn.textContent = '−';
  const zoomLbl = document.createElement('button');
  zoomLbl.type = 'button';
  zoomLbl.className = 'md-mermaid-toggle';
  zoomLbl.textContent = '100%';
  const zoomInBtn = document.createElement('button');
  zoomInBtn.type = 'button';
  zoomInBtn.className = 'md-mermaid-toggle';
  zoomInBtn.textContent = '+';

  const copySvgBtn = document.createElement('button');
  copySvgBtn.type = 'button';
  copySvgBtn.className = 'md-mermaid-toggle';
  copySvgBtn.textContent = '复制 SVG';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'md-code-btn';
  closeBtn.title = '关闭 (Esc)';
  closeBtn.append(icon('close-outline', { size: 15 }));
  closeBtn.onclick = () => dlg.close();

  controls.append(zoomOutBtn, zoomLbl, zoomInBtn, copySvgBtn, closeBtn);
  head.append(titleEl, controls);

  const stage = document.createElement('div');
  stage.className = 'md-mermaid-modal-stage';
  const cloned = svgNode.cloneNode(true);
  stage.append(cloned);

  const applyZoom = (next) => {
    zoom = Math.max(0.4, Math.min(3, Math.round(next * 100) / 100));
    zoomLbl.textContent = Math.round(zoom * 100) + '%';
    cloned.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
    cloned.style.transformOrigin = 'top left';
  };
  zoomOutBtn.onclick = () => applyZoom(zoom - 0.2);
  zoomLbl.onclick = () => applyZoom(1);
  zoomInBtn.onclick = () => applyZoom(zoom + 0.2);
  copySvgBtn.onclick = async () => {
    try {
      const svgStr = new XMLSerializer().serializeToString(svgNode);
      if (opts.onCopy) await opts.onCopy(svgStr);
      else await navigator.clipboard.writeText(svgStr);
      copySvgBtn.textContent = '已复制';
      setTimeout(() => { copySvgBtn.textContent = '复制 SVG'; }, 1400);
    } catch {}
  };

  box.append(head, stage);
  dlg.append(box);
  if (!dlg.open) dlg.showModal();
}

function createMermaidBlock(code, opts = {}) {
  const trimmed = String(code || '').trim();
  const rendered = !opts.streaming
    ? (renderFlowchartSvg(trimmed) || renderSequenceSvg(trimmed) || renderPieSvg(trimmed) || renderStateSvg(trimmed))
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
  let zoom = 1;

  const zoomOutBtn = document.createElement('button');
  zoomOutBtn.type = 'button';
  zoomOutBtn.className = 'md-mermaid-toggle';
  zoomOutBtn.title = '缩小';
  zoomOutBtn.textContent = '−';

  const zoomResetBtn = document.createElement('button');
  zoomResetBtn.type = 'button';
  zoomResetBtn.className = 'md-mermaid-toggle';
  zoomResetBtn.title = '重置缩放';
  zoomResetBtn.textContent = '100%';

  const zoomInBtn = document.createElement('button');
  zoomInBtn.type = 'button';
  zoomInBtn.className = 'md-mermaid-toggle';
  zoomInBtn.title = '放大';
  zoomInBtn.textContent = '+';

  const fsBtn = document.createElement('button');
  fsBtn.type = 'button';
  fsBtn.className = 'md-code-btn';
  fsBtn.title = '全屏查看图表';
  fsBtn.append(icon('fullscreen-outline', { size: 14 }));

  const copySvgBtn = document.createElement('button');
  copySvgBtn.type = 'button';
  copySvgBtn.className = 'md-mermaid-toggle';
  copySvgBtn.title = '复制 SVG 矢量图';
  copySvgBtn.textContent = 'SVG';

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

  actions.append(zoomOutBtn, zoomResetBtn, zoomInBtn, fsBtn, copySvgBtn, toggleBtn, copyBtn);
  head.append(title, actions);

  const stage = document.createElement('div');
  stage.className = 'md-mermaid-stage';
  stage.append(rendered.svg);

  const applyZoom = (next) => {
    zoom = Math.max(0.5, Math.min(2.4, Math.round(next * 100) / 100));
    zoomResetBtn.textContent = Math.round(zoom * 100) + '%';
    rendered.svg.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
    rendered.svg.style.transformOrigin = 'top center';
  };
  zoomOutBtn.onclick = () => applyZoom(zoom - 0.2);
  zoomResetBtn.onclick = () => applyZoom(1);
  zoomInBtn.onclick = () => applyZoom(zoom + 0.2);
  fsBtn.onclick = () => openMermaidModal(rendered.svg, rendered.kindLabel, code, opts);
  copySvgBtn.onclick = async () => {
    try {
      const svgStr = new XMLSerializer().serializeToString(rendered.svg);
      if (opts.onCopy) await opts.onCopy(svgStr);
      else await navigator.clipboard.writeText(svgStr);
      copySvgBtn.textContent = '已复制';
      setTimeout(() => { copySvgBtn.textContent = 'SVG'; }, 1400);
    } catch {}
  };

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
    zoomOutBtn.hidden = showSource;
    zoomResetBtn.hidden = showSource;
    zoomInBtn.hidden = showSource;
    fsBtn.hidden = showSource;
  };

  card.append(head, stage, srcWrap);
  return card;
}

// --- Native MathML LaTeX Renderer (Zero External Libraries) ---
const MATH_NS = 'http://www.w3.org/1998/Math/MathML';

function mathEl(tag, text, attrs = {}) {
  const el = document.createElementNS(MATH_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  if (text !== undefined) el.textContent = String(text);
  return el;
}

const LATEX_SYMBOLS = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ',
  rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'φ', varphi: 'ϕ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', ell: 'ℓ',
  Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', wp: '℘', emptyset: '∅', varnothing: '∅'
};

const LATEX_OPS = {
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', bullet: '•',
  oplus: '⊕', otimes: '⊗', odot: '⊙',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡',
  sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇',
  cup: '∪', cap: '∩', setminus: '∖', land: '∧', lor: '∨', lnot: '¬', neg: '¬',
  forall: '∀', exists: '∃', nexists: '∄', therefore: '∴', because: '∵',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', mapsto: '↦',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', implies: '⇒',
  uparrow: '↑', downarrow: '↓', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
  angle: '∠', perp: '⊥', parallel: '∥', mid: '|', colon: ':', comma: ',',
  quad: '\u2001', qquad: '\u2001\u2001', ',': '\u2009', ';': '\u2005', '!': ''
};

const LATEX_BIG_OPS = {
  sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮',
  bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂', lim: 'lim', sup: 'sup', inf: 'inf', max: 'max', min: 'min'
};

const LATEX_FUNCS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'det', 'dim', 'ker',
  'arg', 'deg', 'gcd', 'lcm', 'Pr', 'mod', 'bmod', 'pmod'
]);

const LATEX_ACCENTS = {
  hat: '^', widehat: '^', bar: '¯', overline: '¯', tilde: '~', widetilde: '~',
  vec: '→', dot: '˙', ddot: '¨', acute: '´', grave: '`'
};

const BLACKBOARD_MAP = {
  R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', E: '𝔼', H: 'ℍ'
};

function tokenizeLatex(src) {
  const tokens = [];
  let i = 0;
  const s = String(src || '');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '\\') {
      if (i + 1 < s.length) {
        const nxt = s[i + 1];
        if (nxt === '\\') { tokens.push({ type: 'nl', value: '\\\\' }); i += 2; continue; }
        if (/[A-Za-z]/.test(nxt)) {
          let j = i + 1;
          while (j < s.length && /[A-Za-z]/.test(s[j])) j++;
          tokens.push({ type: 'cmd', value: s.slice(i + 1, j) });
          i = j;
          continue;
        }
        tokens.push({ type: 'cmd', value: nxt });
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (ch === '{' || ch === '}' || ch === '^' || ch === '_' || ch === '&') {
      tokens.push({ type: ch, value: ch });
      i++;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      tokens.push({ type: 'num', value: s.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      tokens.push({ type: 'id', value: ch });
      i++;
      continue;
    }
    tokens.push({ type: 'op', value: ch });
    i++;
  }
  return tokens;
}

function renderLatexMathML(tex, displayMode = false) {
  const tokens = tokenizeLatex(tex);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const parseRawGroupText = () => {
    if (peek()?.type === '{') {
      next();
      let depth = 1;
      let out = '';
      while (pos < tokens.length && depth > 0) {
        const t = next();
        if (t.type === '{') { depth++; out += '{'; }
        else if (t.type === '}') { depth--; if (depth > 0) out += '}'; }
        else if (t.type === 'cmd') out += LATEX_SYMBOLS[t.value] || LATEX_OPS[t.value] || t.value;
        else out += t.value;
      }
      return out;
    }
    const t = next();
    return t ? t.value : '';
  };

  const parseEnv = (envName) => {
    const rows = [];
    let curRow = [];
    let curCell = mathEl('mrow');
    const flushCell = () => { curRow.push(curCell); curCell = mathEl('mrow'); };
    const flushRow = () => { flushCell(); rows.push(curRow); curRow = []; };
    while (pos < tokens.length) {
      const t = peek();
      if (t.type === 'cmd' && t.value === 'end') {
        next();
        parseRawGroupText();
        break;
      }
      if (t.type === '&') { next(); flushCell(); continue; }
      if (t.type === 'nl') { next(); flushRow(); continue; }
      const node = parseScriptedAtom();
      if (node) curCell.append(node);
    }
    if (curCell.childNodes.length || curRow.length) flushRow();

    const mtable = mathEl('mtable');
    for (const r of rows) {
      const mtr = mathEl('mtr');
      for (const cell of r) {
        const mtd = mathEl('mtd');
        mtd.append(cell);
        mtr.append(mtd);
      }
      mtable.append(mtr);
    }
    const delims = {
      pmatrix: ['(', ')'],
      bmatrix: ['[', ']'],
      Bmatrix: ['{', '}'],
      vmatrix: ['|', '|'],
      Vmatrix: ['‖', '‖'],
      cases: ['{', '']
    }[envName];
    if (!delims) return mtable;
    const row = mathEl('mrow');
    if (delims[0]) row.append(mathEl('mo', delims[0], { stretchy: 'true' }));
    row.append(mtable);
    if (delims[1]) row.append(mathEl('mo', delims[1], { stretchy: 'true' }));
    return row;
  };

  const parseGroupOrAtom = () => {
    if (peek()?.type === '{') {
      next();
      const row = mathEl('mrow');
      while (pos < tokens.length && peek().type !== '}') {
        const node = parseScriptedAtom();
        if (node) row.append(node);
      }
      if (peek()?.type === '}') next();
      return row.childNodes.length === 1 ? row.firstChild : row;
    }
    return parseAtom();
  };

  const parseBracketOpt = () => {
    if (peek()?.type === 'op' && peek().value === '[') {
      next();
      const row = mathEl('mrow');
      while (pos < tokens.length && !(peek().type === 'op' && peek().value === ']')) {
        const node = parseScriptedAtom();
        if (node) row.append(node);
      }
      if (peek()?.type === 'op' && peek().value === ']') next();
      return row;
    }
    return null;
  };

  const parseAtom = () => {
    const t = next();
    if (!t) return null;
    if (t.type === '{') {
      const row = mathEl('mrow');
      while (pos < tokens.length && peek().type !== '}') {
        const node = parseScriptedAtom();
        if (node) row.append(node);
      }
      if (peek()?.type === '}') next();
      return row;
    }
    if (t.type === '}') return null;
    if (t.type === 'num') return mathEl('mn', t.value);
    if (t.type === 'id') return mathEl('mi', t.value);
    if (t.type === 'op') {
      if (t.value === "'") return mathEl('mo', '′');
      return mathEl('mo', t.value);
    }
    if (t.type === 'nl') return mathEl('mspace', undefined, { linebreak: 'newline' });
    if (t.type === '&') return mathEl('mspace', undefined, { width: '0.6em' });

    if (t.type === 'cmd') {
      const cmd = t.value;
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const num = parseGroupOrAtom() || mathEl('mrow');
        const den = parseGroupOrAtom() || mathEl('mrow');
        const mfrac = mathEl('mfrac');
        mfrac.append(num, den);
        return mfrac;
      }
      if (cmd === 'binom' || cmd === 'dbinom') {
        const num = parseGroupOrAtom() || mathEl('mrow');
        const den = parseGroupOrAtom() || mathEl('mrow');
        const mfrac = mathEl('mfrac', undefined, { linethickness: '0' });
        mfrac.append(num, den);
        const row = mathEl('mrow');
        row.append(mathEl('mo', '('), mfrac, mathEl('mo', ')'));
        return row;
      }
      if (cmd === 'sqrt') {
        const idx = parseBracketOpt();
        const inner = parseGroupOrAtom() || mathEl('mrow');
        if (idx) {
          const mroot = mathEl('mroot');
          mroot.append(inner, idx);
          return mroot;
        }
        const msqrt = mathEl('msqrt');
        msqrt.append(inner);
        return msqrt;
      }
      if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox') {
        return mathEl('mtext', parseRawGroupText());
      }
      if (cmd === 'mathrm' || cmd === 'operatorname') {
        return mathEl('mi', parseRawGroupText(), { mathvariant: 'normal' });
      }
      if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
        const inner = parseGroupOrAtom() || mathEl('mrow');
        const style = mathEl('mstyle', undefined, { mathvariant: 'bold' });
        style.append(inner);
        return style;
      }
      if (cmd === 'mathbb') {
        const txt = parseRawGroupText();
        const mapped = [...txt].map(c => BLACKBOARD_MAP[c] || c).join('');
        return mathEl('mi', mapped, { mathvariant: 'double-struck' });
      }
      if (cmd === 'mathcal') {
        return mathEl('mi', parseRawGroupText(), { mathvariant: 'script' });
      }
      if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big' || cmd === 'bigg' || cmd === 'Bigg') {
        const d = next();
        if (!d || (d.type === 'op' && d.value === '.')) return mathEl('mrow');
        const sym = d.type === 'cmd' ? (d.value === '{' || d.value === '}' ? d.value : (LATEX_OPS[d.value] || d.value)) : d.value;
        return mathEl('mo', sym, { stretchy: 'true' });
      }
      if (cmd === 'begin') {
        const envName = parseRawGroupText().trim();
        return parseEnv(envName);
      }
      if (LATEX_ACCENTS[cmd]) {
        const base = parseGroupOrAtom() || mathEl('mrow');
        const mover = mathEl('mover', undefined, { accent: 'true' });
        mover.append(base, mathEl('mo', LATEX_ACCENTS[cmd]));
        return mover;
      }
      if (LATEX_BIG_OPS[cmd]) {
        const isWord = /^[a-z]+$/i.test(LATEX_BIG_OPS[cmd]);
        const el = isWord
          ? mathEl('mo', LATEX_BIG_OPS[cmd], { movablelimits: 'true' })
          : mathEl('mo', LATEX_BIG_OPS[cmd], { largeop: 'true', movablelimits: 'true' });
        el.dataset.bigop = '1';
        return el;
      }
      if (LATEX_FUNCS.has(cmd)) {
        return mathEl('mi', cmd, { mathvariant: 'normal' });
      }
      if (LATEX_SYMBOLS[cmd]) return mathEl('mi', LATEX_SYMBOLS[cmd]);
      if (Object.prototype.hasOwnProperty.call(LATEX_OPS, cmd)) {
        return LATEX_OPS[cmd] ? mathEl('mo', LATEX_OPS[cmd]) : mathEl('mrow');
      }
      if (cmd === '{' || cmd === '}' || cmd === '%' || cmd === '$' || cmd === '#' || cmd === '_' || cmd === '&') {
        return mathEl('mo', cmd);
      }
      if (cmd === ' ') return mathEl('mspace', undefined, { width: '0.35em' });
      return mathEl('mi', cmd);
    }
    return null;
  };

  const parseScriptedAtom = () => {
    let base = parseAtom();
    if (!base) return null;
    let sub = null;
    let sup = null;
    while (peek() && (peek().type === '_' || peek().type === '^')) {
      const kind = next().type;
      const val = parseGroupOrAtom() || mathEl('mrow');
      if (kind === '_') sub = val;
      else sup = val;
    }
    if (!sub && !sup) return base;
    const useUnderOver = displayMode && base.dataset?.bigop === '1';
    if (sub && sup) {
      const el = mathEl(useUnderOver ? 'munderover' : 'msubsup');
      el.append(base, sub, sup);
      return el;
    }
    if (sub) {
      const el = mathEl(useUnderOver ? 'munder' : 'msub');
      el.append(base, sub);
      return el;
    }
    const el = mathEl(useUnderOver ? 'mover' : 'msup');
    el.append(base, sup);
    return el;
  };

  const math = mathEl('math', undefined, { display: displayMode ? 'block' : 'inline' });
  const rootRow = mathEl('mrow');
  while (pos < tokens.length) {
    const node = parseScriptedAtom();
    if (node) rootRow.append(node);
  }
  math.append(rootRow);
  return math;
}

function createMathBlock(tex, opts = {}) {
  const clean = String(tex || '').trim();
  const box = document.createElement('div');
  box.className = 'md-math-block';
  box.title = '点击复制 LaTeX 源码';
  try {
    box.append(renderLatexMathML(clean, true));
  } catch {
    const pre = document.createElement('code');
    pre.textContent = clean;
    box.append(pre);
  }
  box.onclick = async () => {
    try {
      if (opts.onCopy) await opts.onCopy(clean);
      else await navigator.clipboard.writeText(clean);
      box.classList.add('is-copied');
      setTimeout(() => box.classList.remove('is-copied'), 900);
    } catch {}
  };
  return box;
}

function resolveMarkdownImageSrc(rawUrl, opts = {}) {
  const trimmed = String(rawUrl || '').trim().replace(/^<|>$/g, '');
  if (!trimmed) return null;
  if (/^data:image\//i.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
    return { src: trimmed, localPath: null };
  }
  let localPath = trimmed;
  if (/^file:\/\//i.test(localPath)) {
    try { localPath = decodeURIComponent(new URL(localPath).pathname); } catch {}
  }
  if (opts.chatId && opts.authKey) {
    const qs = new URLSearchParams({ path: localPath, key: opts.authKey });
    if (opts.basePath) qs.set('base', opts.basePath);
    return {
      src: `/api/chats/${encodeURIComponent(opts.chatId)}/file-raw?${qs}`,
      localPath
    };
  }
  return { src: null, localPath };
}

function createInlineImage(alt, rawUrl, opts = {}) {
  const resolved = resolveMarkdownImageSrc(rawUrl, opts);
  const label = alt || (resolved?.localPath ? resolved.localPath.split('/').pop() : '图片');
  if (!resolved?.src) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'md-file-chip';
    chip.append(icon('deliver-doc', { size: 13 }), document.createTextNode(label));
    if (resolved?.localPath && opts.onOpenFile) chip.onclick = () => opts.onOpenFile(resolved.localPath);
    return chip;
  }

  const wrap = document.createElement('span');
  wrap.className = 'md-img-wrap';
  const img = document.createElement('img');
  img.className = 'md-inline-img';
  img.src = resolved.src;
  img.alt = label;
  img.loading = 'lazy';
  img.title = label + '（点击放大查看）';
  img.onclick = (e) => {
    e.stopPropagation();
    if (opts.onPreviewImage) opts.onPreviewImage(resolved.src, label);
    else if (resolved.localPath && opts.onOpenFile) opts.onOpenFile(resolved.localPath);
  };
  img.onerror = () => {
    const fallback = document.createElement('button');
    fallback.type = 'button';
    fallback.className = 'md-file-chip md-img-fallback';
    fallback.title = (resolved.localPath || rawUrl) + '（图片加载失败，点击尝试在侧栏打开）';
    fallback.append(icon('deliver-doc', { size: 13 }), document.createTextNode(`图片: ${label}`));
    fallback.onclick = () => {
      if (resolved.localPath) opts.onOpenFile?.(resolved.localPath);
    };
    wrap.replaceChildren(fallback);
  };
  wrap.append(img);
  if (alt) {
    const cap = document.createElement('span');
    cap.className = 'md-img-caption';
    cap.textContent = alt;
    wrap.append(cap);
  }
  return wrap;
}

function findInlineMathEnd(text, startIdx) {
  // startIdx points to opening '$'
  if (text[startIdx + 1] === '$' || text[startIdx + 1] === ' ' || text[startIdx + 1] === '\t' || text[startIdx + 1] === '\n') {
    return -1;
  }
  for (let j = startIdx + 1; j < text.length; j++) {
    const ch = text[j];
    if (ch === '\\') { j++; continue; }
    if (ch === '\n') return -1;
    if (ch === '$') {
      if (j === startIdx + 1) return -1;
      if (text[j - 1] === ' ' || text[j - 1] === '\t') return -1;
      if (/[0-9]/.test(text[j + 1] || '')) return -1;
      const inner = text.slice(startIdx + 1, j);
      // Guard against currency ranges like "$5 to $10" where inner starts with digit + space
      if (/^\d+(?:[.,]\d+)?\s+/.test(inner)) return -1;
      return j;
    }
  }
  return -1;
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

    // Inline LaTeX math $...$
    if (text[i] === '$' && (i === 0 || text[i - 1] !== '\\')) {
      const end = findInlineMathEnd(text, i);
      if (end > i + 1) {
        flush();
        const tex = text.slice(i + 1, end);
        const span = document.createElement('span');
        span.className = 'md-math-inline';
        span.title = tex;
        try {
          span.append(renderLatexMathML(tex, false));
        } catch {
          span.textContent = tex;
        }
        parent.append(span);
        i = end + 1;
        continue;
      }
    }

    // Markdown inline image ![alt](url)
    if (text[i] === '!' && text[i + 1] === '[') {
      const closeBracket = text.indexOf(']', i + 2);
      if (closeBracket >= i + 2 && text[closeBracket + 1] === '(') {
        const closeParen = findMatchingParen(text, closeBracket + 1);
        if (closeParen > closeBracket + 1) {
          const alt = text.slice(i + 2, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, closeParen).trim().replace(/\s+["'][^"']*["']$/, '');
          flush();
          parent.append(createInlineImage(alt, rawUrl, opts));
          i = closeParen + 1;
          continue;
        }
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
  if (/^\$\$/.test(t)) return true;
  if (/^<details(?:\s+[^>]*)?>/i.test(t)) return true;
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

    // Collapsible <details><summary>...</summary>...</details>
    const detailsOpenMatch = trimmed.match(/^<details(\s+[^>]*)?>(.*)$/i);
    if (detailsOpenMatch) {
      const isOpen = /\bopen\b/i.test(detailsOpenMatch[1] || '');
      let restFirst = detailsOpenMatch[2] || '';
      const innerLines = [];
      let closed = false;
      if (/<\/details>/i.test(restFirst)) {
        const beforeClose = restFirst.replace(/<\/details>.*$/i, '');
        if (beforeClose.trim()) innerLines.push(beforeClose);
        closed = true;
        i++;
      } else {
        if (restFirst.trim()) innerLines.push(restFirst);
        i++;
        let depth = 1;
        while (i < lines.length) {
          const cur = lines[i];
          if (/<details(?:\s+[^>]*)?>/i.test(cur)) depth++;
          if (/<\/details>/i.test(cur)) {
            depth--;
            if (depth <= 0) {
              const before = cur.replace(/<\/details>.*$/i, '');
              if (before.trim()) innerLines.push(before);
              closed = true;
              i++;
              break;
            }
          }
          innerLines.push(cur);
          i++;
        }
      }
      let summaryText = '详细信息';
      const bodyLines = [];
      let foundSummary = false;
      for (let k = 0; k < innerLines.length; k++) {
        const ln = innerLines[k];
        if (!foundSummary) {
          const sm = ln.match(/<summary[^>]*>([\s\S]*?)<\/summary>(.*)/i);
          if (sm) {
            foundSummary = true;
            summaryText = sm[1].trim() || summaryText;
            if (sm[2] && sm[2].trim()) bodyLines.push(sm[2]);
            continue;
          }
        }
        bodyLines.push(ln);
      }
      const detailsEl = document.createElement('details');
      detailsEl.className = 'md-details';
      if (isOpen || !closed) detailsEl.open = true;
      const summaryEl = document.createElement('summary');
      summaryEl.className = 'md-details-summary';
      renderInline(summaryEl, summaryText, opts);
      const bodyEl = document.createElement('div');
      bodyEl.className = 'md-details-body';
      parseBlocks(bodyEl, bodyLines, opts);
      detailsEl.append(summaryEl, bodyEl);
      container.append(detailsEl);
      continue;
    }

    // Block LaTeX math: $$ ... $$ (single-line or multi-line)
    if (trimmed.startsWith('$$')) {
      const single = trimmed.match(/^\$\$(.+?)\$\$\s*$/);
      if (single && single[1].trim()) {
        container.append(createMathBlock(single[1], opts));
        i++;
        continue;
      }
      const mathLines = [];
      const firstAfter = trimmed.slice(2).trim();
      if (firstAfter) mathLines.push(firstAfter);
      i++;
      while (i < lines.length) {
        const curT = lines[i].trim();
        if (curT.endsWith('$$')) {
          const before = curT.slice(0, -2).trim();
          if (before) mathLines.push(before);
          i++;
          break;
        }
        mathLines.push(lines[i]);
        i++;
      }
      container.append(createMathBlock(mathLines.join('\n'), opts));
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
      const lowerLang = lang.toLowerCase();
      if (lowerLang === 'mermaid') {
        container.append(createMermaidBlock(codeStr, opts));
      } else if (!opts.streaming && (lowerLang === 'math' || lowerLang === 'latex' || lowerLang === 'tex')) {
        container.append(createMathBlock(codeStr, opts));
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
