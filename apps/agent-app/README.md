# agent-app (Flutter)

Field agent app for Yene-Chinet (design Sections 4.3 and 5.5, module `agent` of the Supply
Service). An agent signs in, starts work in a territory, registers drivers on site, records
field visits with GPS, uploads the driver's KYC documents, adds the vehicle, submits the KYC
cases and follows commissions and payouts.

New in the microservice migration (the old project had no agent app). The shell is adapted
from `driver-app` (same token storage keys, JSON translations, brand colours).

## Run

```bash
flutter pub get
# Android emulator -> host machine gateway
flutter run --dart-define=BASE_URL=http://10.0.2.2:3000/api/v1
# iOS simulator / desktop
flutter run --dart-define=BASE_URL=http://localhost:3000/api/v1
flutter test
```

`BASE_URL` is the API Gateway (`/api/v1`). Nothing is read from `.env` at runtime; see
`.env.example`. Agent accounts are created by an admin (`POST /api/v1/admin/agents`); there is
no self sign-up. The local stack's development OTP and seeded admin are in the root README.

## Screens

| Screen | What it does |
|---|---|
| Login / Forgot PIN | Phone + 4-digit PIN. Non-agent accounts are refused ("This app is for field agents"). PIN reset by SMS code. |
| Home | Start/stop work (with GPS), open tasks, approved drivers, commission total, territories. |
| Tasks | Onboarding task list (open only filter), "Register driver" form. |
| Task detail | Accept, record field visit (GPS + notes + time), required-document checklist, upload each document (camera or gallery, front/back for ID and licence), add vehicle, submit for KYC, KYC case status. |
| Commissions | Wallet balance, commission history, withdrawal request (mobile money or bank). |
| Profile | Agent details, own KYC cases, server, log out. |

## Endpoints used (through the API Gateway)

| Method | Path | Service |
|---|---|---|
| POST | `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password` | identity |
| GET | `/agents/me` | supply |
| POST | `/agents/me/online`, `/agents/me/offline` | supply |
| GET / POST | `/agents/me/tasks` | supply |
| POST | `/agents/me/tasks/:id/accept`, `/visit`, `/upload-url`, `/documents`, `/vehicle`, `/submit` | supply |
| GET | `/agents/me/commissions` (paged) | supply |
| POST | `/agents/me/withdrawals` (with `Idempotency-Key`) | supply → payment |
| GET | `/kyc/cases/me` | supply |
| GET | `/wallet/me` | payment |
| PUT | pre-signed MinIO/S3 URL returned by `upload-url` | object storage |

Responses use the platform envelope `{ success, data, message, meta }`; errors are
`{ error: { code, message, details } }`. A 401 triggers one refresh (`POST /auth/refresh`)
and a retry. Money is integer santim and is shown as ETB.

## Notes

- The task API stores only file keys, so the app remembers which document types it uploaded
  per task (secure storage) to draw the checklist. The server still checks the four required
  documents on submit and answers `422 TASK_DOCUMENTS_MISSING` with the missing list.
- Translations: English and Amharic (`assets/translations`). Oromo and Tigrinya fall back to English.
- Firebase is not used by this app. `android/app/google-services.example.json` is only a placeholder.
- Status: written without a local Flutter SDK; `flutter analyze`, `flutter test` and builds have
  not been run yet.
