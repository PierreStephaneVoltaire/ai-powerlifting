resource "kubectl_manifest" "monitoring_project" {
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "AppProject"
    metadata   = { name = "nolift-monitoring", namespace = "argocd" }
    spec = {
      sourceRepos = [local.repo]
      destinations = [
        { server = "https://kubernetes.default.svc", namespace = "monitoring" }
      ]
      namespaceResourceWhitelist = [
        { group = "", kind = "ConfigMap" },
        { group = "", kind = "Service" },
        { group = "", kind = "ServiceAccount" },
        { group = "apps", kind = "DaemonSet" },
        { group = "apps", kind = "Deployment" }
      ]
      clusterResourceWhitelist = [
        { group = "rbac.authorization.k8s.io", kind = "ClusterRole" },
        { group = "rbac.authorization.k8s.io", kind = "ClusterRoleBinding" }
      ]
    }
  })
  depends_on = [helm_release.argocd]
}

resource "kubectl_manifest" "monitoring_application" {
  server_side_apply = true
  field_manager     = "terraform"
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "Application"
    metadata   = { name = "nolift-monitoring", namespace = "argocd", annotations = { "argocd.argoproj.io/compare-options" = "ServerSideDiff=true" } }
    spec = {
      project     = "nolift-monitoring"
      destination = { server = "https://kubernetes.default.svc", namespace = "monitoring" }
      source = {
        repoURL        = local.repo
        targetRevision = var.argocd_target_revision
        path           = "deploy/argocd/monitoring"
        kustomize      = { patches = local.monitoring_mutations }
      }
      syncPolicy = merge({
        syncOptions = ["ServerSideApply=true", "PruneLast=true", "ClientSideApplyMigration=false", "FailOnSharedResource=true", "RespectIgnoreDifferences=true"]
      }, var.argocd_auto_sync ? { automated = { prune = true, selfHeal = true } } : {})
    }
  })
  lifecycle {
    precondition {
      condition     = length(setsubtract(local.monitoring_placeholder_keys, keys(local.private_values))) == 0
      error_message = "A monitoring manifest contains an unknown private marker."
    }
  }
  depends_on = [kubectl_manifest.monitoring_project]
}
