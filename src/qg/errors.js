// -----------------------------------------------------------------------------
// The errors of the Quantum Gateway client, sorted into a few kinds the rest of the code
// (and the user) can act on. A message never carries the password, its hash,
// the session cookie nor the login challenge: the client builds it from an
// HTTP status, a path or a socket code.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // Something answers, but not the web interface of a Fios gateway.
  NOT_GATEWAY: 'not_gateway',
  // The gateway refused the password.
  AUTH: 'auth',
  // The gateway (G3100) refuses a new session: too many are open.
  SESSIONS: 'sessions',
  // The gateway answered something unexpected.
  PROTOCOL: 'protocol',
});

export class GatewayError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log
   * @param {object} [extra] { code }
   */
  constructor(kind, message, { code = null } = {}) {
    super(message);
    this.name = 'GatewayError';
    this.kind = kind;
    // The socket code (ECONNRESET…), when the network failed.
    this.code = code;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
]);

/**
 * Turn a socket error into a GatewayError.
 * @param {Error & { code?: string }} err
 * @param {string} where e.g. "GET /cgi-bin/luci/"
 */
export function networkError(err, where) {
  if (err instanceof GatewayError) {
    return err;
  }
  const code = err?.code ?? '';
  if (UNREACHABLE_CODES.has(code)) {
    return new GatewayError(ERROR_KINDS.UNREACHABLE, `${where}: no answer (${code})`, { code });
  }
  if (/^HPE_/.test(code) || /^ERR_SSL|^EPROTO$/.test(code)) {
    return new GatewayError(ERROR_KINDS.NOT_GATEWAY, `${where}: not an HTTP answer (${code})`, {
      code,
    });
  }
  return new GatewayError(
    ERROR_KINDS.UNREACHABLE,
    `${where}: ${code || err?.message || 'connection failed'}`,
    { code: code || null },
  );
}
