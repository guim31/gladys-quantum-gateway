# Verizon Fios Quantum Gateway

Follow your **Verizon Fios** gateway in Gladys Assistant: who is at home and how many devices are
connected. Everything stays on your local network: the integration reads the web interface of the
gateway, as your browser does, and never changes anything on it. It speaks to the gateway the way
the Home Assistant integration `quantum_gateway` does.

Developed without the hardware: feedback welcome, on
[the issues of the project](https://github.com/guim31/gladys-quantum-gateway/issues). This
integration is not affiliated with Verizon.

## Overview

- **Presence**: each device you choose (a phone, a laptop, a wired console) becomes a presence
  sensor, present while the gateway lists it as connected, on its Wi-Fi or on a cable.
- **Gateway**: the number of devices connected now.
- **Scenes**: a followed device arrived or left, a new device on the network; an action that reads
  the gateway and hands its values to the next steps.
- **Widgets**: the Fios gateway, and the devices at home.
- **Read-only**: no command, nothing is ever written to the gateway.

## Requirements

- A Verizon Fios **Quantum Gateway G1100** or **Fios Router G3100**, the two web interfaces the Home
  Assistant integration knows. The integration finds which one answers. Other Fios models with the
  same web interface as one of them may work too.
- The **admin password** of the web interface (printed on the label of the gateway unless you
  changed it).
- Gladys Assistant **5.1.0** or later.

## Configuration

- **Gateway address**: the IP address of the web interface, `192.168.1.1` unless you changed it.
  Add `:port` if needed. You may also paste the address from your browser (`https://…`): its scheme
  then wins over the HTTPS setting.
- **Admin password**: the password of the web interface.
- **Use HTTPS**: on by default. Turn it off for a G1100 whose web interface only answers in HTTP.
  The G3100 always uses HTTPS. The self-signed certificate of the gateway is accepted.
- **Refresh interval**: 30 seconds to 5 minutes (1 minute by default).
- **Departure delay (minutes)**: a device no longer seen counts as away only after this delay (5
  minutes by default): a phone asleep drops off the Wi-Fi for a few minutes without leaving home.
- **Devices to follow (optional)**: MAC addresses separated by commas. When set, only these devices
  are offered in the Discover tab; empty, every device the gateway knows is offered.
- **Language of the names**: language of the device and feature names, set when a device is added
  (French by default).

Click **Test the connection** after saving: the report gives the model found (G1100 or G3100), HTTP
or HTTPS, the devices connected and known, and how many of the devices to follow the gateway knows.

## Devices

Open the **Discover** tab of the integration, then add the gateway and the devices you want to
follow.

### The gateway

| Feature           | Value                                      |
| ----------------- | ------------------------------------------ |
| Connected devices | devices the gateway says are connected now |

### Network devices (presence)

The devices the gateway knows are offered in the Discover tab, with their name in the gateway (the
connected ones first, 250 at most), or only the **Devices to follow** when you set them. Each one
you add becomes a device with one feature, **Presence**: 1 while the gateway lists it as connected,
0 once it has not been seen for the departure delay. An outage of the gateway never marks anyone
away: the delay starts again once the gateway answers.

## Widgets

- **Fios gateway**: the devices connected now, the devices the gateway knows, and the state of the
  gateway (with the name you gave it in Gladys). Setting: _Show the devices known_.
- **Devices at home**: the followed devices, present first, with the names you gave them in
  Gladys and how long they have been away. Setting: _Show_ all of them or the present ones only.

## Scene triggers

- **A followed device arrived** and **A followed device left**: the variables are the device, its
  name, its MAC address and its IP address.
- **New device on the network**: the gateway lists a device it did not list before since the
  integration started (never at the first reading), with its name, MAC address and IP address: to
  be told when someone joins your Wi-Fi.

## Scene actions

- **Read the Fios gateway**: reads the gateway at once and gives the following steps the number of
  connected devices and the number of known devices. A gateway that cannot be read stops the scene
  with an error, instead of passing on old values.

## Configuration actions

- **Test the connection**: logs in, reads the gateway and shows what it found, or why it failed.

## Scene examples

- When _A followed device left_ and it was the last phone of the household, turn off the lights.
- When _New device on the network_, send yourself its name and MAC address.
- Every evening, _Read the Fios gateway_ and send yourself the number of connected devices.

## Network use

Each reading loads one page of the web interface, the device list, in a session kept between
readings. The password is never sent as typed: the G1100 receives it hashed with a salt
(SHA-512), the G3100 hashed with MD5 and SHA-512, salted with a one-time token on its recent
firmware. The G3100 limits the open sessions: the integration keeps one, and closes it when it
stops. A refused password is tried again 30 minutes later only, so that the gateway does not lock
its login; saving the configuration or **Test the connection** tries at once. Nothing goes to the
Internet.

## Troubleshooting

- _The gateway does not answer at this address_: check the address in a browser, from the network
  of Gladys, and the **Use HTTPS** setting (a G1100 may answer only in HTTP).
- _No Fios gateway web interface at this address_: the address answers, but not as a G1100 or a
  G3100.
- _Password refused by the gateway_: check it in the web interface. The integration waits 30
  minutes before trying again, unless you save the configuration.
- _Too many sessions open on the gateway_: a G3100 accepts only a few sessions; log out of its web
  interface in your browser, or wait for the sessions to expire.

## Limits

- Developed without the hardware, from the formats the Python library `quantum-gateway` (used by
  Home Assistant) reads and tests: a firmware that changed its pages may not be read. Open an issue
  with the model and the firmware version.
- The G1100 list says connected or not; the G3100 list says "activity". Neither gives the Wi-Fi
  band nor the rates.
- One gateway per integration. Extenders are seen through the gateway.
- The Wi-Fi settings, the parental controls and the reboot are not covered: the integration is
  read-only on purpose.
