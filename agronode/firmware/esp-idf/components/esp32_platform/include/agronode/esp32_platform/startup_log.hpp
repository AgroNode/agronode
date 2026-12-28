#pragma once

#include "agronode/domain/models.hpp"
#include "agronode/shared/status.hpp"

namespace agronode::esp32_platform {

void log_startup(const domain::Device& device, Status status);

} // namespace agronode::esp32_platform
