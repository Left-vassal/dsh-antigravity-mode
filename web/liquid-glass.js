/**
 * Apple Liquid Glass — Critically-Damped Velocity-Driven Spring Inertia & Optical Pointer Engine.
 *
 * Uses a real second-order spring ODE (stiffness=320, damping=26, zeta≈0.73) driven by
 * actual pointer velocity (vx, vy) rather than exaggerated cartoon bounce keyframes.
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

const INERTIA_SELECTOR = [
  '.header-pill-btn',
  '.header-ws-chip',
  '.chip-trigger',
  '.pill-btn',
  '#send'
].join(', ');

export function initLiquidGlass() {
  if (typeof window === 'undefined' || !document?.documentElement) return () => {};
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return () => {};

  let activeTarget = null;
  let lastPtrX = 0;
  let lastPtrY = 0;
  let lastPtrTime = 0;
  let rafId = 0;

  // Per-element critically-damped spring state for inertial pointer glide
  const springs = new Map(); // el -> { x, y, vx, vy, tx, ty, s, vs, ts }
  const STIFFNESS = 320;
  const DAMPING = 26; // zeta ~ 0.73: weighty, silky, zero cartoon wobble

  const ensureSpring = (el) => {
    let st = springs.get(el);
    if (!st) {
      st = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, s: 1, vs: 0, ts: 1 };
      springs.set(el, st);
    }
    return st;
  };

  let lastFrameTime = 0;
  const stepSprings = (now) => {
    rafId = 0;
    const dt = lastFrameTime ? Math.min(0.032, Math.max(0.004, (now - lastFrameTime) / 1000)) : 0.016;
    lastFrameTime = now;
    let keepRunning = false;

    for (const [el, st] of springs) {
      if (!el.isConnected) {
        springs.delete(el);
        continue;
      }
      // Integrate X, Y, Scale with Hooke's law + viscous damping
      const ax = -STIFFNESS * (st.x - st.tx) - DAMPING * st.vx;
      const ay = -STIFFNESS * (st.y - st.ty) - DAMPING * st.vy;
      const as = -STIFFNESS * (st.s - st.ts) - (DAMPING + 4) * st.vs;

      st.vx += ax * dt;
      st.vy += ay * dt;
      st.vs += as * dt;
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      st.s += st.vs * dt;

      // Decay target impulse gently back toward magnetic rest
      st.tx *= 0.88;
      st.ty *= 0.88;

      const settled =
        Math.abs(st.x) < 0.02 && Math.abs(st.y) < 0.02 &&
        Math.abs(st.vx) < 0.05 && Math.abs(st.vy) < 0.05 &&
        Math.abs(st.s - st.ts) < 0.0008 && Math.abs(st.vs) < 0.005;

      if (settled && st.ts === 1) {
        el.style.removeProperty('--lg-tx');
        el.style.removeProperty('--lg-ty');
        el.style.removeProperty('--lg-scale');
        springs.delete(el);
      } else {
        el.style.setProperty('--lg-tx', `${st.x.toFixed(2)}px`);
        el.style.setProperty('--lg-ty', `${st.y.toFixed(2)}px`);
        el.style.setProperty('--lg-scale', st.s.toFixed(4));
        keepRunning = true;
      }
    }

    if (keepRunning) {
      rafId = requestAnimationFrame(stepSprings);
    } else {
      lastFrameTime = 0;
    }
  };

  const kickSprings = () => {
    if (!rafId) rafId = requestAnimationFrame(stepSprings);
  };

  const clearActive = () => {
    if (!activeTarget) return;
    if (springs.has(activeTarget)) {
      const st = springs.get(activeTarget);
      st.tx = 0;
      st.ty = 0;
      st.ts = 1;
      kickSprings();
    }
    activeTarget.classList.remove('is-lg-hover', 'is-lg-energized');
    activeTarget = null;
  };

  const onPointerMove = (ev) => {
    const now = performance.now();
    const dt = lastPtrTime ? Math.max(4, now - lastPtrTime) : 16;
    const rawVx = (ev.clientX - lastPtrX) / dt; // px/ms
    const rawVy = (ev.clientY - lastPtrY) / dt;
    lastPtrX = ev.clientX;
    lastPtrY = ev.clientY;
    lastPtrTime = now;

    const el = ev.target instanceof Element ? ev.target.closest(INTERACTIVE_SELECTOR) : null;
    if (el !== activeTarget) {
      if (activeTarget) {
        if (springs.has(activeTarget)) {
          const prev = springs.get(activeTarget);
          prev.tx = 0;
          prev.ty = 0;
          prev.ts = 1;
          kickSprings();
        }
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
    const nx = (x / rect.width - 0.5) * 2;
    const ny = (y / rect.height - 0.5) * 2;
    const angle = (Math.atan2(ny, nx) * 180 / Math.PI) + 90;

    activeTarget.style.setProperty('--lg-x', `${x.toFixed(1)}px`);
    activeTarget.style.setProperty('--lg-y', `${y.toFixed(1)}px`);
    activeTarget.style.setProperty('--lg-angle', `${angle.toFixed(1)}deg`);

    if (activeTarget.matches(INERTIA_SELECTOR)) {
      const st = ensureSpring(activeTarget);
      // Subtle velocity-driven inertial nudge (clamped to +/- 2.4px)
      const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
      st.tx = clamp(nx * 1.1 + rawVx * 2.2, 2.4);
      st.ty = clamp(ny * 0.8 + rawVy * 1.8, 1.8);
      kickSprings();
    }
  };

  const onPointerDown = (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest(INTERACTIVE_SELECTOR) : null;
    if (!el) return;
    el.classList.add('is-lg-energized');
    if (el.matches(INERTIA_SELECTOR)) {
      const st = ensureSpring(el);
      st.ts = 0.972; // Restrained Apple tactile press, no cartoon squash
      kickSprings();
    }
  };

  const onPointerUp = () => {
    for (const el of document.querySelectorAll('.is-lg-energized')) {
      el.classList.remove('is-lg-energized');
      if (el.matches(INERTIA_SELECTOR)) {
        const st = ensureSpring(el);
        st.ts = 1;
        kickSprings();
      }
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
