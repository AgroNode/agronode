package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	defaultSessionSecret   = "dev-session-secret"
	defaultLoginPassword   = "admin123"
	defaultDBPassword      = "postgres"
	minSessionSecretLength = 32
	minLoginPasswordLength = 12
	minMQTTPasswordLength  = 16
)

type Config struct {
	AppEnv                      string
	AppPort                     string
	LogLevel                    string
	LogFormat                   string
	LogService                  string
	LogEnvironment              string
	SessionSecret               string
	FrontendLoginEmail          string
	FrontendLoginPassword       string
	FrontendOrganizationID      uint
	OrganizationLoginEmail      string
	OrganizationLoginPassword   string
	FrontendSessionTTL          time.Duration
	DBHost                      string
	DBPort                      string
	DBUser                      string
	DBPassword                  string
	DBName                      string
	TSDBHost                    string
	TSDBPort                    string
	TSDBUser                    string
	TSDBPassword                string
	TSDBName                    string
	MQTTBroker                  string
	MQTTTopic                   string
	MQTTUsername                string
	MQTTPassword                string
	MQTTCAFile                  string
	VerneMQWebhookAddr          string
	RegistrationRequireHTTPS    bool
	RegistrationRateLimit       int
	TrustedProxies              string
	DeviceInactivityMin         string
	DeviceWorkerInterval        string
	MQTTActivationTopicTemplate string
	AdminChatLLMEnabled         bool
	AdminChatLLMProvider        string
	AdminChatLLMBaseURL         string
	AdminChatLLMAPIKey          string
	AdminChatLLMModel           string
	AdminChatLLMChatPath        string
	AdminChatLLMSystemPrompt    string
	AdminChatLLMTimeoutSeconds  int
}

func Load() Config {
	return Config{
		AppEnv:                      getEnv("APP_ENV", "dev"),
		AppPort:                     getEnv("APP_PORT", "8080"),
		LogLevel:                    getEnv("LOG_LEVEL", "info"),
		LogFormat:                   getEnv("LOG_FORMAT", "json"),
		LogService:                  getEnv("LOG_SERVICE", "agronode-backend"),
		LogEnvironment:              getEnv("LOG_ENV", "dev"),
		SessionSecret:               getEnv("SESSION_SECRET", defaultSessionSecret),
		FrontendLoginEmail:          getEnv("FRONTEND_LOGIN_EMAIL", "admin@agronode.local"),
		FrontendLoginPassword:       getEnv("FRONTEND_LOGIN_PASSWORD", defaultLoginPassword),
		FrontendOrganizationID:      getEnvUint("FRONTEND_ORGANIZATION_ID", 1),
		OrganizationLoginEmail:      getEnv("ORGANIZATION_LOGIN_EMAIL", ""),
		OrganizationLoginPassword:   getEnv("ORGANIZATION_LOGIN_PASSWORD", ""),
		FrontendSessionTTL:          getEnvDurationHours("FRONTEND_SESSION_TTL_HOURS", 24),
		DBHost:                      getEnv("DB_HOST", "postgres"),
		DBPort:                      getEnv("DB_PORT", "5432"),
		DBUser:                      getEnv("DB_USER", "postgres"),
		DBPassword:                  getEnv("DB_PASSWORD", defaultDBPassword),
		DBName:                      getEnv("DB_NAME", "agronode"),
		TSDBHost:                    getEnv("TSDB_HOST", "timescaledb"),
		TSDBPort:                    getEnv("TSDB_PORT", "5432"),
		TSDBUser:                    getEnv("TSDB_USER", "postgres"),
		TSDBPassword:                getEnv("TSDB_PASSWORD", defaultDBPassword),
		TSDBName:                    getEnv("TSDB_NAME", "agronode_ts"),
		MQTTBroker:                  getEnv("MQTT_BROKER", "tcp://mosquitto:1883"),
		MQTTTopic:                   getEnv("MQTT_TOPIC", "agronode/#"),
		MQTTUsername:                getEnv("MQTT_USERNAME", ""),
		MQTTPassword:                getEnv("MQTT_PASSWORD", ""),
		MQTTCAFile:                  getEnv("MQTT_CA_FILE", ""),
		VerneMQWebhookAddr:          getEnv("VERNEMQ_WEBHOOK_ADDR", ""),
		RegistrationRequireHTTPS:    getEnvBool("DEVICE_REGISTRATION_REQUIRE_HTTPS", true),
		RegistrationRateLimit:       getEnvInt("DEVICE_REGISTRATION_RATE_LIMIT_PER_MIN", 10),
		TrustedProxies:              getEnv("TRUSTED_PROXIES", ""),
		DeviceInactivityMin:         getEnv("DEVICE_INACTIVITY_MIN", "15"),
		DeviceWorkerInterval:        getEnv("DEVICE_WORKER_INTERVAL", "1"),
		MQTTActivationTopicTemplate: getEnv("MQTT_ACTIVATION_TOPIC_TEMPLATE", "agronode/%s/activation"),
		AdminChatLLMEnabled:         getEnvBool("ADMIN_CHAT_LLM_ENABLED", false),
		AdminChatLLMProvider:        getEnv("ADMIN_CHAT_LLM_PROVIDER", "ollama"),
		AdminChatLLMBaseURL:         getEnv("ADMIN_CHAT_LLM_BASE_URL", "http://ollama:11434"),
		AdminChatLLMAPIKey:          getEnv("ADMIN_CHAT_LLM_API_KEY", ""),
		AdminChatLLMModel:           getEnv("ADMIN_CHAT_LLM_MODEL", "llama3.2:1b"),
		AdminChatLLMChatPath:        getEnv("ADMIN_CHAT_LLM_CHAT_COMPLETIONS_PATH", "/v1/chat/completions"),
		AdminChatLLMSystemPrompt:    getEnv("ADMIN_CHAT_LLM_SYSTEM_PROMPT", "You are AgroNode Admin Assistant. Keep answers short, practical, and focused on device telemetry, triggers, MQTT, and operations."),
		AdminChatLLMTimeoutSeconds:  getEnvInt("ADMIN_CHAT_LLM_TIMEOUT_SECONDS", 20),
	}
}

