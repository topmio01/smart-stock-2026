import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import dotenv from 'dotenv';
import { QueryTypes } from 'sequelize';

function findProjectRoot() {
  const candidates = [process.cwd(), resolve(process.cwd(), '..')];
  const monorepoRoot = candidates.find((candidate) => existsSync(resolve(candidate, 'backend', 'src', 'migrations', 'runner.ts')));
  if (monorepoRoot) return monorepoRoot;
  const backendRoot = candidates.find((candidate) => existsSync(resolve(candidate, 'src', 'migrations', 'runner.ts')));
  if (backendRoot) return backendRoot;
  throw new Error('Run the database runner from the SMART STOCK root or backend directory');
}

const projectRoot = findProjectRoot();
const monorepoEnv = resolve(projectRoot, '.env');
const backendEnv = resolve(projectRoot, '..', '.env');
const envPath = existsSync(resolve(projectRoot, 'backend', 'src', 'migrations', 'runner.ts'))
  ? monorepoEnv
  : existsSync(resolve(projectRoot, '..', 'backend', 'src', 'migrations', 'runner.ts'))
    ? backendEnv
    : monorepoEnv;
dotenv.config({ path: envPath, quiet: true });

function resolveDatabaseEnvironment(command: string) {
  process.env.DB_HOST ??= process.env.MYSQL_HOST ?? '127.0.0.1';
  process.env.DB_PORT ??= process.env.MYSQL_PORT ?? '3306';
  process.env.DB_NAME ??= process.env.MYSQL_DATABASE;
  process.env.DB_USER ??= process.env.MYSQL_USER;
  process.env.DB_PASSWORD ??= process.env.MYSQL_PASSWORD;
  if (command === 'migrate') {
    const migrationUser = process.env.MIGRATION_DB_USER?.trim();
    const migrationPassword = process.env.MIGRATION_DB_PASSWORD;
    if (Boolean(migrationUser) !== Boolean(migrationPassword)) {
      throw new Error('MIGRATION_DB_USER and MIGRATION_DB_PASSWORD must be provided together');
    }
    if (migrationUser && migrationPassword) {
      process.env.DB_USER = migrationUser;
      process.env.DB_PASSWORD = migrationPassword;
    }
  }
  const required = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'] as const;
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing database settings (${missing.join(', ')}). Set DB_* variables or the corresponding MYSQL_* values in this project's root .env`);
  }
}

const migrations = [
  {
    name: '20261214000100-initial-schema',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261214000100-initial-schema.js')).up(queryInterface),
  },
  {
    name: '20261214000200-stock-document-item-serial-inputs',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261214000200-stock-document-item-serial-inputs.js')).up(queryInterface),
  },
  {
    name: '20261214000300-stock-transfers-rejected-status',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261214000300-stock-transfers-rejected-status.js')).up(queryInterface),
  },
  {
    name: '20261216000100-thai-address',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261216000100-thai-address.js')).up(queryInterface),
  },
  {
    name: '20261216000200-orders',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261216000200-orders.js')).up(queryInterface),
  },
  {
    name: '20261216000300-product-options',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261216000300-product-options.js')).up(queryInterface),
  },
  {
    name: '20261216000400-product-variants',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261216000400-product-variants.js')).up(queryInterface),
  },
  {
    name: '20261216000500-order-payment',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261216000500-order-payment.js')).up(queryInterface),
  },
  {
    name: '20261216000600-customers',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261216000600-customers.js')).up(queryInterface),
  },
  {
    name: '20261217000100-order-reservations',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261217000100-order-reservations.js')).up(queryInterface),
  },
  {
    name: '20261217000200-order-stock-out',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261217000200-order-stock-out.js')).up(queryInterface),
  },
  {
    name: '20261217000300-product-image-color',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261217000300-product-image-color.js')).up(queryInterface),
  },
  {
    name: '20261217000400-payment-accounts',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261217000400-payment-accounts.js')).up(queryInterface),
  },
  {
    name: '20261217000500-customer-favorites',
    run: async (queryInterface: import('sequelize').QueryInterface) => (await import('./20261217000500-customer-favorites.js')).up(queryInterface),
  },
];

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (args.includes('--help') || args.includes('-h')) {
    console.info('Usage: npm run db:migrate | npm run db:seed');
    console.info('Development only. Seed requires SMART_STOCK_SEED_DEMO=true. The runner has no rollback command.');
    return;
  }
  if (args.length > 1) throw new Error('Unexpected database runner arguments');
  if (command !== 'migrate' && command !== 'seed') {
    throw new Error('Usage: npx tsx src/migrations/runner.ts migrate|seed');
  }
  if (process.env.NODE_ENV !== 'development') {
    throw new Error('Database runner is limited to NODE_ENV=development');
  }
  resolveDatabaseEnvironment(command);

  const database = await import('../config/database.js');
  const { sequelize } = database;
  const queryInterface = sequelize.getQueryInterface();
  try {
    await sequelize.authenticate();
    if (command === 'migrate') {
      await sequelize.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) NOT NULL PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
      );
      const applied = await sequelize.query<{ name: string }>(
        'SELECT name FROM schema_migrations',
        { type: QueryTypes.SELECT },
      );
      const appliedNames = new Set(applied.map((row) => row.name));
      for (const migration of migrations) {
        if (appliedNames.has(migration.name)) {
          console.info(`Migration already applied: ${migration.name}`);
          continue;
        }
        await migration.run(queryInterface);
        await sequelize.query('INSERT INTO schema_migrations (name) VALUES (?)', { replacements: [migration.name] });
        console.info(`Migration applied: ${migration.name}`);
      }
      return;
    }

    if (process.env.SMART_STOCK_SEED_DEMO !== 'true') {
      throw new Error('Set SMART_STOCK_SEED_DEMO=true to run development sample data');
    }
    const seeder = await import('../seeders/20261214000100-development-demo.js');
    await seeder.up(queryInterface);
    console.info('Development sample data applied (safe to run again)');
  } finally {
    await sequelize.close();
  }
}

main().catch((error: unknown) => {
  console.error('Database operation failed');
  if (process.env.NODE_ENV !== 'production') console.error(error);
  process.exitCode = 1;
});
