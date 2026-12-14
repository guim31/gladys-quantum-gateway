// -----------------------------------------------------------------------------
// An in-memory Verizon Fios gateway, faithful to the two web interfaces as the
// Python library `quantum-gateway` (MIT, used by Home Assistant) speaks to
// them and tests them:
//
//   - G1100 (Quantum Gateway): `GET /api/login` gives the password salt,
//     `POST /api/login` checks SHA-512(password + salt) and sets the session
//     and `XSRF-TOKEN` cookies; `GET /api/devices` wants both (the token in
//     the `X-XSRF-TOKEN` header), else 401. No `/loginStatus.cgi` (404).
//   - G3100 (Fios Router), HTTPS only: `GET /loginStatus.cgi` gives
//     `islogin` and a one-time `loginToken`; `POST /login.cgi` checks
//     `luci_username` = SHA-512(MD5("admin")) and `luci_password`, either
//     SHA-512(MD5(password)) (older firmware) or SHA-512(loginToken +
//     SHA-512(MD5(password))) with `luci_token` (newer firmware); 403 `{}`
//     on a wrong password, 403 `{ flag: 2, maxsession }` when the sessions
//     are all taken; `GET /cgi/cgi_owl.js` gives the script with the known
//     devices; `POST /logout.cgi` closes the session.
//
// It can be cut off, expire its sessions, and counts the logins. `handle()`
// is also served over real HTTP by the Docker check of the integration (see
// the pull request), hence no dependency on node:test here.
// -----------------------------------------------------------------------------

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PATHS, g1100Proof, luciHash, luciProof } from '../../src/qg/client.js';

export const fixture = (name) =>
  readFileSync(new URL(`../fixtures/qg/${name}`, import.meta.url), 'utf8');

const hex = (bytes = 16) => randomBytes(bytes).toString('hex');

export const DEFAULT_DEVICES = [
  { mac: 'aa:bb:cc:dd:ee:01', name: 'Living-room-TV', ip: '192.0.2.21', active: true },
  { mac: 'aa:bb:cc:dd:ee:02', name: 'Phone-Anna', ip: '192.0.2.22', active: true },
  { mac: 'aa:bb:cc:dd:ee:03', name: 'Laptop-Ben', ip: '192.0.2.23', active: false },
  { mac: 'aa:bb:cc:dd:ee:04', name: null, ip: null, active: true },
];

const json = (status, data, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(data),
});

const html = (status, body = '<html><body>Not Found</body></html>', headers = {}) => ({
  status,
  headers: { 'content-type': 'text/html', ...headers },
  body,
});

function cookiesOf(headers = {}) {
  const map = new Map();
  for (const part of String(headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) {
      map.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
    }
  }
  return map;
}

const formOf = (body) => Object.fromEntries(new URLSearchParams(String(body ?? '')));

export class FakeGateway {
  /**
   * @param {object} options
   * @param {'G1100'|'G3100'} [options.model]
   * @param {string} options.password
   * @param {'old'|'new'} [options.firmware] G3100 login scheme
   * @param {Array<'http'|'https'>} [options.schemes] G1100: the schemes it serves
   * @param {number} [options.maxSessions] G3100
   * @param {Array} [options.devices]
   */
  constructor({
    model = 'G1100',
    password,
    firmware = 'new',
    schemes = ['https', 'http'],
    maxSessions = 4,
    devices = DEFAULT_DEVICES,
  }) {
    this.model = model;
    this.password = password;
    this.firmware = firmware;
    this.schemes = model === 'G3100' ? ['https'] : schemes;
    this.maxSessions = maxSessions;
    this.devices = devices.map((device) => ({ ...device }));
    this.salt = hex(8);
    this.loginToken = hex();
    /** Open sessions: cookie value → { xsrf, token }. */
    this.sessions = new Map();
    this.offline = false;
    this.logins = 0;
    this.logouts = 0;
    /** Every request: { method, path, scheme, headers, body }. */
    this.calls = [];
  }

  setConnected(mac, active, extra = {}) {
    const device = this.devices.find((item) => item.mac === mac);
    if (device) {
      Object.assign(device, { active }, extra);
    } else {
      this.devices.push({ mac, name: null, ip: null, active, ...extra });
    }
  }

  expireSessions() {
    this.sessions.clear();
  }

  // --- G1100 -----------------------------------------------------------------

