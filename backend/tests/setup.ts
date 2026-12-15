import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// The unit and in-memory HTTP suites never open a database connection, but
// importing the application graph still constructs Sequelize. Keep the
// host-side tests independent from Docker's mounted CA path without changing
// the production database configuration.
if (!process.env.DB_SSL_CA) {
  const localCaPath = resolve(process.cwd(), '../.dev-certs/ca.pem');
  if (existsSync(localCaPath)) process.env.DB_SSL_CA = localCaPath;
}
