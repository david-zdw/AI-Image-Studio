import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource} from './support/studioMounted.mjs';

const h = React.createElement;
const {act} = renderer;
const event = 'studioImeVisibility';

function emitter() {
  const listeners = new Map();
  const handlers = name => listeners.get(name) ?? new Set();
  return {
    addListener(name, fn) {
      const active = handlers(name);
      listeners.set(name, active);
      active.add(fn);
      return {remove: () => active.delete(fn)};
    },
    emit(name, value) {for (const fn of handlers(name)) fn(value);},
    count(name) {return handlers(name).size;},
  };
}

function harness(t, {os = 'android', bridge = true, initial = false, keyboardVisible = false} = {}) {
  const device = emitter(), keyboard = emitter(), app = emitter();
  const calls = [];
  let windowVisible = initial;
  let rnVisible = keyboardVisible;
  let listening = false;
  const readWindow = () => {
    assert.equal(listening, true);
    device.emit(event, windowVisible);
  };
  const {useImeVisibility} = loadSource({
    Platform: {OS: os},
    NativeModules: bridge ? {StudioImeWindow: {
      observeWindow() {calls.push('observe'); listening = true; readWindow();},
      refreshWindow() {calls.push('refresh'); readWindow();},
      stopWindow() {calls.push('stop'); listening = false;},
    }} : {},
    DeviceEventEmitter: device,
    Keyboard: {...keyboard, isVisible: () => rnVisible},
    AppState: {...app, addEventListener: app.addListener},
  }, 'ui/useImeVisibility.js');
  function Consumer({name}) {return h('Visibility', {name, visible: useImeVisibility()});}
  const view = names => h(React.Fragment, null, ...names.map(name => h(Consumer, {name, key: name})));
  let tree;
  t.after(async () => {if (tree) await act(async () => tree.unmount());});
  return {
    calls, device, keyboard, app,
    mount: async (...names) => act(async () => {
      if (tree) tree.update(view(names));
      else tree = renderer.create(view(names));
    }),
    snapshot: () => Object.fromEntries(tree.root.findAllByType('Visibility').map(node => [node.props.name, node.props.visible])),
    nativeVisibility: value => act(async () => {windowVisible = value; readWindow();}),
    setWindow: value => {windowVisible = value;},
    setKeyboard: value => {rnVisible = value;},
    emitKeyboard: (name, payload) => act(async () => keyboard.emit(name, payload)),
    state: value => act(async () => app.emit('change', value)),
  };
}

test('Android consumers share one native observer and the first synchronous snapshot', async t => {
  const f = harness(t, {initial: true});
  await f.mount('compose', 'navigation');
  assert.deepEqual(f.snapshot(), {compose: true, navigation: true});
  assert.deepEqual(f.calls, ['observe']);
  assert.equal(f.device.count(event), 1);
  assert.equal(f.keyboard.count('keyboardDidHide'), 1);
  assert.equal(f.app.count('change'), 1);

  await f.mount('compose', 'navigation', 'search');
  assert.deepEqual(f.snapshot(), {compose: true, navigation: true, search: true});
  await f.mount('navigation');
  assert.deepEqual(f.calls, ['observe']);
  await f.nativeVisibility(false); // Android Back; no keyboardDidHide, blur, or text event.
  assert.deepEqual(f.snapshot(), {navigation: false});

  await f.nativeVisibility(true);
  await f.mount();
  assert.deepEqual(f.calls, ['observe', 'stop']);
  assert.equal(f.device.count(event), 0);
  assert.equal(f.keyboard.count('keyboardDidShow'), 0);
  assert.equal(f.keyboard.count('keyboardDidHide'), 0);
  assert.equal(f.app.count('change'), 0);
  f.setWindow(false);
  await f.mount('search');
  assert.deepEqual(f.calls, ['observe', 'stop', 'observe']);
  assert.deepEqual(f.snapshot(), {search: false});
});

test('Android RN keyboard events only wake native sampling, and foreground reads the current window', async t => {
  const f = harness(t, {initial: true});
  await f.mount('compose');
  await f.emitKeyboard('keyboardDidHide', {endCoordinates: {height: 0}});
  assert.deepEqual(f.snapshot(), {compose: true}, 'late RN hide must not hide a visible IME');
  await f.state('background');
  assert.deepEqual(f.snapshot(), {compose: false});
  assert.deepEqual(f.calls, ['observe', 'refresh'], 'background must not request a window read');
  await f.state('active');
  assert.deepEqual(f.snapshot(), {compose: true}, 'foreground window may still have a visible IME');
  f.setWindow(false);
  await f.emitKeyboard('keyboardDidShow', {endCoordinates: {height: 300}});
  assert.deepEqual(f.snapshot(), {compose: false}, 'late RN show must not override the hidden native snapshot');
  assert.deepEqual(f.calls, ['observe', 'refresh', 'refresh', 'refresh']);
});

for (const [os, bridge, prefix] of [['android', false, 'keyboardDid'], ['ios', true, 'keyboardWill']]) {
  test(`${os} uses RN keyboard state and platform events when the Android observer is unavailable`, async t => {
    const f = harness(t, {os, bridge, keyboardVisible: true});
    await f.mount('compose');
    assert.deepEqual(f.snapshot(), {compose: true});
    await f.emitKeyboard(prefix + 'Hide');
    assert.deepEqual(f.snapshot(), {compose: false});
    await f.emitKeyboard(prefix + 'Show');
    assert.deepEqual(f.snapshot(), {compose: true});
    await f.state('inactive');
    assert.deepEqual(f.snapshot(), {compose: false});
    await f.state('active');
    assert.deepEqual(f.snapshot(), {compose: true});
    f.setKeyboard(false);
    await f.state('background');
    await f.state('active');
    assert.deepEqual(f.snapshot(), {compose: false});
    assert.deepEqual(f.calls, []);
  });
}
