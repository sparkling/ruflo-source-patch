// Ruflo #5194: explicit recovery of the legacy PID-less TTL termination only.
// These functions are emitted into the native swarm module and reuse its store/lock.
export function recoverSwarm(input) {
  const refuse = (error, extra = {}) => ({ success: false, applied: false, error, ...extra });
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || typeof input.swarmId !== 'string' || !input.swarmId)
    return refuse('An exact swarmId is required');
  if (Object.keys(input).some(key => !['swarmId', 'dryRun', 'expectedUpdatedAt', 'expectedRecordSha256'].includes(key)))
    return refuse('Unsupported recovery parameter');
  const identifier = validateIdentifier(input.swarmId, 'swarmId');
  if (!identifier.valid) return refuse(identifier.error);
  if (input.dryRun !== undefined && typeof input.dryRun !== 'boolean')
    return refuse('dryRun must be a boolean');
  const dryRun = input.dryRun !== false;
  if (!dryRun && (typeof input.expectedUpdatedAt !== 'string'
    || typeof input.expectedRecordSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRecordSha256)))
    return refuse('Apply requires expectedUpdatedAt and expectedRecordSha256 from the preview');
  const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const operation = () => {
    const store = readSwarmStoreUnreconciled();
    const record = Object.hasOwn(store.swarms, input.swarmId) ? store.swarms[input.swarmId] : null;
    if (!record || typeof record !== 'object' || Array.isArray(record) || record.swarmId !== input.swarmId)
      return refuse('Exact swarm record not found');
    const reason = typeof record.terminationReason === 'string'
      ? /^no pid recorded and heartbeat is ([0-9]+)h stale$/.exec(record.terminationReason) : null;
    if (record.status !== 'terminated' || Object.hasOwn(record, 'pid') || !reason
      || !Number.isSafeInteger(Number(reason[1])) || Number(reason[1]) < 24
      || typeof record.updatedAt !== 'string' || !Number.isFinite(Date.parse(record.updatedAt)))
      return refuse('Record is not an eligible legacy PID-less TTL termination');
    if (Object.hasOwn(record, 'ttlRecovery')) return refuse('Existing ttlRecovery field must not be overwritten');
    const previousRecordSha256 = digest(record);
    const preview = { swarmId: input.swarmId, updatedAt: record.updatedAt,
      recordSha256: previousRecordSha256, terminationReason: record.terminationReason };
    if (dryRun) return { success: true, dryRun: true, eligible: true, applied: false, ...preview };
    if (input.expectedUpdatedAt !== record.updatedAt || input.expectedRecordSha256 !== previousRecordSha256)
      return refuse('Record changed since preview; no recovery was written');
    const recoveredAt = new Date().toISOString();
    record.ttlRecovery = { previousRecordSha256, terminationReason: record.terminationReason,
      terminatedAt: record.updatedAt, recoveredAt };
    record.status = 'running';
    record.updatedAt = recoveredAt;
    delete record.terminationReason;
    const expectedStore = JSON.stringify(store);
    let writeCompleted = false;
    try {
      saveSwarmStore(store);
      writeCompleted = true;
      if (JSON.stringify(readSwarmStoreUnreconciled()) !== expectedStore)
        throw new Error('Saved swarm store did not read back exactly');
    } catch (error) {
      return refuse('Recovery write/readback failed; outcome unknown. Do not retry automatically.',
        { applied: null, writeAttempted: true, writeCompleted, detail: error.message, swarmId: input.swarmId });
    }
    return { success: true, dryRun: false, applied: true, swarmId: input.swarmId,
      updatedAt: recoveredAt, recordSha256: digest(record), recovery: record.ttlRecovery };
  };
  try {
    // Other native writers do not all use this lock. The owning coordinator must settle
    // competing mutations; this synchronous operation is not a cross-process global CAS.
    return dryRun ? operation() : withSwarmStoreLock(operation);
  } catch (error) {
    return refuse(error.message);
  }
}

export const recoveryToolMetadata = {
  name: 'swarm_recover',
  description: 'Preview or explicitly recover one original PID-less swarm falsely terminated by the legacy 24h TTL. Not a general resume. Settle competing ledger mutations with the owning coordinator before apply; no agent is launched or stopped. A failed post-write readback has an unknown outcome and must not be retried automatically.',
  category: 'swarm',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['swarmId'],
    properties: {
      swarmId: { type: 'string', minLength: 1, description: 'Exact existing swarm ID' },
      dryRun: { type: 'boolean', default: true, description: 'Non-reconciling eligibility preview; false explicitly applies recovery' },
      expectedUpdatedAt: { type: 'string', description: 'Exact preview timestamp, required for apply' },
      expectedRecordSha256: { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'Exact opaque preview digest, required for apply' },
    },
  },
};
