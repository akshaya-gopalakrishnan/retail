#!/usr/bin/env bash
# Build committed source only; never consume an existing dirty application tree.
set -Eeuo pipefail
retail_repo=${1:?Usage: build_demo_candidate.sh RETAIL_REPO HRMS_REPO RETAIL_COMMIT}
hrms_repo=${2:?HRMS repository is required}
requested_commit=${3:?Exact Retail commit is required}
retail_commit=$(git -C "$retail_repo" rev-parse --verify "${requested_commit}^{commit}")
hrms_commit=e64a87695cf357a64b77867f9bbc47e0282c8b5d
git -C "$hrms_repo" cat-file -e "${hrms_commit}^{commit}"
docker info >/dev/null
build_context=$(mktemp -d /tmp/retail-demo-image.XXXXXXXX)
trap 'rm -rf -- "$build_context"' EXIT
mkdir -p "$build_context/apps/retail" "$build_context/apps/hrms"
git -C "$retail_repo" archive "$retail_commit" |
    tar -x -C "$build_context/apps/retail" \
        --exclude='validation' --exclude='outputs' --exclude='artifacts' \
        --exclude='deployment/audits' --exclude='deployment/purchase-panel-hotfix' \
        --exclude='retail/public/dist' --exclude='.github'
git -C "$hrms_repo" archive "$hrms_commit" | tar -x -C "$build_context/apps/hrms"
docker pull frappe/erpnext:v15.108.3
base_image=$(docker image inspect frappe/erpnext:v15.108.3 --format '{{index .RepoDigests 0}}')
test -n "$base_image"
candidate_image="retail-erpnext:demo-${retail_commit:0:12}"
docker build --file "$build_context/apps/retail/deployment/docker/Containerfile" \
    --build-arg "ERPNEXT_IMAGE=$base_image" \
    --label "org.opencontainers.image.revision=$retail_commit" \
    --label "org.opencontainers.image.source=https://github.com/akshaya-gopalakrishnan/retail" \
    --label "it.celestial.retail.hrms-revision=$hrms_commit" \
    --label "org.opencontainers.image.base.name=$base_image" \
    --tag "$candidate_image" "$build_context"
docker image inspect "$candidate_image" --format '{{.Id}} {{json .Config.Labels}}'
printf 'Built %s\n' "$candidate_image"
