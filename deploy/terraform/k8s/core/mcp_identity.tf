resource "authentik_provider_oauth2" "mcp" {
  name                   = "nolift-mcp"
  client_id              = "nolift-mcp"
  client_type            = "public"
  authorization_flow     = data.authentik_flow.default_authorization.id
  invalidation_flow      = data.authentik_flow.default_invalidation.id
  signing_key            = data.authentik_certificate_key_pair.default.id
  sub_mode               = "hashed_user_id"
  access_token_validity  = "minutes=60"
  refresh_token_validity = "days=7"
  grant_types            = ["authorization_code", "refresh_token"]
  property_mappings = [
    data.authentik_property_mapping_provider_scope.openid.id,
    data.authentik_property_mapping_provider_scope.email.id,
    data.authentik_property_mapping_provider_scope.profile.id,
    data.authentik_property_mapping_provider_scope.offline_access.id,
    authentik_property_mapping_provider_scope.powerlifting_groups.id,
    authentik_property_mapping_provider_scope.powerlifting_roles.id,
    authentik_property_mapping_provider_scope.verified_discord_subjects.id,
  ]
  allowed_redirect_uris = [
    {
      matching_mode     = "strict"
      url               = "https://${var.llm_domain}/callback"
      redirect_uri_type = "authorization"
    },
    {
      matching_mode     = "strict"
      url               = "https://${local.lobechat_domain}/api/auth/callback/authentik"
      redirect_uri_type = "authorization"
    },
    {
      matching_mode     = "strict"
      url               = "https://${local.lobechat_domain}/oauth/connector/callback"
      redirect_uri_type = "authorization"
    },
    {
      matching_mode     = "regex"
      url               = "^http://(127\\.0\\.0\\.1|localhost)(:[0-9]+)?/.*$"
      redirect_uri_type = "authorization"
    },
  ]
}

resource "authentik_application" "mcp" {
  name               = "NoLift MCP"
  slug               = "nolift-mcp"
  protocol_provider  = authentik_provider_oauth2.mcp.id
  meta_description   = "Unified MCP facade OAuth2/JWT tokens for LobeHub and external agents"
  policy_engine_mode = "any"
}

resource "authentik_policy_binding" "mcp_admins" {
  target = authentik_application.mcp.uuid
  policy = authentik_policy_expression.litellm_users.id
  order  = 0
}

resource "authentik_policy_binding" "mcp_pro" {
  target = authentik_application.mcp.uuid
  group  = authentik_group.pro.id
  order  = 1
}

resource "aws_ssm_parameter" "mcp_client_id" {
  name  = "/powerlifting/mcp/client_id"
  type  = "SecureString"
  value = authentik_provider_oauth2.mcp.client_id
}

resource "aws_ssm_parameter" "mcp_issuer" {
  name  = "/powerlifting/mcp/issuer"
  type  = "String"
  value = "https://${var.auth_domain}/application/o/nolift-mcp/"
}
