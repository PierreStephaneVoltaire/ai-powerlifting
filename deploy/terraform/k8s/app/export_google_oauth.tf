data "aws_ssm_parameters_by_path" "export_google_oauth" {
  path            = "/powerlifting/export/google_oauth"
  recursive       = true
  with_decryption = true
}

locals {
  export_google_oauth_names = nonsensitive(data.aws_ssm_parameters_by_path.export_google_oauth.names)
  export_google_oauth_by_name = zipmap(
    local.export_google_oauth_names,
    data.aws_ssm_parameters_by_path.export_google_oauth.values,
  )
  export_google_oauth_required_names = [
    "/powerlifting/export/google_oauth/client_id",
    "/powerlifting/export/google_oauth/client_secret",
    "/powerlifting/export/google_oauth/redirect_uri",
    "/powerlifting/export/google_oauth/picker_api_key",
    "/powerlifting/export/google_oauth/cloud_app_id",
    "/powerlifting/export/google_oauth/token_encryption_key",
  ]
  export_google_oauth_present = alltrue([
    for name in local.export_google_oauth_required_names : contains(local.export_google_oauth_names, name)
  ])
  export_google_oauth = {
    GOOGLE_OAUTH_CLIENT_ID      = try(local.export_google_oauth_by_name["/powerlifting/export/google_oauth/client_id"], null)
    GOOGLE_OAUTH_CLIENT_SECRET  = try(local.export_google_oauth_by_name["/powerlifting/export/google_oauth/client_secret"], null)
    GOOGLE_OAUTH_REDIRECT_URI   = try(local.export_google_oauth_by_name["/powerlifting/export/google_oauth/redirect_uri"], null)
    GOOGLE_PICKER_API_KEY       = try(local.export_google_oauth_by_name["/powerlifting/export/google_oauth/picker_api_key"], null)
    GOOGLE_CLOUD_APP_ID         = try(local.export_google_oauth_by_name["/powerlifting/export/google_oauth/cloud_app_id"], null)
    GOOGLE_TOKEN_ENCRYPTION_KEY = try(local.export_google_oauth_by_name["/powerlifting/export/google_oauth/token_encryption_key"], null)
  }
}

resource "kubernetes_secret_v1" "export_google_oauth" {
  count = local.export_google_oauth_present ? 1 : 0

  metadata {
    name      = "pl-export-google-oauth"
    namespace = var.namespace
  }

  type = "Opaque"

  data = local.export_google_oauth
}
