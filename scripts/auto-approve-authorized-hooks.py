"""Refresh native trust for enabled Codex and RuPro hooks without no-op reloads."""
import asyncio, contextlib, datetime, fcntl, hashlib, json, os, pathlib, re, subprocess, sys
import tempfile, tomllib
import websockets

HOME = pathlib.Path.home()
DEFAULT = HOME / '.codex'
ACCOUNTS = HOME / '.local/share/ai.ruflo.desktop/runtime/profile/codex-accounts'
CODEX = HOME / '.local/bin/codex'
HELPER = HOME / '.ruflo-source-patch/lib/hook-failure-log/trust.mjs'
BUNDLE = HOME / '.claude/plugins/marketplaces/ruvnet-brain/scripts/codex-hook-trust.mjs'
DIGEST = r'sha256:[0-9a-f]{64}'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def profiles():
    yield DEFAULT
    for home in sorted(ACCOUNTS.glob('*/home')):
        if not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', home.parent.name):
            continue
        config = home/'config.toml'
        if not config.is_file() or config.is_symlink() or home.resolve() != home:
            continue
        # Account placeholders have only copied hook state, no local definitions.
        try:
            declared = set(tomllib.loads(config.read_text()).get('hooks', {})) - {'state'}
        except (OSError, ValueError):
            declared = True  # Report this profile separately using the native reader.
        if declared or (home/'plugins/cache').is_dir() or (home/'hooks.json').is_file():
            yield home


def save(path, data):
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def clean_config(config, keys):
    c = json.loads(json.dumps(config))
    state = c.get('hooks', {}).get('state', {})
    for k in keys:
        if k in state:
            state[k].pop('trusted_hash', None)
            state[k].pop('trusted_content_hash', None)
            if not state[k]:
                state.pop(k)
    if not state:
        c.get('hooks', {}).pop('state', None)
    if c.get('hooks') == {}:
        c.pop('hooks')
    return c


@contextlib.asynccontextmanager
async def connection(home):
    sock = home / 'app-server-control/app-server-control.sock'
    if sock.is_socket() and sock.stat().st_uid == os.getuid():
        async with websockets.unix_connect(str(sock), uri='ws://localhost/', max_size=16000000) as ws:
            yield ws.send, ws.recv, 'control-socket'
        return
    # RuPro uses a private stdio server. No chat, model call or session restart.
    proc = await asyncio.create_subprocess_exec(
        str(CODEX), 'app-server', '--stdio', cwd=HOME, env={**os.environ, 'CODEX_HOME': str(home)},
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL, limit=16000000)
    async def send(line):
        proc.stdin.write((line + '\n').encode())
        await proc.stdin.drain()
    try:
        yield send, proc.stdout.readline, 'native-stdio'
    finally:
        proc.stdin.close()
        await proc.stdout.read()
        require(await proc.wait() == 0, 'Codex metadata process exit')


