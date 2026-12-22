#!/usr/bin/env python3
"""Publish a reviewed, immutable fixture selection and check the three user schedulers."""
import argparse
import concurrent.futures
import hashlib
import io
import json
import os
from pathlib import Path
import plistlib
import re
import shlex
import subprocess
import sys
import tarfile
import tempfile

HOSTS = {'hz': 'claude', 'beast': 'ai'}
FILES = ['lib', 'bin', 'test', 'README.md', 'package.json', 'scripts/hourly-regression.mjs',
         'scripts/hourly-regression-lock.mjs', 'scripts/run-tests.sh', 'scripts/md-lint.mjs']
MONITOR = 'ruflo-source-patch-monitor.service'
PATCH = 'ruflo-source-patch-compose.service'
HOURLY = 'ruflo-source-patch-hourly-regression'
OWNER = '# Managed by scripts/patch-fleet.py\n'


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def ctl(*args):
    return output('systemctl', '--user', *args)


def private(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(path.resolve() == path and path.stat().st_uid == os.getuid()
            and not path.stat().st_mode & 0o077, 'Expected private directory ' + str(path))


def stage(root, revision, packet, digest, apply):
    """Re-reading every selected byte also covers a partially damaged earlier deployment."""
    require(re.fullmatch('[0-9a-f]{40}', revision), 'Invalid Git revision')
    require(hashlib.sha256(packet).hexdigest() == digest, 'Archive transfer mismatch')
    dest = root / revision
    require(not dest.is_symlink(), 'Unexpected symlink at revision')
    with tarfile.open(fileobj=io.BytesIO(packet), mode='r:gz') as archive:
        members = archive.getmembers()
        for item in members:
            name = Path(item.name)
            require((item.isdir() or item.isfile()) and not name.is_absolute() and '..' not in name.parts,
                    'Unsafe archive member')
        if not dest.exists():
            require(apply, 'Fixture release missing')
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                candidate = Path(tmp) / revision
                candidate.mkdir(mode=0o700)
                archive.extractall(candidate, filter='data')
                candidate.rename(dest)
        expected = {item.name for item in members if item.isfile()}
        actual = set()
        for file in dest.rglob('*'):
            require(not file.is_symlink(), 'Unexpected link in fixture release')
            if not file.is_dir():
                actual.add(str(file.relative_to(dest)))
        require(actual == expected, 'Fixture file inventory differs from Git')
        for item in members:
            if item.isfile():
                f = dest / item.name
                require(f.is_file() and f.stat().st_nlink == 1 and
                        f.read_bytes() == archive.extractfile(item).read(), 'Changed fixture ' + item.name)
    return dest


def units(home, run_root):
    node = home / '.local/share/mise/shims/node'
    require(node.is_file(), 'Native Node missing')
    env = f'''[Service]
Type=oneshot
WorkingDirectory={home}
UMask=0077
TimeoutStartSec=0
Environment=PATH={home}/.local/bin:{home}/.local/share/mise/shims:/usr/local/bin:/usr/bin:/bin
Environment=TMPDIR={home}/.rsp TMP={home}/.rsp TEMP={home}/.rsp
'''
    return {
        HOURLY + '.service': OWNER + f'''[Unit]
Description=Run protected Ruflo and Brain patch fixtures

{env}ExecStart={node} {run_root}/current/scripts/hourly-regression.mjs patches
''',
        HOURLY + '.timer': OWNER + f'''[Unit]
Description=Check installed patch fixtures each hour

[Timer]
OnActiveSec=1h
OnUnitActiveSec=1h
AccuracySec=1s
Unit={HOURLY}.service

[Install]
WantedBy=timers.target
'''}


def write_unit(path, content):
    if path.exists() and content == path.read_text():
        return False
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as f:
        f.write(content)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)
    return True


