resource "aws_iam_policy" "export_google_oauth_ssm" {
  name = "powerlifting-export-google-oauth-ssm"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["ssm:GetParametersByPath"]
      Resource = [
        "arn:aws:ssm:${var.region}:${local.account}:parameter/powerlifting/export/google_oauth",
        "arn:aws:ssm:${var.region}:${local.account}:parameter/powerlifting/export/google_oauth/*",
      ]
    }]
  })
}

resource "aws_iam_role_policy_attachment" "export_google_oauth_ssm" {
  role       = var.ci_role_name
  policy_arn = aws_iam_policy.export_google_oauth_ssm.arn
}
