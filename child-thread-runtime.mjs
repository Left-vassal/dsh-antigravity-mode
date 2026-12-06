import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

export const OPENING_SOFT_LIMIT_CHARS = 1000;
export const OPENING_HARD_LIMIT_CHARS = 1200;
export const FOLLOWUP_SOFT_LIMIT_CHARS = 1200;
export const MAX_PHASES = 6;
export const MAX_CONSECUTIVE_AUTO_PHASES = 6;
export const AUTONOMY_MODES = Object.freeze(['phased_auto', 'plan_first', 'quick']);

const SAFE_CHAT_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

const PUBLISH_CHECKPOINT_RE =
  /\b(?:git\s+push|gh\s+repo|gh\s+release|npm\s+publish|deploy|release|pages)\b|推送|发版|发布|建仓|开源仓库|部署|上线|公开仓库|删除仓库|覆盖线上/i;
const AESTHETIC_CHECKPOINT_RE =
  /配图|生图|视觉|官网|首页|文案|主图|海报|定稿|审阅|挑刺|设计稿|ui\s*改版/i;

const SENSITIVE_ARCHIVE_PATTERNS = [
  { kind: 'PrivateKey', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]{16,4000}?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  { kind: 'OpenAI/AnthropicKey', re: /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'GoogleAPIKey', re: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { kind: 'GitHubToken', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{24,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/g },
  { kind: 'AWSKey', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'SlackToken', re: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g },
  { kind: 'BearerToken', re: /\bBearer\s+[A-Za-z0-9._-]{28,}\b/g },
  { kind: 'Password/Recovery', re: /(?:恢复码|recovery[\s_-]*codes?|password|passwd|api[\s_-]*secret|client[\s_-]*secret)\s*[:：=]\s*['"`]?([A-Za-z0-9!@#$%^&*_+\-=]{10,})['"`]?/gi }
];

const SENSITIVE_SEGMENT_RE =
  /(?:^\.env(?:\.|$)|^(?:id_rsa|id_ed25519|authorized_keys|known_hosts|\.npmrc|\.netrc|\.pypirc|\.ssh)$|(?:^|[._-])(?:credentials?|secrets?|tokens?|passwords?|private[-_]?keys?|recovery[-_]?codes?)(?:[._-]|$)|恢复码|\.(?:pem|key|p12|pfx|keystore|kdbx)$)/i;

const NOOP_ACK_RE =
  /^(?:收到|好的|明白|了解|知道了|正在处理|处理中|开始执行|没问题|ok|okay|got\s*it|ack|acknowledged|roger|working\s+on\s+it)[！!。.,，\s~～…]*$/i;

export class ChildThreadValidationError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'ChildThreadValidationError';
    this.code = code;
    this.status = status;
  }
}

export function charLen(value) {
  return [...String(value ?? '')].length;
}

export function normalizeAutonomyMode(raw) {
  const mode = String(raw || '').trim().toLowerCase();
  return AUTONOMY_MODES.includes(mode) ? mode : 'phased_auto';
}

function uniqueTrimmed(values, limit = 12, maxItemLen = 400) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of values) {
    const item = String(raw ?? '').trim().slice(0, maxItemLen);
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export function isSensitiveFilePath(filePath) {
  const raw = String(filePath ?? '').trim();
  if (!raw) return false;
  const segments = raw.split(/[\\/]+/).filter(Boolean);
  return segments.some((seg) => SENSITIVE_SEGMENT_RE.test(seg));
}

export function redactSecretsInBrief(text) {
  const input = String(text ?? '');
  if (!input || input.length < 12) return { text: input, redactedCount: 0, kinds: [] };
  let out = input;
  let redactedCount = 0;
  const kinds = new Set();
  for (const rule of SENSITIVE_ARCHIVE_PATTERNS) {
    rule.re.lastIndex = 0;
    out = out.replace(rule.re, (match) => {
      if (match.includes('[已自动脱敏') || match.includes('[已转存安全保险箱')) return match;
      redactedCount++;
      kinds.add(rule.kind);
      return `[已自动脱敏 · ${rule.kind}]`;
    });
  }
  return { text: out, redactedCount, kinds: [...kinds] };
}

function canonicalValue(v) {
  if (Array.isArray(v)) return v.map(canonicalValue);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      if (v[k] !== undefined && k !== 'idempotencyKey') out[k] = canonicalValue(v[k]);
    }
    return out;
  }
  return v;
}

export function computePayloadFingerprint(payload) {
  return createHash('sha256').update(JSON.stringify(canonicalValue(payload))).digest('hex');
}

export function isNoOpAckMessage(text) {
  const clean = String(text ?? '').trim();
  if (!clean || charLen(clean) > 48) return false;
  return NOOP_ACK_RE.test(clean);
}

export function validateFollowupKind(followupKind) {
  if (followupKind === undefined || followupKind === null || followupKind === '') return 'context';
  const kind = String(followupKind).trim();
  if (kind === 'context') return 'context';
  if (kind === 'new_task') {
    throw new ChildThreadValidationError(
      'NEW_TASK_REQUIRES_NEW_THREAD',
      '检测到任务已演变为新的独立目标（followupKind="new_task"），请改用 `create_thread` 开启干净的新子对话，避免污染原对话上下文与缓存。'
    );
  }
  throw new ChildThreadValidationError('INVALID_FOLLOWUP_KIND', `无效的 followupKind：${kind}（仅支持 "context" 或 "new_task"）。`);
}

