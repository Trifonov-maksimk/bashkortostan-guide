# Локальная разработка

Для локальной регистрации письма перехватывает Mailpit, поэтому они не уходят реальным адресатам.

Запустите frontend и сервисы командой:

```powershell
docker compose --env-file .env --env-file .env.local-tunnel -f infrastructure/docker-compose.yml -f infrastructure/docker-compose.mailpit.yml up -d --build user-service tourism-service mailpit
```

Откройте интерфейс сайта на `http://localhost:5173`, а локальный почтовый ящик — на `http://localhost:8025`. Для первого администратора откройте `http://localhost:5173/setup-admin`, укажите надёжный пароль и подтвердите адрес по ссылке из Mailpit.

Локальная настройка SMTP находится в `infrastructure/docker-compose.mailpit.yml`; она переопределяет SMTP-параметры только при подключении этого compose-файла.
