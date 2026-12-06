#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { AGY_BIN, CLI_INSTALL_DIR, CLI_STATE_DIR, DATA_DIR, HISTORY_DB, HOME_DIR, ROOT_DIR, WORKBENCH_VERSION } from '../config.mjs';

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
  agyVersion: '1.5.22'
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

// 6. Full-repo recursive discovery & syntax check for ALL JS/MJS + Speech worker files
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.venv', '__pycache__']);
const HISTORICAL_SNAPSHOT_ALLOWLIST = new Map([
  ['harness-plugin/desktop-before-mode.yml', '安装前 DSH 历史配置备份快照（非运行时代码，勿纳入开源发布）']
]);
const DOC_EXTENSIONS = new Set(['.md', '.txt']);
const BINARY_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.sqlite', '.db', '.onnx']);

function walkRepoFiles(dirAbs, prefix = '') {
  const out = [];
  for (const ent of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (ent.name === '.DS_Store') continue;
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    const abs = path.join(dirAbs, ent.name);
    if (ent.isDirectory()) {
      if (IGNORED_DIRS.has(ent.name)) continue;
      out.push(...walkRepoFiles(abs, rel));
    } else if (ent.isFile()) {
      out.push(rel);
    }
  }
  return out.sort();
}

const allRepoFiles = walkRepoFiles(ROOT_DIR);
const requiredRuntimeFiles = [
  'config.mjs',
  'server.mjs',
  'acp.mjs',
  'errors.mjs',
  'harness-plugin/host.mjs',
  'harness-plugin/lib/client.js',
  'web/index.html',
  'web/tokens.css',
  'web/ui.css',
  'web/version.js',
  'web/ui-kit.js',
  'web/ui.js'
];
const jsFilesToCheck = allRepoFiles.filter((rel) => rel.endsWith('.js') || rel.endsWith('.mjs'));
const syntaxErrors = [];
for (const reqRel of requiredRuntimeFiles) {
  if (!fs.existsSync(path.join(ROOT_DIR, reqRel))) {
    syntaxErrors.push(`${reqRel} (核心文件缺失)`);
  }
}
for (const rel of jsFilesToCheck) {
  const abs = path.join(ROOT_DIR, rel);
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
  record('syntax', '全仓脚本自动遍历与语法检查', 'PASS', `全仓遍历 ${allRepoFiles.length} 个文件，全部 ${jsFilesToCheck.length} 个 JS/MJS 脚本${fs.existsSync(venvPy) ? '与 speech/worker.py ' : ''}通过语法校验`);
} else {
  record(
    'syntax',
    '全仓脚本自动遍历与语法检查',
    'FAIL',
    `存在语法或缺失问题: ${syntaxErrors.join('; ')}`,
    '修复对应脚本语法错误后重启 DeepSeek Harness'
  );
}