/**
 * Strip unambiguous trailing service invitations while preserving code fences, blockquotes, and constraint questions.
 */
export function cleanAssistantReply(raw) {
  let cleaned = String(raw ?? '');
  if (!cleaned) return '';
  const offeredExample = /^(?:(?:要不要|是否需要|需不需要)我|我(?:用|给你|为你|帮你))[^\n？?]*(?:举例|举一组|例子|演示|整理成|排版)[^\n？?]*[？?]$/u;
  const invitation = /^(?:如果(?:你)?需要[，,]?我可以(?:帮你|为你)|需要我(?:帮你|为你)|如果你愿意[，,]?我可以(?:帮你|为你))(?:整理|生成|制作|改写|润色|排版|转换|导出|继续写|细化成)[^\n？?]*[？?。！!]?$/u;
  const versionInvitation = /^(?:如果你(?:想要|需要)(?:语气)?(?:更)?(?:口语|正式|简短|自然|通俗)(?:一点)?的版本[，,]我(?:也)?可以再(?:调整这句开头|改写一版|给你一个版本)[。！？!?]?|需要我再给你(?:一|另一个|一个)(?:版本|版)(?:吗|么)[？?])$/u;
  while (true) {
    const match = /\n(?:[ \t]*\n)*([^\n]+)[ \t\n]*$/.exec(cleaned);
    if (!match) return cleaned;
    const classification = match[1].trim().replace(/\*\*|__/g, '');
    const constraints = /预算|授权|风险|修改|删除|覆盖|部署|验收|还缺|请先|必须|才能|尚未|前提|否则|需要确认|待确认/;
    if (
      !(invitation.test(classification) || offeredExample.test(classification) || versionInvitation.test(classification)) ||
      constraints.test(classification) ||
      (!/[？?]$/.test(classification) &&
        !/^如果(?:你)?(?:需要|愿意)/.test(classification) &&
        !/^需要我(?:帮你|为你)(?:整理成|生成一|制作一|转换成|导出为)/.test(classification) &&
        !versionInvitation.test(classification)) ||
      /^(?: {4}|\t|[>])/u.test(match[1])
    ) {
      return cleaned;
    }
    let fence = null;
    for (const line of cleaned.slice(0, match.index + 1).split('\n')) {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker && !fence) fence = marker;
      else if (marker && marker[0] === fence?.[0] && marker.length >= fence.length) fence = null;
    }
    if (fence) return cleaned;
    cleaned = cleaned.slice(0, match.index);
  }
}

/**
 * Enforce human-style concise openings before creating or dispatching to a child thread.
 */
export function validateOpeningText(text, { isFirstTurn = true } = {}) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    throw new ChildThreadValidationError('EMPTY_OPENING', '请提供简短明确的消息内容。');
  }
  const limit = isFirstTurn ? OPENING_SOFT_LIMIT_CHARS : FOLLOWUP_SOFT_LIMIT_CHARS;
  const len = charLen(trimmed);
  if (len > limit) {
    const kindLabel = isFirstTurn ? '首条任务开场（initialMessage）' : '跨对话追发消息（message）';
    throw new ChildThreadValidationError(
      'OPENING_TOO_LONG',
      `${kindLabel} 当前为 ${len} 字，超过 ${limit} 字保护上限。` +
        `请像真人协作一样：只用几句话说清「核心目标、关键红线、第一步先看什么」，把规划权留给子对话自己；` +
        `如需附带长背景资料、用户原话或详细规格，请放进 \`brief\` 参数（系统会无损保存到本地 brief.md 并自动挂载，绝不截断）。`
    );
  }
  return trimmed;
}

function formatBriefMarkdown({ opening, constraints, references, briefText }) {
  const sections = ['## 核心目标 / 开场说明', opening];
  if (constraints.length) {
    sections.push(['## 关键红线与约束', ...constraints.map((c, i) => `${i + 1}. ${c}`)].join('\n'));
  }
  if (references.length) {
    sections.push(['## 相关文件与目录入口', ...references.map((r) => `- ${r}`)].join('\n'));
  }
  if (briefText) {
    sections.push(['## 详细背景资料', briefText].join('\n'));
  }
  return sections.join('\n\n') + '\n';
}

