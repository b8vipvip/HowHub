import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const script = await readFile(new URL('../public/assets/site.js', import.meta.url), 'utf8');
const begin = script.indexOf("  const importButton = document.getElementById('ai-import-generate');");
const end = script.indexOf("  cover.addEventListener(", begin);
assert.ok(begin >= 0 && end > begin);

function fixture() {
  const ids = new Map();
  const create = (id, value = '') => {
    const el = {
      value, disabled: false, textContent: '',
      addEventListener(name, cb) { if (name === 'click') this.click = cb; },
      focus() {}, scrollIntoView() {},
    };
    ids.set(id, el);
    return el;
  };
  const html = create('ai-import-generate');
  create('ai-source-html', '<p>Local fixture</p>');
  create('ai-import-status');
  const link = create('url-import-generate');
  create('url-import-input', 'https://example.invalid/article');
  create('url-import-status');
  const panel = create('ai-import-live');
  const requests = [];
  const editor = { value: '', focus() {}, scrollIntoView() {} };
  const context = {
    document: { getElementById: (id) => ids.get(id) },
    window: { confirm: () => true }, token: 'synthetic', Blob, FormData,
    currentHtml: () => editor.value, sourceEditor: editor, previousAIHtml: '',
    applyAIHtml(_original, html) { editor.value = html; },
    setSourceMode() {}, undoOptimizeButton: {}, messageText() {}, reportClientFailure() {},
    form: { querySelector: () => null },
    readAIStream: (url, _data, target) => new Promise((resolve, reject) => {
      assert.equal(target, panel);
      requests.push({url, resolve, reject});
    }),
  };
  vm.runInNewContext(script.slice(begin, end), context);
  return { html, link, requests, editor };
}

test('HTML import owns the shared stream until it completes', async () => {
  const ui = fixture();
  const first = ui.html.click();
  assert.equal(ui.link.disabled, true);
  const blocked = ui.link.click();
  assert.deepEqual(ui.requests.map(r => r.url), ['/admin/import/generate/stream']);
  await blocked;
  ui.requests[0].resolve({html: '<p>HTML result</p>'});
  await first;
  assert.equal(ui.editor.value, '<p>HTML result</p>');
  assert.equal(ui.html.disabled, false);
  assert.equal(ui.link.disabled, false);
});

test('link import blocks another handler and releases both buttons after failure or cancellation', async () => {
  const ui = fixture();
  const first = ui.link.click();
  assert.equal(ui.html.disabled, true);
  const blocked = ui.html.click();
  assert.deepEqual(ui.requests.map(r => r.url), ['/admin/import/url/stream']);
  await blocked;
  ui.requests[0].reject(new Error('已取消本次调用'));
  await first;
  assert.equal(ui.editor.value, '');
  assert.equal(ui.html.disabled, false);
  assert.equal(ui.link.disabled, false);
  const next = ui.html.click();
  assert.equal(ui.requests.length, 2);
  ui.requests[1].resolve({html: '<p>Retry result</p>'});
  await next;
  assert.equal(ui.editor.value, '<p>Retry result</p>');
});
