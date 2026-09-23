"""Allowed delivery formats by category; source files are stored, never executed."""
IMAGE = ['.png', '.jpg', '.jpeg', '.webp']
CODE = ['.py', '.js', '.ts', '.jsx', '.tsx', '.html', '.css', '.json', '.sql', '.md', '.txt',
        '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.php', '.rb', '.vue', '.svelte',
        '.yaml', '.yml', '.toml', '.xml', '.ipynb', '.zip']
TEXT_SOURCE = set(CODE) - {'.zip'}
POLICY = {
    'web-design': IMAGE + ['.pdf', '.psd', '.zip'],
    'youtube': IMAGE, 'thumbnail': IMAGE, 'banner': IMAGE,
    'logo': IMAGE + ['.pdf', '.psd'],
    'social': IMAGE + ['.gif', '.psd', '.zip'],
    '3d': IMAGE + ['.mp4', '.zip'],
    'motion': ['.mp4', '.gif', '.zip'],
    'video-editing': ['.mp4', '.zip'],
    'coding': CODE,
}
def delivery_formats(slug):
    return POLICY.get(slug, list(dict.fromkeys(IMAGE + ['.gif', '.pdf', '.psd', '.mp4'] + CODE)))
