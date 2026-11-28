variable "function_name" {
  type    = string
  default = "pl-custom-frame-runner"
}

variable "table_name" {
  type    = string
  default = "if-powerlifting-custom-frames"
}

variable "ecr_repository_name" {
  type    = string
  default = "pl-custom-frame-runner"
}

variable "image_tag" {
  type    = string
  default = "latest"
}

variable "image_uri" {
  type    = string
  default = ""
}

variable "memory_size" {
  type    = number
  default = 512

  validation {
    condition     = var.memory_size >= 128 && var.memory_size <= 1024
    error_message = "memory_size must be between 128 and 1024 MB."
  }
}

variable "timeout" {
  type    = number
  default = 15

  validation {
    condition     = var.timeout >= 1 && var.timeout <= 15
    error_message = "timeout must be between 1 and 15 seconds."
  }
}

variable "log_retention_days" {
  type    = number
  default = 14
}

variable "data_bucket_arn" {
  type    = string
  default = ""
}

variable "emr_serverless_application_arn" {
  type    = string
  default = ""
}

variable "tags" {
  type = map(string)
  default = {
    Project = "powerlifting-app"
    Service = "custom-frames"
  }
}
