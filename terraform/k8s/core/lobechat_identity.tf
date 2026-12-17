variable "chat_domain" {
  type    = string
  default = ""
}

locals {
  lobechat_domain = var.chat_domain != "" ? var.chat_domain : replace(var.llm_domain, "/^[^.]+\\./", "chat.")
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
  name               = "NoLift Engineering Secretary"
  slug               = "lobechat"
  protocol_provider  = authentik_provider_oauth2.lobechat.id
  meta_launch_url    = "https://${local.lobechat_domain}"
  meta_description   = "LobeChat engineering secretary"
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

resource "random_bytes" "lobechat_key_vaults_secret" {
  length = 32
}

resource "random_bytes" "lobechat_next_auth_secret" {
  length = 32
}

resource "kubernetes_secret_v1" "lobechat" {
  metadata {
    name      = "lobechat-secrets"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }
  data = {
    KEY_VAULTS_SECRET     = random_bytes.lobechat_key_vaults_secret.base64
    NEXT_AUTH_SECRET      = random_bytes.lobechat_next_auth_secret.base64
    AUTH_AUTHENTIK_ID     = authentik_provider_oauth2.lobechat.client_id
    AUTH_AUTHENTIK_SECRET = authentik_provider_oauth2.lobechat.client_secret
    DATABASE_URL          = "postgresql://lobechat:${random_password.lobechat_postgres.result}@assistant-postgres-rw.powerlifting.svc.cluster.local:5432/lobechat?sslmode=prefer"
  }
  type = "Opaque"
}

resource "random_password" "cline_dispatcher_worker_token" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "cline_dispatcher_worker_token" {
  name  = "/powerlifting/cline-dispatcher/worker_token"
  type  = "SecureString"
  value = random_password.cline_dispatcher_worker_token.result
}

resource "kubernetes_secret_v1" "cline_dispatcher_secrets" {
  metadata {
    name      = "cline-dispatcher-secrets"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }
  data = {
    CLINE_WORKER_TOKEN = random_password.cline_dispatcher_worker_token.result
  }
  type = "Opaque"
}
