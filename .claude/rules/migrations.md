---
paths:
  - "backend/migrations/**"
  - "k8s/postgres-init-scripts.yaml"
  - "k8s/generate-init-scripts.sh"
---

# Migrations

The schema is in `backend/migrations/*.sql` ([database](../../documentation/backend/database.md)).

- Write migrations so they can run again (`IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS` before `ADD CONSTRAINT`, explicit constraint names). pg-mem does not accept an inline `CONSTRAINT … CHECK` on `ADD COLUMN`: add the column first, then the named constraint in a separate statement.
- After adding or changing a file in `backend/migrations/`, run `./k8s/generate-init-scripts.sh` to regenerate `k8s/postgres-init-scripts.yaml`. Never edit the generated file by hand. A test fails if the two drift apart.
- Postgres runs init scripts only on first start with an empty volume. An existing PVC needs the SQL applied by hand (the command goes into the `CHANGELOG.md` entry), or the volume deleted, which deletes all data. Back up first with `k8s/backup-db.sh`.
- A remote database needs the schema applied by hand.