// ParseTrustedProxies reads TRUSTED_PROXIES: comma-separated CIDRs or addresses, empty to trust none.
func (cfg Config) ParseTrustedProxies() ([]netip.Prefix, error) {
	var prefixes []netip.Prefix
	for _, entry := range strings.Split(cfg.TrustedProxies, ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if address, err := netip.ParseAddr(entry); err == nil {
			prefixes = append(prefixes, netip.PrefixFrom(address, address.BitLen()))
			continue
		}
		prefix, err := netip.ParsePrefix(entry)
		if err != nil {
			return nil, fmt.Errorf("TRUSTED_PROXIES: %w", err)
		}
		prefixes = append(prefixes, prefix)
	}

	return prefixes, nil
}

// Validate rejects the publicly known development secrets when APP_ENV=production.
func (cfg Config) Validate() error {
	if !strings.EqualFold(strings.TrimSpace(cfg.AppEnv), "production") {
		return nil
	}

	var problems []error
	if cfg.SessionSecret == defaultSessionSecret || len(cfg.SessionSecret) < minSessionSecretLength {
		problems = append(problems, fmt.Errorf("SESSION_SECRET must be a private value of at least %d characters", minSessionSecretLength))
	}
	if cfg.FrontendLoginPassword == defaultLoginPassword || len(cfg.FrontendLoginPassword) < minLoginPasswordLength {
		problems = append(problems, fmt.Errorf("FRONTEND_LOGIN_PASSWORD must be a private value of at least %d characters", minLoginPasswordLength))
	}
	if cfg.DBPassword == defaultDBPassword {
		problems = append(problems, errors.New("DB_PASSWORD must not be the default"))
	}
	if cfg.TSDBPassword == defaultDBPassword {
		problems = append(problems, errors.New("TSDB_PASSWORD must not be the default"))
	}
	// The webhook listener is on only when the broker requires credentials.
	if cfg.VerneMQWebhookAddr != "" && (cfg.MQTTUsername == "" || len(cfg.MQTTPassword) < minMQTTPasswordLength) {
		problems = append(problems, fmt.Errorf("MQTT_USERNAME must be set and MQTT_PASSWORD must be a private value of at least %d characters", minMQTTPasswordLength))
	}

	return errors.Join(problems...)
}

func NewLogger(level, format, service, environment string) *slog.Logger {
	logLevel := slog.LevelInfo

	switch strings.ToLower(level) {
	case "debug":
		logLevel = slog.LevelDebug
	case "warn":
		logLevel = slog.LevelWarn
	case "error":
		logLevel = slog.LevelError
	}

	var handler slog.Handler
	if strings.EqualFold(strings.TrimSpace(format), "text") {
		handler = slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: logLevel})
	} else {
		handler = slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: logLevel})
	}

	logger := slog.New(handler)
	if strings.TrimSpace(service) != "" {
		logger = logger.With("service", strings.TrimSpace(service))
	}
	if strings.TrimSpace(environment) != "" {
		logger = logger.With("env", strings.TrimSpace(environment))
	}

	return logger
}

func getEnv(key, fallback string) string {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	return value
}

func getEnvUint(key string, fallback uint) uint {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	parsed, err := strconv.ParseUint(value, 10, 64)
	if err != nil || parsed == 0 {
		return fallback
	}

	return uint(parsed)
}

func getEnvDurationHours(key string, fallbackHours int) time.Duration {
	value := os.Getenv(key)
	if value == "" {
		return time.Duration(fallbackHours) * time.Hour
	}

	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 {
		return time.Duration(fallbackHours) * time.Hour
	}

	return time.Duration(parsed) * time.Hour
}

func getEnvBool(key string, fallback bool) bool {
	value := strings.TrimSpace(strings.ToLower(os.Getenv(key)))
	if value == "" {
		return fallback
	}

	switch value {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return fallback
	}
}

func getEnvInt(key string, fallback int) int {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}

	parsed, err := strconv.Atoi(value)
	if err != nil {
		return fallback
	}

	return parsed
}
