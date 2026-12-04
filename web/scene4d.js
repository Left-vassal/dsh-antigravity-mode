/**
 * 4D Dual-Mode Interactive Conceptual Scene Engine (Zero-Dependency)
 *
 * Supports two clean architectural visualization modes in one unified card:
 *  - "layers": 3D isometric stacked glass/slab elevation layers + 3D-to-2D projected
 *              animated flow connectors + drag-to-orbit camera
 *  - "slices": 4D chronological depth slices (T1 -> Tn) with continuous color-shifting
 *              trajectory ribbon & active-slice spotlight elevation
 *
 * Both modes share the 4th-dimension timeline scrubber (Play/Pause, step pills,
 * spotlight highlighting, plain-language subtitle) and automatically adapt to
 * light/dark Design Tokens in tokens.css.
 */

import { icon } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const VALID_TONES = new Set(['amber', 'cyan', 'emerald', 'violet', 'coral', 'slate']);

function normTone(tone, fallback = 'cyan') {
  const t = String(tone || '').trim().toLowerCase();
  if (VALID_TONES.has(t)) return t;
  if (t === 'blue' || t === 'info') return 'cyan';
  if (t === 'green' || t === 'success') return 'emerald';
  if (t === 'purple' || t === 'indigo') return 'violet';
  if (t === 'yellow' || t === 'orange' || t === 'gold' || t === 'warn') return 'amber';
  if (t === 'red' || t === 'danger') return 'coral';
  if (t === 'gray' || t === 'grey' || t === 'muted') return 'slate';
  return fallback;
}

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  if (text !== null && text !== undefined) el.textContent = String(text);
  return el;
}

/**
 * Parse scene4d JSON with light tolerance for trailing commas.
 */
export function parseScene4dSpec(rawCode) {
  const cleaned = String(rawCode || '')
    .trim()
    .replace(/,\s*([}\]])/g, '$1');
  if (!cleaned) return null;
  let data;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;

  const rawLayers = Array.isArray(data.layers) ? data.layers : [];
  const rawNodes = Array.isArray(data.nodes) ? data.nodes : [];
  const rawEdges = Array.isArray(data.edges) ? data.edges : [];
  const rawSteps = Array.isArray(data.steps) ? data.steps : [];

  if (!rawNodes.length && !rawSteps.length) return null;

  // Normalize layers (default to 3 architectural tiers if omitted)
  const layers = rawLayers.length
    ? rawLayers.map((l, idx) => ({
        id: String(l.id || `L${idx + 1}`),
        label: String(l.label || l.id || `层 ${idx + 1}`),
        tone: normTone(l.tone, idx === 0 ? 'violet' : idx === 1 ? 'cyan' : 'slate')
      }))
    : [{ id: 'main', label: '核心层', tone: 'cyan' }];

  const layerIds = new Set(layers.map(l => l.id));

  const nodes = rawNodes.map((n, idx) => {
    const lid = n.layer && layerIds.has(String(n.layer)) ? String(n.layer) : layers[0].id;
    return {
      id: String(n.id || `n${idx + 1}`),
      layer: lid,
      label: String(n.label || n.id || ''),
      sub: n.sub ? String(n.sub) : '',
      tone: normTone(n.tone, 'cyan')
    };
  });

  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  const edges = rawEdges
    .filter(e => e && nodeMap.has(String(e.from)) && nodeMap.has(String(e.to)))
    .map(e => ({
      id: `${e.from}->${e.to}`,
      from: String(e.from),
      to: String(e.to),
      label: e.label ? String(e.label) : '',
      tone: normTone(e.tone, nodeMap.get(String(e.from))?.tone || 'cyan')
    }));

  const steps = rawSteps.map((s, idx) => ({
    id: String(s.id || `T${idx + 1}`),
    label: String(s.label || s.id || `步骤 ${idx + 1}`),
    tone: normTone(s.tone, idx === 0 ? 'amber' : idx === 1 ? 'cyan' : idx === 2 ? 'violet' : 'emerald'),
    nodes: Array.isArray(s.nodes) ? s.nodes.map(String) : [],
    edges: Array.isArray(s.edges) ? s.edges.map(String) : [],
    caption: String(s.caption || s.desc || '')
  }));

  const mode = String(data.mode || '').toLowerCase() === 'slices' ? 'slices' : 'layers';

  return {
    title: String(data.title || (mode === 'slices' ? '4D 时间切片视图' : '4D 立体分层视图')),
    mode,
    layers,
    nodes,
    nodeMap,
    edges,
    steps
  };
}

