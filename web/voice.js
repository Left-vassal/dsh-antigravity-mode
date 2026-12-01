const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_DURATION_SECONDS = 120;
const WAVEFORM_BARS = 80;

const FALLBACK_LANGUAGES = [
  { id: 'auto', label: '自动（中英混说）' },
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
  { id: 'yue', label: '粤语' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' }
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

      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (!aborted && ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = () => {
        if (!aborted) {
          dispose();
          onInterrupted?.('录音过程意外中断。');
        }
      };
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

  async function decodeChunksToWav(maxSec) {
    const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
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

  async function snapshot(maxSec) {
    if (!recorder || !context || recorder.state !== 'recording' || aborted) return null;
    await new Promise((resolve) => {
      const done = () => { recorder?.removeEventListener?.('dataavailable', done); resolve(); };
      try {
        recorder.addEventListener('dataavailable', done);
        recorder.requestData();
      } catch { resolve(); }
      setTimeout(resolve, 600);
    });
    if (aborted || !chunks.length) return null;
    return decodeChunksToWav(maxSec);
  }

  async function stop(maxSec) {
    if (!recorder || !context || recorder.state !== 'recording') {
      dispose();
      throw new Error('未录制到有效音频。');
    }
    try {
      await new Promise((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error('未录制到有效音频。'));
        recorder.stop();
      });
      stream?.getTracks().forEach(t => t.stop());
      if (aborted) throw new Error('录音已取消。');
      const res = await decodeChunksToWav(maxSec);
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

  return { start, stop, snapshot, dispose, amplitude };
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
  onToast,
  onError,
  getPrefs,
  savePrefs
}) {
  const isEmbedded = Boolean(window.parent && window.parent !== window);
  const triggerBtn = document.getElementById('voice-trigger');
  const controlsRow = document.querySelector('#compose .composer-controls');
  const captureRow = document.getElementById('voice-capture-row');
  const setupDock = document.getElementById('voice-setup-dock');

  let uiState = 'idle'; // idle | starting | recording | transcribing
  let transcribeLabel = '正在本地识别语音…';
  const pendingJobs = new Map(); // originKey -> status label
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
      stopTimersAndAnimation();
      uiState = 'idle';
      renderCaptureBar();
      updateTriggerButton();
      onToast(data.message || '录音已中断。', 'error');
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
    const draw = (now) => {
      if (uiState !== 'recording') return;
      if (now - previous >= 50) {
        previous = now;
        let next = currentAmplitude();
        for (const bar of bars) {
          const prevLevel = bar.level;
          bar.level = next;
          next = prevLevel;
          const halfH = 1 + Math.min(1, bar.level * 5) * 17;
          bar.el.setAttribute('y1', String(20 - halfH));
          bar.el.setAttribute('y2', String(20 + halfH));
        }
      }
      waveRaf = requestAnimationFrame(draw);
    };
    waveRaf = requestAnimationFrame(draw);

    tickTimer = setInterval(() => {
      if (timerLabel && uiState === 'recording') {
        const elapsed = (Date.now() - captureStartedAt) / 1000;
        timerLabel.textContent = formatTimer(elapsed);
      }
    }, 250);

    maxTimer = setTimeout(() => {
      if (uiState === 'recording') {
        onToast('已达到单段 120 秒上限，自动识别', 'info');
        void stopAndTranscribe();
      }
    }, MAX_DURATION_SECONDS * 1000);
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
      line.setAttribute('y1', '19');
      line.setAttribute('y2', '21');
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-width', '3');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('opacity', (0.25 + i / 120).toFixed(3));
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

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.id = 'voice-stop-btn';
      stopBtn.className = 'voice-stop-btn';
      stopBtn.setAttribute('aria-label', '结束录音并识别');
      stopBtn.title = '结束录音并识别';
      stopBtn.append(icon('stop-fill', { size: 14 }));
      stopBtn.onclick = () => void stopAndTranscribe();

      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.id = 'voice-send-btn';
      sendBtn.className = 'voice-stop-btn voice-send-btn';
      sendBtn.setAttribute('aria-label', '结束录音、识别后直接发送');
      sendBtn.title = '识别完成后直接发送';
      sendBtn.append(icon('paper-plane-outline', { size: 14 }));
      sendBtn.onclick = () => void stopAndTranscribe({ send: true });

      captureRow.append(cancelBtn, svg, timerEl, stopBtn, sendBtn);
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
            stopTimersAndAnimation();
            uiState = 'idle';
            renderCaptureBar();
            updateTriggerButton();
            onToast(msg, 'error');
          }
        });
        await standaloneRec.start();
      }

      if (uiState !== 'starting') {
        if (isEmbedded) void bridgeCall('workbench-voice-cancel', {}, 4000).catch(() => {});
        else { standaloneRec?.dispose(); standaloneRec = null; }
        return;
      }

      captureStartedAt = Date.now();
      uiState = 'recording';
      liveBegin();
      renderCaptureBar();
      updateTriggerButton();
      void partialLoop();
      if (getPrefs?.()?.voiceAiRefine !== false) {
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

  async function transcribeWav(wavBytes, { partial = false } = {}) {
    const lang = encodeURIComponent(getPrefs?.()?.voiceLanguage || 'auto');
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
    return String(data.text || '').trim();
  }

  // --- Live typewriter rendering into #input (edit-preserving) ---
  let live = null;
  const padFor = (before, text, after) => ({
    l: before && /[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(text) ? ' ' : '',
    r: after && /[A-Za-z0-9]$/.test(text) && /^[A-Za-z0-9]/.test(after) ? ' ' : ''
  });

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
    if (!live) return;
    clearInterval(live.timer);
    liveDetachListeners();
    live = null;
  }

  function liveBegin() {
    const field = document.getElementById('input');
    if (!field) return;
    if (live) liveDispose();
    const start = typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length;
    const end = typeof field.selectionEnd === 'number' ? field.selectionEnd : start;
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
      lastRendered: field.value,
      userEdited: false,
      composing: false,
      timer: 0,
      onCompStart: null,
      onCompEnd: null
    };
    state.onCompStart = () => { state.composing = true; };
    state.onCompEnd = () => {
      state.composing = false;
      syncUserEditIfNeeded();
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
    if (live.timer) {
      clearInterval(live.timer);
      live.timer = 0;
    }
    return true;
  }

  function composeAround(before, text, after) {
    const p = text ? padFor(before, text, after) : { l: '', r: '' };
    return before + p.l + text + p.r + after;
  }

  function liveRender(text) {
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

  function liveTick() {
    if (!live || live.composing) return;
    if (syncUserEditIfNeeded()) return;
    const { shown, target } = live;
    if (shown === target) { clearInterval(live.timer); live.timer = 0; return; }
    let common = 0;
    while (common < shown.length && common < target.length && shown[common] === target[common]) common++;
    if (common < shown.length) {
      live.shown = target.slice(0, common);
    } else {
      const remain = target.length - shown.length;
      const step = remain > 24 ? 3 : remain > 10 ? 2 : 1;
      live.shown = target.slice(0, shown.length + step);
    }
    live.fullShown = live.frozenAsr + live.shown;
    liveRender(live.shown);
  }

  function liveSetTarget(fullAsrText) {
    if (!live) return;
    syncUserEditIfNeeded();
    const nextSuffix = live.userEdited ? extractAsrSuffix(live.frozenAsr, fullAsrText) : fullAsrText;
    live.target = nextSuffix;
    if (!live.timer) live.timer = setInterval(liveTick, 32);
  }

  function liveCommit(text) {
    if (!live) return null;
    clearInterval(live.timer);
    syncUserEditIfNeeded();
    const { field, before, after } = live;
    live.shown = live.target = text;
    live.fullShown = live.frozenAsr + text;
    liveRender(text);
    liveDetachListeners();
    live = null;
    return { field, before, after, text };
  }

  function liveAbort() {
    if (!live) return;
    clearInterval(live.timer);
    syncUserEditIfNeeded();
    liveRender('');
    liveDetachListeners();
    live = null;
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
        const job = (async () => {
          let wav = null;
          if (isEmbedded) {
            const res = await bridgeCall('workbench-voice-snapshot', { maxDurationSeconds: MAX_DURATION_SECONDS }, 8000).catch(() => null);
            if (res?.wavBuffer) wav = new Uint8Array(res.wavBuffer);
          } else if (standaloneRec?.snapshot) {
            const res = await standaloneRec.snapshot(MAX_DURATION_SECONDS).catch(() => null);
            wav = res?.wavBytes || null;
          }
          if (!wav || wav.byteLength < 44 + 16000 * 2 * 0.4 || uiState !== 'recording') return;
          const text = await transcribeWav(wav, { partial: true }).catch(() => '');
          if (text && uiState === 'recording') liveSetTarget(text);
        })();
        partialInFlight = job;
        await job;
        partialInFlight = null;
      }
    } finally {
      partialLoopActive = false;
    }
  }

  async function refineText(text, targetChatId) {
    const chatId = targetChatId !== undefined ? String(targetChatId || '') : (getChatId?.() || '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const response = await fetch('/api/speech/refine', {
        method: 'POST',
        headers: { 'x-workbench-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, chatId }),
        signal: ctrl.signal
      });
      if (!response.ok) return text;
      const data = await response.json().catch(() => ({}));
      return String(data.text || text).trim() || text;
    } catch {
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  function replaceCommitted(committed, refined) {
    if (!committed || !refined || refined === committed.text) return false;
    const { field, text } = committed;
    const idx = field.value.lastIndexOf(text);
    if (idx < 0) return false;
    field.value = field.value.slice(0, idx) + refined + field.value.slice(idx + text.length);
    const caret = idx + refined.length;
    try { field.setSelectionRange(caret, caret); } catch {}
    onInputChanged?.();
    return true;
  }

  async function stopAndTranscribe({ send = false } = {}) {
    if (uiState !== 'recording') return;
    const origin = recordingOrigin || currentTarget();
    const originKey = targetKey(origin);
    if (live && isCurrentTarget(origin)) syncUserEditIfNeeded();
    recordingOrigin = null;
    const field = document.getElementById('input');
    const liveSnap = live
      ? { before: live.before, after: live.after, frozenAsr: live.frozenAsr, userEdited: live.userEdited }
      : {
          before: field ? field.value.slice(0, typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length) : '',
          after: field ? field.value.slice(typeof field.selectionEnd === 'number' ? field.selectionEnd : field.value.length) : '',
          frozenAsr: '',
          userEdited: false
        };

    uiState = 'transcribing';
    transcribeLabel = '正在本地识别语音…';
    renderCaptureBar();
    updateTriggerButton();

    let wavBytes;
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
      if (isCurrentTarget(origin)) liveAbort();
      else liveDispose();
      uiState = 'idle';
      renderCaptureBar();
      updateTriggerButton();
      onToast(err.message || '音频采集失败。', 'error');
      return;
    }

    // Release the mic & global uiState immediately so switching to another chat is never blocked;
    // the origin chat tracks its own pending status in pendingJobs until ASR + AI refine + send finish.
    uiState = 'idle';
    if (originKey) pendingJobs.set(originKey, '正在本地识别语音…');
    renderCaptureBar();
    updateTriggerButton();

    try {
      if (partialInFlight) await partialInFlight.catch(() => {});
      const text = await transcribeWav(wavBytes);
      if (!text) {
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

      const effectiveSpeech = liveSnap.userEdited ? extractAsrSuffix(liveSnap.frozenAsr, text) : text;
      const rawFullText = composeAround(liveSnap.before, effectiveSpeech, liveSnap.after);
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

      const useAi = getPrefs?.()?.voiceAiRefine !== false && effectiveSpeech.length >= 2;

      if (send) {
        let finalSpeech = effectiveSpeech;
        if (useAi) {
          if (originKey) pendingJobs.set(originKey, 'AI 正在根据上下文校正错字…');
          renderCaptureBar();
          finalSpeech = await refineText(effectiveSpeech, origin.chatId);
        }

        let finalFullText = composeAround(liveSnap.before, finalSpeech, liveSnap.after).trim();
        if (isCurrentTarget(origin)) {
          if (committed && finalSpeech !== effectiveSpeech) {
            replaceCommitted(committed, finalSpeech);
          } else if (field && effectiveSpeech && finalSpeech !== effectiveSpeech) {
            const idx = field.value.lastIndexOf(effectiveSpeech);
            if (idx >= 0) {
              field.value = field.value.slice(0, idx) + finalSpeech + field.value.slice(idx + effectiveSpeech.length);
              onInputChanged?.();
            }
          }
          if (field && field.value.trim()) finalFullText = field.value.trim();
        }

        if (originKey) pendingJobs.delete(originKey);
        renderCaptureBar();
        updateTriggerButton();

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
        void refineText(effectiveSpeech, origin.chatId).then(refined => {
          if (!refined || refined === effectiveSpeech) return;
          if (isCurrentTarget(origin)) {
            if (replaceCommitted(committed, refined)) onToast('AI 已根据上下文校正识别结果', 'success');
          } else if (origin.chatId) {
            onUpdateDraft?.(origin.chatId, effectiveSpeech, refined, composeAround(liveSnap.before, refined, liveSnap.after));
          }
        });
      }
    } catch (err) {
      if (originKey) pendingJobs.delete(originKey);
      if (isCurrentTarget(origin)) liveAbort();
      else liveDispose();
      renderCaptureBar();
      updateTriggerButton();
      if (onError) onError(err, { layer: 'speech', code: err?.code || 'AG_SPEECH_ERROR' });
      else onToast(err.message || '本地语音识别失败。', 'error');
    }
  }

  async function cancel() {
    if (uiState === 'idle' || uiState === 'transcribing') return;
    stopTimersAndAnimation();
    const origin = recordingOrigin;
    recordingOrigin = null;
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
    langSub.textContent = '默认「自动」支持中文、英文混合及常见语种离线识别';
    langInfo.append(langTitle, langSub);

    const langSelect = document.createElement('select');
    langSelect.id = 'voice-language-select';
    langSelect.className = 'voice-select';
    const langs = serverStatus?.languages || FALLBACK_LANGUAGES;
    for (const item of langs) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      langSelect.append(opt);
    }
    langSelect.value = curLang;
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
    aiSub.textContent = '识别完成后由快速模型结合对话上下文修正同音错字与专有名词（不改写语义）';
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

    // 3. Model Readiness Card
    modelCardHost = document.createElement('div');
    modelCardHost.id = 'voice-settings-model-card';
    modelCardHost.className = 'voice-settings-card';

    container.append(langRow, aiRow, devRow, modelCardHost);
    renderSettingsModelBlock();

    await Promise.all([fetchStatus(), listDevices().then(fillDevices)]);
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
    renderCaptureBar();
    updateTriggerButton();
  }

  return {
    init,
    handleHostMessage,
    handleServerStatus,
    renderSettingsSection,
    onViewChanged,
    cancel,
    isActive: () => uiState !== 'idle'
  };
}
