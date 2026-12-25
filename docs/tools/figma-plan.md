# Figma plan — Yene-Chinet UI Design

File: **Yene-Chinet — UI Design**. Tokens: `design-tokens.json` (colors and Inter text styles from the old apps).
Frames: mobile 390×844, web 1440×900. Frame title = screen name. Screens follow the real screens in `apps/`.

## Pages

| Page | Content |
|---|---|
| Design System | color styles, text styles, components: Button/Primary, Button/Secondary, Input, Card, Status chip, App bar, Bottom nav, Web sidebar, Table row, Map placeholder, Stepper |
| customer-app | Welcome, Login, OTP, Home, Cargo request, Price estimation, Truck preview, Chapa payment, Payment success, Driver matching, Active trip (tracking), Delivery confirmation, Rating, Shipment history, Dispute |
| driver-app | Login, National ID verification, Vehicle info, Home (online), Job request (offer), Jobs, Pickup confirmation (proof), Tracking, Drop-off confirmation (proof), Earnings, Withdraw, Dispute |
| agent-app | Login, Tasks, New task, Task detail, Vehicle form, Commissions / Withdraw |
| admin-web | Login, Overview, Verification (KYC queue), KYC review detail, Shipments, Drivers, Finance, Disputes, Dispute detail, Pricing, Users, Settings |
| fleet-web | Login, Fleet overview, Trucks, Truck form, Drivers, Shipments, Analytics, Org settings |

## Prototype flows

| Flow | Path |
|---|---|
| Place order | customer Home → Cargo request → Price estimation → Truck preview → Chapa payment |
| Payment | Chapa payment → Payment success → Driver matching |
| Driver offer and accept | driver Home (online) → Job request → Jobs |
| Trip tracking | customer Driver matching → Active trip; driver Jobs → Tracking |
| Proof upload | driver Tracking → Pickup confirmation → Drop-off confirmation; customer Active trip → Delivery confirmation → Rating |
| KYC review | admin Overview → Verification → KYC review detail |
| Dispute | customer Shipment history → Dispute; admin Disputes → Dispute detail |
