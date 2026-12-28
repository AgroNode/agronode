#include "unity.h"

void test_greenhouse_profile();
void test_telemetry_preserves_readings();
void test_application_rejects_empty_profile();

static int run_tests()
{
    UNITY_BEGIN();
    RUN_TEST(test_greenhouse_profile);
    RUN_TEST(test_telemetry_preserves_readings);
    RUN_TEST(test_application_rejects_empty_profile);
    return UNITY_END();
}

#ifdef ESP_PLATFORM
extern "C" void app_main()
{
    run_tests();
}
#else
extern "C" void setUp() {}
extern "C" void tearDown() {}

int main()
{
    return run_tests();
}
#endif
