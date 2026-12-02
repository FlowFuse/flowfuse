---
navTitle: Time-series databases
meta:
   description: How the per-team QuestDB time-series feature is built. Module layout, the container driver API, the state machine, reconcile, team hooks and how to test it.
   tags:
      - flowfuse
      - development
      - contributing
      - timeseries
      - questdb
---

# Time-series databases

This page is for people changing the time-series code in the platform. For what the feature does, see [Time-Series Database](../user/timeseries.md). For running it, see [Time-series databases](../install/timeseries.md).

Each team has at most one time-series database, stored in the `TimeseriesDatabase` table. It is one of two kinds:

- `managed`: the container driver creates a QuestDB server for the team and the platform looks after it.
- `external`: the team owner entered the details of a server they run. The row is all there is. The container driver is never called for it.

A third mode has no row: `timeseries.shared` is one server that every team without a database uses.

Every server is QuestDB 10.0 or later with its HTTP port reachable behind basic or bearer auth: REST `/exec`, ILP over HTTP `/write`, and the QuestDB Wire Protocol (QWP) at `/write/v4` for ingest and `/read/v1` for queries. The Node-RED nodes use QWP. PGWire and TCP ILP are disabled on managed servers.

Node-RED instances and devices read the details from `GET /api/v1/timeseries/config`. The Node-RED nodes are in a separate package, `@flowfuse/nr-questdb`, which is private while it is in development.

## Module layout

```text
forge/ee/lib/timeseries/
  index.js              init(app): registers the feature, ensures timeseriesSecret, installs the team hooks
  wrapper.js            Timeseries class: state machine, background tasks, reconcile, backups,
                        connection details per audience. Calls app.containers
  credentials.js        server id (team hash id) and credential generation, the timeseriesSecret setting
  connection.js         validation of external server input, and the payloads the config endpoint returns
  connectionCheck.js    /ping and a QWP select 1 against external servers, with address rules
  snapshots.js          retention rules for volume snapshots
forge/containers/wrapper.js          forwards the time-series methods to the container driver
forge/containers/stub/index.js       in-memory implementation for tests
forge/ee/db/models/TimeseriesDatabase.js
forge/ee/db/views/TimeseriesDatabase.js
forge/ee/routes/timeseries/index.js      team routes
forge/ee/routes/timeseries/config.js     /api/v1/timeseries/config
forge/housekeeper/tasks/timeseriesBackup.js
forge/db/migrations/20261118-01-EE-add-timeseries-databases.js
```

The module is loaded when `timeseries.enabled` is set. `forge/ee/lib/index.js` decorates the app with `app.timeseries`, and `forge/ee/routes/index.js` registers the routes. It follows the same shape as `forge/ee/lib/tables`.

Related changes outside the module:

1. `forge/lib/features.js` registers the `timeseries` team type feature.
2. `forge/lib/permissions.js` has the `team:timeseries:*` permissions.
3. `forge/auditLog/team.js` has the `team.timeseries.*` events.
4. `forge/db/models/Team.js` refuses to delete a team that owns a managed server.
5. `forge/routes/api/project.js` and `forge/routes/api/deviceLive.js` pass the `timeseries` flag to the launcher and the device agent, which inject the token the nodes use.

## Data model

`TimeseriesDatabase` has a unique `TeamId`, so the database enforces one per team.

