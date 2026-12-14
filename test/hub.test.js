// -----------------------------------------------------------------------------
// The hub against the fake gateway and the SDK's fake Gladys: presence with
// its departure delay, the scene events, outages, a refused password, the
// G3100 session closed at the end, the devices to follow, the scene action
// and "Test the connection", each in green or in red.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeGateway,
  PASSWORD,
  baseConfig,
  createAll,
  createWorld,
  ids,
  later,
} from './helpers/world.js';

const PHONE = 'aa:bb:cc:dd:ee:02';
const LAPTOP = 'aa:bb:cc:dd:ee:03';

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const events = (w, key) => w.fake.sceneEvents.filter((event) => event.key === key);

for (const model of ['G1100', 'G3100']) {
  test(`${model}: presence away only after the departure delay, back at once, with events`, async (t) => {
    const w = await world(t, { config: baseConfig({ away_delay: 5 }), deviceOptions: { model } });
    await createAll(w);
    const presence = ids(w.gladys).client(PHONE).feature('presence');
    assert.equal(w.fake.lastState(presence), 1);
    assert.equal(w.fake.lastState(ids(w.gladys).client(LAPTOP).feature('presence')), undefined);
    w.gateway.setConnected(PHONE, false);
    await later(w, 3);
    assert.equal(w.fake.lastState(presence), 1, 'still present within the delay');
    await later(w, 3);
    assert.equal(w.fake.lastState(presence), 0);
    assert.deepEqual(events(w, 'device_left')[0].data, {
      device: ids(w.gladys).client(PHONE).device,
      name: 'Phone-Anna',
      mac: PHONE,
      ip: '192.0.2.22',
    });
    w.gateway.setConnected(PHONE, true);
    await later(w, 1);
    assert.equal(w.fake.lastState(presence), 1);
    assert.equal(events(w, 'device_arrived').length, 1);
  });
}

test('a device never seen since the start becomes away after the delay', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 2 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(LAPTOP).feature('presence');
  await later(w, 3);
  assert.equal(w.fake.lastState(presence), 0);
  assert.equal(events(w, 'device_left').length, 0, 'its first state is no departure');
});

test('an outage of the gateway sends nobody away, and the delay restarts after it', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 2 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(PHONE).feature('presence');
  w.gateway.offline = true;
  await later(w, 10);
  assert.equal(w.fake.lastState(presence), 1);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  assert.match(w.fake.connectionStatus.message.fr, /ne répond pas/);
  w.gateway.offline = false;
  w.gateway.setConnected(PHONE, false);
  await later(w, 1);
  assert.equal(w.fake.lastState(presence), 1, 'the list fills up again first');
  assert.equal(w.fake.transports.at(-1).transport, 'local');
  await later(w, 2);
  assert.equal(w.fake.lastState(presence), 0);
  assert.equal(events(w, 'device_left').length, 1);
});

test('a new device on the network fires one event, never at the start', async (t) => {
  const w = await world(t);
  assert.equal(events(w, 'new_device').length, 0);
  w.gateway.setConnected('aa:bb:cc:dd:ee:99', true, { name: 'Guest-Phone', ip: '192.0.2.99' });
  await later(w, 1);
  await later(w, 1);
  assert.deepEqual(
    events(w, 'new_device').map((event) => event.data),
    [{ name: 'Guest-Phone', mac: 'aa:bb:cc:dd:ee:99', ip: '192.0.2.99' }],
  );
});

test('a refused password: status in red, retried after the delay, not at every reading', async (t) => {
  const gateway = new FakeGateway({ password: 'another' });
  const w = await world(t, { device: gateway });
  assert.equal(gateway.logins, 1);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /mot de passe refusé/i);
  for (let i = 0; i < 10; i += 1) {
    await later(w, 1);
  }
  assert.equal(gateway.logins, 1, 'no login for 30 minutes');
  await later(w, 25);
  assert.equal(gateway.logins, 2);
  // Saving the configuration tries at once.
  gateway.password = PASSWORD;
  await w.fake.configUpdated(baseConfig({ language: 'fr' }));
  assert.equal(gateway.logins, 3);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('G3100 with all its sessions taken: said in the status', async (t) => {
  const gateway = new FakeGateway({ model: 'G3100', password: PASSWORD, maxSessions: 1 });
  gateway.sessions.set('browser', { token: 'x' });
  const w = await world(t, { device: gateway });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /too many sessions/i);
});

