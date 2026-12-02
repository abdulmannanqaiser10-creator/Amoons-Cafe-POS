import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import useResource from "../../components/admin/useResource";
import { adminApi } from "../../api/client";
import { formatDateTime, formatMoney } from "../../utils/format";
import { downloadCsv } from "../../utils/exportCsv";
import {
  AdPanel,
  AdRefresh,
  AdState,
  AdFormModal,
  AdField,
  AdToast,
  useNotice,
} from "../../components/admin/AdminUi";
import OmModal from "../../components/orders/OmModal";
import ConfirmDialog from "../../components/orders/ConfirmDialog";
import InventoryCafeDashboard from "./InventoryCafeDashboard";
import {
  PlusIcon,
  EditIcon,
  BagIcon,
  ClockIcon,
  SearchIcon,
  TrashIcon,
  EyeIcon,
} from "../../components/Icons";
import "./CafeInventory.css";

const PO_STATUS_BADGE = {
  Draft: "gray",
  Sent: "blue",
  Received: "green",
  Confirmed: "green",
  Cancelled: "red",
};

const emptySupplier = () => ({
  name: "",
  contactName: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
  paymentTerms: "",
  itemsSupplied: "",
  isActive: true,
});

const emptyPurchase = () => ({
  supplierId: "",
  invoiceNumber: "",
  purchaseDate: new Date().toISOString().slice(0, 10),
  notes: "",
  status: "Draft",
  items: [{ ingredientId: "", quantity: "", unit: "g", unitPrice: "" }],
});

const TABS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "items", label: "Items" },
  { key: "stock-in", label: "Stock In" },
  { key: "stock-out", label: "Stock Out" },
  { key: "suppliers", label: "Suppliers" },
  { key: "purchases", label: "Purchases" },
  { key: "reports", label: "Reports" },
];

const TAB_KEYS = new Set(TABS.map((entry) => entry.key));

const LEGACY_TAB_MAP = {
  ingredients: "items",
  alerts: "items",
  expiry: "dashboard",
  ledger: "reports",
  stock: "stock-in",
  "recipes-link": "dashboard",
};

function resolveTabFromUrl(tabParam, action) {
  if (!tabParam) return { tab: "dashboard", legacy: false };
  if (tabParam === "stock") {
    const tab =
      action === "out" || action === "adjust" ? "stock-out" : "stock-in";
    return { tab, legacy: true };
  }
  const mapped = LEGACY_TAB_MAP[tabParam];
  if (mapped) return { tab: mapped, legacy: true };
  if (TAB_KEYS.has(tabParam)) return { tab: tabParam, legacy: false };
  return { tab: "dashboard", legacy: Boolean(tabParam) };
}

const PAGE_SIZE = 10;

const UNITS = ["kg", "g", "liter", "ml", "pcs"];
const MOVE_REASONS = ["Opening", "Purchase", "StockIn", "StockOut", "Waste", "Adjustment", "Return"];

const emptyIngredient = () => ({
  name: "",
  category: "General",
  sku: "",
  unit: "g",
  quantity: "0",
  minStock: "0",
  purchasePrice: "0",
  sellingPrice: "0",
  supplierId: "",
  expiryDate: "",
  notes: "",
});

