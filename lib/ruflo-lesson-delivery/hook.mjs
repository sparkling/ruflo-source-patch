// Register only as the sole owner of this UserPromptSubmit output, outside the checkout.
// argv: sealed route, CLI root, compiler, screen, git, ticket, independent ticket digest, role.
import {writeSync} from 'node:fs';
import {decode} from './authority.mjs';
import {deliver} from './delivery.mjs';

process.umask(0o077);
async function main() {
  if(process.argv.length!==10)throw new Error();
  const [route,cli,compiler,screen,git,ticket,pin,role]=process.argv.slice(2);
  const chunks=[];
  let size=0;
  for await(const chunk of process.stdin) {
    size+=chunk.length;
    if(size>128*1024)throw new Error();
    chunks.push(chunk);
  }
  const event=decode(Buffer.concat(chunks));
  const status=await deliver({route,cli,compiler,screen,git,ticket,pin,role},event,wire=>{
    const bytes=Buffer.from(wire);
    return writeSync(1,bytes)===bytes.length;
  });
  if(status.outcome==='sent')return;
  process.stderr.write('Ruflo project lesson '+status.outcome+'.\n');
  if(status.outcome!=='withheld')process.exitCode=1;
}
main().catch(()=>{
  process.stderr.write('Ruflo project lesson withheld (invalid input).\n');
});
