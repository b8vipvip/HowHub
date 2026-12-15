import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');

function element(dataset = {}) {
  const handlers = new Map();
  const classes = new Set();
  return {
    dataset, value: '', children: [], open: false, text: '',
    classList: { toggle(name, active) { active ? classes.add(name) : classes.delete(name); } },
    set textContent(value) { this.children = []; this.text = value; },
    get textContent() { return this.text + this.children.map(child => child.textContent).join(''); },
    append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; this.text = ''; },
    addEventListener(name, fn) { handlers.set(name, fn); },
    click() { handlers.get('click')?.({ target: this }); },
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
}

function boot() {
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  node('guide-form').querySelector = () => ({ value: 'synthetic' });
  const categories = Object.fromEntries(['all', 'image', 'file'].map(kind => [kind, element({ mediaKind: kind })]));
  const library = element({ action: 'library' });
  const requests = [];
  const diagnostics = [];
  vm.runInNewContext(source, {
    document: {
      getElementById: node,
      querySelector: () => ({ value: 'synthetic' }),
      querySelectorAll: selector => selector === '[data-media-kind]' ? Object.values(categories)
        : selector === '[data-command], [data-action]' ? [library] : [],
      createElement: () => element(),
    },
    FormData,
    fetch(url) {
      if (url === '/admin/diagnostics/client') {
        diagnostics.push(url);
        return Promise.resolve({});
      }
      return new Promise(resolve => requests.push({ url, resolve }));
    },
  });
  return { node, library, categories, requests, diagnostics };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
function asset(name, kind = 'image') { return { kind, original_name: name, url: '/synthetic/' + name }; }
function finish(request, assets) { request.resolve({ ok: true, json: async () => ({ assets }) }); }

{
  const { node, library, categories, requests, diagnostics } = boot();
  library.click();
  categories.file.click();
  assert.deepEqual(requests.map(request => request.url.split('kind=')[1]), ['all', 'file']);
  finish(requests[1], [asset('current-file', 'file')]);
  await flush();
  finish(requests[0], [asset('obsolete-image')]);
  await flush();
  assert.equal(node('media-dialog-list').textContent, '📄current-file', 'the active filter must keep its own result');
  assert.equal(diagnostics.length, 0);
}
{
  const { node, library, requests, diagnostics } = boot();
  library.click();
  node('media-dialog-close').click();
  node('cover-library').click();
  finish(requests[1], [asset('current-cover')]);
  await flush();
  requests[0].resolve({ ok: false });
  await flush();
  assert.equal(node('media-dialog-list').textContent, 'current-cover', 'the previous dialog cannot replace the new list with an error');
  assert.equal(diagnostics.length, 0, 'superseded failures are not user-visible diagnostics');
  node('media-dialog-list').children[0].click();
  assert.equal(node('cover-image').value, '/synthetic/current-cover');
  assert.equal(node('media-dialog').open, false);
}
{
  const { node, library, requests, diagnostics } = boot();
  library.click();
  node('media-dialog-close').click();
  finish(requests[0], [asset('closed-dialog')]);
  await flush();
  assert.equal(node('media-dialog-list').children.length, 0, 'a closed dialog must not get new cards');
  assert.equal(diagnostics.length, 0);
  library.click();
  requests[1].resolve({ ok: false });
  await flush();
  assert.equal(node('media-dialog-list').textContent, '素材列表读取失败', 'errors on the active request still show');
  assert.equal(diagnostics.length, 1);
}
