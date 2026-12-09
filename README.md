# GridTwin Platform

A new enterprise energy-intelligence SaaS foundation. This repository is independent of the original [grid prototype](https://github.com/elvis-cdev/grid), which remains untouched.

## Stack
- Next.js 15 / React 19 / TypeScript
- Tailwind CSS
- Recharts and Lucide icons

## Run locally
```bash
npm install
npm run dev
```

## Current status
The first UI foundation includes a responsive enterprise shell, workspace navigation, overview dashboard, charts, and module placeholders. All displayed energy figures are explicitly illustrative demo values. They are not live telemetry or verified EPRA measurements.

## Product principles
- Never present sample, estimated, forecast, or stale data as live measurements.
- Every production metric must be traceable to a source, reporting period, ingestion timestamp, and validation status.
- The Intelligence Assistant will be read-only against the digital twin; it must not mutate map or asset state.
- Multi-organization data isolation must be enforced in database queries and server-side authorization, not merely in the UI.
- The future 3D Digital Twin will be a separate module. The existing 2D prototype/map is not replaced here.

## Planned platform modules
Overview · Digital Twin · Generation · Consumption · Infrastructure · Grid Analytics · Risk & Reliability · Intelligence Assistant · Reports · Data Sources · Team & Access · Organizations · Audit Logs · Settings.

## Next engineering milestones
1. Establish database schema, authentication, organization membership and role-based authorization.
2. Build ingestion jobs and source registry for EPRA publications and other verified datasets.
3. Normalize generation, demand, customer, tariff and infrastructure datasets with provenance.
4. Add analytics APIs and tenant-scoped dashboards.
5. Build the independent 3D experience after the data and asset model are reliable.
