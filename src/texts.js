// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the report of the configuration action, the
// errors of the scene action. Four languages, the four of the Gladys
// interface; German says "du", Spanish "usted". test/i18n.test.js checks every
// table. Brand names (Verizon, Fios) stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './qg/errors.js';

/**
 * An action failure: Gladys shows the thrown message in red, the returned one
 * in green. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  invalidHost: {
    en: 'Address not understood (local address of the gateway), e.g. 192.168.1.1',
    fr: 'Adresse incomprise (adresse locale de la box), ex. 192.168.1.1',
    de: 'Adresse nicht verstanden (lokale Adresse des Gateways), z. B. 192.168.1.1',
    es: 'Dirección no válida (dirección local del gateway), p. ej. 192.168.1.1',
  },
  noPassword: {
    en: 'Enter the admin password of the gateway in the configuration.',
    fr: 'Saisissez le mot de passe admin de la box dans la configuration.',
    de: 'Gib das Admin-Passwort des Gateways in der Konfiguration ein.',
    es: 'Introduzca la contraseña de administrador del gateway en la configuración.',
  },
  connecting: {
    en: 'Connecting to the Fios gateway…',
    fr: 'Connexion à la box Fios…',
    de: 'Verbindung zum Fios-Gateway…',
    es: 'Conectando con el gateway Fios…',
  },
};

// One short explanation per error kind (src/qg/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the gateway does not answer at this address',
    fr: 'la box ne répond pas à cette adresse',
    de: 'das Gateway antwortet unter dieser Adresse nicht',
    es: 'el gateway no responde en esta dirección',
  },
  [ERROR_KINDS.NOT_GATEWAY]: {
    en: 'no Fios gateway web interface at this address (check HTTPS)',
    fr: "pas d'interface web de box Fios à cette adresse (vérifiez HTTPS)",
    de: 'keine Weboberfläche eines Fios-Gateways unter dieser Adresse (prüfe HTTPS)',
    es: 'no hay interfaz web de gateway Fios en esta dirección (compruebe HTTPS)',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'password refused by the gateway',
    fr: 'mot de passe refusé par la box',
    de: 'Passwort vom Gateway abgelehnt',
    es: 'contraseña rechazada por el gateway',
  },
  [ERROR_KINDS.SESSIONS]: {
    en: 'too many sessions open on the gateway, log out of its web interface',
    fr: 'trop de sessions ouvertes sur la box, déconnectez-vous de son interface web',
    de: 'zu viele offene Sitzungen am Gateway, melde dich von seiner Weboberfläche ab',
    es: 'demasiadas sesiones abiertas en el gateway, cierre la sesión de su interfaz web',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the gateway, see the logs',
    fr: 'réponse inattendue de la box, voir les logs',
    de: 'unerwartete Antwort des Gateways, sieh in den Protokollen nach',
    es: 'respuesta inesperada del gateway, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (name, scheme) => `Connected to the ${name} (${scheme}).`,
    devices: (active, known) => `Devices: ${active} connected, ${known} known.`,
    tracked: (found, total) => `Devices to follow found: ${found}/${total}.`,
  },
  fr: {
    connected: (name, scheme) => `Connecté à la box ${name} (${scheme}).`,
    devices: (active, known) => `Appareils : ${active} connectés, ${known} connus.`,
    tracked: (found, total) => `Appareils à suivre trouvés : ${found}/${total}.`,
  },
  de: {
    connected: (name, scheme) => `Verbunden mit ${name} (${scheme}).`,
    devices: (active, known) => `Geräte: ${active} verbunden, ${known} bekannt.`,
    tracked: (found, total) => `Zu verfolgende Geräte gefunden: ${found}/${total}.`,
  },
  es: {
    connected: (name, scheme) => `Conectado a ${name} (${scheme}).`,
    devices: (active, known) => `Dispositivos: ${active} conectados, ${known} conocidos.`,
    tracked: (found, total) => `Dispositivos a seguir encontrados: ${found}/${total}.`,
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** The error text of a kind, as a sentence. */
export const errorMessage = (kind) => {
  const table = ERROR_TEXT[kind] ?? ERROR_TEXT[ERROR_KINDS.PROTOCOL];
  return Object.fromEntries(
    Object.entries(table).map(([language, text]) => [
      language,
      `${text.charAt(0).toUpperCase()}${text.slice(1)}.`,
    ]),
  );
};

export const pick = (table, language) => table?.[language] ?? table?.[LANGUAGE_FALLBACK] ?? '';
