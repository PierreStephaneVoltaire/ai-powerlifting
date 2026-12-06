data "aws_ssm_parameter" "media_base_url" {
  name = "/powerlifting/media/cloudfront-base-url"
}

data "aws_ssm_parameter" "media_signing_key_pair_id" {
  name = "/powerlifting/media/cloudfront-signing-key-pair-id"
}

resource "kubernetes_config_map_v1" "app" {
  metadata {
    name      = "powerlifting-app-config"
    namespace = kubernetes_namespace_v1.powerlifting.metadata[0].name
  }

  data = {
    AWS_REGION                             = var.region
    DYNAMODB_TABLE                         = var.tables.powerlifting
    IF_USER_TABLE                          = var.tables.users
    IF_HEALTH_TABLE_NAME                   = var.tables.powerlifting
    IF_SESSIONS_TABLE_NAME                 = var.tables.sessions
    WORKOUT_VIDEOS_TABLE_NAME              = var.workout_videos_table
    POWERLIFTING_MASTER_COMPETITIONS_TABLE = var.tables.master_competitions
    POWERLIFTING_USER_COMPETITIONS_TABLE   = var.tables.user_competitions
    POWERLIFTING_MASTER_FEDERATIONS_TABLE  = var.tables.master_federations
    POWERLIFTING_USER_FEDERATIONS_TABLE    = var.tables.user_federations
    POWERLIFTING_GOALS_TABLE               = var.tables.goals
    GLOSSARY_TABLE_NAME                    = var.tables.glossary
    NODE_ENV                               = "production"
    PORT                                   = "3005"
    NATIVE_API_PORT                        = "3006"
    FRONTEND_URL                           = "https://${var.app_domain}"
    AUTHENTIK_CLIENT_ID                    = var.authentik_client_id
    AUTHENTIK_ISSUER_URL                   = "https://${var.auth_domain}/application/o/${var.authentik_client_id}/"
    AUTHENTIK_JWKS_URL                     = "http://authentik-server.${var.namespace}.svc.cluster.local/application/o/${var.authentik_client_id}/jwks/"
    NATIVE_AUTHENTIK_CLIENT_ID             = "nolift-mobile"
    NATIVE_AUTHENTIK_ISSUER_URL            = "https://${var.auth_domain}/application/o/nolift-mobile/"
    NATIVE_AUTHENTIK_JWKS_URL              = "http://authentik-server.${var.namespace}.svc.cluster.local/application/o/nolift-mobile/jwks/"
    MEDIA_CDN_BASE_URL                     = nonsensitive(data.aws_ssm_parameter.media_base_url.value)
    MEDIA_SIGNING_KEY_PAIR_ID              = nonsensitive(data.aws_ssm_parameter.media_signing_key_pair_id.value)
    MEDIA_VIDEO_URL_TTL_HOURS              = "72"
    VALKEY_URL                             = "redis://pl-valkey.${var.namespace}.svc.cluster.local:6379"
    OTEL_EXPORTER_OTLP_ENDPOINT            = "http://otel-collector.${kubernetes_namespace_v1.monitoring.metadata[0].name}.svc.cluster.local:4318"
    OTEL_EXPORTER_OTLP_PROTOCOL            = "http/protobuf"
  }
}
