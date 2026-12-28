#pragma once

#include "agronode/domain/models.hpp"

namespace agronode::domain {

inline constexpr DeviceProfile greenhouse_node_profile{"GreenhouseNode"};
inline constexpr Sensor greenhouse_dht22_sensor{"ambient", "DHT22"};

} // namespace agronode::domain
