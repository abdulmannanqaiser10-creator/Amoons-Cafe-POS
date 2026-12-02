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
  AdSwitch,
  useNotice,
  AdToast,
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
  ClockIcon,
} from "../../components/Icons";
import "./CafeInventory.css";

const PAGE_SIZE = 6;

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

function recipeImage(recipe) {
  const url = String(recipe?.imageUrl || "").trim();
  if (url) return url;
  return recipeThumb(recipe?.name || recipe?.productName);
}

function formatPrep(minutes) {
  if (minutes == null || minutes === "") return "—";
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "—";
  if (value < 60) return `${value} min`;
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

const emptyIngredient = () => ({
  ingredientId: "",
  quantity: "",
  unit: "g",
});

const emptyForm = () => ({
  productId: "",
  name: "",
  category: "",
  notes: "",
  instructions: "",
  isActive: true,
  sellingPrice: "",
  prepTimeMinutes: "",
  servings: "1",
  imageUrl: "",
  ingredients: [emptyIngredient()],
});

const RECIPE_UNITS = ["g", "ml", "pcs", "kg", "liter"];

function unitConversionFactor(fromUnit, toUnit) {
  const from = String(fromUnit || "").toLowerCase();
  const to = String(toUnit || "").toLowerCase();
  if (from === "kg" && to === "g") return 1000;
  if (from === "g" && to === "kg") return 0.001;
  if ((from === "liter" || from === "l") && to === "ml") return 1000;
  if (from === "ml" && (to === "liter" || to === "l")) return 0.001;
  return 1;
}

function ingredientLineCost(row, catalog) {
  const ing = (catalog || []).find(
    (item) => Number(item.id) === Number(row.ingredientId)
  );
  const qty = Number(row.quantity) || 0;
  const price = Number(ing?.purchasePrice) || 0;
  if (!ing || qty <= 0) return 0;
  const factor = unitConversionFactor(row.unit, ing.unit);
  return qty * factor * price;
}

function recipeIngredientCount(recipe) {
  return (recipe?.ingredients || []).filter((row) => row.ingredientId).length;
}

function RecipeManagement({ onChanged }) {
  const { notice, notify } = useNotice();
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [layout, setLayout] = useState("grid");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [errors, setErrors] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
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

  const closeForm = () => {
    setEditing(null);
    setFormOpen(false);
    setErrors("");
    setFieldErrors({});
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
    setForm(emptyForm());
    setErrors("");
    setFieldErrors({});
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
      category: recipe.category || "",
      notes: recipe.notes || "",
      instructions: recipe.instructions || "",
      isActive: recipe.isActive !== false,
      sellingPrice:
        recipe.sellingPriceOverride != null
          ? String(recipe.sellingPriceOverride)
          : "",
      prepTimeMinutes:
        recipe.prepTimeMinutes != null ? String(recipe.prepTimeMinutes) : "",
      servings: String(recipe.servings ?? 1),
      imageUrl: recipe.imageUrl || "",
      ingredients: lines.length ? lines : [emptyIngredient()],
    });
    setErrors("");
    setFieldErrors({});
  };

  const patchIngredient = (index, patch) => {
    setForm((prev) => ({
      ...prev,
      ingredients: prev.ingredients.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      ),
    }));
  };

  const uploadImage = (event) => {
    const [file] = event.target.files ?? [];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      setErrors("Choose a PNG, JPEG, WebP, or GIF image.");
      event.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setErrors("Images must be smaller than 2 MB.");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setForm((prev) => ({ ...prev, imageUrl: reader.result }));
        setErrors("");
      }
    };
    reader.onerror = () => setErrors("The selected image could not be read.");
    reader.readAsDataURL(file);
  };

  const estimatedCost = useMemo(
    () =>
      (form.ingredients || []).reduce(
        (sum, row) => sum + ingredientLineCost(row, ingredientsCatalog),
        0
      ),
    [form.ingredients, ingredientsCatalog]
  );

  const costPerServing = useMemo(() => {
    const servings = Number(form.servings) || 1;
    return servings > 0 ? estimatedCost / servings : estimatedCost;
  }, [estimatedCost, form.servings]);

  const validateForm = () => {
    const next = {};
    if (!form.name.trim()) next.name = "Recipe name is required.";
    if (!form.productId) next.productId = "Select a menu item.";
    const validLines = (form.ingredients || []).filter(
      (row) => row.ingredientId && Number(row.quantity) > 0
    );
    if (!validLines.length) {
      next.ingredients = "Add at least one ingredient with a quantity.";
    }
    const seen = new Set();
    for (const row of validLines) {
      const key = String(row.ingredientId);
      if (seen.has(key)) {
        next.ingredients = "Each inventory ingredient can only appear once.";
        break;
      }
      seen.add(key);
    }
    const servings = form.servings === "" ? 1 : Number(form.servings);
    if (!Number.isFinite(servings) || servings < 1) {
      next.servings = "Servings must be at least 1.";
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const save = async () => {
    setErrors("");
    if (!validateForm()) {
      notify("error", "Fix the highlighted fields.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        productId: Number(form.productId),
        name: form.name.trim(),
        category: form.category.trim(),
        notes: form.notes.trim(),
        instructions: form.instructions.trim(),
        isActive: form.isActive !== false,
        sellingPrice:
          form.sellingPrice === "" ? null : Number(form.sellingPrice),
        prepTimeMinutes:
          form.prepTimeMinutes === "" ? null : Number(form.prepTimeMinutes),
        servings: form.servings === "" ? 1 : Number(form.servings),
        imageUrl: form.imageUrl.trim(),
        ingredients: (form.ingredients || [])
          .filter((row) => row.ingredientId && Number(row.quantity) > 0)
          .map((row) => ({
            ingredientId: Number(row.ingredientId),
            quantity: Number(row.quantity),
            unit: row.unit || "g",
          })),
      };
      if (editing?.id) {
        await adminApi.recipes.update(editing.id, payload);
        notify("success", "Recipe updated.");
      } else {
        await adminApi.recipes.create(payload);
        notify("success", "Recipe created.");
      }
      closeForm();
      await reload();
      if (onChanged) await onChanged();
    } catch (problem) {
      const message =
        problem?.response?.data?.message ||
        problem.message ||
        "Could not save recipe.";
      setErrors(message);
      notify("error", message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (recipe) => {
    setDeleting(true);
    try {
      await adminApi.recipes.remove(recipe.id);
      setDeleteTarget(null);
      notify("success", "Recipe deleted.");
      await reload();
      if (onChanged) await onChanged();
    } catch (problem) {
      const message =
        problem?.response?.data?.message ||
        problem.message ||
        "Could not delete recipe.";
      notify("error", message);
    } finally {
      setDeleting(false);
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

  const sellingPrice =
    form.sellingPrice !== "" && form.sellingPrice != null
      ? Number(form.sellingPrice) || 0
      : Number(selectedProduct?.price ?? editing?.productPrice) || 0;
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

  const renderPager = () => (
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
  );

  return (
    <div className="ad-page ad-page--recipes">
      <AdToast notice={notice} />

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
        <div className="rcp-view-toggle" role="group" aria-label="Layout">
          <button
            type="button"
            className={layout === "grid" ? "is-on" : ""}
            onClick={() => setLayout("grid")}
          >
            Cards
          </button>
          <button
            type="button"
            className={layout === "list" ? "is-on" : ""}
            onClick={() => setLayout("list")}
          >
            List
          </button>
        </div>
        <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
          <PlusIcon className="om-btn-icon" /> Add Recipe
        </button>
      </div>

      <AdPanel title="Recipes" sub={`${filteredRecipes.length} recipes`}>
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
        ) : layout === "grid" ? (
          <>
            <div className="rcp-grid">
              {pagedRecipes.map((recipe) => (
                <article key={recipe.id} className="rcp-card">
                  <div className="rcp-card-media">
                    <img src={recipeImage(recipe)} alt="" loading="lazy" />
                    <span
                      className={`rcp-card-status ad-badge ad-badge--${
                        recipe.isActive === false ? "gray" : "green"
                      }`}
                    >
                      {recipe.isActive === false ? "Inactive" : "Active"}
                    </span>
                  </div>
                  <div className="rcp-card-body">
                    <div className="rcp-card-head">
                      <h3>{recipe.name}</h3>
                      {recipe.category ? (
                        <span className="rcp-chip">{recipe.category}</span>
                      ) : null}
                    </div>
                    <p className="rcp-card-menu">{recipe.productName || "—"}</p>
                    <dl className="rcp-card-meta">
                      <div>
                        <dt>Ingredients</dt>
                        <dd>{recipeIngredientCount(recipe)}</dd>
                      </div>
                      <div>
                        <dt><ClockIcon /></dt>
                        <dd>{formatPrep(recipe.prepTimeMinutes)}</dd>
                      </div>
                      <div>
                        <dt>Servings</dt>
                        <dd>{recipe.servings ?? 1}</dd>
                      </div>
                    </dl>
                    <div className="rcp-card-stats">
                      <div>
                        <span>Cost</span>
                        <strong>{formatMoney(recipe.estimatedCost)}</strong>
                      </div>
                      <div>
                        <span>Price</span>
                        <strong>{formatMoney(recipe.productPrice)}</strong>
                      </div>
                      <div>
                        <span>Margin</span>
                        <strong className={marginClass(recipe.marginPercent)}>
                          {recipe.marginPercent ?? 0}%
                        </strong>
                      </div>
                    </div>
                    <div className="rcp-card-actions ad-row-actions">
                      <button
                        type="button"
                        className="ad-icon-btn"
                        title="View"
                        onClick={() => setViewing(recipe)}
                      >
                        <EyeIcon size={18} />
                      </button>
                      <button
                        type="button"
                        className="ad-icon-btn"
                        title="Edit"
                        onClick={() => openEdit(recipe)}
                      >
                        <EditIcon size={18} />
                      </button>
                      <button
                        type="button"
                        className="ad-icon-btn"
                        title="Delete"
                        onClick={() => setDeleteTarget(recipe)}
                      >
                        <TrashIcon size={18} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
            {renderPager()}
          </>
        ) : (
          <>
            <div className="crd-table-wrap">
              <table className="crd-table crd-table--compact">
                <thead>
                  <tr>
                    <th>Recipe</th>
                    <th>Menu item</th>
                    <th>Ingredients</th>
                    <th>Cost</th>
                    <th>Price</th>
                    <th>Margin</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRecipes.map((recipe) => (
                    <tr key={recipe.id}>
                      <td>
                        <div className="rcp-list-cell">
                          <img
                            className="crd-thumb"
                            src={recipeImage(recipe)}
                            alt=""
                          />
                          <div>
                            <strong>{recipe.name}</strong>
                            {recipe.category ? (
                              <small className="ad-muted">{recipe.category}</small>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td>{recipe.productName || "—"}</td>
                      <td>{recipeIngredientCount(recipe)}</td>
                      <td>{formatMoney(recipe.estimatedCost)}</td>
                      <td>{formatMoney(recipe.productPrice)}</td>
                      <td>
                        <span className={marginClass(recipe.marginPercent)}>
                          {recipe.marginPercent ?? 0}%
                        </span>
                      </td>
                      <td>
                        <span
                          className={`ad-badge ad-badge--${
                            recipe.isActive === false ? "gray" : "green"
                          }`}
                        >
                          {recipe.isActive === false ? "Inactive" : "Active"}
                        </span>
                      </td>
                      <td className="ad-row-actions">
                        <button
                          type="button"
                          className="ad-icon-btn"
                          title="View"
                          onClick={() => setViewing(recipe)}
                        >
                          <EyeIcon size={18} />
                        </button>
                        <button
                          type="button"
                          className="ad-icon-btn"
                          title="Edit"
                          onClick={() => openEdit(recipe)}
                        >
                          <EditIcon size={18} />
                        </button>
                        <button
                          type="button"
                          className="ad-icon-btn"
                          title="Delete"
                          onClick={() => setDeleteTarget(recipe)}
                        >
                          <TrashIcon size={18} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {renderPager()}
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
                  const recipe = viewing;
                  setViewing(null);
                  openEdit(recipe);
                }}
              >
                Edit Recipe
              </button>
            </>
          }
        >
          <div className="rcp-detail-hero">
            <img src={recipeImage(viewing)} alt="" />
          </div>
          <div className="woa-meta rcp-detail-meta">
            <div><span>Menu item</span><strong>{viewing.productName || "—"}</strong></div>
            <div><span>Category</span><strong>{viewing.category || "—"}</strong></div>
            <div><span>Status</span><strong>{viewing.isActive === false ? "Inactive" : "Active"}</strong></div>
            <div><span>Prep time</span><strong>{formatPrep(viewing.prepTimeMinutes)}</strong></div>
            <div><span>Servings</span><strong>{viewing.servings ?? 1}</strong></div>
            <div><span>Ingredient cost</span><strong>{formatMoney(viewing.estimatedCost)}</strong></div>
            <div>
              <span>Cost / serving</span>
              <strong>
                {formatMoney(
                  (Number(viewing.servings) || 1) > 0
                    ? (Number(viewing.estimatedCost) || 0) / (Number(viewing.servings) || 1)
                    : viewing.estimatedCost
                )}
              </strong>
            </div>
            <div><span>Selling price</span><strong>{formatMoney(viewing.productPrice)}</strong></div>
            <div><span>Profit</span><strong>{formatMoney(viewing.estimatedMargin)}</strong></div>
            <div><span>Margin</span><strong>{viewing.marginPercent ?? 0}%</strong></div>
          </div>
          <p style={{ marginTop: 12 }}><strong>Preparation steps</strong></p>
          <p className="ad-muted">{viewing.instructions || "No instructions added."}</p>
          {viewing.notes ? (
            <>
              <p style={{ marginTop: 12 }}><strong>Notes</strong></p>
              <p className="ad-muted">{viewing.notes}</p>
            </>
          ) : null}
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
          onClose={closeForm}
          onSubmit={save}
          saving={saving}
          error={errors}
          size="lg"
        >
          <div className="rcp-form-grid">
            <section className="rcp-form-panel ad-form-section">
              <h3 className="ad-form-section-title">Basic recipe information</h3>
              <AdField
                label="Recipe name"
                htmlFor="recipe-name"
                hint="Required. Shown on recipe cards and reports."
                error={fieldErrors.name}
              >
                <input
                  id="recipe-name"
                  required
                  value={form.name}
                  onChange={(event) => {
                    setFieldErrors((prev) => ({ ...prev, name: undefined }));
                    setForm((prev) => ({ ...prev, name: event.target.value }));
                  }}
                />
              </AdField>

              <AdField
                label="Menu item"
                htmlFor="recipe-product"
                hint="Links this recipe to a POS menu product for stock deduction."
                error={fieldErrors.productId}
              >
                <select
                  id="recipe-product"
                  value={form.productId}
                  onChange={(event) => {
                    setFieldErrors((prev) => ({ ...prev, productId: undefined }));
                    const product = productOptions.find(
                      (row) => String(row.id) === event.target.value
                    );
                    setForm((prev) => ({
                      ...prev,
                      productId: event.target.value,
                      name: prev.name || product?.name || "",
                      category: prev.category || product?.category || "",
                      sellingPrice:
                        prev.sellingPrice === "" && product?.price != null
                          ? String(product.price)
                          : prev.sellingPrice,
                    }));
                  }}
                >
                  <option value="">Select menu item…</option>
                  {productOptions.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </select>
              </AdField>

              <AdField label="Category" htmlFor="recipe-category" hint="Optional grouping label.">
                <input
                  id="recipe-category"
                  placeholder="e.g. Coffee, Burgers…"
                  value={form.category}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, category: event.target.value }))
                  }
                />
              </AdField>

              <AdSwitch
                label="Active recipe"
                help={form.isActive ? "Stock deducts when orders complete" : "Inactive — no stock deductions"}
                checked={form.isActive}
                onChange={(active) =>
                  setForm((prev) => ({ ...prev, isActive: active }))
                }
              />

              <div className="rcp-form-row">
                <AdField label="Prep time (min)" htmlFor="recipe-prep">
                  <input
                    id="recipe-prep"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 15"
                    value={form.prepTimeMinutes}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, prepTimeMinutes: event.target.value }))
                    }
                  />
                </AdField>
                <AdField
                  label="Servings"
                  htmlFor="recipe-servings"
                  hint="Used for cost per serving."
                  error={fieldErrors.servings}
                >
                  <input
                    id="recipe-servings"
                    type="number"
                    min="1"
                    step="1"
                    value={form.servings}
                    onChange={(event) => {
                      setFieldErrors((prev) => ({ ...prev, servings: undefined }));
                      setForm((prev) => ({ ...prev, servings: event.target.value }));
                    }}
                  />
                </AdField>
              </div>

              <AdField label="Recipe image" htmlFor="recipe-image-file" hint="PNG/JPEG/WebP/GIF, max 2 MB.">
                <input
                  id="recipe-image-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={uploadImage}
                />
              </AdField>
              {form.imageUrl ? (
                <div className="rcp-form-preview">
                  <img src={form.imageUrl} alt="" />
                  <button
                    type="button"
                    className="om-btn om-btn--ghost"
                    onClick={() => setForm((prev) => ({ ...prev, imageUrl: "" }))}
                  >
                    Remove image
                  </button>
                </div>
              ) : null}
            </section>

            <section className="rcp-form-panel ad-form-section">
              <h3 className="ad-form-section-title">Costing</h3>
              <AdField
                label="Total recipe cost"
                htmlFor="recipe-total-cost"
                hint="Auto-calculated from live inventory unit costs."
              >
                <input
                  id="recipe-total-cost"
                  readOnly
                  value={formatMoney(estimatedCost)}
                />
              </AdField>
              <AdField
                label="Cost per serving"
                htmlFor="recipe-cost-serving"
                hint="Total cost ÷ servings."
              >
                <input
                  id="recipe-cost-serving"
                  readOnly
                  value={formatMoney(costPerServing)}
                />
              </AdField>
              <AdField
                label="Selling price"
                htmlFor="recipe-selling"
                hint="Leave blank to use the linked menu item price."
              >
                <input
                  id="recipe-selling"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={
                    selectedProduct?.price != null ? String(selectedProduct.price) : ""
                  }
                  value={form.sellingPrice}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, sellingPrice: event.target.value }))
                  }
                />
              </AdField>
              <div className="ad-cost-strip rcp-cost-strip">
                <div>
                  <span>Selling price</span>
                  <strong>{formatMoney(sellingPrice)}</strong>
                </div>
                <div>
                  <span>Profit</span>
                  <strong className={`crd-margin crd-margin--${marginTone}`}>
                    {formatMoney(profitAmount)}
                  </strong>
                </div>
                <div>
                  <span>Margin</span>
                  <strong className={`crd-margin crd-margin--${marginTone}`}>
                    {profitMargin}%
                  </strong>
                </div>
              </div>
            </section>

            <section className="rcp-form-panel rcp-form-grid__full ad-form-section">
              <div className="ad-recipe-ings-head">
                <h3 className="ad-form-section-title">Ingredients selection</h3>
                <span className="rcp-form-cost-pill">
                  Total: {formatMoney(estimatedCost)}
                </span>
              </div>
              <p className="rcp-form-help">
                Pick ingredients from inventory. Quantities convert automatically (kg↔g, litre↔ml) for costing.
              </p>
              {fieldErrors.ingredients ? (
                <p className="om-error">{fieldErrors.ingredients}</p>
              ) : null}
              <div className="rcp-ing-grid">
                <div className="rcp-ing-head" aria-hidden="true">
                  <span>Ingredient</span>
                  <span>Qty</span>
                  <span>Unit</span>
                  <span>Line cost</span>
                  <span />
                </div>
                {(form.ingredients || []).map((row, index) => (
                  <div className="rcp-ing-row" key={`ing-${index}`}>
                    <select
                      aria-label={`Ingredient ${index + 1}`}
                      value={row.ingredientId}
                      onChange={(event) => {
                        setFieldErrors((prev) => ({ ...prev, ingredients: undefined }));
                        const ing = ingredientsCatalog.find(
                          (item) => String(item.id) === event.target.value
                        );
                        patchIngredient(index, {
                          ingredientId: event.target.value,
                          unit: ing?.unit || row.unit || "g",
                        });
                      }}
                    >
                      <option value="">From inventory…</option>
                      {ingredientsCatalog
                        .filter((item) => {
                          const selectedElsewhere = (form.ingredients || []).some(
                            (other, otherIndex) =>
                              otherIndex !== index &&
                              String(other.ingredientId) === String(item.id)
                          );
                          return (
                            !selectedElsewhere ||
                            String(item.id) === String(row.ingredientId)
                          );
                        })
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} · {formatMoney(item.purchasePrice)}/{item.unit} · stock {item.quantity}
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder="Qty"
                      aria-label={`Quantity ${index + 1}`}
                      value={row.quantity}
                      onChange={(event) => {
                        setFieldErrors((prev) => ({ ...prev, ingredients: undefined }));
                        patchIngredient(index, { quantity: event.target.value });
                      }}
                    />
                    <select
                      aria-label={`Unit ${index + 1}`}
                      value={row.unit}
                      onChange={(event) =>
                        patchIngredient(index, { unit: event.target.value })
                      }
                    >
                      {RECIPE_UNITS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                    <span className="rcp-ing-line-cost">
                      {formatMoney(ingredientLineCost(row, ingredientsCatalog))}
                    </span>
                    <button
                      type="button"
                      className="ad-icon-btn"
                      title="Remove ingredient"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          ingredients: prev.ingredients.filter((_, i) => i !== index),
                        }))
                      }
                      disabled={form.ingredients.length <= 1}
                    >
                      <TrashIcon size={18} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="om-btn om-btn--ghost rcp-add-ing"
                  onClick={() => {
                    setFieldErrors((prev) => ({ ...prev, ingredients: undefined }));
                    setForm((prev) => ({
                      ...prev,
                      ingredients: [...prev.ingredients, emptyIngredient()],
                    }));
                  }}
                >
                  <PlusIcon size={18} /> Add ingredient
                </button>
              </div>
            </section>

            <section className="rcp-form-panel rcp-form-grid__full ad-form-section">
              <h3 className="ad-form-section-title">Preparation instructions</h3>
              <AdField
                label="Steps"
                htmlFor="recipe-instructions"
                hint="Write clear step-by-step preparation notes."
              >
                <textarea
                  id="recipe-instructions"
                  rows={5}
                  placeholder="1. …&#10;2. …"
                  value={form.instructions}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, instructions: event.target.value }))
                  }
                />
              </AdField>
              <AdField label="Description / notes (optional)" htmlFor="recipe-notes">
                <textarea
                  id="recipe-notes"
                  rows={2}
                  placeholder="Internal notes for kitchen staff…"
                  value={form.notes}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, notes: event.target.value }))
                  }
                />
              </AdField>
            </section>
          </div>
        </AdFormModal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete “${deleteTarget.name}”?`}
          message="This permanently removes the recipe. The menu item stays on the till but will no longer deduct inventory ingredients."
          confirmLabel="Delete recipe"
          cancelLabel="Keep recipe"
          busy={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => remove(deleteTarget)}
        />
      ) : null}
    </div>
  );
}

export default RecipeManagement;