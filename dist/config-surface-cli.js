#!/usr/bin/env node
// dawn-config-surface [pkgDir ...] — exit 1 unless every package exposes its
// config surface (see config-surface.ts). Wire into a lib's prepublishOnly /
// test so a lib cannot ship hidden constants.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkConfigSurface, formatConfigSurface } from './config-surface.js';
const dirs = process.argv.slice(2);
let failed = false;
for (const dir of dirs.length ? dirs : ['.']) {
    const abs = resolve(dir);
    let name = abs;
    try {
        name = JSON.parse(readFileSync(join(abs, 'package.json'), 'utf8')).name ?? abs;
    }
    catch {
        /* reported by the check */
    }
    try {
        const r = await checkConfigSurface(abs);
        console.log(formatConfigSurface(name, r));
        if (!r.ok)
            failed = true;
    }
    catch (e) {
        console.log(`config-surface: ${name} FAIL\n  - ${e.message}`);
        failed = true;
    }
}
process.exit(failed ? 1 : 0);
//# sourceMappingURL=config-surface-cli.js.map