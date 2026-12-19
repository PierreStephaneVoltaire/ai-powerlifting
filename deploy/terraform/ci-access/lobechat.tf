resource "aws_iam_role_policy" "lobechat_ssm" {
  name = "powerlifting-lobechat-ssm"
  role = var.ci_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["ssm:GetParametersByPath"]
      Resource = [
        "arn:aws:ssm:${var.region}:${local.account}:parameter/powerlifting/lobechat",
        "arn:aws:ssm:${var.region}:${local.account}:parameter/powerlifting/lobechat/*",
      ]
    }]
  })
}
