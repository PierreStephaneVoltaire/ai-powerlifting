resource "random_password" "rustfs_access_key" {
  length  = 32
  special = false
}

resource "random_password" "rustfs_secret_key" {
  length  = 64
  special = false
}

resource "kubernetes_secret_v1" "rustfs" {
  metadata {
    name      = "rustfs-credentials"
    namespace = var.namespace
  }

  type = "Opaque"

  data = {
    RUSTFS_ACCESS_KEY = random_password.rustfs_access_key.result
    RUSTFS_SECRET_KEY = random_password.rustfs_secret_key.result
  }
}

resource "kubernetes_persistent_volume_claim_v1" "rustfs" {
  metadata {
    name      = "rustfs-data"
    namespace = var.namespace
  }

  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class

    resources {
      requests = { storage = "10Gi" }
    }
  }

  wait_until_bound = false
}