function writeBriefFileIdempotent(briefsDir, chatId, content) {
  const hash12 = createHash('sha256').update(content).digest('hex').slice(0, 12);
  const fullPath = join(briefsDir, `${chatId}-${hash12}.md`);
  mkdirSync(briefsDir, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(fullPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    const existing = readFileSync(fullPath, 'utf8');
    if (existing !== content) {
      writeFileSync(fullPath, content, { encoding: 'utf8', mode: 0o600 });
    }
  }
  return fullPath;
}

/**
 * Validate delegated message and persist any heavy background into a lossless local brief.md.
 */
export function prepareDelegatedMessage({
  text,
  brief = '',
  constraints = [],
  references = [],
  chatId = '',
  briefsDir = '',
  isFirstTurn = true,
  bypassLengthGuard = false
} = {}) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    throw new ChildThreadValidationError('EMPTY_OPENING', '请提供简短明确的消息内容。');
  }
  const opening = bypassLengthGuard
    ? trimmed
    : validateOpeningText(trimmed, { isFirstTurn });
  const briefText = String(brief ?? '').trim();
  const constraintList = uniqueTrimmed(constraints, 6, 300);
  const refList = uniqueTrimmed(references, 12, 300);

  const blockedRefs = refList.filter((r) => isSensitiveFilePath(r));
  if (blockedRefs.length) {
    throw new ChildThreadValidationError(
      'SENSITIVE_REFERENCE_BLOCKED',
      `引用列表中包含敏感凭证或私钥文件路径，已拦截：${blockedRefs.join('、')}`
    );
  }

  if (bypassLengthGuard && !briefText && !constraintList.length && !refList.length) {
    return {
      text: opening,
      briefFile: null,
      briefChars: 0,
      redactedCount: 0,
      constraints: constraintList,
      references: refList
    };
  }

  const inlineParts = [];
  if (constraintList.length) {
    inlineParts.push('红线约束：\n' + constraintList.map((c, i) => `${i + 1}. ${c}`).join('\n'));
  }
  if (refList.length) {
    inlineParts.push('参考入口：\n' + refList.map((r) => `- ${r}`).join('\n'));
  }
  const inlineSuffix = inlineParts.length ? '\n\n' + inlineParts.join('\n\n') : '';
  const combinedText = opening + inlineSuffix;

  if (!briefText && charLen(combinedText) <= OPENING_HARD_LIMIT_CHARS) {
    return {
      text: combinedText,
      briefFile: null,
      briefChars: 0,
      redactedCount: 0,
      constraints: constraintList,
      references: refList
    };
  }

  if (!SAFE_CHAT_ID_RE.test(String(chatId || '')) || !briefsDir || !isAbsolute(briefsDir)) {
    throw new ChildThreadValidationError(
      'INVALID_BRIEF_TARGET',
      '保存任务背景资料需要有效的 chatId 与绝对 briefsDir 路径。'
    );
  }

  const rawBriefMarkdown = formatBriefMarkdown({
    opening,
    constraints: constraintList,
    references: refList,
    briefText
  });
  const redacted = redactSecretsInBrief(rawBriefMarkdown);
  const briefFile = writeBriefFileIdempotent(briefsDir, chatId, redacted.text);

  return {
    text: opening,
    briefFile,
    briefChars: charLen(redacted.text),
    redactedCount: redacted.redactedCount,
    constraints: constraintList,
    references: refList
  };
}

/**
 * Enforce mandatory checkpoint gates on external/irreversible or subjective visual/copy phases.
 */
export function detectMandatoryCheckpoint(phase = {}) {
  const haystack = `${phase?.title || ''}\n${phase?.goal || ''}`;
  if (PUBLISH_CHECKPOINT_RE.test(haystack)) {
    return {
      forced: true,
      reason: '涉及对外发布或不可逆操作，强制停在检查点等待验收'
    };
  }
  if (AESTHETIC_CHECKPOINT_RE.test(haystack)) {
    return {
      forced: true,
      reason: '涉及视觉或受众文案，停在检查点以便先看效果再决定下一步'
    };
  }
  return { forced: false, reason: '' };
}

export function initThreadPlan({ mode = 'phased_auto', goal = '', briefFile = '' } = {}) {
  const normalizedMode = normalizeAutonomyMode(mode);
  if (normalizedMode === 'quick') return null;
  const now = Date.now();
  return {
    version: 1,
    mode: normalizedMode,
    goal: String(goal || '').trim().slice(0, 200),
    ...(briefFile ? { briefFile, briefFiles: [briefFile] } : { briefFiles: [] }),
    status: 'needs_plan',
    autoAdvance: normalizedMode === 'phased_auto',
    autoStreak: 0,
    phases: [],
    pendingFeedback: [],
    processedFeedbackIds: [],
    revision: 0,
    createdAt: now,
    updatedAt: now
  };
}

export function verifyPhaseArtifacts(artifacts = [], { cwd = '' } = {}) {
  const list = uniqueTrimmed(artifacts, 12, 300);
  const verifiedArtifacts = [];
  const missingArtifacts = [];
  for (const ref of list) {
    if (/^https?:\/\//i.test(ref)) {
      try {
        new URL(ref);
        verifiedArtifacts.push({ ref, kind: 'url', verified: true });
      } catch {
        verifiedArtifacts.push({ ref, kind: 'missing', verified: false });
        missingArtifacts.push(ref);
      }
      continue;
    }
    const resolved = isAbsolute(ref) ? ref : (cwd ? resolve(cwd, ref) : '');
    if (!resolved) {
      verifiedArtifacts.push({ ref, kind: 'relative_unchecked', verified: false });
      continue;
    }
    const st = statSync(resolved, { throwIfNoEntry: false });
    if (!st) {
      verifiedArtifacts.push({ ref, kind: 'missing', verified: false });
      missingArtifacts.push(ref);
    } else {
      verifiedArtifacts.push({
        ref,
        kind: st.isDirectory() ? 'dir' : 'file',
        verified: true
      });
    }
  }
  return {
    verifiedArtifacts,
    missingArtifacts,
    allLocalVerified: missingArtifacts.length === 0
  };
}

