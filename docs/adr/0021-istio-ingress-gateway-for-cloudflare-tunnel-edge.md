# ADR 0021 — Consolidate Cloudflare Tunnel edge routing onto Istio Ingress Gateway

**Status** Proposed · **Date** 2026-12-01

## Context

External traffic enters the `powerlifting` namespace through two Ambient-enrolled `cloudflared` replicas that forward `dev`, `auth`, `llm`, and `argo.nolift.training` over HTTP to a single internal ClusterIP Service (`tunnel_origin_url = http://edge-powerlifting.powerlifting.svc.cluster.local:80`).

Today, `Gateway/edge` is backed by **NGINX Gateway Fabric (NGF) `2.6.3`** (`deploy/terraform/k8s/network/gateway.tf`) running alongside **Istio `1.32.0` Ambient Mesh** (`deploy/terraform/k8s/mesh/main.tf`). While NGF is F5's actively maintained Gateway API controller (distinct from the retired `ingress-nginx` controller), keeping it alongside Istio introduces unnecessary operational surface:

1. **Duplicate control and data planes**: NGF adds a second ingress controller (`gateway-nginx-gateway-fabric`, ~65 MiB RAM) and data-plane proxy (`edge-powerlifting`, ~58 MiB RAM) even though `istiod` already registers `GatewayClass/istio` (`istio.io/gateway-controller`).
2. **Non-portable NGINX CRDs**: `deploy/argocd/network/routes.yaml` relies on `SnippetsFilter` (`edge-headers`, `llm-headers`) and `NginxProxy` (`edge-mesh-proxy`) with `snippets.enable = true` to strip internal headers, attach security response headers, set timeouts, disable LLM response buffering, and enroll the proxy in Ambient ClusterIP routing. `deploy/terraform/k8s/argocd/mutations.tf` also has a custom patch targeting `SnippetsFilter/edge-headers` to inject the private CSP origins.
3. **Upgrade and telemetry friction**: ADR 0012 requires staging a separate Gateway API `1.2.0` → `1.6.1` and NGF `2.6.3` → `2.7.2` upgrade before Kubernetes `1.35+`, and ztunnel STRICT mTLS currently rejects Prometheus scrapes of NGF's `:9113` metrics endpoint (`deploy/terraform/k8s/core/metrics.tf`).

### Alternatives rejected

- **Istio Waypoint (`gatewayClassName: istio-waypoint`, `nolift-waypoint`)**: A waypoint is an East-West L7 mesh proxy listening on HBONE (`15008`) for mesh-enrolled Services. It does not terminate North-South `Host`-based HTTP routing from `cloudflared` on port `80`.
- **Traefik**: Not deployed in this cluster (only a stale `cattle-system/rancher` Ingress references `ingressClassName: traefik`). Its primary strengths—built-in Let's Encrypt ACME and edge WAF—are redundant with Cloudflare Tunnel, `cert-manager`, and Istio Ambient, and installing it would merely swap one extra ingress controller for another.
- **Staying on NGF**: Viable with lower short-term churn, but retains two proxy stacks, `SnippetsFilter` CRDs, and the NGF upgrade/metrics work in ADR 0012.

## Decision

Migrate `Gateway/edge` from NGINX Gateway Fabric (`gatewayClassName: powerlifting`) to **Istio Ingress Gateway (`gatewayClassName: istio`)** managed by the existing Istio `1.32.0` control plane, while keeping `nolift-waypoint` (`istio-waypoint`) exclusively for East-West L7 mesh policy.

```mermaid
flowchart LR
  CF[Cloudflare Edge / TLS / WAF] --> CFD[cloudflared x2<br/>Ambient ztunnel]
  CFD -->|:80 ClusterIP| EDGE[Gateway/edge<br/>gatewayClassName: istio]
  EDGE --> ROUTES[HTTPRoutes<br/>Standard Gateway API Filters]
  ROUTES --> BE[oauth2-proxy / KEDA HTTP<br/>authentik / litellm / argocd]
  BE <-->|East-West HBONE :15008| WP[nolift-waypoint<br/>gatewayClassName: istio-waypoint]
```

### 1. Gateway and ClusterIP provisioning (`deploy/terraform/k8s/network/gateway.tf`)

- Provision `Gateway/edge` with `gatewayClassName: istio` and a `ConfigMap` referenced via `spec.infrastructure.parametersRef` that sets `service.spec.type: ClusterIP` so no `LoadBalancer` is requested.
- Keep Gateway API CRDs managed in `deploy/terraform/k8s/network/gateway.tf` (aligned with Istio `1.32.0`).
- Decommission `helm_release.gateway_controller` (`nginx-gateway-fabric`) and `kubectl_manifest.nginx_mesh_proxy` only after staged cutover and live verification succeed.

