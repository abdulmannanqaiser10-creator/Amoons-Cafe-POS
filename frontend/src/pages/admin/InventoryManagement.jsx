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
  AlertIcon,
  TrashIcon,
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
  { key: "ingredients", label: "Raw Materials" },
  { key: "stock", label: "Stock" },
  { key: "purchases", label: "Purchases" },
  { key: "suppliers", label: "Suppliers" },
  { key: "alerts", label: "Alerts" },
  { key: "expiry", label: "Expiry" },
  { key: "reports", label: "Reports" },
];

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
  const initialTab = TABS.some((entry) => entry.key === tabParam) ? tabParam : "dashboard";
  const [tab, setTab] = useState(initialTab);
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

  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const next = TABS.some((entry) => entry.key === tabParam) ? tabParam : "dashboard";
    setTab(next);
  }, [tabParam]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchDraft.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const selectTab = (key) => {
    const moduleKey = String(key || "dashboard");
    if (moduleKey === "stock-in") {
      setTab("stock");
      setSearchParams({ tab: "stock", action: "in" }, { replace: true });
      setLevel("");
      return;
    }
    if (moduleKey === "stock-out") {
      setTab("stock");
      setSearchParams({ tab: "stock", action: "out" }, { replace: true });
      setLevel("");
      return;
    }
    if (moduleKey === "adjustment") {
      setTab("stock");
      setSearchParams({ tab: "stock", action: "adjust" }, { replace: true });
      setLevel("");
      return;
    }
    setTab(moduleKey);
    if (moduleKey === "dashboard") {
      setSearchParams({}, { replace: true });
    } else if (moduleKey === "alerts") {
      setLevel("low");
      setSearchParams({ tab: "alerts" }, { replace: true });
    } else {
      setSearchParams({ tab: moduleKey }, { replace: true });
    }
  };

  const openModule = (key) => selectTab(key);

  const load = useCallback(async () => {
    const [dashboard, ingredients, suppliers, purchases, report] = await Promise.all([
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
    ]);

    return {
      dashboard,
      items: ingredients.items || [],
      categories: ingredients.categories || [],
      units: ingredients.units || UNITS,
      reasons: ingredients.reasons || MOVE_REASONS,
      suppliers: suppliers.suppliers || [],
      purchases: purchases.purchases || [],
      report,
    };
  }, [query, level, tab, reportType, dateFrom, dateTo]);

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
  const reasons = data?.reasons || MOVE_REASONS;
  const report = data?.report;
  const expiryItems = items.filter((item) => {
    if (!item.expiryDate) return false;
    const days =
      (new Date(item.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days <= 30;
  });
  const stockAction = searchParams.get("action");

  const sync = async (message) => {
    await reload();
    if (onChanged) await onChanged();
    if (message) {
      setNotice(message);
      setTimeout(() => setNotice(""), 3500);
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
      if (!payload.name) throw new Error("Ingredient name is required.");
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
      reason = adjustForm.reason === "Waste" ? "Waste" : "StockOut";
    } else if (mode === "adjust") {
      reason = "Adjustment";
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

      {notice ? <div className="ad-toast ad-toast--success" role="status">{notice}</div> : null}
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
          />
        )
      ) : null}

      {tab === "expiry" ? (
        <AdPanel title="Expiry Management" sub={`${expiryItems.length} near-expiry or expired items`}>
          {expiryItems.length === 0 ? (
            <div className="ad-empty-state ad-empty-state--compact">
              <div className="ad-empty-icon" aria-hidden="true"><ClockIcon /></div>
              <h3>No upcoming expiries</h3>
              <p>Set expiry dates on raw materials to track them here.</p>
            </div>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th>Ingredient</th>
                    <th>Stock</th>
                    <th>Expiry</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {expiryItems.map((item) => {
                    const days =
                      (new Date(item.expiryDate).getTime() - Date.now()) /
                      (1000 * 60 * 60 * 24);
                    const expired = days < 0;
                    return (
                      <tr key={item.id}>
                        <td data-label="Ingredient"><strong>{item.name}</strong></td>
                        <td data-label="Stock">{item.quantity} {item.unit}</td>
                        <td data-label="Expiry">{String(item.expiryDate).slice(0, 10)}</td>
                        <td data-label="Status">
                          <span className={`ad-badge ad-badge--${expired ? "red" : "amber"}`}>
                            {expired ? "Expired" : "Expiring soon"}
                          </span>
                        </td>
                        <td className="ad-row-actions">
                          <button type="button" className="ad-icon-btn" title="Edit" onClick={() => openEdit(item)}>
                            <EditIcon />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AdPanel>
      ) : null}

      {tab === "ingredients" || tab === "stock" || tab === "alerts" ? (
        <>
          {tab === "ingredients" ? (
            <div className="ad-toolbar">
              <Link className="om-btn om-btn--ghost" to="/admin/recipes">
                Manage recipes →
              </Link>
              <button
                type="button"
                className="om-btn om-btn--ghost"
                onClick={() =>
                  downloadCsv(
                    "ingredients.csv",
                    ["Name", "Category", "SKU", "Stock", "Unit", "Min", "Buy", "Sell", "Supplier", "Level", "Recipes"],
                    items.map((item) => [
                      item.name,
                      item.category,
                      item.sku || "",
                      item.quantity,
                      item.unit,
                      item.minStock,
                      item.purchasePrice,
                      item.sellingPrice,
                      item.supplierName || "",
                      item.level,
                      item.recipeCount || 0,
                    ])
                  )
                }
              >
                Export CSV
              </button>
            </div>
          ) : null}
          {tab === "stock" && (stockAction === "in" || stockAction === "out" || stockAction === "adjust") ? (
            <p className="ad-page-intro-copy inv-flow-hint">
              {stockAction === "in"
                ? "Stock In — choose an ingredient and record received quantity, invoice, and expiry."
                : stockAction === "out"
                  ? "Stock Out — record usage or wastage with a reason."
                  : "Stock Adjustment — correct damaged, expired, or missing stock."}
            </p>
          ) : null}
          <AdPanel
            title={
              tab === "alerts"
                ? `Low / out of stock (${lowItems.length})`
                : tab === "stock"
                  ? stockAction === "in"
                    ? "Stock In"
                    : stockAction === "out"
                      ? "Stock Out"
                      : stockAction === "adjust"
                        ? "Stock Adjustment"
                        : "Stock management"
                  : "Raw Materials / Ingredients"
            }
            sub={`${(tab === "alerts" ? lowItems : items).length} shown`}
            actions={
              <div className="ad-toolbar ad-toolbar--inline">
                <label className="ad-search">
                  <SearchIcon />
                  <input
                    value={searchDraft}
                    onChange={(event) => setSearchDraft(event.target.value)}
                    placeholder="Search ingredients…"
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
                <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
                  <PlusIcon className="om-btn-icon" /> Add ingredient
                </button>
              </div>
            }
          >
            {(tab === "alerts" ? lowItems : items).length === 0 ? (
              <div className="ad-empty-state ad-empty-state--compact">
                <div className="ad-empty-icon" aria-hidden="true"><BagIcon /></div>
                <h3>No ingredients match</h3>
                <p>Try another search, clear filters, or add a new ingredient.</p>
                <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
                  <PlusIcon className="om-btn-icon" /> Add ingredient
                </button>
              </div>
            ) : (
              <div className="ad-table-wrap">
                <table className="ad-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Category</th>
                      <th>SKU</th>
                      <th>Stock</th>
                      <th>Min</th>
                      <th>Buy</th>
                      <th>Sell</th>
                      <th>Supplier</th>
                      {tab === "ingredients" ? <th>Recipes</th> : null}
                      <th>Level</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(tab === "alerts" ? lowItems : items).map((item) => (
                      <tr key={item.id}>
                        <td data-label="Name"><strong>{item.name}</strong></td>
                        <td data-label="Category">{item.category}</td>
                        <td data-label="SKU">{item.sku || "—"}</td>
                        <td data-label="Stock">{item.quantity} {item.unit}</td>
                        <td data-label="Min">{item.minStock}</td>
                        <td data-label="Buy">{formatMoney(item.purchasePrice)}</td>
                        <td data-label="Sell">{formatMoney(item.sellingPrice)}</td>
                        <td data-label="Supplier">{item.supplierName || "—"}</td>
                        {tab === "ingredients" ? (
                          <td data-label="Recipes">
                            {item.recipeCount > 0 ? (
                              <Link className="ad-panel-link" to="/admin/recipes">
                                {item.recipeCount} linked
                              </Link>
                            ) : (
                              <span className="ad-muted">—</span>
                            )}
                          </td>
                        ) : null}
                        <td data-label="Level">
                          <span className={`ad-badge ad-badge--${item.level === "Out" ? "red" : item.level === "Low" ? "amber" : "green"}`}>
                            {item.level}
                          </span>
                        </td>
                        <td className="ad-row-actions">
                          <button
                            type="button"
                            className="ad-icon-btn"
                            title={
                              stockAction === "in"
                                ? "Stock in"
                                : stockAction === "out"
                                  ? "Stock out"
                                  : "Adjust stock"
                            }
                            onClick={() => openAdjust(item)}
                          >
                            <BagIcon />
                          </button>
                          <button type="button" className="ad-icon-btn" title="History" onClick={() => openHistory(item)}>
                            <ClockIcon />
                          </button>
                          <button type="button" className="ad-icon-btn" title="Edit" onClick={() => openEdit(item)}>
                            <EditIcon />
                          </button>
                          <button type="button" className="ad-icon-btn" title="Delete" onClick={() => removeIngredient(item)}>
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
          sub="Filter by type and date, then export CSV"
          actions={
            <button type="button" className="om-btn om-btn--ghost" onClick={exportCsv}>
              Export CSV
            </button>
          }
        >
          <div className="ad-toolbar">
            <select value={reportType} onChange={(event) => setReportType(event.target.value)}>
              <option value="current">Current inventory</option>
              <option value="low">Low stock</option>
              <option value="movements">Stock movements</option>
              <option value="consumption">Ingredient consumption</option>
              <option value="wastage">Wastage</option>
              <option value="valuation">Inventory valuation</option>
            </select>
            <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
            <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
            <AdRefresh onClick={reload} />
          </div>
          {reportType === "valuation" && report?.total != null ? (
            <p className="ad-panel-sub">Total value: {formatMoney(report.total)}</p>
          ) : null}
          {!report?.rows?.length ? (
            <p className="ad-blank">No rows for this report.</p>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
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
          )}
        </AdPanel>
      ) : null}

      {formOpen ? (
        <AdFormModal
          title={editing ? `Edit ${editing.name}` : "Add ingredient"}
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
            <AdField label="Opening stock" htmlFor="ing-qty">
              <input id="ing-qty" type="number" step="0.001" value={form.quantity} onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))} />
            </AdField>
          ) : null}
          <AdField label="Minimum stock" htmlFor="ing-min">
            <input id="ing-min" type="number" step="0.001" value={form.minStock} onChange={(e) => setForm((p) => ({ ...p, minStock: e.target.value }))} />
          </AdField>
          <AdField label="Purchase price" htmlFor="ing-price">
            <input id="ing-price" type="number" step="0.01" value={form.purchasePrice} onChange={(e) => setForm((p) => ({ ...p, purchasePrice: e.target.value }))} />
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
        </AdFormModal>
      ) : null}

      {adjusting ? (
        <AdFormModal
          title={
            stockAction === "in"
              ? `Stock In · ${adjusting.name}`
              : stockAction === "out"
                ? `Stock Out · ${adjusting.name}`
                : stockAction === "adjust"
                  ? `Adjustment · ${adjusting.name}`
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
                <option value="Return">Return</option>
              </select>
            </AdField>
          ) : null}
          {stockAction === "adjust" || !stockAction ? (
            <AdField label="Reason" htmlFor="adj-reason">
              <select
                id="adj-reason"
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))}
              >
                {reasons.map((reason) => (
                  <option key={reason} value={reason}>{reason}</option>
                ))}
              </select>
            </AdField>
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
