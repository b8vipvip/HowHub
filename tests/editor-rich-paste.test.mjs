import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../public/assets/site.js', import.meta.url), 'utf8');

function fixture() {
  const nodes = new Map(), requests = [], insertions = [];
  const bodyText = {};
  const ranges = (start = 0, end = start) => ({
    startContainer: bodyText, endContainer: bodyText, startOffset: start, endOffset: end,
    cloneRange() { return ranges(this.startOffset, this.endOffset); },
    deleteContents() { insertions.push(['delete', this.startOffset, this.endOffset]); },
    insertNode(node) { if (typeof node.html === 'string') insertions.push(['paste', node.html]); },
    setStart() {}, collapse() {},
  });
  let range = ranges();
  const selection = {
    get rangeCount() { return range ? 1 : 0; },
    get anchorNode() { return range?.startContainer; },
    getRangeAt: () => range,
    removeAllRanges: () => { range = null; },
    addRange: value => { range = value; },
  };
  const get = id => {
    if (!nodes.has(id)) {
      const listeners = new Map();
      nodes.set(id, {
        value: '', innerHTML: '', textContent: '', hidden: false, listeners,
        addEventListener(name, fn) { listeners.set(name, fn); },
        append() {}, setAttribute() {}, querySelector: () => ({ value: 'fixture' }),
        classList: { toggle() {}, remove() {} },
        querySelectorAll: () => [], contains: value => value === bodyText,
        focus() { document.activeElement = this; },
        cloneNode() { return this; },
      });
    }
    return nodes.get(id);
  };
  const editor = get('rich-editor');
  editor.innerHTML = '<p>original</p>';
  const document = {
    activeElement: editor, getElementById: get, querySelector: () => null,
    querySelectorAll: () => [],
    createElement(tag) {
      if (tag === 'template') return { content: {}, set innerHTML(html) { this.content.html = html; } };
      return { append() {} };
    },
  };
  vm.runInNewContext(source, {
    document, window: { getSelection: () => selection }, FormData: class { append() {} },
    fetch(path) {
      assert.equal(path, '/admin/import/clean');
      return new Promise(resolve => { requests.push(resolve); });
    },
  });
  return {
    editor, get, insertions,
    select(start, end) { range = ranges(start, end); editor.listeners.get('keyup')(); },
    paste() { return editor.listeners.get('paste')({
      clipboardData: { files: [], getData: () => '<p>synthetic rich paste</p>' },
      preventDefault() {},
    }); },
    finish(index, html = '<p>filtered</p>') {
      requests[index]({ ok: true, json: async () => ({ ok: true, html }) });
    },
  };
}

test('a verified paste uses the original selection when text and caret have not changed', async () => {
  const f = fixture();
  f.select(1, 3);
  const p = f.paste();
  f.finish(0);
  await p;
  assert.deepEqual(f.insertions, [['delete', 1, 3], ['paste', '<p>filtered</p>']]);
});

test('a delayed paste cannot replace a newly selected part of the draft', async () => {
  const f = fixture();
  const p = f.paste();
  f.select(3, 6);
  f.finish(0);
  await p;
  assert.deepEqual(f.insertions, []);
  assert.match(f.get('editor-message').textContent, /请重新粘贴/);
});

test('a delayed paste preserves later typing and does not apply in source mode', async () => {
  for (const change of ['typing', 'mode']) {
    const f = fixture();
    const p = f.paste();
    if (change === 'typing') f.editor.innerHTML = '<p>new draft</p>';
    else await f.get('editor-toggle-source').listeners.get('click')();
    f.finish(0);
    await p;
    assert.deepEqual(f.insertions, []);
  }
});

test('a stale response cannot add an older paste after the newer paste has completed', async () => {
  const f = fixture();
  const a = f.paste(), b = f.paste();
  f.finish(1, '<p>new</p>');
  await b;
  f.finish(0, '<p>old</p>');
  await a;
  assert.deepEqual(f.insertions, [['delete', 0, 0], ['paste', '<p>new</p>']]);
});
