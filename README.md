# Endpoint Watch

Endpoint Watch is a small, self-hosted dashboard that checks HTTP endpoints and shows their status, response time, and last 24 checks. It runs in a single Docker container with no runtime package dependencies.

## Screenshots

The demo shows two healthy endpoints and a background jobs endpoint returning HTTP 503.

![Endpoint Watch desktop dashboard showing endpoint status, response times, and recent check history](docs/dashboard-desktop.png)

<details>
<summary>Mobile screenshot</summary>

<img src="docs/dashboard-mobile.png" alt="Endpoint Watch mobile dashboard with status and check history stacked vertically" width="360">

</details>

## Run with Docker Compose

```sh
docker compose up --build --detach --wait
```

Open [http://localhost:8080](http://localhost:8080). The default configuration monitors the dashboard’s own health endpoint, so you can see a successful check immediately.

Stop the dashboard with `docker compose down`.

## Monitor your own endpoints

Copy `.env.example` to `.env` and set `WATCH_TARGETS` to a JSON array of names and URLs reachable from inside the container. Replace the example URLs with your endpoints.

```dotenv
HOST_PORT=8080
CHECK_INTERVAL_SECONDS=15
WATCH_TARGETS='[{"name":"Main site","url":"https://example.com/"},{"name":"API","url":"https://api.example.com/health"}]'
```

Run `docker compose up --detach --wait` to apply the configuration. Each check sends a GET request with a five-second timeout. A 2xx response counts as up. For endpoints that redirect, configure the final destination URL. The dashboard stores the most recent checks in memory and starts a new history on restart.

## Container details

- **`GET /healthz`** reports whether the dashboard is serving requests. Docker uses it for the container health check.
- **`GET /api/status`** returns endpoint names and check results as JSON.
- The container runs as a non-root user, and Compose mounts its root filesystem read-only.
- The dashboard and status API are accessible to anyone who can reach the published port. Restrict network access if the endpoint names and check results are private.

## Local development

With Node.js 24 installed, run `npm start` to open the dashboard on port 8080 and `npm test` to run the integration tests. GitHub Actions runs the tests, builds the image, and checks the running container through its published port.
