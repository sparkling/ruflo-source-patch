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
                test.write_text('one')
                git('add', '.')
                git('commit', '-qm', 'release')
                tag = git('rev-parse', 'HEAD')
                git('commit', '-qm', 'unrelated', '--allow-empty')
                self.assertEqual(check(tag, tag, 'HEAD'), ['one'])
                test.write_text('changed')
                with self.assertRaises(subprocess.CalledProcessError):
                    check(tag, tag, 'HEAD')
                git('commit', '-qam', 'changed')
                recorded = git('rev-parse', 'HEAD')
                test.write_text('one')
                git('commit', '-qam', 'restore')
                with self.assertRaises(subprocess.CalledProcessError):
                    check(tag, recorded, 'HEAD')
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
        good = dict(revision=revision, suites=suites, tests={'code': 0}, ok=True, ended='2026-12-23T04:21:19.485Z')
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            approval = home / '.ruflo-source-patch/diagnostics/auto-hook-approval-last.json'
            approval.parent.mkdir(parents=True)
            approval.write_text('{}')
            record = home / '.local/state/ruflo-source-patch/hourly-regression/run-1.json'
            record.parent.mkdir(parents=True)
            record.write_text(json.dumps(good))
            self.assertEqual(module['receipt'](home, suites, revision)['suites'], 2)
            for bad in [dict(suites=suites[::-1]), dict(revision='b' * 40), dict(ok=False),
                        dict(tests={'code': False}), dict(tests={'code': 0, 'signal': 'SIGTERM'}),
                        dict(tests={'code': 0, 'stopped': 'overflow'}), dict(ended=None)]:
                record.write_text(json.dumps({**good, **bad}))
                with self.assertRaises(ValueError):
                    module['receipt'](home, suites, revision)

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


if __name__ == '__main__':
    unittest.main()
