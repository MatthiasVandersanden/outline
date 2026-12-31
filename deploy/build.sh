#!/bin/sh
# Builds the production image from this checkout, in the two stages that the
# Dockerfiles expect. Run from anywhere; needs about 8 GB of free memory.
set -e
cd "$(dirname "$0")/.."
TAG="${1:-outline:latest}"
docker build -f Dockerfile.base -t outline-base:latest .
docker build --build-arg BASE_IMAGE=outline-base:latest -t "$TAG" .
echo "Built $TAG"
