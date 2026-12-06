/**
 * Antigravity 2.0 Security & Permission Policy + MCP Server Config Manager.
 *
 * Manages:
 *  1. Global CLI security policy (~/.gemini/antigravity-cli/settings.json)
 *  2. Project-level policy overrides (stored via kv callback)
 *  3. MCP server inspection & enable/disable toggles (profile/.agents/mcp_config.json)
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { CLI_INSTALL_DIR } from './config.mjs';

const VALID_EXEC_POLICIES = new Set(['always-proceed', 'request-review', 'strict', 'proceed-in-sandbox']);
const VALID_ACCESS_POLICIES = new Set(['allow', 'ask', 'deny']);

export const DEFAULT_SECURITY_POLICY = {
  toolExecutionPolicy: 'request-review',
  terminalSandbox: false,
  nonWorkspaceFileAccess: 'ask',
  internetAccessPolicy: 'allow',
  commandAllowlist: [],
  commandDenylist: [],
  browserAllowlist: []
};

export function getCliSettingsPath() {
  return process.env.WORKBENCH_CLI_SETTINGS || join(homedir(), '.gemini/antigravity-cli/settings.json');
}

export function getMcpConfigPath(installDir = CLI_INSTALL_DIR) {
  return process.env.WORKBENCH_MCP_CONFIG || join(installDir, 'profile/.agents/mcp_config.json');
}

export function getCliMcpConfigPath() {
  return process.env.WORKBENCH_CLI_MCP_CONFIG || join(homedir(), '.gemini/config/mcp_config.json');
}

function atomicWriteJson(filePath, obj) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = filePath + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  renameSync(tmp, filePath);
}

function normalizeStringList(arr, maxItems = 100) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of arr) {
    const val = String(raw || '').trim().slice(0, 200);
    if (!val || seen.has(val)) continue;
    seen.add(val);
    out.push(val);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function normalizePolicyPatch(patch = {}, base = DEFAULT_SECURITY_POLICY) {
  const next = { ...base };
  if (VALID_EXEC_POLICIES.has(patch.toolExecutionPolicy)) next.toolExecutionPolicy = patch.toolExecutionPolicy;
  if (typeof patch.terminalSandbox === 'boolean') next.terminalSandbox = patch.terminalSandbox;
  if (VALID_ACCESS_POLICIES.has(patch.nonWorkspaceFileAccess)) next.nonWorkspaceFileAccess = patch.nonWorkspaceFileAccess;
  if (VALID_ACCESS_POLICIES.has(patch.internetAccessPolicy)) next.internetAccessPolicy = patch.internetAccessPolicy;
  if (Array.isArray(patch.commandAllowlist)) next.commandAllowlist = normalizeStringList(patch.commandAllowlist);
  if (Array.isArray(patch.commandDenylist)) next.commandDenylist = normalizeStringList(patch.commandDenylist);
  if (Array.isArray(patch.browserAllowlist)) next.browserAllowlist = normalizeStringList(patch.browserAllowlist);
  return next;
}

export function readGlobalSecurityPolicy() {
  const settingsPath = getCliSettingsPath();
  let raw = {};
  try {
    if (statSync(settingsPath, { throwIfNoEntry: false })?.isFile()) {
      raw = JSON.parse(readFileSync(settingsPath, 'utf8')) || {};
    }
  } catch {}
  const sec = raw.securityPolicy && typeof raw.securityPolicy === 'object' ? raw.securityPolicy : {};
  const policy = normalizePolicyPatch({
    toolExecutionPolicy: sec.toolExecutionPolicy ?? raw.toolExecutionPolicy,
    terminalSandbox: typeof sec.terminalSandbox === 'boolean' ? sec.terminalSandbox : raw.sandbox,
    nonWorkspaceFileAccess: sec.nonWorkspaceFileAccess ?? raw.nonWorkspaceFileAccess,
    internetAccessPolicy: sec.internetAccessPolicy ?? raw.internetAccessPolicy,
    commandAllowlist: sec.commandAllowlist ?? raw.commandAllowlist,
    commandDenylist: sec.commandDenylist ?? raw.commandDenylist,
    browserAllowlist: sec.browserAllowlist ?? raw.browserAllowlist
  }, DEFAULT_SECURITY_POLICY);
  return { settingsPath, policy };
}

export function writeGlobalSecurityPolicy(patch = {}) {
  const settingsPath = getCliSettingsPath();
  let raw = {};
  try {
    if (statSync(settingsPath, { throwIfNoEntry: false })?.isFile()) {
      raw = JSON.parse(readFileSync(settingsPath, 'utf8')) || {};
    }
  } catch {}
  const { policy: current } = readGlobalSecurityPolicy();
  const next = normalizePolicyPatch(patch, current);
  raw.securityPolicy = next;
  atomicWriteJson(settingsPath, raw);
  return { settingsPath, policy: next };
}

export function listMcpServersConfig(installDir = CLI_INSTALL_DIR) {
  const configPath = getMcpConfigPath(installDir);
  let servers = {};
  try {
    if (statSync(configPath, { throwIfNoEntry: false })?.isFile()) {
      servers = JSON.parse(readFileSync(configPath, 'utf8'))?.mcpServers || {};
    }
  } catch {}
  return {
    configPath,
    servers: Object.entries(servers).map(([id, cfg]) => {
      const command = typeof cfg?.command === 'string' ? cfg.command : '';
      const url = typeof cfg?.url === 'string' ? cfg.url : (typeof cfg?.serverUrl === 'string' ? cfg.serverUrl : '');
      return {
        id,
        enabled: cfg?.disabled !== true,
        transport: url ? 'http' : 'stdio',
        command,
        args: Array.isArray(cfg?.args) ? cfg.args : [],
        url,
        timeoutSeconds: Number(cfg?.timeoutSeconds) || 0
      };
    })
  };
}

export function setMcpServerEnabled(id, enabled, installDir = CLI_INSTALL_DIR) {
  const targetId = String(id || '').trim();
  if (!targetId) throw Error('请指定 MCP 服务器标识。');
  const configPath = getMcpConfigPath(installDir);
  if (!statSync(configPath, { throwIfNoEntry: false })?.isFile()) {
    throw Error('找不到 MCP 配置文件。');
  }
  const parsed = JSON.parse(readFileSync(configPath, 'utf8')) || {};
  const servers = parsed.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : {};
  if (!Object.prototype.hasOwnProperty.call(servers, targetId)) {
    throw Error(`找不到 MCP 服务器：${targetId}`);
  }
  const on = Boolean(enabled);
  if (on) delete servers[targetId].disabled;
  else servers[targetId].disabled = true;
  parsed.mcpServers = servers;
  atomicWriteJson(configPath, parsed);

  // Sync enable/disable state to terminal agy config when the same server ID is registered there.
  try {
    const cliConfigPath = getCliMcpConfigPath();
    if (cliConfigPath !== configPath && statSync(cliConfigPath, { throwIfNoEntry: false })?.isFile()) {
      const cliRaw = readFileSync(cliConfigPath, 'utf8').trim();
      if (cliRaw) {
        const cliParsed = JSON.parse(cliRaw) || {};
        const cliServers = cliParsed.mcpServers && typeof cliParsed.mcpServers === 'object' ? cliParsed.mcpServers : {};
        if (Object.prototype.hasOwnProperty.call(cliServers, targetId)) {
          cliServers[targetId].disabled = !on;
          cliParsed.mcpServers = cliServers;
          atomicWriteJson(cliConfigPath, cliParsed);
        }
      }
    }
  } catch {}

  return { id: targetId, enabled: on, configPath };
}

/**
 * Check whether a managed local bridge MCP server (e.g. gemini-desktop) is enabled in mcp_config.json.
 */
