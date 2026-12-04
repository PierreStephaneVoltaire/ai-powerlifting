resource "random_password" "authentik_secret_key" {
  length  = 60
  special = false
}

resource "kubernetes_secret_v1" "authentik_powerlifting_env" {
  metadata {
    name      = "authentik-env"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
    labels = {
      app = "authentik"
    }
  }
  data = {
    AUTHENTIK_SECRET_KEY           = random_password.authentik_secret_key.result
    AUTHENTIK_POSTGRESQL__HOST     = local.authentik_db_host
    AUTHENTIK_POSTGRESQL__PORT     = "5432"
    AUTHENTIK_POSTGRESQL__NAME     = local.postgres_database
    AUTHENTIK_POSTGRESQL__USER     = local.postgres_username
    AUTHENTIK_POSTGRESQL__PASSWORD = random_password.postgres.result
    AUTHENTIK_BOOTSTRAP_EMAIL      = var.authentik_bootstrap_email
    AUTHENTIK_BOOTSTRAP_PASSWORD   = var.authentik_bootstrap_password
    AUTHENTIK_BOOTSTRAP_TOKEN      = var.authentik_bootstrap_token
  }
  type = "Opaque"
}

resource "kubernetes_secret_v1" "authentik_powerlifting_token" {
  metadata {
    name      = "authentik-terraform-token"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
    labels = {
      app = "authentik"
    }
  }
  data = {
    token = var.authentik_bootstrap_token
  }
  type = "Opaque"
}
