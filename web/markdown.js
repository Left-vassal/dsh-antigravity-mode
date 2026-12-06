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
  if (!code) return frag;
  if (code.length > 4000) {
    frag.append(code);
    return frag;
  }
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
      const rawLabel = (m[2] ?? id).trim()
        .replace(/^["']|["']$/g, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/\\n/g, '\n');
      return { id, label: rawLabel || id, shape };
    }
  }
  return null;
}

function measureTextUnits(str) {
  let units = 0;
  for (const ch of String(str || '')) units += ch.charCodeAt(0) > 255 ? 1.85 : 1;
  return units;
}

function wrapMermaidLabelLines(rawLabel, maxUnits = 28) {
  const paragraphs = String(rawLabel || '').replace(/\\n/g, '\n').split('\n');
  const out = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (measureTextUnits(trimmed) <= maxUnits) {
      out.push(trimmed);
      continue;
    }
    let cur = '';
    let curUnits = 0;
    for (const ch of trimmed) {
      const u = ch.charCodeAt(0) > 255 ? 1.85 : 1;
      if (cur && curUnits + u > maxUnits) {
        // Prefer breaking cleanly at a nearby separator if present
        const breakMatch = cur.match(/^([\s\S]{6,}?[\s/+：:、，,→\-])([^\s/+：:、，,→\-]{1,6})$/);
        if (breakMatch) {
          out.push(breakMatch[1].trimEnd());
          cur = breakMatch[2] + ch;
          curUnits = measureTextUnits(cur);
        } else {
          out.push(cur.trimEnd());
          cur = ch.trimStart();
          curUnits = measureTextUnits(cur);
        }
      } else {
        cur += ch;
        curUnits += u;
      }
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.length ? out : [String(rawLabel || '')];
}

function measureLabelWidth(str) {
  return Math.max(32, Math.round(measureTextUnits(str) * 7.2 + 18));
}

function rectEdgeAnchor(box, targetX, targetY) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return { x: cx, y: cy };
  const hw = box.w / 2;
  const hh = box.h / 2;
  const scale = Math.min(
    Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity,
    Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity
  );
  return { x: cx + dx * scale, y: cy + dy * scale };
}

