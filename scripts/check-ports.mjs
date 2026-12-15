import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const root = fileURLToPath(new URL('../', import.meta.url));
const defaults = {
  WEB_PORT: 5181,
  API_PORT: 3101,
  MYSQL_PORT: 3311,
  REDIS_PORT: 6380,
  NGINX_PORT: 8081,
};

function readPorts() {
  const values = { ...defaults };
  try {
    const lines = readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^\s*(WEB_PORT|API_PORT|MYSQL_PORT|REDIS_PORT|NGINX_PORT)\s*=\s*([0-9]+)\s*$/);
      if (match) values[match[1]] = Number(match[2]);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return values;
}

function isAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

const labels = {
  WEB_PORT: 'Web',
  API_PORT: 'API',
  MYSQL_PORT: 'MySQL',
  REDIS_PORT: 'Redis',
  NGINX_PORT: 'Nginx',
};

const entries = Object.entries(readPorts());
const results = await Promise.all(entries.map(async ([key, port]) => ({ key, port, available: await isAvailable(port) })));
for (const { key, port, available } of results) {
  console.log(`${available ? 'available' : 'IN USE'}  ${labels[key]}  127.0.0.1:${port}`);
}

if (results.some((result) => !result.available)) {
  console.error('Resolve occupied ports in .env and rerun this check before starting Compose.');
  process.exitCode = 1;
}
