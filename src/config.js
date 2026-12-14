// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

import { normalizeMac } from './qg/parse.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Reading intervals offered in the configuration, in seconds. A reading is
// one or two pages of the web interface: not faster than 30 s.
export const POLL_INTERVALS = ['30', '60', '120', '300'];

export const MAX_AWAY_DELAY_MINUTES = 60;

// Beyond this, the list of followed devices is cut (a home has far fewer).
export const MAX_TRACKED = 100;

export const DEFAULT_CONFIG = {
  host: '192.168.1.1',
  password: '',
  use_https: true,
  poll_interval: '60',
  away_delay: 5,
  tracked_devices: '',
  language: 'fr',
};

/**
 * Parse the address typed by the user: a bare IP or host name
 * (`192.0.2.1`, `myfiosgateway.com`), optionally with a port, or the URL
 * copied from the browser (`https://192.0.2.1/#/login`). The path is dropped;
 * a scheme typed in the address wins over the HTTPS setting.
 * @param {unknown} raw
 * @returns {{ host: string, port: number|null, scheme: 'http'|'https'|null }|null} null when unusable
 */
export function parseAddress(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  if (!value) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  if (hasScheme && !/^https?:\/\//i.test(value)) {
    return null;
  }
  let url;
  try {
    url = new URL(hasScheme ? value : `http://${value}`);
  } catch {
    return null;
  }
  // Credentials in the address would end up in the logs and the device params.
  if (!url.hostname || url.username || url.password) {
    return null;
  }
  return {
    host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
    port: url.port ? Number(url.port) : null,
    scheme: hasScheme ? url.protocol.slice(0, -1) : null,
  };
}

/**
 * The MAC addresses typed in "Devices to follow": separated by commas, spaces,
 * semicolons or new lines, with ":" or "-". Anything else is ignored.
 * @returns {string[]} normalized, deduplicated, in the typed order
 */
export function parseMacList(raw) {
  if (typeof raw !== 'string') {
    return [];
  }
  const macs = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const mac = normalizeMac(part);
    if (mac && !macs.includes(mac)) {
      macs.push(mac);
    }
  }
  return macs.slice(0, MAX_TRACKED);
}

const bool = (value, fallback) => {
  if (value === true || value === 'true' || value === 1 || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === 0 || value === '0') {
    return false;
  }
  return fallback;
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };

  // An empty address falls back to the default address of the Fios gateways.
  const typed = typeof source.host === 'string' ? source.host.trim() : '';
  const address = parseAddress(typed || DEFAULT_CONFIG.host);
  const useHttps = bool(source.use_https, DEFAULT_CONFIG.use_https);

  // A number field may arrive as a string ("5", "2,5") or be left empty.
  const rawDelay =
    typeof source.away_delay === 'string'
      ? Number(source.away_delay.trim().replace(',', '.'))
      : source.away_delay;
  const awayDelay =
    typeof rawDelay === 'number' && Number.isFinite(rawDelay) && rawDelay >= 0
      ? Math.min(MAX_AWAY_DELAY_MINUTES, Math.round(rawDelay))
      : DEFAULT_CONFIG.away_delay;

  return {
    host: address?.host ?? null,
    port: address?.port ?? null,
    secure: address?.scheme ? address.scheme === 'https' : useHttps,
    invalidHost: address === null,
    // Passwords are kept as typed: spaces may be part of them.
    password: typeof source.password === 'string' ? source.password : '',
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    awayDelayMs: awayDelay * 60_000,
    tracked: parseMacList(source.tracked_devices),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
