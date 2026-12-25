import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Use exactly the same build settings for publication and the read-only
// comparison in the release suite. No rule sources are regenerated here.
export function buildValidatorBundle({ write }) {
    return build({
        absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
        entryPoints: ['./src/xml-validator/browser.mjs'], outfile: 'dist/xml-validator.mjs',
        tsconfigRaw: {}, bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
        // The extracted report belongs to the viewer's original module
        // instance. Bundling a second copy would lose its private receipt.
        external: ['node:module', '../src/pdf-validation.mjs'], minify: false, write
    });
}
