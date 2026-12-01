/**
 * Antigravity 2.0 Scheduled Automations (Sidecars) Manager.
 *
 * Reads & writes ~/.gemini/config/sidecars/<id>/sidecar.json using the official
 * Antigravity schedule sidecar schema (`builtin: "schedule"`, `CRON_TZ=<IANA> <cron>`,
 * `agentapi new-conversation [--reuse-conversation] -- <prompt>`).
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SAFE_SIDECAR_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const CRON_FIVE_FIELD_RE = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/;

export function getSidecarsDir() {
  return process.env.WORKBENCH_SIDECARS_DIR || join(homedir(), '.gemini/config/sidecars');
}

function getLocalTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  } catch {
    return 'Asia/Shanghai';
  }
}

function parseScheduleArgs(args) {
  const list = Array.isArray(args) ? args.map(String) : [];
  const rawCron = list[0] || '';
  let timezone = getLocalTimezone();
  let cron = rawCron.trim();
  const tzMatch = cron.match(/^(?:CRON_TZ|TZ)=([^\s]+)\s+(.+)$/);
  if (tzMatch) {
    timezone = tzMatch[1];
    cron = tzMatch[2].trim();
  }
  const reuseConversation = list.includes('--reuse-conversation');
  const sepIdx = list.indexOf('--');
  const prompt = sepIdx >= 0 ? list.slice(sepIdx + 1).join(' ').trim() : '';
  return { rawCron, timezone, cron, reuseConversation, prompt };
}

export function describeCronZh(cron) {
  const m = String(cron || '').trim().match(CRON_FIVE_FIELD_RE);
  if (!m) return cron || '未设置计划';
  const [, min, hour, dom, mon, dow] = m;
  const pad = v => String(v).padStart(2, '0');
  if (min.startsWith('*/') && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    return `每 ${min.slice(2)} 分钟执行`;
  }
  if (/^\d+$/.test(min) && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    return min === '0' ? '每小时整点执行' : `每小时第 ${min} 分执行`;
  }
  if (/^\d+$/.test(min) && /^\d+$/.test(hour) && dom === '*' && mon === '*') {
    const timeStr = `${pad(hour)}:${pad(min)}`;
    if (dow === '*') return `每天 ${timeStr}`;
    if (dow === '1-5') return `工作日（周一至周五）${timeStr}`;
    const dayMap = { '0': '周日', '7': '周日', '1': '周一', '2': '周二', '3': '周三', '4': '周四', '5': '周五', '6': '周六' };
    if (dayMap[dow]) return `每${dayMap[dow]} ${timeStr}`;
  }
  return `Cron: ${cron}`;
}

function atomicWriteJson(filePath, obj) {
  const tmp = filePath + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  renameSync(tmp, filePath);
}

export function listAutomations() {
  const dir = getSidecarsDir();
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    return { dir, timezone: getLocalTimezone(), items: [] };
  }
  const items = [];
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { entries = []; }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const filePath = join(dir, e.name, 'sidecar.json');
    const st = statSync(filePath, { throwIfNoEntry: false });
    if (!st?.isFile()) continue;
    try {
      const cfg = JSON.parse(readFileSync(filePath, 'utf8'));
      const isSchedule = cfg?.builtin === 'schedule';
      const parsed = isSchedule ? parseScheduleArgs(cfg.args) : { timezone: getLocalTimezone(), cron: '', reuseConversation: false, prompt: '' };
      items.push({
        id: e.name,
        builtin: String(cfg?.builtin || ''),
        isSchedule,
        name: String(cfg?.display_name || e.name),
        displayName: String(cfg?.display_name || e.name),
        description: String(cfg?.description || ''),
        cron: parsed.cron,
        cronLabel: isSchedule ? describeCronZh(parsed.cron) : (cfg?.builtin || '自定义 Sidecar'),
        timezone: parsed.timezone,
        reuseConversation: parsed.reuseConversation,
        prompt: parsed.prompt,
        enabled: cfg?.enabled !== false && cfg?.restart_policy !== 'never',
        restartPolicy: String(cfg?.restart_policy || 'always'),
        workspaceUris: Array.isArray(cfg?.agent_permissions?.workspace_uris) ? cfg.agent_permissions.workspace_uris : [],
        accessGrants: Array.isArray(cfg?.agent_permissions?.access_grants) ? cfg.agent_permissions.access_grants : [],
        filePath,
        updatedAt: Math.round(st.mtimeMs)
      });
    } catch {}
  }
  items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return { dir, timezone: getLocalTimezone(), items };
}

