package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	defaultLeaseTTLSeconds = 1800
	defaultHTTPAddr        = ":8000"
	defaultLogLevel        = "info"
	defaultDaprHTTPPort    = "3500"
	defaultDaprStateStore  = "cline-dispatcher-state"
)

type Config struct {
	HTTPAddr           string
	LogLevel           string
	DaprHTTPPort       string
	DaprStateStore     string
	ClineWorkerToken   string
	JobTokenPrivateKey string
	OperatorPerson     string
	LeaseTTL           time.Duration
}

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

func leaseTTL() time.Duration {
	raw := env("LEASE_TTL_SECONDS", strconv.Itoa(defaultLeaseTTLSeconds))
	seconds, err := strconv.Atoi(raw)
	if err != nil || seconds <= 0 {
		return time.Duration(defaultLeaseTTLSeconds) * time.Second
	}
	return time.Duration(seconds) * time.Second
}

func Load() Config {
	return Config{
		HTTPAddr:           env("HTTP_ADDR", defaultHTTPAddr),
		LogLevel:           env("LOG_LEVEL", defaultLogLevel),
		DaprHTTPPort:       env("DAPR_HTTP_PORT", defaultDaprHTTPPort),
		DaprStateStore:     env("DAPR_STATE_STORE", defaultDaprStateStore),
		ClineWorkerToken:   env("CLINE_WORKER_TOKEN", ""),
		JobTokenPrivateKey: env("PL_JOB_TOKEN_PRIVATE_KEY", ""),
		OperatorPerson:     env("PL_OPERATOR_PERSON", ""),
		LeaseTTL:           leaseTTL(),
	}
}
