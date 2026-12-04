resource "kubernetes_persistent_volume_claim_v1" "tempo_data" {
  metadata {
    name      = "tempo-data"
    namespace = kubernetes_namespace_v1.monitoring.metadata[0].name
    annotations = {
      "volume.kubernetes.io/selected-node" = var.node_name
    }
  }

  spec {
    access_modes       = ["ReadWriteOnce"]
    storage_class_name = var.storage_class

    resources {
      requests = {
        storage = "${var.tempo_storage_gb}Gi"
      }
    }
  }
}
