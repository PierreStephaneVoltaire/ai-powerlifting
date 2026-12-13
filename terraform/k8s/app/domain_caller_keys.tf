locals {
  domain_caller_domains = toset([
    "imports",
    "analytics",
    "templates",
    "glossary",
    "lift_profiles",
  ])
}

resource "tls_private_key" "domain_caller" {
  for_each = local.domain_caller_domains

  algorithm   = "ECDSA"
  ecdsa_curve = "P256"
}

resource "kubernetes_secret_v1" "domain_caller_key" {
  for_each = local.domain_caller_domains

  metadata {
    name      = "domain-caller-key-${replace(each.key, "_", "-")}"
    namespace = var.namespace
  }

  data = {
    PL_CALLER_ASSERTION_PRIVATE_KEY = tls_private_key.domain_caller[each.key].private_key_pem_pkcs8
  }
}

resource "kubernetes_config_map_v1" "assistant_caller_public_keys" {
  metadata {
    name      = "assistant-caller-public-keys"
    namespace = var.namespace
  }

  data = {
    PL_CALLER_ASSERTION_PUBLIC_KEYS = jsonencode({
      for domain, key in tls_private_key.domain_caller : domain => key.public_key_pem
    })
  }
}
