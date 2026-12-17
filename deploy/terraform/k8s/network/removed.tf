removed {
  from = kubectl_manifest.gateway_api_crds
  lifecycle { destroy = false }
}
removed {
  from = helm_release.gateway_controller
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.gateway
  lifecycle { destroy = false }
}
removed {
  from = kubectl_manifest.nginx_mesh_proxy
  lifecycle { destroy = false }
}