/**
 * Simple 3D camera projection matching CSS rotateX / rotateY + perspective,
 * used to draw razor-sharp SVG flow curves between 3D nodes on different Z planes.
 */
function project3D(x, y, z, rotXDeg, rotYDeg, perspective, cx, cy) {
  const rx = (rotXDeg * Math.PI) / 180;
  const ry = (rotYDeg * Math.PI) / 180;
  const cosY = Math.cos(ry), sinY = Math.sin(ry);
  const cosX = Math.cos(rx), sinX = Math.sin(rx);

  // CSS order: rotateX(rotX) rotateY(rotY) -> apply Y first, then X
  const x1 = x * cosY + z * sinY;
  const y1 = y;
  const z1 = -x * sinY + z * cosY;

  const x2 = x1;
  const y2 = y1 * cosX - z1 * sinX;
  const z2 = y1 * sinX + z1 * cosX;

  const scale = perspective / Math.max(220, perspective - z2);
  return {
    x: cx + x2 * scale,
    y: cy + y2 * scale,
    z: z2,
    scale
  };
}

function edgeMatchesStep(edge, step) {
  if (!step) return true;
  if (step.edges && step.edges.length) {
    return step.edges.includes(edge.id) || step.edges.includes(`${edge.from}-${edge.to}`);
  }
  if (step.nodes && step.nodes.length) {
    return step.nodes.includes(edge.from) && step.nodes.includes(edge.to);
  }
  return true;
}

function nodeMatchesStep(nodeId, step) {
  if (!step || !step.nodes || !step.nodes.length) return true;
  return step.nodes.includes(nodeId);
}

/**
 * Build the interactive 3D Layers + 4D Slices stage inside a container.
 */
function mountScene4dStage(stageEl, spec, state, { onStepSelect, isModal = false } = {}) {
  stageEl.replaceChildren();
  stageEl.className = `s4d-stage s4d-mode-${state.mode}${isModal ? ' is-modal' : ''}`;

  const canOrbit = state.mode === 'layers';

  if (state.mode === 'layers') {
    mountLayersStage(stageEl, spec, state, { onStepSelect, isModal });
  } else {
    mountSlicesStage(stageEl, spec, state, { onStepSelect, isModal });
  }

  // Drag-to-orbit interaction for 3D layers mode
  if (canOrbit) {
    let dragging = false;
    let startX = 0, startY = 0, startRotX = 0, startRotY = 0;

    const onDown = (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, .s4d-node')) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startRotX = state.rotX;
      startRotY = state.rotY;
      stageEl.classList.add('is-dragging');
      stageEl.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      state.rotY = Math.max(-48, Math.min(48, startRotY + dx * 0.28));
      state.rotX = Math.max(12, Math.min(68, startRotX - dy * 0.24));
      state.isFlat = false;
      state.updateCamera?.();
    };
    const onUp = (e) => {
      if (!dragging) return;
      dragging = false;
      stageEl.classList.remove('is-dragging');
      try { stageEl.releasePointerCapture?.(e.pointerId); } catch {}
    };

    stageEl.onpointerdown = onDown;
    stageEl.onpointermove = onMove;
    stageEl.onpointerup = onUp;
    stageEl.onpointercancel = onUp;
  } else {
    stageEl.onpointerdown = null;
    stageEl.onpointermove = null;
    stageEl.onpointerup = null;
    stageEl.onpointercancel = null;
  }
}

