# Мій розклад

Повноцінний приклад застосунку для керування розкладом навчальних груп.

- **Backend**: Node.js + Express + TypeScript, SQLite, JWT-аутентифікація, bcrypt.
- **Frontend**: React + TypeScript (Vite), React Router, Zustand, React DnD.
- **Mobile**: Expo SDK 54 (React Native 0.81, React 19), React Navigation, Zustand, axios API-клієнт.

## Швидкий старт

```bash
# встановлення залежностей
cd backend
npm install

cd ../frontend
npm install

cd ../mobile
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

# мобільний застосунок (Expo)
cd ../mobile
npm run start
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

# мобільний застосунок
cd ../mobile
npm run lint
```

## Конфігурація середовища

Бекенд читає змінні з `.env` (див. `.env.example`):

- `PORT` — порт HTTP-сервера (за замовчуванням `4000`)
- `JWT_SECRET` — секрет для підпису токенів
- `DB_FILE` — шлях до файлу SQLite (за замовчуванням `data.sqlite` в каталозі `backend`)
- `WEB_PUSH_PUBLIC_KEY` / `WEB_PUSH_PRIVATE_KEY` — VAPID-ключі для push-сповіщень (згенеруйте через `npx web-push generate-vapid-keys`)
- `WEB_PUSH_SUBJECT` — контактний рядок для VAPID (наприклад, `mailto:admin@example.com`)

## Мобільний застосунок (Expo)

> Застосунок використовує Expo SDK 54. Для локального тестування переконайтесь, що на пристрої встановлено Expo Go з підтримкою SDK 54 (або зберіть власний dev client через EAS).

### Конфігурація API

1. Створіть у каталозі `mobile` файл `.env` (або додайте змінну в CI) зі значенням

  ```bash
  EXPO_PUBLIC_API_URL="https://your-server.example.com/api"
  ```

  Якщо бекенд працює локально, у мережі потрібно проксінг/тунель (`http://<IP>:4000/api`).

2. Після зміни URL перезапустіть Expo (`npx expo start --clear`), щоб нове значення потрапило до бандла.

### Запуск на пристрої

- `npm run start` відкриває Expo Dev Tools. Для реального пристрою проскануйте QR-код (iOS/Android) — важливо, щоб телефон і машина були в одній мережі.
- Для емулятора використовуйте `npm run android` або `npm run ios` (потребує налаштованих SDK/Xcode).

### Покроковий запуск мобільного клієнта локально

1. **Підніміть бекенд** (потрібен для авторизації та даних):

  ```bash
  cd backend
  npm install
  npm run dev
  ```

2. **(Опційно) запустіть веб-фронтенд** — не обовʼязково для мобільного клієнта, але зручно для перевірок:

  ```bash
  cd frontend
  npm install
  npm run dev
  ```

3. **Налаштуйте URL API для мобільного застосунку**. Створіть у папці `mobile` файл `.env`:

  ```bash
  EXPO_PUBLIC_API_URL="http://<ваш-IP>:4000/api"
  ```

  - На Windows знайдіть локальну IP-адресу командою `ipconfig` і підставте її замість `<ваш-IP>`.
  - Якщо використовуєте тунель чи віддалений сервер — впишіть його URL.

4. **Встановіть залежності мобільного клієнта** (один раз):

  ```bash
  cd mobile
  npm install
  ```

5. **Очистіть кеш (за потреби) та запустіть Expo**:

  ```bash
  npx expo start --clear
  ```

6. **Відкрийте застосунок**:

  - У новій вкладці браузера відкриються Expo Dev Tools.
  - Для фізичного пристрою встановіть Expo Go, проскануйте QR-код і дочекайтесь бандла.
  - Для емулятора/симулятора натисніть `a` (Android) або `i` (iOS) у терміналі.

7. **Переконайтеся, що мобільний клієнт бачить бекенд**. Якщо виникають помилки мережі:

  - Перевірте, що телефон і компʼютер у одній мережі Wi-Fi.
  - На Windows дозвольте Node.js у брандмауері.
  - Оновіть `EXPO_PUBLIC_API_URL` та перезапустіть Expo при змінах IP.
  - Для автономних білдів APK/AAB оновіть також `mobile/app.json` → `expo.extra.apiUrl`, щоб вказати бойовий бекенд (це значення використовується, коли `EXPO_PUBLIC_API_URL` недоступне під час виконання).
  - Якщо Metro повідомляє про відсутні залежності, виконайте `npm install` і `npx expo-doctor` у каталозі `mobile`.

### Створення незалежної збірки

1. У `mobile/app.json` замініть `extra.eas.projectId` на реальний ID вашого проєкту в Expo.
2. Встановіть EAS CLI та увійдіть у свій акаунт:

  ```bash
  npm install -g eas-cli
  eas login
  ```

3. Запустіть білд, щоб отримати автономний APK/AAB або IPA:

  ```bash
  cd mobile
  eas build --platform android --profile production
  # або для iOS (потребує акаунта Apple Developer)
  eas build --platform ios --profile production
  ```

4. Артефакти можна завантажити з панелі Expo — їх можна інсталювати без Expo Go, тож мобільний клієнт повністю незалежний від веб-версії.

EAS конфігурацію зберігає файл `mobile/eas.json`. Для внутрішніх збірок можна використати профілі `development` чи `preview`.

## Розгортання на VPS / онлайн

- Повний детальний гайд: [`DEPLOYMENT.md`](./DEPLOYMENT.md).
- Мінімальний план для Ubuntu 22.04+ (Node.js 20, systemd):

```bash
# 1. клонування на сервері
sudo mkdir -p /var/www/schedule && sudo chown $USER:$USER /var/www/schedule
cd /var/www/schedule
git clone https://github.com/<your-account>/schedule.git .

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
