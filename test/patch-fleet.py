"""The installer only admits the selected Git bytes and attaches one composition job."""
import hashlib
import io
from pathlib import Path
import runpy
import tarfile
import tempfile
import unittest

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
            self.assertEqual(len(units), 3)
            self.assertIn('WantedBy=' + module['MONITOR'], units[module['PATCH']])
            self.assertIn('shared-only', units[module['PATCH']])
            self.assertIn('monitor run', units[module['PATCH']])
            self.assertIn('OnUnitActiveSec=1h', units[module['HOURLY'] + '.timer'])
            self.assertIn('hourly-regression.mjs patches', units[module['HOURLY'] + '.service'])


if __name__ == '__main__':
    unittest.main()
