// The browser suite's server keeps its connections open (scripts/dev/test-server.py): closing one after every
// answer used up Windows's connection ports in a long run. Files, redirects, missing files and unchanged files are
// asked for one after another; all must come over one connection, and each must say where it ends.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A port nothing listens on. @returns {Promise<number>} */
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = /** @type {net.AddressInfo} */ (probe.address());
    probe.close(() => resolve(port));
  });
});

test('the test server answers many requests over one connection', { timeout: 90000 }, async (t) => {
  const port = await freePort();
  const server = spawn('python', ['scripts/dev/test-server.py', String(port)], { cwd: ROOT, stdio: 'ignore' });
  t.after(() => server.kill());
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  /** @param {string} url @param {{ method?: string, headers?: Record<string, string> }} [options] */
  const ask = (url, options = {}) => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: url, agent, ...options }, (res) => {
      const local = res.socket.localPort;
      let size = 0;
      res.on('data', (chunk) => { size += chunk.length; }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, size, local }));
    }).on('error', reject).end();
  });
  for (let i = 0; ; i += 1) {
    try { await ask('/robots.txt'); break; } catch (error) {
      if (i > 150) throw error;
      await new Promise((done) => { setTimeout(done, 200); });
    }
  }
  const first = /** @type {any} */ (await ask('/'));
  assert.equal(first.status, 200);
  const answers = /** @type {any[]} */ ([
    first,
    await ask('/browse'),
    await ask('/no-such-file-anywhere.json'),
    await ask('/no-such-file-anywhere.json', { method: 'HEAD' }),
    await ask('/', { headers: { 'If-Modified-Since': first.headers['last-modified'] } }),
    await ask('/', { method: 'HEAD' }),
    await ask('/'),
  ]);
  assert.deepEqual(answers.map((a) => a.status), [200, 301, 404, 404, 304, 200, 200]);
  assert.equal(new Set(answers.map((a) => a.local)).size, 1, 'one connection carried every request');
  for (const { status, headers, size } of answers) {
    if (status === 304) { assert.equal(size, 0); continue; }
    assert.match(String(headers['content-length']), /^\d+$/, `${status} says its length`);
  }
  assert.equal(answers[2].size, Number(answers[2].headers['content-length']), 'the whole 404 body came');
});
