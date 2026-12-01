// DSH Antigravity Mode (dsh-antigravity-mode-local) host plugin entry.
// 故障诊断请运行 ../scripts/doctor.mjs，完整恢复与升级适配见 ../RECOVERY_AND_MAINTENANCE.md
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createIncidentLogger, sanitizeText } from '../errors.mjs';

export const name = 'dsh-antigravity-mode-local';
export const inject = ["connection"];

function resolveNodeExecutable() {
  const candidates = [];
  if (basename(process.execPath) === 'node') candidates.push(process.execPath);
  const runtimesRoot = join(homedir(), '.dsh/dsh-runtimes');
  candidates.push(join(runtimesRoot, 'dsh-primary-runtime/dependencies/node/bin/node'));
  try {
    for (const entry of readdirSync(runtimesRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        candidates.push(join(runtimesRoot, entry.name, 'dependencies/node/bin/node'));
      }
    }
  } catch {}
  candidates.push('/opt/homebrew/bin/node', '/usr/local/bin/node');
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'node';
}

export async function apply(ctx) {
  const executable = resolveNodeExecutable();
  const script = fileURLToPath(new URL('../server.mjs', import.meta.url));
  const rootDir = dirname(script);
  const dataDir = process.env.WORKBENCH_DATA || join(homedir(), 'Library/Application Support/AI Workbench');
  const logger = createIncidentLogger({
    dataDir,
    rootDir,
    getRuntimeSnapshot: () => ({ hostNode: executable, serverScript: script })
  });

  let child, pending, shuttingDown = false;
  ctx.effect(() => () => {
    shuttingDown = true;
    child?.stdin.end();
    child?.kill();
  });

  function start() {
    if (pending) return pending;
    pending = new Promise(resolve => {
      const stderrBuf = [];
      let settled = false;
      child = spawn(executable, [script], { env: { ...process.env, WORKBENCH_EMBEDDED: '1' } });
      const current = child;

      createInterface({ input: current.stderr }).on('line', line => {
        const clean = sanitizeText(line, 500);
        stderrBuf.push(clean);
        if (stderrBuf.length > 40) stderrBuf.shift();
      });

      const timer = setTimeout(() => {
        current.kill();
        fail({
          code: 'AG_HOST_START_TIMEOUT',
          httpStatus: 504,
          message: 'Antigravity 本地服务启动超时（超过 12 秒未返回就绪信号）。'
        });
      }, 12000);

      function fail({ code = 'AG_HOST_SPAWN_FAILED', httpStatus = 502, message, exitCode = null, signal = null, stack = '' }) {
        clearTimeout(timer);
        if (child === current) {
          child = undefined;
          pending = undefined;
        }
        const stderrTail = stderrBuf.slice(-20);
        const incident = logger.recordIncident({
          severity: 'fatal',
          layer: 'host',
          code,
          httpStatus,
          upstreamCode: exitCode !== null ? `EXIT_${exitCode}` : (signal || null),
          message: message || 'Antigravity 服务启动失败。',
          rawDetail: stderrTail.length ? stderrTail.join('\n') : '',
          stack,
          context: { executable, script, exitCode, signal }
        });
        if (!settled) {
          settled = true;
          resolve({
            httpStatus,
            body: {
              error: incident.message,
              code: incident.code,
              httpStatus: incident.httpStatus,
              httpStatusText: incident.httpStatusText,
              incidentId: incident.incidentId,
              title: incident.title,
              suggestion: incident.suggestion,
              upstreamCode: incident.upstreamCode,
              exitCode,
              signal,
              stderrTail,
              logPath: logger.paths.incidentsPath,
              handoffPath: logger.paths.latestHandoffPath,
              recoveryDocPath: join(rootDir, 'RECOVERY_AND_MAINTENANCE.md')
            }
          });
        }
      }

      current.once('error', err => fail({
        code: 'AG_HOST_SPAWN_FAILED',
        httpStatus: 500,
        message: `无法启动 Antigravity 服务进程：${err?.message || '未知错误'}`,
        stack: err?.stack || ''
      }));

      current.once('exit', (exitCode, signal) => {
        if (child === current) {
          child = undefined;
          pending = undefined;
        }
        if (shuttingDown) return;
        if (!settled) {
          fail({
            code: 'AG_HOST_SERVER_EXIT',
            httpStatus: 502,
            message: `Antigravity 服务在启动期间异常退出（exitCode=${exitCode ?? 'null'}${signal ? `, signal=${signal}` : ''}）。`,
            exitCode,
            signal
          });
        } else {
          logger.recordIncident({
            severity: 'fatal',
            layer: 'host',
            code: 'AG_HOST_SERVER_EXIT',
            httpStatus: 502,
            upstreamCode: exitCode !== null ? `EXIT_${exitCode}` : (signal || null),
            message: `Antigravity 后端服务在运行期间意外退出（exitCode=${exitCode ?? 'null'}${signal ? `, signal=${signal}` : ''}）。`,
            rawDetail: stderrBuf.slice(-25).join('\n'),
            context: { executable, script, exitCode, signal, afterStartup: true }
          });
        }
      });

      createInterface({ input: current.stdout }).once('line', line => {
        try {
          const parsed = JSON.parse(line);
          const url = new URL(parsed.url);
          if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:') throw Error('Invalid bind URL');
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve({ httpStatus: 200, body: { url: url.href } });
          }
        } catch (err) {
          current.kill();
          fail({
            code: 'AG_HOST_INVALID_HANDSHAKE',
            httpStatus: 502,
            message: 'Antigravity 服务启动握手输出异常，未能解析本地访问地址。',
            stack: err?.stack || ''
          });
        }
      });
    });
    return pending;
  }

  ctx.connection.fetch.register({
    path: '/api/antigravity.panel',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      const result = await start();
      return Response.json(result.body, {
        status: result.httpStatus || 200,
        headers: { 'Cache-Control': 'no-store' }
      });
    }
  });
}
