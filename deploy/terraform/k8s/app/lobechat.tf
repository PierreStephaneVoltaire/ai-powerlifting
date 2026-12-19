data "aws_ssm_parameter" "lobechat" {
  for_each        = toset(["sso_client_id", "sso_client_secret", "db_password", "key_vaults_secret", "next_auth_secret", "jwks_key", "jwks_public_key", "gateway_service_token"])
  name            = "/powerlifting/lobechat/${each.key}"
  with_decryption = true
}

data "aws_ssm_parameters_by_path" "lobechat_system_prompt" {
  path            = "/powerlifting/lobechat"
  recursive       = true
  with_decryption = true
}

locals {
  lobechat_system_prompt_by_name = zipmap(
    nonsensitive(data.aws_ssm_parameters_by_path.lobechat_system_prompt.names),
    data.aws_ssm_parameters_by_path.lobechat_system_prompt.values,
  )
  lobechat_system_prompt = try(local.lobechat_system_prompt_by_name["/powerlifting/lobechat/system_prompt"], "")
}

resource "kubernetes_secret_v1" "lobechat" {
  metadata {
    name      = "lobechat-secrets"
    namespace = var.namespace
  }

  type = "Opaque"

  data = {
    KEY_VAULTS_SECRET            = data.aws_ssm_parameter.lobechat["key_vaults_secret"].value
    AUTH_SECRET                  = data.aws_ssm_parameter.lobechat["next_auth_secret"].value
    AUTH_AUTHENTIK_ID            = data.aws_ssm_parameter.lobechat["sso_client_id"].value
    AUTH_AUTHENTIK_SECRET        = data.aws_ssm_parameter.lobechat["sso_client_secret"].value
    JWKS_KEY                     = data.aws_ssm_parameter.lobechat["jwks_key"].value
    JWKS_PUBLIC_KEY              = data.aws_ssm_parameter.lobechat["jwks_public_key"].value
    AGENT_GATEWAY_SERVICE_TOKEN  = data.aws_ssm_parameter.lobechat["gateway_service_token"].value
    DEVICE_GATEWAY_SERVICE_TOKEN = data.aws_ssm_parameter.lobechat["gateway_service_token"].value
    DATABASE_URL                 = "postgresql://lobechat:${data.aws_ssm_parameter.lobechat["db_password"].value}@assistant-postgres-rw.powerlifting.svc.cluster.local:5432/lobechat?sslmode=no-verify"
    DEFAULT_AGENT_CONFIG         = jsonencode({ systemRole = local.lobechat_system_prompt })
  }
}

resource "kubernetes_secret_v1" "lobehub_gateway" {
  metadata {
    name      = "lobehub-gateway-secrets"
    namespace = var.namespace
  }

  type = "Opaque"

  data = {
    JWKS_PUBLIC_KEY       = data.aws_ssm_parameter.lobechat["jwks_public_key"].value
    GATEWAY_SERVICE_TOKEN = data.aws_ssm_parameter.lobechat["gateway_service_token"].value
  }
}

resource "random_password" "searxng_secret" {
  length  = 64
  special = false
}

resource "kubernetes_secret_v1" "searxng" {
  metadata {
    name      = "searxng-secrets"
    namespace = var.namespace
  }

  type = "Opaque"

  data = {
    SEARXNG_SECRET = random_password.searxng_secret.result
  }
}

