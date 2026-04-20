#!/bin/bash
# Deploy Stryda to AWS EC2
# Usage: ./deploy-aws.sh
#
# Override defaults with environment variables:
#   EC2_HOST=1.2.3.4 ./deploy-aws.sh

set -euo pipefail

EC2_HOST="${EC2_HOST:-52.52.34.129}"
EC2_USER="${EC2_USER:-ec2-user}"
KEY_PATH="${KEY_PATH:-$HOME/.ssh/stryda-key.pem}"
IMAGE_NAME="stryda-app"
CONTAINER_NAME="stryda"
GIT_SHA=$(git rev-parse --short HEAD 2>/dev/null || echo "manual")
IMAGE_TAG="${IMAGE_NAME}:${GIT_SHA}"

echo "==> Building Docker image (${IMAGE_TAG})..."
docker build --platform linux/amd64 -t "$IMAGE_TAG" -t "${IMAGE_NAME}:latest" .

echo "==> Saving image..."
docker save "$IMAGE_TAG" | gzip > /tmp/stryda-image.tar.gz

echo "==> Uploading to EC2 ($EC2_HOST)..."
scp -i "$KEY_PATH" /tmp/stryda-image.tar.gz "$EC2_USER@$EC2_HOST:/tmp/"

echo "==> Deploying on EC2..."
ssh -i "$KEY_PATH" "$EC2_USER@$EC2_HOST" << REMOTE_SCRIPT
  # Load the Docker image
  docker load < /tmp/stryda-image.tar.gz
  rm /tmp/stryda-image.tar.gz

  # Stop existing container if running
  docker stop $CONTAINER_NAME 2>/dev/null || true
  docker rm $CONTAINER_NAME 2>/dev/null || true

  # Fetch EC2 instance ID via IMDSv2 (token-based, more secure)
  IMDS_TOKEN=\$(curl -s -X PUT "http://169.254.169.254/latest/api/token" \
    -H "X-aws-ec2-metadata-token-ttl-seconds: 60" 2>/dev/null || echo "")
  if [ -n "\$IMDS_TOKEN" ]; then
    EC2_ID=\$(curl -s -H "X-aws-ec2-metadata-token: \$IMDS_TOKEN" \
      http://169.254.169.254/latest/meta-data/instance-id 2>/dev/null || echo "ec2")
  else
    EC2_ID="ec2"
  fi

  # Run the container
  docker run -d \
    --name $CONTAINER_NAME \
    --restart unless-stopped \
    -p 8080:8080 \
    -v /data:/data \
    --env-file /home/ec2-user/.env \
    -e DATABASE_URL="sqlite+aiosqlite:////data/stryda.db" \
    -e PORT=8080 \
    -e PRODUCTION=1 \
    -e EC2_INSTANCE_ID="\$EC2_ID" \
    -e GIT_SHA="$GIT_SHA" \
    --log-driver=awslogs \
    --log-opt awslogs-region=us-west-1 \
    --log-opt awslogs-group=/stryda/app \
    --log-opt awslogs-stream=ec2-\${EC2_ID}-${GIT_SHA} \
    $IMAGE_TAG

  echo "==> Container started:"
  docker ps --filter name=$CONTAINER_NAME

  # Clean up old images (keep current + previous for rollback)
  docker image prune -f
REMOTE_SCRIPT

rm /tmp/stryda-image.tar.gz
echo ""
echo "==> Deployed ${IMAGE_TAG}! App available at http://$EC2_HOST"