// 7. Read-only check of user conversation database & CLI state dir
const dbStat = fs.statSync(HISTORY_DB, { throwIfNoEntry: false });
const cliStat = fs.statSync(CLI_STATE_DIR, { throwIfNoEntry: false });
if (dbStat?.isFile()) {
  const walStat = fs.statSync(`${HISTORY_DB}-wal`, { throwIfNoEntry: false });
  const walNote = walStat?.size ? ` + WAL ${formatBytes(walStat.size)}` : '';
  record(
    'user-data',
    '本地对话数据库与 CLI 状态',
    'PASS',
    `history.sqlite 正常（${formatBytes(dbStat.size)}${walNote}）；CLI 目录${cliStat?.isDirectory() ? '存在' : '待初始化'}`
  );

  // 7b. Single-chat main record size budget gate (<= 2 MB)
  try {
    const roDb = new DatabaseSync(HISTORY_DB, { open: true, readOnly: true });
    const rows = roDb.prepare('SELECT id, octet_length(record) AS bytes FROM chats ORDER BY bytes DESC').all();
    roDb.close();
    const MAX_RECORD_BYTES = 2 * 1024 * 1024;
    const oversized = rows.filter((r) => Number(r.bytes) > MAX_RECORD_BYTES);
    const maxBytes = rows.length ? Number(rows[0].bytes) : 0;
    if (oversized.length === 0) {
      record(
        'chat-record-budget',
        '单会话主记录体积门禁 (<= 2MB)',
        'PASS',
        `全部 ${rows.length} 条会话均在 2 MB 预算内（最大单条 ${formatBytes(maxBytes)}）`
      );
    } else {
      const topSample = oversized
        .slice(0, 3)
        .map((r) => `${String(r.id).slice(0, 8)}=${formatBytes(Number(r.bytes))}`)
        .join(', ');
      record(
        'chat-record-budget',
        '单会话主记录体积门禁 (<= 2MB)',
        'WARN',
        `检测到 ${oversized.length}/${rows.length} 条未瘦身大记录（${topSample}）`,
        `重启 DeepSeek Harness 后在「设置 -> 数据」点击「一键瘦身回收」，或运行 node ${path.join(ROOT_DIR, 'scripts/compact-db.mjs')}`
      );
    }
  } catch (err) {
    record('chat-record-budget', '单会话主记录体积门禁 (<= 2MB)', 'WARN', `只读统计会话体积失败: ${err.message}`);
  }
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

// 10. Unified DADS 3-Tier Design System & Architecture Consistency Gate
{
  const issues = [];
  const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

  // 10a. Single version source check
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'harness-plugin/package.json'), 'utf8'));
    if (pkg.version !== WORKBENCH_VERSION) {
      issues.push(`harness-plugin/package.json 版本 (${pkg.version}) 与 WORKBENCH_VERSION (${WORKBENCH_VERSION}) 不一致`);
    }
    for (const rel of ['acp.mjs', 'workbench-chats-mcp.mjs', 'workbench-fast-mcp.mjs']) {
      const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
      if (!src.includes('WORKBENCH_VERSION')) {
        issues.push(`${rel} 未接入统一版本常量 WORKBENCH_VERSION`);
      }
    }
  } catch (err) {
    issues.push(`版本一致性读取失败: ${err.message}`);
  }

  // 10b. Zero innerHTML/outerHTML/insertAdjacentHTML + canonical ES module graph + server asset registration
  const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'server.mjs'), 'utf8');
  const webDir = path.join(ROOT_DIR, 'web');
  const webFiles = fs.readdirSync(webDir).filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));
  const unsafeHtmlRe = /\.\s*(?:innerHTML|outerHTML|insertAdjacentHTML)\b/;
  const importRe = /\bfrom\s+['"](\.\/[^'"]+)['"]/g;

  for (const fname of webFiles) {
    const raw = fs.readFileSync(path.join(webDir, fname), 'utf8');
    const clean = stripJsComments(raw);
    if (unsafeHtmlRe.test(clean)) {
      issues.push(`web/${fname} 检测到禁止的 HTML 字符串注入属性`);
    }
    for (const m of clean.matchAll(importRe)) {
      const spec = m[1];
      if (spec.includes('?')) {
        issues.push(`web/${fname} 存在分裂模块实例的查询参数导入 (${spec})`);
      }
      const targetName = spec.replace(/^\.\//, '').split('?')[0];
      if (!fs.existsSync(path.join(webDir, targetName))) {
        issues.push(`web/${fname} 导入了不存在的文件 (${spec})`);
      } else if (!serverSrc.includes(`'/${targetName}'`)) {
        issues.push(`server.mjs 静态资源表未注册 /${targetName}`);
      }
    }
  }

  const indexHtml = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
  for (const m of indexHtml.matchAll(/\b(?:href|src)=["']\/([^"']+)["']/g)) {
    const ref = m[1];
    if (ref.includes('?')) {
      issues.push(`web/index.html 静态资源引用存在冗余 ?v= 查询串 (/${ref})`);
    }
    const cleanRef = ref.split('?')[0];
    if (!serverSrc.includes(`'/${cleanRef}'`)) {
      issues.push(`web/index.html 引用的 /${cleanRef} 未在 server.mjs 注册`);
    }
  }

  // 10c. Full-repo stale legacy path traversal + explicit historical allowlist (distinguishing runtime vs docs vs snapshots)
  const staleToken = ['Documents', 'Tools'].join('/');
  const selfRel = path.relative(ROOT_DIR, fileURLToPath(import.meta.url)).split(path.sep).join('/');
  const allowlistedHits = [];
  let scannedRuntimeCount = 0;
  let scannedDocCount = 0;
  for (const rel of allRepoFiles) {
    if (rel === selfRel) continue;
    const ext = path.extname(rel).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) continue;
    const abs = path.join(ROOT_DIR, rel);
    let txt = '';
    try {
      txt = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const isDoc = DOC_EXTENSIONS.has(ext);
    const isSnapshot = HISTORICAL_SNAPSHOT_ALLOWLIST.has(rel);
    if (isSnapshot) {
      if (txt.includes(staleToken)) {
        allowlistedHits.push(`${rel} (${HISTORICAL_SNAPSHOT_ALLOWLIST.get(rel)})`);
      }
      continue;
    }
    if (isDoc) scannedDocCount++;
    else scannedRuntimeCount++;
    if (txt.includes(staleToken)) {
      issues.push(`${isDoc ? '文档' : '运行时文件'} ${rel} 残留已废弃旧路径 (${staleToken})`);
    }
  }

  // 10d. CSS token integrity, brace balance, canonical dark-theme selector, live DOM selector parity, and !important ceiling
  const tokensCss = stripCssComments(fs.readFileSync(path.join(webDir, 'tokens.css'), 'utf8'));
  const uiCss = stripCssComments(fs.readFileSync(path.join(webDir, 'ui.css'), 'utf8'));
  for (const [name, css] of [['web/tokens.css', tokensCss], ['web/ui.css', uiCss]]) {
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    if (opens !== closes) {
      issues.push(`${name} 花括号不闭合 ({=${opens}, }=${closes})`);
    }
    if (css.includes('data-theme=')) {
      issues.push(`${name} 使用了错误的暗色属性选择器 data-theme=（应统一为 body[data-ds-dark-theme]）`);
    }
  }

  const domCorpus = indexHtml + '\n' + webFiles.map((f) => fs.readFileSync(path.join(webDir, f), 'utf8')).join('\n');
  const requiredLiveAnchors = ['compose', 'timeline', 'messages', 'primary-action', 'conv-header', 'compose-area', 'ui-badge', 'pill-btn', 'session-row', 'ws-row', 'md-table-card'];
  for (const anchor of requiredLiveAnchors) {
    if (!uiCss.includes(anchor) || !domCorpus.includes(anchor)) {
      issues.push(`核心选择器契约缺失或脱节: ${anchor}`);
    }
  }

  const definedVars = new Set();
  for (const m of (tokensCss + '\n' + uiCss).matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
    definedVars.add(m[1]);
  }
  const missingVars = new Set();
  for (const m of uiCss.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)\s*\)/g)) {
    if (!definedVars.has(m[1])) missingVars.add(m[1]);
  }
  if (missingVars.size > 0) {
    issues.push(`web/ui.css 存在未定义且无回退的幽灵变量: ${[...missingVars].join(', ')}`);
  }

  const importantCount = (uiCss.match(/!important/g) || []).length;
  if (importantCount > 20) {
    issues.push(`web/ui.css !important 数量超标 (${importantCount} > 20)，禁止追加暴力样式覆写块`);
  }

  const allowlistNote = allowlistedHits.length > 0
    ? `；显式豁免历史备份 ${allowlistedHits.length} 项 [${allowlistedHits.map((s) => s.split(' ')[0]).join(', ')}]`
    : '';

  if (issues.length === 0) {
    record(
      'design-system',
      '统一设计系统与全仓一致性门禁 (DADS)',
      'PASS',
      `全仓扫描（运行时 ${scannedRuntimeCount} + 文档 ${scannedDocCount}）、版本同源 (${WORKBENCH_VERSION})、零幽灵变量 (${definedVars.size} tokens)、!important=${importantCount}/20 合规${allowlistNote}`
    );
  } else {
    record(
      'design-system',
      '统一设计系统与全仓一致性门禁 (DADS)',
      'FAIL',
      issues.join('；'),
      '参照 AGENTS.md 与 web/tokens.css / web/ui-kit.js 的三层统一设计契约修复'
    );
  }
}

