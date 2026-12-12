# Partner Follow-Up Tracker

A tracker for recording partner commitments, reviewing overdue work, and preparing a weekly brief. Try the [public demo](https://kidistzewdu.github.io/partner-follow-up-tracker/) with fictional organizations and actions.

## Use the public demo

Open **Weekly brief**, select **Overdue**, and update an action. The brief recalculates after the change. **Print this view** opens a dated copy of the current selection. Demo data stays in the browser.

## Run locally

- **Browser demo.** Run `node demo/server.mjs` and open `http://127.0.0.1:4192/`. The static assets in `docs/` also run on GitHub Pages.
- **Shared pilot.** In `pilot/`, run `npm ci` followed by `npm start -- --demo`. Open `http://127.0.0.1:4193/`. The pilot creates local fictional editor and reviewer accounts on first run. See the [pilot guide](pilot/README.md) for sign-in and recovery.

## Architecture

**Public demo.** Static HTML, CSS and JavaScript, a separate reporting module, and browser storage. The page loads its own assets. The local preview and GitHub Pages use the same static files.

**Shared pilot.** One loopback Node.js service owns an embedded PostgreSQL database. The service has a database readiness endpoint and records its schema version. The server enforces role permissions, validates incoming records, and checks record versions before updates. An action update and its audit entry commit together. Retried creates reuse one request key. The recovery command opens a backup in a fresh database folder.

**Before a real deployment.** Choose an approved HTTPS host, staff identity provider, and managed PostgreSQL service. Confirm access and data retention. Add monitored backups with recovery targets, health checks, and stored copies of approved reports. The [architecture notes](demo/README.md#architecture-for-a-shared-pilot) explain when NGINX, Redis, Kafka, or database replication would fit.

## Verification

Run `node --test demo/logic.test.mjs` from the root and `npm test` from `pilot/`. The checks cover reporting boundaries, role permissions, conflicting edits, retried creates, change history, and restoring an archive.
