import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AdPanel, AdRefresh, AdState } from "../../components/admin/AdminUi";
import useResource from "../../components/admin/useResource";
import { adminApi, authApi, ordersApi } from "../../api/client";
import { formatDateTime, formatMoney, formatNumber, toISODate } from "../../utils/format";
import welcomeCoffee from "../../assets/admin-welcome-coffee.jpg";
import {
  AlertIcon,
  BagIcon,
  BanknoteIcon,
  CheckCircleIcon,
  ClipboardIcon,
  CutleryIcon,
  PlusIcon,
  TrendingIcon,
  UserIcon,
} from "../../components/Icons";

const DAY_MS = 86400000;
const CHART_HEX = ["#7B1E3A", "#DCEBFA", "#4A90D9", "#C9A24B", "#2FA39A", "#D9657F", "#9A2A4A", "#5A1229"];

const PRESETS = [
  { key: "week", label: "Last 7 Days", days: 6 },
  { key: "month", label: "Last 30 Days", days: 29 },
  { key: "today", label: "Today", days: 0 },
];

function fillDays(rows, from, to) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const days = [];
  const start = Date.parse(`${from}T00:00:00`);
  const end = Date.parse(`${to}T00:00:00`);
  for (let at = start; at <= end; at += DAY_MS) {
    const key = toISODate(new Date(at));
    const row = byDate.get(key);
    days.push({
      date: key,
      label: new Date(`${key}T00:00:00`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      }),
      orders: row?.orders ?? 0,
      sales: Number(row?.sales) || 0,
    });
  }
  return days;
}

function rangeOf(days) {
  return {
    from: toISODate(new Date(Date.now() - days * DAY_MS)),
    to: toISODate(),
  };
}

function previousRange(from, to) {
  const start = Date.parse(`${from}T00:00:00`);
  const end = Date.parse(`${to}T00:00:00`);
  const span = Math.max(0, Math.round((end - start) / DAY_MS));
  return {
    from: toISODate(new Date(start - (span + 1) * DAY_MS)),
    to: toISODate(new Date(start - DAY_MS)),
  };
}

function pctChange(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur === 0 ? 0 : 100;
  return Math.round(((cur - prev) / prev) * 100);
}

function greetingFor(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "Good Morning!";
  if (hour < 17) return "Good Afternoon!";
  return "Good Evening!";
}

function statusTone(status) {
  const value = String(status || "").toLowerCase();
  if (value.includes("cancel") || value.includes("revers")) return "danger";
  if (value.includes("complet") || value === "paid" || value === "ready" || value === "served")
    return "success";
  if (value.includes("prepar") || value.includes("pending") || value.includes("open") || value.includes("kitchen"))
    return "warning";
  return "neutral";
}

function moneyTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="ad-chart-tip">
      <strong>{label}</strong>
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name}>
          {entry.name}:{" "}
          {entry.dataKey === "orders" ||
          entry.dataKey === "count" ||
          entry.dataKey === "quantity" ||
          entry.dataKey === "onHand" ||
          entry.dataKey === "minStock"
            ? formatNumber(entry.value)
            : formatMoney(entry.value)}
        </div>
      ))}
    </div>
  );
}

