import { NodeSDK } from '@opentelemetry/sdk-node'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto'
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics'
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs'
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http'
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express'
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici'
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions'

const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.replace(/\/$/, '')
const serviceName = process.env.OTEL_SERVICE_NAME || 'powerlifting-app-backend'

const sdk = new NodeSDK({
  resource: resourceFromAttributes({
    [ATTR_SERVICE_NAME]: serviceName,
    [ATTR_SERVICE_VERSION]: '1.0.0',
  }),
  ...(otlpEndpoint
    ? {
        traceExporter: new OTLPTraceExporter({ url: `${otlpEndpoint}/v1/traces` }),
        metricReaders: [
          new PeriodicExportingMetricReader({
            exporter: new OTLPMetricExporter({ url: `${otlpEndpoint}/v1/metrics` }),
            exportIntervalMillis: 15000,
          }),
        ],
        logRecordProcessors: [
          new BatchLogRecordProcessor({
            exporter: new OTLPLogExporter({ url: `${otlpEndpoint}/v1/logs` }),
          }),
        ],
      }
    : {}),
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (req) => req.url === '/health' || req.url === '/healthz',
    }),
    new ExpressInstrumentation(),
    new UndiciInstrumentation(),
    new PinoInstrumentation({
      logKeys: {
        traceId: 'trace_id',
        spanId: 'span_id',
        traceFlags: 'trace_flags',
      },
    }),
  ],
})

sdk.start()

const shutdown = () => {
  sdk.shutdown().catch(() => {})
}

process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