export function upsertAutomation(input = {}) {
  const rawId = String(input.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const id = rawId || ('task-' + randomUUID().slice(0, 8));
  if (!SAFE_SIDECAR_ID_RE.test(id)) throw Error('定时任务标识仅支持英文、数字、横线与下划线。');

  const displayName = String(input.displayName || input.name || '').trim().slice(0, 80);
  if (!displayName) throw Error('请填写定时任务名称。');

  const cron = String(input.cron || '').trim();
  if (!CRON_FIVE_FIELD_RE.test(cron)) {
    throw Error('请输入标准的 5 段 Cron 表达式（例如 0 9 * * * 表示每天 09:00）。');
  }
  const timezone = String(input.timezone || getLocalTimezone()).trim() || getLocalTimezone();
  const prompt = String(input.prompt || '').trim();
  if (!prompt || prompt.length > 12000) throw Error('请填写定时任务的执行指令（1～12000 字符）。');

  const reuseConversation = Boolean(input.reuseConversation);
  const enabled = input.enabled !== false;
  const description = String(input.description || '').trim().slice(0, 300) ||
    `${describeCronZh(cron)}（${timezone}）：${prompt.slice(0, 80)}`;

  const dir = join(getSidecarsDir(), id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const filePath = join(dir, 'sidecar.json');

  let existing = {};
  try { existing = JSON.parse(readFileSync(filePath, 'utf8')); } catch {}

  const args = [`CRON_TZ=${timezone} ${cron}`];
  if (reuseConversation) args.push('--reuse-conversation');
  args.push('agentapi', 'new-conversation', '--', prompt);

  const next = {
    ...existing,
    builtin: 'schedule',
    args,
    restart_policy: enabled ? 'always' : 'never',
    enabled,
    display_name: displayName,
    description
  };

  if (Array.isArray(input.workspaceUris) || Array.isArray(input.accessGrants)) {
    next.agent_permissions = {
      ...(existing.agent_permissions || {}),
      ...(Array.isArray(input.workspaceUris) ? { workspace_uris: input.workspaceUris.filter(Boolean) } : {}),
      ...(Array.isArray(input.accessGrants) ? { access_grants: input.accessGrants.filter(Boolean) } : {})
    };
  }

  atomicWriteJson(filePath, next);
  return listAutomations().items.find(x => x.id === id) || null;
}

export function toggleAutomation(id, enabled) {
  if (!SAFE_SIDECAR_ID_RE.test(String(id || ''))) throw Error('无效的定时任务标识。');
  const filePath = join(getSidecarsDir(), id, 'sidecar.json');
  if (!statSync(filePath, { throwIfNoEntry: false })?.isFile()) {
    throw Error('找不到该定时任务。');
  }
  const cfg = JSON.parse(readFileSync(filePath, 'utf8'));
  const on = Boolean(enabled);
  cfg.enabled = on;
  cfg.restart_policy = on ? 'always' : 'never';
  atomicWriteJson(filePath, cfg);
  return listAutomations().items.find(x => x.id === id) || null;
}

export function deleteAutomation(id) {
  if (!SAFE_SIDECAR_ID_RE.test(String(id || ''))) throw Error('无效的定时任务标识。');
  const dir = join(getSidecarsDir(), id);
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw Error('找不到该定时任务。');
  }
  rmSync(dir, { recursive: true, force: true });
  return { ok: true, id };
}
