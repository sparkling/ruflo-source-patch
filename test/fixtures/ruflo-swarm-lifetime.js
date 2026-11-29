// Exact native 3.80.12 excerpts: store/reconciler, default init and shutdown. Tests inject inert dependencies.
/**
 * Swarm MCP Tools for CLI
 *
 * Tool definitions for swarm coordination with file-based state persistence.
 * Replaces previous stub implementations with real state tracking.
 */
import { closeSync, existsSync, mkdirSync, openSync, renameSync, statSync, unlinkSync, writeFileSync, } from 'node:fs';
import { join } from 'node:path';
import { nullPrototypeRecords, readPreservedJsonStore } from './record-store.js';
import { getProjectCwd } from './types.js';
import { validateIdentifier } from './validate-input.js';
import { noteFirstAgentRun } from '../funnel/activation.js';
import { createApscState, isApscAgentEligible, normalizeApscConfig, recordApscSignal, } from '../services/pheromone-adaptive.js';
// Swarm state persistence
const SWARM_DIR = '.claude-flow/swarm';
const SWARM_STATE_FILE = 'swarm-state.json';
const SWARM_STATE_LOCK = 'swarm-state.lock';
const SWARM_LOCK_STALE_MS = 10_000;
function getSwarmDir() {
    return join(getProjectCwd(), SWARM_DIR);
}
function getSwarmStatePath() {
    return join(getSwarmDir(), SWARM_STATE_FILE);
}
function ensureSwarmDir() {
    const dir = getSwarmDir();
    if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
}
/**
 * #1799 — return true when `pid` belongs to a live process. process.kill(pid, 0)
 * with signal 0 is the documented liveness probe: ESRCH ⇒ dead, EPERM ⇒ alive
 * but owned by another user (still alive — don't reap), success ⇒ alive.
 */
function isPidAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (e) {
        return e.code === 'EPERM';
    }
}
/**
 * #1799 — Walk swarms with status='running' and mark orphans as 'terminated':
 *
 *   - PID-based: if `pid` is set and the process is dead, the swarm is an
 *     orphan (host crashed / shell exited / daemon backgrounded poorly).
 *   - TTL fallback: pre-#1799 entries have no `pid`; reap them when their
 *     `updatedAt` is older than 24h. This is conservative — long-idle but
 *     legitimately running swarms can recover by writing a heartbeat.
 *
 * Mutates `store` in place; returns the count for the caller to decide
 * whether to persist.
 */
