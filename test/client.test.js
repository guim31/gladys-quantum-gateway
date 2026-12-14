// -----------------------------------------------------------------------------
// The client of the Fios web interfaces against the fake gateway: the model
// detection, the G1100 salted login with its XSRF token, the two G3100 login
// schemes with their one-time token, the session kept and renewed, the
// session limit, the logout, the errors sorted into kinds, and never a secret
// in an error message. The parsers against the fixtures.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GatewayClient,
  MODELS,
  PATHS,
  g1100Proof,
  luciHash,
  luciProof,
  md5,
  sha512,
} from '../src/qg/client.js';
import { GatewayError, ERROR_KINDS } from '../src/qg/errors.js';
import {
  normalizeMac,
  parseG1100Devices,
  parseG3100Devices,
  parseLoginStatus,
} from '../src/qg/parse.js';
import { FakeGateway, createNetwork, fixture } from './helpers/fakeGateway.js';

const HOST = '192.0.2.1';
const PASSWORD = 'pa ss&wörd=1';

function setup(options = {}, clientOptions = {}) {
  const gateway = new FakeGateway({ password: PASSWORD, ...options });
  const network = createNetwork({ [HOST]: gateway });
  const client = new GatewayClient({
    host: HOST,
    password: PASSWORD,
    request: network.request,
    ...clientOptions,
  });
  return { gateway, client, network };
}

const failure = async (promise) => {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof GatewayError, err.stack);
    return err;
  }
  assert.fail('no error');
};

const ACTIVE = ['aa:bb:cc:dd:ee:01', 'aa:bb:cc:dd:ee:02', 'aa:bb:cc:dd:ee:04'];
const activeMacs = (devices) =>
  devices
    .filter((device) => device.active)
    .map((device) => device.mac)
    .sort();

test('hashes: the values of the Python library', () => {
  // SHA-512(password + salt), as Gateway1100.check_auth.
  assert.equal(g1100Proof('correct', 'TEST_SALT'), sha512('correctTEST_SALT'));
  // SHA-512(MD5(text)) in hex, as _encode_luci_string.
  assert.equal(md5('admin'), '21232f297a57a5a743894a0e4a801fc3');
  assert.equal(luciHash('admin'), sha512('21232f297a57a5a743894a0e4a801fc3'));
  // SHA-512(token + SHA-512(MD5(password))), as _encode_luci_password.
  assert.equal(luciProof('pw', 'tok'), sha512(`tok${luciHash('pw')}`));
});

test('G1100 in HTTPS: detected, salted login, XSRF token, devices read', async () => {
  const { gateway, client } = setup();
  const devices = await client.devices();
  assert.equal(client.model, MODELS.G1100);
  assert.deepEqual(activeMacs(devices), ACTIVE);
  assert.equal(devices.length, 4);
  assert.deepEqual(
    devices.find((device) => device.mac === 'aa:bb:cc:dd:ee:01'),
    { mac: 'aa:bb:cc:dd:ee:01', name: 'Living-room-TV', ip: '192.0.2.21', active: true },
  );
  assert.equal(gateway.logins, 1);
  assert.ok(gateway.calls.every((call) => call.scheme === 'https'));
  const read = gateway.calls.findLast((call) => call.path === PATHS.G1100_DEVICES);
  assert.ok(read.headers['x-xsrf-token']);
  // The session is kept: no second login.
  await client.devices();
  assert.equal(gateway.logins, 1);
});

test('G1100 in HTTP only, when HTTPS is off', async () => {
  const { gateway, client } = setup({ schemes: ['http'] }, { secure: false });
  assert.deepEqual(activeMacs(await client.devices()), ACTIVE);
  assert.equal(client.model, MODELS.G1100);
  assert.ok(gateway.calls.some((call) => call.scheme === 'http'));
});

test('G1100 in HTTP only, HTTPS on: unreachable, said clearly', async () => {
  const { client } = setup({ schemes: ['http'] }, { secure: true });
  const err = await failure(client.devices());
  assert.equal(err.kind, ERROR_KINDS.UNREACHABLE);
});

test('G1100: an expired session logs in again, once', async () => {
  const { gateway, client } = setup();
  await client.devices();
  gateway.expireSessions();
  assert.deepEqual(activeMacs(await client.devices()), ACTIVE);
  assert.equal(gateway.logins, 2);
});

test('G1100: a wrong password is an auth error, one login per call', async () => {
  const { gateway, client } = setup({}, { password: 'wrong' });
  const err = await failure(client.devices());
  assert.equal(err.kind, ERROR_KINDS.AUTH);
  assert.equal(gateway.logins, 1);
});

for (const firmware of ['old', 'new']) {
  test(`G3100 (${firmware} firmware): detected, login, devices read, logout`, async () => {
    const { gateway, client } = setup({ model: 'G3100', firmware }, { secure: false });
    const devices = await client.devices();
    assert.equal(client.model, MODELS.G3100);
    assert.equal(client.scheme, firmware);
    assert.deepEqual(activeMacs(devices), ACTIVE);
    assert.ok(
      gateway.calls.every((call) => call.scheme === 'https'),
      'always HTTPS',
    );
    const logins = gateway.logins;
    await client.devices();
    assert.equal(gateway.logins, logins, 'the session is kept');
    await client.logout();
    assert.equal(gateway.logouts, 1);
    assert.equal(gateway.sessions.size, 0);
  });
}

