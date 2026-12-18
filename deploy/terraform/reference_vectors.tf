variable "reference_vector_dimensions" {
  type    = number
  default = 1536
}

locals {
  reference_vector_bucket = "powerlifting-reference-vectors-${data.aws_caller_identity.workload_identity.account_id}-${var.region}"
  reference_vector_index  = "powerlifting-reference"
  reference_vector_keys   = ["collection", "scope", "federation_id", "edition", "effective_date_epoch", "source_key", "content_sha256"]
}

resource "aws_s3vectors_vector_bucket" "reference" {
  vector_bucket_name = local.reference_vector_bucket
}

resource "aws_s3vectors_index" "reference" {
  vector_bucket_name = aws_s3vectors_vector_bucket.reference.vector_bucket_name
  index_name         = local.reference_vector_index
  data_type          = "float32"
  dimension          = var.reference_vector_dimensions
  distance_metric    = "cosine"

  metadata_configuration {
    non_filterable_metadata_keys = ["source_text"]
  }
}

output "reference_vector_bucket" {
  value = aws_s3vectors_vector_bucket.reference.vector_bucket_name
}

output "reference_vector_index" {
  value = aws_s3vectors_index.reference.index_name
}

output "reference_vector_filterable_keys" {
  value = local.reference_vector_keys
}
