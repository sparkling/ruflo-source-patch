// Verbatim native Brain 5.5.0 checkpoint: actual event is already preserved.
export async function checkpoint({ projectDir, event, payload = {}, env = process.env, bin, deadlineAt = Date.now() + 7000, now = Date.now } = {}) {
  if (String(env.RUVNET_TURN_CAPTURE || '').toLowerCase() === 'off') return { stored: false, skipped: 'RUVNET_TURN_CAPTURE=off' };
  const store = projectStore(projectDir, { deadlineAt });
  if (store.refused && store.withheld) return { stored: false, db: store.db, project: store.root, skipped: `canonical project store refused: ${store.refused}` };
  if (!store.adopted) return { stored: false, db: store.db, project: store.root, skipped: 'project has not adopted a .swarm/memory.db' };
  // A short session hash keeps two sessions' same-millisecond checkpoints apart; --no-upsert makes a
  // collision a refusal (ledger row) instead of a silent overwrite (review m1).
  const sid = crypto.createHash('sha256').update(String(payload.session_id ?? process.pid)).digest('hex').slice(0, 8);
  const key = `${AUTO_PREFIX}${now()}-${sid}`;
  const value = JSON.stringify({ kind: 'automatic-checkpoint', event, session: payload.session_id ?? null,
    at: new Date(now()).toISOString(), ...gitFacts(projectDir, deadlineAt) });
  const options = { db: store.db, env, bin, deadlineAt };
  const stored = await rufloMemory(['store', '--key', key, '-n', store.namespace, '--value', value, '--no-upsert'], options);
  if (!stored.ok) return { stored: false, key, db: store.db, project: store.root, skipped: `store failed: ${stored.error}` };
  const readBack = await retrieve(key, store.namespace, options);
  return { stored: true, key, namespace: store.namespace, db: store.db, project: store.root, verified: readBack === value };
}
