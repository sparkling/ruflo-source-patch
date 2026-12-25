"""The installer admits only selected Git bytes and keeps a single monitor process."""
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, patch

module = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/patch-fleet.py'))
stage = module['stage']
revision = 'a' * 40


def packet(name='test/a', link=False):
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode='w:gz') as tar:
        item = tarfile.TarInfo(name)
        if link:
            item.type, item.linkname = tarfile.SYMTYPE, '/etc'
        else:
            item.size = 3
        tar.addfile(item, io.BytesIO(b'one'))
    return data.getvalue(), hashlib.sha256(data.getvalue()).hexdigest()


class PatchFleet(unittest.TestCase):
    def test_verification_never_publishes(self):
        parse = module['arguments']
        self.assertIsNone(parse([]).verify_release)
        self.assertFalse(parse(['--verify-release', 'v4.46.283']).apply)
        with patch('sys.stderr', io.StringIO()), self.assertRaises(SystemExit):
            parse(['--apply', '--verify-release', 'v4.46.283'])
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, 'Fixture release missing'):
                stage(Path(tmp), revision, *packet(), False)
            self.assertFalse(list(Path(tmp).iterdir()))

    def test_published_ancestor_only(self):
        release = module['release_commit']
        head, tag = 'b' * 40, 'v4.46.283'
        remote = revision + '\trefs/tags/' + tag
        meta = '{"name":"@sparkleideas/ruflo-source-patch","version":"4.46.283"}'
        with patch.dict(release.__globals__, output=Mock()) as env:
            git = env['output']
            for invalid in ['HEAD', '../main', 'v1.2.3^', 'v1.02.3', 'v1.2.3\n', 'v1.2.3-rc1']:
                with self.assertRaises(ValueError):
                    release(invalid, head)
            git.assert_not_called()
            git.side_effect = [revision, remote, revision, '', meta]
            self.assertEqual(release(tag, head), revision)
            git.assert_any_call('git', 'merge-base', '--is-ancestor', revision, head)
            for reply in [[revision, remote.replace(revision, head)],
                          [revision, remote, revision, '', meta.replace('283', '284')]]:
                git.side_effect = reply
                with self.assertRaises(ValueError):
                    release(tag, head)

    def test_moving_checkout(self):
        check = module['mac_suites']
        previous = Path.cwd()
        with tempfile.TemporaryDirectory() as tmp:
            try:
                os.chdir(tmp)
                git = lambda *args: module['output']('git', '-c', 'core.hooksPath=/dev/null',
                                                      '-c', 'user.name=Fixture', '-c', 'user.email=fixture@invalid',
                                                      '-c', 'commit.gpgsign=false', *args)
                git('init', '-q')
                Path('scripts').mkdir()
                Path('test').mkdir()
                Path('scripts/hourly-regression.mjs').write_text("export const suites = ['one'];")
                test = Path('test/one.mjs')
                Path('lib').mkdir()
                helper = Path('lib/helper.mjs')
                helper.write_text('export const result = true')
                Path('package.json').write_text('{"name":"fixture","version":"1.0.0"}\n')
                test.write_text("import '../lib/helper.mjs'")
                git('add', '.')
                git('commit', '-qm', 'release')
                tag = git('rev-parse', 'HEAD')
                source = dict(tree=git('rev-parse', 'HEAD^{tree}'), files=4, verified=True)
                verify = module['verify_fixture_source']
                verify(source, tag)
                for change in [dict(tree='a' * 40), dict(files=2), dict(files=4.0), dict(verified=False)]:
                    with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'fixture source'):
                        verify(dict(source, **change), tag)
                Path('notes.md').write_text('unrelated')
                git('add', 'notes.md')
                git('commit', '-qm', 'unrelated')
                self.assertEqual(check(tag, git('rev-parse', 'HEAD'), 'HEAD'), ['one'])
                Path('package.json').write_text('{"name":"fixture","version":"1.0.1"}\n')
                git('add', 'package.json')
                git('commit', '-qm', 'release metadata')
                self.assertEqual(check(tag, git('rev-parse', 'HEAD'), 'HEAD'), ['one'])
                Path('test/unselected.mjs').write_text('console.log("unselected");\n')
                git('add', 'test/unselected.mjs')
                git('commit', '-qm', 'unselected test')
                self.assertEqual(check(tag, git('rev-parse', 'HEAD'), 'HEAD'), ['one'])
                helper.write_text('export const result = false')
                git('commit', '-qam', 'change imported helper only')
                changed = git('rev-parse', 'HEAD')
                helper.write_text('export const result = true')
                git('commit', '-qam', 'restore helper')
                with self.subTest('recorded import drift'), self.assertRaises(subprocess.CalledProcessError):
                    check(tag, changed, 'HEAD')
                test.write_text('changed')
                with self.assertRaises(subprocess.CalledProcessError):
                    check(tag, tag, 'HEAD')
                git('commit', '-qam', 'changed')
                recorded = git('rev-parse', 'HEAD')
                test.write_text("import '../lib/helper.mjs'")
                git('commit', '-qam', 'restore')
                with self.assertRaises(subprocess.CalledProcessError):
                    check(tag, recorded, 'HEAD')
                Path('lib/link.mjs').symlink_to('helper.mjs')
                git('add', 'lib/link.mjs')
                git('commit', '-qm', 'linked import')
                linked = dict(source, tree=git('rev-parse', 'HEAD^{tree}'), files=6)
                with self.assertRaisesRegex(ValueError, 'fixture source inventory'):
                    verify(linked, git('rev-parse', 'HEAD'))
            finally:
                os.chdir(previous)

    def test_wrong_installed_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            root = home / '.npm-global/lib/node_modules/@sparkleideas/ruflo-source-patch'
            (root / 'lib').mkdir(parents=True)
            (root / 'lib/a').write_bytes(b'two')
            manifest = home / '.ruflo-source-patch/lib-source.json'
            manifest.parent.mkdir()
            manifest.write_text(json.dumps(dict(phase='complete', root=str(root / 'lib'),
                                                version='1.0.0', members=[dict(name='a')])))
            with self.assertRaisesRegex(ValueError, 'Installed release differs at lib/a'):
                module['verify_runtime'](home, packet('lib/a')[0], 'v1.0.0')

    def test_exact_receipt(self):
        suites = ['first', 'second']
        good = dict(revision=revision, suites=suites, tests={'code': 0}, ok=True,
                    started='2026-12-23T04:19:29.721Z', ended='2026-12-23T04:21:19.485Z')
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            approval = home / '.ruflo-source-patch/diagnostics/auto-hook-approval-last.json'
            approval.parent.mkdir(parents=True)
            approval.write_text('{}')
            record = home / '.local/state/ruflo-source-patch/hourly-regression/run-1.json'
            record.parent.mkdir(parents=True)
            record.with_suffix('.log').write_text(
                f"Protected fixture regression.\nStarted {good['started']}\nRevision {revision}\nSuites first, second\n")
            record.write_text(json.dumps(good))
            self.assertEqual(module['receipt'](home, suites, revision)['suites'], 2)
            with self.assertRaisesRegex(ValueError, 'fixture source'):
                module['receipt'](home, suites, revision, committed=True)
            for source in [False, {}, dict(verified=False, tree='b' * 40, files=2),
                           dict(verified=1, tree='b' * 40, files=2), dict(verified=True, files=True)]:
                record.write_text(json.dumps(dict(good, fixtureSource=source)))
                with self.subTest(source=source), self.assertRaisesRegex(ValueError, 'fixture source'):
                    module['receipt'](home, suites, revision)
            for bad in [dict(suites=suites[::-1]), dict(revision='b' * 40), dict(ok=False),
                        dict(tests={'code': False}), dict(tests={'code': 0, 'signal': 'SIGTERM'}),
                        dict(tests={'code': 0, 'stopped': 'overflow'}), dict(ended=None),
                        dict(started=None), dict(started='2026-12-23T04:19:29.722Z'),
                        dict(ended='2026-12-23T04:19:28.721Z')]:
                record.write_text(json.dumps({**good, **bad}))
                with self.assertRaises(ValueError):
                    module['receipt'](home, suites, revision)

    def test_newer_attempt_cannot_inherit_success(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            approval = home / '.ruflo-source-patch/diagnostics/auto-hook-approval-last.json'
            approval.parent.mkdir(parents=True)
            approval.write_text('{}')
            folder = home / '.local/state/ruflo-source-patch/hourly-regression'
            folder.mkdir(parents=True)

            def check():
                return module['receipt'](home, ['one'], revision)

            def complete(hour):
                start = f'2026-12-23T0{hour}:00:00.000Z'
                end = f'2026-12-23T0{hour}:02:00.000Z'
                record = folder / f'run-{hour}.json'
                record.with_suffix('.log').write_text(
                    f'Protected fixture regression.\nStarted {start}\nRevision {revision}\nSuites one\noutput\n')
                record.write_text(json.dumps(dict(revision=revision, suites=['one'], tests={'code': 0},
                                                  ok=True, started=start, ended=end)))
                self.assertEqual(check()['last'], end)

            complete(1)
            blocked = folder / 'last-blocked.json'

            def refuse(time):
                blocked.write_text(json.dumps(dict(status='blocked', ok=False, ended=time)))

            refuse('2026-12-23T01:01:00.000Z')
            self.assertTrue(check()['ok'], 'the existing owner finished after the refused start')
            for time in [None, '2026-12-23T01:02:00.000Z', '2026-12-23T02:00:00.000Z']:
                refuse(time)
                with self.subTest(blocked=time), self.assertRaises(ValueError):
                    check()
            complete(3)
            log = folder / 'run-4.log'
            log.write_text('Protected fixture regression.\n')
            with self.subTest('no result yet'), self.assertRaisesRegex(ValueError, 'unpaired'):
                check()
            self.assertEqual(log.read_text(), 'Protected fixture regression.\n')
            complete(5)
            lock = folder / 'running.lock'
            lock.mkdir()
            with self.subTest('owner unverified'), self.assertRaisesRegex(ValueError, 'owner'):
                check()
            self.assertTrue(lock.is_dir())
            lock.rmdir()
            (folder / 'run-5.log').write_bytes((folder / 'run-3.log').read_bytes())
            with self.subTest('wrong log'), self.assertRaisesRegex(ValueError, 'header'):
                check()
            (folder / 'run-5.log').unlink()
            with self.subTest('missing matching log'), self.assertRaisesRegex(ValueError, 'unpaired'):
                check()

    def test_verified_reuse(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            args = (root, revision, *packet())
            dest = stage(*args, True)
            self.assertEqual(stage(*args, False), dest)
            (dest / 'test/a').write_bytes(b'two')
            with self.assertRaises(ValueError):
                stage(*args, True)
            self.assertEqual((dest / 'test/a').read_bytes(), b'two')

    def test_rejection(self):
        with tempfile.TemporaryDirectory() as tmp:
            for data, digest in [packet('../escape'), packet('/escape'), packet(link=True),
                                 (b'bad', '0' * 64)]:
                with self.assertRaises(ValueError):
                    stage(Path(tmp), revision, data, digest, True)
            with self.assertRaises(ValueError):
                stage(Path(tmp), '../escape', *packet(), True)

    def test_native_jobs(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('.local/share/mise/shims/node',
                         '.npm-global/lib/node_modules/@sparkleideas/ruflo-source-patch/bin/cli.mjs'):
                (root / name).parent.mkdir(parents=True)
                (root / name).touch()
            units = module['units'](root, root)
            self.assertEqual(len(units), 2)
            self.assertNotIn(module['PATCH'], units, 'no second process racing the monitor')
            self.assertIn('OnUnitActiveSec=1h', units[module['HOURLY'] + '.timer'])
            self.assertIn('hourly-regression.mjs patches', units[module['HOURLY'] + '.service'])

    def test_approval_schedule_reactivates_only_its_held_line(self):
        approval = '*/2 * * * * /usr/bin/python3 /home/ai/.ruflo-source-patch/diagnostics/auto-approve-authorized-hooks.py # rsp-authorized-hook-approvals'
        held = '# disabled 2026-12-25: temporary mitigation | ' + approval
        lines = ['MAILTO=', held, '17 * * * * unrelated']
        old, active = module['approval_cron'](lines)
        self.assertEqual(old, held)
        self.assertEqual(active, approval)
        with patch('subprocess.run') as run:
            self.assertTrue(module['install_approval_cron'](lines))
        run.assert_called_once_with(['crontab', '-'], input='MAILTO=\n' + approval + '\n17 * * * * unrelated\n',
                                    text=True, check=True)
        with patch('subprocess.run') as run:
            self.assertFalse(module['install_approval_cron'](lines[:1] + [approval]))
        run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
