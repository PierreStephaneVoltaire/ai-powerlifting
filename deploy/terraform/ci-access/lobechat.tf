resource "aws_iam_policy" "lobechat_ssm" {
  name = "powerlifting-lobechat-ssm"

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

resource "aws_iam_role_policy_attachment" "lobechat_ssm" {
  role       = var.ci_role_name
  policy_arn = aws_iam_policy.lobechat_ssm.arn
}
