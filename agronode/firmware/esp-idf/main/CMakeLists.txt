if(NOT EXISTS "${CMAKE_CURRENT_LIST_DIR}/root_ca.pem")
    message(FATAL_ERROR
        "Missing root_ca.pem. Copy main/root_ca.pem.example to main/root_ca.pem."
    )
endif()

idf_component_register(
    SRCS "main.cpp"
    PRIV_REQUIRES application esp32_platform adapters esp_app_format log
    EMBED_TXTFILES "root_ca.pem"
)
