import { SVG_NS } from './ui-kit.js';
import { sendArrowIcon } from './icons.js';
import {
  applySpeechPatches,
  shiftSelectionOffset,
  computeSpeechRefineTimeoutMs,
  extractCompletedSpeechClauses,
  extractUnrefinedTail,
  computeMinimalTextEdits,
  mapVisualSpansAcrossEdits
} from './speech-patch.js';

const MAX_DURATION_SECONDS = 120;
const ROLLOVER_SOFT_SECONDS = 75;
const ROLLOVER_HARD_SECONDS = 90;
const FALLBACK_STOP_SECONDS = 115;
const WAVEFORM_BARS = 80;

const FALLBACK_LANGUAGES = [
  { id: 'auto', label: '自动（普通话 + English）' },
  { id: 'zh', label: '普通话' },
  { id: 'en', label: 'English' }
];

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}

function formatTimer(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function encodeWav16k(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const txt = (at, val) => {
    for (let i = 0; i < val.length; i++) bytes[at + i] = val.charCodeAt(i);
  };
  txt(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  txt(8, 'WAVE');
  txt(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  txt(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(v * (v < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}

function mapStandaloneMicError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return new Error('麦克风权限被拒绝，请在系统设置中允许当前应用访问麦克风。');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return new Error('未检测到可用的麦克风输入设备。');
  }
  return new Error(err?.message || '无法启动麦克风录音。');
}

function createStandaloneRecorder(deviceId = '', onInterrupted) {
  let stream = null;
  let recorder = null;
  let context = null;
  let analyser = null;
  const samples = new Float32Array(256);
  let chunks = [];
  let aborted = false;

  function bindSegmentRecorder(streamRef) {
    const segChunks = [];
    const rec = new MediaRecorder(streamRef);
    rec.ondataavailable = (ev) => {
      if (!aborted && ev.data && ev.data.size > 0) segChunks.push(ev.data);
    };
    rec.onerror = () => {
      if (!aborted && recorder === rec) {
        dispose();
        onInterrupted?.('录音过程意外中断。');
      }
    };
    return { rec, segChunks };
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('当前浏览器不支持麦克风录音。');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {})
        },
        video: false
      });
    } catch (err) {
      throw mapStandaloneMicError(err);
    }

    if (aborted) {
      stream.getTracks().forEach(t => t.stop());
      throw new Error('录音已取消。');
    }

    try {
      context = new AudioContext();
      if (context.state === 'suspended') await context.resume().catch(() => {});
      analyser = context.createAnalyser();
      analyser.fftSize = samples.length;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      const silentSink = context.createGain();
      silentSink.gain.value = 0;
      analyser.connect(silentSink);
      silentSink.connect(context.destination);

      const first = bindSegmentRecorder(stream);
      recorder = first.rec;
      chunks = first.segChunks;
      for (const track of stream.getTracks()) {
        track.addEventListener('ended', () => {
          if (!aborted) {
            dispose();
            onInterrupted?.('麦克风连接已断开。');
          }
        });
      }
      recorder.start();
    } catch (err) {
      dispose();
      throw err;
    }
  }

  function amplitude() {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / samples.length);
  }

  async function decodeChunksToWav(maxSec, sourceChunks = chunks, mimeType = recorder?.mimeType || 'audio/webm') {
    const blob = new Blob(sourceChunks, { type: mimeType });
    if (blob.size === 0) throw new Error('未录制到有效音频。');
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const frameCount = Math.max(1, Math.floor(Math.min(decoded.duration, maxSec) * 16000));
    const offline = new OfflineAudioContext(1, frameCount, 16000);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const resampled = await offline.startRendering();
    return { wavBytes: encodeWav16k(resampled.getChannelData(0)), durationSeconds: resampled.length / 16000 };
  }

  async function rollover(maxSec) {
    if (!recorder || !context || !stream || recorder.state !== 'recording' || aborted) {
      return { wavBytes: null, durationSeconds: 0, ok: false };
    }
    const oldRec = recorder;
    const oldChunks = chunks;
    const next = bindSegmentRecorder(stream);
    let startedEarly = false;
    try {
      next.rec.start();
      startedEarly = true;
      recorder = next.rec;
      chunks = next.segChunks;
    } catch {}
    try {
      await new Promise((resolve, reject) => {
        oldRec.onstop = () => resolve();
        oldRec.onerror = () => reject(new Error('未录制到有效音频。'));
        oldRec.stop();
      });
      if (!startedEarly && !aborted && stream) {
        next.rec.start();
        recorder = next.rec;
        chunks = next.segChunks;
      }
      if (aborted) return { wavBytes: null, durationSeconds: 0, ok: false };
      if (!oldChunks.length) return { wavBytes: null, durationSeconds: 0, ok: true };
      const res = await decodeChunksToWav(maxSec, oldChunks, oldRec.mimeType || 'audio/webm');
      if (aborted) return { wavBytes: null, durationSeconds: 0, ok: false };
      return { ...res, ok: true };
    } catch {
      if (!startedEarly && !aborted && stream && recorder === oldRec) {
        try {
          next.rec.start();
          recorder = next.rec;
          chunks = next.segChunks;
        } catch {}
      }
      return { wavBytes: null, durationSeconds: 0, ok: false };
    }
  }

  async function snapshot(maxSec) {
    if (!recorder || !context || recorder.state !== 'recording' || aborted) return null;
    const curRec = recorder;
    const curChunks = chunks;
    await new Promise((resolve) => {
      const done = () => { curRec?.removeEventListener?.('dataavailable', done); resolve(); };
      try {
        curRec.addEventListener('dataavailable', done);
        curRec.requestData();
      } catch { resolve(); }
      setTimeout(resolve, 600);
    });
    if (aborted || !curChunks.length || recorder !== curRec) return null;
    return decodeChunksToWav(maxSec, curChunks, curRec.mimeType || 'audio/webm');
  }

  async function stop(maxSec) {
    if (!recorder || !context || recorder.state !== 'recording') {
      dispose();
      throw new Error('未录制到有效音频。');
    }
    const curRec = recorder;
    const curChunks = chunks;
    try {
      await new Promise((resolve, reject) => {
        curRec.onstop = () => resolve();
        curRec.onerror = () => reject(new Error('未录制到有效音频。'));
        curRec.stop();
      });
      stream?.getTracks().forEach(t => t.stop());
      if (aborted) throw new Error('录音已取消。');
      const res = await decodeChunksToWav(maxSec, curChunks, curRec.mimeType || 'audio/webm');
      if (aborted) throw new Error('录音已取消。');
      return res;
    } finally {
      dispose();
    }
  }

  function dispose() {
    aborted = true;
    try {
      if (recorder && recorder.state === 'recording') recorder.stop();
    } catch {}
    try { stream?.getTracks().forEach(t => t.stop()); } catch {}
    stream = null;
    try {
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    } catch {}
    context = null;
    analyser = null;
    recorder = null;
    chunks = [];
  }

  return { start, stop, snapshot, rollover, dispose, amplitude };
}

/**
 * Manage voice input UI, DSH main-frame mic bridge (or standalone Web Audio), and SenseVoice setup.
 */
