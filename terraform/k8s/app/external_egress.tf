variable "external_service_entries_enabled" {
  type    = bool
  default = false
}

variable "external_service_entries" {
  type = map(object({
    host    = string
    callers = set(string)
  }))
  default = {}

  validation {
    condition     = alltrue([for entry in values(var.external_service_entries) : can(regex("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$", entry.host)) && !can(cidrhost("${entry.host}/32", 0)) && length(entry.callers) > 0])
    error_message = "External hosts must be exact DNS names and have at least one caller."
  }
}

variable "waypoint_network_policy_enabled" {
  type    = bool
  default = false
}

locals {
  litellm_openai_default_enabled = anytrue([for provider in values(var.litellm_providers) : provider.type == "openai" && provider.base_url == null])
  aws_workload_accounts = toset(concat(["ecr-refresher"], [for filename in fileset("${path.module}/../../../deploy/argocd/app", "*.yaml") : [
    for document in split("\n---\n", file("${path.module}/../../../deploy/argocd/app/${filename}")) : try(yamldecode(document).spec.template.spec.serviceAccountName, yamldecode(document).spec.jobTemplate.spec.template.spec.serviceAccountName)
    if try(yamldecode(document).spec.template.metadata.labels["nolift.io/aws-workload"] == "true", false) || try(yamldecode(document).spec.jobTemplate.spec.template.metadata.labels["nolift.io/aws-workload"] == "true", false)
  ]]...))
  required_external_callers = concat(
    ["oauth2-proxy", "litellm", "lobechat", "pl-profile", "pl-coach-discord"],
    tolist(local.aws_workload_accounts),
    ["pl-analytics", "pl-program", "pl-sessions", "pl-competition", "pl-glossary", "pl-federation", "pl-goals", "pl-performance", "pl-weight-log", "pl-export", "pl-imports", "pl-lift-profiles", "pl-templates", "pl-videos", "ecr-refresher", "pl-analytics-ai", "pl-analytics-export", "pl-rankings", "pl-assistant", "powerlifting-app-backend"]
  )
}
