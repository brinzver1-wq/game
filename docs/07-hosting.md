# 7. Hosting

**Recommendation for the first version: one small server in the EU that runs everything with Docker.**

BODY ID calculates try-ons in a process that has to keep running, and it needs a database and a disk. One server gives you
all three for one fixed price, and you can move everything elsewhere later. Serverless hosting does not fit, because
running calculations and request limits live in the memory of one process.

| Part | Size | Price |
|---|---|---|
| Server for testing with friends | 2 cores, 4 GB memory | OVHcloud VPS-1, €6.49 a month |
| Server for a first pilot with a shop | 4 cores, 8 GB memory | OVHcloud VPS-2, €9.99 a month |
| Domain, https certificate | | Your domain. The certificate is free and renews itself |
| Emails | | [Resend](https://resend.com), needed before other people use it |

Prices without VAT, from [OVHcloud's announcement for April 2026](https://blog.ovhcloud.com/en/posts/pricing-evolution-of-public-cloud-bare-metal-and-vps-at-ovhcloud/).
Check the current price before you order. Any other Linux server with Docker works the same way.

Measured: building needs less than 1.5 GB of memory. The running app used up to 670 MB with two parallel calculations.

## Set it up

1. **Rent the server** with Debian or Ubuntu, in an EU location. Install Docker as described on
   [docs.docker.com](https://docs.docker.com/engine/install/).
2. **Point your domain to it.** Three DNS records of type A with the address of the server. The last two are for the demo
   shops. Ports 80 and 443 have to be open. Leave out IPv6 records (AAAA): Docker would hide the addresses of these
   visitors, and the limit for login attempts would treat them all as one person.

   ```
   try.example.com
   norrvik.try.example.com
   kiosk.try.example.com
   ```
3. **Get the code** onto the server with `git clone`, and go into the folder. If the repository is private, give the server a
   [deploy key](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) first.
4. **Create the settings.** This writes `.env` with new random secrets. You do not need to install Node.

   ```bash
   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-slim node scripts/setup.mjs
   ```

   Then open `.env` and set `DOMAIN=try.example.com`. Add the keys of outside services if you have them.
5. **Start.** The first time takes a few minutes.

   ```bash
   docker compose up -d --build
   ```

`https://try.example.com/api/health` answers `{"ok":true}` when everything runs. **Keep a copy of `.env` in your password
manager.** Without `BODYID_ENCRYPTION_KEY`, stored photos and results cannot be read again.

Before anyone else uses it, you can run the browser tests from your own computer against the server. They create test
accounts, so do this before you connect the mail service:

```bash
E2E_DOMAIN=try.example.com npm run test:e2e
```

## Everyday work

| Task | Command |
|---|---|
| Install a new version | `git pull && docker compose up -d --build && docker system prune -f`. The app is away for a few seconds. Try-ons that are being calculated stop and can be repeated. The last part deletes the old version |
| Read the log | `docker compose logs -f app` |
| Change a setting | Edit `.env`, then `docker compose up -d` |
| Faster with several people at once | Set `DRAPE_WORKERS` to the number of cores minus one. Without it, BODY ID uses two, or one on a server with two cores |
| Remove the demo shops | Set `BODYID_DEMO=0`, delete the last two blocks in `deploy/Caddyfile`, then `docker compose up -d --force-recreate` |

The containers start again by themselves after a crash or a restart of the server.

## Backups

`./deploy/backup.sh` saves the database and the stored files to `backup/<date>` and deletes backups older than 14 days. To
run it every night, add this line with `crontab -e`:

```
0 4 * * * /path/to/bodyid/deploy/backup.sh
```

Copy the folder to another place as well, because a broken server takes its backups with it. The database is not encrypted
inside the backup, so treat the copy like the data itself. Deleted accounts live on in backups: say so in your privacy
notice, with the number of days.

To restore on a new server, repeat the setup with the **old** `.env`, copy the backup folder over, and run:

```bash
docker compose stop app
docker compose exec -T db pg_restore -U bodyid -d bodyid --clean --if-exists < backup/<date>/database.dump
docker compose run --rm -T --no-deps --entrypoint tar app -xz -C /data < backup/<date>/files.tar.gz
docker compose start app
```

## Other hosting companies

The `Dockerfile` also runs on services that build and run a container for you, if they offer Postgres and either a
permanent disk (mounted at `/data`) or S3-compatible storage. Set `APP_URL`, `DATABASE_URL`, `BETTER_AUTH_SECRET`,
`BODYID_ENCRYPTION_KEY` and `BODYID_DEMO=0`. The app listens on `PORT`. Run one instance only.

## What was tested

The complete setup above ran in a test environment: all 40 browser steps over https, an update, removing the demo shops, a
backup, and restoring it on an empty server. **Not tested:** a rented server, and the public certificate, because the test
used a private one.

When one server is no longer enough, see [Known limits](02-architecture.md#known-limits).
