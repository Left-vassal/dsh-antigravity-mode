import { domEl } from './ui-kit.js';
import { icon } from './icons.js';

// ---------------------------------------------------------------------------
// Live 60fps Top-Down AI-Asset Pixel Parking Lot Game Engine
// Art assets (lot-bg.png, sprites/*.png) live in web/parking/ & manifest.json.
// Every release & recycle animates LIVE on the real map: cars pull out of
// their exact bay, steer smoothly along the central lane, raise the real
// articulated barrier gate to drive out the exit, or pull into the bottom-right
// knowledge crusher plant to be compressed into a glowing cyan crystal.
// Zero innerHTML. Idle CPU = 0% when pane is hidden.
// ---------------------------------------------------------------------------

const PARKING_ASSET_BASE = '/parking/';
const VALID_SPRITES = new Set(['sports', 'sedan', 'suv', 'van', 'truck', 'mining']);
const SPRITE_FILE_MAP = {
  sports: 'sprites/sports.png',
  sedan: 'sprites/sedan.png',
  suv: 'sprites/suv.png',
  van: 'sprites/van.png',
  truck: 'sprites/truck.png',
  mining: 'sprites/truck.png'
};

let sharedManifestPromise = null;
const imageCache = new Map();

function loadCachedImage(src) {
  if (imageCache.has(src)) return imageCache.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  imageCache.set(src, p);
  return p;
}

async function loadParkingAssets() {
  if (!sharedManifestPromise) {
    sharedManifestPromise = (async () => {
      let manifest = null;
      try {
        const res = await fetch(`${PARKING_ASSET_BASE}manifest.json`, { cache: 'no-store' });
        if (res.ok) manifest = await res.json();
      } catch {}
      if (!manifest) {
        manifest = {
          fps: 10,
          lotBackground: 'lot-bg.png',
          sprites: SPRITE_FILE_MAP,
          sequences: {
            release: { title: '放行 · 驶离', frames: [1, 2, 3, 4, 5, 6].map(n => `frames/release-${n}.png`) },
            recycle: { title: '回收 · 压成知识晶体', frames: [1, 2, 3, 4, 5, 6].map(n => `frames/recycle-${n}.png`) }
          }
        };
      }
      const bgImg = await loadCachedImage(`${PARKING_ASSET_BASE}${manifest.lotBackground || 'lot-bg.png'}`);
      const atlasSpec = manifest.atlas || {
        image: 'sprites/atlas.png',
        cols: 4,
        rows: 5,
        cellSize: 256,
        directions: ['up', 'down', 'left', 'right'],
        vehicles: ['sports', 'sedan', 'suv', 'van', 'truck']
      };
      const atlasImg = await loadCachedImage(`${PARKING_ASSET_BASE}${atlasSpec.image}`);
      const spriteMap = {};
      const entries = Object.entries(manifest.sprites || SPRITE_FILE_MAP);
      await Promise.all(entries.map(async ([k, rel]) => {
        spriteMap[k] = await loadCachedImage(`${PARKING_ASSET_BASE}${rel}`);
      }));
      return { manifest, bgImg, atlasImg, atlasSpec, spriteMap };
    })();
  }
  return sharedManifestPromise;
}

function buildAbstractCarIcon(heat = 'calm') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 18 12');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('pk-glyph-svg');
  // Subtle monochrome/heat-tinted palette matching OLED topbar & Swarm bee restraint
  const bodyColor = heat === 'overheat' ? '#f87171'
    : heat === 'hot' ? '#fb923c'
    : heat === 'warm' ? '#93c5fd'
    : 'currentColor';
  const addRect = (x, y, w, h, fill, op = '1') => {
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', String(x));
    r.setAttribute('y', String(y));
    r.setAttribute('width', String(w));
    r.setAttribute('height', String(h));
    r.setAttribute('rx', '0.6');
    r.setAttribute('fill', fill);
    if (op !== '1') r.setAttribute('opacity', op);
    svg.append(r);
  };
  // Crisp minimalist abstract pixel car silhouette (18x12)
  addRect(5, 1.5, 8, 3.5, bodyColor, '0.88');       // cabin roof
  addRect(6.5, 2.3, 2.2, 2, '#0f172a', '0.55');    // left window
  addRect(9.5, 2.3, 2.2, 2, '#0f172a', '0.55');    // right window
  addRect(1.5, 4.5, 15, 4.2, bodyColor, '0.95');   // sleek car body
  addRect(3.2, 8.2, 3, 2.4, '#0f172a', '0.85');    // front tire
  addRect(11.8, 8.2, 3, 2.4, '#0f172a', '0.85');   // rear tire
  addRect(4, 8.9, 1.4, 1, '#e2e8f0', '0.75');      // front hub
  addRect(12.6, 8.9, 1.4, 1, '#e2e8f0', '0.75');   // rear hub
  return svg;
}

export function createVehicleSprite(type = 'sedan', heat = 'calm', { size = 'sm', tintByHeat = false } = {}) {
  const safeType = VALID_SPRITES.has(type) ? type : 'sedan';
  // For chrome/navigation pills (topbar, rightbar tab, project hub), use compact abstract glyph matching Swarm bee!
  if (tintByHeat) {
    const wrap = domEl('span', `pk-glyph pk-glyph-${size} is-heat-${heat}`);
    wrap.append(buildAbstractCarIcon(heat));
    return wrap;
  }
  const wrap = domEl('span', `pk-sprite pk-sprite-${size} is-${safeType} is-heat-${heat}`);
  const img = document.createElement('img');
  img.className = 'pk-sprite-img';
  img.src = `${PARKING_ASSET_BASE}${SPRITE_FILE_MAP[safeType] || SPRITE_FILE_MAP.sedan}`;
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  wrap.append(img);
  return wrap;
}

function shortBayLabel(item) {
  const raw = String(item?.title || '').trim();
  if (!raw) return '待整理';
  const cleaned = raw.replace(/^(整理|修复|优化|实现|处理|新建|关于)\s*[-·:：]?\s*/, '');
  const parts = cleaned.split(/\s*[-—·:：/]\s*/).filter(Boolean);
  const pick = parts.length > 1 && parts[1].length >= 2 ? parts[1] : cleaned;
  return pick.length > 5 ? pick.slice(0, 5) + '…' : pick;
}

