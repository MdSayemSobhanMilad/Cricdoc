# CricMan — Deployment Guide (Deploy on Your Own VPS)

This guide deploys CricMan (cricket tournament & live scoring) on your
own **VPS** (Ubuntu 22.04 or 24.04), the classic way:

- **MySQL** installed on the server holds all the data.
- **Node.js** runs the app itself — CricMan is a **Next.js** app:
  you compile it once with `npm run build`, then `npm start`
  serves it on port 3000, kept alive by **PM2**.
- **Apache** sits in front as the web server (virtual host +
  reverse proxy), serving your domain over **HTTPS**.

Everything runs on your server. No third-party database service,
no free-tier limits — the data is yours.

## What you need

1. **A VPS** with Ubuntu 22.04/24.04 — 1–2 GB RAM is plenty
   (Hostinger, Hetzner, DigitalOcean, …).
2. **A domain** (or subdomain, e.g. `cricket.example.com`) with an
   **A record** pointing to your VPS IP address. Do this first —
   HTTPS in Step 10 needs the domain to resolve to the server.
3. **SSH access** to the VPS (root, or a user with `sudo`).

Replace `your-domain` below with your real domain, and
`YOUR_VPS_IP` with your server's IP address.

## Step 1 — Connect and prepare the server

```bash
ssh root@YOUR_VPS_IP
apt update && apt upgrade -y
```

Turn on the firewall (SSH + web traffic only):

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

## Step 2 — Install Node.js 22 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v   # should print v22.x
npm -v
```

## Step 3 — Install MySQL and create the database

```bash
apt install -y mysql-server
systemctl status mysql   # should say "active (running)"
```

Run the MySQL security setup once (it asks a few questions —
set a root password and accept the defaults for the rest):

```bash
sudo mysql_secure_installation
```

Create the database and its user (choose a strong password — you
will put it in the `.env` file in Step 6):

```bash
sudo mysql -e "CREATE DATABASE cricdoc CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER 'cricdoc'@'localhost' IDENTIFIED BY 'your-db-password'; GRANT ALL PRIVILEGES ON cricdoc.* TO 'cricdoc'@'localhost'; FLUSH PRIVILEGES;"
```

Verify the app user can connect:

```bash
mysql -u cricdoc -p -e "SELECT 1;"
```

Type the password when asked. You should see a small table with
`1` in it.

## Step 4 — Install Apache and Git

```bash
apt install -y apache2 git
systemctl status apache2   # should say "active (running)"
```

## Step 5 — Get the code, install dependencies, build

```bash
git clone https://github.com/MdSayemSobhanMilad/Cricdoc.git /var/www/cricdoc
cd /var/www/cricdoc
npm install
```

Cricdoc is a Next.js project, so the code must be compiled before
it can run. You do that in Step 7 with `npm run build` (after the
`.env` file exists in Step 6) — the build produces the optimized
`.next/` folder that `npm start` serves.

(No GitHub access from the server? Upload the project zip instead
and unzip it into `/var/www/cricdoc`, then run the same
`npm install`.)

## Step 6 — Create the `.env` file

The server reads its settings from a file named `.env` in the app
folder. Create it step by step:

1. Copy the template:

   ```bash
   cd /var/www/cricdoc
   cp .env.example .env
   ```

2. Generate two random secrets (run twice, copy each output):

   ```bash
   openssl rand -hex 32
   ```

3. Edit `.env`:

   ```bash
   nano .env
   ```

   Fill it in like this example (placeholders only — your real
   values will differ):

   ```
   DATABASE_URL=mysql://cricdoc:your-db-password@localhost:3306/cricdoc
   JWT_SECRET=paste-the-first-random-string-here
   SETUP_TOKEN=paste-the-second-random-string-here
   PORT=3000
   ```

   Where each value comes from:

   - `DATABASE_URL` — the MySQL database from Step 3: `mysql://` +
     user `cricdoc`, your database password, host `localhost`,
     port `3306`, database `cricdoc`.
   - `JWT_SECRET` — a long random string; it signs login tokens.
     Use one of the `openssl rand -hex 32` outputs.
   - `SETUP_TOKEN` — another random string; it guards the one-time
     setup address in Step 11. You will **remove it after setup**.
   - `PORT` — leave as `3000`. Apache forwards web traffic to it
     (Step 9); the port itself is not opened in the firewall.