| Column | Notes |
|--------|-------|
| `name` | Display name |
| `kind` | `managed` or `external` |
| `state` | See [States](#states) |
| `stateDetail` | Progress message, error text, or the reason a server is suspended |
| `image` | The image the server runs, so upgrades are tracked per team. Managed only |
| `endpoints` | JSON. Managed: `{ external: { protocol, host, port } }`, used by instances and devices alike. External: `{ qwp: { protocol, host, port, tlsVerify, tlsCa } }` as entered, without credentials |
| `credentials` | The whole credentials object as one encrypted string, read and written only through `getCredentials()` and `setCredentials()`. Managed: `{ username, password }`. External: `{ authType, username, password, token }` |
| `meta` | JSON. Driver data such as the container id |

Credentials are encrypted with the `timeseriesSecret` platform setting, which is generated on first start.

A managed server's identity is the team's hash id, lowercased because hashids are mixed case and DNS and Kubernetes names are not (`serverId(team)` in `credentials.js`). It names the Docker container and volume (`ts-<id>`), the Kubernetes objects and the public host name `<id>.<domain>`. The domain is `driver.options.timeseries.domain`, which defaults to `ts.<instance base domain>`. Kubernetes objects carry the labels `flowfuse.com/component=timeseries`, `flowfuse.com/team=<team hashid>` and `flowfuse.com/timeseries=<id>`. Managed credentials use the user name `t_<id>` as the server's HTTP basic login.

## Container driver API

Time-series servers are created by the container driver, `app.containers`, the same one that runs hosted instances. `forge/containers/wrapper.js` forwards each method below to the driver and throws `Driver does not implement time-series API` when the driver lacks it, like the broker agent methods. `app.containers.supportsTimeseries()` is true when the driver has `createTimeseriesDatabase`, and that is what `canManage` reads. There is no separate time-series driver setting.

`database` is the `TimeseriesDatabase` row with `Team` loaded, `database.Team.hashid` gives the server id and `database.image` is the image to run. `size` is `{ cpu, memory, storage }` from `timeseries.size`, one size for every team. Drivers read their own settings from `app.config.driver.options.timeseries`.

| Method | Description |
|--------|-------------|
| `createTimeseriesDatabase(database, { credentials, size, image })` | Create the resources, wait until `/ping` answers, and return `{ endpoints, meta }`, where `endpoints` is `{ external: { protocol, host, port } }` only. Idempotent, and removes only what the call created on failure |
| `removeTimeseriesDatabase(database)` | Delete the resources, including the volume. Not found is fine |
| `suspendTimeseriesDatabase(database)` | Stop the server and keep the volume |
| `resumeTimeseriesDatabase(database)` | Start it again and wait until it is healthy |
| `rotateTimeseriesCredentials(database, credentials)` | Apply new credentials and restart on the same data |
| `upgradeTimeseriesDatabase(database, image)` | Recreate the server on the same volume with the new image |
| `listTimeseriesDatabases()` | Ids of every server the driver can see, whether or not there is a row |
| `getTimeseriesDatabaseState(database)` | `running`, `stopped`, `starting`, `error` or `unknown` |
| `backupTimeseriesDatabase(database, credentials)` | Kubernetes only. `CHECKPOINT CREATE`, VolumeSnapshot, wait, `CHECKPOINT RELEASE` |
| `listTimeseriesSnapshots(database)` | Kubernetes only. `{ name, createdAt }` for retention |
| `deleteTimeseriesSnapshot(database, name)` | Kubernetes only |

The driver is also responsible for the network side. On Kubernetes the servers run in their own namespace behind a Traefik Ingress that routes every path of the host to the Service. There is no NetworkPolicy and no namespace setting for the forge, instances or ingress controller. On Docker the container gets `VIRTUAL_HOST`, `VIRTUAL_PORT` and `LETSENCRYPT_HOST` env vars for nginx-proxy, and no files are written. Instances and devices both use the public host name. Inside Kubernetes the ready wait and backups use `http://ts-<id>.<namespace>.svc:9000`, which is not exposed in `endpoints`. Both drivers keep the time-series code in `lib/timeseries.js`, where `createApi(context)` returns the methods above.

## States

```mermaid
stateDiagram-v2
    [*] --> provisioning: create
    provisioning --> ready: healthy
    provisioning --> error: failure
    ready --> suspended: suspend
    suspended --> ready: resume
    ready --> error: failure
    provisioning --> deleting: delete
    ready --> deleting: delete
    suspended --> deleting: delete
    error --> deleting: delete
    deleting --> [*]: row removed
```

An external database is created in `ready` and has no other state. Deleting it removes the row.

`stateDetail` carries the following values.

| State | `stateDetail` |
|-------|---------------|
| `provisioning` | `null` after create, `Rotating credentials`, `Upgrading to <image>`, `Resuming` (after a trial) or `Recreating after restart` (reconcile) |
| `ready` | `null` |
| `error` | The error message of the operation that failed, or `Delete failed: <message>` |
| `suspended` | The reason: `team_suspended`, `trial_ended` or `feature_disabled` |
| `deleting` | `null` |

An operation that fails leaves the row in `error` and does not undo itself, apart from `create`, which rolls back what it made. There is no retry route. The owner deletes the database and creates it again.

Only a `ready` managed server can be rotated or upgraded. Anything else raises `not_ready`.

## Background tasks

Routes return straight away. Every driver call for create, rotate, delete, resume and upgrade runs in the background, which the wrapper starts with `background(fn)`. It waits one tick first, so the response always describes the state before the operation. The UI or the caller polls `GET /`.

Every background promise is added to a set by `track()`, which logs and swallows errors. `settle()` waits until the set is empty. `shutdown()` calls `settle()`, and tests call it to wait for an operation to finish.

## Reconcile

`reconcile()` runs in the background from `init()`. For managed servers it:

1. Provisions again any row left in `provisioning`, and deletes again any row left in `deleting`.
2. Sets a `ready` row back to `provisioning` and creates it again when `listTimeseriesDatabases()` no longer has its id.
3. Runs `syncFeature()` for every team, so a team that lost the feature while the platform was down gets its server suspended.
4. Logs servers the driver lists that have no row (`has no database row, leaving it in place`). Orphans are never deleted, because the volume may hold customer data.

## Team hooks

`index.js` wraps three methods on `Team.prototype` when the container driver can manage servers. A failure in a hook is logged and never fails the team operation.

| Method | Hook |
|--------|------|
| `suspend` | `suspendTeam(team, 'team_suspended')` |
| `unsuspend` | `resumeTeam(team, 'team_suspended')` |
| `updateTeamType` | `syncFeature(team)`: suspends with `feature_disabled` if the new type lacks the feature, resumes a `feature_disabled` server if it has it |

The trial task in `forge/ee/lib/billing/trialTask.js` calls `suspendTeam(team, 'trial_ended')` when a trial ends without billing.

`suspendTeam` stops a `ready` managed server, records the reason in `stateDetail` and writes an audit entry. `resumeTeam(team, reason)` starts a `suspended` server and does nothing if the stored reason differs from `reason`, so an event can only undo its own suspension. If the team type has lost the feature in the meantime, it keeps the server suspended with `feature_disabled` instead.

A server suspended for `trial_ended` is not resumed by an event. The owner calls `POST /:id/resume`, which runs `resumeAfterTrial()`, and the route refuses while the team is suspended.

`Team.beforeDestroy` refuses to delete a team that owns a managed server. It looks the model up on the team's own Sequelize instance, because EE models are not in the core model registry.

## Backups

`forge/housekeeper/tasks/timeseriesBackup.js` runs nightly at a random time between 01:00 and 03:59 and calls `backupAll()` when `timeseries.snapshots.enabled` is set and the container driver supports time-series servers. For every ready managed server it calls `backupTimeseriesDatabase()`, lists the snapshots, and deletes the ones `snapshotsToDelete()` selects. A failure for one server is logged and the others carry on.

## External servers

`connection.js` validates every field, because the values end up in Node-RED settings on instances and devices. `connectionCheck.js` connects to hosts a team owner typed in, so it resolves the host first and refuses private, loopback, link-local, CGNAT, multicast, reserved and IPv4-mapped addresses unless `timeseries.external.allowPrivateNetworks` is set. It then calls `/ping` and runs `select 1` with `connectQwpNodeEgress`, both pinned to the address it checked. Errors are reduced to a short code. Do not return raw errors from it.

## Running the tests

Unit tests need no external services:

```bash
npx mocha --exit test/unit/forge/ee/lib/timeseries/ test/unit/forge/ee/routes/timeseries/ test/unit/forge/containers/ \
  --require test/lib/fast-bcrypt.js --require test/lib/fastify-schema-cache.js --timeout 10000
```

The route tests use the `stub` container driver and call `app.timeseries.settle()` to wait for background work. Its failure switches (`fail`, `failUpgrade`, `failBackup`) live in `timeseriesState.options`. The Docker and Kubernetes code is in the container driver repositories, with its own tests.

The following checks are not automated. Run them by hand when you change a driver, the Helm chart or the Compose file:

1. **kind:** install the Helm chart with `forge.timeseries.enabled`, create a team server, and check write and query from an instance, then from a device through the Ingress. Check REST `/exec`, ILP over HTTP and QWP all answer behind basic auth and that PGWire and TCP ILP do not. Rotate, suspend, upgrade and delete.
2. **Docker Compose:** start the stack with `--profile timeseries`, and make the same checks through nginx-proxy, including WebSocket upgrades for QWP.
3. **Snapshots:** they need a cluster with a CSI snapshot driver. kind has none, so the task can only be checked up to the snapshot request there.
