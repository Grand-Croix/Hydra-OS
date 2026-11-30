# Generic Hydra OS bridge-services–equivalent job. Public-safe: no Hydra registry,
# Vault, or PKI. Operators supply images and placement via Nomad variables.
# Job label is literal (HCL forbids interpolation in block labels); set Job.ID via
# the plugin request `variables.job_name` after parse.

variable "namespace" {
  type        = string
  default     = "default"
  description = "Nomad namespace for the job."
}

variable "datacenter" {
  type        = string
  description = "Target Nomad datacenter / placement constraint (required)."
}

variable "node_pool" {
  type        = string
  default     = "default"
  description = "Nomad node pool."
}

variable "zone_id" {
  type        = string
  description = "Hydra OS zone identifier passed into bridge tasks (required)."
}

variable "bridge_api_image" {
  type        = string
  description = "Full docker image ref for the zone controller API (required)."
}

variable "priority" {
  type        = number
  default     = 80
  description = "Nomad job priority."
}

job "bridge-services" {
  namespace   = var.namespace
  datacenters = [var.datacenter]
  type        = "system"
  priority    = var.priority
  node_pool   = var.node_pool

  update {
    max_parallel      = 1
    health_check      = "checks"
    min_healthy_time  = "30s"
    healthy_deadline  = "5m"
    progress_deadline = "10m"
    auto_revert       = true
  }

  group "zone" {
    network {
      mode = "host"

      port "api" {
        static = 80
      }
    }

    restart {
      attempts = 10
      delay    = "30s"
      interval = "5m"
      mode     = "delay"
    }

    task "controller" {
      driver = "docker"

      config {
        image        = var.bridge_api_image
        network_mode = "host"
      }

      env {
        BROKKR_ZONE_ID = var.zone_id
        LOG_LEVEL      = "info"
        HOST           = "0.0.0.0"
        PORT           = "${NOMAD_PORT_api}"
      }

      service {
        name     = "controller"
        port     = "api"
        address  = "${attr.unique.network.ip-address}"
        provider = "nomad"
        tags     = ["controller", "api", var.datacenter]

        check {
          type     = "http"
          name     = "controller-health"
          path     = "/api/health"
          interval = "10s"
          timeout  = "5s"
        }
      }

      resources {
        cpu    = 2000
        memory = 4096
      }

      kill_timeout = "15s"
    }
  }
}
