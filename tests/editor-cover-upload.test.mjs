import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(process.argv[2] || new URL('../public/assets/site.js', import.meta.url), 'utf8');
class Element {
  constructor() {
    this.handlers = new Map();
    this.value = '';
    this.textContent = '';
    this.children = [];
    this.dataset = {};
    this.classList = { toggle() {} };
  }
  addEventListener(type, callback) { this.handlers.set(type, callback); }
  fire(type) { return this.handlers.get(type)?.(); }
  click() { return this.fire('click'); }
  querySelector() { return { value: 'fixture' }; }
  replaceChildren() { this.children = []; }
  append(...children) { this.children.push(...children); }
}

function editor() {
  const elements = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const bodyUpload = new Element();
  bodyUpload.dataset.action = 'image';
  const uploads = [];
  let diagnostics = 0;
  const document = {
    getElementById: id => id === 'media-upload-input' ? null : el(id),
    querySelectorAll: selector => selector === '[data-command], [data-action]' ? [bodyUpload] : [],
    querySelector: () => ({ value: 'fixture' }),
    createElement: () => new Element(),
  };
  vm.runInNewContext(script, {
    document,
    FormData: class extends Map { append(key, value) { this.set(key, value); } },
    fetch: url => {
      if (url === '/admin/diagnostics/client') { diagnostics++; return Promise.resolve(); }
      assert.equal(url, '/admin/upload');
      return new Promise(resolve => uploads.push({
        success: name => resolve({ ok: true, json: async () => ({ ok: true, asset: { kind: 'image', url: '/uploads/' + name } }) }),
        fail: () => resolve({ ok: false, json: async () => ({ error: 'fixture upload failed' }) }),
      }));
    },
  });
  const cover = el('cover-image');
  const preview = el('cover-preview');
  const picker = el('image-picker');
  const select = () => {
    el('cover-upload').click();
    picker.files = [{ name: 'synthetic.png' }];
    const completion = picker.fire('change');
    return { completion, ...uploads.at(-1) };
  };
  return { el, cover, preview, select, diagnostics: () => diagnostics, status: () => el('editor-message').textContent };
}

test('late first cover upload cannot replace the newer successful upload', async () => {
  const e = editor();
  const first = e.select();
  const second = e.select();
  second.success('second.png');
  await second.completion;
  first.success('first.png');
  await first.completion;
  assert.equal(e.cover.value, '/uploads/second.png');
  assert.equal(e.preview.children[0].src, '/uploads/second.png');
});

test('clearing a cover during upload keeps both the cover and preview empty', async () => {
  const e = editor();
  const pending = e.select();
  e.el('cover-clear').click();
  pending.success('late.png');
  await pending.completion;
  assert.equal(e.cover.value, '');
  assert.equal(e.preview.children.length, 0);
  assert.equal(e.status(), '');
});

test('typing an uncommitted cover URL invalidates the upload before blur', async () => {
  const e = editor();
  const pending = e.select();
  e.cover.value = '/uploads/typed.png';
  e.cover.fire('input');
  pending.success('late.png');
  await pending.completion;
  assert.equal(e.cover.value, '/uploads/typed.png');
  e.cover.fire('change');
  assert.equal(e.preview.children[0].src, '/uploads/typed.png');
});

test('obsolete upload failure does not show an error over a newer successful cover', async () => {
  const e = editor();
  const first = e.select();
  const second = e.select();
  second.success('second.png');
  await second.completion;
  first.fail();
  await first.completion;
  assert.match(e.status(), /上传成功/);
  assert.equal(e.diagnostics(), 0);
});

test('current upload still works and a current failure is reported', async () => {
  const e = editor();
  const good = e.select();
  good.success('current.png');
  await good.completion;
  assert.equal(e.cover.value, '/uploads/current.png');
  const bad = e.select();
  bad.fail();
  await bad.completion;
  assert.equal(e.cover.value, '/uploads/current.png');
  assert.equal(e.status(), 'fixture upload failed');
  assert.equal(e.diagnostics(), 1);
});
