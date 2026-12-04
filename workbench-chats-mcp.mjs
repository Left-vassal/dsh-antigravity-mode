#!/usr/bin/env node
/**
 * Built-in MCP Server for Antigravity Workbench Conversation Management.
 * Mirrors Codex App's `codex_app` thread-management capabilities:
 *   - list_threads (active-first with automatic archived fallback on search)
 *   - read_thread
 *   - send_message_to_thread
 *   - create_thread
 *   - archive_thread
 *   - unarchive_thread
 *   - update_thread
 */
import { createInterface } from 'node:readline';
import { WORKBENCH_VERSION } from './config.mjs';

const API_URL = String(process.env.WORKBENCH_API_URL || '').replace(/\/+$/, '');
const API_KEY = String(process.env.WORKBENCH_API_KEY || '');
const CURRENT_CHAT_ID = String(process.env.WORKBENCH_CHAT_ID || '');
const CURRENT_CHAT_CWD = String(process.env.WORKBENCH_CHAT_CWD || '');

function writeMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  writeMessage({ jsonrpc: '2.0', id, error: err });
}

async function apiRequest(path, { method = 'GET', body } = {}) {
  if (!API_URL || !API_KEY) {
    throw new Error('Workbench API 未配置（缺少 WORKBENCH_API_URL 或 WORKBENCH_API_KEY）。');
  }
  const headers = { 'x-workbench-key': API_KEY };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API_URL}${path}`, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    const msg = json?.error || text || `HTTP ${res.status}`;
    throw new Error(`Workbench API ${method} ${path} 失败 (${res.status}): ${msg}`);
  }
  return json;
}

function resolveThreadId(rawId) {
  const id = String(rawId || '').trim();
  if (!id || id === 'current' || id === 'self') return CURRENT_CHAT_ID;
  return id;
}

function formatThreadSummary(c) {
  return {
    threadId: c.id,
    title: c.title || '新对话',
    cwd: c.cwd || '',
    archived: !!c.archived,
    pinned: !!c.pinned,
    working: !!c.working,
    messageCount: Number(c.messageCount || 0),
    updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
    lastPreview: c.lastPreview || '',
    isCurrent: c.id === CURRENT_CHAT_ID,
    ...(c.createdBy ? { createdBy: c.createdBy } : {}),
    ...(c.parentChatId ? { parentChatId: c.parentChatId } : {}),
    ...(c.parentChatTitle ? { parentChatTitle: c.parentChatTitle } : {})
  };
}

const TOOLS = [
  {
    name: 'list_threads',
    description:
      '列出或搜索当前 AI Workbench 中的历史对话（Thread）。' +
      '默认优先搜索活跃（未归档）对话；当提供 query 关键词且活跃对话无匹配时，会自动兜底搜索已归档对话并在结果中标明。' +
      '可用于查找用户提到的对话 ID、核对归档状态、或盘点当前项目下的会话。',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: '可选搜索关键词（匹配对话标题与全文内容）。'
        },
        status: {
          type: 'string',
          enum: ['active', 'archived', 'all'],
          description: '筛选范围：active（默认，仅活跃；带 query 且无结果时自动兜底搜归档）、archived（仅已归档）、all（全部）。'
        },
        projectPath: {
          type: 'string',
          description: '可选，仅筛选指定项目文件夹（含子目录）下的对话。传 "current" 表示当前对话所在项目。'
        },
        pinnedOnly: {
          type: 'boolean',
          description: '可选，为 true 时仅返回已置顶对话。'
        },
        limit: {
          type: 'number',
          description: '最多返回条数，默认 20，最大 100。'
        }
      }
    }
  },
  {
    name: 'read_thread',
    description:
      '读取指定对话（活跃或已归档均可）的元信息与消息记录，用于引用历史对话上下文、查看另一个对话的最新进展或结论。' +
      '默认返回最近 20 条消息，可通过 offset/tail/limit 分页读取。',
    inputSchema: {
      type: 'object',
      required: ['threadId'],
      properties: {
        threadId: {
          type: 'string',
          description: '目标对话 ID（可先通过 list_threads 获取；传 "current" 表示当前对话）。'
        },
        limit: {
          type: 'number',
          description: '返回消息条数，默认 20，最大 100。'
        },
        tail: {
          type: 'boolean',
          description: '默认 true（取最新 N 条）；设为 false 则从头开始取。'
        },
        offset: {
          type: 'number',
          description: '可选起始消息下标（从 0 开始），指定时覆盖 tail。'
        },
        includeToolCalls: {
          type: 'boolean',
          description: '可选，是否附带工具调用摘要，默认 false。'
        }
      }
    }
  },
  {
    name: 'send_message_to_thread',
    description:
      '向另一个已有对话发送消息并触发对方执行。' +
      '目标空闲时立即启动运行；目标忙碌时自动进入其消息队列；目标若处于已归档状态，默认会自动取消归档移回活跃列表。' +
      '用户明确要求或在多任务协作中有必要时可直接调用，无需额外请示。',
    inputSchema: {
      type: 'object',
      required: ['threadId', 'message'],
      properties: {
        threadId: {
          type: 'string',
          description: '目标对话 ID（不能是当前对话自身）。'
        },
        message: {
          type: 'string',
          description: '要发送给目标对话的消息内容。'
        },
        mode: {
          type: 'string',
          enum: ['auto', 'queue'],
          description: '发送模式：auto（默认，空闲立即执行、忙碌自动排队）或 queue（强制排队）。'
        },
        unarchiveIfNeeded: {
          type: 'boolean',
          description: '如果目标对话已归档，是否自动将其移回活跃列表，默认 true。'
        },
        waitForReply: {
          type: 'boolean',
          description: '是否等待目标对话本轮回复完成后再返回（默认 false 异步立即返回）。'
        },
        timeoutSeconds: {
          type: 'number',
          description: 'waitForReply 为 true 时的最长等待秒数，默认 120，最大 300。'
        }
      }
    }
  },
  {
    name: 'create_thread',
    description:
      '在指定项目目录（默认当前对话所在目录）下创建一个新对话，可选指定标题并立即发送首条消息启动任务。',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: '可选自定义标题。'
        },
        cwd: {
          type: 'string',
          description: '可选项目文件夹绝对路径；省略时默认使用当前对话所在目录。'
        },
        initialMessage: {
          type: 'string',
          description: '可选首条消息；提供后将立即在后台触发该新对话执行。'
        },
        waitForReply: {
          type: 'boolean',
          description: '提供 initialMessage 时，是否等待其首次回复完成，默认 false。'
        }
      }
    }
  },
  {
    name: 'archive_thread',
    description:
      '将一个或多个对话归档（从活跃侧边栏收纳隐藏，保留完整消息和本地记录，随时可恢复）。' +
      '支持传 threadId="current" 归档当前对话，或通过 threadIds 批量归档。',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: {
          type: 'string',
          description: '单个要归档的对话 ID（传 "current" 表示当前对话）。'
        },
        threadIds: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，要批量归档的对话 ID 列表。'
        }
      }
    }
  },
  {
    name: 'unarchive_thread',
    description:
      '将一个或多个已归档的对话重新移回活跃对话列表。支持单个 threadId 或批量 threadIds。',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: {
          type: 'string',
          description: '单个要恢复的已归档对话 ID。'
        },
        threadIds: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，要批量恢复的已归档对话 ID 列表。'
        }
      }
    }
  },
  {
    name: 'update_thread',
    description:
      '修改对话的标题、置顶状态，或将其移动到其他项目文件夹。',
    inputSchema: {
      type: 'object',
      required: ['threadId'],
      properties: {
        threadId: {
          type: 'string',
          description: '目标对话 ID（传 "current" 表示当前对话）。'
        },
        title: {
          type: 'string',
          description: '可选，新标题。'
        },
        pinned: {
          type: 'boolean',
          description: '可选，true 置顶，false 取消置顶。'
        },
        cwd: {
          type: 'string',
          description: '可选，要移动到的目标项目文件夹绝对路径。'
        }
      }
    }
  },
  {
    name: 'reroute_mistaken_turn',
    description:
      '当用户在当前对话中不小心发错了属于另一个对话的任务、并确认需要转交时调用：' +
      '一步完成「把原始需求转发给正确对话执行（保留对方上下文与缓存命中）」+「裁掉当前对话末尾的错发轮次并重置底层会话，彻底清除信息污染」。',
    inputSchema: {
      type: 'object',
      required: ['targetThreadId', 'message'],
      properties: {
        targetThreadId: {
          type: 'string',
          description: '正确的目标对话 ID（可先通过 list_threads 定位）。'
        },
        message: {
          type: 'string',
          description: '要转发给目标对话执行的完整需求正文。'
        },
        dropTurnsFromCurrent: {
          type: 'number',
          description: '从当前错发对话末尾裁掉的对话轮数，默认 2（即裁掉「错发提问轮」+「确认转交轮」；若只需裁掉当前 1 轮可传 1）。'
        },
        unarchiveTarget: {
          type: 'boolean',
          description: '如果目标对话已归档，是否自动恢复到活跃列表，默认 true。'
        }
      }
    }
  },
  {
    name: 'list_pending_memory_threads',
    description: '列出当前项目下尚未整理或自上次整理后有新更新（updatedAt > lastCuratedAt）的对话，用于增量记忆整理。',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: '可选项目文件夹绝对路径；默认使用当前对话所在项目。' },
        limit: { type: 'number', description: '最多返回条数，默认 20。' }
      }
    }
  },
  {
    name: 'list_memory_cards',
    description: '读取当前项目作用域的记忆卡片（含上级红线与可选全局红线/口味）。',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: '可选项目文件夹绝对路径；默认使用当前对话所在项目。' },
        includeGlobal: { type: 'boolean', description: '是否包含全局卡片，默认 true。' },
        includeSuperseded: { type: 'boolean', description: '是否包含已失效的历史卡片，默认 false。' }
      }
    }
  },
  {
    name: 'save_memory_card',
    description:
      '写入/更新或标记失效一张记忆卡片（单张正文上限 80 字，子级红线禁止改写上级红线）。' +
      '注意：写全局卡（scope="global"）必须先经用户明确人工确认后才能传 humanConfirmed=true，严禁擅自写入全局。',
    inputSchema: {
      type: 'object',
      required: ['topic'],
      properties: {
        action: { type: 'string', enum: ['upsert', 'supersede'], description: '默认 upsert；标记失效传 supersede。' },
        cwd: { type: 'string', description: '项目目录路径（写项目卡时使用，默认当前项目）。' },
        scope: { type: 'string', description: '写全局卡时传 "global"；写项目卡时可省略。' },
        kind: { type: 'string', enum: ['guardrail', 'preference'], description: 'upsert 时必填：guardrail（红线）或 preference（口味）。' },
        topic: { type: 'string', description: '稳定的主题键（1–48 字，如 output-mermaid）。' },
        body: { type: 'string', description: 'upsert 时必填：极简正文，最多 80 字。' },
        sourceChatId: { type: 'string', description: '可选，来源对话 ID。' },
        humanConfirmed: { type: 'boolean', description: '仅当用户本轮明确确认允许写入全局卡时传 true。' }
      }
    }
  },
  {
    name: 'preview_memory_curation',
    description: '对当前项目内的 1–3 个对话生成记忆整理 Diff 预览（新增/替代/保留/建议上提全局/拦截），绝不落盘；模型调用或解析失败直接报错不伪装空 Diff。',
    inputSchema: {
      type: 'object',
      required: ['chatIds'],
      properties: {
        cwd: { type: 'string', description: '可选项目文件夹绝对路径；默认使用当前对话所在项目。' },
        chatIds: { type: 'array', items: { type: 'string' }, description: '1–3 个待整理对话 ID。' }
      }
    }
  },
  {
    name: 'apply_memory_curation',
    description: '将用户确认后的记忆整理操作落盘，并推进对应对话的 lastCuratedAt。任何全局操作仍须显式带 humanConfirmed=true。',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: '可选项目文件夹绝对路径；默认使用当前对话所在项目。' },
        chatIds: { type: 'array', items: { type: 'string' }, description: '本次要标记已整理的对话 ID 列表。' },
        operations: {
          type: 'array',
          description: '经用户确认后的写入/失效操作数组。',
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['upsert', 'supersede'] },
              scope: { type: 'string' },
              kind: { type: 'string', enum: ['guardrail', 'preference'] },
              topic: { type: 'string' },
              body: { type: 'string' },
              sourceChatId: { type: 'string' },
              humanConfirmed: { type: 'boolean' }
            }
          }
        },
        markCurated: { type: 'boolean', description: '是否推进 chatIds 的 lastCuratedAt，默认 true。' }
      }
    }
  }
];

async function handleListThreads(args = {}) {
  const query = String(args.query || '').trim();
  const explicitStatus = ['active', 'archived', 'all'].includes(args.status) ? args.status : null;
  const requestedStatus = explicitStatus || 'active';
  const pinnedOnly = args.pinnedOnly === true;
  const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
  let scopeCwd = String(args.projectPath || '').trim();
  if (scopeCwd === 'current') scopeCwd = CURRENT_CHAT_CWD;

  const matchesScope = (cwd) => {
    if (!scopeCwd) return true;
    const c = String(cwd || '');
    return c === scopeCwd || c.startsWith(scopeCwd.replace(/\/+$/, '') + '/');
  };

  if (query) {
    const qs = new URLSearchParams({ q: query });
    if (scopeCwd) qs.set('scope', scopeCwd);
    const found = await apiRequest(`/api/chats/search?${qs.toString()}`);
    const rawResults = Array.isArray(found?.results) ? found.results : [];
    const filterByStatus = (st) => rawResults.filter((r) => {
      if (pinnedOnly && !r.pinned) return false;
      if (st === 'active') return !r.archived;
      if (st === 'archived') return !!r.archived;
      return true;
    });

    let matched = filterByStatus(requestedStatus);
    let searchedScope = requestedStatus;
    if (!matched.length && requestedStatus === 'active' && !explicitStatus) {
      const archivedMatches = filterByStatus('archived');
      if (archivedMatches.length) {
        matched = archivedMatches;
        searchedScope = 'archived_fallback';
      }
    }
    return {
      query,
      searchedScope,
      totalMatched: matched.length,
      currentThreadId: CURRENT_CHAT_ID || null,
      threads: matched.slice(0, limit).map(r => ({
        threadId: r.id,
        title: r.title || '新对话',
        cwd: r.cwd || '',
        folderLabel: r.folderLabel || '',
        archived: !!r.archived,
        pinned: !!r.pinned,
        updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
        snippet: r.snippet || '',
        isCurrent: r.id === CURRENT_CHAT_ID
      }))
    };
  }

  const res = await apiRequest('/api/chats');
  const list = Array.isArray(res) ? res : (Array.isArray(res?.chats) ? res.chats : []);
  const filtered = list.filter((c) => {
    if (!matchesScope(c.cwd)) return false;
    if (pinnedOnly && !c.pinned) return false;
    if (requestedStatus === 'active') return !c.archived;
    if (requestedStatus === 'archived') return !!c.archived;
    return true;
  });
  return {
    searchedScope: requestedStatus,
    totalMatched: filtered.length,
    currentThreadId: CURRENT_CHAT_ID || null,
    threads: filtered.slice(0, limit).map(formatThreadSummary)
  };
}

async function handleReadThread(args = {}) {
  const threadId = resolveThreadId(args.threadId);
  if (!threadId) throw new Error('请提供有效的 threadId。');
  const qs = new URLSearchParams();
  if (args.limit !== undefined) qs.set('limit', String(args.limit));
  if (args.tail === false) qs.set('tail', '0');
  if (args.offset !== undefined) qs.set('offset', String(args.offset));
  if (args.includeToolCalls === true) qs.set('includeToolCalls', '1');
  const res = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/messages?${qs.toString()}`);
  return {
    thread: formatThreadSummary(res.chat || { id: threadId }),
    totalMessages: res.totalMessages,
    offset: res.offset,
    limit: res.limit,
    hasMoreBefore: res.hasMoreBefore,
    hasMoreAfter: res.hasMoreAfter,
    messages: res.messages || []
  };
}

