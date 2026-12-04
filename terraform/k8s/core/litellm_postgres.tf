locals {
  litellm_db_secret = "litellm-postgres-app"
  litellm_db_user   = "litellm"
}

resource "random_password" "litellm_postgres" {
  length  = 32
  special = false
}

resource "aws_ssm_parameter" "litellm_db_password" {
  name  = "/powerlifting/litellm/db_password"
  type  = "SecureString"
  value = random_password.litellm_postgres.result
}

resource "kubernetes_secret_v1" "litellm_postgres" {
  metadata {
    name      = local.litellm_db_secret
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }
  data = {
    username = local.litellm_db_user
    password = random_password.litellm_postgres.result
  }
  type = "kubernetes.io/basic-auth"
}
