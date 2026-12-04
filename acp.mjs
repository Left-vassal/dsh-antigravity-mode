import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { WORKBENCH_VERSION } from './config.mjs';
import { extractUpstreamHttpStatus, sanitizeText } from './errors.mjs';

function makeAcpError(message, extras = {}) {
  const err = new Error(message);
  Object.assign(err, extras);
  return err;
}

export class Antigravity {
  constructor({ executable, profile, stateDir, cwd, diagnostics }) {
    this.executable = executable;
    this.profile = profile;
    this.stateDir = stateDir;
    this.cwd = cwd;
    this.diagnostics = diagnostics;
    this.pending = new Map();
    this.sequence = 0;
    this.recentStderr = [];
    this.closing = false;
  }

  getRecentStderr() {
    return this.recentStderr.slice();
  }

  async start() {
    if (this.initialized) return this.initialized;
    this.closing = false;
    this.recentStderr = [];
    const env = { ...process.env, PATH: `${process.env.HOME || ''}/.local/bin:/opt/homebrew/bin:/usr/local/bin:` + (process.env.PATH || '/usr/bin:/bin') };
    const args = ['acp', '--stdio'];
    if (this.stateDir) args.push('--gemini-dir', this.stateDir);
    else if (this.profile) args.push('--add-dir', this.profile);
    const child = spawn(this.executable, args, { env, cwd: this.cwd });
    this.child = child;
    child.stdin.on('error', () => {});
    this.diagnostics('正在启动 Antigravity ACP');
    createInterface({ input: child.stderr }).on('line', line => {
      const clean = sanitizeText(line, 600);
      this.recentStderr.push(clean);
      if (this.recentStderr.length > 25) this.recentStderr.shift();
      if (!line.includes('ResponseID:')) this.diagnostics('Antigravity: ' + line);
    });
    createInterface({ input: child.stdout }).on('line', line => {
      try { this.onMessage(JSON.parse(line)); } catch { /* Ignore non-protocol output. */ }
    });
    const ended = (exitOrErr, signal) => {
      if (this.child !== child) return;
      const intentional = this.closing;
      const isSpawnError = exitOrErr instanceof Error;
      const exitCode = isSpawnError ? null : (typeof exitOrErr === 'number' ? exitOrErr : null);
      const exitSignal = isSpawnError ? null : (signal || null);
      const stderrTail = this.recentStderr.slice(-15);
      this.child = undefined;
      this.initialized = undefined;
      this.closing = false;
      this.onExit?.({
        intentional,
        exitCode,
        signal: exitSignal,
        spawnError: isSpawnError ? exitOrErr : null,
        recentStderr: stderrTail
      });
      const errCode = isSpawnError ? 'AG_ACP_SPAWN_FAILED' : 'AG_ACP_DISCONNECTED';
      const detail = isSpawnError
        ? `spawn error: ${exitOrErr.message}`
        : `exitCode=${exitCode ?? 'null'} signal=${exitSignal ?? 'null'}${stderrTail.length ? '\n' + stderrTail.join('\n') : ''}`;
      for (const call of this.pending.values()) {
        call.reject(makeAcpError('Antigravity 连接已结束，请重试。', {
          code: errCode,
          httpStatus: isSpawnError ? 500 : 502,
          exitCode,
          signal: exitSignal,
          rawDetail: detail,
          recentStderr: stderrTail
        }));
      }
      this.pending.clear();
    };
    child.once('error', err => ended(err, null));
    child.once('exit', (code, sig) => ended(code, sig));
    this.initialized = this.call('initialize', {
      protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } },
      clientInfo: { name: 'local-ai-workbench', version: WORKBENCH_VERSION }
    }).catch(error => { if (this.child === child) child.kill(); throw error; });
    return this.initialized;
  }

  send(message) {
    if (!this.child?.stdin.writable) return false;
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
    return true;
  }

  call(method, params, timeout = 35000) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = timeout > 0 ? setTimeout(() => {
        this.pending.delete(id);
        reject(makeAcpError(method === 'session/prompt' ? '响应超时。' : 'Antigravity 连接超时。', {
          code: 'AG_ACP_TIMEOUT',
          httpStatus: 504,
          method,
          timeoutMs: timeout,
          recentStderr: this.recentStderr.slice(-10)
        }));
      }, timeout) : undefined;
      const finish = callback => value => { clearTimeout(timer); callback(value); };
      this.pending.set(id, { method, resolve: finish(resolve), reject: finish(reject) });
      if (!this.send({ id, method, params })) {
        this.pending.delete(id);
        finish(reject)(makeAcpError('Antigravity 连接尚未建立。', {
          code: 'AG_ACP_DISCONNECTED',
          httpStatus: 503,
          method,
          recentStderr: this.recentStderr.slice(-10)
        }));
      }
    });
  }

  onMessage(message) {
    if (message.method === 'session/update') {
      this.onUpdate?.(message.params);
      return;
    }
    if (message.method && message.id !== undefined) {
      if (message.method === 'session/request_permission') {
        this.onPermission?.(message.id, message.params);
      } else if (message.method === 'elicitation/create') {
        if (this.onElicitation) this.onElicitation(message.id, message.params);
        else this.send({ id: message.id, result: { action: 'decline' } });
      } else {
        this.send({ id: message.id, error: { code: -32601, message: 'Unsupported client method' } });
      }
      return;
    }
    const call = this.pending.get(message.id);
    if (!call) return;
    this.pending.delete(message.id);
    if (message.error) {
      const msg = message.error.message || 'Antigravity 请求失败。';
      const detailParts = [msg];
      if (message.error.data !== undefined) {
        try { detailParts.push(typeof message.error.data === 'string' ? message.error.data : JSON.stringify(message.error.data)); } catch {}
      }
      const combined = detailParts.join('\n');
      const upstreamHttp = extractUpstreamHttpStatus(combined);
      let code = 'AG_ACP_RPC_ERROR';
      if (upstreamHttp === 401 || /login|unauthenticated|auth/i.test(combined)) code = 'AG_ACP_AUTH_EXPIRED';
      else if (upstreamHttp === 429 || /quota|rate.?limit|exhausted/i.test(combined)) code = 'AG_ACP_RATE_LIMIT';
      call.reject(makeAcpError(msg, {
        code,
        httpStatus: upstreamHttp || 502,
        rpcCode: message.error.code ?? null,
        rpcData: message.error.data ?? null,
        method: call.method,
        rawDetail: combined,
        recentStderr: this.recentStderr.slice(-10)
      }));
    } else {
      call.resolve(message.result);
    }
  }

  close() {
    this.closing = true;
    this.child?.stdin.end();
    this.child?.kill();
  }
}
