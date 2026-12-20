FROM python:3.13-slim

WORKDIR /app

COPY backend/tourism-service/requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

COPY backend/tourism-service/app ./app
COPY backend/tourism-service/alembic.ini ./alembic.ini
COPY backend/tourism-service/migrations ./migrations
COPY backend/tourism-service/scripts ./scripts
COPY backend/tourism-service/seed.py ./seed.py
COPY backend/tourism-service/data ./data

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
