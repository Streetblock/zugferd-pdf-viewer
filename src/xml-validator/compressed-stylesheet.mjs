// Verify before expanding. A static host may already have removed the gzip
// layer via Content-Encoding. In both paths pin the executable itself too.
export async function compressedStylesheet(bytes, meta, hash) {
    if (!(bytes instanceof Uint8Array)) throw new Error('Binäre Schematron-Regeldatei fehlt.');
    if (await hash(bytes) === meta.gzipSha256) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    if (await hash(bytes) !== meta.sha256) throw new Error('Beschädigte Schematron-Regeldatei.');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