/**
 * Mode A/C: 3D Isometric Stacked Elevation Layers + Projected Animated SVG Connectors
 */
function mountLayersStage(stageEl, spec, state, { onStepSelect, isModal }) {
  const viewport = document.createElement('div');
  viewport.className = 's4d-viewport';

  const world = document.createElement('div');
  world.className = 's4d-world';

  const svg = svgEl('svg', { class: 's4d-overlay-svg' });
  const defs = svgEl('defs');
  for (const tone of VALID_TONES) {
    const marker = svgEl('marker', {
      id: `s4d-arr-${state.uid}-${tone}`,
      viewBox: '0 0 10 10',
      refX: '8.5',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse'
    });
    marker.append(svgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', class: `s4d-arrow-fill tone-${tone}` }));
    defs.append(marker);
  }
  svg.append(defs);
  const edgesG = svgEl('g', { class: 's4d-edges-g' });
  svg.append(edgesG);

  // Compute clean 3D coordinates for each layer and its nodes
  const layerCount = spec.layers.length;
  const planeW = isModal ? 420 : 340;
  const planeH = isModal ? 176 : 146;
  const zStep = layerCount <= 2 ? 120 : (isModal ? 112 : 92);
  const zCenter = ((layerCount - 1) * zStep) / 2;

  const nodeCoords3D = new Map();
  const layerEls = new Map();
  const nodeEls = new Map();

  spec.layers.forEach((layer, lIdx) => {
    // Top layer (index 0) sits highest on Z axis
    const z = zCenter - lIdx * zStep;
    const plane = document.createElement('div');
    plane.className = `s4d-plane tone-${layer.tone}`;
    plane.dataset.layerId = layer.id;
    plane.style.width = `${planeW}px`;
    plane.style.height = `${planeH}px`;
    plane.style.transform = `translate3d(-50%, -50%, ${z}px)`;

    const tag = document.createElement('span');
    tag.className = 's4d-plane-label';
    tag.textContent = layer.label;
    plane.append(tag);

    const layerNodes = spec.nodes.filter(n => n.layer === layer.id);
    const count = layerNodes.length;
    layerNodes.forEach((node, nIdx) => {
      // Spread nodes cleanly along plane X axis (and mild stagger if >3)
      const cols = Math.min(count, 3);
      const row = Math.floor(nIdx / 3);
      const col = nIdx % 3;
      const rows = Math.ceil(count / 3);
      const rowCount = row === rows - 1 ? count - row * 3 : cols;

      const spacingX = planeW / (rowCount + 1);
      const localX = spacingX * (col + 1) - planeW / 2;
      const localY = rows === 1 ? 0 : (row - (rows - 1) / 2) * 56;

      nodeCoords3D.set(node.id, { x: localX, y: localY, z: z + 10, layerIdx: lIdx });

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `s4d-node tone-${node.tone}`;
      card.dataset.nodeId = node.id;
      card.style.left = `${planeW / 2 + localX}px`;
      card.style.top = `${planeH / 2 + localY}px`;

      const bar = document.createElement('span');
      bar.className = 's4d-node-bar';
      const txtWrap = document.createElement('span');
      txtWrap.className = 's4d-node-text-wrap';
      const titleSpan = document.createElement('span');
      titleSpan.className = 's4d-node-label';
      titleSpan.textContent = node.label;
      txtWrap.append(titleSpan);
      if (node.sub) {
        const subSpan = document.createElement('span');
        subSpan.className = 's4d-node-sub';
        subSpan.textContent = node.sub;
        txtWrap.append(subSpan);
      }
      card.append(bar, txtWrap);

      // Clicking a node jumps to the first step featuring it
      card.onclick = (e) => {
        e.stopPropagation();
        if (!spec.steps.length) return;
        const foundIdx = spec.steps.findIndex(s => s.nodes.includes(node.id));
        if (foundIdx >= 0) onStepSelect?.(foundIdx, true);
      };

      plane.append(card);
      nodeEls.set(node.id, card);
    });

    world.append(plane);
    layerEls.set(layer.id, plane);
  });

  viewport.append(world);
  stageEl.append(viewport, svg);

  const renderProjectedEdges = () => {
    const rect = stageEl.getBoundingClientRect();
    const w = Math.max(320, rect.width || 640);
    const h = Math.max(240, rect.height || 360);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    edgesG.replaceChildren();

    const cx = w / 2;
    const cy = h / 2 + 4;
    const perspective = isModal ? 1200 : 980;
    const activeStep = spec.steps[state.stepIdx] || null;

    for (const edge of spec.edges) {
      const p1Raw = nodeCoords3D.get(edge.from);
      const p2Raw = nodeCoords3D.get(edge.to);
      if (!p1Raw || !p2Raw) continue;

      const p1 = project3D(p1Raw.x, p1Raw.y, p1Raw.z, state.rotX, state.rotY, perspective, cx, cy);
      const p2 = project3D(p2Raw.x, p2Raw.y, p2Raw.z, state.rotX, state.rotY, perspective, cx, cy);

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      // Shorten endpoints so arrows land cleanly at node card perimeter
      const padStart = Math.min(30, dist * 0.24);
      const padEnd = Math.min(34, dist * 0.28);
      const sx = p1.x + (dx / dist) * padStart;
      const sy = p1.y + (dy / dist) * padStart;
      const ex = p2.x - (dx / dist) * padEnd;
      const ey = p2.y - (dy / dist) * padEnd;

      const sameLayer = p1Raw.layerIdx === p2Raw.layerIdx;
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2;
      let c1x, c1y, c2x, c2y;
      if (sameLayer) {
        const bend = Math.min(22, dist * 0.14);
        c1x = mx;
        c1y = my - bend;
        c2x = mx;
        c2y = my - bend;
      } else {
        // Architectural smooth S-curve crossing elevation tiers
        c1x = sx;
        c1y = sy + (ey - sy) * 0.55;
        c2x = ex;
        c2y = ey - (ey - sy) * 0.55;
      }

      const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      const isActive = edgeMatchesStep(edge, activeStep);
      const hasSteps = spec.steps.length > 0;
      const cls = `s4d-edge tone-${edge.tone}${isActive ? ' is-active' : (hasSteps ? ' is-dim' : '')}`;

      const g = svgEl('g', { class: cls });
      // Base rail
      g.append(svgEl('path', {
        d,
        class: 's4d-edge-rail',
        'marker-end': `url(#s4d-arr-${state.uid}-${edge.tone})`
      }));

      // Animated flowing light pulse when active
      if (isActive) {
        g.append(svgEl('path', { d, class: 's4d-edge-flow' }));
      }
      edgesG.append(g);
    }
  };

  state.updateCamera = () => {
    world.style.transform = `rotateX(${state.rotX.toFixed(1)}deg) rotateY(${state.rotY.toFixed(1)}deg)`;
    renderProjectedEdges();
  };

  state.updateStepVisuals = () => {
    const activeStep = spec.steps[state.stepIdx] || null;
    const hasSteps = spec.steps.length > 0;
    const activeLayers = new Set();

    for (const node of spec.nodes) {
      const el = nodeEls.get(node.id);
      if (!el) continue;
      const isActive = nodeMatchesStep(node.id, activeStep);
      el.classList.toggle('is-active', hasSteps && isActive);
      el.classList.toggle('is-dim', hasSteps && !isActive);
      if (isActive) activeLayers.add(node.layer);
    }

    for (const layer of spec.layers) {
      const pl = layerEls.get(layer.id);
      if (!pl) continue;
      const isLayerActive = !hasSteps || activeLayers.has(layer.id);
      pl.classList.toggle('is-active', hasSteps && isLayerActive);
      pl.classList.toggle('is-dim', hasSteps && !isLayerActive);
    }

    renderProjectedEdges();
  };

  state.updateCamera();
  state.updateStepVisuals();

  // Keep SVG projection synced on resize
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => renderProjectedEdges());
    ro.observe(stageEl);
    state._cleanupResize = () => ro.disconnect();
  }
}

