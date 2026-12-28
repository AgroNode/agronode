# AgroNode Firmware

ESP-IDF C++17 firmware foundation for the classic ESP32. The initial device
profile is `GreenhouseNode`, with a DHT22 sensor identified in the domain
model. Sensor sampling, Wi-Fi, MQTT/VerneMQ, persistence, and time adapters are
not implemented yet.

## Architecture

```text
main (composition root)
  -> application -> domain
                 -> ports -> domain/shared
  -> ESP32 platform -> domain/shared
adapters -> ports
```

- `components/domain`: ESP-IDF-independent device, sensor, measurement,
  reading, telemetry, and profile value types. Telemetry uses borrowed
  pointer/count views to avoid heap allocation.
- `components/application`: startup validation and use-case entry point. It
  depends on domain and ports, never on a concrete adapter.
- `components/ports`: `ISensor`, `ITelemetryPublisher`, `IDeviceStorage`,
  `IConnectivity`, and `IClock` interfaces.
- `components/adapters`: reserved for hardware and infrastructure
  implementations of the ports; no drivers or network clients are included.
- `components/esp32_platform`: ESP32-only startup logging and platform
  integration.
- `components/shared`: small cross-layer status type used for explicit error
  returns.
- `main`: composition root. The current startup reports the selected profile
  and that identity provisioning is pending.

Application errors are returned as `Status` values. Platform code logs startup
failures with ESP-IDF structured log macros; domain and application code do not
depend on ESP-IDF logging or error types.

## Toolchain

The project was verified with ESP-IDF v5.5.6, target `esp32`, and the Espressif
Xtensa ESP-ELF GCC 14.2.0 toolchain. Install ESP-IDF and its tools following
[Espressif's setup guide](https://docs.espressif.com/projects/esp-idf/en/v5.5.6/esp32/get-started/index.html),
then activate the environment from the ESP-IDF directory:

```sh
. "$IDF_PATH/export.sh"
```

## Configuration

Before building, create the local configuration files:

    cp sdkconfig.example sdkconfig
    cp main/root_ca.pem.example main/root_ca.pem
    idf.py menuconfig

Configure settings under AgroNode Firmware Configuration.

Replace the placeholder PEM with the trusted root CA certificates
for the HTTPS API and MQTT broker. Multiple certificates may be
concatenated in the same file.

The sdkconfig and main/root_ca.pem files are git-ignored.
Never commit real credentials or provisioning tokens.

Settings are read in main.cpp and passed through plain C++
configuration structs. The firmware version comes from the
ESP-IDF application description.

The partition table assumes 4 MB of flash and allocates
3 MB to the factory application.

## Build and Flash

From the project root:

```sh
idf.py build
idf.py -p PORT flash monitor
```

Replace `PORT` with the ESP32 serial port, for example `/dev/ttyUSB0`. To build
again after changing sources, run `idf.py build`; the target and configuration
are persisted in `sdkconfig`.

## Tests

The ESP-IDF Unity test app is a separate project under `tests/`:

```sh
idf.py -C tests set-target esp32
idf.py -C tests build
idf.py -C tests -p PORT flash monitor
```

The test app runs the registered Unity cases at startup. It currently checks
the greenhouse profile, telemetry value composition, and invalid application
configuration. The domain and application tests also compile and run with the
host Unity framework and a C++17 compiler; hardware integration still requires
an ESP32 for the target test app.

## Extension Points

Implement hardware and infrastructure adapters behind the port interfaces,
then wire them in `main` without adding platform dependencies to domain or
application. Add device profiles as static domain values. Keep adapter
configuration and device-specific wiring in the composition root or a focused
profile component as the product grows.
