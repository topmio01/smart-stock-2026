<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { Modal, message } from "ant-design-vue";
import { Check, Eye, Plus, Printer, Send, X } from "@lucide/vue";
import { apiMessage } from "../services/api";
import {
  documentsApi,
  inventoryApi,
  productsApi,
  warehousesApi,
  type DocumentType,
} from "../services/inventory";
import { useAuthStore } from "../stores/auth";
import { useScannerStore } from "../stores/scanner";
import { useUiStore } from "../stores/ui";
import type {
  Product,
  StockDocument,
  StockMovement,
  Warehouse,
} from "../types/api";
import { formatBangkokDate } from "../utils/format";
import { useI18n, type TranslationKey } from "../utils/i18n";
import { useRoute } from "vue-router";
import PageHeader from "../components/PageHeader.vue";
import StatePanel from "../components/StatePanel.vue";

type ViewType = DocumentType | "movements";
interface DraftLine {
  productId?: number;
  variantId?: number;
  quantity: string;
  unitCost: string;
  lotNumber?: string;
  serialNumber?: string;
  expirationDate?: string;
}

const props = defineProps<{ documentType: ViewType }>();
const auth = useAuthStore();
const scannerQueue = useScannerStore();
const route = useRoute();
const ui = useUiStore();
const { t } = useI18n();
const rows = ref<StockDocument[]>([]);
const movementRows = ref<StockMovement[]>([]);
const products = ref<Product[]>([]);
const warehouses = ref<Warehouse[]>([]);
const loading = ref(true);
const error = ref("");
const modalOpen = ref(false);
const saving = ref(false);
const formError = ref("");
const selected = ref<StockDocument | null>(null);
const detailOpen = ref(false);
const filters = reactive({
  status: undefined as string | undefined,
  warehouseId: undefined as string | undefined,
  from: undefined as string | undefined,
  to: undefined as string | undefined,
  page: 1,
  limit: 10,
});
const meta = ref({ page: 1, limit: 10, total: 0, totalPages: 0 });
const form = reactive({
  warehouseId: undefined as string | undefined,
  sourceWarehouseId: undefined as string | undefined,
  destinationWarehouseId: undefined as string | undefined,
  supplierId: undefined as number | undefined,
  referenceNumber: "",
  transactionDate: new Date().toISOString().slice(0, 10),
  recipientName: "",
  reason: "",
  remark: "",
});
const lines = ref<DraftLine[]>([
  { productId: undefined, quantity: "1", unitCost: "0" },
]);
let sequence = 0;

const titleKey = computed(
  () =>
    ({
      "stock-in": "stockIn",
      "stock-out": "stockOut",
      transfers: "transfers",
      "stock-counts": "stockCount",
      movements: "movements",
    })[props.documentType] as TranslationKey,
);
const canCreate = computed(
  () =>
    props.documentType !== "movements" &&
    auth.hasPermission(`${props.documentType}.create`),
);
const isTransfer = computed(() => props.documentType === "transfers");
const isInbound = computed(() => props.documentType === "stock-in");
const isOutbound = computed(() => props.documentType === "stock-out");

function tStatus(status: string) {
  const keys: Record<string, TranslationKey> = {
    DRAFT: "draft",
    PENDING_APPROVAL: "pendingApproval",
    APPROVED: "approved",
    REJECTED: "rejected",
    CANCELLED: "cancelled",
    IN_TRANSIT: "inTransit",
    RECEIVED: "receivedStatus",
  };
  return keys[status] ? t(keys[status]) : status;
}

async function load() {
  const current = ++sequence;
  loading.value = true;
  error.value = "";
  try {
    if (props.documentType === "movements") {
      const result = await inventoryApi.movements(filters);
      if (current === sequence) {
        movementRows.value = result.items;
        meta.value = result.meta;
      }
    } else {
      const result = await documentsApi.list(props.documentType, filters);
      if (current === sequence) {
        rows.value = result.items;
        meta.value = result.meta;
      }
    }
  } catch (cause) {
    if (current === sequence) error.value = apiMessage(cause, t("errorTitle"));
  } finally {
    if (current === sequence) loading.value = false;
  }
}

async function loadOptions() {
  const results = await Promise.allSettled([
    productsApi.list({ page: 1, limit: 100, status: "ACTIVE" }),
    warehousesApi.list(),
  ]);
  if (results[0].status === "fulfilled")
    products.value = results[0].value.items;
  if (results[1].status === "fulfilled") warehouses.value = results[1].value;
}

