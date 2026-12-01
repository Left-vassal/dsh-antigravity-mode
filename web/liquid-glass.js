/**
 * Apple iOS 26 / macOS Tahoe Liquid Glass — Optical Pointer & Scroll Engine.
 * Targets the exact live DOM classes of Antigravity Workbench:
 *   - .composer-card, .header-pill-btn, .header-ws-chip, .chip-trigger,
 *     .sidebar-action-btn, .pill-btn, .gsearch-card, .gsearch-row,
 *     .data-stat-cell, .mcp-card, .session-row, .ws-row
 *   - Scroll-adaptive elevation on .conv-header driven by #timeline scroll.
 */
const INTERACTIVE_SELECTOR = [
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

export function initLiquidGlass() {
  if (typeof window === 'undefined' || !document?.documentElement) return () => {};
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return () => {};

  let activeTarget = null;
  let pendingEvent = null;
  let rafId = 0;

  const clearActive = () => {
    if (!activeTarget) return;
    activeTarget.classList.remove('is-lg-hover', 'is-lg-energized');
    activeTarget = null;
  };

  const flushPointer = () => {
    rafId = 0;
    const ev = pendingEvent;
    pendingEvent = null;
    if (!ev) return;
    const el = ev.target instanceof Element ? ev.target.closest(INTERACTIVE_SELECTOR) : null;
    if (el !== activeTarget) {
      if (activeTarget) activeTarget.classList.remove('is-lg-hover', 'is-lg-energized');
      activeTarget = el;
      if (activeTarget) activeTarget.classList.add('is-lg-hover');
    }
    if (!activeTarget) return;
    const rect = activeTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
    activeTarget.style.setProperty('--lg-x', `${x.toFixed(1)}px`);
    activeTarget.style.setProperty('--lg-y', `${y.toFixed(1)}px`);
  };

  const onPointerMove = (ev) => {
    pendingEvent = ev;
    if (!rafId) rafId = requestAnimationFrame(flushPointer);
  };

  const onPointerDown = (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest(INTERACTIVE_SELECTOR) : null;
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
  window.addEventListener('pointercancel', onPointerUp, { passive: true });
  document.addEventListener('pointerleave', clearActive, { passive: true });
  timeline?.addEventListener('scroll', onScroll, { passive: true });
  syncScrollElevation();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    document.removeEventListener('pointerleave', clearActive);
    timeline?.removeEventListener('scroll', onScroll);
    clearActive();
  };
}
