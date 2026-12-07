variable "litellm_mcp_servers" {
  type = map(object({
    url           = string
    extra_headers = optional(list(string), ["authorization"])
  }))
  default = {}
}

locals {
  litellm_mcp_domains = ["sessions", "program", "competition", "profile", "glossary", "templates", "goals", "performance", "lift-profiles", "weight-log", "federation", "calculations"]
  litellm_mcp_registry = merge(
    {
      for domain in local.litellm_mcp_domains : replace(domain, "-", "_") => {
        url           = "http://pl-${domain}.${var.namespace}.svc.cluster.local:8000/mcp"
        extra_headers = ["authorization"]
      }
    },
    var.litellm_mcp_servers,
  )

  litellm_mcp_servers = {
    for alias, server in local.litellm_mcp_registry : alias => {
      url           = server.url
      transport     = "http"
      auth_type     = "none"
      extra_headers = server.extra_headers
      access_groups = ["pl-domain-mcp"]
    }
  }

  litellm_domain_key_consumers = {
    analytics-ai     = ["pl-analysis"]
    glossary         = ["pl-light", "pl-background"]
    imports          = ["pl-documents"]
    lift-profile     = ["pl-light", "pl-standard"]
    templates        = ["pl-analysis"]
    reference-ingest = ["pl-reference-embed"]
  }

  litellm_virtual_key_consumers = merge(
    {
      assistant = {
        models        = ["pl-coordinator", "pl-responder-fast", "pl-embed", "pl-light", "pl-strong", "pl-web", "pl-analysis", "pl-standard", "pl-documents", "pl-background", "pl-reference", "pl-reference-embed"]
        mcp_servers   = sort(keys(local.litellm_mcp_registry))
        access_groups = ["nolift-assistant", "pl-domain-mcp"]
      }
    },
    { for consumer, models in local.litellm_domain_key_consumers : consumer => {
      models        = models
      mcp_servers   = []
      access_groups = ["nolift-${consumer}"]
    } },
  )

  litellm_virtual_key_registration = sha256(jsonencode({
    consumers     = local.litellm_virtual_key_consumers
    keys          = { for consumer, key in random_password.litellm_virtual_key : consumer => key.result }
    skills        = local.litellm_skills
    access_groups = { for consumer, config in local.litellm_virtual_key_consumers : consumer => config.access_groups }
  }))
}

resource "random_password" "litellm_virtual_key" {
  for_each = local.litellm_virtual_key_consumers

  length  = 48
  special = false
}

resource "kubernetes_secret_v1" "litellm_virtual_key" {
  for_each = local.litellm_virtual_key_consumers

  metadata {
    name      = "litellm-virtual-key-${each.key}"
    namespace = var.namespace
  }

  data = {
    LITELLM_API_KEY = "sk-${random_password.litellm_virtual_key[each.key].result}"
  }
}
