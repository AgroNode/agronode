#pragma once

#include "agronode/domain/models.hpp"
#include "agronode/shared/status.hpp"

namespace agronode::application {

class Application {
public:
    explicit Application(domain::Device device);
    Status start() const;

private:
    domain::Device device_;
};

} // namespace agronode::application
