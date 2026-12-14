// -----------------------------------------------------------------------------
// What the two web interfaces of the Verizon Fios gateways say, as plain
// values. Each parser returns the devices it can read and skips the entries
// without a MAC address: a firmware that renames a field loses that value,
// never fakes it.
//
//   - G1100 (Quantum Gateway) and the gateways with the same interface:
//     `GET /api/devices` answers a JSON array,
//     `[{ "mac": "...", "name": "...", "status": true, ... }]`;
//   - G3100 (Fios Router): `GET /cgi/cgi_owl.js` answers a script whose line
//     `addROD("known_device_list", { "known_devices": [ { "mac": "...",
//     "hostname": "...", "activity": 1 } ] });` lists the known devices.
//
// The field names follow the Python library `quantum-gateway` (MIT), used by
// the Home Assistant integration `quantum_gateway`. The IP address is read
// under the names the interfaces are known to use, when present.
// -----------------------------------------------------------------------------

const MAC =
  /^([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})$/i;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const MAX_NAME = 60;

/** "AA-BB-CC-DD-EE-01" → "aa:bb:cc:dd:ee:01"; null when it is no MAC address. */
export function normalizeMac(value) {
  const match = MAC.exec(String(value ?? '').trim());
  return match ? match.slice(1).join(':').toLowerCase() : null;
}

const isIpv4 = (value) => {
  const match = IPV4.exec(value);
  return Boolean(match) && match.slice(1).every((part) => Number(part) <= 255);
};

const IP_KEYS = ['ip', 'ipAddress', 'ipv4Address', 'ipv4', 'IPAddress', 'ip_address'];

function ipOf(entry) {
  for (const key of IP_KEYS) {
    const value = typeof entry[key] === 'string' ? entry[key].trim() : '';
    if (isIpv4(value)) {
      return value;
    }
  }
  return null;
}

function nameOf(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  // The interfaces write an unknown name as "unknown", "*" or the MAC itself.
  if (!text || text === '*' || /^unknown$/i.test(text) || normalizeMac(text)) {
    return null;
  }
  return text.slice(0, MAX_NAME);
}

/** true for the "connected" values the interfaces use (true, 1, "1", "true"). */
const active = (value) => value === true || value === 1 || value === '1' || value === 'true';

/**
 * Every device the gateway knows, deduplicated by MAC address, an active entry
 * winning over an inactive one.
 * @returns {Array<{ mac: string, name: string|null, ip: string|null, active: boolean }>}
 */
function collect(entries, nameKey, activeKey) {
  const byMac = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const mac = normalizeMac(entry.mac);
    if (!mac) {
      continue;
    }
    const device = {
      mac,
      name: nameOf(entry[nameKey]),
      ip: ipOf(entry),
      active: active(entry[activeKey]),
    };
    const known = byMac.get(mac);
    if (!known || (!known.active && device.active)) {
      byMac.set(mac, {
        ...device,
        name: device.name ?? known?.name ?? null,
        ip: device.ip ?? known?.ip ?? null,
      });
    }
  }
  return [...byMac.values()];
}

/**
 * The answer of `GET /api/devices` (G1100).
 * @param {string} body
 * @returns {Array<object>|null} null when it is not the expected JSON array
 */
export function parseG1100Devices(body) {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) {
    return null;
  }
  return collect(data, 'name', 'status');
}

/**
 * The answer of `GET /cgi/cgi_owl.js` (G3100).
 * @param {string} body
 * @returns {Array<object>|null} null when the script has no known device list
 */
export function parseG3100Devices(body) {
  if (typeof body !== 'string') {
    return null;
  }
  for (const line of body.split('\n')) {
    if (!line.includes('known_device_list')) {
      continue;
    }
    const call = /addROD\s*\(\s*(['"])known_device_list\1\s*,/.exec(line);
    if (!call) {
      continue;
    }
    let value;
    try {
      value = new LiteralReader(line, call.index + call[0].length).value();
    } catch {
      continue;
    }
    if (value && Array.isArray(value.known_devices)) {
      return collect(value.known_devices, 'hostname', 'activity');
    }
  }
  return null;
}

/** The answer of `GET /loginStatus.cgi` (G3100), or null when it is not one. */
export function parseLoginStatus(body) {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || !('islogin' in data)) {
    return null;
  }
  return {
    loggedIn: String(data.islogin) === '1',
    loginToken: typeof data.loginToken === 'string' ? data.loginToken : null,
    token: typeof data.token === 'string' ? data.token : null,
  };
}

/**
 * A reader of JavaScript literals (objects, arrays, strings in single or
 * double quotes, numbers, true/false/null, unquoted keys): the G3100 writes
 * its data as a script, not as JSON, and nothing in it is ever evaluated.
 */
class LiteralReader {
  constructor(text, at) {
    this.text = text;
    this.at = at;
    this.depth = 0;
  }

  fail() {
    throw new Error(`unexpected character at ${this.at}`);
  }

  space() {
    while (this.at < this.text.length && /\s/.test(this.text[this.at])) {
      this.at += 1;
    }
  }

  value() {
    this.space();
    const char = this.text[this.at];
    if (char === '{') {
      return this.object();
    }
    if (char === '[') {
      return this.array();
    }
    if (char === '"' || char === "'") {
      return this.string();
    }
    const number = /^-?\d+(\.\d+)?/.exec(this.text.slice(this.at));
    if (number) {
      this.at += number[0].length;
      return Number(number[0]);
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(this.text.slice(this.at));
    if (word) {
      this.at += word[0].length;
      return { true: true, false: false, null: null }[word[0]] ?? null;
    }
    return this.fail();
  }

  nested(open, close, read) {
    this.depth += 1;
    if (this.depth > 20) {
      this.fail();
    }
    this.at += 1; // the opening bracket
    this.space();
    while (this.text[this.at] !== close) {
      read();
      this.space();
      if (this.text[this.at] === ',') {
        this.at += 1;
        this.space();
      } else if (this.text[this.at] !== close) {
        this.fail();
      }
    }
    this.at += 1;
    this.depth -= 1;
    void open;
  }

  object() {
    const result = {};
    this.nested('{', '}', () => {
      const char = this.text[this.at];
      let key;
      if (char === '"' || char === "'") {
        key = this.string();
      } else {
        const word = /^[A-Za-z_$][\w$]*/.exec(this.text.slice(this.at));
        if (!word) {
          this.fail();
        }
        key = word[0];
        this.at += key.length;
      }
      this.space();
      if (this.text[this.at] !== ':') {
        this.fail();
      }
      this.at += 1;
      const value = this.value();
      if (key !== '__proto__') {
        result[key] = value;
      }
    });
    return result;
  }

  array() {
    const result = [];
    this.nested('[', ']', () => {
      result.push(this.value());
    });
    return result;
  }

  string() {
    const quote = this.text[this.at];
    this.at += 1;
    let result = '';
    while (this.at < this.text.length) {
      const char = this.text[this.at];
      if (char === quote) {
        this.at += 1;
        return result;
      }
      if (char === '\\') {
        const next = this.text[this.at + 1];
        if (next === 'u' && /^[0-9a-f]{4}$/i.test(this.text.slice(this.at + 2, this.at + 6))) {
          result += String.fromCharCode(parseInt(this.text.slice(this.at + 2, this.at + 6), 16));
          this.at += 6;
          continue;
        }
        result += { n: '\n', t: '\t', r: '\r' }[next] ?? next ?? '';
        this.at += 2;
        continue;
      }
      result += char;
      this.at += 1;
    }
    return this.fail();
  }
}
