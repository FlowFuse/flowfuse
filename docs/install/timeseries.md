---
navTitle: Time-series databases
meta:
   description: Enable per-team QuestDB time-series databases on a self-hosted FlowFuse platform with Docker or Kubernetes. Configure the container driver, the shared server and disk-full recovery.
   tags:
      - timeseries
      - questdb
      - docker
      - kubernetes
---

# Time-series databases

::warning
This feature is in development and requires an Enterprise licence.
::

FlowFuse can give each team its own [QuestDB](https://questdb.io/) server for time-series data. Node-RED instances and devices in the team find it automatically. See [Time-Series Database](../user/timeseries.md) for what team members see.

This page is for the platform administrator. It covers enabling the feature, every setting, the prerequisites for Docker and Kubernetes, upgrades and what to do when a disk fills up.

## How it works

FlowFuse needs QuestDB 10.0 or later. Its Node-RED nodes use the QuestDB Wire Protocol (QWP), a WebSocket on QuestDB's HTTP port: `/write/v4` ingests rows and `/read/v1` runs SQL queries. Each team has one HTTPS or HTTP endpoint, authenticated with HTTP basic auth.

1. A team owner asks for a database through the API. FlowFuse asks the container driver to create one QuestDB server for that team, with a volume of its own and a generated user name and password.
2. The server is named after the team's hash id, and its public host name is `<team hash id, lowercase>.<domain>`.
3. Hosted instances and devices both connect through that public host name. There is no internal address.
4. Every QuestDB HTTP endpoint is reachable behind basic auth: REST `/exec`, ILP over HTTP `/write`, QWP `/write/v4` and `/read/v1`, and the web console. PGWire and TCP ILP are off. A team's existing ILP, REST or QWP client, or `nr-questdb` configuration, works against the managed server by changing only the URL and credentials, and the same applies to moving it to a QuestDB server you run.

The container driver creates and manages the servers, the same driver that runs the hosted instances (`@flowfuse/driver-docker` or `@flowfuse/driver-kubernetes`). There is no separate time-series driver. The feature offers managed servers when the driver supports them. The platform-wide settings are in the `timeseries` section of `flowforge.yml` and the driver's settings are in `driver.options.timeseries`.

In names and commands below, `<team hash id>` is the team's hash id in lowercase, for example `ts-<team hash id>` for the Deployment, container and volume.

Each managed server costs a pod or container and a volume, so size the host or cluster for the number of teams that will use the feature.

## Enabling

1. Install an Enterprise licence. See [Licensing](../admin/licensing.md).
2. Set `timeseries.enabled: true` in `flowforge.yml`, and the driver settings in `driver.options.timeseries`. On Docker Compose and Helm this is done with the variables and values described below.
3. Turn on the **Time-Series Database** feature for each team type that should have it. See [Team type features](../admin/introduction.md#team-type-features).
4. Restart the platform.

Without step 3 the feature stays off for every team.

## Configuration

```yaml
timeseries:
  enabled: true
  image: questdb/questdb:10.2.0
  size:
    cpu: 1
    memory: 2Gi
    storage: 20Gi
driver:
  type: kubernetes
  options:
    timeseries:
      namespace: flowfuse-timeseries
```

On Docker Compose and Helm, the platform's own configuration file is generated from variables or chart values, so you rarely edit this by hand. See the sections for [Docker](#docker) and [Kubernetes](#kubernetes).

### Platform settings

| Key | Default | Description |
|-----|---------|-------------|
| `timeseries.enabled` | `false` | Turns the feature on |
| `timeseries.image` | `questdb/questdb:10.2.0` | QuestDB image for new servers. It must be QuestDB 10.0 or later |
| `timeseries.size` | `{ cpu: 1, memory: 2Gi, storage: 20Gi }` | The size of every managed server. `cpu` is in cores, and `memory` and `storage` are Kubernetes quantities. Teams cannot choose a size or resize. Small, medium and large sizes may come later |
| `timeseries.shared` | not set | One server shared by every team, below |

Docker accepts memory as `2Gi` and converts it. A Docker server's disk is the host's disk, so `storage` is ignored there.

### Driver settings

The driver reads its own settings from `driver.options.timeseries`.

| Key | Docker | Kubernetes | Description |
|-----|--------|------------|-------------|
| `domain` | Yes | Yes | Optional. Parent domain for the public host names. A team's server is `<team hash id, lowercase>.<domain>`. It defaults to `ts.<instance base domain>`, and a value replaces it completely. FlowFuse Cloud uses `ts.flowfuse.com` while instances use `flowfuse.cloud` |
| `network` | Yes | | Compose network the servers join. By default the network labelled `com.docker.compose.network=flowforge` is used |
| `tls` | Yes | | Whether team host names are served over HTTPS, which decides between `wss` and `ws`. Defaults to `true`. Turn it off only for local development |
| `externalPort` | Yes | | Port clients connect to when nginx-proxy is published on a port other than 80 or 443. Defaults to 443 with TLS, otherwise 80. For local development |
| `namespace` | | Yes | Namespace for the servers. Defaults to `flowfuse-timeseries` and must not be the platform's own namespace |
| `storageClass` | | Yes | StorageClass for each team's volume. Defaults to the cluster default |
| `ingressClass` | | Yes | Ingress class for the team host names, normally Traefik. The Helm value is `forge.timeseries.ingressClassName` |
| `ingressAnnotations` | | Yes | Annotations added to each team's Ingress |
| `tlsSecretName` | | Yes | TLS Secret for the team host names, typically a wildcard certificate for `*.<domain>` |
| `nodeSelector`, `tolerations` | | Yes | Scheduling for the QuestDB pods |

A server's host name and port are recorded when it is created, so changing `domain`, `tls` or `externalPort` only affects servers created afterwards. Existing servers keep their address, the same way hosted instances keep the URL they were created with.

Clients are always given `wss` on port 443 on Kubernetes, so the Ingress must terminate TLS.

### Shared server

`timeseries.shared` holds one server that every team without a database of their own uses. It is for self-hosted installs that run a QuestDB server already. There is no isolation between teams, because every team receives the same credentials.

```yaml
timeseries:
  enabled: true
  shared:
    protocol: ws
    host: questdb
    port: 9000
    authType: basic
    username: admin
    password: quest
    external:
      protocol: wss
      host: questdb.example.com
      port: 443
```

| Key | Default |
|-----|---------|
| `protocol` | `ws` |
| `host` | `localhost` |
| `port` | `9000` |
| `authType` | `none` (`basic` and `bearer` also work, with `username` and `password`, or `token`) |
| `tlsVerify` | `true` |
| `tlsCa` | not set |
| `external.protocol`, `external.host`, `external.port` | not set. Override the settings above for devices outside your network, for example a public host name with TLS |

Change the default `admin` password of the shared server before you use it.

## Docker

Prerequisites:

1. Wildcard DNS for `*.ts.<domain>` pointing at the Docker host, where `<domain>` is the `DOMAIN` of your install. Each team server is published as `<team hash id, lowercase>.ts.<domain>`.
2. `vm.max_map_count=1048576` on the host, for example in `/etc/sysctl.d`. QuestDB needs it.
3. Enough memory on the host for every team's server. Each server is limited to 2 GB of memory by default.
4. A certificate for each team host name if you want `wss`. nginx-proxy gets them from Let's Encrypt when `TLS_ENABLED` is on.

The [FlowFuse Docker Compose](https://github.com/FlowFuse/docker-compose) project has the settings configured. Turn it on in `.env` and start the stack with the `timeseries` profile:

```bash
TIMESERIES_ENABLED=true
```

```bash
docker compose -p flowfuse --profile timeseries up -d
```

The variables are:

| Variable | Default | Description |
|----------|---------|-------------|
| `TIMESERIES_ENABLED` | `false` | Turns the feature on |
| `TIMESERIES_IMAGE` | `questdb/questdb:10.2.0` | QuestDB image for new servers |

With TLS on (`TLS_ENABLED`), team host names are served over HTTPS with certificates from the nginx-proxy companion and clients connect over `wss`. Without TLS, they connect over `ws` on port 80.

The driver sets `VIRTUAL_HOST`, `VIRTUAL_PORT` and `LETSENCRYPT_HOST` on each server's container, and nginx-proxy does the rest. It passes WebSocket upgrades by default, so no per-host configuration is written. The driver does not write any files.

## Kubernetes

QuestDB servers run in their own namespace, `flowfuse-timeseries` by default, never in the platform's namespace and not with the hosted instances. They are exposed through Traefik, the same ingress controller the platform uses.

Prerequisites:

1. A StorageClass backed by block storage, such as EBS. QuestDB does not support NFS or EFS. Use `forge.timeseries.storageClass`, .
2. `vm.max_map_count=1048576` on every node that runs QuestDB. It is a node setting and cannot be set from a pod. Set it in the node image or launch template, or with a privileged DaemonSet. Use `forge.timeseries.nodeSelector` and `tolerations` to keep QuestDB on nodes that have it.
3. Wildcard DNS for `*.<domain>` pointing at your ingress controller, where `<domain>` is `forge.timeseries.domain` (by default `ts.<forge.domain>`), and a wildcard certificate for it. Put the certificate in a Secret in the time-series namespace and name it in `forge.timeseries.tlsSecretName`. Traefik passes WebSocket upgrades without extra settings.

Enable the feature in your Helm values:

```yaml
forge:
  timeseries:
    enabled: true
    storageClass: gp3
    tlsSecretName: ts-wildcard-tls
```

The chart creates the namespace (when `forge.timeseries.createNamespace` is true), a Role and RoleBinding that let the platform manage the servers in it, and renders the platform settings into the top-level `timeseries` block and the Kubernetes settings into `driver.options.timeseries`. With `forge.timeseries.shared` set, it renders neither the namespace nor the Role. Every value is listed in the [Helm chart README](https://github.com/FlowFuse/helm/blob/main/helm/flowfuse/README.md).

Each server has an Ingress that routes every path of its host to the Service. Instances and devices both connect through the public host name, so there is no NetworkPolicy and no namespace setting for the platform, the instances or the ingress controller. The per-team credentials are the boundary. The platform itself uses the in-cluster Service address, `http://ts-<team hash id>.<namespace>.svc:9000`, to wait for readiness.

If you run the platform on Kubernetes without the Helm chart, the platform's service account needs create, get, list, update and delete on Deployments, Services, Secrets, PersistentVolumeClaims and Ingresses in the time-series namespace, read access to Pods.

## Upgrading the QuestDB image

Changing `timeseries.image` only affects servers created afterwards. Existing servers stay on the image they have, so one platform release never restarts every team's server. Platform administrators move a server with the upgrade endpoint:

```bash
curl -X POST https://forge.example.com/api/v1/teams/<team id>/timeseries/<id>/upgrade \
     -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" \
     -d '{ "image": "questdb/questdb:10.2.1" }'
```

If `image` is left out, the configured image is used. The response is `202`. The server restarts on the same data, so it is offline for a short time.

QuestDB data written by one major version cannot always be read by an older one. FlowFuse compares the major version in the image tags, for example `10` in `questdb/questdb:10.2.0`. If the major version differs, or either tag has no version in it, such as `latest`, the request is refused with `409 major_upgrade`. Take a [backup](#backups) first, then repeat the request with `"force": true`.

## Backups

Backing up the data is the operator's responsibility, for example by snapshotting each team's volume with your platform's own tooling.

## Monitoring

1. Every QuestDB pod is annotated for Prometheus to scrape port 9003 at `/metrics`. QuestDB's metrics are on, and the port needs no password and is not published by the Ingress. Docker servers have metrics on, but nothing scrapes them for you.
2. Alert on pod readiness, restarts and memory near the limit.
3. Alert on disk use, as described next. QuestDB's health port does not show a full disk.

## When the disk is full

QuestDB does not become unhealthy when its volume fills. Reads keep working, `/ping` and the health port on 9003 keep answering as healthy, and the probes keep passing, so Kubernetes and Docker do not restart the server and the platform keeps showing the database as `ready`. What happens instead:

1. Writes fail with an `errno: 28 No space left` error. When the write is rejected while it arrives, the client retries about 8 times and then raises a terminal error. Rows it never received were not acknowledged.
2. If the failure happens while QuestDB applies its write-ahead log, it suspends the table. Rows it already acknowledged stay in the log, and are not visible to queries until the table is resumed. Nothing detects this except looking at `wal_tables()` and the logs. `flush()` is not an acknowledgement, only `flushAndWait()` is.
3. If the disk fills while writes are arriving, QuestDB sometimes crashes (3 of 5 test runs). The container is then restarted by the platform's normal restart policy. A restart does not fix a full disk: the table is suspended again while QuestDB replays its log.
4. Creating tables fails. Queries keep working.

So watch the volume, not the probes:

1. On Kubernetes, alert at 80% and 90% on `kubelet_volume_stats_used_bytes` against `kubelet_volume_stats_capacity_bytes` for the `ts-<team hash id>` volume claims.
2. On Docker, watch the free space of the host filesystem that holds Docker's volumes.
3. Look for suspended tables. Run this in the QuestDB web console at the team's host name, or over REST:

    ```sql
    SELECT * FROM wal_tables() WHERE suspended;
    ```

    Open `https://<team hash id, lowercase>.<domain>` and sign in, or call `/exec` there with basic auth. The user name is `t_<team hash id, lowercase>`. A platform administrator can read the password from the team's database with `GET /api/v1/teams/<team id>/timeseries/<id>`.

An empty QuestDB server already uses roughly 280 MB, and every table being written reserves about 16 MiB per column, so pick storage well above that (see [Capacity and limits](#capacity-and-limits)).

Prevention is easier than recovery: ask teams to set a [TTL](../user/timeseries.md#keeping-the-disk-from-filling) on their tables.

### Recovery

1. Free space first. Do one or more of:
    1. Drop old partitions or tables: `ALTER TABLE <table> DROP PARTITION WHERE <timestamp column> < dateadd('d', -30, now())` or `DROP TABLE <table>`. This works on a table that is not suspended, even with no free space left.
    2. On Kubernetes, grow the volume by hand. This needs a StorageClass that allows expansion.
2. Make sure there is enough free space for the next step. Resuming a table needs scratch space of the same order as the largest partitions it has to merge. A table that is nearly full will suspend again if there is too little.
3. Resume every suspended table. `RESUME WAL` returns OK but does nothing while the disk is still full, so free the space first:

    ```sql
    ALTER TABLE <table> RESUME WAL;
    ```

4. Check that `SELECT * FROM wal_tables() WHERE suspended` returns no rows, and that writes work again.

Restarting the server does not resume tables. Setting a TTL on a suspended table only queues the change until the table is resumed, so it cannot rescue a full volume by itself. No acknowledged rows were lost in testing. They became visible once the table resumed.

## Capacity and limits

These numbers come from load tests of QuestDB 10.2.0 over QWP on a single small server (1 CPU and 2 GiB, or 0.5 CPU and 1 GiB), run on a laptop. Treat the ratios and limits as reliable and the absolute timings as indicative.

### Throughput and storage

1. A small server accepts far more than a typical team sends: 10,000 rows/s used about 40 to 75% of one CPU, and the ceiling was about 0.9M rows/s per client process.
2. Disk use is about 55 bytes per row for a seven column table, so 1,000 rows/s is about 200 MB an hour and 4.7 GB a day. An empty server already uses about 280 MB.
3. Tables created over QWP are partitioned by day with the write-ahead log on. A year of daily partitions (366) costs nothing measurable for `count()`.
4. Space is reclaimed per partition. `DROP PARTITION` and `SET TTL` free it within seconds, and a TTL cannot remove the current day.
5. Every table that is being written holds about 16 MiB of disk per column until its writer closes, so a 4 column table reserves about 85 MiB and a 1,000 column table about 17 GB. Size the volume for active tables times columns, and keep wide and many-table schemas off small volumes.

### Memory

1. The QuestDB JVM runs with no `-Xmx`, so its heap is 25% of the container memory: 455 MiB on 2 GiB and 228 MiB on 1 GiB. The heap runs out well before the 80% RSS limit does.
2. Running out of heap does not stop the process. The server wedges, answering `500 Java heap space` through the ingress as `502` or `503`, while the container keeps passing its probes. Restart it by hand.
3. Memory use depends on table count and query shape more than on ingest rate. An idle server holds 400 to 550 MB, and 10,000 rows/s holds 700 to 800 MB.
4. A query that groups over millions of keys, or sorts a large table without a limit, can get the container killed by the kernel (`OOMKilled`, exit 137) even though QuestDB's own limit has not fired. The server comes back by itself in 3 to 10 s without losing data.

### Tables, columns and symbols

1. Tables are limited by heap, about 0.13 MiB of heap and 0.7 MiB of RSS per active table. The server wedged at about 700 to 1,300 tables on 1 GiB and about 2,150 on 2 GiB. Stay below 500 tables on 1 GiB and 1,000 on 2 GiB.
2. Restarts replay every table, taking 12 s with 700 tables and 36 to 67 s with 1,250. The 2 minute startup limit becomes the next limit after about 1,250 tables.
3. Wide tables ingest at roughly 1M values per second, so rows/s falls with the column count (178k rows/s at 10 columns, 33k at 200, 5k at 1,000). Reading one column stays under 5 ms at any width. The client allows at most 2,048 columns per table.
4. Symbols are the right type up to about 1M distinct values on 2 GiB and about 10k to 100k on 1 GiB. A point lookup on a symbol took 5 ms against 102 ms on a varchar at 1M values. Above that, use varchar. A full `GROUP BY` over millions of keys kills a 2 GiB server whatever the type.
5. A client connection accepts at most 2,000,000 distinct symbols.

### Connections

1. A server accepts about 256 HTTP and WebSocket connections by default (`http.net.connection.limit`). The ingress answers `502` or `503` on the upgrade past that.
2. Raising it is not enough. Ingest connections each hold a write-ahead log writer, and the pool allows about 320 (`cairo.wal.writer.pool.max.segments`, default 10 segments of 32). Past it writers get `table busy [reason=pool size exceeded]`, and 35 to 60% of the rows a client believed it had sent were lost. Setting the key to 40 ran 500 connections cleanly.
3. QuestDB counts about 2 MB per connection against its 80% RSS limit, which is about 280 connections on 1 GiB, 700 on 2 GiB and 1,500 on 4 GiB. Physical memory per connection was about 0.6 MB.
4. Share one connection per Node-RED instance. A fleet of devices that each connect directly hits these limits.

### Message and query limits

1. One row or frame larger than 2,097,138 bytes (about 2 MiB) is rejected at `flush()` and can never succeed. A flush of any number of smaller rows works, and 1M rows (95 MiB) in one flush was fine.
2. Queries are limited by CPU. Throughput stays flat at 0.3 to 0.9 heavy scans per second while latency grows with the number of clients. At 64 concurrent heavy queries on one server every query reaches the 60 s query timeout, and the server recovers afterwards.
3. Queries do not slow ingest: 64 heavy queries on 0.5 CPU left 10,000 rows/s untouched. A slow client reading a large result does not affect the server.
4. Scan queries scale with rows. Full-range aggregates took 3 s at 197M rows with one client and 14 to 18 s with four. `count()`, `latest on` and point lookups stayed under 30 ms.
5. Out-of-order timestamps and deduplication cost memory and CPU at apply time and not ingest rate. A year of random timestamps used a whole core and 1.1 GB for a few seconds, and deduplication on `(timestamp, key)` had no measurable cost.

### Timeouts through the ingress

1. nginx-proxy closes an idle WebSocket after 60 s and Traefik's path after 300 s, both with code 1006. The Node client reconnects within about 2 s and loses no rows, but every reconnect is a new connection, so many idle connections cause constant churn.
2. For nginx-proxy add `proxy_read_timeout 3600s;` and `proxy_send_timeout 3600s;` for the time-series hosts. Alternatively send a WebSocket ping every 30 s or less. 55 s was unreliable and 150 s did not help.
3. A server that is paused or unreachable without refusing connections is noticed by the client only after about 3 minutes. A server that is scaled down or crashed is noticed at once.

### Crashes, outages and recovery

1. A crash (`kill -9`) under 10,000 rows/s lost no rows and corrupted nothing in 10 of 10 runs. The outage was 3 to 5 s on Docker. On Kubernetes it was 9 s for the first crash and grew with kubelet's crash loop back-off to 20, 31, 55 and 95 s for crashes within minutes of each other.
2. Recovery is fast with data: 3 to 7 s to accept queries with 57M to 187M rows, 7 s to Ready on Kubernetes with 65M rows.
3. The client never lost a row across outages of 30 s, 2 min and 10 min, and it buffers up to 128 MiB in memory. It delivers at least once, so a reconnect can write rows twice (up to 166,000 in one run). Enable deduplication on tables where this matters: `ALTER TABLE <table> DEDUP ENABLE UPSERT KEYS(timestamp, <key columns>)`.
4. `flush()` returning means the rows were queued locally. `flushAndWait()` returning `true` means the server acknowledged them, and `false` means they are pending, not lost.
5. A Node-RED restart during an outage loses the in-memory buffer. The client can journal to disk with `sf_dir=<path>` and `initial_connect_retry=async`, which replayed 11,800 of 11,800 rows after the producer was killed.

### Checkpoints and snapshots

1. `CHECKPOINT CREATE` took 0.25 to 1.4 s under 10,000 rows/s with four query clients and stalled neither ingest nor queries.
2. A second `CREATE` before a `RELEASE` returns `400 Waiting for CHECKPOINT RELEASE to be called`. `CHECKPOINT RELEASE` can be repeated safely. Not releasing did not block writes or roll data back in 3 minutes.
3. Safe volume snapshot procedure: run `CHECKPOINT CREATE`, take the volume snapshot, then run `CHECKPOINT RELEASE`, always, even if the snapshot failed. Alert if a checkpoint stays open for more than a few minutes.

### Health checks

1. The default probes only test that the health port answers, so a wedged or hung server stays `ready`. Probe `/exec?query=select 1` with the team's credentials instead.
2. Kubernetes: the 2 minute startup probe is long enough. The liveness probe timeout of 1 s is too tight under node pressure and restarted healthy servers, so use `timeoutSeconds: 5` and `failureThreshold: 6`.
3. Docker restarts a container only when its process exits, never because the health check says `unhealthy`.
4. On Kubernetes a Pending or crash looping server can show as `starting` indefinitely, because the Deployment still counts as rolling out. Check the pod: `kubectl describe pod` shows `CrashLoopBackOff`, `OOMKilled` or `Unschedulable`.
5. Prometheus metrics on port 9003 that map to alerts: `questdb_memory_jvm_free` and `questdb_memory_rss` (memory), `questdb_http_connections`, `questdb_suspended_tables`, `questdb_unhandled_errors_total`, and `questdb_wal_apply_seq_txn` minus `questdb_wal_apply_writer_txn` (pending transactions). There is no metric for free disk space or for write-ahead log writer pool exhaustion.
6. Give the ingress a memory request equal to its limit. A BestEffort ingress pod is the first one the kernel kills under node memory pressure, and a restart drops every team's connections.

## Orphan servers

If a server's container or Kubernetes objects exist but the platform has no database for them, for example after a database restore, the platform logs a warning at startup, `Timeseries server <team hash id> has no database row, leaving it in place`. It never deletes them, because their volume may hold a team's data. Remove them by hand once you have checked.

At startup the platform also finishes work a previous run left half done. A server stuck in `provisioning` is created again, one stuck in `deleting` is deleted again, and a `ready` server whose container or Deployment has gone is created again.

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Requests to `/api/v1/teams/<team id>/timeseries` return `404` | The feature is off in `flowforge.yml`, or the team's type does not include the Time-Series Database feature |
| `not_supported` when creating a managed server | The container driver does not support managed servers. Use a driver version with the time-series API |
| A database is `error` | `stateDetail` has the reason. Common ones: the image cannot be pulled, the volume did not bind (wrong or missing StorageClass), the server did not become ready in time, or the server did not become ready. The platform log has the details. Delete the database and create it again |
| Docker driver fails with `Unable to find the flowforge Docker network` | Set `driver.options.timeseries.network` |
| QuestDB fails to start or keeps crashing | `vm.max_map_count` is too low on the node or host |
| Instances or devices cannot connect | The host name does not resolve to your ingress or nginx-proxy, or the certificate is not valid for it |
| A team cannot be deleted | It still owns a managed database. Delete the database first |
| A suspended server will not resume | See the reasons in [Suspended databases](../user/timeseries.md#suspended-databases). A trial-ended server needs the owner to call the resume endpoint |
| Writes fail with `No space left` | See [When the disk is full](#when-the-disk-is-full) |