async function handleSendMessageToThread(args = {}) {
  const threadId = resolveThreadId(args.threadId);
  const message = String(args.message || '').trim();
  if (!threadId) throw new Error('请提供有效的 threadId。');
  if (!message) throw new Error('请提供要发送的 message 内容。');
  if (threadId === CURRENT_CHAT_ID) {
    throw new Error('不能给当前对话自身发送跨对话消息。');
  }
  const timeoutMs = Math.max(1000, Math.min(300000, (Number(args.timeoutSeconds) || 120) * 1000));
  return await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/dispatch`, {
    method: 'POST',
    body: {
      text: message,
      fromChatId: CURRENT_CHAT_ID || undefined,
      mode: args.mode === 'queue' ? 'queue' : 'auto',
      unarchiveIfNeeded: args.unarchiveIfNeeded !== false,
      waitForReply: args.waitForReply === true,
      timeoutMs
    }
  });
}

async function handleCreateThread(args = {}) {
  const cwd = String(args.cwd || '').trim() || CURRENT_CHAT_CWD || undefined;
  const title = String(args.title || '').trim() || undefined;
  const created = await apiRequest('/api/chats', {
    method: 'POST',
    body: {
      cwd,
      title,
      createdBy: 'ai',
      parentChatId: CURRENT_CHAT_ID || undefined
    }
  });
  const initialMessage = String(args.initialMessage || '').trim();
  if (!initialMessage) {
    return {
      ok: true,
      thread: formatThreadSummary(created)
    };
  }
  const dispatched = await apiRequest(`/api/chats/${encodeURIComponent(created.id)}/dispatch`, {
    method: 'POST',
    body: {
      text: initialMessage,
      fromChatId: CURRENT_CHAT_ID || undefined,
      mode: 'auto',
      waitForReply: args.waitForReply === true
    }
  });
  return {
    ok: true,
    thread: formatThreadSummary(created),
    dispatch: dispatched
  };
}

async function handleSetArchived(args = {}, archived) {
  const rawIds = [];
  if (args.threadId) rawIds.push(args.threadId);
  if (Array.isArray(args.threadIds)) rawIds.push(...args.threadIds);
  const chatIds = [...new Set(rawIds.map(resolveThreadId).filter(Boolean))];
  if (!chatIds.length) throw new Error('请提供至少一个 threadId 或 threadIds。');
  if (chatIds.length === 1) {
    const updated = await apiRequest(`/api/chats/${encodeURIComponent(chatIds[0])}/flags`, {
      method: 'POST',
      body: { archived }
    });
    return { ok: true, archived, thread: formatThreadSummary(updated) };
  }
  const res = await apiRequest('/api/chats/batch-flags', {
    method: 'POST',
    body: { chatIds, archived }
  });
  return {
    ok: true,
    archived,
    updated: (res.updated || []).map(formatThreadSummary),
    missing: res.missing || []
  };
}

async function handleUpdateThread(args = {}) {
  const threadId = resolveThreadId(args.threadId);
  if (!threadId) throw new Error('请提供有效的 threadId。');
  const changes = {};
  if (typeof args.title === 'string' && args.title.trim()) {
    const res = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/title`, {
      method: 'POST',
      body: { title: args.title.trim() }
    });
    changes.title = res.title;
  }
  if (typeof args.pinned === 'boolean') {
    const res = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/flags`, {
      method: 'POST',
      body: { pinned: args.pinned }
    });
    changes.pinned = !!res.pinned;
  }
  if (typeof args.cwd === 'string' && args.cwd.trim()) {
    const res = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/move`, {
      method: 'POST',
      body: { cwd: args.cwd.trim() }
    });
    changes.cwd = res.cwd;
  }
  if (!Object.keys(changes).length) {
    throw new Error('请至少提供 title、pinned 或 cwd 中的一项。');
  }
  return { ok: true, threadId, changes };
}

