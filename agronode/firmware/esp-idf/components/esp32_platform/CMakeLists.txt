idf_component_register(SRCS "src/startup_log.cpp"
                       INCLUDE_DIRS "include"
                       REQUIRES domain shared
                       PRIV_REQUIRES log
                       REQUIRED_IDF_TARGETS esp32)
