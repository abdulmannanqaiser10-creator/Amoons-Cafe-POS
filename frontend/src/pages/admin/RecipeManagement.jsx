import { useCallback, useEffect, useMemo, useState } from "react";

import useResource from "../../components/admin/useResource";
import { adminApi } from "../../api/client";
import { formatMoney } from "../../utils/format";
import {
  AdPanel,
  AdRefresh,
  AdState,
  AdFormModal,
  AdField,
} from "../../components/admin/AdminUi";
import OmModal from "../../components/orders/OmModal";
import ConfirmDialog from "../../components/orders/ConfirmDialog";
import {
  PlusIcon,
  EditIcon,
  TrashIcon,
  SearchIcon,
  EyeIcon,
  CutleryIcon,
  AlertIcon,
  BagIcon,
} from "../../components/Icons";
import "./CafeInventory.css";

const PAGE_SIZE = 5;

function recipeThumb(name = "") {
  const key = String(name).toLowerCase();
  if (key.includes("cappuccino")) return "/products/hot-cappuccino.png";
  if (key.includes("latte")) return "/products/hot-coffee.png";
  if (key.includes("frappe") || key.includes("chocolate")) return "/products/chocolate-frappe.png";
  if (key.includes("burger")) return "/products/cold-coffee.png";
  if (key.includes("cookie")) return "/products/chocolate-frappe.png";
  if (key.includes("tea")) return "/products/hot-tea.png";
  return "/products/hot-coffee.png";
}

const emptyIngredient = () => ({
  ingredientId: "",
  quantity: "",
  unit: "g",
});

