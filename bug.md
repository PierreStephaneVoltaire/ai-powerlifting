# Bugs

## Monitoring stack pods in CrashLoopBackOff (unrelated to LiteLLM rollout)

Observed live in namespace `monitoring` on 2026-12-07:

- **`otel-collector`**: `CrashLoopBackOff` — `Error: invalid configuration: exporters::prometheus: resource_to_telemetry_conversion is disabled by the exporter.prometheus.DisableResourceToTelemetryConversion feature gate; use resource_constant_labels instead` (`deploy/argocd/monitoring/otel-collector.yaml`).
- **`loki`**: `CrashLoopBackOff` — `get segment range: segments are not sequential` in ingester WAL.
