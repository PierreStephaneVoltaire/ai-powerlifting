resource "kubernetes_namespace_v1" "keda" {
  metadata {
    name   = "keda"
    labels = { "istio.io/dataplane-mode" = "ambient" }
  }
}

resource "helm_release" "keda" {
  name       = "keda"
  repository = "https://kedacore.github.io/charts"
  chart      = "keda"
  version    = "2.18.3"
  namespace  = kubernetes_namespace_v1.keda.metadata[0].name
  timeout    = 600

  set {
    name  = "watchNamespace"
    value = var.namespace
  }

  set {
    name  = "permissions.operator.restrict.secret"
    value = "true"
  }

  set {
    name  = "permissions.metricServer.restrict.secret"
    value = "true"
  }
}

resource "kubernetes_role_v1" "keda_assistant_status" {
  metadata {
    name      = "keda-assistant-status"
    namespace = var.namespace
  }
  rule {
    api_groups     = [""]
    resources      = ["secrets"]
    resource_names = ["assistant-postgres-connection"]
    verbs          = ["get"]
  }
}

resource "kubernetes_role_binding_v1" "keda_assistant_status" {
  metadata {
    name      = "keda-assistant-status"
    namespace = var.namespace
  }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "Role"
    name      = kubernetes_role_v1.keda_assistant_status.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = "keda-operator"
    namespace = kubernetes_namespace_v1.keda.metadata[0].name
  }
}

resource "helm_release" "keda_http_add_on" {
  name       = "keda-add-ons-http"
  repository = "https://kedacore.github.io/charts"
  chart      = "keda-add-ons-http"
  version    = "0.16.0"
  namespace  = kubernetes_namespace_v1.keda.metadata[0].name
  timeout    = 600

  set {
    name  = "operator.watchNamespace"
    value = var.namespace
  }

  set {
    name  = "interceptor.directPodRouting"
    value = "false"
  }

  set {
    name  = "interceptor.coldStart.maxPendingRequests"
    value = "100"
  }

  depends_on = [helm_release.keda]
}

resource "kubectl_manifest" "keda_interceptor_mtls" {
  yaml_body = yamlencode({
    apiVersion = "security.istio.io/v1"
    kind       = "PeerAuthentication"
    metadata   = { name = "keda-interceptor", namespace = kubernetes_namespace_v1.keda.metadata[0].name }
    spec = {
      selector = { matchLabels = { "app.kubernetes.io/component" = "interceptor", "app.kubernetes.io/name" = "http-add-on" } }
      mtls     = { mode = "STRICT" }
    }
  })
  depends_on = [helm_release.keda_http_add_on]
}

resource "kubectl_manifest" "keda_interceptor_authorization" {
  yaml_body = yamlencode({
    apiVersion = "security.istio.io/v1"
    kind       = "AuthorizationPolicy"
    metadata   = { name = "keda-interceptor", namespace = kubernetes_namespace_v1.keda.metadata[0].name }
    spec = {
      selector = { matchLabels = { "app.kubernetes.io/component" = "interceptor", "app.kubernetes.io/name" = "http-add-on" } }
      action   = "ALLOW"
      rules = [
        { from = [{ source = { principals = ["cluster.local/ns/${var.namespace}/sa/oauth2-proxy", "cluster.local/ns/${var.namespace}/sa/pl-coach-discord", "cluster.local/ns/${var.namespace}/sa/edge-powerlifting"] } }], to = [{ operation = { ports = ["8080"] } }] },
        { from = [{ source = { principals = ["cluster.local/ns/keda/sa/keda-add-ons-http-external-scaler"] } }], to = [{ operation = { ports = ["9090"] } }] },
        { from = [{ source = { ipBlocks = ["169.254.7.127/32"] } }], to = [{ operation = { ports = ["9090"] } }] }
      ]
    }
  })
  depends_on = [helm_release.keda_http_add_on]
}

resource "kubectl_manifest" "keda_gateway_reference" {
  yaml_body = yamlencode({
    apiVersion = "gateway.networking.k8s.io/v1beta1"
    kind       = "ReferenceGrant"
    metadata   = { name = "powerlifting-keda-interceptor", namespace = kubernetes_namespace_v1.keda.metadata[0].name }
    spec = {
      from = [{ group = "gateway.networking.k8s.io", kind = "HTTPRoute", namespace = var.namespace }]
      to   = [{ group = "", kind = "Service", name = "keda-add-ons-http-interceptor-proxy" }]
    }
  })
  depends_on = [helm_release.keda_http_add_on]
}
