locals {
  assistant_db_cluster = "assistant-postgres"
  assistant_db_secret  = "assistant-postgres-app"
  assistant_db_user    = "assistant"
}

resource "random_password" "assistant_postgres" {
  length  = 32
  special = false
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

removed {
  from = kubernetes_secret_v1.assistant_postgres_connection
  lifecycle {
    destroy = false
  }
}

removed {
  from = aws_ssm_parameter.assistant_db_password
  lifecycle {
    destroy = false
  }
}
