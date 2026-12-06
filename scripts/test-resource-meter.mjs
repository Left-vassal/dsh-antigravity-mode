#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sandbox = mkdtempSync(join(tmpdir(), 'ag-meter-test-'));
process.env.WORKBENCH_DATA = sandbox;

const { buildResourceMeterBlock, makePrompt } = await import('../context.mjs');

try {
  // 1. Fresh turn 1 with no usage/duration -> omitted cleanly
  assert.equal(buildResourceMeterBlock({ id: 'c1', cwd: sandbox, messages: [] }, '你好'), null);

  // 2. Slash control commands -> omitted cleanly even on turn 5
  const multiChat = {
    id: 'c2',
    cwd: sandbox,
    usage: { used: 26100, size: 1048576 },
    messages: [
      { role: 'user', text: 'q1' },
      { role: 'assistant', text: 'a1', meta: { durationMs: 12400 } }
    ]
  };
  assert.equal(buildResourceMeterBlock(multiChat, '/compact'), null);
  assert.equal(buildResourceMeterBlock(multiChat, '/compact focus on errors'), null);
  assert.equal(buildResourceMeterBlock(multiChat, '/usage'), null);

  // 3. Turn 2 with usage + single prior duration
  const b2 = buildResourceMeterBlock(multiChat, '继续排查');
  assert.ok(b2);
  assert.equal(b2.type, 'text');
  assert.match(b2.text, /^\[资源状态\] 第 2 轮 \| 上下文 26\.1k \/ 1049k \(2%\) \| 累计耗时 12s$/);
  assert.doesNotMatch(b2.text, /上轮/);
  assert.doesNotMatch(b2.text, /高水位|警告|提示/);

  // 4. Multi-turn with >= 2 timed assistant messages + >= 75% high watermark
  const highChat = {
    id: 'c3',
    cwd: sandbox,
    usage: { used: 810_000, size: 1_048_576 },
    messages: [
      { role: 'user', text: 'q1' },
      { role: 'assistant', text: 'a1', meta: { durationMs: 45_000 } },
      { role: 'user', text: 'q2' },
      { role: 'assistant', text: 'a2', meta: { durationMs: 30_000 } }
    ]
  };
  const bHigh = buildResourceMeterBlock(highChat, '再查一下');
  assert.ok(bHigh);
  assert.match(bHigh.text, /第 3 轮/);
  assert.match(bHigh.text, /810k \/ 1049k \(77%\)/);
  assert.match(bHigh.text, /累计耗时 1m15s（上轮 30s）/);
  assert.match(bHigh.text, /提示：上下文已过 75%/);

  // 5. Critical watermark >= 88%
  const critChat = {
    ...highChat,
    usage: { used: 950_000, size: 1_048_576 }
  };
  const bCrit = buildResourceMeterBlock(critChat, '收尾');
  assert.ok(bCrit);
  assert.match(bCrit.text, /91%/);
  assert.match(bCrit.text, /警告：上下文即将触顶/);

  // 6. Missing usage fallback (turn >= 2 still reports turn + elapsed)
  const noUsageChat = {
    id: 'c4',
    cwd: sandbox,
    messages: [
      { role: 'user', text: 'q1' },
      { role: 'assistant', text: 'a1', meta: { durationMs: 65_000 } }
    ]
  };
  const bNoUsage = buildResourceMeterBlock(noUsageChat, 'next');
  assert.ok(bNoUsage);
  assert.equal(bNoUsage.text, '[资源状态] 第 2 轮 | 累计耗时 1m5s');

  // 7. End-to-end makePrompt integration preserves user text first and meter last
  const promptBlocks = await makePrompt(multiChat, '帮我看下日志');
  assert.equal(promptBlocks[0].text, '帮我看下日志');
  assert.match(promptBlocks.at(-1).text, /^\[资源状态\] 第 2 轮/);

  console.log('test-resource-meter.mjs: all assertions passed');
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