/**
 * Mode B: 4D Chronological Glass Slices along Depth Axis + Continuous Trajectory Ribbon
 */
function mountSlicesStage(stageEl, spec, state, { onStepSelect, isModal }) {
  const steps = spec.steps.length
    ? spec.steps
    : spec.layers.map((l, idx) => ({
        id: `T${idx + 1}`,
        label: l.label,
        tone: l.tone,
        nodes: spec.nodes.filter(n => n.layer === l.id).map(n => n.id),
        edges: [],
        caption: l.label
      }));

  const wrap = document.createElement('div');
  wrap.className = 's4d-slices-wrap';

  // Continuous background trajectory SVG weaving through the slices
  const ribbonSvg = svgEl('svg', {
    class: 's4d-ribbon-svg',
    viewBox: '0 0 800 320',
    preserveAspectRatio: 'none'
  });
  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', {
    id: `s4d-ribbon-grad-${state.uid}`,
    x1: '0%', y1: '50%', x2: '100%', y2: '50%'
  });
  steps.forEach((s, idx) => {
    const pct = steps.length <= 1 ? 50 : Math.round((idx / (steps.length - 1)) * 100);
    grad.append(svgEl('stop', { offset: `${pct}%`, class: `s4d-stop tone-${s.tone}` }));
  });
  defs.append(grad);
  ribbonSvg.append(defs);

  const ribbonPathD = 'M 60 205 C 210 195, 290 140, 400 155 C 520 170, 610 115, 740 120';
  ribbonSvg.append(svgEl('path', {
    d: ribbonPathD,
    class: 's4d-ribbon-glow',
    stroke: `url(#s4d-ribbon-grad-${state.uid})`
  }));
  ribbonSvg.append(svgEl('path', {
    d: ribbonPathD,
    class: 's4d-ribbon-core',
    stroke: `url(#s4d-ribbon-grad-${state.uid})`
  }));
  ribbonSvg.append(svgEl('path', {
    d: ribbonPathD,
    class: 's4d-ribbon-pulse'
  }));
  wrap.append(ribbonSvg);

  const deck = document.createElement('div');
  deck.className = 's4d-slices-deck';

  const sliceEls = [];
  steps.forEach((step, idx) => {
    const slice = document.createElement('button');
    slice.type = 'button';
    slice.className = `s4d-slice tone-${step.tone}`;
    slice.dataset.stepIdx = String(idx);

    const head = document.createElement('div');
    head.className = 's4d-slice-head';
    const badge = document.createElement('span');
    badge.className = 's4d-slice-id';
    badge.textContent = step.id;
    const title = document.createElement('span');
    title.className = 's4d-slice-title';
    title.textContent = step.label;
    head.append(badge, title);

    const body = document.createElement('div');
    body.className = 's4d-slice-body';

    const stepNodes = (step.nodes || [])
      .map(id => spec.nodeMap.get(id))
      .filter(Boolean);

    if (stepNodes.length) {
      stepNodes.forEach((n, nIdx) => {
        const chip = document.createElement('div');
        chip.className = `s4d-slice-node tone-${n.tone}`;
        const dot = document.createElement('span');
        dot.className = 's4d-slice-dot';
        const lbl = document.createElement('span');
        lbl.textContent = n.label;
        chip.append(dot, lbl);
        body.append(chip);
        if (nIdx < stepNodes.length - 1) {
          const arr = document.createElement('div');
          arr.className = 's4d-slice-arrow';
          arr.textContent = '↓';
          body.append(arr);
        }
      });
    } else {
      const empty = document.createElement('div');
      empty.className = 's4d-slice-node tone-' + step.tone;
      empty.textContent = step.label;
      body.append(empty);
    }

    slice.append(head, body);
    slice.onclick = () => onStepSelect?.(idx, true);
    deck.append(slice);
    sliceEls.push(slice);
  });

  wrap.append(deck);
  stageEl.append(wrap);

  state.updateCamera = () => {};
  state.updateStepVisuals = () => {
    const active = state.stepIdx;
    const total = sliceEls.length;
    sliceEls.forEach((el, idx) => {
      const offset = idx - active;
      const isActive = idx === active;
      el.classList.toggle('is-active', isActive);
      el.classList.toggle('is-past', idx < active);
      el.classList.toggle('is-future', idx > active);
      // Clean depth perspective along Z & Y
      const liftY = isActive ? -14 : Math.abs(offset) * 4;
      const zDepth = isActive ? 42 : -Math.abs(offset) * 28;
      const rotY = isModal ? -16 : -18;
      el.style.transform = `translate3d(0, ${liftY}px, ${zDepth}px) rotateY(${rotY}deg)`;
      el.style.zIndex = String(total * 2 - Math.abs(offset));
    });
  };

  state.updateStepVisuals();
}

