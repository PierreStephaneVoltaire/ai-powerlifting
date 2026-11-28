output "lambda_function_name" {
  value = aws_lambda_function.runner.function_name
}

output "lambda_function_arn" {
  value = aws_lambda_function.runner.arn
}

output "lambda_execution_role_arn" {
  value = aws_iam_role.runner_zero_priv.arn
}

output "ecr_repository_url" {
  value = aws_ecr_repository.runner.repository_url
}

output "dynamodb_table_name" {
  value = aws_dynamodb_table.custom_frames.name
}

output "dynamodb_table_arn" {
  value = aws_dynamodb_table.custom_frames.arn
}

output "backend_iam_policy_json" {
  value = data.aws_iam_policy_document.backend_access.json
}
