// -----------------------------------------------------------------------------
// The Fios hub: the gateway read on a timer of the container (the interval
// chosen in the configuration), its states published to Gladys when they
// change, and its scene events fired on transitions. Read-only: nothing is
// ever written to the gateway but the login form.
//
// A reading is the list of the devices the gateway knows, each with a
// "connected" flag, in one session kept between readings (the G3100 limits
// the open sessions: it is closed when the integration stops).
//
// Gladys never polls these devices (should_poll: false): Gladys 5.2 does not
// reliably poll external devices (GladysAssistant/Gladys#3198), and the scene
// events must fire even for a gateway whose device was not added.
// (Adapted from guim31/gladys-cudy.)
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  DEVICE_TYPES,
  FEATURE_KEYS,
  buildClientDevice,
  buildGatewayDevice,
  clientIds,
  gatewayIds,
  gatewayName,
  paramOf,
  parseDeviceId,
} from './devices.js';
import { PresenceTracker } from './presence.js';
import { GatewayClient } from './qg/client.js';
import { GatewayError, ERROR_KINDS } from './qg/errors.js';
import { normalizeMac } from './qg/parse.js';
import { ActionFailure, CONNECTION_TEXT, REPORT_TEXT, errorMessage } from './texts.js';

const logger = createLogger({ name: 'qg-hub' });

export const WIDGET_KEYS = Object.freeze({
  GATEWAY: 'gateway',
  PRESENCE: 'presence',
});

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  ARRIVED: 'device_arrived',
  LEFT: 'device_left',
  NEW_DEVICE: 'new_device',
});

export const HUB_TIMINGS = {
  // The discovery list follows the devices listed, at most this often.
  discoveryMs: 5 * 60_000,
  // A refused password is tried again this late, not at every reading: the
  // gateway may lock the login after repeated failures. A new configuration
  // or "Test the connection" tries at once.
  authRetryMs: 30 * 60_000,
  // All the sessions of a G3100 taken: wait this long before a new login.
  sessionsRetryMs: 10 * 60_000,
  // A present device is published again this often: the "Check presence"
  // scene action of Gladys reads the date of the last value received.
  presentRefreshMs: 2 * 60_000,
  // Any other unchanged value is published again this often, so Gladys never
  // shows it as "no recent value".
  heartbeatMs: 6 * 60 * 60_000,
  // A device not listed by the gateway this long leaves the discovery list.
  clientMemoryMs: 7 * 24 * 60 * 60_000,
};

const MAX_STATES_PER_REQUEST = 100;
const MAX_DISCOVERED_CLIENTS = 250;

const clientSignature = (config) =>
  JSON.stringify([config.host, config.port, config.secure, config.password]);

