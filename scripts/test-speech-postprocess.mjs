import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSpeechTranscript,
  sanitizeSpeechVocabInput,
  parseRefinePatchResponse,
  applySpeechPatches,
  computeSpeechRefineTimeoutMs
} from '../speech/postprocess.mjs';
import {
  extractCompletedSpeechClauses,
  extractUnrefinedTail,
  computeMinimalTextEdits,
  segmentSpeechArrivalRanges,
  mapVisualSpansAcrossEdits
} from '../web/speech-patch.js';

test('screenshot transcript: fixes tken->token, strips fillers, preserves questions', () => {
  const raw =
    '我希望加一个小小的一个被动的功能，就是有时候用户在对多个对话发起这种内容的时候。就会呃可能不小心找错对话，然后我给你这个图意这个对话呢，他很聪明，跟我讲了，好像找错地方了啊。啊，所以我也发觉了，然后我就让他重新对一个正确的对话发起这个正确的那个内容啊，这样子能够对这个tken的用量啊，这个命中缓存呢会有这个帮助。啊，回到正题，这个小小的一个被动功能是什么样子呢？就是呃当用户好像对某个对话发起了一个。任务啊，结果发现好像找错对话了，嗯，首先就按照他这么去做处理啊，先解答，然后再提醒一下啊，然后询问一下用户要不要啊在一个正确的对话，重新把这个任务发给他。用户选择是或否，当选择了是了呢，好，就在那个对的对话里面发起对的这个任务需求，然后当前这个发错位置的这个对话框的这个内容呢，把它错的这个东西啊，我们屏蔽掉或者说删掉，因为我担心这个信息污染，你明白我意思吗？';
  const cleaned = cleanSpeechTranscript(raw);

  assert.ok(cleaned.includes('token的用量'));
  assert.ok(!cleaned.includes('tken'));
  assert.ok(!cleaned.includes('呃'));
  assert.ok(!cleaned.includes('。啊，'));
  assert.ok(cleaned.includes('要不要在一个正确的对话'));
  assert.ok(cleaned.includes('是什么样子呢？'));
  assert.ok(cleaned.includes('你明白我意思吗？'));
  assert.ok(cleaned.includes('发起了一个任务'));
  assert.ok(cleaned.includes('这种内容的时候，就会可能'));
});

test('P1 regression: does NOT fuse valid sentence boundaries after 了/可以/在/对', () => {
  assert.equal(cleanSpeechTranscript('我明白了。你呢'), '我明白了。你呢');
  assert.equal(cleanSpeechTranscript('可以。我试试'), '可以。我试试');
  assert.equal(cleanSpeechTranscript('完成了。下一步做什么？'), '完成了。下一步做什么？');
  assert.equal(cleanSpeechTranscript('我对。你再看看'), '我对。你再看看');
  // Still cleans unambiguous quantifier-pause periods
  assert.equal(cleanSpeechTranscript('发起了一个。任务'), '发起了一个任务');
  assert.equal(cleanSpeechTranscript('打开这个。文件'), '打开这个文件');
});

test('preserves clause-final 啊/呀/呐 in deterministic layer without brittle whitelists', () => {
  assert.equal(cleanSpeechTranscript('好啊。'), '好啊。');
  assert.equal(cleanSpeechTranscript('是啊'), '是啊');
  assert.equal(cleanSpeechTranscript('行啊，没问题'), '行啊，没问题');
  assert.equal(cleanSpeechTranscript('对呀，就是这个'), '对呀，就是这个');
  assert.equal(cleanSpeechTranscript('好呀'), '好呀');
  assert.equal(cleanSpeechTranscript('可以啊，我先测一下'), '可以啊，我先测一下');
  assert.equal(cleanSpeechTranscript('不是啊，我不是这个意思'), '不是啊，我不是这个意思');
  assert.equal(cleanSpeechTranscript('找错地方了啊。'), '找错地方了啊。');
  // Still strips leading clause-start "啊，" and mid-sentence filler "要不要啊在"
  assert.equal(cleanSpeechTranscript('找错地方了。啊，所以我也发觉了'), '找错地方了。所以我也发觉了');
  assert.equal(cleanSpeechTranscript('询问一下要不要啊在一个正确的对话'), '询问一下要不要在一个正确的对话');
});

test('protects normal vocabulary containing 额/呃/呀/呢 and single-word replies', () => {
  assert.equal(cleanSpeechTranscript('账户额度和余额还有额外配额都正常'), '账户额度和余额还有额外配额都正常');
  assert.equal(cleanSpeechTranscript('呃逆是一种症状'), '呃逆是一种症状');
  assert.equal(cleanSpeechTranscript('嗯'), '嗯');
  assert.equal(cleanSpeechTranscript('那你呢，你怎么看？'), '那你呢，你怎么看？');
  assert.equal(cleanSpeechTranscript('哎呀，我忘了'), '哎呀，我忘了');
});