function formatBytesShort(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

// Normalized coordinates matching 10-vertical-bay Left-Recycler / Right-Exit AI lot-bg.png (1376x768)
const LOT_NORM = {
  bayLeft: 414 / 1376,
  bayTotalW: 618 / 1376,
  topBayY: 170 / 768,
  topBayH: 174 / 768,
  botBayY: 526 / 768,
  botBayH: 186 / 768,
  laneY: 434 / 768,
  exitX: 1202 / 1376,
  gateHingeX: 1322 / 1376,
  gateHingeY: 682 / 768,
  gateArmLen: 214 / 1376,
  hopperX: 332 / 1376,
  hopperY: 434 / 768,
  tankX: 120 / 1376,
  tankY: 278 / 768,
  gateRect: { x: 1090 / 1376, y: 476 / 768, w: 270 / 1376, h: 280 / 768 },
  crusherRect: { x: 24 / 1376, y: 200 / 768, w: 374 / 1376, h: 350 / 768 }
};

function drawAtlasVehicle(ctx, loadedAssets, type, dir, cx, cy, maxW, maxH, { squashX = 1, squashY = 1, headlights = false } = {}) {
  const safeType = type === 'mining' ? 'truck' : (VALID_SPRITES.has(type) ? type : 'sedan');
  const safeDir = (dir === 'up' || dir === 'down' || dir === 'left' || dir === 'right') ? dir : 'down';
  const atlasImg = loadedAssets?.atlasImg;
  const spec = loadedAssets?.atlasSpec;
  if (!atlasImg || !spec) {
    const spImg = loadedAssets?.spriteMap?.[safeType] || loadedAssets?.spriteMap?.sedan;
    if (!spImg) return;
    const sc = Math.min(maxW / spImg.naturalWidth, maxH / spImg.naturalHeight);
    const dw = Math.round(spImg.naturalWidth * sc);
    const dh = Math.round(spImg.naturalHeight * sc);
    ctx.drawImage(spImg, Math.round(cx - dw / 2), Math.round(cy - dh / 2), dw, dh);
    return;
  }
  const col = Math.max(0, (spec.directions || ['up', 'down', 'left', 'right']).indexOf(safeDir));
  const row = Math.max(0, (spec.vehicles || ['sports', 'sedan', 'suv', 'van', 'truck']).indexOf(safeType));
  const cell = spec.cellSize || 256;
  const isVert = safeDir === 'up' || safeDir === 'down';
  // Scale the 256x256 cell proportionally to fit vertical bays vs horizontal road!
  const drawSize = isVert ? Math.min(maxW * 1.48, maxH * 1.24) : Math.min(maxW * 1.18, maxH * 1.42);
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.scale(squashX, squashY);
  // Subtle directional headlight cone when starting or driving
  if (headlights) {
    ctx.fillStyle = 'rgba(254,240,138,0.34)';
    ctx.beginPath();
    if (safeDir === 'up') {
      ctx.moveTo(-drawSize * 0.14, -drawSize * 0.34);
      ctx.lineTo(-drawSize * 0.28, -drawSize * 0.62);
      ctx.lineTo(drawSize * 0.28, -drawSize * 0.62);
      ctx.lineTo(drawSize * 0.14, -drawSize * 0.34);
    } else if (safeDir === 'down') {
      ctx.moveTo(-drawSize * 0.14, drawSize * 0.34);
      ctx.lineTo(-drawSize * 0.28, drawSize * 0.62);
      ctx.lineTo(drawSize * 0.28, drawSize * 0.62);
      ctx.lineTo(drawSize * 0.14, drawSize * 0.34);
    } else if (safeDir === 'left') {
      ctx.moveTo(-drawSize * 0.34, -drawSize * 0.12);
      ctx.lineTo(-drawSize * 0.64, -drawSize * 0.24);
      ctx.lineTo(-drawSize * 0.64, drawSize * 0.24);
      ctx.lineTo(-drawSize * 0.34, drawSize * 0.12);
    } else {
      ctx.moveTo(drawSize * 0.34, -drawSize * 0.12);
      ctx.lineTo(drawSize * 0.64, -drawSize * 0.24);
      ctx.lineTo(drawSize * 0.64, drawSize * 0.24);
      ctx.lineTo(drawSize * 0.34, drawSize * 0.12);
    }
    ctx.closePath();
    ctx.fill();
  }
  // Soft 2.5D contact shadow matching car orientation
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  if (isVert) ctx.ellipse(0, drawSize * 0.04, drawSize * 0.24, drawSize * 0.38, 0, 0, Math.PI * 2);
  else ctx.ellipse(0, drawSize * 0.22, drawSize * 0.36, drawSize * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.drawImage(atlasImg, col * cell, row * cell, cell, cell, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
  ctx.restore();
}

export function createParkingView({ container, api, status, onStartAiTidy, onRecycleChat, onOpenChat, onCopyText, onStateChange }) {
  let currentCwd = '';
  let currentTitle = '';
  let visible = false;
  let state = null;
  let assets = null;
  let lastRenderedSig = '';
  let lastFetchedAt = 0;
  let inFlightPromise = null;
  let inFlightCwd = '';
  const FIXED_COLS = 5;
  const FIXED_CAPACITY = 10;
  let selectedItemKey = '';
  const tidiedProjects = new Set();
  const tidyJobs = new Map();
  const pinnedBayByProject = new Map(); // cwd -> Map<itemKey, bayCode>
  let confirmReleaseKey = '';
  let confirmReleaseTimer = 0;

  let canvasEl = null;
  let isAnimating = false;
  let gateOpenFactor = 0; // 0 = closed horizontal, 1 = lifted upward
  let driveAnims = []; // Multi-car staggered convoy array!
  let rafId = 0;
  let lastFrameAt = 0;
  let lastLayout = { bays: [], width: 360, height: 202, gateRect: null, crusherRect: null };
  const pendingRecycleKeys = new Set();
  const departedKeys = new Set(); // Hide released/moved cars immediately after driving out until server refresh completes
  let dragState = null; // { item, bay, x, y, startX, startY, moved, hoverZone: ''|'gate'|'crusher' }

  const root = domEl('div', 'pk-pane-root');
  container.append(root);

  // Kick off asset preload immediately (offline local PNGs)
  void loadParkingAssets().then((loaded) => {
    assets = loaded;
    if (canvasEl && state?.managed) drawParkingCanvas(performance.now());
  });

  let resizeTimer = null;
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (state?.managed && canvasEl && Math.abs(canvasEl.clientWidth - lastLayout.width) > 6) {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => drawParkingCanvas(performance.now()), 50);
      }
    });
    ro.observe(root);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function startLoop() {
    if (rafId || !visible || !canvasEl) return;
    const tick = (now) => {
      if (!visible || !canvasEl || !canvasEl.isConnected) {
        rafId = 0;
        return;
      }
      const isActiveMotion = Boolean(dragState) || driveAnims.length > 0 || pendingRecycleKeys.size > 0 || (gateOpenFactor > 0.01 && gateOpenFactor < 0.99);
      const minInterval = isActiveMotion ? 16 : 120; // 60fps when driving/dragging, ultra-light 8fps idle
      if (now - lastFrameAt >= minInterval) {
        lastFrameAt = now;
        drawParkingCanvas(now);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function getPinnedBayMap(cwd) {
    if (!cwd) return new Map();
    let map = pinnedBayByProject.get(cwd);
    if (!map) {
      map = new Map();
      try {
        const saved = sessionStorage.getItem(`pk_bays:${cwd}`);
        if (saved) {
          const obj = JSON.parse(saved);
          if (obj && typeof obj === 'object') {
            for (const [k, v] of Object.entries(obj)) map.set(k, v);
          }
        }
      } catch {}
      pinnedBayByProject.set(cwd, map);
    }
    return map;
  }

  function savePinnedBayMap(cwd, map) {
    if (!cwd) return;
    try {
      if (!map || map.size === 0) sessionStorage.removeItem(`pk_bays:${cwd}`);
      else sessionStorage.setItem(`pk_bays:${cwd}`, JSON.stringify(Object.fromEntries(map.entries())));
    } catch {}
  }

  function buildParkedVehicles(st) {
    if (!st || !st.managed) return [];
    const inboxItems = Array.isArray(st.inboxItems) ? st.inboxItems : [];
    const archivedChats = Array.isArray(st.archivedChats) ? st.archivedChats : [];
    const list = [
      ...inboxItems.map(f => ({
        key: `file:${f.name}`,
        snapKey: `file:${f.name}@${f.size || 0}:${f.mtime || 0}`,
        kind: 'file',
        title: f.name,
        meta: f.isDir ? '文件夹' : formatBytesShort(f.size),
        vehicle: f.vehicle
      })),
      ...archivedChats.map(c => ({
        key: `chat:${c.id}`,
        snapKey: `chat:${c.id}@${c.updatedAt || 0}`,
        kind: 'chat',
        id: c.id,
        title: c.title,
        updatedAt: Number(c.updatedAt) || 0,
        meta: '',
        vehicle: c.vehicle
      }))
    ];
    const bayMap = getPinnedBayMap(currentCwd);
    // Reset sticky map cleanly once the entire lot is empty
    if (list.length === 0) {
      bayMap.clear();
      savePinnedBayMap(currentCwd, bayMap);
      return list;
    }
    const aliveKeys = new Set(list.map(v => v.key));
    // Remove departed vehicles so their bays stay visibly empty (no shifting remaining cars!)
    for (const k of Array.from(bayMap.keys())) {
      if (!aliveKeys.has(k)) bayMap.delete(k);
    }
    const usedCodes = new Set(bayMap.values());
    const fixedPool = [];
    for (let i = 1; i <= FIXED_COLS; i++) fixedPool.push(`B${String(i).padStart(2, '0')}`);
    for (let i = 1; i <= FIXED_COLS; i++) fixedPool.push(`A${String(i).padStart(2, '0')}`);
    const allocateCode = () => {
      for (const c of fixedPool) {
        if (!usedCodes.has(c)) { usedCodes.add(c); return c; }
      }
      let q = 1;
      while (usedCodes.has(`Q${String(q).padStart(2, '0')}`)) q++;
      const qc = `Q${String(q).padStart(2, '0')}`;
      usedCodes.add(qc);
      return qc;
    };
    for (const v of list) {
      let code = bayMap.get(v.key);
      if (!code) {
        code = allocateCode();
        bayMap.set(v.key, code);
      }
      v.bayCode = code;
    }
    savePinnedBayMap(currentCwd, bayMap);
    return list;
  }

  function samplePath(pts, t) {
    if (!pts || pts.length < 2) return { x: pts?.[0]?.x || 0, y: pts?.[0]?.y || 0, dx: 1, dy: 0 };
    const segLens = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      segLens.push(len);
      total += len;
    }
    if (total <= 0.001) return { x: pts[0].x, y: pts[0].y, dx: 1, dy: 0 };
    const sampleAtDist = (dist) => {
      const clamped = Math.max(0, Math.min(total, dist));
      let acc = 0;
      for (let i = 0; i < segLens.length; i++) {
        const len = segLens[i];
        if (acc + len >= clamped || i === segLens.length - 1) {
          const u = len > 0 ? (clamped - acc) / len : 0;
          return {
            x: pts[i].x + (pts[i + 1].x - pts[i].x) * u,
            y: pts[i].y + (pts[i + 1].y - pts[i].y) * u
          };
        }
        acc += len;
      }
      return pts[pts.length - 1];
    };
    const d = Math.max(0, Math.min(1, t)) * total;
    const look = Math.min(total * 0.08, 16);
    const pBack = sampleAtDist(d - look);
    const pMid = sampleAtDist(d);
    const pFwd = sampleAtDist(d + look);
    // Smooth corner position (quadratic blend near bends) + smooth heading tangent!
    const x = (pBack.x + pMid.x * 2 + pFwd.x) * 0.25;
    const y = (pBack.y + pMid.y * 2 + pFwd.y) * 0.25;
    const dx = pFwd.x - pBack.x;
    const dy = pFwd.y - pBack.y;
    const mag = Math.hypot(dx, dy) || 1;
    return { x, y, dx: dx / mag, dy: dy / mag };
  }

  function playLiveConvoy(action, carsInput) {
    const carList = Array.isArray(carsInput) ? carsInput.filter(Boolean) : (carsInput ? [carsInput] : []);
    if (!canvasEl || !state?.managed || !carList.length) return Promise.resolve();
    const cssW = lastLayout.width || 360;
    const cssH = lastLayout.height || 202;
    const laneY = cssH * LOT_NORM.laneY;
    const exitX = cssW * LOT_NORM.exitX;
    const gateY = cssH * LOT_NORM.gateHingeY;
    const hopperX = cssW * LOT_NORM.hopperX;
    const hopperY = cssH * LOT_NORM.hopperY;
    const tankX = cssW * LOT_NORM.tankX;
    const tankY = cssW * LOT_NORM.tankY;

    const baseNow = performance.now();
    const staggerMs = carList.length > 1 ? 340 : 0;
    const singleDur = action === 'recycle' ? 2050 : 1750;
    const convoy = carList.map((car, idx) => {
      const bay = (lastLayout.bays || []).find(b => b.item && b.item.key === car.key);
      const isQueued = !bay;
      let waypoints;
      if (action === 'release') {
        // Drive RIGHT along unobstructed central road -> curve DOWN open right exit road -> through lifted barrier gate!
        waypoints = isQueued
          ? [
              { x: cssW * 0.42, y: laneY },
              { x: exitX, y: laneY },
              { x: exitX, y: gateY },
              { x: exitX, y: cssH + 46 }
            ]
          : [
              { x: bay.x + bay.w * 0.5, y: bay.y + bay.h * 0.5 },
              { x: bay.x + bay.w * 0.5, y: laneY },
              { x: exitX, y: laneY },
              { x: exitX, y: gateY },
              { x: exitX, y: cssH + 46 }
            ];
      } else {
        // Drive straight LEFT along unobstructed central road -> directly into Left Recycling Plant conveyor mouth (zero clipping!)
        waypoints = isQueued
          ? [
              { x: exitX, y: cssH + 28 },
              { x: exitX, y: laneY },
              { x: hopperX, y: hopperY }
            ]
          : [
              { x: bay.x + bay.w * 0.5, y: bay.y + bay.h * 0.5 },
              { x: bay.x + bay.w * 0.5, y: laneY },
              { x: hopperX, y: hopperY }
            ];
      }
      const bayTag = car.bayCode ? `[${car.bayCode}] ` : '';
      return {
        key: car.key,
        vehicle: car.vehicle || 'sedan',
        isQueued,
        action,
        waypoints,
        hopperX,
        hopperY,
        tankX,
        tankY,
        startTime: baseNow + idx * staggerMs,
        duration: singleDur,
        done: false,
        label: carList.length > 1
          ? (action === 'recycle' ? `车队排队回收 (${carList.length} 辆)` : `车队排队放行 (${carList.length} 辆)`)
          : (action === 'recycle' ? `${bayTag}左转入厂 → 压成晶体` : `${bayTag}右转出闸 → 抬杆放行`)
      };
    });

    isAnimating = true;
    root.classList.add('is-cutscene-playing');
    driveAnims = convoy;
    return new Promise((resolve) => {
      const step = (now) => {
        if (!driveAnims.length || !canvasEl || !canvasEl.isConnected) {
          driveAnims = [];
          isAnimating = false;
          root.classList.remove('is-cutscene-playing');
          resolve();
          return;
        }
        let anyRunning = false;
        for (const anim of driveAnims) {
          if (anim.done) continue;
          if (now >= anim.startTime + anim.duration) {
            anim.done = true;
            if (anim.action === 'release') departedKeys.add(anim.key);
          } else {
            anyRunning = true;
          }
        }
        drawParkingCanvas(now);
        if (!anyRunning) {
          driveAnims = [];
          isAnimating = false;
          root.classList.remove('is-cutscene-playing');
          drawParkingCanvas(performance.now());
          resolve();
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function drawParkingCanvas(now = performance.now()) {
    if (!canvasEl || !state?.managed) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(260, Math.round(canvasEl.clientWidth || root.clientWidth || 360));
    const cssH = Math.round(cssW * (768 / 1376)); // Exact 16:9-ish aspect ratio of lot-bg.png!
    canvasEl.style.height = `${cssH}px`;
    if (canvasEl.width !== Math.round(cssW * dpr) || canvasEl.height !== Math.round(cssH * dpr)) {
      canvasEl.width = Math.round(cssW * dpr);
      canvasEl.height = Math.round(cssH * dpr);
    }
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = false;

    // 1. Draw AI-generated pixel art empty lot background
    if (assets?.bgImg) {
      ctx.drawImage(assets.bgImg, 0, 0, cssW, cssH);
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, cssW, cssH);
    }

    const heat = state.heat || 'calm';
    const t = now * 0.001;
    if (heat === 'overheat') {
      ctx.fillStyle = `rgba(239,68,68,${0.08 + 0.04 * Math.sin(t * 5)})`;
      ctx.fillRect(0, 0, cssW, cssH);
    }

    // 2. Compute exact 10 vertical bay boxes (5 top A01-A05, 5 bottom B01-B05) between Left Recycler & Right Exit Road!
    const bayLeft = cssW * LOT_NORM.bayLeft;
    const bayW = (cssW * LOT_NORM.bayTotalW) / FIXED_COLS;
    const topBayY = cssH * LOT_NORM.topBayY;
    const topBayH = cssH * LOT_NORM.topBayH;
    const botBayY = cssH * LOT_NORM.botBayY;
    const botBayH = cssH * LOT_NORM.botBayH;
    const bayH = topBayH;

    const vehicles = Array.isArray(state._vehicles) ? state._vehicles : buildParkedVehicles(state);
    const vehicleByBay = new Map(vehicles.map(v => [v.bayCode, v]));
    const bayRects = [];
    for (let i = 0; i < FIXED_COLS; i++) {
      const code = `A${String(i + 1).padStart(2, '0')}`;
      bayRects.push({ x: bayLeft + i * bayW, y: topBayY, w: bayW, h: topBayH, code, isBottom: false, item: vehicleByBay.get(code) || null });
    }
    for (let i = 0; i < FIXED_COLS; i++) {
      const code = `B${String(i + 1).padStart(2, '0')}`;
      bayRects.push({ x: bayLeft + i * bayW, y: botBayY, w: bayW, h: botBayH, code, isBottom: true, item: vehicleByBay.get(code) || null });
    }

    const gateRect = {
      x: cssW * LOT_NORM.gateRect.x,
      y: cssH * LOT_NORM.gateRect.y,
      w: cssW * LOT_NORM.gateRect.w,
      h: cssH * LOT_NORM.gateRect.h
    };
    const crusherRect = {
      x: cssW * LOT_NORM.crusherRect.x,
      y: cssH * LOT_NORM.crusherRect.y,
      w: cssW * LOT_NORM.crusherRect.w,
      h: cssH * LOT_NORM.crusherRect.h
    };
    lastLayout = { bays: bayRects, width: cssW, height: cssH, gateRect, crusherRect };

    // 3. Draw bay codes, selection highlight & AI transparent vehicle sprites
    for (const bay of bayRects) {
      const isSel = bay.item && bay.item.key === selectedItemKey;
      if (isSel) {
        ctx.fillStyle = 'rgba(250,204,21,0.16)';
        ctx.fillRect(bay.x + 2, bay.y + 2, bay.w - 4, bay.h - 4);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.strokeRect(bay.x + 2, bay.y + 2, bay.w - 4, bay.h - 4);
      }
      ctx.fillStyle = isSel ? '#fde047' : 'rgba(241,245,249,0.88)';
      ctx.font = `bold ${bayW < 76 ? 8.5 : 9.5}px ui-monospace, Menlo, monospace`;
      ctx.fillText(bay.code, bay.x + 5, bay.isBottom ? (bay.y + 11) : (bay.y + bay.h - 4));

      if (!bay.item) continue;
      if (departedKeys.has(bay.item.key)) continue;
      if (dragState && dragState.moved && dragState.item.key === bay.item.key) continue;
      // Hide parked bay car once its convoy slot has started moving (before startTime it stays parked waiting its turn!)
      if (driveAnims.some(a => a.key === bay.item.key && (a.done || now >= a.startTime))) continue;

      if (pendingRecycleKeys.has(bay.item.key)) {
        const cx = bay.x + bay.w / 2;
        const cy = bay.y + bay.h / 2;
        ctx.fillStyle = `rgba(34,211,238,${0.22 + 0.14 * Math.sin(t * 6)})`;
        ctx.fillRect(cx - 24, cy - 9, 48, 18);
        ctx.strokeStyle = 'rgba(103,232,249,0.85)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx - 24, cy - 9, 48, 18);
        ctx.fillStyle = '#67e8f9';
        ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('回收中…', cx, cy + 3);
        ctx.textAlign = 'left';
        continue;
      }

      const vType = VALID_SPRITES.has(bay.item.vehicle) ? bay.item.vehicle : 'sedan';
      const bob = Math.sin(t * (heat === 'overheat' ? 12 : 3.5) + bay.x * 0.04) * 0.6;
      const cx = bay.x + bay.w / 2;
      const cy = bay.y + bay.h / 2 + (bay.isBottom ? -2 : 3) + bob;
      // Vertical parking! Top row faces DOWN toward central lane; bottom row faces UP toward central lane!
      drawAtlasVehicle(ctx, assets, vType, bay.isBottom ? 'up' : 'down', cx, cy, bay.w * 0.86, bay.h * 0.84);
    }

    // 3.4 Draw live articulated pixel barrier arm & traffic light on the RIGHT open exit road!
    const anyReleaseApproaching = driveAnims.some(a => {
      if (a.done || a.action !== 'release' || now < a.startTime) return false;
      const p = (now - a.startTime) / a.duration;
      return p >= 0.35 && p <= 0.98;
    });
    const gateWantOpen = anyReleaseApproaching
      || dragState?.hoverZone === 'gate'
      || (Number(state.total) || vehicles.length) === 0;
    const targetOpen = gateWantOpen ? 1 : 0;
    gateOpenFactor += (targetOpen - gateOpenFactor) * 0.24;
    if (Math.abs(targetOpen - gateOpenFactor) < 0.02) gateOpenFactor = targetOpen;

    {
      const hingeX = cssW * LOT_NORM.gateHingeX;
      const hingeY = cssH * LOT_NORM.gateHingeY;
      const armLen = cssW * LOT_NORM.gateArmLen;
      const armH = Math.max(4, Math.round(cssH * (16 / 768)));
      // Traffic light glow on the AI-drawn bottom-right signal post
      const sigX = cssW * (1320 / 1376);
      const sigW = Math.max(3.5, cssW * (12 / 1376));
      const redY = cssH * (654 / 768);
      const grnY = cssH * (670 / 768);
      ctx.fillStyle = gateWantOpen ? '#1e293b' : '#ef4444';
      ctx.fillRect(sigX, redY, sigW, sigW);
      ctx.fillStyle = gateWantOpen ? '#22c55e' : '#1e293b';
      ctx.fillRect(sigX, grnY, sigW, sigW);

      // Articulated red-and-white barrier arm (hinged at right post, rotates UPWARD clockwise when gateOpenFactor -> 1)
      ctx.save();
      ctx.translate(hingeX, hingeY);
      ctx.rotate(gateOpenFactor * 0.82);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-armLen - 2, -Math.floor(armH / 2) - 1, armLen + 4, armH + 2);
      const segCount = 8;
      const segW = armLen / segCount;
      for (let s = 0; s < segCount; s++) {
        ctx.fillStyle = s % 2 === 0 ? '#ef4444' : '#f8fafc';
        ctx.fillRect(-armLen + s * segW, -Math.floor(armH / 2), Math.ceil(segW), armH);
      }
      ctx.restore();
    }

    // 3.5 Render multi-car staggered convoy (Release: right exit road; Recycle: left recycling plant conveyor!)
    let activeBannerLabel = '';
    let activeBannerAction = 'release';
    for (const anim of driveAnims) {
      if (anim.done || now < anim.startTime) continue;
      const p = Math.min(1, Math.max(0, (now - anim.startTime) / anim.duration));
      activeBannerLabel = anim.label;
      activeBannerAction = anim.action;
      const vType = VALID_SPRITES.has(anim.vehicle) ? anim.vehicle : 'sedan';
      const driveEnd = anim.action === 'recycle' ? 0.56 : 1.0;

      if (p < (anim.action === 'recycle' ? 0.75 : 1.0)) {
        const driveP = p < 0.08 ? 0 : Math.min(1, (p - 0.08) / (driveEnd - 0.08));
        const ease = driveP < 0.5 ? 2 * driveP * driveP : 1 - Math.pow(-2 * driveP + 2, 2) / 2;
        const pos = samplePath(anim.waypoints, ease);

        let carDir;
        if (driveP <= 0.01) {
          carDir = anim.isQueued ? (anim.action === 'recycle' ? 'up' : 'right') : (anim.waypoints[0].y < anim.waypoints[1].y ? 'down' : 'up');
        } else if (Math.abs(pos.dx) >= Math.abs(pos.dy)) {
          carDir = pos.dx >= 0 ? 'right' : 'left';
        } else {
          carDir = pos.dy >= 0 ? 'down' : 'up';
        }

        let squashY = 1;
        let squashX = 1;
        if (anim.action === 'recycle' && p >= 0.56) {
          const cp = Math.min(1, (p - 0.56) / 0.17);
          squashY = Math.max(0.14, 1 - cp * 0.86);
          squashX = 1 + cp * 0.24;
        }

        if (driveP > 0.02 && driveP < 0.98) {
          for (let k = 0; k < 3; k++) {
            const puff = (p * 6 + k * 0.33) % 1;
            const ex = pos.x - pos.dx * (18 + puff * 14);
            const ey = pos.y - pos.dy * (18 + puff * 14);
            ctx.fillStyle = `rgba(226,232,240,${(1 - puff) * 0.58})`;
            ctx.fillRect(Math.round(ex - 2), Math.round(ey - 2), 4, 4);
          }
        }

        drawAtlasVehicle(ctx, assets, vType, carDir, pos.x, pos.y, bayW * 0.92, bayH * 0.84, {
          squashX,
          squashY,
          headlights: p < 0.18 || driveP > 0.04
        });
      }

      // Live in-scene Hydraulic Smash at LEFT conveyor mouth + Crystal arc into roof cyan tank!
      if (anim.action === 'recycle' && p >= 0.54) {
        const hx = anim.hopperX;
        const hy = anim.hopperY;
        if (p < 0.78) {
          const hp = Math.min(1, (p - 0.54) / 0.15);
          const retract = p > 0.70 ? (p - 0.70) / 0.08 : 0;
          const pressDrop = (1 - retract) * hp;
          const headY = hy - 54 + pressDrop * 44;
          ctx.fillStyle = '#64748b';
          ctx.fillRect(Math.round(hx - 4), 0, 8, Math.max(0, Math.round(headY)));
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(Math.round(hx - 1), 0, 2, Math.max(0, Math.round(headY)));
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(Math.round(hx - 18), Math.round(headY), 36, 12);
          for (let sx = 0; sx < 32; sx += 8) {
            ctx.fillStyle = (sx / 8) % 2 === 0 ? '#facc15' : '#1e293b';
            ctx.fillRect(Math.round(hx - 16 + sx), Math.round(headY + 2), 6, 8);
          }
          if (p >= 0.63) {
            const sp = (p - 0.63) / 0.15;
            ctx.strokeStyle = `rgba(253,224,71,${Math.max(0, 1 - sp)})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(hx, hy + 2, 10 + sp * 30, 5 + sp * 14, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        if (p >= 0.72) {
          const cp = Math.min(1, (p - 0.72) / 0.22);
          const cx = hx + (anim.tankX - hx) * cp;
          const cy = hy + (anim.tankY - hy) * cp - Math.sin(cp * Math.PI) * 28;
          if (cp < 0.96) {
            ctx.fillStyle = 'rgba(34,211,238,0.42)';
            ctx.beginPath();
            ctx.arc(cx, cy, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#67e8f9';
            ctx.fillRect(Math.round(cx - 4), Math.round(cy - 4), 8, 8);
            ctx.fillStyle = '#ecfeff';
            ctx.fillRect(Math.round(cx - 2), Math.round(cy - 2), 4, 4);
          }
          if (cp > 0.72) {
            const fp = (p - 0.86) / 0.14;
            ctx.fillStyle = `rgba(103,232,249,${Math.max(0, 0.75 - fp * 0.75)})`;
            ctx.beginPath();
            ctx.arc(anim.tankX, anim.tankY, 15 + fp * 14, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#67e8f9';
            ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('+1 知识晶体', anim.tankX + 8, anim.tankY - 12 - Math.max(0, fp) * 14);
            ctx.textAlign = 'left';
          }
        }
      }
    }
    if (activeBannerLabel) {
      ctx.fillStyle = 'rgba(11,15,25,0.86)';
      const pillW = 152;
      ctx.fillRect(cssW - pillW - 8, 8, pillW, 18);
      ctx.strokeStyle = activeBannerAction === 'recycle' ? '#f59e0b' : '#2dd4bf';
      ctx.lineWidth = 1;
      ctx.strokeRect(cssW - pillW - 8, 8, pillW, 18);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(activeBannerLabel, cssW - pillW / 2 - 8, 20.5);
      ctx.textAlign = 'left';
    }

    // 4. Interactive drop zones & floating car when dragging
    if (dragState && dragState.moved) {
      const drawDropZone = (r, active, label, activeFill, activeStroke, idleStroke) => {
        ctx.fillStyle = active ? activeFill : 'rgba(15,23,42,0.45)';
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = active ? activeStroke : idleStroke;
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, r.x + r.w / 2, r.y + 14);
        ctx.textAlign = 'left';
      };
      drawDropZone(gateRect, dragState.hoverZone === 'gate', '松手放行', 'rgba(34,197,94,0.35)', '#4ade80', '#94a3b8');
      drawDropZone(crusherRect, dragState.hoverZone === 'crusher', '松手回收', 'rgba(251,146,60,0.38)', '#fb923c', '#38bdf8');

      const vType = VALID_SPRITES.has(dragState.item.vehicle) ? dragState.item.vehicle : 'sedan';
      const spImg = assets?.spriteMap?.[vType] || assets?.spriteMap?.sedan;
      if (spImg) {
        const sc = Math.min(72 / spImg.naturalWidth, 44 / spImg.naturalHeight);
        const dw = Math.round(spImg.naturalWidth * sc);
        const dh = Math.round(spImg.naturalHeight * sc);
        const vx = Math.round(dragState.x - dw / 2);
        const vy = Math.round(dragState.y - dh / 2);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(dragState.x, vy + dh + 5, dw * 0.42, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(spImg, vx, vy, dw, dh);
      }
    }

    ctx.restore();
  }

  function computeRenderSig() {
    if (!state || !state.managed) return `unmanaged:${currentCwd}`;
    const inboxSig = (state.inboxItems || []).map(f => `${f.name}:${f.size}:${f.mtime || 0}:${f.vehicle}`).join('|');
    const chatSig = (state.archivedChats || []).map(c => `${c.id}:${c.updatedAt || 0}:${c.title}:${c.vehicle}:${c.curatedAction || ''}:${c.curatedNote || ''}:${c.curatedReason || ''}:${c.curatedTarget || ''}`).join('|');
    const job = tidyJobs.get(currentCwd);
    const jobSig = job ? `${job.chatId}:${job.status}:${job.snapshotKeys?.size || 0}` : '';
    const recSig = pendingRecycleKeys.size ? [...pendingRecycleKeys].sort().join(',') : '';
    return [
      currentCwd,
      state.heat || 'calm',
      state.total || 0,
      inboxSig,
      chatSig,
      jobSig,
      tidiedProjects.has(currentCwd) ? 1 : 0,
      confirmReleaseKey,
      recSig
    ].join('::');
  }

  async function refresh(force = true) {
    if (!currentCwd) {
      state = null;
      lastRenderedSig = '';
      render();
      return;
    }
    const targetCwd = currentCwd;
    if (!force && inFlightPromise && inFlightCwd === targetCwd) {
      return inFlightPromise;
    }
    const run = (async () => {
      try {
        const res = await (await api(`parking/state?cwd=${encodeURIComponent(targetCwd)}`)).json();
        if (currentCwd !== targetCwd) return;
        lastFetchedAt = Date.now();
        if (res && res.managed) res._vehicles = buildParkedVehicles(res);
        state = res;
        const aliveChatKeys = new Set((res?.archivedChats || []).map(c => `chat:${c.id}`));
        const aliveAllKeys = new Set((res?._vehicles || []).map(v => v.key));
        for (const k of Array.from(pendingRecycleKeys)) {
          if (!aliveChatKeys.has(k)) pendingRecycleKeys.delete(k);
        }
        for (const k of Array.from(departedKeys)) {
          if (!aliveAllKeys.has(k)) departedKeys.delete(k);
        }
        onStateChange?.(res);
      } catch (err) {
        if (currentCwd !== targetCwd) return;
        status?.(err.message || '读取停车场状态失败', true);
      } finally {
        if (currentCwd === targetCwd) {
          const nextSig = computeRenderSig();
          if (nextSig !== lastRenderedSig || !root.childElementCount) {
            render();
          } else if (canvasEl) {
            drawParkingCanvas(performance.now());
          }
        }
      }
    })();
    inFlightCwd = targetCwd;
    inFlightPromise = run;
    try {
      await run;
    } finally {
      if (inFlightPromise === run) {
        inFlightPromise = null;
        inFlightCwd = '';
      }
    }
  }

  async function moveInboxItem(name, bucket) {
    if (!currentCwd || !name || isAnimating) return;
    const key = `file:${name}`;
    try {
      const car = (state?._vehicles || []).find(v => v.key === key) || { key, vehicle: 'van' };
      await playLiveConvoy('recycle', [car]);
      departedKeys.add(key);
      drawParkingCanvas(performance.now());
      await api('parking/file-bucket', { cwd: currentCwd, name, bucket });
      const label = bucket === 'docs' ? '正式文档' : bucket === 'assets' ? '正式素材' : '冷归档';
      status?.(`已将「${name}」收进${label}`, false);
      await refresh(true);
    } catch (err) {
      departedKeys.delete(key);
      drawParkingCanvas(performance.now());
      status?.(err.message || '归位失败', true);
    }
  }

  async function dismissChats(opts) {
    if (!currentCwd || isAnimating) return;
    const allVehicles = state?._vehicles || [];
    const targetCars = opts.all
      ? allVehicles.filter(v => v.kind === 'chat')
      : Array.isArray(opts.chatIds)
        ? opts.chatIds.map(id => allVehicles.find(v => v.key === `chat:${id}`) || { key: `chat:${id}`, vehicle: 'sedan' })
        : (opts.car ? [opts.car] : []);
    const hideKeys = targetCars.map(v => v.key);
    try {
      if (targetCars.length) await playLiveConvoy('release', targetCars);
      for (const k of hideKeys) departedKeys.add(k);
      if (selectedItemKey && hideKeys.includes(selectedItemKey)) selectedItemKey = '';
      drawParkingCanvas(performance.now());
      const { car: _omit, ...apiOpts } = opts;
      const res = await (await api('parking/dismiss-chats', { cwd: currentCwd, ...apiOpts })).json();
      status?.(opts.all ? `已放行 ${res.count || 0} 条归档对话，停车场已降温` : `已放行 ${res.count || targetCars.length} 条归档对话`, false);
      await refresh(true);
    } catch (err) {
      for (const k of hideKeys) departedKeys.delete(k);
      drawParkingCanvas(performance.now());
      status?.(err.message || '操作失败', true);
    }
  }

  async function triggerRecycleChat(car, bayCode) {
    if (!car?.id || isAnimating) return;
    let recheck = false;
    if (car.curatedAction === 'release') {
      const ok = window.confirm(
        `AI 检测「${car.title}」没有可回收的新规则或已过时，直接点「放行」即可。\n\n如果你觉得里面还有漏掉的干货，点「确定」会让后台 AI 重点复核深挖一次（若确实没有则只消号，绝不硬编写入）；点「取消」改点放行。`
      );
      if (!ok) return;
      recheck = true;
    }
    const carRef = (state?._vehicles || []).find(v => v.key === `chat:${car.id}`) || { key: `chat:${car.id}`, bayCode, vehicle: car.vehicle || 'sedan' };
    await playLiveConvoy('recycle', [carRef]);
    pendingRecycleKeys.add(`chat:${car.id}`);
    render();
    try {
      await api('parking/recycle-chat', {
        cwd: currentCwd,
        chatId: car.id,
        title: car.title || '归档对话',
        bayCode,
        recheck
      });
      status?.(`「${car.title}」已在后台静默回收提炼，完成后自动消号`, false);
    } catch (err) {
      pendingRecycleKeys.delete(`chat:${car.id}`);
      render();
      status?.(err?.message || '启动后台回收失败', true);
    }
  }

  async function unarchiveReviewChat(car) {
    if (!currentCwd || !car?.id || isAnimating) return;
    try {
      await api('parking/unarchive-chat', { cwd: currentCwd, chatId: car.id });
      status?.(`已将「${car.title}」退回活跃对话列表，可直接继续拍板`, false);
      await refresh(true);
      onOpenChat?.(car.id);
    } catch (err) {
      status?.(err?.message || '退回失败', true);
    }
  }

  async function batchRecycleChats(targetCars) {
    if (!currentCwd || isAnimating || !Array.isArray(targetCars) || !targetCars.length) return;
    const allVehicles = state?._vehicles || [];
    const convoyCars = targetCars.map(c => allVehicles.find(v => v.key === `chat:${c.id}`) || { key: `chat:${c.id}`, bayCode: c.bayCode, vehicle: c.vehicle || 'sedan' });
    await playLiveConvoy('recycle', convoyCars);
    for (const c of targetCars) pendingRecycleKeys.add(`chat:${c.id}`);
    render();
    let started = 0;
    for (const c of targetCars) {
      try {
        await api('parking/recycle-chat', {
          cwd: currentCwd,
          chatId: c.id,
          title: c.title || '归档对话',
          bayCode: c.bayCode || '',
          recheck: c.curatedAction === 'release'
        });
        started++;
      } catch {
        pendingRecycleKeys.delete(`chat:${c.id}`);
      }
    }
    render();
    status?.(`已启动 ${started} 条对话的后台静默回收，完成后自动消号`, false);
  }

  // Floating plain-language reason popover (mounted inside root so it stays crisp and never clips!)
  let reasonPopoverEl = null;
  function showReasonPopover(anchorEl, titleText, reasonText) {
    if (!reasonText || !anchorEl) return;
    hideReasonPopover();
    const pop = domEl('div', 'pk-reason-popover');
    pop.append(
      domEl('div', 'pk-reason-pop-title', titleText),
      domEl('div', 'pk-reason-pop-body', reasonText)
    );
    root.append(pop);
    reasonPopoverEl = pop;
    const rootRect = root.getBoundingClientRect();
    const aRect = anchorEl.getBoundingClientRect();
    const popW = Math.min(268, Math.max(200, rootRect.width - 24));
    pop.style.width = `${popW}px`;
    const popH = pop.offsetHeight || 84;
    let left = aRect.right - rootRect.left - popW;
    if (left < 10) left = 10;
    if (left + popW > rootRect.width - 10) left = Math.max(10, rootRect.width - popW - 10);
    let top = aRect.top - rootRect.top - popH - 8;
    if (top < 8) top = aRect.bottom - rootRect.top + 8;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }
  function hideReasonPopover() {
    if (reasonPopoverEl) {
      reasonPopoverEl.remove();
      reasonPopoverEl = null;
    }
  }
  function render() {
    const prevBodyScroll = root.querySelector('.pk-body')?.scrollTop || 0;
    hideReasonPopover();
    lastRenderedSig = computeRenderSig();
    root.replaceChildren();
    canvasEl = null;

    if (!state || !state.managed) {
      stopLoop();
      const empty = domEl('div', 'pk-empty-state');
      empty.append(
        createVehicleSprite('sedan', 'calm', { size: 'lg', tintByHeat: false }),
        domEl('div', 'pk-empty-title', '当前不在项目文件夹内'),
        domEl('div', 'pk-empty-sub', '打开任意项目或子文件夹后，此处将显示专属像素风停车场')
      );
      root.append(empty);
      return;
    }

    const heat = state.heat || 'calm';
    const total = Number(state.total) || 0;
    const inboxItems = Array.isArray(state.inboxItems) ? state.inboxItems : [];
    const archivedChats = Array.isArray(state.archivedChats) ? state.archivedChats : [];
    const heatText = heat === 'overheat' ? '红温冒烟' : heat === 'hot' ? '偏热' : heat === 'warm' ? '微温' : '冷静';

    const parkedVehicles = buildParkedVehicles(state);
    const bayCodeByKey = new Map(parkedVehicles.map(v => [v.key, v.bayCode]));
    state._vehicles = parkedVehicles;

    // 1. Header
    const head = domEl('div', 'pk-head');
    const headLeft = domEl('div', 'pk-head-left');
    headLeft.append(
      domEl('span', 'pk-head-title', `${state.title || currentTitle} · 像素停车场`),
      domEl('span', `pk-heat-badge is-heat-${heat}`, `${heatText} · ${total}`)
    );
    const headActions = domEl('div', 'pk-head-actions');
    const job = tidyJobs.get(currentCwd) || null;
    const isTidyRunning = job?.status === 'running';
    const isTidyDone = job?.status === 'done' || tidiedProjects.has(currentCwd);

    if (archivedChats.length > 0) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'icon-btn';
      moreBtn.title = '更多操作（含全部放行）';
      moreBtn.append(icon('more-horiz', { size: 14 }));
      moreBtn.onclick = async () => {
        if (isAnimating) return;
        const ok = window.confirm(
          `确认「全部放行」当前 ${archivedChats.length} 条已归档对话？\n\n放行会直接移出复盘队列，不会提炼或写入任何规则。建议优先点击底部蓝色「AI 一次性全部整理」。`
        );
        if (!ok) return;
        moreBtn.disabled = true;
        try { await dismissChats({ all: true }); } finally { moreBtn.disabled = false; }
      };
      headActions.append(moreBtn);
    }

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'icon-btn';
    refreshBtn.title = '刷新停车场状态';
    refreshBtn.append(icon('refresh-outline', { size: 14 }));
    refreshBtn.onclick = () => void refresh(true);
    headActions.append(refreshBtn);
    head.append(headLeft, headActions);
    root.append(head);

    // 1.5 Live AI Tidy Status Banner (versioned snapKey so continued chats with newer updatedAt count as new cars!)
    const currentSnapKeys = parkedVehicles.map(v => v.snapKey || v.key);
    const newCarVehicles = job?.snapshotKeys
      ? parkedVehicles.filter(v => !job.snapshotKeys.has(v.snapKey || v.key) && !job.snapshotKeys.has(v.key))
      : [];
    const newCarKeys = newCarVehicles.map(v => v.key);
    if (job) {
      const banner = domEl('div', `pk-tidy-banner is-${job.status}`);
      const bText = domEl('span', 'pk-tidy-banner-text',
        isTidyRunning ? 'AI 正在整理当前停车场…'
          : job.status === 'error' ? '上次整理中断，请查看对话'
            : newCarKeys.length > 0 ? `上次整理已完成 · 新进了 ${newCarKeys.length} 辆车`
              : 'AI 整理已完成，可看卡片提炼结果后放行或回收'
      );
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'pk-px-btn';
      viewBtn.textContent = isTidyRunning ? '查看进度' : '查看对话';
      viewBtn.onclick = () => onOpenChat?.(job.chatId);
      banner.append(bText, viewBtn);
      root.append(banner);
    }

    // 2. Game-Engine Stage: AI Lot Background + Transparent Vehicle Sprites + Sequence Cutscene Overlay
    const stage = domEl('div', `pk-lot-stage is-heat-${heat}`);
    const cv = document.createElement('canvas');
    cv.className = 'pk-lot-canvas';
    cv.style.width = '100%';
    cv.style.display = 'block';
    const inRect = (x, y, r) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

    function clearSelection() {
      if (!selectedItemKey) return;
      selectedItemKey = '';
      for (const el of root.querySelectorAll('.pk-card.is-selected')) el.classList.remove('is-selected');
      drawParkingCanvas(performance.now());
    }

    cv.onpointerdown = (e) => {
      if (isAnimating) return;
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = lastLayout.bays.find(b => b.item && !departedKeys.has(b.item.key) && !pendingRecycleKeys.has(b.item.key) && mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
      if (!hit?.item) {
        clearSelection();
        return;
      }
      dragState = { item: hit.item, bay: hit, x: mx, y: my, startX: mx, startY: my, moved: false, hoverZone: '' };
      cv.setPointerCapture?.(e.pointerId);
      startLoop();
    };
    cv.onpointermove = (e) => {
      if (isAnimating) return;
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (dragState) {
        dragState.x = mx;
        dragState.y = my;
        if (!dragState.moved && Math.hypot(mx - dragState.startX, my - dragState.startY) > 6) {
          dragState.moved = true;
        }
        dragState.hoverZone = inRect(mx, my, lastLayout.gateRect)
          ? 'gate'
          : inRect(mx, my, lastLayout.crusherRect)
            ? 'crusher'
            : '';
        cv.style.cursor = 'grabbing';
        return;
      }
      const hit = lastLayout.bays.find(b => b.item && mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
      cv.style.cursor = hit ? 'grab' : 'default';
      cv.title = hit ? `[${hit.code}] ${hit.item.title}（点击定位卡片 · 按住拖到出口放行 / 拖进回收厂拆解）` : '';
    };
    cv.onpointerup = async (e) => {
      if (!dragState) return;
      const ds = dragState;
      dragState = null;
      cv.releasePointerCapture?.(e.pointerId);
      cv.style.cursor = 'default';
      if (!ds.moved) {
        if (selectedItemKey === ds.item.key) {
          clearSelection();
          return;
        }
        selectedItemKey = ds.item.key;
        for (const el of root.querySelectorAll('.pk-card.is-selected')) el.classList.remove('is-selected');
        const card = root.querySelector(`.pk-card[data-key="${CSS.escape(ds.item.key)}"]`);
        if (card) {
          card.classList.add('is-selected');
          card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        drawParkingCanvas(performance.now());
        return;
      }
      if (ds.hoverZone === 'gate' && ds.item.kind === 'chat') {
        await dismissChats({ chatIds: [ds.item.id] });
      } else if (ds.hoverZone === 'crusher' && ds.item.kind === 'chat') {
        const chatObj = archivedChats.find(x => x.id === ds.item.id) || ds.item;
        await triggerRecycleChat(chatObj, ds.bay.code);
      } else if (ds.hoverZone === 'crusher' && ds.item.kind === 'file') {
        await moveInboxItem(ds.item.title, 'docs');
      }
      drawParkingCanvas(performance.now());
    };

    stage.append(cv);
    canvasEl = cv;
    const queuedCount = parkedVehicles.filter(v => String(v.bayCode || '').startsWith('Q')).length;
    if (queuedCount > 0) {
      stage.append(domEl('div', 'pk-lot-overflow', `入口外排队 ${queuedCount} 辆（固定 10 车位，清空后依次入场）`));
    }
    root.append(stage);
    drawParkingCanvas(performance.now());
    if (visible) startLoop();

    // 3. Action Cards (click blank space in body to clear yellow selection!)
    const body = domEl('div', 'pk-body');
    body.onclick = (e) => {
      if (e.target === body) clearSelection();
    };
    if (total === 0) {
      const clean = domEl('div', 'pk-all-clear');
      clean.append(
        domEl('div', 'pk-all-clear-title', '停车场已清空，冷静运转中'),
        domEl('div', 'pk-all-clear-sub', '以后杂物放进 _inbox/，或归档对话后，小车会自动停进车位等你放行或回收。')
      );
      body.append(clean);
    }

    if (inboxItems.length) {
      const sec = domEl('div', 'pk-section');
      sec.append(domEl('div', 'pk-section-title', `待归位文件 (${inboxItems.length})`));
      for (const item of inboxItems) {
        const bayCode = bayCodeByKey.get(`file:${item.name}`) || '--';
        const row = domEl('div', 'pk-card' + (`file:${item.name}` === selectedItemKey ? ' is-selected' : ''));
        row.dataset.key = `file:${item.name}`;
        const info = domEl('div', 'pk-card-info');
        info.append(
          domEl('span', 'pk-card-bay', bayCode),
          createVehicleSprite(item.vehicle, 'calm', { size: 'xs' }),
          domEl('div', 'pk-card-text', '')
        );
        info.lastChild.append(domEl('div', 'pk-card-name', item.name));
        const actions = domEl('div', 'pk-card-actions');
        for (const [bucket, label] of [['docs', '文档'], ['assets', '素材'], ['archive', '冷归档']]) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pk-px-btn';
          btn.textContent = label;
          btn.onclick = async () => {
            btn.disabled = true;
            try { await moveInboxItem(item.name, bucket); } finally { btn.disabled = false; }
          };
          actions.append(btn);
        }
        row.append(info, actions);
        sec.append(row);
      }
      body.append(sec);
    }

    if (archivedChats.length) {
      const sec = domEl('div', 'pk-section');
      sec.append(domEl('div', 'pk-section-title', `待处理车辆 (${archivedChats.length})`));
      for (const c of archivedChats) {
        const bayCode = bayCodeByKey.get(`chat:${c.id}`) || '--';
        const recAction = c.curatedAction === 'recycle' || c.curatedAction === 'release' || c.curatedAction === 'review' ? c.curatedAction : '';
        const recClass = recAction ? ` is-rec-${recAction}` : '';
        const row = domEl('div', `pk-card is-chat-card${recClass}` + (`chat:${c.id}` === selectedItemKey ? ' is-selected' : ''));
        row.dataset.key = `chat:${c.id}`;
        const topLine = domEl('div', 'pk-card-top');
        const info = domEl('div', 'pk-card-info');
        info.append(
          domEl('span', 'pk-card-bay', bayCode),
          createVehicleSprite(c.vehicle, heat, { size: 'xs' })
        );
        const textBox = domEl('div', 'pk-card-text');
        const titleBtn = document.createElement('button');
        titleBtn.type = 'button';
        titleBtn.className = 'pk-card-name is-link';
        titleBtn.textContent = c.title;
        titleBtn.title = `车位 ${bayCode} · 点击打开查看原对话`;
        titleBtn.onclick = () => onOpenChat?.(c.id);
        textBox.append(titleBtn);
        info.append(textBox);

        const actions = domEl('div', 'pk-card-actions');
        const passBtn = document.createElement('button');
        passBtn.type = 'button';
        const isConfirming = confirmReleaseKey === c.id;
        passBtn.className = isConfirming
          ? 'pk-px-btn is-confirm-danger'
          : recAction === 'release'
            ? 'pk-px-btn is-rec-release-btn'
            : 'pk-px-btn is-muted';
        passBtn.textContent = isConfirming ? '确认放行?' : '放行';
        passBtn.title = recAction === 'release'
          ? 'AI 建议直接放行（无有效可回收内容或已过时，仍需二次确认防误点）'
          : '不提炼任何规则，直接放行驶离（需点两次确认，防止误清）';
        passBtn.onclick = async () => {
          if (isAnimating) return;
          if (confirmReleaseKey !== c.id) {
            confirmReleaseKey = c.id;
            clearTimeout(confirmReleaseTimer);
            confirmReleaseTimer = setTimeout(() => {
              if (confirmReleaseKey === c.id) {
                confirmReleaseKey = '';
                render();
              }
            }, 3200);
            render();
            return;
          }
          confirmReleaseKey = '';
          clearTimeout(confirmReleaseTimer);
          passBtn.disabled = true;
          try { await dismissChats({ chatIds: [c.id] }); } finally { passBtn.disabled = false; }
        };

        const isRecycling = pendingRecycleKeys.has(`chat:${c.id}`);
        const recycleBtn = document.createElement('button');
        recycleBtn.type = 'button';
        recycleBtn.className = recAction === 'recycle'
          ? 'pk-px-btn is-recycle is-rec-recycle-btn'
          : recAction === 'release'
            ? 'pk-px-btn is-muted'
            : 'pk-px-btn is-recycle';
        recycleBtn.textContent = isRecycling ? '回收提炼中…' : '回收';
        const reasonDetail = String(c.curatedReason || c.curatedNote || '').trim();
        if (reasonDetail && (recAction === 'recycle' || recAction === 'review')) {
          recycleBtn.onmouseenter = () => showReasonPopover(
            recycleBtn,
            recAction === 'review' ? '为什么需要你拍板？' : '为什么要回收这条？',
            reasonDetail
          );
          recycleBtn.onmouseleave = () => hideReasonPopover();
        } else {
          recycleBtn.title = recAction === 'release'
            ? 'AI 判定无有效内容；如坚持点击回收将提示并让后台 AI 重新复核一次'
            : '采纳并后台静默拆解入库';
        }
        if (isRecycling) {
          passBtn.disabled = true;
          recycleBtn.disabled = true;
        }
        recycleBtn.onclick = async () => {
          hideReasonPopover();
          if (isAnimating) return;
          recycleBtn.disabled = true;
          passBtn.disabled = true;
          try {
            await triggerRecycleChat(c, bayCode);
          } finally {
            if (!pendingRecycleKeys.has(`chat:${c.id}`)) {
              recycleBtn.disabled = false;
              passBtn.disabled = false;
            }
          }
        };
        if (recAction === 'review') {
          const backBtn = document.createElement('button');
          backBtn.type = 'button';
          backBtn.className = 'pk-px-btn is-review-back';
          backBtn.textContent = '退回';
          backBtn.title = '取消归档并退回活跃对话列表，方便你亲自继续聊或拍板';
          backBtn.onclick = async () => {
            hideReasonPopover();
            backBtn.disabled = true;
            try { await unarchiveReviewChat(c); } finally { backBtn.disabled = false; }
          };
          actions.append(backBtn, passBtn, recycleBtn);
        } else {
          actions.append(passBtn, recycleBtn);
        }
        topLine.append(info, actions);
        row.append(topLine);

        if (recAction || c.curatedNote) {
          const summaryBox = domEl('div', 'pk-card-summary');
          if (recAction) {
            const pillLabel = recAction === 'recycle' ? '建议回收' : recAction === 'release' ? '建议放行' : '需拍板';
            summaryBox.append(domEl('span', `pk-rec-pill is-${recAction}`, pillLabel));
          }
          const tagPrefix = c.curatedTarget ? `[拟入 ${c.curatedTarget}] ` : '';
          const noteText = c.curatedNote || (recAction === 'release' ? '无新增有效规则或已过时，可直接放行' : '');
          if (noteText) summaryBox.append(document.createTextNode(`${tagPrefix}${noteText}`));
          row.append(summaryBox);
        }
        sec.append(row);
      }
      body.append(sec);
    }
    root.append(body);
    if (prevBodyScroll > 0) body.scrollTop = prevBodyScroll;

    // 4. Footer: Primary blue AI CTA + One-Click Release & One-Click Recycle bar!
    const footer = domEl('div', 'pk-footer');
    const aiAllBtn = document.createElement('button');
    aiAllBtn.type = 'button';
    aiAllBtn.className = 'pk-px-btn is-ai pk-footer-btn';
    if (isTidyRunning) {
      aiAllBtn.disabled = true;
      aiAllBtn.textContent = 'AI 正在整理中…';
    } else if (isTidyDone && newCarKeys.length > 0) {
      aiAllBtn.textContent = `仅整理新车 (${newCarKeys.length})`;
      aiAllBtn.onclick = () => {
        onStartAiTidy?.(currentCwd, state.title || currentTitle, { onlyNew: true, cars: newCarVehicles, snapshotKeys: new Set(currentSnapKeys) });
      };
    } else {
      aiAllBtn.textContent = 'AI 一次性全部整理';
      aiAllBtn.onclick = () => {
        onStartAiTidy?.(currentCwd, state.title || currentTitle, { onlyNew: false, cars: parkedVehicles, snapshotKeys: new Set(currentSnapKeys) });
      };
    }
    footer.append(aiAllBtn);

    if (archivedChats.length > 0) {
      const batchRow = domEl('div', 'pk-footer-batch');
      const recReleaseCars = archivedChats.filter(c => c.curatedAction === 'release');
      const recRecycleCars = archivedChats.filter(c => c.curatedAction === 'recycle' && !pendingRecycleKeys.has(`chat:${c.id}`));

      const batchReleaseBtn = document.createElement('button');
      batchReleaseBtn.type = 'button';
      batchReleaseBtn.className = recReleaseCars.length > 0 ? 'pk-px-btn is-rec-release-btn pk-footer-sub-btn' : 'pk-px-btn is-muted pk-footer-sub-btn';
      batchReleaseBtn.textContent = recReleaseCars.length > 0 ? `一键放行建议项 (${recReleaseCars.length})` : `一键放行 (${archivedChats.length})`;
      batchReleaseBtn.onclick = async () => {
        if (isAnimating) return;
        const targets = recReleaseCars.length > 0 ? recReleaseCars : archivedChats;
        const msg = recReleaseCars.length > 0
          ? `确认一键放行 AI 标为「建议放行」的 ${targets.length} 辆车？（不会触碰需要回收或拍板的车）`
          : `确认一键放行当前全部 ${targets.length} 辆已归档对话？放行不会提炼任何规则。`;
        if (!window.confirm(msg)) return;
        batchReleaseBtn.disabled = true;
        try {
          if (recReleaseCars.length > 0) {
            await dismissChats({ chatIds: targets.map(x => x.id), car: (state?._vehicles || []).find(v => v.key === `chat:${targets[0].id}`) });
          } else {
            await dismissChats({ all: true });
          }
        } finally {
          batchReleaseBtn.disabled = false;
        }
      };

      const batchRecycleBtn = document.createElement('button');
      batchRecycleBtn.type = 'button';
      batchRecycleBtn.className = recRecycleCars.length > 0 ? 'pk-px-btn is-recycle is-rec-recycle-btn pk-footer-sub-btn' : 'pk-px-btn is-recycle pk-footer-sub-btn';
      const fallbackRecyclePool = archivedChats.filter(c => !pendingRecycleKeys.has(`chat:${c.id}`));
      batchRecycleBtn.textContent = recRecycleCars.length > 0 ? `一键回收建议项 (${recRecycleCars.length})` : `一键回收 (${fallbackRecyclePool.length})`;
      batchRecycleBtn.disabled = fallbackRecyclePool.length === 0;
      batchRecycleBtn.onclick = async () => {
        if (isAnimating) return;
        const targets = recRecycleCars.length > 0 ? recRecycleCars : fallbackRecyclePool;
        if (!targets.length) return;
        const msg = recRecycleCars.length > 0
          ? `确认一键后台静默回收 AI 标为「建议回收」的 ${targets.length} 辆车？（不弹新对话，后台提炼完自动消号）`
          : `确认一键后台静默回收当前全部 ${targets.length} 辆车？（不弹新对话，后台逐条核查提炼，无干货的直接消号）`;
        if (!window.confirm(msg)) return;
        batchRecycleBtn.disabled = true;
        try {
          await batchRecycleChats(targets.map(c => ({ ...c, bayCode: bayCodeByKey.get(`chat:${c.id}`) || '' })));
        } finally {
          batchRecycleBtn.disabled = false;
        }
      };

      batchRow.append(batchReleaseBtn, batchRecycleBtn);
      footer.append(batchRow);
    }
    root.append(footer);
  }

  return {
    setProject(cwd, title = '') {
      const nextCwd = cwd || '';
      const changed = currentCwd !== nextCwd;
      currentCwd = nextCwd;
      currentTitle = title || '';
      if (changed) {
        state = null;
        lastFetchedAt = 0;
        lastRenderedSig = '';
        void refresh(true);
      } else if (visible && Date.now() - lastFetchedAt > 1500) {
        void refresh(false);
      }
    },
    setVisible(v) {
      const next = !!v;
      if (visible === next) return;
      visible = next;
      if (visible) {
        if (canvasEl && state?.managed) drawParkingCanvas(performance.now());
        startLoop();
        if (!state || !root.childElementCount || Date.now() - lastFetchedAt > 1500) {
          void refresh(false);
        }
      } else {
        stopLoop();
      }
    },
    markTidyStarted(cwd, chatId, snapshotKeys) {
      if (!cwd || !chatId) return;
      tidyJobs.set(cwd, {
        chatId,
        status: 'running',
        snapshotKeys: snapshotKeys instanceof Set ? snapshotKeys : new Set()
      });
      if (cwd === currentCwd) render();
    },
    notifyChatTurnDone(chatId, hasError = false) {
      let handled = false;
      if (pendingRecycleKeys.has(`chat:${chatId}`)) {
        pendingRecycleKeys.delete(`chat:${chatId}`);
        handled = true;
      }
      let matchedCwd = '';
      for (const [cwd, job] of tidyJobs.entries()) {
        if (job.chatId === chatId) {
          job.status = hasError ? 'error' : 'done';
          if (!hasError) tidiedProjects.add(cwd);
          matchedCwd = cwd;
          handled = true;
          break;
        }
      }
      if (hasError && matchedCwd) pendingRecycleKeys.clear();
      if (!handled) return false;
      if (!matchedCwd || matchedCwd === currentCwd) void refresh(true);
      return true;
    },
    refresh: () => refresh(true),
    playLiveConvoy
  };
}
