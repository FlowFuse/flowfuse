---
navTitle: Time-Series Database
meta:
   description: Give a team its own QuestDB time-series database and read and write it from Node-RED instances and devices.
   tags:
      - timeseries
      - questdb
      - database
      - nodered
---

# Time-Series Database

::warning
This feature is in development. It is only available to Enterprise teams, and only when the platform administrator has enabled it.
::

A team can have one time-series database. It is a [QuestDB](https://questdb.io/) server that stores timestamped data such as sensor readings and metrics, and answers SQL queries about it.

FlowFuse needs QuestDB 10.0 or later. The FlowFuse Node-RED nodes use the QuestDB Wire Protocol (QWP), a WebSocket on QuestDB's HTTP port, so one endpoint per team serves both jobs:

- **Writes** go to `/write/v4`.
- **Queries** go to `/read/v1`, and run SQL.

A managed server also answers REST `/exec` and ILP over HTTP `/write`, so you can use any ILP, REST or QWP client against it. A client or `nr-questdb` configuration that works with a QuestDB server you run works with the managed one, and the other way round, when you change only the URL and the credentials.

FlowFuse runs a dedicated QuestDB server for the team and looks after it. The database is not shared with other teams.

## Before you start

The team's type must include the **Time-Series Database** feature, which a platform administrator turns on for each team type. Without it every request to the endpoints on this page returns `404`.

You manage the database through the FlowFuse API, using a [personal access token](./http-access-tokens.md) of a team owner. All endpoints are under `/api/v1/teams/<team id>/timeseries`. They are listed in [API endpoints](#api-endpoints).

## Creating a database

Send a `POST` to the endpoint with an optional name:

```bash
curl -X POST https://forge.example.com/api/v1/teams/<team id>/timeseries \
     -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" \
     -d '{ "name": "Factory data" }'
```

The response is `202`. The server is created in the background and its `state` is `provisioning` until it is ready, which usually takes from a few seconds to a few minutes, depending on whether the platform has to pull the QuestDB image. Poll `GET /api/v1/teams/<team id>/timeseries` until the state is `ready`. If creation fails, the state is `error` and `stateDetail` says why. Delete the database and create it again.

Every managed server has the same size, set by the platform administrator. The default is 1 CPU, 2 GiB of memory and 20 GiB of disk. Other sizes may come later.

The database is private to its team and always uses a username and password that FlowFuse generates. The username is unique to the database. The server's host name is based on the team's hash id, `<team hash id, lowercase>.<time-series domain>`.

## What instances and devices get

Node-RED instances and devices find the database automatically. Their token is used to ask the platform for the details of the team's database. Only instance and device tokens get an answer. A browser session or a personal access token does not receive the credentials this way.

Hosted instances and devices get the same details: the database's public host name, `<team hash id, lowercase>.<time-series domain>`, over `wss` (or `ws` on a platform without TLS), with the generated username and password. Writes and queries use the same endpoint.

While the database is not `ready`, instances and devices are told it is unavailable, together with its state. The Node-RED nodes wait and ask again.

## Using it from Node-RED

The QuestDB nodes, `@flowfuse/nr-questdb`, read the details from the platform with no configuration. Add a **questdb-config** node, leave its fields at their defaults, and wire write and query nodes to it. The nodes are a private package while they are in development. See the package README for how to install them.

The nodes work with the manual settings in the config node as well, in plain Node-RED with no FlowFuse involved.

## Credential rotation

Rotate the password of the database from the API:

```bash
curl -X POST https://forge.example.com/api/v1/teams/<team id>/timeseries/<id>/rotate-credentials \
     -H "Authorization: Bearer <token>"
```

The response is `202`. The server restarts with a new password, which takes it offline for a short time, and the state goes to `provisioning` and back to `ready`. The data is kept.

What clients see:

Writes and queries that use the old password are rejected. The QuestDB nodes fetch the details again when the server rejects their password and retry once, so a running flow recovers on its own. Rows that were buffered but not yet sent when the old password was rejected are lost, so turn on **Flush after write** on the write node if you cannot accept that.

## Suspended databases

The platform stops the server, and keeps its data, in three cases:

| `stateDetail` | Cause | How it resumes |
|---------------|-------|----------------|
| `team_suspended` | The team is suspended | Automatically when the team is unsuspended |
| `trial_ended` | The team's trial ended without billing being set up | A team owner resumes it with `POST /api/v1/teams/<team id>/timeseries/<id>/resume`, once the team is no longer suspended |
| `feature_disabled` | The team's type no longer includes the Time-Series Database feature | Automatically when the team moves to a type that includes it again |

While a database is `suspended`, its instances and devices are told it is unavailable and the nodes wait. A server is only resumed by the event that matches the reason it was suspended. For example, unsuspending a team does not start a server that was suspended because the team's type lost the feature.

When a team's type does not include the feature, the endpoints on this page answer `404`. The team's owners cannot see or delete the stopped server until the feature is back.

## Deleting

Delete the database with `DELETE /api/v1/teams/<team id>/timeseries/<id>`. The response is `202`, and the server is removed in the background, including its disk. There is no undo.

A team cannot be deleted while it has a database. Delete the database first.

## Limits

1. Every endpoint on the database's public host name needs the database's username and password. PGWire (the PostgreSQL protocol) and TCP ILP are turned off.
2. A team has one database, and there is one size for all teams.
3. QuestDB's open source edition has one user. Every instance and device in the team uses the same credentials, so the team is the boundary of access.

## Keeping the disk from filling

Time-series data grows without limit unless you remove it. Give each table a time-to-live (TTL), and QuestDB drops partitions older than that on its own:

```sql
ALTER TABLE sensor_readings SET TTL 30 DAYS;
```

The table must be partitioned by time, for example `PARTITION BY DAY`, and TTL is applied to whole partitions. See the [QuestDB documentation](https://questdb.io/docs/) for the syntax and the units it accepts.

When the disk of the server fills up:

1. Writes fail with an error mentioning `No space left`. Queries keep working.
2. QuestDB stays up and still reports itself healthy, so the database's state in FlowFuse remains `ready`.
3. Data that was acknowledged before the disk filled is not lost, but QuestDB may stop making it visible to queries until space is freed and the table is resumed.

To recover, free space first, then resume the tables. Connect with the web console, REST `/exec` or a QWP client using the connection details from `GET /api/v1/teams/<team id>/timeseries/<id>` and drop old data with `ALTER TABLE ... DROP PARTITION` or `DROP TABLE`. Then run `ALTER TABLE <table> RESUME WAL` on every table that QuestDB suspended. Writes do not resume by themselves, and restarting the server does not help. Resuming needs free space of the same order as the largest partitions being merged, so a table that is nearly full may suspend again. The platform administrator can add disk space or help with recovery. The administrator's steps are in [Time-series databases](../install/timeseries.md#when-the-disk-is-full).

## API endpoints

All endpoints are under `/api/v1/teams/<team id>/timeseries`. Team members can read. Team owners can change things. Platform administrators can also upgrade a server's image.

| Method and path | Who | Purpose |
|-----------------|-----|---------|
| `GET /` | Member | The team's database, and what the platform supports (whether managed and shared servers are available) |
| `POST /` | Owner | Create the database |
| `GET /<id>` | Member | The database. Owners also get the connection details a device would use, credentials included, once the database is ready |
| `PUT /<id>` | Owner | Rename the database |
| `POST /<id>/rotate-credentials` | Owner | New password for the server |
| `POST /<id>/resume` | Owner | Start a server that was suspended when a trial ended |
| `POST /<id>/upgrade` | Platform administrator | Move the server to another image. See [Time-series databases](../install/timeseries.md#upgrading-the-questdb-image) |
| `DELETE /<id>` | Owner | Delete the server and its data |

Creating, rotating, resuming and deleting a server return straight away with `202` and finish in the background. Poll `GET /` to follow the `state`.

The states are `provisioning`, `ready`, `error`, `suspended` and `deleting`.

Errors carry a `code`. The common ones are `invalid_request` (a field failed validation), `not_supported` (the platform does not offer this), `already_exists` (the team already has a database), `not_ready` (the database is not in the `ready` state) and `not_resumable`.
