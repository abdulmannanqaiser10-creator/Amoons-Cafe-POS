import { Link } from "react-router-dom";
import { Pie, PieChart, Cell, ResponsiveContainer, Tooltip } from "recharts";

import { formatDateTime, formatMoney } from "../../utils/format";
import {
  AlertIcon,
  BagIcon,
  ClockIcon,
  CutleryIcon,
  PlusIcon,
  TrendingIcon,
  WalletIcon,
} from "../../components/Icons";

const QUICK_MODULES = [
  { key: "items", title: "Items", desc: "Raw materials catalog", Icon: BagIcon, tone: "cream" },
  { key: "stock-in", title: "Stock In", desc: "Receive purchases & deliveries", Icon: PlusIcon, tone: "sky" },
  { key: "stock-out", title: "Stock Out", desc: "Waste, damage, corrections", Icon: AlertIcon, tone: "peach" },
  { key: "suppliers", title: "Suppliers", desc: "Vendor contacts", Icon: BagIcon, tone: "sky" },
  { key: "purchases", title: "Purchases", desc: "POs & receiving", Icon: WalletIcon, tone: "cream" },
  { key: "reports", title: "Reports", desc: "Stock, moves, valuation", Icon: TrendingIcon, tone: "peach" },
];

const CHART_COLORS = ["#7B1E3A", "#DCEBFA", "#C9A227", "#2A9D8F", "#D4848C"];

function productThumb(name = "") {
  const key = String(name).toLowerCase();
  if (key.includes("cappuccino") || key.includes("coffee")) return "/products/hot-cappuccino.png";
  if (key.includes("latte") || key.includes("milk")) return "/products/hot-coffee.png";
  if (key.includes("frappe") || key.includes("chocolate")) return "/products/chocolate-frappe.png";
  if (key.includes("tea")) return "/products/hot-tea.png";
  return "/products/cold-coffee.png";
}

