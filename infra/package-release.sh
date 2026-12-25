#!/usr/bin/env bash
# Builds the student packages (migration prompt §9) into ../release/.
# Usage: bash infra/package-release.sh   (run from the monorepo root)
# Excludes node_modules, build output, generated Prisma clients, real .env files and zips.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(cd "$ROOT/.." && pwd)/release"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$OUT"

EXCLUDES=(
  --exclude=node_modules --exclude=dist --exclude=build --exclude=generated
  --exclude=.dart_tool --exclude=coverage --exclude=.turbo --exclude='*.zip'
  --exclude='.env' --exclude='.env.local' --exclude='.env.*.local' --exclude='*.log'
  --exclude=.git --exclude=.gitignore --exclude=.gitattributes --exclude=.gitmodules
  --exclude='*.tsbuildinfo' --exclude=test-results --exclude=playwright-report
  --exclude='.flutter-plugins*' --exclude=.idea --exclude=.keys
)

copy() { # copy <relative path> <package dir>
  local src="$ROOT/$1" dest="$STAGE/$2/$1"
  [ -e "$src" ] || { echo "missing: $1" >&2; exit 1; }
  mkdir -p "$(dirname "$dest")"
  rsync -a "${EXCLUDES[@]}" "$src" "$(dirname "$dest")/"
}

readme() { # readme <package> <title> <owned folders...>
  local pkg="$1" title="$2"; shift 2
  local f="$STAGE/$pkg/README.md"
  {
    echo "# $title"
    echo
    echo "Package \`$pkg\` of the Yene-Chinet microservices monorepo."
    echo "Design: \`docs/microservices/Yene-Chinet_Microservices_Design.md\` (in 00-shared-and-scaffold)."
    echo "Cross-service rules: \`docs/CONVENTIONS.md\` (in 00-shared-and-scaffold)."
    echo
    echo "## Folders you own"
    for p in "$@"; do echo "- \`$p\`"; done
    echo
    echo "## Shared packages you need (from 00-shared-and-scaffold, folder packages/)"
    echo "- Services: \`@yc/config\`, \`@yc/contracts\`, \`@yc/auth-kit\`, \`@yc/observability\`, \`@yc/events\`, \`@yc/kafka-kit\`, \`@yc/storage-kit\` (see each service's package.json)."
    echo "- Apps: none (they call the API Gateway at /api/v1 and the Realtime Gateway)."
    echo
    echo "## Run your services"
    echo '```bash'
    echo "# from the repository root, after copying this package in"
    echo "pnpm install"
    echo "pnpm run build:packages"
    for p in "$@"; do
      case "$p" in
        services/*)
          echo "cd $p && ([ -f prisma/schema.prisma ] && npx prisma generate || true) && pnpm run build && pnpm test && cd -" ;;
      esac
    done
    echo "docker compose up -d --build   # whole stack: http://localhost:3000/api/v1"
    echo '```'
    for p in "$@"; do
      case "$p" in
        apps/*-web) echo; echo "Web app \`$p\`: \`cd $p && npm install && npm run dev\` (build: \`npm run build\`)." ;;
        apps/*) echo; echo "Flutter app \`$p\`: \`cd $p && flutter pub get && flutter run --dart-define=BASE_URL=http://<host>:3000/api/v1 --dart-define=SOCKET_URL=http://<host>:3001\`." ;;
      esac
    done
    echo
    echo "Each service folder has its own README.md, openapi.yaml, .env.example and Dockerfile."
    echo
    echo "## Push steps"
    echo '```text'
    echo "1. Clone the central GitHub repository yene-chinet (one copy, made by the integrator from 00-shared-and-scaffold.zip)."
    echo "2. Unzip this package."
    echo "3. Copy its services/ and apps/ folders into the repository root. Do not overwrite files you do not own."
    echo "4. Run checks for your services."
    echo "5. git add, git commit, git push to your branch, then open a pull request."
    echo '```'
  } > "$f"
}

make_zip() { # make_zip <package>
  (cd "$STAGE" && rm -f "$OUT/$1.zip" && zip -qr "$OUT/$1.zip" "$1")
  echo "built $OUT/$1.zip ($(du -h "$OUT/$1.zip" | cut -f1))"
}

# ---------------------------------------------------------------- 00 shared + scaffold
P=00-shared-and-scaffold
for f in README.md TESTING_GUIDE.md package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json .npmrc .env.example docker-compose.yml; do copy "$f" "$P"; done
copy packages "$P"; copy infra "$P"; copy docs "$P"; copy .github "$P"
# empty service and app folders (each keeps compose.env so docker compose resolves env_file paths)
for s in "$ROOT"/services/*/; do n="$(basename "$s")"; mkdir -p "$STAGE/$P/services/$n"; [ -f "$s/compose.env" ] && cp "$s/compose.env" "$STAGE/$P/services/$n/"; done
for a in "$ROOT"/apps/*/; do mkdir -p "$STAGE/$P/apps/$(basename "$a")"; touch "$STAGE/$P/apps/$(basename "$a")/.keep"; done
cat > "$STAGE/$P/INTEGRATOR.md" <<'EOF'
# Integrator steps

1. Create the empty GitHub repository `yene-chinet`.
2. Unzip this package and push its contents first (root files, packages/, infra/, docs/,
   .github/, docker-compose.yml, and the empty services/ and apps/ folders).
3. Then each student copies their package's services/ and apps/ folders in and opens a pull request
   (see the README in each student zip).
4. After all packages are merged: `pnpm install && pnpm run build:packages && pnpm run prisma:generate && pnpm run build && pnpm test`,
   then `docker compose up -d --build`.
EOF
make_zip "$P"

# ---------------------------------------------------------------- students (design 12.4 + apps)
pack() { # pack <package> <title> <paths...>
  local pkg="$1" title="$2"; shift 2
  for p in "$@"; do copy "$p" "$pkg"; done
  readme "$pkg" "$title" "$@"
  make_zip "$pkg"
}
pack student-1 "Student 1 — API Gateway, Identity, Fleet" services/api-gateway services/identity-service services/fleet-service apps/fleet-web
pack student-2 "Student 2 — Customer, Supply (driver, agent, KYC) and the mobile apps" services/customer-service services/supply-service apps/customer-app apps/driver-app apps/agent-app
pack student-3 "Student 3 — Order and Pricing, Matching" services/order-service services/matching-service
pack student-4 "Student 4 — Payment and Wallet, Admin and Trust, Admin web" services/payment-service services/admin-service apps/admin-web
pack student-5 "Student 5 — Trip and Tracking, Notification, Realtime Gateway" services/trip-service services/notification-service services/realtime-gateway

ls -la "$OUT"
