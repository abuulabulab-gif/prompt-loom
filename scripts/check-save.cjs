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
    const pending = [], events = {}, states = [];
    const env = {
      loaded: true, saveTimer: {current: null}, statusTimer: {current: null},
      persistRef: {current: async () => {
        if (result === 'throws') throw new Error('disk full');
        return result;
      }},
      useEffect: fn => fn(), setSaveStatus: s => states.push(s),
      setTimeout: fn => (pending.push(fn), pending.length), clearTimeout: () => {},
      window: {addEventListener: (name, fn) => {events[name] = fn;}},
      document: {visibilityState: 'hidden', addEventListener: (name, fn) => {events[name] = fn;}},
    };
    for (const name of ['characters','history','lang','activeTool','toolSuffixes','theme',
      'viewMode','outputHeight','orderUpdatedAt','settingsUpdatedAt','deletedChars']) env[name] = null;
    vm.runInNewContext(source.slice(start, end), env);
    await pending.shift()();
    assert.equal(states.at(-1), result === true ? 'saved' : 'err', 'debounced save status');
    states.length = 0;
    await events.pagehide();
    assert.deepEqual(states, result === true ? [] : ['err'], 'closing flush status');
  }
  console.log('OK autosave and closing flush: success / false / rejection');
})().catch(error => { console.error(error); process.exitCode = 1; });
