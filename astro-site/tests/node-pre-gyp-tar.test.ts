import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const cli = require.resolve('@mapbox/node-pre-gyp/bin/node-pre-gyp');

it('packages and installs a fixture through both tar 8 input paths', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'swm-native-archive-'));
  const binaryDir = join(cwd, 'binding');
  const binary = join(binaryDir, 'fixture.node');
  const payload = Buffer.from('Native archive fixture for packaging only.');
  const stage = join(cwd, 'build', 'stage');
  const archiveName = 'fixture.tar.gz';
  const run = (command: string, mirror?: string) =>
    exec(process.execPath, [cli, command], {
      cwd,
      env: {
        ...process.env,
        http_proxy: '',
        HTTP_PROXY: '',
        npm_config_proxy: '',
        npm_config_fixture_binary_host_mirror: mirror,
      },
    });

  try {
    await mkdir(binaryDir);
    await writeFile(binary, payload);
    await writeFile(join(cwd, 'package.json'), JSON.stringify({
      name: 'swm-native-archive-fixture',
      version: '1.0.0',
      main: 'index.cjs',
      binary: {
        module_name: 'fixture',
        module_path: 'binding',
        host: 'https://example.invalid/',
        package_name: archiveName,
      },
    }));

    await run('package');
    const archive = await readFile(join(stage, archiveName));

    await rm(binary);
    await run('install', pathToFileURL(stage + sep).href);
    expect(await readFile(binary)).toEqual(payload);

    const server = createServer((request, response) => {
      if (request.url !== '/' + archiveName) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'application/gzip' });
      response.end(archive);
    });
    server.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing fixture server port');
      await rm(binary);
      await run('install', 'http://127.0.0.1:' + address.port + '/');
      expect(await readFile(binary)).toEqual(payload);
    } finally {
      server.close();
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
