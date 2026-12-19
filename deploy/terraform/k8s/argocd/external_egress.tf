locals {
  external_egress_patches = { for app, docs in local.external_egress_docs : app => concat(
    [for d in docs : {
      target = { kind = d.kind, name = d.metadata.name }
      patch = !var.app_inputs.external_service_entries_enabled && !try(d.metadata.annotations["nolift.io/external-egress"] == "rustfs", false) ? yamlencode({
        apiVersion = d.apiVersion
        kind       = d.kind
        metadata   = { name = d.metadata.name }
        "$patch"   = "delete"
        }) : (
        d.kind == "ServiceEntry" ? yamlencode([{
          op   = "replace"
          path = "/spec/hosts"
          value = [for h in d.spec.hosts :
            replace(
              replace(
                replace(
                  replace(
                    replace(h, "${local.marker}auth_domain", local.private_values.auth_domain),
                    "${local.marker}dataset_bucket", local.private_values.dataset_bucket
                  ),
                  "${local.marker}reference_bucket", local.private_values.reference_bucket
                ),
                "${local.marker}region", local.private_values.region
              ),
              "${local.marker}objects_domain", local.private_values.objects_domain
            )
          ]
          }]) : (
          d.metadata.name == "aws-sts-external-callers" ? yamlencode([{
            op    = "replace"
            path  = "/spec/rules/0/from/0/source/principals"
            value = [for caller in sort(tolist(setunion(local.aws_accounts, toset(["pl-coach-discord"])))) : "cluster.local/ns/${var.namespace}/sa/${caller}"]
            }]) : (
            d.metadata.name == "openai-api-external-callers" && var.app_inputs.litellm_openai_default_enabled ? yamlencode([{
              op    = "replace"
              path  = "/spec/rules/0/from/0/source/principals"
              value = ["cluster.local/ns/${var.namespace}/sa/litellm"]
            }]) : ""
          )
        )
      )
    } if(!var.app_inputs.external_service_entries_enabled && !try(d.metadata.annotations["nolift.io/external-egress"] == "rustfs", false)) || d.kind == "ServiceEntry" || d.metadata.name == "aws-sts-external-callers" || (d.metadata.name == "openai-api-external-callers" && var.app_inputs.litellm_openai_default_enabled)]
  ) }
}
