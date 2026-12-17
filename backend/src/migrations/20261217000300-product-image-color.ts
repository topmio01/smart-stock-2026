import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

// Lets a product image be tagged with a variant colour so the storefront can
// show matching photos when a customer picks that colour. NULL = all colours. Retry-safe.
export async function up(queryInterface: QueryInterface) {
  const columns = await queryInterface.describeTable('product_images');
  if (!columns.color) await queryInterface.addColumn('product_images', 'color', { type: DataTypes.STRING(80), allowNull: true });
  const indexes = await queryInterface.showIndex('product_images') as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === 'idx_product_images_color')) await queryInterface.addIndex('product_images', ['product_id', 'color'], { name: 'idx_product_images_color' });
}
