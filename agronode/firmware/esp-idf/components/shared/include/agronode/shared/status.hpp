#pragma once

namespace agronode {

enum class Status {
    ok,
    invalid_argument,
    not_ready,
    not_found,
    io_error,
    timeout,
};

} // namespace agronode
