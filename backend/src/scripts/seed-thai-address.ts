import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { QueryInterface } from 'sequelize';
import { sequelize } from '../config/database.js';
dotenv.config({ path: resolve(process.cwd(), '../.env'), quiet: true });

type Province = { code: string; name_th: string; name_en: string };
type District = Province & { province_code: string };
type Subdistrict = Province & { code: string; district_code: string; province_code: string; postal_codes: string[] };
const base = 'https://cdn.jsdelivr.net/gh/GeoThai/data@v2026.12.7/json';
async function fetchJson<T>(name: string): Promise<T> { const response = await fetch(`${base}/${name}.json`); if (!response.ok) throw new Error(`Could not download ${name}: ${response.status}`); return response.json() as Promise<T> }
async function main() {
  const [provinces, districts, subdistricts] = await Promise.all([fetchJson<Province[]>('provinces'), fetchJson<District[]>('districts'), fetchJson<Subdistrict[]>('subdistricts')]);
  const queryInterface = sequelize.getQueryInterface();
  await sequelize.transaction(async (transaction) => {
    await queryInterface.bulkDelete('thai_postal_codes', {}, { transaction }); await queryInterface.bulkDelete('thai_subdistricts', {}, { transaction }); await queryInterface.bulkDelete('thai_districts', {}, { transaction }); await queryInterface.bulkDelete('thai_provinces', {}, { transaction });
    const stamp = { created_at: new Date(), updated_at: new Date() };
    await queryInterface.bulkInsert('thai_provinces', provinces.map((row) => ({ ...row, ...stamp })), { transaction });
    await queryInterface.bulkInsert('thai_districts', districts.map((row) => ({ ...row, ...stamp })), { transaction });
    await queryInterface.bulkInsert('thai_subdistricts', subdistricts.map((row) => ({ code: row.code, district_code: row.district_code, province_code: row.province_code, name_th: row.name_th, name_en: row.name_en, ...stamp })), { transaction });
    const postalRows = subdistricts.flatMap((row) => [...new Set(row.postal_codes)].map((postal_code) => ({ subdistrict_code: row.code, postal_code, ...stamp })));
    await queryInterface.bulkInsert('thai_postal_codes', postalRows, { transaction });
    console.info(`Thai address data imported: ${provinces.length} provinces, ${districts.length} districts, ${subdistricts.length} subdistricts, ${postalRows.length} postal codes`);
  });
}
main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(() => sequelize.close());
