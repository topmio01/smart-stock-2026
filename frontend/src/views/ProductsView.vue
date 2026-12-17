<script setup lang="ts">
import { PRODUCT_IMAGE_MAX_INPUT_BYTES, prepareProductImage } from "../utils/productImage";
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  Archive,
  Download,
  Eye,
  ImagePlus,
  Pencil,
  Plus,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from "@lucide/vue";
import { MoreOutlined } from "@ant-design/icons-vue";
import { message } from "ant-design-vue";
import { apiMessage } from "../services/api";
import {
  inventoryApi,
  masterDataApi,
  productsApi,
} from "../services/inventory";
import { useAuthStore } from "../stores/auth";
import { useUiStore } from "../stores/ui";
import type { ProductImage, MasterRecord, Product, ProductInput } from "../types/api";
import { formatCurrency, formatNumber } from "../utils/format";
import { useI18n } from "../utils/i18n";
import PageHeader from "../components/PageHeader.vue";
import StatePanel from "../components/StatePanel.vue";

const route = useRoute();
const auth = useAuthStore();
const ui = useUiStore();
const { t } = useI18n();
const products = ref<Product[]>([]);
const categories = ref<MasterRecord[]>([]);
const brands = ref<MasterRecord[]>([]);
const units = ref<MasterRecord[]>([]);
const loading = ref(true);
const error = ref("");
const searchText = ref(typeof route.query.q === "string" ? route.query.q : "");
const filters = reactive({
  categoryId: undefined as number | undefined,
  brandId: undefined as number | undefined,
  status: undefined as "ACTIVE" | "INACTIVE" | undefined,
  page: 1,
  limit: 10,
  sortBy: "name",
  sortOrder: "ASC" as "ASC" | "DESC",
});
const meta = ref({ page: 1, limit: 10, total: 0, totalPages: 0 });
const editing = ref(false);
const formOpen = ref(false);
const saving = ref(false);
const formError = ref("");
const selected = ref<Product | null>(null);
const detailOpen = ref(false);
const detailLoading = ref(false);
const detailError = ref("");
const imageError = ref("");
const imageLoading = ref(false);
const imageUploading = ref(false);
const imageUrls = ref<Record<string, string>>({});
const imageInput = ref<HTMLInputElement | null>(null);
const balances = ref<
  {
    warehouseId: string;
    warehouseName: string;
    locationName?: string | null;
    quantity: string;
    availableQuantity?: string;
  }[]
>([]);
const movementRows = ref<
  {
    id: number;
    documentNumber: string;
    movementType: string;
    quantity: string;
    balanceAfter: string;
    transactionDate: string;
  }[]
>([]);
const form = reactive<ProductInput>({
  sku: "",
  barcode: "",
  name: "",
  description: "",
  categoryId: undefined,
  brandId: undefined,
  supplierId: undefined,
  supplierIds: [],
  unit: "",
  costPrice: "0",
  sellingPrice: "0",
  minimumStock: "0",
  maximumStock: null,
  reorderPoint: "0",
  trackingType: "NORMAL",
  status: "ACTIVE",
  options: { colors: [], sizes: [] },
});
const optionText = reactive({ colors: [] as string[], sizes: [] as string[] });
let requestSequence = 0;

const canCreate = computed(() => auth.hasPermission("products.create"));
const canEdit = computed(() => auth.hasPermission("products.update"));
const canArchive = computed(() => auth.hasPermission("products.deactivate"));

function errorText(cause: unknown) {
  return apiMessage(cause, t("errorTitle"));
}

function buildVariants() {
  const colors = optionText.colors.map((item) => item.trim()).filter(Boolean);
  const sizes = optionText.sizes.map((item) => item.trim()).filter(Boolean);
  const colorValues = colors.length ? colors : [null];
  const sizeValues = sizes.length ? sizes : [null];
  return colorValues.flatMap((color) => sizeValues.map((size) => ({
    sku: [form.sku, color, size].filter(Boolean).join('-').replace(/[^A-Za-z0-9ก-๙_-]+/g, '-'),
    color, size, costPrice: form.costPrice, sellingPrice: form.sellingPrice,
  })));
}

async function loadProducts() {
  const sequence = ++requestSequence;
  loading.value = true;
  error.value = "";
  try {
    const result = await productsApi.list({
      ...filters,
      q: searchText.value.trim() || undefined,
    });
    if (sequence !== requestSequence) return;
    products.value = result.items;
    meta.value = result.meta;
  } catch (cause) {
    if (sequence === requestSequence) error.value = errorText(cause);
  } finally {
    if (sequence === requestSequence) loading.value = false;
  }
}

