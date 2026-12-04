# NGCP Project Monitoring backend

The Express API uses PostgreSQL, Prisma, TypeScript, and cookie-based sessions. The authoritative legacy source is `SISD Management System Backend (1).accdb`. See the [relationship report](docs/access-relationships.md), [authoritative Access catalog](docs/access-catalog-alternate.json), and [OpenAPI contract](docs/openapi.json).

## Local setup

Use Node.js 22.12 or newer in the 22.x line, or Node.js 24 or newer, and PostgreSQL. Compose supplies an isolated local database.

```powershell
Copy-Item .env.example .env
$env:POSTGRES_PASSWORD = 'choose-a-local-database-password'
docker compose up -d --wait postgres
npm.cmd ci
npm.cmd run db:deploy
npm.cmd run build
npm.cmd start
```

Before deploying migrations, enter the matching URL-encoded password in `DATABASE_URL` in `.env`. If port 5432 already belongs to another PostgreSQL instance, change the Compose host port and connection URL together, or use an existing PostgreSQL database you administer. The API listens at `http://127.0.0.1:3000` by default. `GET /health` checks that the HTTP process is responding. Requests use the `/api/v1` prefix.

Every API mutation requires `X-NGCP-CSRF: 1`. Browser calls must use the configured `APP_ORIGIN` and include credentials. Production requires an HTTPS origin and issues Secure, HTTP-only host-only cookies. Set `TRUST_PROXY_HOPS` for the actual reverse proxy topology, if applicable.

Set `SMTP_URL` and `RESET_MAIL_FROM` to enable password reset delivery. The frontend can read the one-time token from the reset link fragment and submit it via the reset endpoint. Link lifetime is 30 minutes and resetting the password revokes sessions. Login rate limits are process-local, so apply a shared rate limit at the ingress when deploying multiple API replicas.

## Accounts and test data

For a real deployment, supply `BOOTSTRAP_MANAGER_EMAIL`, `BOOTSTRAP_MANAGER_NAME`, and `BOOTSTRAP_MANAGER_PASSWORD` through your secret management workflow, then run `npm.cmd run manager:create` with the migrated database. The command creates the initial Manager only if none exists.

For fictional local data, set `NODE_ENV=development` and a private `DEMO_PASSWORD` of at least 12 characters, then run `npm.cmd run seed`. Accounts use `demo.manager`, `demo.head-a`, `demo.head-b`, `demo.engineer-a`, `demo.engineer-b`, and `demo.engineer-c` at `example.invalid`. The seed fails if the demo Manager already exists and rolls back on conflict. It creates three plants with distinct assignment and readiness examples.

## Verification

```powershell
npm.cmd run build
npm.cmd test
```

Use a fresh disposable PostgreSQL database for integration tests. Point `DATABASE_URL` to it, run `npm.cmd run db:deploy`, set `NGCP_INTEGRATION=1`, and rerun `npm.cmd test`. Integration tests create fixtures and leave them in that disposable database. They exercise cookie sessions, role scopes, CSRF, cross-team access, rate limiting, audit history, and Memo approval.

## Readiness rules

The timeline emits one row per distinct TDP component reached through the plantÃ¢â‚¬â„¢s SIS/FS links and connection requirements. A plant without a linked component has one row with a missing ETC. `tpdcEtc` uses the component's estimated completion date and `doeTargetCod` uses the DOE-file COD. Dates are compared by calendar month. The summary counts a plant as mismatched if any linked component ends later. If every component is aligned the plant counts as aligned. All other cases count as insufficient data. Overview counts interim coverage when a plant has a linked Completed memo of type Request for Interim Connection. This may overlap a mismatch. Timeline pagination counts plants, and each page expands to the components for those plants.

Access has interim-related statuses and Memo fields. The legacy plant flag is still editable by Managers. Countdown and deadline calculation rules need business confirmation. The backend records milestone dates and stop/resume events.

## Data migration and database roles

After deploying the migrations to a fresh import target, export the authoritative Access file on Windows with Microsoft Access DAO installed. Run these commands with the import account's database URL. The export contains business data, so keep it in protected storage.

```powershell
.\scripts\export-access.ps1 -AccessFile 'C:\path\SISD Management System Backend (1).accdb' -OutputFile 'C:\protected\ngcp-access.json'
npm.cmd run access:import -- 'C:\protected\ngcp-access.json'
```

The importer validates the field catalog and all bound lookup IDs, creates junction records, preserves legacy IDs, and writes row counts plus the source checksum to the audit log. It rolls back the entire batch if validation fails. A target with existing legacy IDs is rejected. Historical Memos use their legacy IDs and coexist with approval-gated application Memos. Create accounts and application assignments explicitly after import.

For production, run migrations with a separate schema-owner account. Set `DATABASE_URL` for the API to a least-privilege account with DML access only. Grant SELECT to the application tables, INSERT where the API writes, UPDATE for mutable operational records, and DELETE for sessions and reset tokens. Give the runtime account SELECT and INSERT only on audit, event, and review history tables. After creating the runtime role, apply the provided grants as schema owner with `psql -v runtime_role=ngcp_runtime -f scripts/runtime-grants.sql`. Separate runtime and migration credentials from the local Compose owner. Disable public database access.

