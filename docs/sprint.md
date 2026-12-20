# БашГид · устройство и проверка локальной версии

Результаты первого спринта приведены для истории. Актуальные данные и результаты второго спринта собраны в [отчёте о каталоге и маршрутах](catalog.md).

## Разделение сервисов

| Сервис | Данные и доступ | Проверка |
| --- | --- | --- |
| [User](http://localhost:8001/docs) | PostgreSQL user-db. Вход, подтверждение почты, сброс, VK, профиль и права. User сам принимает решение о роли. | /health/database, ревизия 20261219_06 |
| [Tourism](http://localhost:8002/docs) | PostgreSQL tourism-db. Каталог, маршруты, заявки и отзывы. Для приватных операций передаёт cookie на /users/me по HTTP, таймаут 4 с. | /health/database, ревизия 20261219_05 |
| [AI](http://localhost:8003/docs) | Читает активные места по HTTP из Tourism по 100 записей, 8 с на запрос. Отправляет до трёх совпадений локальной Ollama, таймаут 45 с. ai-db сохранена, история в неё не записывается. | /health проверяет процесс. Зависимости проверяет сценарий чата. |

Vite направляет /auth, /users и /admin/users в User. Для /tourism-api и /ai-api отрезает префикс. В production настройте reverse proxy и VITE_USER_API_URL, VITE_TOURISM_API_URL, VITE_AI_API_URL под свои адреса. Для SPA нужен возврат index.html по клиентским маршрутам. Пользовательские cookie должны доходить и до Tourism. Не публикуйте Vite, Mailpit, БД и первичную настройку. См. [задачи выпуска](../TASKS.md).

## Контракты

- PATCH /users/me меняет только display_name (1–150 символов). Роль меняется через PATCH /admin/users/{id}/role администратором. JWT, выпущенные до привязки sid, требуют повторного входа. Новые JWT и cookie проверяются по общей отзываемой сессии. Выход возвращает 204.
- GET /auth/vk/start и /auth/vk/callback используют одноразовое состояние, cookie на callback, PKCE, device_id, обмен кода и запрос профиля по access_token. Требуются зарегистрированные VK_ID_CLIENT_ID и точный VK_ID_REDIRECT_URI. Без идентификатора интерфейс сообщает об отсутствии настройки. Сверка параметров проведена по [исходникам VK ID SDK](https://github.com/VKCOM/vkid-web-sdk/blob/master/src/auth/auth.ts). Авторизация с реальным провайдером не проверена. Для реальных писем нужны параметры SMTP, без локального override.
- GET /attractions поддерживает q, category_id, region_id, season (точное значение best_season), sort (name, photos, newest, duration), limit 1–100 и offset. GET /attractions/by-slug/{slug} возвращает карточку, photos, facts, photo_credit и coordinate_source. Подборка второго спринта содержит 56 локальных обложек. Для четырёх старых карточек без фотографий API поддерживает резервные изображения.
- GET /attractions/{id}/reviews принимает limit 1–100 и offset. total включает все опубликованные отзывы, rating_count только оценки. Среднее по всем одобренным оценкам независимо от страницы. POST /submissions/comments, PATCH и DELETE /submissions/comments/{id} требуют сессию. После изменения отзыв снова на проверке.
- POST /submissions/places принимает name, content, category_id, region_id, latitude, longitude, дополнительно extra_info и photos (до восьми HTTPS-ссылок по 500 символов). Хранение файлов не предусмотрено. Проверяйте права на фото и ссылки при модерации. После одобрения extra_info попадает в access_info.
- PATCH /admin/submissions/{id} принимает status (approved или rejected) и admin_note до 500 символов. У отзывов можно изменить решение. Заявка на новое место обрабатывается один раз. DELETE /admin/attractions/{id} архивирует запись с сохранением данных. Для остановок активных маршрутов возвращается 409. POST /admin/attractions/{id}/restore восстанавливает публикацию.
- GET /routes и GET /routes/{id} возвращают упорядоченные остановки с местами, категориями и районами. POST /chat принимает question, опционально previous_question и previous_answer. В режиме без Ollama явно отмечаются результаты поиска. При недоступном каталоге ответ 503.
- Миграция Tourism добавляет nullable photos и facts местам, photos и extra_info заявкам. Миграция User убирает users_email_key только при сохранении уникального индекса ix_users_email. Рабочие записи не перезаписываются.

## Проверки в PowerShell

Из корня, после локальной сборки образов по README. Тестовые исходники монтируются только для чтения. Для каждой команды проверяйте код завершения.

```powershell
foreach ($service in 'user-service','tourism-service','ai-service') {
  docker run --rm --network none --mount "type=bind,source=$PWD\backend\$service,target=/app,readonly" -e DATABASE_URL=sqlite:// "infrastructure-$service" python -B -m unittest discover -s tests
  if ($LASTEXITCODE) { throw "Ошибка тестов $service" }
}
docker exec bashkortostan-user-service alembic check
docker exec bashkortostan-tourism-service alembic check
npm --prefix frontend-ui run lint
npm --prefix frontend-ui run build
```

Изолированный сценарий поднимает отдельные PostgreSQL на tmpfs, Mailpit и по экземпляру каждого API. Нет опубликованных портов и внешней сети. Проверяются миграции с нуля, регистрация, верификация письма, вход, смена имени, отказ в правах, маршруты, модерация, рейтинг, архивирование, поиск без модели, выход и отзыв токена.

```powershell
$env:TEST_PASSWORD = [guid]::NewGuid().ToString('N')
$env:TEST_KEY = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$test = @('-p', ('bashgid-test-' + [guid]::NewGuid().ToString('N')), '-f', 'infrastructure/compose.test.yml')
try {
  docker compose @test up --build --abort-on-container-exit --exit-code-from check --attach check
  if ($LASTEXITCODE) { throw 'Ошибка интеграционного теста' }
} finally {
  docker compose @test down
  Remove-Item Env:TEST_PASSWORD, Env:TEST_KEY
}
```

## Что ещё нужно перед публикацией

Проверить тестовые записи и демонстрационный маршрут у редактора. Добавить верифицированные координаты, фото и факты через админку. Для точной подложки нужны геоданные с известной проекцией. Нужны лимиты запросов на внешнем прокси, фиксация Python-зависимостей, нагрузочная проверка и тесты реального VK ID на целевом домене. При росте каталога выделить облегчённую выдачу маркеров и кэш поиска. Протестировать ответы с реальной моделью отдельно от режима поиска.

## Проверка первого спринта 19 декабря 2026

- 45 тестов в Docker прошли (20 User, 22 Tourism, 3 AI). Есть предупреждение Starlette об устаревающем использовании httpx в TestClient. Интеграционный сценарий с отдельными PostgreSQL и Mailpit завершился с кодом 0. Он выявил и помог устранить расхождение уникальности email на чистой базе и отсутствие статуса 204 в ответе logout.
- Все семь локальных контейнеров в состоянии healthy. В обеих прикладных БД current совпал с head, alembic check не нашёл расхождений. Открыты все 115 публичных карточек по slug и по каждой проверен ответ отзывов. Детали единственного маршрута совпали со списком. Пять приватных запросов гостя получили 401.
- ESLint, tsc, Vite и git diff --check прошли. В браузере проверены ширины 320, 390, 768, 912, 1024, 1280 и 1440 на главной. На 320 проверены также вход, регистрация, предложение, страницы гостя в кабинете и админке, карточка озера. Выбор территории клавишей Enter, фильтр района, загрузка второй страницы, переходы с карты и из маршрута, светлая и тёмная темы, Escape и поиск без модели проверены вручную через браузер. Полный сценарий с авторизованным администратором проверен через API.
- Проверка исходников по шаблонам ключей и URL с паролем не нашла совпадений. Это ограниченная проверка, без чтения секретов, полного сканирования истории Git или пентеста.
- Данные на момент проверки сохранились. Из 115 опубликованных записей у 17 заданы обе координаты и у 4 есть обложки. API содержит 13 территорий. В SVG доступны все 54 района и 9 городов. Связи и отсутствующие фотографии автоматически не создавались.

## Изменённые файлы спринта

Перечень учитывает правки поверх уже начатой работы в рабочем дереве.

- backend/user-service — app/main.py, app/schemas.py, app/security.py, app/dependencies.py, migrations/versions/20261219_06_email_uniqueness.py, tests/test_auth_persistence.py.
- backend/tourism-service — Dockerfile, app/main.py, app/models.py, app/schemas.py, migrations/versions/20261219_04_place_media.py, tests/test_admin_attraction_edit.py, tests/test_reviews.py.
- backend/ai-service — app/assistant.py и tests/test_assistant.py.
- frontend-ui — vite.config.ts, src/App.tsx, src/explore.css, src/tourismApi.ts, src/AccountPage.tsx, src/AdminPage.tsx, src/AttractionPage.tsx, src/SuggestPlacePage.tsx, src/RegionMap.tsx, src/TourismMap.tsx, src/CoordinatePickerMap.tsx.
- infrastructure — docker-compose.yml, docker-compose.mailpit.yml, compose.test.yml, test_flow.py.
- Документация — README.md, docs/audit.md, docs/sprint.md, docs/ollama-windows.md.