test('fixes unambiguous ASR tech-term misspellings', () => {
  assert.equal(
    cleanSpeechTranscript('使用 ant gravity 和 deepc 以及 git hub 查看 Tken'),
    '使用 Antigravity 和 DeepSeek 以及 GitHub 查看 Token'
  );
  assert.equal(cleanSpeechTranscript('用 m c p 读 mark down 文件'), '用 MCP 读 Markdown 文件');
});

test('respects stripFillers: false option', () => {
  assert.equal(cleanSpeechTranscript('就是呃测试一下啊', { stripFillers: false }), '就是呃测试一下啊');
  assert.equal(cleanSpeechTranscript('查一下tken用量啊', { stripFillers: false }), '查一下token用量啊');
});

test('parseRefinePatchResponse handles JSON patches, empty [], fenced JSON, and plain-text fallback', () => {
  const original = '我给你这个图意里面说这个tken的命中换存';

  const r1 = parseRefinePatchResponse('[{"from":"这个图意","to":"这个图里"},{"from":"命中换存","to":"命中缓存"}]', original);
  assert.equal(r1.mode, 'patch');
  assert.equal(r1.patches.length, 2);
  assert.equal(r1.text, '我给你这个图里里面说这个tken的命中缓存');

  const rEmpty = parseRefinePatchResponse('[]', original);
  assert.equal(rEmpty.text, original);
  assert.equal(rEmpty.patches.length, 0);

  const rFenced = parseRefinePatchResponse('```json\n[{"from":"图意","to":"图里"}]\n```', original);
  assert.equal(rFenced.text, '我给你这个图里里面说这个tken的命中换存');

  const rFallback = parseRefinePatchResponse('我给你这个图里里面说这个tken的命中换存', original);
  assert.equal(rFallback.mode, 'fallback');
  assert.equal(rFallback.text, '我给你这个图里里面说这个tken的命中换存');
  assert.deepEqual(rFallback.patches, [{ from: '图意', to: '图里' }]);
});

test('P2 guards: rejects single-char patches and ambiguous duplicate-phrase patches', () => {
  const text = '我说的对，他说的不对，而且命中换存需要优化';
  const r = parseRefinePatchResponse(
    JSON.stringify([
      { from: '的', to: '地' },           // single-char -> rejected
      { from: '说的', to: '说地' },       // appears twice -> rejected
      { from: '命中换存', to: '命中缓存' } // unique & >=2 chars -> accepted
    ]),
    text
  );
  assert.deepEqual(r.patches, [{ from: '命中换存', to: '命中缓存' }]);
  assert.equal(r.text, '我说的对，他说的不对，而且命中缓存需要优化');

  // Direct applySpeechPatches also refuses ambiguous duplicate occurrences
  const amb = applySpeechPatches('重复词测试重复词', [{ from: '重复词', to: '唯一词' }]);
  assert.equal(amb.text, '重复词测试重复词');
  assert.equal(amb.applied.length, 0);
});

test('P1 timeout alignment: short utterances fail fast at 8s, client always stays +3s above server', () => {
  assert.equal(computeSpeechRefineTimeoutMs(11, { isClient: false }), 8000);
  assert.equal(computeSpeechRefineTimeoutMs(11, { isClient: true }), 11000);
  for (const len of [0, 20, 40, 200, 500, 1500]) {
    const serverMs = computeSpeechRefineTimeoutMs(len, { isClient: false });
    const clientMs = computeSpeechRefineTimeoutMs(len, { isClient: true });
    assert.ok(serverMs >= 8000 && serverMs <= 22000);
    assert.equal(clientMs, serverMs + 3000);
  }
});

test('streaming clause extraction & unrefined tail computation', () => {
  // Single sentence without trailing speech is NOT yet considered stable
  assert.deepEqual(extractCompletedSpeechClauses('你说出给我，让我试验一下。'), []);
  // Once speaker moves into next sentence, earlier completed sentence is extracted
  assert.deepEqual(
    extractCompletedSpeechClauses('你说出给我，让我试验一下。然后我们看下效果'),
    ['你说出给我，让我试验一下。']
  );
  // Stop-time tail skips already-refined clauses
  const tail = extractUnrefinedTail(
    '你输出给我，让我试验一下。然后我们看下效果。',
    [{ original: '你说出给我，让我试验一下。', refined: '你输出给我，让我试验一下。' }]
  );
  assert.equal(tail, '然后我们看下效果。');
});