4. Save (`Ctrl+O`, Enter, `Ctrl+X` in nano) and lock the file down:

   ```bash
   chmod 600 .env
   ```

**Never commit, share, or upload your real `.env` file anywhere
public** — it contains your database password. Only the placeholder
template `.env.example` belongs in Git.

## Step 7 — Build, then test run

First compile the Next.js production build:

```bash
cd /var/www/cricdoc
npm run build
```

The build ends with a route table listing `/` and `/api/[...path]`.
Then start the app once by hand and check it answers:

```bash
npm start
```

You should see a line like:

```
✓ Ready in ...ms
- Local: http://localhost:3000
```

In a second SSH session:

```bash
curl http://localhost:3000/api/health
```

Expect: `{"ok":true,"mode":"server","setup":false}` (`setup:false`
is correct — you run setup in Step 11). Press `Ctrl+C` to stop the
test run.

## Step 8 — Run permanently with PM2

PM2 keeps the app running and restarts it after crashes and reboots:

```bash
npm install -g pm2
cd /var/www/cricdoc
pm2 start npm --name cricdoc -- start
pm2 save
pm2 startup
```

`pm2 startup` prints one command (starting with `sudo env PATH=…`)
— copy and run it, so PM2 itself starts on boot. Check the app:

```bash
pm2 status          # cricdoc should be "online"
pm2 logs cricdoc    # live logs; Ctrl+C to leave
```

## Step 9 — Apache virtual host (reverse proxy)

Enable the Apache modules the proxy needs:

```bash
a2enmod proxy proxy_http headers ssl rewrite
```

Create the site file:

```bash
nano /etc/apache2/sites-available/cricdoc.conf
```

Paste this virtual host (replace `your-domain`):

```apache
<VirtualHost *:80>
    ServerName your-domain

    ProxyPreserveHost On
    ProxyPass / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
    RequestHeader set X-Forwarded-Proto "http"

    ErrorLog ${APACHE_LOG_DIR}/cricdoc-error.log
    CustomLog ${APACHE_LOG_DIR}/cricdoc-access.log combined
</VirtualHost>
```

Enable the site, disable the default site, test, and reload:

```bash
a2ensite cricdoc
a2dissite 000-default
apache2ctl configtest    # must print "Syntax OK"
systemctl reload apache2
```

Now `http://your-domain` should show the app. (If you later hand-
write an HTTPS vhost instead of using Certbot in Step 10, use
`RequestHeader set X-Forwarded-Proto "https"` in the `:443` block.)

## Step 10 — HTTPS with Let's Encrypt

```bash
apt install -y certbot python3-certbot-apache
certbot --apache -d your-domain
```

Certbot creates the HTTPS virtual host, installs the certificate,
and redirects HTTP to HTTPS. Certificates renew automatically;
verify with:

```bash
certbot renew --dry-run
```

## Step 11 — First-time setup

1. Open this address **once** in your browser (your real token):

   ```
   https://your-domain/api/setup?token=YOUR_SETUP_TOKEN
   ```

   It creates the database tables and the first admin account.
2. Log in at `https://your-domain` as **`admin` / `admin123`** and
   **change the password immediately** (Dashboard → Change
   password). Then create accounts for your scorers and co-owners
   (Admin → Users).
3. Remove the setup token and restart the app:

   ```bash
   cd /var/www/cricdoc
   nano .env        # delete the SETUP_TOKEN line
   pm2 restart cricdoc
   ```

Your tournament site is live. Scorers score from their phones,
spectators watch the same live scores from anywhere — all data in
your own MySQL database.

## Step 12 — Backups

**Database backup (daily, automatic).** Create a backup folder and
a cron job:

```bash
mkdir -p /var/backups/cricdoc
crontab -e
```

Add this line (runs daily at 02:30, keeps 7 days):

```
30 2 * * * mysqldump -u cricdoc -p'your-db-password' cricdoc | gzip > /var/backups/cricdoc/cricdoc-$(date +\%F).sql.gz && find /var/backups/cricdoc -name '*.sql.gz' -mtime +7 -delete
```

Restore a backup when needed:

```bash
gunzip -c /var/backups/cricdoc/cricdoc-YYYY-MM-DD.sql.gz | mysql -u cricdoc -p cricdoc
```

