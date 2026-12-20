terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
variable "region" {
  type    = string
  default = "ap-south-1"
}
variable "cluster_name" {
  type    = string
  default = "siteledger"
}
variable "private_subnet_ids" {
  description = "Private subnets with outbound access, in at least two availability zones of one VPC"
  type        = set(string)
  validation {
    condition     = length(var.private_subnet_ids) >= 2
    error_message = "Select private subnets in two or more AZs."
  }
}
variable "admin_cidr" {
  description = "Single administrator IPv4 address in CIDR notation"
  type        = string
  validation {
    condition     = can(cidrnetmask(var.admin_cidr)) && endswith(var.admin_cidr, "/32")
    error_message = "Use one IPv4 address followed by /32."
  }
}
provider "aws" {
  region = var.region
  default_tags {
    tags = { Application = "SiteLedger", ManagedBy = "Terraform" }
  }
}

resource "aws_iam_role" "eks" {
  for_each    = { control = "eks.amazonaws.com", nodes = "ec2.amazonaws.com" }
  name_prefix = "${var.cluster_name}-${each.key}-"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Principal = { Service = each.value }, Action = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "policy" {
  for_each = {
    AmazonEKSClusterPolicy             = "control"
    AmazonEKSWorkerNodePolicy          = "nodes"
    AmazonEC2ContainerRegistryPullOnly = "nodes"
    AmazonEKS_CNI_Policy               = "nodes"
  }
  role       = aws_iam_role.eks[each.value].name
  policy_arn = "arn:aws:iam::aws:policy/${each.key}"
}

resource "aws_eks_cluster" "siteledger" {
  name     = var.cluster_name
  role_arn = aws_iam_role.eks["control"].arn
  access_config {
    authentication_mode                         = "API_AND_CONFIG_MAP"
    bootstrap_cluster_creator_admin_permissions = true
  }
  vpc_config {
    subnet_ids              = var.private_subnet_ids
    endpoint_private_access = true
    endpoint_public_access  = true
    public_access_cidrs     = [var.admin_cidr]
  }
  depends_on = [aws_iam_role_policy_attachment.policy]
}

resource "aws_eks_node_group" "app" {
  cluster_name    = aws_eks_cluster.siteledger.name
  node_group_name = "operations"
  node_role_arn   = aws_iam_role.eks["nodes"].arn
  subnet_ids      = var.private_subnet_ids
  instance_types  = ["t3.medium"]
  ami_type        = "AL2023_x86_64_STANDARD"
  scaling_config {
    min_size     = 1
    desired_size = 2
    max_size     = 3
  }
  update_config {
    max_unavailable = 1
  }
  depends_on = [aws_iam_role_policy_attachment.policy]
}
resource "aws_ecr_repository" "app" {
  name                 = var.cluster_name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}
output "repository" {
  value = aws_ecr_repository.app.repository_url
}
output "kubeconfig_command" {
  value = "aws eks update-kubeconfig --name ${aws_eks_cluster.siteledger.name} --region ${var.region} --alias ${var.cluster_name}"
}