function expiringCount(items, withinDays = 7) {
  return items.filter((item) => {
    if (!item.expiryDate) return false;
    const days =
      (new Date(item.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days >= 0 && days <= withinDays;
  }).length;
}

export default function InventoryCafeDashboard({
  summary,
  alerts = [],
  topConsumption = [],
  purchases = [],
  items = [],
  onOpenModule,
  onAddItem,
  onSeedDemo,
  seedingDemo = false,
}) {
  const expiringSoon = expiringCount(items, 7);

  const chartData = (topConsumption || []).slice(0, 5).map((row) => ({
    name: row.name,
    value: Number(row.quantity) || 0,
  }));

  const chartTotal = chartData.reduce((sum, row) => sum + row.value, 0) || 1;
  const categoryCount =
    summary?.totalCategories ??
    new Set(items.map((item) => String(item.category || "").trim()).filter(Boolean)).size;

  const activities = [
    ...purchases.slice(0, 2).map((row) => ({
      id: `po-${row.id}`,
      title: `Purchase order ${row.status === "Received" ? "received" : "placed"}`,
      detail: row.supplierName || row.invoiceNumber || "Supplier order",
      at: row.purchaseDate || row.createdAt,
      tone: "in",
    })),
    ...alerts.slice(0, 2).map((row) => ({
      id: `al-${row.id}`,
      title: `Low stock: ${row.name}`,
      detail: `Only ${row.quantity} ${row.unit} left`,
      at: row.updatedAt || new Date().toISOString(),
      tone: "alert",
    })),
  ].slice(0, 3);

  const expiryAlerts = items
    .filter((item) => {
      if (!item.expiryDate) return false;
      const days =
        (new Date(item.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
      return days >= 0 && days <= 7;
    })
    .slice(0, 3);

  return (
    <div className="cid">
      <header className="cid-hero">
        <div className="cid-hero-copy">
          <p className="cid-kicker">Amoon&apos;s Cafe</p>
          <h1>Inventory</h1>
          <p className="cid-sub">Overview · Low stock · Expiry (7 days)</p>
          <div className="cid-quick-actions">
            <button type="button" className="om-btn om-btn--primary" onClick={onAddItem}>
              <PlusIcon className="om-btn-icon" /> Add Item
            </button>
            <button type="button" className="om-btn om-btn--ghost" onClick={() => onOpenModule("stock-in")}>
              <BagIcon className="om-btn-icon" /> Stock In
            </button>
            <Link className="om-btn om-btn--ghost" to="/admin/recipes">
              <CutleryIcon className="om-btn-icon" /> Add Recipe
            </Link>
            {onSeedDemo ? (
              <button
                type="button"
                className="om-btn om-btn--ghost"
                disabled={seedingDemo}
                onClick={onSeedDemo}
              >
                {seedingDemo ? "Loading sample data…" : "Load Sample Data"}
              </button>
            ) : null}
          </div>
        </div>
        <div className="cid-hero-art" aria-hidden="true">
          <img src="/assets/inventory-hero-coffee.jpg" alt="" />
        </div>
      </header>

      <section className="cid-summary cid-summary--six" aria-label="Inventory summary">
        <article className="cid-summary-card cid-summary-card--cream">
          <span className="cid-summary-icon cid-summary-icon--circle"><BagIcon size={22} /></span>
          <div>
            <strong>{summary?.totalIngredients ?? 0}</strong>
            <span>Total Items</span>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--cream">
          <span className="cid-summary-icon cid-summary-icon--circle"><WalletIcon size={22} /></span>
          <div>
            <strong>{formatMoney(summary?.totalInventoryValue || 0)}</strong>
            <span>Inventory Value</span>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--peach">
          <span className="cid-summary-icon cid-summary-icon--circle"><AlertIcon size={22} /></span>
          <div>
            <strong>{summary?.lowStockItems ?? 0}</strong>
            <span>Low Stock</span>
            <button type="button" className="cid-link" onClick={() => onOpenModule("items-low")}>
              View items
            </button>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--peach">
          <span className="cid-summary-icon cid-summary-icon--circle"><AlertIcon size={22} /></span>
          <div>
            <strong>{summary?.outOfStockItems ?? 0}</strong>
            <span>Out of Stock</span>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--sky">
          <span className="cid-summary-icon cid-summary-icon--circle"><CutleryIcon size={22} /></span>
          <div>
            <strong>{categoryCount}</strong>
            <span>Categories</span>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--sky">
          <span className="cid-summary-icon cid-summary-icon--circle"><ClockIcon size={22} /></span>
          <div>
            <strong>{expiringSoon}</strong>
            <span>Expiring Soon</span>
            <small>Within 7 days</small>
          </div>
        </article>
      </section>

      <section className="cid-modules cid-modules--compact" aria-label="Quick navigation">
        {QUICK_MODULES.map((module) => (
          <button
            key={module.key}
            type="button"
            className={`cid-module cid-module--${module.tone}`}
            onClick={() => onOpenModule(module.key)}
          >
            <span className="cid-module-icon cid-summary-icon--circle" aria-hidden="true">
              <module.Icon />
            </span>
            <strong>{module.title}</strong>
            <span>{module.desc}</span>
          </button>
        ))}
      </section>

      <section className="cid-bottom" aria-label="Inventory insights">
        <article className="cid-panel">
          <header className="cid-panel-head">
            <h2>Low Stock</h2>
            <button type="button" className="cid-link" onClick={() => onOpenModule("items-low")}>
              View all
            </button>
          </header>
          <ul className="cid-alert-list">
            {(alerts.length ? alerts.slice(0, 3) : []).map((row) => (
              <li key={row.id}>
                <img src={productThumb(row.name)} alt="" />
                <div>
                  <strong>{row.name}</strong>
                  <span>
                    Only {row.quantity} {row.unit} left.
                  </span>
                </div>
                <em className="cid-badge cid-badge--low">Low</em>
              </li>
            ))}
            {!alerts.length ? (
              <li className="cid-empty">All stock levels look healthy.</li>
            ) : null}
          </ul>
        </article>

        <article className="cid-panel">
          <header className="cid-panel-head">
            <h2>Expiry alerts</h2>
            <small className="cid-panel-sub">Next 7 days</small>
          </header>
          <ul className="cid-alert-list">
            {expiryAlerts.length ? (
              expiryAlerts.map((row) => (
                <li key={row.id}>
                  <img src={productThumb(row.name)} alt="" />
                  <div>
                    <strong>{row.name}</strong>
                    <span>Expires {String(row.expiryDate).slice(0, 10)}</span>
                  </div>
                  <em className="cid-badge cid-badge--expiring">Expiring</em>
                </li>
              ))
            ) : (
              <li className="cid-empty">No items expiring in the next 7 days.</li>
            )}
          </ul>
        </article>

        <article className="cid-panel">
          <header className="cid-panel-head">
            <h2>Recent Activities</h2>
          </header>
          <ul className="cid-activity-list">
            {activities.length ? (
              activities.map((row) => (
                <li key={row.id} className={`cid-activity cid-activity--${row.tone}`}>
                  <span className="cid-activity-dot" aria-hidden="true" />
                  <div>
                    <strong>{row.title}</strong>
                    <span>{row.detail}</span>
                    <small>{row.at ? formatDateTime(row.at) : ""}</small>
                  </div>
                </li>
              ))
            ) : (
              <li className="cid-empty">No recent inventory activity yet.</li>
            )}
          </ul>
        </article>

        <article className="cid-panel cid-panel--chart">
          <header className="cid-panel-head">
            <h2>Top usage</h2>
            <small className="cid-panel-sub">From sale deductions</small>
          </header>
          {chartData.length ? (
            <div className="cid-chart-wrap">
              <ResponsiveContainer width="100%" height={180}>
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={72}
                    paddingAngle={3}
                  >
                    {chartData.map((entry, index) => (
                      <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value, name) => [
                      `${Math.round((Number(value) / chartTotal) * 100)}%`,
                      name,
                    ]}
                  />
                </PieChart>
              </ResponsiveContainer>
              <ul className="cid-chart-legend">
                {chartData.map((row, index) => (
                  <li key={row.name}>
                    <i style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} />
                    <span>
                      {row.name} — {Math.round((row.value / chartTotal) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="cid-empty">No recipe sale usage recorded yet.</p>
          )}
        </article>
      </section>
    </div>
  );
}