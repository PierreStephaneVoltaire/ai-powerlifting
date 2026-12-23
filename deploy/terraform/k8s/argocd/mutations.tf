data "aws_ssm_parameter" "csp_media_base_url" {
  name = "/powerlifting/media/cloudfront-base-url"
}

data "aws_ecr_image" "lobehub" {
  repository_name = "lobehub"
  image_tag       = "latest"
}

locals {
  chat_domain           = replace(var.llm_domain, "/^[^.]+\\./", "chat.")
  objects_domain        = replace(var.llm_domain, "/^[^.]+\\./", "objects.")
  gateway_domain        = replace(var.llm_domain, "/^[^.]+\\./", "gateway.")
  device_gateway_domain = replace(var.llm_domain, "/^[^.]+\\./", "device-gateway.")
  hosts                 = { app = var.app_domain, auth = var.auth_domain, llm = var.llm_domain, chat = local.chat_domain, objects = local.objects_domain, "device-gateway" = local.device_gateway_domain, gateway = local.gateway_domain, argocd = var.argocd_domain, secrets = var.secrets_domain }
  lobehub_version_tags  = sort([for t in data.aws_ecr_image.lobehub.image_tags : t if can(regex("^[0-9]+\\.[0-9]+\\.[0-9]+$", t))])
  lobehub_image         = length(local.lobehub_version_tags) > 0 ? "${local.ecr}/lobehub:${local.lobehub_version_tags[length(local.lobehub_version_tags) - 1]}@${data.aws_ecr_image.lobehub.image_digest}" : data.aws_ecr_image.lobehub.image_uri
  private_values = {
    app_domain                = var.app_domain
    auth_domain               = var.auth_domain
    csp_media_origin          = regex("^https://[a-z0-9.-]+", nonsensitive(data.aws_ssm_parameter.csp_media_base_url.value))
    llm_domain                = var.llm_domain
    chat_domain               = local.chat_domain
    chat_url                  = "https://${local.chat_domain}"
    chat_auth_url             = "https://${local.chat_domain}/api/auth"
    objects_domain            = local.objects_domain
    objects_url               = "https://${local.objects_domain}"
    gateway_domain            = local.gateway_domain
    agent_gateway_url         = "https://${local.gateway_domain}"
    device_gateway_domain     = local.device_gateway_domain
    device_gateway_url        = "https://${local.device_gateway_domain}"
    lobechat_auth_issuer      = "https://${var.auth_domain}/application/o/lobechat/"
    mcp_authentik_issuer      = "https://${var.auth_domain}/application/o/nolift-mcp/"
    mcp_resource_url          = "https://${var.llm_domain}/mcp"
    lobechat_models_json      = var.app_inputs.lobechat_models_json
    lobechat_model_list       = var.app_inputs.lobechat_model_list
    lobechat_mcp_aliases_json = var.app_inputs.lobechat_mcp_aliases_json
    region                    = var.region
    ecr_registry              = local.ecr
    dataset_bucket            = var.dataset_bucket
    reference_bucket          = "powerlifting-reference-documents-${data.aws_caller_identity.current.account_id}-${var.region}"
    reference_vector_bucket   = "powerlifting-reference-vectors-${data.aws_caller_identity.current.account_id}-${var.region}"
    job_token_public_key      = var.app_inputs.job_token_public_key
    mcp_aliases               = var.app_inputs.mcp_aliases
    mcp_aliases_json          = var.app_inputs.mcp_aliases_json
    llm_url                   = "https://${var.llm_domain}"
    authorization_endpoint    = "https://${var.auth_domain}/application/o/authorize/"
    token_endpoint            = "https://${var.auth_domain}/application/o/token/"
    userinfo_endpoint         = "https://${var.auth_domain}/application/o/userinfo/"
    litellm_checksum          = var.app_inputs.litellm_checksum
    litellm_skills_checksum   = var.app_inputs.litellm_skills_checksum
    litellm_keys_checksum     = var.app_inputs.litellm_keys_checksum
    litellm_secret_checksum   = var.app_inputs.litellm_secret_checksum
    lobechat_checksum         = var.app_inputs.lobechat_checksum
    tunnel_checksum           = var.network_inputs.tunnel_checksum
    litellm_image             = var.litellm_image
    lobehub_image             = local.lobehub_image
    grafana_datasources_hash  = var.core_inputs.grafana_datasources_hash
    grafana_dashboards_hash   = var.core_inputs.grafana_dashboards_hash
    promtail_config_hash      = var.core_inputs.promtail_config_hash
    prometheus_config_hash    = var.core_inputs.prometheus_config_hash
    metrics_retention_days    = tostring(var.core_inputs.metrics_retention_days)
  }

  workload_patches = { for app, workloads in local.workloads : app => [
    for w in workloads : {
      target = { kind = w.kind, name = w.name }
      patch = w.kind == "CronJob" ? yamlencode({
        apiVersion = w.api_version
        kind       = w.kind
        metadata   = { name = w.name }
        spec = {
          jobTemplate = {
            spec = {
              template = {
                metadata = merge(
                  w.aws ? { labels = { "nolift.io/aws-workload" = null } } : {},
                  length(w.annotations) > 0 ? { annotations = { for k, v in w.annotations : k => local.private_values[v] } } : {}
                )
                spec = {
                  containers = [for c in w.containers : merge(
                    { name = c.name },
                    can(regex(local.ecr_pattern, c.image)) ? { image = "${local.ecr}/${c.image}:latest" } : {},
                    startswith(c.image, local.marker) ? { image = local.private_values[trimprefix(c.image, local.marker)] } : {},
                    length(c.private_env) > 0 || (w.aws && c.aws_mount) ? {
                      env = [for name in distinct(concat(c.env, w.aws && c.aws_mount ? keys(module.workload_aws[w.sa].env) : [])) : merge(
                        { name = name },
                        contains(keys(c.private_env), name) ? { value = local.private_values[c.private_env[name]] } : {},
                        w.aws && c.aws_mount ? (contains(keys(module.workload_aws[w.sa].env), name) ? { value = module.workload_aws[w.sa].env[name] } : {}) : {}
                      )]
                    } : {}
                  )]
                }
              }
            }
          }
        }
        }) : yamlencode({
        apiVersion = w.api_version
        kind       = w.kind
        metadata   = { name = w.name }
        spec = {
          template = {
            metadata = merge(
              w.aws ? { labels = { "nolift.io/aws-workload" = null } } : {},
              length(w.annotations) > 0 ? { annotations = { for k, v in w.annotations : k => local.private_values[v] } } : {}
            )
            spec = {
              containers = [for c in w.containers : merge(
                { name = c.name },
                can(regex(local.ecr_pattern, c.image)) ? { image = "${local.ecr}/${c.image}:latest" } : {},
                startswith(c.image, local.marker) ? { image = local.private_values[trimprefix(c.image, local.marker)] } : {},
                length(c.private_env) > 0 || (w.aws && c.aws_mount) ? {
                  env = [for name in distinct(concat(c.env, w.aws && c.aws_mount ? keys(module.workload_aws[w.sa].env) : [])) : merge(
                    { name = name },
                    contains(keys(c.private_env), name) ? { value = local.private_values[c.private_env[name]] } : {},
                    w.aws && c.aws_mount ? (contains(keys(module.workload_aws[w.sa].env), name) ? { value = module.workload_aws[w.sa].env[name] } : {}) : {}
                  )]
                } : {}
              )]
            }
          }
        }
      })
    } if w.aws || length(w.annotations) > 0 || anytrue([for c in w.containers : can(regex(local.ecr_pattern, c.image)) || startswith(c.image, local.marker) || length(c.private_env) > 0])
  ] }

  monitoring_annotation_patches = [
    for w in local.monitoring_workloads : {
      target = { kind = w.kind, name = w.name }
      patch = yamlencode({
        apiVersion = w.api_version
        kind       = w.kind
        metadata   = { name = w.name }
        spec = {
          template = {
            metadata = {
              annotations = { for k, v in w.annotations : k => local.private_values[v] }
            }
          }
        }
      })
    } if length(w.annotations) > 0
  ]

  monitoring_retention_patches = [{
    target = { kind = "Deployment", name = "prometheus" }
    patch = yamlencode({
      apiVersion = "apps/v1"
      kind       = "Deployment"
      metadata   = { name = "prometheus" }
      spec = {
        template = {
          spec = {
            containers = [{
              name = "prometheus"
              env = [{
                name  = "METRICS_RETENTION_DAYS"
                value = tostring(var.core_inputs.metrics_retention_days)
              }]
            }]
          }
        }
      }
    })
  }]

  monitoring_mutations = concat(local.monitoring_annotation_patches, local.monitoring_retention_patches)

  route_patches = { for app, routes in local.routes : app => [
    for name, host in routes : {
      target = { kind = "HTTPRoute", name = name }
      patch  = yamlencode([{ op = "replace", path = "/spec/hostnames", value = [local.hosts[host]] }])
    }
  ] }

  edge_csp_patches = { for app, docs in local.docs : app => flatten([
    for doc in docs : [
      for rule_idx, rule in doc.spec.rules : [
        for filter_idx, f in try(rule.filters, []) : [
          for hdr_idx, hdr in try(f.responseHeaderModifier.set, []) : {
            target = { kind = "HTTPRoute", name = doc.metadata.name }
            patch = yamlencode([{
              op   = "replace"
              path = "/spec/rules/${rule_idx}/filters/${filter_idx}/responseHeaderModifier/set/${hdr_idx}/value"
              value = replace(
                replace(hdr.value, "${local.marker}auth_domain", local.private_values.auth_domain),
                "${local.marker}csp_media_origin", local.private_values.csp_media_origin
              )
            }])
          } if hdr.name == "Content-Security-Policy-Report-Only"
        ] if f.type == "ResponseHeaderModifier"
      ]
    ] if doc.kind == "HTTPRoute" && doc.metadata.name == "powerlifting-app"
  ]) }

  mutations = { for app in local.apps : app => concat(
    local.workload_patches[app],
    local.route_patches[app],
    local.edge_csp_patches[app],
    local.policy_patches[app],
    local.waypoint_patches[app],
    local.external_egress_patches[app]
  ) }
}