async function handleRerouteMistakenTurn(args = {}) {
  const targetThreadId = resolveThreadId(args.targetThreadId);
  const message = String(args.message || '').trim();
  if (!targetThreadId) throw new Error('请提供有效的 targetThreadId。');
  if (!message) throw new Error('请提供要转发的 message 内容。');
  if (targetThreadId === CURRENT_CHAT_ID) {
    throw new Error('目标对话不能是当前对话自身。');
  }
  const dropTurns = Math.max(1, Math.min(10, Number(args.dropTurnsFromCurrent) || 2));

  // 1. Dispatch the task to the right thread first
  const dispatched = await apiRequest(`/api/chats/${encodeURIComponent(targetThreadId)}/dispatch`, {
    method: 'POST',
    body: {
      text: message,
      fromChatId: CURRENT_CHAT_ID || undefined,
      mode: 'auto',
      unarchiveIfNeeded: args.unarchiveTarget !== false
    }
  });

  // 2. Schedule clean tail trim on current thread (applied automatically when this turn ends, resetting remote session)
  let trimResult = null;
  if (CURRENT_CHAT_ID) {
    trimResult = await apiRequest(`/api/chats/${encodeURIComponent(CURRENT_CHAT_ID)}/trim`, {
      method: 'POST',
      body: { dropTurns }
    });
  }

  return {
    ok: true,
    dispatched,
    currentThreadTrim: trimResult
  };
}

