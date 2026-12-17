import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

type ItemWithProduct = { productId?: number | string | null; color?: string | null };

// Picks one storefront image per order line: an image tagged with the line's
// colour first, then an untagged image, primary first. URLs use the public
// storefront route, so they only resolve while the product is still ACTIVE
// (otherwise the UI falls back to its colour tile).
export async function attachItemImages<T extends ItemWithProduct>(items: T[]): Promise<Array<Omit<T, 'productId'> & { imageUrl: string | null }>> {
  const productIds = [...new Set(items.map((item) => Number(item.productId)).filter((id) => Number.isInteger(id) && id > 0))];
  const images = productIds.length
    ? await sequelize.query<{ id: number; productId: number; sku: string; color: string | null }>(
      `SELECT i.id, i.product_id AS productId, p.sku, i.color FROM product_images i JOIN products p ON p.id = i.product_id
       WHERE i.product_id IN (:productIds) ORDER BY i.product_id, i.is_primary DESC, i.sort_order ASC, i.id ASC`,
      { replacements: { productIds }, type: QueryTypes.SELECT },
    )
    : [];
  const byProduct = new Map<number, typeof images>();
  for (const image of images) byProduct.set(Number(image.productId), [...(byProduct.get(Number(image.productId)) ?? []), image]);
  return items.map(({ productId, ...rest }) => {
    const list = byProduct.get(Number(productId)) ?? [];
    const pick = (rest.color ? list.find((image) => image.color === rest.color) : undefined) ?? list.find((image) => !image.color) ?? list[0];
    const imageUrl = pick ? `/api/v1/store/products/${encodeURIComponent(pick.sku)}/images/${pick.id}` : null;
    return { ...rest, imageUrl } as Omit<T, 'productId'> & { imageUrl: string | null };
  });
}
