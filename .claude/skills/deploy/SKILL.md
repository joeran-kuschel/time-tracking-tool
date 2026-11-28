---
name: deploy
description: Deploy the merged main of the time tracking tool to the local Docker Desktop Kubernetes cluster: back up the database, apply new migrations by hand, build and import the images, restart and check the health. Use only when the user asks to deploy, update or roll out a change. Never on your own after a merge.
---

# Deploy to the local cluster

Target: the kube context `docker-desktop`, namespace `time-tracking`. Details: `README.md`, `k8s/README.md`, `documentation/backend/deployment.md`. Deploy from an up-to-date `main` (`git status -sb`), never from a feature branch.

1. **Check:** `git status -sb` shows `main` in sync with `origin/main`, and `kubectl config current-context` is `docker-desktop`.
2. **Back up first,** always, even without a migration: `./k8s/backup-db.sh` (it prints the file it wrote; an hourly launchd job does this too).
3. **Migrations:** compare `backend/migrations/` with what the cluster has (the Unreleased entries in `CHANGELOG.md` name the files a change needs). Postgres applies init scripts only on an empty volume, so apply each new file by hand, with `ON_ERROR_STOP` so a failure is seen:

   ```bash
   kubectl -n time-tracking exec -i deploy/postgres -- sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backend/migrations/<file>.sql
   ```

   Then check the result (`\d <table>` or a `SELECT`). Migrations run again safely, but apply only the new ones.
4. **Build and roll out:**

   ```bash
   docker build -q -t time-tracking-backend:latest ./backend
   docker build -q -t time-tracking-frontend:latest ./frontend
   ./k8s/update-images.sh
   ```

   The script imports both images into the kind node, restarts both deployments, waits for the rollout and removes the previous copies; it reports the free space of the node.
5. **Verify:** `kubectl -n time-tracking get pods` (the new pods run, the old backend pod terminates), then the health check with the mkcert certificate (the app is served on port 8443; right after the rollout the first request can time out, so retry after a few seconds):

   ```bash
   curl -s -m 10 --cacert "$(mkcert -CAROOT)/rootCA.pem" https://time-tracking.local:8443/health
   ```

   It answers `{"status":"OK"}`.
6. **Report** what was done: the backup file, the migrations applied and checked, the pods, the health answer, the free space of the node, and what was not checked (the new screens were not clicked through).

Never delete the namespace or the volume; they hold the data.
