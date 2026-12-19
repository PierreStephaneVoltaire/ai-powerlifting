locals {
  lobechat_domain = replace(var.llm_domain, "/^[^.]+\\./", "chat.")
}

resource "authentik_provider_oauth2" "lobechat" {
  name               = "nolift-lobechat"
  client_id          = "nolift-lobechat"
  client_type        = "confidential"
  authorization_flow = data.authentik_flow.default_authorization.id
  invalidation_flow  = data.authentik_flow.default_invalidation.id
  signing_key        = data.authentik_certificate_key_pair.default.id
  grant_types        = ["authorization_code", "refresh_token"]
  property_mappings = [
    data.authentik_property_mapping_provider_scope.openid.id,
    data.authentik_property_mapping_provider_scope.email.id,
    data.authentik_property_mapping_provider_scope.profile.id,
  ]
  allowed_redirect_uris = [
    {
      matching_mode     = "strict"
      url               = "https://${local.lobechat_domain}/api/auth/callback/authentik"
      redirect_uri_type = "authorization"
    },
  ]
}

resource "authentik_application" "lobechat" {
  name               = "NoLift LobeHub"
  slug               = "lobechat"
  protocol_provider  = authentik_provider_oauth2.lobechat.id
  meta_launch_url    = "https://${local.lobechat_domain}"
  meta_description   = "LobeHub engineering assistant"
  policy_engine_mode = "any"
}

resource "authentik_policy_binding" "lobechat_users" {
  target = authentik_application.lobechat.uuid
  policy = authentik_policy_expression.litellm_users.id
  order  = 0
}

resource "aws_ssm_parameter" "lobechat_sso_client_id" {
  name  = "/powerlifting/lobechat/sso_client_id"
  type  = "SecureString"
  value = authentik_provider_oauth2.lobechat.client_id
}

resource "aws_ssm_parameter" "lobechat_sso_client_secret" {
  name  = "/powerlifting/lobechat/sso_client_secret"
  type  = "SecureString"
  value = authentik_provider_oauth2.lobechat.client_secret
}

resource "random_password" "lobechat_postgres" {
  length  = 32
  special = false
}

resource "kubernetes_secret_v1" "lobechat_postgres" {
  metadata {
    name      = "lobechat-postgres-app"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }
  data = {
    username = "lobechat"
    password = random_password.lobechat_postgres.result
  }
  type = "kubernetes.io/basic-auth"
}

resource "aws_ssm_parameter" "lobechat_db_password" {
  name  = "/powerlifting/lobechat/db_password"
  type  = "SecureString"
  value = random_password.lobechat_postgres.result
}

resource "random_bytes" "lobechat_key_vaults_secret" {
  length = 32
}

resource "aws_ssm_parameter" "lobechat_key_vaults_secret" {
  name  = "/powerlifting/lobechat/key_vaults_secret"
  type  = "SecureString"
  value = random_bytes.lobechat_key_vaults_secret.base64
}

resource "random_bytes" "lobechat_next_auth_secret" {
  length = 32
}

resource "aws_ssm_parameter" "lobechat_next_auth_secret" {
  name  = "/powerlifting/lobechat/next_auth_secret"
  type  = "SecureString"
  value = random_bytes.lobechat_next_auth_secret.base64
}

resource "random_password" "lobechat_gateway_service_token" {
  length  = 48
  special = false
}

resource "tls_private_key" "lobechat_jwks" {
  algorithm = "RSA"
  rsa_bits  = 2048
}

data "external" "lobechat_jwks" {
  program    = ["python3", "${path.module}/../../../../utils/scripts/rsa-pem-to-jwks.py"]
  query      = { private_key_pem = tls_private_key.lobechat_jwks.private_key_pem }
  depends_on = [tls_private_key.lobechat_jwks]
}

resource "aws_ssm_parameter" "lobechat_jwks_key" {
  name  = "/powerlifting/lobechat/jwks_key"
  type  = "SecureString"
  value = data.external.lobechat_jwks.result["jwks_key"]
}

resource "aws_ssm_parameter" "lobechat_jwks_public_key" {
  name  = "/powerlifting/lobechat/jwks_public_key"
  type  = "SecureString"
  value = data.external.lobechat_jwks.result["jwks_public_key"]
}

resource "aws_ssm_parameter" "lobechat_gateway_service_token" {
  name  = "/powerlifting/lobechat/gateway_service_token"
  type  = "SecureString"
  value = random_password.lobechat_gateway_service_token.result
}
