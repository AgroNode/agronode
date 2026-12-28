#pragma once

#include <cstddef>
#include <cstdint>
#include <string_view>

namespace agronode::domain {

struct DeviceIdentity {
    std::string_view id;
};

struct DeviceProfile {
    std::string_view name;
};

struct Device {
    DeviceIdentity identity;
    DeviceProfile profile;
};

struct Sensor {
    std::string_view id;
    std::string_view type;
};

enum class MeasurementKind {
    temperature,
    relative_humidity,
};

enum class MeasurementUnit {
    celsius,
    percent,
};

struct Measurement {
    MeasurementKind kind;
    float value;
    MeasurementUnit unit;
};

struct SensorReading {
    Sensor sensor;
    std::uint64_t timestamp_ms;
    const Measurement* measurements;
    std::size_t measurement_count;
};

struct Telemetry {
    DeviceIdentity device;
    const SensorReading* readings;
    std::size_t reading_count;
};

} // namespace agronode::domain
