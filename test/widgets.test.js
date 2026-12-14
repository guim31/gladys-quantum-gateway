// -----------------------------------------------------------------------------
// The dashboard widgets (src/widgets.js): every content passes the SDK
// validator (vocabulary and budget of the core) in every language and state,
// every block hides with its setting, and the presence widget shows the
// names given in Gladys.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { shortDuration } from '../src/widgets.js';
import { baseConfig, createAll, createWorld, later } from './helpers/world.js';

const LANGS = ['en', 'fr', 'de', 'es'];

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, key, { settings = {}, language = 'en' } = {}) {
  const ack = await w.fake.widgetGet(key, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, ack.error);
  const result = ack.data.content;
  assert.deepEqual(validateWidgetContent(result), [], `${key} (${language}) is valid`);
  return result;
}

const types = (result) => result.components.map((component) => component.type);
const rows = (result) =>
  result.components.find((c) => c.type === 'status').items.map((item) => [item.label, item.value]);

test('gateway: devices connected, devices known, state', async (t) => {
  const w = await world(t);
  for (const language of LANGS) {
    assert.deepEqual(types(await content(w, 'gateway', { language })), [
      'value',
      'value',
      'status',
    ]);
  }
  const result = await content(w, 'gateway', { language: 'fr' });
  assert.deepEqual(
    result.components.slice(0, 2).map((c) => [c.label, c.value]),
    [
      ['Connectés', 3],
      ['Connus', 4],
    ],
  );
  assert.deepEqual(rows(result), [['Verizon Quantum Gateway', 'En ligne']]);
  // Once added, the name given in Gladys.
  await createAll(w, (device) => /Gateway/.test(device.name));
  w.gladys.devices[0].name = 'Box Fios';
  assert.deepEqual(rows(await content(w, 'gateway')), [['Box Fios', 'Online']]);
});

test('gateway: the known devices hide with their setting', async (t) => {
  const w = await world(t);
  const result = await content(w, 'gateway', { settings: { show_known: false } });
  assert.deepEqual(types(result), ['value', 'status']);
});

test('gateway: waiting, unreachable, refused password, missing settings', async (t) => {
  const w = await world(t);
  w.gateway.offline = true;
  await later(w, 1);
  const down = await content(w, 'gateway', { language: 'de' });
  assert.deepEqual(types(down), ['text', 'status']);
  assert.equal(down.components[1].items[0].value, 'Nicht erreichbar');

  const refused = await world(t, { deviceOptions: { password: 'other' } });
  assert.match((await content(refused, 'gateway')).components[0].text, /password refused/);

  const unset = await world(t, { config: baseConfig({ password: '' }) });
  assert.match((await content(unset, 'gateway')).components[0].text, /Enter the admin password/);
  assert.match((await content(unset, 'presence')).components[0].text, /Enter the admin password/);

  const pending = await createWorld({ connect: false });
  t.after(() => pending.app.stop());
  assert.equal(pending.hub.gateway, null);
});

test('presence: names given in Gladys, present first, away since, filter', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  assert.match((await content(w, 'presence')).components[0].text, /No device followed/);
  await createAll(w, (device) => /Phone-Anna|Living-room-TV/.test(device.name));
  const phone = w.gladys.devices.find((device) => device.name === 'Phone-Anna');
  phone.name = "Anna's phone";
  w.gateway.setConnected('aa:bb:cc:dd:ee:02', false);
  await later(w, 2);
  await later(w, 60);
  for (const language of LANGS) {
    await content(w, 'presence', { language });
  }
  const all = await content(w, 'presence');
  assert.equal(all.components[0].value, 1);
  assert.deepEqual(
    all.components[1].items.map((item) => [item.label, item.value]),
    [
      ['Living-room-TV', 'Present'],
      ["Anna's phone", 'Away · 1 h'],
    ],
  );
  const present = await content(w, 'presence', { settings: { show: 'present' } });
  assert.deepEqual(
    present.components[1].items.map((item) => item.label),
    ['Living-room-TV'],
  );
});

test('presence: more than ten devices end with a "+n" line', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 12; i += 1) {
    w.gateway.setConnected(`02:00:00:00:01:${String(i).padStart(2, '0')}`, true);
  }
  await w.fake.scanRequest();
  await createAll(w);
  const result = await content(w, 'presence');
  assert.equal(result.components.at(-1).text, '+6 more devices');
});

test('widget buttons do not exist: an action is refused', async (t) => {
  const w = await world(t);
  const ack = await w.fake.widgetAction('gateway', 'reboot', {});
  assert.equal(ack.success, false);
});

test('short durations', () => {
  assert.equal(shortDuration(59, 'en'), '0 min');
  assert.equal(shortDuration(3 * 3600, 'fr'), '3 h');
  assert.equal(shortDuration(2 * 86_400, 'de'), '2 T');
  assert.equal(shortDuration(26 * 3600, 'fr'), '1 j 2 h');
});