export function queueThreadFeedback(plan, { text, source = 'human', id } = {}) {
  if (!plan || typeof plan !== 'object') {
    throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未创建阶段计划。');
  }
  const cleanText = String(text ?? '').trim().slice(0, 4000);
  if (!cleanText) {
    throw new ChildThreadValidationError('EMPTY_FEEDBACK', '请提供反馈内容。');
  }
  if (!Array.isArray(plan.pendingFeedback)) plan.pendingFeedback = [];
  if (!Array.isArray(plan.processedFeedbackIds)) plan.processedFeedbackIds = [];
  const feedbackId = String(id || '').trim() || randomUUID();
  const existing = plan.pendingFeedback.find((f) => f.id === feedbackId);
  if (existing) return existing;
  if (plan.processedFeedbackIds.includes(feedbackId)) {
    throw new ChildThreadValidationError('FEEDBACK_ALREADY_PROCESSED', '该条反馈已处理。');
  }
  const entry = {
    id: feedbackId,
    text: cleanText,
    source: source === 'parent' ? 'parent' : 'human',
    createdAt: Date.now()
  };
  plan.pendingFeedback.push(entry);
  if (plan.pendingFeedback.length > 20) {
    plan.pendingFeedback = plan.pendingFeedback.slice(-20);
  }
  delete plan._pendingAutoAdvancePhaseId;
  plan.updatedAt = Date.now();
  return entry;
}

export function consumePendingFeedback(plan, feedbackIds = null) {
  if (!plan || !Array.isArray(plan.pendingFeedback) || !plan.pendingFeedback.length) {
    return [];
  }
  if (!Array.isArray(plan.processedFeedbackIds)) plan.processedFeedbackIds = [];
  const targetSet = Array.isArray(feedbackIds) && feedbackIds.length ? new Set(feedbackIds.map(String)) : null;
  const consumed = [];
  const remaining = [];
  for (const item of plan.pendingFeedback) {
    if (!targetSet || targetSet.has(item.id)) {
      consumed.push(item);
      if (!plan.processedFeedbackIds.includes(item.id)) {
        plan.processedFeedbackIds.push(item.id);
      }
    } else {
      remaining.push(item);
    }
  }
  plan.pendingFeedback = remaining;
  if (plan.processedFeedbackIds.length > 40) {
    plan.processedFeedbackIds = plan.processedFeedbackIds.slice(-40);
  }
  if (consumed.length) plan.updatedAt = Date.now();
  return consumed;
}

export function stripInternalPlanFields(plan) {
  if (!plan || typeof plan !== 'object') return undefined;
  const clean = {};
  for (const [k, v] of Object.entries(plan)) {
    if (!k.startsWith('_')) clean[k] = v;
  }
  return clean;
}

function normalizePhaseInput(raw, index, existingById) {
  if (!raw || typeof raw !== 'object') {
    throw new ChildThreadValidationError('INVALID_PHASE', `第 ${index + 1} 个阶段格式无效。`);
  }
  const title = String(raw.title || '').trim().slice(0, 80);
  const goal = String(raw.goal || '').trim().slice(0, 400);
  if (!title || !goal) {
    throw new ChildThreadValidationError('INVALID_PHASE', `第 ${index + 1} 个阶段必须包含 title 与 goal。`);
  }
  const rawId = String(raw.id || `P${index + 1}`).trim().slice(0, 40);
  const id = rawId || `P${index + 1}`;
  const prev = existingById.get(id);
  const status = raw.status === 'done' || raw.status === 'skipped'
    ? raw.status
    : (prev && (prev.status === 'done' || prev.status === 'skipped') ? prev.status : 'pending');

  const verify = String(raw.verify || '').trim().slice(0, 240);
  let checkpoint = Boolean(raw.checkpoint);
  let checkpointAutoForced = false;
  let checkpointReason = String(raw.checkpointReason || '').trim().slice(0, 160);

  if (status !== 'done' && status !== 'skipped') {
    const mandatory = detectMandatoryCheckpoint({ title, goal });
    if (mandatory.forced) {
      checkpoint = true;
      checkpointAutoForced = true;
      if (!checkpointReason) checkpointReason = mandatory.reason;
    }
  }

  return {
    id,
    title,
    goal,
    ...(verify ? { verify } : {}),
    checkpoint,
    ...(checkpointAutoForced ? { checkpointAutoForced: true } : {}),
    ...(checkpointReason ? { checkpointReason } : {}),
    status,
    ...(prev?.summary ? { summary: prev.summary } : {}),
    ...(prev?.artifacts?.length ? { artifacts: prev.artifacts } : {}),
    ...(prev?.artifactChecks?.length ? { artifactChecks: prev.artifactChecks } : {}),
    ...(prev?.acceptanceStatus ? { acceptanceStatus: prev.acceptanceStatus } : {}),
    ...(prev?.acceptedAt ? { acceptedAt: prev.acceptedAt } : {}),
    ...(prev?.completedAt ? { completedAt: prev.completedAt } : {})
  };
}

