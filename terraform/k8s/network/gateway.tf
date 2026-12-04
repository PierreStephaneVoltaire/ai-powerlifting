locals {
  gateway_class   = "powerlifting"
  gateway_name    = "edge"
  gateway_service = "${local.gateway_name}-${local.gateway_class}"
}
