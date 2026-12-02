FROM python:3.13-slim

WORKDIR /app

COPY backend/user-service/requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

COPY backend/user-service/app ./app
COPY backend/user-service/alembic.ini ./alembic.ini
COPY backend/user-service/migrations ./migrations

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]