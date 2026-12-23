# Bible Books Tracker

Track your reading through all 66 books of the Bible, chapter by chapter: streaks, an activity
heatmap, reading history and repeat read-throughs. Works offline as an installable PWA, and
without an account until you want one.

**Live: [bible.terrancehuang.dev](https://bible.terrancehuang.dev/)**

**Stack:** React 19, TypeScript, Vite, Tailwind CSS v4 · Flask, psycopg2 · PostgreSQL 17 ·
Docker, nginx, Terraform (Hetzner + Cloudflare), GitHub Actions

## Run it locally

You need Node 20.19+, Python 3.11+, Docker and `make`.

1. Create `.env` in the repo root:

   ```bash
   JWT_SECRET_KEY=...            # openssl rand -hex 32
   GOOGLE_CLIENT_ID=...          # only needed for Google sign-in
   VITE_GOOGLE_CLIENT_ID=...     # same value; Vite embeds it in the frontend
   DATABASE_URL=postgresql://postgres:pass@localhost:5432/bible-books-tracker
   ```

   Guest mode works without Google. For sign-in, create an OAuth **web** client in the
   [Google Cloud console](https://console.cloud.google.com/apis/credentials) with
   `http://localhost` and `http://localhost:5173` as authorized JavaScript origins.

2. Install and start:

   ```bash
   make install
   make db      # Postgres on :5432; skipped if something is already listening there
   make dev     # Flask on :5001, Vite on http://localhost:5173
   ```

The backend applies `schema.sql`, including the 66 books, each time it starts in development.

Before pushing, run `make lint build test`. The backend tests need Postgres running.
`make help` lists every target.

## Find your way around

| Path | What's there |
| --- | --- |
| `frontend/src/` | Pages and `components/`; `lib/` holds data fetching, mutations, auth and the offline queue |
| `backend/src/routes.py` | Every API endpoint |
| `backend/src/reading_history.py` | Streaks, activity and reading rhythm |
| `backend/src/schema.sql` | Schema, seed data and migrations |
| `infra/`, `nginx/`, `scripts/` | Terraform, the host nginx config, database backup and restore |

The frontend's config files (`package.json`, `vite.config.ts`, `index.html`) are in the repo root.

Worth knowing before you change things:

- **`chapter_progress` is the only record of reading.** The book grid, streaks and history all
  derive from it. Starting a book over adds a new *pass* in `book_passes` and deletes nothing.
- **Guests are real users** with a null `google_id`. Signing in with Google keeps their progress.
- **Local dates go through `reading_history.LOCAL_TS`.** Timestamps are stored with a time zone
  and clients send `tz_offset`; reuse that fragment instead of writing your own conversion.
- **Migrations are statements in `schema.sql`** that must be safe to run repeatedly.
  Deploys don't apply them (see below).

## Deploy your own

Production is one Hetzner VM running `docker-compose.prod.yml` behind host nginx, with Cloudflare
in front. Every push to `master` that passes CI deploys to it.

1. **Replace the values tied to this deployment:** the domain in `nginx/bible-tracker.conf` and
   `SERVER` in the `Makefile`.
2. **Create `.env.production`** with the variables above, changing the database host to `db`, plus:

   ```bash
   POSTGRES_PASSWORD=...         # same password as in DATABASE_URL
   BACKUP_S3_ACCESS_KEY=...      # Cloudflare R2 API token, Object Read & Write
   BACKUP_S3_SECRET_KEY=...
   BACKUP_S3_ENDPOINT=https://<cloudflare-account-id>.r2.cloudflarestorage.com
   BACKUP_S3_BUCKET=bible-books-tracker-db-backups
   ```

3. **Create the server.** This also uploads `.env.production` and schedules daily backups to R2.

   ```bash
   cd infra
   cp terraform.tfvars.example terraform.tfvars   # fill in your tokens
   terraform init && terraform apply
   ```

4. **Point your domain at the `server_ip` output** through Cloudflare with the proxy on. The
   firewall only accepts web traffic from Cloudflare. Add the domain to your Google OAuth origins.
5. **Add GitHub Actions secrets:** `SERVER_IP`, `SERVER_USER` (`root`) and `SSH_PRIVATE_KEY` (the
   contents of `infra/deploy_key`). Then push to `master`.
6. **Set up nginx once, on the server.** Deploys reload nginx but don't install its config, so
   repeat the `cp` and reload if you change it.

   ```bash
   certbot certonly --nginx -d your.domain
   cp /srv/apps/bible-books-tracker/nginx/bible-tracker.conf /etc/nginx/sites-enabled/
   nginx -t && systemctl reload nginx
   ```

   Then set Cloudflare's SSL mode to Full (strict).

**After changing `schema.sql`**, apply it on the server:

```bash
cd /srv/apps/bible-books-tracker
docker exec -i app-db-1 psql -U postgres -d bible-books-tracker < backend/src/schema.sql
```

**To restore a backup**, run `scripts/restore.sh` on the server. It lists the available backups and
asks before overwriting anything.

## License

[MIT](LICENSE)
