#!/usr/bin/env python3
"""Publish a reviewed, immutable fixture selection and check the three user schedulers."""
import argparse
import concurrent.futures
from datetime import datetime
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
         'scripts/hourly-regression-lock.mjs', 'scripts/run-tests.sh', 'scripts/md-lint.mjs',
         'scripts/auto-approve-authorized-hooks.py', 'scripts/codex-edit-check.mjs']
APPROVAL_SCRIPT = 'scripts/auto-approve-authorized-hooks.py'
APPROVAL_TARGET = 'diagnostics/auto-approve-authorized-hooks.py'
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


def write_managed(path, data, mode=0o700):
    """Atomically install one owner-controlled private file without touching live clients."""
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
        os.chmod(temp.name, mode)
        staged = Path(temp.name)
    os.replace(staged, path)
    directory = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def approval_cron(lines):
    """Return the single managed approval line, accepting the documented temporary hold."""
    matches = [line for line in lines if line.rstrip().endswith('# rsp-authorized-hook-approvals')]
    require(len(matches) == 1, 'Approval schedule missing or duplicated')
    line = matches[0]
    if line.startswith('# disabled ') and ' | ' in line:
        line = line.split(' | ', 1)[1]
    require(line.startswith('*/2 * * * * '), 'Approval schedule differs')
    return matches[0], line


def install_approval_cron(lines):
    old, active = approval_cron(lines)
    if old == active:
        return False
    updated = [active if line == old else line for line in lines]
    subprocess.run(['crontab', '-'], input='\n'.join(updated) + '\n', text=True, check=True)
    return True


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


def release_commit(tag, head):
    require(re.fullmatch(r'v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}', tag), 'Expected vX.Y.Z')
    ref = 'refs/tags/' + tag
    oid = output('git', 'rev-parse', '--verify', ref)
    require(output('git', 'ls-remote', '--refs', 'origin', ref) == oid + '\t' + ref,
            'Local tag differs from published release')
    revision = output('git', 'rev-parse', '--verify', oid + '^{commit}')
    output('git', 'merge-base', '--is-ancestor', revision, head)
    pkg = json.loads(output('git', 'show', revision + ':package.json'))
    require(pkg['name'] == '@sparkleideas/ruflo-source-patch' and pkg['version'] == tag[1:],
            'Release package differs from tag')
    return revision


def verify_runtime(home, packet, tag):
    """Bind the installed source to Git before using its native publication check."""
    manifest = json.loads((home / '.ruflo-source-patch/lib-source.json').read_text())
    root = home / '.npm-global/lib/node_modules/@sparkleideas/ruflo-source-patch'
    require(manifest['phase'] == 'complete' and manifest['version'] == tag[1:]
            and manifest['root'] == str(root / 'lib'), 'Unexpected installed release')
    with tarfile.open(fileobj=io.BytesIO(packet), mode='r:gz') as archive:
        names = {m.name for m in archive if m.isfile() and m.name.startswith('lib/')}
        require(names and names == {'lib/' + m['name'] for m in manifest['members']},
                'Release library inventory differs')
        for name in sorted(names | {'package.json'}):
            path = root / name
            require(path.resolve() == path and path.is_file() and path.read_bytes() == archive.extractfile(name).read(),
                    'Installed release differs at ' + name)
    program = 'const m=await import(process.argv[1]);console.log(JSON.stringify(m.stableLibDrift()))'
    require(output('node', '--input-type=module', '-e', program, str(root / 'lib/cwd/stable.mjs')) == '[]',
            'Installed generation or entry points differ')


def mac_suites(release, recorded, head):
    # The Mac launches its checkout. An unrelated commit can land between two hourly runs.
    require(re.fullmatch('[0-9a-f]{40}', recorded or ''), 'Missing Mac receipt revision')
    output('git', 'merge-base', '--is-ancestor', recorded, head)
    # The receipt covers the imported code in its own commit, even if a
    # later commit has already restored the released bytes in the checkout.
    # A release-only package version bump is expected between the immutable tag
    # and the Mac fixture receipt. Compare executable and fixture bytes here,
    # while package identity is checked separately by release_commit().
    inputs = [f for f in FILES if f not in ('README.md', 'package.json', 'test')] + ['scripts/hourly-regression-live.py']
    output('git', '--no-replace-objects', 'diff', '--quiet', '--no-ext-diff', '--no-textconv',
           release, recorded, '--', *inputs)
    runners = ['scripts/hourly-regression.mjs', 'scripts/hourly-regression-lock.mjs',
               'scripts/run-tests.sh', 'test/guard-real-runtime.mjs']
    output('git', 'diff', '--exit-code', release, '--', *runners)
    program = 'import {suites} from "./scripts/hourly-regression.mjs";console.log(JSON.stringify(suites))'
    suites = json.loads(output('node', '--input-type=module', '-e', program))
    require(isinstance(suites, list) and suites and len(suites) == len(set(suites))
            and all(re.fullmatch('[a-z0-9][a-z0-9-]*', s) for s in suites), 'Invalid suite selection')
    tests = ['test/' + s + '.mjs' for s in suites]
    require(all(Path(path).is_file() for path in tests), 'Missing hourly suite')
    output('git', 'ls-files', '--error-unmatch', '--', *tests)
    # The receipt must have run the same selected fixture tests as the tag.
    # Compare against the recorded revision, while unrelated current-test
    # edits remain outside this release-consumption check.
    output('git', 'diff', '--exit-code', release, recorded, '--', *tests)
    output('git', 'diff', '--exit-code', release, '--', *tests)
    return suites


