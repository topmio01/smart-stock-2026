<script setup lang="ts">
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
import type { MasterRecord, Product, ProductInput } from "../types/api";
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

async function onImageSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !selected.value) return;
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 4 * 1024 * 1024
  ) {
    imageError.value =
      ui.locale === "th"
        ? "เลือกรูป JPEG, PNG หรือ WebP ขนาดไม่เกิน 4 MB"
        : "Choose a JPEG, PNG, or WebP image up to 4 MB.";
    return;
  }
  imageUploading.value = true;
  imageError.value = "";
  try {
    await productsApi.uploadImage(selected.value.id, file);
    selected.value = await productsApi.get(selected.value.id);
    await loadProductImages(selected.value);
  } catch (cause) {
    imageError.value = errorText(cause);
  } finally {
    imageUploading.value = false;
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
        <label><span>ไซซ์สินค้า</span><a-select v-model:value="optionText.sizes" mode="tags" :token-separators="[',']" :options="[]" placeholder="พิมพ์ไซซ์ แล้วกด Enter" /></label>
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
            @change="onImageSelected"
          /><a-button
            v-if="canEdit"
            size="small"
            :loading="imageUploading"
            :disabled="(selected.images?.length || 0) >= 10"
            @click="imageInput?.click()"
            ><ImagePlus :size="15" /> {{ t("uploadImage") }}</a-button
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
        <div v-if="selected.images?.length" class="product-image-gallery">
          <article
            v-for="image in selected.images"
            :key="image.id"
            class="product-image-card"
          >
            <img
              v-if="imageUrls[image.id]"
              :src="imageUrls[image.id]"
              :alt="image.originalName"
            />
            <div v-else class="product-image-placeholder">{{ t("image") }}</div>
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
