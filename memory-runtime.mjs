import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

export const MAX_CARD_BODY_CHARS = 80;
export const GLOBAL_GUARDRAIL_BUDGET = 400;
export const PROJECT_GUARDRAIL_BUDGET = 400;
export const LOCAL_PREFERENCE_BUDGET = 600;
export const LOCAL_PREFERENCE_MAX_CARDS = 3;

const VALID_KINDS = new Set(['guardrail', 'preference']);
const VALID_STATUSES = new Set(['active', 'superseded']);
const DEFAULT_WALK_IGNORED = new Set([
  '对话记录',
  'memory',
  'node_modules',
  '.git',
  '.venv',
  'venv',
  'dist',
  'build',
  '__pycache__'
]);

export class MemoryValidationError extends Error {
  constructor(code, message, httpStatus = 400, extra = {}) {
    super(message);
    this.name = 'MemoryValidationError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.extra = extra;
  }
}

export function charLen(str) {
  return Array.from(String(str || '')).length;
}

export function truncateChars(str, maxChars) {
  const arr = Array.from(String(str || ''));
  if (arr.length <= maxChars) return arr.join('');
  if (maxChars <= 1) return arr.slice(0, maxChars).join('');
  return arr.slice(0, maxChars - 1).join('') + '…';
}

export function normalizeTopic(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned;
}

export function generateAutoTopic(body, kind = 'preference') {
  const cleanBody = normalizeCardBody(body);
  const stem = cleanBody
    .replace(/[，。！？、；：""''（）()\[\]【】《》<>.,!?;:'"`/\\|@#$%^&*+=~]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
  const shortStem = Array.from(stem).slice(0, 14).join('').replace(/-+$/g, '');
  const hash = createHash('sha1').update(cleanBody || randomUUID()).digest('hex').slice(0, 6);
  const prefix = shortStem || (kind === 'guardrail' ? '底线' : '习惯');
  return normalizeTopic(`${prefix}-${hash}`).slice(0, 48);
}

export function normalizeScope(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '.' || s === './') return '.';
  if (s === 'global') return 'global';
  const normalized = s
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');
  if (!normalized) return '.';
  if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
    throw new MemoryValidationError('INVALID_SCOPE', `非法 scope：${raw}`, 400);
  }
  return normalized;
}

