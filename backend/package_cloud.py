"""Build a source-only deploy archive using an explicit allowlist, never .env/data."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent


def source_files():
    top = ['Dockerfile', '.dockerignore', '.gitignore', 'render.yaml', 'README.md',
           'DEPLOY.md', 'TELEGRAM.md', '.env.example', '.env.cloud.example',
           'start.ps1', 'stop.ps1', 'start-telegram.ps1']
    files = [ROOT / name for name in top]
    for pattern in ['backend/*.py', 'backend/requirements*.txt', 'backend/tests/*.py',
                    'frontend/src/**/*.ts', 'frontend/src/**/*.tsx', 'frontend/src/**/*.css',
                    'frontend/e2e/*.ts', '.github/workflows/*.yml']:
        files.extend(ROOT.glob(pattern))
    for name in ['package.json', 'package-lock.json', 'index.html', 'tsconfig.json',
                 'vite.config.ts', 'tailwind.config.js', 'postcss.config.js', 'playwright.config.ts']:
        files.append(ROOT / 'frontend' / name)
    return sorted(set(files))


def main():
    destination = ROOT / 'release'
    destination.mkdir(exist_ok=True)
    archive = destination / 'desgo-cloud.zip'
    files = source_files()
    with ZipFile(archive, 'w', ZIP_DEFLATED) as out:
        for path in files:
            out.write(path, path.relative_to(ROOT).as_posix())
    print(f'Created release/desgo-cloud.zip: {len(files)} source files, {archive.stat().st_size} bytes; no credentials or user data.')


if __name__ == '__main__':
    main()
