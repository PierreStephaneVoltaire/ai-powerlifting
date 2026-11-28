resource "aws_ecr_repository" "runner" {
  name                 = var.ecr_repository_name
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = var.tags
}

resource "aws_ecr_lifecycle_policy" "runner_keep_5" {
  repository = aws_ecr_repository.runner.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Retain last 5 custom frame runner images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 5
      }
      action = {
        type = "expire"
      }
    }]
  })
}

resource "aws_cloudwatch_log_group" "runner" {
  name              = "/aws/lambda/${var.function_name}"
  retention_in_days = var.log_retention_days
  tags              = var.tags
}

resource "aws_lambda_function" "runner" {
  function_name = var.function_name
  role          = aws_iam_role.runner_zero_priv.arn
  package_type  = "Image"
  image_uri     = var.image_uri != "" ? var.image_uri : "${aws_ecr_repository.runner.repository_url}:${var.image_tag}"
  memory_size   = var.memory_size
  timeout       = var.timeout
  architectures = ["x86_64"]

  ephemeral_storage {
    size = 512
  }

  environment {
    variables = {
      CUSTOM_FRAMES_SCHEMA_VERSION = "v1"
      CUSTOM_FRAMES_MAX_BYTES      = "524288"
    }
  }

  tags = var.tags

  depends_on = [
    aws_cloudwatch_log_group.runner,
    aws_iam_role_policy.runner_logs_only,
  ]
}

resource "aws_dynamodb_table" "custom_frames" {
  name         = var.table_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  point_in_time_recovery {
    enabled = true
  }

  server_side_encryption {
    enabled = true
  }

  lifecycle {
    prevent_destroy = true
  }

  tags = var.tags
}
