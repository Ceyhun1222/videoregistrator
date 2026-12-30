#!/usr/bin/env bash
# Deploy videoregistrator to GitHub Pages → https://ceyhun1222.github.io/videoregistrator/
# Usage: bash scripts/deploy-miniapp.sh "commit message"
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# HTTPS + personal access token: SSH to github.com is unstable on some networks
# (port 22 blocked, ssh.github.com:443 drops the banner exchange).
# The token stays out of the remote URL, the git config and the command line:
# git asks for it through GIT_ASKPASS, which reads the token file (or GITHUB_TOKEN).
TOKEN_FILE="$HOME/.ssh/simapay_github_token"
if [ ! -f "$TOKEN_FILE" ] && [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "Missing token: put a GitHub PAT with 'repo' scope in $TOKEN_FILE or set GITHUB_TOKEN." >&2
  exit 1
fi

ASKPASS="$(mktemp)"
trap 'rm -f "$ASKPASS"' EXIT
cat > "$ASKPASS" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  Username*) printf '%s\n' "${GIT_USERNAME:-Ceyhun1222}" ;;
  *)
    if [ -n "${GITHUB_TOKEN:-}" ]; then
      printf '%s\n' "$GITHUB_TOKEN"
    else
      tr -d ' \r\n' < "$HOME/.ssh/simapay_github_token"
    fi
    ;;
esac
EOF
chmod 700 "$ASKPASS"
export GIT_ASKPASS="$ASKPASS"
export GIT_TERMINAL_PROMPT=0

git add -A
if git diff --cached --quiet; then
  echo "Nothing to deploy: working tree matches the live repo."
  exit 0
fi

git -c user.name="Ceyhun1222" -c user.email="ceyhun1222@users.noreply.github.com" \
  commit -q -m "${1:-Deploy mini app}"
git push origin main
echo "Deployed → https://ceyhun1222.github.io/videoregistrator/ (Pages rebuilds in ~1 min)"
