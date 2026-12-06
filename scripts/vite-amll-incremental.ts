import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

import { normalizePath,type Plugin } from 'vite';

const packageName = '@applemusic-like-lyrics/core';
const supportedVersion = '0.6.0';

// The view adapter needs the same constructors and CSS module as DomLyricPlayer.
// Keep this export-only patch tied to the Core build whose internals it uses.
export function amllIncrementalExports(): Plugin {
  const entry = normalizePath(
    resolve(dirname(createRequire(import.meta.url).resolve(packageName)), 'amll-core.mjs')
  );
  const fail = (reason: string) => new Error(`[AMLL ${supportedVersion} patch] ${reason}`);
  const declarations = [
    'var LyricLineEl = class extends LyricLineBase {',
    'var LyricLineGroup = class extends LyricLineGroupBase {',
    'var lyric_player_module_default = {',
    'export { AbstractBaseRenderer, BackgroundRender, BaseRenderer, DomLyricPlayer,',
    '//# sourceMappingURL=amll-core.mjs.map'
  ];
  function checkBuild(code: string) {
    for (const marker of declarations) {
      const index = code.indexOf(marker);
      if (index === -1 || code.indexOf(marker, index + marker.length) !== -1) {
        throw fail(`Expected exactly one occurrence of ${marker}`);
      }
    }
  }

  return {
    name: 'zephyrus-amll-incremental-exports',
    enforce: 'pre',
    buildStart() {
      const manifest = JSON.parse(readFileSync(resolve(dirname(entry), '../package.json'), 'utf8'));
      if (manifest.name !== packageName || manifest.version !== supportedVersion) {
        throw fail(`Unsupported installed package ${manifest.name}@${manifest.version}`);
      }
      checkBuild(readFileSync(entry, 'utf8'));
    },
    transform(code, id) {
      if (normalizePath(id.split('?')[0]) !== entry) return;
      checkBuild(code);
      return {
        code: code.replace(
          '//# sourceMappingURL=amll-core.mjs.map',
          'export { LyricLineEl as ZephyrusAmllLine, LyricLineGroup as ZephyrusAmllGroup, lyric_player_module_default as zephyrusAmllClasses };\n//# sourceMappingURL=amll-core.mjs.map'
        ),
        map: null
      };
    }
  };
}
