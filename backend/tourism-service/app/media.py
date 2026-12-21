"""Normalize photos before saving them to public or moderated storage."""
import hashlib
import io
import os
import re
import tempfile
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse
from PIL import Image, ImageOps


MEDIA_DIR = Path(os.getenv("PLACE_MEDIA_DIR", Path(__file__).resolve().parents[1] / "uploads"))
PREFIX = "/media/places/"
FILENAME = re.compile(r"[0-9a-f]{64}\.webp")
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 30_000_000
MAX_SIDE = 2048


def is_upload(value: str) -> bool:
    if not value.startswith(PREFIX):
        return False
    filename = value[len(PREFIX):]
    return bool(FILENAME.fullmatch(filename)) and (MEDIA_DIR / filename).is_file()


async def read_photo(request: Request) -> tuple[bytes, str]:
    media_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media_type not in FORMATS:
        raise HTTPException(415, "Выберите фотографию в формате JPEG, PNG или WebP.")
    message = "Размер фотографии не должен превышать 10 МБ."
    try:
        length = int(request.headers.get("content-length", "0"))
    except ValueError as exc:
        raise HTTPException(400, "Некорректный размер файла.") from exc
    if length > MAX_BYTES:
        raise HTTPException(413, message)
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, message)
        content.extend(chunk)
    if not content:
        raise HTTPException(422, "Выбран пустой файл.")
    return bytes(content), FORMATS[media_type]


def normalize_photo(content: bytes, expected_format: str) -> bytes:
    try:
        with Image.open(io.BytesIO(content), formats=[expected_format]) as source:
            if source.width * source.height > MAX_PIXELS:
                raise HTTPException(413, "Выберите снимок с разрешением до 30 мегапикселей.")
            if getattr(source, "is_animated", False):
                raise HTTPException(422, "Анимированные изображения не поддерживаются.")
            source.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            ImageOps.exif_transpose(source, in_place=True)
            photo = source.convert("RGBA" if source.has_transparency_data else "RGB")
            photo.info.clear()
            output = io.BytesIO()
            photo.save(output, format="WEBP", quality=86)
    except Image.DecompressionBombError as exc:
        raise HTTPException(413, "Слишком большое разрешение фотографии.") from exc
    except (OSError, SyntaxError, ValueError, OverflowError) as exc:
        raise HTTPException(422, "Не удалось прочитать фото. Проверьте формат и целостность файла.") from exc

    return output.getvalue()


def store_photo(content: bytes, expected_format: str) -> str:
    return PREFIX + save_image(normalize_photo(content, expected_format), MEDIA_DIR)


def save_image(encoded: bytes, directory: Path) -> str:
    name = hashlib.sha256(encoded).hexdigest() + ".webp"
    target = directory / name
    try:
        directory.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            tmp = tempfile.NamedTemporaryFile(dir=directory, delete=False)
            try:
                with tmp:
                    tmp.write(encoded)
                Path(tmp.name).replace(target)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
    except OSError as exc:
        raise HTTPException(503, "Не удалось сохранить фотографию в хранилище.") from exc
    return name


def serve_photo(filename: str) -> FileResponse:
    if not FILENAME.fullmatch(filename) or not (MEDIA_DIR / filename).is_file():
        raise HTTPException(404, "Фотография не найдена")
    return FileResponse(MEDIA_DIR / filename, media_type="image/webp", headers={
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
    })
