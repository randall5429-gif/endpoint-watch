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

Create a `.env` file and set `WATCH_TARGETS` to a JSON array of names and URLs reachable from inside the container. Replace the example URLs with your endpoints.

```dotenv
HOST_PORT=8080
CHECK_INTERVAL_SECONDS=15
WATCH_TARGETS='[{"name":"Main site","url":"https://example.com/"},{"name":"API","url":"https://api.example.com/health"}]'
```

Run `docker compose up --detach --wait` to apply the configuration. Each check sends a GET request with a five-second timeout. A 2xx response counts as up. For endpoints that redirect, configure the final destination URL.

## Publish a container release

After the workflows are on `main`, publish a stable GitHub Release from that branch with a tag matching `package.json`, such as `v1.0.0`. The publish workflow runs CI and then pushes the versioned runtime image to GitHub Container Registry for Linux AMD64 and ARM64. The image includes a software bill of materials and build provenance. Copy the tag or digest from the Actions run summary.

## Deploy a released image

Copy [compose.release.yaml](compose.release.yaml) to your Docker host and create a `.env` beside it. For a private package, authenticate with `docker login ghcr.io` using your GitHub username and a classic personal access token with `read:packages`. [GitHub Container Registry authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry)

```dotenv
ENDPOINT_WATCH_IMAGE=ghcr.io/<owner>/endpoint-watch:1.0.0
```

Replace the sample reference with the image from your release. You can also set `WATCH_TARGETS` here. An image reference with `@sha256:…` pins the deployment to that exact build.

```sh
docker compose -f compose.release.yaml pull
docker compose -f compose.release.yaml up --detach --wait
```

The dashboard listens on loopback at port 8080 by default. The release stack has its own named history volume. To roll back the runtime, set `ENDPOINT_WATCH_IMAGE` to the previous image reference and rerun the commands. The stack reuses its history volume.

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

The test stage runs the integration tests inside Docker. The final runtime image contains the dashboard files. GitHub Actions starts the demo stack, verifies outage recovery and history after container replacement, and smoke-tests the image-only deployment.

For local development with Node.js 24, use `npm start` and `npm test`. Set `HISTORY_DB` to a writable SQLite file path if you want persistence outside Compose. Local runs use an in-memory database by default.

The GitHub Languages bar counts the Dockerfile and Compose YAML. The dashboard uses Node.js, HTML, CSS, and JavaScript.
