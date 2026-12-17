import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');

function editorFixture() {
  const elements = new Map();
  const requests = [];
  const element = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        attributes: new Map(), listeners: new Map(), value: '', hidden: false, disabled: false,
        classList: { toggle() {} }, focus() {}, querySelectorAll() { return []; },
        querySelector() { return { value: 'fixture' }; },
        setAttribute(name, value) { this.attributes.set(name, value); },
        addEventListener(name, handler) { this.listeners.set(name, handler); },
        cloneNode() { return this; },
      });
    }
    return elements.get(id);
  };
  const editor = element('rich-editor');
  editor.innerHTML = '<p>Initial</p>';
  const source = element('source-editor');
  source.hidden = true;
  const toggle = element('editor-toggle-source');
  vm.runInNewContext(script, {
    FormData,
    document: {
      getElementById: element,
      querySelectorAll() { return []; },
      querySelector() { return null; },
    },
    fetch(url, { body }) {
      assert.equal(url, '/admin/import/clean');
      return new Promise(resolve => requests.push({ value: body.get('html'), resolve }));
    },
  });
  return { editor, source, toggle, requests, message: element('editor-message') };
}
const clean = html => ({ ok: true, json: async () => ({ ok: true, html }) });

test('editing source during sanitization never hides or discards the new input', async () => {
  const { editor, source, toggle, requests, message } = editorFixture();
  await toggle.listeners.get('click')();
  source.value = '<p>Snapshot</p>';
  const first = toggle.listeners.get('click')();
  assert.equal(requests[0].value, '<p>Snapshot</p>');
  assert.equal(toggle.disabled, true);
  source.value = '<p>Later unsaved draft</p>';
  requests[0].resolve(clean('<p>Snapshot</p>'));
  await first;
  assert.equal(source.hidden, false, 'source must remain visible while its latest input is unsanitized');
  assert.equal(source.value, '<p>Later unsaved draft</p>');
  assert.equal(editor.innerHTML, '<p>Initial</p>');
  assert.equal(toggle.attributes.get('aria-pressed'), 'true');
  assert.equal(toggle.disabled, false);
  assert.match(message.textContent, /已保留/);

  const retry = toggle.listeners.get('click')();
  assert.equal(requests[1].value, '<p>Later unsaved draft</p>');
  requests[1].resolve(clean('<p>Later unsaved draft</p>'));
  await retry;
  assert.equal(source.hidden, true);
  assert.equal(editor.hidden, false);
  assert.equal(editor.innerHTML, '<p>Later unsaved draft</p>');
  assert.equal(toggle.attributes.get('aria-pressed'), 'false');
});
