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
import {
  foldThreadListResult,
  foldThreadReadResult,
  serializeToolResult
} from './mcp-scratch.mjs';
import {
  ChildThreadValidationError,
  isNoOpAckMessage,
  isSensitiveFilePath,
  normalizeAutonomyMode,
  summarizeThreadPlan,
  validateFollowupKind,
  validateOpeningText
} from './child-thread-runtime.mjs';

const API_URL = String(process.env.WORKBENCH_API_URL || '').replace(/\/+$/, '');
const API_KEY = String(process.env.WORKBENCH_API_KEY || '');
const CURRENT_CHAT_ID = String(process.env.WORKBENCH_CHAT_ID || '');
const CURRENT_CHAT_CWD = String(process.env.WORKBENCH_CHAT_CWD || '');
const CHAT_ROLE = String(process.env.WORKBENCH_CHAT_ROLE || '').trim().toLowerCase();
const CURATION_TOOL_NAMES = new Set([
  'list_pending_memory_threads',
  'list_memory_cards',
  'save_memory_card',
  'preview_memory_curation',
  'apply_memory_curation'
]);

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
    ...(c.parentChatTitle ? { parentChatTitle: c.parentChatTitle } : {}),
    ...(c.threadPlan ? { threadPlan: summarizeThreadPlan(c.threadPlan) } : {})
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
        },
        cleanReplies: {
          type: 'boolean',
          description: '可选，为 true 时剥离 AI 回复末尾无意义的纯客套邀约（如“如果你需要我还可以帮你……”），保留代码与真实追问。'
        }
      }
    }
  },
  {
    name: 'send_message_to_thread',
    description:
      '向另一个已有对话发送简短自然的跟进消息并触发对方执行（正文限 1,200 字以内，长背景材料放进 brief）。' +
      '禁发“收到/正在处理”等纯确认回执；若任务已偏离成全新独立课题请改用 create_thread（设 followupKind="new_task" 会被提醒分流）。',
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
          description: '要发送给目标对话的简短正文（限 1,200 字以内）。'
        },
        followupKind: {
          type: 'string',
          enum: ['context', 'new_task'],
          description: '默认 context（延续或纠偏当前任务）；若已变成独立新专题应另开子对话（传 new_task 会拦截并提示使用 create_thread）。'
        },
        idempotencyKey: {
          type: 'string',
          description: '可选，稳定幂等键（防止网络或工具重试时重复投递同一条消息）。'
        },
        brief: {
          type: 'string',
          description: '可选，超长参考资料或原话片段；系统会无损存为本地 brief.md 并自动挂载给目标对话，绝不截断。'
        },
        references: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，提供给目标对话查看的文件或目录路径列表。'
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
      '创建一个独立推进的自规划子对话。严禁一次性往 initialMessage 倾倒几千字长步骤流水账（开场白限 1,000 字以内）：' +
      '只需用几句话说清「核心目标、关键红线、第一步方向」，把拆解规划权交给子对话自己；长资料请放入 brief（系统无损存为 brief.md）。',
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
          description: '简短的任务开场白（限 1,000 字以内；超长将被拦截）。默认触发子对话先做只读摸底并自主制定 2–5 个执行阶段。'
        },
        brief: {
          type: 'string',
          description: '可选，长背景资料、用户原话或详细规格说明（无字数限制，自动无损落盘为本地 brief.md 供子对话随时读取）。'
        },
        constraints: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，最多 6 条关键红线约束（简短条款）。'
        },
        references: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，推荐子对话先阅读的文件或目录路径列表。'
        },
        mode: {
          type: 'string',
          enum: ['phased_auto', 'plan_first', 'quick'],
          description: '推进模式：phased_auto（默认，自主规划后分阶段推进，遇发布/配图等检查点自动停下验收）、plan_first（先出计划等你确认再动）、quick（单轮轻问答，不启用阶段计划）。'
        },
        idempotencyKey: {
          type: 'string',
          description: '可选，稳定幂等键（防止重试时重复创建两个一模一样的子对话）。'
        },
        waitForReply: {
          type: 'boolean',
          description: '提供 initialMessage 时，是否等待其首次回复完成，默认 false。'
        },
        timeoutSeconds: {
          type: 'number',
          description: 'waitForReply 为 true 时的最长等待秒数，默认 120，最大 300。'
        }
      }
    }
  },
  {
    name: 'set_thread_plan',
    description:
      '由子对话自己调用，登记或动态修订自己的 2–5 个执行阶段（首次摸底后规划，或收到用户新想法/纠偏时改后续计划；已完成的阶段会自动保留）。' +
      '涉及对外发布（建仓/推送/发版/部署）或视觉/受众文案定稿（配图/官网/首页文案）的阶段请设置 checkpoint: true。展示给用户的标题/目标/等待原因须用成熟大白话，禁放代码变量名或文件路径。',
    inputSchema: {
      type: 'object',
      required: ['phases'],
      properties: {
        threadId: {
          type: 'string',
          description: '目标对话 ID（默认 "current" 表示当前对话）。'
        },
        goal: {
          type: 'string',
          description: '可选，精炼后的总目标描述（用通俗大白话说明要达成什么结果与好处）。'
        },
        phases: {
          type: 'array',
          description: '执行阶段列表（1–6 项），每阶段只聚焦做一件事。',
          items: {
            type: 'object',
            required: ['title', 'goal'],
            properties: {
              id: { type: 'string', description: '可选阶段 ID（如 P1、P2）。' },
              title: { type: 'string', description: '简短阶段标题（直接给用户看的人话，≤80字，禁写代码变量或路径）。' },
              goal: { type: 'string', description: '本阶段要完成的具体交付（直接给用户看，用成熟大白话写清做什么与好处，≤400字，禁写代码变量与状态码）。' },
              verify: { type: 'string', description: '可选，本阶段自检/验收标准。' },
              checkpoint: { type: 'boolean', description: '是否为检查点（完成后暂停等待用户或父对话验收/拍板）。' },
              checkpointReason: { type: 'string', description: '可选，停在检查点时展示给用户的提示原因（用成熟人话直接说清要用户看什么、拍板什么）。' }
            }
          }
        },
        replaceAll: {
          type: 'boolean',
          description: '默认 false（保留已完成阶段，只更新或追加后续阶段）；传 true 可全量重置。'
        }
      }
    }
  },
  {
    name: 'complete_thread_phase',
    description:
      '子对话在完成并自检当前专注阶段后调用，登记阶段成果摘要。工作台会根据阶段是否属于检查点，决定自动切入下一干净阶段或暂停等待用户检视。',
    inputSchema: {
      type: 'object',
      required: ['summary'],
      properties: {
        threadId: {
          type: 'string',
          description: '目标对话 ID（默认 "current" 表示当前对话）。'
        },
        phaseId: {
          type: 'string',
          description: '可选，要完成的阶段 ID（默认当前正在进行的阶段）。'
        },
        summary: {
          type: 'string',
          description: '本阶段成果摘要（直接展示在用户界面卡片上，必填）：用 1–2 句成熟简练的大白话（5 岁能懂）讲清解决了什么、带来什么实际好处；严禁写入代码变量名、英文状态字段或文件路径（路径只放 artifacts）。'
        },
        artifacts: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，本阶段产出或修改的关键文件路径/链接列表。'
        },
        needsReview: {
          type: 'boolean',
          description: '即使不是预设检查点，如果发现关键分歧、跑偏风险或值得人先看效果拍板，传 true 暂停等待验收。'
        },
        reviewNote: {
          type: 'string',
          description: '可选，暂停等待验收时显示给用户的说明（用成熟人话直接说清要用户看什么、拍板什么，禁放代码变量名）。'
        }
      }
    }
  },
  {
    name: 'list_child_events',
    description:
      '静默巡检当前对话派发的全部 AI 子对话最新状态事件（到达检查点待验收、已完成、异常失败、收到新反馈暂停），绝不向用户聊天刷屏；查看处理后可传 ackEventIds 或 ackAll=true 消号。',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: {
          type: 'string',
          description: '父对话 ID（默认 "current" 表示当前对话）。'
        },
        includeAcked: {
          type: 'boolean',
          description: '是否包含已消号确认的历史事件，默认 false（仅看未处理事件）。'
        },
        limit: {
          type: 'number',
          description: '最多返回条数，默认 20，最大 100。'
        },
        ackEventIds: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，要顺便标记为已处理消号的事件 ID 列表。'
        },
        ackAll: {
          type: 'boolean',
          description: '可选，为 true 时将当前父对话名下全部未处理事件一键消号。'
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
  if (args.cleanReplies === true) qs.set('cleanReplies', '1');
  const res = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/messages?${qs.toString()}`);
  return {
    thread: formatThreadSummary(res.chat || { id: threadId }),
    threadPlan: res.threadPlan || res.chat?.threadPlan || null,
    totalMessages: res.totalMessages,
    offset: res.offset,
    limit: res.limit,
    hasMoreBefore: res.hasMoreBefore,
    hasMoreAfter: res.hasMoreAfter,
    messages: res.messages || []
  };
}

function assertSafeReferences(references) {
  if (!Array.isArray(references)) return;
  const blocked = references.map((r) => String(r ?? '').trim()).filter((r) => r && isSensitiveFilePath(r));
  if (blocked.length) {
    throw new ChildThreadValidationError(
      'SENSITIVE_REFERENCE_BLOCKED',
      `引用列表中包含敏感凭证或私钥文件路径，已拦截：${blocked.join('、')}`
    );
  }
}

async function handleSendMessageToThread(args = {}) {
  const threadId = resolveThreadId(args.threadId);
  const followupKind = validateFollowupKind(args.followupKind);
  const message = validateOpeningText(args.message, { isFirstTurn: false });
  if (!threadId) throw new Error('请提供有效的 threadId。');
  if (threadId === CURRENT_CHAT_ID) {
    throw new Error('不能给当前对话自身发送跨对话消息。');
  }
  if (!String(args.brief || '').trim() && !(Array.isArray(args.references) && args.references.length) && isNoOpAckMessage(message)) {
    throw new ChildThreadValidationError(
      'NOOP_ACK_BLOCKED',
      '禁止向其他对话发送“收到/正在处理”等纯确认回执，以免引发无意义循环；仅在需要对方继续行动或交付成果时发送具体内容。'
    );
  }
  assertSafeReferences(args.references);
  const timeoutMs = Math.max(1000, Math.min(300000, (Number(args.timeoutSeconds) || 120) * 1000));
  const idempotencyKey = String(args.idempotencyKey || '').trim() || undefined;
  return await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/dispatch`, {
    method: 'POST',
    body: {
      text: message,
      followupKind,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      ...(args.brief !== undefined ? { brief: String(args.brief || '') } : {}),
      ...(Array.isArray(args.references) ? { references: args.references } : {}),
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
  const initialMessageRaw = String(args.initialMessage || '').trim();
  const initialMessage = initialMessageRaw
    ? validateOpeningText(initialMessageRaw, { isFirstTurn: true })
    : '';
  assertSafeReferences(args.references);
  const mode = normalizeAutonomyMode(args.mode);
  const idempotencyKey = String(args.idempotencyKey || '').trim() || undefined;
  const created = await apiRequest('/api/chats', {
    method: 'POST',
    body: {
      cwd,
      title,
      createdBy: 'ai',
      parentChatId: CURRENT_CHAT_ID || undefined,
      threadMode: mode,
      ...(idempotencyKey ? { idempotencyKey } : {})
    }
  });
  if (!initialMessage || created.reused === true) {
    return {
      ok: true,
      ...(created.reused ? { reused: true } : {}),
      thread: formatThreadSummary(created)
    };
  }
  const timeoutMs = Math.max(1000, Math.min(300000, (Number(args.timeoutSeconds) || 120) * 1000));
  const dispatched = await apiRequest(`/api/chats/${encodeURIComponent(created.id)}/dispatch`, {
    method: 'POST',
    body: {
      text: initialMessage,
      ...(idempotencyKey ? { idempotencyKey: `${idempotencyKey}:init` } : {}),
      ...(args.brief !== undefined ? { brief: String(args.brief || '') } : {}),
      ...(Array.isArray(args.constraints) ? { constraints: args.constraints } : {}),
      ...(Array.isArray(args.references) ? { references: args.references } : {}),
      threadMode: mode,
      fromChatId: CURRENT_CHAT_ID || undefined,
      mode: 'auto',
      waitForReply: args.waitForReply === true,
      timeoutMs
    }
  });
  return {
    ok: true,
    thread: formatThreadSummary(created),
    dispatch: dispatched
  };
}

async function handleListChildEvents(args = {}) {
  const threadId = resolveThreadId(args.threadId || 'current');
  if (!threadId) throw new Error('请提供有效的 threadId。');
  let ackResult = null;
  if (args.ackAll === true || (Array.isArray(args.ackEventIds) && args.ackEventIds.length)) {
    ackResult = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/child-events`, {
      method: 'POST',
      body: {
        action: 'ack',
        ...(args.ackAll === true ? { all: true } : { eventIds: args.ackEventIds })
      }
    });
  }
  const qs = new URLSearchParams();
  if (args.includeAcked === true) qs.set('includeAcked', '1');
  if (args.limit !== undefined) qs.set('limit', String(args.limit));
  const res = await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/child-events?${qs.toString()}`);
  return {
    ...res,
    ...(ackResult ? { acked: ackResult } : {})
  };
}

async function handleSetThreadPlan(args = {}) {
  const threadId = resolveThreadId(args.threadId || 'current');
  if (!threadId) throw new Error('请提供有效的 threadId。');
  return await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/plan`, {
    method: 'POST',
    body: {
      action: 'set',
      goal: args.goal,
      phases: args.phases,
      replaceAll: args.replaceAll === true
    }
  });
}

async function handleCompleteThreadPhase(args = {}) {
  const threadId = resolveThreadId(args.threadId || 'current');
  if (!threadId) throw new Error('请提供有效的 threadId。');
  return await apiRequest(`/api/chats/${encodeURIComponent(threadId)}/plan`, {
    method: 'POST',
    body: {
      action: 'complete_phase',
      phaseId: args.phaseId,
      summary: args.summary,
      artifacts: args.artifacts,
      needsReview: args.needsReview === true,
      reviewNote: args.reviewNote
    }
  });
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
      reroute: true,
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

function getVisibleTools(role = CHAT_ROLE) {
  if (role === 'normal') {
    return TOOLS.filter((t) => !CURATION_TOOL_NAMES.has(t.name));
  }
  return TOOLS;
}

async function callTool(name, args) {
  if (CHAT_ROLE === 'normal' && CURATION_TOOL_NAMES.has(name)) {
    throw new Error('普通对话不开放记忆卡片与规则整理工具；请专注完成当前任务交付。');
  }
  switch (name) {
    case 'list_threads': return foldThreadListResult(await handleListThreads(args));
    case 'read_thread': return foldThreadReadResult(await handleReadThread(args));
    case 'send_message_to_thread': return await handleSendMessageToThread(args);
    case 'create_thread': return await handleCreateThread(args);
    case 'set_thread_plan': return await handleSetThreadPlan(args);
    case 'complete_thread_phase': return await handleCompleteThreadPhase(args);
    case 'list_child_events': return await handleListChildEvents(args);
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
    return sendResult(id, { tools: getVisibleTools() });
  }
  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const toolArgs = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};
    try {
      const result = await callTool(toolName, toolArgs);
      return sendResult(id, {
        content: [{ type: 'text', text: serializeToolResult(result) }]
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
