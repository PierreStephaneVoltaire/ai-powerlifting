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

source "docker" "powerlifting_custom_frame_runner" {
  image       = "cgr.dev/chainguard/wolfi-base:latest"
  commit      = true
  run_command = ["-d", "-i", "-t", "--entrypoint=/bin/sh", "--", "{{.Image}}"]
  platform    = "linux/amd64"
  changes = [
    "USER 65532:65532",
    "ENTRYPOINT [\"/usr/local/bin/pl-custom-frame-runner\"]"
  ]
}

build {
  name    = "powerlifting-custom-frame-runner"
  sources = ["source.docker.powerlifting_custom_frame_runner"]

  provisioner "shell-local" {
    inline = [
      "rm -rf .build/custom-frame-runner && mkdir -p .build/custom-frame-runner",
      "docker run --rm --platform linux/amd64 --user $(id -u):$(id -g) -e HOME=/tmp -e CARGO_HOME=/tmp/cargo -e CARGO_TARGET_DIR=/tmp/target -e CARGO_BUILD_JOBS=4 -v \"$(cd ../.. && pwd)/src/lambda/custom-frame-runner:/workspace/custom-frame-runner:ro\" -v \"$(pwd)/.build/custom-frame-runner:/out\" -w /workspace/custom-frame-runner --entrypoint /bin/sh cgr.dev/chainguard/rust:latest -c 'cargo build --release --locked && cp /tmp/target/release/pl-custom-frame-runner /out/pl-custom-frame-runner'"
    ]
  }

  provisioner "shell" {
    inline = ["mkdir -p /usr/local/bin"]
  }

  provisioner "file" {
    generated   = true
    source      = ".build/custom-frame-runner/pl-custom-frame-runner"
    destination = "/usr/local/bin/pl-custom-frame-runner"
  }

  provisioner "shell" {
    inline = ["chmod 755 /usr/local/bin/pl-custom-frame-runner"]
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
