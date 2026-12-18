resource "aws_s3_bucket" "lobechat_files" {
  bucket = "powerlifting-lobechat-files-${data.aws_caller_identity.workload_identity.account_id}-${var.region}"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "lobechat_files" {
  bucket                  = aws_s3_bucket.lobechat_files.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "lobechat_files" {
  bucket = aws_s3_bucket.lobechat_files.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_cors_configuration" "lobechat_files" {
  bucket = aws_s3_bucket.lobechat_files.id

  cors_rule {
    allowed_origins = ["https://chat.${var.app_zone}"]
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_headers = ["*"]
    max_age_seconds = 3000
  }
}

resource "aws_iam_user" "lobechat_files" {
  name = "powerlifting-lobechat-files"
}

resource "aws_iam_user_policy" "lobechat_files" {
  name = "lobechat-files-bucket"
  user = aws_iam_user.lobechat_files.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.lobechat_files.arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:ListBucket", "s3:GetBucketLocation"]
        Resource = aws_s3_bucket.lobechat_files.arn
      },
    ]
  })
}

resource "aws_iam_access_key" "lobechat_files" {
  user = aws_iam_user.lobechat_files.name
}

resource "aws_ssm_parameter" "lobechat_s3_bucket" {
  name  = "/powerlifting/lobechat/s3_bucket"
  type  = "String"
  value = aws_s3_bucket.lobechat_files.id
}

resource "aws_ssm_parameter" "lobechat_s3_access_key_id" {
  name  = "/powerlifting/lobechat/s3_access_key_id"
  type  = "SecureString"
  value = aws_iam_access_key.lobechat_files.id
}

resource "aws_ssm_parameter" "lobechat_s3_secret_access_key" {
  name  = "/powerlifting/lobechat/s3_secret_access_key"
  type  = "SecureString"
  value = aws_iam_access_key.lobechat_files.secret
}
