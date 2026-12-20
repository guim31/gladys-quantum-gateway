# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Changed

- Declared for the United States only (`countries: ["US"]`): the Gladys catalog
  of an instance located elsewhere no longer lists it in its browse views (the
  search still finds it). Requires Gladys 5.3.0 or later.

## [1.0.0] - 2026-12-14

### Added

- Verizon Fios Quantum Gateway (G1100) and Fios Router (G3100), read through
  their web interface on the local network, read-only, as the Home Assistant
  integration `quantum_gateway` does: the salted login of the G1100 (HTTPS or
  HTTP), the two logins of the G3100, the model found on its own.
- Presence sensors for the devices you choose in the Discovery tab, with a
  departure delay; an outage of the gateway never marks anyone away. An
  optional list of MAC addresses limits the devices offered.
- The gateway as a device: the number of devices connected.
- Scene triggers: a followed device arrived, left; a new device on the network.
- Scene action "Read the Fios gateway", with the connected and known devices.
- Dashboard widgets: the Fios gateway, and the devices at home.
- "Test the connection" in the configuration.
- Every text in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-quantum-gateway/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-quantum-gateway/releases/tag/v1.0.0
