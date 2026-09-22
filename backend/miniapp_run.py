"""Foreground development launcher: HTTPS tunnel + built app, no bot messages."""
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent


def tunnel_ready(output):
    return 'Registered tunnel connection' in output


def check_health(url):
    import json
    try:
        with urllib.request.urlopen(url.rstrip('/') + '/api/health', timeout=5) as response:
            return response.status == 200 and json.load(response).get('status') == 'ok'
    except (OSError, ValueError):
        return False


def main(local=False):
    config = {k: v for k, v in dotenv_values(ROOT / '.env').items() if v}
    if not local and not config.get('TELEGRAM_BOT_TOKEN'):
        raise RuntimeError('Fill TELEGRAM_BOT_TOKEN in .env first. Do not paste it into chat.')
    if len(config.get('JWT_SECRET', '')) < 32 or len(config.get('ADMIN_PASSWORD', '')) < 12:
        raise RuntimeError('Set a random JWT_SECRET (32+ chars) and ADMIN_PASSWORD (12+ chars) in .env.')
    if not (ROOT / 'frontend/dist/index.html').exists():
        raise RuntimeError('Build frontend first: npm run build in frontend/.')
    # Avoid exposing an unrelated service already listening on this port.
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 8001))
    options = {'cwd': ROOT}
    if os.name == 'nt':
        options['creationflags'] = subprocess.CREATE_NO_WINDOW
    tunnel = server = None
    log = None
    try:
        origin = '' if local else config.get('PUBLIC_APP_URL', '').rstrip('/')
        if not local and not origin:
            binary = ROOT / '.tools/cloudflared.exe'
            if not binary.exists():
                raise RuntimeError('Missing .tools/cloudflared.exe. See TELEGRAM.md for the download command.')
            log_path = ROOT / '.tools/telegram-tunnel.log'
            log = log_path.open('w', encoding='utf-8')
            protocol = config.get('TUNNEL_PROTOCOL', 'http2')
            if protocol not in ('http2', 'quic', 'auto'):
                raise RuntimeError('TUNNEL_PROTOCOL must be http2, quic or auto.')
            print(f'Connecting HTTPS tunnel using {protocol}...', flush=True)
            tunnel = subprocess.Popen([str(binary), 'tunnel', '--url', 'http://127.0.0.1:8001', '--protocol', protocol, '--no-autoupdate'], stdout=log, stderr=log, **options)
            for _ in range(120):
                if tunnel.poll() is not None:
                    raise RuntimeError('Tunnel stopped. See .tools/telegram-tunnel.log.')
                output = log_path.read_text(encoding='utf-8', errors='replace')
                match = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', output)
                if match and tunnel_ready(output):
                    origin = match.group(0)
                    break
                time.sleep(.5)
            else:
                raise RuntimeError('Cloudflare connection was not registered. See .tools/telegram-tunnel.log.')
        environment = {**os.environ, **config, 'PUBLIC_APP_URL': origin}
        server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', '8001', '--no-access-log'], env=environment, **options)
        for _ in range(40):
            if server.poll() is not None:
                raise RuntimeError('API failed to start; inspect the error above.')
            try:
                with urllib.request.urlopen('http://127.0.0.1:8001/api/health', timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(.5)
        else:
            raise RuntimeError('API did not become ready.')
        if not local:
            print('Checking public HTTPS access...', flush=True)
        for _ in range(12):
            if local:
                break
            if tunnel and tunnel.poll() is not None:
                raise RuntimeError('Tunnel stopped before it became reachable. See .tools/telegram-tunnel.log.')
            if check_health(origin):
                break
            time.sleep(1)
        else:
            raise RuntimeError('Public HTTPS health check failed. See .tools/telegram-tunnel.log; URL is not ready for BotFather.')
        if not local:
            print(f'\nMini App URL: {origin}', flush=True)
            print('BotFather -> /setmenubutton -> select your bot -> paste this URL -> DesGo', flush=True)
        else:
            print('Local app: http://127.0.0.1:8001 (no public tunnel)', flush=True)
        print('Keep this terminal open. Ctrl+C stops the app and the temporary tunnel.', flush=True)
        print('Admin login: admin@desgo.ru; use the VALUE of ADMIN_PASSWORD in .env, not admin123.', flush=True)
        print('Local admin: http://127.0.0.1:8001/admin (open in your browser).', flush=True)
        while server.poll() is None:
            if tunnel and tunnel.poll() is not None:
                raise RuntimeError('Tunnel disconnected; restart to get a new URL.')
            time.sleep(1)
        raise RuntimeError('API stopped unexpectedly. Restart the Mini App and inspect the error above.')
    except KeyboardInterrupt:
        print('\nStopping Mini App...')
    finally:
        for process in (server, tunnel):
            if process and process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
        if log:
            log.close()


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--local', action='store_true', help='Run locally without publishing a tunnel')
    args = parser.parse_args()
    try:
        main(local=args.local)
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
