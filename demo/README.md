# Partner Follow-Up Tracker

An independent demo for recording partner actions and preparing a weekly brief. The sample organizations and activities are fictional. Practice changes stay in the browser profile for the address you open.

## Try it locally

Run `node demo/server.mjs` and open [the demo](http://127.0.0.1:4192/). Open **Weekly brief**, choose **Overdue**, and edit an action. The brief recalculates after each update. **Print this view** opens a dated layout of the selected view that you can print or save as a PDF.

Run `node --test` to check reporting rules, date boundaries and validation. Publish the contents of `docs/` together on a static HTTPS host. The Node server is for local preview.

## Architecture in the demo

- The interface and reporting rules live in separate modules. The same rules calculate the dashboard after a change and drive the automated tests.
- Each browser stores its own practice records. The save path checks whether another tab already wrote a newer copy. Unreadable or unavailable storage falls back to practice data and shows when edits will last only for the current visit.
- The app loads its own assets, has a restrictive content policy and sends no action records to a server. Printing captures a dated view of current records. A published brief in a shared version would need a stored snapshot.

## Architecture for a shared pilot

Use one web service over HTTPS and one relational database, such as PostgreSQL. Confirm staff roles, approved fields and hosting with the team before accepting live information.

- **Identity and permissions**. Use the organization’s identity provider where available. Check read, edit and publish permissions on the server.
- **Records and concurrent editing**. Store organizations, actions and their versions centrally. Validate every write, check the record version when saving, and commit the update and its audit event in the same database transaction. Include database migrations and foreign-key constraints.
- **Reporting and retention**. Save approved briefs as dated snapshots with the reporting period and definition used. Agree how long to retain action history and report copies.
- **Operations and recovery**. Track errors and service health without logging action notes. Schedule encrypted backups, test restoring them, and agree how much downtime and data loss the team can tolerate. [PostgreSQL backup and restore](https://www.postgresql.org/docs/18/backup.html)

### When to add infrastructure

- **NGINX** fits a self-managed deployment that needs a reverse proxy in front of the app. The first design question is whether the approved host already provides that layer. [NGINX proxy documentation](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)
- **Redis** fits repeated database reads when measurements show they are a bottleneck and the team can define how stale cached data may be. [Redis cache-aside documentation](https://redis.io/docs/latest/develop/use-cases/cache-aside/)
- **Kafka** fits a later integration where independent systems need durable action events they can replay. [Apache Kafka introduction](https://kafka.apache.org/intro/)
- **Database replication** fits recovery targets that call for a standby and faster failover. Plan failover testing and keep backups available for restore. [PostgreSQL replication and high availability](https://www.postgresql.org/docs/18/high-availability.html)
