# Production-ready environment setup (3 projects, Hostinger VPS)

## Hosting layout

You have **3 separate projects** to deploy on Hostinger VPS:

| Project   | Role              | Production URL              | Dev (local)              |
|----------|-------------------|-----------------------------|---------------------------|
| **Backend**  | Node API           | `https://api.hostaglobal.com` (or your chosen API host) | `http://localhost:3030`   |
| **Dashboard**| Admin / staff app  | `https://admin.hostaglobal.com`                         | `http://localhost:3000`   |
| **Client**   | Public website     | `https://hostaglobal.com`                               | `http://localhost:3001`   |

Backend runs as a Node process; Dashboard and Client are built (e.g. `npm run build`) and served as static sites (e.g. Nginx on the VPS). Each project needs its own **development** and **production** env so dev uses local URLs and prod uses the live URLs above.

---

## 1. Backend (root of repo)

**Location:** project root (same folder as `src/server.js`, `package.json`).

**Env loading:** [src/server.js](src/server.js) already loads `.env` then `.env.${NODE_ENV}`. Keep that. Remove duplicate `dotenv.config()` from [src/api/properties/property.controller.js](src/api/properties/property.controller.js) and [src/utils/email.js](src/utils/email.js) so only the server loads env.

**`.env.development`** (local dev):

- `PORT=3030`
- `MONGO_URI=<your_dev_mongodb_uri>` (e.g. existing dev Atlas DB; do not use live DB)
- `JWT_SECRET=<dev_secret>`
- `FRONTEND_URL=http://localhost:3001`
- `DASHBOARD_URL=http://localhost:3000`
- Cloudinary, email (EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS), `SUPER_ADMIN_EMAIL`, etc.

**`.env.production`** (Hostinger VPS, live):

- `NODE_ENV=production`
- `PORT=3030` (or the port your process manager uses)
- `MONGO_URI=mongodb+srv://malikshop:<db_password>@maindb.veqadrc.mongodb.net/?appName=mainDB` — replace `<db_password>` with the real Atlas password
- `JWT_SECRET=<strong_random_production_secret>`
- `FRONTEND_URL=https://hostaglobal.com`
- `DASHBOARD_URL=https://admin.hostaglobal.com`
- Production Cloudinary, email, `SUPER_ADMIN_EMAIL`

**`.env.example`** at root: list all backend variables with placeholders (no real secrets). Add `.env`, `.env.development`, `.env.production` to `.gitignore`.

On the VPS, run the backend with `NODE_ENV=production` and ensure it is reachable at your chosen API URL (e.g. `https://api.hostaglobal.com` via Nginx reverse proxy).

---

## 2. Dashboard (admin.hostaglobal.com)

**Location:** `dashboard/` (Create React App).

**`.env.development`** (local):

- `REACT_APP_API_URL=http://localhost:3030/api`
- `REACT_APP_DASHBOARD_URL=http://localhost:3000`
- `REACT_APP_FRONTEND_URL=http://localhost:3001`

**`.env.production`** (Hostinger VPS, admin.hostaglobal.com):

- `REACT_APP_API_URL=https://api.hostaglobal.com/api` (must match the backend’s public URL)
- `REACT_APP_DASHBOARD_URL=https://admin.hostaglobal.com`
- `REACT_APP_FRONTEND_URL=https://hostaglobal.com`

Build with `npm run build`; deploy the `build/` output to the server/vhost that serves `admin.hostaglobal.com`.

---

## 3. Client (hostaglobal.com)

**Location:** `front-end/client/client-front-end/client/` (Create React App).

You already have:

- **`.env.development`**: local API and URLs (localhost:3030, 3000, 3001).
- **`.env.production`**: `REACT_APP_API_URL=https://api.hostaglobal.com`, `REACT_APP_DASHBOARD_URL=https://admin.hostaglobal.com`, `REACT_APP_FRONTEND_URL=https://hostaglobal.com`.

