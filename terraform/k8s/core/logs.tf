resource "kubernetes_config_map_v1" "loki_config" {
  metadata {
    name      = "loki-config"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
  }

  data = {
    "loki.yaml" = <<-EOT
auth_enabled: false

server:
  http_listen_port: 3100
  log_level: warn

common:
  path_prefix: /loki
  storage:
    filesystem:
      chunks_directory: /loki/chunks
      rules_directory: /loki/rules
  replication_factor: 1
  ring:
    kvstore:
      store: inmemory

schema_config:
  configs:
    - from: "2024-01-01"
      store: tsdb
      object_store: filesystem
      schema: v13
      index:
        prefix: index_
        period: 24h

limits_config:
  retention_period: ${var.log_retention_days * 24}h
  max_query_length: 721h
  ingestion_rate_mb: 10
  ingestion_burst_size_mb: 20

compactor:
  working_directory: /loki/compactor
  compaction_interval: 10m
  retention_enabled: true
  retention_delete_delay: 2h
  retention_delete_worker_count: 150
  delete_request_store: filesystem
    EOT
  }
}

resource "kubernetes_persistent_volume_claim_v1" "loki_data" {
  metadata {
    name      = "loki-data"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
    annotations = {
      "volume.kubernetes.io/selected-node" = var.node_name
    }
  }

  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class

    resources {
      requests = {
        storage = "${var.loki_storage_gb}Gi"
      }
    }
  }
}

resource "kubernetes_config_map_v1" "promtail_config" {
  metadata {
    name      = "promtail-config"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
  }

  data = {
    "promtail.yaml" = <<-EOT
server:
  http_listen_port: 9080
  grpc_listen_port: 0
  log_level: info

positions:
  filename: /run/promtail/positions.yaml

clients:
  - url: http://loki.${kubernetes_namespace_v1.monitoring.metadata[0].name}.svc.cluster.local:3100/loki/api/v1/push
    batchwait: 1s
    batchsize: 1048576

scrape_configs:
  - job_name: container-logs
    static_configs:
      - targets:
          - localhost
        labels:
          job: container-logs
          __path__: /var/log/containers/*_${var.namespace}_*.log
      - targets:
          - localhost
        labels:
          job: container-logs
          __path__: /var/log/containers/*_${var.runner_namespace}_*.log
    pipeline_stages:
      - cri: {}
      - regex:
          source: filename
          expression: '/var/log/containers/(?P<pod>[^_]+)_(?P<namespace>[^_]+)_(?P<container>.+)-[0-9a-f]{64}\.log$'
      - labels:
          pod:
          namespace:
          container:
    relabel_configs:
      - target_label: __address__
        replacement: localhost
    EOT
  }
}

resource "kubernetes_config_map_v1" "event_exporter_config" {
  metadata {
    name      = "event-exporter-cfg"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
  }

  data = {
    "config.yaml" = <<-EOT
logLevel: info
logFormat: json
maxEventAgeSeconds: 30
omitLookup: true
route:
  routes:
    - match:
        - receiver: "loki"
receivers:
  - name: "loki"
    loki:
      url: http://loki.${kubernetes_namespace_v1.monitoring.metadata[0].name}.svc.cluster.local:3100/loki/api/v1/push
      streamLabels:
        job: kubernetes-events
    EOT
  }
}
