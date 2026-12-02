// #3306: published 3.56.0+ exact-version wrapper. Retain native bytes only after
// exercising version, CLI/MCP delegation and mismatch visibility in isolation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { sourceBoundProbe, environmentIdentity } from '../composition-inputs.mjs';
const reviewed = new Set([
  'ecdd8a8f7ee482fa8a1e0f0c479d2cab1e6f77e99b15d5890e2a20e623a0b2fe',
  '91d3266baf07a260a3eb881e68aed2e0c9a460c799b2b15dcbafa8e8ac9c7b57', // 3.59.17: native shutdownBridge teardown (#3226).
  '0c7c95627029df1a9b7cef2f1d892262446b289b390205205289bcf9cad74ca3', // 3.71.1: fail closed when the native CLI installation is absent (#3306).
]);
const proofs = new Map();
export function nativeWrapperSatisfied(source) {
    return sourceBoundProbe([process.execPath, new URL(import.meta.url)], () => nativeWrapperProof(source), { environment: ['PATH'] });
}
function nativeWrapperProof(source) {
    const normalized = source.replaceAll('\r\n', '\n');
    if (!reviewed.has(createHash('sha256').update(normalized).digest('hex'))) return false;
    const digest = createHash('sha256').update(normalized).digest('hex');
    const key = digest + '\0' + environmentIdentity('PATH');
    if (proofs.has(key)) return proofs.get(key);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-wrapper-'));
    const write = (file, body) => {
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body);
    };
    try {
        const wrapper = path.join(root, 'node_modules/ruflo');
        const cli = path.join(root, 'node_modules/@claude-flow/cli');
        write(path.join(wrapper, 'package.json'), JSON.stringify({ type: 'module', version: '3.56.3',
            dependencies: { '@claude-flow/cli': '3.56.3' } }));
        write(path.join(cli, 'package.json'), JSON.stringify({ type: 'module', version: '3.56.3' }));
        write(path.join(wrapper, 'bin/ruflo.js'), source);
        write(path.join(cli, 'bin/cli.js'), 'console.log(JSON.stringify(process.argv.slice(2)));');
        write(path.join(cli, 'dist/src/index.js'),
            'export class CLI { async run() { console.log(JSON.stringify(process.argv.slice(2))); } }');
        const run = args => spawnSync(process.execPath, [path.join(wrapper, 'bin/ruflo.js'), ...args],
            { encoding: 'utf8', timeout: 5000, env: { HOME: root, PATH: process.env.PATH } });
        write(path.join(cli, 'dist/src/memory/memory-bridge.js'),
            'export async function shutdownBridge() { await new Promise(r => setTimeout(r, 10)); console.error("native-shutdown-proof"); }');
        const version = run(['--version']), mcp = run(['mcp', 'start']);
        const command = run(['memory', 'search', 'literal words']);
        write(path.join(cli, 'package.json'), '{"type":"module","version":"3.54.1"}');
        const mismatch = run(['mcp', 'start']);
        const proven = version.status === 0 && version.stdout.trim() === 'ruflo v3.56.3'
            && mcp.status === 0 && mcp.stdout.trim() === '["mcp","start"]'
            && command.status === 0 && command.stdout.trim() === '["memory","search","literal words"]'
            && mismatch.status === 0 && mismatch.stderr.includes('expects @claude-flow/cli v3.56.3')
            && mismatch.stderr.includes('resolved v3.54.1');
        let teardownPreserved = true;
        if (source.includes('shutdownBridge')) {
            write(path.join(cli, 'dist/src/index.js'),
                'export class CLI { async run() { process.exitCode = 17; } }');
            const failed = run(['memory', 'list']);
            teardownPreserved = command.stderr.includes('native-shutdown-proof')
                && failed.status === 17 && failed.stderr.includes('native-shutdown-proof');
        }
        let incompletePreserved = true;
        if (source.includes('ruflo installation is incomplete:')) {
            fs.rmSync(cli, { recursive: true, force: true });
            const missing = run(['mcp', 'start']), missingVersion = run(['--version']);
            incompletePreserved = [missing, missingVersion].every(result => result.status === 1
                && result.stdout === '' && result.stderr.includes('ruflo installation is incomplete:')
                && !result.stderr.includes('ERR_MODULE_NOT_FOUND'));
        }
        const result = proven && teardownPreserved && incompletePreserved;
        if (result) proofs.set(key, true);
        return result;
    } catch { return false; }
    finally { fs.rmSync(root, { recursive: true, force: true }); }
}
