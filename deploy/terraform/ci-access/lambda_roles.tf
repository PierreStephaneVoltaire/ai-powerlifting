locals {
  master_sync_role_arn         = "arn:aws:iam::${local.account}:role/powerlifting-master-sync-lambda-role"
  master_sync_boundary_arn     = "arn:aws:iam::${local.account}:policy/powerlifting-master-sync-boundary"
  master_sync_log_group        = "arn:aws:logs:${var.region}:${local.account}:log-group:/aws/lambda/powerlifting-master-sync"
  video_thumbnail_role_arn     = "arn:aws:iam::${local.account}:role/video-thumbnail-lambda-role"
  video_thumbnail_boundary_arn = "arn:aws:iam::${local.account}:policy/video-thumbnail-generator-boundary"
  video_thumbnail_log_group    = "arn:aws:logs:${var.region}:${local.account}:log-group:/aws/lambda/video-thumbnail-generator"
  video_thumbnail_bucket_arn   = "arn:aws:s3:::powerlifting-session-videos"
}

resource "aws_iam_policy" "master_sync_boundary" {
  name = "powerlifting-master-sync-boundary"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "logs:CreateLogGroup"
        Resource = local.master_sync_log_group
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${local.master_sync_log_group}:*"
      },
      {
        Effect = "Allow"
        Action = [
          "dynamodb:DescribeStream",
          "dynamodb:GetRecords",
          "dynamodb:GetShardIterator",
          "dynamodb:ListStreams",
        ]
        Resource = [
          "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-master-competitions/stream/*",
          "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-master-federations/stream/*",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan"]
        Resource = "arn:aws:dynamodb:${var.region}:${local.account}:table/if-user"
      },
      {
        Effect = "Allow"
        Action = [
          "dynamodb:BatchGetItem",
          "dynamodb:BatchWriteItem",
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:UpdateItem",
          "dynamodb:Query",
        ]
        Resource = [
          "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-user-competitions",
          "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-user-federations",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:SendMessage"]
        Resource = "arn:aws:sqs:${var.region}:${local.account}:powerlifting-master-sync-dlq"
      },
    ]
  })
}

resource "aws_iam_policy" "video_thumbnail_boundary" {
  name = "video-thumbnail-generator-boundary"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "logs:CreateLogGroup"
        Resource = local.video_thumbnail_log_group
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${local.video_thumbnail_log_group}:*"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:DeleteObject"]
        Resource = "${local.video_thumbnail_bucket_arn}/videos/*"
      },
      {
        Effect = "Allow"
        Action = ["s3:PutObject"]
        Resource = [
          "${local.video_thumbnail_bucket_arn}/thumbnails/*",
          "${local.video_thumbnail_bucket_arn}/processed/*",
        ]
      },
      {
        Effect = "Allow"
        Action = ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:GetItem"]
        Resource = [
          "arn:aws:dynamodb:${var.region}:${local.account}:table/if-health",
          "arn:aws:dynamodb:${var.region}:${local.account}:table/if-sessions",
          "arn:aws:dynamodb:${var.region}:${local.account}:table/workout-Videos",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem", "dynamodb:GetItem"]
        Resource = "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-notifications"
      },
    ]
  })
}

resource "aws_iam_policy" "lambda_roles" {
  name = "powerlifting-lambda-roles-terraform"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = ["iam:CreateRole", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:PutRolePermissionsBoundary"]
        Resource  = local.master_sync_role_arn
        Condition = { StringEquals = { "iam:PermissionsBoundary" = local.master_sync_boundary_arn } }
      },
      {
        Effect    = "Allow"
        Action    = ["iam:CreateRole", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:PutRolePermissionsBoundary"]
        Resource  = local.video_thumbnail_role_arn
        Condition = { StringEquals = { "iam:PermissionsBoundary" = local.video_thumbnail_boundary_arn } }
      },
      {
        Effect = "Allow"
        Action = [
          "iam:GetRole",
          "iam:GetRolePolicy",
          "iam:ListRolePolicies",
          "iam:ListAttachedRolePolicies",
          "iam:ListInstanceProfilesForRole",
          "iam:TagRole",
          "iam:UntagRole",
          "iam:UpdateRole",
          "iam:UpdateAssumeRolePolicy",
        ]
        Resource = [
          local.master_sync_role_arn,
          local.video_thumbnail_role_arn,
        ]
      },
      {
        Effect    = "Allow"
        Action    = "iam:PassRole"
        Resource  = [local.master_sync_role_arn, local.video_thumbnail_role_arn]
        Condition = { StringEquals = { "iam:PassedToService" = "lambda.amazonaws.com" } }
      },
      {
        Effect   = "Allow"
        Action   = ["iam:GetPolicy", "iam:GetPolicyVersion"]
        Resource = [aws_iam_policy.master_sync_boundary.arn, aws_iam_policy.video_thumbnail_boundary.arn]
      },
      {
        Effect = "Deny"
        Action = ["iam:DeleteRolePermissionsBoundary", "iam:CreatePolicyVersion", "iam:SetDefaultPolicyVersion", "iam:DeletePolicy"]
        Resource = [
          local.master_sync_role_arn,
          local.video_thumbnail_role_arn,
          aws_iam_policy.master_sync_boundary.arn,
          aws_iam_policy.video_thumbnail_boundary.arn,
        ]
      },
    ]
  })
}

resource "aws_iam_role_policy_attachment" "lambda_roles" {
  role       = var.ci_role_name
  policy_arn = aws_iam_policy.lambda_roles.arn
}
