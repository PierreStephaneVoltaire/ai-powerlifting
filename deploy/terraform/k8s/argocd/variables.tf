terraform {
  required_version = ">= 1.15.0"
  backend "s3" {}
  required_providers {
    aws        = { source = "hashicorp/aws", version = "~> 6.0" }
    kubectl    = { source = "alekc/kubectl", version = "~> 2.1" }
    helm       = { source = "hashicorp/helm", version = "~> 2.17" }
    kubernetes = { source = "hashicorp/kubernetes", version = "~> 2.38" }
  }
}

provider "aws" {
  region = var.region
}

provider "helm" {
  kubernetes {}
}

variable "region" { type = string }
variable "namespace" {
  type = string
  validation {
    condition     = var.namespace == "powerlifting"
    error_message = "The NoLift AppProject owns resources in powerlifting."
  }
}
variable "argocd_domain" { type = string }
variable "argocd_target_revision" {
  type    = string
  default = "master"
}
variable "auth_domain" { type = string }
variable "app_domain" { type = string }
variable "llm_domain" { type = string }
variable "secrets_domain" { type = string }
variable "dataset_bucket" { type = string }
variable "litellm_image" {
  type    = string
  default = "ghcr.io/berriai/litellm:v1.108.8"
}
variable "argocd_auto_sync" {
  type    = bool
  default = true
}
variable "argocd_client_secret" {
  type      = string
  sensitive = true
}
variable "kubernetes_api_cidrs" {
  type    = set(string)
  default = []
}
variable "core_inputs" {
  type = object({
    grafana_datasources_hash = string
    grafana_dashboards_hash  = string
    promtail_config_hash     = string
    prometheus_config_hash   = string
    metrics_retention_days   = number
    database_ingress         = set(string)
    database_egress          = set(string)
  })
}
variable "app_inputs" {
  type = object({
    job_token_public_key             = string
    mcp_aliases                      = string
    mcp_aliases_json                 = string
    litellm_checksum                 = string
    litellm_skills_checksum          = optional(string, "")
    litellm_keys_checksum            = string
    litellm_secret_checksum          = string
    lobechat_checksum                = optional(string, "")
    external_service_entries_enabled = bool
    litellm_openai_default_enabled   = bool
    lobechat_models_json             = optional(string, "[]")
    lobechat_model_list              = optional(string, "")
    lobechat_mcp_aliases_json        = optional(string, "[]")
    waypoint_callers                 = set(string)
    ingress                          = set(string)
    egress                           = set(string)
  })
}
variable "coach_inputs" {
  sensitive = true
  type = object({
    image_pull_secret   = string
    discord_operator_id = string
    operator_person     = string
    discord_persons     = string
    ingress             = set(string)
    egress              = set(string)
  })
}
variable "network_inputs" {
  type = object({ tunnel_checksum = string })
}