export function isManagedBridgeMcpEnabled(id = 'gemini-desktop', installDir = CLI_INSTALL_DIR) {
  const targetId = String(id || '').trim();
  if (!targetId) return false;
  try {
    const configPath = getMcpConfigPath(installDir);
    if (!statSync(configPath, { throwIfNoEntry: false })?.isFile()) return false;
    const servers = JSON.parse(readFileSync(configPath, 'utf8'))?.mcpServers || {};
    const cfg = servers[targetId];
    return Boolean(cfg && cfg.disabled !== true);
  } catch {
    return false;
  }
}

/**
 * Build per-session MCP server specs for managed local bridge plugins enabled in the workbench toggle.
 */
export function buildManagedBridgeMcpServers(installDir = CLI_INSTALL_DIR) {
  const managedIds = ['gemini-desktop'];
  let servers = {};
  try {
    const configPath = getMcpConfigPath(installDir);
    if (statSync(configPath, { throwIfNoEntry: false })?.isFile()) {
      servers = JSON.parse(readFileSync(configPath, 'utf8'))?.mcpServers || {};
    }
  } catch {
    return [];
  }
  const out = [];
  for (const id of managedIds) {
    const cfg = servers[id];
    if (!cfg || cfg.disabled === true) continue;
    const command = typeof cfg.command === 'string' ? cfg.command.trim() : '';
    if (!command) continue;
    const args = Array.isArray(cfg.args) ? cfg.args.map(a => String(a)) : [];
    if (args[0]?.startsWith('/') && !statSync(args[0], { throwIfNoEntry: false })?.isFile()) continue;
    out.push({ name: id, command, args, env: [] });
  }
  return out;
}
