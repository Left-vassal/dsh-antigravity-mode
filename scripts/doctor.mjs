#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGY_BIN, CLI_STATE_DIR, DATA_DIR, HISTORY_DB, HOME_DIR, ROOT_DIR } from '../config.mjs';

const HOME = HOME_DIR;
const DSH_APP = '/Applications/DeepSeek Harness.app';
const DSH_ASAR = path.join(DSH_APP, 'Contents/Resources/app.asar');
const CORDIS_PATCH = path.join(HOME, '.dsh/profiles/desktop/cordis.patch.yml');
const HOST_PLUGIN_ENTRY = path.join(ROOT_DIR, 'harness-plugin/host.mjs');
const MODE_ID = 'dsh-antigravity-mode-local';
const WORKBENCH_DATA_DIR = DATA_DIR;
const RECOVERY_DOC = path.join(ROOT_DIR, 'RECOVERY_AND_MAINTENANCE.md');

const BASELINE = {
  dshVersion: '0.2.2-rc.5',
  agyVersion: '1.5.20'
};

const args = new Set(process.argv.slice(2));
const AS_JSON = args.has('--json');
const ONLINE = args.has('--online');

const checks = [];

function record(id, label, status, detail, fixHint = '') {
  checks.push({ id, label, status, detail, ...(fixHint ? { fixHint } : {}) });
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// 1. Check DeepSeek Harness app & version
if (!fs.existsSync(DSH_APP)) {
  record(
    'dsh-app',
    'DeepSeek Harness 应用',
    'FAIL',
    `未找到 ${DSH_APP}`,
    `确认 DeepSeek Harness 安装路径，或直接使用独立逃生入口启动 ${path.join(ROOT_DIR, 'server.mjs')}。`
  );
} else {
  try {
    const plist = path.join(DSH_APP, 'Contents/Info.plist');
    const ver = execFileSync('/usr/bin/defaults', ['read', plist, 'CFBundleShortVersionString'], {
      encoding: 'utf8',
      timeout: 5000
    }).trim();
    if (ver === BASELINE.dshVersion) {
      record('dsh-app', 'DeepSeek Harness 版本', 'PASS', `${ver}（与基线一致）`);
    } else {
      record(
        'dsh-app',
        'DeepSeek Harness 版本',
        'WARN',
        `当前版本 ${ver}，已偏离记录基线 ${BASELINE.dshVersion}`,
        `DSH 已更新：请重点核对 cordis 挂载与 host/client 宿主契约是否兼容，详见 ${RECOVERY_DOC}`
      );
    }
  } catch (err) {
    record('dsh-app', 'DeepSeek Harness 版本', 'WARN', `读取版本号失败: ${err.message}`);
  }
}

// 2. Check ~/.dsh/profiles/desktop/cordis.patch.yml mount entry
if (!fs.existsSync(CORDIS_PATCH)) {
  record(
    'cordis-mount',
    'DSH 插件挂载配置',
    'FAIL',
    `未找到 ${CORDIS_PATCH}`,
    `请检查 DSH 是否重新初始化了配置目录；需要恢复 ${MODE_ID} -> ${HOST_PLUGIN_ENTRY}`
  );
} else {
  const raw = fs.readFileSync(CORDIS_PATCH, 'utf8');
  const hasId = raw.includes(MODE_ID);
  const hasPath = raw.includes(HOST_PLUGIN_ENTRY);
  if (hasId && hasPath) {
    record('cordis-mount', 'DSH 插件挂载配置', 'PASS', `已正确注册 ${MODE_ID} -> ${HOST_PLUGIN_ENTRY}`);
  } else if (hasId && !hasPath) {
    record(
      'cordis-mount',
      'DSH 插件挂载配置',
      'WARN',
      `存在 ${MODE_ID}，但路径未指向 ${HOST_PLUGIN_ENTRY}`,
      `将 ${CORDIS_PATCH} 中的 name 修正为 ${HOST_PLUGIN_ENTRY}`
    );
  } else {
    record(
      'cordis-mount',
      'DSH 插件挂载配置',
      'FAIL',
      `${CORDIS_PATCH} 中缺少 ${MODE_ID}（DSH 更新可能重置了插件挂载）`,
      `参照 ${path.join(ROOT_DIR, 'harness-plugin/mode.patch.yml')}，把 ${MODE_ID} 重新写入 ${CORDIS_PATCH} 并重启 DeepSeek Harness`
    );
  }
}

// 3. Check Node runtime candidates
function findNodeCandidates() {
  const candidates = [];
  if (path.basename(process.execPath) === 'node') candidates.push(process.execPath);
  candidates.push(path.join(HOME, '.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node'));
  const runtimesRoot = path.join(HOME, '.dsh/dsh-runtimes');
  try {
    for (const dir of fs.readdirSync(runtimesRoot, { withFileTypes: true })) {
      if (dir.isDirectory()) {
        candidates.push(path.join(runtimesRoot, dir.name, 'dependencies/node/bin/node'));
      }
    }
  } catch {}
  candidates.push('/opt/homebrew/bin/node', '/usr/local/bin/node');
  return [...new Set(candidates)];
}

const availableNodes = findNodeCandidates().filter((p) => {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
});

if (availableNodes.length) {
  record('node-runtime', 'Node 运行时探测', 'PASS', `可用路径: ${availableNodes.join(', ')}`);
} else {
  record(
    'node-runtime',
    'Node 运行时探测',
    'FAIL',
    '未找到可执行 Node 二进制文件',
    '检查 ~/.dsh/dsh-runtimes/ 或安装 Homebrew Node（/opt/homebrew/bin/node）'
  );
}

// 4. Inspect DSH app.asar contracts (read-only)
if (!fs.existsSync(DSH_ASAR)) {
  record('dsh-contracts', 'DSH 宿主契约探测', 'FAIL', `未找到 ${DSH_ASAR}`);
} else {
  try {
    const buf = fs.readFileSync(DSH_ASAR);
    const hasLayoutPkg = buf.includes('@deepseek-ai/dsh-client-ui-layout');
    const hasShellBottom = buf.includes('shell.bottom');
    const hasFetchRegister = buf.includes('fetch.register') || buf.includes('connection.fetch');
    const missing = [];
    if (!hasLayoutPkg) missing.push('@deepseek-ai/dsh-client-ui-layout');
    if (!hasShellBottom) missing.push('shell.bottom');
    if (!hasFetchRegister) missing.push('connection.fetch/fetch.register');

    if (missing.length === 0) {
      record(
        'dsh-contracts',
        'DSH 宿主契约探测',
        'PASS',
        'app.asar 包含 @deepseek-ai/dsh-client-ui-layout、shell.bottom 与 connection.fetch'
      );
    } else {
      record(
        'dsh-contracts',
        'DSH 宿主契约探测',
        'WARN',
        `app.asar 中缺失契约标识: ${missing.join(', ')}`,
        `DSH 宿主接口或插槽可能已变更，请按 ${RECOVERY_DOC} 检索新版 app.asar 并更新 harness-plugin/host.mjs 与 client.js`
      );
    }
  } catch (err) {
    record('dsh-contracts', 'DSH 宿主契约探测', 'WARN', `读取 app.asar 失败: ${err.message}`);
  }
}

// 5. Check agy CLI binary & optional online model/account probe
if (!fs.existsSync(AGY_BIN)) {
  record(
    'agy-cli',
    'agy CLI 可执行文件',
    'FAIL',
    `未找到 ${AGY_BIN}`,
    '检查 ~/Tools/antigravity-cli/bin/agy 或 ~/.local/bin/agy'
  );
} else {
  try {
    const agyVer = execFileSync(AGY_BIN, ['--version'], { encoding: 'utf8', timeout: 5000 }).trim();
    const note = agyVer === BASELINE.agyVersion
      ? `${agyVer}（与基线一致）`
      : `${agyVer}（记录基线 ${BASELINE.agyVersion}）`;
    record('agy-cli', 'agy CLI 版本', 'PASS', note);
  } catch (err) {
    record('agy-cli', 'agy CLI 版本', 'FAIL', `执行 agy --version 失败: ${err.message}`);
  }

  if (ONLINE) {
    try {
      const modelsOut = execFileSync(AGY_BIN, ['models'], { encoding: 'utf8', timeout: 15000 });
      const lines = modelsOut
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l && !l.startsWith('Fetching available models'));
      if (lines.length > 0) {
        record('agy-online', 'agy 账号与模型在线探测', 'PASS', `成功拉取 ${lines.length} 个可用模型（首项: ${lines[0].split(/\s+/)[0]}）`);
      } else {
        record(
          'agy-online',
          'agy 账号与模型在线探测',
          'FAIL',
          'agy models 未返回可用模型（可能是登录失效、配额耗尽或非付费权限受限）',
          `尝试运行 "${AGY_BIN} acp --login" 检查登录态，或按 ${RECOVERY_DOC}「Playbook 2」排查/导出历史记录`
        );
      }
    } catch (err) {
      const msg = String(err.stderr || err.stdout || err.message || '').trim().slice(0, 300);
      record(
        'agy-online',
        'agy 账号与模型在线探测',
        'FAIL',
        `执行 agy models 失败: ${msg || '未知错误'}`,
        `可能原因：未付费/配额耗尽、网络代理受阻或登录态过期。详见 ${RECOVERY_DOC}「Playbook 2」`
      );
    }
  } else {
    record(
      'agy-online',
      'agy 账号与模型在线探测',
      'PASS',
      '已跳过在线请求（加 --online 参数可实时检测账号/余额/模型连通性）'
    );
  }
}

