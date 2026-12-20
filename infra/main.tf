terraform {
  required_version = ">= 1.6"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.36"
    }
  }
}

variable "context" {
  description = "Existing cluster context in ~/.kube/config"
  type        = string
}
variable "image" {
  description = "Image built from the Dockerfile, preferably by immutable digest"
  type        = string
}
variable "namespace" {
  type    = string
  default = "siteledger"
}
variable "enable_worker" {
  description = "The runtime secret must include a delivery target"
  type        = bool
  default     = false
}
provider "kubernetes" {
  config_path    = pathexpand("~/.kube/config")
  config_context = var.context
}

resource "kubernetes_deployment_v1" "app" {
  for_each = toset(var.enable_worker ? ["web", "worker"] : ["web"])
  metadata {
    name      = "siteledger-${each.key}"
    namespace = var.namespace
  }
  spec {
    replicas = 1
    selector {
      match_labels = { app = "siteledger-${each.key}" }
    }
    template {
      metadata {
        labels = { app = "siteledger-${each.key}" }
      }
      spec {
        automount_service_account_token = false
        security_context {
          run_as_non_root = true
          run_as_user     = 1000
        }
        container {
          name    = each.key
          image   = var.image
          command = ["node", "--import", "tsx", each.key == "web" ? "server/index.ts" : "server/worker.ts"]
          env {
            name  = "SITE_MODE"
            value = "production"
          }
          env_from {
            secret_ref {
              name = "siteledger-runtime"
            }
          }
          security_context {
            allow_privilege_escalation = false
            capabilities {
              drop = ["ALL"]
            }
          }
          resources {
            requests = { cpu = "100m", memory = "192Mi" }
            limits   = { cpu = "1", memory = "1Gi" }
          }
          dynamic "readiness_probe" {
            for_each = each.key == "web" ? [1] : []
            content {
              http_get {
                path = "/health"
                port = 4310
              }
              timeout_seconds = 3
            }
          }
        }
      }
    }
  }
}

resource "kubernetes_service_v1" "web" {
  metadata {
    name      = "siteledger"
    namespace = var.namespace
  }
  spec {
    selector = { app = "siteledger-web" }
    type     = "ClusterIP"
    port {
      port        = 80
      target_port = 4310
    }
  }
}

variable "hostname" {
  description = "Optional HTTPS hostname. Leave empty for a cluster-internal service."
  type        = string
  default     = ""
}
variable "ingress_class" {
  type    = string
  default = "nginx"
}
resource "kubernetes_ingress_v1" "siteledger" {
  count = var.hostname == "" ? 0 : 1
  metadata {
    name      = "siteledger"
    namespace = var.namespace
    annotations = {
      "nginx.ingress.kubernetes.io/ssl-redirect"    = "true"
      "nginx.ingress.kubernetes.io/proxy-body-size" = "5m"
    }
  }
  spec {
    ingress_class_name = var.ingress_class
    tls {
      hosts       = [var.hostname]
      secret_name = "siteledger-tls"
    }
    rule {
      host = var.hostname
      http {
        path {
          path      = "/"
          path_type = "Prefix"
          backend {
            service {
              name = kubernetes_service_v1.web.metadata[0].name
              port {
                number = 80
              }
            }
          }
        }
      }
    }
  }
}
