# Stryda MCP — AWS Deployment

> **PARTIALLY STALE (2026-04-20).** The deployment mechanics (ECS Fargate,
> ALB, ECR, `buildspec.yml`, secrets, rollback) are still accurate. The
> tool-name examples in the smoke-test section reference pre-pivot
> adapter tools (e.g. `comms.send_slack_message`, `payments.create_refund`)
> which no longer exist — after the governance pivot the registry is
> just `stryda.check_action` and `stryda.record_outcome`. See
> `docs/system-architecture.md` for the current architecture.

The hosted MCP server runs on **ECS Fargate** behind an ALB fronted by
`mcp.stryda.ai`. ECR already hosts the image (wired by `buildspec.yml`), so
the deployment path is: build → push → register new task definition → roll
the service. There is no EC2, no Docker-on-host, and no manual SSH.

## Why ECS Fargate

* We already push to ECR from CodeBuild (`buildspec.yml`). No new registry.
* Streamable HTTP + SSE need long-lived HTTP connections. App Runner and
  Lambda+API Gateway both have 30-second idle cutoffs that break SSE
  keep-alives; ECS/Fargate behind an ALB does not.
* The existing `Dockerfile` already listens on 8080 and runs as non-root —
  drops straight into a Fargate task.
* We want to scale the MCP server independently of any EC2 Postgres/SQLite
  host. A managed container is the simplest way.

## One-time setup

Skip steps you already have. Outputs are printed so later commands can
reference them.

```bash
export AWS_REGION=us-east-1
export ACCOUNT_ID=744574782424
export CLUSTER=stryda-cluster
export SERVICE=stryda-mcp

# 1. ECR repo (already exists)
aws ecr describe-repositories --repository-names stryda --region $AWS_REGION \
  || aws ecr create-repository --repository-name stryda --region $AWS_REGION

# 2. Cluster
aws ecs create-cluster --cluster-name $CLUSTER --region $AWS_REGION

# 3. Log group
aws logs create-log-group --log-group-name /ecs/stryda-mcp --region $AWS_REGION || true

# 4. Secrets (create once; values are pulled by the task at start-up)
for name in JWT_SECRET ENCRYPTION_KEY DATABASE_URL ANTHROPIC_API_KEY SENTRY_DSN; do
  aws secretsmanager create-secret --name "stryda/$name" --region $AWS_REGION \
    --secret-string "REPLACE_ME" 2>/dev/null || true
done

# 5. IAM roles — adjust inline policies for your account
#    - ecsTaskExecutionRole: must allow pulling from ECR + reading
#      stryda/* secrets + writing to /ecs/stryda-mcp CloudWatch.
#    - strydaTaskRole: app-level IAM (SES, S3, etc) if needed. For an
#      MVP, an empty role attached is fine.
```

## Provisioning the service

Register the task definition, then create the service. Adjust
`subnets` / `securityGroups` / `targetGroupArn` for your VPC + ALB.

```bash
# Task def
aws ecs register-task-definition \
  --region $AWS_REGION \
  --cli-input-json file://infra/ecs-task-definition.json

# Service — replace with your subnet/SG/target-group ARNs
aws ecs create-service \
  --region $AWS_REGION \
  --cluster $CLUSTER \
  --service-name $SERVICE \
  --task-definition stryda-mcp \
  --desired-count 1 \
  --launch-type FARGATE \
  --network-configuration 'awsvpcConfiguration={subnets=["subnet-XXX","subnet-YYY"],securityGroups=["sg-ZZZ"],assignPublicIp="ENABLED"}' \
  --load-balancers "targetGroupArn=arn:aws:elasticloadbalancing:us-east-1:744574782424:targetgroup/stryda-mcp/XXXX,containerName=stryda,containerPort=8080"
```

## Routine deploys

The happy path is one script:

```bash
cd infra
./deploy-ecs.sh
```

This:

1. Logs the local Docker daemon into ECR.
2. Builds a linux/amd64 image tagged with the short git SHA **and** `latest`.
3. Pushes both tags.
4. Reads `ecs-task-definition.json`, rewrites `stryda:latest` → `stryda:<sha>`
   so each revision is immutable, and registers a new task definition revision.
5. `aws ecs update-service --force-new-deployment` to roll.
6. `aws ecs wait services-stable` so the script only returns when the new
   tasks are healthy.

To deploy the image already built by CodeBuild (recommended for CI):

```bash
# CodeBuild already pushed :latest. Just roll the service.
aws ecs update-service --cluster $CLUSTER --service $SERVICE --force-new-deployment
aws ecs wait services-stable --cluster $CLUSTER --services $SERVICE
```

## Health checks

* Container: `HEALTHCHECK` in the Dockerfile + ECS container definition
  calls `http://localhost:8080/api/health`.
* ALB target group: same path, expected code `200`.

## Environment variables

Set on the task definition (`environment` block for non-secrets,
`secrets` block for everything else):

| Var | Who sets it | Notes |
|-----|-------------|-------|
| `PORT` | task env | Always `8080`. |
| `PRODUCTION` | task env | `1` in all deploys. |
| `WEB_WORKERS` | task env | `2` for 1 vCPU, `4` for 2 vCPU. |
| `MCP_PUBLIC_URL` | task env | Public URL clients paste into their config. |
| `JWT_SECRET` | Secrets Manager | Used for session auth. |
| `ENCRYPTION_KEY` | Secrets Manager | Encrypts `Integration` tokens. |
| `DATABASE_URL` | Secrets Manager | Postgres in prod, SQLite fallback for dev. |
| `ANTHROPIC_API_KEY` | Secrets Manager | Platform LLM key. |
| `SENTRY_DSN` | Secrets Manager | Optional; blank disables Sentry. |

## Smoke test after deploy

```bash
# 1. Does MCP answer /info?
curl -sS https://mcp.stryda.ai/api/mcp/info | jq .

# 2. Does a bearer-authed tools/list return the namespaced tools?
TOKEN="stryda_xxx"  # from Onboarding → Generate bearer
curl -sS -X POST https://mcp.stryda.ai/api/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[].name'
```

You should see `stryda.check_action` and `stryda.record_outcome`.
(Smoke-test instructions above describe the pre-pivot adapter tools;
see the warning at the top of this file.)

## Rollback

ECS keeps the previous task definition revision. To roll back:

```bash
PREV=$(aws ecs describe-services --cluster $CLUSTER --services $SERVICE \
  --query 'services[0].deployments[?status==`ACTIVE`] | [0].taskDefinition' --output text)
# That’s the current active; to go back one revision:
FAMILY=stryda-mcp
CUR=$(aws ecs describe-task-definition --task-definition $FAMILY --query 'taskDefinition.revision' --output text)
aws ecs update-service --cluster $CLUSTER --service $SERVICE \
  --task-definition "$FAMILY:$((CUR - 1))" --force-new-deployment
```