test('applySpeechPatches preserves user manual edits and respects range bounds', () => {
  // User manually fixed "图意" -> "截图里" while AI was refining; AI patch for "命中换存" still applies cleanly!
  const userEdited = '我给你这个截图里里面说命中换存的问题';
  const patches = [
    { from: '这个图意', to: '这个图里' },
    { from: '命中换存', to: '命中缓存' }
  ];
  const res = applySpeechPatches(userEdited, patches);
  assert.equal(res.text, '我给你这个截图里里面说命中缓存的问题');
  assert.deepEqual(res.applied, [{ from: '命中换存', to: '命中缓存' }]);

  // Range-bounded patch only touches earlier segment (does not interfere with appended second recording)
  const combined = '第一段命中换存，第二段正在说命中换存';
  const bounded = applySpeechPatches(combined, [{ from: '命中换存', to: '命中缓存' }], { rangeStart: 0, rangeEnd: 8 });
  assert.equal(bounded.text, '第一段命中缓存，第二段正在说命中换存');
});

test('spoken symbols: deterministic layer converts unambiguous ASCII/command symbols and protects meta-discussion', () => {
  assert.equal(cleanSpeechTranscript('执行斜杠plan看看'), '执行/plan看看');
  assert.equal(cleanSpeechTranscript('打开src斜杠web斜杠voice.js'), '打开src/web/voice.js');
  assert.equal(cleanSpeechTranscript('使用gpt横杠4o短横杠mini测试'), '使用gpt-4o-mini测试');
  assert.equal(cleanSpeechTranscript('日期是2026横杠12横杠04'), '日期是2026-12-04');
  assert.equal(cleanSpeechTranscript('字段名user下划线id'), '字段名user_id');
  // Meta-discussion & Chinese-context spoken punctuation MUST NOT be altered deterministically (left to Stage 2 AI)
  assert.equal(cleanSpeechTranscript('把逗号改成句号，不要用斜杠和横杠，也别抬杠'), '把逗号改成句号，不要用斜杠和横杠，也别抬杠');
  assert.equal(cleanSpeechTranscript('明天开会逗号记得带电脑句号'), '明天开会逗号记得带电脑句号');
});

test('spoken punctuation: Stage 2 JSON patch response cleanly converts dictated punctuation', () => {
  const original = '明天开会逗号记得带电脑句号注意冒号一顿号二问号';
  const patchJson = JSON.stringify([
    { from: '开会逗号记得', to: '开会，记得' },
    { from: '电脑句号注意', to: '电脑。注意' },
    { from: '注意冒号一', to: '注意：一' },
    { from: '一顿号二', to: '一、二' },
    { from: '二问号', to: '二？' }
  ]);
  const res = parseRefinePatchResponse(patchJson, original);
  assert.equal(res.mode, 'patch');
  assert.equal(res.text, '明天开会，记得带电脑。注意：一、二？');
  assert.equal(res.patches.length, 5);
});

test('spoken file extensions: converts 点json / 点MD文件 -> .json / .MD文件 without harming 重点/有点', () => {
  assert.equal(cleanSpeechTranscript('打开package点json文件'), '打开package.json文件');
  assert.equal(cleanSpeechTranscript('帮我改一下点json'), '帮我改一下.json');
  assert.equal(cleanSpeechTranscript('看下这个点MD文件'), '看下这个.MD文件');
  assert.equal(cleanSpeechTranscript('新建readme点 m d'), '新建readme.md');
  assert.equal(cleanSpeechTranscript('检查voice点js和tokens点css'), '检查voice.js和tokens.css');
  // Must NOT alter normal Chinese words ending in 点
  assert.equal(cleanSpeechTranscript('重点json格式和有点js基础'), '重点json格式和有点js基础');
  assert.equal(cleanSpeechTranscript('点一下JSON按钮'), '点一下JSON按钮');
});

test('expanded tech terms & custom vocab hot-reload fixes', () => {
  assert.equal(cleanSpeechTranscript('用 a gent 查一下 antig gravityity 和 deep secret'), '用 Agent 查一下 Antigravity 和 DeepSeek');
  assert.equal(cleanSpeechTranscript('打开 c l i 读取 j s o n'), '打开 CLI 读取 JSON');
  const sanitized = sanitizeSpeechVocabInput({
    terms: ['Agent', 'agent', ' Token ', ''],
    fixes: { ' 托肯 ': ' token ', 'same': 'same', '': 'x' }
  });
  assert.deepEqual(sanitized.terms, ['Agent', 'Token']);
  assert.deepEqual(sanitized.fixes, { '托肯': 'token' });
});

function applyEditHunks(text, hunks) {
  let out = text;
  for (let i = hunks.length - 1; i >= 0; i--) {
    const h = hunks[i];
    out = out.slice(0, h.oldStart) + h.text + out.slice(h.oldEnd);
  }
  return out;
}