async function handleListPendingMemoryThreads(args = {}) {
  const cwd = String(args.cwd || CURRENT_CHAT_CWD || '').trim();
  const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
  const qs = new URLSearchParams({ limit: String(limit) });
  if (cwd) qs.set('cwd', cwd);
  return await apiRequest(`/api/memory/pending?${qs.toString()}`);
}

async function handleListMemoryCards(args = {}) {
  const cwd = String(args.cwd || CURRENT_CHAT_CWD || '').trim();
  const qs = new URLSearchParams({
    includeGlobal: args.includeGlobal === false ? '0' : '1',
    includeSuperseded: args.includeSuperseded === true ? '1' : '0'
  });
  if (cwd) qs.set('cwd', cwd);
  return await apiRequest(`/api/memory/cards?${qs.toString()}`);
}

async function handleSaveMemoryCard(args = {}) {
  const isGlobal = args.scope === 'global';
  const cwd = isGlobal ? undefined : String(args.cwd || CURRENT_CHAT_CWD || '').trim();
  return await apiRequest('/api/memory/cards', {
    method: 'POST',
    body: {
      action: args.action || 'upsert',
      cwd,
      scope: isGlobal ? 'global' : undefined,
      kind: args.kind,
      topic: args.topic,
      body: args.body,
      sourceChatId: args.sourceChatId || CURRENT_CHAT_ID || '',
      humanConfirmed: args.humanConfirmed === true
    }
  });
}

