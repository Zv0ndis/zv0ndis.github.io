#!/usr/bin/env bash
# Puts the Discord login live: Worker on zvondis.dev/api/discord/*, then the Firestore rules.
# Usage: scripts/deploy-discord-login.sh <discord-client-id>
# Secrets come from ~/.config/film-discord/worker-secrets.json (DISCORD_CLIENT_SECRET, FIREBASE_SA_KEY).
set -euo pipefail
id="${1:?usage: $0 <discord-client-id>}"
[[ "$id" =~ ^[0-9]{17,20}$ ]] || { echo "Client ID should be 17-20 digits" >&2; exit 1; }
secrets="$HOME/.config/film-discord/worker-secrets.json"
grep -q PASTE_DISCORD_CLIENT_SECRET_HERE "$secrets" && { echo "Put the client secret into $secrets first" >&2; exit 1; }

repo="$(cd "$(dirname "$0")/.." && pwd)"
cfg="$repo/workers/discord-login/cloudflare.config.ts"
sed -i -E "s/DISCORD_CLIENT_ID: bindings.text\(\"[^\"]*\"\)/DISCORD_CLIENT_ID: bindings.text(\"$id\")/" "$cfg"
grep -q "\"$id\"" "$cfg"

cd "$repo/workers/discord-login"
npx cf deploy --secrets-file "$secrets"

# a new route takes a few seconds to reach the edge
for _ in 1 2 3 4 5 6; do
    loc="$(curl -s -o /dev/null -w '%{redirect_url}' "https://zvondis.dev/api/discord/login?n=$(printf %032d 0)")"
    [[ "$loc" == https://discord.com/* ]] && break
    sleep 10
done
[[ "$loc" == https://discord.com/* && "$loc" == *"client_id=$id"* ]] || { echo "Worker check failed: $loc" >&2; exit 1; }
echo "Worker OK"

cd "$repo"
npx firebase-tools deploy --only firestore:rules --project semester-a8421
echo "Rules deployed. Commit the client ID and push main to publish the page."