def run_time(value):
    require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z', value),
            'Missing or invalid hourly UTC timestamp')
    return datetime.fromisoformat(value[:-1] + '+00:00')


def verify_attempt(folder, record, latest):
    # The runner opens its log before testing. A refused start writes only last-blocked.json.
    log = record.with_suffix('.log')
    require(max(folder.glob('run-*.log'), default=None) == log and log.is_file() and not log.is_symlink(),
            'Latest hourly log and receipt are unpaired, completion unverified')
    ended = run_time(latest.get('ended'))
    require(run_time(latest.get('started')) <= ended, 'Hourly result precedes its start')
    header = (f"Protected fixture regression.\nStarted {latest['started']}\nRevision {latest['revision']}\n"
              f"Suites {', '.join(latest['suites'])}\n").encode()
    with log.open('rb') as stream:
        require(stream.read(len(header)) == header, 'Hourly log header differs from receipt')
    blocked = folder / 'last-blocked.json'
    if os.path.lexists(blocked):
        require(blocked.is_file() and not blocked.is_symlink(), 'Invalid blocked start record')
        refusal = json.loads(blocked.read_text())
        require(refusal.get('status') == 'blocked' and refusal.get('ok') is False
                and run_time(refusal.get('ended')) < ended, 'Latest hourly start blocked or completion order unknown')
    require(not os.path.lexists(folder / 'running.lock'), 'Hourly owner state present, completion unverified')


def verify_fixture_source(source, revision):
    require(isinstance(source, dict) and source.get('verified') is True
            and type(source.get('files')) is int and source['files'] > 0
            and re.fullmatch('[0-9a-f]{40}', revision or ''), 'Invalid Mac fixture source receipt')
    tree = output('git', '--no-replace-objects', 'rev-parse', '--verify', revision + '^{tree}')
    require(source.get('tree') == tree, 'Mac fixture source tree differs from recorded revision')
    rows = subprocess.check_output(['git', '--no-replace-objects', 'ls-tree', '-rz', tree]).split(b'\0')
    require(rows.pop() == b'' and len(rows) == source['files']
            and all(row.startswith((b'100644 blob ', b'100755 blob ')) for row in rows),
            'Mac fixture source inventory differs from recorded revision')


def receipt(home, suites=None, revision=None, *, committed=False):
    folder = home / '.local/state/ruflo-source-patch/hourly-regression'
    records = sorted(folder.glob('run-*.json'))
    if records:
        require(records[-1].is_file() and not records[-1].is_symlink(), 'Invalid hourly result')
    latest = json.loads(records[-1].read_text()) if records else {}
    if suites is not None:
        tests = latest.get('tests', {})
        require(latest.get('revision') == revision and latest.get('suites') == suites
                and latest.get('ok') is True and type(tests.get('code')) is int and tests['code'] == 0
                and not tests.get('signal') and not tests.get('stopped'),
                'Latest hourly receipt does not verify the selected fixtures')
        verify_attempt(folder, records[-1], latest)
        if committed or 'fixtureSource' in latest:
            verify_fixture_source(latest.get('fixtureSource'), revision)
    check = home / '.ruflo-source-patch/diagnostics/auto-hook-approval-last.json'
    return dict(revision=latest.get('revision'), suites=len(latest.get('suites', [])),
                tests=latest.get('tests', {}).get('code'), last=latest.get('ended'),
                ok=latest.get('ok'), missingCoverage=latest.get('missingCoverage'),
                hooks=json.loads(check.read_text()).get('at'))


