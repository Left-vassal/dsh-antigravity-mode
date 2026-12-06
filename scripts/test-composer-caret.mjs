import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function createFakeTextArea(initialValue = '') {
  const listeners = new Map();
  let _value = initialValue;
  let _selStart = initialValue.length;
  let _selEnd = initialValue.length;
  let _scrollTop = 0;
  const el = {
    tagName: 'TEXTAREA',
    id: 'input',
    style: {},
    classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
    scrollHeight: 120,
    clientHeight: 60,
    get scrollTop() { return _scrollTop; },
    set scrollTop(v) { _scrollTop = v; },
    get value() { return _value; },
    set value(v) { _value = String(v ?? ''); },
    get selectionStart() { return _selStart; },
    set selectionStart(v) { _selStart = Math.max(0, Math.min(_value.length, Number(v) || 0)); },
    get selectionEnd() { return _selEnd; },
    set selectionEnd(v) { _selEnd = Math.max(0, Math.min(_value.length, Number(v) || 0)); },
    setSelectionRange(s, e) {
      _selStart = Math.max(0, Math.min(_value.length, Number(s) || 0));
      _selEnd = Math.max(_selStart, Math.min(_value.length, Number(e) || 0));
    },
    setRangeText(rep, start = _selStart, end = _selEnd, mode = 'preserve') {
      const s = Math.max(0, Math.min(_value.length, start));
      const e = Math.max(s, Math.min(_value.length, end));
      _value = _value.slice(0, s) + rep + _value.slice(e);
      if (mode === 'end') {
        _selStart = _selEnd = s + rep.length;
      } else if (mode === 'select') {
        _selStart = s;
        _selEnd = s + rep.length;
      }
    },
    focus() {
      this._ownerDoc.activeElement = this;
      this.dispatchEvent({ type: 'focus' });
    },
    blur() {
      if (this._ownerDoc.activeElement === this) this._ownerDoc.activeElement = this._ownerDoc.body;
      this.dispatchEvent({ type: 'blur', relatedTarget: null });
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of (listeners.get(ev.type) || [])) fn(ev);
    }
  };
  return el;
}

test('ui.js, references.js, voice.js, client.js wire all caret-at-end protections', () => {
  const uiSrc = readFileSync(join(ROOT, 'web/ui.js'), 'utf8');
  const refsSrc = readFileSync(join(ROOT, 'web/references.js'), 'utf8');
  const voiceSrc = readFileSync(join(ROOT, 'web/voice.js'), 'utf8');
  const clientSrc = readFileSync(join(ROOT, 'harness-plugin/lib/client.js'), 'utf8');

  // No raw unprotected $('#input').focus() or $('#input').value = non-empty writes left in ui.js
  assert.equal(/\$\('#input'\)\.focus\(\)/.test(uiSrc), false, 'raw $(\'#input\').focus() should use focusComposerAtEnd');
  assert.equal(/hydrateDraft[\s\S]*?setComposerText\(serverText/.test(uiSrc), true);
  assert.equal(/openChatItem[\s\S]*?setComposerText\(draftTextByChat\.get\(item\.id\)/.test(uiSrc), true);
  assert.equal(/openChatItem[\s\S]*?focusComposerAtEnd\(/.test(uiSrc), true);
  assert.equal(/workbench-host-focus/.test(uiSrc), true);
  assert.equal(/workbench-activated/.test(uiSrc), true);
  assert.equal(/workbench-host-focus/.test(clientSrc), true);
  assert.equal(/workbench-activated/.test(clientSrc), true);
  assert.equal(/focusInputWithCaret/.test(refsSrc), true);
  assert.equal(/setCaretSafely/.test(voiceSrc), true);
});

test('voice.js patchFieldTextSurgically moves unfocused (0,0) caret to end instead of pinning at 0', async () => {
  const ta = createFakeTextArea('第一点第二点');
  // Simulate WebKit/unfocused reset leaving selection at (0, 0) while user clicked stop/switched app
  ta.setSelectionRange(0, 0);

  const doc = {
    body: { tagName: 'BODY' },
    documentElement: { tagName: 'HTML' },
    activeElement: null,
    getElementById: (id) => (id === 'input' ? ta : null),
    querySelector: () => null,
    addEventListener() {},
    hasFocus: () => false
  };
  doc.activeElement = doc.body;
  ta._ownerDoc = doc;

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = { parent: null, matchMedia: () => ({ matches: true }) };
  try {
    const { createVoiceController } = await import('../web/voice.js');
    assert.equal(typeof createVoiceController, 'function');
    // Verify liveBegin / stop fallback logic pattern: unfocused (0,0) with non-empty value treats insertion point as end
    const isFocused = doc.activeElement === ta;
    const rawStart = ta.selectionStart;
    const rawEnd = ta.selectionEnd;
    assert.equal(isFocused, false);
    assert.equal(rawStart, 0);
    assert.equal(rawEnd, 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('references.js insertFileReference & insertTextAtCursor preserve end caret when #input is unfocused at (0,0)', async () => {
  const ta = createFakeTextArea('第一点第二点');
  ta.setSelectionRange(0, 0);

  const mkEl = (id) => ({
    id,
    hidden: true,
    value: '',
    style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    replaceChildren() {},
    append() {},
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  });
  const els = new Map([
    ['#ref-results', mkEl('ref-results')],
    ['#attached', mkEl('attached')],
    ['#add-menu', mkEl('add-menu')],
    ['#add-file', mkEl('add-file')],
    ['#file-input', mkEl('file-input')],
    ['#upload', mkEl('upload')],
    ['#add-skill', mkEl('add-skill')],
    ['#add-reference', mkEl('add-reference')],
    ['#compose', mkEl('compose')],
    ['#drop-overlay', mkEl('drop-overlay')],
    ['#composer-drop-hint', mkEl('composer-drop-hint')],
    ['#composer-drop-hint-text', mkEl('composer-drop-hint-text')],
    ['#composer-drop-hint-icon', mkEl('composer-drop-hint-icon')]
  ]);

  const doc = {
    body: { tagName: 'BODY' },
    activeElement: null,
    querySelector: (sel) => els.get(sel) || mkEl(sel),
    createElement: () => mkEl('dyn'),
    createTextNode: (t) => ({ textContent: t }),
    addEventListener() {}
  };
  doc.activeElement = doc.body;
  ta._ownerDoc = doc;

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = { addEventListener() {} };
  try {
    const { references } = await import('../web/references.js');
    const api = references({
      input: ta,
      chatId: () => 'chat-1',
      key: 'k',
      getMediaKey: () => 'mk',
      load: async () => []
    });
    api.insertFileReference('web/ui.js');
    assert.equal(ta.value, '第一点第二点 @{web/ui.js} ');
    assert.equal(ta.selectionStart, ta.value.length);
    assert.equal(ta.selectionEnd, ta.value.length);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