async function handlePreviewMemoryCuration(args = {}) {
  const cwd = String(args.cwd || CURRENT_CHAT_CWD || '').trim();
  const chatIds = Array.isArray(args.chatIds) ? args.chatIds : [];
  return await apiRequest('/api/memory/curate/preview', {
    method: 'POST',
    body: { cwd, chatIds }
  });
}

async function handleApplyMemoryCuration(args = {}) {
  const cwd = String(args.cwd || CURRENT_CHAT_CWD || '').trim();
  return await apiRequest('/api/memory/curate/apply', {
    method: 'POST',
    body: {
      cwd,
      chatIds: Array.isArray(args.chatIds) ? args.chatIds : [],
      operations: Array.isArray(args.operations) ? args.operations : [],
      markCurated: args.markCurated !== false
    }
  });
}

async function callTool(name, args) {
  switch (name) {
    case 'list_threads': return await handleListThreads(args);
    case 'read_thread': return await handleReadThread(args);
    case 'send_message_to_thread': return await handleSendMessageToThread(args);
    case 'create_thread': return await handleCreateThread(args);
    case 'archive_thread': return await handleSetArchived(args, true);
    case 'unarchive_thread': return await handleSetArchived(args, false);
    case 'update_thread': return await handleUpdateThread(args);
    case 'reroute_mistaken_turn': return await handleRerouteMistakenTurn(args);
    case 'list_pending_memory_threads': return await handleListPendingMemoryThreads(args);
    case 'list_memory_cards': return await handleListMemoryCards(args);
    case 'save_memory_card': return await handleSaveMemoryCard(args);
    case 'preview_memory_curation': return await handlePreviewMemoryCuration(args);
    case 'apply_memory_curation': return await handleApplyMemoryCuration(args);
    default: throw new Error(`未知工具：${name}`);
  }
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;
  if (!method) return;

  if (method === 'initialize') {
    const clientVersion = params?.protocolVersion || '2024-11-05';
    return sendResult(id, {
      protocolVersion: clientVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'workbench-chats', version: WORKBENCH_VERSION }
    });
  }
  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return;
  }
  if (method === 'ping') {
    return hasId ? sendResult(id, {}) : undefined;
  }
  if (method === 'tools/list') {
    return sendResult(id, { tools: TOOLS });
  }
  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const toolArgs = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};
    try {
      const result = await callTool(toolName, toolArgs);
      return sendResult(id, {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
      });
    } catch (err) {
      return sendResult(id, {
        isError: true,
        content: [{ type: 'text', text: err?.message || String(err) }]
      });
    }
  }
  if (hasId) {
    sendError(id, -32601, `Method not found: ${method}`);
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  void handleRequest(msg).catch((err) => {
    if (msg?.id !== undefined && msg?.id !== null) {
      sendError(msg.id, -32603, err?.message || 'Internal error');
    }
  });
});
