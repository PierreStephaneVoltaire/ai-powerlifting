locals {
  platform_helm_apps = {
    gateway = {
      namespace          = var.namespace
      repo_url           = "ghcr.io/nginx/charts"
      chart              = "nginx-gateway-fabric"
      version            = "2.6.3"
      release_name       = "gateway"
      prune              = true
      values_file        = "values.yaml"
      values_override    = { nginxGateway = { watchNamespaces = [var.namespace, "argocd", "keda", "openbao"] } }
      ignore_differences = []
    }
    dapr = {
      namespace       = "dapr-system"
      repo_url        = "https://dapr.github.io/helm-charts/"
      chart           = "dapr"
      version         = "1.18.10"
      release_name    = "dapr"
      prune           = true
      values_file     = "values.yaml"
      values_override = {}
      ignore_differences = [
        {
          kind         = "Secret"
          name         = "dapr-trust-bundle"
          namespace    = "dapr-system"
          jsonPointers = ["/data"]
        },
        {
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
      version         = "2.21.1"
      release_name    = "keda"
      prune           = true
      values_file     = "values.yaml"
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
      values_file     = "values.yaml"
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
    openbao = {
      namespace    = "openbao"
      repo_url     = "https://openbao.github.io/openbao-helm"
      chart        = "openbao"
      version      = "0.30.8"
      release_name = "openbao"
      prune        = true
      values_override = {
        server = {
          ha = {
            raft = {
              config = <<-EOT
                ui = true

                listener "tcp" {
                  tls_disable = 1
                  address = "[::]:8200"
                  cluster_address = "[::]:8201"
                }

                storage "raft" {
                  path = "/openbao/data"
                }

                seal "static" {
                  current_key_id = "nolift-2026-1"
                  current_key    = "file:///openbao/userconfig/unseal-key/openbao-unseal-key/unseal.key"
                }

                initialize "secrets" {
                  request "mount-kv" {
                    operation = "update"
                    path      = "sys/mounts/secret"
                    data = {
                      type    = "kv"
                      options = { version = "2" }
                    }
                  }
                }

                initialize "auth" {
                  request "admin-policy" {
                    operation = "update"
                    path      = "sys/policies/acl/openbao-admin"
                    data = {
                      policy = "path \"*\" { capabilities = [\"create\", \"read\", \"update\", \"delete\", \"list\", \"sudo\"] }"
                    }
                  }

                  request "enable-kubernetes" {
                    operation = "update"
                    path      = "sys/auth/kubernetes"
                    data = {
                      type = "kubernetes"
                    }
                  }

                  request "kubernetes-config" {
                    operation = "update"
                    path      = "auth/kubernetes/config"
                    data = {
                      kubernetes_host = "https://kubernetes.default.svc:443"
                    }
                  }

                  request "enable-oidc" {
                    operation = "update"
                    path      = "sys/auth/oidc"
                    data = {
                      type = "oidc"
                    }
                  }

                  request "oidc-config" {
                    operation = "update"
                    path      = "auth/oidc/config"
                    data = {
                      oidc_discovery_url = "https://${var.auth_domain}/application/o/openbao/"
                      oidc_client_id     = "nolift-openbao"
                      oidc_response_mode = "form_post"
                      oidc_client_secret = {
                        eval_type   = "string"
                        eval_source = "file"
                        path        = "/openbao/userconfig/openbao-sso/openbao-sso/client_secret"
                      }
                    }
                  }

                  request "oidc-role" {
                    operation = "update"
                    path      = "auth/oidc/role/openbao-admin"
                    data = {
                      role_type             = "oidc"
                      bound_audiences       = ["nolift-openbao"]
                      user_claim            = "email"
                      oidc_scopes           = ["openid", "profile", "email"]
                      allowed_redirect_uris = ["https://${var.secrets_domain}/v1/auth/oidc/oidc/callback"]
                      groups_claim          = "groups"
                      policies              = ["openbao-admin"]
                      num_uses              = 4
                      max_ttl               = "24h"
                    }
                  }
                }

                initialize "database" {
                  request "enable-engine" {
                    operation = "update"
                    path      = "sys/mounts/database"
                    data = {
                      type = "database"
                    }
                  }

                  request "assistant-connection" {
                    operation = "update"
                    path      = "database/config/assistant"
                    data = {
                      plugin_name    = "postgresql-database-plugin"
                      allowed_roles  = ["assistant-app", "assistant-keda-ro"]
                      verify_connection = false
                      connection_url = "postgresql://{{ "{{username}}" }}:{{ "{{password}}" }}@assistant-postgres-rw.powerlifting.svc:5432/assistant?sslmode=require"
                      username       = "vault_admin"
                      password = {
                        eval_type   = "string"
                        eval_source = "file"
                        path        = "/openbao/userconfig/vault-admin/assistant-postgres-vault-admin/password"
                      }
                    }
                  }

                  request "litellm-connection" {
                    operation = "update"
                    path      = "database/config/litellm"
                    data = {
                      plugin_name    = "postgresql-database-plugin"
                      allowed_roles  = ["litellm-app"]
                      verify_connection = false
                      connection_url = "postgresql://{{ "{{username}}" }}:{{ "{{password}}" }}@litellm-postgres-rw.powerlifting.svc:5432/litellm?sslmode=require"
                      username       = "vault_admin"
                      password = {
                        eval_type   = "string"
                        eval_source = "file"
                        path        = "/openbao/userconfig/vault-admin/litellm-postgres-vault-admin/password"
                      }
                    }
                  }

                  request "authentik-connection" {
                    operation = "update"
                    path      = "database/config/authentik"
                    data = {
                      plugin_name    = "postgresql-database-plugin"
                      allowed_roles  = ["authentik-app"]
                      verify_connection = false
                      connection_url = "postgresql://{{ "{{username}}" }}:{{ "{{password}}" }}@authentik-postgres-rw.powerlifting.svc:5432/authentik?sslmode=require"
                      username       = "vault_admin"
                      password = {
                        eval_type   = "string"
                        eval_source = "file"
                        path        = "/openbao/userconfig/vault-admin/authentik-postgres-vault-admin/password"
                      }
                    }
                  }
                }

                initialize "database-roles" {
                  request "assistant-app-role" {
                    operation = "update"
                    path      = "database/roles/assistant-app"
                    data = {
                      db_name               = "assistant"
                      creation_statements   = ["CREATE ROLE \"{{ "{{name}}" }}\" LOGIN PASSWORD '{{ "{{password}}" }}' VALID UNTIL '{{ "{{expiration}}" }}' IN ROLE assistant INHERIT;", "ALTER ROLE \"{{ "{{name}}" }}\" SET ROLE assistant;"]
                      revocation_statements = ["REASSIGN OWNED BY \"{{ "{{name}}" }}\" TO assistant;", "DROP OWNED BY \"{{ "{{name}}" }}\";", "DROP ROLE IF EXISTS \"{{ "{{name}}" }}\";"]
                      default_ttl           = "1h"
                      max_ttl               = "24h"
                    }
                  }

                  request "assistant-keda-ro-role" {
                    operation = "update"
                    path      = "database/roles/assistant-keda-ro"
                    data = {
                      db_name               = "assistant"
                      creation_statements   = ["CREATE ROLE \"{{ "{{name}}" }}\" LOGIN PASSWORD '{{ "{{password}}" }}' VALID UNTIL '{{ "{{expiration}}" }}';", "GRANT CONNECT ON DATABASE assistant TO \"{{ "{{name}}" }}\";", "GRANT USAGE ON SCHEMA public TO \"{{ "{{name}}" }}\";", "GRANT SELECT ON turns, domain_jobs TO \"{{ "{{name}}" }}\";"]
                      revocation_statements = ["REVOKE SELECT ON turns, domain_jobs FROM \"{{ "{{name}}" }}\";", "REVOKE USAGE ON SCHEMA public FROM \"{{ "{{name}}" }}\";", "REVOKE CONNECT ON DATABASE assistant FROM \"{{ "{{name}}" }}\";", "DROP ROLE IF EXISTS \"{{ "{{name}}" }}\";"]
                      default_ttl           = "1h"
                      max_ttl               = "24h"
                    }
                  }

                  request "litellm-app-role" {
                    operation = "update"
                    path      = "database/roles/litellm-app"
                    data = {
                      db_name               = "litellm"
                      creation_statements   = ["CREATE ROLE \"{{ "{{name}}" }}\" LOGIN PASSWORD '{{ "{{password}}" }}' VALID UNTIL '{{ "{{expiration}}" }}' IN ROLE litellm INHERIT;", "ALTER ROLE \"{{ "{{name}}" }}\" SET ROLE litellm;"]
                      revocation_statements = ["REASSIGN OWNED BY \"{{ "{{name}}" }}\" TO litellm;", "DROP OWNED BY \"{{ "{{name}}" }}\";", "DROP ROLE IF EXISTS \"{{ "{{name}}" }}\";"]
                      default_ttl           = "1h"
                      max_ttl               = "24h"
                    }
                  }

                  request "authentik-app-role" {
                    operation = "update"
                    path      = "database/roles/authentik-app"
                    data = {
                      db_name               = "authentik"
                      creation_statements   = ["CREATE ROLE \"{{ "{{name}}" }}\" LOGIN PASSWORD '{{ "{{password}}" }}' VALID UNTIL '{{ "{{expiration}}" }}' IN ROLE authentik INHERIT;", "ALTER ROLE \"{{ "{{name}}" }}\" SET ROLE authentik;"]
                      revocation_statements = ["REASSIGN OWNED BY \"{{ "{{name}}" }}\" TO authentik;", "DROP OWNED BY \"{{ "{{name}}" }}\";", "DROP ROLE IF EXISTS \"{{ "{{name}}" }}\";"]
                      default_ttl           = "1h"
                      max_ttl               = "24h"
                    }
                  }
                }

                initialize "kubernetes-auth" {
                  request "keda-policy" {
                    operation = "update"
                    path      = "sys/policies/acl/openbao-keda"
                    data = {
                      policy = "path \"database/creds/assistant-keda-ro\" { capabilities = [\"read\"] }"
                    }
                  }

                  request "keda-role" {
                    operation = "update"
                    path      = "auth/kubernetes/role/keda"
                    data = {
                      bound_service_account_names      = ["keda-operator"]
                      bound_service_account_namespaces = ["keda"]
                      policies                         = ["openbao-keda"]
                      ttl                              = "1h"
                      max_ttl                          = "24h"
                    }
                  }

                  request "assistant-policy" {
                    operation = "update"
                    path      = "sys/policies/acl/openbao-assistant"
                    data = {
                      policy = "path \"database/creds/assistant-app\" { capabilities = [\"read\"] }"
                    }
                  }

                  request "assistant-role" {
                    operation = "update"
                    path      = "auth/kubernetes/role/pl-assistant"
                    data = {
                      bound_service_account_names      = ["pl-assistant"]
                      bound_service_account_namespaces = ["powerlifting"]
                      policies                         = ["openbao-assistant"]
                      ttl                              = "1h"
                      max_ttl                          = "24h"
                    }
                  }

                  request "litellm-policy" {
                    operation = "update"
                    path      = "sys/policies/acl/openbao-litellm"
                    data = {
                      policy = "path \"database/creds/litellm-app\" { capabilities = [\"read\"] }"
                    }
                  }

                  request "litellm-role" {
                    operation = "update"
                    path      = "auth/kubernetes/role/litellm"
                    data = {
                      bound_service_account_names      = ["litellm"]
                      bound_service_account_namespaces = ["powerlifting"]
                      policies                         = ["openbao-litellm"]
                      ttl                              = "1h"
                      max_ttl                          = "24h"
                    }
                  }

                  request "authentik-policy" {
                    operation = "update"
                    path      = "sys/policies/acl/openbao-authentik"
                    data = {
                      policy = "path \"database/creds/authentik-app\" { capabilities = [\"read\"] }"
                    }
                  }

                  request "authentik-role" {
                    operation = "update"
                    path      = "auth/kubernetes/role/authentik"
                    data = {
                      bound_service_account_names      = ["authentik"]
                      bound_service_account_namespaces = ["powerlifting"]
                      policies                         = ["openbao-authentik"]
                      ttl                              = "1h"
                      max_ttl                          = "24h"
                    }
                  }
                }

                service_registration "kubernetes" {}
              EOT
            }
          }
        }
      }
      values_file        = "values.yaml"
      ignore_differences = []
    }
    vault-secrets-operator = {
      namespace          = "vault-secrets-operator-system"
      repo_url           = "https://helm.releases.hashicorp.com"
      chart              = "vault-secrets-operator"
      version            = "2.0.0"
      release_name       = "vault-secrets-operator"
      prune              = true
      values_override    = {}
      values_file        = "values.yaml"
      ignore_differences = []
    }
  }
}

resource "kubectl_manifest" "platform_project" {
  yaml_body = yamlencode({
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "AppProject"
    metadata   = { name = "nolift-platform", namespace = "argocd" }
    spec = {
      sourceRepos = distinct(concat([local.repo], [for app in values(local.platform_helm_apps) : app.repo_url]))
      destinations = distinct([
        { server = "https://kubernetes.default.svc", namespace = var.namespace },
        { server = "https://kubernetes.default.svc", namespace = "dapr-system" },
        { server = "https://kubernetes.default.svc", namespace = "keda" },
        { server = "https://kubernetes.default.svc", namespace = "argocd" },
        { server = "https://kubernetes.default.svc", namespace = "openbao" },
        { server = "https://kubernetes.default.svc", namespace = "vault-secrets-operator-system" },
        { server = "https://kubernetes.default.svc", namespace = "default" },
        { server = "https://kubernetes.default.svc", namespace = "kube-system" }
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
  force_conflicts   = true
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
                valueFiles  = ["$values/deploy/argocd/platform/${each.key}/${lookup(each.value, "values_file", "values.yaml")}"]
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
