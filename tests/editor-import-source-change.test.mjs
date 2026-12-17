import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const script = await readFile(new URL('../public/assets/site.js', import.meta.url), 'utf8');
const first = script.indexOf("  const importButton = document.getElementById('ai-import-generate');");
const after = script.indexOf('  cover.addEventListener(', first);
assert.ok(first >= 0 && after > first);

function fixture() {
  const ids = new Map(Object.entries({
    'ai-import-generate': '', 'ai-import-status': '',
    'ai-source-html': '<p>Original source</p>', 'ai-source-url': 'https://example.invalid/base',
    'url-import-generate': '', 'url-import-status': '',
    'url-import-input': 'https://example.invalid/first', 'ai-import-live': '',
  }).map(([id, value]) => [id, {
    value, disabled: false, textContent: '',
    addEventListener(name, cb) { this[name] = cb; },
    focus() {},
  }]));
  const editor = { value: '<p>Keep this draft</p>', scrollIntoView() {}, focus() {} };
  const title = { value: '' };
  const undo = { hidden: true };
  const failures = [];
  const requests = [];
  vm.runInNewContext(script.slice(first, after), {
    document: { getElementById: id => ids.get(id) },
    window: { confirm: () => true }, token: 'fixture-only', FormData, Blob,
    currentHtml: () => editor.value, sourceEditor: editor, previousAIHtml: '',
    setSourceMode() {}, undoOptimizeButton: undo, messageText() {},
    reportClientFailure: (...args) => failures.push(args),
    form: { querySelector: () => title },
    readAIStream: (url, data) => new Promise(resolve => requests.push({url, data, resolve})),
  });
  return {get: id => ids.get(id), editor, title, undo, failures, requests};
}

for (const [buttonId, inputId, statusId, key, next] of [
  ['ai-import-generate', 'ai-source-html', 'ai-import-status', 'html', '<p>Edited source</p>'],
  ['ai-import-generate', 'ai-source-url', 'ai-import-status', 'source_url', 'https://example.invalid/new-base'],
  ['url-import-generate', 'url-import-input', 'url-import-status', 'url', 'https://example.invalid/second'],
]) {
  test('keeps the draft when the pending import source changes: ' + inputId, async () => {
    const ui = fixture();
    const button = ui.get(buttonId);
    const task = button.click();
    ui.get(inputId).value = next;
    ui.requests[0].resolve({html: '<p>Stale result</p>', suggested_title: 'Stale title'});
    await task;
    assert.equal(ui.editor.value, '<p>Keep this draft</p>');
    assert.equal(ui.title.value, '');
    assert.equal(ui.undo.hidden, true);
    assert.deepEqual(ui.failures, []);
    assert.match(ui.get(statusId).textContent, /未填入/);
    assert.equal(button.disabled, false);

    const retry = button.click();
    assert.equal(ui.requests[1].data.get(key), next);
    ui.requests[1].resolve({html: '<p>Current result</p>'});
    await retry;
    assert.equal(ui.editor.value, '<p>Current result</p>');
    assert.equal(ui.undo.hidden, false);
  });
}
