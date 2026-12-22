import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Use the PDF.js checkout's Puppeteer. Block native downloads in Chromium
// before any test page opens, even if the viewer's click handler changes.
export async function launchTestBrowser(puppeteerDir, executablePath) {
    const require = createRequire(import.meta.url);
    const modulePath = require.resolve('puppeteer', { paths: [path.resolve(puppeteerDir)] });
    const { default: puppeteer } = await import(pathToFileURL(modulePath).href);
    return puppeteer.launch({ executablePath, headless: true, downloadBehavior: { policy: 'deny' } });
}
