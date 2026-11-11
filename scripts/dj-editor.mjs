import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceFile = path.join(root, 'pip-dj-content.js');
const categories = ['incoming', 'back', 'link', 'continuity'];
const dayparts = ['morning', 'afternoon', 'evening', 'night'];
const entriesPattern = /^  const entries = \[[\s\S]*?^  \]\.map\(Object\.freeze\);/m;
const endingsPattern = /^  const timeEndings = Object\.freeze\(\{[\s\S]*?^  \}\);/m;
const revision = (source) => crypto.createHash('sha256').update(source).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

export function readCatalogue(source) {
  const sandbox = {};
  vm.runInNewContext(source, sandbox, { timeout: 1000 });
  const { entries, timeEndings } = sandbox.PlexLyricsPipDjContent;
  return JSON.parse(JSON.stringify({ entries, timeEndings }));
}

export function validateCatalogue(data) {
  if (!data || !Array.isArray(data.entries) || !data.timeEndings) fail('Expected links and time-check endings.');
  if (data.entries.length > 2000) fail('Keep the catalogue under 2,000 links.');
  const ids = new Set();
  const checkText = (text, label, allowed = [], required = []) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 500 || text.trim().split(/\s+/).length > 30) {
      fail(`${label}: use 1–30 words and at most 500 characters.`);
    }
    const placeholders = [...text.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1]);
    if (text.replace(/\{[^{}]*\}/g, '').match(/[{}]/) || placeholders.some((name) => !allowed.includes(name))) {
      fail(`${label}: use only the available placeholders.`);
    }
    if (required.some((name) => !placeholders.includes(name))) fail(`${label}: include ${required.map((name) => `{${name}}`).join(', ')}.`);
    return text.trim();
  };
  const entries = data.entries.map((entry) => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(entry.id) || ids.has(entry.id)) {
      fail('Every link needs a unique ID using lowercase letters, numbers, and hyphens.');
    }
    ids.add(entry.id);
    if (!categories.includes(entry.category)) fail(`${entry.id}: unknown category.`);
    const allowed = entry.category === 'incoming' ? ['title', 'artist']
      : entry.category === 'back' ? ['previousTitle', 'previousArtist']
        : entry.category === 'link' ? ['title', 'artist', 'previousTitle', 'previousArtist'] : [];
    const result = { id: entry.id, category: entry.category,
      text: checkText(entry.text, entry.id, allowed) };
    if (entry.category === 'link') {
      result.sameArtistText = checkText(entry.sameArtistText, `${entry.id} same artist`,
        ['title', 'previousTitle', 'artist'], ['title', 'previousTitle', 'artist']);
      if (result.sameArtistText.split('{artist}').length !== 2) fail(`${entry.id}: mention {artist} once in the same-artist version.`);
    } else if (entry.sameArtistText) fail(`${entry.id}: same-artist versions belong to handovers.`);
    return result;
  });
  if (!entries.some((entry) => entry.category === 'continuity')) fail('Keep at least one general link for missing song metadata.');
  const timeEndings = Object.fromEntries(dayparts.map((part) => {
    const lines = data.timeEndings[part];
    if (!Array.isArray(lines) || !lines.length || lines.length > 200) fail(`Keep 1–200 ${part} endings.`);
    return [part, lines.map((text) => checkText(text, `${part} ending`))];
  }));
  return { entries, timeEndings };
}

export function rewriteCatalogue(source, input) {
  const data = validateCatalogue(input);
  if (!entriesPattern.test(source) || !endingsPattern.test(source)) fail('Catalogue structure changed. Reload the editor after updating its source format.', 409);
  const entryLines = data.entries.map((entry) => `    ${JSON.stringify(entry)},`).join('\n');
  const endingLines = dayparts.map((part) => `    ${part}: Object.freeze(${JSON.stringify(data.timeEndings[part])}),`).join('\n');
  // Callback replacements preserve literal $ sequences in authored text.
  return source.replace(entriesPattern, () => `  const entries = [\n${entryLines}\n  ].map(Object.freeze);`)
    .replace(endingsPattern, () => `  const timeEndings = Object.freeze({\n${endingLines}\n  });`);
}

export function createEditorServer({ file = sourceFile } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  const assets = new Map([
    ['/', ['tools/dj-editor/index.html', 'text/html; charset=utf-8']],
    ['/editor.css', ['tools/dj-editor/editor.css', 'text/css; charset=utf-8']],
    ['/editor.js', ['tools/dj-editor/editor.js', 'text/javascript; charset=utf-8']],
    ['/content.js', ['pip-dj-content.js', 'text/javascript; charset=utf-8']],
  ]);
  return http.createServer(async (request, response) => {
    const send = (status, value) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(value));
    };
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    try {
      const origin = `http://127.0.0.1:${serverPort(response)}`;
      if (request.headers.host !== origin.slice(7)) fail('Use the loopback URL printed by the editor.', 403);
      const url = new URL(request.url, origin);
      if (url.pathname === '/api/catalogue' && request.method === 'GET') {
        const source = fs.readFileSync(file, 'utf8');
        send(200, { ...readCatalogue(source), revision: revision(source), token });
      } else if (url.pathname === '/api/catalogue' && request.method === 'PUT') {
        if (request.headers.origin !== origin || request.headers['x-dj-editor'] !== token) fail('Reload this local editor before saving.', 403);
        if (request.headers['content-type'] !== 'application/json') fail('Expected JSON.', 415);
        const chunks = [];
        let bytes = 0;
        for await (const chunk of request) {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) fail('Catalogue is too large.', 413);
          chunks.push(chunk);
        }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('Invalid JSON.'); }
        // No await between the final revision check and atomic replacement.
        const source = fs.readFileSync(file, 'utf8');
        if (input.revision !== revision(source)) fail('The catalogue changed on disk. Export your draft, then reload before saving.', 409);
        const updated = rewriteCatalogue(source, input);
        const temporary = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
        try {
          fs.writeFileSync(temporary, updated, { flag: 'wx', mode: fs.statSync(file).mode });
          fs.renameSync(temporary, file);
        } finally { fs.rmSync(temporary, { force: true }); }
        send(200, { ...readCatalogue(updated), revision: revision(updated), token });
      } else if (request.method === 'GET' && assets.has(url.pathname)) {
        const [relative, type] = assets.get(url.pathname);
        response.writeHead(200, { 'Content-Type': type });
        response.end(fs.readFileSync(path.join(root, relative)));
      } else send(404, { error: 'Not found.' });
    } catch (error) {
      send(error.status || 500, { error: error.status ? error.message : 'Could not read or save the catalogue. Check the terminal and file permissions.' });
      if (!error.status) process.stderr.write(`${error.stack}\n`);
    }
  });
}

function serverPort(response) { return response.socket.localPort; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const port = args.length === 0 ? 4174 : args.length === 2 && args[0] === '--port' ? Number(args[1]) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Usage: npm run dj:edit -- [--port 4174]');
  const server = createEditorServer();
  server.on('error', (error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => process.stdout.write(`DJ script studio: http://127.0.0.1:${port}/\nSaves update pip-dj-content.js. Reload the extension and Plex after saving.\n`));
}