**App-level backup:** Admin → Data → *Export full dataset JSON*
any time — handy before big changes, and it imports cleanly into
any other deployment of this app.

## Step 13 — Updating the app

```bash
cd /var/www/cricdoc
git pull
npm install
npm run build
pm2 restart cricdoc
```

The `npm run build` step is required after every update — `npm
start` serves the compiled `.next/` build, not the raw source.

**Pulling or building does not restart a running server.** A server
that is already running keeps serving the old build — and keeps the
`.env` values it read at startup — until it is restarted. With PM2,
`pm2 restart cricdoc` (above) does this. If you run `npm start`
directly (for example on a laptop), stop the old process first
(`Ctrl+C`, or `pkill -f "next start"` if you are not sure it
stopped), then run `git pull`, `npm install` (only when
dependencies changed), `npm run build`, and `npm start`. Skipping
the stop is the classic cause of the "Server setup needed" screen
appearing after an update even though your database is fine: the
old process is still holding its old settings.

After restarting, open `http://localhost:3000/api/health` (or
`https://your-domain/api/health`): it should say `"setup":true`
and name your database in the `database` field. If it does not,
the `setupReason` and `setupMessage` fields say exactly what is
wrong — the setup screen in the app shows the same diagnosis.

Your `.env` file and database are untouched by updates.

## Troubleshooting

- **Site shows "502/503" or Apache's default page** — the app is
  not running, or the proxy modules are not enabled. Check
  `pm2 status` and `pm2 logs cricdoc`; if the app is online, run
  `a2enmod proxy proxy_http && systemctl restart apache2`.
- **`apache2ctl configtest` complains** — a typo in
  `/etc/apache2/sites-available/cricdoc.conf`; the message names
  the file and line. Fix it and reload again.
- **Apache errors** — read the logs:
  `tail -n 50 /var/log/apache2/error.log` and
  `tail -n 50 /var/log/apache2/cricdoc-error.log`.
- **App log shows `DATABASE_URL is not set`** — the `.env` file is
  missing or in the wrong folder. It must sit in the project root
  (`/var/www/cricdoc/.env`), then `pm2 restart cricdoc`.
- **App log shows a database connection error** — MySQL is down
  or the password is wrong. Check `systemctl status mysql`, then
  re-run the Step 3 verify command with the exact password from
  `.env`.
- **`Access denied for user 'cricdoc'@'localhost'`** — the MySQL
  user or password does not match `.env`. Re-run the Step 3
  `CREATE USER` / `GRANT` commands with the password from `.env`
  (or fix `.env` to match), then `pm2 restart cricdoc`.
- **`Unknown database 'cricdoc'`** — the database was not created.
  Re-run the Step 3 `CREATE DATABASE` command.
- **`EADDRINUSE` / port already in use** — something else is on
  port 3000 (often an old `npm start` from Step 7). Stop it,
  or change `PORT` in `.env` **and** the `ProxyPass` port in the
  Apache vhost to match.
- **Site shows an old version after updating** — the build was not
  refreshed. Run `npm run build` again, then `pm2 restart cricdoc`.
- **Health check says `"setup":false` after setup** — read the
  `setupReason` / `setupMessage` fields in `/api/health` (the app's
  setup screen shows the same diagnosis, including the connected
  database name). `"no-database-selected"` means `DATABASE_URL`
  has no database name at the end — add `/<dbname>` (for example
  `/cricdoc`), restart the server, and do **not** run the setup
  link. `"meta-missing"` names the database the app connected to:
  if your tables live in a different database, fix the name in
  `DATABASE_URL` and restart (stopping the old process first —
  pulling/building does not restart a running server); only run
  the Step 11 setup URL if that database really is a fresh
  install. `"unreachable"` means MySQL could not be checked —
  verify MySQL is running and `.env` is correct, then restart.
- **Domain does not load at all** — check the DNS A record points
  to this VPS (`dig +short your-domain`), and that the firewall
  allows 80/443 (`ufw status`).

## Good to know

- The same `DATABASE_URL` format works with any MySQL 8+
  server — the app only needs the connection string.
- For a quick no-database trial, `CRICKET_DB=memory npm start`
  runs a demo whose data is lost on restart. Never use it for a
  real tournament.
- This is a standalone self-hosted project: everything —
  database included — runs on your own machine, with no
  third-party hosting service involved.
