locals {
  workload_identity_bucket          = "powerlifting-workload-identity-${local.account}-ca-central-1"
  workload_identity_issuer          = "${local.workload_identity_bucket}.s3.ca-central-1.amazonaws.com"
  workload_role_arn                 = "arn:aws:iam::${local.account}:role/nolift-*"
  worker_role_arn                   = "arn:aws:iam::${local.account}:role/nolift-k3s-workers"
  node_termination_handler_role_arn = "arn:aws:iam::${local.account}:role/nolift-aws-node-termination-handler"
  workload_buckets = [
    "powerlifting-session-videos",
    "powerlifting-data-2b0f699b",
    "powerlifting-reference-documents-${local.account}-${var.region}",
  ]
  workload_tables = [
    var.glossary_table_name,
    "if-health",
    "if-health-templates",
    "if-powerlifting-goals",
    "if-powerlifting-master-federations",
    "if-powerlifting-notifications",
    "if-powerlifting-requests",
    "if-powerlifting-tags",
    "if-powerlifting-user-competitions",
    "if-sessions",
    "if-supplements",
    "if-user",
    "if-webhooks",
    "workout-Videos",
  ]
}

resource "aws_iam_policy" "workload_boundary" {
  name = "nolift-workload-boundary"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:Scan", "dynamodb:BatchWriteItem", "dynamodb:ConditionCheckItem"]
        Resource = flatten([for table in local.workload_tables : [
          "arn:aws:dynamodb:${var.region}:${local.account}:table/${table}",
          "arn:aws:dynamodb:${var.region}:${local.account}:table/${table}/index/*",
        ]])
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem"]
        Resource = "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-custom-frames"
        Condition = {
          ArnEquals = {
            "aws:PrincipalArn" = "arn:aws:iam::${local.account}:role/nolift-powerlifting-app-backend"
          }
        }
      },
      {
        Effect   = "Allow"
        Action   = ["s3:ListBucket", "s3:ListBucketVersions", "s3:GetObject", "s3:GetObjectVersion", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"]
        Resource = flatten([for bucket in local.workload_buckets : ["arn:aws:s3:::${bucket}", "arn:aws:s3:::${bucket}/*"]])
      },
      {
        Effect    = "Allow"
        Action    = ["ssm:GetParameter", "ssm:GetParameters", "ssm:PutParameter", "ssm:DeleteParameter"]
        Resource  = ["arn:aws:ssm:${var.region}:${local.account}:parameter/nolift/*", "arn:aws:ssm:${var.region}:${local.account}:parameter/powerlifting/*"]
        Condition = { ArnNotEquals = { "aws:PrincipalArn" = local.worker_role_arn } }
      },
      {
        Effect    = "Allow"
        Action    = ["ssm:GetParameter", "ssm:GetParameters"]
        Resource  = "arn:aws:ssm:${var.region}:${local.account}:parameter/nolift/k3s/*"
        Condition = { ArnEquals = { "aws:PrincipalArn" = local.worker_role_arn } }
      },
      {
        Effect    = "Allow"
        Action    = ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey*", "kms:DescribeKey"]
        Resource  = "arn:aws:kms:${var.region}:${local.account}:key/*"
        Condition = { StringEquals = { "kms:ViaService" = "ssm.${var.region}.amazonaws.com" } }
      },
      {
        Effect = "Allow"
        Action = [
          "ssm:DescribeAssociation", "ssm:GetDeployablePatchSnapshotForInstance", "ssm:GetDocument", "ssm:DescribeDocument",
          "ssm:GetManifest", "ssm:ListAssociations", "ssm:ListInstanceAssociations", "ssm:PutInventory", "ssm:PutComplianceItems",
          "ssm:PutConfigurePackageResult", "ssm:UpdateAssociationStatus", "ssm:UpdateInstanceAssociationStatus", "ssm:UpdateInstanceInformation",
          "ssmmessages:CreateControlChannel", "ssmmessages:CreateDataChannel", "ssmmessages:OpenControlChannel", "ssmmessages:OpenDataChannel",
          "ec2messages:AcknowledgeMessage", "ec2messages:DeleteMessage", "ec2messages:FailMessage",
          "ec2messages:GetEndpoint", "ec2messages:GetMessages", "ec2messages:SendReply",
        ]
        Resource  = "*"
        Condition = { ArnEquals = { "aws:PrincipalArn" = local.worker_role_arn } }
      },
      {
        Effect    = "Allow"
        Action    = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
        Resource  = "arn:aws:sqs:${var.region}:${local.account}:nolift-k3s-*"
        Condition = { ArnEquals = { "aws:PrincipalArn" = local.node_termination_handler_role_arn } }
      },
      {
        Effect    = "Allow"
        Action    = ["autoscaling:CompleteLifecycleAction", "autoscaling:DescribeAutoScalingInstances", "autoscaling:DescribeTags", "ec2:DescribeInstances"]
        Resource  = "*"
        Condition = { ArnEquals = { "aws:PrincipalArn" = local.node_termination_handler_role_arn } }
      },
      {
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*"
      },
      {
        Effect = "Allow"
        Action = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:ListImages"]
        Resource = [
          "arn:aws:ecr:${var.region}:${local.account}:repository/if-powerlifting-*",
          "arn:aws:ecr:${var.region}:${local.account}:repository/lobehub",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["s3vectors:QueryVectors", "s3vectors:PutVectors", "s3vectors:GetVectors", "s3vectors:DeleteVectors", "s3vectors:ListVectors", "s3vectors:GetVectorBucket", "s3vectors:GetIndex"]
        Resource = "arn:aws:s3vectors:${var.region}:${local.account}:bucket/powerlifting-reference-vectors-${local.account}-${var.region}*"
      },
      {
        Effect   = "Allow"
        Action   = ["bedrock:InvokeModel*", "polly:SynthesizeSpeech"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = "sts:GetCallerIdentity"
        Resource = "*"
      },
    ]
  })
}

