variable "kubernetes_api_cidrs" {
  type    = set(string)
  default = []
}

variable "network_policy_ingress_databases" {
  type    = set(string)
  default = []
  validation {
    condition     = length(setsubtract(var.network_policy_ingress_databases, toset(["assistant-postgres", "litellm-postgres"]))) == 0
    error_message = "Only assistant-postgres and litellm-postgres are managed here."
  }
}

variable "network_policy_egress_databases" {
  type    = set(string)
  default = []
  validation {
    condition     = length(setsubtract(var.network_policy_egress_databases, toset(["assistant-postgres", "litellm-postgres"]))) == 0
    error_message = "Only assistant-postgres and litellm-postgres are managed here."
  }
}
