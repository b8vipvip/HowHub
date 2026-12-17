import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const script = readFileSync(new URL('../public/assets/site.js', import.meta.url), 'utf8');
const block = (begin, end) => {
  const start = script.indexOf(begin);
  const stop = script.indexOf(end, start);
  assert.ok(start >= 0 && stop > start);
  return script.slice(start, stop);
};

function editorFixture() {
  const sourceEditor = {value: ''};
  const clicks = [];
  const undoOptimizeButton = {hidden: true, addEventListener(type, handle) {
    assert.equal(type, 'click');
    clicks.push(handle);
  }};
  const confirmation = [];
  const notices = [];
  let allow = false;
  let visual = '';
  let source = true;
  const apply = runInNewContext(`
    let aiUndo = null;
    ${block('  function applyAIHtml(', "  optimizeButton.addEventListener('click'")}
    ${block("  undoOptimizeButton.addEventListener('click'", '  function rememberSelection(')}
    applyAIHtml
  `, {sourceEditor, undoOptimizeButton,
    setSourceMode: value => {source = value},
    currentHtml: () => source ? sourceEditor.value : visual,
    window: {confirm: text => {confirmation.push(text); return allow}},
    messageText: text => notices.push(text),
  });
  return {sourceEditor, undoOptimizeButton, confirmation, notices, apply,
    click: () => clicks[0](), confirm: () => {allow = true},
    useVisual: html => {source = false; visual = html},
  };
}

test('unchanged generated HTML can be undone without an extra confirmation', () => {
  const f = editorFixture();
  f.apply('', '<p>Generated</p>', 'Undo');
  f.click();
  assert.equal(f.sourceEditor.value, '');
  assert.equal(f.undoOptimizeButton.hidden, true);
  assert.equal(f.confirmation.length, 0);
  f.click();
  assert.equal(f.notices.length, 1, 'undo is consumed once');
});

test('cancelling undo preserves edits and a confirmed retry restores the original', () => {
  const f = editorFixture();
  f.apply('<p>Original</p>', '<p>Generated</p>', 'Undo');
  f.sourceEditor.value = '<p>Edited</p>';
  f.click();
  assert.equal(f.sourceEditor.value, '<p>Edited</p>');
  assert.equal(f.undoOptimizeButton.hidden, false);
  assert.equal(f.notices.length, 0);
  assert.equal(f.confirmation.length, 1);
  f.confirm();
  f.click();
  assert.equal(f.sourceEditor.value, '<p>Original</p>');
  assert.equal(f.undoOptimizeButton.hidden, true);
});

test('visual edits get the same protection and the latest operation owns undo', () => {
  const f = editorFixture();
  f.apply('<p>First original</p>', '<p>First generated</p>', 'First');
  f.apply('<p>Second original</p>', '<p>Second generated</p>', 'Second');
  f.useVisual('<p>Visual edit</p>');
  f.click();
  assert.equal(f.undoOptimizeButton.hidden, false);
  assert.equal(f.confirmation.length, 1);
  f.confirm();
  f.click();
  assert.equal(f.sourceEditor.value, '<p>Second original</p>');
});
