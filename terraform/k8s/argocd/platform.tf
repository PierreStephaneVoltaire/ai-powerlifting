locals {
  platform_helm_apps = {
    gateway = {
      namespace          = var.namespace
      repo_url           = "ghcr.io/nginx/charts"
      chart              = "nginx-gateway-fabric"
      version            = "2.6.3"
      release_name       = "gateway"
      prune              = true
      values_override    = { nginxGateway = { watchNamespaces = [var.namespace, "argocd", "keda"] } }
      ignore_differences = []
    }
    dapr = {
      namespace       = "dapr-system"
      repo_url        = "https://dapr.github.io/helm-charts/"
      chart           = "dapr"
      version         = "1.18.10"
      release_name    = "dapr"
      prune           = true
      values_override = {}
      ignore_differences = [
        {
          group        = ""
          kind         = "Secret"
          name         = "dapr-trust-bundle"
          namespace    = "dapr-system"
          jsonPointers = ["/data"]
        },
        {
          group        = ""
          kind         = "ConfigMap"
          name         = "dapr-trust-bundle"
          namespace    = "dapr-system"
          jsonPointers = ["/data"]
        },
        {
          group             = "admissionregistration.k8s.io"
          kind              = "MutatingWebhookConfiguration"
          name              = "dapr-sidecar-injector"
          jqPathExpressions = [".webhooks[]?.clientConfig.caBundle"]
        }
      ]
    }
    keda = {
      namespace       = "keda"
      repo_url        = "https://kedacore.github.io/charts"
      chart           = "keda"
      version         = "2.18.3"
      release_name    = "keda"
      prune           = true
      values_override = { watchNamespace = var.namespace }
      ignore_differences = [
        {
          group             = "admissionregistration.k8s.io"
          kind              = "ValidatingWebhookConfiguration"
          name              = "keda-admission"
          jqPathExpressions = [".webhooks[]?.clientConfig.caBundle"]
        },
        {
          group        = "apiregistration.k8s.io"
          kind         = "APIService"
          name         = "v1beta1.external.metrics.k8s.io"
          jsonPointers = ["/spec/caBundle"]
        }
      ]
    }
    keda-http = {
      namespace       = "keda"
      repo_url        = "https://kedacore.github.io/charts"
      chart           = "keda-add-ons-http"
      version         = "0.16.0"
      release_name    = "keda-add-ons-http"
      prune           = true
      values_override = { operator = { watchNamespace = var.namespace } }
      ignore_differences = [
        {
          group        = "apps"
          kind         = "Deployment"
          name         = "keda-add-ons-http-interceptor"
          namespace    = "keda"
          jsonPointers = ["/spec/replicas"]
        }
      ]
    }
  }
}

resource "kubectl_manifest" "platform_project" {
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "AppProject"
    metadata   = { name = "nolift-platform", namespace = "argocd" }
    spec = {
      sourceRepos = ["*"]
      destinations = distinct([
        { server = "https://kubernetes.default.svc", namespace = var.namespace },
        { server = "https://kubernetes.default.svc", namespace = "dapr-system" },
        { server = "https://kubernetes.default.svc", namespace = "keda" },
        { server = "https://kubernetes.default.svc", namespace = "argocd" }
      ])
      clusterResourceWhitelist   = [{ group = "*", kind = "*" }]
      namespaceResourceWhitelist = [{ group = "*", kind = "*" }]
    }
  })
  depends_on = [helm_release.argocd]
}

resource "kubectl_manifest" "gateway_api_application" {
  server_side_apply = true
  field_manager     = "terraform"
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "Application"
    metadata   = { name = "nolift-gateway-api", namespace = "argocd", annotations = { "argocd.argoproj.io/compare-options" = "ServerSideDiff=true" } }
    spec = {
      project     = "nolift-platform"
      destination = { server = "https://kubernetes.default.svc", namespace = var.namespace }
      source = {
        repoURL        = local.repo
        targetRevision = var.argocd_target_revision
        path           = "deploy/argocd/platform/gateway-api"
      }
      syncPolicy = merge({
        syncOptions = ["ServerSideApply=true", "RespectIgnoreDifferences=true"]
      }, var.argocd_auto_sync ? { automated = { prune = false, selfHeal = true } } : {})
    }
  })
  depends_on = [kubectl_manifest.platform_project]
}

resource "kubectl_manifest" "platform_helm_application" {
  for_each          = local.platform_helm_apps
  server_side_apply = true
  field_manager     = "terraform"
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "Application"
    metadata   = { name = "nolift-${each.key}", namespace = "argocd", annotations = { "argocd.argoproj.io/compare-options" = "ServerSideDiff=true" } }
    spec = merge(
      {
        project     = "nolift-platform"
        destination = { server = "https://kubernetes.default.svc", namespace = each.value.namespace }
        sources = [
          {
            repoURL        = local.repo
            targetRevision = var.argocd_target_revision
            ref            = "values"
          },
          {
            repoURL        = each.value.repo_url
            chart          = each.value.chart
            targetRevision = each.value.version
            helm = merge(
              {
                releaseName = each.value.release_name
                valueFiles  = ["$values/deploy/argocd/platform/${each.key}/values.yaml"]
              },
              length(each.value.values_override) > 0 ? { valuesObject = each.value.values_override } : {}
            )
          }
        ]
        syncPolicy = merge({
          syncOptions = [
            "ServerSideApply=true",
            "PruneLast=true",
            "ClientSideApplyMigration=false",
            "RespectIgnoreDifferences=true",
            "SkipDryRunOnMissingResource=true"
          ]
        }, var.argocd_auto_sync ? { automated = { prune = each.value.prune, selfHeal = true } } : {})
      },
      length(each.value.ignore_differences) > 0 ? { ignoreDifferences = each.value.ignore_differences } : {}
    )
  })
  depends_on = [kubectl_manifest.platform_project, helm_release.argocd]
}

resource "kubectl_manifest" "platform_config_application" {
  server_side_apply = true
  field_manager     = "terraform"
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "Application"
    metadata   = { name = "nolift-platform-config", namespace = "argocd", annotations = { "argocd.argoproj.io/compare-options" = "ServerSideDiff=true" } }
    spec = {
      project     = "nolift-platform"
      destination = { server = "https://kubernetes.default.svc", namespace = "keda" }
      source = {
        repoURL        = local.repo
        targetRevision = var.argocd_target_revision
        path           = "deploy/argocd/platform/config"
      }
      syncPolicy = merge({
        syncOptions = ["ServerSideApply=true", "PruneLast=true", "ClientSideApplyMigration=false", "FailOnSharedResource=true", "RespectIgnoreDifferences=true", "SkipDryRunOnMissingResource=true"]
      }, var.argocd_auto_sync ? { automated = { prune = true, selfHeal = true } } : {})
    }
  })
  depends_on = [kubectl_manifest.platform_project, kubectl_manifest.platform_helm_application]
}
