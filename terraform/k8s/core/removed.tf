removed {
  from = helm_release.dapr
  lifecycle { destroy = false }
}
removed {
  from = helm_release.keda
  lifecycle { destroy = false }
}
removed {
  from = helm_release.keda_http_add_on
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_role_v1.keda_assistant_status
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_role_binding_v1.keda_assistant_status
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.keda_interceptor_mtls
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.keda_interceptor_authorization
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.keda_gateway_reference
  lifecycle { destroy = false }
}
removed {
  from = helm_release.cnpg
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.authentik_postgres
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.assistant_postgres
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.litellm_postgres
  lifecycle { destroy = false }
}
removed {
  from = helm_release.authentik_powerlifting
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_job_v1.authentik_powerlifting_bootstrap_token
  lifecycle { destroy = false }
}
removed {
  from = helm_release.runner_controller
  lifecycle { destroy = false }
}
removed {
  from = helm_release.runner_scale_set
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.database_network_policy
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_deployment_v1.grafana
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_v1.grafana
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_deployment_v1.loki
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_v1.loki
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.promtail
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_v1.promtail
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_binding_v1.promtail
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_daemon_set_v1.promtail
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.event_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_v1.event_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_binding_v1.event_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_deployment_v1.event_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.prometheus
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_v1.prometheus
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_binding_v1.prometheus
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_deployment_v1.prometheus
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_v1.prometheus
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.kube_state_metrics
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_v1.kube_state_metrics
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_binding_v1.kube_state_metrics
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_deployment_v1.kube_state_metrics
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_v1.kube_state_metrics
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.node_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_daemon_set_v1.node_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_v1.node_exporter
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.cadvisor
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_daemon_set_v1.cadvisor
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_v1.cadvisor
  lifecycle { destroy = false }
}