async function loadMasterOptions() {
  const results = await Promise.allSettled([
    masterDataApi.list("categories", { status: "ACTIVE" }),
    masterDataApi.list("brands", { status: "ACTIVE" }),
    masterDataApi.list("units", { status: "ACTIVE" }),
  ]);
  if (results[0].status === "fulfilled") categories.value = results[0].value;
  if (results[1].status === "fulfilled") brands.value = results[1].value;
  if (results[2].status === "fulfilled") units.value = results[2].value;
}

function resetForm() {
  Object.assign(form, {
    sku: "",
    barcode: "",
    name: "",
    description: "",
    categoryId: undefined,
    brandId: undefined,
    supplierId: undefined,
    supplierIds: [],
    unit: "",
    costPrice: "0",
    sellingPrice: "0",
    minimumStock: "0",
    maximumStock: null,
    reorderPoint: "0",
    trackingType: "NORMAL",
    status: "ACTIVE",
    options: { colors: [], sizes: [] },
  });
  optionText.colors = []; optionText.sizes = [];
  formError.value = "";
}

function openCreate() {
  resetForm();
  editing.value = false;
  formOpen.value = true;
}
function openEdit(product: Product) {
  resetForm();
  editing.value = true;
  Object.assign(form, {
    sku: product.sku,
    barcode: product.barcode ?? "",
    name: product.name,
    description: product.description ?? "",
    categoryId: product.categoryId ?? undefined,
    brandId: product.brandId ?? undefined,
    supplierId: undefined,
    supplierIds:
      product.supplierIds ??
      product.suppliers?.map((supplier) => Number(supplier.id)) ??
      (product.supplierId ? [product.supplierId] : []),
    unit: product.unit,
    costPrice: product.costPrice,
    sellingPrice: product.sellingPrice,
    minimumStock: product.minimumStock,
    maximumStock: product.maximumStock ?? null,
    reorderPoint: product.reorderPoint,
    trackingType: product.trackingType,
    status: product.status,
    options: product.options ?? { colors: [], sizes: [] },
  });
  optionText.colors = [...(product.options?.colors ?? [])]; optionText.sizes = [...(product.options?.sizes ?? [])];
  selected.value = product;
  formOpen.value = true;
}

async function saveProduct() {
  formError.value = "";
  if (
    ![form.sku, form.name, form.unit].every((value) =>
      String(value ?? "").trim(),
    ) ||
    !form.categoryId
  ) {
    formError.value = t("validationRequired");
    return;
  }
  saving.value = true;
  const payload: ProductInput = {
    ...form,
    supplierId: undefined,
    sku: form.sku.trim(),
    barcode: form.barcode?.trim() || null,
    name: form.name.trim(),
    description: form.description?.trim() || null,
    unit: form.unit.trim(),
    options: { colors: optionText.colors.map((item) => item.trim()).filter(Boolean), sizes: optionText.sizes.map((item) => item.trim()).filter(Boolean) },
    variants: buildVariants(),
  };
  try {
    if (editing.value && selected.value)
      await productsApi.update(selected.value.id, payload);
    else await productsApi.create(payload);
    formOpen.value = false;
    await loadProducts();
    message.success(ui.locale === "th" ? "บันทึกสินค้าแล้ว" : "Product saved");
  } catch (cause) {
    formError.value = errorText(cause);
  } finally {
    saving.value = false;
  }
}

async function toggleProduct(product: Product) {
  const status = product.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
  try {
    await productsApi.update(product.id, { status });
    await loadProducts();
    message.success(
      ui.locale === "th" ? "อัปเดตสถานะสินค้าแล้ว" : "Product status updated",
    );
  } catch (cause) {
    message.error(errorText(cause));
  }
}

async function archiveProduct(product: Product) {
  try {
    await productsApi.remove(product.id);
    message.success(
      ui.locale === "th" ? "เก็บสินค้าเข้าคลังถาวรแล้ว" : "Product archived",
    );
    await loadProducts();
  } catch (cause) {
    const fallback =
      ui.locale === "th"
        ? "สินค้าที่มีประวัติหรือยอดคงเหลือต้องเปลี่ยนเป็นปิดใช้งานแทนการเก็บถาวร"
        : "Products with stock or history must be set to inactive instead of archived.";
    message.error(apiMessage(cause, fallback));
  }
}

async function openDetails(product: Product) {
  selected.value = product;
  detailOpen.value = true;
  detailLoading.value = true;
  detailError.value = "";
  imageError.value = "";
  balances.value = [];
  movementRows.value = [];
  try {
    const [detail, stock, movements] = await Promise.all([
      productsApi.get(product.id),
      inventoryApi.balances({ productId: product.id }),
      inventoryApi.movements({ productId: product.id, limit: 5 }),
    ]);
    selected.value = detail;
    balances.value = stock.items;
    movementRows.value = movements.items;
    await loadProductImages(detail);
  } catch (cause) {
    detailError.value = errorText(cause);
  } finally {
    detailLoading.value = false;
  }
}