export function createVoiceController({
  api,
  key,
  icon,
  spinnerIcon,
  onInsertText,
  onInputChanged,
  onSend,
  onSendToTarget,
  onUpdateDraft,
  getChatId,
  getTarget,
  hasAttachments,
  onToast,
  onError,
  getPrefs,
  savePrefs
}) {
  const isEmbedded = Boolean(window.parent && window.parent !== window);
  const triggerBtn = document.getElementById('voice-trigger');
  const composeCard = document.getElementById('compose');
  const controlsRow = document.querySelector('#compose .composer-controls');
  const captureRow = document.getElementById('voice-capture-row');
  const setupDock = document.getElementById('voice-setup-dock');
  const refineChip = document.getElementById('voice-refine-chip');
  const refineChipIcon = document.getElementById('voice-refine-chip-icon');
  const refineChipLabel = document.getElementById('voice-refine-chip-label');
  const refineChipCancel = document.getElementById('voice-refine-chip-cancel');

  let uiState = 'idle'; // idle | starting | recording | transcribing
  let transcribeLabel = '正在本地识别语音…';
  const pendingJobs = new Map(); // originKey -> status label
  const activeRefines = new Map(); // originKey -> Set<{ controller, promise, waitingToSend, skipped }>
  let streamingRefine = null; // { origin, cache: Map<clause, entry>, inFlight, doneCount, patchedCount, badgeEl }
  let recordingOrigin = null;
  let serverStatus = null;
  let setupDockOpen = false;
  let settingsRoot = null;
  let cachedDevices = [];
  let devicesSupported = true;
  let clearConfirmArmed = false;

  let hostLiveLevel = 0;
  let standaloneRec = null;
  let captureStartedAt = 0;
  let segmentStartedAt = 0;
  let recordingSessionId = 0;
  let rolloverInFlight = null;
  let committedSegmentCount = 0;
  let detachedAccumulatedText = '';
  let lastPartialText = '';
  let maxTimer = 0;
  let tickTimer = 0;
  let waveRaf = 0;
  let timerLabel = null;
  let waveLines = [];

  const pendingBridge = new Map();

  function bridgeCall(type, payload = {}, timeoutMs = 45000) {
    const requestId = Math.random().toString(36).slice(2);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pendingBridge.delete(requestId)) {
          reject(new Error('与宿主麦克风通信超时。'));
        }
      }, timeoutMs);
      pendingBridge.set(requestId, { resolve, reject, timer });
      window.parent.postMessage({ type, requestId, ...payload }, '*');
    });
  }

  function handleHostMessage(data) {
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return false;
    if (!data.type.startsWith('harness-voice-')) return false;

    if (data.type === 'harness-voice-level') {
      hostLiveLevel = Math.max(0, Math.min(1, Number(data.level) || 0));
      return true;
    }

    if (data.requestId && pendingBridge.has(data.requestId)) {
      const entry = pendingBridge.get(data.requestId);
      pendingBridge.delete(data.requestId);
      clearTimeout(entry.timer);
      if (data.type === 'harness-voice-error') {
        entry.reject(new Error(data.message || '麦克风操作失败。'));
      } else {
        entry.resolve(data);
      }
      return true;
    }

    if (data.type === 'harness-voice-error' && (uiState === 'recording' || uiState === 'starting')) {
      const hadCommitted = committedSegmentCount > 0;
      recordingSessionId++;
      stopTimersAndAnimation();
      abortStreamingRefine(streamingRefine);
      streamingRefine = null;
      recordingOrigin = null;
      liveDispose();
      uiState = 'idle';
      renderCaptureBar();
      updateTriggerButton();
      const baseMsg = data.message || '录音已中断。';
      onToast(hadCommitted ? `${baseMsg}（已保留前面识别的文字）` : baseMsg, 'error');
      return true;
    }

    return true;
  }

  function stopTimersAndAnimation() {
    clearTimeout(maxTimer);
    maxTimer = 0;
    clearInterval(tickTimer);
    tickTimer = 0;
    if (waveRaf) {
      cancelAnimationFrame(waveRaf);
      waveRaf = 0;
    }
    timerLabel = null;
    waveLines = [];
  }

  function currentAmplitude() {
    if (isEmbedded) return hostLiveLevel;
    return standaloneRec?.amplitude() || 0;
  }

  function startWaveformLoop(lines, timerEl) {
    stopTimersAndAnimation();
    waveLines = lines;
    timerLabel = timerEl;
    const bars = waveLines.slice().reverse().map(el => ({ el, level: 0 }));
    let previous = -Infinity;
    let smoothed = 0;
    const draw = (now) => {
      if (uiState !== 'recording') return;
      if (now - previous >= 40) {
        previous = now;
        const raw = currentAmplitude();
        smoothed = raw > smoothed ? smoothed * 0.35 + raw * 0.65 : smoothed * 0.55 + raw * 0.45;
        let next = smoothed;
        for (const bar of bars) {
          const prevLevel = bar.level;
          bar.level = next;
          next = prevLevel;
          const halfH = 1.2 + Math.min(1, Math.pow(bar.level * 5.2, 0.85)) * 16.5;
          bar.el.setAttribute('y1', (20 - halfH).toFixed(2));
          bar.el.setAttribute('y2', (20 + halfH).toFixed(2));
        }
      }
      waveRaf = requestAnimationFrame(draw);
    };
    waveRaf = requestAnimationFrame(draw);

    tickTimer = setInterval(() => {
      if (timerLabel && uiState === 'recording') {
        const elapsed = (Date.now() - captureStartedAt) / 1000;
        timerLabel.textContent = formatTimer(elapsed);
        const segElapsed = (Date.now() - segmentStartedAt) / 1000;
        if (!rolloverInFlight && segElapsed >= FALLBACK_STOP_SECONDS) {
          onToast('单段音频接近上限，已自动完成识别', 'info');
          void stopAndTranscribe();
        }
      }
    }, 250);
  }

  function buildWaveformSvg() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'voice-waveform');
    svg.setAttribute('viewBox', '0 0 640 40');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '语音输入实时音量波形');
    const lines = [];
    for (let i = 0; i < WAVEFORM_BARS; i++) {
      const line = document.createElementNS(SVG_NS, 'line');
      const x = String(i * 8 + 4);
      line.setAttribute('x1', x);
      line.setAttribute('x2', x);
      line.setAttribute('y1', '18.8');
      line.setAttribute('y2', '21.2');
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-width', '2.2');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('opacity', (0.18 + (i / WAVEFORM_BARS) * 0.78).toFixed(3));
      svg.appendChild(line);
      lines.push(line);
    }
    return { svg, lines };
  }

  function currentTarget() {
    if (getTarget) return getTarget() || { chatId: '', hubPath: '' };
    return { chatId: getChatId?.() || '', hubPath: '' };
  }

  function targetKey(t) {
    if (!t) return '';
    if (t.hubPath) return 'hub:' + t.hubPath;
    return t.chatId ? 'chat:' + t.chatId : '';
  }

  function isCurrentTarget(origin) {
    const a = targetKey(origin);
    const b = targetKey(currentTarget());
    return Boolean(a && a === b);
  }

  function activeJobLabel() {
    return pendingJobs.get(targetKey(currentTarget())) || '';
  }

  function updateStreamingBadge(pulse = false) {
    const sr = streamingRefine;
    const el = sr?.badgeEl;
    if (!sr || !el) return;
    if (sr.doneCount > 0) {
      el.textContent = sr.inFlight > 0 ? `已校 ${sr.doneCount} 句…` : `已校 ${sr.doneCount} 句`;
      el.hidden = false;
      if (pulse) {
        el.classList.remove('is-pulse');
        void el.offsetWidth;
        el.classList.add('is-pulse');
      }
    } else if (sr.inFlight > 0) {
      el.textContent = '边说边校…';
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  function applyStreamingPatchesToText(text, sr) {
    if (!text || !sr?.cache?.size) return { text, applied: [], doneClauses: [] };
    const allPatches = [];
    const doneClauses = [];
    for (const entry of sr.cache.values()) {
      if (entry.state !== 'done') continue;
      doneClauses.push({ original: entry.original, refined: entry.refined });
      if (Array.isArray(entry.patches) && entry.patches.length) {
        allPatches.push(...entry.patches);
      }
    }
    if (!allPatches.length) return { text, applied: [], doneClauses };
    const res = applySpeechPatches(text, allPatches);
    return { text: res.text, applied: res.applied, doneClauses };
  }

  function abortStreamingRefine(sr = streamingRefine) {
    if (!sr) return;
    for (const entry of sr.cache.values()) {
      if (entry.state === 'pending' && entry.controller) {
        try { entry.controller.abort(); } catch {}
      }
    }
  }

  function isCloudAiRefineEnabled() {
    return getPrefs?.()?.voiceAiRefine !== false;
  }

  function scheduleStreamingClauses(fullPartialText) {
    const sr = streamingRefine;
    if (!sr || uiState !== 'recording') return;
    if (!isCloudAiRefineEnabled()) return;
    const clauses = extractCompletedSpeechClauses(fullPartialText, { minClauseLen: 8 });
    if (!clauses.length) return;
    for (const clause of clauses) {
      if (sr.cache.has(clause)) continue;
      if (sr.inFlight >= 2) break;
      const controller = new AbortController();
      const entry = { original: clause, refined: clause, patches: [], state: 'pending', controller };
      sr.cache.set(clause, entry);
      sr.inFlight++;
      updateStreamingBadge(false);
      void refineText(clause, sr.origin?.chatId, {
        draftBefore: live?.before || '',
        draftAfter: live?.after || '',
        controller
      }).then(res => {
        if (entry.controller.signal.aborted || res.aborted) {
          sr.cache.delete(clause);
          return;
        }
        entry.state = 'done';
        entry.refined = res.text || clause;
        entry.patches = res.patches || [];
        sr.doneCount++;
        if (entry.patches.length) {
          sr.patchedCount++;
          if (uiState === 'recording' && streamingRefine === sr && live && !live.composing) {
            const baseText = live.target || live.shown;
            if (baseText) {
              const patched = applySpeechPatches(baseText, entry.patches);
              if (patched.applied.length) {
                live.target = patched.text;
                applyLiveTranscript(patched.text);
              }
            }
          }
        }
        if (streamingRefine === sr) updateStreamingBadge(true);
      }).finally(() => {
        sr.inFlight = Math.max(0, sr.inFlight - 1);
        if (streamingRefine === sr) updateStreamingBadge(false);
      });
    }
  }

  function getRefineSet(originKey) {
    if (!originKey) return null;
    return activeRefines.get(originKey) || null;
  }

  function renderRefineChip() {
    if (!refineChip) return;
    const curKey = targetKey(currentTarget());
    const set = getRefineSet(curKey);
    const active = set && set.size > 0;
    if (!active) {
      refineChip.hidden = true;
      return;
    }
    const waitingToSend = Array.from(set).some(task => task.waitingToSend);
    if (refineChipIcon && !refineChipIcon.hasChildNodes()) {
      refineChipIcon.append(spinnerIcon(13, 'spin-svg'));
    }
    if (refineChipLabel) {
      refineChipLabel.textContent = waitingToSend ? '校对完即发…' : 'AI 校对中…';
    }
    if (refineChipCancel) {
      if (!refineChipCancel.hasChildNodes()) {
        refineChipCancel.append(icon('close-outline', { size: 12 }));
      }
      refineChipCancel.title = waitingToSend ? '跳过校对并立即发送' : '跳过本次校对';
      refineChipCancel.setAttribute('aria-label', refineChipCancel.title);
    }
    refineChip.hidden = false;
  }

  function skipPendingRefines(originKey = targetKey(currentTarget())) {
    const set = getRefineSet(originKey);
    if (!set || !set.size) return;
    for (const task of Array.from(set)) {
      task.skipped = true;
      try { task.controller.abort(); } catch {}
    }
    renderRefineChip();
  }

  if (refineChipCancel) {
    refineChipCancel.onclick = () => skipPendingRefines();
  }

  function hasPendingRefine(originKey = targetKey(currentTarget())) {
    const set = getRefineSet(originKey);
    return Boolean(set && set.size > 0);
  }

  async function waitForPendingRefine(originKey = targetKey(currentTarget())) {
    const set = getRefineSet(originKey);
    if (!set || !set.size) return;
    const tasks = Array.from(set);
    for (const task of tasks) task.waitingToSend = true;
    renderRefineChip();
    await Promise.allSettled(tasks.map(t => t.promise));
    renderRefineChip();
    if (targetKey(currentTarget()) === originKey) clearVisualMirror();
  }

  function renderCaptureBar() {
    if (!controlsRow || !captureRow) return;
    const jobLabel = uiState === 'idle' ? activeJobLabel() : '';
    if (uiState === 'idle' && !jobLabel) {
      stopTimersAndAnimation();
      captureRow.hidden = true;
      captureRow.replaceChildren();
      controlsRow.hidden = false;
      return;
    }

    controlsRow.hidden = true;
    captureRow.hidden = false;
    captureRow.replaceChildren();

    if (uiState === 'idle' && jobLabel) {
      stopTimersAndAnimation();
      const act = document.createElement('div');
      act.className = 'voice-activity';
      act.append(spinnerIcon(14, 'spin-svg'));
      const txt = document.createElement('span');
      txt.textContent = jobLabel;
      act.append(txt);
      captureRow.append(act);
      return;
    }

    if (uiState === 'starting') {
      const act = document.createElement('div');
      act.className = 'voice-activity';
      act.append(spinnerIcon(14, 'spin-svg'));
      const txt = document.createElement('span');
      txt.textContent = '正在打开麦克风…';
      act.append(txt);

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'voice-round-btn';
      cancelBtn.setAttribute('aria-label', '取消录音');
      cancelBtn.title = '取消录音 (Esc)';
      cancelBtn.append(icon('close-outline', { size: 14 }));
      cancelBtn.onclick = () => void cancel();
      captureRow.append(act, cancelBtn);
      return;
    }

    if (uiState === 'recording') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.id = 'voice-cancel-btn';
      cancelBtn.className = 'voice-round-btn';
      cancelBtn.setAttribute('aria-label', '取消录音');
      cancelBtn.title = '取消录音 (Esc)';
      cancelBtn.append(icon('close-outline', { size: 14 }));
      cancelBtn.onclick = () => void cancel();

      const { svg, lines } = buildWaveformSvg();

      const timerEl = document.createElement('span');
      timerEl.className = 'voice-timer';
      timerEl.textContent = formatTimer((Date.now() - captureStartedAt) / 1000);

      const streamBadge = document.createElement('span');
      streamBadge.className = 'voice-stream-refine-badge';
      streamBadge.hidden = true;
      if (streamingRefine) {
        streamingRefine.badgeEl = streamBadge;
        updateStreamingBadge(false);
      }

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.id = 'voice-stop-btn';
      stopBtn.className = 'voice-stop-btn';
      stopBtn.setAttribute('aria-label', '完成录音并转文字');
      stopBtn.title = '完成录音并转文字（保留在输入框）';
      stopBtn.append(icon('check-outline', { size: 15, weight: 'medium' }));
      stopBtn.onclick = () => void stopAndTranscribe();

      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.id = 'voice-send-btn';
      sendBtn.className = 'send-circle-btn voice-send-btn';
      sendBtn.setAttribute('aria-label', '完成录音并直接发送');
      sendBtn.title = '完成录音并直接发送';
      sendBtn.append(sendArrowIcon(15));
      sendBtn.onclick = () => void stopAndTranscribe({ send: true });

      captureRow.append(cancelBtn, svg, streamBadge, timerEl, stopBtn, sendBtn);
      startWaveformLoop(lines, timerEl);
      return;
    }

    if (uiState === 'transcribing') {
      stopTimersAndAnimation();
      const act = document.createElement('div');
      act.className = 'voice-activity';
      act.append(spinnerIcon(14, 'spin-svg'));
      const txt = document.createElement('span');
      txt.textContent = transcribeLabel;
      act.append(txt);
      captureRow.append(act);
    }
  }

  function renderSetupDock() {
    if (!setupDock) return;
    if (!setupDockOpen) {
      setupDock.hidden = true;
      setupDock.replaceChildren();
      return;
    }
    const st = serverStatus || { state: 'missing', totalBytes: 241357257, downloadedBytes: 0, progress: 0 };
    if (st.state === 'ready') {
      setupDockOpen = false;
      setupDock.hidden = true;
      setupDock.replaceChildren();
      return;
    }

    setupDock.hidden = false;
    setupDock.replaceChildren();

    const card = document.createElement('div');
    card.className = 'voice-prep-card';

    const head = document.createElement('div');
    head.className = 'voice-prep-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'voice-prep-title';
    titleWrap.append(icon('microphone-outline', { size: 15 }));
    const strong = document.createElement('strong');
    strong.textContent = st.state === 'downloading'
      ? '正在准备本地语音识别模型'
      : '首次使用需下载本地语音模型';
    titleWrap.append(strong);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('aria-label', '关闭准备面板');
    closeBtn.append(icon('close-outline', { size: 14 }));
    closeBtn.onclick = () => {
      setupDockOpen = false;
      renderSetupDock();
    };
    head.append(titleWrap, closeBtn);
    card.append(head);

    const desc = document.createElement('p');
    desc.className = 'voice-prep-desc';
    if (st.state === 'downloading') {
      const pct = Math.round((st.progress || 0) * 100);
      const filePart = st.currentFile ? ` (${st.currentFile})` : '';
      const srcPart = st.source ? ` · ${st.source}` : '';
      desc.textContent = `已完成 ${pct}% · ${formatBytes(st.downloadedBytes)} / ${formatBytes(st.totalBytes)}${filePart}${srcPart}`;
    } else {
      desc.textContent = `使用本地 SenseVoice INT8 + Silero VAD（约 ${formatBytes(st.totalBytes)}），支持中英混说，不上传音频，空闲后自动释放内存。`;
    }
    card.append(desc);

    if (st.state === 'downloading') {
      const prog = document.createElement('progress');
      prog.className = 'voice-progress';
      prog.max = 100;
      prog.value = Math.round((st.progress || 0) * 100);
      card.append(prog);
    }

    if (st.state === 'error' && st.error) {
      const errEl = document.createElement('div');
      errEl.className = 'voice-prep-error';
      errEl.textContent = st.error;
      card.append(errEl);
    }

    const actions = document.createElement('div');
    actions.className = 'voice-prep-actions';
    if (st.state === 'downloading') {
      const cancelDl = document.createElement('button');
      cancelDl.type = 'button';
      cancelDl.className = 'pill-btn';
      cancelDl.textContent = '取消下载';
      cancelDl.onclick = () => void cancelPreparation();
      actions.append(cancelDl);
    } else {
      const startDl = document.createElement('button');
      startDl.type = 'button';
      startDl.className = 'pill-btn is-primary';
      startDl.textContent = st.state === 'error' ? '重试下载模型' : '下载并启用语音识别';
      startDl.onclick = () => void startPreparation(false);
      actions.append(startDl);
    }
    card.append(actions);
    setupDock.append(card);
  }

  function updateTriggerButton() {
    if (!triggerBtn) return;
    if (!triggerBtn.hasChildNodes()) {
      triggerBtn.append(icon('microphone-outline', { size: 15 }));
    }
    const st = serverStatus?.state || 'missing';
    triggerBtn.classList.toggle('is-active', uiState === 'recording' || uiState === 'starting');
    triggerBtn.classList.toggle('is-preparing', st === 'downloading');
    triggerBtn.disabled = uiState === 'transcribing' || Boolean(activeJobLabel());
    if (st === 'downloading') {
      const pct = Math.round((serverStatus?.progress || 0) * 100);
      triggerBtn.title = `正在准备本地语音模型 (${pct}%)`;
    } else if (st === 'ready') {
      triggerBtn.title = '语音输入（本地离线 SenseVoice）';
    } else {
      triggerBtn.title = '语音输入（点击准备本地离线模型）';
    }
  }

  function renderActiveViews() {
    updateTriggerButton();
    renderSetupDock();
    if (settingsRoot && settingsRoot.isConnected) {
      renderSettingsModelBlock();
    }
  }

  async function fetchStatus() {
    try {
      const res = await api('speech/status');
      serverStatus = await res.json();
      if (triggerBtn) triggerBtn.dataset.voiceReady = '1';
      renderActiveViews();
    } catch {}
    return serverStatus;
  }

  function handleServerStatus(nextStatus) {
    if (!nextStatus || typeof nextStatus !== 'object') return;
    const prevState = serverStatus?.state;
    serverStatus = nextStatus;
    if (prevState !== 'ready' && nextStatus.state === 'ready' && setupDockOpen) {
      setupDockOpen = false;
      onToast('本地语音模型已就绪，点击麦克风即可开始说话', 'success');
    }
    renderActiveViews();
  }

  async function startPreparation(force = false) {
    try {
      const res = await api('speech/prepare', { force });
      serverStatus = await res.json();
      renderActiveViews();
    } catch (err) {
      onToast(err.message || '启动模型准备失败。', 'error');
    }
  }

  async function cancelPreparation() {
    try {
      const res = await api('speech/prepare', { cancel: true });
      serverStatus = await res.json();
      renderActiveViews();
    } catch {}
  }

  async function listDevices() {
    try {
      if (isEmbedded) {
        const res = await bridgeCall('workbench-voice-devices', {}, 6000);
        devicesSupported = Boolean(res.supported);
        cachedDevices = Array.isArray(res.devices) ? res.devices : [];
      } else if (navigator.mediaDevices?.enumerateDevices) {
        devicesSupported = Boolean(navigator.mediaDevices.getUserMedia);
        const list = await navigator.mediaDevices.enumerateDevices();
        cachedDevices = list
          .filter(d => d.kind === 'audioinput')
          .map(d => ({ deviceId: d.deviceId || '', label: d.label || '', groupId: d.groupId || '' }));
      }
    } catch {
      cachedDevices = [];
    }
    return cachedDevices;
  }

  async function startRecording() {
    if (uiState !== 'idle') return;
    const st = serverStatus?.state === 'ready' ? serverStatus : await fetchStatus();
    if (!st || st.state !== 'ready') {
      setupDockOpen = true;
      renderSetupDock();
      return;
    }

    const prefsNow = getPrefs?.() || {};
    const deviceId = typeof prefsNow.voiceDeviceId === 'string' ? prefsNow.voiceDeviceId : '';

    uiState = 'starting';
    recordingOrigin = currentTarget();
    hostLiveLevel = 0;
    renderCaptureBar();
    updateTriggerButton();

    try {
      if (isEmbedded) {
        await bridgeCall('workbench-voice-start', { deviceId }, 45000);
      } else {
        standaloneRec = createStandaloneRecorder(deviceId, (msg) => {
          standaloneRec = null;
          if (uiState === 'recording' || uiState === 'starting') {
            const hadCommitted = committedSegmentCount > 0;
            recordingSessionId++;
            stopTimersAndAnimation();
            abortStreamingRefine(streamingRefine);
            streamingRefine = null;
            recordingOrigin = null;
            liveDispose();
            uiState = 'idle';
            renderCaptureBar();
            updateTriggerButton();
            onToast(hadCommitted ? `${msg}（已保留前面识别的文字）` : msg, 'error');
          }
        });
        await standaloneRec.start();
      }

      if (uiState !== 'starting') {
        if (isEmbedded) void bridgeCall('workbench-voice-cancel', {}, 4000).catch(() => {});
        else { standaloneRec?.dispose(); standaloneRec = null; }
        return;
      }

      recordingSessionId++;
      captureStartedAt = Date.now();
      segmentStartedAt = captureStartedAt;
      rolloverInFlight = null;
      committedSegmentCount = 0;
      detachedAccumulatedText = '';
      lastPartialText = '';
      uiState = 'recording';
      streamingRefine = {
        origin: recordingOrigin,
        cache: new Map(),
        inFlight: 0,
        doneCount: 0,
        patchedCount: 0,
        badgeEl: null
      };
      liveBegin();
      renderCaptureBar();
      updateTriggerButton();
      void partialLoop();
      if (isCloudAiRefineEnabled()) {
        void fetch('/api/speech/refine', {
          method: 'POST',
          headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ warm: true })
        }).catch(() => {});
      }
    } catch (err) {
      standaloneRec?.dispose();
      standaloneRec = null;
      uiState = 'idle';
      renderCaptureBar();
      updateTriggerButton();
      onToast(err.message || '无法开启麦克风。', 'error');
    }
  }

  async function transcribeWav(wavBytes, { partial = false, withMeta = false } = {}) {
    const rawLang = getPrefs?.()?.voiceLanguage || 'auto';
    const allowedLangs = new Set((serverStatus?.languages || FALLBACK_LANGUAGES).map(l => l.id));
    const lang = encodeURIComponent(allowedLangs.has(rawLang) ? rawLang : 'auto');
    const response = await fetch(`/api/speech/transcribe?language=${lang}${partial ? '&partial=1' : ''}`, {
      method: 'POST',
      headers: { 'x-workbench-key': key, 'Content-Type': 'audio/wav' },
      body: wavBytes
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (!partial && response.status === 412) {
        setupDockOpen = true;
        void fetchStatus();
      }
      const err = new Error(data.error || `本地语音识别失败（HTTP ${response.status}）。`);
      err.httpStatus = data.httpStatus ?? response.status;
      err.code = data.code || `AG_HTTP_${response.status}`;
      err.incidentId = data.incidentId || null;
      err.requestId = data.requestId || response.headers.get('x-request-id');
      err.suggestion = data.suggestion || '';
      err.layer = 'speech';
      throw err;
    }
    const text = String(data.text || '').trim();
    if (withMeta) {
      return { text, rawText: String(data.rawText || data.text || '').trim() };
    }
    return text;
  }

  // --- Live surgical diff & word-arrival rendering into #input (edit-preserving) ---
  let live = null;
  const mirrorEl = document.getElementById('voice-input-mirror');
  const editorWrap = mirrorEl?.closest?.('.composer-editor-wrap') || mirrorEl?.parentElement || null;
  let visualSpans = [];
  let visualCleanupTimer = 0;
  let lastMirrorText = '';
  let boundVisualField = null;

  const padFor = (before, text, after) => ({
    l: before && /[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(text) ? ' ' : '',
    r: after && /[A-Za-z0-9]$/.test(text) && /^[A-Za-z0-9]/.test(after) ? ' ' : ''
  });

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function clearVisualMirror() {
    clearTimeout(visualCleanupTimer);
    visualCleanupTimer = 0;
    visualSpans = [];
    lastMirrorText = '';
    editorWrap?.classList.remove('is-voice-mirror');
    mirrorEl?.replaceChildren();
  }

  function syncMirrorGeometry(field) {
    if (!mirrorEl || !field) return;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(field) : null;
    if (cs) {
      mirrorEl.style.fontFamily = cs.fontFamily;
      mirrorEl.style.fontSize = cs.fontSize;
      mirrorEl.style.fontWeight = cs.fontWeight;
      mirrorEl.style.fontStyle = cs.fontStyle;
      mirrorEl.style.lineHeight = cs.lineHeight;
      mirrorEl.style.letterSpacing = cs.letterSpacing;
      mirrorEl.style.wordSpacing = cs.wordSpacing;
      mirrorEl.style.paddingTop = cs.paddingTop;
      mirrorEl.style.paddingRight = cs.paddingRight;
      mirrorEl.style.paddingBottom = cs.paddingBottom;
      mirrorEl.style.paddingLeft = cs.paddingLeft;
    }
    mirrorEl.style.left = `${field.offsetLeft}px`;
    mirrorEl.style.top = `${field.offsetTop}px`;
    mirrorEl.style.width = `${field.clientWidth}px`;
    mirrorEl.style.height = `${field.clientHeight}px`;
    mirrorEl.scrollTop = field.scrollTop;
  }

  function onVisualFieldScroll() {
    if (!boundVisualField || !mirrorEl || !editorWrap?.classList.contains('is-voice-mirror')) return;
    mirrorEl.scrollTop = boundVisualField.scrollTop;
  }

  function onVisualFieldInput() {
    if (!boundVisualField || !editorWrap?.classList.contains('is-voice-mirror')) return;
    if (boundVisualField.value !== lastMirrorText) clearVisualMirror();
  }

  function onVisualFieldSelect() {
    if (!boundVisualField || !editorWrap?.classList.contains('is-voice-mirror')) return;
    const s = boundVisualField.selectionStart;
    const e = boundVisualField.selectionEnd;
    if (typeof s === 'number' && typeof e === 'number' && s !== e) {
      clearVisualMirror();
    }
  }

  function ensureVisualFieldListeners(field) {
    if (!field || boundVisualField === field) return;
    if (boundVisualField) {
      boundVisualField.removeEventListener('scroll', onVisualFieldScroll);
      boundVisualField.removeEventListener('input', onVisualFieldInput);
      boundVisualField.removeEventListener('select', onVisualFieldSelect);
    }
    boundVisualField = field;
    field.addEventListener('scroll', onVisualFieldScroll);
    field.addEventListener('input', onVisualFieldInput);
    field.addEventListener('select', onVisualFieldSelect);
  }

  function renderVisualMirror(field) {
    if (!mirrorEl || !editorWrap || !field || prefersReducedMotion() || live?.composing) {
      clearVisualMirror();
      return;
    }
    const val = field.value;
    if (!val) {
      clearVisualMirror();
      return;
    }
    const selStart = field.selectionStart;
    const selEnd = field.selectionEnd;
    if (typeof selStart === 'number' && typeof selEnd === 'number' && selStart !== selEnd) {
      clearVisualMirror();
      return;
    }
    const now = Date.now();
    visualSpans = visualSpans.filter(sp => now - sp.startedAt < 560 + (sp.delay || 0));
    if (!visualSpans.length) {
      clearVisualMirror();
      return;
    }

    ensureVisualFieldListeners(field);
    syncMirrorGeometry(field);
    const frag = document.createDocumentFragment();
    let cursor = 0;
    let maxRemaining = 0;
    for (const sp of visualSpans) {
      const start = Math.max(cursor, Math.min(val.length, sp.start));
      const end = Math.max(start, Math.min(val.length, sp.end));
      if (start > cursor) {
        frag.append(document.createTextNode(val.slice(cursor, start)));
      }
      if (end > start) {
        const span = document.createElement('span');
        span.className = sp.kind === 'corrected' ? 'voice-word-corrected' : 'voice-word-arrival';
        const elapsed = now - sp.startedAt;
        const effectiveDelay = (sp.delay || 0) - elapsed;
        if (effectiveDelay !== 0) {
          span.style.animationDelay = `${Math.round(effectiveDelay)}ms`;
        }
        span.textContent = val.slice(start, end);
        frag.append(span);
        const remaining = Math.max(0, 560 + (sp.delay || 0) - elapsed);
        if (remaining > maxRemaining) maxRemaining = remaining;
      }
      cursor = end;
    }
    if (cursor < val.length) {
      frag.append(document.createTextNode(val.slice(cursor)));
    }
    if (val.endsWith('\n')) {
      frag.append('\u200b');
    }
    lastMirrorText = val;
    mirrorEl.replaceChildren(frag);
    editorWrap.classList.add('is-voice-mirror');
    mirrorEl.scrollTop = field.scrollTop;

    clearTimeout(visualCleanupTimer);
    visualCleanupTimer = setTimeout(() => {
      visualCleanupTimer = 0;
      clearVisualMirror();
    }, Math.max(60, Math.ceil(maxRemaining) + 30));
  }

  function patchFieldTextSurgically(field, baseOffset, oldSlice, newSlice, { hunks, preserveCaret = false, followEndOffset = null } = {}) {
    if (!field) return false;
    const curVal = field.value;
    if (curVal.slice(baseOffset, baseOffset + oldSlice.length) !== oldSlice) return false;

    const prevScrollTop = field.scrollTop;
    const wasAtBottom = field.scrollHeight - field.clientHeight - prevScrollTop <= 2;
    const isFieldFocused = document.activeElement === field;
    const prevSelStart = typeof field.selectionStart === 'number' ? field.selectionStart : curVal.length;
    const prevSelEnd = typeof field.selectionEnd === 'number' ? field.selectionEnd : prevSelStart;
    const appliedHunks = Array.isArray(hunks) && hunks.length
      ? hunks
      : computeMinimalTextEdits(oldSlice, newSlice).hunks;

    const setCaretSafely = (posStart, posEnd) => {
      const activeBefore = document.activeElement;
      try { field.setSelectionRange(posStart, posEnd); } catch {}
      if (!isFieldFocused && activeBefore && activeBefore !== field && document.activeElement === field) {
        if (activeBefore !== document.body && typeof activeBefore.focus === 'function') {
          try { activeBefore.focus({ preventScroll: true }); } catch {}
        } else {
          try { field.blur(); } catch {}
        }
      }
    };

    if (!appliedHunks.length && oldSlice === newSlice) {
      if (!preserveCaret && followEndOffset !== null) {
        setCaretSafely(followEndOffset, followEndOffset);
      } else if (preserveCaret && !isFieldFocused && prevSelStart === 0 && prevSelEnd === 0 && curVal.length > 0) {
        setCaretSafely(curVal.length, curVal.length);
      }
      return true;
    }

    if (appliedHunks.length && typeof field.setRangeText === 'function') {
      for (let i = appliedHunks.length - 1; i >= 0; i--) {
        const h = appliedHunks[i];
        field.setRangeText(h.text, baseOffset + h.oldStart, baseOffset + h.oldEnd, 'preserve');
      }
    } else {
      field.value = curVal.slice(0, baseOffset) + newSlice + curVal.slice(baseOffset + oldSlice.length);
    }

    if (preserveCaret) {
      if (!isFieldFocused && prevSelStart === 0 && prevSelEnd === 0 && field.value.length > 0) {
        setCaretSafely(field.value.length, field.value.length);
      } else {
        const deltas = appliedHunks.map(h => ({
          pos: baseOffset + h.oldStart,
          removedLen: h.oldEnd - h.oldStart,
          addedLen: h.text.length
        }));
        const nextStart = shiftSelectionOffset(prevSelStart, deltas);
        const nextEnd = shiftSelectionOffset(prevSelEnd, deltas);
        setCaretSafely(nextStart, nextEnd);
      }
    } else if (followEndOffset !== null) {
      setCaretSafely(followEndOffset, followEndOffset);
    }

    onInputChanged?.();
    if (wasAtBottom) {
      field.scrollTop = field.scrollHeight;
    } else {
      field.scrollTop = prevScrollTop;
    }
    return true;
  }

  function extractAsrSuffix(frozen, full) {
    if (!full) return '';
    if (!frozen) return full;
    if (full.startsWith(frozen)) return full.slice(frozen.length);
    const cleanFrozen = frozen.replace(/[\s，。！？、,.!?；;：:]+$/, '');
    if (cleanFrozen.length >= 2) {
      const fLen = cleanFrozen.length;
      for (const back of [0, 1, 2]) {
        for (const len of [4, 3, 2]) {
          const start = fLen - back - len;
          if (start < 0) continue;
          const anchor = cleanFrozen.slice(start, start + len);
          const searchFrom = Math.max(0, start - 8);
          const searchTo = Math.min(full.length, fLen + 10);
          const idx = full.indexOf(anchor, searchFrom);
          if (idx >= 0 && idx + len <= searchTo) {
            const alignedEnd = Math.min(full.length, idx + len + back);
            return full.slice(alignedEnd);
          }
        }
      }
    }
    return full.length > frozen.length ? full.slice(frozen.length) : '';
  }

  function liveDetachListeners() {
    if (!live?.field) return;
    if (live.onCompStart) live.field.removeEventListener('compositionstart', live.onCompStart);
    if (live.onCompEnd) live.field.removeEventListener('compositionend', live.onCompEnd);
  }

  function liveDispose() {
    clearVisualMirror();
    if (!live) return;
    liveDetachListeners();
    live = null;
  }

  function liveBegin() {
    const field = document.getElementById('input');
    if (!field) return;
    if (live) liveDispose();
    const isFocused = document.activeElement === field;
    const rawStart = typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length;
    const rawEnd = typeof field.selectionEnd === 'number' ? field.selectionEnd : rawStart;
    const forceEnd = !isFocused && rawStart === 0 && rawEnd === 0 && field.value.length > 0;
    const start = forceEnd ? field.value.length : rawStart;
    const end = forceEnd ? field.value.length : rawEnd;
    const before = field.value.slice(0, start);
    const after = field.value.slice(end);
    const state = {
      field,
      before,
      after,
      frozenAsr: '',
      fullShown: '',
      shown: '',
      target: '',
      pendingTarget: null,
      lastRendered: field.value,
      userEdited: false,
      composing: false,
      onCompStart: null,
      onCompEnd: null
    };
    state.onCompStart = () => {
      state.composing = true;
      clearVisualMirror();
    };
    state.onCompEnd = () => {
      state.composing = false;
      syncUserEditIfNeeded();
      if (state.pendingTarget !== null) {
        const queued = state.pendingTarget;
        state.pendingTarget = null;
        liveSetTarget(queued);
      }
    };
    field.addEventListener('compositionstart', state.onCompStart);
    field.addEventListener('compositionend', state.onCompEnd);
    live = state;
  }

  function syncUserEditIfNeeded() {
    if (!live || live.composing) return false;
    if (recordingOrigin && !isCurrentTarget(recordingOrigin)) return false;
    const curVal = live.field.value;
    if (curVal === live.lastRendered) return false;
    // User manually edited #input while voice dictation is active:
    // Lock everything they edited as the new prefix (keeping live.after if intact)
    // and freeze the ASR text that has already been rendered so future speech only appends.
    clearVisualMirror();
    live.userEdited = true;
    if (live.after && curVal.endsWith(live.after)) {
      live.before = curVal.slice(0, curVal.length - live.after.length);
    } else {
      live.before = curVal;
      live.after = '';
    }
    live.frozenAsr = live.fullShown || live.frozenAsr;
    live.shown = '';
    live.target = '';
    live.lastRendered = curVal;
    return true;
  }

  function composeAround(before, text, after) {
    const p = text ? padFor(before, text, after) : { l: '', r: '' };
    return before + p.l + text + p.r + after;
  }

  function liveRenderFull(text) {
    if (!live || live.composing) return;
    if (recordingOrigin && !isCurrentTarget(recordingOrigin)) return;
    const { field, before, after } = live;
    const isFocused = document.activeElement === field;
    const prevSelStart = typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length;
    const prevSelEnd = typeof field.selectionEnd === 'number' ? field.selectionEnd : prevSelStart;
    const prevInsertEnd = field.value.length - after.length;
    const userEditingEarlier = isFocused && (prevSelStart < prevInsertEnd || prevSelEnd < prevInsertEnd);

    const p = text ? padFor(before, text, after) : { l: '', r: '' };
    const nextVal = before + p.l + text + p.r + after;
    field.value = nextVal;
    live.lastRendered = nextVal;
    if (userEditingEarlier) {
      try { field.setSelectionRange(prevSelStart, prevSelEnd); } catch {}
    } else {
      const caret = (before + p.l + text).length;
      try { field.setSelectionRange(caret, caret); } catch {}
    }
    onInputChanged?.();
  }

  function applyLiveTranscript(nextSuffix, { force = false } = {}) {
    if (!live) return;
    if (!force && live.composing) return;
    if (recordingOrigin && !isCurrentTarget(recordingOrigin)) return;
    if (nextSuffix === live.shown) return;

    const { field, before, after } = live;
    const curVal = field.value;
    const canSurgical = curVal.length >= before.length + after.length
      && curVal.startsWith(before)
      && (!after || curVal.endsWith(after));

    if (!canSurgical) {
      live.shown = nextSuffix;
      live.fullShown = live.frozenAsr + live.shown;
      liveRenderFull(nextSuffix);
      clearVisualMirror();
      return;
    }

    const oldMiddle = curVal.slice(before.length, curVal.length - after.length);
    const p = nextSuffix ? padFor(before, nextSuffix, after) : { l: '', r: '' };
    const newMiddle = p.l + nextSuffix + p.r;
    const diff = computeMinimalTextEdits(oldMiddle, newMiddle);

    const isFocused = document.activeElement === field;
    const prevSelStart = typeof field.selectionStart === 'number' ? field.selectionStart : curVal.length;
    const prevSelEnd = typeof field.selectionEnd === 'number' ? field.selectionEnd : prevSelStart;
    const prevInsertEnd = curVal.length - after.length;
    const userEditingEarlier = isFocused && (prevSelStart < prevInsertEnd || prevSelEnd < prevInsertEnd);

    patchFieldTextSurgically(field, before.length, oldMiddle, newMiddle, {
      hunks: diff.hunks,
      preserveCaret: userEditingEarlier,
      followEndOffset: (before + p.l + nextSuffix).length
    });

    live.shown = nextSuffix;
    live.fullShown = live.frozenAsr + live.shown;
    live.lastRendered = field.value;

    if (!live.composing && diff.hunks.length) {
      visualSpans = mapVisualSpansAcrossEdits(visualSpans, diff.hunks, field.value, before.length, Date.now());
      renderVisualMirror(field);
    }
  }

  function liveSetTarget(fullAsrText) {
    if (!live) return;
    if (live.composing) {
      live.pendingTarget = fullAsrText;
      return;
    }
    syncUserEditIfNeeded();
    const nextSuffix = live.userEdited ? extractAsrSuffix(live.frozenAsr, fullAsrText) : fullAsrText;
    live.target = nextSuffix;
    applyLiveTranscript(nextSuffix);
  }

  function liveCommitSegment(segmentText) {
    if (!live) return;
    syncUserEditIfNeeded();
    if (segmentText) {
      applyLiveTranscript(segmentText, { force: true });
      const p = padFor(live.before, segmentText, live.after);
      live.before = live.before + p.l + segmentText;
    }
    live.frozenAsr = '';
    live.fullShown = '';
    live.shown = '';
    live.target = '';
    live.pendingTarget = null;
    live.userEdited = false;
    const expected = composeAround(live.before, '', live.after);
    if (live.field.value !== expected) {
      liveRenderFull('');
    } else {
      live.lastRendered = live.field.value;
    }
  }

  function liveCommit(text) {
    if (!live) return null;
    syncUserEditIfNeeded();
    const { field, before, after } = live;
    live.target = text;
    applyLiveTranscript(text, { force: true });
    liveDetachListeners();
    live = null;
    return { field, before, after, text };
  }

  function liveAbort() {
    clearVisualMirror();
    if (!live) return;
    syncUserEditIfNeeded();
    liveRenderFull('');
    liveDetachListeners();
    live = null;
  }

  function isNaturalRolloverPoint() {
    if (currentAmplitude() < 0.015) return true;
    const trimmed = String(lastPartialText || '').trim();
    if (trimmed && /[。！？，；,.!?;]$/.test(trimmed)) return true;
    return false;
  }

  function appendAccumulatedText(prev, next) {
    if (!next) return prev;
    if (!prev) return next;
    const p = padFor(prev, next, '');
    return prev + p.l + next;
  }

  async function rolloverCurrentSegment() {
    if (uiState !== 'recording') return;
    const sid = recordingSessionId;
    const origin = recordingOrigin || currentTarget();
    const originKey = targetKey(origin);
    const sr = streamingRefine;
    const prevBadgeEl = sr?.badgeEl || null;
    const prevDoneCount = sr?.doneCount || 0;
    const prevPatchedCount = sr?.patchedCount || 0;

    const prevSegmentStartedAt = segmentStartedAt;
    segmentStartedAt = Date.now();
    lastPartialText = '';
    streamingRefine = {
      origin,
      cache: new Map(),
      inFlight: 0,
      doneCount: prevDoneCount,
      patchedCount: prevPatchedCount,
      badgeEl: prevBadgeEl
    };
    updateStreamingBadge(false);

    let wavBytes = null;
    let rolloverOk = false;
    try {
      if (isEmbedded) {
        const res = await bridgeCall('workbench-voice-rollover', { maxDurationSeconds: MAX_DURATION_SECONDS }, 12000);
        rolloverOk = res?.ok !== false;
        if (res?.wavBuffer) wavBytes = new Uint8Array(res.wavBuffer);
      } else if (standaloneRec?.rollover) {
        const res = await standaloneRec.rollover(MAX_DURATION_SECONDS);
        rolloverOk = res?.ok !== false;
        wavBytes = res?.wavBytes || null;
      }
    } catch {
      rolloverOk = false;
    }

    if (!rolloverOk) {
      segmentStartedAt = prevSegmentStartedAt;
      abortStreamingRefine(sr);
      return;
    }

    if (sid !== recordingSessionId) {
      abortStreamingRefine(sr);
      return;
    }
    if (!wavBytes || wavBytes.byteLength < 44 + 16000 * 2 * 0.2) {
      abortStreamingRefine(sr);
      return;
    }

    let text = '';
    try {
      const res = await transcribeWav(wavBytes, { withMeta: true });
      text = res.text || '';
    } catch {
      abortStreamingRefine(sr);
      return;
    }

    if (sid !== recordingSessionId) {
      abortStreamingRefine(sr);
      return;
    }
    if (!text) {
      abortStreamingRefine(sr);
      return;
    }

    let baseSpeech = text;
    if (live && isCurrentTarget(origin)) {
      syncUserEditIfNeeded();
      if (live.userEdited) {
        baseSpeech = extractAsrSuffix(live.frozenAsr, text);
      }
    }

    const streamMerged = applyStreamingPatchesToText(baseSpeech, sr);
    const effectiveSpeech = streamMerged.text;
    const tailToRefine = extractUnrefinedTail(effectiveSpeech, streamMerged.doneClauses);
    abortStreamingRefine(sr);

    if (!effectiveSpeech) return;

    const field = document.getElementById('input');
    const draftBeforeForRefine = (live && isCurrentTarget(origin))
      ? live.before + effectiveSpeech.slice(0, Math.max(0, effectiveSpeech.length - tailToRefine.length))
      : detachedAccumulatedText + effectiveSpeech.slice(0, Math.max(0, effectiveSpeech.length - tailToRefine.length));
    const draftAfterForRefine = (live && isCurrentTarget(origin)) ? live.after : '';

    if (isCurrentTarget(origin) && live) {
      liveCommitSegment(effectiveSpeech);
    } else {
      detachedAccumulatedText = appendAccumulatedText(detachedAccumulatedText, effectiveSpeech);
      if (origin.chatId) {
        const before = live?.before || '';
        const after = live?.after || '';
        onUpdateDraft?.(origin.chatId, null, composeAround(before, detachedAccumulatedText, after));
      }
    }
    committedSegmentCount++;

    if (isCloudAiRefineEnabled() && tailToRefine.length >= 2) {
      const controller = new AbortController();
      const task = { controller, promise: null, waitingToSend: false, skipped: false };
      if (originKey) {
        let set = activeRefines.get(originKey);
        if (!set) { set = new Set(); activeRefines.set(originKey, set); }
        set.add(task);
        renderRefineChip();
      }
      task.promise = refineText(tailToRefine, origin.chatId, {
        draftBefore: draftBeforeForRefine,
        draftAfter: draftAfterForRefine,
        controller
      }).then(res => {
        if (task.skipped || res.aborted) return;
        const tailPatches = res.patches || [];
        const tailOut = res.text || tailToRefine;
        const finalText = tailPatches.length
          ? applySpeechPatches(effectiveSpeech, tailPatches).text
          : (tailToRefine === effectiveSpeech
              ? tailOut
              : effectiveSpeech.slice(0, effectiveSpeech.length - tailToRefine.length) + tailOut);
        if (tailPatches.length || finalText !== effectiveSpeech) {
          if (isCurrentTarget(origin) && field) {
            applyPatchesToField(field, tailPatches, {
              fallbackCommitted: { field, text: effectiveSpeech },
              fallbackRefined: finalText
            });
          } else if (origin.chatId) {
            const idx = detachedAccumulatedText.lastIndexOf(effectiveSpeech);
            if (idx >= 0) {
              detachedAccumulatedText = detachedAccumulatedText.slice(0, idx) + finalText + detachedAccumulatedText.slice(idx + effectiveSpeech.length);
            }
            onUpdateDraft?.(origin.chatId, effectiveSpeech, finalText);
          }
        }
      }).finally(() => {
        if (originKey) {
          const set = activeRefines.get(originKey);
          if (set) {
            set.delete(task);
            if (!set.size) activeRefines.delete(originKey);
          }
          renderRefineChip();
        }
      });
    }
  }

  let partialLoopActive = false;
  let partialInFlight = null;
  async function partialLoop() {
    if (partialLoopActive) return;
    partialLoopActive = true;
    try {
      while (uiState === 'recording') {
        await new Promise(r => setTimeout(r, 750));
        if (uiState !== 'recording') break;

        const segElapsed = (Date.now() - segmentStartedAt) / 1000;
        if (!rolloverInFlight && (segElapsed >= ROLLOVER_HARD_SECONDS || (segElapsed >= ROLLOVER_SOFT_SECONDS && isNaturalRolloverPoint()))) {
          rolloverInFlight = rolloverCurrentSegment().finally(() => {
            rolloverInFlight = null;
          });
          await rolloverInFlight;
          continue;
        }
        if (rolloverInFlight) {
          await rolloverInFlight.catch(() => {});
          continue;
        }

        const job = (async () => {
          let wav = null;
          if (isEmbedded) {
            const res = await bridgeCall('workbench-voice-snapshot', { maxDurationSeconds: MAX_DURATION_SECONDS }, 8000).catch(() => null);
            if (res?.wavBuffer) wav = new Uint8Array(res.wavBuffer);
          } else if (standaloneRec?.snapshot) {
            const res = await standaloneRec.snapshot(MAX_DURATION_SECONDS).catch(() => null);
            wav = res?.wavBytes || null;
          }
          if (!wav || wav.byteLength < 44 + 16000 * 2 * 0.4 || uiState !== 'recording' || rolloverInFlight) return;
          const text = await transcribeWav(wav, { partial: true }).catch(() => '');
          if (text && uiState === 'recording' && !rolloverInFlight) {
            lastPartialText = text;
            scheduleStreamingClauses(text);
            const display = applyStreamingPatchesToText(text, streamingRefine).text;
            liveSetTarget(display);
          }
        })();
        partialInFlight = job;
        await job;
        partialInFlight = null;
      }
    } finally {
      partialLoopActive = false;
    }
  }

  async function refineText(text, targetChatId, { draftBefore = '', draftAfter = '', timeoutMs, controller } = {}) {
    const chatId = targetChatId !== undefined ? String(targetChatId || '') : (getChatId?.() || '');
    const stripFillers = getPrefs?.()?.voiceStripFillers !== false;
    const ctrl = controller || new AbortController();
    const effectiveTimeout = Number(timeoutMs) || computeSpeechRefineTimeoutMs(String(text || '').length, { isClient: true });
    const timer = setTimeout(() => ctrl.abort(), effectiveTimeout);
    try {
      const response = await fetch('/api/speech/refine', {
        method: 'POST',
        headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          chatId,
          stripFillers,
          draftBefore: String(draftBefore || '').slice(-160),
          draftAfter: String(draftAfter || '').slice(0, 160),
          hasAttachments: Boolean(hasAttachments?.(chatId))
        }),
        signal: ctrl.signal
      });
      if (!response.ok) return { text, patches: [], aborted: false };
      const data = await response.json().catch(() => ({}));
      const outText = String(data.text || text).trim() || text;
      const patches = Array.isArray(data.patches)
        ? data.patches.filter(p => p && typeof p.from === 'string' && typeof p.to === 'string' && p.from && p.from !== p.to)
        : [];
      return { text: outText, patches, aborted: false };
    } catch {
      return { text, patches: [], aborted: Boolean(ctrl.signal.aborted) };
    } finally {
      clearTimeout(timer);
    }
  }

  function summarizePatchList(applied, before, after, prefix = 'AI 已校正语音') {
    if (Array.isArray(applied) && applied.length === 1) {
      const { from, to } = applied[0];
      if (from.length <= 16 && to.length <= 16) {
        return to ? `${prefix}：「${from}」→「${to}」` : `${prefix}：已去除「${from}」`;
      }
    }
    if (Array.isArray(applied) && applied.length > 1) {
      return `${prefix}（已修正 ${applied.length} 处）`;
    }
    return summarizeSpeechDiff(before, after, prefix);
  }

  function summarizeSpeechDiff(before, after, prefix = '已校正语音') {
    const a = String(before || '');
    const b = String(after || '');
    let p = 0;
    const minLen = Math.min(a.length, b.length);
    while (p < minLen && a[p] === b[p]) p++;
    let s = 0;
    while (s < minLen - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    const removed = a.slice(p, a.length - s).trim();
    const added = b.slice(p, b.length - s).trim();
    if (removed && added && removed.length <= 16 && added.length <= 16) {
      return `${prefix}：「${removed}」→「${added}」`;
    }
    const delta = a.length - b.length;
    if (delta > 0 && (!added || added.length <= 4)) {
      return `${prefix}（已精简 ${delta} 字）`;
    }
    return `${prefix}（原文 ${a.length} 字 → ${b.length} 字）`;
  }

  function applyPatchesToField(field, patches, { fallbackCommitted, fallbackRefined } = {}) {
    if (!field) return { ok: false, applied: [] };
    const val = field.value;

    // If a new recording session is actively dictating into #input, only patch live.before
    // and keep live.before / live.lastRendered synchronized so we never disturb live dictation.
    if (live && live.field === field && Array.isArray(patches) && patches.length) {
      const res = applySpeechPatches(live.before, patches, { rangeStart: 0, rangeEnd: live.before.length });
      if (!res.applied.length) return { ok: false, applied: [] };
      const oldBefore = live.before;
      if (val.startsWith(oldBefore)) {
        const diff = computeMinimalTextEdits(oldBefore, res.text);
        live.before = res.text;
        patchFieldTextSurgically(field, 0, oldBefore, res.text, {
          hunks: diff.hunks,
          preserveCaret: true
        });
        live.lastRendered = field.value;
        if (!live.composing && diff.hunks.length) {
          visualSpans = mapVisualSpansAcrossEdits(visualSpans, diff.hunks, field.value, 0, Date.now());
          renderVisualMirror(field);
        }
        return { ok: true, applied: res.applied };
      }
      return { ok: false, applied: [] };
    }

    if (Array.isArray(patches) && patches.length) {
      const res = applySpeechPatches(val, patches, { rangeStart: 0, rangeEnd: val.length });
      if (res.applied.length) {
        const diff = computeMinimalTextEdits(val, res.text);
        patchFieldTextSurgically(field, 0, val, res.text, {
          hunks: diff.hunks,
          preserveCaret: true
        });
        if (diff.hunks.length) {
          visualSpans = mapVisualSpansAcrossEdits(visualSpans, diff.hunks, field.value, 0, Date.now());
          renderVisualMirror(field);
        }
        return { ok: true, applied: res.applied };
      }
    }

    if (fallbackCommitted && fallbackRefined && replaceCommitted(fallbackCommitted, fallbackRefined)) {
      return { ok: true, applied: [] };
    }
    return { ok: false, applied: [] };
  }

  function showSpeechRestoreToast(committed, currentText, restoreText, prefix, appliedPatches = []) {
    if (!committed || (!restoreText && !appliedPatches.length)) return;
    if (!appliedPatches.length && currentText === restoreText) return;
    const summary = summarizePatchList(appliedPatches, restoreText, currentText, prefix);
    onToast(summary, 'success', {
      actionLabel: '还原原声',
      onAction: () => {
        let restored = false;
        if (appliedPatches.length && committed.field) {
          const reversePatches = appliedPatches
            .slice()
            .reverse()
            .filter(p => p.to)
            .map(p => ({ from: p.to, to: p.from }));
          if (reversePatches.length === appliedPatches.length) {
            restored = applyPatchesToField(committed.field, reversePatches).ok;
          }
        }
        if (!restored && restoreText) {
          restored = replaceCommitted({ field: committed.field, text: currentText }, restoreText);
        }
        if (restored) {
          onToast('已还原为原始语音识别文本', 'info');
        }
      }
    });
  }

  function replaceCommitted(committed, refined) {
    if (!committed || !refined || refined === committed.text) return false;
    const { field, text } = committed;
    const idx = field.value.lastIndexOf(text);
    if (idx < 0) return false;
    const diff = computeMinimalTextEdits(text, refined);
    patchFieldTextSurgically(field, idx, text, refined, {
      hunks: diff.hunks,
      preserveCaret: true
    });
    if (diff.hunks.length) {
      visualSpans = mapVisualSpansAcrossEdits(visualSpans, diff.hunks, field.value, idx, Date.now());
      renderVisualMirror(field);
    }
    return true;
  }

  async function stopAndTranscribe({ send = false } = {}) {
    if (uiState !== 'recording') return;
    const origin = recordingOrigin || currentTarget();
    const originKey = targetKey(origin);

    uiState = 'transcribing';
    transcribeLabel = '正在本地识别语音…';
    renderCaptureBar();
    updateTriggerButton();

    if (rolloverInFlight) {
      await rolloverInFlight.catch(() => {});
    }

    const sr = streamingRefine;
    streamingRefine = null;
    const hadCommittedSegments = committedSegmentCount > 0;
    const accumulatedDetached = detachedAccumulatedText;
    if (live && isCurrentTarget(origin)) syncUserEditIfNeeded();
    recordingOrigin = null;
    const field = document.getElementById('input');
    const liveSnap = live
      ? { before: live.before, after: live.after, frozenAsr: live.frozenAsr, userEdited: live.userEdited }
      : (() => {
          const isFocused = field && document.activeElement === field;
          const rawS = field && typeof field.selectionStart === 'number' ? field.selectionStart : (field ? field.value.length : 0);
          const rawE = field && typeof field.selectionEnd === 'number' ? field.selectionEnd : rawS;
          const useEnd = field && !isFocused && rawS === 0 && rawE === 0 && field.value.length > 0;
          const s = useEnd ? field.value.length : rawS;
          const e = useEnd ? field.value.length : rawE;
          return {
            before: field ? field.value.slice(0, s) : '',
            after: field ? field.value.slice(e) : '',
            frozenAsr: '',
            userEdited: false
          };
        })();

    let wavBytes = null;
    try {
      if (isEmbedded) {
        const res = await bridgeCall('workbench-voice-stop', { maxDurationSeconds: MAX_DURATION_SECONDS }, 30000);
        wavBytes = new Uint8Array(res.wavBuffer);
      } else if (standaloneRec) {
        const rec = standaloneRec;
        standaloneRec = null;
        const res = await rec.stop(MAX_DURATION_SECONDS);
        wavBytes = res.wavBytes;
      } else {
        throw new Error('未检测到活跃的录音会话。');
      }
    } catch (err) {
      if (hadCommittedSegments) {
        wavBytes = null;
      } else {
        if (isCurrentTarget(origin)) liveAbort();
        else liveDispose();
        uiState = 'idle';
        renderCaptureBar();
        updateTriggerButton();
        onToast(err.message || '音频采集失败。', 'error');
        return;
      }
    }

    // Release the mic & global uiState immediately so switching to another chat is never blocked;
    // the origin chat tracks its own pending status in pendingJobs until ASR + AI refine + send finish.
    uiState = 'idle';
    if (originKey) pendingJobs.set(originKey, '正在本地识别语音…');
    renderCaptureBar();
    updateTriggerButton();

    try {
      if (partialInFlight) await partialInFlight.catch(() => {});
      const { text, rawText } = wavBytes
        ? await transcribeWav(wavBytes, { withMeta: true })
        : { text: '', rawText: '' };
      if (!text) {
        abortStreamingRefine(sr);
        if (hadCommittedSegments) {
          if (isCurrentTarget(origin)) {
            if (live) liveCommit('');
          } else {
            liveDispose();
          }
          if (send) {
            if (originKey && hasPendingRefine(originKey)) {
              pendingJobs.set(originKey, 'AI 正在结合上下文谨慎校验用词…');
              renderCaptureBar();
              await waitForPendingRefine(originKey);
            }
            let finalFullText = composeAround(liveSnap.before, accumulatedDetached, liveSnap.after).trim();
            if (isCurrentTarget(origin) && field && field.value.trim()) {
              finalFullText = field.value.trim();
            }
            if (originKey) pendingJobs.delete(originKey);
            renderCaptureBar();
            updateTriggerButton();
            if (isCurrentTarget(origin)) clearVisualMirror();
            if (finalFullText) {
              if (onSendToTarget) {
                await onSendToTarget({ chatId: origin.chatId, hubPath: origin.hubPath, text: finalFullText });
              } else if (isCurrentTarget(origin)) {
                onSend?.();
              }
            }
            return;
          }
          if (originKey) pendingJobs.delete(originKey);
          renderCaptureBar();
          updateTriggerButton();
          return;
        }
        if (originKey) pendingJobs.delete(originKey);
        if (isCurrentTarget(origin)) liveAbort();
        else liveDispose();
        renderCaptureBar();
        updateTriggerButton();
        onToast('未检测到有效语音内容', 'info');
        return;
      }

      if (live && isCurrentTarget(origin)) {
        syncUserEditIfNeeded();
        liveSnap.before = live.before;
        liveSnap.after = live.after;
        liveSnap.frozenAsr = live.frozenAsr;
        liveSnap.userEdited = live.userEdited;
      }

      const baseSpeech = liveSnap.userEdited ? extractAsrSuffix(liveSnap.frozenAsr, text) : text;
      const effectiveRawSpeech = liveSnap.userEdited ? extractAsrSuffix(liveSnap.frozenAsr, rawText) : rawText;
      const streamMerged = applyStreamingPatchesToText(baseSpeech, sr);
      const effectiveSpeech = streamMerged.text;
      const tailToRefine = extractUnrefinedTail(effectiveSpeech, streamMerged.doneClauses);
      const detachedMergedSpeech = isCurrentTarget(origin)
        ? effectiveSpeech
        : appendAccumulatedText(accumulatedDetached, effectiveSpeech);
      const rawFullText = composeAround(liveSnap.before, detachedMergedSpeech, liveSnap.after);
      let committed = null;
      if (isCurrentTarget(origin)) {
        if (!live) liveBegin();
        committed = liveCommit(effectiveSpeech);
      } else {
        liveDispose();
        if (!send && origin.chatId) {
          onUpdateDraft?.(origin.chatId, null, rawFullText);
        }
      }

      const useAi = isCloudAiRefineEnabled() && tailToRefine.length >= 2;
      abortStreamingRefine(sr);

      if (send) {
        let finalSpeech = effectiveSpeech;
        let finalPatches = [];
        if (originKey && hasPendingRefine(originKey)) {
          pendingJobs.set(originKey, 'AI 正在结合上下文谨慎校验用词…');
          renderCaptureBar();
          await waitForPendingRefine(originKey);
        }
        if (useAi) {
          if (originKey) pendingJobs.set(originKey, 'AI 正在结合上下文谨慎校验用词…');
          renderCaptureBar();
          const res = await refineText(tailToRefine, origin.chatId, {
            draftBefore: liveSnap.before + effectiveSpeech.slice(0, Math.max(0, effectiveSpeech.length - tailToRefine.length)),
            draftAfter: liveSnap.after
          });
          finalPatches = res.patches || [];
          finalSpeech = finalPatches.length
            ? applySpeechPatches(effectiveSpeech, finalPatches).text
            : (tailToRefine === effectiveSpeech ? (res.text || effectiveSpeech) : effectiveSpeech.slice(0, effectiveSpeech.length - tailToRefine.length) + (res.text || tailToRefine));
        }

        const detachedFinalSpeech = isCurrentTarget(origin)
          ? finalSpeech
          : appendAccumulatedText(accumulatedDetached, finalSpeech);
        let finalFullText = composeAround(liveSnap.before, detachedFinalSpeech, liveSnap.after).trim();
        if (isCurrentTarget(origin)) {
          if (finalPatches.length || finalSpeech !== effectiveSpeech) {
            const patched = applyPatchesToField(field, finalPatches, {
              fallbackCommitted: committed,
              fallbackRefined: finalSpeech
            });
            if (!patched.ok && field && effectiveSpeech && finalSpeech !== effectiveSpeech) {
              const idx = field.value.lastIndexOf(effectiveSpeech);
              if (idx >= 0) {
                field.value = field.value.slice(0, idx) + finalSpeech + field.value.slice(idx + effectiveSpeech.length);
                try { field.setSelectionRange(field.value.length, field.value.length); } catch {}
                onInputChanged?.();
              }
            }
          }
          if (field && field.value.trim()) finalFullText = field.value.trim();
        }

        if (originKey) pendingJobs.delete(originKey);
        renderCaptureBar();
        updateTriggerButton();
        if (isCurrentTarget(origin)) clearVisualMirror();

        if (onSendToTarget) {
          await onSendToTarget({ chatId: origin.chatId, hubPath: origin.hubPath, text: finalFullText });
        } else if (isCurrentTarget(origin)) {
          onSend?.();
        }
        return;
      }

      if (originKey) pendingJobs.delete(originKey);
      renderCaptureBar();
      updateTriggerButton();
      if (useAi) {
        const controller = new AbortController();
        const task = { controller, promise: null, waitingToSend: false, skipped: false };
        if (originKey) {
          let set = activeRefines.get(originKey);
          if (!set) { set = new Set(); activeRefines.set(originKey, set); }
          set.add(task);
          renderRefineChip();
        }
        task.promise = refineText(tailToRefine, origin.chatId, {
          draftBefore: liveSnap.before + effectiveSpeech.slice(0, Math.max(0, effectiveSpeech.length - tailToRefine.length)),
          draftAfter: liveSnap.after,
          controller
        }).then(res => {
          if (task.skipped || res.aborted) return;
          const tailPatches = res.patches || [];
          const tailOut = res.text || tailToRefine;
          const finalText = tailPatches.length
            ? applySpeechPatches(effectiveSpeech, tailPatches).text
            : (tailToRefine === effectiveSpeech
                ? tailOut
                : effectiveSpeech.slice(0, effectiveSpeech.length - tailToRefine.length) + tailOut);
          const allPatches = [...streamMerged.applied, ...tailPatches];
          const restoreTarget = effectiveRawSpeech || baseSpeech;
          if (tailPatches.length || finalText !== effectiveSpeech) {
            if (isCurrentTarget(origin)) {
              const applied = applyPatchesToField(committed?.field || field, tailPatches, {
                fallbackCommitted: committed,
                fallbackRefined: finalText
              });
              if (applied.ok) {
                showSpeechRestoreToast(committed, finalText, restoreTarget, 'AI 已校正语音', [...streamMerged.applied, ...applied.applied]);
              }
            } else if (origin.chatId) {
              onUpdateDraft?.(origin.chatId, effectiveSpeech, finalText, composeAround(liveSnap.before, finalText, liveSnap.after));
            }
          } else if (isCurrentTarget(origin) && streamMerged.applied.length) {
            showSpeechRestoreToast(committed, effectiveSpeech, restoreTarget, 'AI 已校正语音', streamMerged.applied);
          } else if (isCurrentTarget(origin) && restoreTarget !== effectiveSpeech) {
            showSpeechRestoreToast(committed, effectiveSpeech, restoreTarget, '已清理语音语气词');
          }
        }).finally(() => {
          if (originKey) {
            const set = activeRefines.get(originKey);
            if (set) {
              set.delete(task);
              if (!set.size) activeRefines.delete(originKey);
            }
            renderRefineChip();
          }
        });
      } else if (isCurrentTarget(origin) && streamMerged.applied.length) {
        showSpeechRestoreToast(committed, effectiveSpeech, effectiveRawSpeech || baseSpeech, 'AI 已校正语音', streamMerged.applied);
      } else if (isCurrentTarget(origin) && effectiveRawSpeech && effectiveRawSpeech !== effectiveSpeech) {
        showSpeechRestoreToast(committed, effectiveSpeech, effectiveRawSpeech, '已清理语音语气词');
      }
    } catch (err) {
      if (originKey) pendingJobs.delete(originKey);
      if (isCurrentTarget(origin) && !hadCommittedSegments) liveAbort();
      else liveDispose();
      renderCaptureBar();
      updateTriggerButton();
      if (onError) onError(err, { layer: 'speech', code: err?.code || 'AG_SPEECH_ERROR' });
      else onToast(err.message || '本地语音识别失败。', 'error');
    }
  }

  async function cancel() {
    if (uiState === 'idle' || uiState === 'transcribing') return;
    recordingSessionId++;
    stopTimersAndAnimation();
    abortStreamingRefine(streamingRefine);
    streamingRefine = null;
    const origin = recordingOrigin;
    recordingOrigin = null;
    committedSegmentCount = 0;
    detachedAccumulatedText = '';
    lastPartialText = '';
    if (!origin || isCurrentTarget(origin)) liveAbort();
    else liveDispose();
    uiState = 'idle';
    hostLiveLevel = 0;
    renderCaptureBar();
    updateTriggerButton();
    if (isEmbedded) {
      void bridgeCall('workbench-voice-cancel', {}, 4000).catch(() => {});
    } else {
      standaloneRec?.dispose();
      standaloneRec = null;
    }
  }

  // Settings tab refs for non-clobbering SSE updates
  let modelCardHost = null;

  function renderSettingsModelBlock() {
    if (!modelCardHost) return;
    modelCardHost.replaceChildren();
    const st = serverStatus || {
      state: 'missing',
      engine: 'SenseVoice INT8 + Silero VAD',
      totalBytes: 241357257,
      diskBytes: 0,
      downloadedBytes: 0,
      progress: 0,
      workerRunning: false,
      modelDir: '~/Library/Application Support/AI Workbench/speech/models'
    };

    const head = document.createElement('div');
    head.className = 'voice-settings-head';
    const title = document.createElement('strong');
    title.textContent = `本地识别引擎：${st.engine}`;
    const badge = document.createElement('span');
    badge.className = 'voice-status-badge';
    if (st.state === 'ready') {
      badge.classList.add('is-ready');
      badge.textContent = '模型已就绪';
    } else if (st.state === 'downloading') {
      badge.classList.add('is-downloading');
      badge.textContent = `下载中 ${Math.round((st.progress || 0) * 100)}%`;
    } else if (st.state === 'error') {
      badge.classList.add('is-error');
      badge.textContent = '准备异常';
    } else {
      badge.textContent = '尚未下载';
    }
    head.append(title, badge);
    modelCardHost.append(head);

    const meta = document.createElement('div');
    meta.className = 'voice-settings-meta';
    const ramNote = st.workerRunning ? '运行中（5 分钟无语音后自动卸载释放）' : '空闲已释放（当前 0 MB 内存占用）';
    const line1 = document.createElement('div');
    line1.textContent = `磁盘占用：${formatBytes(st.diskBytes)} / ${formatBytes(st.totalBytes)} · 后台进程：${ramNote}`;
    const line2 = document.createElement('div');
    line2.className = 'voice-settings-path';
    line2.textContent = `模型目录：${st.modelDir}`;
    meta.append(line1, line2);
    modelCardHost.append(meta);

    if (st.state === 'downloading') {
      const prog = document.createElement('progress');
      prog.className = 'voice-progress';
      prog.max = 100;
      prog.value = Math.round((st.progress || 0) * 100);
      const sub = document.createElement('small');
      sub.className = 'voice-settings-sub';
      sub.textContent = `${formatBytes(st.downloadedBytes)} / ${formatBytes(st.totalBytes)}${st.currentFile ? ' · ' + st.currentFile : ''}${st.source ? ' · ' + st.source : ''}`;
      modelCardHost.append(prog, sub);
    }

    if (st.error) {
      const err = document.createElement('div');
      err.className = 'voice-prep-error';
      err.textContent = st.error;
      modelCardHost.append(err);
    }

    const actions = document.createElement('div');
    actions.className = 'voice-prep-actions';
    if (st.state === 'downloading') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'pill-btn';
      cancelBtn.textContent = '取消下载';
      cancelBtn.onclick = () => void cancelPreparation();
      actions.append(cancelBtn);
    } else if (st.state === 'ready') {
      const verifyBtn = document.createElement('button');
      verifyBtn.type = 'button';
      verifyBtn.className = 'pill-btn';
      verifyBtn.textContent = '校验文件完整性';
      verifyBtn.onclick = () => void startPreparation(true);

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'pill-btn';
      if (clearConfirmArmed) {
        clearBtn.classList.add('is-danger');
        clearBtn.textContent = '确认删除本地模型';
        clearBtn.onclick = async () => {
          clearConfirmArmed = false;
          try {
            const res = await api('speech/models', undefined, 'DELETE');
            serverStatus = await res.json();
            renderActiveViews();
            onToast('已清理本地语音模型', 'info');
          } catch (err) {
            onToast(err.message, 'error');
          }
        };
      } else {
        clearBtn.textContent = '清理本地模型';
        clearBtn.onclick = () => {
          clearConfirmArmed = true;
          renderSettingsModelBlock();
          setTimeout(() => {
            if (clearConfirmArmed) {
              clearConfirmArmed = false;
              renderSettingsModelBlock();
            }
          }, 4000);
        };
      }
      actions.append(verifyBtn, clearBtn);
    } else {
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'pill-btn is-primary';
      dlBtn.textContent = st.state === 'error' ? '重试下载模型' : '下载离线模型 (~230 MB)';
      dlBtn.onclick = () => void startPreparation(false);
      actions.append(dlBtn);
    }
    modelCardHost.append(actions);
  }

  async function renderSettingsSection(container) {
    clearConfirmArmed = false;
    settingsRoot = container;
    container.replaceChildren();

    const curPrefs = getPrefs?.() || {};
    const curLang = curPrefs.voiceLanguage || 'auto';
    const curDevice = curPrefs.voiceDeviceId || '';

    // 1. Recognition Language
    const langRow = document.createElement('div');
    langRow.className = 'setting-row';
    const langInfo = document.createElement('div');
    langInfo.className = 'setting-info';
    const langTitle = document.createElement('strong');
    langTitle.textContent = '语音识别语言';
    const langSub = document.createElement('small');
    langSub.textContent = '默认「自动」仅开启普通话与英文混说离线识别（已关闭其他语种防误识别）';
    langInfo.append(langTitle, langSub);

    const langSelect = document.createElement('select');
    langSelect.id = 'voice-language-select';
    langSelect.className = 'voice-select';
    const langs = serverStatus?.languages || FALLBACK_LANGUAGES;
    const validCurLang = langs.some(item => item.id === curLang) ? curLang : 'auto';
    for (const item of langs) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      langSelect.append(opt);
    }
    langSelect.value = validCurLang;
    langSelect.onchange = () => void savePrefs({ voiceLanguage: langSelect.value });
    langRow.append(langInfo, langSelect);

    // 1b. AI semantic correction toggle
    const aiRow = document.createElement('div');
    aiRow.className = 'setting-row';
    const aiInfo = document.createElement('div');
    aiInfo.className = 'setting-info';
    const aiTitle = document.createElement('strong');
    aiTitle.textContent = 'AI 上下文纠错';
    const aiSub = document.createElement('small');
    aiSub.textContent = '识别完成后结合对话上下文谨慎校验用词合理性，修正错字、残缺术语与口述标点（0 本机内存占用）';
    aiInfo.append(aiTitle, aiSub);
    const aiSelect = document.createElement('select');
    aiSelect.id = 'voice-ai-refine-select';
    aiSelect.className = 'voice-select';
    for (const [val, label] of [['on', '开启'], ['off', '关闭']]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      aiSelect.append(opt);
    }
    aiSelect.value = curPrefs.voiceAiRefine === false ? 'off' : 'on';
    aiSelect.onchange = () => void savePrefs({ voiceAiRefine: aiSelect.value === 'on' });
    aiRow.append(aiInfo, aiSelect);

    // 1c. Default spoken filler-word stripping toggle
    const fillerRow = document.createElement('div');
    fillerRow.className = 'setting-row';
    const fillerInfo = document.createElement('div');
    fillerInfo.className = 'setting-info';
    const fillerTitle = document.createElement('strong');
    fillerTitle.textContent = '自动去除口语语气词';
    const fillerSub = document.createElement('small');
    fillerSub.textContent = '默认过滤「呃、啊、呀、嗯」等无实义口语垫词，减少 Token 消耗与信息污染';
    fillerInfo.append(fillerTitle, fillerSub);
    const fillerSelect = document.createElement('select');
    fillerSelect.id = 'voice-strip-fillers-select';
    fillerSelect.className = 'voice-select';
    for (const [val, label] of [['on', '开启'], ['off', '关闭']]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      fillerSelect.append(opt);
    }
    fillerSelect.value = curPrefs.voiceStripFillers === false ? 'off' : 'on';
    fillerSelect.onchange = () => void savePrefs({ voiceStripFillers: fillerSelect.value === 'on' });
    fillerRow.append(fillerInfo, fillerSelect);

    // 2. Microphone Input Device
    const devRow = document.createElement('div');
    devRow.className = 'setting-row';
    const devInfo = document.createElement('div');
    devInfo.className = 'setting-info';
    const devTitle = document.createElement('strong');
    devTitle.textContent = '麦克风输入设备';
    const devSub = document.createElement('small');
    devSub.textContent = '由 DeepSeek Harness 主框架采集音频并重采样至 16kHz';
    devInfo.append(devTitle, devSub);

    const devControls = document.createElement('div');
    devControls.className = 'voice-device-controls';
    const devSelect = document.createElement('select');
    devSelect.id = 'voice-device-select';
    devSelect.className = 'voice-select';
    const fillDevices = (list) => {
      devSelect.replaceChildren();
      const defOpt = document.createElement('option');
      defOpt.value = '';
      defOpt.textContent = devicesSupported ? '跟随系统默认麦克风' : '当前环境不支持音频输入';
      devSelect.append(defOpt);
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        if (!d.deviceId || d.deviceId === 'default') continue;
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `麦克风 ${i + 1}`;
        devSelect.append(opt);
      }
      devSelect.value = [...devSelect.options].some(o => o.value === curDevice) ? curDevice : '';
      devSelect.disabled = !devicesSupported;
    };
    fillDevices(cachedDevices);
    devSelect.onchange = () => void savePrefs({ voiceDeviceId: devSelect.value });

    const refreshDevBtn = document.createElement('button');
    refreshDevBtn.type = 'button';
    refreshDevBtn.className = 'icon-btn';
    refreshDevBtn.title = '刷新设备列表';
    refreshDevBtn.setAttribute('aria-label', '刷新设备列表');
    refreshDevBtn.append(icon('refresh-outline', { size: 14 }));
    refreshDevBtn.onclick = async () => {
      fillDevices(await listDevices());
    };
    devControls.append(devSelect, refreshDevBtn);
    devRow.append(devInfo, devControls);

    // 3. Custom Speech Vocabulary Card (hot-reloaded, 0 extra memory)
    const vocabCard = document.createElement('div');
    vocabCard.className = 'voice-settings-card voice-vocab-card';

    const vocabHead = document.createElement('div');
    vocabHead.className = 'voice-settings-head';
    const vocabHeadInfo = document.createElement('div');
    vocabHeadInfo.className = 'setting-info';
    const vocabTitle = document.createElement('strong');
    vocabTitle.textContent = '个人专名词表';
    const vocabSub = document.createElement('small');
    vocabSub.textContent = '随时增删常用英文/专名与错词直修规则，保存即生效，无需重启工作台';
    vocabHeadInfo.append(vocabTitle, vocabSub);
    vocabHead.append(vocabHeadInfo);

    const termsBlock = document.createElement('div');
    termsBlock.className = 'voice-vocab-section';
    const termsLabel = document.createElement('div');
    termsLabel.className = 'voice-vocab-label';
    termsLabel.textContent = '常用专名（AI 纠错优先识别）';
    const termsChips = document.createElement('div');
    termsChips.className = 'voice-vocab-chips';
    const termsAddRow = document.createElement('div');
    termsAddRow.className = 'voice-vocab-add-row';
    const termInput = document.createElement('input');
    termInput.type = 'text';
    termInput.className = 'voice-vocab-input';
    termInput.placeholder = '输入词名（如 Agent、Token，可用逗号分隔多个）';
    const termAddBtn = document.createElement('button');
    termAddBtn.type = 'button';
    termAddBtn.className = 'pill-btn';
    termAddBtn.textContent = '添加';
    termsAddRow.append(termInput, termAddBtn);
    termsBlock.append(termsLabel, termsChips, termsAddRow);

    const fixesBlock = document.createElement('div');
    fixesBlock.className = 'voice-vocab-section';
    const fixesLabel = document.createElement('div');
    fixesLabel.className = 'voice-vocab-label';
    fixesLabel.textContent = '错词直修（0ms 本地直接替换）';
    const fixesChips = document.createElement('div');
    fixesChips.className = 'voice-vocab-chips';
    const fixesAddRow = document.createElement('div');
    fixesAddRow.className = 'voice-vocab-add-row';
    const fixWrongInput = document.createElement('input');
    fixWrongInput.type = 'text';
    fixWrongInput.className = 'voice-vocab-input';
    fixWrongInput.placeholder = '经常听错的词（如 托肯）';
    const fixArrow = document.createElement('span');
    fixArrow.className = 'voice-vocab-arrow';
    fixArrow.textContent = '→';
    const fixRightInput = document.createElement('input');
    fixRightInput.type = 'text';
    fixRightInput.className = 'voice-vocab-input';
    fixRightInput.placeholder = '改成（如 token）';
    const fixAddBtn = document.createElement('button');
    fixAddBtn.type = 'button';
    fixAddBtn.className = 'pill-btn';
    fixAddBtn.textContent = '添加';
    fixesAddRow.append(fixWrongInput, fixArrow, fixRightInput, fixAddBtn);
    fixesBlock.append(fixesLabel, fixesChips, fixesAddRow);

    vocabCard.append(vocabHead, termsBlock, fixesBlock);

    let vocabState = { terms: [], fixes: {} };
    let vocabSaving = false;

    const persistVocab = async (nextState, toastMsg = '') => {
      if (vocabSaving) return;
      vocabSaving = true;
      try {
        const res = await fetch('/api/speech/vocab', {
          method: 'PUT',
          headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify(nextState)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '保存词表失败');
        vocabState = {
          terms: Array.isArray(data.terms) ? data.terms : [],
          fixes: data.fixes && typeof data.fixes === 'object' ? data.fixes : {}
        };
        renderVocabChips();
        if (toastMsg) onToast(toastMsg, 'success');
      } catch (err) {
        onToast(err.message || '保存词表失败', 'error');
      } finally {
        vocabSaving = false;
      }
    };

    const renderVocabChips = () => {
      termsChips.replaceChildren();
      if (!vocabState.terms.length) {
        const empty = document.createElement('span');
        empty.className = 'voice-settings-sub';
        empty.textContent = '暂无常用专名，可在下方添加';
        termsChips.append(empty);
      } else {
        for (const term of vocabState.terms) {
          const chip = document.createElement('span');
          chip.className = 'voice-vocab-chip';
          const textEl = document.createElement('span');
          textEl.textContent = term;
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'voice-vocab-chip-del';
          delBtn.title = `删除「${term}」`;
          delBtn.setAttribute('aria-label', `删除 ${term}`);
          delBtn.append(icon('close-outline', { size: 11 }));
          delBtn.onclick = () => {
            const nextTerms = vocabState.terms.filter(t => t !== term);
            void persistVocab({ terms: nextTerms, fixes: vocabState.fixes });
          };
          chip.append(textEl, delBtn);
          termsChips.append(chip);
        }
      }

      fixesChips.replaceChildren();
      const fixEntries = Object.entries(vocabState.fixes || {});
      if (!fixEntries.length) {
        const empty = document.createElement('span');
        empty.className = 'voice-settings-sub';
        empty.textContent = '暂无错词直修规则';
        fixesChips.append(empty);
      } else {
        for (const [wrong, right] of fixEntries) {
          const chip = document.createElement('span');
          chip.className = 'voice-vocab-chip is-fix';
          const textEl = document.createElement('span');
          textEl.textContent = `${wrong} → ${right}`;
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'voice-vocab-chip-del';
          delBtn.title = `删除规则「${wrong} → ${right}」`;
          delBtn.setAttribute('aria-label', `删除规则 ${wrong}`);
          delBtn.append(icon('close-outline', { size: 11 }));
          delBtn.onclick = () => {
            const nextFixes = { ...vocabState.fixes };
            delete nextFixes[wrong];
            void persistVocab({ terms: vocabState.terms, fixes: nextFixes });
          };
          chip.append(textEl, delBtn);
          fixesChips.append(chip);
        }
      }
    };

    const handleAddTerms = () => {
      const raw = termInput.value.trim();
      if (!raw) return;
      const incoming = raw.split(/[,，、;\n]+/).map(s => s.trim()).filter(Boolean);
      if (!incoming.length) return;
      const nextTerms = [...vocabState.terms];
      const existingLower = new Set(nextTerms.map(t => t.toLowerCase()));
      let added = 0;
      for (const item of incoming) {
        if (item.length > 40 || existingLower.has(item.toLowerCase())) continue;
        existingLower.add(item.toLowerCase());
        nextTerms.push(item);
        added++;
      }
      termInput.value = '';
      if (!added) return;
      void persistVocab({ terms: nextTerms, fixes: vocabState.fixes }, `已添加 ${added} 个常用词`);
    };
    termAddBtn.onclick = handleAddTerms;
    termInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddTerms();
      }
    };

    const handleAddFix = () => {
      const wrong = fixWrongInput.value.trim();
      const right = fixRightInput.value.trim();
      if (!wrong || !right || wrong === right) return;
      const nextFixes = { ...vocabState.fixes, [wrong]: right };
      fixWrongInput.value = '';
      fixRightInput.value = '';
      void persistVocab({ terms: vocabState.terms, fixes: nextFixes }, `已添加直修规则「${wrong} → ${right}」`);
    };
    fixAddBtn.onclick = handleAddFix;
    fixRightInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddFix();
      }
    };

    const fetchVocab = async () => {
      try {
        const res = await api('speech/vocab');
        const data = await res.json();
        vocabState = {
          terms: Array.isArray(data.terms) ? data.terms : [],
          fixes: data.fixes && typeof data.fixes === 'object' ? data.fixes : {}
        };
        renderVocabChips();
      } catch {}
    };

    // 4. Model Readiness Card
    modelCardHost = document.createElement('div');
    modelCardHost.id = 'voice-settings-model-card';
    modelCardHost.className = 'voice-settings-card';

    container.append(langRow, aiRow, fillerRow, devRow, vocabCard, modelCardHost);
    renderSettingsModelBlock();

    await Promise.all([fetchStatus(), listDevices().then(fillDevices), fetchVocab()]);
  }

  updateTriggerButton();
  if (triggerBtn) {
    triggerBtn.onclick = () => {
      if (uiState === 'recording') void stopAndTranscribe();
      else if (uiState === 'idle') void startRecording();
    };
  }

  async function init() {
    await fetchStatus();
  }

  function onViewChanged() {
    if (uiState !== 'recording') clearVisualMirror();
    renderCaptureBar();
    renderRefineChip();
    updateTriggerButton();
  }

  return {
    init,
    handleHostMessage,
    handleServerStatus,
    renderSettingsSection,
    onViewChanged,
    cancel,
    hasPendingRefine,
    waitForPendingRefine,
    skipPendingRefines,
    isActive: () => uiState !== 'idle'
  };
}
