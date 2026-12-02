---
navTitle: Time-series databases
meta:
   description: Enable per-team QuestDB time-series databases on a self-hosted FlowFuse platform with Docker or Kubernetes. Configure the container driver, external servers and disk-full recovery.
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
5. Team owners can instead connect a QuestDB server that they run. FlowFuse stores the details and never touches that server.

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
  external:
    enabled: true
    allowPrivateNetworks: false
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
| `timeseries.external.enabled` | `true` | Let team owners connect their own server |
| `timeseries.external.allowPrivateNetworks` | `false` | Let the connection check reach private addresses, below |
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

`timeseries.shared` holds one server that every team without a database of their own uses. It is for self-hosted installs that run a QuestDB server already. There is no isolation between teams, because every team receives the same credentials. A team owner can still connect an external server, which takes precedence over the shared one.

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

## External servers

Team owners can connect a QuestDB server that FlowFuse does not manage. When they save one, the platform connects to the host they typed in, to check it works: `GET /ping`, then a QWP `select 1`. That is a request made by the platform on a user's behalf, so by default it is restricted.

With `timeseries.external.allowPrivateNetworks` off, the connection check refuses any host that resolves to a loopback, private (RFC 1918), link-local (including the cloud metadata address), CGNAT, multicast or reserved address, or an IPv6 unique-local, link-local or IPv4-mapped address. The check connects to the address it verified, so a changing DNS answer cannot redirect it. Without this, anyone who can create a team could use the check to probe your internal network, which is a server-side request forgery risk.

Turn `allowPrivateNetworks` on only for a self-hosted platform where external servers sit on a private network and every team owner is trusted. On Docker Compose set `TIMESERIES_ALLOW_PRIVATE_NETWORKS=true`. In Helm set `forge.timeseries.external.allowPrivateNetworks`. Leave it off on any platform where teams belong to different customers.

To stop teams connecting their own servers, set `timeseries.external.enabled` to `false`.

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
| `TIMESERIES_ALLOW_PRIVATE_NETWORKS` | `false` | See [External servers](#external-servers) |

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

1. Writes fail with an `errno: 28 No space left` error. A few very small writes can still be accepted for a while.
2. QuestDB suspends the table whose write-ahead log it could not apply. Rows it already acknowledged stay in the log, and are not visible to queries until the table is resumed. Nothing detects this except looking at `wal_tables()` and the logs.
3. If the disk fills while writes are arriving, QuestDB occasionally crashes. The container is then restarted by the platform's normal restart policy. A restart does not fix a full disk: the table is suspended again while QuestDB replays its log.
4. Creating tables fails. Queries keep working.

So watch the volume, not the probes:

1. On Kubernetes, alert at 80% and 90% on `kubelet_volume_stats_used_bytes` against `kubelet_volume_stats_capacity_bytes` for the `ts-<team hash id>` volume claims.
2. On Docker, watch the free space of the host filesystem that holds Docker's volumes.
3. Look for suspended tables. Run this in the QuestDB web console at the team's host name, or over REST:

    ```sql
    SELECT * FROM wal_tables() WHERE suspended;
    ```

    Open `https://<team hash id, lowercase>.<domain>` and sign in, or call `/exec` there with basic auth. The user name is `t_<team hash id, lowercase>`. A platform administrator can read the password from the team's database with `GET /api/v1/teams/<team id>/timeseries/<id>`.

An empty QuestDB server already uses roughly 200 MB, so pick storage well above that.

Prevention is easier than recovery: ask teams to set a [TTL](../user/timeseries.md#keeping-the-disk-from-filling) on their tables.

### Recovery

1. Free space first. Do one or more of:
    1. Drop old partitions or tables: `ALTER TABLE <table> DROP PARTITION WHERE <timestamp column> < dateadd('d', -30, now())` or `DROP TABLE <table>`. This works on a table that is not suspended, even with no free space left.
    2. On Kubernetes, grow the volume by hand. This needs a StorageClass that allows expansion.
2. Make sure there is enough free space for the next step. Resuming a table needs scratch space of the same order as the largest partitions it has to merge. A table that is nearly full will suspend again if there is too little.
3. Resume every suspended table:

    ```sql
    ALTER TABLE <table> RESUME WAL;
    ```

4. Check that `SELECT * FROM wal_tables() WHERE suspended` returns no rows, and that writes work again.

Restarting the server does not resume tables. Setting a TTL on a suspended table only queues the change until the table is resumed, so it cannot rescue a full volume by itself. No acknowledged rows were lost in testing. They became visible once the table resumed.

## Orphan servers

If a server's container or Kubernetes objects exist but the platform has no database for them, for example after a database restore, the platform logs a warning at startup, `Timeseries server <team hash id> has no database row, leaving it in place`. It never deletes them, because their volume may hold a team's data. Remove them by hand once you have checked.

At startup the platform also finishes work a previous run left half done. A server stuck in `provisioning` is created again, one stuck in `deleting` is deleted again, and a `ready` server whose container or Deployment has gone is created again.

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Requests to `/api/v1/teams/<team id>/timeseries` return `404` | The feature is off in `flowforge.yml`, or the team's type does not include the Time-Series Database feature |
| `not_supported` when creating a managed server | The container driver does not support managed servers. Use a driver version with the time-series API, or connect an external server |
| A database is `error` | `stateDetail` has the reason. Common ones: the image cannot be pulled, the volume did not bind (wrong or missing StorageClass), the server did not become ready in time, or the server did not become ready. The platform log has the details. Delete the database and create it again |
| Docker driver fails with `Unable to find the flowforge Docker network` | Set `driver.options.timeseries.network` |
| QuestDB fails to start or keeps crashing | `vm.max_map_count` is too low on the node or host |
| Instances or devices cannot connect | The host name does not resolve to your ingress or nginx-proxy, or the certificate is not valid for it |
| The connection check says `private_address_not_allowed` | The external server is on a private address. See [External servers](#external-servers) |
| A team cannot be deleted | It still owns a managed database. Delete the database first |
| A suspended server will not resume | See the reasons in [Suspended databases](../user/timeseries.md#suspended-databases). A trial-ended server needs the owner to call the resume endpoint |
| Writes fail with `No space left` | See [When the disk is full](#when-the-disk-is-full) |
