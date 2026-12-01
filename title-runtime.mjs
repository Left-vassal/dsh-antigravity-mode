/**
 * Smart Dynamic Chinese Conversation Title Engine for Antigravity Workbench.
 *
 * Responsibilities:
 * 1. Instant zero-latency clean Chinese fallback title on first message send.
 * 2. Intercept non-Chinese `session_info_update` titles from underlying CLI.
 * 3. Generate concise Chinese titles (6–18 chars) after turn 1, and evolve
 *    titles smoothly when long conversations shift across tasks (A -> B -> C).
 * 4. Preserve superseded titles in `chat.titleHistory` so FTS & keyword search
 *    can still locate the conversation by any earlier task name.
 * 5. Low-priority background batch localization for existing English titles
 *    without bumping `updatedAt` sort order.
 */

const HAN_RE = /[\p{Script=Han}]/u;
const LATIN_WORD_RE = /[a-zA-Z]{2,}/g;

const SLASH_PREFIX_LABELS = new Map([
  ['swarm', '蜂群协作'],
  ['teamwork', '团队协作'],
  ['plan', '方案规划'],
  ['goal', '目标推进'],
  ['boost', '深度增强'],
  ['grill-me', '需求对齐'],
  ['browser', '网页自动化'],
  ['schedule', '定时任务'],
  ['compact', '上下文压缩'],
  ['learn', '经验沉淀']
]);

const TRIVIAL_FOLLOWUP_RE = /^(?:好的?|行|可以|没问题|确认|收到|明白|知道了|继续|重试|再试一次|再来一次|不对|错了|还是不行|还是一样|再看看|再改一下|修一下|看看|为什么|怎么回事|谢谢|辛苦了|ok|yes|go\s*ahead|continue|做方案\s*[a-z0-9一二三]?|选?\s*[a-z1-4]|第[一二三四1234]个.*|按推荐方案.*)$/iu;

const TOPIC_SHIFT_CUE_RE = /(?:另外|顺便|接下来|换个|换一个|再做一个|再帮我|新需求|新问题|第二件事|第三件事|另一个问题|顺带|现在来做|我要求做|再去设计|顺便看下)/u;

const MEMORY_APPENDIX_MARKERS = [
  '\n以下是从本项目其他历史对话中自动检索到的相关参考片段',
  '以下是从本项目其他历史对话中自动检索到的相关参考片段',
  '\n以下是同一对话换到新的 CLI 会话前保存的最近消息',
  '\n本会话保存的接续摘要（以最新用户消息为准）'
];

export function hasChineseChars(text) {
  return HAN_RE.test(String(text || ''));
}

export function stripInjectedContextNoise(rawText) {
  let text = String(rawText || '');
  for (const marker of MEMORY_APPENDIX_MARKERS) {
    const idx = text.indexOf(marker);
    if (idx >= 0) text = text.slice(0, idx);
  }
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[MCP:\s*[^\]]+\]/g, ' ')
    .replace(/@会话\{[^}]+\}/g, ' ')
    .replace(/@\{([^}\n]+)\}/g, (_, p) => {
      const parts = String(p).split('/');
      return ' ' + (parts[parts.length - 1] || '') + ' ';
    })
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildInstantFallbackTitle(rawText) {
  const original = String(rawText || '').trim();
  if (!original) return '新对话';

  let slashLabel = '';
  let body = original;
  const slashMatch = body.match(/^\s*\/([a-zA-Z0-9_-]+)(?:\s+|$)/);
  if (slashMatch) {
    const cmd = slashMatch[1].toLowerCase();
    slashLabel = SLASH_PREFIX_LABELS.get(cmd) || '';
    body = body.slice(slashMatch[0].length);
  }

  const cleaned = stripInjectedContextNoise(body)
    .replace(/^[，。！？、：；,.!?:;\-\s]+/, '')
    .trim();

  if (!cleaned) {
    return slashLabel || '图片与附件分析';
  }

  // Extract first meaningful clause
  const firstClause = cleaned.split(/[。！？!?\r\n；;]/)[0].trim() || cleaned;
  const concise = firstClause
    .replace(/^(?:请帮我|帮我|麻烦你?|请你?|我想让你?|我要求|我想|看看能不能|你先看看|去设计一个功能)/u, '')
    .replace(/^[，、：\s]+/, '')
    .trim() || firstClause;

  const combined = slashLabel && !concise.includes(slashLabel)
    ? `${slashLabel}：${concise}`
    : concise;

  return combined.slice(0, 20).replace(/[，、：；,.!?:;\s]+$/u, '') || '新对话';
}

