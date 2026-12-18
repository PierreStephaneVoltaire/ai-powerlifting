locals {
  oidc_config = yamlencode({
    name            = "Authentik"
    issuer          = "https://${var.auth_domain}/application/o/argocd/"
    clientID        = "nolift-argocd"
    clientSecret    = "$oidc.authentik.clientSecret"
    requestedScopes = ["openid", "profile", "email", "groups"]
  })
}

removed {
  from = kubectl_manifest.argocd_backend
  lifecycle {
    destroy = false
  }
}