function RecipeManagement({ onChanged }) {
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    productId: "",
    name: "",
    notes: "",
    instructions: "",
    isActive: true,
    ingredients: [emptyIngredient()],
  });
  const [errors, setErrors] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuProducts, setMenuProducts] = useState([]);
  const [ingredientsCatalog, setIngredientsCatalog] = useState([]);
  const [dashboard, setDashboard] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchDraft.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const load = useCallback(async () => {
    const [recipes, products, ingredients, dash] = await Promise.all([
      adminApi.recipes.list(query ? { q: query } : undefined),
      adminApi.products.list(),
      adminApi.ingredients.list(),
      adminApi.recipes.dashboard().catch(() => null),
    ]);
    setMenuProducts(products.products || products || []);
    setIngredientsCatalog(ingredients.items || []);
    setDashboard(dash);
    return { recipes: recipes.recipes || [] };
  }, [query]);

  const { data, status, error, reload } = useResource(load);
  const recipes = data?.recipes ?? [];

  const usedProductIds = useMemo(
    () => new Set(recipes.map((row) => Number(row.productId))),
    [recipes]
  );

  const productOptions = useMemo(() => {
    const list = Array.isArray(menuProducts) ? menuProducts : [];
    return list.filter(
      (product) =>
        !usedProductIds.has(Number(product.id)) ||
        Number(product.id) === Number(editing?.productId)
    );
  }, [menuProducts, usedProductIds, editing]);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
    setForm({
      productId: "",
      name: "",
      notes: "",
      instructions: "",
      isActive: true,
      ingredients: [emptyIngredient()],
    });
    setErrors("");
  };

  const openEdit = (recipe) => {
    const lines = (recipe.ingredients || [])
      .filter((ing) => ing.ingredientId)
      .map((ing) => ({
        ingredientId: String(ing.ingredientId),
        quantity: String(ing.quantity),
        unit: ing.unit || "g",
      }));
    setEditing(recipe);
    setFormOpen(true);
    setForm({
      productId: String(recipe.productId),
      name: recipe.name || "",
      notes: recipe.notes || "",
      instructions: recipe.instructions || "",
      isActive: recipe.isActive !== false,
      ingredients: lines.length ? lines : [emptyIngredient()],
    });
    setErrors("");
  };

  const patchIngredient = (index, patch) => {
    setForm((prev) => ({
      ...prev,
      ingredients: prev.ingredients.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      ),
    }));
  };

  const estimatedCost = useMemo(() => {
    return (form.ingredients || []).reduce((sum, row) => {
      const ing = ingredientsCatalog.find(
        (item) => Number(item.id) === Number(row.ingredientId)
      );
      const qty = Number(row.quantity) || 0;
      const price = Number(ing?.purchasePrice) || 0;
      if (!ing) return sum;
      // Approximate: convert recipe unit into storage unit
      let factor = 1;
      const from = String(row.unit || "").toLowerCase();
      const to = String(ing.unit || "").toLowerCase();
      if (from === "kg" && to === "g") factor = 1000;
      else if (from === "g" && to === "kg") factor = 0.001;
      else if ((from === "liter" || from === "l") && to === "ml") factor = 1000;
      else if (from === "ml" && (to === "liter" || to === "l")) factor = 0.001;
      return sum + qty * factor * price;
    }, 0);
  }, [form.ingredients, ingredientsCatalog]);

  const save = async () => {
    setSaving(true);
    setErrors("");
    try {
      const payload = {
        productId: Number(form.productId),
        name: form.name.trim(),
        notes: form.notes.trim(),
        instructions: form.instructions.trim(),
        isActive: form.isActive !== false,
        ingredients: (form.ingredients || [])
          .filter((row) => row.ingredientId && Number(row.quantity) > 0)
          .map((row) => ({
            ingredientId: Number(row.ingredientId),
            quantity: Number(row.quantity),
            unit: row.unit || "g",
          })),
      };
      if (!payload.productId) throw new Error("Select a menu item.");
      if (!payload.name) throw new Error("Recipe name is required.");
      if (!payload.ingredients.length) {
        throw new Error("Add at least one ingredient.");
      }

      if (editing?.id) {
        await adminApi.recipes.update(editing.id, payload);
      } else {
        await adminApi.recipes.create(payload);
      }
      setEditing(null);
      setFormOpen(false);
      await reload();
      if (onChanged) await onChanged();
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not save recipe.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (recipe) => {
    if (!window.confirm(`Delete recipe “${recipe.name}”?`)) return;
    try {
      await adminApi.recipes.remove(recipe.id);
      await reload();
      if (onChanged) await onChanged();
    } catch (problem) {
      setErrors(problem?.response?.data?.message || problem.message || "Could not delete recipe.");
    }
  };

  const filteredRecipes = useMemo(() => {
    return recipes.filter((recipe) => {
      if (statusFilter === "active" && recipe.isActive === false) return false;
      if (statusFilter === "inactive" && recipe.isActive !== false) return false;
      return true;
    });
  }, [recipes, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [query, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecipes.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pagedRecipes = filteredRecipes.slice(
    (pageSafe - 1) * PAGE_SIZE,
    pageSafe * PAGE_SIZE
  );

  const activeCount = recipes.filter((row) => row.isActive !== false).length;
  const inactiveCount = recipes.length - activeCount;
  const totalRecipeCost = recipes.reduce(
    (sum, row) => sum + (Number(row.estimatedCost) || 0),
    0
  );

  const selectedProduct = useMemo(() => {
    return (menuProducts || []).find((row) => String(row.id) === String(form.productId));
  }, [menuProducts, form.productId]);

  const sellingPrice = Number(selectedProduct?.price ?? editing?.productPrice) || 0;
  const profitAmount = sellingPrice - estimatedCost;
  const profitMargin =
    sellingPrice > 0 ? Math.round((profitAmount / sellingPrice) * 10000) / 100 : 0;
  const marginTone =
    profitMargin >= 40 ? "good" : profitMargin >= 20 ? "warn" : "bad";

  const marginClass = (percent) => {
    const value = Number(percent) || 0;
    if (value >= 40) return "crd-margin crd-margin--good";
    if (value >= 20) return "crd-margin crd-margin--warn";
    return "crd-margin crd-margin--bad";
  };

  return (
    <div className="ad-page ad-page--recipes">
      <div className="ad-page-intro">
        <p className="ad-page-intro-copy">
          Create recipes linked to inventory. Completed POS sales deduct ingredients once.
        </p>
        <AdRefresh onClick={reload} busy={status === "loading"} />
      </div>

      <header className="cid-hero">
        <div className="cid-hero-copy">
          <p className="cid-kicker">Amoon&apos;s Cafe</p>
          <h1>Recipes Management</h1>
          <p className="cid-sub">Create • Manage • Optimize</p>
        </div>
        <div className="cid-hero-art" aria-hidden="true">
          <img src="/assets/inventory-hero-coffee.jpg" alt="" />
        </div>
      </header>

      <section className="cid-summary" aria-label="Recipe summary">
        <article className="cid-summary-card cid-summary-card--cream">
          <span className="cid-summary-icon"><CutleryIcon /></span>
          <div>
            <strong>{recipes.length}</strong>
            <span>Total Recipes</span>
            <small>{dashboard?.summary?.totalRecipes ?? recipes.length} in catalog</small>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--peach">
          <span className="cid-summary-icon"><BagIcon /></span>
          <div>
            <strong>{activeCount}</strong>
            <span>Active Recipes</span>
            <small>
              {recipes.length
                ? `${Math.round((activeCount / recipes.length) * 100)}% active`
                : "0% active"}
            </small>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--sky">
          <span className="cid-summary-icon"><AlertIcon /></span>
          <div>
            <strong>{inactiveCount}</strong>
            <span>Inactive Recipes</span>
            <small>
              {recipes.length
                ? `${Math.round((inactiveCount / recipes.length) * 100)}% inactive`
                : "0% inactive"}
            </small>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--cream">
          <span className="cid-summary-icon"><PlusIcon /></span>
          <div>
            <strong>{formatMoney(totalRecipeCost)}</strong>
            <span>Total Recipe Cost</span>
            <small>Sum of ingredient costs</small>
          </div>
        </article>
      </section>

      <div className="crd-toolbar">
        <label className="ad-search">
          <SearchIcon />
          <input
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Search recipes by name or menu item…"
            aria-label="Search recipes"
          />
        </label>
        <select
          className="ad-select"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <button type="button" className="om-btn om-btn--ghost" onClick={() => reload()}>
          Filter
        </button>
        <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
          <PlusIcon className="om-btn-icon" /> Add Recipe
        </button>
      </div>

      <AdPanel title="Recipes Management" sub={`${filteredRecipes.length} recipes`}>
        {status !== "ready" ? (
          <AdState status={status} error={error} onRetry={reload} />
        ) : filteredRecipes.length === 0 ? (
          <div className="ad-empty-state">
            <div className="ad-empty-icon" aria-hidden="true"><PlusIcon /></div>
            <h3>No recipes found</h3>
            <p>Create a recipe linked to a menu item and inventory ingredients.</p>
            <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
              <PlusIcon className="om-btn-icon" /> Add Recipe
            </button>
          </div>
        ) : (
          <>
            <div className="crd-table-wrap">
              <table className="crd-table">
                <thead>
                  <tr>
                    <th>Image</th>
                    <th>Recipe Name</th>
                    <th>Menu Item</th>
                    <th>Ingredients</th>
                    <th>Quantity</th>
                    <th>Unit</th>
                    <th>Preparation</th>
                    <th>Total Cost</th>
                    <th>Selling Price</th>
                    <th>Profit Margin</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRecipes.map((recipe) => {
                    const lines = recipe.ingredients || [];
                    return (
                      <tr key={recipe.id}>
                        <td>
                          <img
                            className="crd-thumb"
                            src={recipeThumb(recipe.name || recipe.productName)}
                            alt=""
                          />
                        </td>
                        <td><strong>{recipe.name}</strong></td>
                        <td>{recipe.productName || "—"}</td>
                        <td>
                          {lines.map((ing) => ing.ingredientName).filter(Boolean).join(", ") || "—"}
                        </td>
                        <td>
                          {lines.map((ing) => ing.quantity).join(", ") || "—"}
                        </td>
                        <td>
                          {lines.map((ing) => ing.unit).join(", ") || "—"}
                        </td>
                        <td>
                          <span className="ad-muted">
                            {(recipe.instructions || "—").slice(0, 48)}
                            {(recipe.instructions || "").length > 48 ? "…" : ""}
                          </span>
                        </td>
                        <td>{formatMoney(recipe.estimatedCost)}</td>
                        <td>{formatMoney(recipe.productPrice)}</td>
                        <td>
                          <span className={marginClass(recipe.marginPercent)}>
                            {recipe.marginPercent ?? 0}%
                          </span>
                        </td>
                        <td>
                          <span className={`ad-badge ad-badge--${recipe.isActive === false ? "gray" : "green"}`}>
                            {recipe.isActive === false ? "Inactive" : "Active"}
                          </span>
                        </td>
                        <td className="ad-row-actions">
                          <button type="button" className="ad-icon-btn" title="View" onClick={() => setViewing(recipe)}>
                            <EyeIcon />
                          </button>
                          <button type="button" className="ad-icon-btn" title="Edit" onClick={() => openEdit(recipe)}>
                            <EditIcon />
                          </button>
                          <button type="button" className="ad-icon-btn" title="Delete" onClick={() => remove(recipe)}>
                            <TrashIcon />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="crd-pager">
              <span>
                Showing {(pageSafe - 1) * PAGE_SIZE + 1} to{" "}
                {Math.min(pageSafe * PAGE_SIZE, filteredRecipes.length)} of{" "}
                {filteredRecipes.length} recipes
              </span>
              <div className="crd-pager-btns">
                <button
                  type="button"
                  disabled={pageSafe <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, index) => index + 1).map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={num === pageSafe ? "is-on" : ""}
                    onClick={() => setPage(num)}
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={pageSafe >= totalPages}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </AdPanel>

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
                  setViewing(null);
                  openEdit(viewing);
                }}
              >
                Edit Recipe
              </button>
            </>
          }
        >
          <div className="woa-meta">
            <div><span>Menu Item</span><strong>{viewing.productName || "—"}</strong></div>
            <div><span>Status</span><strong>{viewing.isActive === false ? "Inactive" : "Active"}</strong></div>
            <div><span>Total Cost</span><strong>{formatMoney(viewing.estimatedCost)}</strong></div>
            <div><span>Selling Price</span><strong>{formatMoney(viewing.productPrice)}</strong></div>
            <div><span>Profit</span><strong>{formatMoney(viewing.estimatedMargin)}</strong></div>
            <div><span>Margin</span><strong>{viewing.marginPercent ?? 0}%</strong></div>
          </div>
          <p style={{ marginTop: 12 }}><strong>Preparation</strong></p>
          <p className="ad-muted">{viewing.instructions || "No instructions added."}</p>
          <div className="ad-table-wrap" style={{ marginTop: 12 }}>
            <table className="ad-table">
              <thead>
                <tr><th>Ingredient</th><th>Qty</th><th>Unit</th></tr>
              </thead>
              <tbody>
                {(viewing.ingredients || []).map((ing, index) => (
                  <tr key={`${ing.ingredientId || ing.ingredientName}-${index}`}>
                    <td>{ing.ingredientName}</td>
                    <td>{ing.quantity}</td>
                    <td>{ing.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </OmModal>
      ) : null}

      {formOpen ? (
        <AdFormModal
          title={editing ? `Edit ${editing.name}` : "New recipe"}
          onClose={() => {
            setEditing(null);
            setFormOpen(false);
            setErrors("");
          }}
          onSubmit={(event) => {
            event?.preventDefault?.();
            save();
          }}
          saving={saving}
          error={errors}
        >
          <div className="ad-form-section">
            <h3 className="ad-form-section-title">Basic information</h3>
            <AdField label="Menu item" htmlFor="recipe-product">
              <select
                id="recipe-product"
                value={form.productId}
                onChange={(event) => {
                  const product = productOptions.find(
                    (row) => String(row.id) === event.target.value
                  );
                  setForm((prev) => ({
                    ...prev,
                    productId: event.target.value,
                    name: prev.name || product?.name || "",
                  }));
                }}
              >
                <option value="">Select product…</option>
                {productOptions.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </AdField>

            <AdField label="Recipe name" htmlFor="recipe-name">
              <input
                id="recipe-name"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              />
            </AdField>

            <label className="ad-check">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, isActive: event.target.checked }))
                }
              />
              Active recipe
            </label>
          </div>

          <div className="ad-form-section">
            <h3 className="ad-form-section-title">Cost & pricing</h3>
            <div className="ad-cost-strip">
              <div>
                <span>Total ingredient cost</span>
                <strong>{formatMoney(estimatedCost)}</strong>
              </div>
              <div>
                <span>Selling price (menu)</span>
                <strong>{formatMoney(sellingPrice)}</strong>
              </div>
              <div>
                <span>Expected profit</span>
                <strong className={`crd-margin crd-margin--${marginTone}`}>
                  {formatMoney(profitAmount)}
                </strong>
              </div>
              <div>
                <span>Profit margin</span>
                <strong className={`crd-margin crd-margin--${marginTone}`}>
                  {profitMargin}%
                </strong>
              </div>
            </div>
          </div>

          <div className="ad-form-section">
            <h3 className="ad-form-section-title">Instructions</h3>
            <AdField label="Preparation instructions" htmlFor="recipe-instructions">
              <textarea
                id="recipe-instructions"
                rows={3}
                value={form.instructions}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, instructions: event.target.value }))
                }
              />
            </AdField>

            <AdField label="Notes" htmlFor="recipe-notes">
              <textarea
                id="recipe-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
              />
            </AdField>
          </div>

          <div className="ad-form-section">
            <div className="ad-recipe-ings-head">
              <h3 className="ad-form-section-title">Ingredients</h3>
              <span>Estimated cost: {formatMoney(estimatedCost)}</span>
            </div>
            <div className="ad-recipe-ings">
            {(form.ingredients || []).map((row, index) => (
              <div className="ad-recipe-ing-row" key={`ing-${index}`}>
                <select
                  value={row.ingredientId}
                  onChange={(event) => {
                    const ing = ingredientsCatalog.find(
                      (item) => String(item.id) === event.target.value
                    );
                    patchIngredient(index, {
                      ingredientId: event.target.value,
                      unit: ing?.unit || row.unit || "g",
                    });
                  }}
                >
                  <option value="">Ingredient…</option>
                  {ingredientsCatalog.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.quantity} {item.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder="Qty"
                  value={row.quantity}
                  onChange={(event) =>
                    patchIngredient(index, { quantity: event.target.value })
                  }
                />
                <select
                  value={row.unit}
                  onChange={(event) =>
                    patchIngredient(index, { unit: event.target.value })
                  }
                >
                  {["kg", "g", "liter", "ml", "pcs"].map((unit) => (
                    <option key={unit} value={unit}>{unit}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ad-icon-btn"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      ingredients: prev.ingredients.filter((_, i) => i !== index),
                    }))
                  }
                  disabled={form.ingredients.length <= 1}
                >
                  <TrashIcon />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="om-btn om-btn--ghost"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  ingredients: [...prev.ingredients, emptyIngredient()],
                }))
              }
            >
              <PlusIcon /> Add ingredient
            </button>
            </div>
          </div>
        </AdFormModal>
      ) : null}
    </div>
  );
}

export default RecipeManagement;