export function isEnglishOrUnrefinedAutoTitle(chat) {
  if (!chat || chat.customTitle) return false;
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  if (!msgs.length) return false;
  const title = String(chat.title || '').trim();
  if (!title || title === '新对话') return true;
  if (/^\s*(?:\/[a-z]+|\[MCP:|@\{|https?:\/\/)/i.test(title)) return true;
  if (!hasChineseChars(title)) {
    const latinWords = title.match(LATIN_WORD_RE) || [];
    if (latinWords.length >= 1 || title.length >= 4) return true;
  }
  return false;
}

export function isTrivialFollowUpMessage(rawText) {
  const cleaned = stripInjectedContextNoise(rawText)
    .replace(/[\p{P}\p{S}\s]+/gu, '')
    .trim();
  if (!cleaned) return true;
  if (cleaned.length <= 3) return true;
  const normalized = stripInjectedContextNoise(rawText)
    .replace(/[。！？!?，,、：；.\s]+$/gu, '')
    .trim();
  if (normalized.length <= 14 && TRIVIAL_FOLLOWUP_RE.test(normalized)) {
    return true;
  }
  return false;
}

function extractKeyTerms(text) {
  const s = stripInjectedContextNoise(text).toLowerCase();
  const terms = new Set();
  for (const m of s.matchAll(/[a-z0-9_-]{3,}/g)) {
    terms.add(m[0]);
  }
  for (const m of s.matchAll(/[\p{Script=Han}]{2,}/gu)) {
    const seg = m[0];
    for (let i = 0; i < seg.length - 1; i++) {
      terms.add(seg.slice(i, i + 2));
    }
  }
  return terms;
}

export function countValidUserTurns(chat) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  let count = 0;
  for (const m of msgs) {
    if (m?.role === 'user' && String(m.text || '').trim()) count++;
  }
  return count;
}

export function evaluateTitleRefreshNeed(chat, { force = false } = {}) {
  if (!chat) return { shouldRun: false, reason: 'missing_chat' };
  if (!force && chat.customTitle) return { shouldRun: false, reason: 'custom_locked' };

  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  const userMsgs = msgs.filter(m => m?.role === 'user' && String(m.text || '').trim());
  const asstMsgs = msgs.filter(m => m?.role === 'assistant' && String(m.text || '').trim());
  if (!userMsgs.length) return { shouldRun: false, reason: 'no_user_messages' };
  if (force) return { shouldRun: true, reason: 'forced' };
  if (!asstMsgs.length) return { shouldRun: false, reason: 'waiting_first_reply' };

  const meta = chat.autoTitleMeta || {};
  // Always generate after first turn or if current title is still English/unrefined
  if (!meta.version || !meta.userTurns || isEnglishOrUnrefinedAutoTitle(chat)) {
    return { shouldRun: true, reason: 'initial_or_unrefined' };
  }

  const totalUserTurns = userMsgs.length;
  const deltaTurns = totalUserTurns - (Number(meta.userTurns) || 0);
  if (deltaTurns <= 0) {
    return { shouldRun: false, reason: 'already_up_to_date' };
  }

  const latestUserText = userMsgs.at(-1)?.text || '';
  if (isTrivialFollowUpMessage(latestUserText) && deltaTurns < 5) {
    return { shouldRun: false, reason: 'trivial_followup' };
  }

  const cleanLatest = stripInjectedContextNoise(latestUserText);
  const hasSlashCmd = /^\s*\/[a-zA-Z0-9_-]+/.test(latestUserText);
  const hasShiftCue = TOPIC_SHIFT_CUE_RE.test(cleanLatest);

  if (hasSlashCmd || hasShiftCue) {
    return { shouldRun: true, reason: 'explicit_shift_cue' };
  }

  // Check lexical overlap between latest substantive user request and current title + history
  if (cleanLatest.length >= 12) {
    const titleTerms = extractKeyTerms([chat.title, ...(chat.titleHistory || []).slice(-2)].join(' '));
    const reqTerms = extractKeyTerms(cleanLatest);
    let overlap = 0;
    for (const t of reqTerms) {
      if (titleTerms.has(t)) overlap++;
    }
    if (reqTerms.size >= 4 && overlap === 0) {
      return { shouldRun: true, reason: 'low_lexical_overlap' };
    }
  }

  // Periodic milestone check every 4 substantive user turns
  if (deltaTurns >= 4) {
    return { shouldRun: true, reason: 'periodic_milestone' };
  }

  return { shouldRun: false, reason: 'same_topic' };
}

export function buildDynamicTitlePrompt(chat, { cliHint = '' } = {}) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  const userMsgs = msgs.filter(m => m?.role === 'user' && String(m.text || '').trim());
  const asstMsgs = msgs.filter(m => m?.role === 'assistant' && String(m.text || '').trim());

  const firstUser = stripInjectedContextNoise(userMsgs[0]?.text || '').slice(0, 160);
  const recentUsers = userMsgs
    .slice(-3)
    .map((m, i, arr) => {
      const turnNo = userMsgs.length - arr.length + i + 1;
      return `第${turnNo}轮用户：${stripInjectedContextNoise(m.text).slice(0, 180)}`;
    })
    .join('\n');
  const latestAsst = stripInjectedContextNoise(asstMsgs.at(-1)?.text || '').slice(0, 160);
  const historyList = Array.isArray(chat.titleHistory) ? chat.titleHistory.slice(-4) : [];
  const curTitle = String(chat.title || '').trim();
  const curIsChinese = hasChineseChars(curTitle) && curTitle !== '新对话' && !/^\s*[/[@]/.test(curTitle);

  const lines = [
    '你是专业对话标题提炼器。请根据下面的对话脉络，拟定一个精炼、准确的中文会话标题。',
    '',
    '【硬性要求】',
    '1. 必须以自然流畅的中文为主体（可保留必要的技术缩写如 DSH、MCP、GPT、ACP、CLI、CSS、API，严禁输出整句英文标题）。',
    '2. 字数严格控制在 6～18 个字之间，不要句号、引号、书名号、换行或“标题：”前缀。',
    '3. 跨任务动态演进规则（重点）：',
    '   - 单一主题任务：直接提炼核心动宾或主题短语（例：反重力账户额度浮层设计）。',
    '   - 双任务演进（先做A后做B）：用“与”或“及”串联两个核心事项（例：蜂群看板接入与动态标题）。',
    '   - 多任务演进（A→B→C或长期多主题交流）：以【当前最新任务】为核心放在最前，前序多项合并概括（例：动态中文标题与工作台多项优化），总长不超过 18 字。'
  ];

  if (curIsChinese && userMsgs.length > 1) {
    lines.push('4. 若【当前标题】已经准确涵盖最新交流内容、无需改动，请直接只输出 KEEP。');
  }
  lines.push('只输出最终标题文本本身（或 KEEP），绝不解释，绝不调用任何工具。', '');

  if (curTitle && curTitle !== '新对话') {
    lines.push(`【当前标题】${curTitle}`);
  }
  if (cliHint && cliHint !== curTitle) {
    lines.push(`【英文线索参考（须译为精炼中文）】${cliHint}`);
  }
  if (historyList.length) {
    lines.push(`【前序阶段标题脉络】${historyList.join(' -> ')}`);
  }
  if (firstUser && userMsgs.length > 1) {
    lines.push(`【最初任务摘要】${firstUser}`);
  }
  lines.push('【最近交流重点】', recentUsers);
  if (latestAsst) {
    lines.push(`最新回复摘要：${latestAsst}`);
  }

  return lines.join('\n');
}

export function sanitizeGeneratedTitle(rawOutput, chat) {
  const curTitle = String(chat?.title || '').trim();
  let out = String(rawOutput || '')
    .replace(/^```[a-z]*\n?|```$/gi, '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .find(Boolean) || '';

  out = out
    .replace(/^(?:会话标题|新标题|标题|Title)\s*[:：]\s*/i, '')
    .replace(/^["'“”‘’「」『』《》【】]+|["'“”‘’「」『』《》【】。.！!？?；;，,、]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^KEEP$/i.test(out) && hasChineseChars(curTitle) && curTitle !== '新对话') {
    return { keep: true, title: curTitle };
  }

  if (out.length > 22) {
    out = out.slice(0, 20).replace(/[，、与及和·\s]+$/u, '').trim();
  }

  if (!out || out.length < 2 || !hasChineseChars(out)) {
    // Heuristic fallback from latest + first user message if model failed to output Chinese
    const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
    const userMsgs = msgs.filter(m => m?.role === 'user' && String(m.text || '').trim());
    const fallbackSrc = userMsgs.at(-1)?.text || userMsgs[0]?.text || '';
    const fb = buildInstantFallbackTitle(fallbackSrc);
    if (hasChineseChars(fb)) {
      return { keep: fb === curTitle, title: fb };
    }
    return { keep: true, title: curTitle || '日常对话交流' };
  }

  return { keep: out === curTitle, title: out };
}

export function applyTitleEvolution(chat, nextTitle, { isInitial = false } = {}) {
  const cleanNext = String(nextTitle || '').trim().slice(0, 60);
  if (!cleanNext) return false;

  const prevTitle = String(chat.title || '').trim();
  const userTurns = countValidUserTurns(chat);

  if (prevTitle && prevTitle !== '新对话' && prevTitle !== cleanNext && !isInitial) {
    // Keep meaningful previous titles in titleHistory for search & hover lineage
    const firstUserRaw = stripInjectedContextNoise(chat.messages?.find(m => m?.role === 'user')?.text || '');
    const isRawTruncatedPrefix = firstUserRaw && firstUserRaw.startsWith(prevTitle) && prevTitle.length >= 16;
    if (!isRawTruncatedPrefix) {
      if (!Array.isArray(chat.titleHistory)) chat.titleHistory = [];
      if (!chat.titleHistory.includes(prevTitle)) {
        chat.titleHistory.push(prevTitle);
        if (chat.titleHistory.length > 12) {
          chat.titleHistory = chat.titleHistory.slice(-12);
        }
      }
    }
  }

  const changed = prevTitle !== cleanNext;
  chat.title = cleanNext;
  chat.autoTitleMeta = {
    version: 1,
    updatedAt: Date.now(),
    userTurns
  };
  return changed;
}

export function createTitleRuntime({
  isEnabled,
  listAllChats,
  getChatById,
  persistChatTitle,
  generateViaLlm,
  diagnostics,
  onStatusChange
}) {
  const pendingRealtime = new Map(); // chatId -> { force, cliHint }
  const pendingBackfill = new Set(); // chatId
  const cliHintsByChat = new Map();  // chatId -> string
  const lastAttemptByChat = new Map(); // chatId -> timestamp

  let processing = false;
  let backfillRunning = false;
  let backfillStats = { total: 0, completed: 0, updated: 0 };

  function rememberCliHint(chatId, hint) {
    if (!chatId || !hint) return;
    cliHintsByChat.set(chatId, String(hint).trim().slice(0, 120));
    if (cliHintsByChat.size > 200) {
      cliHintsByChat.delete(cliHintsByChat.keys().next().value);
    }
  }

  function countRemainingEnglishChats() {
    let count = 0;
    try {
      for (const c of listAllChats()) {
        if (c && isEnglishOrUnrefinedAutoTitle(c)) count++;
      }
    } catch {}
    return count;
  }

  function getStatus() {
    return {
      enabled: Boolean(isEnabled()),
      processing,
      backfillRunning,
      queuedRealtime: pendingRealtime.size,
      queuedBackfill: pendingBackfill.size,
      englishTitleCount: countRemainingEnglishChats(),
      backfillStats: { ...backfillStats }
    };
  }

  function emitStatus() {
    try { onStatusChange?.(getStatus()); } catch {}
  }

  async function processSingleChat(chatId, { force = false, cliHint = '', isBackfill = false } = {}) {
    const chat = getChatById(chatId);
    if (!chat) return false;
    if (!force && chat.customTitle) return false;

    const evalRes = evaluateTitleRefreshNeed(chat, { force });
    if (!evalRes.shouldRun) return false;

    const now = Date.now();
    const lastAt = lastAttemptByChat.get(chatId) || 0;
    if (!force && !isBackfill && evalRes.reason !== 'initial_or_unrefined' && evalRes.reason !== 'explicit_shift_cue' && (now - lastAt < 8000)) {
      return false;
    }
    lastAttemptByChat.set(chatId, now);

    const hint = cliHint || cliHintsByChat.get(chatId) || '';
    const prompt = buildDynamicTitlePrompt(chat, { cliHint: hint });
    let rawReply = '';
    try {
      rawReply = await generateViaLlm(prompt);
    } catch (err) {
      diagnostics?.(`智能标题生成跳过 (${chatId.slice(0, 8)}): ${err?.message || err}`);
      return false;
    }

    // Re-read fresh chat from DB in case messages or customTitle changed while LLM ran
    const freshChat = getChatById(chatId);
    if (!freshChat) return false;
    if (!force && freshChat.customTitle) return false;

    const isInitial = !freshChat.autoTitleMeta?.version || isEnglishOrUnrefinedAutoTitle(freshChat);
    const { keep, title: nextTitle } = sanitizeGeneratedTitle(rawReply, freshChat);

    if (keep) {
      freshChat.autoTitleMeta = {
        version: 1,
        updatedAt: Date.now(),
        userTurns: countValidUserTurns(freshChat)
      };
      persistChatTitle(freshChat, { changed: false });
      return false;
    }

    const changed = applyTitleEvolution(freshChat, nextTitle, { isInitial });
    if (force) freshChat.customTitle = false;
    persistChatTitle(freshChat, { changed: true });
    return changed;
  }

  async function pumpQueue() {
    if (processing) return;
    processing = true;
    emitStatus();
    try {
      while (pendingRealtime.size > 0 || pendingBackfill.size > 0) {
        // Realtime active conversations always preempt background backfill!
        if (pendingRealtime.size > 0) {
          const [chatId, opts] = pendingRealtime.entries().next().value;
          pendingRealtime.delete(chatId);
          pendingBackfill.delete(chatId);
          if (!opts.force && !isEnabled()) continue;
          await processSingleChat(chatId, opts);
          continue;
        }

        if (pendingBackfill.size > 0) {
          const chatId = pendingBackfill.values().next().value;
          pendingBackfill.delete(chatId);
          if (!isEnabled()) {
            pendingBackfill.clear();
            backfillRunning = false;
            break;
          }
          const updated = await processSingleChat(chatId, { force: false, isBackfill: true });
          backfillStats.completed++;
          if (updated) backfillStats.updated++;
          emitStatus();
          if (pendingBackfill.size > 0 && pendingRealtime.size === 0) {
            await new Promise(r => setTimeout(r, 850));
          }
        }
      }
    } finally {
      processing = false;
      if (pendingBackfill.size === 0) backfillRunning = false;
      emitStatus();
    }
  }

  function scheduleForChat(chatId, { force = false, cliHint = '' } = {}) {
    if (!chatId) return;
    if (cliHint) rememberCliHint(chatId, cliHint);
    if (!force && !isEnabled()) return;
    const prev = pendingRealtime.get(chatId);
    pendingRealtime.set(chatId, {
      force: Boolean(force || prev?.force),
      cliHint: cliHint || prev?.cliHint || ''
    });
    void pumpQueue();
  }

  function startHistoryLocalization({ limit = 150 } = {}) {
    let added = 0;
    const candidates = listAllChats().filter(c => c && isEnglishOrUnrefinedAutoTitle(c));
    for (const c of candidates.slice(0, limit)) {
      if (!pendingBackfill.has(c.id) && !pendingRealtime.has(c.id)) {
        pendingBackfill.add(c.id);
        added++;
      }
    }
    if (pendingBackfill.size > 0) {
      backfillRunning = true;
      backfillStats = { total: pendingBackfill.size, completed: 0, updated: 0 };
      emitStatus();
      void pumpQueue();
    } else {
      emitStatus();
    }
    return { queued: added, remaining: candidates.length, status: getStatus() };
  }

  return {
    rememberCliHint,
    scheduleForChat,
    startHistoryLocalization,
    getStatus
  };
}
