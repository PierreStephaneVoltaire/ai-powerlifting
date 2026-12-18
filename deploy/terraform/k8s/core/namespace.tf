resource "kubernetes_namespace_v1" "powerlifting" {
  metadata {
    name = var.namespace
  }

  lifecycle {
    ignore_changes = [metadata[0].annotations]
  }
}

resource "kubernetes_namespace_v1" "monitoring" {
  metadata {
    name = "monitoring"
    labels = {
      app        = "observability"
      managed-by = "terraform"
    }
  }

  lifecycle {
    ignore_changes = [
      metadata[0].annotations,
    ]
  }
}

resource "kubernetes_namespace_v1" "dapr_system" {
  metadata {
    name = "dapr-system"
    labels = {
      app        = "dapr"
      managed-by = "terraform"
    }
  }

  lifecycle {
    ignore_changes = [
      metadata[0].annotations,
    ]
  }
}

resource "kubernetes_namespace_v1" "keda" {
  metadata {
    name   = "keda"
    labels = { "istio.io/dataplane-mode" = "ambient" }
  }
}

resource "kubernetes_namespace_v1" "openbao" {
  metadata {
    name   = "openbao"
    labels = { "istio.io/dataplane-mode" = "ambient" }
  }

  lifecycle {
    ignore_changes = [metadata[0].annotations]
  }
}

resource "kubernetes_namespace_v1" "vault_secrets_operator" {
  metadata {
    name   = "vault-secrets-operator-system"
    labels = { "istio.io/dataplane-mode" = "ambient" }
  }

  lifecycle {
    ignore_changes = [metadata[0].annotations]
  }
}
