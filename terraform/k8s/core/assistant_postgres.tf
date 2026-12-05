locals {
  assistant_db_cluster = "assistant-postgres"
  assistant_db_secret  = "assistant-postgres-app"
  assistant_db_name    = "assistant"
  assistant_db_user    = "assistant"
  assistant_db_host    = "${local.assistant_db_cluster}-rw.${kubernetes_namespace_v1.powerlifting.metadata[0].name}.svc"
}

resource "random_password" "assistant_postgres" {
  length  = 32
  special = false
}

resource "aws_ssm_parameter" "assistant_db_password" {
  name  = "/powerlifting/assistant/db_password"
  type  = "SecureString"
  value = random_password.assistant_postgres.result
}

resource "kubernetes_secret_v1" "assistant_postgres" {
  metadata {
    name      = local.assistant_db_secret
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }
  data = {
    username = local.assistant_db_user
    password = random_password.assistant_postgres.result
  }
  type = "kubernetes.io/basic-auth"
}

resource "kubernetes_secret_v1" "assistant_postgres_connection" {
  metadata {
    name      = "assistant-postgres-connection"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }
  data = {
    host     = local.assistant_db_host
    port     = "5432"
    dbname   = local.assistant_db_name
    user     = local.assistant_db_user
    password = random_password.assistant_postgres.result
  }
}