export class FiosHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} [options.seams] { request, timeoutMs } network seams (tests)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, seams = {}, timers = true, timings, now }) {
    this.gladys = gladys;
    this.seams = seams;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.signature = null;
    this.gateway = null;
    this.resetReading();
    /** Last value published per feature external id: { key, at }. */
    this.published = new Map();
    this.transports = new Map();
    this.connection = null;
    this.discoveryKey = null;
    this.discoveryAt = 0;
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  /** Forget what was read from the gateway (a new address). */
  resetReading() {
    this.snapshot = {
      reachable: null,
      error: null,
      reading: null,
    };
    /** Every device listed by the gateway, by MAC: { mac, name, ip, lastListedAt }. */
    this.clients = new Map();
    this.seen = new Set();
    this.authRetryAfter = 0;
    this.presence = new PresenceTracker({
      awayDelayMs: this.config?.awayDelayMs ?? 0,
      now: () => this.now(),
    });
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (gateway connected, lost, back). A problem
  // that repeats every reading is logged once, then at debug until it clears.
  // LOG_LEVEL=debug shows everything. Never the password, its hashes, the
  // tokens nor the session cookies.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  // --- Lifecycle -------------------------------------------------------------

  start(config) {
    return this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.transports.clear();
    this.connection = null;
    this.discoveryKey = null;
    await this.reconfigure(config);
  }

  /** Configurations apply one after the other, never interleaved. */
  reconfigure(config) {
    this.configuring = (this.configuring ?? Promise.resolve())
      .catch(() => {})
      .then(() => this.applyConfig(config));
    return this.configuring;
  }

  async applyConfig(config) {
    // No timer reading on the old settings while they change.
    clearTimeout(this.pollTimer);
    const previous = this.config;
    this.config = config;
    const signature = clientSignature(config);
    if (signature !== this.signature) {
      this.signature = signature;
      await this.polling?.catch(() => {});
      // The G3100 limits the sessions: close the one of the old settings,
      // once the new client is in place (a reading started meanwhile uses it).
      const old = this.client;
      this.client = config.host
        ? new GatewayClient({
            host: config.host,
            port: config.port,
            secure: config.secure,
            password: config.password,
            request: this.seams.request,
            timeoutMs: this.seams.timeoutMs,
          })
        : null;
      await old?.logout();
      if (previous?.host !== config.host || previous?.port !== config.port) {
        this.gateway = null;
        this.resetReading();
      }
      this.snapshot.error = null;
      this.warned.clear();
    }
    // Saving the configuration tries at once, even after a refused password.
    this.authRetryAfter = 0;
    this.presence.awayDelayMs = config.awayDelayMs;
    // The names or the devices to follow may have changed.
    this.discoveryKey = null;
    try {
      await this.pollAll();
    } finally {
      // An unexpected error of the first reading never stops the timer.
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.configuring?.catch(() => {});
    await this.polling?.catch(() => {});
    await this.client?.logout();
  }

  ready() {
    return Boolean(this.config?.host && this.client && this.config.password);
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.ready()) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', `Reading failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Reading the gateway ---------------------------------------------------

  /** One reading; concurrent calls share it. */
  pollAll() {
    this.polling ??= this.poll().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** A reading that starts after the call (the one in progress may be older). */
  async freshReading() {
    await this.polling?.catch(() => {});
    await this.pollAll();
  }

  /** Gladys asks for a refresh (onPoll): a reading covers every device. */
  async pollDevice() {
    if (!this.timersEnabled || !this.pollTimer) {
      await this.pollAll();
    }
  }

  async poll() {
    if (this.stopped) {
      return;
    }
    if (!this.ready()) {
      await this.publishConnectionStatus();
      return;
    }
    const now = this.now();
    if (this.backingOff(now)) {
      return; // a refused login is not sent again at every reading
    }
    let devices;
    try {
      devices = await this.client.devices();
    } catch (err) {
      // An unexpected error (an answer the parsers did not foresee) shows in
      // the status like any other, instead of escaping the reading.
      await this.applyFailure(
        err instanceof GatewayError
          ? err
          : new GatewayError(ERROR_KINDS.PROTOCOL, `unexpected error: ${err.message}`),
      );
      return;
    }
    // A gateway that restarts may answer an empty list for a while: never
    // take it for a household gone away.
    if (devices.length === 0 && this.snapshot.reading?.devices.length > 0) {
      await this.applyFailure(
        new GatewayError(ERROR_KINDS.PROTOCOL, 'empty device list, the gateway may be restarting'),
      );
      return;
    }
    const reading = { devices, active: devices.filter((device) => device.active).length };
    logger.debug(`${this.label()}: read (${reading.active}/${devices.length} devices connected)`);
    await this.applyReading(reading, now);
  }

  /** A refused login (password, or all sessions taken) waits before the next one. */
  backingOff(now) {
    const kind = this.snapshot.error?.kind;
    return (
      (kind === ERROR_KINDS.AUTH || kind === ERROR_KINDS.SESSIONS) && now < this.authRetryAfter
    );
  }

  label() {
    return gatewayName(this.gateway?.model ?? null);
  }

  /** The name of the gateway for the widgets: the one given in Gladys, once added. */
  displayName() {
    return this.createdDevices(DEVICE_TYPES.GATEWAY)[0]?.name || this.label();
  }

  async applyFailure(err) {
    const wasError = this.snapshot.error?.kind;
    const wasReachable = this.snapshot.reachable;
    this.snapshot.error = { kind: err.kind, message: err.message };
    this.snapshot.reachable = false;
    if (err.kind === ERROR_KINDS.AUTH) {
      this.authRetryAfter = this.now() + this.timings.authRetryMs;
    } else if (err.kind === ERROR_KINDS.SESSIONS) {
      this.authRetryAfter = this.now() + this.timings.sessionsRetryMs;
    }
    // One warning when the problem starts (or changes), not one per reading.
    if (wasError !== err.kind) {
      logger.warn(`${this.label()}: ${err.message}`);
    } else {
      logger.debug(`${this.label()}: ${err.message} (again)`);
    }
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (wasReachable !== false) {
      this.refreshWidgets();
    }
  }

  async applyReading(reading, now) {
    if (this.snapshot.error) {
      logger.info(`${this.label()}: connection restored`);
    }
    const first = this.snapshot.reachable !== true && !this.snapshot.error;
    // Back after an error, or after a reconfiguration that cleared it.
    const resumed = Boolean(this.snapshot.error) || this.snapshot.reachable === false;
    this.gateway = { host: this.config.host, model: this.client.model };
    if (first) {
      logger.info(`${this.label()}: connected (${this.client.model})`);
    }
    if (resumed) {
      // Back after an outage or a reboot: its device list is filling up
      // again, so the departure delay counts from now, not from before.
      this.presence.resume();
    }
    this.snapshot.error = null;
    this.snapshot.reachable = true;
    const before = this.snapshot.reading;
    this.snapshot.reading = reading;

    const widgetsChanged = new Set();
    if (
      before &&
      (before.active !== reading.active || before.devices.length !== reading.devices.length)
    ) {
      widgetsChanged.add(WIDGET_KEYS.GATEWAY);
    }

    // A MAC the gateway lists for the first time since the start (or since it
    // was forgotten) is a new device on the network; not on the first reading.
    const newcomers = before
      ? reading.devices.filter((device) => !this.clients.has(device.mac))
      : [];

    this.seen = new Set(reading.devices.filter((device) => device.active).map((d) => d.mac));
    for (const device of reading.devices) {
      const known = this.clients.get(device.mac);
      this.clients.set(device.mac, {
        mac: device.mac,
        ip: device.ip ?? known?.ip ?? null,
        name: device.name ?? known?.name ?? null,
        lastListedAt: now,
      });
    }
    for (const [mac, client] of this.clients) {
      if (now - (client.lastListedAt ?? 0) > this.timings.clientMemoryMs) {
        this.clients.delete(mac);
      }
    }
    for (const device of newcomers) {
      await this.fire(TRIGGERS.NEW_DEVICE, {
        name: device.name ?? '',
        mac: device.mac,
        ip: device.ip ?? '',
      });
    }

    const changes = this.presence.update(this.followedClients(), this.seen);
    if (changes.length > 0) {
      widgetsChanged.add(WIDGET_KEYS.PRESENCE);
    }
    await this.firePresence(changes);

    await this.publishDevices();
    await this.publishStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    for (const key of widgetsChanged) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  /** "Device arrived" / "Device left", for the followed devices. */
  async firePresence(changes) {
    for (const { mac, before, present } of changes) {
      if (before === null) {
        continue; // the first state after the start is no arrival nor departure
      }
      const device = this.createdDevices(DEVICE_TYPES.CLIENT).find(
        (item) => item.external_id === clientIds(this.gladys, mac).device,
      );
      const client = this.clients.get(mac);
      await this.fire(present === 1 ? TRIGGERS.ARRIVED : TRIGGERS.LEFT, {
        device: clientIds(this.gladys, mac).device,
        name: device?.name || client?.name || mac,
        mac,
        ip: client?.ip ?? '',
      });
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices ---------------------------------------------------------------

  /** The devices the user added to Gladys, by type. */
  createdDevices(type) {
    return (this.gladys.devices ?? []).filter(
      (device) => parseDeviceId(this.gladys, device.external_id)?.type === type,
    );
  }

  /** MAC addresses of the network devices added to Gladys. */
  followedClients() {
    const macs = [];
    for (const device of this.createdDevices(DEVICE_TYPES.CLIENT)) {
      const mac =
        normalizeMac(paramOf(device, 'MAC_ADDRESS')) ??
        normalizeMac(parseDeviceId(this.gladys, device.external_id).id);
      if (mac) {
        macs.push(mac);
      }
    }
    return macs;
  }

  /**
   * The network devices offered in the Discovery tab: the ones of "Devices
   * to follow" when the list is set, else every device the gateway lists;
   * the ones already added are always there.
   */
  discoveredClients() {
    const followed = new Set(this.followedClients());
    const tracked = this.config.tracked ?? [];
    if (tracked.length > 0) {
      const result = tracked.map((mac) => this.clients.get(mac) ?? { mac, ip: null, name: null });
      for (const mac of followed) {
        if (!tracked.includes(mac)) {
          result.push(this.clients.get(mac) ?? { mac, ip: null, name: null });
        }
      }
      return result;
    }
    const list = [...this.clients.values()];
    // The followed ones first (always listed), then the connected ones, then
    // the named ones, then the most recently listed.
    list.sort(
      (a, b) =>
        Number(followed.has(b.mac)) - Number(followed.has(a.mac)) ||
        Number(this.seen.has(b.mac)) - Number(this.seen.has(a.mac)) ||
        Number(Boolean(b.name)) - Number(Boolean(a.name)) ||
        (b.lastListedAt ?? 0) - (a.lastListedAt ?? 0) ||
        a.mac.localeCompare(b.mac),
    );
    const result = list.slice(0, MAX_DISCOVERED_CLIENTS);
    for (const mac of followed) {
      if (!result.some((client) => client.mac === mac)) {
        result.push(this.clients.get(mac) ?? { mac, ip: null, name: null });
      }
    }
    return result;
  }

  async publishDevices({ force = false } = {}) {
    const language = this.config.language;
    const devices = [];
    if (this.gateway) {
      devices.push(buildGatewayDevice(this.gladys, this.gateway, language));
    }
    const clients = this.discoveredClients();
    devices.push(...clients.map((client) => buildClientDevice(this.gladys, client, language)));

    // The gateway publishes at once; the device list at most every few minutes.
    const structure = JSON.stringify(devices.slice(0, devices.length - clients.length));
    const members = clients
      .map((client) => `${client.mac}=${client.name ?? ''}`)
      .sort()
      .join(',');
    const key = `${structure}|${members}`;
    if (!force && key === this.discoveryKey) {
      return;
    }
    const structureChanged = !this.discoveryKey?.startsWith(`${structure}|`);
    if (!force && !structureChanged && this.now() - this.discoveryAt < this.timings.discoveryMs) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveryKey = key;
      this.discoveryAt = this.now();
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the gateway, publish everything again. */
  async rediscover() {
    await this.pollAll();
    await this.publishDevices({ force: true });
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    // Everything is sent again (only the values of added devices go out).
    this.published.clear();
    const parsed = parseDeviceId(this.gladys, device.external_id);
    if (parsed?.type === DEVICE_TYPES.CLIENT && this.snapshot.reading) {
      // Follow it at once, from the last reading (no event: it is its first state).
      const mac = normalizeMac(paramOf(device, 'MAC_ADDRESS')) ?? normalizeMac(parsed.id);
      if (mac) {
        this.presence.update([mac], this.seen);
      }
    }
    await this.publishStates();
    this.refreshWidgets();
  }

  // --- Publishing to Gladys --------------------------------------------------

  /** Every value to publish: { externalId, value, heartbeat }. */
  stateEntries() {
    const entries = [];
    const add = (externalId, value, heartbeat = this.timings.heartbeatMs) => {
      if (value === null || value === undefined) {
        return;
      }
      entries.push({ externalId, value, heartbeat });
    };
    const { reading } = this.snapshot;
    if (this.gateway && this.snapshot.reachable && reading) {
      add(gatewayIds(this.gladys).feature(FEATURE_KEYS.CONNECTED), reading.active);
    }
    for (const mac of this.followedClients()) {
      const present = this.presence.presence(mac);
      add(
        clientIds(this.gladys, mac).feature(FEATURE_KEYS.PRESENCE),
        present,
        // Refreshed only while the gateway is read: "Check presence" must not
        // take a stale presence for a fresh one.
        present === 1 && this.snapshot.reachable
          ? this.timings.presentRefreshMs
          : this.timings.heartbeatMs,
      );
    }
    return entries;
  }

  /** Publish the values that changed (or whose heartbeat is due), for the added devices only. */
  async publishStates() {
    const created = new Set(
      (this.gladys.devices ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const now = this.now();
    const due = this.stateEntries().filter(({ externalId, value, heartbeat }) => {
      if (!created.has(externalId)) {
        return false; // Gladys would drop it, and count it in its quota
      }
      const last = this.published.get(externalId);
      return !last || last.key !== value || now - last.at >= heartbeat;
    });
    for (let at = 0; at < due.length; at += MAX_STATES_PER_REQUEST) {
      const batch = due.slice(at, at + MAX_STATES_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) => ({
            device_feature_external_id: externalId,
            state: value,
          })),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, { key: value, at: now });
        }
        this.resolved('states');
      } catch (err) {
        this.problem('states', `States refused by Gladys: ${err.message}`);
      }
    }
  }

  async publishTransports() {
    if (this.snapshot.reachable === null || !this.gateway) {
      return;
    }
    const transport = this.snapshot.reachable
      ? DEVICE_TRANSPORTS.LOCAL
      : DEVICE_TRANSPORTS.UNREACHABLE;
    const id = gatewayIds(this.gladys).device;
    if (this.transports.get(id) === transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([{ external_id: id, transport }]);
      this.transports.set(id, transport);
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.host) {
      return { connected: false, message: CONNECTION_TEXT.invalidHost };
    }
    if (!this.config.password) {
      return { connected: false, message: CONNECTION_TEXT.noPassword };
    }
    if (this.snapshot.error) {
      return { connected: false, message: errorMessage(this.snapshot.error.kind) };
    }
    if (!this.snapshot.reachable) {
      return { connected: false, message: CONNECTION_TEXT.connecting };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  refreshWidgets() {
    for (const key of Object.values(WIDGET_KEYS)) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  // --- Actions ---------------------------------------------------------------

  /**
   * A fresh reading, or the reason why there is none (an ActionFailure). A
   * scene honours the delay after a refused password (it may run often: a
   * login at each run could lock the gateway); "Test the connection" does not.
   */
  async readNow({ retryAuth = false } = {}) {
    if (retryAuth) {
      this.authRetryAfter = 0;
    } else if (this.backingOff(this.now())) {
      throw new ActionFailure(errorMessage(this.snapshot.error.kind));
    }
    if (!this.ready()) {
      await this.publishConnectionStatus();
      throw new ActionFailure(this.connectionStatus().message);
    }
    await this.freshReading();
    if (!this.snapshot.reachable) {
      throw new ActionFailure(
        this.connectionStatus().message ?? errorMessage(ERROR_KINDS.UNREACHABLE),
      );
    }
    return this.snapshot.reading;
  }

  /** "Read the Fios gateway" scene action: the values a scene may use next. */
  async sceneOutputs() {
    const reading = await this.readNow();
    return { connected_devices: reading.active, known_devices: reading.devices.length };
  }

  /** "Test the connection": read everything again, at once. */
  async testConnection() {
    await this.readNow({ retryAuth: true });
    const message = {};
    for (const language of Object.keys(REPORT_TEXT)) {
      message[language] = this.report(language);
    }
    return message;
  }

  report(language) {
    const text = REPORT_TEXT[language];
    const { reading } = this.snapshot;
    const scheme = `${this.client.model}, ${this.client.https ? 'HTTPS' : 'HTTP'}`;
    const lines = [
      text.connected(this.label(), scheme),
      text.devices(reading.active, reading.devices.length),
    ];
    const tracked = this.config.tracked ?? [];
    if (tracked.length) {
      const found = tracked.filter((mac) => this.clients.has(mac)).length;
      lines.push(text.tracked(found, tracked.length));
    }
    return lines.join('\n').slice(0, 2000);
  }
}