function clearImageUrls() {
  Object.values(imageUrls.value).forEach((url) => URL.revokeObjectURL(url));
  imageUrls.value = {};
}

async function loadProductImages(product: Product) {
  clearImageUrls();
  imageLoading.value = true;
  imageError.value = "";
  try {
    const loaded = await Promise.all(
      (product.images ?? []).map(
        async (image) =>
          [
            image.id,
            await productsApi.imageBlob(product.id, image.id),
          ] as const,
      ),
    );
    imageUrls.value = Object.fromEntries(loaded);
  } catch (cause) {
    imageError.value = errorText(cause);
  } finally {
    imageLoading.value = false;
  }
}

const MAX_IMAGES = 10;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const uploadProgress = ref<{ done: number; total: number } | null>(null);
const dropActive = ref(false);
let dropDepth = 0;

function onImageSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  void uploadImages(files);
}

function onImageDragEnter(event: DragEvent) {
  // Only react to files from the desktop, not to dragging gallery cards.
  if (!canEdit.value || !event.dataTransfer?.types.includes("Files")) return;
  dropDepth += 1; dropActive.value = true;
}
function onImageDragLeave() { dropDepth = Math.max(0, dropDepth - 1); if (!dropDepth) dropActive.value = false; }
function onImageFilesDrop(event: DragEvent) {
  dropDepth = 0; dropActive.value = false;
  if (!canEdit.value) return;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length) void uploadImages(files);
}

// Uploads one file at a time so the server's per-product limit and sort order stay
// correct. Invalid files are skipped and reported; valid ones still upload.
async function uploadImages(files: File[]) {
  if (!selected.value || !files.length || imageUploading.value) return;
  const th = ui.locale === "th";
  const skipped: string[] = [];
  // Large photos are shrunk in the browser below, so only type and a generous input size are checked here.
  const valid = files.filter((file) => {
    const ok = IMAGE_TYPES.includes(file.type) && file.size <= PRODUCT_IMAGE_MAX_INPUT_BYTES;
    if (!ok) skipped.push(file.name);
    return ok;
  });
  const room = MAX_IMAGES - (selected.value.images?.length || 0);
  const queue = valid.slice(0, Math.max(0, room));
  const overLimit = valid.length - queue.length;
  const failed: string[] = [];
  let resized = 0;
  imageError.value = "";
  if (!queue.length) {
    imageError.value = overLimit
      ? (th ? `อัปโหลดได้สูงสุด ${MAX_IMAGES} รูปต่อสินค้า` : `Up to ${MAX_IMAGES} images per product.`)
      : (th ? "เลือกรูป JPEG, PNG หรือ WebP ขนาดไม่เกิน 25 MB" : "Choose JPEG, PNG, or WebP images up to 25 MB.");
    return;
  }
  imageUploading.value = true;
  uploadProgress.value = { done: 0, total: queue.length };
  try {
    for (const file of queue) {
      try {
        const prepared = await prepareProductImage(file);
        if (prepared !== file) resized += 1;
        await productsApi.uploadImage(selected.value.id, prepared);
      } catch (cause) { failed.push(`${file.name} (${cause instanceof Error && !("response" in cause) ? cause.message : errorText(cause)})`); }
      uploadProgress.value = { done: uploadProgress.value.done + 1, total: queue.length };
    }
    selected.value = await productsApi.get(selected.value.id);
    await loadProductImages(selected.value);
  } catch (cause) {
    failed.push(errorText(cause));
  } finally {
    imageUploading.value = false;
    uploadProgress.value = null;
  }
  const notes: string[] = [];
  if (skipped.length) notes.push(th ? `ข้ามไฟล์ที่ไม่ใช่ JPEG/PNG/WebP หรือเกิน 25 MB: ${skipped.join(", ")}` : `Skipped (type or >25 MB): ${skipped.join(", ")}`);
  if (overLimit > 0) notes.push(th ? `ข้าม ${overLimit} รูป เพราะเกิน ${MAX_IMAGES} รูปต่อสินค้า` : `Skipped ${overLimit} over the ${MAX_IMAGES}-image limit`);
  if (failed.length) notes.push(th ? `อัปโหลดไม่สำเร็จ: ${failed.join(", ")}` : `Failed: ${failed.join(", ")}`);
  imageError.value = notes.join(" · ");
  if (resized && !failed.length) message.success(th ? `ย่อรูปที่ใหญ่เกินให้อัตโนมัติ ${resized} รูป` : `Resized ${resized} large image(s)`);
}