// 6. Syntax check core JS/MJS & Speech worker files
const filesToCheck = [
  'config.mjs',
  'harness-plugin/host.mjs',
  'harness-plugin/lib/client.js',
  'acp.mjs',
  'errors.mjs',
  'server.mjs',
  'context.mjs',
  'artifacts-runtime.mjs',
  'automations-runtime.mjs',
  'policy-runtime.mjs',
  'workbench-fast-mcp.mjs',
  'speech/assets.mjs',
  'speech/wave.mjs',
  'speech/runtime.mjs',
  'web/ui.js',
  'web/error-center.js',
  'web/voice.js',
  'web/rightbar.js',
  'web/swarm-view.js',
  'web/markdown.js',
  'swarm/runtime.mjs',
  'title-runtime.mjs'
];
const syntaxErrors = [];
for (const rel of filesToCheck) {
  const abs = path.join(ROOT_DIR, rel);
  if (!fs.existsSync(abs)) {
    syntaxErrors.push(`${rel} (缺失)`);
    continue;
  }
  try {
    execFileSync(process.execPath, ['--check', abs], { encoding: 'utf8', timeout: 5000 });
  } catch (err) {
    syntaxErrors.push(`${rel}: ${String(err.stderr || err.message).trim().split('\n')[0]}`);
  }
}

