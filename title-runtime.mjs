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

// Unified passive metadata thresholds shared by:
// 1) Division prefix (`前缀 - 内容`)
// 2) Holistic summary + sub-direction (`总括 / 细方向`)
// 3) Reverse-chronological plain-language topics (`TOPICS`)
// 4) 3-color auto-classification (`red` / `yellow` / `purple`)
export const CHAT_META_THRESHOLDS = Object.freeze({
  initUsagePct: 3,         // Establish prefix / direction / auto-color once context reaches >= 3%
  initEstTokens: 2500,     // Fallback when chat.usage is unavailable
  recheckDeltaPct: 8,      // Passively re-check all metadata together every +8% context growth
  recheckDeltaTokens: 12000,
  pivotRatio: 0.65         // Shared hysteresis threshold before switching prefix or auto-color
});

export function measureChatTokenProgress(chat) {
  const used = Number(chat?.usage?.used);
  const size = Number(chat?.usage?.size);
  const hasUsage = Number.isFinite(used) && Number.isFinite(size) && size > 0 && used >= 0;
  const usagePct = hasUsage ? Number(((used / size) * 100).toFixed(2)) : null;

  let totalChars = 0;
  for (const m of Array.isArray(chat?.messages) ? chat.messages : []) {
    if (typeof m?.text === 'string') totalChars += m.text.length;
  }
  const estTokens = Math.round(totalChars / 2.2);
  return { hasUsage, usagePct, estTokens };
}

export function hasReachedInitMetaThreshold(chat) {
  const { hasUsage, usagePct, estTokens } = measureChatTokenProgress(chat);
  return (hasUsage && usagePct >= CHAT_META_THRESHOLDS.initUsagePct) || estTokens >= CHAT_META_THRESHOLDS.initEstTokens;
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
  // Always generate once after first turn or if current title is still English/unrefined
  if (!meta.version || !meta.userTurns || isEnglishOrUnrefinedAutoTitle(chat)) {
    return { shouldRun: true, reason: 'initial_or_unrefined' };
  }

  const totalUserTurns = userMsgs.length;
  const deltaTurns = totalUserTurns - (Number(meta.userTurns) || 0);
  if (deltaTurns <= 0) {
    return { shouldRun: false, reason: 'already_up_to_date' };
  }

  const { hasUsage, usagePct, estTokens } = measureChatTokenProgress(chat);
  const hasPrefix = Boolean(extractExistingPrefix(chat.title));

  // Passive threshold 1: establish initial prefix + direction + auto-color once token volume crosses threshold
  if (!hasPrefix && hasReachedInitMetaThreshold(chat)) {
    return { shouldRun: true, reason: 'token_prefix_threshold' };
  }

  // Passive threshold 2: re-check all metadata together whenever token quota grows by +8% (or +12k est tokens)
  if (hasUsage && Number.isFinite(Number(meta.usagePct))) {
    const deltaPct = usagePct - Number(meta.usagePct);
    if (deltaPct >= CHAT_META_THRESHOLDS.recheckDeltaPct) {
      return { shouldRun: true, reason: 'token_pct_milestone' };
    }
    return { shouldRun: false, reason: 'below_token_threshold' };
  }

  const prevEst = Number.isFinite(Number(meta.estTokens)) ? Number(meta.estTokens) : 0;
  if (estTokens - prevEst >= CHAT_META_THRESHOLDS.recheckDeltaTokens) {
    return { shouldRun: true, reason: 'token_est_milestone' };
  }

  return { shouldRun: false, reason: 'below_token_threshold' };
}

const AUTO_COLOR_PATTERNS = {
  red: /修复|修一下|修好|修理|报错|故障|失败|崩溃|闪退|卡死|不显示|打不开|失灵|排查|排障|异常|抖一下|错位|不见了|断了|丢了|坏了|连不上|没反应|无法(?:启动|打开|加载|使用|显示)|bug|error|fix|crash|broken/i,
  yellow: /文案|改稿|润色|宣发|推文|标题党|脚本|话术|公众号|小红书|抖音|朋友圈|宣传|软文|公关|写一篇|起草|演讲稿|简介|口播|新闻稿|发版说明|更新日志|开头设计|钩子|改写/i,
  purple: /生图|生成图|画一张|画个|配图|参考图|海报|封面图|logo|图标设计|插画|效果图|渲染图|出图|修图|做图|演示图|绘图|画图|image-generator/i
};