// Gallery order follows sortOrder; drag-and-drop or the arrow buttons save a new order.
const sortedImages = computed(() => [...(selected.value?.images ?? [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
const imageSaving = ref(false);
const dragImageId = ref<string | null>(null);
const dragOverImageId = ref<string | null>(null);
function applyImageList(list: ProductImage[]) {
  if (!selected.value) return;
  const byId = new Map(list.map((image) => [String(image.id), image]));
  selected.value.images = (selected.value.images ?? []).map((image) => ({ ...image, ...(byId.get(String(image.id)) ?? {}) }));
}
async function saveImageOrder(ids: string[]) {
  if (!selected.value) return;
  const previous = (selected.value.images ?? []).map((image) => ({ ...image }));
  // Optimistic update so the gallery moves immediately; rolled back on failure.
  selected.value.images = ids.map((id, index) => ({ ...previous.find((image) => String(image.id) === id)!, sortOrder: index }));
  imageSaving.value = true; imageError.value = "";
  try {
    applyImageList(await productsApi.reorderImages(selected.value.id, ids));
  } catch (cause) {
    selected.value.images = previous;
    imageError.value = errorText(cause);
  } finally { imageSaving.value = false; }
}
function moveImage(imageId: string, delta: number) {
  const ids = sortedImages.value.map((image) => String(image.id));
  const from = ids.indexOf(String(imageId)); const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]!);
  void saveImageOrder(ids);
}
function onImageDragStart(imageId: string, event: DragEvent) {
  dragImageId.value = String(imageId);
  event.dataTransfer?.setData("text/plain", String(imageId));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
}
function onImageDrop(targetId: string) {
  const sourceId = dragImageId.value;
  dragImageId.value = null; dragOverImageId.value = null;
  if (!sourceId || sourceId === String(targetId)) return;
  const ids = sortedImages.value.map((image) => String(image.id));
  const from = ids.indexOf(sourceId); const to = ids.indexOf(String(targetId));
  if (from < 0 || to < 0) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]!);
  void saveImageOrder(ids);
}
async function makePrimaryImage(imageId: string) {
  if (!selected.value) return;
  imageSaving.value = true; imageError.value = "";
  try {
    applyImageList(await productsApi.setPrimaryImage(selected.value.id, imageId));
  } catch (cause) {
    imageError.value = errorText(cause);
  } finally { imageSaving.value = false; }
}
const imageColors = computed(() => [...new Set((selected.value?.variants ?? []).map((variant) => variant.color).filter((color): color is string => !!color))]);
async function changeImageColor(imageId: string, color: string | undefined) {
  if (!selected.value) return;
  imageError.value = "";
  try {
    const updated = await productsApi.setImageColor(selected.value.id, imageId, color ?? null);
    const image = selected.value.images?.find((item) => item.id === imageId);
    if (image) image.color = updated.color ?? null;
  } catch (cause) {
    imageError.value = errorText(cause);
  }
}

async function removeProductImage(imageId: string) {
  if (!selected.value) return;
  try {
    await productsApi.removeImage(selected.value.id, imageId);
    selected.value = await productsApi.get(selected.value.id);
    await loadProductImages(selected.value);
  } catch (cause) {
    imageError.value = errorText(cause);
  }
}

