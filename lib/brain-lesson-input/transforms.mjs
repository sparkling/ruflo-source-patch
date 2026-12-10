// Exact native seams for Brain #577. No installed source is imported or executed.
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#577 lesson-input)';
export const GATE_CAPABILITY = 'lesson-input-modes-v1';
const SHELL_READ_BEFORE = "INPUT=\"\"\n# BOUNDED READ (2026-07-27, ADR-055 F20): an unqualified `read` never returns on a stdin that is\n# opened and never closed \u2014 measured across the mesh, 18 of 37 registered commands sat until the\n# harness killed them. Real Claude Code writes and closes, so this costs no normal turn; that is\n# exactly why a hook that CAN hang forever survives unnoticed. -t bounds the wait, and the string\n# is truncated AFTER the loop because a hook payload is one line with no newline, so `read` hands\n# the whole thing back at once and a per-iteration cap never fires.\nwhile [ ${#INPUT} -lt 65536 ]; do\n  _l=\"\"\n  _rc=0\n  IFS= read -r -t 2 -n $(((65536 - ${#INPUT}) * 4)) _l || _rc=$?\n  INPUT+=\"$_l\"\n  [ \"$_rc\" -ne 0 ] && break\ndone\nINPUT=\"${INPUT:0:65536}\"\nHOOK_INPUT_JS=\"$HERE/hook-input.mjs\"";
const SESSION_BEFORE = "if [ -f \"$HOOK_INPUT_JS\" ]; then\n  SID=$(printf '%s' \"$INPUT\" | node \"$HOOK_INPUT_JS\" field session_id 2>/dev/null) || SID=\"\"\n  [ -n \"$SID\" ] && ARGS+=(--session \"$SID\")\nfi";
const SHELL_INPUT = `# ${PATCH_MARKER}: do not invoke an old gate that silently ignores the stdin flag.
if ! grep -Fq '${GATE_CAPABILITY}' "$GATE"; then
  printf '%s\\n' 'Lesson input interface unavailable' >&2
  exit 1
fi
INPUT=$(node "$GATE" --lesson-envelope-v1) || exit 1
[ -n "$INPUT" ] || { printf '%s\\n' 'Lesson input unavailable or incomplete' >&2; exit 1; }
ARGS=()`;
const GATE_INPUT = `// ${PATCH_MARKER}: ${GATE_CAPABILITY}; default callers do not read stdin.
let lessonInput = null;
const lessonEnvelopeMode = argv.includes('--lesson-envelope-v1');
const lessonCommandMode = argv.includes('--lesson-command-only-v1');
if (argv.includes('--lesson-input-v1') || lessonEnvelopeMode || lessonCommandMode) {
  let deadlineTimer;
  try {
    const inherited = Number(process.env.RUVNET_DECISION_DEADLINE);
    const deadlineMs = Math.min(Date.now() + 2000, Number.isFinite(inherited) && inherited > 0 ? inherited : Infinity);
    if (Date.now() >= deadlineMs || lessonEnvelopeMode && lessonCommandMode) throw new Error('Invalid lesson input boundary');
    const helper = await import('./hook-input.mjs');
    if (Date.now() >= deadlineMs) throw new Error('Lesson input deadline');
    // Reuse the native reader unchanged. One extra byte detects overflow; EOF
    // distinguishes the native idle/error/cap prefix from a complete envelope.
    const raw = await Promise.race([
      helper.readStdinBounded({ maxBytes: 1048577 }),
      new Promise((_, reject) => { deadlineTimer = setTimeout(() => reject(new Error('Lesson input deadline')), Math.max(0, deadlineMs - Date.now())); }),
    ]);
    clearTimeout(deadlineTimer);
    if (Date.now() >= deadlineMs || !process.stdin.readableEnded || process.stdin.errored || raw.length > 1048576)
      throw new Error('Lesson input incomplete');
    const ev = helper.parseHookEvent(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
    if (!ev || Array.isArray(ev)) throw new Error('Invalid lesson input');
    lessonInput = { session: helper.field(ev, 'session_id'), command: helper.commandOf(ev) };
    if (Date.now() >= deadlineMs) throw new Error('Lesson input deadline');
    if (lessonEnvelopeMode || lessonCommandMode) {
      await new Promise((resolve, reject) => {
        process.stdout.once('error', reject);
        process.stdout.write(lessonEnvelopeMode ? raw : lessonInput.command, error => error ? reject(error) : resolve());
      });
      process.exit(0); // No trigger, store, cap or lesson presentation access in these modes.
    }
  } catch {
    clearTimeout(deadlineTimer);
    process.stderr.write('Lesson input unavailable or incomplete\\n'); process.exit(1);
  }
}
const triggers = allArgs('--trigger');`;
export const SPECS = [
  { relative: 'scripts/lesson-hooks.sh', edits: [
    ['complete-reader', SHELL_READ_BEFORE, '# Complete input is acquired by the gate below.\n# native lesson reader: bounded'],
    ['compatible-gate', 'ARGS=()', SHELL_INPUT],
    ['session-stdin', SESSION_BEFORE, '# Session identity travels in the complete stdin envelope, never raw argv.'],
    ['command-mode', 'if [ "$EVENT" = "PreToolUse-bash" ] && [ -f "$HOOK_INPUT_JS" ]; then', 'if [ "$EVENT" = "PreToolUse-bash" ]; then'],
    ['command-stdin', '  CMD=$(printf \'%s\' "$INPUT" | node "$HOOK_INPUT_JS" command 2>/dev/null) || CMD=""\n  ARGS+=(--command "$CMD")',
      '  CMD=$(printf \'%s\' "$INPUT" | node "$GATE" --lesson-command-only-v1) || exit 1\n  ARGS+=(--lesson-command-v1)'],
    ['gate-stdin', '$TIMEOUT node "$GATE" --event "$CLAUDE_EVENT" "${ARGS[@]}"',
      'printf \'%s\' "$INPUT" | $TIMEOUT node "$GATE" --lesson-input-v1 --event "$CLAUDE_EVENT" "${ARGS[@]}"'],
  ] },
  { relative: 'scripts/lesson-gate.mjs', edits: [
    ['gate-input', "const triggers = allArgs('--trigger');", GATE_INPUT],
    ['session-input', "const session = arg('--session');", "const session = lessonInput ? lessonInput.session || null : arg('--session');"],
    ['command-input', "const command = commandIdx >= 0 ? (argv[commandIdx + 1] ?? '') : null;",
      "const command = lessonInput && argv.includes('--lesson-command-v1') ? lessonInput.command\n  : commandIdx >= 0 ? (argv[commandIdx + 1] ?? '') : null;"],
  ] },
];
// Keep each native reader's exact inverse; publication must never rebaseline a legacy owner.
SPECS.splice(1, 0, { relative: 'scripts/lesson-hooks.sh', edits: SPECS[0].edits.map((edit, index) => index
  ? edit : [edit[0], "INPUT=\"\"\n# BOUNDED READ (2026-07-27, ADR-055 F20): an unqualified `read` never returns on a stdin that is\n# opened and never closed \u2014 measured across the mesh, 18 of 37 registered commands sat until the\n# harness killed them. Real Claude Code writes and closes, so this costs no normal turn; that is\n# exactly why a hook that CAN hang forever survives unnoticed. -t bounds the wait, and the string\n# is truncated AFTER the loop because a hook payload is one line with no newline, so `read` hands\n# the whole thing back at once and a per-iteration cap never fires.\nwhile IFS= read -r -t 2 _l; do\n  INPUT+=\"$_l\"$'\\n'\n  [ ${#INPUT} -ge 65536 ] && break\ndone\n[ -n \"$_l\" ] && INPUT+=\"$_l\"$'\\n'\nINPUT=\"${INPUT:0:65536}\"\nHOOK_INPUT_JS=\"$HERE/hook-input.mjs\"", edit[2].replace('native lesson reader: bounded', 'native lesson reader: legacy')]) });
