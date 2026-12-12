# Partner Follow-Up Tracker shared pilot

The shared pilot runs in one local Node process with one embedded PostgreSQL database. Use fictional records. The separate public demo remains a standalone browser app.

## Try the two roles

1. Run `npm ci` and `npm start -- --demo` from this folder. Open [the shared pilot](http://127.0.0.1:4193/).
2. On first run, the pilot writes randomly generated credentials to `.pilot-data-demo-access.json`. This file stays outside the files served to browsers. The local pilot has two accounts, `editor` and `reviewer`.
3. Sign in as editor and update an action. In another browser profile, sign in as reviewer, then use **Refresh actions**. The reviewer can read the same actions and see the editor’s update in **Change history**.

Subsequent runs use `npm start`. Keep one process per database folder. The app binds to the loopback address. Sessions expire after eight hours and end on server restart. The review date is a per-tab view setting. The shared database stores actions and their change history. The server records the installed schema version and exposes `/health` for a local readiness check.

## Backup and restore

Stop the pilot gracefully with Ctrl+C before opening its data folder from the recovery command. Save a fresh archive with `npm run recover -- backup pilot-backup.tar.gz`. The command refuses to overwrite an archive. To test it, set `PARTNER_PILOT_DATA` to a **new, unused folder**, then run `npm run recover -- restore pilot-backup.tar.gz`. The restore command refuses to overwrite a folder. Keep the archive and demo credentials private. Use this command with an archive produced by the pilot. Backup files are written on the same volume as the requested destination before they are made available. [PGlite dump and restore API](https://pglite.dev/docs/api#dumpdatadir)

Run `npm test` to exercise sign-in, both roles, concurrent edit protection, create retries, change history and recovery.

## Before live use

Confirm the approved host and data policy. For deployment, move the data and schema to a managed PostgreSQL service and use HTTPS, an organization identity provider, monitored backups with restore drills, and shared audit retention. The pilot uses one embedded process, local demo accounts, and manual backups. It prints a dated view of current records. Publishing approved historical report snapshots is a separate feature.