function openCreate() {
  Object.assign(form, {
    warehouseId: undefined,
    sourceWarehouseId: undefined,
    destinationWarehouseId: undefined,
    referenceNumber: "",
    transactionDate: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
    }).format(new Date()),
    recipientName: "",
    reason: "",
    remark: "",
  });
  lines.value =
    props.documentType === "stock-out" &&
    route.query.fromScanner === "1" &&
    scannerQueue.lines.length
      ? scannerQueue.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitCost: "0",
        }))
      : [{ productId: undefined, quantity: "1", unitCost: "0" }];
  formError.value = "";
  modalOpen.value = true;
}

function addLine() {
  lines.value.push({ productId: undefined, quantity: "1", unitCost: "0" });
}
function removeLine(index: number) {
  if (lines.value.length > 1) lines.value.splice(index, 1);
}

async function saveDraft() {
  formError.value = "";
  if (
    !lines.value.length ||
    lines.value.some(
      (line) =>
        !line.productId ||
        ((products.value.find((product) => product.id === line.productId)?.variants?.length ?? 0) > 1 && !line.variantId) ||
        !Number.isFinite(Number(line.quantity)) ||
        Number(line.quantity) <= 0,
    )
  ) {
    formError.value = t("validationRequired");
    return;
  }
  if (
    isTransfer.value &&
    (!form.sourceWarehouseId ||
      !form.destinationWarehouseId ||
      form.sourceWarehouseId === form.destinationWarehouseId)
  ) {
    formError.value = t("validationRequired");
    return;
  }
  if (!isTransfer.value && !form.warehouseId) {
    formError.value = t("validationRequired");
    return;
  }
  if (isOutbound.value && (!form.recipientName.trim() || !form.reason.trim())) {
    formError.value = t("validationRequired");
    return;
  }
  saving.value = true;
  const body: Record<string, unknown> = {
    transactionAt: `${form.transactionDate}T00:00:00+07:00`,
    referenceNo: form.referenceNumber.trim() || null,
    remark: form.remark.trim() || null,
    reason: isInbound.value ? 'OPENING' : isOutbound.value ? 'INTERNAL_USE' : undefined,
    items: lines.value.map((line) => ({ productId: String(line.productId), ...(line.variantId ? { variantId: String(line.variantId) } : {}), quantity: line.quantity, locationId: null, ...(isInbound.value ? { unitCost: line.unitCost } : {}) })),
  };
  if (isTransfer.value)
    Object.assign(body, {
      sourceWarehouseId: form.sourceWarehouseId,
      destinationWarehouseId: form.destinationWarehouseId,
    });
  else Object.assign(body, { warehouseId: form.warehouseId });
  if (isOutbound.value)
    Object.assign(body, {
      recipientName: form.recipientName.trim(),
      reason: form.reason.trim(),
    });
  try {
    await documentsApi.create(props.documentType as DocumentType, body);
    if (props.documentType === "stock-out" && route.query.fromScanner === "1")
      scannerQueue.clear();
    modalOpen.value = false;
    await load();
    message.success(ui.locale === "th" ? "สร้างฉบับร่างแล้ว" : "Draft created");
  } catch (cause) {
    formError.value = apiMessage(cause, t("failedSave"));
  } finally {
    saving.value = false;
  }
}

function actionLabel(action: string) {
  const keys: Record<string, TranslationKey> = {
    submit: "submit",
    approve: "approve",
    reject: "reject",
    cancel: "cancel",
    dispatch: "dispatch",
    receive: "confirmReceive",
  };
  return keys[action] ? t(keys[action]) : action;
}

function act(
  document: StockDocument,
  action: "submit" | "approve" | "reject" | "cancel" | "dispatch" | "receive",
) {
  Modal.confirm({
    title: actionLabel(action),
    content: `${actionLabel(action)} · ${document.documentNumber}`,
    okText: t("confirm"),
    cancelText: t("cancel"),
    okButtonProps: { danger: action === "reject" || action === "cancel" },
    async onOk() {
      try {
        await documentsApi.transition(
          props.documentType as DocumentType,
          document.id,
          action,
          { version: document.version ?? 1, ...(action === 'reject' || action === 'cancel' ? { reason: action === 'reject' ? 'ไม่ผ่านการตรวจสอบ' : 'ยกเลิกโดยผู้ใช้งาน' } : {}) },
        );
        await load();
        message.success(
          ui.locale === "th" ? "อัปเดตเอกสารแล้ว" : "Document updated",
        );
      } catch (cause) {
        message.error(apiMessage(cause, t("failedSave")));
        throw cause;
      }
    },
  });
}