def install(user, revision, digest, generation, apply, tag=None, suites=None):
    require(tag is None or (not apply and suites), 'Release verification is read-only')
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
    cron_lines = output('crontab', '-l').splitlines()
    original_cron, approval_line = approval_cron(cron_lines)
    require(str(monitor / APPROVAL_TARGET) in approval_line
            and output('systemctl', 'is-active', 'cron') == 'active', 'Approval schedule differs')
    require(apply or original_cron == approval_line, 'Approval schedule is held')
    root = home / '.local/share/ruflo-source-patch/regression'
    if apply:
        private(root)
        private(home / '.rsp')
    require(root.is_dir() and root.resolve() == root and root.owner() == user and not root.stat().st_mode & 0o077 and
            all(output('df', '-P', path).splitlines()[-1].startswith('/dev/') for path in [root, home / '.rsp']),
            'Private disk installation unavailable')
    packet = sys.stdin.buffer.read()
    dest = stage(root, revision, packet, digest, apply)
    approval_source = dest / APPROVAL_SCRIPT
    require(approval_source.is_file() and not approval_source.is_symlink(), 'Approval script missing from release')
    approval_target = monitor / APPROVAL_TARGET
    require(approval_target.parent.is_dir() and approval_target.parent.resolve() == approval_target.parent
            and approval_target.parent.owner() == user, 'Approval diagnostics directory unavailable')
    require(not approval_target.is_symlink()
            and (not approval_target.exists() or approval_target.owner() == user),
            'Refusing foreign approval script')
    approval_bytes = approval_source.read_bytes()
    if apply:
        write_managed(approval_target, approval_bytes)
        install_approval_cron(cron_lines)
    require(approval_target.is_file() and not approval_target.is_symlink()
            and approval_target.read_bytes() == approval_bytes
            and approval_target.stat().st_mode & 0o777 == 0o700,
            'Installed approval script differs')
    if tag:
        verify_runtime(home, packet, tag)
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
    active_cron = approval_cron(output('crontab', '-l').splitlines())[1]
    require(active_cron.startswith('*/2 * * * * '), 'Approval schedule is held')
    return dict(receipt(home, suites, revision), monitor=ctl('show', MONITOR, '-p', 'Result', '--value'),
                approvalScript=dict(path=str(approval_target), sha256=hashlib.sha256(approval_bytes).hexdigest(),
                                    cron='*/2 minutes', reloadOnChangesOnly=True))


def arguments(argv):
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true', help='publish fixtures from the current pushed main revision')
    mode.add_argument('--verify-release', metavar='vX.Y.Z', help='check deployed fixtures and receipts without publishing')
    return parser.parse_args(argv)


def main():
    args = arguments(sys.argv[1:])
    home = Path.home()
    require(sys.platform == 'darwin' and home.name == 'henrik', 'Run from the Mac owner account')
    os.chdir(Path(__file__).resolve().parent.parent)
    head = output('git', 'rev-parse', 'HEAD')
    require(output('git', 'branch', '--show-current') == 'main' and
            head == output('git', 'rev-parse', 'origin/main'), 'Expected pushed main')
    tag = args.verify_release
    revision = release_commit(tag, head) if tag is not None else head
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
        if tag and seconds == 3600:
            require(pl['ProgramArguments'][1:3] == [str(Path.cwd() / 'scripts/hourly-regression.mjs'), 'run'],
                    'Wrong Mac regression checkout')
    packet = subprocess.check_output(['git', 'archive', '--format=tar.gz', revision, '--', *FILES])
    digest = hashlib.sha256(packet).hexdigest()
    approval_bytes = subprocess.check_output(['git', 'show', f'{revision}:{APPROVAL_SCRIPT}'])
    suites = None
    mac = receipt(home)
    if tag:
        verify_runtime(home, packet, tag)
        suites = mac_suites(revision, mac['revision'], head)
        mac = receipt(home, suites, mac['revision'], committed=True)
        print('Verifying', tag, 'fixture selection and installed framework only. Check composition separately.')
    print('mac', revision, generation, mac)

    def remote(host):
        program = source.decode().split('\ndef main():')[0]
        program += f'\nprint(json.dumps(install(*sys.argv[1:], {args.apply!r}, {tag!r}, {suites!r})))'
        cmd = shlex.join(['python3', '-IB', '-c', program, HOSTS[host], revision, digest, generation])
        result = subprocess.run(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', host, cmd],
                                input=packet, stdout=subprocess.PIPE, check=False)
        if result.returncode:
            print(host, 'verification failed', file=sys.stderr)
            return False
        print(host, revision, generation, json.loads(result.stdout))
        return True

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        deployed = all(list(pool.map(remote, HOSTS)))
    if not deployed:
        return 1
    approval_target = home / '.ruflo-source-patch' / APPROVAL_TARGET
    require(not approval_target.is_symlink() and
            (not approval_target.exists() or approval_target.owner() == home.name),
            'Refusing foreign Mac approval script')
    if args.apply:
        write_managed(approval_target, approval_bytes)
    require(approval_target.is_file() and approval_target.read_bytes() == approval_bytes
            and approval_target.stat().st_mode & 0o777 == 0o700,
            'Mac approval script differs')
    return 0


if __name__ == '__main__':
    sys.exit(main())