test('G3100: the session is closed when the integration stops or changes password', async () => {
  const gateway = new FakeGateway({ model: 'G3100', password: PASSWORD });
  const w = await createWorld({ device: gateway });
  assert.equal(gateway.sessions.size, 1);
  await w.fake.configUpdated(baseConfig({ password: `${PASSWORD}2` }));
  assert.equal(gateway.logouts, 1);
  gateway.password = `${PASSWORD}2`;
  await w.fake.configUpdated(baseConfig({ password: `${PASSWORD}2`, language: 'de' }));
  await w.hub.freshReading();
  assert.equal(gateway.sessions.size, 1);
  await w.app.stop();
  assert.equal(gateway.sessions.size, 0);
});

test('no password: nothing is read, the status says what to do', async (t) => {
  const w = await world(t, { config: baseConfig({ password: '' }) });
  assert.equal(w.gateway.calls.length, 0);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /Enter the admin password/);
});

test('HTTP gateway with HTTPS on: the status says it does not answer', async (t) => {
  const w = await world(t, {
    deviceOptions: { schemes: ['http'] },
    config: baseConfig({ use_https: true }),
  });
  assert.equal(w.fake.connectionStatus.connected, false);
  await w.fake.configUpdated(baseConfig({ use_https: false }));
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('a device added later receives its state at once (onDeviceCreated)', async (t) => {
  const w = await world(t);
  const phone = w.fake.discoveredDevices.find((device) => device.name === 'Phone-Anna');
  await w.fake.deviceCreated(phone);
  assert.equal(w.fake.lastState(phone.features[0].external_id), 1);
  const gateway = w.fake.discoveredDevices[0];
  await w.fake.deviceCreated(gateway);
  assert.equal(w.fake.lastState(ids(w.gladys).gateway().feature('connected_devices')), 3);
});

test('devices to follow: only they are offered, with the ones already added', async (t) => {
  const w = await world(t, {
    config: baseConfig({ tracked_devices: `${PHONE}, AA-BB-CC-DD-EE-77` }),
  });
  const macs = () => w.fake.discoveredDevices.slice(1).map((device) => device.params[0].value);
  assert.deepEqual(macs(), [PHONE, 'aa:bb:cc:dd:ee:77']);
  // Not listed yet by the gateway: offered under its MAC.
  assert.equal(w.fake.discoveredDevices[2].name, 'Device aa:bb:cc:dd:ee:77');
  await w.fake.deviceCreated(w.fake.discoveredDevices[1]);
  await w.fake.configUpdated(baseConfig({ tracked_devices: LAPTOP }));
  assert.deepEqual(macs(), [LAPTOP, PHONE]);
});

test('without devices to follow, every listed device is offered', async (t) => {
  const w = await world(t);
  assert.equal(w.fake.discoveredDevices.length, 5);
  assert.equal(w.fake.discoveredDevices[0].name, 'Verizon Quantum Gateway');
});

test('scene action "read_gateway": the values in green, a gateway down in red', async (t) => {
  const w = await world(t);
  const ack = await w.fake.sceneAction('read_gateway', {});
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, { connected_devices: 3, known_devices: 4 });
  w.gateway.offline = true;
  const failed = await w.fake.sceneAction('read_gateway', {});
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /ne répond pas/);
});

test('"Test the connection": a report in four languages, or the reason in red', async (t) => {
  const w = await world(t, {
    deviceOptions: { model: 'G3100' },
    config: baseConfig({ tracked_devices: `${PHONE} aa:bb:cc:dd:ee:77` }),
  });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.message.en.split('\n'), [
    'Connected to the Verizon Fios Router (G3100, HTTPS).',
    'Devices: 3 connected, 4 known.',
    'Devices to follow found: 1/2.',
  ]);
  assert.deepEqual(Object.keys(ack.data.message), ['en', 'fr', 'de', 'es']);
  w.gateway.password = 'changed';
  w.gateway.expireSessions();
  const failed = await w.fake.action('test_connection', {});
  assert.equal(failed.success, false);
  assert.match(failed.error.en, /password refused/i);
});

