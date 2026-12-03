# ADMOST Docker Infrastructure Guide

This stack provisions:
- **PostgreSQL 16** (`postgres`) with automatic schema + `001`–`005` migration initialization
- **Redis 7** (`redis`) with AOF persistence for distributed rate limiting & fraud velocity counters
- **MinIO** (`minio`) for S3-compatible creative asset storage
- **ClamAV** (`clamav`) for `zINSTREAM` malware scanning of uploaded creatives
- **ADMOST API Server** (`api-server`) running in `DATABASE_MODE=normalized`

## 1. Required Environment Variables

Create `infrastructure/docker/.env` (never commit real secrets):

```env
POSTGRES_USER=admost_user
POSTGRES_PASSWORD=replace_with_strong_pg_password
POSTGRES_DB=admost_db

MINIO_ROOT_USER=minio_admin
MINIO_ROOT_PASSWORD=replace_with_strong_minio_password

JWT_ACCESS_SECRET=replace_with_32_plus_char_random_secret_1
JWT_REFRESH_SECRET=replace_with_32_plus_char_random_secret_2
EVENT_TOKEN_SECRET=replace_with_32_plus_char_random_secret_3
EDGE_GEO_HEADER_SECRET=replace_with_32_plus_char_random_secret_4

CLAMAV_REQUIRED=true
```

## 2. Startup & Migration Verification

```bash
cd infrastructure/docker
docker compose up -d --build
docker compose ps
```

PostgreSQL automatically executes `schema.sql` and migrations `001` through `005` on first volume initialization. To apply migrations manually to an existing database:

```bash
for f in ../database/migrations/*.sql; do
  docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$f"
done
```

Verify API health and Prometheus metrics:

```bash
curl -s http://localhost:4000/health
curl -s http://localhost:4000/metrics
```

## 3. Shutdown

Stop containers while preserving volumes:
```bash
docker compose down
```

Stop containers and **wipe all persistent volumes** (destructive):
```bash
docker compose down -v
```
