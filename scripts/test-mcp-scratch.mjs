#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const sandbox = mkdtempSync(join(tmpdir(), 'ag-mcp-scratch-test-'));
const dataDir = join(sandbox, 'data');
const wsDir = join(sandbox, 'workspace');
const outsideFile = join(sandbox, 'secret-outside.txt');
mkdirSync(dataDir, { recursive: true });
mkdirSync(wsDir, { recursive: true });
writeFileSync(outsideFile, 'TOP_SECRET_OUTSIDE', 'utf8');

process.env.WORKBENCH_DATA = dataDir;

const {
  foldBatchReadFilesResult,
  foldBatchSearchResult,
  foldCheckCommandLogs,
  foldThreadListResult,
  foldThreadReadResult,
  foldWorkspaceOutlineResult,
  getScratchDir,
  isInsideScratchDir,
  pruneScratchFiles,
  serializeToolResult,
  writeScratchFile
} = await import('../mcp-scratch.mjs');

async function callMcpFast(requests) {
  const rootDir = fileURLToPath(new URL('..', import.meta.url));
  const child = spawn(process.execPath, [join(rootDir, 'workbench-fast-mcp.mjs')], {
    env: { ...process.env, WORKBENCH_DATA: dataDir, WORKBENCH_CHAT_CWD: wsDir },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const responses = new Map();
  const rl = createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined) responses.set(msg.id, msg);
    } catch {}
  });
  for (const r of requests) {
    child.stdin.write(JSON.stringify(r) + '\n');
  }
  const deadline = Date.now() + 10_000;
  const expectedIds = requests.filter(r => r.id !== undefined).map(r => r.id);
  while (Date.now() < deadline) {
    if (expectedIds.every(id => responses.has(id))) break;
    await new Promise(r => setTimeout(r, 25));
  }
  child.stdin.end();
  child.kill();
  return responses;
}

