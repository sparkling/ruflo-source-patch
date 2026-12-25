"""Regression proof for the scheduled hook approval write boundary."""
import asyncio
import json
import runpy
import tempfile
import unittest
from pathlib import Path


SOURCE = Path(__file__).resolve().parents[1] / 'scripts/auto-approve-authorized-hooks.py'
module = runpy.run_path(str(SOURCE))
select_updates = module['select_updates']
refresh = module['refresh']


class NoopConnection:
    def __init__(self, config_path, context):
        self.config_path = str(config_path)
        self.context = context
        self.calls = []

    async def __aenter__(self):
        async def send(line):
            request = json.loads(line)
            self.calls.append(request)

        async def receive():
            request = self.calls[-1]
            method = request['method']
            if method == 'initialize':
                result = {}
            elif method == 'config/read':
                config = {'hooks': {'state': {}}}
                result = {'config': config, 'layers': [
                    {'name': {'type': 'user', 'file': self.config_path},
                     'config': config, 'version': 'sha256:fixture'}
                ]}
            elif method == 'hooks/list':
                result = {'data': [{'cwd': self.context, 'errors': [], 'hooks': [{
                    'key': 'fixture-hook', 'enabled': True, 'isManaged': False,
                    'source': 'plugin', 'sourcePath': self.config_path,
                    'currentHash': 'sha256:' + 'a' * 64, 'trustStatus': 'trusted'
                }]}]}
            else:
                raise AssertionError(f'unexpected RPC {method}')
            return json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result})

        return send, receive, 'fixture'

    async def __aexit__(self, *exc):
        return False


class AutoApproveAuthorizedHooks(unittest.TestCase):
    def test_unchanged_inventory_has_no_reload_write(self):
        key = 'ruflo-core@ruflo:hooks/hooks.json:pre_tool_use:0:0'
        rows = {key: {'currentHash': 'sha256:' + 'a' * 64, 'trustStatus': 'trusted'}}
        state = {key: {'trusted_hash': 'sha256:' + 'a' * 64}}
        self.assertEqual(select_updates(rows, state), {})

    def test_changed_inventory_keeps_real_write(self):
        key = 'ruflo-core@ruflo:hooks/hooks.json:pre_tool_use:0:0'
        rows = {key: {'currentHash': 'sha256:' + 'b' * 64, 'trustStatus': 'modified'}}
        state = {key: {'trusted_hash': 'sha256:' + 'a' * 64}}
        self.assertEqual(select_updates(rows, state), {
            key: {'trusted_hash': 'sha256:' + 'b' * 64}
        })

    def test_disabled_hook_stays_out_of_write_set(self):
        key = 'ruflo-core@ruflo:hooks/hooks.json:pre_tool_use:0:0'
        rows = {key: {'currentHash': 'sha256:' + 'b' * 64, 'trustStatus': 'modified'}}
        state = {key: {'enabled': False}}
        self.assertEqual(select_updates(rows, state), {})

    def test_unchanged_inventory_sends_no_batch_write_or_reload(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            config = home / 'config.toml'
            config.write_text('fixture = true\n')
            context = str(home / 'project')
            connection = NoopConnection(config, context)

            def make_connection(_home):
                return connection

            result = {}
            globals_dict = refresh.__globals__
            original_connection = globals_dict['connection']
            globals_dict['connection'] = make_connection
            try:
                asyncio.run(refresh(home, [context], result, home / 'receipts'))
            finally:
                globals_dict['connection'] = original_connection

            methods = [row['method'] for row in connection.calls if 'id' in row]
            self.assertEqual(methods, ['initialize', 'config/read', 'hooks/list'])
            self.assertEqual(result['approved'], 0)
            self.assertFalse(result['reloadRequested'])


if __name__ == '__main__':
    unittest.main()