const ORPHAN_TTL_MS = 24 * 60 * 60 * 1000;
function reconcileOrphanSwarms(store) {
    let reconciled = 0;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    for (const swarm of Object.values(store.swarms)) {
        if (swarm.status !== 'running')
            continue;
        let orphanReason = null;
        if (typeof swarm.pid === 'number') {
            if (!isPidAlive(swarm.pid)) {
                orphanReason = `host process ${swarm.pid} exited`;
            }
        }
        else {
            const ageMs = nowMs - new Date(swarm.updatedAt).getTime();
            if (Number.isFinite(ageMs) && ageMs > ORPHAN_TTL_MS) {
                orphanReason = `no pid recorded and heartbeat is ${Math.round(ageMs / 3600000)}h stale`;
            }
        }
        if (orphanReason) {
            swarm.status = 'terminated';
            swarm.terminationReason = orphanReason;
            swarm.updatedAt = nowIso;
            reconciled++;
        }
    }
    return reconciled;
}
// #2085 — exported so `agent-tools.ts agent_spawn` can push into
// `swarm.agents` (the field `swarm_status` reads).
export function loadSwarmStore() {
    // #4737: a parse error used to fall through to an empty store, and the next
    // save (or orphan reconcile) overwrote swarm-state.json. Only a missing
    // file is empty; corrupt bytes are copied aside and the error is reported.
    const store = readPreservedJsonStore(getSwarmStatePath(), 'swarm', () => ({ swarms: {}, version: '3.0.0' }), (candidate) => {
        const swarms = candidate.swarms;
        return swarms === undefined || (!!swarms && typeof swarms === 'object' && !Array.isArray(swarms));
    });
    if (!store.swarms)
        store.swarms = {};
    // Record ids come from MCP input. A null prototype stops `__proto__` and
    // `constructor` from resolving onto Object.prototype.
    store.swarms = nullPrototypeRecords(store.swarms);
    // #1799 — reconcile orphans on every load and persist if anything changed.
    // Cheap (process.kill(pid, 0) is sub-millisecond) and means
    // `swarm_status`/`swarm_health` never see ghost "running" entries.
    const reconciled = reconcileOrphanSwarms(store);
    if (reconciled > 0) {
        try {
            saveSwarmStore(store);
        }
        catch { /* best-effort */ }
    }
    return store;
}
export function saveSwarmStore(store) {
    ensureSwarmDir();
    const target = getSwarmStatePath();
    const temporary = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
        writeFileSync(temporary, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
        renameSync(temporary, target);
    }
    catch (error) {
        try {
            unlinkSync(temporary);
        }
        catch { /* already renamed or never created */ }
        throw error;
    }
}
function withSwarmStoreLock(operation) {
    ensureSwarmDir();
    const lockPath = join(getSwarmDir(), SWARM_STATE_LOCK);
    let descriptor;
    const waiter = new Int32Array(new SharedArrayBuffer(4));
    for (let attempt = 0; attempt < 100; attempt++) {
        try {
            descriptor = openSync(lockPath, 'wx', 0o600);
            break;
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
            try {
                if (Date.now() - statSync(lockPath).mtimeMs > SWARM_LOCK_STALE_MS) {
                    unlinkSync(lockPath);
                    continue;
                }
            }
            catch { /* another writer released it */ }
            Atomics.wait(waiter, 0, 0, 10);
        }
    }
    if (descriptor === undefined)
        throw new Error('swarm state is busy; retry the outcome update');
    try {
        return operation();
    }
    finally {
        try {
            closeSync(descriptor);
        }
        catch { /* best effort */ }
        try {
            unlinkSync(lockPath);
        }
        catch { /* best effort */ }
    }
}
// Input validation
const VALID_TOPOLOGIES = new Set([
    'hierarchical', 'mesh', 'hierarchical-mesh', 'ring', 'star', 'hybrid', 'adaptive', 'pheromone-adaptive',
]);
function latestRunningSwarm(store) {
    return Object.values(store.swarms)
        .filter((swarm) => swarm.status === 'running')
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];
}
function apscStateOf(swarm) {
    if (!swarm || swarm.topology !== 'pheromone-adaptive')
        return undefined;
    const state = swarm.config.apscState;
    return state?.schemaVersion ? state : undefined;
}
/** Shared by hooks_post-task so outcome labels immediately drive APSC. */
export function recordSwarmPheromoneSignal(signal) {
    return withSwarmStoreLock(() => {
        const store = loadSwarmStore();
        const swarm = latestRunningSwarm(store);
        const current = apscStateOf(swarm);
        if (!swarm || !current)
            return { active: false, reason: 'no running pheromone-adaptive swarm' };
        const result = recordApscSignal(current, signal);
        swarm.config.apscState = result.state;
        swarm.updatedAt = new Date().toISOString();
        saveSwarmStore(store);
        return { active: true, swarmId: swarm.swarmId, decision: result.decision };
    });
}
/** Scheduling gate used by agent_execute. Dry-run topologies remain eligible. */
export function pheromoneAgentEligibility(agentId) {
    const current = apscStateOf(latestRunningSwarm(loadSwarmStore()));
    if (!current)
        return { eligible: true, active: false };
    const eligible = isApscAgentEligible(current, agentId);
    return {
        eligible,
        active: true,
        reason: eligible ? undefined : 'agent suspended by pheromone-adaptive scheduling gate',
    };
}
export const swarmTools = [
    {
        name: 'swarm_init',
        description: 'Initialize a swarm with persistent state tracking Use when native Task tool is wrong because you need multi-agent coordination — topology (hierarchical/mesh/star), consensus (raft/byzantine/gossip/crdt/quorum), shared memory namespace, or anti-drift gates. For independent one-shot subagents, native Task is fine; spawn each separately.',
        category: 'swarm',
        inputSchema: {
            type: 'object',
            properties: {
                topology: { type: 'string', description: 'Swarm topology type (hierarchical, mesh, hierarchical-mesh, ring, star, hybrid, adaptive, pheromone-adaptive)' },
                maxAgents: { type: 'number', description: 'Maximum number of agents (1-50)' },
                strategy: { type: 'string', description: 'Agent strategy (specialized, balanced, adaptive)' },
                config: { type: 'object', description: 'Additional swarm configuration' },
            },
        },
        handler: async (input) => {
            // Validate user-provided input (#1425)
            if (input.topology) {
                const v = validateIdentifier(input.topology, 'topology');
                if (!v.valid)
                    return { success: false, error: v.error };
            }
            if (input.strategy) {
                const v = validateIdentifier(input.strategy, 'strategy');
                if (!v.valid)
                    return { success: false, error: v.error };
            }
            const topology = input.topology || 'hierarchical-mesh';
            const maxAgents = Math.min(Math.max(input.maxAgents || 15, 1), 50);
            const strategy = input.strategy || 'specialized';
            const config = (input.config || {});
            if (!VALID_TOPOLOGIES.has(topology)) {
                return {
                    success: false,
                    error: `Invalid topology: ${topology}. Valid: ${[...VALID_TOPOLOGIES].join(', ')}`,
                };
            }
            let apscState;
            if (topology === 'pheromone-adaptive') {
                try {
                    const apscConfig = normalizeApscConfig((config.apsc ?? {}));
                    if (apscConfig.minActiveAgents > maxAgents) {
                        return { success: false, error: 'APSC minActiveAgents cannot exceed maxAgents' };
                    }
                    apscState = createApscState(apscConfig);
                }
                catch (error) {
                    return { success: false, error: `Invalid APSC config: ${error.message}` };
                }
            }
            const swarmId = `swarm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const now = new Date().toISOString();
            const swarmState = {
                swarmId,
                topology,
                maxAgents,
                status: 'running',
                agents: [],
                tasks: [],
                config: {
                    topology,
                    maxAgents,
                    strategy,
                    communicationProtocol: config.communicationProtocol || 'message-bus',
                    autoScaling: config.autoScaling ?? true,
                    consensusMechanism: config.consensusMechanism || 'majority',
                    ...(apscState ? { apscState } : {}),
                },
                createdAt: now,
                updatedAt: now,
                // A normal CLI invocation exits immediately after creating this
                // coordination record; its PID is therefore not the swarm lifetime.
                // Long-lived hosts may opt into PID ownership explicitly.
                pid: config.trackHostProcess === true ? process.pid : undefined,
            };
            const store = loadSwarmStore();
            store.swarms[swarmId] = swarmState;
            saveSwarmStore(store);
            noteFirstAgentRun('cli'); // activation funnel (opt-in; no-op without telemetry consent)
            return {
                success: true,
                swarmId,
                topology,
                strategy,
                maxAgents,
                initializedAt: now,
                config: swarmState.config,
                persisted: true,
                apsc: apscState ? {
                    dryRun: apscState.config.dryRun,
                    minActiveAgents: apscState.config.minActiveAgents,
                    minSamples: apscState.config.minSamples,
                } : undefined,
            };
        },
    },
    {
        name: 'swarm_shutdown',
        description: 'Shutdown a swarm and update persistent state Use when native Task tool is wrong because you need multi-agent coordination — topology (hierarchical/mesh/star), consensus (raft/byzantine/gossip/crdt/quorum), shared memory namespace, or anti-drift gates. For independent one-shot subagents, native Task is fine; spawn each separately.',
        category: 'swarm',
        inputSchema: {
            type: 'object',
            properties: {
                swarmId: { type: 'string', description: 'Swarm ID to shutdown' },
                graceful: { type: 'boolean', description: 'Graceful shutdown (default: true)' },
            },
        },
        handler: async (input) => {
            // Validate user-provided input (#1425)
            if (input.swarmId) {
                const v = validateIdentifier(input.swarmId, 'swarmId');
                if (!v.valid)
                    return { success: false, error: v.error };
            }
            const store = loadSwarmStore();
            const swarmId = input.swarmId;
            // Find the swarm
            let target;
            if (swarmId) {
                target = store.swarms[swarmId];
            }
            else {
                // Shutdown most recent running swarm
                const running = Object.values(store.swarms)
                    .filter(s => s.status === 'running')
                    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
                target = running[0];
            }
            if (!target) {
                return {
                    success: false,
                    error: swarmId ? `Swarm ${swarmId} not found` : 'No running swarms to shutdown',
                };
            }
            if (target.status === 'terminated') {
                return {
                    success: false,
                    swarmId: target.swarmId,
                    error: 'Swarm already terminated',
                };
            }
            const { agentTools, getLiveAgentIds } = await import('./agent-tools.js');
            const terminateAgent = agentTools.find(tool => tool.name === 'agent_terminate');
            let agentsTerminated = 0;
            for (const agentId of getLiveAgentIds(target.agents)) {
                const result = await terminateAgent.handler({
                    agentId,
                    force: input.graceful === false,
                });
                if (!result.success) {
                    return { success: false, swarmId: target.swarmId, agentsTerminated, error: result.error };
                }
                agentsTerminated++;
            }
            target.status = 'terminated';
            target.updatedAt = new Date().toISOString();
            saveSwarmStore(store);
            return {
                success: true,
                swarmId: target.swarmId,
                terminated: true,
                graceful: input.graceful ?? true,
                agentsTerminated,
                terminatedAt: target.updatedAt,
            };
        },
    },
];