### 2. Standard Gateway API filters instead of `SnippetsFilter` (`deploy/argocd/network/routes.yaml`, `deploy/terraform/k8s/argocd/mutations.tf`)

- Delete `SnippetsFilter/edge-headers` and `SnippetsFilter/llm-headers`.
- Replace `ExtensionRef` filters on `HTTPRoute/powerlifting-app` and `HTTPRoute/litellm` with portable Gateway API primitives:
  - `RequestHeaderModifier`: set `X-Forwarded-Proto: https`; remove `X-PL-Source-Principal`, `X-Internal-Api-Token`, and (on `powerlifting-app`) `Authorization`.
  - `ResponseHeaderModifier`: set `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`, and (on `powerlifting-app`) `Content-Security-Policy-Report-Only`.
  - `timeouts`: `request: 300s` on `powerlifting-app` and `request: 900s` on `litellm`.
- Update `edge_csp_patches` in `deploy/terraform/k8s/argocd/mutations.tf` to patch the `ResponseHeaderModifier` CSP header value on `HTTPRoute/powerlifting-app` instead of `SnippetsFilter/edge-headers`.
- Drop NGINX-specific buffering directives (`proxy_buffering off`, buffer sizes, `client_max_body_size`); Envoy streams responses and request bodies by default without NGINX's 1 MB cap, while Cloudflare edge limits and application-level validation enforce upload bounds.

### 3. Mesh identity, KEDA, and `cloudflared` ingress enforcement

- Istio creates ServiceAccount `edge-istio` (`cluster.local/ns/powerlifting/sa/edge-istio`) for `Gateway/edge` and labels its pods with `gateway.networking.k8s.io/gateway-name: edge`.
- Existing `NetworkPolicy` rules in `deploy/argocd/app/network-policy.yaml` already select `gateway.networking.k8s.io/gateway-name: edge` and require no selector changes.
- During staged cutover, add `cluster.local/ns/powerlifting/sa/edge-istio` alongside `sa/edge-powerlifting` in:
  - `deploy/argocd/app/mesh.yaml` (`litellm-edge-only`, `oauth2-proxy-edge-only`, `powerlifting-app-frontend-edge-only`)
  - `deploy/terraform/k8s/core/keda.tf` (`keda-interceptor`)
  Remove `sa/edge-powerlifting` after cutover completes.
- **Canary verification gate for `cloudflared` → `edge-istio`:** Today `edge-powerlifting-edge-only` enforces `source.principals: [cluster.local/ns/powerlifting/sa/cloudflared]` at ztunnel because both pods are Ambient-captured. Because an Istio Ingress Gateway runs Envoy directly rather than behind ztunnel, verify in a canary `Gateway` before cutover how `cloudflared` → `edge-istio:80` authentication behaves under `PeerAuthentication/powerlifting-strict-mtls` and enforce `cloudflared`-only ingress via verified mTLS principal or `NetworkPolicy` + Envoy `AuthorizationPolicy`.

### 4. Cloudflare Tunnel cutover and metrics

- `cloudflared` is gateway-agnostic and only needs an HTTP ClusterIP Service on port `80`. Cut over by either updating `tunnel_origin_url` in `deploy/terraform/` (CI scope) to `http://edge-istio.powerlifting.svc.cluster.local:80` or temporarily fronting `edge-istio` pods with a `Service/edge-powerlifting` selector alias during rollout.
- Replace the broken `nginx-gateway` (`9113`) scrape job in `deploy/terraform/k8s/core/metrics.tf` with Istio's `:15020/stats/prometheus` metrics on `edge-istio`.

## Consequences

- **Unified proxy and observability stack**: North-South edge routing and East-West L7 policy both run on Istio-managed Envoy under `istiod`, eliminating one Helm controller, ~60 MiB of steady-state memory overhead, and all `gateway.nginx.org` CRDs.
- **ADR 0012 simplification**: Once applied, this supersedes the NGINX Gateway Fabric `2.6.3` → `2.7.2` upgrade and `:9113` edge-scrape items in ADR 0012.
- **ADR 0006 preserved**: OAuth2 Proxy still owns browser sessions and OIDC, `powerlifting-app-frontend` stays anonymous, and workload-to-workload `AuthorizationPolicy` rules remain fail-closed.
- **Cutover risk**: Must be staged via canary `Gateway` first to confirm `cloudflared` → `edge-istio` mTLS/policy behavior, header stripping, LiteLLM streaming, and `utils/scripts/test-live-api.mjs` / `utils/scripts/test-live-browser.mjs` before removing NGF.
