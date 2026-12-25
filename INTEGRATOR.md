# Integrator notes (M1)

The repository is pushed in stages (see `docs/PUSH_PLAN.md`):

1. M1: this scaffold (root files, infra, docs, CI, empty service and app folders).
2. M5: `packages/` (shared libraries) on `feature/shared-packages`; every service needs them.
3. Everyone: their services and apps on `feature/<name>` branches, through pull requests.

CI skips the parts that are not pushed yet. After everything is merged:
`pnpm install && pnpm run build:packages && pnpm run prisma:generate && pnpm run build && pnpm test`,
then `docker compose up -d --build` and `python3 infra/e2e/order_flow.py`.
