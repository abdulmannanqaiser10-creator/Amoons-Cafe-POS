import { useCallback, useEffect, useMemo, useState } from "react";

import useResource from "../../components/admin/useResource";
import { adminApi } from "../../api/client";
import { formatMoney } from "../../utils/format";
import {
  AdHead,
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

  return (
    <div className="ad-page">
      <AdHead
        title="Recipe Management"
        sub="Link menu items to ingredients. Completing an order deducts recipe quantities once."
        actions={<AdRefresh onClick={reload} busy={status === "loading"} />}
      />

      <section className="om-cards" aria-label="Recipe summary">
        <article className="om-card om-card--neutral">
          <div className="om-card-body">
            <span className="om-card-label">Total recipes</span>
            <span className="om-card-value">{summary.totalRecipes}</span>
          </div>
        </article>
        <article className="om-card om-card--neutral">
          <div className="om-card-body">
            <span className="om-card-label">Active</span>
            <span className="om-card-value">{summary.activeRecipes}</span>
          </div>
        </article>
        <article className="om-card om-card--neutral">
          <div className="om-card-body">
            <span className="om-card-label">Ingredients used</span>
            <span className="om-card-value">{summary.ingredientsUsed}</span>
          </div>
        </article>
      </section>

      <div className="ad-toolbar">
        <label className="ad-search">
          <SearchIcon />
          <input
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Search recipes…"
          />
        </label>
        <button type="button" className="om-btn om-btn--primary" onClick={openCreate}>
          <PlusIcon /> Add recipe
        </button>
      </div>

      {status !== "ready" ? (
        <AdState status={status} error={error} onRetry={reload} />
      ) : (
        <AdPanel title="All recipes" sub={`${recipes.length} linked menu items`}>
          {recipes.length === 0 ? (
            <p className="ad-blank">No recipes yet. Create one to start auto-deducting ingredients.</p>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th>Recipe</th>
                    <th>Menu item</th>
                    <th>Ingredients</th>
                    <th>Cost</th>
                    <th>Sell</th>
                    <th>Gross profit</th>
                    <th>Margin</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recipes.map((recipe) => (
                    <tr key={recipe.id}>
                      <td data-label="Recipe">
                        <strong>{recipe.name}</strong>
                        {recipe.isActive === false ? (
                          <div className="ad-muted">Inactive</div>
                        ) : null}
                      </td>
                      <td data-label="Menu item">
                        {recipe.productName}
                        <div className="ad-muted">{recipe.category}</div>
                      </td>
                      <td data-label="Ingredients">
                        {(recipe.ingredients || [])
                          .map(
                            (ing) =>
                              `${ing.quantity} ${ing.unit} ${ing.ingredientName}`
                          )
                          .join(", ") || "—"}
                      </td>
                      <td data-label="Cost">{formatMoney(recipe.estimatedCost)}</td>
                      <td data-label="Sell">{formatMoney(recipe.productPrice)}</td>
                      <td data-label="Gross profit">{formatMoney(recipe.estimatedMargin)}</td>
                      <td data-label="Margin">{recipe.marginPercent ?? 0}%</td>
                      <td className="ad-row-actions">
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
      )}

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

          <div className="ad-recipe-ings">
            <div className="ad-recipe-ings-head">
              <strong>Ingredients</strong>
              <span>Estimated cost: {formatMoney(estimatedCost)}</span>
            </div>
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
        </AdFormModal>
      ) : null}
    </div>
  );
}

export default RecipeManagement;
