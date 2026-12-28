#include "sdkconfig.h"
#include "esp_app_desc.h"
#include "esp_log.h"

#include "agronode/adapters/config.hpp"
#include "agronode/application/application.hpp"
#include "agronode/domain/greenhouse_profile.hpp"
#include "agronode/esp32_platform/startup_log.hpp"

extern const char root_ca_pem_start[]
    asm("_binary_root_ca_pem_start");

extern "C" void app_main()
{
    static const agronode::adapters::FirmwareConfig config{
        {
            CONFIG_AGRONODE_WIFI_SSID,
            CONFIG_AGRONODE_WIFI_PASSWORD
        },
        {
            CONFIG_AGRONODE_MQTT_HOST,
            CONFIG_AGRONODE_MQTT_PORT,
            root_ca_pem_start
        },
        {
            CONFIG_AGRONODE_REGISTRATION_URL,
            CONFIG_AGRONODE_PROVISIONING_TOKEN,
            root_ca_pem_start
        },
        {CONFIG_AGRONODE_NTP_SERVER},
        {CONFIG_AGRONODE_DHT_GPIO},
        {
            CONFIG_AGRONODE_ACTIVATION_GPIO,
            CONFIG_AGRONODE_ACTIVATION_DURATION_S
        },
        CONFIG_AGRONODE_PUBLISH_INTERVAL_S,
        esp_app_get_description()->version
    };

    ESP_LOGI("agronode", "Firmware version: %s",
             config.firmware_version);

    const agronode::domain::Device device{
        {},
        agronode::domain::greenhouse_node_profile
    };

    const agronode::application::Application application{device};
    const agronode::Status status = application.start();

    agronode::esp32_platform::log_startup(device, status);
}
