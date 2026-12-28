#include "agronode/esp32_platform/startup_log.hpp"

#include "esp_log.h"

namespace agronode::esp32_platform {

void log_startup(const domain::Device& device, Status status)
{
    constexpr char tag[] = "agronode";
    if (status != Status::ok) {
        ESP_LOGE(tag, "event=startup status=error code=%d", static_cast<int>(status));
        return;
    }
    ESP_LOGI(tag, "event=startup status=ok profile=%.*s identity=unprovisioned",
             static_cast<int>(device.profile.name.size()), device.profile.name.data());
}

} // namespace agronode::esp32_platform
