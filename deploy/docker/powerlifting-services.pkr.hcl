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

source "docker" "powerlifting_services" {
  image    = "public.ecr.aws/docker/library/python:3.12-slim"
  commit   = true
  platform = "linux/amd64"
  changes = [
    "WORKDIR /opt/powerlifting",
    "ENV PYTHONUNBUFFERED=1",
    "USER service",
    "EXPOSE 8000",
    "CMD [\"python\", \"-m\", \"uvicorn\", \"services.runtime.app:app\", \"--host\", \"0.0.0.0\", \"--port\", \"8000\"]"
  ]
}

build {
  name    = "powerlifting-services"
  sources = ["source.docker.powerlifting_services"]

  provisioner "shell" {
    inline = ["mkdir -p /opt/powerlifting"]
  }

  provisioner "file" {
    source      = "../../src/services"
    destination = "/opt/powerlifting/"
  }

  provisioner "shell" {
    inline = [
      "pip install --no-cache-dir -r /opt/powerlifting/services/runtime/requirements.txt",
      "rm -rf /opt/powerlifting/services/coach_discord",
      "rm -rf /opt/powerlifting/services/calculations /opt/powerlifting/services/export /opt/powerlifting/services/imports /opt/powerlifting/services/templates /opt/powerlifting/services/weight_log /opt/powerlifting/services/goals /opt/powerlifting/services/lift_profiles /opt/powerlifting/services/federation /opt/powerlifting/services/performance /opt/powerlifting/services/analytics /opt/powerlifting/services/rankings /opt/powerlifting/services/analytics-ai /opt/powerlifting/services/analytics-export /opt/powerlifting/services/prompt-cache /opt/powerlifting/services/sessions /opt/powerlifting/services/program /opt/powerlifting/services/competition /opt/powerlifting/services/profile /opt/powerlifting/services/glossary /opt/powerlifting/services/pdfdoc /opt/powerlifting/services/otel /opt/powerlifting/services/otel-rs",
      "find /opt/powerlifting/services -name tests -type d -prune -exec rm -rf {} +",
      "find /opt/powerlifting -name target -type d -prune -exec rm -rf {} +",
      "find /opt/powerlifting -name __pycache__ -type d -prune -exec rm -rf {} +",
      "useradd -m -u 10001 service"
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
