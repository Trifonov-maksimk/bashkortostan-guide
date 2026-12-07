import os
import unittest
from unittest.mock import patch

from app.email_service import EmailDeliveryError, send_password_reset_email


class PasswordResetEmailTests(unittest.TestCase):
    @patch.dict(os.environ, {
        "SMTP_HOST": "mailpit",
        "SMTP_PORT": "1025",
        "SMTP_FROM_EMAIL": "no-reply@bashkortostan.test",
        "SMTP_STARTTLS": "false",
        "SMTP_USE_SSL": "false",
        "SMTP_USER": "",
        "SMTP_PASSWORD": "",
    }, clear=True)
    @patch("app.email_service.smtplib.SMTP")
    def test_reset_email_uses_configured_smtp_and_expiring_link(self, smtp_class):
        send_password_reset_email(
            "traveler@example.com",
            "http://localhost:5173/reset-password?token=example-token",
        )

        smtp = smtp_class.return_value.__enter__.return_value
        smtp.starttls.assert_not_called()
        smtp.send_message.assert_called_once()
        message = smtp.send_message.call_args.args[0]
        self.assertEqual(message["To"], "traveler@example.com")
        self.assertIn("Восстановление пароля", message["Subject"])
        self.assertIn("30 минут", message.get_content())
        self.assertIn("http://localhost:5173/reset-password?token=example-token", message.get_content())

    @patch.dict(os.environ, {}, clear=True)
    def test_reset_email_requires_smtp_configuration(self):
        with self.assertRaises(EmailDeliveryError):
            send_password_reset_email("traveler@example.com", "http://localhost/reset")


if __name__ == "__main__":
    unittest.main()
