locals {
  gateway_class   = "istio"
  gateway_name    = "edge"
  gateway_service = "${local.gateway_name}-${local.gateway_class}"
}
