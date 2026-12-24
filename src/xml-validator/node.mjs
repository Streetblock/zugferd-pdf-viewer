import SaxonJS from 'saxon-js';
import { completeReleases } from './historical-profiles.mjs';
import { readFile, readdir } from 'node:fs/promises';
import { createValidator as createCore } from './core.mjs';
export { assessGermanVat, assessPlausibility, PROFILE_ID, SUPPORTED_PROFILES, MAX_XML_BYTES } from './core.mjs';
export function createValidator() {
    return createCore({ SaxonJS,
        async discoverHistory() {
            const files = await readdir(new URL('../../rules/historical/', import.meta.url), { withFileTypes: true });
            return completeReleases(new Set(files.filter(file => file.isFile()).map(file => 'historical/' + file.name)));
        },
        loadAsset: name => readFile(new URL('../../rules/' + name, import.meta.url), name.endsWith('.sef.gz') ? undefined : 'utf8')
    });
}