const venvPy = path.join(ROOT_DIR, 'speech', '.venv', 'bin', 'python3');
const workerPy = path.join(ROOT_DIR, 'speech', 'worker.py');
if (!fs.existsSync(workerPy)) {
  syntaxErrors.push('speech/worker.py (缺失)');
} else if (fs.existsSync(venvPy)) {
  try {
    execFileSync(venvPy, ['-m', 'py_compile', workerPy], { encoding: 'utf8', timeout: 5000 });
  } catch (err) {
    syntaxErrors.push(`speech/worker.py: ${String(err.stderr || err.message).trim().split('\n')[0]}`);
  }
}

if (syntaxErrors.length === 0) {
  record('syntax', '工作台核心脚本语法检查', 'PASS', `全部 ${filesToCheck.length} 个 JS/MJS 脚本${fs.existsSync(venvPy) ? '与 speech/worker.py ' : ''}通过语法校验`);
} else {
  record(
    'syntax',
    '工作台核心脚本语法检查',
    'FAIL',
    `存在语法或缺失问题: ${syntaxErrors.join('; ')}`,
    '修复对应脚本语法错误后重启 DeepSeek Harness'
  );
}

// 7. Read-only check of user conversation database & CLI state dir
const dbStat = fs.statSync(HISTORY_DB, { throwIfNoEntry: false });
const cliStat = fs.statSync(CLI_STATE_DIR, { throwIfNoEntry: false });
if (dbStat?.isFile()) {
  record(
    'user-data',
    '本地对话数据库与 CLI 状态',
    'PASS',
    `history.sqlite 正常（${formatBytes(dbStat.size)}）；CLI 目录${cliStat?.isDirectory() ? '存在' : '待初始化'}`
  );
} else {
  record(
    'user-data',
    '本地对话数据库与 CLI 状态',
    'WARN',
    `尚未生成 ${HISTORY_DB}（新安装尚未开启对话属正常情况）`
  );
}

