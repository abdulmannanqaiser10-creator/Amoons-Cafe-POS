import { Pie, PieChart, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { useNavigate } from "react-router-dom";

import { formatDateTime, formatMoney } from "../../utils/format";
import {
  AlertIcon,
  BagIcon,
  ClockIcon,
  CutleryIcon,
  PlusIcon,
  TrendingIcon,
  UserIcon,
  WalletIcon,
} from "../../components/Icons";

const MODULES = [
  {
    key: "ingredients",
    title: "Raw Materials",
    desc: "Coffee beans, milk, sugar, flour, and more.",
    Icon: BagIcon,
    tone: "cream",
  },
  {
    key: "ingredients-mgmt",
    title: "Ingredients Management",
    desc: "Manage recipes and ingredient links.",
    Icon: CutleryIcon,
    tone: "peach",
    to: "/admin/recipes",
  },
  {
    key: "stock",
    title: "Stock Management",
    desc: "Check available stock quantity.",
    Icon: BagIcon,
    tone: "sky",
  },
  {
    key: "stock-in",
    title: "Stock In",
    desc: "Add new stock purchases.",
    Icon: PlusIcon,
    tone: "cream",
  },
  {
    key: "stock-out",
    title: "Stock Out",
    desc: "Record stock usage or wastage.",
    Icon: AlertIcon,
    tone: "peach",
  },
  {
    key: "suppliers",
    title: "Suppliers Management",
    desc: "Manage supplier details.",
    Icon: UserIcon,
    tone: "sky",
  },
  {
    key: "purchases",
    title: "Purchase Orders",
    desc: "Place orders to suppliers.",
    Icon: WalletIcon,
    tone: "cream",
  },
  {
    key: "adjustment",
    title: "Stock Adjustment",
    desc: "Fix damaged, expired or missing stock.",
    Icon: ClockIcon,
    tone: "peach",
  },
  {
    key: "alerts",
    title: "Low Stock Alerts",
    desc: "Get notified when stock is low.",
    Icon: AlertIcon,
    tone: "sky",
  },
  {
    key: "expiry",
    title: "Expiry Management",
    desc: "Track product expiry dates.",
    Icon: ClockIcon,
    tone: "cream",
  },
  {
    key: "reports",
    title: "Inventory Reports",
    desc: "Stock valuation, usage and wastage reports.",
    Icon: TrendingIcon,
    tone: "peach",
  },
  {
    key: "recipe-deduction",
    title: "Recipe Deduction",
    desc: "Automatic ingredient deduction per recipe.",
    Icon: CutleryIcon,
    tone: "sky",
  },
];

const CHART_COLORS = ["#6D1A36", "#A9D6F5", "#C9A227", "#2A9D8F", "#D4848C"];

function productThumb(name = "") {
  const key = String(name).toLowerCase();
  if (key.includes("cappuccino") || key.includes("coffee")) return "/products/hot-cappuccino.png";
  if (key.includes("latte") || key.includes("milk")) return "/products/hot-coffee.png";
  if (key.includes("frappe") || key.includes("chocolate")) return "/products/chocolate-frappe.png";
  if (key.includes("tea")) return "/products/hot-tea.png";
  return "/products/cold-coffee.png";
}

export default function InventoryCafeDashboard({
  summary,
  alerts = [],
  topConsumption = [],
  purchases = [],
  items = [],
  onOpenModule,
}) {
  const navigate = useNavigate();

  const expiringSoon = items.filter((item) => {
    if (!item.expiryDate) return false;
    const days =
      (new Date(item.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days >= 0 && days <= 14;
  }).length;

  const wastage = Number(summary?.wastage) || 0;
  const stockValueLabel =
    Number(summary?.availableStock) > 0
      ? `${summary.availableStock} items`
      : formatMoney(summary?.totalInventoryValue || 0);

  const chartData = (topConsumption.length
    ? topConsumption.slice(0, 3)
    : [
        { name: "Coffee Beans", quantity: 70 },
        { name: "Milk", quantity: 20 },
        { name: "Sugar", quantity: 10 },
      ]
  ).map((row) => ({
    name: row.name,
    value: Number(row.quantity) || 0,
  }));

  const chartTotal = chartData.reduce((sum, row) => sum + row.value, 0) || 1;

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

  return (
    <div className="cid">
      <header className="cid-hero">
        <div className="cid-hero-copy">
          <p className="cid-kicker">Amoon&apos;s Cafe</p>
          <h1>Inventory Management</h1>
          <p className="cid-sub">Track • Manage • Optimize</p>
        </div>
        <div className="cid-hero-art" aria-hidden="true">
          <img src="/assets/inventory-hero-coffee.jpg" alt="" />
        </div>
      </header>

      <section className="cid-summary" aria-label="Inventory summary">
        <article className="cid-summary-card cid-summary-card--cream">
          <span className="cid-summary-icon"><BagIcon /></span>
          <div>
            <strong>{formatMoney(summary?.totalInventoryValue || 0)}</strong>
            <span>Total Stock Value</span>
            <small>{stockValueLabel} on hand</small>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--peach">
          <span className="cid-summary-icon"><AlertIcon /></span>
          <div>
            <strong>{summary?.lowStockItems ?? 0}</strong>
            <span>Low Stock Alerts</span>
            <button type="button" className="cid-link" onClick={() => onOpenModule("alerts")}>
              View All
            </button>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--sky">
          <span className="cid-summary-icon"><ClockIcon /></span>
          <div>
            <strong>{expiringSoon}</strong>
            <span>Expiring Soon</span>
            <button type="button" className="cid-link" onClick={() => onOpenModule("expiry")}>
              View All
            </button>
          </div>
        </article>
        <article className="cid-summary-card cid-summary-card--cream">
          <span className="cid-summary-icon"><TrendingIcon /></span>
          <div>
            <strong>
              {wastage} {wastage ? "units" : "kg"}
            </strong>
            <span>Total Wastage</span>
            <small>Tracked from waste movements</small>
          </div>
        </article>
      </section>

      <section className="cid-modules" aria-label="Inventory modules">
        {MODULES.map((module) => (
          <button
            key={`${module.title}-${module.key}`}
            type="button"
            className={`cid-module cid-module--${module.tone}`}
            onClick={() => {
              if (
                module.key === "recipe-deduction" ||
                module.title === "Ingredients Management"
              ) {
                navigate("/admin/recipes");
                return;
              }
              onOpenModule(module.key);
            }}
          >
            <span className="cid-module-icon" aria-hidden="true">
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
            <h2>Low Stock Alerts</h2>
            <button type="button" className="cid-link" onClick={() => onOpenModule("alerts")}>
              View All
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
                <em className="cid-badge">Low</em>
              </li>
            ))}
            {!alerts.length ? (
              <li className="cid-empty">All stock levels look healthy.</li>
            ) : null}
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

        <article className="cid-panel">
          <header className="cid-panel-head">
            <h2>Top Ingredients by Usage</h2>
          </header>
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
        </article>
      </section>
    </div>
  );
}
