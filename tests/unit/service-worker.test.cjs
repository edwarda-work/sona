const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const { bundle, read, abs, BASE_URL } = require('../helpers/sources.cjs');
const source = read('background/service-worker.js');
const phases = read('shared/status-phases.js');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function setup() {
  const data = {};
  const listeners = {};
  const event = name => ({ addListener(listener) { listeners[name] = listener; } });
  const chrome = {
    runtime: { id: 'sona', onMessage: event('message') },
    tabs: { onRemoved: event('removed'), onUpdated: event('updated') },
    storage: { session: {
      async get() { return { ...data }; },
      async set(value) { Object.assign(data, value); },
      async remove(keys) { for (const key of [keys].flat()) delete data[key]; }
    } }
  };
  // importScripts runs the shared file in the worker's global scope.
  const context = vm.createContext({ chrome });
  context.importScripts = () => vm.runInContext(phases, context);
  vm.runInContext(source, context);
  return { data, listeners };
}

test('keeps frame states separate and clears them when the tab navigates', async () => {
  const { data, listeners } = setup();
  listeners.message({ type: 'sona.status', phase: 'filtering' }, { id: 'sona', tab: { id: 4 }, frameId: 0 });
  listeners.message({ type: 'sona.status', phase: 'fallback' }, { id: 'sona', tab: { id: 4 }, frameId: 2 });
  await tick();
  assert.equal(data['sona.status.4.0'], 'filtering');
  assert.equal(data['sona.status.4.2'], 'fallback');
  listeners.message({ type: 'sona.status', phase: 'closed' }, { id: 'sona', tab: { id: 4 }, frameId: 2 });
  await tick();
  assert.equal(data['sona.status.4.2'], undefined);
  listeners.updated(4, { status: 'loading' });
  await tick();
  assert.equal(data['sona.status.4.0'], undefined);
});

test('stores customer-audio phases separately and clears both on navigation', async () => {
  const { data, listeners } = setup();
  listeners.message({ type: 'sona.status', phase: 'filtering' }, { id: 'sona', tab: { id: 7 }, frameId: 0 });
  listeners.message({ type: 'sona.incoming', phase: 'uncaught' }, { id: 'sona', tab: { id: 7 }, frameId: 3 });
  listeners.message({ type: 'sona.incoming', phase: 'ready' }, { id: 'sona', tab: { id: 7 }, frameId: 0 });
  await tick();
  assert.equal(data['sona.incoming.7.3'], 'uncaught');
  assert.equal(data['sona.incoming.7.0'], undefined, 'microphone-only phases are rejected');
  listeners.updated(7, { status: 'loading' });
  await tick();
  assert.deepEqual(Object.keys(data), []);
});

test('ignores status from other extensions', async () => {
  const { data, listeners } = setup();
  listeners.message({ type: 'sona.status', phase: 'filtering' }, { id: 'someone-else', tab: { id: 9 }, frameId: 0 });
  await tick();
  assert.deepEqual(data, {});
});
