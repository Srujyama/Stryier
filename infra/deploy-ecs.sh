#!/usr/bin/env bash
# Build, push, and roll a new ECS/Fargate revision of the Stryda MCP service.
#
# Assumes:
#   * ECR repo            : 744574782424.dkr.ecr.us-east-1.amazonaws.com/stryda
#   * ECS cluster         : stryda-cluster
#   * ECS service         : stryda-mcp
#   * Task-def family     : stryda-mcp  (template in ./ecs-task-definition.json)
#   * AWS CLI v2 configured with credentials that can push ECR + update ECS.
#
# Override with env vars. Does NOT run destructive ops — worst case prints
# the AWS CLI command that failed so you can retry by hand.

set -euo pipefail

AWS_REGION="${AWS_REGION:-us-east-1}"
ACCOUNT_ID="${ACCOUNT_ID:-744574782424}"
ECR_REPO="${ECR_REPO:-stryda}"
CLUSTER="${CLUSTER:-stryda-cluster}"
SERVICE="${SERVICE:-stryda-mcp}"
TASK_FAMILY="${TASK_FAMILY:-stryda-mcp}"
TASK_DEF_FILE="${TASK_DEF_FILE:-$(dirname "$0")/ecs-task-definition.json}"

GIT_SHA=$(git rev-parse --short HEAD 2>/dev/null || echo "manual")
IMAGE_URI="${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPO}"
IMAGE_TAG="${IMAGE_URI}:${GIT_SHA}"

echo "==> Logging in to ECR (${AWS_REGION})"
aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

echo "==> Building image ${IMAGE_TAG}"
docker build --platform linux/amd64 -t "$IMAGE_TAG" -t "${IMAGE_URI}:latest" "$(dirname "$0")/.."

echo "==> Pushing image"
docker push "$IMAGE_TAG"
docker push "${IMAGE_URI}:latest"

echo "==> Registering new task definition revision"
# Replace :latest with the immutable SHA tag so this revision is reproducible.
TMP_TASK_DEF=$(mktemp)
sed "s|${ECR_REPO}:latest|${ECR_REPO}:${GIT_SHA}|g" "$TASK_DEF_FILE" > "$TMP_TASK_DEF"

REGISTER_OUT=$(aws ecs register-task-definition \
  --region "$AWS_REGION" \
  --cli-input-json "file://${TMP_TASK_DEF}")
rm -f "$TMP_TASK_DEF"

TASK_DEF_ARN=$(printf '%s' "$REGISTER_OUT" | python3 -c "import json,sys;print(json.load(sys.stdin)['taskDefinition']['taskDefinitionArn'])")
echo "    registered: $TASK_DEF_ARN"

echo "==> Updating ECS service"
aws ecs update-service \
  --region "$AWS_REGION" \
  --cluster "$CLUSTER" \
  --service "$SERVICE" \
  --task-definition "$TASK_DEF_ARN" \
  --force-new-deployment > /dev/null

echo "==> Waiting for service to stabilize (can take a few minutes)"
aws ecs wait services-stable \
  --region "$AWS_REGION" \
  --cluster "$CLUSTER" \
  --services "$SERVICE"

echo "==> Deployed ${IMAGE_TAG}"
echo "    cluster: $CLUSTER"
echo "    service: $SERVICE"
echo "    task definition: $TASK_DEF_ARN"
