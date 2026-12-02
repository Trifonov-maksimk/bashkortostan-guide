import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from import_document_places import parse_second_doc, split_title_and_description


class DocumentImportTests(unittest.TestCase):
    def test_title_and_description_split_at_editorial_dash(self):
        name, description = split_title_and_description(
            "1. Шихан Юрактау - представляет собой уникальный природный памятник."
        )

        self.assertEqual(name, "Шихан Юрактау")
        self.assertEqual(description, "представляет собой уникальный природный памятник.")

    def test_repeated_title_suffix_is_removed(self):
        name, description = split_title_and_description(
            "- Озеро Упканкуль Упканкуль — уникальное озеро-старица."
        )

        self.assertEqual(name, "Озеро Упканкуль")
        self.assertTrue(description.startswith("уникальное"))

    def test_docx_import_extracts_structured_visitor_fields(self):
        document_xml = '''<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t>Категория: природные достопримечательности</w:t></w:r></w:p>
            <w:p><w:r><w:t>1. Голубое озеро — природный объект с чистой водой.</w:t></w:r></w:p>
            <w:p><w:r><w:t>Расположение: г. Стерлитамак, 53.621579, 55.966174, на территории предусмотрена парковка на 20 мест.</w:t></w:r></w:p>
            <w:p><w:r><w:t>Ближайшая автобусная остановка: Сквер, 2 мин пешком</w:t></w:r></w:p>
            <w:p><w:r><w:t>Режим работы: ежедневно 09:00-18:00, телефон - +7 917 000 00 00</w:t></w:r></w:p>
            <w:p><w:r><w:t>Сайт: https://example.org, ВК - https://vk.ru/example</w:t></w:r></w:p>
            <w:p><w:r><w:t>Как добраться: автобусом до остановки Сквер.</w:t></w:r></w:p>
            <w:p><w:r><w:t>Далее пройти 200 метров.</w:t></w:r></w:p>
          </w:body>
        </w:document>'''
        with tempfile.TemporaryDirectory() as temp_dir:
            document_path = Path(temp_dir) / "places.docx"
            with zipfile.ZipFile(document_path, "w") as archive:
                archive.writestr("word/document.xml", document_xml)

            rows = parse_second_doc(document_path)

        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["name"], "Голубое озеро")
        self.assertEqual(row["latitude"], 53.621579)
        self.assertEqual(row["longitude"], 55.966174)
        self.assertIn("парковка", row["parking_info"])
        self.assertEqual(row["public_transport"], "Сквер, 2 мин пешком")
        self.assertIn("09:00-18:00", row["opening_hours"])
        self.assertTrue(row["phone"].startswith("+7"))
        self.assertEqual(row["website_url"], "https://example.org")
        self.assertEqual(row["social_links"], ["https://vk.ru/example"])
        self.assertIn("Далее пройти", row["access_info"])


if __name__ == "__main__":
    unittest.main()
