module "ecr" {
  source = "./modules/ecr"

  repository_prefix                = "if"
  repository_names                 = ["powerlifting-app-backend", "powerlifting-app-frontend", "powerlifting-analytics", "powerlifting-rankings", "powerlifting-analytics-ai", "powerlifting-prompt-cache-api", "powerlifting-glossary", "powerlifting-analytics-export", "powerlifting-sessions", "powerlifting-program", "powerlifting-competition", "powerlifting-calculations", "powerlifting-export", "powerlifting-imports", "powerlifting-templates", "powerlifting-weight-log", "powerlifting-goals", "powerlifting-lift-profiles", "powerlifting-federation", "powerlifting-performance", "powerlifting-profile", "powerlifting-coach-agent", "powerlifting-coach-discord", "powerlifting-assistant", "powerlifting-fns"]
  untagged_expiry_repository_names = ["powerlifting-fns"]
}

module "session_videos" {
  source = "./modules/session_videos"

  bucket_name = "powerlifting-session-videos"
}

module "video_thumbnail_lambda" {
  source = "./modules/video_thumbnail_lambda"

  function_name       = "video-thumbnail-generator"
  lambda_role_name    = "video-thumbnail-lambda-role"
  region              = "ca-central-1"
  videos_bucket_id    = module.session_videos.bucket_id
  videos_bucket_arn   = module.session_videos.bucket_arn
  health_table_name   = "if-health"
  sessions_table_name = "if-sessions"
  videos_table_name   = module.powerlifting_dynamodb.workout_videos_table_name
}

module "cloudfront" {
  source = "./modules/cloudfront"

  distribution_name = "powerlifting-session-videos"

  session_videos_bucket_id                   = module.session_videos.bucket_id
  session_videos_bucket_arn                  = module.session_videos.bucket_arn
  session_videos_bucket_regional_domain_name = module.session_videos.bucket_regional_domain_name
  session_videos_origin_id                   = "powerlifting-session-videos"
}

module "powerlifting_dynamodb" {
  source = "./modules/powerlifting_dynamodb"

  glossary_table_name = var.glossary_table_name
}

module "glossary_catalog_lambda" {
  source = "./modules/glossary_catalog_lambda"

  function_name = var.glossary_catalog_function_name
  table_name    = module.powerlifting_dynamodb.glossary_table_name
  table_arn     = module.powerlifting_dynamodb.glossary_table_arn
  stream_arn    = module.powerlifting_dynamodb.glossary_stream_arn
  zip_path      = "${path.module}/../../src/lambda/glossary-catalog/dist/bootstrap.zip"
}

module "powerlifting_dataset" {
  source = "./modules/powerlifting_dataset"
}

module "powerlifting_master_sync" {
  source = "./modules/powerlifting_master_sync"
}

module "tunnel" {
  source = "./modules/tunnel"

  account_id                = var.cloudflare_account_id
  name                      = "powerlifting"
  zone                      = var.app_zone
  hostname                  = var.app_domain
  origin_url                = var.tunnel_origin_url
  zone_plan                 = var.cloudflare_zone_plan
  auth_hostname             = var.auth_domain
  auth_origin_url           = var.tunnel_origin_url
  llm_hostname              = var.llm_domain
  llm_origin_url            = var.tunnel_origin_url
  argocd_hostname           = var.argocd_domain
  argocd_origin_url         = var.tunnel_origin_url
  secrets_hostname          = var.secrets_domain
  secrets_origin_url        = var.tunnel_origin_url
  chat_hostname             = "chat.${var.app_zone}"
  chat_origin_url           = var.tunnel_origin_url
  objects_hostname          = "objects.${var.app_zone}"
  objects_origin_url        = var.tunnel_origin_url
  gateway_hostname          = "gateway.${var.app_zone}"
  gateway_origin_url        = var.tunnel_origin_url
  device_gateway_hostname   = "device-gateway.${var.app_zone}"
  device_gateway_origin_url = var.tunnel_origin_url
  token_parameter_name      = "/powerlifting/k8s/tunnel-token"
}

module "k3s_workers" {
  count             = var.workers_enabled ? 1 : 0
  home_lan_cidr     = var.home_lan_cidr
  source            = "./modules/k3s_workers"
  region            = var.region
  azs               = var.worker_azs
  min               = var.worker_min
  desired           = var.worker_desired
  max               = var.worker_max
  instance_types    = var.worker_instance_types
  ami_ssm_parameter = var.worker_ami_ssm_parameter
  root_volume_gib   = var.worker_root_volume_gib
  spot_max_price    = var.worker_spot_max_price
}