test('"Test the connection" without password fails in red', async (t) => {
  const w = await world(t, { config: baseConfig({ password: '' }) });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /mot de passe admin/);
});

test('a scan publishes the devices again; an unchanged list is not republished', async (t) => {
  const w = await world(t);
  const published = () => w.fake.requests.filter((r) => /discover/.test(r.path)).length;
  const before = published();
  await later(w, 1);
  assert.equal(published(), before);
  await w.fake.scanRequest();
  assert.equal(published(), before + 1);
});

test('another address forgets the gateway read before', async (t) => {
  const w = await world(t);
  await w.fake.configUpdated(baseConfig({ host: '192.0.2.250' }));
  assert.equal(w.hub.gateway, null);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /does not answer/);
});

test('"read_gateway" honours the delay after a refused password; the test does not', async (t) => {
  const gateway = new FakeGateway({ password: 'another' });
  const w = await world(t, { device: gateway });
  for (let i = 0; i < 3; i += 1) {
    const ack = await w.fake.sceneAction('read_gateway', {});
    assert.equal(ack.success, false);
    assert.match(ack.error.en, /password refused/i);
  }
  assert.equal(gateway.logins, 1, 'no login sent by the scenes');
  await w.fake.action('test_connection', {});
  assert.equal(gateway.logins, 2);
});

test('an unexpected error of a reading shows in the status', async (t) => {
  const w = await world(t);
  t.mock.method(w.hub.client, 'devices', async () => {
    throw new TypeError('boom');
  });
  await later(w, 1);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /unexpected answer/i);
});

test('a present device is republished every two minutes, others on the heartbeat', async (t) => {
  const w = await world(t);
  await createAll(w);
  const count = (id) => w.fake.states.filter((s) => s.device_feature_external_id === id).length;
  const phone = ids(w.gladys).client(PHONE).feature('presence');
  const connected = ids(w.gladys).gateway().feature('connected_devices');
  const [phoneBefore, connectedBefore] = [count(phone), count(connected)];
  await later(w, 1);
  assert.equal(count(phone), phoneBefore, 'unchanged within two minutes');
  await later(w, 1);
  assert.equal(count(phone), phoneBefore + 1);
  assert.equal(count(connected), connectedBefore);
});

test('an empty list after a full one is no reading: nobody leaves', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(PHONE).feature('presence');
  const devices = w.gateway.devices;
  w.gateway.devices = [];
  await later(w, 5);
  assert.equal(w.fake.lastState(presence), 1);
  assert.equal(events(w, 'device_left').length, 0);
  assert.match(w.fake.connectionStatus.message.en, /unexpected answer/i);
  w.gateway.devices = devices;
  await later(w, 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(events(w, 'new_device').length, 0);
});

test('all G3100 sessions taken: no new login for ten minutes', async (t) => {
  const gateway = new FakeGateway({
    model: 'G3100',
    firmware: 'old',
    password: PASSWORD,
    maxSessions: 1,
  });
  gateway.sessions.set('browser', { token: 'x' });
  const w = await world(t, { device: gateway });
  const logins = gateway.logins;
  await later(w, 5);
  assert.equal(gateway.logins, logins);
  gateway.sessions.clear();
  await later(w, 6);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('two quick configurations: one G3100 session left, the old one closed', async () => {
  const gateway = new FakeGateway({ model: 'G3100', password: PASSWORD });
  const w = await createWorld({ device: gateway });
  await Promise.all([
    w.fake.configUpdated(baseConfig({ language: 'de' })),
    w.fake.configUpdated(baseConfig({ host: `${'192.0.2.1'}:443` })),
    w.hub.pollAll(),
  ]);
  await w.hub.freshReading();
  assert.equal(gateway.sessions.size, 1);
  await w.app.stop();
  assert.equal(gateway.sessions.size, 0);
});
