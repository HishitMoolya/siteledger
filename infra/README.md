# Deploying SiteLedger

## Choose a deployment

| Target | Storage | Event delivery | Purpose |
| --- | --- | --- | --- |
| [Public demo](https://siteledger-hm.onrender.com/) | SQLite in memory | Signed loopback receiver | Public walkthrough with shared sample data |
| Docker Compose | PostgreSQL volume | Redpanda using the Kafka protocol | Integration development |
| Kubernetes | Dedicated external PostgreSQL | Apache Kafka and/or signed HTTPS | Private staging or controlled pilot |

The public demo runs on Render. It has no connection to an AWS account, bank or customer ERP.

## Optional AWS foundation

The [AWS Terraform root](aws/main.tf) defines an EKS control plane, two EC2 workers by default, IAM roles and an ECR image repository in Mumbai. Supplying existing private subnets avoids modifying the VPC. Use subnets in two availability zones with outbound connectivity to the required AWS services. Restrict the public cluster API to your administrator IP. The creating IAM principal receives initial cluster admin access.

Running an apply incurs AWS charges. Terraform validation in CI creates no infrastructure. Use an approved AWS account, review the plan and use an encrypted remote state backend before applying. For an existing Kubernetes cluster skip this section.

```sh
export TF_VAR_private_subnet_ids='["subnet-REPLACE1","subnet-REPLACE2"]'
export TF_VAR_admin_cidr='203.0.113.10/32'  # replace with your public IP
terraform -chdir=infra/aws init
terraform -chdir=infra/aws plan -out=cluster.tfplan
# Run only after reviewing costs and IAM grants.
terraform -chdir=infra/aws apply cluster.tfplan
aws eks update-kubeconfig --region ap-south-1 --name siteledger --alias siteledger
```

The cluster root leaves networking, ingress controller, DNS, certificates, backups, PostgreSQL and Kafka provisioning to the operator. Keep databases and brokers private. For EKS use reachable managed services or privately operated endpoints. The worker supports TLS and SASL/PLAIN. Broker deployments requiring IAM or SCRAM authentication need a compatible client configuration before deployment.

## Build the image

Run these commands from the repository root. Select an immutable tag for each build. For another cluster use a registry the cluster can pull from.

```sh
REPO=$(terraform -chdir=infra/aws output -raw repository)
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin "${REPO%%/*}"
TAG=$(git rev-parse HEAD)
docker build --platform linux/amd64 -t "$REPO:$TAG" .
docker push "$REPO:$TAG"
```

## Configure private services

Create the namespace and supply the Kubernetes Secret `siteledger-runtime` via your secrets manager. Avoid writing credentials to the repository, Terraform variables or command history.

| Secret key | Value |
| --- | --- |
| DATABASE_URL | Dedicated PostgreSQL connection string with TLS verification |
| OWNER_PASSWORD, ENGINEER_PASSWORD, ACCOUNTS_PASSWORD | Three unique randomly generated passwords, each 16–256 characters |
| METRICS_TOKEN | Bearer token for the private Prometheus scraper |
| PAYMENT_SECRET | Optional inbound settlement key, at least 32 characters |
| KAFKA_BROKERS | Comma-separated broker endpoints |
| KAFKA_TLS, KAFKA_USER, KAFKA_PASSWORD | Set TLS to true and supply credentials if using SASL/PLAIN |
| WEBHOOK_URL, WEBHOOK_SECRET | Optional HTTPS target and independent signing key |

Pre-create `siteledger.events.v1` on the broker. Both the API and the worker must see the same configured targets. Enable the worker for external delivery. See the [integration contract](../docs/integration.md).

```sh
kubectl --context siteledger create namespace siteledger
# Synchronize the runtime secret and provision TLS before enabling ingress.
terraform -chdir=infra init
terraform -chdir=infra plan -var=context=siteledger -var="image=$REPO:$TAG" \
  -var=enable_worker=true -out=workload.tfplan
terraform -chdir=infra apply workload.tfplan
kubectl --context siteledger -n siteledger rollout status deployment/siteledger-web
kubectl --context siteledger -n siteledger rollout status deployment/siteledger-worker
```

The default service is internal. For browser access, set `hostname` and `ingress_class` in the workload plan with an installed TLS ingress controller, the matching DNS record and a `siteledger-tls` Secret. Preserve the public Host header. Require HTTPS for secure cookies. Check `/health` and test with a non-sensitive staging workspace before onboarding users.

## Operating limits

One deployment serves one organization. Changes serialize on a single workspace row. All roles can read project finances. Audit history identifies a role and integration source, without individual staff identity. Before wider use, add individual SSO, site-level access policies, rate limits at the ingress, backup and restore drills, retention controls and a reconciliation process for failed entries. Confirm the posting rules with the receiving ERP team.

To retire a test deployment, back up data and remove the workload before destroying any cluster created for it. Empty ECR only after reviewing image retention. Externally provisioned services have separate lifecycles.
