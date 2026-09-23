TOPICS = [
    {'id': 'thumbnails', 'name': 'Превью и баннеры', 'categories': ['youtube', 'thumbnail', 'banner']},
    {'id': 'branding', 'name': 'Логотипы и брендинг', 'categories': ['logo', 'social']},
    {'id': 'web-design', 'name': 'Веб-дизайн и интерфейсы', 'categories': ['web-design']},
    {'id': 'social', 'name': 'Оформление соцсетей', 'categories': ['social', 'banner']},
    {'id': '3d', 'name': '3D-графика', 'categories': ['3d']},
    {'id': 'motion', 'name': 'Моушн-дизайн', 'categories': ['motion']},
    {'id': 'editing', 'name': 'Монтаж видео', 'categories': ['video-editing']},
    {'id': 'python', 'name': 'Python-разработка', 'categories': ['coding']},
    {'id': 'frontend', 'name': 'Frontend / JavaScript / TypeScript', 'categories': ['coding']},
    {'id': 'backend', 'name': 'Backend-разработка', 'categories': ['coding']},
    {'id': 'bots', 'name': 'Telegram-боты и автоматизация', 'categories': ['coding']},
    {'id': 'mobile', 'name': 'Мобильная разработка', 'categories': ['coding']},
    {'id': 'other-code', 'name': 'Другая разработка', 'categories': ['coding']},
    {'id': 'other', 'name': 'Другие услуги', 'categories': ['other']},
]
TOPIC_MAP = {item['id']: item for item in TOPICS}

def matches(topics, category, specialization=''):
    if specialization:
        return specialization in topics
    return any(category in TOPIC_MAP.get(topic, {}).get('categories', []) for topic in topics)
