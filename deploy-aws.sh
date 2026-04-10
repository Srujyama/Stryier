#!/bin/bash
# Deploy Stryda to AWS EC2
# Usage: ./deploy-aws.sh

set -e

EC2_HOST="52.52.34.129"
EC2_USER="ec2-user"
KEY_PATH="$HOME/.ssh/stryda-key.pem"
IMAGE_NAME="stryda-app"
CONTAINER_NAME="stryda"

echo "==> Building Docker image..."
docker build --platform linux/amd64 -t $IMAGE_NAME .

echo "==> Saving image..."
docker save $IMAGE_NAME | gzip > /tmp/stryda-image.tar.gz

echo "==> Uploading to EC2 ($EC2_HOST)..."
scp -i $KEY_PATH -o StrictHostKeyChecking=no /tmp/stryda-image.tar.gz $EC2_USER@$EC2_HOST:/tmp/

echo "==> Deploying on EC2..."
ssh -i $KEY_PATH -o StrictHostKeyChecking=no $EC2_USER@$EC2_HOST << 'REMOTE_SCRIPT'
  # Load the Docker image
  docker load < /tmp/stryda-image.tar.gz
  rm /tmp/stryda-image.tar.gz

  # Stop existing container if running
  docker stop stryda 2>/dev/null || true
  docker rm stryda 2>/dev/null || true

  # Run the container
  docker run -d \
    --name stryda \
    --restart unless-stopped \
    -p 80:8080 \
    -p 8080:8080 \
    -v /data:/data \
    --env-file /home/ec2-user/.env \
    -e DATABASE_URL="sqlite+aiosqlite:////data/stryda.db" \
    -e PORT=8080 \
    -e PRODUCTION=1 \
    -e EC2_INSTANCE_ID=$(curl -s http://169.254.169.254/latest/meta-data/instance-id 2>/dev/null || echo "ec2") \
    stryda-app

  echo "==> Container started:"
  docker ps --filter name=stryda

  # Clean up old images
  docker image prune -f
REMOTE_SCRIPT

rm /tmp/stryda-image.tar.gz
echo ""
echo "==> Deployed! App available at http://$EC2_HOST"
