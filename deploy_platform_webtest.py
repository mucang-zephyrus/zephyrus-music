"""Publish the test-site platform and lyric translation gateway."""
import os
from pathlib import Path
import shlex
from uuid import uuid4

import paramiko

from deploy_web import PASSWORD, PORT, SERVER, USER, ssh_exec, upload_file

ROOT = Path(__file__).resolve().parent
BASE = '/opt/zephyrus-platform-webtest'
FILES = ('server-platform-login.js', 'server-qq-api.js', 'server-kugou-api.js',
         'server-listen-together.js', 'server-bilibili.js', 'server-share-link.js',
         'server-ai-lyric-translation.js')
CONFIG = ('platform-gateway.service', 'platform-gateway-location.conf', 'activate-platform-gateway.sh')


def install_ai_key(ssh, key):
    if not key.isascii() or not key or any(not (c.isalnum() or c in '-_') for c in key):
        raise ValueError('Invalid lyric translation key format')
    script = """import os, sys, tempfile
path = '/etc/zephyrus-platform-webtest-lyrics-ai.env'
with tempfile.NamedTemporaryFile(mode='wb', dir='/etc', delete=False) as staged:
    staged.write(b'ZEPHYRUS_LYRIC_AI_KEY=' + sys.stdin.buffer.read() + b'\\n')
try:
    os.replace(staged.name, path)
finally:
    if os.path.exists(staged.name):
        os.unlink(staged.name)
"""
    stdin, stdout, stderr = ssh.exec_command('python3 -c ' + shlex.quote(script), timeout=15)
    stdin.write(key.encode('ascii'))
    stdin.channel.shutdown_write()
    if stdout.channel.recv_exit_status() != 0:
        raise RuntimeError('Could not configure the test lyric translation credential')


def main():
    if not PASSWORD:
        raise SystemExit('Set ZEPHYRUS_SSH_PASSWORD before deploying the test gateway')
    release = f'{BASE}/release-{uuid4().hex}'
    with paramiko.SSHClient() as ssh:
        ssh.load_system_host_keys()
        ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        ssh.connect(SERVER, port=PORT, username=USER, password=PASSWORD, timeout=15,
                    look_for_keys=False, allow_agent=False)
        ssh_exec(ssh, f'mkdir -p {BASE} && mkdir {release}')
        with ssh.open_sftp() as sftp:
            for file in FILES + CONFIG:
                source = ROOT / (file if file in FILES else f'server/webtest/{file}')
                upload_file(sftp, source, f'{release}/{file}')
        ssh_exec(ssh, f'cd {release} && ln -s /opt/netease-api/node_modules node_modules && '
                 'for file in server-*.js; do node --check "$file" || exit; done')
        ai_key = os.environ.get('ZEPHYRUS_LYRIC_AI_KEY')
        if ai_key:
            install_ai_key(ssh, ai_key)
        command = f'flock -w 10 {BASE}/deploy.lock bash {release}/{CONFIG[-1]} {release}'
        # Normalize CRLF in checked-out shell scripts before running them on Linux.
        ssh_exec(ssh, f"sed -i 's/\\r$//' {shlex.quote(release + '/' + CONFIG[-1])} && {command}")
    print(f'Deployed test platform gateway: {release}')


if __name__ == '__main__':
    main()
