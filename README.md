# Verizon Fios Quantum Gateway for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that follows a **Verizon Fios** gateway (Quantum Gateway G1100, Fios Router
G3100) on the local network, like the Home Assistant integration
`quantum_gateway`: presence of the devices you choose, number of connected
devices, scene triggers and actions, and two dashboard widgets.
**Read-only**: nothing is ever changed on the gateway.

**Developed without the hardware: feedback welcome**, on
[the issues](https://github.com/guim31/gladys-quantum-gateway/issues).

> This project is not affiliated with, endorsed by or sponsored by Verizon.
> "Verizon", "Fios" and their logos are trademarks of their owner, used here
> only to name the hardware the integration talks to.

## Features

- **Presence**: each device you add from the Discovery tab becomes a presence
  sensor, present while the gateway lists it as connected (Wi-Fi or cable),
  away after a departure delay. An outage of the gateway never marks anyone
  away.
- **Gateway**: number of devices connected now.
- **Devices to follow** (optional): a list of MAC addresses, to offer only
  those in the Discovery tab instead of every device the gateway knows.
- **Scene triggers**: a followed device arrived or left, a new device on the
  network.
- **Scene action**: read the gateway now, with the connected and known devices
  for the next steps.
- **Widgets**: the Fios gateway, and the devices at home.
- English, French, German and Spanish.

## Requirements

- A Verizon Fios Quantum Gateway **G1100** (in HTTPS or HTTP) or Fios Router
  **G3100** (HTTPS), with the admin password of its web interface.
- Gladys Assistant 5.3 or later.

## Installation

1. In Gladys, open **Integrations** → **Install from GitHub** and enter the
   address of this repository:
   `https://github.com/guim31/gladys-quantum-gateway` (or install **Verizon
   Fios Quantum Gateway** from the catalog once it is listed).
2. In **Configuration**, enter the address of the gateway and its admin
   password (turn **Use HTTPS** off for a G1100 that only answers in HTTP).
   Save, then click **Test the connection**.
3. Open the **Discover** tab and add the gateway and the devices to follow.

The user guide is in [`docs/en.md`](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)); Gladys
links it from the Configuration screen.

## How it works

- **Detection**: `GET https://<host>/loginStatus.cgi` answers JSON on a G3100;
  anything else is a G1100.
- **G1100**: `GET /api/login` gives the `passwordSalt`, `POST /api/login`
  sends `{ "password": SHA-512(password + salt) }`, the gateway sets the
  session cookies and `XSRF-TOKEN`, sent back in `X-XSRF-TOKEN` with
  `GET /api/devices` (a JSON array: `mac`, `name`, `status`).
- **G3100**: `POST /login.cgi` with `luci_username` = SHA-512(MD5("admin")) and
  `luci_password` = SHA-512(MD5(password)) (older firmware) or
  SHA-512(loginToken + SHA-512(MD5(password))) with `luci_token` (newer
  firmware, one-time token from `loginStatus.cgi`); the devices are in the
  script `/cgi/cgi_owl.js` (`addROD("known_device_list", …)`), read by a small
  literal reader, never evaluated. The gateway limits the open sessions: one is
  kept between readings and closed by `POST /logout.cgi` when the integration
  stops.
- Every refresh interval (30 s to 5 min, 1 min by default), one page is read.
  A refused password is tried again after 30 minutes only.
- The devices are published with `should_poll: false`: the container reads the
  gateway on its own timer (GladysAssistant/Gladys#3198), and only publishes
  the values that change (plus a heartbeat).
- No dependency but the Gladys SDK; the crypto is Node's. The self-signed
  certificate of the gateway is accepted, as the library does.

## Limits

- Developed without the hardware, from the formats the Python library reads and
  tests: a firmware that changed its pages may not be read.
- The lists give neither the Wi-Fi band nor the rates. One gateway per
  integration. Wi-Fi settings, parental controls and reboot are not covered,
  on purpose.

## Development

```bash
npm install
npm test                 # node --test, against the SDK's fake Gladys and a fake Fios gateway
npm run lint
npm run format:check
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests never touch the network: `test/helpers/fakeGateway.js` serves both
web interfaces and checks the password as the gateways do (salt, hashes,
one-time token, XSRF token, session limit).

## Credits

- The protocol comes from the Python library
  [cisasteelersfan/quantum_gateway](https://github.com/cisasteelersfan/quantum_gateway)
  (MIT), used by the Home Assistant integration
  [`quantum_gateway`](https://www.home-assistant.io/integrations/quantum_gateway/)
  (Apache-2.0). No code is copied; the formats of the fixtures follow its
  tests (names and addresses invented).
- Cover: the Fios logo,
  [File:Verizon Fios logo.svg](https://commons.wikimedia.org/wiki/File:Verizon_Fios_logo.svg)
  on Wikimedia Commons (public domain), used to name the hardware.

## License

[Apache-2.0](LICENSE).
