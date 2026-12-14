// -----------------------------------------------------------------------------
// A client of the web interface of the Verizon Fios gateways, as the Python
// library `quantum-gateway` (MIT, used by Home Assistant) speaks to it. Two
// interfaces exist, and the client finds which one answers:
//
//   - G3100 (Fios Router), always in HTTPS: `GET /loginStatus.cgi` answers
//     JSON `{ islogin, loginToken, token }`. The login posts to `/login.cgi`
//     `luci_username` = SHA-512(MD5("admin")) and `luci_password` =
//     SHA-512(MD5(password)) (older firmware) or SHA-512(loginToken +
//     SHA-512(MD5(password))) with `luci_token` (newer firmware); then
//     `loginStatus.cgi` says `islogin: "1"`. The devices are in the script
//     `/cgi/cgi_owl.js`. The gateway limits the open sessions (403 with
//     `flag: 2`): the session is kept between readings, and closed by
//     `POST /logout.cgi` when the integration stops;
//   - G1100 (Quantum Gateway), in HTTPS or HTTP as configured:
//     `GET /api/login` gives `{ passwordSalt }`, `POST /api/login`
//     `{ "password": SHA-512(password + salt) }` sets the session cookies and
//     the `XSRF-TOKEN` cookie, sent back in the `X-XSRF-TOKEN` header with
//     `GET /api/devices`.
//
// A refused password is never tried again in a loop: one login per reading
// at most, and the hub waits before the next one (src/hub.js). The password,
// its hashes, the tokens and the cookies are never logged.
//
// The network goes through the `request` seam (src/qg/http.js in production,
// an in-memory gateway in the tests).
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { GatewayError, ERROR_KINDS, networkError } from './errors.js';
import { httpRequest } from './http.js';
import { parseG1100Devices, parseG3100Devices, parseLoginStatus } from './parse.js';

export const MODELS = Object.freeze({ G1100: 'G1100', G3100: 'G3100' });

export const PATHS = Object.freeze({
  G1100_LOGIN: '/api/login',
  G1100_DEVICES: '/api/devices',
  G3100_STATUS: '/loginStatus.cgi',
  G3100_LOGIN: '/login.cgi',
  G3100_LOGOUT: '/logout.cgi',
  G3100_DEVICES: '/cgi/cgi_owl.js',
});

// The G3100 has one user, "admin", sent hashed.
const G3100_USER = 'admin';

const hash = (algorithm, text) => createHash(algorithm).update(text, 'utf8').digest('hex');
export const sha512 = (text) => hash('sha512', text);
export const md5 = (text) => hash('md5', text);

/** The password field of the G1100 login. */
export const g1100Proof = (password, salt) => sha512(`${password}${salt}`);
/** A "luci_" field of the older G3100 login. */
export const luciHash = (text) => sha512(md5(text));
/** The password field of the newer G3100 login. */
export const luciProof = (password, loginToken) => sha512(`${loginToken}${luciHash(password)}`);

const formBody = (fields) =>
  Object.entries(fields)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');

const headerList = (value) => (Array.isArray(value) ? value : value ? [value] : []);

const isRedirect = (status) => status >= 300 && status < 400;

