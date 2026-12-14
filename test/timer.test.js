// -----------------------------------------------------------------------------
// The reading timer of the container. Gladys never polls a device published
// with should_poll: false (and does not reliably poll external devices,
// GladysAssistant/Gladys#3198): the gateway must be read by the hub's own
// timer, with no onPoll at all.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PATHS } from '../src/qg/client.js';
import { baseConfig, createAll, createClock, createWorld, ids } from './helpers/world.js';

const settle = async () => {
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const readings = (gateway) => gateway.calls.filter((c) => c.path === PATHS.G1100_DEVICES).length;

test('the internal timer reads the gateway without any onPoll from Gladys', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = createClock();
  const w = await createWorld({ clock, timers: true, config: baseConfig({ poll_interval: '30' }) });
  t.after(() => w.app.stop());
  const polled = t.mock.method(w.hub, 'pollDevice');
  await createAll(w);
  for (const device of w.fake.discoveredDevices) {
    assert.equal(device.should_poll, false, 'Gladys is not asked to poll');
    assert.equal(device.poll_frequency, undefined);
  }
  const before = readings(w.gateway);
  const count = ids(w.gladys).gateway().feature('connected_devices');
  for (const [mac, expected] of [
    ['02:00:00:00:00:a1', 4],
    ['02:00:00:00:00:a2', 5],
    ['02:00:00:00:00:a3', 6],
  ]) {
    w.gateway.setConnected(mac, true);
    clock.advance(30_000);
    t.mock.timers.tick(30_000);
    await settle();
    assert.equal(w.fake.lastState(count), expected);
  }
  assert.equal(readings(w.gateway) - before, 3, 'one reading per interval');
  assert.equal(polled.mock.callCount(), 0, 'no onPoll involved');
});

test('onPoll stays a harmless fallback: one shared reading', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  const before = readings(w.gateway);
  const [gateway] = w.fake.discoveredDevices;
  const acks = await Promise.all([w.fake.poll(gateway), w.fake.poll(gateway)]);
  assert.ok(acks.every((ack) => ack.success));
  assert.equal(readings(w.gateway) - before, 1);
});

test('the timer stops with the integration', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = await createWorld({ timers: true });
  await w.app.stop();
  const before = w.gateway.calls.length;
  t.mock.timers.tick(10 * 60_000);
  await settle();
  assert.equal(w.gateway.calls.length, before);
});
