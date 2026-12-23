// After a build, writes into sw.js every file it should keep.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

export function precache(): Plugin {
  let out = '';
  return {
    name: 'precache',
    apply: 'build',
    configResolved: (config) => void (out = join(config.root, config.build.outDir)),
    async closeBundle() {
      const entries = await readdir(out, { recursive: true, withFileTypes: true });
      const paths = entries
        .filter((e) => e.isFile())
        .map((e) => relative(out, join(e.parentPath, e.name)).split('\\').join('/'))
        .filter((p) => p !== 'sw.js')
        .sort();
      const hash = createHash('sha256');
      for (const path of paths) hash.update(path).update(await readFile(join(out, path)));
      // The page itself is asked for as the folder.
      const files = paths.map((p) => (p === 'index.html' ? './' : p));
      const script = await readFile(join(out, 'sw.js'), 'utf8');
      const filled = script
        .replace('const FILES = [];', `const FILES = ${JSON.stringify(files)};`)
        .replace("const VERSION = 'dev';", `const VERSION = '${hash.digest('hex').slice(0, 12)}';`);
      if (filled === script) throw new Error('sw.js has no place for the file list');
      await writeFile(join(out, 'sw.js'), filled);
    },
  };
}
