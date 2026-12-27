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

  litellm_facade_mcp_servers = {
    nolift = {
      url           = "http://pl-mcp-facade.${var.namespace}.svc.cluster.local:8000/mcp"
      transport     = "http"
      auth_type     = "oauth_delegate"
      client_id     = "nolift-mcp"
      extra_headers = ["authorization"]
      access_groups = ["nolift-mcp"]
    }
  }

  litellm_ops_mcp_servers = {
    github = {
      url           = "https://api.githubcopilot.com/mcp/"
      transport     = "http"
      auth_type     = "bearer_token"
      auth_value    = "os.environ/GITHUB_MCP_TOKEN"
      extra_headers = []
      access_groups = ["ops-mcp"]
    }
    knowledge = {
      url           = "https://knowledge-mcp.global.api.aws"
      transport     = "http"
      auth_type     = "none"
      extra_headers = []
      access_groups = ["ops-mcp"]
    }
  }

  litellm_mcp_servers = merge(
    {
      for alias, server in local.litellm_mcp_registry : alias => {
        url           = server.url
        transport     = "http"
        auth_type     = "none"
        extra_headers = server.extra_headers
        access_groups = ["pl-domain-mcp"]
      }
    },
    local.litellm_facade_mcp_servers,
    local.litellm_ops_mcp_servers,
  )

  litellm_domain_key_consumers = {
    analytics-ai     = { models = [], agents = ["pl-analytics"], agent_access_groups = ["nolift-analytics"] }
    glossary         = { models = [], agents = ["pl-glossary"], agent_access_groups = ["nolift-glossary"] }
    imports          = { models = [], agents = ["pl-imports"], agent_access_groups = ["nolift-imports"] }
    lift-profile     = { models = [], agents = ["pl-lift_profiles"], agent_access_groups = ["nolift-lift_profiles"] }
    templates        = { models = [], agents = ["pl-templates"], agent_access_groups = ["nolift-templates"] }
    exports          = { models = ["pl-export-designer"], agents = [], agent_access_groups = [] }
    reference-ingest = { models = ["pl-reference-embed"], agents = [], agent_access_groups = [] }
    pl-mcp-facade    = { models = ["pl-reference", "pl-reference-embed"], agents = [], agent_access_groups = [] }
    fable-validator  = { models = ["openrouter/fable-5.2"], agents = [], agent_access_groups = [] }
  }

  litellm_virtual_key_consumers = merge(
    {
      assistant = {
        models              = ["pl-coordinator", "pl-responder-fast", "pl-embed", "pl-light", "pl-strong", "pl-web", "pl-analysis", "pl-standard", "pl-documents", "pl-background", "pl-reference", "pl-reference-embed"]
        mcp_servers         = sort(keys(local.litellm_mcp_registry))
        agents              = []
        agent_access_groups = []
        access_groups       = ["nolift-assistant", "pl-domain-mcp"]
      }
      lobechat = {
        models              = sort(keys(var.litellm_models))
        mcp_servers         = sort(concat(keys(local.litellm_facade_mcp_servers), keys(local.litellm_ops_mcp_servers)))
        agents              = []
        agent_access_groups = []
        access_groups       = ["nolift-lobechat", "nolift-mcp", "ops-mcp"]
      }
      coding-harness = {
        models              = sort(keys(var.litellm_models))
        mcp_servers         = []
        agents              = []
        agent_access_groups = []
        access_groups       = ["nolift-coding-harness"]
      }
      backend-guardrails = {
        models              = ["pl-light"]
        mcp_servers         = []
        allowed_routes      = ["llm_api_routes", "/guardrails/apply_guardrail", "/apply_guardrail"]
        agents              = []
        agent_access_groups = []
        access_groups       = ["nolift-backend-guardrails"]
      }
    },
    { for consumer, cfg in local.litellm_domain_key_consumers : consumer => {
      models              = cfg.models
      mcp_servers         = []
      agents              = cfg.agents
      agent_access_groups = cfg.agent_access_groups
      access_groups       = ["nolift-${consumer}"]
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

resource "aws_ssm_parameter" "coding_harness_virtual_key" {
  name  = "/powerlifting/litellm/coding_harness_api_key"
  type  = "SecureString"
  value = "sk-${random_password.litellm_virtual_key["coding-harness"].result}"
}