export function normalizeCardBody(raw) {
  return String(raw || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeScopeForDir(folderPath, rootProjectPath) {
  if (!folderPath || !rootProjectPath || folderPath === rootProjectPath) return '.';
  const rel = relative(rootProjectPath, folderPath);
  if (!rel || rel === '.') return '.';
  if (rel.startsWith('..')) return '.';
  return normalizeScope(rel.split(sep).join('/'));
}

export function getFolderMemoryFile(folderPath) {
  return join(folderPath, 'memory', 'cards.md');
}

function writeFileAtomic(filePath, content) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = filePath + '.' + randomUUID();
  writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
  renameSync(tmp, filePath);
}

const CARD_HEADER_RE = /^###\s+\[(active|superseded)\]\s+(guardrail|preference)\s*\|\s*topic:\s*([^|\r\n]+?)\s*\|\s*scope:\s*([^\r\n]+?)\s*$/;
const META_COMMENT_RE = /^<!--\s*meta:\s*(\{.*\})\s*-->$/;

export function parseMemoryCardsMarkdown(markdownText, fallbackScope = '.') {
  const text = String(markdownText || '');
  if (!text.trim()) return [];
  const lines = text.split(/\r?\n/);
  const cards = [];
  let i = 0;

  while (i < lines.length) {
    const match = lines[i].match(CARD_HEADER_RE);
    if (!match) {
      i++;
      continue;
    }
    const headerStatus = match[1];
    const headerKind = match[2];
    const headerTopic = normalizeTopic(match[3]);
    let headerScope = fallbackScope;
    try {
      headerScope = normalizeScope(match[4]);
    } catch {
      headerScope = fallbackScope;
    }
    i++;

    let meta = {};
    if (i < lines.length) {
      const m = lines[i].trim().match(META_COMMENT_RE);
      if (m) {
        try {
          const parsed = JSON.parse(m[1]);
          if (parsed && typeof parsed === 'object') meta = parsed;
        } catch {}
        i++;
      }
    }

    const bodyLines = [];
    while (i < lines.length && !CARD_HEADER_RE.test(lines[i])) {
      bodyLines.push(lines[i]);
      i++;
    }
    const body = normalizeCardBody(bodyLines.join(' '));
    if (!headerTopic || !body) continue;

    cards.push({
      id: typeof meta.id === 'string' && meta.id ? meta.id : `${headerScope}::${headerTopic}::${cards.length + 1}`,
      scope: headerScope,
      topic: headerTopic,
      kind: VALID_KINDS.has(headerKind) ? headerKind : 'preference',
      status: VALID_STATUSES.has(headerStatus) ? headerStatus : 'active',
      body,
      updatedAt: Number.isFinite(Number(meta.updatedAt)) ? Number(meta.updatedAt) : 0,
      sourceChatId: typeof meta.sourceChatId === 'string' ? meta.sourceChatId : '',
      supersededBy: typeof meta.supersededBy === 'string' ? meta.supersededBy : ''
    });
  }

  return cards;
}

export function serializeMemoryCardsMarkdown(cards, { isGlobal = false } = {}) {
  const title = isGlobal ? '# 全局记忆卡片（仅限人工确认的红线与个人口味）' : '# 项目记忆卡片';
  const note = isGlobal
    ? '> 仅允许存放跨项目红线（guardrail）与个人口味（preference）；严禁写入任何项目业务、客户资料或方案结论。'
    : '> 按 (scope, topic) 去重与版本替代；旧条目标记 superseded 保留可回溯，单张正文不超过 80 字。';

  const blocks = [title, note];
  for (const card of cards) {
    const meta = {
      id: card.id,
      scope: card.scope,
      topic: card.topic,
      kind: card.kind,
      status: card.status,
      updatedAt: card.updatedAt || 0,
      sourceChatId: card.sourceChatId || '',
      supersededBy: card.supersededBy || ''
    };
    blocks.push(
      `### [${card.status}] ${card.kind} | topic: ${card.topic} | scope: ${card.scope}\n` +
      `<!-- meta: ${JSON.stringify(meta)} -->\n` +
      card.body
    );
  }
  return blocks.join('\n\n') + '\n';
}

export function readMemoryCardsFile(filePath, fallbackScope = '.') {
  try {
    if (!statSync(filePath, { throwIfNoEntry: false })?.isFile()) return [];
    return parseMemoryCardsMarkdown(readFileSync(filePath, 'utf8'), fallbackScope);
  } catch {
    return [];
  }
}

export function writeMemoryCardsFile(filePath, cards, { isGlobal = false } = {}) {
  writeFileAtomic(filePath, serializeMemoryCardsMarkdown(cards, { isGlobal }));
}

export function collectAncestorGuardrails({ globalMemoryFile, ancestorFolderPaths = [], rootProjectPath = '' }) {
  const guardrails = [];
  if (globalMemoryFile) {
    for (const c of readMemoryCardsFile(globalMemoryFile, 'global')) {
      if (c.status === 'active' && c.kind === 'guardrail') {
        guardrails.push({ ...c, sourceLabel: '全局' });
      }
    }
  }
  for (const dir of ancestorFolderPaths) {
    const scope = computeScopeForDir(dir, rootProjectPath);
    const file = getFolderMemoryFile(dir);
    for (const c of readMemoryCardsFile(file, scope)) {
      if (c.status === 'active' && c.kind === 'guardrail') {
        guardrails.push({ ...c, sourceLabel: `上级(${scope})` });
      }
    }
  }
  return guardrails;
}

export function validateCardDraft(input, { ancestorGuardrails = [], isGlobalTarget = false, humanConfirmed = false, source = '' } = {}) {
  const topic = normalizeTopic(input?.topic);
  if (!topic || charLen(topic) > 48) {
    throw new MemoryValidationError('INVALID_TOPIC', '卡片必须提供 1–48 字的稳定主题键（topic）。', 400);
  }

  const kind = String(input?.kind || '').trim();
  if (!VALID_KINDS.has(kind)) {
    throw new MemoryValidationError('INVALID_KIND', `卡片类型仅支持 guardrail 或 preference，收到：${kind || '(空)'}`, 400);
  }

  const body = normalizeCardBody(input?.body);
  if (!body) {
    throw new MemoryValidationError('EMPTY_BODY', '卡片正文不能为空。', 400);
  }
  const len = charLen(body);
  if (len > MAX_CARD_BODY_CHARS) {
    throw new MemoryValidationError(
      'CARD_TOO_LONG',
      `单张卡片正文上限 ${MAX_CARD_BODY_CHARS} 字，当前 ${len} 字。`,
      400,
      { length: len, limit: MAX_CARD_BODY_CHARS }
    );
  }

  const scope = isGlobalTarget ? 'global' : normalizeScope(input?.scope ?? '.');
  if (scope === 'global') {
    if (source === 'auto' || humanConfirmed !== true) {
      throw new MemoryValidationError(
        'GLOBAL_CONFIRM_REQUIRED',
        '全局卡片只能由人工确认写入（需显式传入 humanConfirmed: true），拒绝自动写入。',
        403
      );
    }
  }

  if (scope !== 'global' && kind === 'guardrail') {
    const topicLower = topic.toLowerCase();
    const conflict = ancestorGuardrails.find(
      g => g.status === 'active' && g.kind === 'guardrail' && g.topic.toLowerCase() === topicLower
    );
    if (conflict) {
      throw new MemoryValidationError(
        'GUARDRAIL_CONFLICT',
        `子级红线「${topic}」与${conflict.sourceLabel || '上级'}红线冲突，子级只能新增不能改写上级红线，请人工裁决。`,
        409,
        { conflictCard: conflict }
      );
    }
  }

  return {
    scope,
    topic,
    kind,
    body,
    sourceChatId: typeof input?.sourceChatId === 'string' ? input.sourceChatId.trim() : ''
  };
}

export function upsertMemoryCard({
  filePath,
  card,
  ancestorGuardrails = [],
  isGlobalTarget = false,
  humanConfirmed = false,
  source = '',
  now = Date.now()
}) {
  const clean = validateCardDraft(card, {
    ancestorGuardrails,
    isGlobalTarget,
    humanConfirmed,
    source
  });

  const existing = readMemoryCardsFile(filePath, clean.scope);
  const topicLower = clean.topic.toLowerCase();
  const prevActive = existing.find(
    c => c.status === 'active' && c.scope === clean.scope && c.topic.toLowerCase() === topicLower
  );

  // If identical active card already exists, keep it idempotently
  if (prevActive && prevActive.kind === clean.kind && prevActive.body === clean.body) {
    return { action: 'unchanged', card: prevActive, previous: null, filePath };
  }

  const newId = randomUUID().slice(0, 12);
  const nextCard = {
    id: newId,
    scope: clean.scope,
    topic: clean.topic,
    kind: clean.kind,
    status: 'active',
    body: clean.body,
    updatedAt: now,
    sourceChatId: clean.sourceChatId,
    supersededBy: ''
  };

  let supersededCard = null;
  const updated = existing.map(c => {
    if (c.status === 'active' && c.scope === clean.scope && c.topic.toLowerCase() === topicLower) {
      supersededCard = { ...c, status: 'superseded', supersededBy: newId, updatedAt: now };
      return supersededCard;
    }
    return c;
  });
  updated.push(nextCard);
  writeMemoryCardsFile(filePath, updated, { isGlobal: isGlobalTarget });

  return {
    action: supersededCard ? 'superseded' : 'added',
    card: nextCard,
    previous: supersededCard,
    filePath
  };
}

export function supersedeMemoryCard({
  filePath,
  scope,
  topic,
  isGlobalTarget = false,
  humanConfirmed = false,
  source = '',
  now = Date.now()
}) {
  const cleanScope = isGlobalTarget ? 'global' : normalizeScope(scope ?? '.');
  if (cleanScope === 'global' && (source === 'auto' || humanConfirmed !== true)) {
    throw new MemoryValidationError(
      'GLOBAL_CONFIRM_REQUIRED',
      '全局卡片只能由人工确认修改（需显式传入 humanConfirmed: true）。',
      403
    );
  }
  const cleanTopic = normalizeTopic(topic);
  if (!cleanTopic) {
    throw new MemoryValidationError('INVALID_TOPIC', '缺少主题键（topic）。', 400);
  }
  const existing = readMemoryCardsFile(filePath, cleanScope);
  const topicLower = cleanTopic.toLowerCase();
  let changed = null;
  const next = existing.map(c => {
    if (c.status === 'active' && c.scope === cleanScope && c.topic.toLowerCase() === topicLower) {
      changed = { ...c, status: 'superseded', supersededBy: 'manual-retire', updatedAt: now };
      return changed;
    }
    return c;
  });
  if (!changed) return { action: 'not_found', card: null, filePath };
  writeMemoryCardsFile(filePath, next, { isGlobal: isGlobalTarget });
  return { action: 'superseded', card: changed, filePath };
}

function fitEntriesWithinBudget(entries, budgetChars) {
  const out = [];
  let used = 0;
  for (const item of entries) {
    const cost = charLen(item.line) + (out.length ? 1 : 0);
    if (used + cost > budgetChars) break;
    out.push(item);
    used += cost;
  }
  return out;
}

export function buildMemoryCardPromptResult({
  globalMemoryFile,
  chain = [],
  rootProjectPath = '',
  includeGlobal = true,
  includeProject = true
}) {
  const globalCards = (includeGlobal && globalMemoryFile)
    ? readMemoryCardsFile(globalMemoryFile, 'global')
    : [];
  const globalGuardrails = globalCards.filter(c => c.status === 'active' && c.kind === 'guardrail');
  const globalPreferences = globalCards.filter(c => c.status === 'active' && c.kind === 'preference');

  // 1. Global guardrails (pure addition)
  const globalGuardPicked = fitEntriesWithinBudget(
    globalGuardrails.map(c => {
      const body = truncateChars(c.body, MAX_CARD_BODY_CHARS);
      return {
        line: `- [${c.topic}] ${body}`,
        meta: { scope: 'global', topic: c.topic, kind: 'guardrail', body, isGlobal: true }
      };
    }),
    GLOBAL_GUARDRAIL_BUDGET
  );

  // 2. Project guardrails along full ancestor chain root -> current (pure addition, no "stricter" guessing)
  const projectGuardRaw = [];
  const prefLayersNearestFirst = [];

  if (includeProject) {
    for (const node of chain) {
      const scope = computeScopeForDir(node.path, rootProjectPath);
      const cards = readMemoryCardsFile(getFolderMemoryFile(node.path), scope);
      for (const c of cards) {
        if (c.status !== 'active') continue;
        if (c.kind === 'guardrail') {
          const body = truncateChars(c.body, MAX_CARD_BODY_CHARS);
          projectGuardRaw.push({
            line: `- [${scope}/${c.topic}] ${body}`,
            meta: {
              scope,
              topic: c.topic,
              kind: 'guardrail',
              body,
              isGlobal: false,
              cwd: node.path,
              folderTitle: node.title || ''
            }
          });
        }
      }
      const prefs = cards
        .filter(c => c.status === 'active' && c.kind === 'preference')
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      prefLayersNearestFirst.unshift({ scope, cwd: node.path, folderTitle: node.title || '', cards: prefs });
    }
  }

  // Fallback to global preferences at lowest priority
  if (includeGlobal && globalPreferences.length) {
    prefLayersNearestFirst.push({
      scope: 'global',
      cwd: '',
      folderTitle: '',
      cards: globalPreferences.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    });
  }

  const projectGuardPicked = fitEntriesWithinBudget(projectGuardRaw, PROJECT_GUARDRAIL_BUDGET);

  // 3. Nearest preferences: max 3 cards, total <= 600 chars, nearest scope wins on same topic
  const seenPrefTopics = new Set();
  const chosenPrefPicked = [];
  let prefCharsUsed = 0;
  for (const layer of prefLayersNearestFirst) {
    if (chosenPrefPicked.length >= LOCAL_PREFERENCE_MAX_CARDS) break;
    for (const c of layer.cards) {
      if (chosenPrefPicked.length >= LOCAL_PREFERENCE_MAX_CARDS) break;
      const key = c.topic.toLowerCase();
      if (seenPrefTopics.has(key)) continue;
      const body = truncateChars(c.body, MAX_CARD_BODY_CHARS);
      const line = `- [${layer.scope}/${c.topic}] ${body}`;
      const cost = charLen(line) + (chosenPrefPicked.length ? 1 : 0);
      if (prefCharsUsed + cost > LOCAL_PREFERENCE_BUDGET) continue;
      seenPrefTopics.add(key);
      chosenPrefPicked.push({
        line,
        meta: {
          scope: layer.scope,
          topic: c.topic,
          kind: 'preference',
          body,
          isGlobal: layer.scope === 'global',
          cwd: layer.cwd || '',
          folderTitle: layer.folderTitle || ''
        }
      });
      prefCharsUsed += cost;
    }
  }

  const sections = [];
  if (globalGuardPicked.length) {
    sections.push('【全局红线（必须遵守，不可被项目覆盖）】\n' + globalGuardPicked.map(x => x.line).join('\n'));
  }
  if (projectGuardPicked.length) {
    sections.push('【项目红线（含上级与当前目录，全部生效）】\n' + projectGuardPicked.map(x => x.line).join('\n'));
  }
  if (chosenPrefPicked.length) {
    sections.push('【就近口味与习惯（近处优先）】\n' + chosenPrefPicked.map(x => x.line).join('\n'));
  }

  const blocks = sections.length ? [{ type: 'text', text: sections.join('\n\n') }] : [];
  const trace = {
    cards: [
      ...globalGuardPicked.map(x => x.meta),
      ...projectGuardPicked.map(x => x.meta),
      ...chosenPrefPicked.map(x => x.meta)
    ]
  };
  return { blocks, trace };
}

export function buildMemoryCardPromptBlocks(opts) {
  return buildMemoryCardPromptResult(opts).blocks;
}

export function recomputeMovedMemoryScopes({
  movedRootDir,
  newRootProjectPath,
  globalMemoryFile = '',
  newAncestorPaths = []
}) {
  const rewrittenFiles = [];
  const guardrailConflicts = [];

  const walk = (dir, depth, ancestorDirs) => {
    if (depth > 8) return;
    const memFile = getFolderMemoryFile(dir);
    if (statSync(memFile, { throwIfNoEntry: false })?.isFile()) {
      const nextScope = computeScopeForDir(dir, newRootProjectPath);
      const cards = readMemoryCardsFile(memFile, nextScope);
      let changed = false;
      const updated = cards.map(c => {
        if (c.scope === 'global') return c;
        if (c.scope !== nextScope) {
          changed = true;
          return { ...c, scope: nextScope };
        }
        return c;
      });
      if (changed) {
        writeMemoryCardsFile(memFile, updated, { isGlobal: false });
        rewrittenFiles.push({ file: memFile, scope: nextScope, cardCount: updated.length });
      }
      // Also detect any guardrail conflict with new ancestors/global for human review
      const ancestorsForDir = collectAncestorGuardrails({
        globalMemoryFile,
        ancestorFolderPaths: ancestorDirs,
        rootProjectPath: newRootProjectPath
      });
      for (const c of updated) {
        if (c.status !== 'active' || c.kind !== 'guardrail') continue;
        const hit = ancestorsForDir.find(g => g.topic.toLowerCase() === c.topic.toLowerCase());
        if (hit) {
          guardrailConflicts.push({
            file: memFile,
            scope: nextScope,
            childCard: c,
            ancestorCard: hit
          });
        }
      }
    }

    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const nextAncestors = [...ancestorDirs, dir];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith('.') || DEFAULT_WALK_IGNORED.has(ent.name)) continue;
      walk(join(dir, ent.name), depth + 1, nextAncestors);
    }
  };

  walk(movedRootDir, 0, newAncestorPaths);
  return { rewrittenFiles, guardrailConflicts };
}

