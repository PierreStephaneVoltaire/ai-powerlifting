use std::env;
use std::time::Instant;

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::Response;
use http::HeaderMap;
use opentelemetry::propagation::{Extractor, Injector};
use opentelemetry::trace::TracerProvider as _;
use opentelemetry::{KeyValue, global};
use opentelemetry_appender_tracing::layer::OpenTelemetryTracingBridge;
use opentelemetry_otlp::{LogExporter, MetricExporter, SpanExporter};
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::logs::SdkLoggerProvider;
use opentelemetry_sdk::metrics::SdkMeterProvider;
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::SdkTracerProvider;
use tracing::Instrument;
use tracing_opentelemetry::OpenTelemetrySpanExt;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{EnvFilter, Layer};

pub struct OtelGuard {
    tracer: Option<SdkTracerProvider>,
    meter: Option<SdkMeterProvider>,
    logger: Option<SdkLoggerProvider>,
}

impl OtelGuard {
    pub fn shutdown(self) {
        if let Some(tp) = self.tracer {
            let _ = tp.shutdown();
        }
        if let Some(mp) = self.meter {
            let _ = mp.shutdown();
        }
        if let Some(lp) = self.logger {
            let _ = lp.shutdown();
        }
    }
}

pub fn init(default_service_name: &str, default_filter: &str) -> OtelGuard {
    global::set_text_map_propagator(TraceContextPropagator::new());

    let service_name = env::var("OTEL_SERVICE_NAME")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| default_service_name.to_string());

    let env_filter = || {
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(default_filter))
    };

    let fmt_layer = tracing_subscriber::fmt::layer()
        .json()
        .with_filter(env_filter());

    let endpoint_set = env::var("OTEL_EXPORTER_OTLP_ENDPOINT")
        .ok()
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);

    if !endpoint_set {
        let _ = tracing_subscriber::registry().with(fmt_layer).try_init();
        return OtelGuard {
            tracer: None,
            meter: None,
            logger: None,
        };
    }

    let resource = Resource::builder()
        .with_service_name(service_name.clone())
        .with_attribute(KeyValue::new("service.version", "1.0.0"))
        .build();

    let tracer_provider = SpanExporter::builder()
        .with_http()
        .build()
        .ok()
        .map(|exporter| {
            let tp = SdkTracerProvider::builder()
                .with_resource(resource.clone())
                .with_batch_exporter(exporter)
                .build();
            global::set_tracer_provider(tp.clone());
            tp
        });

    let meter_provider = MetricExporter::builder()
        .with_http()
        .build()
        .ok()
        .map(|exporter| {
            let mp = SdkMeterProvider::builder()
                .with_resource(resource.clone())
                .with_periodic_exporter(exporter)
                .build();
            global::set_meter_provider(mp.clone());
            mp
        });

    let logger_provider = LogExporter::builder()
        .with_http()
        .build()
        .ok()
        .map(|exporter| {
            SdkLoggerProvider::builder()
                .with_resource(resource)
                .with_batch_exporter(exporter)
                .build()
        });

    let otel_trace_layer = tracer_provider.as_ref().map(|tp| {
        tracing_opentelemetry::layer()
            .with_tracer(tp.tracer(service_name.clone()))
            .with_filter(env_filter())
    });

    let otel_log_layer = logger_provider
        .as_ref()
        .map(|lp| OpenTelemetryTracingBridge::new(lp).with_filter(env_filter()));

    let _ = tracing_subscriber::registry()
        .with(fmt_layer)
        .with(otel_trace_layer)
        .with(otel_log_layer)
        .try_init();

    OtelGuard {
        tracer: tracer_provider,
        meter: meter_provider,
        logger: logger_provider,
    }
}

pub async fn http_middleware(req: Request, next: Next) -> Response {
    let path = req.uri().path().to_string();
    if path == "/health" || path == "/healthz" {
        return next.run(req).await;
    }

    let method = req.method().as_str().to_string();
    let parent_cx = global::get_text_map_propagator(|prop| {
        prop.extract(&HeaderExtractor(req.headers()))
    });

    let span_name = format!("{method} {path}");
    let span = tracing::info_span!(
        "http.request",
        otel.name = %span_name,
        otel.kind = "server",
        http.request.method = %method,
        url.path = %path,
        http.response.status_code = tracing::field::Empty,
    );
    span.set_parent(parent_cx);

    let started = Instant::now();
    let response = async move {
        let resp = next.run(req).await;
        let status = resp.status().as_u16();
        let duration_secs = started.elapsed().as_secs_f64();
        let duration_ms = started.elapsed().as_millis() as u64;

        tracing::Span::current().record("http.response.status_code", status as i64);

        let meter = global::meter("pl-otel");
        let attrs = [
            KeyValue::new("http.request.method", method.clone()),
            KeyValue::new("url.path", path.clone()),
            KeyValue::new("http.response.status_code", status as i64),
        ];
        meter
            .f64_histogram("http.server.request.duration")
            .with_unit("s")
            .build()
            .record(duration_secs, &attrs);
        meter
            .u64_counter("http.server.request.count")
            .build()
            .add(1, &attrs);

        tracing::info!(
            method = %method,
            path = %path,
            status,
            duration_ms,
            "request"
        );
        resp
    }
    .instrument(span)
    .await;

    response
}

pub fn inject_headers(headers: &mut HeaderMap) {
    let cx = tracing::Span::current().context();
    global::get_text_map_propagator(|prop| {
        prop.inject_context(&cx, &mut HeaderInjector(headers));
    });
}

struct HeaderExtractor<'a>(&'a HeaderMap);

impl Extractor for HeaderExtractor<'_> {
    fn get(&self, key: &str) -> Option<&str> {
        self.0.get(key).and_then(|v| v.to_str().ok())
    }

    fn keys(&self) -> Vec<&str> {
        self.0.keys().map(|k| k.as_str()).collect()
    }
}

struct HeaderInjector<'a>(&'a mut HeaderMap);

impl Injector for HeaderInjector<'_> {
    fn set(&mut self, key: &str, value: String) {
        if let (Ok(name), Ok(val)) = (
            http::header::HeaderName::from_bytes(key.as_bytes()),
            http::header::HeaderValue::from_str(&value),
        ) {
            self.0.insert(name, val);
        }
    }
}
