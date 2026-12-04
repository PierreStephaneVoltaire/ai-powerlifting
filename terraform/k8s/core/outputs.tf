output "namespace" {
  value = kubernetes_namespace_v1.powerlifting.metadata[0].name
}

output "registry_server" {
  value = local.registry_server
}

output "runner_label" {
  value = var.runner_name
}

output "grafana_url" {
  value = "http://localhost:3000"
}

output "manifest_inputs" {
  value = {
    grafana_datasources_hash = sha256(kubernetes_config_map_v1.grafana_datasources.data["datasources.yaml"])
    grafana_dashboards_hash  = sha256(jsonencode(kubernetes_config_map_v1.grafana_dashboards.data))
    promtail_config_hash     = sha256(kubernetes_config_map_v1.promtail_config.data["promtail.yaml"])
    prometheus_config_hash   = sha256(kubernetes_config_map_v1.prometheus_config.data["prometheus.yml"])
    metrics_retention_days   = var.metrics_retention_days
    runner_namespace         = var.runner_namespace
    runner_name              = var.runner_name
    runner_repository_url    = var.runner_repository_url
    database_ingress         = var.network_policy_ingress_databases
    database_egress          = var.network_policy_egress_databases
  }

  precondition {
    condition     = length(var.network_policy_egress_databases) == 0 || length(var.kubernetes_api_cidrs) > 0
    error_message = "Set kubernetes_api_cidrs before isolating workloads that call the Kubernetes API."
  }
}
