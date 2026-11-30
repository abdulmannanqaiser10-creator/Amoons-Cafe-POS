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
  inventoryProductId: "",
  quantity: "",
  unit: "pcs",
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
    ingredients: [emptyIngredient()],
  });
  const [errors, setErrors] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuProducts, setMenuProducts] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchDraft.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const load = useCallback(async () => {
    const [recipes, products, inventory] = await Promise.all([
      adminApi.recipes.list(query ? { q: query } : undefined),
      adminApi.products.list(),
      adminApi.inventory.list(),
    ]);
    setMenuProducts(products.products || products || []);
    setInventoryItems(inventory.items || []);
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
      ingredients: [emptyIngredient()],
    });
    setErrors("");
  };

  const openEdit = (recipe) => {
    setEditing(recipe);
    setFormOpen(true);
    setForm({
      productId: String(recipe.productId),
      name: recipe.name || "",
      notes: recipe.notes || "",
      ingredients: (recipe.ingredients || []).map((ing) => ({
        inventoryProductId: String(ing.inventoryProductId),
        quantity: String(ing.quantity),
        unit: ing.unit || "pcs",
      })),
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
      const inv = inventoryItems.find(
        (item) => Number(item.productId) === Number(row.inventoryProductId)
      );
      const qty = Number(row.quantity) || 0;
      const cost = Number(inv?.costPrice) || 0;
      return sum + qty * cost;
    }, 0);
  }, [form.ingredients, inventoryItems]);

  const save = async () => {
    setSaving(true);
    setErrors("");
    try {
      const payload = {
        productId: Number(form.productId),
        name: form.name.trim(),
        notes: form.notes.trim(),
        ingredients: (form.ingredients || [])
          .filter((row) => row.inventoryProductId && Number(row.quantity) > 0)
          .map((row) => ({
            inventoryProductId: Number(row.inventoryProductId),
            quantity: Number(row.quantity),
            unit: row.unit || "pcs",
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
      setForm({
        productId: "",
        name: "",
        notes: "",
        ingredients: [emptyIngredient()],
      });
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

  return (
    <div className="ad-recipe-block">
      <AdHead
        title="Recipe Management"
        sub="Link menu items to inventory ingredients. Costs update from inventory prices; completing orders deducts recipe quantities."
      />

      <div className="ad-toolbar">
        <label className="ad-search">
          <SearchIcon />
          <input
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Search recipes…"
          />
        </label>
        <AdRefresh onClick={reload} />
        <button type="button" className="ad-btn ad-btn--primary" onClick={openCreate}>
          <PlusIcon /> New recipe
        </button>
      </div>

      {status !== "ready" ? (
        <AdState status={status} error={error} onRetry={reload} />
      ) : (
        <AdPanel title="Recipes" sub={`${recipes.length} linked menu items`}>
          {recipes.length === 0 ? (
            <p className="ad-empty">No recipes yet. Create one to start auto-deducting ingredients.</p>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th>Recipe</th>
                    <th>Menu item</th>
                    <th>Ingredients</th>
                    <th>Est. cost</th>
                    <th>Margin</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recipes.map((recipe) => (
                    <tr key={recipe.id}>
                      <td data-label="Recipe">
                        <strong>{recipe.name}</strong>
                        {recipe.notes ? <div className="ad-muted">{recipe.notes}</div> : null}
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
                      <td data-label="Est. cost">{formatMoney(recipe.estimatedCost)}</td>
                      <td data-label="Margin">{formatMoney(recipe.estimatedMargin)}</td>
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
            setForm({
              productId: "",
              name: "",
              notes: "",
              ingredients: [emptyIngredient()],
            });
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

          <AdField label="Notes" htmlFor="recipe-notes">
            <textarea
              id="recipe-notes"
              rows={2}
              value={form.notes}
              onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
            />
          </AdField>

          <div className="ad-recipe-ings">
            <div className="ad-recipe-ings-head">
              <strong>Ingredients</strong>
              <span>Estimated cost: {formatMoney(estimatedCost)}</span>
            </div>
            {(form.ingredients || []).map((row, index) => (
              <div className="ad-recipe-ing-row" key={`ing-${index}`}>
                <select
                  value={row.inventoryProductId}
                  onChange={(event) => {
                    const inv = inventoryItems.find(
                      (item) => String(item.productId) === event.target.value
                    );
                    patchIngredient(index, {
                      inventoryProductId: event.target.value,
                      unit: inv?.unit || row.unit || "pcs",
                    });
                  }}
                >
                  <option value="">Inventory item…</option>
                  {inventoryItems.map((item) => (
                    <option key={item.productId} value={item.productId}>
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
                <input
                  placeholder="Unit"
                  value={row.unit}
                  onChange={(event) =>
                    patchIngredient(index, { unit: event.target.value })
                  }
                />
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
              className="ad-btn ad-btn--ghost"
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
