resource "kubernetes_config_map_v1" "grafana_datasources" {
  metadata {
    name      = "grafana-datasources"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
  }

  data = {
    "datasources.yaml" = <<-EOT
apiVersion: 1

deleteDatasources:
  - name: Prometheus
    orgId: 1
  - name: Loki
    orgId: 1
  - name: Tempo
    orgId: 1

datasources:
  - name: Prometheus
    uid: prometheus
    type: prometheus
    access: proxy
    url: http://prometheus.${kubernetes_namespace_v1.monitoring.metadata[0].name}.svc.cluster.local:9090
    isDefault: true
    editable: true
    jsonData:
      timeInterval: 15s
  - name: Loki
    uid: loki
    type: loki
    access: proxy
    url: http://loki.${kubernetes_namespace_v1.monitoring.metadata[0].name}.svc.cluster.local:3100
    editable: true
    jsonData:
      maxLines: 1000
      derivedFields:
        - datasourceUid: tempo
          matcherRegex: "(?:trace_id|traceId)[\"=: ]+([0-9a-f]{32})"
          name: TraceID
          url: "$${__value.raw}"
  - name: Tempo
    uid: tempo
    type: tempo
    access: proxy
    url: http://tempo.${kubernetes_namespace_v1.monitoring.metadata[0].name}.svc.cluster.local:3200
    editable: true
    jsonData:
      tracesToLogsV2:
        datasourceUid: loki
        filterByTraceID: true
        filterBySpanID: false
      tracesToMetrics:
        datasourceUid: prometheus
      nodeGraph:
        enabled: true
    EOT
  }
}

resource "kubernetes_config_map_v1" "grafana_dashboards" {
  metadata {
    name      = "grafana-dashboards"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
  }

  data = {
    "container-logs.json" = <<-EOT
{
  "annotations": {"list": []},
  "editable": true,
  "title": "Container Logs",
  "uid": "container-logs",
  "schemaVersion": 39,
  "tags": ["loki", "kubernetes"],
  "time": {"from": "now-1h", "to": "now"},
  "panels": [
    {
      "datasource": {"type": "loki", "uid": "loki"},
      "fieldConfig": {"defaults": {}, "overrides": []},
      "gridPos": {"h": 24, "w": 24, "x": 0, "y": 0},
      "id": 1,
      "options": {
        "showLabels": true,
        "showTime": true,
        "sortOrder": "Descending",
        "wrapLogMessage": true,
        "prettifyLogMessage": false,
        "enableLogDetails": true,
        "dedupStrategy": "none"
      },
      "targets": [
        {
          "datasource": {"type": "loki", "uid": "loki"},
          "expr": "{namespace=~\"$namespace\", pod=~\"$pod\", container=~\"$container\"}",
          "queryType": "range",
          "refId": "A"
        }
      ],
      "title": "Logs",
      "type": "logs"
    }
  ],
  "templating": {
    "list": [
      {
        "name": "namespace",
        "type": "query",
        "datasource": {"type": "loki", "uid": "loki"},
        "query": "label_values(namespace)",
        "refresh": 1,
        "includeAll": true,
        "multi": true
      },
      {
        "name": "pod",
        "type": "query",
        "datasource": {"type": "loki", "uid": "loki"},
        "query": "label_values(pod)",
        "refresh": 1,
        "includeAll": true,
        "multi": true
      },
      {
        "name": "container",
        "type": "query",
        "datasource": {"type": "loki", "uid": "loki"},
        "query": "label_values(container)",
        "refresh": 1,
        "includeAll": true,
        "multi": true
      }
    ]
  }
}
    EOT

    "dashboards.yaml" = <<-EOT
apiVersion: 1
providers:
  - name: default
    orgId: 1
    folder: Kubernetes
    type: file
    disableDeletion: false
    updateIntervalSeconds: 60
    allowUiUpdates: false
    options:
      path: /etc/grafana/provisioning/dashboards
    EOT

    "node-exporter-full.json"     = file("${path.module}/dashboards/node-exporter-full.json")
    "kube-state-metrics.json"     = file("${path.module}/dashboards/kube-state-metrics.json")
    "kubernetes-pod-metrics.json" = file("${path.module}/dashboards/kubernetes-pod-metrics.json")
    "ai-calls.json"               = file("${path.module}/dashboards/ai-calls.json")
  }
}

resource "kubernetes_persistent_volume_claim_v1" "grafana_data" {
  metadata {
    name      = "grafana-data"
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
        storage = "${var.grafana_storage_gb}Gi"
      }
    }
  }
}

resource "random_password" "grafana_admin" {
  length  = 32
  special = false
}

resource "aws_ssm_parameter" "grafana_admin_password" {
  name  = "/powerlifting/grafana/admin_password"
  type  = "SecureString"
  value = random_password.grafana_admin.result
}

resource "kubernetes_secret_v1" "grafana_admin" {
  metadata {
    name      = "grafana-admin"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
  }

  data = {
    password = random_password.grafana_admin.result
  }
}
