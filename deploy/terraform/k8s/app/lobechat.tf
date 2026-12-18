data "aws_ssm_parameter" "lobechat" {
  for_each        = toset(["sso_client_id", "sso_client_secret", "db_password", "key_vaults_secret", "next_auth_secret"])
  name            = "/powerlifting/lobechat/${each.key}"
  with_decryption = true
}

resource "kubernetes_secret_v1" "lobechat" {
  metadata {
    name      = "lobechat-secrets"
    namespace = var.namespace
  }

  type = "Opaque"

  data = {
    KEY_VAULTS_SECRET     = data.aws_ssm_parameter.lobechat["key_vaults_secret"].value
    NEXT_AUTH_SECRET      = data.aws_ssm_parameter.lobechat["next_auth_secret"].value
    AUTH_AUTHENTIK_ID     = data.aws_ssm_parameter.lobechat["sso_client_id"].value
    AUTH_AUTHENTIK_SECRET = data.aws_ssm_parameter.lobechat["sso_client_secret"].value
    DATABASE_URL          = "postgresql://lobechat:${data.aws_ssm_parameter.lobechat["db_password"].value}@assistant-postgres-rw.powerlifting.svc.cluster.local:5432/lobechat?sslmode=no-verify&uselibpqcompat=true"
  }
}

