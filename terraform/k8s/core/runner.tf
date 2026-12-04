resource "kubernetes_namespace_v1" "runner" {
  metadata {
    name = var.runner_namespace
  }

  lifecycle {
    ignore_changes = [metadata[0].annotations]
  }
}

resource "kubernetes_secret_v1" "runner_github_app" {
  metadata {
    name      = "github-app"
    namespace = kubernetes_namespace_v1.runner.metadata[0].name
  }

  data = {
    github_app_id              = var.github_app_id
    github_app_installation_id = var.github_app_installation_id
    github_app_private_key     = var.github_app_private_key
  }
}