export function applySetThreadPlan(existingPlan, { goal, phases, replaceAll = false, mode } = {}) {
  if (!Array.isArray(phases) || phases.length < 1 || phases.length > MAX_PHASES) {
    throw new ChildThreadValidationError(
      'INVALID_PLAN_PHASES',
      `阶段计划必须包含 1 到 ${MAX_PHASES} 个阶段。`
    );
  }

  const fallbackMode = mode === 'quick' ? 'phased_auto' : (mode || 'phased_auto');
  const base = existingPlan && typeof existingPlan === 'object'
    ? { ...existingPlan, phases: Array.isArray(existingPlan.phases) ? [...existingPlan.phases] : [] }
    : initThreadPlan({ mode: fallbackMode, goal });

  const requestedMode = mode === 'quick' ? undefined : mode;
  const effectiveMode = normalizeAutonomyMode(requestedMode || (base.mode === 'quick' ? 'phased_auto' : base.mode));
  const existingById = new Map(base.phases.map((p) => [p.id, p]));
  const incomingNormalized = phases.map((raw, idx) => normalizePhaseInput(raw, idx, existingById));

  // Deduplicate phase IDs cleanly
  const seenIds = new Set();
  for (const p of incomingNormalized) {
    if (seenIds.has(p.id)) {
      throw new ChildThreadValidationError('DUPLICATE_PHASE_ID', `阶段 ID 重复：${p.id}`);
    }
    seenIds.add(p.id);
  }

  let mergedPhases = incomingNormalized;
  if (replaceAll !== true) {
    const preservedDone = base.phases.filter(
      (p) => (p.status === 'done' || p.status === 'skipped') && !seenIds.has(p.id)
    );
    if (preservedDone.length + incomingNormalized.length > MAX_PHASES + 4) {
      throw new ChildThreadValidationError('TOO_MANY_PHASES', '合并已完成阶段后总数过多，请精简后续阶段。');
    }
    mergedPhases = [...preservedDone.map((p) => ({ ...p })), ...incomingNormalized];
  }

  const now = Date.now();
  const nextPlan = {
    ...base,
    version: 1,
    mode: effectiveMode,
    goal: String(goal || base.goal || '').trim().slice(0, 200),
    phases: mergedPhases,
    revision: (Number(base.revision) || 0) + 1,
    updatedAt: now
  };
  delete nextPlan._pendingAutoAdvancePhaseId;

  const isInitialPlanning = (Number(base.revision) || 0) === 0;
  const firstPending = nextPlan.phases.find((p) => p.status === 'pending' || p.status === 'in_progress');

  if (!firstPending) {
    nextPlan.status = 'completed';
    delete nextPlan.activePhaseId;
    delete nextPlan.awaitingPhaseId;
    delete nextPlan.awaitingReason;
  } else if (effectiveMode === 'plan_first' && isInitialPlanning) {
    firstPending.status = 'pending';
    nextPlan.status = 'awaiting_review';
    nextPlan.autoAdvance = false;
    delete nextPlan.activePhaseId;
    nextPlan.awaitingPhaseId = firstPending.id;
    nextPlan.awaitingReason = '已经列好执行步骤，你觉得方向没问题就可以开始做';
  } else if (nextPlan.autoAdvance) {
    firstPending.status = 'in_progress';
    nextPlan.status = 'running';
    nextPlan.activePhaseId = firstPending.id;
    nextPlan._pendingAutoAdvancePhaseId = firstPending.id;
    delete nextPlan.awaitingPhaseId;
    delete nextPlan.awaitingReason;
  } else {
    firstPending.status = 'pending';
    nextPlan.status = 'paused';
    delete nextPlan.activePhaseId;
    nextPlan.awaitingPhaseId = firstPending.id;
  }

  return nextPlan;
}

export function applyCompleteThreadPhase(
  plan,
  { phaseId, summary, artifacts = [], needsReview = false, reviewNote = '', cwd = '', verifyArtifacts = true } = {}
) {
  if (!plan || !Array.isArray(plan.phases) || !plan.phases.length) {
    throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未设置阶段计划（请先调用 set_thread_plan）。');
  }
  const cleanSummary = String(summary || '').trim().slice(0, 600);
  if (!cleanSummary) {
    throw new ChildThreadValidationError('EMPTY_PHASE_SUMMARY', '完成阶段时必须填写 concise summary（成果摘要）。');
  }

  let target = null;
  const requestedId = String(phaseId || '').trim();
  if (requestedId) {
    target = plan.phases.find((p) => p.id === requestedId);
  } else if (plan.activePhaseId) {
    target = plan.phases.find((p) => p.id === plan.activePhaseId && p.status !== 'done' && p.status !== 'skipped');
  }
  if (!target) {
    target = plan.phases.find((p) => p.status === 'in_progress') || plan.phases.find((p) => p.status === 'pending');
  }
  if (!target) {
    throw new ChildThreadValidationError('PHASE_NOT_FOUND', '找不到可标记完成的待执行阶段。');
  }

  const cleanArtifacts = uniqueTrimmed(artifacts, 12, 300);
  let artifactChecks = [];
  if (cleanArtifacts.length) {
    if (verifyArtifacts !== false) {
      const check = verifyPhaseArtifacts(cleanArtifacts, { cwd });
      if (check.missingArtifacts.length > 0) {
        throw new ChildThreadValidationError(
          'ARTIFACT_NOT_FOUND',
          `阶段声明的产物文件不存在：${check.missingArtifacts.join('、')}。请核实实际落盘路径后再调用 complete_thread_phase（禁止口头宣称完成）。`
        );
      }
      artifactChecks = check.verifiedArtifacts;
    } else {
      artifactChecks = cleanArtifacts.map((ref) => ({ ref, kind: 'unchecked', verified: false }));
    }
  }

  const now = Date.now();
  target.status = 'done';
  target.summary = cleanSummary;
  if (cleanArtifacts.length) {
    target.artifacts = cleanArtifacts;
    target.artifactChecks = artifactChecks;
  }
  target.acceptanceStatus = 'reported';
  if (needsReview) target.needsReview = true;
  const cleanReviewNote = String(reviewNote || '').trim().slice(0, 240);
  if (cleanReviewNote) target.reviewNote = cleanReviewNote;
  target.completedAt = now;

  delete plan._pendingAutoAdvancePhaseId;
  const nextPhase = plan.phases.find((p) => p.status === 'pending' || p.status === 'in_progress');
  plan.updatedAt = now;

  const pendingFb = Array.isArray(plan.pendingFeedback) ? plan.pendingFeedback : [];
  if (pendingFb.length > 0) {
    plan.status = 'awaiting_review';
    delete plan.activePhaseId;
    plan.awaitingPhaseId = target.id;
    plan.awaitingReason = `刚刚收到你的 ${pendingFb.length} 条新反馈，先停下来看完再继续，不会盲目往下做`;
    return plan;
  }

  if (!nextPhase) {
    plan.status = 'completed';
    delete plan.activePhaseId;
    delete plan.awaitingPhaseId;
    delete plan.awaitingReason;
    return plan;
  }

  if (needsReview === true || target.checkpoint === true) {
    plan.status = 'awaiting_review';
    delete plan.activePhaseId;
    plan.awaitingPhaseId = target.id;
    plan.awaitingReason =
      cleanReviewNote ||
      target.checkpointReason ||
      '这一步已经做好，等你看过效果、确认没问题再继续下一步';
    return plan;
  }

  if (plan.autoAdvance !== true) {
    plan.status = 'paused';
    delete plan.activePhaseId;
    plan.awaitingPhaseId = nextPhase.id;
    plan.awaitingReason = '已为你暂停，确认后点一下就能继续下一步';
    return plan;
  }

  nextPhase.status = 'in_progress';
  plan.activePhaseId = nextPhase.id;
  plan.status = 'running';
  plan._pendingAutoAdvancePhaseId = nextPhase.id;
  delete plan.awaitingPhaseId;
  delete plan.awaitingReason;
  return plan;
}

