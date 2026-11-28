---
paths:
  - "k8s/**"
  - "docker-compose*.yml"
  - "frontend/nginx.conf"
  - "frontend/Dockerfile"
  - "backend/Dockerfile"
---

# Kubernetes and containers

The setup is described in the [README](../../README.md), [k8s/README.md](../../k8s/README.md) and [deployment](../../documentation/backend/deployment.md). Target cluster: Docker Desktop Kubernetes (kube context `docker-desktop`). To deploy a change, use the `/deploy` skill.

## First install, in this order

`namespace.yaml` first, then `./k8s/setup-tls.sh` (needs `mkcert`; it creates the certificate Secret the ingress uses, so it runs after the namespace and before the ingress), then:

```bash
for f in configmap postgres-init-scripts postgres backend frontend ingress network-policy-postgres network-policy-backend; do kubectl apply -f k8s/$f.yaml; done
```

A test checks that this loop lists every manifest except the namespace, with the two policies after the ingress. Once per cluster the ingress controller has to be installed (Helm, see `k8s/README.md`) and `time-tracking.local` added to `/etc/hosts`.

## Things to keep in mind

- The tool is served at https://time-tracking.local through the Ingress; everything goes to the frontend, whose nginx proxies `/api/` and `/health` to the backend (`frontend/nginx.conf`). Frontend and backend are ClusterIP services without a host port. Two NetworkPolicies let only the frontend pods reach the backend and only the backend pods reach Postgres (`kubectl exec` is not affected). This is not access control: the API needs a login.
- `DB_SSL` (`"true"`/`"false"`) turns SSL on for the database connection, independent of `NODE_ENV`. Keep it `"false"` for the in-cluster Postgres, which has no SSL (`backend/src/config/ssl.js`).
- `CORS_ORIGIN` is the comma-separated list of addresses the frontend is opened at; without it no browser origin may call the API. Set it together with the host in `k8s/ingress.yaml`.
- `VITE_API_URL` is a build argument of the frontend image, not a ConfigMap value; the default `/api` needs no change when the host changes.
- Docker Desktop runs Kubernetes in kind mode with its own image store, so `imagePullPolicy: Never` only finds images imported into the node (`./k8s/update-images.sh` does the import).
- The database volume lives inside the kind node: a Docker Desktop update or cluster reset deletes it, and so does `kubectl delete namespace time-tracking`. Back up first with `k8s/backup-db.sh` (an hourly launchd job does this too, see [backups](../../documentation/backend/database-backups.md)).
- Docker Compose publishes only the frontend, on `127.0.0.1:80`; `docker-compose.dev.yml` adds the database (`127.0.0.1:5432`) and backend (`127.0.0.1:3000`) ports for development. After the backend container is recreated, run `docker compose restart frontend`: nginx looks up `backend` once at start.
- Use the in-cluster Postgres for now, and keep the remote database option working.
