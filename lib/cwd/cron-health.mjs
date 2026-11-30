import { execFileSync } from 'node:child_process';

export const CRON_TAG = '# ruflo-source-patch monitor';
export function readCrontab(run = execFileSync) {
  if (process.env.RSP_NO_LAUNCHCTL === '1' && run === execFileSync) return '';
  try { return run('crontab', ['-l'], { encoding: 'utf8', timeout: 4000, env: { ...process.env, LC_ALL: 'C' } }); }
  catch (error) {
    if (error.status === 1 && /^no crontab for [^\n]+\s*$/i.test(String(error.stderr || '').trim())) return '';
    throw new Error(`cannot read existing crontab: ${String(error.stderr || error.message).trim()}`);
  }
}
export function writeCrontab(text) {
  if (process.env.RSP_NO_LAUNCHCTL === '1') return;
  execFileSync('crontab', ['-'], { input: text.endsWith('\n') ? text : `${text}\n` });
}
export function cronWithout(text) {
  return text.split('\n').filter(line => !line.includes(CRON_TAG)).join('\n').replace(/\n+$/, '');
}

// A crontab entry is registration, not evidence that a scheduler can execute it.
// Read only: never start, unmask, enable or replace a system scheduler here.
export function cronServiceState(run = execFileSync) {
  let output;
  try {
    output = run('systemctl', ['show', 'cron.service', 'crond.service', '--no-pager',
      '--property=Id,LoadState,ActiveState,SubState,MainPID,UnitFileState'],
    { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    output = error.stdout?.toString() || '';
  }
  const units = String(output).trim().split(/\n\s*\n/).map(block => Object.fromEntries(
    block.split('\n').filter(line => line.includes('=')).map(line => {
      const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)];
    }),
  )).filter(unit => ['cron.service', 'crond.service'].includes(unit.Id));
  if (units.some(unit => unit.ActiveState === 'active' && unit.SubState === 'running'
      && /^[1-9]\d*$/.test(unit.MainPID || ''))) return { state: 'running' };
  const stopped = units.find(unit => unit.LoadState === 'masked'
    || (unit.LoadState === 'loaded' && ['inactive', 'failed', 'deactivating'].includes(unit.ActiveState)));
  if (stopped) return { state: 'stopped', reason: `${stopped.Id} is ${stopped.LoadState}/${stopped.ActiveState}` };
  return { state: 'unknown', reason: 'cron daemon execution could not be verified' };
}
