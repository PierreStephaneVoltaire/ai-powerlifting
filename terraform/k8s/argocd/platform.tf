locals {
  platform_helm_apps = {
    gateway = {
      namespace          = var.namespace
      repo_url           = "ghcr.io/nginx/charts"
      chart              = "nginx-gateway-fabric"
      version            = "2.6.3"
      release_name       = "gateway"
      create_namespace   = false
      prune              = true
      values_override    = { nginxGateway = { watchNamespaces = [var.namespace, "argocd", "keda"] } }
      ignore_differences = []
    }
    cnpg = {
      namespace        = "cnpg-system"
      repo_url         = "https://cloudnative-pg.github.io/charts"
      chart            = "cloudnative-pg"
      version          = "0.29.0"
      release_name     = "cnpg"
      create_namespace = true
      prune            = true
      values_override  = {}
      ignore_differences = [
        {
          group             = "admissionregistration.k8s.io"
          kind              = "MutatingWebhookConfiguration"
          name              = "cnpg-mutating-webhook-configuration"
          jqPathExpressions = [".webhooks[]?.clientConfig.caBundle"]
        },
        {
          group             = "admissionregistration.k8s.io"
          kind              = "ValidatingWebhookConfiguration"
          name              = "cnpg-validating-webhook-configuration"
          jqPathExpressions = [".webhooks[]?.clientConfig.caBundle"]
        }
      ]
    }
    dapr = {
      namespace        = "dapr-system"
      repo_url         = "https://dapr.github.io/helm-charts/"
      chart            = "dapr"
      version          = "1.18.10"
      release_name     = "dapr"
      create_namespace = false
      prune            = true
      values_override  = {}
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
      namespace        = "keda"
      repo_url         = "https://kedacore.github.io/charts"
      chart            = "keda"
      version          = "2.18.3"
      release_name     = "keda"
      create_namespace = false
      prune            = true
      values_override  = { watchNamespace = var.namespace }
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
      namespace        = "keda"
      repo_url         = "https://kedacore.github.io/charts"
      chart            = "keda-add-ons-http"
      version          = "0.16.0"
      release_name     = "keda-add-ons-http"
      create_namespace = false
      prune            = true
      values_override  = { operator = { watchNamespace = var.namespace } }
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
    authentik = {
      namespace          = var.namespace
      repo_url           = "https://charts.goauthentik.io"
      chart              = "authentik"
      version            = "2026.5.3"
      release_name       = "authentik"
      create_namespace   = false
      prune              = true
      values_override    = {}
      ignore_differences = []
    }
    arc = {
      namespace          = var.core_inputs.runner_namespace
      repo_url           = "ghcr.io/actions/actions-runner-controller-charts"
      chart              = "gha-runner-scale-set-controller"
      version            = "0.15.1"
      release_name       = "arc"
      create_namespace   = false
      prune              = true
      values_override    = {}
      ignore_differences = []
    }
    runner = {
      namespace        = var.core_inputs.runner_namespace
      repo_url         = "ghcr.io/actions/actions-runner-controller-charts"
      chart            = "gha-runner-scale-set"
      version          = "0.15.1"
      release_name     = var.core_inputs.runner_name
      create_namespace = false
      prune            = false
      values_override = {
        githubConfigUrl = var.core_inputs.runner_repository_url
        controllerServiceAccount = {
          namespace = var.core_inputs.runner_namespace
          name      = "arc-gha-rs-controller"
        }
      }
      ignore_differences = [
        {
          group     = "actions.github.com"
          kind      = "AutoscalingRunnerSet"
          name      = var.core_inputs.runner_name
          namespace = var.core_inputs.runner_namespace
          jqPathExpressions = [
            ".metadata.annotations.\"runner-scale-set-id\"",
            ".metadata.annotations.\"actions.github.com/runner-group-name\"",
            ".metadata.annotations.\"actions.github.com/runner-scale-set-name\"",
            ".metadata.labels.\"actions.github.com/organization\"",
            ".metadata.labels.\"actions.github.com/repository\"",
            ".spec.runnerScaleSetName"
          ]
        }
      ]
    }
  }

  platform_config_patches = var.core_inputs.runner_namespace == "powerlifting-runner" ? [] : [
    {
      target = { kind = "ServiceAccount", name = "powerlifting-deployer" }
      patch  = yamlencode([{ op = "replace", path = "/metadata/namespace", value = var.core_inputs.runner_namespace }])
    },
    {
      target = { kind = "ClusterRoleBinding", name = "powerlifting-deployer" }
      patch  = yamlencode([{ op = "replace", path = "/subjects/0/namespace", value = var.core_inputs.runner_namespace }])
    }
  ]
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
        { server = "https://kubernetes.default.svc", namespace = "cnpg-system" },
        { server = "https://kubernetes.default.svc", namespace = "argocd" },
        { server = "https://kubernetes.default.svc", namespace = var.core_inputs.runner_namespace }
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
          syncOptions = compact([
            "ServerSideApply=true",
            "PruneLast=true",
            "ClientSideApplyMigration=false",
            "RespectIgnoreDifferences=true",
            "SkipDryRunOnMissingResource=true",
            each.value.create_namespace ? "CreateNamespace=true" : ""
          ])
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
      source = merge(
        {
          repoURL        = local.repo
          targetRevision = var.argocd_target_revision
          path           = "deploy/argocd/platform/config"
        },
        length(local.platform_config_patches) > 0 ? { kustomize = { patches = local.platform_config_patches } } : {}
      )
      ignoreDifferences = [
        {
          group        = "batch"
          kind         = "Job"
          name         = "authentik-bootstrap-token"
          namespace    = var.namespace
          jsonPointers = ["/spec/selector", "/spec/template/metadata/labels"]
        }
      ]
      syncPolicy = merge({
        syncOptions = ["ServerSideApply=true", "PruneLast=true", "ClientSideApplyMigration=false", "FailOnSharedResource=true", "RespectIgnoreDifferences=true", "SkipDryRunOnMissingResource=true"]
      }, var.argocd_auto_sync ? { automated = { prune = true, selfHeal = true } } : {})
    }
  })
  depends_on = [kubectl_manifest.platform_project, kubectl_manifest.platform_helm_application]
}