function exportCsv() {
  if (!products.value.length) return;
  const columns: (keyof Product)[] = [
    "sku",
    "barcode",
    "name",
    "categoryName",
    "brandName",
    "unit",
    "costPrice",
    "sellingPrice",
    "minimumStock",
    "reorderPoint",
    "status",
  ];
  const rows = [
    columns.join(","),
    ...products.value.map((product) =>
      columns.map((column) => csvCell(product[column])).join(","),
    ),
  ];
  const blob = new Blob(["\ufeff", rows.join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "smart-stock-products.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const guarded = /^[=+@-]/.test(text) ? `'${text}` : text;
  return `"${guarded.replaceAll('"', '""')}"`;
}

function stockState(product: Product) {
  const onHand = Number(product.onHand ?? 0);
  const reorderPoint = Number(product.reorderPoint ?? 0);
  if (onHand <= 0)
    return {
      label: t("outOfStock"),
      color: "red",
      className: "stock-critical",
    };
  if (onHand <= reorderPoint)
    return { label: t("lowStock"), color: "gold", className: "stock-warning" };
  return { label: t("active"), color: "green", className: "stock-healthy" };
}

function clearFilters() {
  searchText.value = "";
  filters.categoryId = undefined;
  filters.brandId = undefined;
  filters.status = undefined;
  filters.page = 1;
}

watch(
  () => [
    filters.categoryId,
    filters.brandId,
    filters.status,
    filters.page,
    filters.limit,
    filters.sortBy,
    filters.sortOrder,
  ],
  () => {
    void loadProducts();
  },
);
watch(
  () => route.query.q,
  (value) => {
    searchText.value = typeof value === "string" ? value : "";
    filters.page = 1;
    void loadProducts();
  },
);
onMounted(() => {
  void loadProducts();
  void loadMasterOptions();
});
watch(detailOpen, (isOpen) => {
  if (!isOpen) clearImageUrls();
});
</script>

<template>
  <div class="view-stack">
    <PageHeader title-key="productsTitle" subtitle-key="overview">
      <div class="header-actions">
        <a-button @click="exportCsv" :disabled="!products.length"
          ><Download :size="16" /> {{ t("exportCsv") }}</a-button
        ><a-button v-if="canCreate" type="primary" @click="openCreate"
          ><Plus :size="16" /> {{ t("addProduct") }}</a-button
        >
      </div>
    </PageHeader>
    <section class="surface-card product-list-card">
      <div class="products-toolbar">
        <a-input
          v-model:value="searchText"
          allow-clear
          :placeholder="t('search')"
          class="product-search"
          @press-enter="
            filters.page = 1;
            loadProducts();
          "
          ><template #prefix><Search :size="16" /></template
        ></a-input>
        <a-select
          v-model:value="filters.categoryId"
          allow-clear
          :placeholder="t('category')"
          class="filter-select"
          ><a-select-option
            v-for="item in categories"
            :key="item.id"
            :value="item.id"
            >{{ item.name }}</a-select-option
          ></a-select
        >
        <a-select
          v-model:value="filters.brandId"
          allow-clear
          :placeholder="t('brand')"
          class="filter-select"
          ><a-select-option
            v-for="item in brands"
            :key="item.id"
            :value="item.id"
            >{{ item.name }}</a-select-option
          ></a-select
        >
        <a-select
          v-model:value="filters.status"
          allow-clear
          :placeholder="t('productStatus')"
          class="filter-select"
          ><a-select-option value="ACTIVE">{{ t("active") }}</a-select-option
          ><a-select-option value="INACTIVE">{{
            t("inactive")
          }}</a-select-option></a-select
        >
        <a-button
          v-if="
            searchText ||
            filters.categoryId ||
            filters.brandId ||
            filters.status
          "
          type="link"
          @click="clearFilters"
          >{{ t("cancel") }}</a-button
        >
      </div>
      <StatePanel
        v-if="error"
        state="error"
        :description="error"
        @retry="loadProducts"
      />
      <StatePanel v-else-if="loading && !products.length" state="loading" />
      <StatePanel
        v-else-if="!products.length"
        state="empty"
        :title="searchText ? t('noSearchResults') : t('empty')"
        :description="
          searchText ? t('noSearchResultsHint') : t('emptyDescription')
        "
      />
      <a-table
        v-else
        class="products-table"
        size="middle"
        :data-source="products"
        :pagination="false"
        :row-key="'id'"
        :loading="loading"
        :scroll="{ x: 1050 }"
        @change="
          (_pagination: unknown, _filters: unknown, sorter: unknown) => {
            const s = Array.isArray(sorter)
              ? sorter[0]
              : (sorter as { field?: string; order?: string });
            if (s?.field) filters.sortBy = String(s.field);
            filters.sortOrder = s?.order === 'descend' ? 'DESC' : 'ASC';
          }
        "
      >
        <a-table-column
          key="sku"
          :title="t('sku')"
          data-index="sku"
          :sorter="true"
          width="120"
        />
        <a-table-column
          key="name"
          :title="t('productName')"
          data-index="name"
          :sorter="true"
          width="250"
        >
          <template #default="{ record }"
            ><button class="product-table-name" @click="openDetails(record)">
              <strong>{{ record.name }}</strong
              ><span
                >{{ record.sku
                }}<template v-if="record.barcode">
                  · {{ record.barcode }}</template
                ></span
              >
            </button></template
          >
        </a-table-column>
        <a-table-column
          key="categoryName"
          :title="t('category')"
          data-index="categoryName"
          width="150"
        />
        <a-table-column
          key="brandName"
          :title="t('brand')"
          data-index="brandName"
          width="140"
        />
        <a-table-column key="costPrice" :title="t('costPrice')" width="130"
          ><template #default="{ record }"
            ><span class="table-number">{{
              formatCurrency(record.costPrice, ui.locale)
            }}</span></template
          ></a-table-column
        >
        <a-table-column key="onHand" :title="t('stockOnHand')" width="160"
          ><template #default="{ record }"
            ><div class="stock-cell">
              <strong
                >{{ formatNumber(record.onHand ?? 0, ui.locale) }}
                {{ record.unit }}</strong
              ><a-tag :color="stockState(record).color">{{
                stockState(record).label
              }}</a-tag>
            </div></template
          ></a-table-column
        >
        <a-table-column key="status" :title="t('status')" width="110"
          ><template #default="{ record }"
            ><a-tag :color="record.status === 'ACTIVE' ? 'green' : 'default'">{{
              record.status === "ACTIVE" ? t("active") : t("inactive")
            }}</a-tag></template
          ></a-table-column
        >
        <a-table-column
          key="actions"
          :title="t('actions')"
          fixed="right"
          width="92"
          align="center"
        ><template #default="{ record }"
            ><a-dropdown placement="bottomRight" :trigger="['click']"
              ><a-button class="product-action-trigger" type="text" :aria-label="t('actions')"><MoreOutlined /></a-button
              ><template #overlay
                ><a-menu class="product-action-menu"
                  ><a-menu-item key="details" @click="openDetails(record)"><Eye :size="15" /> {{ t('details') }}</a-menu-item
                  ><a-menu-item v-if="canEdit" key="edit" @click="openEdit(record)"><Pencil :size="15" /> {{ t('edit') }}</a-menu-item
                  ><a-menu-item v-if="canEdit" key="status" @click="toggleProduct(record)"><ToggleRight v-if="record.status === 'ACTIVE'" :size="15" /><ToggleLeft v-else :size="15" /> {{ record.status === 'ACTIVE' ? t('inactive') : t('active') }}</a-menu-item
                  ><a-menu-divider v-if="canArchive" /><a-menu-item v-if="canArchive" key="archive" danger @click="archiveProduct(record)"><Archive :size="15" /> {{ t('archive') }}</a-menu-item
                ></a-menu></template
            ></a-dropdown></template
        ></a-table-column>
      </a-table>
      <div v-if="meta.total > filters.limit" class="table-pagination">
        <span>{{ t("records") }}: {{ meta.total }}</span
        ><a-pagination
          v-model:current="filters.page"
          v-model:page-size="filters.limit"
          :total="meta.total"
          show-size-changer
        />
      </div>
    </section>

    <a-modal
      v-model:open="formOpen"
      :title="editing ? t('edit') : t('addProduct')"
      :width="760"
      :footer="null"
      destroy-on-close
    >
      <a-alert
        v-if="formError"
        type="error"
        show-icon
        :message="formError"
        class="form-alert"
      />
      <form class="product-form" @submit.prevent="saveProduct">
        <label
          ><span>{{ t("sku") }} *</span
          ><a-input v-model:value="form.sku" maxlength="80" required /></label
        ><label
          ><span>{{ t("barcode") }}</span
          ><a-input v-model:value="form.barcode" maxlength="120" /></label
        ><label class="wide"
          ><span>{{ t("productName") }} *</span
          ><a-input v-model:value="form.name" maxlength="200" required /></label
        ><label class="wide"
          ><span>{{ t("details") }}</span
          ><a-textarea
            v-model:value="form.description"
            :rows="2"
            maxlength="2000"
        /></label>
        <label><span>สีสินค้า</span><a-select v-model:value="optionText.colors" mode="tags" :token-separators="[',']" :options="[]" placeholder="พิมพ์สี แล้วกด Enter" /></label>
        <label><span>Sizeสินค้า</span><a-select v-model:value="optionText.sizes" mode="tags" :token-separators="[',']" :options="[]" placeholder="พิมพ์Size แล้วกด Enter" /></label>
        <label
          ><span>{{ t("category") }} *</span
          ><a-select v-model:value="form.categoryId" required
            ><a-select-option
              v-for="item in categories"
              :key="item.id"
              :value="Number(item.id)"
              >{{ item.name }}</a-select-option
            ></a-select
          ></label
        ><label
          ><span>{{ t("brand") }}</span
          ><a-select v-model:value="form.brandId" allow-clear
            ><a-select-option
              v-for="item in brands"
              :key="item.id"
              :value="Number(item.id)"
              >{{ item.name }}</a-select-option
            ></a-select
          ></label
        ><label
          ><span>{{ t("unit") }} *</span
          ><a-select
            v-model:value="form.unit"
            show-search
            option-filter-prop="label"
            required
            ><a-select-option
              v-for="item in units"
              :key="item.id"
              :value="item.code"
              :label="`${item.code} ${item.name}`"
              >{{ item.code }} · {{ item.name }} ({{
                item.abbreviation
              }})</a-select-option
            ></a-select
          ></label
        ><label
          ><span>{{ t("costPrice") }} (THB)</span
          ><a-input
            v-model:value="form.costPrice"
            type="number"
            min="0"
            step="0.01" /></label
        ><label
          ><span>{{ t("sellingPrice") }} (THB)</span
          ><a-input
            v-model:value="form.sellingPrice"
            type="number"
            min="0"
            step="0.01" /></label
        ><label
          ><span>{{ t("minimumStock") }}</span
          ><a-input
            v-model:value="form.minimumStock"
            type="number"
            min="0"
            step="0.001" /></label
        ><label
          ><span>{{ t("maximumStock") }}</span
          ><a-input
            v-model:value="form.maximumStock"
            type="number"
            min="0"
            step="0.001" /></label
        ><label
          ><span>{{ t("reorderPoint") }}</span
          ><a-input
            v-model:value="form.reorderPoint"
            type="number"
            min="0"
            step="0.001" /></label
        ><label
          ><span>{{ t("trackingType") }}</span
          ><a-select v-model:value="form.trackingType"
            ><a-select-option value="NORMAL">NORMAL</a-select-option
            ><a-select-option value="LOT">LOT</a-select-option
            ><a-select-option value="SERIAL">SERIAL</a-select-option></a-select
          ></label
        ><label
          ><span>{{ t("status") }}</span
          ><a-select v-model:value="form.status"
            ><a-select-option value="ACTIVE">{{ t("active") }}</a-select-option
            ><a-select-option value="INACTIVE">{{
              t("inactive")
            }}</a-select-option></a-select
          ></label
        >
        <div class="form-submit">
          <a-button @click="formOpen = false">{{ t("cancel") }}</a-button
          ><a-button type="primary" html-type="submit" :loading="saving">{{
            t("save")
          }}</a-button>
        </div>
      </form>
    </a-modal>

    <a-drawer
      v-model:open="detailOpen"
      :title="selected?.name"
      width="560"
      @close="selected = null"
    >
      <template v-if="selected">
        <StatePanel v-if="detailLoading" state="loading" />
        <a-alert
          v-if="detailError"
          type="warning"
          show-icon
          :message="detailError"
          class="form-alert"
        />
        <div class="detail-fields">
          <div>
            <small>{{ t("sku") }}</small
            ><strong>{{ selected.sku }}</strong>
          </div>
          <div>
            <small>{{ t("barcode") }}</small
            ><strong>{{ selected.barcode || "—" }}</strong>
          </div>
          <div>
            <small>{{ t("costPrice") }}</small
            ><strong>{{
              formatCurrency(selected.costPrice, ui.locale)
            }}</strong>
          </div>
          <div>
            <small>{{ t("sellingPrice") }}</small
            ><strong>{{
              formatCurrency(selected.sellingPrice, ui.locale)
            }}</strong>
          </div>
        </div>
        <div
          class="image-drop-zone"
          :class="{ 'is-drop-active': dropActive }"
          @dragenter.prevent="onImageDragEnter"
          @dragover.prevent
          @dragleave="onImageDragLeave"
          @drop.prevent="onImageFilesDrop"
        >
        <div v-if="dropActive" class="image-drop-overlay">วางไฟล์รูปที่นี่เพื่ออัปโหลด · รูปใหญ่จะถูกย่อให้อัตโนมัติ (สูงสุด {{ 10 - (selected.images?.length || 0) }} รูป)</div>
        <div class="image-section-heading">
          <h3 class="drawer-section-title">
            {{ t("productImages") }}
            <small>({{ selected.images?.length || 0 }}/10)</small>
          </h3>
          <input
            ref="imageInput"
            class="visually-hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            @change="onImageSelected"
          /><a-button
            v-if="canEdit"
            size="small"
            :loading="imageUploading"
            :disabled="(selected.images?.length || 0) >= 10"
            @click="imageInput?.click()"
            ><ImagePlus :size="15" />
            {{ uploadProgress ? `${uploadProgress.done}/${uploadProgress.total}` : t("uploadImage") }}</a-button
          >
        </div>
        <StatePanel
          v-if="imageLoading && !selected.images?.length"
          state="loading"
        />
        <a-alert
          v-if="imageError"
          type="error"
          show-icon
          :message="imageError"
          class="form-alert"
        />
        <p v-if="canEdit && (selected.images?.length || 0) > 1" class="product-image-hint">ลากรูปเพื่อเรียงลำดับ หรือใช้ปุ่ม ‹ › · รูปหลักใช้เป็นรูปปกในหน้าร้าน</p>
        <div v-if="selected.images?.length" class="product-image-gallery">
          <article
            v-for="(image, index) in sortedImages"
            :key="image.id"
            class="product-image-card"
            :class="{ 'is-primary': image.isPrimary, 'is-dragging': dragImageId === String(image.id), 'is-drop-target': dragOverImageId === String(image.id) && dragImageId !== String(image.id) }"
            :draggable="canEdit && !imageSaving"
            @dragstart="onImageDragStart(String(image.id), $event)"
            @dragover.prevent="dragOverImageId = String(image.id)"
            @dragleave="dragOverImageId === String(image.id) && (dragOverImageId = null)"
            @drop.prevent="onImageDrop(String(image.id))"
            @dragend="dragImageId = null; dragOverImageId = null"
          >
            <span v-if="image.isPrimary" class="product-image-badge">รูปหลัก</span>
            <span class="product-image-index">{{ index + 1 }}</span>
            <img
              v-if="imageUrls[image.id]"
              :src="imageUrls[image.id]"
              :alt="image.originalName"
            />
            <div v-else class="product-image-placeholder">{{ t("image") }}</div>
            <a-select
              v-if="imageColors.length"
              class="product-image-color"
              size="small"
              :value="image.color || undefined"
              placeholder="ทุกสี"
              allow-clear
              :disabled="!canEdit"
              @change="(value: string | undefined) => changeImageColor(image.id, value)"
            >
              <a-select-option v-for="color in imageColors" :key="color" :value="color">{{ color }}</a-select-option>
            </a-select>
            <div v-if="canEdit" class="product-image-tools">
              <a-button size="small" :disabled="imageSaving || index === 0" aria-label="เลื่อนไปทางซ้าย" @click="moveImage(String(image.id), -1)">‹</a-button>
              <a-button size="small" :type="image.isPrimary ? 'primary' : 'default'" :disabled="imageSaving || image.isPrimary" @click="makePrimaryImage(String(image.id))">{{ image.isPrimary ? 'รูปหลัก' : 'ตั้งเป็นรูปหลัก' }}</a-button>
              <a-button size="small" :disabled="imageSaving || index === sortedImages.length - 1" aria-label="เลื่อนไปทางขวา" @click="moveImage(String(image.id), 1)">›</a-button>
            </div>
            <div class="product-image-caption">
              <span>{{ image.originalName }}</span
              ><a-popconfirm
                v-if="canEdit"
                :title="t('confirmDeleteImage')"
                @confirm="removeProductImage(image.id)"
                ><a-button type="text" danger :aria-label="t('delete')"
                  ><Trash2 :size="15" /></a-button
              ></a-popconfirm>
            </div>
          </article>
        </div>
        <StatePanel
          v-else-if="!imageLoading"
          state="empty"
          :description="t('noProductImages')"
        />
        <a-progress v-if="uploadProgress" :percent="Math.round((uploadProgress.done / uploadProgress.total) * 100)" size="small" :show-info="false" style="margin-top: 8px" />
        <p v-if="canEdit && !(selected.images?.length)" class="product-image-hint">ลากไฟล์รูปมาวางที่นี่ หรือกดปุ่มอัปโหลด เลือกได้หลายรูปพร้อมกัน</p>
        </div>
        <h3 class="drawer-section-title">{{ t("warehouses") }}</h3>
        <a-table
          :data-source="balances"
          :pagination="false"
          size="small"
          :row-key="'warehouseId'"
          ><a-table-column
            key="warehouseName"
            :title="t('warehouse')"
            data-index="warehouseName" /><a-table-column
            key="locationName"
            :title="t('details')"
            data-index="locationName" /><a-table-column
            key="quantity"
            :title="t('stockOnHand')"
            data-index="quantity"
        /></a-table>
        <h3 class="drawer-section-title">{{ t("recentMovements") }}</h3>
        <a-table
          :data-source="movementRows"
          :pagination="false"
          size="small"
          :row-key="'id'"
          ><a-table-column
            key="documentNumber"
            :title="t('reference')"
            data-index="documentNumber" /><a-table-column
            key="movementType"
            :title="t('type')"
            data-index="movementType" /><a-table-column
            key="quantity"
            :title="t('quantity')"
            data-index="quantity" /><a-table-column
            key="balanceAfter"
            :title="t('stockOnHand')"
            data-index="balanceAfter"
        /></a-table>
      </template>
    </a-drawer>
  </div>
</template>

<style scoped>
.product-image-hint { margin: 4px 0 10px; font-size: 12px; color: #6f6a5f; }
.product-image-card { position: relative; transition: transform .15s, box-shadow .15s, opacity .15s; }
.product-image-card[draggable="true"] { cursor: grab; }
.product-image-card.is-dragging { opacity: .45; }
.product-image-card.is-drop-target { outline: 2px dashed #f5b400; outline-offset: 2px; }
.product-image-card.is-primary { box-shadow: 0 0 0 2px #f5b400; }
.product-image-badge { position: absolute; top: 8px; left: 8px; z-index: 1; padding: 2px 8px; border-radius: 999px; background: #f5b400; color: #3a2c00; font-size: 11px; font-weight: 700; }
.product-image-index { position: absolute; top: 8px; right: 8px; z-index: 1; min-width: 22px; height: 22px; border-radius: 999px; background: rgba(29, 27, 22, .7); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.product-image-tools { display: flex; gap: 4px; justify-content: space-between; padding: 6px 8px 0; }
.product-image-tools :deep(.ant-btn) { padding: 0 8px; }
.image-drop-zone { position: relative; border-radius: 14px; transition: background .15s; }
.image-drop-zone.is-drop-active { background: #fffbeb; }
.image-drop-overlay { position: absolute; inset: 0; z-index: 3; display: grid; place-items: center; padding: 16px; text-align: center; border: 2px dashed #f5b400; border-radius: 14px; background: rgba(255, 251, 235, .92); color: #92400e; font-weight: 700; pointer-events: none; }
</style>
