"""Create a local configuration without showing secrets in terminal output."""
import secrets
from pathlib import Path


def main():
    target = Path(__file__).resolve().parent.parent / '.env'
    if target.exists():
        print('.env already exists; it has not been changed.')
        return
    target.write_text(
        '# Paste your BotFather token here. Never commit this file.\n'
        'TELEGRAM_BOT_TOKEN=\n'
        f'JWT_SECRET={secrets.token_urlsafe(48)}\n'
        f'ADMIN_PASSWORD={secrets.token_urlsafe(24)}\n'
        'PUBLIC_APP_URL=\n', encoding='utf-8')
    print('Created .env. Add TELEGRAM_BOT_TOKEN there. Admin password is saved in ADMIN_PASSWORD.')


if __name__ == '__main__':
    main()
