#!/usr/bin/env bash
# This job runs only in a fresh kind cluster on a disposable GitHub runner.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(kubectl config current-context) == kind-ledger-ci ]]
kube() { kubectl --context kind-ledger-ci -n siteledger "$@"; }
image=siteledger:ci
kube create namespace siteledger
docker build -t "$image" . &
build=$!
dbpass=$(openssl rand -hex 18)
owner=$(openssl rand -hex 20)
token=$(openssl rand -hex 20)
kube run postgres --image=postgres:17-alpine --env="POSTGRES_PASSWORD=$dbpass"
kube expose pod postgres --port=5432
kube run broker --image=apache/kafka:3.9.1 \
 --env=KAFKA_NODE_ID=1 --env=KAFKA_PROCESS_ROLES=broker,controller \
 --env=KAFKA_LISTENERS=PLAINTEXT://:9092,CONTROLLER://:9093 \
 --env=KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://broker:9092 \
 --env=KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER \
 --env=KAFKA_CONTROLLER_QUORUM_VOTERS=1@localhost:9093 \
 --env=KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT \
 --env=KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1
kube expose pod broker --port=9092
kube create secret generic siteledger-runtime \
 --from-literal="DATABASE_URL=postgres://postgres:$dbpass@postgres:5432/postgres" \
 --from-literal="OWNER_PASSWORD=$owner" --from-literal="ENGINEER_PASSWORD=$(openssl rand -hex 20)" \
 --from-literal="ACCOUNTS_PASSWORD=$(openssl rand -hex 20)" --from-literal="METRICS_TOKEN=$token" \
 --from-literal=KAFKA_BROKERS=broker:9092
kube wait --for=condition=Ready pod/postgres pod/broker --timeout=180s
wait "$build"
kind load docker-image "$image" --name ledger-ci
kube exec broker -- /opt/kafka/bin/kafka-topics.sh --bootstrap-server broker:9092 --create --topic siteledger.events.v1 --partitions 1 --replication-factor 1
terraform -chdir=infra init -backend=false
terraform -chdir=infra apply -auto-approve -var=context=kind-ledger-ci -var=image="$image" -var=enable_worker=true
kube port-forward svc/siteledger 14310:80 >/dev/null &
forward=$!
trap 'kill "$forward" 2>/dev/null || true' EXIT
base=http://127.0.0.1:14310
curl -fsS --retry 10 --retry-connrefused "$base/health"
post() { curl -fsS -H 'X-SiteLedger: 1' -H 'Content-Type: application/json' "$@"; }
cookie=$(post "$base/api/login" -d "{\"role\":\"owner\",\"password\":\"$owner\"}" -D - -o /dev/null | sed -nE 's/^set-cookie: (sl=[a-f0-9]+);.*/\1/ip')
[[ -n $cookie ]]
post "$base/api/command" -H "Cookie: $cookie" -d '{"version":0,"requestId":"949afae2-35bf-4c6f-a378-77542b398ecb","data":{"type":"create","name":"Cluster test","client":"Example","location":"Test site","budget":100000,"deadline":"2031-01-02","followup":"2030-01-01"}}' | jq -e '.state.version == 1'
kube exec broker -- /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server broker:9092 --topic siteledger.events.v1 --from-beginning --max-messages 1 --timeout-ms 60000 | jq -e '.data.command.name=="Cluster test"' | grep -qx true
curl -fsS -H "Authorization: Bearer $token" "$base/metrics" | grep '^siteledger_pending_deliveries 0$'
echo 'Verified Terraform deployment, Rust event, PostgreSQL, Kafka consumer and protected metrics'
