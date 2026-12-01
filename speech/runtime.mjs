import { createHash, randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  MODEL_ID,
  SUPPORTED_LANGUAGES,
  MODEL_ASSETS,
  TOTAL_MODEL_BYTES,
  SPEECH_LIMITS
} from './assets.mjs';
import { validateWave } from './wave.mjs';

const SUPPORTED_LANG_SET = new Set(SUPPORTED_LANGUAGES.map(l => l.id));

function makeError(message, statusCode, code) {
  const err = new Error(message);
  if (statusCode) err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function detectProxies() {
  const envHttps = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
  const envAll = process.env.ALL_PROXY || process.env.all_proxy || '';
  let httpProxy = envHttps.trim();
  let socksProxy = envAll.trim().startsWith('socks') ? envAll.trim() : '';
  if (!httpProxy && !socksProxy && process.platform === 'darwin') {
    try {
      const out = execFileSync('/usr/sbin/scutil', ['--proxy'], { encoding: 'utf8', timeout: 3000 });
      const getVal = (key) => {
        const m = out.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'm'));
        return m ? m[1].trim() : '';
      };
      if (getVal('HTTPSEnable') === '1' && getVal('HTTPSProxy') && getVal('HTTPSPort')) {
        httpProxy = `http://${getVal('HTTPSProxy')}:${getVal('HTTPSPort')}`;
      } else if (getVal('HTTPEnable') === '1' && getVal('HTTPProxy') && getVal('HTTPPort')) {
        httpProxy = `http://${getVal('HTTPProxy')}:${getVal('HTTPPort')}`;
      }
      if (getVal('SOCKSEnable') === '1' && getVal('SOCKSProxy') && getVal('SOCKSPort')) {
        socksProxy = `socks5h://${getVal('SOCKSProxy')}:${getVal('SOCKSPort')}`;
      }
    } catch {}
  }
  return { httpProxy, socksProxy };
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function findSystemPython3() {
  const candidates = [
    process.env.WORKBENCH_PYTHON3,
    '/opt/homebrew/bin/python3',
    '/Library/Frameworks/Python.framework/Versions/Current/bin/python3',
    '/usr/local/bin/python3',
    '/usr/bin/python3'
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const ver = execFileSync(candidate, ['-c', 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")'], {
        encoding: 'utf8',
        timeout: 3000
      }).trim();
      const [maj, min] = ver.split('.').map(Number);
      if (maj > 3 || (maj === 3 && min >= 10)) return candidate;
    } catch {}
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'python3';
}

function runCommand(cmd, args, opts = {}, abortSignal) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => {
      stderr = (stderr + chunk.toString('utf8')).slice(-800);
    });

    const onAbort = () => {
      try { child.kill('SIGTERM'); } catch {}
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });

    child.once('error', err => {
      abortSignal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.once('close', code => {
      abortSignal?.removeEventListener('abort', onAbort);
      if (abortSignal?.aborted) return reject(makeError('已取消安装语音运行库。', 499, 'ABORTED'));
      if (code === 0) return resolve();
      reject(new Error(`${cmd} ${args.join(' ')} 失败（退出码 ${code}）${stderr ? ': ' + stderr.trim() : ''}`));
    });
  });
}

async function installPythonRuntime(venvDir, abortSignal) {
  const sysPy = findSystemPython3();
  const venvPy = join(venvDir, 'bin', 'python3');
  const venvPip = join(venvDir, 'bin', 'pip');
  if (!existsSync(venvPy)) {
    await runCommand(sysPy, ['-m', 'venv', venvDir], {}, abortSignal);
  }
  const pkgArgs = ['install', '--only-binary=:all:', 'sherpa-onnx==2.0.3', 'numpy'];
  try {
    await runCommand(venvPip, [...pkgArgs, '-i', 'https://pypi.tuna.tsinghua.edu.cn/simple'], {}, abortSignal);
  } catch (err) {
    if (err?.code === 'ABORTED' || abortSignal?.aborted) throw err;
    await runCommand(venvPip, pkgArgs, {}, abortSignal);
  }
}

/**
 * Manage on-demand SenseVoice INT8 + Silero VAD Python worker, model downloads, and transcription.
 */
