"""Review attachments are visible only through the current moderation decision."""
import logging
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import ValidationError
from starlette.datastructures import UploadFile

from app import media
from app.models import CommunitySubmission
from app.schemas import CommentSubmissionCreate, CommentSubmissionUpdate

LIMIT = 4


@dataclass
class Attachments:
    keep: list[str]
    files: list[UploadFile]

    def save(self, review: CommunitySubmission) -> None:
        if any(url not in (review.photos or []) for url in self.keep):
            raise HTTPException(422, "Можно сохранить только фотографии этого отзыва.")
        images = []
        for file in self.files:
            fmt = media.FORMATS.get(file.content_type)
            if not fmt:
                raise HTTPException(415, "Выберите JPEG, PNG или WebP.")
            if not file.size:
                raise HTTPException(422, "Выбран пустой файл.")
            if file.size > media.MAX_BYTES:
                raise HTTPException(413, "Выберите непустой файл до 10 МБ.")
            images.append(media.normalize_photo(file.file.read(), fmt))
        urls = self.keep.copy()
        for image in images:
            name = media.save_image(image, directory(review.id))
            urls.append(f"/media/reviews/{review.id}/{name}")
        review.photos = list(dict.fromkeys(urls))


@asynccontextmanager
async def read_form(request: Request, model: type[CommentSubmissionCreate] | type[CommentSubmissionUpdate]):
    # Reject oversized requests before the multipart parser starts spooling files.
    length = request.headers.get("content-length", "")
    if not length.isdecimal():
        raise HTTPException(411, "Укажите размер запроса.")
    if int(length) > LIMIT * media.MAX_BYTES + 65536:
        raise HTTPException(413, "Слишком большой размер фотографий.")
    async with request.form(max_files=LIMIT, max_fields=LIMIT + 3, max_part_size=16384) as form:
        files = form.getlist("files")
        keep = form.getlist("keep")
        if len(files) + len(keep) > LIMIT:
            raise HTTPException(422, "К отзыву можно прикрепить до 4 фотографий.")
        if not all(isinstance(f, UploadFile) for f in files) or not all(isinstance(u, str) for u in keep):
            raise HTTPException(422, "Неверный формат вложения.")
        try:
            payload = model.model_validate({k: v for k, v in form.items() if k not in ("files", "keep")})
        except ValidationError as exc:
            raise HTTPException(422, "Проверьте место, оценку и текст отзыва (3–3000 символов).") from exc
        yield payload, Attachments(keep, files)


def directory(review_id: int) -> Path:
    return media.MEDIA_DIR / "reviews" / str(review_id)


def remove_unused(review_id: int, urls: set[str]) -> None:
    for url in urls:
        name = url.rsplit("/", 1)[-1]
        if media.FILENAME.fullmatch(name):
            try:
                (directory(review_id) / name).unlink(missing_ok=True)
            except OSError:
                logging.getLogger(__name__).warning("Failed to remove photo of review %d", review_id)


def serve(review: CommunitySubmission | None, filename: str) -> FileResponse:
    if (not review or review.kind != "comment" or not media.FILENAME.fullmatch(filename)
            or f"/media/reviews/{review.id}/{filename}" not in (review.photos or [])
            or not (directory(review.id) / filename).is_file()):
        raise HTTPException(404, "Фотография не найдена")
    return FileResponse(directory(review.id) / filename, media_type="image/webp", headers={
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    })
