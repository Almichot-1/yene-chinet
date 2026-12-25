# GitHub setup

| Item | Value |
|---|---|
| Repository | https://github.com/Almichot-1/yene-chinet |
| Owner account | Almichot-1 (M1, integrator) |
| Visibility | public (needed for free branch protection) |
| Default branch | `dev` (integration) |
| Release branch | `main` (stable, protected) |
| Collaborators | abrahamshimels, dagimAB (M3), bayisagit (M4), one more member to invite |

## Branches

`feature/<name>` → PR → `dev` → (release PR by M1) → `main`, tag `v1.0.0`. Details: `docs/PUSH_PLAN.md`.

## Branch protection

| Branch | Rule |
|---|---|
| `main` | pull request required, 1 approval, stale approvals dismissed, status checks `ci` must pass, no force-push, no deletion |
| `dev` | pull request required, 1 approval, no force-push, no deletion |

## Labels

| Label | Colour | Use |
|---|---|---|
| `type:epic` | 3E4B9E | epic issue |
| `type:story` | 1D76DB | backlog story |
| `type:bug` | D73A4A | bug |
| `sprint-1` … `sprint-5` | FBCA04 | sprint of the story |
| `student-1` … `student-5` | C5DEF5 | owner (design §12.4) |
| `svc:gateway`, `svc:identity`, `svc:supply`, `svc:order`, `svc:matching`, `svc:trip`, `svc:payment`, `svc:notification`, `svc:admin`, `svc:fleet`, `svc:packages`, `svc:apps`, `svc:infra`, `svc:tools` | 0E8A16 | component |
| `status:in-review` | 5319E7 | PR open |

## Templates

- `.github/ISSUE_TEMPLATE/task.md`, `.github/ISSUE_TEMPLATE/bug.md`
- `.github/PULL_REQUEST_TEMPLATE.md`

## Workflows

- `.github/workflows/ci.yml`: build, unit and contract tests, image build, Trivy scan on every push to `main`/`dev` and on every PR.
- `.github/workflows/images.yml`: push images from `main`.
- `.github/workflows/ios-build.yml`: Flutter iOS build.

## Issues and Projects board

- One issue per story in `docs/tools/backlog.csv` (epics as `type:epic` issues; stories link their epic).
- Projects board **Yene-Chinet delivery** with a Status field: Backlog, To Do, In Progress, In Review, Done.

## PR rules

- CI green, one approval from the reviewer in `docs/PUSH_PLAN.md`.
- Touch only folders you own. No secrets, `node_modules`, `dist` or `generated/`.