resource "aws_iam_role_policy" "workload_identity" {
  name = "nolift-workload-identity-terraform"
  role = var.ci_role_name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:CreateBucket", "s3:ListBucket", "s3:GetBucketLocation", "s3:GetBucketPolicy", "s3:PutBucketPolicy", "s3:GetBucketPublicAccessBlock", "s3:PutBucketPublicAccessBlock", "s3:GetBucketVersioning", "s3:GetEncryptionConfiguration", "s3:GetBucketTagging", "s3:GetBucketAcl", "s3:GetBucketCORS", "s3:GetLifecycleConfiguration", "s3:GetBucketLogging", "s3:GetBucketObjectLockConfiguration", "s3:GetReplicationConfiguration", "s3:GetAccelerateConfiguration", "s3:GetBucketRequestPayment", "s3:GetBucketWebsite"]
        Resource = "arn:aws:s3:::${local.workload_identity_bucket}"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = ["arn:aws:s3:::${local.workload_identity_bucket}/.well-known/openid-configuration", "arn:aws:s3:::${local.workload_identity_bucket}/openid/v1/jwks"]
      },
      {
        Effect   = "Allow"
        Action   = ["iam:CreateOpenIDConnectProvider", "iam:GetOpenIDConnectProvider", "iam:UpdateOpenIDConnectProviderThumbprint", "iam:TagOpenIDConnectProvider", "iam:ListOpenIDConnectProviderTags", "iam:UntagOpenIDConnectProvider", "iam:AddClientIDToOpenIDConnectProvider"]
        Resource = "arn:aws:iam::${local.account}:oidc-provider/${local.workload_identity_issuer}"
      },
      {
        Effect   = "Allow"
        Action   = ["iam:GetRole", "iam:UpdateAssumeRolePolicy", "iam:UpdateRole", "iam:TagRole", "iam:ListRoleTags", "iam:UntagRole", "iam:ListRolePolicies", "iam:GetRolePolicy", "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole"]
        Resource = local.workload_role_arn
      },
      {
        Effect    = "Allow"
        Action    = ["iam:CreateRole", "iam:PutRolePolicy", "iam:PutRolePermissionsBoundary"]
        Resource  = local.workload_role_arn
        Condition = { ArnEquals = { "iam:PermissionsBoundary" = aws_iam_policy.workload_boundary.arn } }
      },
      {
        Effect    = "Deny"
        Action    = ["iam:CreateRole", "iam:PutRolePolicy", "iam:PutRolePermissionsBoundary"]
        Resource  = local.workload_role_arn
        Condition = { ArnNotEquals = { "iam:PermissionsBoundary" = aws_iam_policy.workload_boundary.arn } }
      },
      {
        Effect   = "Deny"
        Action   = "iam:DeleteRolePermissionsBoundary"
        Resource = local.workload_role_arn
      },
      {
        Effect   = "Deny"
        Action   = ["iam:CreatePolicyVersion", "iam:SetDefaultPolicyVersion", "iam:DeletePolicyVersion", "iam:DeletePolicy"]
        Resource = aws_iam_policy.workload_boundary.arn
      },
    ]
  })
}

resource "aws_iam_policy" "reference_vectors_ci" {
  name = "nolift-reference-vectors-terraform"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3vectors:CreateVectorBucket", "s3vectors:DeleteVectorBucket", "s3vectors:GetVectorBucket", "s3vectors:ListVectorBuckets", "s3vectors:CreateIndex", "s3vectors:DeleteIndex", "s3vectors:GetIndex", "s3vectors:ListIndexes", "s3vectors:ListTagsForResource", "s3vectors:TagResource", "s3vectors:UntagResource"]
      Resource = "arn:aws:s3vectors:${var.region}:${local.account}:bucket/powerlifting-reference-vectors-${local.account}-${var.region}*"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "reference_vectors_ci" {
  role       = var.ci_role_name
  policy_arn = aws_iam_policy.reference_vectors_ci.arn
}

resource "aws_iam_role_policy" "custom_frames_backend" {
  name = "nolift-custom-frames-access"
  role = "nolift-powerlifting-app-backend"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem"]
      Resource = "arn:aws:dynamodb:${var.region}:${local.account}:table/if-powerlifting-custom-frames"
    }]
  })
}
