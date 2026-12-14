// -----------------------------------------------------------------------------
// The Gladys devices of the integration (category/type couples of the core
// table, see test/gladys-rules.test.js). Everything is read-only.
//
// The gateway (one device, id `gateway`):
//   connected_devices    counter-sensor/integer, devices the gateway says are
//                        connected now
//
// A network device the user chose (one device per MAC address):
//   presence             presence-sensor/binary, 1 = connected to the gateway
//
// Every device is published with should_poll: false: the integration reads
// the gateway on its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';
import { MODELS } from './qg/client.js';

export const DEVICE_TYPES = Object.freeze({
  GATEWAY: 'gateway',
  CLIENT: 'client',
});

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  CONNECTED: 'connected_devices',
  PRESENCE: 'presence',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.CONNECTED]: 'Connected devices',
    [FEATURE_KEYS.PRESENCE]: 'Presence',
    client: (mac) => `Device ${mac}`,
  },
  fr: {
    [FEATURE_KEYS.CONNECTED]: 'Appareils connectés',
    [FEATURE_KEYS.PRESENCE]: 'Présence',
    client: (mac) => `Appareil ${mac}`,
  },
  de: {
    [FEATURE_KEYS.CONNECTED]: 'Verbundene Geräte',
    [FEATURE_KEYS.PRESENCE]: 'Anwesenheit',
    client: (mac) => `Gerät ${mac}`,
  },
  es: {
    [FEATURE_KEYS.CONNECTED]: 'Dispositivos conectados',
    [FEATURE_KEYS.PRESENCE]: 'Presencia',
    client: (mac) => `Dispositivo ${mac}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

// Display bound (the core never applies it on write).
const MAX_CLIENTS = 1000;

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

export const GATEWAY_ID = 'gateway';

export const gatewayIds = (gladys) => gladys.externalIds(DEVICE_TYPES.GATEWAY, GATEWAY_ID);
export const clientIds = (gladys, mac) => gladys.externalIds(DEVICE_TYPES.CLIENT, mac);

/**
 * What kind of device an external id is, and its platform id.
 * @returns {{ type: string, id: string }|null}
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix) && externalId.length > prefix.length) {
      return { type, id: externalId.slice(prefix.length) };
    }
  }
  return null;
}

/** The name of the gateway, from the interface that answered. */
export const gatewayName = (model) =>
  model === MODELS.G3100
    ? 'Verizon Fios Router'
    : model === MODELS.G1100
      ? 'Verizon Quantum Gateway'
      : 'Verizon Fios';

/** The discovery payload of the gateway. */
export function buildGatewayDevice(gladys, gateway, language) {
  const ids = gatewayIds(gladys);
  return {
    name: gatewayName(gateway.model),
    external_id: ids.device,
    model: gateway.model ?? undefined,
    should_poll: false,
    params: [{ name: 'GATEWAY_ADDRESS', value: gateway.host }],
    features: [
      {
        ...sensor({
          category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
          min: 0,
          max: MAX_CLIENTS,
        }),
        name: names(language)[FEATURE_KEYS.CONNECTED],
        external_id: ids.feature(FEATURE_KEYS.CONNECTED),
      },
    ],
  };
}

/** The name proposed for a network device: its name in the gateway, else its MAC. */
export const clientName = (client, language) => client.name ?? names(language).client(client.mac);

/** The discovery payload of a network device. */
export function buildClientDevice(gladys, client, language) {
  const ids = clientIds(gladys, client.mac);
  return {
    name: clientName(client, language).slice(0, 60),
    external_id: ids.device,
    should_poll: false,
    params: [
      { name: 'MAC_ADDRESS', value: client.mac },
      ...(client.ip ? [{ name: 'IP_ADDRESS', value: client.ip }] : []),
    ],
    features: [
      {
        name: names(language)[FEATURE_KEYS.PRESENCE],
        external_id: ids.feature(FEATURE_KEYS.PRESENCE),
        ...sensor({
          category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      },
    ],
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
