# GridTwin Platform

An enterprise energy-intelligence SaaS foundation. This repository is independent of the original [grid prototype](https://github.com/elvis-cdev/grid), which remains untouched.

## Stack
- Next.js 16 / React 19 / TypeScript
- Tailwind CSS, Recharts, MapLibre GL JS and Lucide
- Neon Managed Better Auth
- Neon Postgres with Drizzle ORM
- PostgreSQL row-level security for organization-scoped data

## Infrastructure
- Neon project: `gridtwin-platform`
- Project ID: `weathered-snow-16413620`
- Region: `aws-us-east-2`
- Database: `gridtwin`
- Default branch: `main`
- Authentication: Managed Better Auth (`neon_auth` schema)

## Environment
Copy `.env.example` to `.env.local` and set:
- `DATABASE_URL`: pooled Neon connection string for the `gridtwin` database.
- `NEON_AUTH_BASE_URL`: the Managed Better Auth URL for this project.
- `NEON_AUTH_COOKIE_SECRET`: random secret, at least 32 characters.

Do not commit real credentials. Set the same variables in Vercel for Preview and Production environments. Add the deployed hostnames to Neon Auth trusted domains before enabling production sign-in.

## Run locally
```bash
npm install
npm run dev
```

## Database
The initial schema is provisioned on the Neon `gridtwin` database. It includes organizations, memberships, source registry, source documents, energy observations, infrastructure assets and audit logs. Tenant-owned tables use PostgreSQL row-level security. Authenticated server operations must set `app.user_id` and `app.organization_id` inside each transaction.

The SQL baselines are stored in `drizzle/0000_initial.sql`, `drizzle/0001_role_policies.sql` and `drizzle/0002_epra_fy_2025_26.sql`. They document the provisioned schema and RLS policy changes; do not re-run them against an already-provisioned database.

## EPRA historical baseline
The public reference dataset currently includes 51 extracted facts from EPRA's *Energy & Petroleum Statistics Report for the year ended 30 June 2026* (published 28 September 2026). It covers peak demand, monthly demand progression, generation mix, regional consumption, customer categories, imports, installed capacity and connected customers. The dashboard labels these as historical FY 2025/26 values, not live telemetry. Source PDF: https://epra.go.ke/sites/default/files/2026-09/Energy%20%26%20Petroleum%20Statistics%20Report%202026.pdf

## Data integrity
- Never present sample, estimated, forecast, stale or unverified data as live measurements.
- Every energy observation references a source document and reporting period.
- Store source URL, checksum, publication/ingestion timestamps and validation state.
- Global source registry entries can be shared; tenant observations and assets are isolated. Owners/admins/analysts can manage source records and observations; owners/admins/engineers can manage infrastructure assets; all members have read access.
- The Intelligence Assistant will be read-only against the digital twin; it must not mutate map or asset state.
- The future 3D Digital Twin will be a separate module. The existing 2D prototype/map is not replaced here.

## CI
GitHub Actions runs TypeScript checks, ESLint and a production build on pushes and pull requests to `main`.

## Current status
The responsive workspace UI, Managed Better Auth foundation, organization onboarding, Neon Postgres schema and EPRA FY 2025/26 historical baseline are in place. The Digital Twin view accepts GeoJSON and OpenStreetMap Overpass JSON exports for local map rendering. Imported geometry is not live telemetry; real-time status and power flow are not inferred.


## Automated Kenya infrastructure ingestion
The Digital Twin module can initialize public Kenya infrastructure directly from the ENERGYDATA.INFO CKAN catalogue. It discovers GeoJSON resources for distribution transformers, transmission stations, and the voltage-specific electricity network; validates each GeoJSON FeatureCollection; stores immutable, checksum-addressed source files in a private Neon Object Storage bucket; and publishes an organization-scoped manifest only after all resources have been processed. The API issues short-lived signed download URLs to authorized organization members. Catalogue metadata dates and per-resource modification dates are retained separately because they do not necessarily represent the original survey date. Manual GeoJSON/Overpass import remains available as a fallback. The automated import requires the `gridtwin-infrastructure` bucket and the `AWS_*` / `GRIDTWIN_DATA_BUCKET` environment variables.
