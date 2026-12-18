mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
}

variables {
  region            = "ca-central-1"
  azs               = ["ca-central-1a"]
  min               = 0
  desired           = 1
  max               = 3
  instance_types    = ["m5.large"]
  ami_ssm_parameter = "/example/ami"
  root_volume_gib   = 40
  home_lan_cidr     = "192.168.0.0/24"
}

run "worker_sleep_schedule" {
  command = plan

  assert {
    condition     = aws_autoscaling_schedule.workers_sleep.recurrence == "0 6 * * *" && aws_autoscaling_schedule.workers_sleep.time_zone == "America/Toronto" && aws_autoscaling_schedule.workers_sleep.desired_capacity == 0
    error_message = "Workers must scale to zero at 6 a.m. Toronto time."
  }

  assert {
    condition     = aws_autoscaling_schedule.workers_wake.recurrence == "0 21 * * *" && aws_autoscaling_schedule.workers_wake.time_zone == "America/Toronto" && aws_autoscaling_schedule.workers_wake.desired_capacity == 1
    error_message = "Workers must scale to one at 9 p.m. Toronto time."
  }
}
