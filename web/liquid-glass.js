/**
 * Apple iOS 26 / macOS Tahoe Liquid Glass — True Optical Refraction,
 * Prismatic Chromatic Rim & Viscous Jelly Spring Engine.
 *
 * 1. Procedurally builds a rounded-bevel Snell displacement map once (<2ms)
 *    and injects SVG filters (#lg-refract-lens / #lg-refract-pill) for real
 *    Chromium backdrop-filter optical edge bending.
 * 2. Tracks pointer position (--lg-x, --lg-y), prismatic dispersion angle
 *    (--lg-angle), and subtle liquid surface-tension micro-pull (--lg-tx, --lg-ty).
 * 3. Drives viscous squish on press (.is-lg-energized) + elastic jelly spring
 *    overshoot on release (.is-lg-bounce).
 */
const INTERACTIVE_SELECTOR = [
  '.composer-card',
  '.header-pill-btn',
  '.header-ws-chip',
  '.chip-trigger',
  '.context-trigger',
  '.sidebar-action-btn',
  '.pill-btn',
  '#send',
  '.icon-btn',
  '.segmented-control button',
  '.gsearch-card',
  '.gsearch-row',
  '.data-stat-cell',
  '.mcp-card',
  '.session-row',
  '.ws-row'
].join(', ');

const JELLY_SELECTOR = [
  '.header-pill-btn',
  '.header-ws-chip',
  '.chip-trigger',
  '.context-trigger',
  '.sidebar-action-btn',
  '.pill-btn',
  '#send',
  '.icon-btn',
  '.segmented-control button'
].join(', ');

const MAGNETIC_SELECTOR = [
  '.header-pill-btn',
  '.header-ws-chip',
  '.chip-trigger',
  '.pill-btn',
  '#send'
].join(', ');

function buildBevelDisplacementDataUrl(size = 256, bevelRatio = 0.16, cornerRatio = 0.24) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size * 0.5;
    const r = size * cornerRatio;
    const bx = half - r;
    const by = half - r;
    const bevel = Math.max(4, size * bevelRatio);

    for (let y = 0; y < size; y++) {
      const py = (y + 0.5) - half;
      const ay = Math.abs(py);
      const qy = ay - by;
      for (let x = 0; x < size; x++) {
        const px = (x + 0.5) - half;
        const ax = Math.abs(px);
        const qx = ax - bx;

        // Signed distance to rounded rectangle boundary (negative inside)
        const ox = Math.max(qx, 0);
        const oy = Math.max(qy, 0);
        const outDist = Math.hypot(ox, oy);
        const inDist = Math.min(Math.max(qx, qy), 0);
        const sdf = outDist + inDist - r; // <= 0 inside

        let nx = 0;
        let ny = 0;
        let mag = 0;

        if (sdf <= 0 && sdf > -bevel) {
          // Smooth curved optical lens profile near the rim
          const t = 1 - (-sdf / bevel); // 0 at inner bevel start -> 1 at outer rim
          // Snell-like convex rim curvature
          mag = Math.sin(t * Math.PI * 0.5) * t;

          if (ox > 0 || oy > 0) {
            const len = Math.max(1e-5, outDist);
            nx = (ox / len) * (px >= 0 ? 1 : -1);
            ny = (oy / len) * (py >= 0 ? 1 : -1);
          } else if (qx > qy) {
            nx = px >= 0 ? 1 : -1;
            ny = 0;
          } else {
            nx = 0;
            ny = py >= 0 ? 1 : -1;
          }
        }

        const idx = (y * size + x) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(128 + nx * mag * 124)));     // R -> X displacement
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + ny * mag * 124))); // G -> Y displacement
        data[idx + 2] = 128;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

