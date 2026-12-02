"""Extract attraction records from DOCX source files and import a reviewed manifest."""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


SERVICE_ROOT = str(Path(__file__).resolve().parents[1])
if SERVICE_ROOT not in sys.path:
    sys.path.insert(0, SERVICE_ROOT)

WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
NS = {"w": WORD_NS}
LABELS = (
    "расположение:", "адрес:", "режим работы:", "график работы:",
    "ближайшая автобусная остановка:", "ближайшая ж/д остановка:",
    "ближайшая трамвайная остановка:", "сайт", "социальные сети:",
    "как добраться:", "источник:", "категория:",
)
DESCRIPTION_OPENERS = (
    "уникальный", "уникальная", "уникальное", "уникальные", "главный",
    "главная", "главное", "главные", "живописный", "живописная",
    "живописное", "потрясающая", "потрясающий", "потрясающее", "крупный",
    "крупная", "важнейшая", "ценнейший", "редчайший", "удивительный",
    "удивительная", "великолепный", "великолепная", "уютный", "уютная",
    "старинный", "старинная", "седьмого", "самый", "самая", "самое",
    "остатки", "древний", "древнее", "древняя", "монументальный",
    "локация", "одна из", "один из", "одиноко", "тихое", "длинный",
    "небольшой", "исторический", "крупнейший", "затерянное",
    "всемирно", "старинное", "старейшее", "самобытное", "когда-то", "это ",
    "расположена", "расположен", "считается", "символы", "известное", "село чандар",
)
NAME_ALIASES = {
    "гора торатау": "Шихан Торатау",
    "мечеть суфия (кантюковская мечеть)": "Мечеть Суфия",
    "историческая площадь (сквер им. салавата юлаева)": "Сквер Салавата Юлаева (Историческая площадь)",
    "сквер салавата юлаева": "Сквер Салавата Юлаева (Историческая площадь)",
    "купеческое": "Купеческое село Бедеева Поляна",
    "аудиогид «стерлитамак купеческий» (не совсем достопримечательность, но тоже будет полезно)": "Аудиогид «Стерлитамак купеческий»",
}


def read_docx(path: Path) -> list[tuple[str, bool]]:
    with zipfile.ZipFile(path) as archive:
        root = ET.fromstring(archive.read("word/document.xml"))
    paragraphs: list[tuple[str, bool]] = []
    for paragraph in root.findall(".//w:body/w:p", NS):
        text = "".join(node.text or "" for node in paragraph.findall(".//w:t", NS))
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        bold = any(run.find("./w:rPr/w:b", NS) is not None for run in paragraph.findall("./w:r", NS))
        paragraphs.append((text, bold))
    return paragraphs


def split_title_and_description(text: str) -> tuple[str, str]:
    value = re.sub(r"^\s*(?:\d+[.:]?\s+|[-–—]\s*)", "", text).strip()
    lowered = value.casefold()
    matches = [
        match
        for opener in DESCRIPTION_OPENERS
        if (match := re.search(rf"\s+(?={re.escape(opener)})", lowered)) and match.start() > 8
    ]
    if matches:
        match = min(matches, key=lambda candidate: candidate.start())
        title = value[:match.start()].strip(" .—-")
        description = value[match.start():].strip()
        for delimiter in (" — ", " – ", " - "):
            if delimiter in title:
                title_part, tail = title.rsplit(delimiter, 1)
                title = title_part.strip()
                description = tail.strip() + " " + description
                break
        return remove_repeated_title_suffix(title), description
    for delimiter in (" — ", " – ", " - "):
        if delimiter in value:
            title, description = value.split(delimiter, 1)
            if 2 <= len(title.strip()) <= 200:
                return remove_repeated_title_suffix(title.strip().rstrip(". ")), description.strip()
    return value[:200].strip(" .—-"), ""


