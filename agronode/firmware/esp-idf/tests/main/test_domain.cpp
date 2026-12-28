#include "unity.h"

#include "agronode/application/application.hpp"
#include "agronode/domain/greenhouse_profile.hpp"

using namespace agronode;
using namespace agronode::domain;

void test_greenhouse_profile()
{
    const Device device{{"node-1"}, greenhouse_node_profile};
    TEST_ASSERT_EQUAL_STRING("node-1", device.identity.id.data());
    TEST_ASSERT_EQUAL_STRING("GreenhouseNode", device.profile.name.data());
    TEST_ASSERT_EQUAL_STRING("DHT22", greenhouse_dht22_sensor.type.data());
    TEST_ASSERT_TRUE(application::Application{device}.start() == Status::ok);
}

void test_telemetry_preserves_readings()
{
    const Measurement measurements[] = {
        {MeasurementKind::temperature, 23.5f, MeasurementUnit::celsius},
        {MeasurementKind::relative_humidity, 60.0f, MeasurementUnit::percent},
    };
    const SensorReading readings[] = {{greenhouse_dht22_sensor, 1234, measurements, 2}};
    const Telemetry telemetry{{"node-1"}, readings, 1};

    TEST_ASSERT_EQUAL_UINT(1, telemetry.reading_count);
    TEST_ASSERT_EQUAL_UINT(2, telemetry.readings[0].measurement_count);
    TEST_ASSERT_EQUAL_UINT64(1234, telemetry.readings[0].timestamp_ms);
    TEST_ASSERT_TRUE(telemetry.readings[0].measurements[0].kind == MeasurementKind::temperature);
    TEST_ASSERT_TRUE(telemetry.readings[0].measurements[1].unit == MeasurementUnit::percent);
    TEST_ASSERT_TRUE(telemetry.readings[0].measurements[0].value == 23.5f);
}

void test_application_rejects_empty_profile()
{
    const Device device{{}, {}};
    TEST_ASSERT_TRUE(application::Application{device}.start() == Status::invalid_argument);
}