async function showDetails(document: StockDocument) {
  selected.value = document;
  detailOpen.value = true;
  try {
    selected.value = await documentsApi.get(props.documentType as DocumentType, document.id);
  } catch (cause) {
    message.error(apiMessage(cause, t('errorTitle')));
  }
}
function printDocument() {
  window.print();
}

watch(
  () => [
    props.documentType,
    filters.status,
    filters.warehouseId,
    filters.from,
    filters.to,
    filters.page,
    filters.limit,
  ],
  () => {
    void load();
  },
);
onMounted(() => {
  void load();
  if (props.documentType !== "movements") void loadOptions();
});
</script>

<template>
  <div class="view-stack" :class="{ 'hide-supplier': isInbound }">
    <PageHeader :title-key="titleKey" subtitle-key="overview"
      ><a-button v-if="canCreate" type="primary" @click="openCreate"
        ><Plus :size="16" /> {{ t("createDraft") }}</a-button
      ></PageHeader
    >
    <section class="surface-card document-card">
      <div class="filter-toolbar">
        <a-select
          v-model:value="filters.status"
          allow-clear
          :placeholder="t('documentStatus')"
          class="filter-select"
          ><a-select-option
            v-for="status in [
              'DRAFT',
              'PENDING_APPROVAL',
              'APPROVED',
              'REJECTED',
              'CANCELLED',
              'IN_TRANSIT',
              'RECEIVED',
            ]"
            :key="status"
            :value="status"
            >{{ tStatus(status) }}</a-select-option
          ></a-select
        ><a-select
          v-model:value="filters.warehouseId"
          allow-clear
          :placeholder="t('allWarehouses')"
          class="filter-select"
          ><a-select-option
            v-for="warehouse in warehouses"
            :key="warehouse.id"
            :value="warehouse.id"
            >{{ warehouse.name }}</a-select-option
          ></a-select
        ><label class="date-filter"
          ><span>{{ t("from") }}</span
          ><a-input v-model:value="filters.from" type="date" /></label
        ><label class="date-filter"
          ><span>{{ t("to") }}</span
          ><a-input v-model:value="filters.to" type="date"
        /></label>
      </div>
      <StatePanel
        v-if="error"
        state="error"
        :description="error"
        @retry="load"
      /><StatePanel
        v-else-if="loading && !rows.length && !movementRows.length"
        state="loading"
      /><StatePanel
        v-else-if="props.documentType === 'movements' && !movementRows.length"
        state="empty"
        :description="t('noMovements')"
      /><StatePanel
        v-else-if="props.documentType !== 'movements' && !rows.length"
        state="empty"
        :description="t('noDocuments')"
      />
      <a-table
        v-else-if="props.documentType === 'movements'"
        :data-source="movementRows"
        :pagination="false"
        :loading="loading"
        :row-key="'id'"
        :scroll="{ x: 800 }"
        ><a-table-column key="transactionDate" :title="t('transactionDate')"
          ><template #default="{ record }">{{
            formatBangkokDate(record.transactionDate, ui.locale)
          }}</template></a-table-column
        ><a-table-column
          key="documentNumber"
          :title="t('reference')"
          data-index="documentNumber" /><a-table-column
          key="sku"
          :title="t('sku')"
          data-index="sku" /><a-table-column
          key="productName"
          :title="t('productName')"
          data-index="productName" /><a-table-column
          key="warehouseName"
          :title="t('warehouse')"
          data-index="warehouseName" /><a-table-column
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
      <a-table
        v-else
        :data-source="rows"
        :pagination="false"
        :loading="loading"
        :row-key="'id'"
        :scroll="{ x: 850 }"
        ><a-table-column key="documentNumber" :title="t('reference')"
          ><template #default="{ record }"
            ><button class="table-product-link" @click="showDetails(record)">
              <strong>{{ record.documentNumber }}</strong>
            </button></template
          ></a-table-column
        ><a-table-column
          v-if="isTransfer"
          key="sourceWarehouseName"
          :title="t('warehouse')"
          ><template #default="{ record }"
            >{{ record.sourceWarehouseName }} →
            {{ record.destinationWarehouseName }}</template
          ></a-table-column
        ><a-table-column
          v-else
          key="warehouseName"
          :title="t('warehouse')"
          data-index="warehouseName"
        /><a-table-column key="transactionDate" :title="t('transactionDate')"
          ><template #default="{ record }">{{
            formatBangkokDate(record.transactionDate, ui.locale)
          }}</template></a-table-column
        ><a-table-column key="status" :title="t('documentStatus')"
          ><template #default="{ record }"
            ><a-tag
              :color="
                record.status === 'APPROVED' || record.status === 'RECEIVED'
                  ? 'green'
                  : record.status === 'REJECTED' ||
                      record.status === 'CANCELLED'
                    ? 'red'
                    : record.status === 'PENDING_APPROVAL'
                      ? 'gold'
                      : 'blue'
              "
              >{{ tStatus(record.status) }}</a-tag
            ></template
          ></a-table-column
        ><a-table-column
          key="actions"
          :title="t('actions')"
          fixed="right"
          width="220"
          ><template #default="{ record }"
            ><div class="table-actions">
              <a-button
                type="text"
                :aria-label="t('details')"
                @click="showDetails(record)"
                ><Eye :size="16" /></a-button
              ><a-button
                v-if="
                  record.status === 'DRAFT' &&
                  auth.hasPermission(`${props.documentType}.submit`)
                "
                size="small"
                @click="act(record, 'submit')"
                ><Send :size="13" /> {{ t("submit") }}</a-button
              ><template
                v-else-if="
                  record.status === 'PENDING_APPROVAL' &&
                  auth.hasPermission(`${props.documentType}.approve`)
                "
                ><a-button
                  size="small"
                  type="primary"
                  @click="act(record, 'approve')"
                  ><Check :size="13" /> {{ t("approve") }}</a-button
                ><a-button size="small" danger @click="act(record, 'reject')"
                  ><X :size="13" /> {{ t("reject") }}</a-button
                ></template
              ><a-button
                v-else-if="
                  isTransfer &&
                  record.status === 'APPROVED' &&
                  auth.hasPermission('transfers.dispatch')
                "
                size="small"
                @click="act(record, 'dispatch')"
                >{{ t("dispatch") }}</a-button
              ><a-button
                v-else-if="
                  isTransfer &&
                  record.status === 'IN_TRANSIT' &&
                  auth.hasPermission('transfers.receive')
                "
                size="small"
                @click="act(record, 'receive')"
                >{{ t("confirmReceive") }}</a-button
              >
            </div></template
          ></a-table-column
        ></a-table
      >
    </section>

    <a-modal
      v-model:open="modalOpen"
      :title="t('createDraft')"
      :width="820"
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
      <div class="draft-intro">
        <div>
          <strong>สร้างฉบับร่างรับสินค้า</strong
          ><span>เลือกคลัง สินค้า และจำนวนที่ต้องการรับเข้า จากนั้นบันทึกไว้เพื่อส่งอนุมัติ</span>
        </div>
        <a-tag color="gold">DRAFT</a-tag>
      </div>
      <form class="product-form document-form" @submit.prevent="saveDraft">
        <label v-if="isTransfer"
          ><span>{{ t("warehouse") }} · {{ t("from") }} *</span
          ><a-select v-model:value="form.sourceWarehouseId" required
            ><a-select-option
              v-for="warehouse in warehouses"
              :key="warehouse.id"
              :value="warehouse.id"
              >{{ warehouse.code }} · {{ warehouse.name }}</a-select-option
            ></a-select
          ></label
        ><label v-if="isTransfer"
          ><span>{{ t("warehouse") }} · {{ t("to") }} *</span
          ><a-select v-model:value="form.destinationWarehouseId" required
            ><a-select-option
              v-for="warehouse in warehouses"
              :key="warehouse.id"
              :value="warehouse.id"
              >{{ warehouse.code }} · {{ warehouse.name }}</a-select-option
            ></a-select
          ></label
        >
        <label v-if="!isTransfer"
          ><span>{{ t("warehouse") }} *</span
          ><a-select v-model:value="form.warehouseId" required
            ><a-select-option
              v-for="warehouse in warehouses"
              :key="warehouse.id"
              :value="warehouse.id"
              >{{ warehouse.code }} · {{ warehouse.name }}</a-select-option
            ></a-select
          ></label
        ><label
          ><span>{{ t("transactionDate") }}</span
          ><a-input
            v-model:value="form.transactionDate"
            type="date"
            required /></label
        ><label v-if="isOutbound"
          ><span>{{ t("profile") }} *</span
          ><a-input v-model:value="form.recipientName" required /></label
        ><label v-if="isOutbound"
          ><span>{{ t("reason") }} *</span
          ><a-input v-model:value="form.reason" required
        /></label>
        <div class="document-lines wide">
          <div class="line-heading">
            <strong>{{ t("products") }}</strong
            ><a-button size="small" @click.prevent="addLine"
              ><Plus :size="14" /> {{ t("addProduct") }}</a-button
            >
          </div>
          <div
            v-for="(line, index) in lines"
            :key="index"
            class="document-line"
          >
            <a-select
              v-model:value="line.productId"
              @change="line.variantId = undefined"
              show-search
              option-filter-prop="label"
              :placeholder="t('productName')"
              class="line-product"
              ><a-select-option
                v-for="product in products"
                :key="product.id"
                :value="product.id"
                :label="`${product.sku} ${product.name}`"
                >{{ product.sku }} · {{ product.name }}</a-select-option
              ></a-select
            ><a-select
              v-if="(products.find((product) => product.id === line.productId)?.variants?.length ?? 0) > 1"
              v-model:value="line.variantId"
              class="line-product"
              placeholder="เลือกสี / ไซซ์"
              ><a-select-option
                v-for="variant in products.find((product) => product.id === line.productId)?.variants ?? []"
                :key="variant.id"
                :value="Number(variant.id)"
                >{{ [variant.color, variant.size].filter(Boolean).join(' / ') || variant.sku }}</a-select-option
              ></a-select
            ><a-input-number
              v-model:value="line.quantity"
              :min="0.001"
              :step="1"
              string-mode
              class="line-quantity"
              :placeholder="t('quantity')"
            /><a-input-number
              v-if="isInbound"
              v-model:value="line.unitCost"
              :min="0"
              :step="0.01"
              string-mode
              class="line-cost"
              placeholder="Unit Cost"
            /><a-button
              v-if="lines.length > 1"
              type="text"
              danger
              :aria-label="t('delete')"
              @click="removeLine(index)"
              ><X :size="16"
            /></a-button>
          </div>
        </div>
        <label class="wide"
          ><span>{{ t("details") }}</span
          ><a-textarea v-model:value="form.remark" :rows="2"
        /></label>
        <div class="form-submit">
          <a-button @click="modalOpen = false">{{ t("cancel") }}</a-button
          ><a-button type="primary" html-type="submit" :loading="saving">{{
            t("createDraft")
          }}</a-button>
        </div>
      </form>
    </a-modal>

    <a-drawer
      v-model:open="detailOpen"
      :title="selected?.documentNumber"
      width="560"
      @close="selected = null"
      ><template v-if="selected"
        ><div class="detail-fields">
          <div>
            <small>{{ t("documentStatus") }}</small
            ><strong>{{ tStatus(selected.status) }}</strong>
          </div>
          <div>
            <small>{{ t("transactionDate") }}</small
            ><strong>{{
              formatBangkokDate(selected.transactionDate, ui.locale)
            }}</strong>
          </div>
          <div>
            <small>{{ t("warehouse") }}</small
            ><strong>{{
              selected.warehouseName || selected.sourceWarehouseName || "—"
            }}</strong>
          </div>
        </div>
        <a-table
          :data-source="selected.items || []"
          :pagination="false"
          size="small"
          :row-key="
            (record: { id?: number; productId: number }) =>
              record.id || record.productId
          "
          ><a-table-column
            key="sku"
            :title="t('sku')"
            data-index="sku" /><a-table-column
            key="productName"
            :title="t('productName')"
            data-index="productName" /><a-table-column
            key="quantity"
            :title="t('quantity')"
            data-index="quantity" /><a-table-column
            v-if="isInbound"
            key="unitCost"
            :title="t('costPrice')"
            data-index="unitCost"
        /></a-table>
        <p v-if="selected.remark" class="drawer-remark">
          {{ selected.remark }}
        </p>
        <a-button class="print-button" @click="printDocument"
          ><Printer :size="15" /> {{ t("print") }}</a-button
        ></template
      ></a-drawer
    >
  </div>
</template>
