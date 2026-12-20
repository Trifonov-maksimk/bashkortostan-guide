from fastapi import FastAPI

from .assistant import router as assistant_router

app = FastAPI(
    title="AI Service",
    description="ИИ-помощник туристического путеводителя Башкортостана",
    version="1.0.0"
)

app.include_router(assistant_router)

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
