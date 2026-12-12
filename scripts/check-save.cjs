// Exercise the actual autosave/flush effects with failed and successful storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/Loom.jsx'), 'utf8');
const start = source.indexOf('  useEffect(() => {\n    if (!loaded) return;\n    if (saveTimer.current)');
const end = source.indexOf('  // ── Drag-and-drop', start);
assert.ok(start > 0 && end > start, 'autosave effects must exist');

(async () => {
  for (const result of [true, false, 'throws']) {
    const pending = [], events = {};
    let state = '';
    const env = {
      loaded: true, saveTimer: {current: null}, statusTimer: {current: null},
      persistRef: {current: async () => {
        if (result === 'throws') throw new Error('disk full');
        return result;
      }},
      useEffect: fn => fn(), setSaveNotice: s => { state = typeof s === 'function' ? s(state) : s; },
      setTimeout: fn => (pending.push(fn), pending.length), clearTimeout: () => {},
      window: {addEventListener: (name, fn) => {events[name] = fn;}},
      document: {visibilityState: 'hidden', addEventListener: (name, fn) => {events[name] = fn;}},
    };
    env.persist = env.persistRef.current;
    vm.runInNewContext(source.slice(start, end), env);
    await pending.shift()();
    if (result === true) assert.equal(state.write, env.persist, 'saved indicator belongs to the completed edit');
    else assert.equal(state, 'err', 'failed edit');
    state = 'err';
    await events.pagehide();
    assert.equal(state, result === true ? null : 'err', 'closing flush clears only a recovered error');
    // A late result from an older edit cannot replace feedback for the new edit.
    pending.length = 0;
    state = 'newer edit';
    env.persistRef.current = async () => true;
    vm.runInNewContext(source.slice(start, end), env);
    await pending.shift()();
    assert.equal(state, 'newer edit');
  }
  console.log('OK autosave and closing flush: success / false / rejection');
})().catch(error => { console.error(error); process.exitCode = 1; });
