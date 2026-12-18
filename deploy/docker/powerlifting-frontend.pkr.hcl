packer {
  required_plugins {
    docker = {
      version = ">= 1.0.0"
      source  = "github.com/hashicorp/docker"
    }
  }
}

variable "image_repository" {
  type = string
}

variable "image_tag" {
  type    = string
  default = "latest"
}

variable "api_url" {
  type    = string
  default = "/api"
}

variable "cloudfront_media_base_url" {
  type        = string
  default     = ""
  description = "CloudFront distribution base URL (https://<domain>) used as VITE_CLOUDFRONT_MEDIA_BASE_URL so thumbnails load from the CDN"
}

source "docker" "powerlifting_frontend" {
  image    = "public.ecr.aws/docker/library/node:20-alpine"
  commit   = true
  platform = "linux/amd64"
  changes = [
    "WORKDIR /app",
    "EXPOSE 3001",
    "CMD [\"node\", \"/app/server/server.mjs\"]"
  ]
}

build {
  name    = "powerlifting-frontend"
  sources = ["source.docker.powerlifting_frontend"]

  provisioner "shell" {
    inline = [
      "apk add --no-cache curl",
      "mkdir -p /workspace /app/server"
    ]
  }

  provisioner "file" {
    source      = "../../"
    destination = "/workspace"
  }

  provisioner "shell" {
    inline = [
      "cd /workspace/src",
      "npm ci",
      "npm run build --workspace=dependencies/types",
      "VITE_API_URL=${var.api_url} VITE_API_BASE_URL=${var.api_url} VITE_CLOUDFRONT_MEDIA_BASE_URL=${var.cloudfront_media_base_url} npm run build --workspace=frontend",
      "cp -r frontend/dist /app/dist",
      "cp frontend/server/server.mjs frontend/server/html.mjs frontend/server/profiles.mjs /app/server/"
    ]
  }

  post-processors {
    post-processor "docker-tag" {
      repository = var.image_repository
      tags       = [var.image_tag]
    }
    post-processor "docker-push" {
      name         = "publish"
      ecr_login    = true
      login_server = split("/", var.image_repository)[0]
    }
  }
}