function buildPhaseQueueItem(plan, phase, userNote = '') {
  const phaseIdx = Math.max(0, plan.phases.findIndex((p) => p.id === phase.id)) + 1;
  const phaseTotal = plan.phases.length;
  const cleanNote = String(userNote || '').trim();
  const baseText = `推进阶段 ${phaseIdx}/${phaseTotal}：${phase.title}`;
  return {
    text: cleanNote ? `${baseText}（补充要求：${cleanNote}）` : baseText,
    attachments: [],
    attachmentsMeta: [],
    meta: {
      autoPhaseId: phase.id,
      autoPhaseTitle: phase.title,
      autoPhaseIndex: phaseIdx,
      autoPhaseTotal: phaseTotal,
      ...(cleanNote ? { userNote: cleanNote } : {}),
      ...(plan.briefFile ? { briefFile: plan.briefFile } : {})
    },
    createdAt: Date.now()
  };
}

export function consumePendingAutoAdvance(plan) {
  if (!plan || !plan._pendingAutoAdvancePhaseId) {
    return { queued: false, changed: false };
  }
  const targetId = plan._pendingAutoAdvancePhaseId;
  delete plan._pendingAutoAdvancePhaseId;

  if (plan.mode === 'quick' || plan.autoAdvance !== true || plan.status !== 'running') {
    return { queued: false, changed: true };
  }

  const phase = (plan.phases || []).find((p) => p.id === targetId && (p.status === 'pending' || p.status === 'in_progress'));
  if (!phase) {
    return { queued: false, changed: true };
  }

  const pendingFb = Array.isArray(plan.pendingFeedback) ? plan.pendingFeedback : [];
  if (pendingFb.length > 0) {
    plan.status = 'awaiting_review';
    delete plan.activePhaseId;
    plan.awaitingPhaseId = phase.id;
    plan.awaitingReason = `刚刚收到你的 ${pendingFb.length} 条新反馈，先停下来看完再继续，不会盲目往下做`;
    plan.updatedAt = Date.now();
    return { queued: false, changed: true, blockedByFeedback: true };
  }

  const streak = Number(plan.autoStreak) || 0;
  if (streak >= MAX_CONSECUTIVE_AUTO_PHASES) {
    plan.status = 'awaiting_review';
    delete plan.activePhaseId;
    plan.awaitingPhaseId = phase.id;
    plan.awaitingReason = '已经连续做完好几步，先停一下给你看效果，确认方向再接着做';
    plan.updatedAt = Date.now();
    return { queued: false, changed: true, capped: true };
  }

  plan.autoStreak = streak + 1;
  phase.status = 'in_progress';
  plan.activePhaseId = phase.id;
  plan.updatedAt = Date.now();

  return {
    queued: true,
    changed: true,
    phase,
    queueItem: buildPhaseQueueItem(plan, phase)
  };
}

export function resumeThreadPlan(plan, { note = '' } = {}) {
  if (!plan || !Array.isArray(plan.phases) || !plan.phases.length) {
    throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚无待推进的阶段计划。');
  }
  const now = Date.now();
  if (plan.awaitingPhaseId) {
    const awaited = plan.phases.find((p) => p.id === plan.awaitingPhaseId);
    if (awaited && awaited.status === 'done' && awaited.acceptanceStatus !== 'accepted') {
      awaited.acceptanceStatus = 'accepted';
      awaited.acceptedAt = now;
    }
  }
  const nextPhase = plan.phases.find((p) => p.status === 'pending' || p.status === 'in_progress');
  if (!nextPhase) {
    throw new ChildThreadValidationError('PLAN_ALREADY_COMPLETED', '所有阶段均已完成，无需继续。');
  }
  const digestedFeedback = consumePendingFeedback(plan);
  plan.autoStreak = 0;
  plan.autoAdvance = true;
  delete plan.awaitingPhaseId;
  delete plan.awaitingReason;
  delete plan._pendingAutoAdvancePhaseId;
  nextPhase.status = 'in_progress';
  plan.activePhaseId = nextPhase.id;
  plan.status = 'running';
  plan.updatedAt = now;
  const queueItem = buildPhaseQueueItem(plan, nextPhase, note);
  if (digestedFeedback.length) {
    queueItem.meta.digestedFeedback = digestedFeedback;
  }
  return {
    phase: nextPhase,
    digestedFeedback,
    queueItem
  };
}

