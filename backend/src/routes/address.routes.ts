import { Router } from 'express';
import { sequelize } from '../config/database.js';

export function createAddressRouter(): Router {
  const router = Router();
  router.get('/provinces', async (_req, res, next) => { try { const [rows] = await sequelize.query('SELECT code, name_th AS nameTh, name_en AS nameEn FROM thai_provinces ORDER BY name_th'); res.json({ data: rows }); } catch (error) { next(error); } });
  router.get('/districts', async (req, res, next) => { try { const provinceCode = String(req.query.provinceCode || ''); if (!provinceCode) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'provinceCode is required' } }); const [rows] = await sequelize.query('SELECT code, province_code AS provinceCode, name_th AS nameTh, name_en AS nameEn FROM thai_districts WHERE province_code = :provinceCode ORDER BY name_th', { replacements: { provinceCode } }); res.json({ data: rows }); } catch (error) { next(error); } });
  router.get('/subdistricts', async (req, res, next) => { try { const districtCode = String(req.query.districtCode || ''); if (!districtCode) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'districtCode is required' } }); const [rows] = await sequelize.query('SELECT code, district_code AS districtCode, province_code AS provinceCode, name_th AS nameTh, name_en AS nameEn FROM thai_subdistricts WHERE district_code = :districtCode ORDER BY name_th', { replacements: { districtCode } }); res.json({ data: rows }); } catch (error) { next(error); } });
  router.get('/postcodes', async (req, res, next) => { try { const subdistrictCode = String(req.query.subdistrictCode || ''); if (!subdistrictCode) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'subdistrictCode is required' } }); const [rows] = await sequelize.query('SELECT postal_code AS postalCode FROM thai_postal_codes WHERE subdistrict_code = :subdistrictCode ORDER BY postal_code', { replacements: { subdistrictCode } }); res.json({ data: rows }); } catch (error) { next(error); } });
  return router;
}
