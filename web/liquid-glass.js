/**
 * Apple Spatial Proximity Liquid Glass Engine (Continuous Field Light).
 * Instead of an abrupt on/off hover flash, the pointer acts as a continuous
 * ambient light source in viewport space:
 *   - Unclamped local coordinates (--lg-x, --lg-y) let light bleed smoothly
 *     onto glass borders & surfaces BEFORE the pointer crosses the edge.
 *   - Adjacent sidebar items, buttons, chips, and the floating composer dock
 *     share one seamless light field as the pointer glides across the window.
 *   - Single rAF-throttled listener + visibility culling keeps CPU/GPU minimal.
 */
const PROXIMITY_SELECTOR = [
  '.composer-card',
  '.header-pill-btn',
  '.header-ws-chip',
  '.chip-trigger',
  '.context-trigger',
  '.sidebar-action-btn',
  '.pill-btn',
  '.gsearch-card',
  '.gsearch-row',
  '.data-stat-cell',
  '.mcp-card',
  '.session-row',
  '.ws-row'
].join(', ');

const DEFAULT_TRIGGER_RADIUS = 360;
let cachedTriggerRadius = DEFAULT_TRIGGER_RADIUS;

function readTriggerRadiusToken() {
  if (typeof window === 'undefined' || !document?.documentElement) return DEFAULT_TRIGGER_RADIUS;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--ag-light-trigger-r').trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TRIGGER_RADIUS;
}

function radiusForElement(el) {
  if (el.classList.contains('gsearch-card') || el.classList.contains('mcp-card')) {
    return Math.round(cachedTriggerRadius * 0.92);
  }
  return cachedTriggerRadius;
}

function distanceToRect(px, py, rect) {
  const dx = px < rect.left ? rect.left - px : (px > rect.right ? px - rect.right : 0);
  const dy = py < rect.top ? rect.top - py : (py > rect.bottom ? py - rect.bottom : 0);
  return Math.hypot(dx, dy);
}

export function initLiquidGlass() {
  if (typeof window === 'undefined' || !document?.documentElement) return () => {};
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return () => {};
  cachedTriggerRadius = readTriggerRadiusToken();

  const litElements = new Set();
  let lastX = -9999;
  let lastY = -9999;
  let pointerInsideWindow = false;
  let rafId = 0;

  const clearAll = () => {
    for (const el of litElements) {
      el.classList.remove('is-lg-near', 'is-lg-hover', 'is-lg-energized');
    }
    litElements.clear();
  };

  const flushPointer = () => {
    rafId = 0;
    if (!pointerInsideWindow) {
      clearAll();
      return;
    }
    const px = lastX;
    const py = lastY;
    const nextLit = new Set();
    const candidates = document.querySelectorAll(PROXIMITY_SELECTOR);

    for (const el of candidates) {
      // Skip hidden/offscreen elements quickly
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      const radius = radiusForElement(el);
      const dist = distanceToRect(px, py, rect);
      if (dist >= radius) continue;

      // Unclamped coordinates relative to the element so radial light glides in from outside the edge
      const localX = px - rect.left;
      const localY = py - rect.top;
      el.style.setProperty('--lg-x', `${localX.toFixed(1)}px`);
      el.style.setProperty('--lg-y', `${localY.toFixed(1)}px`);
      if (!el.classList.contains('is-lg-near')) {
        el.classList.add('is-lg-near');
      }
      nextLit.add(el);
    }

    for (const prev of litElements) {
      if (!nextLit.has(prev)) {
        prev.classList.remove('is-lg-near', 'is-lg-hover', 'is-lg-energized');
      }
    }
    litElements.clear();
    for (const el of nextLit) litElements.add(el);
  };

  const scheduleFlush = () => {
    if (!rafId) rafId = requestAnimationFrame(flushPointer);
  };

  const onPointerMove = (ev) => {
    pointerInsideWindow = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    scheduleFlush();
  };

  const onPointerLeaveWindow = () => {
    pointerInsideWindow = false;
    scheduleFlush();
  };

  const onPointerDown = (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest(PROXIMITY_SELECTOR) : null;
    if (!el) return;
    el.classList.add('is-lg-energized');
  };

  const onPointerUp = () => {
    for (const el of document.querySelectorAll('.is-lg-energized')) {
      el.classList.remove('is-lg-energized');
    }
  };

  // Scroll-adaptive glass elevation on real #timeline & .conv-header
  const timeline = document.querySelector('#timeline');
  const convHeader = document.querySelector('.conv-header');
  const composeArea = document.querySelector('.compose-area');
  const centerCol = document.querySelector('.center-col');
  let scrollRaf = 0;
  const syncScrollElevation = () => {
    scrollRaf = 0;
    if (!timeline || !convHeader) return;
    convHeader.classList.toggle('is-lg-scrolled', timeline.scrollTop > 10);
  };
  const onScroll = () => {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(syncScrollElevation);
  };

  // Dynamic bottom padding for #timeline so growing composer never covers latest messages
  let lastComposeH = 0;
  let composeObserver = null;
  const syncComposeClearance = () => {
    if (!composeArea || !centerCol) return;
    const h = Math.ceil(composeArea.getBoundingClientRect().height);
    if (!h || h === lastComposeH) return;
    const wasNearBottom = timeline
      ? (timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight) < 84
      : false;
    const delta = lastComposeH ? (h - lastComposeH) : 0;
    lastComposeH = h;
    centerCol.style.setProperty('--compose-area-h', `${h}px`);
    if (timeline && wasNearBottom && delta > 0) {
      timeline.scrollTop += delta;
    }
  };
  if (typeof ResizeObserver !== 'undefined' && composeArea) {
    composeObserver = new ResizeObserver(syncComposeClearance);
    composeObserver.observe(composeArea);
    syncComposeClearance();
  }

  document.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('pointercancel', onPointerUp, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeaveWindow, { passive: true });
  window.addEventListener('blur', onPointerLeaveWindow, { passive: true });
  timeline?.addEventListener('scroll', onScroll, { passive: true });
  syncScrollElevation();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    composeObserver?.disconnect();
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    document.documentElement.removeEventListener('pointerleave', onPointerLeaveWindow);
    window.removeEventListener('blur', onPointerLeaveWindow);
    timeline?.removeEventListener('scroll', onScroll);
    clearAll();
  };
}