try {
  // 1. Small payloads pass through untouched
  const smallSearch = { workspace: wsDir, scannedFiles: 1, results: [{ query: 'foo', matchCount: 1, matches: [{ file: 'a.js', line: 1, text: 'foo' }] }] };
  assert.equal(foldBatchSearchResult(smallSearch), smallSearch);
  assert.match(serializeToolResult(smallSearch), /\n  /); // <=4KB remains pretty-printed

  // 2. Large check logs keep BOTH head and tail and write scratch log
  const bigOut = 'HEADER_START\n' + 'middle log line\n'.repeat(400) + 'TAIL_MARKER_ASSERT_PASS\n';
  const checkFolded = foldCheckCommandLogs(bigOut, '');
  assert.equal(checkFolded.folded, true);
  assert.ok(existsSync(checkFolded.fullLogPath));
  assert.ok(checkFolded.stdout.includes('HEADER_START'));
  assert.ok(checkFolded.stdout.includes('TAIL_MARKER_ASSERT_PASS'));
  assert.ok(checkFolded.stdout.includes(checkFolded.fullLogPath));
  assert.equal(readFileSync(checkFolded.fullLogPath, 'utf8').includes(bigOut), true);

  // 3. Large search folds cleanly under budget
  const bigSearch = {
    workspace: wsDir,
    scannedFiles: 100,
    results: Array.from({ length: 6 }, (_, qi) => ({
      query: `q${qi}`,
      matchCount: 50,
      matches: Array.from({ length: 50 }, (__, mi) => ({
        file: `src/file-${mi}.js`,
        line: mi + 1,
        text: 'x'.repeat(120)
      }))
    }))
  };
  const searchFolded = foldBatchSearchResult(bigSearch, 24000);
  assert.equal(searchFolded.folded, true);
  assert.ok(existsSync(searchFolded.fullOutputPath));
  assert.ok(JSON.stringify(searchFolded).length <= 24000);
  assert.ok(searchFolded.results[0].matches.length <= 8);

  // 4. Large workspace outline folds symbols while keeping all paths
  const bigOutline = {
    workspace: wsDir,
    dir: '.',
    fileCount: 150,
    files: Array.from({ length: 150 }, (_, fi) => ({
      path: `mod/f${fi}.js`,
      size: 2048,
      lines: 200,
      symbols: Array.from({ length: 15 }, (__, si) => ({ line: si * 10 + 1, name: `fn_${fi}_${si}`, sig: `export function fn_${fi}_${si}(arg1, arg2, arg3)` }))
    }))
  };
  const outlineFolded = foldWorkspaceOutlineResult(bigOutline, 24000);
  assert.equal(outlineFolded.folded, true);
  assert.equal(outlineFolded.files.length, 150);
  assert.ok(JSON.stringify(outlineFolded).length <= 24000);
  assert.ok(existsSync(outlineFolded.fullOutputPath));

  // 5. Large batch read folds minified 1-line payloads safely without leaking 40KB line
  const minifiedOneLine = 'a'.repeat(40000);
  const bigBatchRead = {
    workspace: wsDir,
    count: 3,
    files: [
      { path: 'small.js', totalLines: 2, startLine: 1, endLine: 2, content: '1: const x = 1;\n2: export default x;' },
      { path: 'min1.js', totalLines: 1, startLine: 1, endLine: 1, content: minifiedOneLine },
      { path: 'min2.js', totalLines: 1, startLine: 1, endLine: 1, content: minifiedOneLine }
    ]
  };
  const readFolded = foldBatchReadFilesResult(bigBatchRead, 48000);
  assert.equal(readFolded.folded, true);
  assert.equal(readFolded.files[0].content, '1: const x = 1;\n2: export default x;');
  assert.equal(readFolded.files[1].folded, true);
  assert.ok(readFolded.files[1].contentPreview.length <= 2500);
  assert.ok(existsSync(readFolded.fullOutputPath));

  // 6. Thread read & list folding
  const bigThread = {
    thread: { threadId: 't1', title: '超长对话' },
    totalMessages: 20,
    offset: 0,
    limit: 20,
    messages: Array.from({ length: 20 }, (_, i) => ({
      index: i,
      role: i % 2 === 0 ? 'user' : 'assistant',
      text: `MSG_${i}_START ` + '正文内容'.repeat(600) + ` MSG_${i}_END`
    }))
  };
  const threadFolded = foldThreadReadResult(bigThread, 24000);
  assert.equal(threadFolded.folded, true);
  assert.ok(existsSync(threadFolded.fullOutputPath));
  assert.ok(JSON.stringify(threadFolded).length <= 24000);
  assert.ok(readFileSync(threadFolded.fullOutputPath, 'utf8').includes('MSG_0_START'));

  const bigThreadList = {
    searchedScope: 'active',
    totalMatched: 100,
    threads: Array.from({ length: 100 }, (_, i) => ({
      threadId: `id-${i}`,
      title: `Thread ${i}`,
      lastPreview: '预览'.repeat(180)
    }))
  };
  const listFolded = foldThreadListResult(bigThreadList, 24000);
  assert.equal(listFolded.folded, true);
  assert.ok(JSON.stringify(listFolded).length <= 24000);
  assert.ok(existsSync(listFolded.fullOutputPath));

  // 7. Scratch boundary & pruning
  const scratchSub = writeScratchFile('probe', 'txt', 'hello scratch\nline2');
  assert.ok(isInsideScratchDir(scratchSub.path));
  assert.equal(isInsideScratchDir(outsideFile), null);
  symlinkSync(outsideFile, join(getScratchDir(), 'bad-symlink.txt'));
  assert.equal(isInsideScratchDir(join(getScratchDir(), 'bad-symlink.txt')), null);
  const old = writeScratchFile('expired', 'txt', 'old');
  const past = new Date(Date.now() - 48 * 3600 * 1000);
  utimesSync(old.path, past, past);
  pruneScratchFiles({ maxAgeMs: 24 * 3600 * 1000, maxFiles: 120 });
  assert.equal(existsSync(old.path), false);

  // 8. End-to-end stdio MCP test with workbench-fast-mcp.mjs
  writeFileSync(join(wsDir, 'app.js'), 'export const answer = 41;\n', 'utf8');
  const bigScript = `process.stdout.write('BOOT_OK\\n' + 'row\\n'.repeat(1200) + 'FINAL_TAIL_TOKEN_777\\n');`;
  const resMap1 = await callMcpFast([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'batch_edit_and_check',
        arguments: {
          edits: [{ path: 'app.js', target: '41', replacement: '42' }],
          checkCommand: `${JSON.stringify(process.execPath)} -e ${JSON.stringify(bigScript)}`
        }
      }
    }
  ]);
  const editOut = JSON.parse(resMap1.get(2).result.content[0].text);
  assert.equal(editOut.ok, true);
  assert.equal(editOut.check.ok, true);
  assert.equal(editOut.check.folded, true);
  assert.ok(editOut.check.stdout.includes('BOOT_OK'));
  assert.ok(editOut.check.stdout.includes('FINAL_TAIL_TOKEN_777'));
  const logPath = editOut.check.fullLogPath;
  assert.ok(existsSync(logPath));

  // Verify batch_read_files can read back the scratch file safely, while outsideFile is still blocked
  const resMap2 = await callMcpFast([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'batch_read_files',
        arguments: {
          files: [
            { path: logPath, startLine: 1, endLine: 5 },
            { path: outsideFile }
          ]
        }
      }
    }
  ]);
  const readBack = JSON.parse(resMap2.get(2).result.content[0].text);
  assert.ok(readBack.files[0].content.includes('BOOT_OK'));
  assert.match(readBack.files[1].error, /超出当前工作区边界/);

  console.log('test-mcp-scratch.mjs: all assertions passed');
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
