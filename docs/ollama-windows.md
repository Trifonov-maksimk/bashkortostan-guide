# Локальный помощник «БашГида» на Windows

Для первого запуска подойдёт Qwen3 4B через Ollama. На проверенном ноутбуке установлена GeForce RTX 3050 Laptop с 4 ГБ видеопамяти. Файл модели занимает 2,5 ГБ. При работе дополнительно нужна память для обработки запроса. Скорость можно проверить на примере ниже. [Карточка модели](https://ollama.com/library/qwen3:4b)

## 1. Установить Ollama

Скачай установщик для Windows, запусти его и открой Ollama из меню «Пуск». Затем открой **новое окно PowerShell**. Команды можно выполнять из любой папки. [Скачать Ollama](https://ollama.com/download/windows)

```powershell
ollama --version
ollama pull qwen3:4b
ollama list
```

Загрузка закончена, когда в выводе последней команды появится `qwen3:4b`. Модель хранится на компьютере. Для её локальных ответов ключ API не требуется.

## 2. Получить ответ по-русски

Вставь блок целиком в PowerShell. Пример передаёт модели одну учебную карточку и вопрос туриста.

```powershell
$body = @{
    model = 'qwen3:4b'
    stream = $false
    think = $false
    options = @{ num_ctx = 2048; num_predict = 120 }
    messages = @(
        @{ role = 'system'; content = 'Ты помощник БашГида. Отвечай по-русски, кратко, только по переданным карточкам. Если сведений нет, прямо скажи об этом.' }
        @{ role = 'user'; content = 'Карточка: Шихан Торатау, Ишимбайский район. Цена не указана. В каком районе находится Торатау и сколько стоит посещение?' }
    )
} | ConvertTo-Json -Depth 5

$reply = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:11434/api/chat' -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
$reply.message.content
'Время ответа: {0:N1} с' -f ($reply.total_duration / 1e9)
ollama ps
```

Ожидаемый смысл ответа — «Торатау находится в Ишимбайском районе. В карточке цена не указана». Повтори блок второй раз для оценки скорости после загрузки модели в память. В колонке `PROCESSOR` команды `ollama ps` видно, использует ли модель GPU. Если ответ слишком медленный, скачай `ollama pull qwen3:1.7b` и замени значение `model` в примере на `qwen3:1.7b`. Этот вариант занимает 1,4 ГБ. [API чата](https://docs.ollama.com/api/chat) · [Ollama FAQ](https://docs.ollama.com/faq) · [Модель 1.7B](https://ollama.com/library/qwen3:1.7b)

## 3. Проверить доступ из «БашГида»

Запусти Docker Desktop. Если контейнер ИИ-сервиса ещё не запущен, выполни из PowerShell:

```powershell
cd D:\Projects\bashkortostan-guide
docker compose --env-file .env -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.mailpit.yml up -d ai-service
```

Запроси список локальных моделей из контейнера:

```powershell
docker exec bashkortostan-ai-service python -c "import json, urllib.request; print([m['name'] for m in json.load(urllib.request.urlopen('http://host.docker.internal:11434/api/tags', timeout=5))['models']])"
```

Если видишь `qwen3:4b`, сервису доступна модель. Если запрос в Windows работает, а здесь возникает ошибка соединения, запиши её текст. Это отдельная проверка связи Docker с Windows. Адрес `127.0.0.1` внутри контейнера указывает на сам контейнер. [Сеть Docker Desktop](https://docs.docker.com/desktop/features/networking/networking-how-tos/)

## 4. Задать вопрос на сайте

Запросы поездок и вопросы о конкретных условиях посещения обрабатываются по данным каталога без вызова модели. Например, попробуйте «Маршрут из Уфы на природу на 8 часов» и «В Шульган-Таш можно с собакой?». [Принцип подбора](discover.md) описывает ограничения по времени и ценам.

Оставь Ollama и Docker Desktop запущенными. При обновлении проекта пересобери ИИ-сервис из корневой папки:

```powershell
docker compose --env-file .env -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.mailpit.yml up -d --build ai-service
```

Открой [БашГид](http://127.0.0.1:5173/), нажми «Спросить БашГида» и введи «В каком районе находится Торатау?». После ответа задай уточнение «А сколько стоит посещение?». Сервис передаёт модели текущий вопрос, предыдущую пару реплик и до трёх карточек публичного каталога. Под ответом можно раскрыть ссылки на эти карточки. При закрытии окна история диалога очищается. Если Ollama недоступна, поиск по каталогу показывает совпавшие карточки с явным указанием режима. Если не отвечает Tourism Service, помощник сообщает об ошибке.