export class GatewayClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number|null} [options.port]
   * @param {boolean} [options.secure] https for the G1100 (the G3100 is always https)
   * @param {string} options.password
   * @param {Function} [options.request] network seam (src/qg/http.js)
   * @param {number} [options.timeoutMs]
   */
  constructor({ host, port = null, secure = true, password, request = httpRequest, timeoutMs }) {
    this.host = host;
    this.port = port;
    this.secure = secure;
    this.password = password;
    this.request = request;
    // 8 s, so that a dead gateway (two or three requests) still fits the
    // 60 s of an action.
    this.timeoutMs = timeoutMs ?? 8_000;
    /** MODELS.G1100 or MODELS.G3100, once found. */
    this.model = null;
    /** Cookies of the session, by name. */
    this.cookies = new Map();
    this.xsrf = null;
    /** A login confirmed, until the gateway refuses the session. */
    this.loggedIn = false;
    /** G3100: the token of the session (sent with the logout). */
    this.token = null;
    /** G3100: the login that worked, 'old' or 'new', tried first next time. */
    this.scheme = null;
  }

  origin(secure) {
    const host = this.host.includes(':') ? `[${this.host}]` : this.host;
    return `${secure ? 'https' : 'http'}://${host}${this.port ? `:${this.port}` : ''}`;
  }

  /** The scheme of the model: https for the G3100, the configured one for the G1100. */
  get https() {
    return this.model === MODELS.G3100 ? true : this.secure;
  }

  cookieHeader() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  keepCookies(response) {
    for (const line of headerList(response.headers?.['set-cookie'])) {
      const [pair, ...attributes] = line.split(';');
      const index = pair.indexOf('=');
      if (index <= 0) {
        continue;
      }
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attributes.some((attribute) =>
        /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(attribute),
      );
      if (!value || value === 'deleted' || expired) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  async send(path, { method = 'GET', body, headers = {}, secure = this.https } = {}) {
    const where = `${method} ${path}`;
    let response;
    try {
      response = await this.request(`${this.origin(secure)}${path}`, {
        method,
        body,
        headers: {
          'user-agent': 'Mozilla/5.0 (Gladys Assistant)',
          ...(this.cookies.size ? { cookie: this.cookieHeader() } : {}),
          ...(this.xsrf ? { 'x-xsrf-token': this.xsrf } : {}),
          ...headers,
        },
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      throw networkError(err, where);
    }
    this.keepCookies(response);
    // The G1100 may rotate its XSRF cookie: the header follows it.
    if (this.xsrf && this.cookies.has('XSRF-TOKEN')) {
      this.xsrf = this.cookies.get('XSRF-TOKEN');
    }
    return response;
  }

  /**
   * Which interface answers. The G3100 answers `loginStatus.cgi` in HTTPS
   * with its JSON; anything else (a 404, a page, no HTTPS) is a G1100.
   */
  async detect() {
    if (this.model) {
      return this.model;
    }
    let probeError = null;
    try {
      const response = await this.send(PATHS.G3100_STATUS, { secure: true });
      if (response.status === 200 && parseLoginStatus(response.body)) {
        this.model = MODELS.G3100;
        return this.model;
      }
    } catch (err) {
      probeError = err;
    }
    // A G1100 in HTTPS that does not answer HTTPS is unreachable.
    if (probeError && this.secure) {
      throw probeError;
    }
    const response = await this.send(PATHS.G1100_LOGIN, { secure: this.secure });
    const salt = response.status === 200 ? this.saltOf(response.body) : null;
    if (!salt && !(response.status === 401 || response.status === 403)) {
      throw new GatewayError(
        ERROR_KINDS.NOT_GATEWAY,
        `GET ${PATHS.G1100_LOGIN}: HTTP ${response.status}, no Fios gateway interface`,
      );
    }
    this.model = MODELS.G1100;
    // The cookies of the probes are no session.
    this.reset();
    return this.model;
  }

  saltOf(body) {
    try {
      const salt = JSON.parse(body)?.passwordSalt;
      return typeof salt === 'string' ? salt : null;
    } catch {
      return null;
    }
  }

  /** Forget the session. */
  reset() {
    this.loggedIn = false;
    this.cookies.clear();
    this.xsrf = null;
    this.token = null;
  }

  // --- G1100 -------------------------------------------------------------------

  async loginG1100() {
    this.reset();
    const challenge = await this.send(PATHS.G1100_LOGIN);
    const salt = challenge.status === 200 ? this.saltOf(challenge.body) : null;
    if (salt === null) {
      throw new GatewayError(
        ERROR_KINDS.PROTOCOL,
        `GET ${PATHS.G1100_LOGIN}: HTTP ${challenge.status}, no password salt`,
      );
    }
    const response = await this.send(PATHS.G1100_LOGIN, {
      method: 'POST',
      body: JSON.stringify({ password: g1100Proof(this.password, salt) }),
      headers: { 'content-type': 'application/json' },
    });
    if (response.status === 401 || response.status === 403) {
      throw new GatewayError(ERROR_KINDS.AUTH, 'login refused');
    }
    // As the library: any answer but a refusal, then the device list decides.
    if (response.status < 200 || response.status >= 400) {
      throw new GatewayError(
        ERROR_KINDS.PROTOCOL,
        `POST ${PATHS.G1100_LOGIN}: HTTP ${response.status}`,
      );
    }
    this.xsrf = this.cookies.get('XSRF-TOKEN') ?? null;
    this.loggedIn = true;
  }

  async devicesG1100() {
    let loggedIn = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (!this.loggedIn) {
        await this.loginG1100();
        loggedIn = true;
      }
      const response = await this.send(PATHS.G1100_DEVICES);
      if (response.status === 401 || response.status === 403 || isRedirect(response.status)) {
        if (loggedIn) {
          throw new GatewayError(ERROR_KINDS.AUTH, `GET ${PATHS.G1100_DEVICES}: session refused`);
        }
        this.reset();
        continue;
      }
      if (response.status !== 200) {
        throw new GatewayError(
          ERROR_KINDS.PROTOCOL,
          `GET ${PATHS.G1100_DEVICES}: HTTP ${response.status}`,
        );
      }
      const devices = parseG1100Devices(response.body);
      if (!devices && !loggedIn) {
        // An old session may answer a login page: log in again, once.
        this.reset();
        continue;
      }
      if (!devices) {
        throw new GatewayError(
          ERROR_KINDS.PROTOCOL,
          `GET ${PATHS.G1100_DEVICES}: not a device list`,
        );
      }
      return devices;
    }
    throw new GatewayError(ERROR_KINDS.AUTH, `GET ${PATHS.G1100_DEVICES}: session refused`);
  }

  // --- G3100 -------------------------------------------------------------------

  async statusG3100() {
    const response = await this.send(PATHS.G3100_STATUS);
    const status = response.status === 200 ? parseLoginStatus(response.body) : null;
    if (!status) {
      throw new GatewayError(
        ERROR_KINDS.PROTOCOL,
        `GET ${PATHS.G3100_STATUS}: HTTP ${response.status}, unexpected answer`,
      );
    }
    if (status.loggedIn) {
      this.token = status.token;
    }
    return status;
  }

  /** One login form; true when the gateway then says the session is open. */
  async postG3100(scheme, loginToken) {
    const fields =
      scheme === 'new'
        ? {
            luci_username: luciHash(G3100_USER),
            luci_password: luciProof(this.password, loginToken ?? ''),
            luci_token: loginToken ?? '',
          }
        : {
            luci_username: luciHash(G3100_USER),
            luci_password: luciHash(this.password),
          };
    const response = await this.send(PATHS.G3100_LOGIN, {
      method: 'POST',
      body: formBody(fields),
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    });
    if (response.status === 403) {
      let data = null;
      try {
        data = JSON.parse(response.body);
      } catch {
        // not JSON: a refused password
      }
      if (data && Number(data.flag) === 2) {
        throw new GatewayError(
          ERROR_KINDS.SESSIONS,
          `login refused: session limit reached (${Number(data.maxsession) || '?'} sessions)`,
        );
      }
      return false;
    }
    if (response.status !== 200 && !isRedirect(response.status)) {
      if (response.status === 401) {
        return false;
      }
      throw new GatewayError(
        ERROR_KINDS.PROTOCOL,
        `POST ${PATHS.G3100_LOGIN}: HTTP ${response.status}`,
      );
    }
    return (await this.statusG3100()).loggedIn;
  }

  async loginG3100() {
    const status = await this.statusG3100();
    if (status.loggedIn) {
      this.loggedIn = true;
      return;
    }
    // The scheme that worked last time first, then the other one, as the
    // library does (older firmware first).
    const order = this.scheme === 'new' ? ['new', 'old'] : ['old', 'new'];
    let loginToken = status.loginToken;
    for (const scheme of order) {
      if (await this.postG3100(scheme, loginToken)) {
        this.scheme = scheme;
        this.loggedIn = true;
        return;
      }
      // A failed form may consume the login token: read a fresh one.
      loginToken = (await this.statusG3100()).loginToken ?? loginToken;
    }
    this.reset();
    throw new GatewayError(ERROR_KINDS.AUTH, 'login refused');
  }

  async devicesG3100() {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt > 0 || !this.loggedIn) {
        await this.loginG3100();
      }
      const response = await this.send(PATHS.G3100_DEVICES);
      if (response.status === 200) {
        const devices = parseG3100Devices(response.body);
        if (devices) {
          return devices;
        }
      } else if (
        response.status !== 401 &&
        response.status !== 403 &&
        !isRedirect(response.status)
      ) {
        throw new GatewayError(
          ERROR_KINDS.PROTOCOL,
          `GET ${PATHS.G3100_DEVICES}: HTTP ${response.status}`,
        );
      }
      // No list: the session is over (login page, refusal), or the script
      // changed. A logged-in session that still has no list is the latter.
      if (attempt > 0 && (await this.statusG3100()).loggedIn) {
        throw new GatewayError(ERROR_KINDS.PROTOCOL, `GET ${PATHS.G3100_DEVICES}: no device list`);
      }
    }
    throw new GatewayError(ERROR_KINDS.AUTH, `GET ${PATHS.G3100_DEVICES}: session refused`);
  }

  // --- Both --------------------------------------------------------------------

  /**
   * The devices the gateway knows, active or not. Throws a GatewayError.
   * @returns {Promise<Array<{ mac: string, name: string|null, ip: string|null, active: boolean }>>}
   */
  async devices() {
    const model = await this.detect();
    return model === MODELS.G3100 ? this.devicesG3100() : this.devicesG1100();
  }

  /** Close the G3100 session (best effort: the gateway limits the sessions). */
  async logout() {
    if (this.model !== MODELS.G3100 || !this.loggedIn) {
      return;
    }
    try {
      // The session token may have changed since the login.
      await this.statusG3100().catch(() => {});
      await this.send(PATHS.G3100_LOGOUT, {
        method: 'POST',
        body: formBody({ token: this.token ?? '' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      });
    } catch {
      // The gateway is gone: its session will expire on its own.
    }
    this.reset();
  }
}