test('G3100: the scheme that worked is tried first next time', async () => {
  const { gateway, client } = setup({ model: 'G3100', firmware: 'new' });
  await client.devices();
  assert.equal(gateway.logins, 2, 'old scheme first, as the library');
  gateway.expireSessions();
  await client.devices();
  assert.equal(gateway.logins, 3, 'then the new one at once');
});

test('G3100: a wrong password is an auth error after both schemes', async () => {
  const { gateway, client } = setup({ model: 'G3100' }, { password: 'wrong' });
  const err = await failure(client.devices());
  assert.equal(err.kind, ERROR_KINDS.AUTH);
  assert.equal(gateway.logins, 2);
});

test('G3100: all sessions taken is its own error', async () => {
  const { gateway, client } = setup({ model: 'G3100', firmware: 'old', maxSessions: 1 });
  gateway.sessions.set('browser', { token: 'other' });
  const err = await failure(client.devices());
  assert.equal(err.kind, ERROR_KINDS.SESSIONS);
  assert.match(err.message, /1 sessions/);
  assert.equal(gateway.logins, 1);
});

test('G3100: an expired session logs in again', async () => {
  const { gateway, client } = setup({ model: 'G3100', firmware: 'old' });
  await client.devices();
  gateway.expireSessions();
  assert.deepEqual(activeMacs(await client.devices()), ACTIVE);
  assert.equal(gateway.logins, 2);
});

test('nothing at the address, a cut-off, something else answering', async () => {
  const nobody = new GatewayClient({
    host: '198.51.100.9',
    password: PASSWORD,
    request: createNetwork({}).request,
  });
  assert.equal((await failure(nobody.devices())).kind, ERROR_KINDS.UNREACHABLE);

  const { gateway, client } = setup();
  await client.devices();
  gateway.offline = true;
  assert.equal((await failure(client.devices())).kind, ERROR_KINDS.UNREACHABLE);

  const other = new GatewayClient({
    host: HOST,
    password: PASSWORD,
    request: async () => ({ status: 404, headers: {}, body: '<html>NAS</html>' }),
  });
  assert.equal((await failure(other.devices())).kind, ERROR_KINDS.NOT_GATEWAY);
});

test('never a secret in an error message', async () => {
  for (const options of [{}, { model: 'G3100' }]) {
    const { client } = setup(options, { password: 'wrong' });
    const err = await failure(client.devices());
    assert.ok(!err.message.includes('wrong'));
    assert.ok(!/[0-9a-f]{32}/.test(err.message), err.message);
  }
});

test('parsers: the fixtures, unknown names dropped, entries without MAC skipped', () => {
  const g3100 = parseG3100Devices(fixture('g3100_cgi_owl.txt'));
  assert.deepEqual(g3100, [
    { mac: 'aa:bb:cc:dd:ee:01', name: 'Living-room-TV', ip: '192.0.2.21', active: true },
    { mac: 'aa:bb:cc:dd:ee:02', name: 'Phone-Anna', ip: '192.0.2.22', active: true },
    { mac: 'aa:bb:cc:dd:ee:03', name: 'Laptop-Ben', ip: '192.0.2.23', active: false },
    { mac: 'aa:bb:cc:dd:ee:04', name: null, ip: null, active: true },
  ]);
  const g1100 = parseG1100Devices(fixture('g1100_devices.json'));
  assert.deepEqual(
    g1100.map((device) => [device.mac, device.name, device.active]),
    [
      ['aa:bb:cc:dd:ee:11', 'Thermostat', true],
      ['aa:bb:cc:dd:ee:12', 'Tablet', true],
      ['aa:bb:cc:dd:ee:13', 'Old-Printer', false],
      ['aa:bb:cc:dd:ee:14', null, true],
    ],
  );
  // The sample of the library's own test.
  assert.deepEqual(
    parseG1100Devices(
      '[{"mac": "00:11:22:33:44:55", "name": "iphone", "status": true}, {"mac": "11:11:11:11:11:11", "name": "disconnected", "status": false}]',
    ).map((device) => device.active),
    [true, false],
  );
  assert.equal(parseG1100Devices('<html>'), null);
  assert.equal(parseG1100Devices('{"a":1}'), null);
  assert.equal(parseG3100Devices("addROD('other', {});"), null);
  assert.equal(
    parseG3100Devices('addROD("known_device_list", { "known_devices": [ { broken'),
    null,
  );
  assert.deepEqual(parseLoginStatus('{"islogin":"1","token":"t"}'), {
    loggedIn: true,
    loginToken: null,
    token: 't',
  });
  assert.equal(parseLoginStatus('<html>'), null);
  assert.equal(normalizeMac('AA-BB-CC-DD-EE-FF'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normalizeMac('xx:xx'), null);
});

test('the script reader never evaluates and ignores __proto__', () => {
  const devices = parseG3100Devices(
    'addROD("known_device_list", { known_devices: [ { "__proto__": { "polluted": 1 }, mac: "aa:bb:cc:dd:ee:09", hostname: "x\\u0041", activity: 1 } ] });',
  );
  assert.deepEqual(devices, [{ mac: 'aa:bb:cc:dd:ee:09', name: 'xA', ip: null, active: true }]);
  assert.equal({}.polluted, undefined);
});
