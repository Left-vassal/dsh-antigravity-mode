/* ==========================================================================
   序列播放器 · Sequence Player
   用 AI 生成的逐帧图播放动画，不在代码里画任何像素。
   API：createSequencePlayer({ container, manifest, basePath })
        .play(name) → Promise    .stop()    .setFps(n)    .frames(name)
   ========================================================================== */

export function createSequencePlayer({ container, manifest, basePath = './' }) {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = 'auto';
  canvas.style.height = '100%';
  canvas.style.maxWidth = '100%';
  canvas.style.imageRendering = 'pixelated';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const cache = new Map();   // name -> Image[]
  let raf = 0;
  let timer = 0;
  let playing = null;        // { name, index, startedAt }
  let fps = manifest.fps || 12;
  let onFrame = null;
  let resolvePending = null;

  function resolve(path) {
    return new URL(path, new URL(basePath, document.baseURI)).href;
  }

  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('帧加载失败：' + src));
      img.src = src;
    });
  }

  async function preload(name) {
    if (cache.has(name)) return cache.get(name);
    const seq = manifest.sequences[name];
    if (!seq) throw new Error('未定义的序列：' + name);
    const imgs = await Promise.all(seq.frames.map(f => loadImage(resolve(f))));
    cache.set(name, imgs);
    return imgs;
  }

  function sizeTo(img) {
    if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
    }
  }

  function drawIndex(imgs, index) {
    const img = imgs[index];
    if (!img) return;
    sizeTo(img);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
  }

  function tick(now) {
    if (!playing) return;
    const { imgs, index } = playing;
    const elapsed = now - playing.startedAt;
    const step = 1000 / fps;
    const next = Math.min(imgs.length - 1, Math.floor(elapsed / step));
    if (next !== index) {
      playing.index = next;
      drawIndex(imgs, next);
      onFrame && onFrame(next, imgs.length);
    }
    if (elapsed >= step * imgs.length) {
      playing = null;
      raf = 0;
      const done = resolvePending;
      resolvePending = null;
      done && done();
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  async function play(name, { loop = false } = {}) {
    stop();
    const imgs = await preload(name);
    drawIndex(imgs, 0);
    playing = { imgs, name, index: 0, startedAt: performance.now() };
    onFrame && onFrame(0, imgs.length);
    return new Promise(resolve => {
      resolvePending = () => {
        if (loop) {
          playing = { imgs, name, index: 0, startedAt: performance.now() };
          raf = requestAnimationFrame(tick);
          return;
        }
        resolve();
      };
      raf = requestAnimationFrame(tick);
    });
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    playing = null;
    if (timer) clearTimeout(timer);
    const done = resolvePending;
    resolvePending = null;
    done && done();
  }

  return {
    play,
    async show(name, index = 0) {
      const imgs = await preload(name);
      drawIndex(imgs, Math.max(0, Math.min(imgs.length - 1, index)));
      onFrame && onFrame(index, imgs.length);
    },
    stop,
    preload,
    frames: name => (manifest.sequences[name] || {}).frames || [],
    setFps(n) { fps = Math.max(1, Math.min(30, Number(n) || 12)); },
    get fps() { return fps; },
    onFrame(fn) { onFrame = fn; },
    destroy() { stop(); canvas.remove(); }
  };
}
