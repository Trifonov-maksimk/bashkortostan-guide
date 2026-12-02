from fastapi import FastAPI

app = FastAPI(
    title="AI Service",
    description="ИИ-помощник туристического путеводителя Башкортостана",
    version="1.0.0"
)

@app.get("/")
def root():
    return {
        "service": "AI Service",
        "message": "Сервис искусственного интеллекта работает"
    }

@app.get("/health")
def health():
    return {
        "status": "healthy",
        "service": "ai-service"
    }