export function pauseThreadPlan(plan) {
  if (!plan || typeof plan !== 'object') {
    throw new ChildThreadValidationError('PLAN_NOT_FOUND', '当前对话尚未创建阶段计划。');
  }
  plan.autoAdvance = false;
  delete plan._pendingAutoAdvancePhaseId;
  if (plan.status === 'running') {
    plan.status = 'paused';
    plan.awaitingReason = '已手动暂停自动推进';
  }
  plan.updatedAt = Date.now();
  return plan;
}

export function summarizeThreadPlan(plan) {
  if (!plan || typeof plan !== 'object') return undefined;
  const phases = Array.isArray(plan.phases) ? plan.phases : [];
  const completedCount = phases.filter((p) => p.status === 'done' || p.status === 'skipped').length;
  const pendingFeedbackCount = Array.isArray(plan.pendingFeedback) ? plan.pendingFeedback.length : 0;
  return {
    mode: plan.mode || 'phased_auto',
    status: plan.status || 'needs_plan',
    revision: Number(plan.revision) || 0,
    autoAdvance: plan.autoAdvance !== false,
    completedCount,
    totalCount: phases.length,
    ...(pendingFeedbackCount > 0 ? { pendingFeedbackCount } : {}),
    ...(plan.activePhaseId ? { activePhaseId: plan.activePhaseId } : {}),
    ...(plan.awaitingPhaseId ? { awaitingPhaseId: plan.awaitingPhaseId } : {}),
    ...(plan.awaitingReason ? { awaitingReason: plan.awaitingReason } : {}),
    ...(plan.briefFile ? { briefFile: plan.briefFile } : {})
  };
}

export function buildChildEvent({ parentChatId, childChat, kind, phaseId = '', summary = '' } = {}) {
  const plan = childChat?.threadPlan;
  const resolvedPhaseId = String(phaseId || plan?.awaitingPhaseId || plan?.activePhaseId || '').trim();
  const cleanSummary = String(summary || plan?.awaitingReason || childChat?.lastError || '').trim().slice(0, 400);
  const versionHash = computePayloadFingerprint({
    kind: String(kind || ''),
    status: plan?.status || '',
    revision: Number(plan?.revision) || 0,
    phaseId: resolvedPhaseId,
    summary: cleanSummary,
    lastError: String(childChat?.lastError || '')
  });
  return {
    parentChatId: String(parentChatId || childChat?.parentChatId || ''),
    childChatId: String(childChat?.id || ''),
    childTitle: String(childChat?.title || '新对话').slice(0, 80),
    kind: String(kind || 'updated'),
    phaseId: resolvedPhaseId,
    versionHash,
    summary: cleanSummary,
    createdAt: Date.now()
  };
}

/**
 * Build the model-facing prompt text for child-thread execution without polluting visible user bubbles.
 */
