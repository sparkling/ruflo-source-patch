// Published ruvnet-brain 5.4.1 read-only input fixture; no hook dispatch.
function readHookInput(limit = 1024 * 1024) {
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;
    let idle;
    let hardDeadline;
    let poll;

    const cleanup = () => {
      clearTimeout(idle);
      clearTimeout(hardDeadline);
      clearInterval(poll);
      process.stdin.off('readable', onReadable);
      process.stdin.off('end', finish);
      process.stdin.off('close', finish);
      process.stdin.off('error', finish);
      process.stdin.pause();
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks));
    };
    const armIdle = () => {
      clearTimeout(idle);
      idle = setTimeout(finish, 100);
    };
    const acceptChunk = (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (bytes < limit) {
        const kept = buf.subarray(0, limit - bytes);
        chunks.push(kept);
        bytes += kept.length;
      }
      if (bytes >= limit) return finish();
      try {
        JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return finish();
      } catch {
        armIdle();
      }
    };
    // Windows inherited pipes can expose the first value through the readable interface without
    // emitting a data event until the writer closes. Use a single readable consumer so POSIX
    // and Windows never double-drain the same stream buffer (#525).
    const onReadable = () => {
      let chunk;
      while (!settled && (chunk = process.stdin.read()) !== null) acceptChunk(chunk);
    };

    process.stdin.on('readable', onReadable);
    process.stdin.once('end', finish);
    process.stdin.once('close', finish);
    process.stdin.once('error', finish);
    // Some Windows pipe handles can deliver repeated readable notifications while the writer
    // remains open, continually resetting an idle timer. The host contract is one JSON value, not
    // EOF; an absolute cap makes the wrapper deterministic under that regime without weakening
    // the normal complete-value fast path.
    // Some Windows inherited pipes do not emit a readable/data notification until the writer
    // closes. Poll the non-blocking stream read instead of using fs.readSync, which can block the
    // event loop before the first pipe chunk is surfaced.
    poll = setInterval(onReadable, 10);
    hardDeadline = setTimeout(finish, 250);
    armIdle();
    onReadable();
  });
}

function readActiveOrPluginVersion(rootDir) {
  for (const file of [
    path.join(brainHome, 'active.json'),
    path.join(rootDir, '.claude-plugin', 'plugin.json'),
    path.join(rootDir, '.codex-plugin', 'plugin.json'),
    path.join(rootDir, 'package.json'),
  ]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof parsed?.version === 'string' && parsed.version.trim()) return parsed.version.trim();
    } catch { /* missing */ }
  }
  return 'unknown';
}

const input = await readHookInput();