function Dashboard() {
  const [range, setRange] = useState(() => rangeOf(6));
  const [adminName, setAdminName] = useState("Admin");

  const load = useCallback(async () => {
    const from = range.from <= range.to ? range.from : range.to;
    const to = range.from <= range.to ? range.to : range.from;
    const prior = previousRange(from, to);

    const [period, previous, catalogue, loyalty, inventory, recipes, recent, me] =
      await Promise.all([
        adminApi.reports({ dateFrom: from, dateTo: to }),
        adminApi.reports({ dateFrom: prior.from, dateTo: prior.to }).catch(() => null),
        adminApi.products.list(),
        adminApi.loyalty.list().catch(() => ({ totals: { members: 0 } })),
        adminApi.ingredients.dashboard({ dateFrom: from, dateTo: to }).catch(() => null),
        adminApi.recipes.dashboard().catch(() => null),
        ordersApi.list({ limit: 6, offset: 0 }).catch(() => ({ orders: [] })),
        authApi.me().catch(() => null),
      ]);

    if (me?.name) setAdminName(me.name);

    const days = fillDays(period.daily, period.range.from, period.range.to);
    const products = catalogue.products || [];
    const invSummary = inventory?.summary || {};
    const alerts = inventory?.alerts || [];
    const recipeCosting = inventory?.recipeCosting || [];
    const topConsumption = (inventory?.topConsumption || []).map((row) => ({
      name: row.name,
      quantity: Number(row.quantity) || 0,
      cost: Number(row.cost) || 0,
      unit: row.unit,
    }));

    const revenue = Number(period.summary?.sales) || 0;
    const cogs = topConsumption.reduce((sum, row) => sum + (Number(row.cost) || 0), 0);
    const recipeCost = recipeCosting.reduce(
      (sum, row) => sum + (Number(row.estimatedCost) || 0),
      0
    );
    const cost = cogs > 0 ? cogs : recipeCost;
    const profit = revenue - cost;

    const attention = [
      ...alerts.slice(0, 8).map((item) => ({
        key: `ing-${item.id}`,
        title:
          item.level === "Out"
            ? `${item.name} is out of stock`
            : `${item.name} is low (${item.quantity} ${item.unit})`,
        text: "Restock before completed orders fail deduction.",
        to: "/admin/inventory?tab=alerts",
        Glyph: AlertIcon,
      })),
      ...products
        .filter((product) => product.isAvailable === false)
        .slice(0, 4)
        .map((product) => ({
          key: `menu-${product.id}`,
          title: `${product.name} is unavailable`,
          text: "Hidden from the counter until re-enabled.",
          to: "/admin/menu",
          Glyph: CheckCircleIcon,
        })),
    ];

    return {
      period,
      previous,
      days,
      products,
      customers: loyalty.totals?.members ?? (loyalty.members?.length || 0),
      recentOrders: recent.orders || [],
      attention,
      inventory,
      invSummary,
      recipes: recipes?.summary || {},
      recipeCosting,
      byChannel: (period.byChannel || []).map((row) => ({
        name: row.key || "Other",
        value: Number(row.orders) || 0,
        sales: Number(row.sales) || 0,
      })),
      topProducts: (period.topProducts || []).slice(0, 8).map((row) => ({
        name: row.name,
        quantity: Number(row.quantity) || 0,
        revenue: Number(row.revenue) || 0,
      })),
      profitSeries: [
        { label: "Revenue", value: revenue, fill: CHART_HEX[0] },
        { label: "Cost", value: cost, fill: CHART_HEX[3] },
        { label: "Profit", value: profit, fill: CHART_HEX[4] },
      ],
      profitTotals: { revenue, cost, profit },
      lowStock: alerts.slice(0, 8).map((row) => ({
        name: row.name,
        onHand: Number(row.quantity) || 0,
        minStock: Number(row.minStock) || 0,
        level: row.level,
      })),
      topConsumption,
    };
  }, [range]);

  const { data, status, error, reload } = useResource(load);

  const activePreset = useMemo(() => {
    const preset = PRESETS.find(
      ({ days }) => range.from === rangeOf(days).from && range.to === toISODate()
    );
    return preset?.key ?? "custom";
  }, [range]);

  const greeting = greetingFor();

  const salesCards = data
    ? [
        {
          key: "orders",
          label: "Total Orders",
          value: formatNumber(data.period.summary.orders),
          change: pctChange(data.period.summary.orders, data.previous?.summary?.orders),
          Glyph: ClipboardIcon,
          tone: "pink",
        },
        {
          key: "revenue",
          label: "Total Revenue",
          value: formatMoney(data.period.summary.sales),
          change: pctChange(data.period.summary.sales, data.previous?.summary?.sales),
          Glyph: BanknoteIcon,
          tone: "sky",
        },
        {
          key: "profit",
          label: "Est. Profit",
          value: formatMoney(data.profitTotals.profit),
          change: null,
          Glyph: TrendingIcon,
          tone: "teal",
        },
        {
          key: "customers",
          label: "Loyalty Members",
          value: formatNumber(data.customers),
          change: null,
          Glyph: UserIcon,
          tone: "pink",
        },
      ]
    : [];

  const inventoryCards = data
    ? [
        {
          key: "ingredients",
          label: "Ingredients",
          value: formatNumber(data.invSummary.totalIngredients || 0),
          tone: "pink",
          Glyph: BagIcon,
        },
        {
          key: "value",
          label: "Inventory Value",
          value: formatMoney(data.invSummary.totalInventoryValue || 0),
          tone: "sky",
          Glyph: BanknoteIcon,
        },
        {
          key: "low",
          label: "Low Stock",
          value: formatNumber(data.invSummary.lowStockItems || 0),
          tone: "amber",
          Glyph: AlertIcon,
        },
        {
          key: "out",
          label: "Out of Stock",
          value: formatNumber(data.invSummary.outOfStockItems || 0),
          tone: "rose",
          Glyph: AlertIcon,
        },
      ]
    : [];

  return (
    <div className="om-page ad-page ad-dash">
      {status === "loading" || (status === "error" && !data) ? (
        <AdState status={status === "error" ? "error" : "loading"} error={error} onRetry={reload} />
      ) : (
        <>
          <section className="ad-welcome" aria-label="Welcome">
            <div className="ad-welcome-copy">
              <h1 className="ad-welcome-title">{greeting}</h1>
              <span className="ad-welcome-kicker">Welcome back, {adminName}!</span>
              <p className="ad-welcome-sub">
                Live sales, inventory valuation, recipe costing, and stock alerts — all from your database.
              </p>
              <div className="ad-welcome-actions">
                <Link className="ad-welcome-btn" to="/admin/inventory">
                  Inventory Hub →
                </Link>
                <Link className="ad-welcome-btn ad-welcome-btn--ghost" to="/admin/recipes">
                  Recipes →
                </Link>
              </div>
            </div>
            <div className="ad-welcome-art" aria-hidden="true">
              <img src={welcomeCoffee} alt="" className="ad-welcome-food" />
            </div>
            <div className="ad-dash-toolbar ad-dash-toolbar--welcome">
              <select
                className="ad-select"
                aria-label="Dashboard range"
                value={activePreset}
                onChange={(event) => {
                  const preset = PRESETS.find((item) => item.key === event.target.value);
                  if (preset) setRange(rangeOf(preset.days));
                }}
              >
                {PRESETS.map((preset) => (
                  <option key={preset.key} value={preset.key}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <AdRefresh onClick={reload} busy={status === "loading" || status === "refreshing"} />
            </div>
          </section>

          <section className="ad-kpi-grid" aria-label="Sales metrics">
            {salesCards.map(({ key, label, value, change, Glyph, tone }) => (
              <article key={key} className={`ad-kpi ad-kpi--${tone}`}>
                <div className="ad-kpi-top">
                  <span className="ad-kpi-icon">
                    <Glyph />
                  </span>
                </div>
                <span className="ad-kpi-label">{label}</span>
                <strong className="ad-kpi-value">{value}</strong>
                {change == null ? (
                  <span className="ad-kpi-trend ad-kpi-trend--muted">From live database</span>
                ) : (
                  <span
                    className={`ad-kpi-trend${
                      change > 0 ? " ad-kpi-trend--up" : change < 0 ? " ad-kpi-trend--down" : ""
                    }`}
                  >
                    {change > 0 ? "+" : ""}
                    {change}% vs prior period
                  </span>
                )}
              </article>
            ))}
          </section>

          <section className="ad-kpi-grid ad-kpi-grid--inventory" aria-label="Inventory metrics">
            {inventoryCards.map(({ key, label, value, Glyph, tone }) => (
              <article key={key} className={`ad-kpi ad-kpi--${tone}`}>
                <div className="ad-kpi-top">
                  <span className="ad-kpi-icon">
                    <Glyph />
                  </span>
                </div>
                <span className="ad-kpi-label">{label}</span>
                <strong className="ad-kpi-value">{value}</strong>
              </article>
            ))}
          </section>

          <div className="ad-dash-grid ad-dash-grid--charts">
            <AdPanel
              title="Sales Trend"
              sub="Daily revenue · gradient area chart"
              actions={
                <Link className="ad-panel-link" to="/admin/reports">
                  Full reports →
                </Link>
              }
            >
              <div className="ad-chart-box">
                <ResponsiveContainer width="100%" height={280}>
                  <AreaChart data={data.days}>
                    <defs>
                      <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_HEX[0]} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={CHART_HEX[0]} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="ordersStroke" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor={CHART_HEX[2]} />
                        <stop offset="100%" stopColor={CHART_HEX[1]} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-line)" />
                    <XAxis dataKey="label" tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                    <YAxis tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                    <Tooltip content={moneyTip} />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="sales"
                      name="Sales"
                      stroke={CHART_HEX[0]}
                      fill="url(#salesFill)"
                      strokeWidth={2.6}
                      animationDuration={900}
                    />
                    <Area
                      type="monotone"
                      dataKey="orders"
                      name="Orders"
                      stroke={CHART_HEX[2]}
                      fill="transparent"
                      strokeWidth={2}
                      animationDuration={900}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </AdPanel>

            <AdPanel title="Orders by Type" sub="Channel mix from live orders">
              <div className="ad-chart-box">
                {data.byChannel.length === 0 ? (
                  <p className="ad-blank">No orders in this range yet.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={data.byChannel}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={58}
                        outerRadius={95}
                        paddingAngle={3}
                        animationDuration={800}
                      >
                        {data.byChannel.map((entry, index) => (
                          <Cell key={entry.name} fill={CHART_HEX[index % CHART_HEX.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={moneyTip} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </AdPanel>

            <AdPanel title="Orders Line" sub="Daily order volume">
              <div className="ad-chart-box">
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={data.days}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-line)" />
                    <XAxis dataKey="label" tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                    <Tooltip content={moneyTip} />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="orders"
                      name="Orders"
                      stroke={CHART_HEX[2]}
                      strokeWidth={2.8}
                      dot={{ r: 3, fill: CHART_HEX[0] }}
                      activeDot={{ r: 5 }}
                      animationDuration={900}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </AdPanel>

            <AdPanel title="Top Selling Items" sub="Quantity sold from order lines">
              <div className="ad-chart-box">
                {data.topProducts.length === 0 ? (
                  <p className="ad-blank">No product sales in this range.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={data.topProducts} layout="vertical" margin={{ left: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-line)" />
                      <XAxis type="number" tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={108}
                        tick={{ fill: "#6B6B6B", fontSize: 11 }}
                      />
                      <Tooltip content={moneyTip} />
                      <Bar
                        dataKey="quantity"
                        name="Qty sold"
                        fill={CHART_HEX[2]}
                        radius={[0, 10, 10, 0]}
                        animationDuration={850}
                      >
                        {data.topProducts.map((entry, index) => (
                          <Cell key={entry.name} fill={CHART_HEX[index % CHART_HEX.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </AdPanel>

            <AdPanel
              title="Revenue vs Cost vs Profit"
              sub="Revenue from orders · cost from recipe consumption / costing"
            >
              <div className="ad-chart-box">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={data.profitSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-line)" />
                    <XAxis dataKey="label" tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                    <YAxis tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                    <Tooltip content={moneyTip} />
                    <Bar dataKey="value" name="Amount" radius={[12, 12, 0, 0]} animationDuration={900}>
                      {data.profitSeries.map((entry) => (
                        <Cell key={entry.label} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <p className="ad-chart-footnote">
                  Revenue {formatMoney(data.profitTotals.revenue)} · Cost{" "}
                  {formatMoney(data.profitTotals.cost)} · Profit{" "}
                  {formatMoney(data.profitTotals.profit)}
                </p>
              </div>
            </AdPanel>

            <AdPanel
              title="Low Stock Overview"
              sub="On-hand vs minimum level"
              actions={
                <Link className="ad-panel-link" to="/admin/inventory?tab=alerts">
                  Open alerts →
                </Link>
              }
            >
              <div className="ad-chart-box">
                {data.lowStock.length === 0 ? (
                  <p className="ad-blank">No low-stock ingredients right now.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={data.lowStock}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-line)" />
                      <XAxis dataKey="name" tick={{ fill: "#6B6B6B", fontSize: 11 }} interval={0} angle={-18} textAnchor="end" height={64} />
                      <YAxis tick={{ fill: "#6B6B6B", fontSize: 12 }} />
                      <Tooltip content={moneyTip} />
                      <Legend />
                      <Bar dataKey="onHand" name="On hand" fill={CHART_HEX[5]} radius={[8, 8, 0, 0]} />
                      <Bar dataKey="minStock" name="Min level" fill={CHART_HEX[1]} radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </AdPanel>
          </div>

          <div className="ad-dash-grid">
            <AdPanel
              title="Recipe Cost Analysis"
              sub="Live costs from ingredient purchase prices"
              actions={
                <Link className="ad-panel-link" to="/admin/recipes">
                  Manage recipes →
                </Link>
              }
            >
              {data.recipeCosting.length === 0 ? (
                <p className="ad-blank">No active recipes with ingredient costs yet.</p>
              ) : (
                <div className="ad-table-wrap">
                  <table className="ad-table">
                    <thead>
                      <tr>
                        <th>Recipe</th>
                        <th>Cost</th>
                        <th>Sell</th>
                        <th>Profit</th>
                        <th>Margin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recipeCosting.map((row) => (
                        <tr key={row.id}>
                          <td data-label="Recipe"><strong>{row.name}</strong></td>
                          <td data-label="Cost">{formatMoney(row.estimatedCost)}</td>
                          <td data-label="Sell">{formatMoney(row.productPrice)}</td>
                          <td data-label="Profit">{formatMoney(row.estimatedMargin)}</td>
                          <td data-label="Margin">{row.marginPercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AdPanel>

            <AdPanel
              title="Recent Orders"
              sub="Latest till and Web orders"
              actions={
                <Link className="ad-panel-link" to="/admin/orders">
                  View All →
                </Link>
              }
              className="scroll"
            >
              {data.recentOrders.length === 0 ? (
                <p className="ad-blank">No orders yet.</p>
              ) : (
                <ul className="ad-order-list">
                  {data.recentOrders.map((order) => {
                    const tone = statusTone(order.status);
                    return (
                      <li key={order.id} className="ad-order-row">
                        <div>
                          <strong>{order.orderNumber}</strong>
                          <small>
                            {formatDateTime(order.createdAt)} · {order.channel}
                          </small>
                        </div>
                        <span className="ad-order-total">{formatMoney(order.total)}</span>
                        <span className={`ad-status ad-status--${tone}`}>{order.status}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </AdPanel>

            <AdPanel title="Quick Actions" sub="Jump to everyday admin tasks">
              <div className="ad-quick-grid" aria-label="Quick actions">
                <Link className="ad-quick-card ad-quick-card--primary" to="/home">
                  <CutleryIcon />
                  <span>New Order</span>
                </Link>
                <Link className="ad-quick-card ad-quick-card--rose" to="/admin/menu">
                  <PlusIcon />
                  <span>Add Menu Item</span>
                </Link>
                <Link className="ad-quick-card ad-quick-card--violet" to="/admin/inventory">
                  <BagIcon />
                  <span>Update Stock</span>
                </Link>
                <Link className="ad-quick-card ad-quick-card--blush" to="/admin/recipes">
                  <TrendingIcon />
                  <span>Recipes & Costing</span>
                </Link>
              </div>
            </AdPanel>
          </div>

          <AdPanel title="Needs attention" id="needs-attention" className="scroll">
            {data.attention.length === 0 ? (
              <p className="ad-blank">Stock and menu availability look healthy.</p>
            ) : (
              <ul className="ad-attention">
                {data.attention.map(({ key, title, text, to, Glyph }) => (
                  <li key={key} className="ad-attention-row">
                    <Link className="ad-attention-link" to={to}>
                      <span className="ad-attention-icon">
                        <Glyph />
                      </span>
                      <span>
                        <strong>{title}</strong>
                        <small>{text}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </AdPanel>
        </>
      )}
    </div>
  );
}

export default Dashboard;
