# Deploying SiteLedger

## Choose a deployment

| Target | Storage | Event delivery | Purpose |
| --- | --- | --- | --- |
| [Public demo](https://siteledger-hm.onrender.com/) | Supabase PostgreSQL via HTTPS with a local SQLite cache | Signed loopback receiver | Public walkthrough with shared sample data |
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
| STAFF_JSON | Named staff records with scrypt hashes and project assignments |
| OWNER_PASSWORD, ENGINEER_PASSWORD, ACCOUNTS_PASSWORD | Legacy role login only when STAFF_JSON is absent. Use distinct random passwords of 16–256 characters |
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

## Staff and tenant isolation

Production starts with an empty organization. Use the [staff helper](../scripts/staff.mjs) from a trusted checkout. Pipe a passphrase of at least 16 characters through standard input. For example, run `node scripts/staff.mjs site-lead engineer SL-001 SL-002` with input from a secret manager. For the owner use `node scripts/staff.mjs director owner`. Collect each output object in a JSON array and set it as `STAFF_JSON` in a runtime secret. Use a unique lowercase staff ID per person. Keep all generated records private.

An owner can manage every site. Engineers and accounts staff require explicit project lists. Update those lists through the secret manager and restart the service as assignments change. A changed record invalidates that staff member’s session. The activity history records the submitting staff ID. Site-scoped staff cannot browse company-wide integration payloads.

For companies needing Kafka, webhooks or Zoho, use one namespace, PostgreSQL database and independent credentials per company. For a shared production web process without those outbound integrations, set `TENANTS_JSON` to an array of objects containing `host`, `databaseUrl`, `staff` and optionally `paymentSecret`. Omit global database, staff, integration and snapshot settings. Each host requires its own PostgreSQL database and independent inbound key. The server binds the database to its hostname and rejects unknown hosts. Route the correct Host header over TLS for every request including health probes. The supplied Kubernetes root targets one company per namespace.

## Shared demo persistence

Use a dedicated Supabase project with [the demo migration](supabase.sql). Provision a random 32-byte token in a secret manager and put only its SHA-256 hex digest in `siteledger_private.credentials.digest`. Hash the exact token string sent in the header. Set `SNAPSHOT_URL` to the Supabase project origin, `SNAPSHOT_KEY` to its publishable key, and `SNAPSHOT_TOKEN` to the private token on the server. Use `SITE_MODE=demo`, `DATA_DIR=memory://`, one instance and no external event targets.

The service restores state, journal and delivery queue at startup. Saves write a complete snapshot using a revision condition before returning success. A failed or uncertain write forces a reload before the next state access. Retrying with the same request ID prevents duplicate entries. Session cookies expire on restart. Delivery acknowledgements are captured on the next save, so the local test receiver may see a replay. The full snapshot grows with history and is intended only for small demo data. Production uses the direct PostgreSQL store.

## Operating limits

Changes serialize on one workspace row per company. Version checks allow independent site edits. Monitor failed deliveries, database growth and request latency. Before onboarding real clients, configure ingress limits, SSO where required, retention, audited backups and restore drills. Review account mappings and reconciliation procedures with finance. Never put customer data into the public demo.

To retire a test deployment, back up data and remove the workload before destroying any cluster created for it. Empty ECR only after reviewing image retention. Externally provisioned services have separate lifecycles.