export function buildCurationLlmPrompt({ scope, existingCards = [], ancestorGuardrails = [], chats = [] }) {
  const existingLines = existingCards
    .filter(c => c.status === 'active')
    .map(c => `- (${c.kind}) topic=${c.topic} | ${c.body}`)
    .join('\n') || '（无）';

  const ancestorLines = ancestorGuardrails
    .map(c => `- (${c.sourceLabel}) topic=${c.topic} | ${c.body}`)
    .join('\n') || '（无）';

  const chatDigest = chats.map(c => {
    const msgs = Array.isArray(c.messages) ? c.messages : [];
    const snippet = msgs
      .slice(-14)
      .map(m => `${m.role === 'user' ? '用户' : 'AI'}: ${String(m.text || '').replace(/\s+/g, ' ').slice(0, 260)}`)
      .join('\n');
    return `=== 对话 ${c.id}「${c.title || '新对话'}」===\n${snippet}`;
  }).join('\n\n');

  return [
    '你是项目记忆整理员。请从下面 1-3 段对话中，只提炼真正经用户纠偏定案、长期有价值的规则或口味卡片。',
    '严格要求：',
    '1. 宁缺毋滥，没有值得长期沉淀的内容就返回空数组 []。',
    `2. 每张卡片 body 严禁超过 ${MAX_CARD_BODY_CHARS} 字，简洁一句说清。`,
    '3. topic 必须是稳定的短横线主题键（如 output-mermaid、no-patch-styling）；若更新已有卡片请沿用其 topic。',
    '4. kind 只能是 guardrail（硬红线）或 preference（偏好/习惯）。',
    '5. 禁止输出任何客户资料、具体报价、项目业务细节到 suggestGlobal=true；只有纯跨项目个人口味或通用安全红线才能标 suggestGlobal=true。',
    '6. 严禁改写上级/全局已有的 guardrail topic。',
    '7. 规则写法卫生：只提炼正向可执行的动作要求，严禁写入内部技术原因、事故背景或“严禁提到某按键/某词”等负面禁词，也严禁写入后台分拣或自动改规则流程，防止后续对话复读背景。',
    '仅输出一个 JSON 对象，不要 markdown 代码块或多余解释：',
    '{"proposals":[{"topic":"...","kind":"preference","body":"...","sourceChatId":"...","suggestGlobal":false}]}',
    '',
    `当前目录 scope：${scope}`,
    `上级与全局已有红线（禁止同 topic 改写）：\n${ancestorLines}`,
    `当前目录已有生效卡片：\n${existingLines}`,
    '',
    chatDigest
  ].join('\n');
}

