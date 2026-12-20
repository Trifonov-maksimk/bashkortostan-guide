# БашГид · путеводитель по Башкортостану

[Исходный аудит](docs/audit.md) · [Архитектура, API и проверки](docs/sprint.md) · [Локальная модель](docs/ollama-windows.md)

## Локальная разработка

Из корня проекта в PowerShell с Docker Desktop и Node.js 24. Нужен локальный файл конфигурации по образцу `.env.example` с параметрами трёх PostgreSQL и подписи JWT. Для существующих томов сохраните прежние параметры доступа. Vite запускается отдельно.

```powershell
$stack = @('--env-file', '.env', '-f', 'infrastructure/docker-compose.yml', '-f', 'infrastructure/docker-compose.mailpit.yml')
docker compose @stack config -q
docker compose @stack build
docker compose @stack up -d --wait user-db tourism-db ai-db mailpit
docker compose @stack run --rm --no-deps user-service alembic upgrade head
docker compose @stack run --rm --no-deps tourism-service alembic upgrade head
docker compose @stack up -d --wait
Set-Location frontend-ui
npm ci
npm run dev
```

Откройте [портал](http://localhost:5173) и [Mailpit](http://localhost:8025). Выберите один хост для всей сессии. Ссылки из писем ведут на localhost. Если администраторов ещё нет, доступна [первичная настройка](http://localhost:5173/setup-admin). Mailpit перехватывает локальную почту. Используйте этот вариант только на локальной машине, без публичного туннеля.

## Наполнение каталога

У каждого из 54 районов и 21 города есть свои места с координатами и ссылками на источники. Для обновления существующей базы со второго или третьего спринта пересоберите и перезапустите Tourism, обновите файлы фронтенда и выполните только команды проверки и применения подборки ниже.

В [редакторе](http://localhost:5173/admin?catalog=all) доступны фильтры [без фотографий](http://localhost:5173/admin?catalog=photos) и [без координат](http://localhost:5173/admin?catalog=points). [Очередь сверки](docs/catalog-review.md) содержит места с неоднозначными названиями или расположением.

После миграций запустите в отдельном терминале из корня проекта. Первые две команды нужны только на пустой базе. Импорт исходного документа обновляет совпадающие записи и может затереть правки редакторов.

```powershell
docker exec bashkortostan-tourism-service python seed.py
docker exec bashkortostan-tourism-service python -m scripts.import_document_places --import-json data/document_places.json
```

На подготовленной базе проверьте план, затем примените подборку в одной транзакции. В конце проверьте результат через запущенный Vite.

```powershell
docker exec bashkortostan-tourism-service python -m scripts.load_catalog
docker exec bashkortostan-tourism-service python -m scripts.load_catalog --apply
python infrastructure/check_catalog.py
```

[Источники, правила обновления и результаты проверки](docs/catalog.md) · [Фотографии и лицензии](http://localhost:5173/credits)

## Карты

Переключатель открывает карту точек Leaflet или административную SVG-карту. На карте точек есть кластеризация, фильтры, поиск, фотографии и ссылки. На административной карте работают Tab, Enter и пробел. Поле `map_key` связывает контуры с районами и городами в БД. В списке доступны 54 района и 21 город. Для 12 городов без отдельного контура поле `parent_id` указывает на район. Страницы территорий доступны по `/regions/{id}`. Реки и дороги на схеме условны.

На общей карте доступны перемещение и масштабирование, поиск по местам, фильтры по территории и категории. При создании места в панели `/admin` координаты можно указать кликом по карте или перетаскиванием метки; поля широты и долготы также можно заполнить вручную.

Главная страница загружает активные маршруты из tourism-service (`GET /routes`). Фильтр учитывает все остановки по выбранной территории. Из списка остановок можно открыть карточку места или его метку на карте.

## Панель администратора

Вкладка «Пользователи» показывает участников с поиском по имени, логину и почте. Карточка профиля содержит статус почты и роль, а также комментарии участника со статусом модерации. Доступ к пользовательским данным и комментариям проверяется backend-сервисами.
