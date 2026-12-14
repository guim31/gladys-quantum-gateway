// -----------------------------------------------------------------------------
// Normalization of the configuration: whatever Gladys sends, the rest of the
// code gets usable values.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseAddress, parseMacList } from '../src/config.js';

test('defaults: the address of the Fios gateways, HTTPS, one minute, five minutes, French', () => {
  assert.deepEqual(normalizeConfig({}), {
    host: '192.168.1.1',
    port: null,
    secure: true,
    invalidHost: false,
    password: '',
    pollIntervalMs: 60_000,
    awayDelayMs: 5 * 60_000,
    tracked: [],
    language: 'fr',
  });
  assert.deepEqual(normalizeConfig(null), normalizeConfig({}));
  assert.equal(DEFAULT_CONFIG.language, 'fr');
});

test('addresses: bare, with port, copied from the browser; credentials refused', () => {
  assert.deepEqual(parseAddress('192.0.2.1'), { host: '192.0.2.1', port: null, scheme: null });
  assert.deepEqual(parseAddress(' 192.0.2.1:8443 '), {
    host: '192.0.2.1',
    port: 8443,
    scheme: null,
  });
  assert.deepEqual(parseAddress('http://192.0.2.1/#/login'), {
    host: '192.0.2.1',
    port: null,
    scheme: 'http',
  });
  assert.equal(parseAddress('http://admin:pw@192.0.2.1'), null);
  assert.equal(parseAddress('ftp://192.0.2.1'), null);
  assert.equal(parseAddress(''), null);
  assert.equal(normalizeConfig({ host: 'http://a:b@192.0.2.1' }).invalidHost, true);
  assert.equal(normalizeConfig({ host: '   ' }).host, '192.168.1.1');
});

test('HTTPS: the setting, unless the address says the scheme', () => {
  assert.equal(normalizeConfig({ use_https: false }).secure, false);
  assert.equal(normalizeConfig({ use_https: 'false' }).secure, false);
  assert.equal(normalizeConfig({ use_https: true }).secure, true);
  assert.equal(normalizeConfig({ host: 'http://192.0.2.1', use_https: true }).secure, false);
  assert.equal(normalizeConfig({ host: 'https://192.0.2.1', use_https: false }).secure, true);
});

test('devices to follow: any separator, any MAC notation, junk ignored', () => {
  assert.deepEqual(
    parseMacList('AA-BB-CC-DD-EE-01, aa:bb:cc:dd:ee:02;\nnot-a-mac aa:bb:cc:dd:ee:01'),
    ['aa:bb:cc:dd:ee:01', 'aa:bb:cc:dd:ee:02'],
  );
  assert.deepEqual(parseMacList(undefined), []);
  assert.deepEqual(normalizeConfig({ tracked_devices: 'aa:bb:cc:dd:ee:03' }).tracked, [
    'aa:bb:cc:dd:ee:03',
  ]);
});

test('values: interval from the list, delay bounded, password as typed', () => {
  const config = normalizeConfig({
    poll_interval: 300,
    away_delay: '2,6',
    password: ' pw ',
    language: 'es',
  });
  assert.equal(config.pollIntervalMs, 300_000);
  assert.equal(config.awayDelayMs, 3 * 60_000);
  assert.equal(config.password, ' pw ');
  assert.equal(config.language, 'es');
  assert.equal(normalizeConfig({ poll_interval: '5' }).pollIntervalMs, 60_000);
  assert.equal(normalizeConfig({ away_delay: 500 }).awayDelayMs, 60 * 60_000);
  assert.equal(normalizeConfig({ away_delay: -1 }).awayDelayMs, 5 * 60_000);
  assert.equal(normalizeConfig({ language: 'it' }).language, 'fr');
});
