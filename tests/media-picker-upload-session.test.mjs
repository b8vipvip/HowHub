import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const app = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');
const showStart = app.indexOf('  let librarySession = 0;');
const show = app.slice(showStart >= 0 ? showStart : app.indexOf('  async function showLibrary('), app.indexOf('  async function loadLibrary('));
const pickerStart = app.indexOf("  const dialogUpload =");
const picker = app.slice(pickerStart, app.indexOf("\n\n  document.querySelectorAll('[data-command]", pickerStart));
assert.ok(show.includes('async function showLibrary') && picker.includes("dialogUpload.addEventListener"));

function fixture() {
  const refreshes = [], messages = [], requests = [];
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const input = { value: '', files: [], addEventListener(event, fn) { assert.equal(event, 'change'); this.change = fn; } };
  const context = {
    dialog, token: 'fixture', document: { getElementById: () => input },
    loadLibrary: async kind => refreshes.push(kind),
    messageText: (...args) => messages.push(args),
    reportClientFailure() {},
    uploadAsset: () => new Promise((resolve, reject) => requests.push({ resolve, reject }))
  };
  const showLibrary = runInNewContext("let libraryTarget = 'body';\n" + show + picker + "\nshowLibrary", context);
  function choose(file) {
    input.files = [{ name: file }];
    input.value = file;
    return input.change();
  }
  return { dialog, input, refreshes, messages, requests, showLibrary, choose };
}

test('a prior body upload cannot change reopened cover picker feedback or selection', async () => {
  const ui = fixture();
  await ui.showLibrary('body');
  const previous = ui.choose('fixture.pdf');
  ui.dialog.close();
  await ui.showLibrary('cover');
  const current = ui.choose('new-cover.png');
  const currentSelection = ui.input.value;
  ui.requests[0].resolve({ kind: 'file' });
  await previous;
  assert.equal(ui.input.value, currentSelection);
  assert.deepEqual(ui.messages, []);
  assert.deepEqual(ui.refreshes, ['all', 'image']);
  ui.requests[1].resolve({ kind: 'image' });
  await current;
  assert.deepEqual(ui.refreshes, ['all', 'image', 'image']);
});

test('a late successful upload cannot refresh a reopened picker with the same target', async () => {
  const ui = fixture();
  await ui.showLibrary('body');
  const previous = ui.choose('fixture.png');
  ui.dialog.close();
  await ui.showLibrary('body');
  ui.requests[0].resolve({ kind: 'image' });
  await previous;
  assert.deepEqual(ui.refreshes, ['all', 'all']);
});

test('an active picker still reports an upload error without refreshing the list', async () => {
  const ui = fixture();
  await ui.showLibrary('body');
  const current = ui.choose('fixture.png');
  ui.requests[0].reject(new Error('fixture error'));
  await current;
  assert.deepEqual(ui.messages, [['fixture.png：fixture error', true]]);
  assert.deepEqual(ui.refreshes, ['all']);
});
