---
navTitle: Time-series databases
meta:
   description: Enable per-team QuestDB time-series databases on a self-hosted FlowFuse platform with Docker or Kubernetes. Configure the container driver, external servers, backups and disk-full recovery.
   tags:
      - timeseries
      - questdb
      - docker
      - kubernetes
      - backup
---

# Time-series databases

::warning
This feature is in development and requires an Enterprise licence.
::

FlowFuse can give each team its own [QuestDB](https://questdb.io/) server for time-series data. Node-RED instances and devices in the team find it automatically. See [Time-Series Database](../user/timeseries.md) for what team members see.

This page is for the platform administrator. It covers enabling the feature, every setting, the prerequisites for Docker and Kubernetes, upgrades, backups and what to do when a disk fills up.

## How it works

Everything uses the QuestDB Wire Protocol (QWP), which needs QuestDB 10.0 or later. QWP is a WebSocket on QuestDB's HTTP port: `/write/v4` ingests rows and `/read/v1` runs SQL queries. Each team has one HTTPS (`wss`) or HTTP (`ws`) endpoint for both, authenticated with HTTP basic auth.

1. A team owner asks for a database through the API. FlowFuse asks the container driver to create one QuestDB server for that team, with a volume of its own and a generated user name and password.
2. Hosted instances reach the server on the platform's internal network.
3. Devices connect to a public host name, `<random name>.<domain>`, which only lets `/ping`, `/write/v4` and `/read/v1` through. Everything else, including the REST API, the web console and ILP over HTTP, answers `404`.
4. Team owners can instead connect a QuestDB server that they run. FlowFuse stores the details and never touches that server.

The container driver creates and manages the servers, the same driver that runs the hosted instances (`@flowfuse/driver-docker` or `@flowfuse/driver-kubernetes`). There is no separate time-series driver. The feature offers managed servers when the driver supports them. The platform-wide settings are in the `timeseries` section of `flowforge.yml` and the driver's settings are in `driver.options.timeseries`.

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
  defaultTier: small
  tiers:
    small:
      cpu: 0.5
      memory: 2Gi
      storage: 20Gi
    medium:
      cpu: 2
      memory: 8Gi
      storage: 100Gi
  snapshots:
    enabled: false
    retention:
      daily: 7
      weekly: 4
  external:
    enabled: true
    allowPrivateNetworks: false
driver:
  type: kubernetes
  options:
    timeseries:
      namespace: flowfuse-timeseries
      domain: ts.example.com
```

On Docker Compose and Helm, the platform's own configuration file is generated from variables or chart values, so you rarely edit this by hand. See the sections for [Docker](#docker) and [Kubernetes](#kubernetes).

### Platform settings

| Key | Default | Description |
|-----|---------|-------------|
| `timeseries.enabled` | `false` | Turns the feature on |
| `timeseries.image` | `questdb/questdb:10.2.0` | QuestDB image for new servers. It must be QuestDB 10.0 or later |
| `timeseries.tiers` | none | The sizes a team can pick, keyed by name. Each has `cpu` in cores, and `memory` and `storage` as Kubernetes quantities such as `2Gi` and `20Gi`. Without tiers no managed server can be created |
| `timeseries.defaultTier` | the first tier | Tier used when the team does not choose one |
| `timeseries.snapshots.enabled` | `false` | Take nightly volume snapshots, see [Backups](#backups) |
| `timeseries.snapshots.retention.daily` | `7` | Newest snapshots to keep |
| `timeseries.snapshots.retention.weekly` | `4` | Weeks to keep one older snapshot for |
| `timeseries.external.enabled` | `true` | Let team owners connect their own server |
| `timeseries.external.allowPrivateNetworks` | `false` | Let the connection check reach private addresses, below |
| `timeseries.shared` | not set | One server shared by every team, below |

Docker accepts memory as `2Gi` and converts it. A Docker server's disk is the host's disk, so `storage` is ignored there.

### Driver settings

The driver reads its own settings from `driver.options.timeseries`.

| Key | Docker | Kubernetes | Description |
|-----|--------|------------|-------------|
| `domain` | Yes | Yes | Parent domain for the public host names. A team's server is `<random name>.<domain>`. Docker Compose sets `ts.<DOMAIN>` and the Helm chart defaults to `ts.<forge.domain>` |
| `network` | Yes | | Compose network the servers join. By default the network labelled `com.docker.compose.network=flowforge` is used |
| `letsencrypt` | Yes | | Ask the nginx-proxy companion for a certificate for each team host name |
| `tls` | Yes | | Whether team host names are served over HTTPS. Decides whether devices are given `wss` or `ws`. Defaults to the value of `letsencrypt` |
| `vhostDir` | Yes | | nginx-proxy's `vhost.d` directory, shared with the platform container, where the per-team path restrictions are written |
| `externalPort` | Yes | | Port devices connect to when nginx-proxy is published on a port other than 80 or 443. Defaults to 443 with TLS, otherwise 80 |
| `namespace` | | Yes | Namespace for the servers. Defaults to `flowfuse-timeseries` and must not be the platform's own namespace |
| `storageClass` | | Yes | StorageClass for each team's volume. Defaults to the cluster default |
| `snapshotClass` | | Yes | VolumeSnapshotClass for the snapshots. Defaults to the cluster default |
| `ingressClass` | | Yes | Ingress class for the team host names. The Helm value is `forge.timeseries.ingressClassName` |
| `ingressAnnotations` | | Yes | Annotations added to each team's Ingress |
| `tlsSecretName` | | Yes | TLS Secret for the team host names, typically a wildcard certificate for `*.<domain>` |
| `nodeSelector`, `tolerations` | | Yes | Scheduling for the QuestDB pods |
| `instanceNamespace` | | Yes | Namespace the hosted instances run in. The NetworkPolicy admits it. Defaults to the driver's `projectNamespace` |
| `forgeNamespace` | | Yes | Namespace the platform runs in. The NetworkPolicy admits it so the platform can run `CHECKPOINT` and `/ping`. Defaults to the namespace the platform runs in |
| `ingressNamespace` | | Yes | Namespace of the ingress controller, which the NetworkPolicy admits |

A server's host name and external port are recorded when it is created, so changing `domain`, `tls` or `externalPort` only affects servers created afterwards. Existing servers keep their address, the same way hosted instances keep the URL they were created with.

Devices are always given `wss` on port 443 on Kubernetes, so the Ingress must terminate TLS.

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

1. Wildcard DNS for `*.ts.<domain>` pointing at the Docker host, where `<domain>` is the `DOMAIN` of your install. Each team server is published as `<random name>.ts.<domain>`.
2. `vm.max_map_count=1048576` on the host, for example in `/etc/sysctl.d`. QuestDB needs it.
3. Enough memory on the host for every team's server. The default small tier is limited to 2 GB of memory.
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

With TLS on (`TLS_ENABLED`), team host names are served over HTTPS with certificates from the nginx-proxy companion and devices connect over `wss`. Without TLS, devices connect over `ws` on port 80.

nginx-proxy does not support per-path routing from environment variables, so the driver writes one file per team into the shared `vhost.d` volume. It forwards the WebSocket upgrade headers for `/write/v4` and `/read/v1`, and answers `404` for everything except those and `/ping`.

## Kubernetes

QuestDB servers run in their own namespace, `flowfuse-timeseries` by default, never in the platform's namespace and not with the hosted instances.

Prerequisites:

1. A StorageClass backed by block storage, such as EBS. QuestDB does not support NFS or EFS. Use `forge.timeseries.storageClass`, and a class with `allowVolumeExpansion: true` if teams will resize to bigger disks.
2. `vm.max_map_count=1048576` on every node that runs QuestDB. It is a node setting and cannot be set from a pod. Set it in the node image or launch template, or with a privileged DaemonSet. Use `forge.timeseries.nodeSelector` and `tolerations` to keep QuestDB on nodes that have it.
3. Wildcard DNS for `*.<domain>` pointing at your ingress controller, where `<domain>` is `forge.timeseries.domain` (by default `ts.<forge.domain>`), and a wildcard certificate for it. Put the certificate in a Secret in the time-series namespace and name it in `forge.timeseries.tlsSecretName`.
4. The namespace of your ingress controller, in `forge.timeseries.ingressNamespace` (the driver defaults to `ingress-nginx`). The NetworkPolicy admits the ingress controller from that namespace only. The ingress controller must pass WebSocket upgrades and allow long read timeouts for the team host names.
5. For backups, a CSI driver with snapshot support and a VolumeSnapshotClass. See [Backups](#backups).

Enable the feature in your Helm values:

```yaml
forge:
  timeseries:
    enabled: true
    storageClass: gp3
    tlsSecretName: ts-wildcard-tls
```

The chart creates the namespace (when `forge.timeseries.createNamespace` is true), a Role and RoleBinding that let the platform manage the servers in it, and renders the platform settings into the top-level `timeseries` block and the Kubernetes settings into `driver.options.timeseries`. With `forge.timeseries.shared` set, it renders neither the namespace nor the Role. Every value is listed in the [Helm chart README](https://github.com/FlowFuse/helm/blob/main/helm/flowfuse/README.md).

The NetworkPolicy denies all other traffic to QuestDB pods. It admits the hosted instances' namespace, the platform's namespace and the ingress controller's namespace. The policy only takes effect if your cluster's network plugin enforces NetworkPolicy. Any instance can reach any team's server inside the cluster, so the per-team credentials are the boundary there. Hosted instances reach a server at `<service>.<namespace>.svc:9000`, since they run in another namespace.

If you run the platform on Kubernetes without the Helm chart, the platform's service account needs create, get, list, update and delete on Deployments, Services, Secrets, PersistentVolumeClaims, Ingresses and NetworkPolicies in the time-series namespace, read access to Pods, and the VolumeSnapshot permissions if you use backups.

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

QuestDB's open source edition has no built-in backup. FlowFuse uses QuestDB's checkpoint feature to make a volume consistent, and takes a snapshot of the volume while the checkpoint is held. `CHECKPOINT CREATE` and `CHECKPOINT RELEASE` run over the server's REST API on its internal address.

### Kubernetes: nightly snapshots

When snapshots are enabled, a housekeeping task runs once a night, at a random time between 01:00 and 03:59 server time. For each ready managed server the driver:

1. Runs `CHECKPOINT CREATE` on the server.
2. Creates a VolumeSnapshot of the team's volume, named `ts-<random name>-<yyyymmddhhmmss>` in UTC, in the time-series namespace.
3. Waits until the snapshot has been taken, or has failed.
4. Runs `CHECKPOINT RELEASE`. It always does, even when the snapshot failed.

The platform then deletes old snapshots. Retention keeps the newest 7 snapshots, plus the newest snapshot from each of the 4 most recent weeks among the older ones. One team failing does not stop the others, and failures are logged. Suspended servers are not snapshotted.

To turn it on, you need a CSI driver that supports snapshots, with the snapshot controller installed, and a VolumeSnapshotClass:

```yaml
forge:
  timeseries:
    snapshots:
      enabled: true
      volumeSnapshotClass: csi-snapshots
```

This adds the VolumeSnapshot permissions to the platform's Role. If `volumeSnapshotClass` is empty, the cluster's default class is used.

The snapshots stay in your storage system. Whether they survive losing the volume's availability zone or the whole storage system depends on your CSI driver.

### Kubernetes: restore runbook

::warning
These steps have not yet been tested end to end on a real CSI driver. The nightly snapshot task has been checked up to the point where the cluster takes the snapshot, and a restore has not. Rehearse it on a test team before you rely on it.
::

Restoring is an administrator task. The snapshot must come from the same QuestDB major version as the server that will use it.

1. Find the team's server and its snapshots. `<namespace>` is the timeseries namespace, `flowfuse-timeseries` by default.

    ```bash
    kubectl get deployment -n <namespace> -l flowfuse.com/team=<team id>
    kubectl get volumesnapshot -n <namespace> -l flowfuse.com/timeseries=<random name>
    ```

    The Deployment is named `ts-<random name>`.

2. Create a volume from the snapshot you want. Use the same StorageClass as the original volume, and a size at least as big as it.

    ```yaml
    apiVersion: v1
    kind: PersistentVolumeClaim
    metadata:
      name: ts-<random name>-restore
      namespace: <namespace>
    spec:
      accessModes: [ReadWriteOnce]
      storageClassName: <storage class>
      resources:
        requests:
          storage: 20Gi
      dataSource:
        apiGroup: snapshot.storage.k8s.io
        kind: VolumeSnapshot
        name: <snapshot name>
    ```

3. Stop QuestDB. Writes from instances and devices fail until it is back.

    ```bash
    kubectl scale deployment ts-<random name> -n <namespace> --replicas=0
    ```

4. Tell QuestDB to recover from the snapshot by creating an empty `_restore` file in the root of the new volume. QuestDB's user id is 10001. Run a short pod that mounts the new volume, wait for it to finish, then delete it.

    ```yaml
    apiVersion: v1
    kind: Pod
    metadata:
      name: ts-<random name>-restore-trigger
      namespace: <namespace>
    spec:
      restartPolicy: Never
      securityContext:
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 10001
      containers:
        - name: touch
          image: busybox:1.36
          command: ["touch", "/var/lib/questdb/_restore"]
          volumeMounts:
            - name: data
              mountPath: /var/lib/questdb
      volumes:
        - name: data
          persistentVolumeClaim:
            claimName: ts-<random name>-restore
    ```

5. Point the Deployment at the new volume. The data volume is the first entry in the pod's volumes.

    ```bash
    kubectl patch deployment ts-<random name> -n <namespace> --type json \
      -p '[{"op":"replace","path":"/spec/template/spec/volumes/0/persistentVolumeClaim/claimName","value":"ts-<random name>-restore"}]'
    ```

6. Start QuestDB again and wait for it.

    ```bash
    kubectl scale deployment ts-<random name> -n <namespace> --replicas=1
    kubectl rollout status deployment ts-<random name> -n <namespace>
    ```

7. Check the result. The pod's logs should show QuestDB recovering from the snapshot. Then open the QuestDB web console through `kubectl port-forward -n <namespace> svc/ts-<random name> 9000:9000`, sign in with the team's credentials, and check that your tables and recent rows are there, and that `SELECT * FROM wal_tables()` shows no suspended table.

8. Keep the old volume until you are sure of the result, then delete it.

After a restore, the platform still refers to the volume as `ts-<random name>`. Resizing the team's tier grows that old volume, and deleting the team's database removes only that old volume, so delete the `-restore` volume by hand when you remove the database. Moving the data back to a volume with the original name avoids this, at the cost of a second restore.

### Docker: host-level backup

The Docker driver has no scheduled backups. Back up the team's named volume, `ts-<random name>`, from the host. Find the random name in the team's container, `ts-<random name>`, and the credentials in its environment:

```bash
docker inspect ts-<random name> --format '{{range .Config.Env}}{{println .}}{{end}}' | grep QDB_HTTP
```

1. Hold a checkpoint, so the files on disk are consistent. QuestDB's image has no `curl`, so run it from another container on the same network:

    ```bash
    docker run --rm --network <compose network> curlimages/curl -s -G \
      -u '<user>:<password>' --data-urlencode 'query=CHECKPOINT CREATE' \
      http://ts-<random name>:9000/exec
    ```

2. Copy the volume while the checkpoint is held:

    ```bash
    docker run --rm -v ts-<random name>:/data:ro -v /path/to/backups:/backup alpine \
      tar czf /backup/ts-<random name>-$(date +%Y%m%d).tgz -C /data .
    ```

3. Release the checkpoint, even if the copy failed. Only one checkpoint can exist at a time.

    ```bash
    docker run --rm --network <compose network> curlimages/curl -s -G \
      -u '<user>:<password>' --data-urlencode 'query=CHECKPOINT RELEASE' \
      http://ts-<random name>:9000/exec
    ```

These steps follow QuestDB's documentation and have not been tested as a complete procedure with FlowFuse. To restore, stop the container, replace the contents of the volume with the backup, create an empty `_restore` file in the root of the volume, and start the container. The backup and the server must use the same QuestDB major version.

## Monitoring

1. Every QuestDB pod is annotated for Prometheus to scrape port 9003 at `/metrics`. QuestDB's metrics are on, and the port needs no password, which is why only the namespaces named in the NetworkPolicy can reach it. Docker servers have metrics on, but nothing scrapes them for you.
2. Alert on pod readiness, restarts and memory near the limit.
3. Alert on disk use, as described next. QuestDB's health port does not show a full disk.

## When the disk is full

QuestDB does not become unhealthy when its volume fills. Reads keep working, `/ping` and the health port on 9003 keep answering as healthy, and the probes keep passing, so Kubernetes and Docker do not restart the server and the platform keeps showing the database as `ready`. What happens instead:

1. Writes fail with an `errno: 28 No space left` error. A few very small writes can still be accepted for a while.
2. QuestDB suspends the table whose write-ahead log it could not apply. Rows it already acknowledged stay in the log, and are not visible to queries until the table is resumed. Nothing detects this except looking at `wal_tables()` and the logs.
3. If the disk fills while writes are arriving, QuestDB occasionally crashes. The container is then restarted by the platform's normal restart policy. A restart does not fix a full disk: the table is suspended again while QuestDB replays its log.
4. Creating tables fails. Queries keep working.

So watch the volume, not the probes:

1. On Kubernetes, alert at 80% and 90% on `kubelet_volume_stats_used_bytes` against `kubelet_volume_stats_capacity_bytes` for the `ts-<random name>` volume claims.
2. On Docker, watch the free space of the host filesystem that holds Docker's volumes.
3. Look for suspended tables. Run this in the QuestDB web console, which is not exposed outside the platform:

    ```sql
    SELECT * FROM wal_tables() WHERE suspended;
    ```

    For a server on Kubernetes, forward the Service to your machine with `kubectl port-forward -n <namespace> svc/ts-<random name> 9000:9000` and open `http://localhost:9000`. On Docker, use `docker run --rm --network <compose network> curlimages/curl` against `http://ts-<random name>:9000/exec` as in the [backup](#docker-host-level-backup) steps. The user name is `t_<random name>`. A platform administrator can read the password from the team's database with `GET /api/v1/teams/<team id>/timeseries/<id>`.

An empty QuestDB server already uses roughly 200 MB, so pick storage well above that.

Prevention is easier than recovery: ask teams to set a [TTL](../user/timeseries.md#keeping-the-disk-from-filling) on their tables.

### Recovery

1. Free space first. Do one or more of:
    1. Drop old partitions or tables: `ALTER TABLE <table> DROP PARTITION WHERE <timestamp column> < dateadd('d', -30, now())` or `DROP TABLE <table>`. This works on a table that is not suspended, even with no free space left.
    2. On Kubernetes, grow the volume by moving the team to a tier with a bigger disk. This needs a StorageClass that allows expansion.
2. Make sure there is enough free space for the next step. Resuming a table needs scratch space of the same order as the largest partitions it has to merge. A table that is nearly full will suspend again if there is too little.
3. Resume every suspended table:

    ```sql
    ALTER TABLE <table> RESUME WAL;
    ```

4. Check that `SELECT * FROM wal_tables() WHERE suspended` returns no rows, and that writes work again.

Restarting the server does not resume tables. Setting a TTL on a suspended table only queues the change until the table is resumed, so it cannot rescue a full volume by itself. No acknowledged rows were lost in testing. They became visible once the table resumed.

## Orphan servers

If a server's container or Kubernetes objects exist but the platform has no database for them, for example after a database restore, the platform logs a warning at startup, `Timeseries server <random name> has no database row, leaving it in place`. It never deletes them, because their volume may hold a team's data. Remove them by hand once you have checked.

At startup the platform also finishes work a previous run left half done. A server stuck in `provisioning` is created again, one stuck in `deleting` is deleted again, and a `ready` server whose container or Deployment has gone is created again.

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Requests to `/api/v1/teams/<team id>/timeseries` return `404` | The feature is off in `flowforge.yml`, or the team's type does not include the Time-Series Database feature |
| `not_supported` when creating a managed server | The container driver does not support managed servers. Use a driver version with the time-series API, or connect an external server |
| A database is `error` | `stateDetail` has the reason. Common ones: the image cannot be pulled, the volume did not bind (wrong or missing StorageClass), the server did not become ready in time, or a shrinking resize was refused. The platform log has the details. Delete the database and create it again |
| Docker driver fails with `Unable to find the flowforge Docker network` | Set `driver.options.timeseries.network` |
| QuestDB fails to start or keeps crashing | `vm.max_map_count` is too low on the node or host |
| Devices cannot connect | The host name does not resolve to your ingress or nginx-proxy, the certificate is not valid for it, or the proxy does not forward WebSocket upgrades |
| Devices get `404` | They are using a path other than `/ping`, `/write/v4` or `/read/v1` |
| The connection check says `private_address_not_allowed` | The external server is on a private address. See [External servers](#external-servers) |
| A team cannot be deleted | It still owns a managed database. Delete the database first |
| A suspended server will not resume | See the reasons in [Suspended databases](../user/timeseries.md#suspended-databases). A trial-ended server needs the owner to call the resume endpoint |
| Writes fail with `No space left` | See [When the disk is full](#when-the-disk-is-full) |