def receipt(home):
    folder = home / '.local/state/ruflo-source-patch/hourly-regression'
    records = sorted(folder.glob('run-*.json'))
    latest = json.loads(records[-1].read_text()) if records else {}
    check = home / '.ruflo-source-patch/diagnostics/auto-hook-approval-last.json'
    return dict(revision=latest.get('revision'), suites=len(latest.get('suites', [])),
                tests=latest.get('tests', {}).get('code'), last=latest.get('ended'),
                ok=latest.get('ok'), hooks=json.loads(check.read_text()).get('at'))


def install(user, revision, digest, generation, apply):
    os.umask(0o077)
    home = Path.home()
    require(user in HOSTS.values() and home == Path('/home') / user and home.owner() == user,
            'Wrong remote account')
    # A non-interactive SSH command can inherit a user bus without XDG_RUNTIME_DIR.
    runtime = Path('/run/user') / str(os.getuid())
    require(runtime.resolve() == runtime and runtime.is_dir() and runtime.owner() == user
            and not runtime.stat().st_mode & 0o077, 'Unavailable user runtime directory')
    os.environ['XDG_RUNTIME_DIR'] = str(runtime)
    monitor = home / '.ruflo-source-patch'
    require(json.loads((monitor / 'lib-source.json').read_text())['digest'] == generation,
            'Patch framework differs. Qualify the release before deployment')
    config = monitor / 'package-maintenance.json'
    require(config.resolve() == config and config.owner() == user and config.stat().st_nlink == 1, 'Unsafe monitor policy')
    before = config.read_text()
    cfg = json.loads(before)
    require(cfg.get('enabled') and cfg.get('runtimeMode') in ('shared-only', 'shared-and-normal'),
            'Unexpected monitor configuration')
    timer = MONITOR.replace('.service', '.timer')
    require(ctl('is-active', timer) == 'active' and ctl('is-enabled', timer) == 'enabled'
            and 'OnUnitInactiveSec=300s' in ctl('cat', timer), 'Primary timer differs')
    lines = [line for line in output('crontab', '-l').splitlines() if line.endswith('# rsp-authorized-hook-approvals')]
    require(len(lines) == 1 and lines[0].startswith('*/2 * * * * ') and
            str(monitor / 'diagnostics/auto-approve-authorized-hooks.py') in lines[0]
            and output('systemctl', 'is-active', 'cron') == 'active', 'Approval schedule differs')
    root = home / '.local/share/ruflo-source-patch/regression'
    if apply:
        private(root)
        private(home / '.rsp')
    require(root.is_dir() and root.resolve() == root and root.owner() == user and not root.stat().st_mode & 0o077 and
            all(output('df', '-P', path).splitlines()[-1].startswith('/dev/') for path in [root, home / '.rsp']),
            'Private disk installation unavailable')
    dest = stage(root, revision, sys.stdin.buffer.read(), digest, apply)
    current = root / 'current'
    require(not os.path.lexists(current) or (current.is_symlink() and current.resolve().parent == root),
            'Unexpected current release pointer')
    unit_dir = home / '.config/systemd/user'
    require(unit_dir.is_dir() and unit_dir.resolve() == unit_dir and unit_dir.owner() == user, 'Unsafe units directory')
    files = {unit_dir / name: body for name, body in units(home, root).items()}
    for path in files:
        require(not path.is_symlink() and (not path.exists() or (path.owner() == user and
                path.read_text().startswith(OWNER))), 'Refusing foreign unit')
        require(not ctl('show', path.name, '-p', 'DropInPaths', '--value'), 'Unexpected drop-in')
    require(PATCH not in ctl('show', MONITOR, '-p', 'Wants', '--value').split(),
            'Remove the superseded composition link before enabling inline checks')
    if apply:
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            for path, data in files.items():
                (Path(tmp) / path.name).write_text(data)
            output('systemd-analyze', '--user', 'verify', *(str(Path(tmp) / p.name) for p in files))
            if current.resolve() != dest:
                link = Path(tmp) / 'current'
                link.symlink_to(dest.name)
                os.replace(link, current)
        changed = [path.name for path, data in files.items() if write_unit(path, data)]
        if changed:
            ctl('daemon-reload')
        if subprocess.call(['systemctl', '--user', 'is-enabled', '--quiet', HOURLY + '.timer']):
            ctl('enable', HOURLY + '.timer')
        ctl('start', HOURLY + '.timer')
        if cfg['runtimeMode'] == 'shared-only' and cfg.get('composeInstalled') is not True:
            require('composeInstalled' not in cfg, 'Existing composition policy must be reviewed')
            require('scheduledComposition' in (monitor / 'generations' / generation /
                    'lib/cwd/monitor-run.mjs').read_text(), 'Monitor release does not support composition')
            require(config.read_text() == before, 'Monitor configuration changed concurrently')
            cfg['composeInstalled'] = True
            write_unit(config, json.dumps(cfg, indent=2) + '\n')
    require(json.loads(config.read_text()) == cfg and
            (cfg['runtimeMode'] == 'shared-and-normal' or cfg.get('composeInstalled') is True),
            'Scheduled composition is disabled')
    require(current.resolve() == dest and all(p.read_text() == data for p, data in files.items()),
            'Scheduled release differs')
    require(PATCH not in ctl('show', MONITOR, '-p', 'Wants', '--value').split()
            and ctl('is-active', HOURLY + '.timer') == 'active'
            and ctl('is-enabled', HOURLY + '.timer') == 'enabled', 'Missing scheduler link')
    return dict(receipt(home), monitor=ctl('show', MONITOR, '-p', 'Result', '--value'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true', help='publish fixtures from the current pushed main revision')
    args = parser.parse_args()
    home = Path.home()
    require(sys.platform == 'darwin' and home.name == 'henrik', 'Run from the Mac owner account')
    os.chdir(Path(__file__).resolve().parent.parent)
    revision = output('git', 'rev-parse', 'HEAD')
    require(output('git', 'branch', '--show-current') == 'main' and
            revision == output('git', 'rev-parse', 'origin/main'), 'Expected pushed main')
    source = subprocess.check_output(['git', 'show', 'HEAD:scripts/patch-fleet.py'])
    require(Path(__file__).read_bytes() == source, 'Use the committed installer')
    output('git', 'diff', '--exit-code', 'HEAD', '--', *[f for f in FILES if f not in ('README.md', 'package.json')])
    generation = json.loads((home / '.ruflo-source-patch/lib-source.json').read_text())['digest']
    require(json.loads((home / '.ruflo-source-patch/package-maintenance.json').read_text())['runtimeMode']
            == 'shared-and-normal', 'Mac composition is missing')
    for job, seconds in [('codex-hook-approvals', 120), ('ruflo-source-patch.monitor', 300),
                         ('ruflo-source-patch.hourly-regression', 3600)]:
        label = 'com.sparkleideas.' + job
        pl = plistlib.loads((home / 'Library/LaunchAgents' / (label + '.plist')).read_bytes())
        require(pl['StartInterval'] == seconds and f'run interval = {seconds} seconds' in
                output('launchctl', 'print', f'gui/{os.getuid()}/{label}'), 'Mac timer differs ' + label)
    packet = subprocess.check_output(['git', 'archive', '--format=tar.gz', revision, '--', *FILES])
    digest = hashlib.sha256(packet).hexdigest()
    print('mac', revision, generation, receipt(home))

    def remote(host):
        program = source.decode().split('\ndef main():')[0]
        program += '\nprint(json.dumps(install(*sys.argv[1:], ' + str(args.apply) + ')))'
        cmd = shlex.join(['python3', '-c', program, HOSTS[host], revision, digest, generation])
        result = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', host, cmd],
                                input=packet, stdout=subprocess.PIPE, check=False)
        if result.returncode:
            print(host, 'verification failed', file=sys.stderr)
            return False
        print(host, revision, generation, json.loads(result.stdout))
        return True

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        return int(not all(list(pool.map(remote, HOSTS))))


if __name__ == '__main__':
    sys.exit(main())
