removed {
  from = kubernetes_role_v1.assistant_secret_reader
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_role_binding_v1.assistant_secret_reader
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_cron_job_v1.registry_refresher
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_job_v1.litellm_keys
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.external_service
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.external_callers
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_persistent_volume_claim_v1.prompt_cache
  lifecycle { destroy = false }
}
removed {
  from = kubernetes_persistent_volume_claim_v1.litellm
  lifecycle { destroy = false }
}