**Check API base URL:** [front-end/client/client-front-end/client/src/utils/api.js](front-end/client/client-front-end/client/src/utils/api.js) uses `REACT_APP_API_URL` as `baseURL`. If the backend serves routes under `/api` (e.g. `/api/auth`, `/api/property`), then production should be either:

- `REACT_APP_API_URL=https://api.hostaglobal.com/api`, or  
- `https://api.hostaglobal.com` if the backend is configured so that path is already included.

Align with how the dashboard calls the API (dashboard uses `REACT_APP_API_URL` with `/api` in the plan above). No code change needed if the client already works with the current `.env.production`; only ensure it points to the same backend as the dashboard.

Optional: add `front-end/client/client-front-end/client/.env.example` with the same keys and placeholder URLs.

---

## 4. Summary: one table per project

**Backend (root)**

| Env file           | MONGO_URI     | FRONTEND_URL              | DASHBOARD_URL                  |
|--------------------|---------------|---------------------------|---------------------------------|
| .env.development   | Dev DB        | http://localhost:3001     | http://localhost:3000          |
| .env.production    | Live Atlas URI| https://hostaglobal.com   | https://admin.hostaglobal.com   |

**Dashboard (`dashboard/`)**

| Env file           | REACT_APP_API_URL              | REACT_APP_DASHBOARD_URL           | REACT_APP_FRONTEND_URL        |
|--------------------|--------------------------------|-----------------------------------|------------------------------|
| .env.development   | http://localhost:3030/api     | http://localhost:3000             | http://localhost:3001        |
| .env.production    | https://api.hostaglobal.com/api| https://admin.hostaglobal.com     | https://hostaglobal.com      |

**Client (`front-end/client/client-front-end/client/`)**

| Env file           | REACT_APP_API_URL              | REACT_APP_DASHBOARD_URL           | REACT_APP_FRONTEND_URL        |
|--------------------|--------------------------------|-----------------------------------|------------------------------|
| .env.development   | http://localhost:3030         | http://localhost:3000             | http://localhost:3001        |
| .env.production    | https://api.hostaglobal.com    | https://admin.hostaglobal.com     | https://hostaglobal.com      |

(Client may use API URL with or without `/api` depending on how `api.js` builds paths; keep consistent with the backend.)

---

## 5. Hostinger VPS: what to configure

1. **Backend:** Run Node with `NODE_ENV=production`, env vars from `.env.production` (or set in PM2/systemd). Expose it via Nginx (or similar) as `https://api.hostaglobal.com`.
2. **Dashboard:** Build from `dashboard/` with `npm run build`; serve `build/` for `https://admin.hostaglobal.com`.
3. **Client:** Build from `front-end/client/client-front-end/client/` with `npm run build`; serve `build/` for `https://hostaglobal.com`.
4. **CORS:** Backend must allow origins `https://admin.hostaglobal.com` and `https://hostaglobal.com` (and optionally `http://localhost:3000`, `http://localhost:3001` for dev). Adjust [src/server.js](src/server.js) CORS config if it currently allows all origins so you can restrict to these in production.

---

## 6. Files to add or change

| Project  | File / change |
|----------|----------------|
| Backend  | Remove dotenv from [src/api/properties/property.controller.js](src/api/properties/property.controller.js) and [src/utils/email.js](src/utils/email.js). Update root `.env.development` and `.env.production` as above. Add root `.env.example`. Ensure `.gitignore` includes `.env`, `.env.development`, `.env.production`. |
| Dashboard| Add `dashboard/.env.development` and `dashboard/.env.production` (and optional `dashboard/.env.example`). |
| Client   | Keep existing `.env.development` and `.env.production`; confirm `REACT_APP_API_URL` matches backend (with or without `/api`). |

No schema or API contract changes; only env and optional CORS for the three projects on Hostinger VPS.
