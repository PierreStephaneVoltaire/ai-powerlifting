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
        { group = "apps", kind = "Deployment" }
      ]
      clusterResourceWhitelist = []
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
      source      = { repoURL = local.repo, targetRevision = var.argocd_target_revision, path = "deploy/argocd/monitoring" }
      syncPolicy = merge({
        syncOptions = ["ServerSideApply=true", "PruneLast=true", "ClientSideApplyMigration=false", "FailOnSharedResource=true", "RespectIgnoreDifferences=true"]
      }, var.argocd_auto_sync ? { automated = { prune = true, selfHeal = true } } : {})
    }
  })
  depends_on = [kubectl_manifest.monitoring_project]
}
