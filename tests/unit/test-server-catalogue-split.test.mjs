// The Playwright suite's server makes the catalogue's first-load file the first time it is asked for
// (scripts/dev/test-server.py _pane_split_file). Many browsers ask at once on a fresh checkout: each
// must get the whole file. Until 27 Dec 2026 one that asked while it was being written got part of
// it, and its catalogue pane stayed blank for the whole test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const PROGRAM = `
import importlib.util, json, os, sys, tempfile, threading, time, types
spec = importlib.util.spec_from_file_location('test_server', os.path.join(sys.argv[1], 'scripts', 'dev', 'test-server.py'))
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)
def slow(*args, **kwargs):
    # The gap the browsers fell into, held open: what is asked while a file is being made.
    time.sleep(0.1)
    return json.dumps(*args, **kwargs)
server.json = types.SimpleNamespace(load=json.load, dumps=slow)
bad = []
with tempfile.TemporaryDirectory() as repo:
    server.REPO = repo
    os.makedirs(os.path.join(repo, 'data', 'catalogue'))
    maps = {'map-%d' % i: {'name': 'x' * 200, 'note': 'n'} for i in range(200)}
    with open(os.path.join(repo, 'data', 'catalogue', 'catalogue.json'), 'w', encoding='utf-8') as f:
        json.dump({'schemaVersion': 1, 'maps': maps, 'contestIndex': {'a': 1}, 'electionTexts': {}}, f)
    stop = threading.Event()
    def ask():
        while not stop.is_set():
            try:
                with open(server._pane_split_file('pane-core'), encoding='utf-8') as f:
                    if len(json.load(f)['maps']) != 200: bad.append('short')
                return
            except Exception as error:
                bad.append(type(error).__name__)
                return
    first = [threading.Thread(target=ask) for _ in range(4)]
    for t in first: t.start()
    later = []
    while any(t.is_alive() for t in first):
        t = threading.Thread(target=ask); t.start(); later.append(t); t.join(0.01)
    for t in later: t.join()
    left = sorted(os.listdir(os.path.join(repo, 'tmp', 'catalogue-split')))
print(json.dumps({'asked': len(first) + len(later), 'bad': bad, 'left': left}))
`;

test('the catalogue file made on the first request is whole for every browser that asks meanwhile', () => {
  const run = spawnSync('python', ['-X', 'utf8', '-c', PROGRAM, ROOT], { encoding: 'utf8', cwd: ROOT });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.ok(result.asked > 4, 'some asked while it was being made');
  assert.deepEqual(result.bad, []);
  assert.deepEqual(result.left, ['catalogue-core.json', 'contests.json', 'map-notes.json'], 'nothing half-made is left behind');
});