  g1100(method, path, headers, body) {
    if (path === PATHS.G1100_LOGIN && method === 'GET') {
      return json(200, { passwordSalt: this.salt });
    }
    if (path === PATHS.G1100_LOGIN && method === 'POST') {
      this.logins += 1;
      let proof = null;
      try {
        proof = JSON.parse(body).password;
      } catch {
        // not JSON
      }
      const xsrf = hex();
      if (proof !== g1100Proof(this.password, this.salt)) {
        // The library test: 401, with an XSRF-TOKEN cookie all the same.
        return json(
          401,
          { error: 'invalid password' },
          { 'set-cookie': [`XSRF-TOKEN=${xsrf}; Path=/`] },
        );
      }
      const session = hex();
      this.sessions.set(session, { xsrf });
      return json(
        200,
        {},
        {
          'set-cookie': [`Session=${session}; Path=/; HttpOnly`, `XSRF-TOKEN=${xsrf}; Path=/`],
        },
      );
    }
    if (path === PATHS.G1100_DEVICES && method === 'GET') {
      const session = this.sessions.get(cookiesOf(headers).get('Session'));
      if (!session || headers['x-xsrf-token'] !== session.xsrf) {
        return json(401, { error: 'unauthorized' });
      }
      return json(
        200,
        this.devices.map((device) => ({
          mac: device.mac,
          name: device.name ?? '',
          ...(device.ip ? { ip: device.ip } : {}),
          status: device.active,
          connectionType: 'Wireless',
        })),
      );
    }
    return html(404);
  }

  // --- G3100 -----------------------------------------------------------------

  g3100Session(headers) {
    return this.sessions.get(cookiesOf(headers).get('sysauth')) ?? null;
  }

  g3100(method, path, headers, body) {
    if (path === PATHS.G3100_STATUS && method === 'GET') {
      const session = this.g3100Session(headers);
      return json(
        200,
        session
          ? { islogin: '1', token: session.token, loginToken: this.loginToken }
          : { islogin: '0', loginToken: this.loginToken },
      );
    }
    if (path === PATHS.G3100_LOGIN && method === 'POST') {
      this.logins += 1;
      const form = formOf(body);
      const token = this.loginToken;
      // Every attempt consumes the login token.
      this.loginToken = hex();
      const expected =
        this.firmware === 'new'
          ? form.luci_token === token && form.luci_password === luciProof(this.password, token)
          : form.luci_password === luciHash(this.password);
      if (form.luci_username !== luciHash('admin') || !expected) {
        return json(403, {});
      }
      if (this.sessions.size >= this.maxSessions) {
        return json(403, { flag: 2, maxsession: this.maxSessions });
      }
      const session = hex();
      this.sessions.set(session, { token: hex() });
      return json(200, {}, { 'set-cookie': [`sysauth=${session}; Path=/; HttpOnly; Secure`] });
    }
    if (path === PATHS.G3100_DEVICES && method === 'GET') {
      if (!this.g3100Session(headers)) {
        return html(302, '', { location: '/login.html' });
      }
      return {
        status: 200,
        headers: { 'content-type': 'application/javascript' },
        body: this.script(),
      };
    }
    if (path === PATHS.G3100_LOGOUT && method === 'POST') {
      const id = cookiesOf(headers).get('sysauth');
      if (this.sessions.delete(id)) {
        this.logouts += 1;
      }
      return json(200, {}, { 'set-cookie': ['sysauth=deleted; Path=/; Max-Age=0'] });
    }
    return html(404);
  }

  /** The script of /cgi/cgi_owl.js, in the layout of the fixture. */
  script() {
    const known = this.devices.map((device) =>
      [
        `"mac": "${device.mac}"`,
        `"hostname": "${device.name ?? 'unknown'}"`,
        ...(device.ip ? [`"ip": "${device.ip}"`] : []),
        `"activity": ${device.active ? 1 : 0}`,
      ].join(', '),
    );
    return [
      "addROD('owl_info', { 'model': 'G3100', 'uptime': 864000 });",
      `addROD("known_device_list", { "known_devices": [ ${known.map((d) => `{ ${d} }`).join(', ')} ] });`,
      "addROD('guest_info', { 'enable': 0 });",
      '',
    ].join('\n');
  }

  /**
   * @param {string} url
   * @param {object} options { method, headers, body }
   */
  async handle(url, { method = 'GET', headers = {}, body } = {}) {
    const target = new URL(url);
    const scheme = target.protocol.slice(0, -1);
    const path = target.pathname;
    this.calls.push({ method, path, scheme, headers, body });
    if (this.offline || !this.schemes.includes(scheme)) {
      const error = new Error(`connect ECONNREFUSED ${target.hostname}`);
      error.code = 'ECONNREFUSED';
      throw error;
    }
    return this.model === 'G3100'
      ? this.g3100(method, path, headers, body)
      : this.g1100(method, path, headers, body);
  }
}

/** A network of fake gateways, by host: the `request` seam of the client. */
export function createNetwork(gateways) {
  return {
    gateways,
    async request(url, options = {}) {
      const { hostname } = new URL(url);
      const gateway = gateways[hostname];
      if (!gateway) {
        const error = new Error(`connect EHOSTUNREACH ${hostname}`);
        error.code = 'EHOSTUNREACH';
        throw error;
      }
      return gateway.handle(url, options);
    },
  };
}