export function createSpeechRuntime({ root, diagnostics = () => {}, onStatus = () => {} }) {
  const venvDir = process.env.WORKBENCH_SPEECH_VENV || join(root, 'speech', '.venv');
  const venvPython = join(venvDir, 'bin', 'python3');
  const workerScript = join(root, 'speech', 'worker.py');
  const speechDir = process.env.WORKBENCH_SPEECH_DIR || join(homedir(), 'Library/Application Support/AI Workbench/speech');
  const modelDir = join(speechDir, 'models', MODEL_ID);
  const idleTimeoutMs = Math.max(500, Number(process.env.WORKBENCH_SPEECH_IDLE_MS) || SPEECH_LIMITS.idleTimeoutMs);

  let preparePromise = null;
  let prepareController = null;
  let prepareError = '';
  let downloadingFile = '';
  let completedBytes = 0;
  let currentFileBytes = 0;
  let activeSource = '';

  let worker = null;
  let workerReadyPromise = null;
  let idleTimer = null;
  let inFlight = null;
  let disposed = false;

  function assetPath(name) {
    return join(modelDir, name);
  }

  function diskBytesQuick() {
    let total = 0;
    let allMatched = true;
    for (const asset of MODEL_ASSETS) {
      const st = statSync(assetPath(asset.name), { throwIfNoEntry: false });
      if (st?.isFile()) {
        total += st.size;
        if (st.size !== asset.size) allMatched = false;
      } else {
        allMatched = false;
      }
    }
    return { total, allMatched };
  }

  function isRuntimeInstalled() {
    if (!existsSync(venvPython) || !existsSync(workerScript)) return false;
    const libDir = join(venvDir, 'lib');
    try {
      for (const entry of readdirSync(libDir)) {
        if (!entry.startsWith('python')) continue;
        const pkgDir = join(libDir, entry, 'site-packages', 'sherpa_onnx');
        if (statSync(pkgDir, { throwIfNoEntry: false })?.isDirectory()) return true;
      }
    } catch {}
    return false;
  }

  function emitStatus() {
    if (disposed) return;
    try { onStatus(status()); } catch {}
  }

  function status() {
    const runtimeInstalled = isRuntimeInstalled();
    const { total: diskBytes, allMatched } = diskBytesQuick();
    const modelsReady = runtimeInstalled && allMatched;
    const isPreparing = Boolean(preparePromise);

    let state = 'missing';
    let downloadedBytes = diskBytes;
    if (isPreparing) {
      state = 'downloading';
      downloadedBytes = Math.min(TOTAL_MODEL_BYTES, completedBytes + currentFileBytes);
    } else if (prepareError) {
      state = modelsReady ? 'ready' : 'error';
    } else if (modelsReady) {
      state = 'ready';
    }

    const progress = state === 'ready'
      ? 1
      : TOTAL_MODEL_BYTES > 0
        ? Math.min(1, Math.max(0, downloadedBytes / TOTAL_MODEL_BYTES))
        : 0;

    return {
      state,
      engine: 'SenseVoice INT8 + Silero VAD',
      runtimeInstalled,
      modelsReady,
      modelDir,
      diskBytes,
      totalBytes: TOTAL_MODEL_BYTES,
      downloadedBytes,
      currentFile: isPreparing ? downloadingFile : '',
      progress,
      source: activeSource,
      workerRunning: Boolean(worker),
      idleTimeoutMs,
      error: isPreparing ? '' : prepareError,
      languages: SUPPORTED_LANGUAGES
    };
  }

  async function downloadAsset(asset, onProgress, abortSignal) {
    mkdirSync(modelDir, { recursive: true, mode: 0o700 });
    const target = assetPath(asset.name);
    const partPath = target + '.part';
    const { httpProxy, socksProxy } = detectProxies();

    const attempts = [];
    if (httpProxy) {
      attempts.push({ label: 'Hugging Face (HTTP Proxy)', url: 'https://huggingface.co' + asset.path, proxy: httpProxy, http11: true });
    }
    if (socksProxy) {
      attempts.push({ label: 'Hugging Face (SOCKS5 Proxy)', url: 'https://huggingface.co' + asset.path, proxy: socksProxy, http11: false });
    }
    if (httpProxy) {
      attempts.push({ label: 'hf-mirror (Proxy)', url: 'https://hf-mirror.com' + asset.path, proxy: httpProxy, http11: true });
    }
    attempts.push({ label: 'hf-mirror (直连)', url: 'https://hf-mirror.com' + asset.path, proxy: '', http11: false });
    if (!httpProxy && !socksProxy) {
      attempts.push({ label: 'Hugging Face (直连)', url: 'https://huggingface.co' + asset.path, proxy: '', http11: false });
    }

    let lastError = null;
    for (const attempt of attempts) {
      for (let retryIdx = 0; retryIdx < 3; retryIdx++) {
        if (abortSignal?.aborted) throw makeError('已取消模型下载。', 499, 'ABORTED');
        activeSource = attempt.label;
        downloadingFile = asset.name;
        onProgress(statSync(partPath, { throwIfNoEntry: false })?.size || 0);

        try {
          await new Promise((resolve, reject) => {
            const args = [
              '-sS', '-L', '--fail', '--connect-timeout', '20', '--retry', '3', '--retry-delay', '1',
              '-C', '-', '-o', partPath,
              ...(attempt.http11 ? ['--http1.1'] : []),
              ...(attempt.proxy ? ['-x', attempt.proxy] : []),
              attempt.url
            ];
            const child = spawn('/usr/bin/curl', args, { stdio: ['ignore', 'ignore', 'pipe'] });
            let stderr = '';
            child.stderr.on('data', chunk => {
              stderr = (stderr + chunk.toString('utf8')).slice(-600);
            });

            const poll = setInterval(() => {
              const sz = statSync(partPath, { throwIfNoEntry: false })?.size || 0;
              onProgress(sz);
            }, 250);

            const onAbort = () => {
              try { child.kill('SIGTERM'); } catch {}
            };
            abortSignal?.addEventListener('abort', onAbort, { once: true });

            child.once('error', (err) => {
              clearInterval(poll);
              abortSignal?.removeEventListener('abort', onAbort);
              reject(err);
            });
            child.once('close', (code) => {
              clearInterval(poll);
              abortSignal?.removeEventListener('abort', onAbort);
              if (abortSignal?.aborted) return reject(makeError('已取消模型下载。', 499, 'ABORTED'));
              if (code === 0) return resolve();
              reject(new Error(`curl ${attempt.label} 失败（退出码 ${code}）${stderr ? ': ' + stderr.trim() : ''}`));
            });
          });

          const st = statSync(partPath, { throwIfNoEntry: false });
          if (!st || st.size !== asset.size) {
            throw new Error(`${asset.name} 文件大小校验失败（期望 ${asset.size} 字节，实际 ${st?.size ?? 0} 字节）`);
          }
          const digest = await sha256File(partPath);
          if (digest !== asset.sha256) {
            throw new Error(`${asset.name} SHA-256 校验失败`);
          }
          renameSync(partPath, target);
          return;
        } catch (err) {
          if (abortSignal?.aborted) throw err;
          lastError = err;
          // Only remove partial file if integrity check failed; keep partial bytes on transient TLS drop so -C - resumes.
          if (String(err.message || '').includes('校验失败')) {
            rmSync(partPath, { force: true });
          }
          await new Promise(r => setTimeout(r, 400));
        }
      }
      rmSync(partPath, { force: true });
    }
    throw lastError || new Error(`下载 ${asset.name} 失败。`);
  }

  async function prepare({ force = false } = {}) {
    if (preparePromise) return preparePromise;
    prepareController = new AbortController();
    const signal = prepareController.signal;
    prepareError = '';
    completedBytes = 0;
    currentFileBytes = 0;
    downloadingFile = '';

    preparePromise = (async () => {
      try {
        if (!isRuntimeInstalled()) {
          downloadingFile = 'sherpa-onnx';
          emitStatus();
          diagnostics('正在安装本地语音识别 Python 运行库 sherpa-onnx…');
          await installPythonRuntime(venvDir, signal);
        }

        const pending = [];
        for (const asset of MODEL_ASSETS) {
          if (signal.aborted) throw makeError('已取消模型下载。', 499, 'ABORTED');
          const target = assetPath(asset.name);
          const st = statSync(target, { throwIfNoEntry: false });
          let valid = false;
          if (!force && st?.isFile() && st.size === asset.size) {
            valid = (await sha256File(target)) === asset.sha256;
          } else if (force && st?.isFile() && st.size === asset.size) {
            valid = (await sha256File(target)) === asset.sha256;
          }
          if (valid) {
            completedBytes += asset.size;
          } else {
            pending.push(asset);
          }
        }

        emitStatus();

        for (const asset of pending) {
          if (signal.aborted) throw makeError('已取消模型下载。', 499, 'ABORTED');
          downloadingFile = asset.name;
          currentFileBytes = 0;
          emitStatus();
          diagnostics(`正在下载语音模型文件 ${asset.name}…`);
          await downloadAsset(asset, (bytes) => {
            currentFileBytes = Math.min(asset.size, bytes);
            emitStatus();
          }, signal);
          completedBytes += asset.size;
          currentFileBytes = 0;
          emitStatus();
        }

        prepareError = '';
        downloadingFile = '';
        diagnostics('本地语音模型已准备就绪。');
      } catch (err) {
        if (err?.code === 'ABORTED' || signal.aborted) {
          prepareError = '';
        } else {
          prepareError = err.message || String(err);
          diagnostics('本地语音模型准备失败：' + prepareError);
        }
        throw err;
      } finally {
        preparePromise = null;
        prepareController = null;
        downloadingFile = '';
        currentFileBytes = 0;
        completedBytes = 0;
        emitStatus();
      }
    })();

    return preparePromise;
  }

  function cancelPrepare() {
    if (prepareController) {
      prepareController.abort();
    }
    return status();
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function scheduleIdleShutdown() {
    clearIdleTimer();
    idleTimer = setTimeout(() => {
      idleTimer = null;
      shutdownWorker('空闲超时释放内存');
    }, idleTimeoutMs);
    idleTimer.unref();
  }

  function shutdownWorker(reason = '') {
    clearIdleTimer();
    const cur = worker;
    worker = null;
    workerReadyPromise = null;
    if (!cur) return;
    if (reason) diagnostics(`本地语音识别进程已停止（${reason}）。`);
    try {
      cur.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n');
      cur.stdin.end();
    } catch {}
    const killTimer = setTimeout(() => {
      try { cur.kill('SIGKILL'); } catch {}
    }, 1000);
    killTimer.unref();
    emitStatus();
  }

  async function clearModels() {
    cancelPrepare();
    if (preparePromise) {
      await preparePromise.catch(() => {});
    }
    shutdownWorker('清理本地模型');
    rmSync(modelDir, { recursive: true, force: true });
    prepareError = '';
    activeSource = '';
    emitStatus();
    return status();
  }

  function ensureWorker() {
    if (worker && workerReadyPromise) return workerReadyPromise;
    clearIdleTimer();

    const child = spawn(venvPython, ['-u', workerScript], {
      cwd: root,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    worker = child;
    let stderrTail = '';
    child.stderr.on('data', chunk => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-600);
    });

    workerReadyPromise = new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        shutdownWorker('初始化超时');
        reject(makeError('本地语音引擎初始化超时。', 503, 'WORKER_TIMEOUT'));
      }, 30_000);
      timer.unref();

      const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg;
        try { msg = JSON.parse(trimmed); } catch { return; }

        if (msg.type === 'ready' && !settled) {
          settled = true;
          clearTimeout(timer);
          emitStatus();
          resolve(child);
          return;
        }
        if (msg.type === 'init_error' && !settled) {
          settled = true;
          clearTimeout(timer);
          reject(makeError('本地语音引擎加载失败：' + (msg.error || '未知错误'), 503, 'WORKER_INIT_ERROR'));
          return;
        }
        if (msg.type === 'result' && inFlight && msg.id === inFlight.id) {
          const pending = inFlight;
          inFlight = null;
          clearTimeout(pending.timer);
          scheduleIdleShutdown();
          if (msg.ok) pending.resolve({ text: msg.text || '', audioSeconds: msg.audioSeconds, inferenceSeconds: msg.inferenceSeconds });
          else pending.reject(makeError(msg.error || '语音识别失败。', 500, 'TRANSCRIBE_FAILED'));
        }
      });

      const handleExit = (errMsg) => {
        clearTimeout(timer);
        if (worker === child) {
          worker = null;
          workerReadyPromise = null;
        }
        clearIdleTimer();
        if (!settled) {
          settled = true;
          reject(makeError(errMsg, 503, 'WORKER_EXIT'));
        }
        if (inFlight) {
          const pending = inFlight;
          inFlight = null;
          clearTimeout(pending.timer);
          pending.reject(makeError(errMsg, 503, 'WORKER_EXIT'));
        }
        emitStatus();
      };

      child.once('error', err => handleExit('语音引擎启动失败：' + err.message));
      child.once('close', (code) => {
        if (disposed || worker !== child) return;
        handleExit(`语音引擎意外退出（${code ?? 'signal'}）${stderrTail ? ': ' + stderrTail.trim() : ''}`);
      });

      const initPayload = {
        type: 'init',
        model: assetPath('model.int8.onnx'),
        tokens: assetPath('tokens.txt'),
        vad: assetPath('silero_vad.onnx'),
        threads: SPEECH_LIMITS.threads,
        vadThreshold: SPEECH_LIMITS.vadThreshold,
        minSilenceSeconds: SPEECH_LIMITS.minSilenceSeconds,
        minSpeechSeconds: SPEECH_LIMITS.minSpeechSeconds,
        segmentSeconds: SPEECH_LIMITS.segmentSeconds,
        vadOnsetPaddingSeconds: SPEECH_LIMITS.vadOnsetPaddingSeconds,
        maxAudioBytes: SPEECH_LIMITS.maxAudioBytes
      };
      child.stdin.write(JSON.stringify(initPayload) + '\n');
    });

    return workerReadyPromise;
  }

  async function transcribe(wavBuffer, language = 'auto') {
    if (!SUPPORTED_LANG_SET.has(language)) {
      throw makeError(`不支持的语音语言：${language}`, 400, 'INVALID_LANGUAGE');
    }
    if (!(wavBuffer instanceof Uint8Array)) {
      throw makeError('请求缺少 WAV 音频数据。', 400, 'INVALID_AUDIO');
    }
    if (wavBuffer.byteLength > SPEECH_LIMITS.maxAudioBytes) {
      throw makeError('语音数据超过最大限制（4 MB）。', 400, 'AUDIO_TOO_LARGE');
    }
    try {
      validateWave(wavBuffer, SPEECH_LIMITS.maxAudioBytes / 32000);
    } catch (err) {
      throw makeError(err.message || '音频格式无效。', 400, 'INVALID_WAVE');
    }

    if (preparePromise) {
      throw makeError('本地语音模型正在准备中，请稍候完成。', 409, 'MODELS_PREPARING');
    }
    const { allMatched } = diskBytesQuick();
    if (!isRuntimeInstalled() || !allMatched) {
      throw makeError('本地语音模型尚未准备就绪，请先下载模型。', 412, 'MODELS_NOT_READY');
    }
    if (inFlight) {
      throw makeError('另一段语音正在识别，请稍候。', 409, 'TRANSCRIBE_BUSY');
    }

    clearIdleTimer();
    const child = await ensureWorker();
    const id = randomUUID();
    const audioBase64 = Buffer.from(wavBuffer.buffer, wavBuffer.byteOffset, wavBuffer.byteLength).toString('base64');

    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (inFlight && inFlight.id === id) {
          inFlight = null;
        }
        shutdownWorker('识别超时');
        reject(makeError('本地语音识别超时，请重试。', 504, 'TRANSCRIBE_TIMEOUT'));
      }, 60_000);
      timer.unref();
      inFlight = { id, resolve, reject, timer };
      try {
        child.stdin.write(JSON.stringify({ type: 'transcribe', id, audioBase64, language }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        if (inFlight && inFlight.id === id) inFlight = null;
        reject(makeError('向语音引擎发送音频失败：' + err.message, 503, 'WORKER_WRITE_FAILED'));
      }
    });
  }

  function dispose() {
    disposed = true;
    cancelPrepare();
    shutdownWorker();
  }

  return { status, prepare, cancelPrepare, clearModels, transcribe, dispose };
}
