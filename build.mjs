import { stripTypeScriptTypes } from 'node:module';
import { readdir, readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root,'dist');
await rm(out,{recursive:true,force:true});
await mkdir(out);
await cp(path.join(root,'public'),out,{recursive:true});
for (const name of await readdir(path.join(root,'src'))) {
  if (!name.endsWith('.ts') || name.endsWith('.d.ts')) continue;
  const source = await readFile(path.join(root,'src',name),'utf8');
  const js = stripTypeScriptTypes(source,{mode:'strip'});
  await writeFile(path.join(out,name.replace(/\.ts$/,'.js')),js);
}
console.log('Built dist/ — load this folder in Chrome or Edge.');

await cp(path.join(out,'popup.html'),path.join(out,'panel.html'));
