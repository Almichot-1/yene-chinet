# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

## Backend (microservices)

The app talks only to the API Gateway (`VITE_API_BASE_URL`, default `http://localhost:3000/api/v1`) and the Realtime Gateway (`VITE_WS_BASE_URL`, default `http://localhost:3001`). See `.env.example`.

- Login: `POST /auth/login {email, password}` — only `ADMIN` / `SUPER_ADMIN` accounts are let in. Refresh: `POST /auth/refresh` (rotated refresh token). Logout: `POST /auth/logout`.
- `src/services/adminApi.ts` maps every screen to the owning service's `/admin/*` path. Wire values are design values (UPPER_CASE statuses, integer santim); the adapters convert santim to ETB for display and ETB input back to santim.
- Document verification is now the KYC case queue (`/admin/kyc/cases`, supply-service).
- Disputes resolve with a decision (`REFUND_CUSTOMER`, `PAY_DRIVER`, `PARTIAL`, `CLOSE`) and a refund amount.
- Ledger adjustments and settings changes need `SUPER_ADMIN`.
- Live map: Socket.IO root namespace, admins join the `dispatch` room automatically (`dispatch.driver`, `trip.location`, `trip.status`, `order.created`).
- E2E specs that log in use the local seed admin from `services/identity-service/compose.env` and need the docker compose stack.
