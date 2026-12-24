import { readdirSync } from 'node:fs';
import { assetHashes } from '../src/xml-validator/historical-profiles.mjs';

// Inventory only. The validator still verifies each requested file against
// its own pinned hash before compiling a schema or running a stylesheet.
export function historicalManifest(directory) {
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); }
    catch (error) {
        if (error.code !== 'ENOENT') throw error;
        entries = [];
    }
    const assets = entries.filter(entry => entry.isFile()).map(entry => 'historical/' + entry.name)
        .filter(name => Object.hasOwn(assetHashes, name)).sort();
    return { version: 1, assets };
}