def remove_repeated_title_suffix(title: str) -> str:
    words = title.split()
    for size in range(min(len(words) // 2, 8), 0, -1):
        if [word.casefold() for word in words[-2 * size:-size]] == [word.casefold() for word in words[-size:]]:
            return " ".join(words[:-size])
    return title


def category_slug(name: str) -> str:
    value = name.casefold()
    if any(word in value for word in ("парки", "скверы", "набережные", "природные достопримечательности")):
        return "nature"
    if "терм" in value or "оздоровительн" in value:
        return "wellness"
    if "промышленный туризм" in value:
        return "culture"
    if any(word in value for word in ("музей", "галере", "театр", "аудиогид", "пивоварн", "туристско-информационный центр", "туроператор")):
        return "culture"
    if any(word in value for word in ("мечет", "монастыр", "храм", "церк", "истор", "мавзол", "памятник", "дом купца", "вокзал", "городищ", "усадьб", "семинар", "завод", "мельниц", "скульптур", "аптек", "училищ", "школа", "старый город")):
        return "history"
    return "nature"


def clean_name(value: str) -> str:
    value = re.sub(r"\s+", " ", value).strip(" .,:;—–-")
    value = re.sub(r"^(?:\d+[.:]?\s+|[-–—]\s*)", "", value)
    return value[:200].strip()


def parse_first_doc(path: Path) -> list[dict]:
    rows: list[dict] = []
    current: dict | None = None
    region = "Республика Башкортостан"

    def flush() -> None:
        nonlocal current
        if current:
            rows.append(current)
            current = None

    for text, bold in read_docx(path):
        value = text.strip()
        if value.casefold() == "достопримечательности":
            continue
        if re.fullmatch(r"[А-ЯЁ][А-Яа-яЁё -]+район:?", value):
            flush()
            region = value.rstrip(":").strip()
            continue
        if value.casefold().startswith(("источник:", "как добраться до ", "как добраться?")):
            continue
        if value.startswith("— «") and current:
            current["description_parts"].append(value)
            continue
        if value.casefold().startswith(("+ ссылка", "и тд", "тут кьюар")):
            continue
        if value.casefold().startswith("важно!"):
            if current:
                current["description_parts"].append(value)
            continue
        if value.startswith("🌐"):
            if current:
                bare_domain = re.search(r"\b([a-z0-9.-]+\.(?:com|ru|рф))\b", value, re.IGNORECASE)
                if bare_domain and not current.get("website_url"):
                    current["website_url"] = "https://" + bare_domain.group(1)
            continue
        if value.startswith("📍"):
            if current:
                coordinates = re.search(r"(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)", value)
                if coordinates:
                    current["latitude"] = float(coordinates.group(1))
                    current["longitude"] = float(coordinates.group(2))
                phone = re.search(r"(?:\+7|8)[\d\s()\-]{8,}", value)
                if phone:
                    current["phone"] = re.sub(r"\s+", " ", phone.group(0)).strip()
                links = re.findall(r"https?://[^\s,;]+", value)
                if links and not current.get("website_url"):
                    current["website_url"] = links[0].rstrip(".)]")
                bare_domain = re.search(r"\b([a-z0-9.-]+\.(?:com|ru|рф))\b", value, re.IGNORECASE)
                if bare_domain and not current.get("website_url"):
                    current["website_url"] = "https://" + bare_domain.group(1)
                if "ул." in value.casefold():
                    current["address"] = re.sub(r"\+7[\d\s()\-]+.*$", "", value.replace("📍", "")).strip(" ,")[:300]
            continue
        if value.casefold().startswith("izi.travel/"):
            if current and not current.get("website_url"):
                current["website_url"] = "https://" + value
            continue
        if re.match(r"^https?://", value, re.IGNORECASE):
            if current and not current.get("website_url"):
                current["website_url"] = value.rstrip(".)]")[:1000]
            continue

        is_list_entry = bool(re.match(r"^(?:\d+[.:]?\s+|[-–—]\s*)", value))
        short_heading = len(value) <= 90 and not value.endswith(":") and not value.casefold().startswith(LABELS)
        combined_entry = is_list_entry
        if combined_entry:
            flush()
            name, description = split_title_and_description(value)
            name = clean_name(name)
            if not name:
                continue
            current = {
                "name": name,
                "description_parts": [description] if description else [],
                "region": region,
                "category_slug": category_slug(name),
            }
        elif short_heading and (current is None or not bold):
            flush()
            current = {
                "name": clean_name(value),
                "description_parts": [],
                "region": region,
                "category_slug": category_slug(value),
            }
        elif current:
            if value.casefold().startswith("как добраться:"):
                current["access_info"] = value.split(":", 1)[1].strip()
            elif not value.casefold().startswith(("источник:", "https://", "http://")):
                coordinates = re.search(r"(?:координаты\s*)?:?\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)", value, re.IGNORECASE)
                if coordinates:
                    current["latitude"] = float(coordinates.group(1))
                    current["longitude"] = float(coordinates.group(2))
                current["description_parts"].append(value)

    flush()
    for row in rows:
        if row.get("name") == "Музей Салавата Юлаева" and any("Музей камня имени Ивана Скуина" in part for part in row["description_parts"]):
            row["description_parts"] = []
    return finalize_rows(rows)


def parse_second_doc(path: Path) -> list[dict]:
    rows: list[dict] = []
    current: dict | None = None
    subcategory = ""
    region = "Стерлитамакский район"

    def flush() -> None:
        nonlocal current
        if current:
            rows.append(current)
            current = None

    def begin(text: str) -> None:
        nonlocal current
        flush()
        name, description = split_title_and_description(text)
        name = clean_name(name)
        if not name:
            return
        current = {
            "name": name,
            "description_parts": [description] if description else [],
            "region": region,
            "category_slug": category_slug(subcategory),
        }

    for index, (text, _bold) in enumerate(read_docx(path)):
        value = text.strip()
        folded = value.casefold()
        if folded.startswith("категория:"):
            flush()
            subcategory = value.split(":", 1)[1].strip()
            continue
        if folded.startswith("расположение:"):
            if current:
                location = value.split(":", 1)[1].strip()
                parking = re.search(r"(на территории[^.]*парковк[^.]*)", location, re.IGNORECASE)
                if parking:
                    current["parking_info"] = parking.group(1).strip()[:500]
                    location = location[:parking.start()].strip(" ,;")
                coordinates = re.search(r"(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)", location)
                if coordinates:
                    current["latitude"] = float(coordinates.group(1))
                    current["longitude"] = float(coordinates.group(2))
                    location = (location[:coordinates.start()] + location[coordinates.end():]).strip(" ,;")
                current["address"] = location[:300] or None
            continue
        if folded.startswith(("ближайшая автобусная остановка:", "ближайшая ж/д остановка:", "ближайшая трамвайная остановка:")):
            if current:
                current["public_transport"] = value.split(":", 1)[1].strip()[:500]
            continue
        if folded.startswith(("режим работы:", "график работы:")):
            if current:
                schedule = value.split(":", 1)[1].strip()
                phone_match = re.search(r"(?:телефон\s*[-:]?\s*)?((?:\+7|8)[\d\s()\-]{8,})", schedule)
                if phone_match:
                    current["phone"] = re.sub(r"\s+", " ", phone_match.group(1)).strip()
                    schedule = (schedule[:phone_match.start()] + schedule[phone_match.end():]).strip(" ,;.-")
                current["opening_hours"] = schedule[:200] or None
            continue
        if folded.startswith(("сайт", "социальные сети:")):
            if current:
                links = re.findall(r"https?://[^\s,;]+", value)
                links = [link.rstrip(".)]") for link in links]
                if folded.startswith("сайт") and links:
                    current["website_url"] = links[0][:1000]
                    current["social_links"] = links[1:]
                else:
                    current["social_links"] = links
            continue
        if folded.startswith("как добраться:"):
            if current:
                current["access_info"] = value.split(":", 1)[1].strip()
            continue
        if folded.startswith("совет:"):
            if current:
                season = re.search(r"врем[а-я]*[^.]*?[-–—]\s*([^.;]+)", value, re.IGNORECASE)
                if season:
                    current["best_season"] = season.group(1).strip()[:150]
                current["description_parts"].append(value)
            continue
        if folded.startswith(("+ ссылка", "источник:", "http://", "https://", "(тут ")):
            continue
        if re.match(r"^\d+[.:]?\s+", value):
            begin(value)
            continue
        if current is None and subcategory.casefold().startswith("аудиогид"):
            current = {
                "name": "Аудиогид «Стерлитамак купеческий»",
                "description_parts": [],
                "region": region,
                "category_slug": "culture",
            }
        elif current is None and re.search(r"\s[-—–]\s", value) and len(value) > 100:
            begin(value)
        if current:
            if current.get("access_info") and not folded.startswith(("расположение:", "ближайшая ", "режим работы:", "график работы:", "сайт", "социальные сети:")):
                current["access_info"] += " " + value
                continue
            if folded.startswith("добраться можно"):
                current["access_info"] = value
                continue
            if value.startswith("Расположение:"):
                continue
            current["description_parts"].append(value)

    flush()
    return finalize_rows(rows)


def finalize_rows(rows: list[dict]) -> list[dict]:
    result: list[dict] = []
    by_name: dict[str, dict] = {}
    for row in rows:
        name = clean_name(row.pop("name", ""))
        if not name:
            continue
        name = NAME_ALIASES.get(name.casefold(), name)
        key = re.sub(r"[^а-яa-z0-9]+", "", name.casefold())
        description = "\n\n".join(part.strip() for part in row.pop("description_parts", []) if part.strip())
        if not description:
            description = name + " — достопримечательность Республики Башкортостан."
        paragraphs = [part.strip() for part in description.split("\n\n") if part.strip()]
        lead = paragraphs[0] if paragraphs else description
        if len(lead) < 120 and lead[:1].islower() and len(paragraphs) > 1:
            lead = paragraphs[1]
        sentences = re.split(r"(?<=[.!?])\s+", lead, maxsplit=2)
        first_end = 2 if sentences[0].casefold().endswith(("д.", "ул.", "г.", "им.", "п.")) and len(sentences) > 1 else 1
        short_description = " ".join(sentences[:first_end]).strip()
        if len(short_description) < 8:
            short_description = lead[:497].rstrip() + ("…" if len(lead) > 497 else "")
        if short_description[:1].islower():
            short_description = name + " — " + short_description
        data = {
            "name": name,
            "short_description": short_description[:500],
            "description": description,
            "region": row.pop("region", "Республика Башкортостан"),
            "category_slug": row.pop("category_slug", "nature"),
            **{key: value for key, value in row.items() if value not in (None, "", [])},
        }
        existing = by_name.get(key)
        if existing:
            if len(data["description"]) > len(existing["description"]):
                existing["description"] = data["description"]
                existing["short_description"] = data["short_description"]
            for field in ("address", "latitude", "longitude", "opening_hours", "phone", "website_url", "social_links", "public_transport", "parking_info", "access_info", "best_season"):
                if data.get(field) and not existing.get(field):
                    existing[field] = data[field]
        else:
            by_name[key] = data
            result.append(data)
    return result


def slugify(value: str) -> str:
    replacements = {"ж": "zh", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch", "ю": "yu", "я": "ya", "ё": "yo"}
    value = value.casefold()
    for source, target in replacements.items():
        value = value.replace(source, target)
    table = str.maketrans({"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "ь": "", "ъ": "", "ы": "y", "э": "e"})
    value = value.translate(table)
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", value).strip("-")[:220] or "new-place"


def import_manifest(path: Path) -> tuple[int, int, int]:
    from sqlalchemy import select

    from app.database import SessionLocal
    from app.models import Attraction, Category, Region

    manifest = json.loads(path.read_text(encoding="utf-8"))
    category_data = {
        "nature": ("Природные объекты", "Горы, озёра, водопады, пещеры и природные территории."),
        "history": ("Исторические места", "Исторические и археологические объекты."),
        "culture": ("Культурные объекты", "Музеи, памятники и культурные достопримечательности."),
        "wellness": ("Оздоровительный отдых", "Термальные комплексы и места для оздоровительного отдыха."),
    }
    db = SessionLocal()
    inserted = updated = 0
    try:
        categories = {item.slug: item for item in db.scalars(select(Category))}
        regions = {item.name.casefold(): item for item in db.scalars(select(Region))}
        for row in manifest:
            category_slug_value = row["category_slug"]
            category_name, category_description = category_data[category_slug_value]
            category = categories.get(category_slug_value)
            if category is None:
                category = Category(name=category_name, slug=category_slug_value, description=category_description)
                db.add(category)
                db.flush()
                categories[category_slug_value] = category
            region_name = row["region"]
            region = regions.get(region_name.casefold())
            if region is None:
                region = Region(name=region_name, region_type="район", description="Территория Республики Башкортостан.")
                db.add(region)
                db.flush()
                regions[region_name.casefold()] = region
            slug = slugify(row["name"])
            attraction = db.scalar(select(Attraction).where(Attraction.slug == slug))
            if attraction is None:
                attraction = db.scalar(select(Attraction).where(Attraction.name.ilike(row["name"])))
            values = {
                "name": row["name"],
                "slug": slug,
                "short_description": row["short_description"],
                "description": row["description"],
                "category_id": category.id,
                "region_id": region.id,
            }
            for field in ("address", "latitude", "longitude", "opening_hours", "phone", "website_url", "social_links", "public_transport", "parking_info", "access_info", "best_season"):
                if row.get(field) not in (None, "", []):
                    values[field] = row[field]
            if attraction is None:
                db.add(Attraction(**values))
                inserted += 1
            else:
                for field, value in values.items():
                    if field == "slug":
                        continue
                    setattr(attraction, field, value)
                updated += 1
        db.commit()
        return inserted, updated, len(manifest)
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--first-doc", type=Path)
    parser.add_argument("--second-doc", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--import-json", type=Path)
    args = parser.parse_args()
    if args.import_json:
        inserted, updated, total = import_manifest(args.import_json)
        print(f"Импортировано: новых {inserted}, обновлено {updated}, всего записей {total}.")
        return
    if not args.first_doc or not args.second_doc or not args.output:
        parser.error("укажите оба DOCX и путь --output либо --import-json")
    rows = parse_first_doc(args.first_doc) + parse_second_doc(args.second_doc)
    rows = finalize_rows(rows)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Подготовлено записей: {len(rows)} -> {args.output}")


if __name__ == "__main__":
    main()