/**
 * Fullscreen modal for 4D scene inspection
 */
let scene4dModal = null;
function openScene4dModal(spec, initialState) {
  if (!scene4dModal) {
    const dlg = document.createElement('dialog');
    dlg.className = 'md-mermaid-modal s4d-modal';
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    document.body.append(dlg);
    scene4dModal = dlg;
  }
  const dlg = scene4dModal;
  dlg.replaceChildren();

  const box = document.createElement('div');
  box.className = 'md-mermaid-modal-box s4d-modal-box';

  const card = buildScene4dCardInner(spec, '', {
    isModal: true,
    initialMode: initialState.mode,
    initialStepIdx: initialState.stepIdx,
    onCloseModal: () => dlg.close()
  });
  box.append(card);
  dlg.append(box);
  dlg.showModal();
}

function buildScene4dCardInner(spec, rawCode, { isModal = false, initialMode = null, initialStepIdx = 0, onCloseModal = null } = {}) {
  const uid = Math.random().toString(36).slice(2, 8);
  const state = {
    uid,
    mode: initialMode || spec.mode || 'layers',
    stepIdx: Math.max(0, Math.min(initialStepIdx, Math.max(0, spec.steps.length - 1))),
    playing: spec.steps.length > 1,
    rotX: 48,
    rotY: -22,
    isFlat: false,
    timer: null,
    updateCamera: null,
    updateStepVisuals: null,
    _cleanupResize: null
  };

  const card = document.createElement('div');
  card.className = isModal ? 's4d-card is-modal' : 'md-mermaid-card s4d-card';

  // Header
  const head = document.createElement('div');
  head.className = 'md-mermaid-head s4d-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 's4d-title-wrap';
  const badge = document.createElement('span');
  badge.className = 's4d-badge';
  badge.textContent = '4D';
  const titleEl = document.createElement('span');
  titleEl.className = 'md-mermaid-title s4d-title';
  titleEl.textContent = spec.title;
  titleWrap.append(badge, titleEl);

  const actions = document.createElement('div');
  actions.className = 'md-mermaid-actions s4d-actions';

  // Dual-mode segmented switch (分层 / 切片)
  const modeSeg = document.createElement('div');
  modeSeg.className = 's4d-mode-seg';
  const layersBtn = document.createElement('button');
  layersBtn.type = 'button';
  layersBtn.className = 's4d-seg-btn';
  layersBtn.textContent = '立体分层';
  const slicesBtn = document.createElement('button');
  slicesBtn.type = 'button';
  slicesBtn.className = 's4d-seg-btn';
  slicesBtn.textContent = '时间切片';
  modeSeg.append(layersBtn, slicesBtn);

  // 3D / 2D toggle (for layers mode)
  const dimBtn = document.createElement('button');
  dimBtn.type = 'button';
  dimBtn.className = 'md-mermaid-toggle';
  dimBtn.textContent = '3D 视角';
  dimBtn.title = '切换 3D 立体 / 正视角度';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'md-mermaid-toggle';
  resetBtn.textContent = '重置';
  resetBtn.title = '重置 3D 视角';

  actions.append(modeSeg, dimBtn, resetBtn);

  let sourcePre = null;
  if (!isModal) {
    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'md-code-btn';
    expandBtn.title = '全屏查看';
    expandBtn.append(icon('fullscreen-outline', { size: 14 }));
    expandBtn.onclick = () => openScene4dModal(spec, state);

    const srcBtn = document.createElement('button');
    srcBtn.type = 'button';
    srcBtn.className = 'md-mermaid-toggle';
    srcBtn.textContent = '源码';

    sourcePre = document.createElement('pre');
    sourcePre.className = 'md-code-pre md-mermaid-source';
    sourcePre.hidden = true;
    const codeEl = document.createElement('code');
    codeEl.textContent = rawCode;
    sourcePre.append(codeEl);

    srcBtn.onclick = () => {
      const showSrc = sourcePre.hidden;
      sourcePre.hidden = !showSrc;
      stage.hidden = showSrc;
      if (timelineBar) timelineBar.hidden = showSrc;
      srcBtn.textContent = showSrc ? '视图' : '源码';
    };

    actions.append(expandBtn, srcBtn);
  } else {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'md-mermaid-toggle';
    closeBtn.textContent = '关闭';
    closeBtn.onclick = () => {
      stopPlayback();
      onCloseModal?.();
    };
    actions.append(closeBtn);
  }

  head.append(titleWrap, actions);

  // Stage
  const stage = document.createElement('div');
  stage.className = 's4d-stage';

  // 4th-dimension timeline footer
  let timelineBar = null;
  let playBtn = null;
  let progressFill = null;
  let stepBtns = [];
  let captionEl = null;

  const syncTimelineUI = () => {
    if (!timelineBar) return;
    const total = spec.steps.length;
    const active = spec.steps[state.stepIdx];
    const pct = total <= 1 ? 100 : (state.stepIdx / (total - 1)) * 100;
    if (progressFill) progressFill.style.width = `${pct}%`;
    stepBtns.forEach((btn, idx) => {
      btn.classList.toggle('is-active', idx === state.stepIdx);
      btn.classList.toggle('is-passed', idx < state.stepIdx);
    });
    if (captionEl && active) {
      captionEl.replaceChildren();
      const tag = document.createElement('span');
      tag.className = `s4d-cap-tag tone-${active.tone}`;
      tag.textContent = `${active.id} · ${active.label}`;
      const txt = document.createElement('span');
      txt.className = 's4d-cap-text';
      txt.textContent = active.caption || active.label;
      captionEl.append(tag, txt);
    }
    if (playBtn) {
      playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
      playBtn.title = state.playing ? '暂停时间推演' : '播放时间推演';
      const ico = svgEl('svg', { width: '12', height: '12', viewBox: '0 0 12 12', fill: 'currentColor' });
      if (state.playing) {
        ico.append(
          svgEl('rect', { x: '2', y: '1.5', width: '3', height: '9', rx: '1' }),
          svgEl('rect', { x: '7', y: '1.5', width: '3', height: '9', rx: '1' })
        );
      } else {
        ico.append(svgEl('path', { d: 'M2.5 1.7a.6.6 0 0 1 .9-.5l7 4.3a.6.6 0 0 1 0 1l-7 4.3a.6.6 0 0 1-.9-.5V1.7z' }));
      }
      playBtn.replaceChildren(ico);
    }
  };

  const stopPlayback = () => {
    state.playing = false;
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    syncTimelineUI();
  };

  const startPlayback = () => {
    if (spec.steps.length <= 1) return;
    if (state.timer) clearInterval(state.timer);
    state.playing = true;
    state.timer = setInterval(() => {
      if (!card.isConnected) {
        stopPlayback();
        return;
      }
      state.stepIdx = (state.stepIdx + 1) % spec.steps.length;
      state.updateStepVisuals?.();
      syncTimelineUI();
    }, 2600);
    syncTimelineUI();
  };

  const selectStep = (idx, pauseAuto = false) => {
    if (!spec.steps.length) return;
    state.stepIdx = Math.max(0, Math.min(idx, spec.steps.length - 1));
    if (pauseAuto) stopPlayback();
    state.updateStepVisuals?.();
    syncTimelineUI();
  };

  if (spec.steps.length) {
    timelineBar = document.createElement('div');
    timelineBar.className = 's4d-timeline';

    const controls = document.createElement('div');
    controls.className = 's4d-tl-controls';

    playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 's4d-play-btn';
    playBtn.onclick = () => {
      if (state.playing) stopPlayback();
      else startPlayback();
    };

    const trackWrap = document.createElement('div');
    trackWrap.className = 's4d-tl-track-wrap';
    const trackBg = document.createElement('div');
    trackBg.className = 's4d-tl-track';
    progressFill = document.createElement('div');
    progressFill.className = 's4d-tl-fill';
    trackBg.append(progressFill);

    const pills = document.createElement('div');
    pills.className = 's4d-tl-pills';
    stepBtns = spec.steps.map((s, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `s4d-step-pill tone-${s.tone}`;
      b.textContent = s.id;
      b.title = `${s.id} ${s.label}`;
      b.onclick = () => selectStep(idx, true);
      pills.append(b);
      return b;
    });

    trackWrap.append(trackBg, pills);
    controls.append(playBtn, trackWrap);

    captionEl = document.createElement('div');
    captionEl.className = 's4d-caption';

    timelineBar.append(controls, captionEl);
  }

  const syncModeUI = () => {
    layersBtn.classList.toggle('is-active', state.mode === 'layers');
    slicesBtn.classList.toggle('is-active', state.mode === 'slices');
    dimBtn.hidden = state.mode !== 'layers';
    resetBtn.hidden = state.mode !== 'layers';
    dimBtn.textContent = state.isFlat ? '切回 3D' : '正视 2D';
  };

  const remount = () => {
    state._cleanupResize?.();
    state._cleanupResize = null;
    syncModeUI();
    mountScene4dStage(stage, spec, state, { onStepSelect: selectStep, isModal });
    syncTimelineUI();
  };

  layersBtn.onclick = () => {
    if (state.mode === 'layers') return;
    state.mode = 'layers';
    remount();
  };
  slicesBtn.onclick = () => {
    if (state.mode === 'slices') return;
    state.mode = 'slices';
    remount();
  };
  dimBtn.onclick = () => {
    state.isFlat = !state.isFlat;
    if (state.isFlat) {
      state.rotX = 12;
      state.rotY = 0;
    } else {
      state.rotX = 48;
      state.rotY = -22;
    }
    syncModeUI();
    state.updateCamera?.();
  };
  resetBtn.onclick = () => {
    state.isFlat = false;
    state.rotX = 48;
    state.rotY = -22;
    syncModeUI();
    state.updateCamera?.();
  };

  card.append(head, stage);
  if (timelineBar) card.append(timelineBar);
  if (sourcePre) card.append(sourcePre);

  remount();
  if (state.playing) startPlayback();

  return card;
}

/**
 * Main entry point invoked from markdown.js for ```scene4d / ```scene blocks.
 */
export function createScene4dBlock(code, opts = {}) {
  const spec = parseScene4dSpec(code);
  if (!spec) {
    if (opts.streaming) {
      const loading = document.createElement('div');
      loading.className = 'md-mermaid-card s4d-card s4d-loading';
      const inner = document.createElement('div');
      inner.className = 's4d-loading-inner';
      const b = document.createElement('span');
      b.className = 's4d-badge';
      b.textContent = '4D';
      const t = document.createElement('span');
      t.textContent = '正在构建 4D 立体视图…';
      inner.append(b, t);
      loading.append(inner);
      return loading;
    }
    return null;
  }
  return buildScene4dCardInner(spec, code, { isModal: false });
}
