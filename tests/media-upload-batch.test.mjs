import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');

function setup() {
  const requests = [];
  const status = { textContent: '' };
  let change;
  let reloads = 0;
  const input = {
    files: [],
    disabled: false,
    value: '',
    addEventListener(event, listener) { if (event === 'change') change = listener; },
  };
  class TestFormData extends Map {
    append(k, v) { this.set(k, v); }
  }
  runInNewContext(script, {
    document: {
      querySelectorAll: () => [],
      querySelector: () => ({ value: 'test-token' }),
      getElementById: id => ({ 'media-upload-input': input, 'media-status': status })[id] ?? null,
    },
    FormData: TestFormData,
    window: { location: { reload() { reloads++; } } },
    fetch: async (url, { body }) => {
      if (url === '/admin/diagnostics/client') return {};
      assert.equal(url, '/admin/upload');
      return new Promise(resolve => requests.push({
        name: body.get('asset').name,
        finish(ok = true) {
          resolve({ ok, json: async () => ok ? { ok, asset: {} } : { ok, error: 'test failure' } });
        },
      }));
    },
  });
  return {
    input, requests, status,
    select(...names) { input.files = names.map(name => ({ name })); return change(); },
    reloads: () => reloads,
  };
}

test('a second picker event cannot start uploads or reload during an active batch', async () => {
  const h = setup();
  const batch = h.select('first.txt', 'second.txt');
  const overlapping = h.select('not-in-active-batch.txt');
  assert.deepEqual(h.requests.map(r => r.name), ['first.txt']);
  assert.equal(h.input.disabled, true);
  assert.equal(h.reloads(), 0);
  h.requests[0].finish();
  await new Promise(setImmediate);
  assert.deepEqual(h.requests.map(r => r.name), ['first.txt', 'second.txt']);
  assert.equal(h.reloads(), 0);
  h.requests[1].finish();
  await Promise.all([batch, overlapping]);
  assert.equal(h.reloads(), 1);
});

test('an entirely failed batch unlocks the picker without reloading and can be retried', async () => {
  const h = setup();
  const original = h.select('retry.txt');
  h.requests[0].finish(false);
  await original;
  assert.equal(h.input.disabled, false);
  assert.equal(h.reloads(), 0);
  assert.match(h.status.textContent, /test failure/);
  const retry = h.select('retry.txt');
  h.requests[1].finish();
  await retry;
  assert.equal(h.reloads(), 1);
});

test('a mixed batch keeps named failures visible and permits retry without resending successful files', async () => {
  const h = setup();
  const batch = h.select('saved.txt', 'failed.txt');
  h.requests[0].finish();
  await new Promise(setImmediate);
  h.requests[1].finish(false);
  await batch;
  assert.equal(h.reloads(), 0);
  assert.equal(h.input.disabled, false);
  assert.match(h.status.textContent, /成功 1 个.*失败 1 个.*failed\.txt/);
  assert.doesNotMatch(h.status.textContent, /saved\.txt/);
  const retry = h.select('failed.txt');
  h.requests[2].finish();
  await retry;
  assert.deepEqual(h.requests.map(r => r.name), ['saved.txt', 'failed.txt', 'failed.txt']);
  assert.equal(h.reloads(), 1);
});
