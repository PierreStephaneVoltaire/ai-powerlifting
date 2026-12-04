removed {
  from = kubernetes_service_account_v1.portal
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.registry_refresher
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_role_v1.registry_refresher
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_role_binding_v1.registry_refresher
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_service_account_v1.runner
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cluster_role_binding_v1.runner_cluster
  lifecycle { destroy = false }
}
