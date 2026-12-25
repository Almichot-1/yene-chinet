# payment-service — Payment and Wallet (design 5.10)

Chapa checkout, verification, webhooks and refunds, plus the driver/agent double-entry
ledger, wallets and withdrawals. Payment and ledger live in one service so money stays
correct in one database transaction. Port **3080**, database **payment_db**.

## Modules
- `src/modules/payments` — checkout (`tx_ref = yc-{orderId}-{random}`, one per attempt),
  `settle()` shared by redirect/verify/webhook (SUCCEEDED only after Chapa verify with
  matching amount and currency), webhook (raw body stored first, HMAC-SHA256 signature,
  signed repeats ignored), refunds (idempotent per payment + source), reconciliation jobs.
- `src/modules/wallet` — `ledger.rules.ts` (pure money rules: every posting balanced,
  integer santim), `ledger.service.ts` (append-only postings with a unique business
  reference), `settlement.service.ts` (trip.delivered payout, dispute hold/resolve,
  agent commission, cancellation refund), `wallet.service.ts` (wallets, withdrawals, adjustments).
- `src/modules/admin` — admin endpoints (payments, reconciliation, wallets, withdrawals,
  ledger adjustment, trial balance, transactions).

## Ledger
| Event | Debit | Credit |
|---|---|---|
| payment.succeeded | PLATFORM_CASH (total) | PLATFORM_CLEARING (total) |
| trip.delivered | PLATFORM_CLEARING (total) | PLATFORM_REVENUE (fee + rounding), VAT_PAYABLE (VAT), WALLET:driver (subtotal) |
| refund before delivery | PLATFORM_CLEARING | PLATFORM_CASH |
| refund after delivery | PLATFORM_REFUNDS (refund), WALLET:driver (give-back) | PLATFORM_CASH (refund), PLATFORM_REFUNDS (give-back) |
| agent commission | PLATFORM_COMMISSION_EXPENSE | WALLET:agent |
| withdrawal paid | WALLET:user | PLATFORM_PAYOUTS |
| Super Admin adjustment | PLATFORM_ADJUSTMENTS / WALLET:user | WALLET:user / PLATFORM_ADJUSTMENTS |

Wallet balance = sum of entries (cached `balance_santim` rebuilt nightly). A DB trigger
rejects UPDATE/DELETE on `ledger_entries`. Available = balance − pending withdrawals − dispute holds.

## Events
Publishes (outbox): `payment.initiated|succeeded|failed|refunded`, `wallet.credited`,
`withdrawal.requested|approved|paid|rejected`.
Consumes: `trip.delivered`, `order.cancelled`, `admin.dispute_opened`, `admin.dispute_resolved`,
`supply.agent_commission_created`, `supply.kyc_approved`.

## Run
```bash
pnpm install                     # from the monorepo root
pnpm run build:packages          # shared packages
cd services/payment-service
cp .env.example .env             # then fill in values
npx prisma generate
npx prisma migrate deploy        # needs DATABASE_URL
npm run build && npm start
npm test                         # unit + HTTP tests (no DB, no Kafka)
```
`CHAPA_MODE=mock` (default without a secret) gives a local checkout URL that confirms the
payment, so the full flow runs without Chapa. It is refused when `NODE_ENV=production`.

Environment variables: see `.env.example`.
