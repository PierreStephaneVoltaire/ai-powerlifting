data "aws_iam_policy_document" "runner_assume_role" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "runner_zero_priv" {
  name               = "${var.function_name}-zero-priv-role"
  assume_role_policy = data.aws_iam_policy_document.runner_assume_role.json
  tags               = var.tags
}

data "aws_iam_policy_document" "runner_logs_only" {
  statement {
    sid    = "CloudWatchLogsOnly"
    effect = "Allow"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
    ]
    resources = [
      "${aws_cloudwatch_log_group.runner.arn}:*",
    ]
  }
}

resource "aws_iam_role_policy" "runner_logs_only" {
  name   = "${var.function_name}-logs-only"
  role   = aws_iam_role.runner_zero_priv.id
  policy = data.aws_iam_policy_document.runner_logs_only.json
}

data "aws_iam_policy_document" "backend_access" {
  statement {
    sid       = "InvokeCustomFrameRunner"
    effect    = "Allow"
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.runner.arn]
  }

  statement {
    sid    = "CustomFramesDefinitionStore"
    effect = "Allow"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:Query",
    ]
    resources = [aws_dynamodb_table.custom_frames.arn]
  }

  dynamic "statement" {
    for_each = var.data_bucket_arn != "" ? [1] : []
    content {
      sid    = "CustomFramesS3ScopedIO"
      effect = "Allow"
      actions = [
        "s3:GetObject",
        "s3:PutObject",
      ]
      resources = [
        "${var.data_bucket_arn}/custom-frames-input/*",
        "${var.data_bucket_arn}/custom-frames-output/*",
      ]
    }
  }

  dynamic "statement" {
    for_each = var.emr_serverless_application_arn != "" ? [1] : []
    content {
      sid    = "CustomFramesEmrServerlessBatch"
      effect = "Allow"
      actions = [
        "emr-serverless:StartJobRun",
        "emr-serverless:GetJobRun",
        "emr-serverless:CancelJobRun",
      ]
      resources = [
        var.emr_serverless_application_arn,
        "${var.emr_serverless_application_arn}/jobruns/*",
      ]
    }
  }
}
