// Brain #563: deadline-bound native transcript reading, public projection and identity checks.
import antigravityFs from 'node:fs';
import antigravityPath from 'node:path';

export function antigravityTurnLines(lines) {
  const refuse = (code, message) => { throw Object.assign(Error(message), { code }); };
  let lastStep = -1, maxStep = -1, boundary = -1, ordered = true, last = null;
  for (const line of lines) {
    if (!String(line).trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { refuse('malformed-record', 'Antigravity transcript has a malformed record'); }
    if (!row || !Number.isSafeInteger(row.step_index) || row.step_index < 0)
      refuse('current-order', 'Antigravity transcript step order is unqualified');
    if (row.source === 'USER_EXPLICIT' && row.type === 'USER_INPUT' && row.status === 'DONE') {
      // The current turn starts at the latest explicit user boundary, which must
      // be newer than all retained history. Earlier ordering is not this turn's outcome.
      boundary = row.step_index;
      ordered = boundary > maxStep;
    } else if (boundary >= 0 && row.step_index <= lastStep) ordered = false;
    maxStep = Math.max(maxStep, row.step_index);
    lastStep = row.step_index;
    last = row;
  }
  if (!ordered) refuse('current-order', 'Antigravity transcript step order is unqualified');
  if (boundary < 0) refuse('missing-boundary', 'Antigravity transcript has no qualified public closing response');
  if (!last || last.step_index <= boundary || last.source !== 'MODEL'
    || last.type !== 'PLANNER_RESPONSE' || last.status !== 'DONE' || typeof last.content !== 'string')
    refuse('invalid-final', 'Antigravity transcript has no qualified public closing response');
  // No user/system text, thinking, tool results or inferred actions enter the projection.
  return [JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: last.content } })];
}

export function* antigravityTranscriptLines(identity, deadlineAt, evidence = {}) {
  const refuse = (code, message) => { throw Object.assign(Error(message), { code }); };
  const checkTime = () => {
    if (!Number.isFinite(deadlineAt) || Date.now() >= deadlineAt)
      refuse('deadline', 'Antigravity transcript read exceeded lifecycle deadline');
  };
  checkTime();
  const handle = antigravityFs.openSync(identity.file, antigravityFs.constants.O_RDONLY | antigravityFs.constants.O_NOFOLLOW);
  try {
    const stat = antigravityFs.fstatSync(handle);
    verifyAntigravityTranscript(identity, stat);
    const size = stat.size, decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    let offset = 0, fragments = [], retained = 0;
    Object.assign(evidence, { bytesRead: 0, recordsRead: 0 });
    // Read every record so the latest user boundary cannot fall outside a tail.
    // Memory scales with one chunk and the largest record, not transcript size.
    const chunk = Buffer.alloc(64 * 1024);
    const emit = () => {
      checkTime();
      let line;
      try { line = decoder.decode(Buffer.concat(fragments, retained)); }
      catch { refuse('malformed-record', 'Antigravity transcript has malformed UTF-8'); }
      fragments = []; retained = 0; evidence.recordsRead++;
      return line;
    };
    while (offset < size) {
      checkTime();
      const wanted = Math.min(chunk.length, size - offset);
      const count = antigravityFs.readSync(handle, chunk, 0, wanted, offset);
      if (count <= 0) refuse('incomplete-read', 'Antigravity transcript read was incomplete');
      offset += count; evidence.bytesRead = offset;
      let start = 0, end;
      while ((end = chunk.indexOf(10, start)) !== -1 && end < count) {
        fragments.push(Buffer.from(chunk.subarray(start, end))); retained += end - start;
        yield emit();
        start = end + 1;
      }
      if (start < count) { fragments.push(Buffer.from(chunk.subarray(start, count))); retained += count - start; }
    }
    if (retained) yield emit();
    checkTime();
    verifyAntigravityTranscript(identity, antigravityFs.fstatSync(handle));
  } finally { antigravityFs.closeSync(handle); }
}

export function antigravityTranscriptIdentity(payload, home) {
  const id = payload?.conversationId;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    throw Error('Antigravity transcript conversation identity is invalid');
  // Only the retained native CLI default layout is qualified. Custom app-data roots
  // require separate native evidence; caller paths cannot select another transcript.
  const artifact = antigravityPath.join(antigravityFs.realpathSync(home), '.gemini', 'antigravity-cli', 'brain', id);
  const logs = antigravityPath.join(artifact, '.system_generated', 'logs'), file = payload.transcriptPath;
  if (payload.artifactDirectoryPath !== artifact
    || !['transcript.jsonl', 'transcript_full.jsonl'].some(name => file === antigravityPath.join(logs, name)))
    throw Error('Antigravity transcript path does not belong to this conversation');
  const directory = antigravityFs.lstatSync(artifact), stat = antigravityFs.lstatSync(file);
  if (!directory.isDirectory() || directory.isSymbolicLink() || !stat.isFile() || stat.isSymbolicLink()
    || antigravityFs.realpathSync(artifact) !== artifact || antigravityFs.realpathSync(file) !== file
    || (typeof process.getuid === 'function' && (stat.uid !== process.getuid() || directory.uid !== process.getuid())))
    throw Error('Antigravity transcript filesystem ownership is unqualified');
  return { file, artifact, directory: [directory.dev, directory.ino, directory.uid],
    fileIdentity: [stat.dev, stat.ino, stat.uid, stat.size, stat.mtimeMs, stat.ctimeMs] };
}

export function verifyAntigravityTranscript(identity, opened) {
  const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
  const signature = stat => [stat.dev, stat.ino, stat.uid, stat.size, stat.mtimeMs, stat.ctimeMs];
  const current = antigravityFs.lstatSync(identity.file), directory = antigravityFs.lstatSync(identity.artifact);
  if (!opened.isFile() || !current.isFile() || current.isSymbolicLink() || !directory.isDirectory() || directory.isSymbolicLink()
    || antigravityFs.realpathSync(identity.file) !== identity.file || antigravityFs.realpathSync(identity.artifact) !== identity.artifact
    || !same(signature(opened), identity.fileIdentity) || !same(signature(current), identity.fileIdentity)
    || !same([directory.dev, directory.ino, directory.uid], identity.directory))
    throw Error('Antigravity transcript changed during capture');
}