export function buildDelegatedTurnPrompt({ chat, item } = {}) {
  const rawText = String(item?.text || '');
  const meta = item?.meta || {};
  const plan = chat?.threadPlan;

  // 1. Auto-advanced or manually-resumed single-phase turn
  if (meta.autoPhaseId && plan && Array.isArray(plan.phases)) {
    const phase = plan.phases.find((p) => p.id === meta.autoPhaseId) ||
      plan.phases.find((p) => p.status === 'in_progress') ||
      plan.phases.find((p) => p.status === 'pending');
    const doneLines = plan.phases
      .filter((p) => p.status === 'done')
      .map((p, idx) => `- [${p.id}] ${p.title}：${p.summary || '已完成'}`);
    const parts = [
      `[子对话分阶段推进 · 第 ${meta.autoPhaseIndex || 1}/${meta.autoPhaseTotal || plan.phases.length} 阶段]`
    ];
    if (plan.goal) parts.push(`总目标：${plan.goal}`);
    if (plan.briefFile || meta.briefFile) {
      parts.push(`完整任务背景文件：${meta.briefFile || plan.briefFile}（需要细节时自行读取）`);
    }
    if (doneLines.length) {
      parts.push(`已完成阶段：\n${doneLines.join('\n')}`);
    }
    if (phase) {
      parts.push(
        `本轮唯一聚焦阶段：\n- ID：${phase.id}\n- 标题：${phase.title}\n- 目标：${phase.goal}` +
          (phase.verify ? `\n- 自检标准：${phase.verify}` : '') +
          (phase.checkpoint ? `\n- 检查点提示：本阶段完成后将停在检查点等待验收（${phase.checkpointReason || '请汇报可检视成果'}）` : '')
      );
    }
    if (meta.userNote) {
      parts.push(`用户补充说明：${meta.userNote}`);
    }
    const feedbackList = Array.isArray(meta.digestedFeedback) && meta.digestedFeedback.length
      ? meta.digestedFeedback
      : (Array.isArray(plan.pendingFeedback) ? plan.pendingFeedback : []);
    if (feedbackList.length) {
      parts.push(
        `[运行期间收到的新反馈 — 本轮务必优先消化]\n` +
          feedbackList.map((f, idx) => `${idx + 1}. (${f.source === 'parent' ? '父对话' : '用户'}) ${f.text}`).join('\n')
      );
    }
    parts.push(
      `[执行要求]\n` +
        `1. 本回合只专注做完并自检这一个阶段，不要一口气抢做后续阶段或越级对外发布。\n` +
        `2. 完成后调用 \`complete_thread_phase\`（写清 \`summary\` 与真实落盘的 \`artifacts\` 路径；若发现关键分歧、新思路或需要人先看效果拍板，传 \`needsReview: true\` 并写 \`reviewNote\`）。**注意**：\`summary\` 和 \`reviewNote\` 是直接展示在用户界面卡片上的，必须用成熟简练的日常人话（1–2 句，让 5 岁小孩也能听懂），只讲清「解决了什么、有什么好处、要你拍板什么」；严禁出现任何代码变量名、英文状态字段（如 threadPlan.status、needsReview）或文件路径（路径只放进 \`artifacts\` 数组）。\n` +
        `3. 若执行中发现后续阶段需要拆改，先调用 \`set_thread_plan\` 动态调整剩余阶段。\n` +
        `4. 仅在需要对方继续行动或交付明确成果时才发跨对话消息，禁发“收到/正在处理”等纯确认回执；若顺势裂变出完全独立的新课题，请用 \`create_thread\` 另开干净子对话。\n` +
        `5. **自然人话表达**：正常自然回复用户，优先用简练日常人话讲清结果、实际好处和需要拍板的事，少堆技术术语与代码细节，不强行套固定栏目格式。`
    );
    return parts.join('\n\n');
  }

  // 2. Initial planning turn (Turn 0)
  if (plan && plan.status === 'needs_plan') {
    const header = meta.fromChatTitle
      ? `[来自父对话「${meta.fromChatTitle}」(ID: ${meta.fromChatId || ''}) 的任务简报]`
      : '[子对话初始任务简报]';
    const briefRef = meta.briefFile || plan.briefFile;
    const parts = [header, rawText];
    if (briefRef) {
      parts.push(`完整背景与详细材料已无损保存在本地文件：${briefRef}\n请先读取该文件掌握完整需求与红线。`);
    }
    parts.push(
      `[子对话自主规划协议]\n` +
        `请像独立负责该专题的工程师一样先自主规划，不要在第一轮就闷头把所有修改、生图和对外发布一次做完：\n` +
        `1. 先做轻量只读摸底（如有 brief.md 先读取，并核查目标目录/仓库现状）。\n` +
        `2. 调用 \`set_thread_plan\` 定出 2–5 个清晰、可验证的执行阶段（每阶段只做一件事；涉及配图/官网文案定稿、GitHub 建仓推送或发布上线时务必设为 \`checkpoint: true\` 以便让人先看效果）。阶段卡片上的 \`title\`、\`goal\` 与 \`checkpointReason\` 必须用成熟简练的日常人话（5 岁能听懂），只说做这件事解决什么、带来什么好处，严禁出现代码变量名、英文状态码或文件路径。\n` +
        `3. 正常自然回复用户，用简练大白话讲清打算分哪几步做、有什么好处以及需要确认什么，少堆技术细节。结束后工作台会自动或按检查点推进后续阶段。\n` +
        `4. 跨对话协作时禁发“收到/正在处理”等纯确认回执；若执行中演变出完全独立的新课题，请用 \`create_thread\` 另开干净子对话。`
    );
    return parts.join('\n\n');
  }

  // 3. Ongoing follow-up (from parent AI or human) while plan is active
  if (plan && plan.status !== 'completed') {
    const prefix = meta.fromChatTitle
      ? `[来自其他对话「${meta.fromChatTitle}」(ID: ${meta.fromChatId || ''}) 的消息]\n`
      : '';
    const briefRef = meta.briefFile || plan.briefFile;
    const activePhase = (plan.phases || []).find((p) => p.id === plan.activePhaseId) ||
      (plan.phases || []).find((p) => p.status === 'in_progress') ||
      (plan.phases || []).find((p) => p.status === 'pending');
    const footerLines = ['[当前子对话计划状态]'];
    if (activePhase) footerLines.push(`- 当前聚焦阶段：[${activePhase.id}] ${activePhase.title}`);
    if (briefRef) footerLines.push(`- 任务背景资料：${briefRef}`);
    const feedbackList = Array.isArray(meta.digestedFeedback) && meta.digestedFeedback.length
      ? meta.digestedFeedback
      : (Array.isArray(plan.pendingFeedback) ? plan.pendingFeedback : []);
    if (feedbackList.length) {
      footerLines.push('- 运行期间收到的待消化反馈：');
      feedbackList.forEach((f, idx) => footerLines.push(`  ${idx + 1}. (${f.source === 'parent' ? '父对话' : '用户'}) ${f.text}`));
    }
    footerLines.push('- 若用户或父对话提出了纠偏、新想法或改方向，可先调用 `set_thread_plan` 调整后续阶段再执行；完成阶段时调用 `complete_thread_phase`；若演变出全新独立课题请另开 `create_thread`。');
    footerLines.push('- 面向用户的看板字段（阶段标题、成果摘要、等待原因）务必用简练大白话讲清结果与好处，严禁写代码变量名或文件路径；正文正常自然回复，优先说人话、少堆技术细节。');
    return `${prefix}${rawText}\n\n${footerLines.join('\n')}`;
  }

  // 4. Ordinary cross-chat or plain message
  if (meta.fromChatTitle) {
    return `[来自其他对话「${meta.fromChatTitle}」(ID: ${meta.fromChatId || ''}) 的消息]\n${rawText}`;
  }
  return rawText;
}
