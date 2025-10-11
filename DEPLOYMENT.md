# Deployment Guide

This document explains how to deploy the «Мій розклад» application to a Linux VPS and keep it running automatically after updates.

## 0. Quick start (tl;dr)

```bash
# 1. install prerequisites (Node.js 20, git, build-essential, sqlite3)
# 2. clone repo
sudo mkdir -p /var/www/schedule && sudo chown $USER:$USER /var/www/schedule
cd /var/www/schedule
git clone https://github.com/drkt00/schedule.git .

# 3. configure environment
cat > backend/.env <<'EOF'
NODE_ENV=production
PORT=4000
JWT_SECRET=change_this_secret
DB_FILE=/var/www/schedule/backend/data.sqlite
EOF

# 4. build everything
chmod +x scripts/deploy.sh
./scripts/deploy.sh

# 5. create and start systemd service
sudo nano /etc/systemd/system/schedule.service   # use template below
sudo systemctl daemon-reload
sudo systemctl enable --now schedule.service

# 6. (optional) configure nginx reverse proxy + certbot
```

Day‑to‑day update cycle:

```bash
cd /var/www/schedule
git pull
./scripts/deploy.sh
sudo systemctl restart schedule.service
```

## 1. Server prerequisites

- **Operating system:** Ubuntu 22.04 LTS (or any recent Debian/Ubuntu server).
- **Node.js:** v20.x (LTS). Recommended installation via [`nvm`](https://github.com/nvm-sh/nvm) or the official NodeSource repository.
- **Build tools:** `build-essential`, `git`, and `sqlite3` CLI for inspecting the database.
- **Firewall:** allow inbound traffic on ports `80`/`443` (if placing behind Nginx) and the app port (default `4000`) if required.

Example setup commands:

```bash
sudo apt update
sudo apt install -y build-essential git sqlite3
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

## 2. Clone the project on the server

```bash
sudo mkdir -p /var/www/schedule
sudo chown $USER:$USER /var/www/schedule
cd /var/www/schedule
git clone https://github.com/drkt00/schedule.git .
```

> Replace the Git URL with your fork or private repository remote if needed.

## 3. Environment variables

Create `backend/.env` with production settings:

```bash
cd /var/www/schedule
cat > backend/.env <<'EOF'
NODE_ENV=production
PORT=4000
JWT_SECRET=change_this_secret
DB_FILE=/var/www/schedule/backend/data.sqlite
EOF
```

- `PORT` – listening port (default 4000).
- `JWT_SECRET` – random secret for signing authentication tokens.
- `DB_FILE` – absolute path to the SQLite file (keeps data between deployments). The default relative `data.sqlite` works, but an absolute path makes expectations clear.

Create the folder that will contain the database and give it write access to the account that runs the service (replace `www-data` if you use a different user):

```bash
sudo mkdir -p /var/www/schedule/backend
sudo chown -R www-data:www-data /var/www/schedule/backend
```

## 4. First build

Run the helper deploy script (installs dependencies and builds both frontend & backend). The script lives at `scripts/deploy.sh`.

```bash
    cd /var/www/schedule
    chmod +x scripts/deploy.sh
    # ensure the file uses Unix line-endings if cloned from Windows
    dos2unix scripts/deploy.sh 2>/dev/null || true
    ./scripts/deploy.sh
```

This performs the following:

1. Installs frontend dependencies (`npm install` in `frontend/`).
2. Builds the frontend (`npm run build`) producing `frontend/dist`.
3. Installs backend dependencies (`npm install` in `backend/`).
4. Builds the backend (`npm run build`) producing `backend/dist`.

The backend automatically serves the compiled frontend (`frontend/dist`) as static content when present.

## 5. Systemd service

Create `/etc/systemd/system/schedule.service`:

```ini
[Unit]
Description=Мій розклад
After=network.target

[Service]
Type=simple
WorkingDirectory=/var/www/schedule/backend
Environment=NODE_ENV=production
EnvironmentFile=/var/www/schedule/backend/.env
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
User=www-data
Group=www-data

[Install]
WantedBy=multi-user.target
```

Adjust the `User`/`Group` to whichever account owns the project files.

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable schedule.service
sudo systemctl start schedule.service
sudo systemctl status schedule.service
```

## 6. Reverse proxy (optional)

To expose the app on ports 80/443 under a domain, configure Nginx (or Caddy) as a reverse proxy to `http://127.0.0.1:4000`. With Nginx:

```nginx
server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Reload Nginx after adding the config.

## 7. Deploying updates

When new commits land, run the deploy script and restart the service:

```bash
cd /var/www/schedule
git pull
./scripts/deploy.sh
sudo systemctl restart schedule.service
```

### Optional: automatic restarts with a Git hook

If you pull updates via SSH and want the service to restart automatically, create `.git/hooks/post-merge`:

```bash
#!/usr/bin/env bash
cd /var/www/schedule || exit 1
./scripts/deploy.sh
sudo systemctl restart schedule.service
```

Make it executable: `chmod +x .git/hooks/post-merge`.

## 8. Backups

The SQLite database resides at `backend/data.sqlite` (or the path from `DB_FILE`). Back up this file regularly:

```bash
sqlite3 /var/www/schedule/backend/data.sqlite ".backup '/var/backups/schedule-$(date +%F).db'"
```

## 9. Health checks

- `GET /health` responds with `{ "status": "ok" }` when the backend is up.
- Systemd logs: `journalctl -u schedule.service -f`.

## 10. Troubleshooting

- **Service fails immediately**: run the app manually: `cd /var/www/schedule/backend && node dist/index.js` to check for runtime errors.
- **Frontend not served**: ensure `frontend/dist` exists and run `npm run build` in `frontend`.
- **Database locked**: stop the service before running bulk scripts on the SQLite file.
- **SQLite `SQLITE_CANTOPEN`**: ensure the directory defined by `DB_FILE` exists and is writable by the service user (`sudo chown -R www-data:www-data /var/www/schedule/backend`).
- **`npm install` fails**: confirm build tools are present (`sudo apt install build-essential python3 make g++`) and rerun `rm -rf node_modules package-lock.json && npm install` inside the failing package (frontend/backend).
- **Wrong Node version**: `node -v` should print `v20.x`. If not, reinstall via NodeSource or nvm and restart the shell.
- **Script permission denied**: re-run `chmod +x scripts/deploy.sh` and make sure the file has Unix line endings (`dos2unix scripts/deploy.sh`).
- **Service not starting after update**: check logs with `journalctl -u schedule.service -xe`, ensure `.env` still exists, and rerun the deploy script.

## 11. Mobile client (Expo)

- Мобільний застосунок (`mobile/`) оновлюється окремо від бекенда та веб-фронтенда. Після зміни залежностей у репозиторії виконайте на сервері:

    ```bash
    cd /var/www/schedule/mobile
    npm install
    npx expo-doctor
    ```

- Для локального тестування використовуйте `npx expo start --clear`. Переконайтесь, що на пристрої встановлено Expo Go з підтримкою SDK 54 або зібраний dev client через EAS.
- Для створення автономних APK/AAB/IPA скористайтесь інструкціями в розділі "Мобільний застосунок (Expo)" у `README.md` (EAS Build).

With these steps the project builds on a VPS and restarts automatically after each update.
