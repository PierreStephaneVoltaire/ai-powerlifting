data "aws_ssm_parameter" "media_signing_private_key" {
  name            = "/powerlifting/media/cloudfront-signing-private-key"
  with_decryption = true
}

resource "random_password" "principal" {
  length  = 64
  special = false
}

resource "random_password" "session" {
  length  = 64
  special = false
}

resource "kubernetes_secret_v1" "app" {
  metadata {
    name      = "powerlifting-app-secrets"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }

  data = {
    INTERNAL_API_TOKEN        = var.internal_api_token
    PL_PRINCIPAL_SECRET       = random_password.principal.result
    SESSION_SECRET            = random_password.session.result
    JWT_SECRET                = var.jwt_secret
    DISCORD_CLIENT_SECRET     = var.discord_client_secret
    AUTHENTIK_CLIENT_SECRET   = var.authentik_client_secret
    MEDIA_SIGNING_PRIVATE_KEY = data.aws_ssm_parameter.media_signing_private_key.value
    DISCORD_BOT_TOKEN         = var.discord_bot_token
  }
}

resource "kubernetes_secret_v1" "profile" {
  metadata {
    name      = "powerlifting-profile-secrets"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }

  data = {
    DISCORD_BOT_TOKEN = var.discord_bot_token
  }
}

data "aws_ssm_parameter" "tunnel_token" {
  name            = "/powerlifting/k8s/tunnel-token"
  with_decryption = true
}

resource "kubernetes_secret_v1" "tunnel" {
  metadata {
    name      = "cloudflared-token"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }

  data = {
    token = data.aws_ssm_parameter.tunnel_token.value
  }
}

resource "random_bytes" "openbao_unseal_key" {
  length = 32
}

resource "aws_ssm_parameter" "openbao_unseal_key" {
  name        = "/powerlifting/openbao/unseal_key"
  description = "OpenBao static seal auto-unseal key (32-byte AES-256-GCM-96 key, hex encoded)"
  type        = "SecureString"
  value       = random_bytes.openbao_unseal_key.hex

  lifecycle {
    ignore_changes = [value]
  }
}

resource "authentik_provider_oauth2" "openbao" {
  name               = "nolift-openbao"
  client_id          = "nolift-openbao"
  client_type        = "confidential"
  authorization_flow = data.authentik_flow.default_authorization.id
  invalidation_flow  = data.authentik_flow.default_invalidation.id
  signing_key        = data.authentik_certificate_key_pair.default.id
  grant_types        = ["authorization_code", "refresh_token"]
  property_mappings = [
    data.authentik_property_mapping_provider_scope.openid.id,
    data.authentik_property_mapping_provider_scope.email.id,
    data.authentik_property_mapping_provider_scope.profile.id,
    authentik_property_mapping_provider_scope.powerlifting_groups.id,
  ]
  allowed_redirect_uris = [
    {
      matching_mode     = "strict"
      url               = "https://${var.secrets_domain}/v1/auth/oidc/oidc/callback"
      redirect_uri_type = "authorization"
    },
  ]
}

resource "authentik_application" "openbao" {
  name               = "NoLift OpenBao"
  slug               = "openbao"
  protocol_provider  = authentik_provider_oauth2.openbao.id
  meta_launch_url    = "https://${var.secrets_domain}/ui"
  meta_description   = "OpenBao secrets management UI"
  policy_engine_mode = "any"
}

resource "authentik_policy_binding" "openbao_admins" {
  target = authentik_application.openbao.uuid
  group  = authentik_group.argocd_admins.id
  order  = 0
}

resource "aws_ssm_parameter" "openbao_sso_client_id" {
  name  = "/powerlifting/openbao/sso_client_id"
  type  = "SecureString"
  value = authentik_provider_oauth2.openbao.client_id
}

resource "aws_ssm_parameter" "openbao_sso_client_secret" {
  name  = "/powerlifting/openbao/sso_client_secret"
  type  = "SecureString"
  value = authentik_provider_oauth2.openbao.client_secret
}

resource "kubernetes_secret_v1" "openbao_sso" {
  metadata {
    name      = "openbao-sso"
    namespace = kubernetes_namespace_v1.openbao.metadata[0].name
  }

  data = {
    client_id     = authentik_provider_oauth2.openbao.client_id
    client_secret = authentik_provider_oauth2.openbao.client_secret
  }

  type = "Opaque"
}

resource "kubernetes_secret_v1" "openbao_unseal_key" {
  metadata {
    name      = "openbao-unseal-key"
    namespace = kubernetes_namespace_v1.openbao.metadata[0].name
  }

  data = {
    "unseal.key" = random_bytes.openbao_unseal_key.hex
  }

  type = "Opaque"
}

resource "random_password" "vault_admin" {
  for_each = toset(["assistant", "litellm", "authentik"])

  length  = 32
  special = false
}

resource "aws_ssm_parameter" "vault_admin" {
  for_each = random_password.vault_admin

  name        = "/powerlifting/openbao/${each.key}_vault_admin_password"
  description = "vault_admin password for the ${each.key} postgres cluster (OpenBao database secrets engine)"
  type        = "SecureString"
  value       = each.value.result

  lifecycle {
    ignore_changes = [value]
  }
}

resource "kubernetes_secret_v1" "vault_admin" {
  for_each = random_password.vault_admin

  metadata {
    name      = "${each.key}-postgres-vault-admin"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }

  data = {
    username = "vault_admin"
    password = each.value.result
  }

  type = "kubernetes.io/basic-auth"
}

resource "kubernetes_secret_v1" "openbao_vault_admin" {
  for_each = random_password.vault_admin

  metadata {
    name      = "${each.key}-postgres-vault-admin"
    namespace = kubernetes_namespace_v1.openbao.metadata[0].name
  }

  data = {
    password = each.value.result
  }

  type = "Opaque"
}
