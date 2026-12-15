import { readFileSync } from 'node:fs';
import { Sequelize } from 'sequelize';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required database environment variable: ${name}`);
  }
  return value;
}

const port = Number(process.env.DB_PORT ?? 3306);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('DB_PORT must be an integer between 1 and 65535');
}

const caPath = requiredEnv('DB_SSL_CA');
let ca: Buffer;
try {
  ca = readFileSync(caPath);
} catch {
  throw new Error(`Cannot read database CA certificate from DB_SSL_CA path: ${caPath}`);
}
if (ca.length === 0 || !ca.toString('ascii').includes('-----BEGIN CERTIFICATE-----')) {
  throw new Error(`DB_SSL_CA must point to a PEM-encoded CA certificate: ${caPath}`);
}

export const sequelize = new Sequelize(
  requiredEnv('DB_NAME'),
  requiredEnv('DB_USER'),
  requiredEnv('DB_PASSWORD'),
  {
    dialect: 'mysql',
    host: requiredEnv('DB_HOST'),
    port,
    timezone: '+00:00',
    logging: process.env.DB_LOGGING === 'true' ? console.log : false,
    dialectOptions: {
      charset: 'utf8mb4',
      supportBigNumbers: true,
      bigNumberStrings: true,
      decimalNumbers: false,
      ssl: {
        ca,
        rejectUnauthorized: true,
        verifyIdentity: true,
      },
      allowPublicKeyRetrieval: false,
    },
    define: {
      underscored: true,
      freezeTableName: true,
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
    pool: {
      max: Number(process.env.DB_POOL_MAX ?? 10),
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
  },
);

export default sequelize;
