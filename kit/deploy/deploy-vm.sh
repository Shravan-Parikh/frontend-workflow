#!/usr/bin/env bash
# Deploy a demo build (mock API inside) to the Prowiz demo VM as a static site.
#   kit/deploy/deploy-vm.sh <slug>          → https://<slug>.13-205-197-229.sslip.io
# Run by the developer: uses their own SSH key (DEMO_VM_KEY, default ~/.ssh/prowiz-demos.pem).
# The site folder is /opt/demos/sites/<slug>. If the site is new, the script prints the Caddy block to
# add to the Caddyfile in the deoc-frontend-demo-vm repo (deploy/demo-vm/Caddyfile), which owns routing.
set -euo pipefail
SLUG="${1:?usage: deploy-vm.sh <slug>  (lowercase, dashes)}"
[[ "$SLUG" =~ ^[a-z0-9-]+$ ]] || { echo "slug must be lowercase letters, digits, dashes"; exit 1; }
HOST="${DEMO_VM_HOST:-ubuntu@13.205.197.229}"
KEY="${DEMO_VM_KEY:-$HOME/.ssh/prowiz-demos.pem}"
SITE="/opt/demos/sites/$SLUG"
DOMAIN="$SLUG.13-205-197-229.sslip.io"
cd "$(dirname "$0")/../.."

echo "▸ Building demo (mock API included)…"
npm run build:demo
echo "▸ Uploading to $HOST:$SITE …"
ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$HOST" "sudo mkdir -p '$SITE' && sudo chown \$(id -u):\$(id -g) '$SITE'"
rsync -az --delete -e "ssh -i $KEY" dist/ "$HOST:$SITE/"

if ssh -i "$KEY" "$HOST" "grep -q '$DOMAIN' /opt/demos/Caddyfile 2>/dev/null"; then
  echo "✓ Live: https://$DOMAIN"
else
  cat <<CADDY

New site — add this block to deploy/demo-vm/Caddyfile in the deoc-frontend-demo-vm repo, deploy it, then reload Caddy:

$DOMAIN {
	root * /srv/sites/$SLUG
	import spa
}

Then: https://$DOMAIN
CADDY
fi