export function parseCurationLlmResponse(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return { ok: false, proposals: [], reason: '模型返回为空' };
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return { ok: false, proposals: [], reason: '模型输出未包含合法 JSON 对象' };
  }
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (Array.isArray(parsed.proposals)) return { ok: true, proposals: parsed.proposals, reason: '' };
    if (Array.isArray(parsed.cards)) return { ok: true, proposals: parsed.cards, reason: '' };
    return { ok: false, proposals: [], reason: '模型输出 JSON 缺少 proposals 数组字段' };
  } catch (err) {
    return { ok: false, proposals: [], reason: `模型输出 JSON 解析失败：${err?.message || err}` };
  }
}

export function buildCurationPreview({
  scope,
  existingCards = [],
  ancestorGuardrails = [],
  proposals = []
}) {
  const activeCards = existingCards.filter(c => c.status === 'active' && c.scope === scope);
  const activeByTopic = new Map(activeCards.map(c => [c.topic.toLowerCase(), c]));

  const added = [];
  const superseded = [];
  const suggestedGlobal = [];
  const blocked = [];
  const touchedTopics = new Set();

  for (const raw of proposals) {
    if (!raw || typeof raw !== 'object') continue;
    const wantsGlobal = raw.scope === 'global' || raw.suggestGlobal === true;

    if (wantsGlobal) {
      // Global cards can NEVER enter auto-apply added list; only surfaced as human suggestions
      try {
        const validated = validateCardDraft(
          { ...raw, scope: 'global' },
          { ancestorGuardrails: [], isGlobalTarget: true, humanConfirmed: true, source: 'suggestion' }
        );
        suggestedGlobal.push({
          ...validated,
          requiresHumanConfirm: true,
          reason: '全局卡必须由人工审阅并显式确认（humanConfirmed: true）后才能落盘'
        });
      } catch (err) {
        blocked.push({
          raw,
          code: err.code || 'INVALID_PROPOSAL',
          reason: err.message || String(err)
        });
      }
      continue;
    }

    try {
      const clean = validateCardDraft(
        { ...raw, scope },
        { ancestorGuardrails, isGlobalTarget: false, humanConfirmed: false, source: 'curate-preview' }
      );
      const key = clean.topic.toLowerCase();
      if (touchedTopics.has(key)) continue;
      touchedTopics.add(key);

      const prev = activeByTopic.get(key);
      if (prev) {
        if (prev.kind === clean.kind && prev.body === clean.body) {
          continue;
        }
        superseded.push({ previous: prev, next: clean });
      } else {
        added.push(clean);
      }
    } catch (err) {
      blocked.push({
        raw,
        code: err.code || 'INVALID_PROPOSAL',
        reason: err.message || String(err),
        ...(err.extra || {})
      });
    }
  }

  const kept = activeCards.filter(c => !touchedTopics.has(c.topic.toLowerCase()));
  return {
    scope,
    summary: {
      added: added.length,
      superseded: superseded.length,
      kept: kept.length,
      suggestedGlobal: suggestedGlobal.length,
      blocked: blocked.length
    },
    added,
    superseded,
    kept,
    suggestedGlobal,
    blocked
  };
}

