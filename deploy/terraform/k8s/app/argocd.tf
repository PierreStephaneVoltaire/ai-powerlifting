locals {
  lobechat_model_list = join(",", distinct(concat(["-all"], [
    for alias in sort(keys(var.litellm_models)) : alias
    if !startswith(alias, "pl-") && anytrue([for deployment in var.litellm_models[alias] : contains(["chat", "responses"], coalesce(try(deployment.mode, null), "responses"))])
  ], ["gpt-6-luna:decision"])))
}

output "manifest_inputs" {
  sensitive = true
  value = {
    job_token_public_key             = local.job_token_public_key
    mcp_aliases                      = join(",", sort(keys(local.litellm_mcp_registry)))
    mcp_aliases_json                 = jsonencode(sort(keys(local.litellm_mcp_registry)))
    lobechat_models_json             = jsonencode(sort(keys(var.litellm_models)))
    lobechat_model_list              = local.lobechat_model_list
    lobechat_mcp_aliases_json        = jsonencode(local.litellm_virtual_key_consumers.lobechat.mcp_servers)
    litellm_checksum                 = sha256(kubernetes_config_map_v1.litellm.data["config.yaml"])
    litellm_skills_checksum          = sha256(jsonencode(local.litellm_skills))
    litellm_keys_checksum            = local.litellm_virtual_key_registration
    litellm_secret_checksum          = sha256(jsonencode(kubernetes_secret_v1.litellm.data))
    lobechat_checksum                = sha256(kubernetes_secret_v1.lobechat.data["DEFAULT_AGENT_CONFIG"])
    external_service_entries_enabled = var.external_service_entries_enabled
    litellm_openai_default_enabled   = local.litellm_openai_default_enabled
    waypoint_callers                 = [for caller in local.network_waypoint_callers : lookup(local.network_pod_names, caller, caller)]
    ingress                          = var.network_policy_ingress_workloads
    egress                           = var.network_policy_egress_workloads
  }

  precondition {
    condition     = !var.waypoint_network_policy_enabled || var.external_service_entries_enabled
    error_message = "Stage external ServiceEntries before isolating the waypoint."
  }
  precondition {
    condition     = length(setsubtract(setunion(var.network_policy_ingress_workloads, var.network_policy_egress_workloads), local.network_valid_workloads)) == 0
    error_message = "Unknown app network policy selector."
  }
  precondition {
    condition     = length(var.network_policy_egress_workloads) == 0 || var.external_service_entries_enabled
    error_message = "Enable external ServiceEntries before isolating egress."
  }
  precondition {
    condition     = length(setintersection(var.network_policy_egress_workloads, ["ecr-token-refresher", "pl-assistant"])) == 0 || length(var.kubernetes_api_cidrs) > 0
    error_message = "Set kubernetes_api_cidrs before isolating API clients."
  }
}