function InventoryManagement({ onChanged }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const urlAction = searchParams.get("action");
  const initialResolved = resolveTabFromUrl(tabParam, urlAction);
  const [tab, setTab] = useState(initialResolved.tab);
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [reportType, setReportType] = useState("current");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyIngredient());
  const [adjusting, setAdjusting] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    quantity: "",
    reason: "StockIn",
    note: "",
    invoiceNumber: "",
    expiryDate: "",
  });
  const [history, setHistory] = useState(null);
  const [movements, setMovements] = useState([]);
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [supplierEditing, setSupplierEditing] = useState(null);
  const [supplierForm, setSupplierForm] = useState(emptySupplier());
  const [printPo, setPrintPo] = useState(null);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purchaseForm, setPurchaseForm] = useState(emptyPurchase());
  const [confirmAction, setConfirmAction] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [ledgerReason, setLedgerReason] = useState("");
  const [page, setPage] = useState(1);
  const [ingPage, setIngPage] = useState(1);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sortKey, setSortKey] = useState("name");
  const [sortDir, setSortDir] = useState("asc");
  const [viewing, setViewing] = useState(null);

  const [saving, setSaving] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [errors, setErrors] = useState("");
  const { notice, notify } = useNotice();

  useEffect(() => {
    const { tab: next, legacy } = resolveTabFromUrl(tabParam, searchParams.get("action"));
    setTab(next);
    if (tabParam === "alerts" || tabParam === "items-low" || searchParams.get("filter") === "low") {
      setLevel("low");
    }
    if (tabParam === "ledger") {
      setReportType("movements");
    }
    if (legacy && tabParam) {
      const params = { tab: next };
      if (next === "stock-in") params.action = "in";
      if (next === "stock-out") params.action = "out";
      if (next === "items" && tabParam === "alerts") params.filter = "low";
      setSearchParams(params, { replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- normalize legacy ?tab= values once
  }, [tabParam]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchDraft.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  useEffect(() => {
    setIngPage(1);
  }, [query, level, categoryFilter, tab, sortKey, sortDir]);

  const selectTab = (key) => {
    const moduleKey = String(key || "dashboard");
    setPage(1);
    setIngPage(1);
    if (moduleKey === "items-low") {
      setTab("items");
      setLevel("low");
      setSearchParams({ tab: "items", filter: "low" }, { replace: true });
      return;
    }
    if (moduleKey === "stock-in") {
      setTab("stock-in");
      setLevel("");
      setSearchParams({ tab: "stock-in", action: "in" }, { replace: true });
      return;
    }
    if (moduleKey === "stock-out") {
      setTab("stock-out");
      setLevel("");
      setSearchParams({ tab: "stock-out", action: "out" }, { replace: true });
      return;
    }
    setTab(moduleKey);
    if (moduleKey === "items") {
      setLevel("");
      setSearchParams({ tab: "items" }, { replace: true });
    } else if (moduleKey === "dashboard") {
      setLevel("");
      setSearchParams({}, { replace: true });
    } else if (moduleKey === "reports") {
      setSearchParams({ tab: "reports" }, { replace: true });
    } else {
      setSearchParams({ tab: moduleKey }, { replace: true });
    }
  };

  const openModule = (key) => selectTab(key);

  const load = useCallback(async () => {
    const [dashboard, ingredients, suppliers, purchases, report, ledgerData] =
      await Promise.all([
        adminApi.ingredients.dashboard(),
        adminApi.ingredients.list(
          query || level ? { q: query || undefined, level: level || undefined } : undefined
        ),
        adminApi.suppliers.list(),
        adminApi.purchases.list(),
        tab === "reports"
          ? adminApi.ingredients.report({
              type: reportType,
              dateFrom: dateFrom || undefined,
              dateTo: dateTo || undefined,
            })
          : Promise.resolve(null),
        tab === "reports" && reportType === "movements"
          ? adminApi.ingredients.ledger({
              q: query || undefined,
              reason: ledgerReason || undefined,
              dateFrom: dateFrom || undefined,
              dateTo: dateTo || undefined,
              limit: 200,
            })
          : Promise.resolve(null),
      ]);

    if (ledgerData) setLedger(ledgerData.movements || []);
    else if (tab !== "reports" || reportType !== "movements") setLedger([]);

    return {
      dashboard,
      items: ingredients.items || [],
      categories: ingredients.categories || [],
      units: ingredients.units || UNITS,
      reasons: ingredients.reasons || MOVE_REASONS,
      suppliers: suppliers.suppliers || [],
      purchases: purchases.purchases || [],
      report,
      ledger: ledgerData?.movements || [],
    };
  }, [query, level, tab, reportType, dateFrom, dateTo, ledgerReason]);

  const { data, status, error, reload } = useResource(load);
  const summary = data?.dashboard?.summary || {
    totalIngredients: 0,
    availableStock: 0,
    lowStockItems: 0,
    outOfStockItems: 0,
    totalInventoryValue: 0,
    wastage: 0,
  };
  const alerts = data?.dashboard?.alerts || [];
  const topConsumption = data?.dashboard?.topConsumption || [];
  const items = data?.items || [];
  const suppliers = data?.suppliers || [];
  const purchases = data?.purchases || [];
  const units = data?.units || UNITS;
  const report = data?.report;
  const stockAction =
    tab === "stock-in" ? "in" : tab === "stock-out" ? "out" : searchParams.get("action");

  const itemExpiringSoon = (item, withinDays = 7) => {
    if (!item?.expiryDate) return false;
    const days =
      (new Date(item.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days >= 0 && days <= withinDays;
  };

  const sync = async (message, tone = "success") => {
    await reload();
    if (onChanged) await onChanged();
    if (message) notify(tone, message);
  };

  const loadSampleData = async () => {
    setSeedingDemo(true);
    setErrors("");
    try {
      const result = await adminApi.ingredients.seedDemo();
      const parts = [
        result.message,
        result.stats
          ? `${result.stats.ingredientsCreated} ingredients, ${result.stats.recipesCreated} recipes added.`
          : null,
      ].filter(Boolean);
      await sync(parts.join(" "), "success");
    } catch (err) {
      const message =
        err?.response?.data?.message || err?.message || "Could not load sample data.";
      notify("error", message);
    } finally {
      setSeedingDemo(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyIngredient());
    setFormOpen(true);
    setErrors("");
  };

  const openEdit = (item) => {
    setEditing(item);
    setForm({
      name: item.name || "",
      category: item.category || "General",
      sku: item.sku || "",
      unit: item.unit || "g",
      quantity: String(item.quantity ?? 0),
      minStock: String(item.minStock ?? 0),
      purchasePrice: String(item.purchasePrice ?? 0),
      sellingPrice: String(item.sellingPrice ?? 0),
      supplierId: item.supplierId ? String(item.supplierId) : "",
      expiryDate: item.expiryDate ? String(item.expiryDate).slice(0, 10) : "",
      notes: item.notes || "",
    });
    setFormOpen(true);
    setErrors("");
  };

  const saveIngredient = async () => {
    setSaving(true);
    setErrors("");
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category.trim() || "General",
        sku: form.sku.trim(),
        unit: form.unit,
        quantity: editing ? undefined : Number(form.quantity) || 0,
        minStock: Number(form.minStock) || 0,
        purchasePrice: Number(form.purchasePrice) || 0,
        sellingPrice: Number(form.sellingPrice) || 0,
        supplierId: form.supplierId ? Number(form.supplierId) : null,
        expiryDate: form.expiryDate || null,
        notes: form.notes.trim(),
      };
      if (!payload.name) throw new Error("Name is required.");
      if (Number(payload.minStock) < 0) throw new Error("Low-stock threshold cannot be negative.");
      if (Number(payload.purchasePrice) < 0) throw new Error("Price cannot be negative.");
      if (!editing && Number(form.quantity) < 0) throw new Error("Quantity cannot be negative.");
      if (editing) {
        await adminApi.ingredients.update(editing.id, payload);
      } else {
        await adminApi.ingredients.create(payload);
      }
      setFormOpen(false);
      await sync(editing ? "Ingredient updated" : "Ingredient created");
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const removeIngredient = (item) => {
    setConfirmAction({
      title: "Delete ingredient",
      message: `Delete ingredient “${item.name}”? This cannot be undone.`,
      confirmLabel: "Delete",
      run: async () => {
        await adminApi.ingredients.remove(item.id);
        await sync("Ingredient deleted");
      },
    });
  };

  const openAdjust = (item, mode = stockAction) => {
    const reason =
      mode === "out" ? "StockOut" : mode === "adjust" ? "Adjustment" : "StockIn";
    setAdjusting(item);
    setAdjustForm({
      quantity: "",
      reason,
      note: "",
      invoiceNumber: "",
      expiryDate: item.expiryDate ? String(item.expiryDate).slice(0, 10) : "",
    });
    setErrors("");
  };

  const submitAdjust = async () => {
    const raw = Number(adjustForm.quantity);
    if (!Number.isFinite(raw) || raw === 0) {
      setErrors("Enter a non-zero quantity.");
      return;
    }
    const mode = stockAction;
    let quantity = raw;
    let reason = adjustForm.reason || "Adjustment";
    if (mode === "in") {
      quantity = Math.abs(raw);
      reason = "StockIn";
    } else if (mode === "out") {
      quantity = -Math.abs(raw);
      const r = adjustForm.reason;
      reason =
        r === "Waste" || r === "Adjustment" || r === "StockOut" ? r : "StockOut";
    }

    setSaving(true);
    setErrors("");
    try {
      await adminApi.ingredients.adjust(adjusting.id, {
        quantity,
        reason,
        note: adjustForm.note.trim(),
        invoiceNumber: adjustForm.invoiceNumber.trim() || undefined,
        expiryDate: mode === "in" && adjustForm.expiryDate ? adjustForm.expiryDate : undefined,
      });
      setAdjusting(null);
      await sync(
        mode === "in" ? "Stock in recorded" : mode === "out" ? "Stock out recorded" : "Stock adjusted"
      );
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not adjust stock.");
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (item) => {
    setHistory(item);
    setMovements([]);
    try {
      const result = await adminApi.ingredients.movements(item.id);
      setMovements(result.movements || []);
    } catch (problem) {
      setErrors(problem?.response?.data?.message || "Could not load movements.");
    }
  };

  const saveSupplier = async () => {
    setSaving(true);
    setErrors("");
    try {
      if (!supplierForm.name.trim()) throw new Error("Supplier name is required.");
      if (supplierEditing) {
        await adminApi.suppliers.update(supplierEditing.id, supplierForm);
      } else {
        await adminApi.suppliers.create(supplierForm);
      }
      setSupplierFormOpen(false);
      setSupplierEditing(null);
      await sync(supplierEditing ? "Supplier updated" : "Supplier created");
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not save supplier.");
    } finally {
      setSaving(false);
    }
  };

  const removeSupplier = (row) => {
    setConfirmAction({
      title: "Remove supplier",
      message: `Remove supplier “${row.name}”? Linked ingredients will keep the supplier deactivated.`,
      confirmLabel: "Remove",
      run: async () => {
        await adminApi.suppliers.remove(row.id);
        await sync("Supplier removed");
      },
    });
  };

  const savePurchase = async () => {
    setSaving(true);
    setErrors("");
    try {
      const itemsPayload = purchaseForm.items
        .filter((row) => row.ingredientId && Number(row.quantity) > 0)
        .map((row) => ({
          ingredientId: Number(row.ingredientId),
          quantity: Number(row.quantity),
          unit: row.unit || "g",
          unitPrice: Number(row.unitPrice) || 0,
        }));
      if (!itemsPayload.length) throw new Error("Add at least one purchase line.");
      const status = purchaseForm.status || "Draft";
      await adminApi.purchases.create({
        supplierId: purchaseForm.supplierId ? Number(purchaseForm.supplierId) : null,
        invoiceNumber: purchaseForm.invoiceNumber.trim(),
        purchaseDate: purchaseForm.purchaseDate,
        notes: purchaseForm.notes.trim(),
        status,
        send: status === "Sent",
        receive: status === "Received",
        confirm: status === "Received",
        items: itemsPayload,
      });
      setPurchaseOpen(false);
      await sync(
        status === "Received"
          ? "Purchase received — stock increased"
          : status === "Sent"
            ? "Purchase order sent"
            : "Purchase draft saved"
      );
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not save purchase.");
    } finally {
      setSaving(false);
    }
  };

  const receivePurchase = (row) => {
    setConfirmAction({
      title: "Receive purchase order",
      message: `Mark ${row.poNumber || row.invoiceNumber || `#${row.id}`} as Received and increase stock?`,
      confirmLabel: "Receive & stock in",
      tone: "primary",
      run: async () => {
        await adminApi.purchases.receive(row.id);
        await sync("Purchase order received — stock increased");
      },
    });
  };

  const sendPurchase = async (row) => {
    try {
      await adminApi.purchases.send(row.id);
      await sync("Purchase order marked Sent");
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not send PO.");
    }
  };

  const cancelPurchase = (row) => {
    setConfirmAction({
      title: "Cancel purchase order",
      message: `Cancel ${row.poNumber || row.invoiceNumber || `#${row.id}`}?`,
      confirmLabel: "Cancel PO",
      run: async () => {
        await adminApi.purchases.cancel(row.id);
        await sync("Purchase order cancelled");
      },
    });
  };

  const openPrintPo = async (row) => {
    try {
      const result = await adminApi.purchases.get(row.id);
      setPrintPo(result.purchase || result);
    } catch (problem) {
      setErrors(problem?.response?.data?.message || "Could not load purchase order.");
    }
  };

  const exportCsv = () => {
    const rows = report?.rows || [];
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    downloadCsv(
      `inventory-${reportType || "report"}.csv`,
      keys,
      rows.map((row) => keys.map((key) => row[key]))
    );
  };

  const runConfirmAction = async () => {
    if (!confirmAction?.run) return;
    setSaving(true);
    setErrors("");
    try {
      await confirmAction.run();
      setConfirmAction(null);
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Action failed.");
      setConfirmAction(null);
    } finally {
      setSaving(false);
    }
  };

  const lowItems = useMemo(
    () => items.filter((row) => row.level === "Low" || row.level === "Out"),
    [items]
  );

  const categoryOptions = useMemo(() => {
    const fromApi = data?.categories;
    if (Array.isArray(fromApi) && fromApi.length) return fromApi;
    return [...new Set(items.map((row) => row.category).filter(Boolean))].sort();
  }, [data?.categories, items]);

  const ingredientRows = useMemo(() => {
    let rows = items;
    if (level === "low") {
      rows = rows.filter((row) => row.level === "Low" || row.level === "Out");
    } else if (level === "out") {
      rows = rows.filter((row) => row.level === "Out");
    }
    if (categoryFilter) {
      rows = rows.filter((row) => row.category === categoryFilter);
    }
    return rows;
  }, [items, level, categoryFilter]);

  const sortedIngredientRows = useMemo(() => {
    const rows = [...ingredientRows];
    const dir = sortDir === "asc" ? 1 : -1;
    const levelOrder = { Out: 0, Low: 1, OK: 2, High: 3 };

    rows.sort((a, b) => {
      let av;
      let bv;
      switch (sortKey) {
        case "quantity":
        case "purchasePrice":
        case "minStock":
          av = Number(a[sortKey]) || 0;
          bv = Number(b[sortKey]) || 0;
          break;
        case "createdAt":
          av = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          bv = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          break;
        case "level":
          av = levelOrder[a.level] ?? 99;
          bv = levelOrder[b.level] ?? 99;
          break;
        default:
          av = String(a[sortKey] ?? "").toLowerCase();
          bv = String(b[sortKey] ?? "").toLowerCase();
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
    return rows;
  }, [ingredientRows, sortKey, sortDir]);

  const ingTotalPages = Math.max(1, Math.ceil(sortedIngredientRows.length / PAGE_SIZE));
  const ingPageSafe = Math.min(Math.max(1, ingPage), ingTotalPages);
  const pagedIngredients = sortedIngredientRows.slice(
    (ingPageSafe - 1) * PAGE_SIZE,
    ingPageSafe * PAGE_SIZE
  );

  const toggleIngredientSort = (key) => {
    if (sortKey === key) {
      setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const renderSortHeader = (label, key) => (
    <th scope="col">
      <button
        type="button"
        className={`inv-th-sort${sortKey === key ? " is-active" : ""}`}
        onClick={() => toggleIngredientSort(key)}
      >
        {label}
        {sortKey === key ? (
          <span className="inv-th-sort-mark" aria-hidden="true">
            {sortDir === "asc" ? "↑" : "↓"}
          </span>
        ) : null}
      </button>
    </th>
  );

  const stockStatus = (item) => {
    if (itemExpiringSoon(item, 7)) return { label: "Expiring", tone: "amber" };
    if (item.level === "Out") return { label: "Out", tone: "red" };
    if (item.level === "Low") return { label: "Low", tone: "amber" };
    return { label: "In Stock", tone: "green" };
  };

  if (status !== "ready") {
    return (
      <div className="ad-page ad-page--inventory">
        <div className="ad-page-intro">
          <p className="ad-page-intro-copy">Loading inventory from the database…</p>
          <AdRefresh onClick={reload} busy={status === "loading"} />
        </div>
        <AdState status={status} error={error} onRetry={reload} />
      </div>
    );
  }

  return (
    <div className="ad-page ad-page--inventory">
      <div className="ad-page-intro">
        <p className="ad-page-intro-copy">
          Track ingredients, stock movements, purchases, and suppliers in one place.
        </p>
        <AdRefresh onClick={reload} busy={false} />
      </div>

      <AdToast notice={notice} />
      {errors && !formOpen && !adjusting && !supplierFormOpen && !purchaseOpen ? (
        <p className="ad-error-text">{errors}</p>
      ) : null}

      <div className="ad-segment" role="tablist" aria-label="Inventory sections">
        {TABS.map((entry) => {
          const count =
            entry.key === "alerts"
              ? lowItems.length
              : entry.key === "expiry"
                ? expiryItems.length
                : null;
          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              className={`ad-segment-btn${tab === entry.key ? " ad-segment-btn--on" : ""}`}
              aria-selected={tab === entry.key}
              onClick={() => selectTab(entry.key)}
            >
              {entry.label}
              {count != null && count > 0 ? (
                <span className={`ad-segment-count ad-segment-count--${entry.key === "alerts" ? "amber" : "red"}`}>
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tab === "dashboard" ? (
        status !== "ready" ? (
          <AdState status={status} error={error} onRetry={reload} />
        ) : (
          <InventoryCafeDashboard
            summary={summary}
            alerts={alerts}
            topConsumption={topConsumption}
            purchases={purchases}
            items={items}
            onOpenModule={openModule}
            onAddItem={openCreate}
            onSeedDemo={loadSampleData}
            seedingDemo={seedingDemo}
          />
        )
      ) : null}

      {tab === "items" || tab === "stock-in" || tab === "stock-out" ? (
        <section className="inv-section">
          {tab === "items" ? (
            <div className="ad-toolbar inv-toolbar-primary">
              <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
                <PlusIcon className="om-btn-icon" /> Add Item
              </button>
              <button
                type="button"
                className="om-btn om-btn--ghost"
                onClick={() =>
                  downloadCsv(
                    "items.csv",
                    [
                      "Name",
                      "Category",
                      "Unit",
                      "Stock",
                      "Min stock",
                      "Unit cost",
                      "Supplier",
                      "Expiry",
                      "Status",
                    ],
                    sortedIngredientRows.map((item) => [
                      item.name,
                      item.category,
                      item.unit,
                      item.quantity,
                      item.minStock,
                      item.purchasePrice,
                      item.supplierName || "",
                      item.expiryDate ? String(item.expiryDate).slice(0, 10) : "",
                      stockStatus(item).label,
                    ])
                  )
                }
              >
                Export CSV
              </button>
            </div>
          ) : null}

          {tab === "stock-in" ? (
            <p className="inv-flow-hint">
              Stock In — pick an item, enter received quantity, optional invoice and expiry date.
            </p>
          ) : null}
          {tab === "stock-out" ? (
            <p className="inv-flow-hint">
              Stock Out — record wastage, damage, usage, or corrections. Choose a reason for each move.
            </p>
          ) : null}

          <div className="inv-filters crd-toolbar">
            <label className="ad-search">
              <SearchIcon />
              <input
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Search by name, SKU, or supplier…"
                aria-label="Search ingredients"
              />
            </label>
            <select
              className="ad-select"
              value={level}
              onChange={(event) => setLevel(event.target.value)}
              aria-label="Filter by stock level"
            >
              <option value="">All levels</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
            </select>
            <select
              className="ad-select"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              className="ad-select inv-sort-select"
              value={`${sortKey}:${sortDir}`}
              onChange={(event) => {
                const [key, dir] = event.target.value.split(":");
                setSortKey(key);
                setSortDir(dir);
              }}
              aria-label="Sort ingredients"
            >
              <option value="name:asc">Name (A–Z)</option>
              <option value="name:desc">Name (Z–A)</option>
              <option value="quantity:desc">Quantity (high–low)</option>
              <option value="quantity:asc">Quantity (low–high)</option>
              <option value="purchasePrice:desc">Price (high–low)</option>
              <option value="createdAt:desc">Date added (newest)</option>
              <option value="level:asc">Level (critical first)</option>
            </select>
            {tab === "items" ? null : (
              <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
                <PlusIcon className="om-btn-icon" /> Add Item
              </button>
            )}
          </div>

          <AdPanel
            title={
              tab === "stock-in"
                ? "Receive stock"
                : tab === "stock-out"
                  ? "Stock out / waste"
                  : "Raw materials"
            }
            sub={`${sortedIngredientRows.length} match · page ${ingPageSafe} of ${ingTotalPages}`}
          >
            {sortedIngredientRows.length === 0 ? (
              <div className="ad-empty-state ad-empty-state--compact">
                <div className="ad-empty-icon" aria-hidden="true"><BagIcon /></div>
                <h3>No items match</h3>
                <p>Try another search, clear filters, or add a new item.</p>
                <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
                  <PlusIcon className="om-btn-icon" /> Add Item
                </button>
              </div>
            ) : (
              <>
                <div className="crd-table-wrap">
                  <table className="crd-table ad-table">
                    <thead>
                      <tr>
                        {renderSortHeader("Name", "name")}
                        {renderSortHeader("Category", "category")}
                        <th scope="col">Unit</th>
                        {renderSortHeader("Stock", "quantity")}
                        {renderSortHeader("Min stock", "minStock")}
                        {renderSortHeader("Unit cost", "purchasePrice")}
                        <th scope="col">Supplier</th>
                        <th scope="col">Expiry</th>
                        <th scope="col">Status</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedIngredients.map((item) => (
                        <tr
                          key={item.id}
                          className={
                            item.level === "Out" || item.level === "Low" ? "inv-row--alert" : ""
                          }
                        >
                          <td data-label="Name">
                            <strong>{item.name}</strong>
                            {tab === "items" && item.recipeCount > 0 ? (
                              <p className="ad-muted inv-subline">
                                <Link className="ad-panel-link" to="/admin/recipes">
                                  {item.recipeCount} recipe{item.recipeCount === 1 ? "" : "s"}
                                </Link>
                              </p>
                            ) : null}
                            {item.sku ? <p className="ad-muted inv-subline">SKU {item.sku}</p> : null}
                          </td>
                          <td data-label="Category">{item.category}</td>
                          <td data-label="Unit">{item.unit}</td>
                          <td data-label="Stock">{item.quantity}</td>
                          <td data-label="Min stock">{item.minStock}</td>
                          <td data-label="Unit cost">{formatMoney(item.purchasePrice)}</td>
                          <td data-label="Supplier">{item.supplierName || "—"}</td>
                          <td data-label="Expiry">
                            {item.expiryDate ? String(item.expiryDate).slice(0, 10) : "—"}
                          </td>
                          <td data-label="Status">
                            {(() => {
                              const status = stockStatus(item);
                              return (
                                <span
                                  className={`ad-badge inv-level-badge ad-badge--${status.tone}`}
                                >
                                  {status.label}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="ad-row-actions" data-label="Actions">
                            <button
                              type="button"
                              className="ad-icon-btn"
                              title="View details"
                              onClick={() => setViewing(item)}
                            >
                              <EyeIcon />
                            </button>
                            {tab === "stock-in" || tab === "stock-out" ? (
                              <button
                                type="button"
                                className="ad-icon-btn"
                                title={stockAction === "in" ? "Stock in" : "Stock out"}
                                onClick={() => openAdjust(item)}
                              >
                                <BagIcon />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="ad-icon-btn"
                              title="History"
                              onClick={() => openHistory(item)}
                            >
                              <ClockIcon />
                            </button>
                            <button
                              type="button"
                              className="ad-icon-btn"
                              title="Edit"
                              onClick={() => openEdit(item)}
                            >
                              <EditIcon />
                            </button>
                            <button
                              type="button"
                              className="ad-icon-btn"
                              title="Delete"
                              onClick={() => removeIngredient(item)}
                            >
                              <TrashIcon />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="crd-pager">
                  <span>
                    Showing {(ingPageSafe - 1) * PAGE_SIZE + 1} to{" "}
                    {Math.min(ingPageSafe * PAGE_SIZE, sortedIngredientRows.length)} of{" "}
                    {sortedIngredientRows.length} items
                  </span>
                  <div className="crd-pager-btns">
                    <button
                      type="button"
                      disabled={ingPageSafe <= 1}
                      onClick={() => setIngPage((current) => Math.max(1, current - 1))}
                    >
                      Previous
                    </button>
                    {Array.from({ length: ingTotalPages }, (_, index) => index + 1)
                      .filter(
                        (num) =>
                          num === 1 ||
                          num === ingTotalPages ||
                          Math.abs(num - ingPageSafe) <= 2
                      )
                      .map((num, idx, arr) => (
                        <span key={num} className="inv-pager-num">
                          {idx > 0 && arr[idx - 1] !== num - 1 ? (
                            <span className="inv-pager-ellipsis">…</span>
                          ) : null}
                          <button
                            type="button"
                            className={num === ingPageSafe ? "is-on" : ""}
                            onClick={() => setIngPage(num)}
                          >
                            {num}
                          </button>
                        </span>
                      ))}
                    <button
                      type="button"
                      disabled={ingPageSafe >= ingTotalPages}
                      onClick={() =>
                        setIngPage((current) => Math.min(ingTotalPages, current + 1))
                      }
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </AdPanel>
        </section>
      ) : null}

      {tab === "suppliers" ? (
        <>
          <div className="ad-toolbar">
            <button
              type="button"
              className="om-btn om-btn--primary"
              onClick={() => {
                setSupplierEditing(null);
                setSupplierForm(emptySupplier());
                setSupplierFormOpen(true);
                setErrors("");
              }}
            >
              <PlusIcon /> Add supplier
            </button>
          </div>
          <AdPanel title="Suppliers" sub={`${suppliers.length} active`}>
            {suppliers.length === 0 ? (
              <div className="ad-empty-state ad-empty-state--compact">
                <h3>No suppliers yet</h3>
                <p>Add supplier contacts to link them with ingredients and purchases.</p>
              </div>
            ) : (
              <div className="ad-table-wrap">
                <table className="ad-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Contact</th>
                      <th>Phone</th>
                      <th>Payment terms</th>
                      <th>Items supplied</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.map((row) => (
                      <tr key={row.id}>
                        <td data-label="Name"><strong>{row.name}</strong></td>
                        <td data-label="Contact">{row.contactName || "—"}</td>
                        <td data-label="Phone">{row.phone || "—"}</td>
                        <td data-label="Payment terms">{row.paymentTerms || "—"}</td>
                        <td data-label="Items supplied">{row.itemsSupplied || "—"}</td>
                        <td data-label="Status">
                          <span className={`ad-badge ad-badge--${row.isActive === false ? "gray" : "green"}`}>
                            {row.isActive === false ? "Inactive" : "Active"}
                          </span>
                        </td>
                        <td className="ad-row-actions">
                          <button
                            type="button"
                            className="ad-icon-btn"
                            onClick={() => {
                              setSupplierEditing(row);
                              setSupplierForm({
                                ...emptySupplier(),
                                name: row.name || "",
                                contactName: row.contactName || "",
                                phone: row.phone || "",
                                email: row.email || "",
                                address: row.address || "",
                                paymentTerms: row.paymentTerms || "",
                                itemsSupplied: row.itemsSupplied || "",
                                notes: row.notes || "",
                                isActive: row.isActive !== false,
                              });
                              setSupplierFormOpen(true);
                              setErrors("");
                            }}
                          >
                            <EditIcon />
                          </button>
                          <button type="button" className="ad-icon-btn" onClick={() => removeSupplier(row)}>
                            <TrashIcon />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdPanel>
        </>
      ) : null}

      {tab === "purchases" ? (
        <>
          <div className="ad-toolbar">
            <button
              type="button"
              className="om-btn om-btn--primary"
              onClick={() => {
                setPurchaseForm(emptyPurchase());
                setPurchaseOpen(true);
                setErrors("");
              }}
            >
              <PlusIcon /> New purchase order
            </button>
          </div>
          <AdPanel title="Purchase Orders" sub={`${purchases.length} recent`}>
            {purchases.length === 0 ? (
              <div className="ad-empty-state ad-empty-state--compact">
                <h3>No purchase orders yet</h3>
                <p>Create a PO for a supplier. Marking it Received automatically stocks in items.</p>
              </div>
            ) : (
              <div className="ad-table-wrap">
                <table className="ad-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>PO #</th>
                      <th>Invoice</th>
                      <th>Supplier</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.map((row) => (
                      <tr key={row.id}>
                        <td data-label="Date">{String(row.purchaseDate).slice(0, 10)}</td>
                        <td data-label="PO #">{row.poNumber || `PO-${row.id}`}</td>
                        <td data-label="Invoice">{row.invoiceNumber || "—"}</td>
                        <td data-label="Supplier">{row.supplierName || "—"}</td>
                        <td data-label="Total">{formatMoney(row.totalAmount)}</td>
                        <td data-label="Status">
                          <span className={`ad-badge ad-badge--${PO_STATUS_BADGE[row.status] || "amber"}`}>
                            {row.status}
                          </span>
                        </td>
                        <td className="ad-row-actions">
                          <button type="button" className="om-btn om-btn--ghost" onClick={() => openPrintPo(row)}>
                            Print
                          </button>
                          {row.status === "Draft" ? (
                            <button type="button" className="om-btn om-btn--ghost" onClick={() => sendPurchase(row)}>
                              Send
                            </button>
                          ) : null}
                          {row.status === "Draft" || row.status === "Sent" ? (
                            <button type="button" className="om-btn om-btn--primary" onClick={() => receivePurchase(row)}>
                              Receive
                            </button>
                          ) : null}
                          {row.status === "Draft" || row.status === "Sent" ? (
                            <button type="button" className="om-btn om-btn--ghost" onClick={() => cancelPurchase(row)}>
                              Cancel
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdPanel>
        </>
      ) : null}

      {tab === "reports" ? (
        <AdPanel
          title="Inventory reports"
          sub="Current stock, movements, low stock, and valuation"
          actions={
            <button type="button" className="om-btn om-btn--ghost" onClick={exportCsv}>
              Export CSV
            </button>
          }
        >
          <div className="ad-toolbar">
            <select value={reportType} onChange={(event) => setReportType(event.target.value)}>
              <option value="current">Current stock</option>
              <option value="low">Low stock</option>
              <option value="movements">Stock movements</option>
              <option value="valuation">Valuation</option>
            </select>
            <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
            <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
            {reportType === "movements" ? (
              <select
                className="ad-select"
                value={ledgerReason}
                onChange={(event) => setLedgerReason(event.target.value)}
                aria-label="Movement type"
              >
                <option value="">All types</option>
                {MOVE_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
                <option value="Sale">Sale</option>
              </select>
            ) : null}
            <AdRefresh onClick={reload} />
          </div>
          <p className="inv-flow-hint inv-flow-hint--inline">
            Pick a report type and date range. Movements include stock in, out, waste, and purchases.
          </p>
          {reportType === "valuation" && report?.total != null ? (
            <p className="ad-panel-sub">Total value: {formatMoney(report.total)}</p>
          ) : null}
          {reportType === "movements" && ledger.length > 0 ? (
            <div className="crd-table-wrap" style={{ marginBottom: 16 }}>
              <table className="crd-table ad-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Item</th>
                    <th>Type</th>
                    <th>Qty</th>
                    <th>Before</th>
                    <th>After</th>
                    <th>Reference</th>
                    <th>User</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.slice(0, PAGE_SIZE * page).map((row) => (
                    <tr key={row.id}>
                      <td>{formatDateTime(row.createdAt)}</td>
                      <td>
                        <strong>{row.ingredientName}</strong>
                        <div className="ad-muted">{row.unit}</div>
                      </td>
                      <td>{row.reason}</td>
                      <td>{row.quantity > 0 ? `+${row.quantity}` : row.quantity}</td>
                      <td>{row.quantityBefore ?? "—"}</td>
                      <td>{row.quantityAfter ?? "—"}</td>
                      <td>{row.reference || row.note || "—"}</td>
                      <td>{row.performedByName || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {ledger.length > PAGE_SIZE * page ? (
                <div className="crd-pager">
                  <button type="button" className="om-btn om-btn--ghost" onClick={() => setPage((p) => p + 1)}>
                    Load more movements
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {!report?.rows?.length && !(reportType === "movements" && ledger.length) ? (
            <p className="ad-blank">No rows for this report.</p>
          ) : report?.rows?.length ? (
            <div className="crd-table-wrap">
              <table className="crd-table ad-table">
                <thead>
                  <tr>
                    {Object.keys(report.rows[0]).map((key) => (
                      <th key={key}>{key}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row, index) => (
                    <tr key={row.id || index}>
                      {Object.keys(report.rows[0]).map((key) => (
                        <td key={key} data-label={key}>
                          {row[key] == null ? "—" : String(row[key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </AdPanel>
      ) : null}

      {formOpen ? (
        <AdFormModal
          title={editing ? `Edit ${editing.name}` : "Add item"}
          onClose={() => setFormOpen(false)}
          onSubmit={(event) => {
            event?.preventDefault?.();
            saveIngredient();
          }}
          saving={saving}
          error={errors}
        >
          <AdField label="Name" htmlFor="ing-name">
            <input id="ing-name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} />
          </AdField>
          <AdField label="Category" htmlFor="ing-cat">
            <input id="ing-cat" value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))} />
          </AdField>
          <AdField label="SKU" htmlFor="ing-sku">
            <input id="ing-sku" value={form.sku} onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value }))} />
          </AdField>
          <AdField label="Unit" htmlFor="ing-unit">
            <select id="ing-unit" value={form.unit} onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}>
              {units.map((unit) => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </select>
          </AdField>
          {!editing ? (
            <AdField label="Quantity" htmlFor="ing-qty">
              <input id="ing-qty" type="number" step="0.001" min="0" value={form.quantity} onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))} />
            </AdField>
          ) : (
            <AdField label="Quantity" htmlFor="ing-qty-readonly">
              <input
                id="ing-qty-readonly"
                type="text"
                readOnly
                disabled
                value={`${form.quantity} ${form.unit}`}
              />
            </AdField>
          )}
          <AdField label="Low-stock threshold" htmlFor="ing-min">
            <input id="ing-min" type="number" step="0.001" min="0" value={form.minStock} onChange={(e) => setForm((p) => ({ ...p, minStock: e.target.value }))} />
          </AdField>
          <AdField label="Price" htmlFor="ing-price">
            <input id="ing-price" type="number" step="0.01" min="0" value={form.purchasePrice} onChange={(e) => setForm((p) => ({ ...p, purchasePrice: e.target.value }))} />
          </AdField>
          <AdField label="Selling price" htmlFor="ing-sell">
            <input id="ing-sell" type="number" step="0.01" value={form.sellingPrice} onChange={(e) => setForm((p) => ({ ...p, sellingPrice: e.target.value }))} />
          </AdField>
          <AdField label="Supplier" htmlFor="ing-sup">
            <select id="ing-sup" value={form.supplierId} onChange={(e) => setForm((p) => ({ ...p, supplierId: e.target.value }))}>
              <option value="">None</option>
              {suppliers.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </AdField>
          <AdField label="Expiry date" htmlFor="ing-exp">
            <input id="ing-exp" type="date" value={form.expiryDate} onChange={(e) => setForm((p) => ({ ...p, expiryDate: e.target.value }))} />
          </AdField>
          <AdField label="Notes" htmlFor="ing-notes">
            <textarea id="ing-notes" rows={2} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
          </AdField>
          {editing?.createdAt ? (
            <AdField label="Date added" htmlFor="ing-created">
              <input
                id="ing-created"
                type="text"
                readOnly
                disabled
                value={formatDateTime(editing.createdAt)}
              />
            </AdField>
          ) : null}
        </AdFormModal>
      ) : null}

      {viewing ? (
        <OmModal
          title={viewing.name}
          onClose={() => setViewing(null)}
          footer={
            <>
              <button type="button" className="om-btn om-btn--ghost" onClick={() => setViewing(null)}>
                Close
              </button>
              <button
                type="button"
                className="om-btn om-btn--primary"
                onClick={() => {
                  const item = viewing;
                  setViewing(null);
                  openEdit(item);
                }}
              >
                Edit ingredient
              </button>
            </>
          }
        >
          <p style={{ marginBottom: 12 }}>
            <span className={`ad-badge inv-level-badge ad-badge--${stockStatus(viewing).tone}`}>
              {stockStatus(viewing).label}
            </span>
          </p>
          <div className="woa-meta inv-detail-meta">
            <div><span>Name</span><strong>{viewing.name}</strong></div>
            <div><span>Category</span><strong>{viewing.category || "—"}</strong></div>
            <div><span>Quantity</span><strong>{viewing.quantity} {viewing.unit}</strong></div>
            <div><span>Unit</span><strong>{viewing.unit}</strong></div>
            <div><span>Price</span><strong>{formatMoney(viewing.purchasePrice)}</strong></div>
            <div><span>Supplier</span><strong>{viewing.supplierName || "—"}</strong></div>
            <div><span>Low-stock threshold</span><strong>{viewing.minStock}</strong></div>
            <div>
              <span>Date added</span>
              <strong>{viewing.createdAt ? formatDateTime(viewing.createdAt) : "—"}</strong>
            </div>
            {viewing.sku ? (
              <div><span>SKU</span><strong>{viewing.sku}</strong></div>
            ) : null}
            {viewing.expiryDate ? (
              <div>
                <span>Expiry</span>
                <strong>{String(viewing.expiryDate).slice(0, 10)}</strong>
              </div>
            ) : null}
            {viewing.sellingPrice != null ? (
              <div><span>Selling price</span><strong>{formatMoney(viewing.sellingPrice)}</strong></div>
            ) : null}
            {viewing.recipeCount > 0 ? (
              <div>
                <span>Recipes</span>
                <strong>
                  <Link className="ad-panel-link" to="/admin/recipes">
                    {viewing.recipeCount} linked
                  </Link>
                </strong>
              </div>
            ) : null}
          </div>
          {viewing.notes ? (
            <p className="ad-muted" style={{ marginTop: 12 }}>
              <strong>Notes:</strong> {viewing.notes}
            </p>
          ) : null}
        </OmModal>
      ) : null}

      {adjusting ? (
        <AdFormModal
          title={
            stockAction === "in"
              ? `Stock In · ${adjusting.name}`
              : stockAction === "out"
                ? `Stock Out · ${adjusting.name}`
                : `Adjust ${adjusting.name}`
          }
          onClose={() => setAdjusting(null)}
          onSubmit={(event) => {
            event?.preventDefault?.();
            submitAdjust();
          }}
          saving={saving}
          error={errors}
        >
          <p className="ad-muted">Current: {adjusting.quantity} {adjusting.unit}</p>
          <AdField
            label={
              stockAction === "out" || stockAction === "in"
                ? "Quantity"
                : "Quantity (+ in / − out)"
            }
            htmlFor="adj-qty"
          >
            <input
              id="adj-qty"
              type="number"
              step="0.001"
              min={stockAction === "in" || stockAction === "out" ? "0" : undefined}
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm((p) => ({ ...p, quantity: e.target.value }))}
            />
          </AdField>
          {stockAction === "in" ? (
            <>
              <AdField label="Invoice / reference #" htmlFor="adj-invoice">
                <input
                  id="adj-invoice"
                  value={adjustForm.invoiceNumber}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, invoiceNumber: e.target.value }))}
                />
              </AdField>
              <AdField label="Expiry date" htmlFor="adj-expiry">
                <input
                  id="adj-expiry"
                  type="date"
                  value={adjustForm.expiryDate}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, expiryDate: e.target.value }))}
                />
              </AdField>
            </>
          ) : null}
          {stockAction === "out" ? (
            <AdField label="Reason" htmlFor="adj-reason">
              <select
                id="adj-reason"
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))}
              >
                <option value="StockOut">Stock out</option>
                <option value="Waste">Waste</option>
                <option value="Adjustment">Adjustment</option>
              </select>
              <p className="ad-field-hint">Waste and adjustment reduce on-hand stock.</p>
            </AdField>
          ) : null}
          {stockAction === "in" ? (
            <p className="ad-field-hint">Received quantity adds to current stock.</p>
          ) : null}
          <AdField label={stockAction === "out" ? "Reason note" : "Note"} htmlFor="adj-note">
            <input
              id="adj-note"
              value={adjustForm.note}
              onChange={(e) => setAdjustForm((p) => ({ ...p, note: e.target.value }))}
              placeholder={stockAction === "adjust" ? "Why adjust?" : ""}
            />
          </AdField>
        </AdFormModal>
      ) : null}

      {history ? (
        <OmModal
          title={`Stock history · ${history.name}`}
          onClose={() => setHistory(null)}
        >
          {movements.length === 0 ? (
            <p className="ad-blank">No movements yet.</p>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Qty</th>
                    <th>Reason</th>
                    <th>Note</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDateTime(row.createdAt)}</td>
                      <td>{row.quantity > 0 ? `+${row.quantity}` : row.quantity}</td>
                      <td>{row.reason}</td>
                      <td>{row.note || "—"}</td>
                      <td>{row.performedByName || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </OmModal>
      ) : null}

      {supplierFormOpen ? (
        <AdFormModal
          title={supplierEditing ? "Edit supplier" : "Add supplier"}
          onClose={() => setSupplierFormOpen(false)}
          onSubmit={(event) => {
            event?.preventDefault?.();
            saveSupplier();
          }}
          saving={saving}
          error={errors}
        >
          <AdField label="Name" htmlFor="sup-name">
            <input id="sup-name" value={supplierForm.name} onChange={(e) => setSupplierForm((p) => ({ ...p, name: e.target.value }))} />
          </AdField>
          <AdField label="Contact" htmlFor="sup-contact">
            <input id="sup-contact" value={supplierForm.contactName} onChange={(e) => setSupplierForm((p) => ({ ...p, contactName: e.target.value }))} />
          </AdField>
          <AdField label="Phone" htmlFor="sup-phone">
            <input id="sup-phone" value={supplierForm.phone} onChange={(e) => setSupplierForm((p) => ({ ...p, phone: e.target.value }))} />
          </AdField>
          <AdField label="Email" htmlFor="sup-email">
            <input id="sup-email" value={supplierForm.email} onChange={(e) => setSupplierForm((p) => ({ ...p, email: e.target.value }))} />
          </AdField>
          <AdField label="Payment terms" htmlFor="sup-terms">
            <input
              id="sup-terms"
              value={supplierForm.paymentTerms}
              onChange={(e) => setSupplierForm((p) => ({ ...p, paymentTerms: e.target.value }))}
              placeholder="e.g. Net 30"
            />
          </AdField>
          <AdField label="Items supplied" htmlFor="sup-items">
            <textarea
              id="sup-items"
              rows={2}
              value={supplierForm.itemsSupplied}
              onChange={(e) => setSupplierForm((p) => ({ ...p, itemsSupplied: e.target.value }))}
              placeholder="Coffee beans, milk, sugar…"
            />
          </AdField>
          <AdField label="Address" htmlFor="sup-address">
            <textarea id="sup-address" rows={2} value={supplierForm.address} onChange={(e) => setSupplierForm((p) => ({ ...p, address: e.target.value }))} />
          </AdField>
        </AdFormModal>
      ) : null}

      {purchaseOpen ? (
        <AdFormModal
          title="New purchase"
          onClose={() => setPurchaseOpen(false)}
          onSubmit={(event) => {
            event?.preventDefault?.();
            savePurchase();
          }}
          saving={saving}
          error={errors}
        >
          <AdField label="Supplier" htmlFor="pur-sup">
            <select id="pur-sup" value={purchaseForm.supplierId} onChange={(e) => setPurchaseForm((p) => ({ ...p, supplierId: e.target.value }))}>
              <option value="">Optional</option>
              {suppliers.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </AdField>
          <AdField label="Invoice #" htmlFor="pur-inv">
            <input id="pur-inv" value={purchaseForm.invoiceNumber} onChange={(e) => setPurchaseForm((p) => ({ ...p, invoiceNumber: e.target.value }))} />
          </AdField>
          <AdField label="Date" htmlFor="pur-date">
            <input id="pur-date" type="date" value={purchaseForm.purchaseDate} onChange={(e) => setPurchaseForm((p) => ({ ...p, purchaseDate: e.target.value }))} />
          </AdField>
          <AdField label="Status" htmlFor="pur-status">
            <select
              id="pur-status"
              value={purchaseForm.status || "Draft"}
              onChange={(e) => setPurchaseForm((p) => ({ ...p, status: e.target.value }))}
            >
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Received">Received (stock in now)</option>
            </select>
          </AdField>
          <AdField label="Notes" htmlFor="pur-notes">
            <textarea
              id="pur-notes"
              rows={2}
              value={purchaseForm.notes}
              onChange={(e) => setPurchaseForm((p) => ({ ...p, notes: e.target.value }))}
            />
          </AdField>
          <div className="ad-recipe-ings">
            <strong>Lines</strong>
            {purchaseForm.items.map((row, index) => (
              <div className="ad-recipe-ing-row" key={`p-${index}`}>
                <select
                  value={row.ingredientId}
                  onChange={(e) => {
                    const ing = items.find((item) => String(item.id) === e.target.value);
                    setPurchaseForm((prev) => ({
                      ...prev,
                      items: prev.items.map((line, i) =>
                        i === index
                          ? {
                              ...line,
                              ingredientId: e.target.value,
                              unit: ing?.unit || line.unit,
                            }
                          : line
                      ),
                    }));
                  }}
                >
                  <option value="">Ingredient…</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.001"
                  placeholder="Qty"
                  value={row.quantity}
                  onChange={(e) =>
                    setPurchaseForm((prev) => ({
                      ...prev,
                      items: prev.items.map((line, i) =>
                        i === index ? { ...line, quantity: e.target.value } : line
                      ),
                    }))
                  }
                />
                <select
                  value={row.unit}
                  onChange={(e) =>
                    setPurchaseForm((prev) => ({
                      ...prev,
                      items: prev.items.map((line, i) =>
                        i === index ? { ...line, unit: e.target.value } : line
                      ),
                    }))
                  }
                >
                  {units.map((unit) => (
                    <option key={unit} value={unit}>{unit}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Unit price"
                  value={row.unitPrice}
                  onChange={(e) =>
                    setPurchaseForm((prev) => ({
                      ...prev,
                      items: prev.items.map((line, i) =>
                        i === index ? { ...line, unitPrice: e.target.value } : line
                      ),
                    }))
                  }
                />
              </div>
            ))}
            <button
              type="button"
              className="om-btn om-btn--ghost"
              onClick={() =>
                setPurchaseForm((prev) => ({
                  ...prev,
                  items: [...prev.items, { ingredientId: "", quantity: "", unit: "g", unitPrice: "" }],
                }))
              }
            >
              <PlusIcon /> Add line
            </button>
          </div>
        </AdFormModal>
      ) : null}

      {printPo ? (
        <OmModal
          title={`Purchase Order ${printPo.poNumber || `#${printPo.id}`}`}
          onClose={() => setPrintPo(null)}
          footer={
            <>
              <button type="button" className="om-btn om-btn--ghost" onClick={() => setPrintPo(null)}>
                Close
              </button>
              <button
                type="button"
                className="om-btn om-btn--primary"
                onClick={() => window.print()}
              >
                Print
              </button>
            </>
          }
        >
          <div className="woa-meta">
            <div><span>PO Number</span><strong>{printPo.poNumber || `PO-${printPo.id}`}</strong></div>
            <div><span>Status</span><strong>{printPo.status}</strong></div>
            <div><span>Supplier</span><strong>{printPo.supplierName || "—"}</strong></div>
            <div><span>Date</span><strong>{String(printPo.purchaseDate || "").slice(0, 10)}</strong></div>
            <div><span>Invoice</span><strong>{printPo.invoiceNumber || "—"}</strong></div>
            <div><span>Total</span><strong>{formatMoney(printPo.totalAmount)}</strong></div>
          </div>
          <div className="ad-table-wrap" style={{ marginTop: 14 }}>
            <table className="ad-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Unit</th>
                  <th>Unit price</th>
                  <th>Line total</th>
                </tr>
              </thead>
              <tbody>
                {(printPo.items || []).map((line) => (
                  <tr key={line.id || `${line.ingredientId}-${line.quantity}`}>
                    <td>{line.ingredientName}</td>
                    <td>{line.quantity}</td>
                    <td>{line.unit}</td>
                    <td>{formatMoney(line.unitPrice)}</td>
                    <td>{formatMoney(line.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {printPo.notes ? <p className="ad-muted" style={{ marginTop: 12 }}>Notes: {printPo.notes}</p> : null}
        </OmModal>
      ) : null}

      {confirmAction ? (
        <ConfirmDialog
          title={confirmAction.title}
          message={confirmAction.message}
          confirmLabel={confirmAction.confirmLabel || "Confirm"}
          tone={confirmAction.tone || "danger"}
          busy={saving}
          onCancel={() => setConfirmAction(null)}
          onConfirm={runConfirmAction}
        />
      ) : null}
    </div>
  );
}

export default InventoryManagement;
