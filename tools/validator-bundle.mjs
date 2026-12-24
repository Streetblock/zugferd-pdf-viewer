import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Use exactly the same build settings for publication and the read-only
// comparison in the release suite. No rule sources are regenerated here.
export function buildValidatorBundle({ write }) {
    return build({
        absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
        entryPoints: ['./src/xml-validator/browser.mjs'], outfile: 'dist/xml-validator.mjs',
        tsconfigRaw: {}, bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
        external: ['node:module'], minify: false, write
    });
}