export const MEMORY_RETRIEVAL_STOPWORDS = new Set([
  '这个', '那个', '这么', '那么', '现在', '已经', '还是', '因为', '所以',
  '感觉', '觉得', '如果', '只是', '不是', '就是', '东西', '问题', '对话',
  '然后', '其实', '这样', '那样', '顺便', '没有', '这种', '这里', '那里',
  '之前', '上次', '前面', '以前', '记得', '一个', '几个', '一些', '有点',
  '有些', '时候', '地方', '方面', '情况', '样子', '不能', '能不能', '怎么回事',
  '看看', '帮我', '我想', '我要', '我们', '你们', '他们', '出来', '进去', '一下吧'
]);

const MEMORY_RECALL_CUE_RE = /(之前|上次|前面|历史|以前|记得|哪个对话|另一[个条]对话|之前提过)/;
const DELEGATED_PHASE_PREFIX_RE = /^\[子对话分阶段推进/;
const DELEGATED_PROTOCOL_TAIL_RE = /\n*\[子对话自主规划协议\][\s\S]*$/;

export function extractMemoryQueryText(rawText) {
  let text = String(rawText || '').trim();
  if (!text) return '';
  if (DELEGATED_PHASE_PREFIX_RE.test(text)) return '';
  text = text
    .replace(DELEGATED_PROTOCOL_TAIL_RE, '')
    .replace(/\[(?:子对话初始任务简报|来自父对话[^\]]*)\]/g, ' ')
    .replace(/\[资源状态\][^\r\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

export function shouldRetrieveMemoryHistory(userText, { isFirstTurn = false, isCurationChat = false } = {}) {
  if (isCurationChat) return false;
  const cleanQuery = extractMemoryQueryText(userText);
  if (cleanQuery.length < 6) return false;
  return Boolean(isFirstTurn) || MEMORY_RECALL_CUE_RE.test(cleanQuery);
}

export function passesMemoryRetrievalGate({
  raw = '',
  primaryTitleLower = '',
  contentScore = 0,
  bestMsgScore = 0,
  snippet = ''
} = {}) {
  if (!String(snippet || '').trim()) return false;
  const cleanRaw = String(raw || '').trim().toLowerCase();
  const titleLower = String(primaryTitleLower || '').toLowerCase();
  const directTitleHit = cleanRaw.length >= 4 && titleLower.includes(cleanRaw);
  if (directTitleHit) return bestMsgScore >= 3.6;
  return contentScore >= 14 && bestMsgScore >= 7.2;
}
