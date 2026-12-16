import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');
function fixture() {
  const nodes = new Map(), requests = [];
  const el = id => {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', listeners: new Map(), classList: { toggle() {} },
      addEventListener(name, fn) { this.listeners.set(name, fn); },
      cloneNode() { return this; }, querySelectorAll() { return []; },
      querySelector: el, showModal() { this.open = true; },
    });
    return nodes.get(id);
  };
  const editor = el('rich-editor'), title = el('input[name="title"]');
  const summary = el('textarea[name="summary"]'), button = el('editor-preview-button');
  const dialog = el('editor-preview-dialog'), frame = el('editor-preview-frame');
  editor.innerHTML = '<p>Original draft</p>';
  title.value = 'Original title';
  summary.value = 'Original summary';
  vm.runInNewContext(script, {
    FormData, document: { getElementById: el, querySelectorAll: () => [], querySelector: () => null },
    fetch(url, {body}) {
      assert.equal(url, '/admin/import/clean');
      return new Promise(resolve => requests.push({
        html: body.get('html'),
        finish(html) { resolve({ok: true, json: async () => ({ok: true, html})}); },
      }));
    },
  });
  return {editor, title, summary, button, dialog, frame, requests, message: el('editor-message')};
}

for (const field of ['editor', 'title', 'summary']) {
  test('edits to '+field+' during filtering require a fresh preview', async () => {
    const f = fixture();
    const pending = f.button.listeners.get('click')();
    assert.equal(f.requests[0].html, '<p>Original draft</p>');
    if (field === 'editor') f.editor.innerHTML = '<p>Later draft</p>';
    else f[field].value = 'Later '+field+' <>';
    f.requests[0].finish('<p>Old filtered body</p>');
    await pending;
    assert.notEqual(f.dialog.open, true);
    assert.equal(f.frame.srcdoc, undefined);
    assert.match(f.message.textContent, /再次预览/);
    assert.equal(f.button.disabled, false);

    const retry = f.button.listeners.get('click')();
    assert.equal(f.requests[1].html, f.editor.innerHTML);
    f.requests[1].finish('<p>Current filtered body</p>');
    await retry;
    assert.equal(f.dialog.open, true);
    assert.match(f.frame.srcdoc, /Current filtered body/);
    if (field !== 'editor') assert.ok(f.frame.srcdoc.includes('Later '+field+' &lt;&gt;'));
  });
}

test('unchanged input opens the filtered preview and retains title escaping', async () => {
  const f = fixture();
  f.title.value = 'Example <tag>';
  const pending = f.button.listeners.get('click')();
  f.requests[0].finish('<p>Filtered draft</p>');
  await pending;
  assert.equal(f.dialog.open, true);
  assert.match(f.frame.srcdoc, /Example &lt;tag&gt;/);
  assert.match(f.frame.srcdoc, /<p>Filtered draft<\/p>/);
});
