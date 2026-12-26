# Мій розклад

Повноцінний приклад застосунку для керування розкладом навчальних груп.

- **Backend**: Node.js + Express + TypeScript, SQLite, JWT-аутентифікація, bcrypt.
- **Frontend**: React + TypeScript (Vite), React Router, Zustand, React DnD.

## Скріншоти

### Розклад занять
![Розклад занять](docs/screenshots/schedule.png)

### Аналітика та статистика
![Аналітика](docs/screenshots/analytics.png)

### Панель адміністратора
![Панель адміністратора](docs/screenshots/admin-panel.png)

## Швидкий старт

```bash
# встановлення залежностей
cd backend
npm install

cd ../frontend
npm install
```

### Запуск середовища розробки

У двох терміналах запустіть бекенд і фронтенд:

```bash
# бекенд
cd backend
npm run dev

# фронтенд
cd ../frontend
npm run dev
```

За замовчуванням бекенд працює на `http://localhost:4000`, фронтенд — на `http://localhost:5173`. Vite проксіює API-запити на бекенд.

### Тести та перевірки

```bash
# бекенд: типізація та тести
cd backend
npm run lint
npm test

# фронтенд: типізація та білд
cd ../frontend
npm run lint
npm run build
```

## Конфігурація середовища

Бекенд читає змінні з `.env` (див. `.env.example`):

- `PORT` — порт HTTP-сервера (за замовчуванням `4000`)
- `JWT_SECRET` — секрет для підпису токенів
- `DB_FILE` — шлях до файлу SQLite (за замовчуванням `data.sqlite` в каталозі `backend`)
- `WEB_PUSH_PUBLIC_KEY` / `WEB_PUSH_PRIVATE_KEY` — VAPID-ключі для push-сповіщень (згенеруйте через `npx web-push generate-vapid-keys`)
- `WEB_PUSH_SUBJECT` — контактний рядок для VAPID (наприклад, `mailto:admin@example.com`)

## Розгортання на VPS / онлайн

- Повний детальний гайд: [`DEPLOYMENT.md`](./DEPLOYMENT.md).
- Мінімальний план для Ubuntu 22.04+ (Node.js 20, systemd):

```bash
# 1. клонування на сервері
sudo mkdir -p /var/www/schedule && sudo chown $USER:$USER /var/www/schedule
cd /var/www/schedule
git clone https://github.com/drkt00/schedule.git .

# 2. налаштування середовища
cat > backend/.env <<'EOF'
NODE_ENV=production
PORT=4000
JWT_SECRET=change_this_secret
DB_FILE=/var/www/schedule/backend/data.sqlite
EOF

# 3. збірка фронту+беку
chmod +x scripts/deploy.sh
dos2unix scripts/deploy.sh 2>/dev/null || true
./scripts/deploy.sh

# 4. запускаємо systemd сервіс (приклад у DEPLOYMENT.md)
sudo nano /etc/systemd/system/schedule.service
sudo systemctl daemon-reload
sudo systemctl enable --now schedule.service

# 5. (необов'язково) налаштовуємо nginx/certbot для HTTPS
```

Після кожного оновлення проєкту на сервері достатньо виконати:

```bash
cd /var/www/schedule
git pull
./scripts/deploy.sh
sudo systemctl restart schedule.service
```

### 1. Підготовка сервера

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential

# встановлюємо Node.js LTS (20.x) через nvm
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.nvm/nvm.sh
nvm install 20
nvm use 20

# (необов'язково) встановлюємо pnpm/yarn, якщо плануєте їх використовувати
```

Окрема інструкція нижче зберігається як довідка, але переважно рекомендовано користуватися скриптом `scripts/deploy.sh` та сервісом systemd зі згаданих команд.

## Можливості бекенда

- `POST /auth/register` — реєстрація користувача (пароль хешується bcrypt, перший акаунт автоматично стає `dean`, усі наступні — `student`; поле групи заповнюється пізніше).
- `POST /auth/login` — вхід і отримання JWT-токена.
- `GET /schedule` (`groupId` необов'язан) — перегляд розкладу (доступно будь-якій авторизованій ролі).
- `GET /schedule/:id` — перегляд конкретного запису.
- `POST /schedule`, `PUT /schedule/:id`, `DELETE /schedule/:id` — CRUD операції для деканату (роль `dean`).

## Можливості фронтенда

- Сторінка авторизації з перемиканням між входом та реєстрацією.
- Сховище стану на Zustand з персистенцією токена.
- Захищені маршрути (редактор доступний лише ролі `dean`).
- Drag-and-drop редактор розкладу (React DnD):
  - створення, редагування, видалення пар;
  - переміщення між днями/часами;
  - робота з двома тижневими варіантами (1-й / 2-й) із чітко визначеними часовими слотами;
  - фільтрація за типом тижня й групою.

## Структура проєкту

```text
backend/
  src/
    app.ts          # конфігурація Express-додатку
    index.ts        # точка входу
    db.ts           # ініціалізація SQLite
    middleware/     # JWT-аутентифікація та guard ролей
    routes/         # /auth і /schedule
    __tests__       # інтеграційні тести (Vitest + supertest)
frontend/
  src/
    api/            # клієнти HTTP
    components/     # UI-компоненти та drag-and-drop
    pages/          # AuthPage та ScheduleEditorPage
    store/          # Zustand-магазин авторизації
    types.ts        # спільні типи
docs/
  screenshots/      # скріншоти для документації
```

## Корисні поради

- Файл БД створюється автоматично при першому зверненні.
- Тестовий запуск використовує in-memory SQLite (`vitest` виставляє `DB_FILE=:memory:`).
- Для drag-and-drop використовується HTML5 backend; у Safari слід вмикнути підтримку drag-and-drop.
- Часові інтервали занять зафіксовані (1-8 пара, 08:00-19:40), а варіативність розкладу реалізована через два чергуючі тижні.

## Ліцензія

Проєкт поширюється під ліцензією **Apache License 2.0** — детальніше див. файл [`LICENSE`](./LICENSE).