function redrawSmartEdges(edgesG, edges, pos, markerId, { isHoriz = false } = {}) {
  edgesG.replaceChildren();
  const pairGroups = new Map();
  edges.forEach((e, idx) => {
    const k = e.from === e.to ? `self:${e.from}` : [e.from, e.to].sort().join('||');
    if (!pairGroups.has(k)) pairGroups.set(k, []);
    pairGroups.get(k).push({ e, idx });
  });

  const placedLabels = [];
  const resolveLabelPos = (lx, ly, lw, lh = 22) => {
    let x = lx;
    let y = ly;
    for (let attempt = 0; attempt < 8; attempt++) {
      const hit = placedLabels.find(r =>
        Math.abs(x - r.x) < (lw + r.w) / 2 + 6 &&
        Math.abs(y - r.y) < (lh + r.h) / 2 + 4
      );
      if (!hit) break;
      const dir = attempt % 2 === 0 ? 1 : -1;
      y = ly + dir * Math.ceil((attempt + 1) / 2) * (lh + 6);
    }
    placedLabels.push({ x, y, w: lw, h: lh });
    return { x, y };
  };

  for (const group of pairGroups.values()) {
    const count = group.length;
    group.forEach(({ e }, slotIdx) => {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) return;
      const acx = a.x + a.w / 2;
      const acy = a.y + a.h / 2;
      const bcx = b.x + b.w / 2;
      const bcy = b.y + b.h / 2;
      let d, lx, ly;

      if (e.from === e.to) {
        const rx = a.x + a.w;
        const ry = acy;
        const loop = 38 + slotIdx * 18;
        d = `M ${rx} ${ry - 8} C ${rx + loop} ${ry - 26}, ${rx + loop} ${ry + 26}, ${rx} ${ry + 8}`;
        lx = rx + loop + 8;
        ly = ry;
      } else if (count > 1) {
        // Bidirectional or parallel edges: curve symmetrically along the normal vector
        const dx = bcx - acx;
        const dy = bcy - acy;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / dist;
        const ny = dx / dist;
        const centered = slotIdx - (count - 1) / 2;
        // Canonical direction keeps opposite edges separated on opposite sides
        const dirSign = e.from < e.to ? 1 : -1;
        const mag = Math.max(40, Math.min(68, dist * 0.24));
        const offset = (centered === 0 ? 0.85 : centered * 1.45) * mag * dirSign;
        const ctrlX = (acx + bcx) / 2 + nx * offset;
        const ctrlY = (acy + bcy) / 2 + ny * offset;
        const p1 = rectEdgeAnchor(a, ctrlX, ctrlY);
        const p2 = rectEdgeAnchor(b, ctrlX, ctrlY);
        d = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
        // Exact midpoint of quadratic Bezier at t = 0.5
        lx = (p1.x + 2 * ctrlX + p2.x) / 4;
        ly = (p1.y + 2 * ctrlY + p2.y) / 4;
      } else {
        const p1 = rectEdgeAnchor(a, bcx, bcy);
        const p2 = rectEdgeAnchor(b, acx, acy);
        if (isHoriz) {
          const midX = (p1.x + p2.x) / 2;
          d = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${midX.toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
        } else {
          const midY = (p1.y + p2.y) / 2;
          d = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${p1.x.toFixed(1)} ${midY.toFixed(1)}, ${p2.x.toFixed(1)} ${midY.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
        }
        lx = (p1.x + p2.x) / 2;
        ly = (p1.y + p2.y) / 2;
      }

      edgesG.append(svgEl('path', {
        d,
        class: 'mm-edge' + (e.dashed ? ' is-dashed' : '') + (e.thick ? ' is-thick' : ''),
        'marker-end': `url(#${markerId})`
      }));

      if (e.label) {
        const lblText = String(e.label).slice(0, 26);
        const lw = measureLabelWidth(lblText);
        const placed = resolveLabelPos(lx, ly, lw, 22);
        edgesG.append(svgEl('rect', {
          x: (placed.x - lw / 2).toFixed(1),
          y: (placed.y - 10).toFixed(1),
          width: lw,
          height: 20,
          rx: 7,
          class: 'mm-edge-label-bg'
        }));
        edgesG.append(svgEl('text', {
          x: placed.x.toFixed(1),
          y: (placed.y + 4).toFixed(1),
          'text-anchor': 'middle',
          class: 'mm-edge-label'
        }, lblText));
      }
    });
  }
}

function attachMermaidInteractivity(stage, svg, { onZoomChange, onResetRef, isModal = false } = {}) {
  const naturalW = Math.max(120, Number(svg.getAttribute('width')) || 400);
  const naturalH = Math.max(80, Number(svg.getAttribute('height')) || 240);
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let appliedPanX = 0;
  let appliedPanY = 0;
  let rafPending = 0;
  let lastReportedZoom = 1;
  const graph = svg.__mmGraph || null;

  const getContentBounds = () => {
    if (graph?.pos && graph.pos.size > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of graph.pos.values()) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x + p.w > maxX) maxX = p.x + p.w;
        if (p.y + p.h > maxY) maxY = p.y + p.h;
      }
      if (Number.isFinite(minX)) return { minX, minY, maxX, maxY };
    }
    return { minX: 0, minY: 0, maxX: naturalW, maxY: naturalH };
  };

  // Clamp pan so the diagram can never be swiped completely off-screen into empty space
  const clampPan = () => {
    const stageRect = stage.getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    if (!stageRect.width || !stageRect.height || !svgRect.width) return;
    const baseLeft = svgRect.left - appliedPanX;
    const baseTop = svgRect.top - appliedPanY;
    const b = getContentBounds();
    const contentW = Math.max(40, (b.maxX - b.minX) * zoom);
    const contentH = Math.max(40, (b.maxY - b.minY) * zoom);
    const keepX = Math.min(120, Math.max(48, contentW * 0.35));
    const keepY = Math.min(80, Math.max(40, contentH * 0.35));
    const minPanX = stageRect.left + keepX - baseLeft - b.maxX * zoom;
    const maxPanX = stageRect.right - keepX - baseLeft - b.minX * zoom;
    const minPanY = stageRect.top + keepY - baseTop - b.maxY * zoom;
    const maxPanY = stageRect.bottom - keepY - baseTop - b.minY * zoom;
    panX = minPanX <= maxPanX ? Math.max(minPanX, Math.min(maxPanX, panX)) : (minPanX + maxPanX) / 2;
    panY = minPanY <= maxPanY ? Math.max(minPanY, Math.min(maxPanY, panY)) : (minPanY + maxPanY) / 2;
  };

  // True vector zoom: resize SVG width/height directly (never CSS scale() a rasterized layer!)
  // so text and curves stay razor-sharp at 200%-350% zoom on Retina displays.
  const commitTransform = () => {
    rafPending = 0;
    const w = Math.round(naturalW * zoom);
    const h = Math.round(naturalH * zoom);
    svg.style.width = `${w}px`;
    svg.style.height = `${h}px`;
    if (panX !== 0 || panY !== 0) clampPan();
    svg.style.transform = (panX === 0 && panY === 0)
      ? ''
      : `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px)`;
    appliedPanX = panX;
    appliedPanY = panY;
    if (zoom !== lastReportedZoom) {
      lastReportedZoom = zoom;
      onZoomChange?.(zoom);
    }
  };
  commitTransform();

  const scheduleTransform = () => {
    if (!rafPending) rafPending = requestAnimationFrame(commitTransform);
  };

  const setZoom = (next) => {
    zoom = Math.max(0.4, Math.min(3.5, Math.round(next * 100) / 100));
    scheduleTransform();
  };

  const resetAll = () => {
    zoom = 1;
    panX = 0;
    panY = 0;
    if (graph?.resetNodes) graph.resetNodes();
    scheduleTransform();
  };
  if (typeof onResetRef === 'function') onResetRef({ setZoom, getZoom: () => zoom, resetAll });

  // Double-click anywhere inside the diagram stage to snap back to default view & layout
  stage.addEventListener('dblclick', (e) => {
    if (e.target instanceof Element && e.target.closest('button')) return;
    e.preventDefault();
    resetAll();
  });

  // Trackpad two-finger pinch-to-zoom (ctrlKey) & gesture-locked smooth pan (avoids macOS inertia tug-of-war)
  let panGestureUntil = 0;
  stage.addEventListener('wheel', (e) => {
    const now = performance.now();
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      panGestureUntil = now + 180;
      const factor = Math.exp(-e.deltaY * 0.0085);
      zoom = Math.max(0.4, Math.min(3.5, zoom * factor));
      scheduleTransform();
      return;
    }
    const lockedPan = now < panGestureUntil;
    const isOverflowing = (naturalW * zoom) > (stage.clientWidth - 20) || (naturalH * zoom) > (stage.clientHeight - 20);
    const isStrongHoriz = Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.35 && Math.abs(e.deltaX) > 1;
    const wantsPan = isModal || zoom > 1.02 || lockedPan || (isOverflowing && isStrongHoriz) || e.shiftKey;
    if (wantsPan) {
      e.preventDefault();
      panGestureUntil = now + 160;
      panX -= e.deltaX;
      panY -= e.deltaY;
      scheduleTransform();
    }
  }, { passive: false });

  // Drag individual node boxes OR drag empty canvas to pan
  let dragMode = null; // 'node' | 'pan'
  let dragNodeId = '';
  let dragNodeEl = null;
  let startClientX = 0;
  let startClientY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let startNodeX = 0;
  let startNodeY = 0;

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const nodeEl = e.target instanceof Element ? e.target.closest('.mm-draggable-node') : null;
    if (nodeEl && graph) {
      e.preventDefault();
      e.stopPropagation();
      dragMode = 'node';
      dragNodeEl = nodeEl;
      dragNodeId = nodeEl.getAttribute('data-node-id') || '';
      const p = graph.pos.get(dragNodeId);
      if (!p) { dragMode = null; return; }
      startClientX = e.clientX;
      startClientY = e.clientY;
      startNodeX = p.x;
      startNodeY = p.y;
      nodeEl.classList.add('is-dragging-node');
      stage.setPointerCapture?.(e.pointerId);
      return;
    }
    // Drag canvas to pan
    dragMode = 'pan';
    startClientX = e.clientX;
    startClientY = e.clientY;
    startPanX = panX;
    startPanY = panY;
    stage.classList.add('is-panning');
    stage.setPointerCapture?.(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!dragMode) return;
    if (dragMode === 'node' && graph && dragNodeEl) {
      const dx = (e.clientX - startClientX) / zoom;
      const dy = (e.clientY - startClientY) / zoom;
      let nextX = startNodeX + dx;
      let nextY = startNodeY + dy;
      const p = graph.pos.get(dragNodeId);
      const stageRect = stage.getBoundingClientRect();
      const svgRect = svg.getBoundingClientRect();
      if (p && stageRect.width && stageRect.height) {
        const pad = 6;
        const nodeScreenW = p.w * zoom;
        const nodeScreenH = p.h * zoom;
        const minScreenX = nodeScreenW <= stageRect.width - pad * 2
          ? stageRect.left + pad
          : stageRect.left - nodeScreenW + 48;
        const maxScreenX = nodeScreenW <= stageRect.width - pad * 2
          ? stageRect.right - nodeScreenW - pad
          : stageRect.right - 48;
        const minScreenY = nodeScreenH <= stageRect.height - pad * 2
          ? stageRect.top + pad
          : stageRect.top - nodeScreenH + 36;
        const maxScreenY = nodeScreenH <= stageRect.height - pad * 2
          ? stageRect.bottom - nodeScreenH - pad
          : stageRect.bottom - 36;
        const clampedScreenX = Math.max(minScreenX, Math.min(maxScreenX, svgRect.left + nextX * zoom));
        const clampedScreenY = Math.max(minScreenY, Math.min(maxScreenY, svgRect.top + nextY * zoom));
        nextX = (clampedScreenX - svgRect.left) / zoom;
        nextY = (clampedScreenY - svgRect.top) / zoom;
      }
      graph.moveNode(dragNodeId, nextX, nextY, dragNodeEl);
      return;
    }
    if (dragMode === 'pan') {
      panX = startPanX + (e.clientX - startClientX);
      panY = startPanY + (e.clientY - startClientY);
      clampPan();
      scheduleTransform();
    }
  });

  const endDrag = (e) => {
    if (!dragMode) return;
    if (dragNodeEl) dragNodeEl.classList.remove('is-dragging-node');
    stage.classList.remove('is-panning');
    try { stage.releasePointerCapture?.(e.pointerId); } catch {}
    dragMode = null;
    dragNodeEl = null;
    dragNodeId = '';
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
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

  // Measure nodes with automatic line wrapping so text never overflows the box
  const pos = new Map();
  const PAD = 32;
  const GAP_X = isHoriz ? 74 : 36;
  const GAP_Y = isHoriz ? 28 : 58;
  for (const n of nodes.values()) {
    const wrapped = wrapMermaidLabelLines(n.label, n.shape === 'diamond' ? 20 : 28);
    n.wrappedLines = wrapped;
    const maxUnits = Math.max(...wrapped.map(measureTextUnits), 4);
    n.w = Math.max(96, Math.round(maxUnits * 7.6 + 34));
    n.h = Math.max(40, wrapped.length * 19 + 20);
    if (n.shape === 'diamond') { n.w = Math.max(n.w + 34, 126); n.h = Math.max(n.h + 18, 56); }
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
    id: markerId, viewBox: '0 0 10 10', refX: '8', refY: '5',
    markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse'
  });
  marker.append(svgEl('path', { d: 'M 1 1.8 L 9 5 L 1 8.2 L 2.8 5 z', class: 'mm-arrow-fill' }));
  defs.append(marker);
  svg.append(defs);

  // Draw edges (smart curved parallel edges + collision-free labels)
  const edgesG = svgEl('g', { class: 'mm-edges' });
  const updateEdges = () => redrawSmartEdges(edgesG, edges, pos, markerId, { isHoriz });
  updateEdges();
  svg.append(edgesG);

  // Draw draggable nodes
  const nodesG = svgEl('g', { class: 'mm-nodes' });
  const initialPos = new Map();
  const nodeEls = new Map();
  for (const n of nodes.values()) {
    const p = pos.get(n.id);
    if (!p) continue;
    initialPos.set(n.id, { x: p.x, y: p.y });
    const g = svgEl('g', { class: 'mm-node mm-draggable-node mm-shape-' + n.shape, 'data-node-id': n.id });
    if (n.shape === 'diamond') {
      const pts = `${p.cx},${p.y} ${p.x + p.w},${p.cy} ${p.cx},${p.y + p.h} ${p.x},${p.cy}`;
      g.append(svgEl('polygon', { points: pts, class: 'mm-node-box' }));
    } else {
      const rx = n.shape === 'circle' || n.shape === 'stadium' ? Math.round(p.h / 2) : n.shape === 'round' ? 12 : 7;
      g.append(svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx, class: 'mm-node-box' }));
    }
    const labelLines = n.wrappedLines || wrapMermaidLabelLines(n.label);
    const startY = p.cy - ((labelLines.length - 1) * 19) / 2 + 4.5;
    labelLines.forEach((ln, idx) => {
      g.append(svgEl('text', { x: p.cx, y: startY + idx * 19, 'text-anchor': 'middle', class: 'mm-node-text' }, ln));
    });
    nodeEls.set(n.id, g);
    nodesG.append(g);
  }
  svg.append(nodesG);
  svg.__mmGraph = {
    pos,
    moveNode(id, nextX, nextY, el) {
      const p = pos.get(id);
      const init = initialPos.get(id);
      if (!p || !init) return;
      p.x = nextX;
      p.y = nextY;
      p.cx = nextX + p.w / 2;
      p.cy = nextY + p.h / 2;
      const dx = nextX - init.x;
      const dy = nextY - init.y;
      (el || nodeEls.get(id))?.setAttribute('transform', `translate(${dx.toFixed(1)}, ${dy.toFixed(1)})`);
      updateEdges();
    },
    resetNodes() {
      for (const [id, init] of initialPos.entries()) {
        const p = pos.get(id);
        if (!p) continue;
        p.x = init.x;
        p.y = init.y;
        p.cx = init.x + p.w / 2;
        p.cy = init.y + p.h / 2;
        nodeEls.get(id)?.removeAttribute('transform');
      }
      updateEdges();
    }
  };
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
  const marker = svgEl('marker', { id: markerId, viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
  marker.append(svgEl('path', { d: 'M 1 1.8 L 9 5 L 1 8.2 L 2.8 5 z', class: 'mm-arrow-fill' }));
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

  const PAD = 38;
  const GAP_X = 96;
  const GAP_Y = 86;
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
  const marker = svgEl('marker', { id: markerId, viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
  marker.append(svgEl('path', { d: 'M 1 1.8 L 9 5 L 1 8.2 L 2.8 5 z', class: 'mm-arrow-fill' }));
  defs.append(marker);
  svg.append(defs);

  const edgesG = svgEl('g', { class: 'mm-edges' });
  const updateEdges = () => redrawSmartEdges(edgesG, edges, pos, markerId, { isHoriz });
  updateEdges();
  svg.append(edgesG);

  const nodesG = svgEl('g', { class: 'mm-nodes' });
  const initialPos = new Map();
  const nodeEls = new Map();
  for (const [id, n] of nodes.entries()) {
    const p = pos.get(id);
    if (!p) continue;
    initialPos.set(id, { x: p.x, y: p.y });
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const g = svgEl('g', { class: 'mm-node mm-draggable-node', 'data-node-id': id });
    if (n.shape === 'state-start') {
      g.append(svgEl('circle', { cx, cy, r: 9, class: 'mm-state-start' }));
    } else if (n.shape === 'state-end') {
      g.append(svgEl('circle', { cx, cy, r: 10, class: 'mm-state-end-outer' }));
      g.append(svgEl('circle', { cx, cy, r: 5.5, class: 'mm-state-start' }));
    } else {
      g.append(svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 10, class: 'mm-node-box' }));
      const tLines = n.label.split('\n');
      const startY = cy - ((tLines.length - 1) * 16) / 2 + 4;
      tLines.forEach((tl, idx) => {
        g.append(svgEl('text', { x: cx, y: startY + idx * 16, 'text-anchor': 'middle', class: 'mm-node-text' }, tl.slice(0, 24)));
      });
    }
    nodeEls.set(id, g);
    nodesG.append(g);
  }
  svg.append(nodesG);
  svg.__mmGraph = {
    pos,
    moveNode(id, nextX, nextY, el) {
      const p = pos.get(id);
      const init = initialPos.get(id);
      if (!p || !init) return;
      p.x = nextX;
      p.y = nextY;
      const dx = nextX - init.x;
      const dy = nextY - init.y;
      (el || nodeEls.get(id))?.setAttribute('transform', `translate(${dx.toFixed(1)}, ${dy.toFixed(1)})`);
      updateEdges();
    },
    resetNodes() {
      for (const [id, init] of initialPos.entries()) {
        const p = pos.get(id);
        if (!p) continue;
        p.x = init.x;
        p.y = init.y;
        nodeEls.get(id)?.removeAttribute('transform');
      }
      updateEdges();
    }
  };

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
  const fresh = renderFlowchartSvg(rawCode) || renderSequenceSvg(rawCode) || renderPieSvg(rawCode) || renderStateSvg(rawCode);
  const modalSvg = fresh?.svg || svgNode.cloneNode(true);
  stage.append(modalSvg);

  let controller = null;
  attachMermaidInteractivity(stage, modalSvg, {
    isModal: true,
    onZoomChange: (z) => { zoom = z; zoomLbl.textContent = Math.round(z * 100) + '%'; },
    onResetRef: (ctrl) => { controller = ctrl; }
  });
  zoomOutBtn.onclick = () => controller?.setZoom(zoom - 0.2);
  zoomLbl.onclick = () => controller?.resetAll();
  zoomInBtn.onclick = () => controller?.setZoom(zoom + 0.2);
  copySvgBtn.onclick = async () => {
    try {
      const svgStr = new XMLSerializer().serializeToString(modalSvg);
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

  let cardCtrl = null;
  attachMermaidInteractivity(stage, rendered.svg, {
    isModal: false,
    onZoomChange: (z) => { zoom = z; zoomResetBtn.textContent = Math.round(z * 100) + '%'; },
    onResetRef: (ctrl) => { cardCtrl = ctrl; }
  });
  zoomOutBtn.onclick = () => cardCtrl?.setZoom(zoom - 0.2);
  zoomResetBtn.onclick = () => cardCtrl?.resetAll();
  zoomInBtn.onclick = () => cardCtrl?.setZoom(zoom + 0.2);
  fsBtn.onclick = () => openMermaidModal(rendered.svg, rendered.kindLabel, trimmed, opts);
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
  const fileName = resolved?.localPath ? resolved.localPath.split('/').pop() : '';
  const label = alt || fileName || '图片';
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
  const stage = document.createElement('span');
  stage.className = 'md-img-stage';

  const img = document.createElement('img');
  img.className = 'md-inline-img';
  img.src = resolved.src;
  img.alt = label;
  img.loading = 'lazy';
  img.draggable = false;
  img.dataset.imgName = label;
  if (fileName) img.dataset.imgFilename = fileName;
  if (resolved.localPath) img.dataset.localPath = resolved.localPath;
  img.title = label + '（点击放大 · 右键复制/下载）';
  img.onclick = (e) => {
    e.stopPropagation();
    if (opts.onPreviewImage) opts.onPreviewImage(resolved.src, label, { localPath: resolved.localPath || '', filename: fileName });
    else if (resolved.localPath && opts.onOpenFile) opts.onOpenFile(resolved.localPath);
  };

  const actions = document.createElement('span');
  actions.className = 'md-img-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'md-img-action-btn';
  copyBtn.title = '复制图片';
  copyBtn.setAttribute('aria-label', '复制图片');
  const copyLbl = document.createElement('span');
  copyLbl.textContent = '复制';
  copyBtn.append(icon('copy-outline', { size: 13 }), copyLbl);
  let copyTimer = 0;
  copyBtn.onclick = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!opts.onCopyImage) return;
    const ok = await opts.onCopyImage({
      src: resolved.src,
      name: label,
      filename: fileName,
      localPath: resolved.localPath || '',
      imgEl: img
    });
    if (ok) {
      clearTimeout(copyTimer);
      copyBtn.classList.add('is-copied');
      copyLbl.textContent = '已复制';
      copyBtn.replaceChildren(icon('check-outline', { size: 13 }), copyLbl);
      copyTimer = setTimeout(() => {
        copyBtn.classList.remove('is-copied');
        copyLbl.textContent = '复制';
        copyBtn.replaceChildren(icon('copy-outline', { size: 13 }), copyLbl);
      }, 1500);
    }
  };

  const dlBtn = document.createElement('button');
  dlBtn.type = 'button';
  dlBtn.className = 'md-img-action-btn';
  dlBtn.title = '下载图片';
  dlBtn.setAttribute('aria-label', '下载图片');
  const dlLbl = document.createElement('span');
  dlLbl.textContent = '下载';
  dlBtn.append(icon('download-outline', { size: 13 }), dlLbl);
  dlBtn.onclick = (e) => {
    e.stopPropagation();
    e.preventDefault();
    void opts.onDownloadImage?.({
      src: resolved.src,
      name: label,
      filename: fileName,
      localPath: resolved.localPath || '',
      imgEl: img
    });
  };

  actions.append(copyBtn, dlBtn);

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
  stage.append(img, actions);
  wrap.append(stage);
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

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'md-code-btn md-code-reset-btn';
  resetBtn.title = '恢复原文';
  resetBtn.setAttribute('aria-label', '恢复原文');
  resetBtn.hidden = true;
  resetBtn.append(icon('refresh-outline', { size: 14 }));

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

  actions.append(resetBtn, wrapBtn, copyBtn);
  banner.append(langEl, actions);
  bannerWrap.append(banner);

  const pre = document.createElement('pre');
  pre.className = 'md-code-pre';
  const codeEl = document.createElement('code');
  codeEl.setAttribute('contenteditable', 'plaintext-only');
  if (!codeEl.isContentEditable) codeEl.contentEditable = 'true';
  codeEl.spellcheck = false;
  codeEl.append(highlightCode(code, lang));
  pre.append(codeEl);

  let isEdited = false;
  const getCurrentCode = () => (isEdited ? String(codeEl.textContent ?? '') : code);
  const syncEditedState = () => {
    const cur = String(codeEl.textContent ?? '');
    isEdited = cur !== code;
    resetBtn.hidden = !isEdited;
    wrap.classList.toggle('is-edited', isEdited);
  };
  codeEl.addEventListener('input', syncEditedState);

  resetBtn.onclick = () => {
    codeEl.replaceChildren(highlightCode(code, lang));
    isEdited = false;
    resetBtn.hidden = true;
    wrap.classList.remove('is-edited');
  };

  wrapBtn.onclick = () => {
    const next = !pre.classList.contains('is-wrapped');
    pre.classList.toggle('is-wrapped', next);
    wrapBtn.setAttribute('aria-pressed', String(next));
  };
  copyBtn.onclick = async () => {
    const textToCopy = getCurrentCode();
    let ok = false;
    if (onCopy) {
      ok = (await onCopy(textToCopy)) !== false;
    } else {
      try {
        await navigator.clipboard.writeText(textToCopy);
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
    const chatId = m[2] || m[3] || m[4];
    const fileRef = m[5];
    const bareUrl = m[6];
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

    // HTML explicit line break <br> / <br/> / <br /> (frequently emitted inside GFM table cells)
    if (text[i] === '<') {
      const brMatch = text.slice(i).match(/^<br\s*\/?>/i);
      if (brMatch) {
        flush();
        parent.append(document.createElement('br'));
        i += brMatch[0].length;
        continue;
      }
    }

    // Bare local file path or file:// URL (e.g. (/Users/...) from desktop bridges)
    if (
      (text[i] === '/' || text.startsWith('file://', i)) &&
      (i === 0 || /[\s(（【\[《「『:：,，;；]/.test(text[i - 1]))
    ) {
      const rest = text.slice(i);
      const pathMatch = rest.match(/^(?:file:\/\/\/[^\s<>)"'）】\]》」』]+|\/(?:Users|Applications|Library|Volumes|tmp|var|opt|etc)\/[^\s<>)"'）】\]》」』]+)/);
      if (pathMatch) {
        let rawPath = pathMatch[0].replace(/[.,;:!?。，；：！？]+$/, '');
        const fileInfo = parseFileHref(rawPath);
        if (fileInfo) {
          flush();
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'md-file-link';
          btn.title = fileInfo.path + (fileInfo.line ? ':' + fileInfo.line : '') + '（点击预览 · 右键复制文件或地址）';
          btn.append(icon('deliver-doc', { size: 13, className: 'md-link-icon' }));
          btn.append(document.createTextNode(rawPath));
          btn.onclick = () => opts.onOpenFile?.(fileInfo.path, fileInfo.line);
          btn.oncontextmenu = (e) => {
            if (!opts.onFileContextMenu) return;
            e.preventDefault();
            e.stopPropagation();
            opts.onFileContextMenu(e, fileInfo.path, fileInfo.line);
          };
          parent.append(btn);
          i += rawPath.length;
          continue;
        }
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
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && (s[i + 1] === '|' || s[i + 1] === '\\' || s[i + 1] === '`')) {
      cur += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function stripCellMarkdownPlain(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\\([|`*_~\\])/g, '$1')
    .trim();
}

function visualLineUnits(str) {
  let w = 0;
  for (const ch of str) {
    w += ch.codePointAt(0) > 0x2e7f ? 1.85 : 1;
  }
  return w;
}

function computeAdaptiveColumnSpecs(headers, bodyRows) {
  const colCount = headers.length;
  if (!colCount) return [];
  const rawWeights = [];
  const kinds = [];

  for (let c = 0; c < colCount; c++) {
    const headPlain = stripCellMarkdownPlain(headers[c] || '');
    const headMaxLine = Math.max(2, ...headPlain.split('\n').map(visualLineUnits));
    let maxCellLine = headMaxLine;
    let sumUnits = headMaxLine;
    let sampleCount = 1;

    for (const r of bodyRows) {
      const plain = stripCellMarkdownPlain(r[c] ?? '');
      if (!plain) continue;
      const longestLine = Math.max(0, ...plain.split('\n').map(visualLineUnits));
      if (longestLine > maxCellLine) maxCellLine = longestLine;
      sumUnits += Math.min(longestLine, 96);
      sampleCount++;
    }

    const avgUnits = sumUnits / sampleCount;
    const effectiveUnits = maxCellLine * 0.55 + avgUnits * 0.45;
    let kind = 'medium';
    if (colCount <= 7 && maxCellLine <= 16 && headMaxLine <= 12) {
      kind = 'short';
    } else if (maxCellLine >= 28 || avgUnits >= 20) {
      kind = 'long';
    }
    kinds.push(kind);
    // Damped power curve so long prose columns get generous space without starving short columns
    rawWeights.push(Math.max(4, Math.pow(Math.max(3, effectiveUnits), 0.68)));
  }

  // If every column was classified 'short', let them share proportionally rather than collapsing
  if (kinds.every((k) => k === 'short')) {
    for (let i = 0; i < kinds.length; i++) kinds[i] = 'medium';
  }

  const totalWeight = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const minPct = colCount >= 7 ? 7 : colCount >= 5 ? 9 : 11;
  const maxPct = colCount === 2 ? 78 : colCount === 3 ? 64 : 52;

  const pcts = rawWeights.map((w) => Math.max(minPct, Math.min(maxPct, (w / totalWeight) * 100)));
  const pctSum = pcts.reduce((a, b) => a + b, 0) || 100;

  return headers.map((_, idx) => ({
    kind: kinds[idx],
    widthPct: Math.round((pcts[idx] / pctSum) * 1000) / 10
  }));
}

function formatTableAsTsv(headers, bodyRows) {
  const clean = (v) => stripCellMarkdownPlain(v).replace(/\t/g, '  ').replace(/\n+/g, ' / ');
  const lines = [headers.map(clean).join('\t')];
  for (const r of bodyRows) {
    const row = [];
    for (let i = 0; i < headers.length; i++) row.push(clean(r[i] ?? ''));
    lines.push(row.join('\t'));
  }
  return lines.join('\n');
}

function openTableModal(tableNode, headers, bodyRows, opts = {}) {
  let dlg = document.getElementById('md-table-modal');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'md-table-modal';
    dlg.className = 'md-mermaid-modal';
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    document.body.append(dlg);
  }
  dlg.replaceChildren();

  const box = document.createElement('div');
  box.className = 'md-mermaid-modal-box md-table-modal-box';

  const head = document.createElement('div');
  head.className = 'md-mermaid-modal-head';
  const titleEl = document.createElement('strong');
  titleEl.textContent = `表格全屏视图（${headers.length} 列 × ${bodyRows.length} 行）`;

  const controls = document.createElement('div');
  controls.className = 'md-mermaid-modal-controls';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'md-mermaid-toggle';
  copyBtn.textContent = '复制表格';
  copyBtn.onclick = async () => {
    const tsv = formatTableAsTsv(headers, bodyRows);
    let ok = false;
    if (opts.onCopy) ok = (await opts.onCopy(tsv)) !== false;
    else {
      try { await navigator.clipboard.writeText(tsv); ok = true; } catch {}
    }
    if (ok) {
      copyBtn.textContent = '已复制';
      setTimeout(() => { copyBtn.textContent = '复制表格'; }, 1400);
    }
  };

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'md-code-btn';
  closeBtn.title = '关闭 (Esc)';
  closeBtn.append(icon('close-outline', { size: 15 }));
  closeBtn.onclick = () => dlg.close();

  controls.append(copyBtn, closeBtn);
  head.append(titleEl, controls);

  const stage = document.createElement('div');
  stage.className = 'md-table-modal-stage';
  stage.append(tableNode.cloneNode(true));

  box.append(head, stage);
  dlg.append(box);
  if (!dlg.open) dlg.showModal();
}

function createAdaptiveTableBlock(headers, aligns, bodyRows, opts = {}) {
  const colCount = headers.length;
  const rowCount = bodyRows.length;
  const specs = computeAdaptiveColumnSpecs(headers, bodyRows);

  const card = document.createElement('div');
  card.className = 'md-table-card'
    + (colCount >= 7 ? ' md-table-ultra' : colCount >= 5 ? ' md-table-dense' : '');

  const table = document.createElement('table');
  const colgroup = document.createElement('colgroup');
  specs.forEach((sp) => {
    const col = document.createElement('col');
    if (sp.kind !== 'short') {
      col.style.width = `${sp.widthPct}%`;
    }
    colgroup.append(col);
  });
  table.append(colgroup);

  const thead = document.createElement('thead');
  const trHead = document.createElement('tr');
  headers.forEach((cell, idx) => {
    const th = document.createElement('th');
    th.dataset.colKind = specs[idx]?.kind || 'medium';
    if (aligns[idx] && aligns[idx] !== 'left') th.style.textAlign = aligns[idx];
    renderInline(th, cell, opts);
    trHead.append(th);
  });
  thead.append(trHead);

  const tbody = document.createElement('tbody');
  for (const r of bodyRows) {
    const tr = document.createElement('tr');
    for (let idx = 0; idx < colCount; idx++) {
      const td = document.createElement('td');
      td.dataset.colKind = specs[idx]?.kind || 'medium';
      if (aligns[idx] && aligns[idx] !== 'left') td.style.textAlign = aligns[idx];
      renderInline(td, r[idx] ?? '', opts);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);

  const scroll = document.createElement('div');
  scroll.className = 'md-table-scroll';
  scroll.append(table);

  if (!opts.compact) {
    const toolbar = document.createElement('div');
    toolbar.className = 'md-table-toolbar';

    const meta = document.createElement('span');
    meta.className = 'md-table-meta';
    meta.textContent = `${colCount} 列 · ${rowCount} 行`;

    const actions = document.createElement('div');
    actions.className = 'md-table-actions';

    if (rowCount >= 8) {
      const heightBtn = document.createElement('button');
      heightBtn.type = 'button';
      heightBtn.className = 'md-mermaid-toggle';
      heightBtn.textContent = '展开全部行';
      heightBtn.title = '切换表格高度自适应上限 / 展开全部行';
      heightBtn.onclick = () => {
        const expanded = card.classList.toggle('is-height-expanded');
        heightBtn.textContent = expanded ? '收起高度' : '展开全部行';
      };
      actions.append(heightBtn);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'md-code-btn';
    copyBtn.title = '复制表格数据（可直接粘贴到 Excel / 飞书 / Numbers）';
    copyBtn.append(icon('copy-outline', { size: 13 }));
    copyBtn.onclick = async () => {
      const tsv = formatTableAsTsv(headers, bodyRows);
      let ok = false;
      if (opts.onCopy) ok = (await opts.onCopy(tsv)) !== false;
      else {
        try { await navigator.clipboard.writeText(tsv); ok = true; } catch {}
      }
      if (ok) {
        copyBtn.replaceChildren(icon('check-outline', { size: 13 }));
        setTimeout(() => copyBtn.replaceChildren(icon('copy-outline', { size: 13 })), 1500);
      }
    };

    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'md-code-btn';
    fsBtn.title = '全屏查看表格';
    fsBtn.append(icon('fullscreen-outline', { size: 13 }));
    fsBtn.onclick = () => openTableModal(table, headers, bodyRows, opts);

    actions.append(copyBtn, fsBtn);
    toolbar.append(meta, actions);
    card.append(toolbar);
  }

  card.append(scroll);
  return card;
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
      const alertMatch = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.+))?$/i);
      if (alertMatch) {
        const kind = alertMatch[1].toLowerCase();
        const alertTitles = { note: '说明', tip: '提示', important: '重要', warning: '警告', caution: '注意' };
        const customTitle = (alertMatch[2] || '').trim();
        const box = document.createElement('div');
        box.className = `md-alert md-alert-${kind}`;
        const title = document.createElement('div');
        title.className = 'md-alert-title';
        title.append(icon(kind === 'warning' || kind === 'caution' ? 'warning-triangle-outline' : 'info-outline', { size: 14 }));
        title.append(document.createTextNode(customTitle || alertTitles[kind] || alertMatch[1]));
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
      container.append(createAdaptiveTableBlock(headers, aligns, bodyRows, opts));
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