export function normalizeTopicTags(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const clean = String(item || '')
      .replace(/^["'“”‘’「」『』《》【】•·\-*\d.)\s]+|["'“”‘’「」『』《》【】。.！!？?；;，,、\s]+$/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 16);
    if (!clean || clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 16) break;
  }
  return out;
}

export function normalizeTopicSummary(raw) {
  return String(raw || '')
    .replace(/^(?:SUMMARY|点题|主题|总述)\s*[:：]\s*/i, '')
    .replace(/^["'“”‘’「」『』《》【】•·\-*\s]+|["'“”‘’「」『』《》【】。.！!？?；;，,、\s]+$/gu, '')
    .replace(/\s*[—–\/]\s*/g, ' - ')
    .replace(/\s+-\s+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);
}

const GENERIC_TOPIC_FILLER_RE = /^(?:(?:反重力|工作台|界面|系统|功能|对话|交互)?(?:多项|五项|全面|持续|整体)?(?:优化|修复|改进|调整|升级|扩展|功能迭代|体验优化))$/;

export function deriveTopicSummaryFallback(chat) {
  const title = String(chat?.title || '').trim();
  const hist = Array.isArray(chat?.titleHistory) ? chat.titleHistory.filter(Boolean) : [];
  const allTitles = [...hist, ...(title && title !== '新对话' ? [title] : [])].join(' ');
  if (hist.length >= 2) {
    if (/Obsidian|知识库|归档方案/.test(allTitles)) {
      return '对话归档与知识库整理';
    }
    if (/虚拟机|U盾|Win10|Win11/i.test(allTitles)) {
      return '虚拟机部署与 U 盾配置';
    }
    if (/代理|异常排查/.test(allTitles)) {
      return '代理故障排查与残留清理';
    }
    if (/语音|录音|麦克风|纠错/.test(title)) {
      return '语音识别与纠错优化';
    }
    if (/Skill|软链接/i.test(allTitles) && /修复|排查|故障/.test(allTitles)) {
      return 'Skill 软链接与启动故障排查';
    }
    if (/设置|置顶|颜色|定位卡|预览/.test(allTitles)) {
      return '对话界面与设置页优化';
    }
    if (/蜂群|Token|瘦身|发版|表格/.test(allTitles)) {
      return '性能优化、存储瘦身与发版';
    }
    if (/转交|液态玻璃|流程图|拖拽/.test(allTitles)) {
      return '对话管理与界面动效优化';
    }
    if (/工作台|反重力/.test(allTitles) && /修复|排查|故障/.test(allTitles)) {
      return '界面细节修复与交互优化';
    }
  }
  if (title && title !== '新对话') {
    const cleanFull = normalizeTopicSummary(title.replace(/[与及和](?:工作台|反重力)?多项(?:优化|修复|改进)$/, ''));
    return cleanFull || normalizeTopicSummary(title);
  }
  const topics = deriveReadableTopicsFallback(chat);
  return topics[0] || '';
}

function toNaturalSpokenTopic(phrase) {
  const s = String(phrase || '').trim();
  if (!s) return '';
  // Already starts with a natural spoken verb
  if (/^(?:改了|优化了|修复了|增加了|新增了|接入了|调整了|取消了|删除了|清理了|排查了|重构了|整理了|搭建了|配置了|写了|打磨了|扩展了|实现了|解决了)/.test(s)) {
    return s;
  }
  const suffixRules = [
    [/^(.{2,10})修复$/, '修复了$1'],
    [/^(.{2,10})排查$/, '排查了$1'],
    [/^(.{2,10})清理$/, '清理了$1'],
    [/^(.{2,10})优化$/, '优化了$1'],
    [/^(.{2,10})接入$/, '接入了$1'],
    [/^(.{2,10})扩展$/, '扩展了$1'],
    [/^(.{2,10})升级$/, '升级了$1'],
    [/^(.{2,10})调整$/, '调整了$1'],
    [/^(.{2,10})打磨$/, '打磨了$1'],
    [/^(.{2,10})部署$/, '部署了$1'],
    [/^(.{2,10})配置$/, '配置了$1'],
    [/^(.{2,10})筛选$/, '增加了$1筛选'],
    [/^(.{2,10})标记$/, '增加了$1'],
    [/^(.{2,10})设计$/, '设计了$1'],
    [/^(.{2,10})归类$/, '增加了$1归类'],
    [/^(.{2,10})转交$/, '增加了$1转交'],
    [/^(.{2,10})渲染$/, '优化了$1渲染'],
    [/^(.{2,10})管理$/, '优化了$1管理'],
    [/^(.{2,10})重构$/, '重构了$1'],
    [/^(.{2,10})调研$/, '调研了$1'],
    [/^(.{2,10})对比$/, '对比了$1'],
    [/^(.{2,10})缓存$/, '增加了$1缓存'],
    [/^(.{2,10})瘦身$/, '优化了$1瘦身']
  ];
  for (const [re, rep] of suffixRules) {
    if (re.test(s)) return s.replace(re, rep).slice(0, 16);
  }
  return s;
}

function topicSemanticCore(phrase) {
  return String(phrase || '')
    .replace(/^(?:改了|优化了|修复了|增加了|新增了|接入了|调整了|取消了|删除了|清理了|排查了|重构了|整理了|搭建了|配置了|写了|打磨了|扩展了|实现了|解决了|设计了|调研了|对比了)/, '')
    .replace(/^(?:反重力|工作台|DSH|GPT|AI|对话)/i, '')
    .replace(/(?:多项|五项|全面|持续)?(?:优化|修复|改进|调整|功能|迭代|设计|体验|面板|功能迭代)$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
    .trim();
}

export function deriveReadableTopicsFallback(chat) {
  const raw = [];
  const hist = Array.isArray(chat?.titleHistory) ? chat.titleHistory : [];
  const title = String(chat?.title || '').trim();
  // Strictly reverse-chronological: most recent first -> earliest last
  const sources = [...(title && title !== '新对话' ? [title] : []), ...hist.slice().reverse()];
  for (const src of sources) {
    const parts = String(src || '')
      .split(/[与及、和/]+/)
      .map(s => s.trim())
      .filter(Boolean);
    for (const p of parts) {
      if (GENERIC_TOPIC_FILLER_RE.test(p) || /多项(?:优化|修复|改进|调整|升级)$/.test(p) || /界面(?:多项)?优化$/.test(p)) continue;
      if (/^新对话$/.test(p)) continue;
      raw.push(toNaturalSpokenTopic(p));
    }
  }
  const normalized = normalizeTopicTags(raw);
  // Collapse exact, substring, and same-semantic-core near-duplicates while preserving chronological order
  const deduped = [];
  const cores = [];
  for (const item of normalized) {
    const core = topicSemanticCore(item);
    const redundant = deduped.some((prev, idx) => {
      if (prev === item || prev.includes(item) || item.includes(prev)) return true;
      const pCore = cores[idx];
      if (core.length >= 2 && pCore.length >= 2 && (pCore === core || pCore.includes(core) || core.includes(pCore))) {
        return true;
      }
      return false;
    });
    if (!redundant) {
      deduped.push(item);
      cores.push(core);
    }
  }
  return deduped;
}

/**
 * 3-color hysteresis auto-classifier:
 * - Only auto-assigns red (修复), yellow (文案), purple (生图); everything else stays uncolored.
 * - Never touches user-locked colors (`chat.colorTagLocked`) or manual `aurora`.
 * - Waits until >= 3 valid user turns before assigning.
 * - Ignores short confirmation turns (<10 chars like "好的/继续") when computing dominance ratio,
 *   and incorporates title/history lineage as high-signal context.
 * - Prevents flip-flopping on temporary topic detours (requires >= 65% overall majority + >= 2 of last 3 substantive turns to switch).
 */
export function evaluateAutoColorTag(chat) {
  if (!chat || chat.colorTagLocked || chat.colorTag === 'aurora') return null;
  const msgs = Array.isArray(chat.messages) ? chat.messages : [];
  const userMsgs = msgs.filter(m => m?.role === 'user' && String(m.text || '').trim());
  if (userMsgs.length < 3) return null;

  const scores = { red: 0, yellow: 0, purple: 0 };
  const turnCats = [];
  let substantiveTurns = 0;

  for (const m of userMsgs) {
    const txt = stripInjectedContextNoise(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (txt.length < 8 && !AUTO_COLOR_PATTERNS.red.test(txt) && !AUTO_COLOR_PATTERNS.yellow.test(txt) && !AUTO_COLOR_PATTERNS.purple.test(txt)) {
      continue;
    }
    substantiveTurns++;
    const matched = [];
    for (const [cat, re] of Object.entries(AUTO_COLOR_PATTERNS)) {
      if (re.test(txt)) {
        scores[cat]++;
        matched.push(cat);
      }
    }
    turnCats.push(matched);
  }

  // Title & titleHistory carry strong holistic intent signal
  const titleText = [chat.title || '', ...(Array.isArray(chat.titleHistory) ? chat.titleHistory : [])].join(' ');
  for (const [cat, re] of Object.entries(AUTO_COLOR_PATTERNS)) {
    if (re.test(titleText)) {
      scores[cat] += 1.5;
    }
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [bestCat, bestCount] = ranked[0];
  const matchedTotal = scores.red + scores.yellow + scores.purple;
  if (bestCount < 2.5 || matchedTotal === 0 || substantiveTurns === 0) return null;

  const denom = substantiveTurns + 1.5;
  const bestRatio = bestCount / denom;
  const classifiedRatio = bestCount / matchedTotal;
  const curColor = String(chat.colorTag || '');

  if (!curColor) {
    if (bestRatio >= 0.30 && classifiedRatio >= 0.65) return bestCat;
    return null;
  }

  if (curColor === bestCat) return null;

  // Already auto-colored: share unified pivotRatio (>= 65%) + recent 2/3 substantive turns before switching
  const recent3 = turnCats.slice(-3);
  const recentBest = recent3.filter(cats => cats.includes(bestCat)).length;
  if (bestRatio >= CHAT_META_THRESHOLDS.pivotRatio && recentBest >= 2) {
    return bestCat;
  }
  return null;
}

const DIVISION_PREFIX_RULES = [
  [/语音|录音|麦克风|听写|纠错/, '语音'],
  [/Skill|技能|软链接/i, 'Skill'],
  [/MCP|插件/i, '插件'],
  [/文案|口播|脚本|改稿|宣发|推文/, '文案'],
  [/生图|海报|封面|配图|参考图|演示图/, '生图'],
  [/版本发布|开源发版|开源仓库|发版/, '开源'],
  [/Obsidian|知识库|归档|总库|管理体系|文档整理/i, '整理'],
  [/虚拟机|U盾|Win10|Win11|联网屏蔽/i, '软件'],
  [/Token|性能|瘦身|卡顿|存储|蜂群/i, '性能'],
  [/代理|故障|排查|异常|报错|崩溃|错误管理|诊断/, '排查'],
  [/对话管理|错发对话|转交|分区|文件夹/, '对话'],
  [/设置|置顶|颜色|定位卡|富文本|界面|液态玻璃|代码块|悬停|输入框|美化|额度展示/, '界面'],
  [/模型|调研|对比|原理|解析|学习/, '调研']
];

export function extractExistingPrefix(title) {
  const m = String(title || '').trim().match(/^([\u4e00-\u9fa5A-Za-z0-9]{2,6})\s*[-—–]\s+(.+)$/);
  return m ? m[1] : '';
}

export function shouldSwitchDivisionPrefix(chat, existingPrefix, candidatePrefix) {
  if (!existingPrefix || !candidatePrefix || existingPrefix === candidatePrefix) return false;
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  const userMsgs = msgs.filter(m => m?.role === 'user' && String(m.text || '').trim());
  if (userMsgs.length < 6) return false;
  const targetRule = DIVISION_PREFIX_RULES.find(([, p]) => p === candidatePrefix);
  if (!targetRule) return false;
  const [targetRe] = targetRule;
  const existingRule = DIVISION_PREFIX_RULES.find(([, p]) => p === existingPrefix);
  const existingRe = existingRule ? existingRule[0] : null;

  let targetHits = 0;
  let existingHits = 0;
  const recentFlags = [];
  for (const m of userMsgs) {
    const t = stripInjectedContextNoise(m.text || '').slice(0, 600);
    const hitTarget = targetRe.test(t);
    const hitExisting = existingRe ? existingRe.test(t) : false;
    if (hitTarget) targetHits++;
    if (hitExisting) existingHits++;
    recentFlags.push(hitTarget);
  }
  const matched = targetHits + existingHits;
  const recent3Hits = recentFlags.slice(-3).filter(Boolean).length;
  return matched > 0 && (targetHits / matched) >= CHAT_META_THRESHOLDS.pivotRatio && recent3Hits >= 2;
}

export function inferDivisionPrefix(chat) {
  const curTitle = String(chat?.title || '').trim();
  const existing = extractExistingPrefix(curTitle);
  if (existing) return existing;
  for (const [re, prefix] of DIVISION_PREFIX_RULES) {
    if (re.test(curTitle)) return prefix;
  }
  const hist = Array.isArray(chat?.titleHistory) ? chat.titleHistory.join(' ') : '';
  for (const [re, prefix] of DIVISION_PREFIX_RULES) {
    if (re.test(hist)) return prefix;
  }
  return '';
}

export function formatDividedTitle(prefix, detail) {
  const p = String(prefix || '').trim().slice(0, 6);
  let d = String(detail || '')
    .replace(/^[\u4e00-\u9fa5A-Za-z0-9]{2,6}\s*[-—–]\s*/, '')
    .replace(/[与及和](?:工作台|反重力)?多项(?:优化|修复|改进|调整)$/u, '')
    .trim();
  if (!p) return d;
  if (!d || d === p) return p;
  if (d.length > 18) d = d.slice(0, 18).replace(/[，、与及和·\s]+$/u, '').trim();
  return `${p} - ${d}`;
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
  const existingPrefix = extractExistingPrefix(curTitle);
  const readyForPrefix = Boolean(existingPrefix) || hasReachedInitMetaThreshold(chat);
  const lockedPrefix = readyForPrefix ? inferDivisionPrefix(chat) : '';

  const lines = readyForPrefix ? [
    '你是专业对话标题提炼器。用户按【直白分工前缀 - 当前具体进展】来管理每条对话，请按此格式拟定中文会话标题。',
    '',
    '【硬性要求】',
    '1. 标题必须采用固定两段式：`分工前缀 - 当前具体内容`（中间用空格+短横杠 ` - ` 连接，总长 8～22 字，不要句号、引号、书名号或“标题：”前缀）。',
    '2. 左侧【分工前缀】（2～4 字自然中文词，不硬凑字数，怎么顺口怎么写）：',
    '   - 优先复用自然顺口的常用词：语音 / 改语音 / 界面 / 设置 / Skill / 插件 / 对话 / 排查 / 修复 / 文案 / 生图 / 整理 / 性能 / 开源 / 软件 / 调研（严禁生硬造词如「做发版」「理知识」）。',
    '   - 若当前对话已有明确的分工前缀（如「语音 - ...」「开源 - ...」），后续演进必须保持左侧分工前缀不变，只更新右侧内容！',
    '3. 右侧【当前具体内容】（4～14 字）：',
    '   - 写清楚最近正在做的具体事项（例：`语音 - 纠错提速与交互优化`、`界面 - 悬停定位卡与颜色筛选`、`开源 - 仓库整理与版本发布`、`文案 - 短视频开头钩子规则`）。',
    '   - 严禁使用「工作台多项优化」「反重力多项优化」「多项修复」等空泛套话。'
  ] : [
    '你是专业对话标题提炼器。当前对话还处于前 1～2 轮，请先拟定一个直白、干练的中文短标题（暂不强行加前缀，等满 3 轮稳定后再归入固定分工前缀）。',
    '',
    '【硬性要求】',
    '1. 自然流畅的中文，4～14 字，5 岁小孩一听就懂但用词成熟干练，不要句号、引号、书名号或“标题：”前缀。',
    '2. 严禁使用「工作台多项优化」「反重力多项优化」「多项修复」等空泛套话。'
  ];

  const existingSummary = String(chat.topicSummary || '').trim();
  const existingTopics = Array.isArray(chat.topicTags) ? chat.topicTags : [];

  if (curIsChinese && userMsgs.length > 1) {
    lines.push('4. 若【当前标题】已经符合 `分工前缀 - 当前具体内容` 格式且准确涵盖最新进展，第一行请直接只输出 KEEP。');
  }
  lines.push(
    '5. 第二行请用 `SUMMARY: 整体大类 - XX方向`（用短横杠 ` - ` 隔开，右边必须是单一、极简的「2～4字+方向」，总长 8～20 字）：',
    '   - 严禁在右边用「与 / 和 / 、」罗列多个方向（如禁止「标题与设置方向」），只定一个最核心的单一方向用来约束这条对话的专职分工！',
    '   - 例：`优化工作台界面 - 交互方向`、`优化工作台界面 - 标题方向`、`优化工作台底层 - 性能方向`、`语音识别优化 - 纠错方向`。',
    '   - 若【当前点题】已经定了 ` - XX方向`，即使后面临时插播了其他小事，也必须保持原方向不动！',
    '6. 第三行请用 `TOPICS: 事项1 | 事项2 | ...` 按【时间倒序（最近刚做的排最前面 → 最早做的排最后面）】列出本对话具体干过哪些独立的事：',
    '   - 统一用直观大白话动宾句式：「改了…」「优化了…」「修复了…」「增加了…」「取消了…」「调整了…」（例：优化了录音功能、修复了图片不显示、增加了对话置顶、取消了旧目录入口），禁止生硬缩写和空泛套话。',
    '   - 同一个模块/同一件事的多轮修改必须合并为 1 条，绝不拆成多个重复标签；严格保持最新在前、最早在后的倒序。',
    '只输出这三行（第一行标题或 KEEP，第二行 SUMMARY: ...，第三行 TOPICS: ...），绝不解释，绝不调用任何工具。',
    ''
  );

  if (lockedPrefix) {
    lines.push(`【固定分工前缀（请保持不变）】${lockedPrefix}`);
  }

  if (curTitle && curTitle !== '新对话') {
    lines.push(`【当前标题】${curTitle}`);
  }
  if (existingSummary) {
    lines.push(`【当前点题】${existingSummary}`);
  }
  if (existingTopics.length) {
    lines.push(`【已有事项列表（同类合并，勿丢独立事项）】${existingTopics.join(' | ')}`);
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
  const nonEmptyLines = String(rawOutput || '')
    .replace(/^```[a-z]*\n?|```$/gi, '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  let summary = '';
  const summaryLine = nonEmptyLines.find(l => /^SUMMARY\s*[:：]/i.test(l));
  if (summaryLine) {
    summary = normalizeTopicSummary(summaryLine);
  }

  let topics = [];
  const topicLine = nonEmptyLines.find(l => /^TOPICS\s*[:：]/i.test(l));
  if (topicLine) {
    const rawTopics = topicLine
      .replace(/^TOPICS\s*[:：]\s*/i, '')
      .split(/[|｜、,，;；]+/)
      .map(s => s.trim())
      .filter(Boolean);
    topics = normalizeTopicTags(rawTopics);
  }

  let out = nonEmptyLines.find(l => !/^(?:SUMMARY|TOPICS)\s*[:：]/i.test(l)) || '';

  out = out
    .replace(/^(?:会话标题|新标题|标题|Title)\s*[:：]\s*/i, '')
    .replace(/^["'“”‘’「」『』《》【】]+|["'“”‘’「」『』《》【】。.！!？?；;，,、]+$/gu, '')
    .replace(/^([\u4e00-\u9fa5A-Za-z0-9]{2,6})\s*[—–-]\s+(.+)$/, '$1 - $2')
    .replace(/[与及和](?:工作台|反重力)?多项(?:优化|修复|改进|调整)$/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^KEEP$/i.test(out) && hasChineseChars(curTitle) && curTitle !== '新对话') {
    return { keep: true, title: curTitle, summary, topics };
  }

  // Passive token-threshold prefix guard:
  // - Below initial token threshold (and no existing prefix): don't force-add a prefix yet
  // - With existing prefix: allow gentle same-domain refinement (e.g. 语音 -> 优化语音), block cross-domain flips unless sustained pivot
  // - Above initial token threshold without prefix: apply inferred division prefix cleanly
  const aboveInitTokenThreshold = hasReachedInitMetaThreshold(chat);
  const existingPrefix = extractExistingPrefix(curTitle);
  const outPrefix = extractExistingPrefix(out);
  if (existingPrefix) {
    if (!outPrefix) {
      out = formatDividedTitle(existingPrefix, out);
    } else if (outPrefix !== existingPrefix) {
      const gentleSameDomain = outPrefix.includes(existingPrefix) || existingPrefix.includes(outPrefix);
      if (!gentleSameDomain && !shouldSwitchDivisionPrefix(chat, existingPrefix, outPrefix)) {
        out = formatDividedTitle(existingPrefix, out);
      }
    }
  } else if (aboveInitTokenThreshold && out && hasChineseChars(out) && !outPrefix) {
    const inferred = inferDivisionPrefix({ ...chat, title: out });
    if (inferred) out = formatDividedTitle(inferred, out);
  }

  if (out.length > 26) {
    out = out.slice(0, 24).replace(/[，、与及和·\s-]+$/u, '').trim();
  }

  if (!out || out.length < 2 || !hasChineseChars(out)) {
    // Heuristic fallback from latest + first user message if model failed to output Chinese
    const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
    const userMsgs = msgs.filter(m => m?.role === 'user' && String(m.text || '').trim());
    const fallbackSrc = userMsgs.at(-1)?.text || userMsgs[0]?.text || '';
    const fb = buildInstantFallbackTitle(fallbackSrc);
    if (hasChineseChars(fb)) {
      return { keep: fb === curTitle, title: fb, summary, topics };
    }
    return { keep: true, title: curTitle || '日常对话交流', summary, topics };
  }

  return { keep: out === curTitle, title: out, summary, topics };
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
  const { usagePct, estTokens } = measureChatTokenProgress(chat);
  chat.title = cleanNext;
  chat.autoTitleMeta = {
    version: 2,
    updatedAt: Date.now(),
    userTurns,
    ...(usagePct !== null ? { usagePct } : {}),
    estTokens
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
    const { keep, title: nextTitle, summary, topics } = sanitizeGeneratedTitle(rawReply, freshChat);

    let metaChanged = false;
    const hasAnchoredDirection = /\s-\s[\u4e00-\u9fa5A-Za-z0-9]{2,6}方向$/.test(String(freshChat.topicSummary || '').trim());
    if (!freshChat.customTopicSummary && !hasAnchoredDirection && summary && summary !== freshChat.topicSummary) {
      freshChat.topicSummary = summary;
      metaChanged = true;
    }
    if (!freshChat.customTopicTags && Array.isArray(topics) && topics.length) {
      const prevJson = JSON.stringify(freshChat.topicTags || []);
      const nextJson = JSON.stringify(topics);
      if (prevJson !== nextJson) {
        freshChat.topicTags = topics;
        metaChanged = true;
      }
    }
    const autoColor = evaluateAutoColorTag(freshChat);
    if (autoColor && autoColor !== freshChat.colorTag) {
      freshChat.colorTag = autoColor;
      metaChanged = true;
    }

    if (keep) {
      const { usagePct, estTokens } = measureChatTokenProgress(freshChat);
      freshChat.autoTitleMeta = {
        version: 2,
        updatedAt: Date.now(),
        userTurns: countValidUserTurns(freshChat),
        ...(usagePct !== null ? { usagePct } : {}),
        estTokens
      };
      persistChatTitle(freshChat, { changed: metaChanged });
      return metaChanged;
    }

    const changed = applyTitleEvolution(freshChat, nextTitle, { isInitial });
    if (force) freshChat.customTitle = false;
    persistChatTitle(freshChat, { changed: changed || metaChanged });
    return changed || metaChanged;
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
