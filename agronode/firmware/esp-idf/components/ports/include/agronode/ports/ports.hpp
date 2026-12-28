#pragma once

#include <cstdint>

#include "agronode/domain/models.hpp"
#include "agronode/shared/status.hpp"

namespace agronode::ports {

class ISensor {
public:
    virtual ~ISensor() = default;
    virtual Status read(domain::SensorReading& reading) = 0;
};

class ITelemetryPublisher {
public:
    virtual ~ITelemetryPublisher() = default;
    virtual Status publish(const domain::Telemetry& telemetry) = 0;
};

class IDeviceStorage {
public:
    virtual ~IDeviceStorage() = default;
    virtual Status load_identity(domain::DeviceIdentity& identity) = 0;
    virtual Status save_identity(const domain::DeviceIdentity& identity) = 0;
};

class IConnectivity {
public:
    virtual ~IConnectivity() = default;
    virtual Status connect() = 0;
    virtual Status disconnect() = 0;
    virtual bool is_connected() const = 0;
};

class IClock {
public:
    virtual ~IClock() = default;
    virtual Status now_ms(std::uint64_t& timestamp_ms) const = 0;
};

} // namespace agronode::ports
