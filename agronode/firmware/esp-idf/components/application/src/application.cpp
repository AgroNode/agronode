#include "agronode/application/application.hpp"

namespace agronode::application {

Application::Application(domain::Device device) : device_(device) {}

Status Application::start() const
{
    if (device_.profile.name.empty()) {
        return Status::invalid_argument;
    }
    return Status::ok;
}

} // namespace agronode::application
