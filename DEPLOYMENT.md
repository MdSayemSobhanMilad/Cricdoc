# Deployment Guide — Host It Yourself

This guide puts the Cricket Tournament & Live Scoring app on your own
hosting server (for example Hostinger) so scorers and spectators can
open it from any phone. It takes about 10–15 minutes. No coding is
needed — just copy, paste, and click.

## What you need

1. **Node.js hosting (Node 18 or newer).**
   - **Hostinger:** a **Business or Cloud** plan with the Node.js app
     feature, or any Hostinger **VPS**. The basic shared *Premium*
     plan does **not** run Node.js apps, so it cannot host this.
   - **Any VPS** (Hostinger, DigitalOcean, Hetzner, …) with Node.js
     installed works too.
2. **A free Neon Postgres database** — this is where all tournament
   data lives, so every device sees the same live scores.
3. **The project zip** (`cricket-tournament-app.zip`).

## Step 1 — Create the free database (Neon)

1. Go to [neon.tech](https://neon.tech) and sign up (free, no card).
2. Create a project (any name; pick a region near you, e.g. Singapore).
3. On the project page click **Connect** and copy the connection
   string. It looks like
   `postgresql://user:password@host/dbname?sslmode=require`.
   Keep it safe — you will paste it in Step 4.

## Step 2 — Upload the project

1. In your hosting control panel, open the **File Manager** (or use
   FTP/SFTP).
2. Upload `cricket-tournament-app.zip` into your app folder and
   **extract/unzip** it there. You should see `server.js`,
   `index.html`, `package.json`, and folders like `js/`, `api/`.

## Step 3 — Install dependencies

Open the terminal/SSH for your app folder and run:

```bash
npm install
```

This downloads the three small libraries the server needs. (On
Hostinger's Node.js app screen there is also an "Install" button that
does the same thing.)

## Step 4 — Create your `.env` file

In the app folder, create a file named exactly `.env` (copy
`.env.example` and rename it). Fill in your own values:

```
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
JWT_SECRET=replace-with-a-long-random-string
SETUP_TOKEN=replace-with-any-random-string
PORT=3000
```

- `DATABASE_URL` — the Neon string from Step 1.
- `JWT_SECRET` — any long random text. Generate one with
  `openssl rand -hex 32`, or mash your keyboard for 40+ characters.
- `SETUP_TOKEN` — any random word/string; used once in Step 6.
- `PORT` — leave as `3000`, unless your host tells you a different
  port (many hosts set it automatically; then you can delete the line).

**Never share this file or upload it anywhere public** — it contains
your database password.

## Step 5 — Start the app

**Hostinger (hPanel):**

1. Go to **Websites → your site → Node.js** and create/open the
   Node.js application for your domain.
2. Set the **startup file** to `server.js`.
3. Make sure the app folder is the one from Step 2. (You may also
   paste the `.env` values into the panel's *Environment variables*
   section instead of keeping the file — either way works.)
4. Click **Start** (or **Restart**).

**VPS (SSH):**

```bash
npm start
```

To keep it running after you log out, use pm2:

```bash
npm install -g pm2
pm2 start server.js --name cricket
pm2 save
```

Optionally put nginx in front as a reverse proxy to your domain
(`proxy_pass http://127.0.0.1:3000;`) — recommended for HTTPS.

## Step 6 — First-time setup (once)

Open this address in your browser (replace with your domain and your
own token from Step 4):

```
https://your-domain/api/setup?token=YOUR_SETUP_TOKEN
```

You should see a message saying the database was created and seeded.
This creates the tables and the first admin account.

## Step 7 — Log in and secure the admin account

1. Open `https://your-domain` and log in as **admin / admin123**.
2. **Change the password immediately** (Dashboard → Change password).
3. Create accounts for your scorers and co-owners (Admin → Users).

## Step 8 — Remove the setup token

Edit `.env`, delete the `SETUP_TOKEN` line (or the environment
variable in your panel), and **restart the app**. The setup address
now refuses everyone, which is what you want.

## Step 9 — Turn on HTTPS

Enable the free SSL certificate for your domain (Hostinger:
**Websites → SSL → install free SSL**; on a VPS use Let's Encrypt /
Certbot). Logins and live scoring should always run over HTTPS.

## Good to know

- **Shared live data:** all data lives in Neon Postgres, so scorers
  on different phones and spectators anywhere see the same live
  scores, updating every few seconds.
- **Demo mode:** setting `CRICKET_DB=memory` runs the app with no
  database — handy for a quick look, but **all data is lost on
  restart**. Never use it for a real tournament.
- **Backups:** Neon keeps a restore history on its side, and the app
  itself can export everything (Admin → Data → *Export full dataset
  JSON*). Download an export before and after match day for safety.
- **Updating:** download the new zip, replace the files (keep your
  `.env`), run `npm install` again, and restart the app. Your data
  in Neon is untouched.
- **No server at all?** You can simply open `index.html` in a
  browser — the app runs in single-device local mode with data in
  that browser only. Fine for practice, not for sharing live scores.
- **Vercel alternative:** the same project also deploys on Vercel
  (see the README's "Deploy on Vercel" section) — pick whichever
  host you prefer; the app behaves identically.
