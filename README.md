# Schedule Manager

Повноцінний приклад застосунку для керування розкладом навчальних груп.

- **Backend**: Node.js + Express + TypeScript, SQLite, JWT-аутентифікація, bcrypt.
- **Frontend**: React + TypeScript (Vite), React Router, Zustand, React DnD.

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

## Розгортання на VPS

Актуальний покроковий гайд дивіться у файлі [`DEPLOYMENT.md`](./DEPLOYMENT.md) — там описано встановлення залежностей, скрипт `scripts/deploy.sh`, systemd-сервіс і сценарії оновлення.

Нижче наведено мінімальний сценарій для Ubuntu 22.04+ із systemd. За потреби адаптуйте під вашу ОС.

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

### 2. Клонування коду та залежності

```bash
git clone https://github.com/<your-account>/schedule.git
cd schedule

# бекенд
cd backend
npm install

# фронтенд
cd ../frontend
npm install
```

### 3. Налаштування середовища

```bash
cd ../backend
cp .env.example .env
nano .env   # відредагуйте PORT, JWT_SECRET, DB_FILE за потреби

# для зберігання бази в окремому місці можете вказати абсолютний шлях, наприклад:
# DB_FILE=/var/lib/schedule/data.sqlite
```

### 4. Збирання застосунку

```bash
# побудова фронтенда (результат у frontend/dist)
cd ../frontend
npm run build

# побудова бекенда (результат у backend/dist)
cd ../backend
npm run build
```

Після цих команд Express автоматично почне віддавати статичні файли з `frontend/dist`,
а API доступне як за прямими маршрутами (`/auth`, `/schedule`), так і через префікс `/api`.

### 5. Запуск та перевірка

```bash
cd backend
NODE_ENV=production npm run start

# у новому терміналі: перевіряємо
curl http://localhost:4000/health
# має повернути {"status":"ok"}
```

Якщо ви відкриєте `http://<IP-сервера>:4000` у браузері, має відобразитися зібраний фронтенд.

### 6. Сервіс під systemd (опційно)

Створіть файл `/etc/systemd/system/schedule.service`:

```ini
[Unit]
Description=Schedule fullstack app
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/schedule/backend
ExecStart=/bin/bash -lc "source /home/ubuntu/.nvm/nvm.sh && nvm use 20 && NODE_ENV=production npm run start"
Restart=on-failure
Environment=PORT=4000

[Install]
WantedBy=multi-user.target
```

Далі активуйте сервіс:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now schedule.service
sudo systemctl status schedule.service
```

Журнали можна переглядати командою `journalctl -u schedule.service -f`.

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

```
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
```

## Корисні поради

- Файл БД створюється автоматично при першому зверненні.
- Тестовий запуск використовує in-memory SQLite (`vitest` виставляє `DB_FILE=:memory:`).
- Для drag-and-drop використовується HTML5 backend; у Safari слід вмикнути підтримку drag-and-drop.
- Часові інтервали занять зафіксовані (1-8 пара, 08:00-19:40), а варіативність розкладу реалізована через два чергуючі тижні.

## Ліцензія

Проєкт створений як навчальний приклад та може вільно модифікуватися у відповідності до потреб.
