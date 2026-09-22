import os


def validate_cloud_config():
    if os.getenv('APP_ENV') != 'production':
        return
    required = ('JWT_SECRET', 'ADMIN_PASSWORD', 'DATABASE_URL', 'TELEGRAM_BOT_TOKEN',
                'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY')
    missing = [name for name in required if not os.getenv(name, '').strip()]
    if missing:
        raise RuntimeError('Missing server settings: ' + ', '.join(missing))
    if len(os.environ['JWT_SECRET']) < 32 or len(os.environ['ADMIN_PASSWORD']) < 12:
        raise RuntimeError('JWT_SECRET requires 32+ characters; ADMIN_PASSWORD requires 12+')
    if not os.environ['DATABASE_URL'].startswith(('postgres://', 'postgresql://', 'postgresql+psycopg://')):
        raise RuntimeError('Production requires persistent PostgreSQL, not SQLite')
    if os.getenv('STORAGE_BACKEND') != 'supabase':
        raise RuntimeError('Production requires STORAGE_BACKEND=supabase')
    if not (os.getenv('PUBLIC_APP_URL') or os.getenv('RENDER_EXTERNAL_URL')):
        raise RuntimeError('PUBLIC_APP_URL or RENDER_EXTERNAL_URL is required')