// 8. Offline SenseVoice STT runtime & model check (non-blocking WARN if not yet prepared)
const speechModelDir = path.join(
  WORKBENCH_DATA_DIR,
  'speech/models/sensevoice-zh-en-ja-ko-yue-2024-07-17'
);
const expectedSpeechFiles = [
  ['model.int8.onnx', 239233841],
  ['tokens.txt', 315894],
  ['silero_vad.onnx', 1807522]
];
const speechMissing = [];
if (!fs.existsSync(venvPy)) {
  speechMissing.push('speech/.venv');
} else {
  let hasSherpa = false;
  try {
    for (const d of fs.readdirSync(path.join(ROOT_DIR, 'speech/.venv/lib'))) {
      if (d.startsWith('python') && fs.existsSync(path.join(ROOT_DIR, 'speech/.venv/lib', d, 'site-packages/sherpa_onnx'))) {
        hasSherpa = true;
        break;
      }
    }
  } catch {}
  if (!hasSherpa) speechMissing.push('sherpa-onnx');
}
for (const [name, expectedSize] of expectedSpeechFiles) {
  const st = fs.statSync(path.join(speechModelDir, name), { throwIfNoEntry: false });
  if (!st?.isFile() || st.size !== expectedSize) speechMissing.push(name);
}
if (speechMissing.length === 0) {
  record(
    'speech-stt',
    '本地离线语音识别 (SenseVoice + Silero VAD)',
    'PASS',
    'Python sherpa-onnx 运行环境与 SenseVoice INT8 模型均已就绪（空闲 0 MB 内存）'
  );
} else {
  record(
    'speech-stt',
    '本地离线语音识别 (SenseVoice + Silero VAD)',
    'WARN',
    `尚未完整准备: ${speechMissing.join(', ')}`,
    '在 Antigravity 界面点击麦克风按钮或在「设置 -> 语音识别」中一键下载模型'
  );
}

// 9. Recent incidents (last 24h) from structured log
{
  const incPath = path.join(WORKBENCH_DATA_DIR, 'logs/incidents.jsonl');
  let fatal = 0, error = 0, latest = null;
  try {
    const cutoff = Date.now() - 86400000;
    for (const line of fs.readFileSync(incPath, 'utf8').trim().split('\n').slice(-500)) {
      try {
        const x = JSON.parse(line);
        if (Date.parse(x.timestamp) < cutoff) continue;
        if (x.severity === 'fatal') fatal++; else if (x.severity === 'error') error++;
        latest = x;
      } catch {}
    }
  } catch {}
  const detail = latest
    ? `24h 内崩溃 ${fatal} / 异常 ${error}；最近: [${latest.code}] HTTP=${latest.httpStatus ?? '-'} ${latest.incidentId} ${String(latest.message).slice(0, 80)}`
    : '24h 内无异常记录';
  record('incidents', '近期异常与崩溃记录', fatal ? 'WARN' : 'PASS', detail,
    latest ? `查看 ${path.join(WORKBENCH_DATA_DIR, 'logs/LATEST_AI_HANDOFF.md')}` : '');
}

const failCount = checks.filter(c => c.status === 'FAIL').length;
const warnCount = checks.filter(c => c.status === 'WARN').length;
const passCount = checks.filter(c => c.status === 'PASS').length;
const ok = failCount === 0;

if (AS_JSON) {
  console.log(JSON.stringify({
    ok,
    checkedAt: new Date().toISOString(),
    baseline: BASELINE,
    summary: { pass: passCount, warn: warnCount, fail: failCount },
    docs: RECOVERY_DOC,
    checks
  }, null, 2));
} else {
  console.log('=== DSH Antigravity 模式体检报告 (scripts/doctor.mjs) ===');
  console.log(`工作台目录: ${ROOT_DIR}`);
  console.log(`维护指南:   ${RECOVERY_DOC}\n`);
  for (const c of checks) {
    console.log(`[${c.status}] ${c.label}: ${c.detail}`);
    if (c.fixHint) console.log(`       建议: ${c.fixHint}`);
  }
  console.log(`\n汇总: ${passCount} 通过, ${warnCount} 警告, ${failCount} 失败`);
}

process.exit(ok ? 0 : 1);
