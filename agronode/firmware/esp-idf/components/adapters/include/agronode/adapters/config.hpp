#pragma once

#include <cstdint>

namespace agronode::adapters {

struct WifiConfig {
    const char* ssid;
    const char* password;
};

struct MqttConfig {
    const char* host;
    std::uint16_t port;
    const char* root_ca_pem;
};

struct RegistrationConfig {
    const char* url;
    const char* provisioning_token;
    const char* root_ca_pem;
};

struct NtpConfig {
    const char* server;
};

struct DhtConfig {
    int gpio;
};

struct ActivationConfig {
    int gpio;
    std::uint32_t duration_s;
};

struct FirmwareConfig {
    WifiConfig wifi;
    MqttConfig mqtt;
    RegistrationConfig registration;
    NtpConfig ntp;
    DhtConfig dht;
    ActivationConfig activation;

    std::uint32_t publish_interval_s;
    const char* firmware_version;
};

} // namespace agronode::adapters
