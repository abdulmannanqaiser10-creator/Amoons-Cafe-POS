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
import { PlusIcon, EditIcon, TrashIcon, SearchIcon } from "../../components/Icons";

const emptyIngredient = () => ({
  ingredientId: "",
  quantity: "",
  unit: "g",
});

function RecipeManagement({ onChanged }) {
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null);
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

  const summary = dashboard?.summary || {
    totalRecipes: recipes.length,
    activeRecipes: recipes.filter((r) => r.isActive !== false).length,
    ingredientsUsed: 0,
  };

  const avgCost = useMemo(() => {
    if (!recipes.length) return 0;
    const total = recipes.reduce((sum, row) => sum + (Number(row.estimatedCost) || 0), 0);
    return total / recipes.length;
  }, [recipes]);

  const recentRecipes = useMemo(() => {
    return [...recipes]
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
      .slice(0, 3);
  }, [recipes]);

  return (
    <div className="ad-page ad-page--recipes">
      <div className="ad-page-intro">
        <p className="ad-page-intro-copy">
          Link menu items to ingredients. Completed orders deduct stock once automatically.
        </p>
        <AdRefresh onClick={reload} busy={status === "loading"} />
      </div>

      <section className="ad-stat-grid" aria-label="Recipe summary">
        <article className="ad-stat ad-stat--brand">
          <span className="ad-stat-icon" aria-hidden="true"><PlusIcon /></span>
          <div>
            <span className="ad-stat-label">Total recipes</span>
            <strong className="ad-stat-value">{summary.totalRecipes}</strong>
          </div>
        </article>
        <article className="ad-stat ad-stat--sky">
          <span className="ad-stat-icon" aria-hidden="true"><EditIcon /></span>
          <div>
            <span className="ad-stat-label">Active recipes</span>
            <strong className="ad-stat-value">{summary.activeRecipes}</strong>
          </div>
        </article>
        <article className="ad-stat ad-stat--sky">
          <span className="ad-stat-icon" aria-hidden="true"><SearchIcon /></span>
          <div>
            <span className="ad-stat-label">Ingredients used</span>
            <strong className="ad-stat-value">{summary.ingredientsUsed}</strong>
          </div>
        </article>
        <article className="ad-stat ad-stat--brand">
          <span className="ad-stat-icon" aria-hidden="true"><PlusIcon /></span>
          <div>
            <span className="ad-stat-label">Avg recipe cost</span>
            <strong className="ad-stat-value">{formatMoney(avgCost)}</strong>
          </div>
        </article>
      </section>

      {recentRecipes.length > 0 ? (
        <AdPanel title="Recently updated" sub="Latest recipe changes">
          <div className="ad-recipe-cards">
            {recentRecipes.map((recipe) => (
              <article key={`recent-${recipe.id}`} className="ad-recipe-card">
                <div className="ad-recipe-card-thumb" aria-hidden="true">
                  {(recipe.name || "R").slice(0, 1).toUpperCase()}
                </div>
                <div className="ad-recipe-card-body">
                  <strong>{recipe.name}</strong>
                  <span>{recipe.productName} · {recipe.category}</span>
                  <span>{formatMoney(recipe.estimatedCost)} cost · {recipe.marginPercent ?? 0}% margin</span>
                </div>
                <button type="button" className="om-btn om-btn--ghost" onClick={() => openEdit(recipe)}>
                  Edit
                </button>
              </article>
            ))}
          </div>
        </AdPanel>
      ) : null}

      <AdPanel
        title="All recipes"
        sub={recipes.length ? `${recipes.length} linked menu items` : "Build your first recipe"}
        actions={
          <div className="ad-toolbar ad-toolbar--inline">
            <label className="ad-search">
              <SearchIcon />
              <input
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Search recipes…"
                aria-label="Search recipes"
              />
            </label>
            <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
              <PlusIcon className="om-btn-icon" /> Add recipe
            </button>
          </div>
        }
      >
        {status !== "ready" ? (
          <AdState status={status} error={error} onRetry={reload} />
        ) : recipes.length === 0 ? (
          <div className="ad-empty-state">
            <div className="ad-empty-icon" aria-hidden="true"><PlusIcon /></div>
            <h3>No recipes yet</h3>
            <p>
              Create a recipe for a menu item to calculate food cost and deduct ingredients when
              orders are completed.
            </p>
            <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
              <PlusIcon className="om-btn-icon" /> Create first recipe
            </button>
          </div>
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table ad-table--recipes">
              <thead>
                <tr>
                  <th>Recipe</th>
                  <th>Category</th>
                  <th>Ingredients</th>
                  <th>Cost / serving</th>
                  <th>Sell price</th>
                  <th>Profit</th>
                  <th>Margin</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {recipes.map((recipe) => (
                  <tr key={recipe.id}>
                    <td data-label="Recipe">
                      <div className="ad-recipe-cell">
                        <span className="ad-recipe-avatar" aria-hidden="true">
                          {(recipe.name || "R").slice(0, 1).toUpperCase()}
                        </span>
                        <span>
                          <strong>{recipe.name}</strong>
                          <small className="ad-muted">{recipe.productName}</small>
                        </span>
                      </div>
                    </td>
                    <td data-label="Category">{recipe.category}</td>
                    <td data-label="Ingredients">
                      <strong>{(recipe.ingredients || []).length}</strong>
                      <div className="ad-muted ad-recipe-ing-preview">
                        {(recipe.ingredients || [])
                          .slice(0, 2)
                          .map((ing) => `${ing.quantity}${ing.unit} ${ing.ingredientName}`)
                          .join(" · ") || "—"}
                      </div>
                    </td>
                    <td data-label="Cost">{formatMoney(recipe.estimatedCost)}</td>
                    <td data-label="Sell">{formatMoney(recipe.productPrice)}</td>
                    <td data-label="Profit">{formatMoney(recipe.estimatedMargin)}</td>
                    <td data-label="Margin">{recipe.marginPercent ?? 0}%</td>
                    <td data-label="Status">
                      <span className={`ad-badge ad-badge--${recipe.isActive === false ? "gray" : "green"}`}>
                        {recipe.isActive === false ? "Inactive" : "Active"}
                      </span>
                    </td>
                    <td className="ad-row-actions" data-label="Actions">
                      <button type="button" className="ad-icon-btn" onClick={() => openEdit(recipe)} title="Edit">
                        <EditIcon />
                      </button>
                      <button type="button" className="ad-icon-btn" onClick={() => remove(recipe)} title="Delete">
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
                <span>Ingredient cost</span>
                <strong>{formatMoney(estimatedCost)}</strong>
              </div>
              <div>
                <span>Cost / serving</span>
                <strong>{formatMoney(estimatedCost)}</strong>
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