test('computeMinimalTextEdits: patches only corrected word without wiping trailing text', () => {
  const shown = '我给你看下第三个字这里好像有点问题啊';
  const revised = '我给你查下第三个字这里好像有点问题啊';
  const d1 = computeMinimalTextEdits(shown, revised);
  assert.equal(d1.hasInPlaceEdits, true);
  assert.equal(d1.isPureAppend, false);
  assert.equal(d1.hunks.length, 1);
  assert.deepEqual(
    { oldStart: d1.hunks[0].oldStart, oldEnd: d1.hunks[0].oldEnd, text: d1.hunks[0].text, kind: d1.hunks[0].kind },
    { oldStart: 3, oldEnd: 4, text: '查', kind: 'replace' }
  );
  assert.equal(applyEditHunks(shown, d1.hunks), revised);

  // Simultaneous mid-sentence fix + tail append keeps the middle body untouched
  const revisedWithAppend = '我给你查下第三个字这里好像有点问题啊然后我们再测';
  const d2 = computeMinimalTextEdits(shown, revisedWithAppend);
  assert.equal(d2.hasInPlaceEdits, true);
  assert.equal(d2.hunks.length, 2);
  assert.equal(d2.hunks[0].kind, 'replace');
  assert.equal(d2.hunks[0].text, '查');
  assert.equal(d2.hunks[1].kind, 'append');
  assert.equal(d2.hunks[1].text, '然后我们再测');
  assert.equal(applyEditHunks(shown, d2.hunks), revisedWithAppend);
});

test('computeMinimalTextEdits: handles mixed CN/EN edits, deletions, pure append, and large fallback', () => {
  const cases = [
    ['使用tken查一下命中换存', '使用token查一下命中缓存'],
    ['这个呃问题啊需要优化', '这个问题需要优化'],
    ['', '你好世界'],
    ['你好', '你好世界，今天不错！'],
    ['voice.js', 'voice.ts'],
    ['我说A B C D', '我说A X B C Y'],
    // Large (>120 token diffs) fallback verification
    [
      Array.from({ length: 160 }, (_, i) => `词${i}`).join(' '),
      Array.from({ length: 160 }, (_, i) => `新${i}`).join(' ')
    ]
  ];
  for (const [a, b] of cases) {
    const res = computeMinimalTextEdits(a, b);
    assert.equal(applyEditHunks(a, res.hunks), b);
  }
  assert.equal(computeMinimalTextEdits('同一句话', '同一句话').hunks.length, 0);
  const pureAppend = computeMinimalTextEdits('你好', '你好世界');
  assert.equal(pureAppend.isPureAppend, true);
  assert.equal(pureAppend.hasInPlaceEdits, false);
});

test('segmentSpeechArrivalRanges & mapVisualSpansAcrossEdits: ChatGPT-style word arrival & non-overlapping spans', () => {
  const words = segmentSpeechArrivalRanges('语音识别，hello world！');
  assert.ok(words.length >= 4);
  assert.equal(words[0].delay, 0);
  assert.ok(words.every((w, i) => i === 0 || w.delay >= words[i - 1].delay));
  assert.ok(words.every(w => w.delay <= 150));

  const t0 = 1000;
  const firstDiff = computeMinimalTextEdits('', '我给你看下这个问题');
  let spans = mapVisualSpansAcrossEdits([], firstDiff.hunks, '我给你看下这个问题', 0, t0);
  assert.ok(spans.length >= 3);
  assert.ok(spans.every(s => s.kind === 'arrival'));

  // At t0 + 180ms: char 3 changes "看"->"查" AND "，然后测试" arrives at tail.
  // Surviving arrival spans after char 4 must shift cleanly without restarting,
  // "查" gets kind='corrected', and tail gets kind='arrival'.
  const prevText = '我给你看下这个问题';
  const nextText = '我给你查下这个问题，然后测试';
  const secondDiff = computeMinimalTextEdits(prevText, nextText);
  spans = mapVisualSpansAcrossEdits(spans, secondDiff.hunks, nextText, 0, t0 + 180);

  for (let i = 1; i < spans.length; i++) {
    assert.ok(spans[i].start >= spans[i - 1].end, 'visual spans must never overlap');
  }
  const corrected = spans.filter(s => s.kind === 'corrected');
  assert.ok(corrected.length >= 1);
  assert.ok(corrected.some(s => nextText.slice(s.start, s.end).includes('查')));
  const tailArrivals = spans.filter(s => s.kind === 'arrival' && s.startedAt === t0 + 180);
  assert.ok(tailArrivals.length >= 1);
  assert.ok(tailArrivals.every(s => s.start >= 9));

  // After maxLifetimeMs, all spans expire cleanly
  const expired = mapVisualSpansAcrossEdits(spans, [], nextText, 0, t0 + 2000);
  assert.equal(expired.length, 0);
});