// 5.5.7's larger native buffer still accepts cap/error/deadline prefixes. Reuse
// the same complete-envelope path and retain its exact native inverse.
SPECS.splice(2, 0, { relative: 'scripts/lesson-hooks.sh', edits: SPECS[0].edits.map((edit, index) => index
  ? edit : [edit[0], "INPUT=\"\"\n# BOUNDED READ (2026-07-27, ADR-055 F20): an unqualified `read` never returns on a stdin that is\n# opened and never closed — measured across the mesh, 18 of 37 registered commands sat until the\n# harness killed them. Real Claude Code writes and closes, so this costs no normal turn; that is\n# exactly why a hook that CAN hang forever survives unnoticed. -t bounds the wait, and the string\n# is truncated AFTER the loop because a hook payload is one line with no newline, so `read` hands\n# the whole thing back at once and a per-iteration cap never fires.\n# Issue #577: read up to the parent's full 1 MiB permitted JSON ceiling (never truncate at 64 KiB\n# and never close the pipe early to cause EPIPE on valid large hook events). `-t 2` still bounds\n# an unclosed pipe so the hook can never hang.\nMAX_INPUT_BYTES=1048576\n# Bounded buffered stdin read: reads up to 1 MiB in native chunks (~35ms on 900 KB vs ~850ms\n# for bash `read -t` 1-byte syscalls) AND exits after 2s if stdin is held open (ADR-055 F20).\nINPUT=\"$(node -e '\nconst MAX = 1048576;\nlet bytes = 0;\nconst chunks = [];\nlet done = false;\nconst finish = () => {\n  if (done) return;\n  done = true;\n  clearTimeout(timer);\n  process.stdin.pause();\n  process.stdout.write(Buffer.concat(chunks).subarray(0, MAX));\n  process.exit(0);\n};\nconst timer = setTimeout(finish, 2000);\nprocess.stdin.on(\"data\", (c) => {\n  if (done) return;\n  chunks.push(c);\n  bytes += c.length;\n  if (bytes >= MAX) finish();\n});\nprocess.stdin.on(\"end\", finish);\nprocess.stdin.on(\"error\", finish);\nprocess.stdin.resume();\n' 2>/dev/null || true)\"\nHOOK_INPUT_JS=\"$HERE/hook-input.mjs\"", edit[2].replace('native lesson reader: bounded', 'native lesson reader: 5.5.7')]) });
const count = (source, part) => source.split(part).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
export const matchingSpec = (source, patched) => SPECS.filter(spec =>
  spec.edits.every(([, from, to]) => count(source, patched ? to : from) === 1));
export const isPatched = source => hasPatch(source) && matchingSpec(source, true).length === 1;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const specs = matchingSpec(source, false);
  if (hasPatch(source) || specs.length !== 1) return { next: source, applied: [], missing: ['native complete lesson input'] };
  const { edits } = specs[0];
  return { next: edits.reduce((text, [, from, to]) => text.replace(from, () => to), source),
    applied: edits.map(([name]) => name), missing: [] };
}
export const reverse = source => isPatched(source)
  ? matchingSpec(source, true)[0].edits.reduceRight((text, [, from, to]) => text.replace(to, () => from), source) : source;
// For hash-qualified siblings: partial/unknown overlays return null, never stripped admission.
export function exactPredecessor(source) {
  if (!hasPatch(source)) return source;
  if (!isPatched(source)) return null;
  const before = reverse(source);
  return patchSource(before).next === source ? before : null;
}