// 11. Always-loaded AGENTS.md & scaffold anti-pollution gate (Rule Hygiene)
{
  const hygieneIssues = [];
  const pollutionRules = [
    { name: '负面刷新禁词/宿主背景泄漏', re: /(?:Cmd|⌘)\s*\+\s*R|非浏览器|不是浏览器|不是网站|刷新无效/i },
    { name: '后台停车场/规则改写诱导泄漏', re: /项目分级停车场|固定三桶|整理停车场|apply_memory_curation|均视为未生效/ }
  ];
  const ruleTargets = [
    ['AGENTS.md', path.join(ROOT_DIR, 'AGENTS.md')],
    ['profile/AGENTS.md', path.join(CLI_INSTALL_DIR, 'profile/AGENTS.md')]
  ];
  let checkedFiles = 0;
  for (const [label, filePath] of ruleTargets) {
    if (!fs.existsSync(filePath)) continue;
    checkedFiles++;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const rule of pollutionRules) {
        if (rule.re.test(lines[i])) {
          hygieneIssues.push(`${label}:${i + 1} 存在${rule.name}`);
        }
      }
    }
  }
  const serverText = fs.readFileSync(path.join(ROOT_DIR, 'server.mjs'), 'utf8');
  const scaffoldSlice = serverText.match(/function buildDefaultProjectRules[\s\S]*?\n\}/)?.[0] || '';
  if (/整理停车场|固定三桶|_INDEX\.md/.test(scaffoldSlice)) {
    hygieneIssues.push('server.mjs buildDefaultProjectRules 仍向新建项目写入后台停车场术语');
  }
  if (hygieneIssues.length === 0) {
    record(
      'rule-hygiene',
      '常驻规则防污染门禁',
      'PASS',
      `已检查 ${checkedFiles} 份常驻 AGENTS.md 与新建项目脚手架模板，0 条负面禁词/后台流程泄漏`
    );
  } else {
    record(
      'rule-hygiene',
      '常驻规则防污染门禁',
      'FAIL',
      hygieneIssues.join('；'),
      '常驻规则只保留正向动作要求，禁止写入负面禁词或后台分拣流程'
    );
  }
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
