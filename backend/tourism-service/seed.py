from sqlalchemy import select

from app.database import SessionLocal
from app.models import Category, Region, Attraction, TouristRoute, RouteStop


def seed():
    db = SessionLocal()

    try:
        categories_data = [
            ("Природные объекты", "nature", "Горы, озёра, водопады, пещеры и природные территории."),
            ("Исторические места", "history", "Исторические и археологические объекты."),
            ("Культурные объекты", "culture", "Музеи, памятники и культурные достопримечательности."),
        ]

        categories = {}

        for name, slug, description in categories_data:
            item = db.scalar(select(Category).where(Category.slug == slug))

            if item is None:
                item = Category(
                    name=name,
                    slug=slug,
                    description=description,
                )
                db.add(item)
                db.flush()

            categories[slug] = item

        regions_data = [
            ("Бурзянский район", "район"),
            ("Абзелиловский район", "район"),
            ("Ишимбайский район", "район"),
            ("Стерлитамакский район", "район"),
            ("Мелеузовский район", "район"),
            ("Учалинский район", "район"),
        ]

        regions = {}

        for name, region_type in regions_data:
            item = db.scalar(select(Region).where(Region.name == name))

            if item is None:
                item = Region(
                    name=name,
                    region_type=region_type,
                    description="Территория Республики Башкортостан.",
                )
                db.add(item)
                db.flush()

            regions[name] = item

        attractions_data = [
            {
                "name": "Шихан Торатау",
                "slug": "toratau",
                "short_description": "Один из известных геологических и природных символов Башкортостана.",
                "description": "Торатау — одиночная гора-шихан, известная своими природными и геологическими особенностями. Перед посещением следует проверить действующие правила доступа и охраны территории.",
                "category": "nature",
                "region": "Ишимбайский район",
                "latitude": 53.55,
                "longitude": 56.08,
                "duration": 180,
                "season": "Весна, лето, осень",
            },
            {
                "name": "Шихан Юрактау",
                "slug": "yuraktau",
                "short_description": "Известная гора-шихан на территории Башкортостана.",
                "description": "Юрактау относится к знаменитым башкирским шиханам. Объект интересен природным ландшафтом и геологическим наследием региона.",
                "category": "nature",
                "region": "Стерлитамакский район",
                "latitude": 53.63,
                "longitude": 56.09,
                "duration": 180,
                "season": "Весна, лето, осень",
            },
            {
                "name": "Озеро Банное (Яктыкуль)",
                "slug": "lake-bannoe",
                "short_description": "Популярное озеро и место отдыха в Абзелиловском районе.",
                "description": "Банное, также известное под названием Яктыкуль, — одно из известных озёр Башкортостана. Подходит для знакомства с природой Зауралья и отдыха.",
                "category": "nature",
                "region": "Абзелиловский район",
                "latitude": 53.59,
                "longitude": 58.63,
                "duration": 240,
                "season": "Лето, зима",
            },
            {
                "name": "Водопад Гадельша",
                "slug": "gadelsha-waterfall",
                "short_description": "Живописный водопад в горной части Башкортостана.",
                "description": "Водопад Гадельша — природная достопримечательность, расположенная в Учалинском районе. Сезонность и доступность маршрута зависят от погоды.",
                "category": "nature",
                "region": "Учалинский район",
                "latitude": 53.55,
                "longitude": 58.55,
                "duration": 180,
                "season": "Весна, лето",
            },
            {
                "name": "Пещера Шульган-Таш",
                "slug": "shulgan-tash",
                "short_description": "Знаменитая пещера с древними наскальными изображениями.",
                "description": "Шульган-Таш — известный природный и культурно-исторический объект Башкортостана. Посещение регулируется правилами охраняемой территории и музея-заповедника.",
                "category": "history",
                "region": "Бурзянский район",
                "latitude": 53.04,
                "longitude": 57.06,
                "duration": 180,
                "season": "Весна, лето, осень",
            },
            {
                "name": "Национальный парк Башкирия",
                "slug": "bashkiria-national-park",
                "short_description": "Охраняемая природная территория с лесами, горами и водными объектами.",
                "description": "Национальный парк «Башкирия» — территория для экологического и познавательного туризма. Для посещения отдельных маршрутов могут действовать специальные правила.",
                "category": "nature",
                "region": "Мелеузовский район",
                "latitude": 53.05,
                "longitude": 56.55,
                "duration": 300,
                "season": "Весна, лето, осень",
            },
        ]

        attractions = {}

        for data in attractions_data:
            item = db.scalar(
                select(Attraction).where(Attraction.slug == data["slug"])
            )

            if item is None:
                item = Attraction(
                    name=data["name"],
                    slug=data["slug"],
                    short_description=data["short_description"],
                    description=data["description"],
                    category_id=categories[data["category"]].id,
                    region_id=regions[data["region"]].id,
                    latitude=data["latitude"],
                    longitude=data["longitude"],
                    duration_minutes=data["duration"],
                    best_season=data["season"],
                    address=None,
                    image_url=None,
                    opening_hours=None,
                    ticket_price=None,
                )
                db.add(item)
                db.flush()

            attractions[data["slug"]] = item

        route = db.scalar(
            select(TouristRoute).where(TouristRoute.slug == "natural-heritage")
        )

        if route is None:
            route = TouristRoute(
                name="Природное наследие Башкортостана",
                slug="natural-heritage",
                description="Демонстрационный маршрут по известным природным достопримечательностям республики. Перед поездкой необходимо самостоятельно проверить транспортную доступность и режим посещения объектов.",
                duration_hours=24,
                difficulty="средний",
                start_point="Республика Башкортостан",
                end_point="Республика Башкортостан",
            )
            db.add(route)
            db.flush()

            route_stops = [
                ("toratau", 1),
                ("yuraktau", 2),
                ("lake-bannoe", 3),
                ("gadelsha-waterfall", 4),
            ]

            for slug, position in route_stops:
                db.add(
                    RouteStop(
                        route_id=route.id,
                        attraction_id=attractions[slug].id,
                        position=position,
                        notes="Демонстрационная остановка маршрута.",
                    )
                )

        db.commit()

        print("Демонстрационные данные успешно добавлены.")
        print(f"Категорий: {len(categories)}")
        print(f"Регионов: {len(regions)}")
        print(f"Достопримечательностей: {len(attractions)}")
        print("Туристический маршрут: создан или уже существует.")

    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed()
