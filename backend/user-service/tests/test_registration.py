import unittest

from pydantic import ValidationError

from app.schemas import PasswordChangeRequest, UserRegister, password_strength_score


class RegistrationValidationTests(unittest.TestCase):
    def test_registration_accepts_a_strong_password(self):
        registration = UserRegister(
            email="traveler@example.com",
            password="StrongPassword123!",
        )

        self.assertEqual(registration.email, "traveler@example.com")
        self.assertGreaterEqual(password_strength_score(registration.password), 4)

    def test_registration_rejects_password_without_enough_character_classes(self):
        with self.assertRaises(ValidationError):
            UserRegister(
                email="traveler@example.com",
                password="alllowercase123",
            )

    def test_registration_rejects_password_shorter_than_ten_characters(self):
        with self.assertRaises(ValidationError):
            UserRegister(
                email="traveler@example.com",
                password="Abc123!xy",
            )

    def test_password_change_requires_a_strong_new_password(self):
        changed = PasswordChangeRequest(
            current_password="OldPassword123!",
            new_password="NewStrongPassword456!",
        )
        self.assertGreaterEqual(password_strength_score(changed.new_password), 4)

    def test_password_change_rejects_a_weak_new_password(self):
        with self.assertRaises(ValidationError):
            PasswordChangeRequest(
                current_password="OldPassword123!",
                new_password="weakpassword123",
            )


if __name__ == "__main__":
    unittest.main()