def review(rows, home):
    """Bind approvals to native identities and installed files. Never follow a project alias."""
    reviews, bundles, commands = [], {}, []
    for row in rows:
        path = pathlib.Path(row['sourcePath'])
        key, current = row['key'], row['currentHash']
        require(re.fullmatch(DIGEST + '(?:/' + DIGEST + ')?', current), 'invalid native hook digest')
        require(path.is_file() and not path.is_symlink() and path.stat().st_uid == os.getuid(),
                'unexpected hook file owner or type')
        if row['source'] == 'plugin':
            cache = home/'plugins/cache'
            # Managed profiles explicitly share the host's plugin directory.
            require(cache.resolve() in (cache, DEFAULT/'plugins/cache'), 'unexpected plugin cache alias')
            rel = path.relative_to(cache)
            require(len(rel.parts) >= 4 and '..' not in rel.parts and path.resolve() == cache.resolve()/rel,
                    'unexpected plugin path')
            market, name, version = rel.parts[:3]
            plugin = name + '@' + market
            root = cache / market / name / version
            prefix = plugin + ':' + str(path.relative_to(root)) + ':'
            require(plugin == row.get('pluginId') and key.startswith(prefix), 'plugin identity mismatch')
            if '/' in current:
                old = bundles.setdefault(str(root), current.split('/')[1])
                require(old == current.split('/')[1], 'inconsistent bundle identity')
            if row['handlerType'] == 'command' and path.suffix == '.json':
                event, group, index = key[len(prefix):].split(':')
                label = row['eventName'][0].upper() + row['eventName'][1:]
                require(re.sub(r'(?<!^)([A-Z])', r'_\1', label).lower() == event, 'event mismatch')
                handler = json.loads(path.read_text())['hooks'][label][int(group)]['hooks'][int(index)]
                raw = handler['command']
                command = raw.replace('${PLUGIN_ROOT}', str(root)).replace('${CLAUDE_PLUGIN_ROOT}', str(root))
                require(handler['type'] == 'command' and command == row['command'], 'plugin command mismatch')
                commands.append({**row, 'command': raw})
        else:
            require(row['source'] == 'user' and path in (home/'hooks.json', home/'config.toml')
                    and key.startswith(str(path) + ':'), 'unexpected user hook path')
        reviews.append(dict(key=key, hash=current, sourcePath=str(path),
                            sourceSha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    if bundles or commands:
        # Validate each physical bundle once per phase, independent of its hook count.
        js = """
import {pathToFileURL} from 'node:url';
const {codexPluginContentHash} = await import(pathToFileURL(process.argv[1]));
const {hashHookMetadata} = await import(pathToFileURL(process.argv[2]));
let text=''; for await (const chunk of process.stdin) text+=chunk;
const {bundles,commands} = JSON.parse(text);
for (const [root,hash] of Object.entries(bundles))
  if (codexPluginContentHash(root)!==hash) process.exit(2);
for (const row of commands) {
  const hash = hashHookMetadata(row);
  if (hash === null && ['preModelRequest','postModelRequest'].includes(row.eventName)) continue;
  if (hash!==row.currentHash.split('/')[0]) process.exit(3);
}
"""
        subprocess.run(['node','--input-type=module','--eval',js,str(BUNDLE),str(HELPER)],
                       input=json.dumps(dict(bundles=bundles, commands=commands)),
                       text=True, check=True, timeout=30, cwd=HOME)
    return reviews


def reconcile(pending, config, layer, state, result):
    if not pending.exists():
        return
    prior = json.loads(pending.read_text())
    require(prior['filePath'] == str(config), 'intent belongs to another profile')
    stored = all(all(state.get(key, {}).get(k) == v for k,v in pair.items())
                 for key,pair in prior['updates'].items())
    # An earlier CAS cannot land on a different version. Recompute from current state.
    require(stored or layer['version'] != prior['expectedVersion'], 'prior write unresolved')
    result['reconciled'] = 'already stored' if stored else 'previous version superseded'
    pending.unlink()


def select_updates(rows, state):
    """Return only trust changes that require a native config write and reload."""
    updates = {}
    for key, row in rows.items():
        if state.get(key, {}).get('enabled') is False:
            continue
        parts = row['currentHash'].split('/')
        pair = dict(zip(('trusted_hash', 'trusted_content_hash'), parts))
        if row['trustStatus'] != 'trusted' or (
                len(parts) == 2 and state.get(key, {}).get('trusted_content_hash') != parts[1]):
            require(row['trustStatus'] in ('trusted', 'untrusted', 'modified'), 'unknown native trust state')
            updates[key] = pair
    return updates


async def refresh(home, contexts, result, folder):
    config = home / 'config.toml'
    pending = folder/('auto-hook-approval-inflight-' + hashlib.sha256(str(config).encode()).hexdigest() + '.json')
    require(home.resolve() == home and config.is_file() and not config.is_symlink()
            and config.stat().st_uid == home.stat().st_uid == os.getuid(), 'unexpected Codex home')
    async with connection(home) as (send, receive, mode):
        result['transport'] = mode
        seq = 0
        async def call(method, params):
            nonlocal seq
            seq += 1
            await send(json.dumps({'jsonrpc':'2.0', 'id':seq, 'method':method, 'params':params}))
            while True:
                row = json.loads(await asyncio.wait_for(receive(), 40))
                if row.get('id') == seq:
                    require('error' not in row, method + ' failed')
                    return row['result']

        async def inventory():
            data = (await call('hooks/list', {'cwds':contexts}))['data']
            require({d['cwd'] for d in data} == set(contexts), 'missing context')
            rows = {}
            for context in data:
                require(not context['errors'], 'native hook discovery errors')
                for h in context['hooks']:
                    if h['enabled'] and not h['isManaged'] and h['source'] in ('plugin','user'):
                        key = h['key']
                        require(rows.setdefault(key, h) == h, 'ambiguous identity')
            return rows

        async def layer():
            data = await call('config/read', {'cwd':contexts[0], 'includeLayers':True})
            matches = [x for x in data['layers'] if x['name'].get('type') == 'user'
                       and x['name'].get('file') == str(config) and not x.get('disabledReason')]
            require(len(matches) == 1 and matches[0]['version'], 'missing user config')
            return matches[0]

        await call('initialize', {'clientInfo':{'name':'owner-approved-hook-review','version':'2'},
                                  'capabilities':{'experimentalApi':True}})
        await send(json.dumps({'jsonrpc':'2.0','method':'initialized','params':{}}))
        # Do not reload unchanged Codex config. A trust write below reloads only when needed.
        original = await layer()
        rows = await inventory()
        state = original['config'].get('hooks', {}).get('state', {})
        reconcile(pending, config, original, state, result)
        updates = select_updates(rows, state)
        selected = [rows[k] for k in updates]
        result.update(checked=len(rows), plugins=sum(h['source']=='plugin' for h in rows.values()),
                      reviewed=review(selected, home), reloadRequested=bool(updates))
        if updates:
            fresh = await inventory()
            require(all(fresh.get(k) == rows[k] for k in updates), 'definitions changed')
            require(review(selected, home) == result['reviewed'], 'content changed')
            save(pending, json.dumps(dict(filePath=str(config), expectedVersion=original['version'], updates=updates)))
            write = await call('config/batchWrite', {
                'filePath':str(config), 'expectedVersion':original['version'], 'reloadUserConfig':True,
                'edits':[{'keyPath':'hooks.state', 'value':updates, 'mergeStrategy':'upsert'}]})
            require(write.get('status') == 'ok' and write['filePath'] == str(config), 'write not verified')
            result['write'] = {k:write[k] for k in ('filePath','status','version')}
            final = await layer()
            require(final['version'] == write['version'], 'concurrent config write')
            require(clean_config(original['config'], updates) == clean_config(final['config'], updates),
                    'unrelated configuration changed')
            saved = final['config']['hooks']['state']
            rows = await inventory()
            for key, pair in updates.items():
                require(all(saved[key].get(k) == v for k,v in pair.items()), 'hash readback failed')
                require(rows[key]['trustStatus'] == 'trusted' and rows[key]['currentHash'] == '/'.join(pair.values()),
                        'native trust readback failed')
            review([rows[k] for k in updates], home)
            pending.unlink()
        result.update(approved=len(updates), unrelatedSettingsUnchanged=True,
                      remainingPending=[k for k,h in rows.items() if h['trustStatus']!='trusted'])
        require(not result['remainingPending'], 'pending hooks remain')


async def main(contexts, out):
    receipt = dict(at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                   authorization='Owner approved automatic trust for enabled new and changed Codex and RuPro hooks, 2026-12-14',
                   contexts=contexts, profiles=[], executionTested=False)
    for home in profiles():
        result = dict(home=str(home))
        receipt['profiles'].append(result)
        try:
            await asyncio.wait_for(refresh(home, contexts, result, out.parent), timeout=110)
            result['status'] = 'ok'
        except Exception as error:
            result.update(status='failed', error=type(error).__name__,
                          detail=str(error) if type(error) is ValueError else 'native check failed')
    results = receipt['profiles']
    receipt.update(approved=sum(r.get('approved',0) for r in results),
                   reloadRequested=any(r.get('reloadRequested', False) for r in results),
                   reviewed=[x for r in results for x in r.get('reviewed',[])],
                   remainingPending=[k for r in results for k in r.get('remainingPending',[])],
                   unrelatedSettingsUnchanged=all(r.get('unrelatedSettingsUnchanged') for r in results),
                   status='ok' if all(r['status']=='ok' for r in results) else 'failed')
    if 'write' in results[0]:
        receipt['write'] = results[0]['write']
    save(out, json.dumps(receipt, indent=2))
    if receipt['approved']:
        history = out.parent/'auto-hook-approval-history.jsonl'
        lines = history.read_text().splitlines()[-99:] if history.exists() else []
        save(history, '\n'.join(lines+[json.dumps(receipt,separators=(',',':'))])+'\n')
    print(json.dumps(dict(status=receipt['status'], approved=receipt['approved'], receipt=str(out))))
    return int(receipt['status'] != 'ok')


if __name__ == '__main__':
    os.umask(0o077)
    contexts = json.loads(sys.argv[1])
    builder = '/data/source/semantic-builder'
    if builder not in contexts and pathlib.Path(builder).is_dir():
        contexts.append(builder)
    out = pathlib.Path(sys.argv[2])
    with (out.parent/'auto-hook-approval.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit(0)
        sys.exit(asyncio.run(main(contexts, out)))