function installOpticalRefractionFilters() {
  if (document.getElementById('lg-optical-svg-defs')) return;
  const cardMap = buildBevelDisplacementDataUrl(256, 0.14, 0.16);
  const pillMap = buildBevelDisplacementDataUrl(160, 0.24, 0.48);
  if (!cardMap || !pillMap) return;

  const NS = 'http://www.w3.org/2000/svg';
  const XLINK = 'http://www.w3.org/1999/xlink';
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'lg-optical-svg-defs';
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;opacity:0;';

  const defs = document.createElementNS(NS, 'defs');

  const makeFilter = (id, dataUrl, scale, chromaShift) => {
    const filter = document.createElementNS(NS, 'filter');
    filter.id = id;
    filter.setAttribute('x', '0%');
    filter.setAttribute('y', '0%');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');

    const feImg = document.createElementNS(NS, 'feImage');
    feImg.setAttribute('href', dataUrl);
    feImg.setAttributeNS(XLINK, 'xlink:href', dataUrl);
    feImg.setAttribute('preserveAspectRatio', 'none');
    feImg.setAttribute('result', 'dispMap');
    filter.appendChild(feImg);

    // Subtle RGB chromatic dispersion via slightly different refraction scales for R / G / B channels
    const addChannel = (chScale, matrixValues, resName) => {
      const disp = document.createElementNS(NS, 'feDisplacementMap');
      disp.setAttribute('in', 'SourceGraphic');
      disp.setAttribute('in2', 'dispMap');
      disp.setAttribute('scale', String(chScale));
      disp.setAttribute('xChannelSelector', 'R');
      disp.setAttribute('yChannelSelector', 'G');
      disp.setAttribute('result', resName + '_d');
      filter.appendChild(disp);

      const mat = document.createElementNS(NS, 'feColorMatrix');
      mat.setAttribute('type', 'matrix');
      mat.setAttribute('in', resName + '_d');
      mat.setAttribute('values', matrixValues);
      mat.setAttribute('result', resName);
      filter.appendChild(mat);
    };

    addChannel(scale + chromaShift, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'chR');
    addChannel(scale,               '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'chG');
    addChannel(scale - chromaShift, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'chB');

    const b1 = document.createElementNS(NS, 'feBlend');
    b1.setAttribute('in', 'chR');
    b1.setAttribute('in2', 'chG');
    b1.setAttribute('mode', 'screen');
    b1.setAttribute('result', 'chRG');
    filter.appendChild(b1);

    const b2 = document.createElementNS(NS, 'feBlend');
    b2.setAttribute('in', 'chRG');
    b2.setAttribute('in2', 'chB');
    b2.setAttribute('mode', 'screen');
    filter.appendChild(b2);

    return filter;
  };

  defs.appendChild(makeFilter('lg-refract-lens', cardMap, 12, 2.2));
  defs.appendChild(makeFilter('lg-refract-pill', pillMap, 8, 1.8));
  svg.appendChild(defs);
  document.body?.appendChild(svg);
}

export function initLiquidGlass() {
  if (typeof window === 'undefined' || !document?.documentElement) return () => {};
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return () => {};

  installOpticalRefractionFilters();
  document.documentElement.classList.add('lg-optical-ready');

  let activeTarget = null;
  let pendingEvent = null;
  let rafId = 0;
  const bounceTimers = new WeakMap();

  const clearMagnetic = (el) => {
    if (!el) return;
    el.style.removeProperty('--lg-tx');
    el.style.removeProperty('--lg-ty');
  };

  const clearActive = () => {
    if (!activeTarget) return;
    clearMagnetic(activeTarget);
    activeTarget.classList.remove('is-lg-hover', 'is-lg-energized');
    activeTarget = null;
  };

  const triggerJellyBounce = (el) => {
    if (!el || !el.matches(JELLY_SELECTOR)) return;
    const prev = bounceTimers.get(el);
    if (prev) clearTimeout(prev);
    el.classList.remove('is-lg-bounce');
    // Force reflow so rapid repeated clicks re-trigger jelly spring cleanly
    void el.offsetWidth;
    el.classList.add('is-lg-bounce');
    bounceTimers.set(el, setTimeout(() => {
      el.classList.remove('is-lg-bounce');
      bounceTimers.delete(el);
    }, 520));
  };

  const flushPointer = () => {
    rafId = 0;
    const ev = pendingEvent;
    pendingEvent = null;
    if (!ev) return;
    const el = ev.target instanceof Element ? ev.target.closest(INTERACTIVE_SELECTOR) : null;
    if (el !== activeTarget) {
      if (activeTarget) {
        clearMagnetic(activeTarget);
        activeTarget.classList.remove('is-lg-hover', 'is-lg-energized');
      }
      activeTarget = el;
      if (activeTarget) activeTarget.classList.add('is-lg-hover');
    }
    if (!activeTarget) return;
    const rect = activeTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
    const nx = (x / rect.width - 0.5) * 2;  // -1..1
    const ny = (y / rect.height - 0.5) * 2; // -1..1
    const angle = (Math.atan2(ny, nx) * 180 / Math.PI) + 90;

    activeTarget.style.setProperty('--lg-x', `${x.toFixed(1)}px`);
    activeTarget.style.setProperty('--lg-y', `${y.toFixed(1)}px`);
    activeTarget.style.setProperty('--lg-angle', `${angle.toFixed(1)}deg`);

    if (activeTarget.matches(MAGNETIC_SELECTOR)) {
      activeTarget.style.setProperty('--lg-tx', `${(nx * 1.6).toFixed(2)}px`);
      activeTarget.style.setProperty('--lg-ty', `${(ny * 1.2).toFixed(2)}px`);
    }
  };

  const onPointerMove = (ev) => {
    pendingEvent = ev;
    if (!rafId) rafId = requestAnimationFrame(flushPointer);
  };

  const onPointerDown = (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest(INTERACTIVE_SELECTOR) : null;
    if (!el) return;
    el.classList.remove('is-lg-bounce');
    el.classList.add('is-lg-energized');
  };

  const onPointerUp = () => {
    for (const el of document.querySelectorAll('.is-lg-energized')) {
      el.classList.remove('is-lg-energized');
      triggerJellyBounce(el);
    }
  };

  const onPointerCancel = () => {
    for (const el of document.querySelectorAll('.is-lg-energized')) {
      el.classList.remove('is-lg-energized');
    }
  };

  // Scroll-adaptive glass elevation on #timeline & .conv-header
  const timeline = document.querySelector('#timeline');
  const convHeader = document.querySelector('.conv-header');
  let scrollRaf = 0;
  const syncScrollElevation = () => {
    scrollRaf = 0;
    if (!timeline || !convHeader) return;
    convHeader.classList.toggle('is-lg-scrolled', timeline.scrollTop > 10);
  };
  const onScroll = () => {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(syncScrollElevation);
  };

  document.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('pointercancel', onPointerCancel, { passive: true });
  document.addEventListener('pointerleave', clearActive, { passive: true });
  timeline?.addEventListener('scroll', onScroll, { passive: true });
  syncScrollElevation();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    document.removeEventListener('pointerleave', clearActive);
    timeline?.removeEventListener('scroll', onScroll);
    clearActive();
  };
}
