import os
import smtplib
import ssl
from email.message import EmailMessage


class EmailDeliveryError(RuntimeError):
    pass


def _send_email(email: str, subject: str, body: str) -> None:
    host = os.getenv("SMTP_HOST", "").strip()
    if not host:
        raise EmailDeliveryError("SMTP_HOST is not configured")

    try:
        port = int(os.getenv("SMTP_PORT", "587"))
        timeout = float(os.getenv("SMTP_TIMEOUT", "10"))
    except ValueError as exc:
        raise EmailDeliveryError("Invalid SMTP settings") from exc

    sender = os.getenv("SMTP_FROM_EMAIL", "").strip()
    if not sender:
        raise EmailDeliveryError("SMTP_FROM_EMAIL is not configured")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = email
    message.set_content(body)

    username = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    use_ssl = os.getenv("SMTP_USE_SSL", "false").strip().lower() in {"1", "true", "yes", "on"}
    use_starttls = os.getenv("SMTP_STARTTLS", "true").strip().lower() in {"1", "true", "yes", "on"}

    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=timeout, context=ssl.create_default_context()) as smtp:
                if username:
                    smtp.login(username, password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=timeout) as smtp:
                smtp.ehlo()
                if use_starttls:
                    smtp.starttls(context=ssl.create_default_context())
                    smtp.ehlo()
                if username:
                    smtp.login(username, password)
                smtp.send_message(message)
    except (OSError, smtplib.SMTPException) as exc:
        raise EmailDeliveryError("Could not deliver email") from exc


def send_verification_email(email: str, verification_url: str) -> None:
    _send_email(
        email,
        "Подтвердите адрес электронной почты — БашГид",
        "Здравствуйте!\n\n"
        "Чтобы завершить регистрацию в БашГиде, подтвердите адрес электронной почты "
        "по ссылке:\n"
        f"{verification_url}\n\n"
        "Ссылка действует 24 часа. Если вы не регистрировались, просто удалите это письмо.",
    )


def send_password_reset_email(email: str, reset_url: str) -> None:
    _send_email(
        email,
        "Восстановление пароля — БашГид",
        "Здравствуйте!\n\n"
        "Чтобы задать новый пароль для БашГида, откройте ссылку:\n"
        f"{reset_url}\n\n"
        "Ссылка действует 30 минут и может быть использована только один раз. "
        "Если вы не запрашивали восстановление, удалите это письмо — пароль не изменится.",
    )
