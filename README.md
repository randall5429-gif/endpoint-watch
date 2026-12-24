# Endpoint Watch

Endpoint Watch is a Docker Compose project for monitoring HTTP services. The dashboard shows each endpoint’s status, response time, and last 24 checks. A named volume keeps the SQLite history when you replace the dashboard container.

## Start the dashboard

```sh
docker compose up --build --detach --wait
```

Open [localhost:8080](http://localhost:8080). The default configuration monitors the dashboard’s own health endpoint. Stop the stack with `docker compose down`. The history volume is retained.

## Try a container outage

```sh
docker compose -f compose.demo.yaml up --build --detach --wait
```

Open [localhost:8081](http://localhost:8081). This separate Compose project publishes the dashboard on loopback and reaches the demo targets by service name on its private network.

| From | To | Connection |
| --- | --- | --- |
| Browser | Dashboard container | HTTP on the published port `localhost:8081` |
| Dashboard | Demo targets container | HTTP to `demo-targets:8080` on the Compose network |
| Dashboard | SQLite history | The named `history` volume mounted at `/data` |

Stop and restart the target container to see the dashboard record an outage and recovery. It checks the targets every five seconds. The Background jobs endpoint deliberately returns HTTP 503.

```sh
docker compose -f compose.demo.yaml stop demo-targets
docker compose -f compose.demo.yaml start demo-targets
docker compose -f compose.demo.yaml logs --tail 50 dashboard
```

Wait for the dashboard to show the outage before restarting the targets. Clean up with `docker compose -f compose.demo.yaml down`.

## Screenshots

The demo shows two healthy endpoints and a background jobs endpoint returning HTTP 503.

![Endpoint Watch desktop dashboard showing endpoint status, response times, and recent check history](docs/dashboard-desktop.png)

<details>
<summary>Mobile screenshot</summary>

<img src="docs/dashboard-mobile.png" alt="Endpoint Watch mobile dashboard with status and check history stacked vertically" width="360">

</details>

## Monitor your own endpoints

Copy `.env.example` to `.env` and set `WATCH_TARGETS` to a JSON array of names and URLs reachable from inside the container. Replace the example URLs with your endpoints.

```dotenv
HOST_PORT=8080
CHECK_INTERVAL_SECONDS=15
WATCH_TARGETS='[{"name":"Main site","url":"https://example.com/"},{"name":"API","url":"https://api.example.com/health"}]'
```

Run `docker compose up --detach --wait` to apply the configuration. Each check sends a GET request with a five-second timeout. A 2xx response counts as up. For endpoints that redirect, configure the final destination URL.

## Operate the dashboard

- Docker calls `GET /healthz` to check the dashboard itself. An upstream outage appears in `GET /api/status` and the dashboard. A history write failure makes `/healthz` return HTTP 503.
- `docker compose logs --tail 50 dashboard` shows endpoint status changes and storage failures.
- The dashboard runs as a non-root user with a read-only root filesystem. Its SQLite database lives on the `history` volume. Use one dashboard instance per volume.
- Anyone who can reach the published port can view the dashboard and status API. Restrict network access if your endpoint names or check results are private.

## Build and test

```sh
docker build --target test --progress=plain .
docker build --tag endpoint-watch .
```

The test stage runs the integration tests inside Docker. The final runtime image contains the dashboard without the tests or demo targets. GitHub Actions also starts the demo stack, verifies outage recovery, and checks that history survives container replacement.

For local development with Node.js 24, use `npm start` and `npm test`. Set `HISTORY_DB` to a writable SQLite file path if you want persistence outside Compose. Local runs use an in-memory database by default.

The GitHub Languages bar counts the Dockerfile and Compose YAML. The dashboard uses Node.js, HTML, CSS, and JavaScript.
