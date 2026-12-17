import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');

function element(dataset = {}) {
  const handlers = new Map();
  const classes = new Set();
  return {
    dataset, children: [], open: false, value: '',
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      contains(name) { return classes.has(name); },
      toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
    },
    addEventListener(name, handler) { handlers.set(name, handler); },
    emit(name, target = this) { handlers.get(name)?.({ target }); },
    append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    showModal() { this.open = true; },
    close() { this.open = false; this.emit('close'); },
  };
}

function boot() {
  const nodes = new Map();
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  }

  const toolbar = element({ action: 'replace-image' });
  const editor = node('rich-editor');
  const target = element();
  target.src = '/images/original.jpg';
  target.isConnected = true;
  target.closest = key => key === 'img' ? target : null;
  editor.children = [target];
  editor.contains = child => editor.children.includes(child);
  node('guide-form').querySelector = () => ({ value: 'fixture' });

  vm.runInNewContext(script, {
    document: {
      getElementById: node,
      querySelector: () => ({ value: 'fixture' }),
      querySelectorAll(query) { return query === '[data-command], [data-action]' ? [toolbar] : []; },
      createElement: () => element(),
    },
    window: { getSelection: () => ({ rangeCount: 0 }) },
    fetch: async url => {
      assert.equal(url, '/admin/media/list?kind=image');
      return { ok: true, json: async () => ({
        assets: [{ kind: 'image', original_name: 'replacement.jpg', url: '/images/replacement.jpg' }],
      }) };
    },
  });
  editor.emit('click', target);
  toolbar.emit('click');
  return { node, editor, target };
}

for (const situation of ['detached', 'moved outside the editor', 'still in editor']) {
  test('Replace from library: source image ' + situation, async () => {
    const { node, editor, target } = boot();
    await new Promise(resolve => setImmediate(resolve));
    const dialog = node('media-dialog');
    const status = node('editor-message');
    assert.equal(dialog.open, true);
    if (situation !== 'still in editor') editor.children = [];
    if (situation === 'detached') target.isConnected = false;
    node('media-dialog-list').children[0].emit('click');
    assert.equal(dialog.open, false);
    if (situation === 'still in editor') {
      assert.equal(target.src, '/images/replacement.jpg');
      assert.equal(status.classList.contains('is-error'), false);
    } else {
      assert.equal(target.src, '/images/original.jpg');
      assert.equal(editor.children.length, 0);
      assert.equal(status.classList.contains('is-error'), true);
      assert.match(status.textContent, /请先点击正文中的图片/);
    }
  });
}
