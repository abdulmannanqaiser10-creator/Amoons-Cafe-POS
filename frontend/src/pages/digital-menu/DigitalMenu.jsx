import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  ArrowLeft,
  Banknote,
  Check,
  ChevronRight,
  CreditCard,
  Gift,
  Heart,
  Home,
  Menu as MenuIcon,
  MoreHorizontal,
  Phone,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";

import {
  digitalMenuApi,
  money,
  parseTableFromPath,
  getCustomerToken,
} from "../../api/digitalMenu";
import "./DigitalMenu.css";

const CART_KEY = "amoons.dm.cart.v3";
const TAX_RATE = 0.1;

const SIZE_OPTIONS = [
  { id: "Regular", label: "Regular", extra: 0 },
  { id: "Large", label: "Large", extra: 100 },
  { id: "XL", label: "XL", extra: 180 },
];

const ADDON_OPTIONS = [
  { id: "extra_shot", label: "Extra Shot", price: 100 },
  { id: "caramel", label: "Caramel Syrup", price: 80 },
];

const PAYMENT_OPTIONS = [
  { id: "Cash", label: "Cash", icon: Banknote, api: "Cash" },
  { id: "Card", label: "Card", icon: CreditCard, api: "Card" },
  { id: "Digital Payment", label: "Digital Payment", icon: Smartphone, api: "Card" },
  { id: "Pay at Counter", label: "Pay at Counter", icon: Wallet, api: "Cash" },
];

const LOCAL_FOOD_IMAGES = [
  "/products/hot-cappuccino.png",
  "/products/hot-coffee.png",
  "/products/cold-coffee.png",
  "/products/chocolate-frappe.png",
  "/products/hot-tea.png",
  "/products/mint-mojito.png",
  "/products/blue-mojito.png",
  "/products/passion-ice-tea.png",
  "/products/peach-ice-tea.png",
];

function errorText(error, fallback) {
  return (
    error?.response?.data?.message ||
    error?.message ||
    fallback ||
    "Something went wrong."
  );
}

function resolveFoodImage(name = "", category = "", imageUrl = "") {
  const direct = String(imageUrl || "").trim();
  if (direct) return direct;
  const key = `${name} ${category}`.toLowerCase();
  if (/cappuccino/.test(key)) return "/products/hot-cappuccino.png";
  if (/frappe|chocolate/.test(key)) return "/products/chocolate-frappe.png";
  if (/cold|iced|affogato|ice tea|ice-tea/.test(key)) return "/products/cold-coffee.png";
  if (/mint|mojito/.test(key)) return "/products/mint-mojito.png";
  if (/blue/.test(key)) return "/products/blue-mojito.png";
  if (/passion/.test(key)) return "/products/passion-ice-tea.png";
  if (/peach/.test(key)) return "/products/peach-ice-tea.png";
  if (/matcha|latte|americano|espresso|mocha|coffee/.test(key)) {
    return "/products/hot-coffee.png";
  }
  if (/tea/.test(key)) return "/products/hot-tea.png";
  const hash = Array.from(String(name || category || "a")).reduce(
    (sum, char) => sum + char.charCodeAt(0),
    0
  );
  return LOCAL_FOOD_IMAGES[hash % LOCAL_FOOD_IMAGES.length];
}

function loadCart() {
  try {
    const raw = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch {
    /* ignore */
  }
}

function buildDisplayName(name, size, addons) {
  const parts = [String(name || "").trim()];
  if (size && size !== "Regular") parts[0] = `${parts[0]} (${size})`;
  else if (size) parts[0] = `${parts[0]} (${size})`;
  const addonNames = (addons || []).map((a) => a.label).filter(Boolean);
  if (addonNames.length) parts.push(`+ ${addonNames.join(", ")}`);
  return parts.join(" ").trim();
}

function lineKey(productId, size, addons, note) {
  const addonKey = (addons || [])
    .map((a) => a.id)
    .sort()
    .join(",");
  return `${productId}|${size}|${addonKey}|${String(note || "").trim()}`;
}

function ProductArt({ name, category, imageUrl, alt = "", className = "" }) {
  const src = resolveFoodImage(name, category, imageUrl);
  return (
    <img
      className={className || "dm-art-img"}
      src={src}
      alt={alt || name || ""}
      loading="lazy"
      onError={(event) => {
        event.currentTarget.onerror = null;
        event.currentTarget.src = "/products/hot-cappuccino.png";
      }}
    />
  );
}

function BrandMark({ compact = false }) {
  return (
    <div className={`dm-brand-mark${compact ? " dm-brand-mark--compact" : ""}`}>
      <strong>AMOONS</strong>
      <span>EST. 2024</span>
    </div>
  );
}

function BottomNav({ phase, cartCount, onNavigate }) {
  const items = [
    { id: "home", label: "Home", icon: Home },
    { id: "menu", label: "Menu", icon: MenuIcon, badge: cartCount },
    { id: "rewards", label: "Rewards", icon: Gift },
    { id: "more", label: "More", icon: MoreHorizontal },
  ];
  const active =
    phase === "detail" || phase === "cart" || phase === "checkout"
      ? "menu"
      : phase === "done"
        ? "home"
        : phase;

  return (
    <nav className="dm-bottom-nav" aria-label="Primary">
      {items.map((item) => {
        const Icon = item.icon;
        const on = active === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`dm-nav-item${on ? " dm-nav-item--on" : ""}`}
            onClick={() => onNavigate(item.id)}
          >
            <span className="dm-nav-icon-wrap">
              <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              {item.badge > 0 ? <em className="dm-nav-badge">{item.badge}</em> : null}
            </span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export default function DigitalMenu() {
  const location = useLocation();
  const pathTable = parseTableFromPath(location.pathname);

  const [phase, setPhase] = useState("home");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [catalogue, setCatalogue] = useState(null);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState(() => loadCart());
  const [customer, setCustomer] = useState(null);

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [detailSize, setDetailSize] = useState("Regular");
  const [detailAddons, setDetailAddons] = useState([]);
  const [detailNote, setDetailNote] = useState("");
  const [detailQty, setDetailQty] = useState(1);
  const [favorited, setFavorited] = useState(false);

  const [orderType, setOrderType] = useState("Dine-In");
  const [checkoutTable, setCheckoutTable] = useState(pathTable);
  const [paymentUi, setPaymentUi] = useState("Cash");
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [notice, setNotice] = useState("");
  const [rewardsPhone, setRewardsPhone] = useState("");
  const [rewardsName, setRewardsName] = useState("");
  const [serviceBusy, setServiceBusy] = useState("");

  useEffect(() => {
    saveCart(cart);
  }, [cart]);

  useEffect(() => {
    setCheckoutTable(pathTable);
  }, [pathTable]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const data = await digitalMenuApi.catalogue(pathTable);
        if (!active) return;
        setCatalogue(data);
        if (getCustomerToken()) {
          try {
            const me = await digitalMenuApi.me();
            if (active && me?.customer) {
              setCustomer(me.customer);
              setRewardsName(me.customer.name || "");
              const digits = String(me.customer.phone || "").replace(/\D/g, "");
              setRewardsPhone(
                digits.startsWith("92") && digits.length >= 12
                  ? digits.slice(-10)
                  : digits.slice(-10)
              );
            }
          } catch {
            /* guest ok */
          }
        }
      } catch (problem) {
        if (active) setError(errorText(problem, "Could not load the digital menu."));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [pathTable]);

  const toast = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2200);
  };

  const products = catalogue?.products || [];
  const categories = useMemo(
    () => ["All", ...(catalogue?.categories || []).map((c) => c.name)],
    [catalogue]
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const sellable = products.filter((p) => p.canSell !== false);
    const byCategory =
      category === "All"
        ? sellable
        : sellable.filter((p) => p.category === category);
    if (!needle) return byCategory;
    return byCategory.filter((p) => {
      const hay = `${p.name || ""} ${p.description || ""} ${p.category || ""}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [products, category, query]);

  const cartCount = cart.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  const cartSubtotal = cart.reduce(
    (sum, line) => sum + Number(line.quantity || 0) * Number(line.price || 0),
    0
  );
  const cartTax = Math.round(cartSubtotal * TAX_RATE * 100) / 100;
  const cartTotal = Math.round((cartSubtotal + cartTax) * 100) / 100;

  const sizeExtra =
    SIZE_OPTIONS.find((s) => s.id === detailSize)?.extra || 0;
  const addonExtra = detailAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);
  const detailUnit =
    Math.round(
      (Number(selectedProduct?.price || 0) + sizeExtra + addonExtra) * 100
    ) / 100;
  const detailTotal = Math.round(detailUnit * detailQty * 100) / 100;

  const openDetail = (product) => {
    setSelectedProduct(product);
    setDetailSize("Regular");
    setDetailAddons([]);
    setDetailNote("");
    setDetailQty(1);
    setFavorited(false);
    setPhase("detail");
  };

  const pushCartLine = (line) => {
    setCart((current) => {
      const existing = current.find((row) => row.id === line.id);
      if (existing) {
        return current.map((row) =>
          row.id === line.id
            ? { ...row, quantity: row.quantity + line.quantity }
            : row
        );
      }
      return [...current, line];
    });
  };

  const quickAdd = (product) => {
    const basePrice = Number(product.price) || 0;
    const size = "Regular";
    const addons = [];
    const note = "";
    const id = lineKey(product.id, size, addons, note);
    const displayName = buildDisplayName(product.name, size, addons);
    pushCartLine({
      id,
      productId: product.id,
      name: product.name,
      price: basePrice,
      basePrice,
      size,
      addons,
      note,
      quantity: 1,
      imageUrl: product.imageUrl,
      category: product.category,
      extraUnitPrice: 0,
      displayName,
    });
    toast(`${product.name} added`);
  };

  const addDetailToCart = () => {
    if (!selectedProduct) return;
    const basePrice = Number(selectedProduct.price) || 0;
    const extraUnitPrice = sizeExtra + addonExtra;
    const unitPrice = Math.round((basePrice + extraUnitPrice) * 100) / 100;
    const displayName = buildDisplayName(
      selectedProduct.name,
      detailSize,
      detailAddons
    );
    const id = lineKey(
      selectedProduct.id,
      detailSize,
      detailAddons,
      detailNote
    );
    pushCartLine({
      id,
      productId: selectedProduct.id,
      name: selectedProduct.name,
      price: unitPrice,
      basePrice,
      size: detailSize,
      addons: detailAddons,
      note: detailNote.trim(),
      quantity: detailQty,
      imageUrl: selectedProduct.imageUrl,
      category: selectedProduct.category,
      extraUnitPrice,
      displayName,
    });
    toast("Added to cart");
    setPhase("menu");
  };

  const updateQty = (id, delta) => {
    setCart((current) =>
      current
        .map((line) =>
          line.id === id
            ? { ...line, quantity: Math.max(0, line.quantity + delta) }
            : line
        )
        .filter((line) => line.quantity > 0)
    );
  };

  const removeLine = (id) => {
    setCart((current) => current.filter((line) => line.id !== id));
  };

  const clearCart = () => {
    if (!cart.length) return;
    if (window.confirm("Clear your cart?")) setCart([]);
  };

  const toggleAddon = (addon) => {
    setDetailAddons((current) => {
      const exists = current.some((a) => a.id === addon.id);
      if (exists) return current.filter((a) => a.id !== addon.id);
      return [...current, addon];
    });
  };

  const sendServiceRequest = async (type) => {
    setServiceBusy(type);
    setError("");
    try {
      const result = await digitalMenuApi.serviceRequest({
        tableNumber: pathTable,
        type,
      });
      toast(result?.message || (type === "call_waiter" ? "Waiter called" : "Bill requested"));
    } catch (problem) {
      toast(errorText(problem, "Could not send request."));
    } finally {
      setServiceBusy("");
    }
  };

  const registerRewards = async () => {
    const digits = rewardsPhone.replace(/\D/g, "");
    if (digits.length !== 10) {
      setError("Enter a valid 10-digit mobile number.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const name =
        rewardsName.trim() ||
        customer?.name ||
        "Guest";
      const phone = `+92${digits}`;
      const result = await digitalMenuApi.register({ name, phone });
      setCustomer(result.customer);
      setRewardsName(result.customer?.name || name);
      toast(
        result.customer?.points != null
          ? `Welcome · ${result.customer.points} pts`
          : "Joined AMOONS Rewards"
      );
      setPhase("home");
    } catch (problem) {
      setError(errorText(problem, "Could not join rewards."));
    } finally {
      setSubmitting(false);
    }
  };

  const placeOrder = async () => {
    if (!cart.length) return;
    if (orderType === "Dine-In" && !(checkoutTable >= 1 && checkoutTable <= 4)) {
      setError("Please select a table.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const pay = PAYMENT_OPTIONS.find((p) => p.id === paymentUi) || PAYMENT_OPTIONS[0];
      const customerName =
        (customer?.name && String(customer.name).trim()) || "Guest";
      const clientOrderKey = `dm-${pathTable}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;

      const result = await digitalMenuApi.placeOrder({
        tableNumber: orderType === "Dine-In" ? checkoutTable : pathTable,
        customerName,
        customerPhone: customer?.phone || undefined,
        paymentMethod: pay.api,
        orderType: orderType === "Takeaway" ? "Takeaway" : "Dine-In",
        redeemPoints: 0,
        amountPaid: cartTotal,
        clientOrderKey,
        items: cart.map((line) => ({
          productId: line.productId,
          name: line.name,
          quantity: line.quantity,
          displayName: line.displayName || line.name,
          extraUnitPrice: Number(line.extraUnitPrice) || 0,
        })),
      });

      setConfirmation(result.order);
      setCart([]);
      saveCart([]);
      setPhase("done");
      if (getCustomerToken()) {
        try {
          const me = await digitalMenuApi.me();
          if (me?.customer) setCustomer(me.customer);
        } catch {
          /* ignore */
        }
      }
    } catch (problem) {
      setError(errorText(problem, "Could not place the order."));
    } finally {
      setSubmitting(false);
    }
  };

  const goHome = () => {
    setConfirmation(null);
    setCart([]);
    saveCart([]);
    setQuery("");
    setCategory("All");
    setPhase("home");
  };

  const onNav = (id) => {
    if (id === "rewards") {
      setPhase("rewards");
      return;
    }
    if (id === "menu") {
      setPhase("menu");
      return;
    }
    if (id === "more") {
      setPhase("more");
      return;
    }
    setPhase("home");
  };

  const showNav = !["detail", "checkout", "done", "rewards"].includes(phase);

  if (loading) {
    return (
      <div className="dm-shell">
        <div className="dm-phone dm-phone--center">
          <div className="dm-loader">Loading AMOONS menu…</div>
        </div>
      </div>
    );
  }

  if (error && !catalogue) {
    return (
      <div className="dm-shell">
        <div className="dm-phone dm-phone--center">
          <div className="dm-error-card">
            <h1>Menu unavailable</h1>
            <p>{error}</p>
            <button
              type="button"
              className="dm-btn dm-btn--primary"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dm-shell">
      <div className={`dm-phone dm-phone--${phase}`}>
        {notice ? (
          <div className="dm-toast" role="status">
            {notice}
          </div>
        ) : null}

        {phase === "home" ? (
          <section className="dm-screen dm-home" aria-label="Home">
            <header className="dm-topbar">
              <span className="dm-topbar-spacer" />
              <BrandMark />
              <button
                type="button"
                className="dm-icon-btn"
                aria-label="More"
                onClick={() => setPhase("more")}
              >
                <MenuIcon size={22} strokeWidth={1.75} />
              </button>
            </header>

            <div className="dm-home-hero">
              <div className="dm-home-photo-wrap">
                <img src="/login-coffee.jpg" alt="" className="dm-home-photo" />
              </div>
              <h1 className="dm-home-title">
                Good Coffee.
                <br />
                Good Mood.
              </h1>
              <div className="dm-home-underline" aria-hidden="true" />
              <div className="dm-home-cup">
                <img
                  src="/products/hot-cappuccino.png"
                  alt="AMOONS coffee"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = "/logo.png";
                  }}
                />
              </div>
              <button
                type="button"
                className="dm-btn dm-btn--primary dm-btn--pill"
                onClick={() => setPhase("menu")}
              >
                Explore Menu <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>

            <label className="dm-search">
              <Search size={18} strokeWidth={1.75} aria-hidden="true" />
              <span className="dm-sr">Search items</span>
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPhase("menu");
                }}
                onFocus={() => {
                  if (query) setPhase("menu");
                }}
                placeholder="Search items..."
                inputMode="search"
              />
            </label>

            <div className="dm-home-actions">
              <button
                type="button"
                className="dm-btn dm-btn--ghost-pill"
                disabled={serviceBusy === "call_waiter"}
                onClick={() => sendServiceRequest("call_waiter")}
              >
                <Phone size={16} strokeWidth={1.75} aria-hidden="true" />
                {serviceBusy === "call_waiter" ? "Calling…" : "Call Waiter"}
              </button>
              <button
                type="button"
                className="dm-btn dm-btn--ghost-pill"
                disabled={serviceBusy === "request_bill"}
                onClick={() => sendServiceRequest("request_bill")}
              >
                <Receipt size={16} strokeWidth={1.75} aria-hidden="true" />
                {serviceBusy === "request_bill" ? "Sending…" : "Request Bill"}
              </button>
            </div>
            <p className="dm-table-chip">Table {pathTable}</p>
          </section>
        ) : null}

        {phase === "menu" ? (
          <section className="dm-screen dm-menu" aria-label="Menu">
            <header className="dm-topbar">
              <span className="dm-topbar-spacer" />
              <BrandMark compact />
              <button
                type="button"
                className="dm-icon-btn"
                aria-label="More"
                onClick={() => setPhase("more")}
              >
                <MenuIcon size={22} strokeWidth={1.75} />
              </button>
            </header>

            <label className="dm-search">
              <Search size={18} strokeWidth={1.75} aria-hidden="true" />
              <span className="dm-sr">Search for items</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search for items..."
                inputMode="search"
              />
            </label>

            <nav className="dm-cats" aria-label="Categories">
              {categories.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`dm-cat${category === name ? " dm-cat--on" : ""}`}
                  onClick={() => setCategory(name)}
                >
                  {name}
                </button>
              ))}
            </nav>

            {!visible.length ? (
              <div className="dm-empty">
                <strong>No matches</strong>
                <p>Try another category or clear your search.</p>
                {query ? (
                  <button
                    type="button"
                    className="dm-btn dm-btn--ghost-pill"
                    onClick={() => setQuery("")}
                  >
                    Clear search
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="dm-grid">
                {visible.map((item) => (
                  <article key={item.id} className="dm-card">
                    <button
                      type="button"
                      className="dm-card-hit"
                      onClick={() => openDetail(item)}
                      aria-label={item.name}
                    >
                      <div className="dm-card-media">
                        <ProductArt
                          name={item.name}
                          category={item.category}
                          imageUrl={item.imageUrl}
                          alt={item.name}
                        />
                      </div>
                      <h3>{item.name}</h3>
                      <p className="dm-card-price">{money(item.price)}</p>
                    </button>
                    <button
                      type="button"
                      className="dm-card-add"
                      aria-label={`Add ${item.name}`}
                      onClick={() => quickAdd(item)}
                    >
                      <Plus size={18} strokeWidth={2.25} />
                    </button>
                  </article>
                ))}
              </div>
            )}

            {cartCount > 0 ? (
              <button
                type="button"
                className="dm-cart-fab"
                onClick={() => setPhase("cart")}
              >
                View cart · {cartCount} · {money(cartSubtotal)}
              </button>
            ) : null}
          </section>
        ) : null}

        {phase === "detail" && selectedProduct ? (
          <section className="dm-screen dm-detail" aria-label="Product detail">
            <header className="dm-topbar dm-topbar--spread">
              <button
                type="button"
                className="dm-icon-btn"
                aria-label="Back"
                onClick={() => setPhase("menu")}
              >
                <ArrowLeft size={22} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className={`dm-icon-btn${favorited ? " dm-icon-btn--loved" : ""}`}
                aria-label="Favorite"
                onClick={() => setFavorited((v) => !v)}
              >
                <Heart
                  size={22}
                  strokeWidth={1.75}
                  fill={favorited ? "currentColor" : "none"}
                />
              </button>
            </header>

            <div className="dm-detail-media">
              <ProductArt
                name={selectedProduct.name}
                category={selectedProduct.category}
                imageUrl={selectedProduct.imageUrl}
                alt={selectedProduct.name}
              />
            </div>

            <div className="dm-detail-body">
              <div className="dm-detail-head">
                <h1>{selectedProduct.name}</h1>
                <strong>{money(detailUnit)}</strong>
              </div>
              {selectedProduct.description ? (
                <p className="dm-detail-desc">{selectedProduct.description}</p>
              ) : null}

              <fieldset className="dm-fieldset">
                <legend>Select Size</legend>
                <div className="dm-size-row">
                  {SIZE_OPTIONS.map((size) => (
                    <button
                      key={size.id}
                      type="button"
                      className={`dm-size${detailSize === size.id ? " dm-size--on" : ""}`}
                      onClick={() => setDetailSize(size.id)}
                    >
                      {size.label}
                      {size.extra > 0 ? (
                        <small>+{size.extra}</small>
                      ) : null}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="dm-fieldset">
                <legend>Add-Ons</legend>
                <div className="dm-addons">
                  {ADDON_OPTIONS.map((addon) => {
                    const checked = detailAddons.some((a) => a.id === addon.id);
                    return (
                      <label key={addon.id} className="dm-addon">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAddon(addon)}
                        />
                        <span>{addon.label}</span>
                        <em>+{money(addon.price)}</em>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <label className="dm-fieldset dm-notes">
                <span>Special Instructions</span>
                <textarea
                  value={detailNote}
                  onChange={(event) => setDetailNote(event.target.value)}
                  placeholder="Any special request..."
                  rows={3}
                />
              </label>
            </div>

            <footer className="dm-detail-foot">
              <div className="dm-qty">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                >
                  −
                </button>
                <span>{detailQty}</span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setDetailQty((q) => q + 1)}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="dm-btn dm-btn--primary dm-btn--pill"
                onClick={addDetailToCart}
              >
                Add to Cart · {money(detailTotal)}
              </button>
            </footer>
          </section>
        ) : null}

        {phase === "cart" ? (
          <section className="dm-screen dm-cart" aria-label="Cart">
            <header className="dm-topbar dm-topbar--spread">
              <button
                type="button"
                className="dm-icon-btn"
                aria-label="Back"
                onClick={() => setPhase("menu")}
              >
                <ArrowLeft size={22} strokeWidth={1.75} />
              </button>
              <h1 className="dm-screen-title">Your Cart</h1>
              <button
                type="button"
                className="dm-icon-btn"
                aria-label="Clear cart"
                onClick={clearCart}
              >
                <Trash2 size={20} strokeWidth={1.75} />
              </button>
            </header>

            {!cart.length ? (
              <div className="dm-empty">
                <strong>Your cart is empty</strong>
                <p>Browse the menu and add something delicious.</p>
                <button
                  type="button"
                  className="dm-btn dm-btn--primary dm-btn--pill"
                  onClick={() => setPhase("menu")}
                >
                  Explore Menu <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <ul className="dm-cart-list">
                  {cart.map((line) => (
                    <li key={line.id}>
                      <div className="dm-cart-thumb" aria-hidden="true">
                        <ProductArt
                          name={line.name}
                          category={line.category}
                          imageUrl={line.imageUrl}
                          alt=""
                        />
                      </div>
                      <div className="dm-cart-copy">
                        <strong>{line.displayName || line.name}</strong>
                        <small>
                          {line.size}
                          {line.addons?.length
                            ? ` · ${line.addons.map((a) => a.label).join(", ")}`
                            : ""}
                        </small>
                        <em>{money(line.price)}</em>
                      </div>
                      <div className="dm-cart-controls">
                        <div className="dm-qty dm-qty--sm">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => updateQty(line.id, -1)}
                          >
                            −
                          </button>
                          <span>{line.quantity}</span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => updateQty(line.id, 1)}
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="dm-icon-btn dm-icon-btn--sm"
                          aria-label="Remove item"
                          onClick={() => removeLine(line.id)}
                        >
                          <Trash2 size={16} strokeWidth={1.75} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="dm-summary">
                  <p>
                    <span>Subtotal</span>
                    <strong>{money(cartSubtotal)}</strong>
                  </p>
                  <p>
                    <span>Tax (10%)</span>
                    <strong>{money(cartTax)}</strong>
                  </p>
                  <p className="dm-summary-total">
                    <span>Total</span>
                    <strong>{money(cartTotal)}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  className="dm-btn dm-btn--primary dm-btn--pill dm-btn--block"
                  onClick={() => setPhase("checkout")}
                >
                  Proceed to Checkout <ChevronRight size={18} aria-hidden="true" />
                </button>
              </>
            )}
          </section>
        ) : null}

        {phase === "checkout" ? (
          <section className="dm-screen dm-checkout" aria-label="Checkout">
            <header className="dm-topbar dm-topbar--spread">
              <button
                type="button"
                className="dm-icon-btn"
                aria-label="Back"
                onClick={() => setPhase("cart")}
              >
                <ArrowLeft size={22} strokeWidth={1.75} />
              </button>
              <h1 className="dm-screen-title">Checkout</h1>
              <span className="dm-topbar-spacer" />
            </header>

            {error ? <p className="dm-banner dm-banner--error">{error}</p> : null}

            <fieldset className="dm-fieldset">
              <legend>Order Type</legend>
              <div className="dm-type-row">
                <button
                  type="button"
                  className={`dm-type-card${orderType === "Dine-In" ? " dm-type-card--on" : ""}`}
                  onClick={() => setOrderType("Dine-In")}
                >
                  <UtensilsCrossed size={22} strokeWidth={1.6} />
                  <span>Dine-in</span>
                </button>
                <button
                  type="button"
                  className={`dm-type-card${orderType === "Takeaway" ? " dm-type-card--on" : ""}`}
                  onClick={() => setOrderType("Takeaway")}
                >
                  <ShoppingBag size={22} strokeWidth={1.6} />
                  <span>Takeaway</span>
                </button>
              </div>
            </fieldset>

            {orderType === "Dine-In" ? (
              <fieldset className="dm-fieldset">
                <legend>Select Table (Dine-in)</legend>
                <div className="dm-table-row">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`dm-cat${checkoutTable === n ? " dm-cat--on" : ""}`}
                      onClick={() => setCheckoutTable(n)}
                    >
                      Table {n}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <fieldset className="dm-fieldset">
              <legend>Payment Method</legend>
              <div className="dm-pay-grid">
                {PAYMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const on = paymentUi === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`dm-pay-tile${on ? " dm-pay-tile--on" : ""}`}
                      onClick={() => setPaymentUi(opt.id)}
                    >
                      <Icon size={22} strokeWidth={1.6} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="dm-summary">
              <p>
                <span>Items</span>
                <strong>{cartCount}</strong>
              </p>
              <p className="dm-summary-total">
                <span>Total</span>
                <strong>{money(cartTotal)}</strong>
              </p>
              <p className="dm-hint">
                Ordering as {customer?.name || "Guest"}
                {customer?.phone ? ` · ${customer.phone}` : ""}
              </p>
            </div>

            <button
              type="button"
              className="dm-btn dm-btn--primary dm-btn--pill dm-btn--block"
              disabled={submitting || !cart.length}
              onClick={placeOrder}
            >
              {submitting ? "Placing order…" : (
                <>
                  Place Order <ChevronRight size={18} aria-hidden="true" />
                </>
              )}
            </button>
          </section>
        ) : null}

        {phase === "done" && confirmation ? (
          <section className="dm-screen dm-done" aria-label="Order confirmed">
            <div className="dm-done-deco" aria-hidden="true" />
            <div className="dm-done-check">
              <Check size={36} strokeWidth={2.5} />
            </div>
            <h1>Order Confirmed!</h1>
            <p className="dm-done-sub">
              Your order has been placed successfully.
            </p>
            <div className="dm-done-card">
              <p>
                <span>Order ID</span>
                <strong>{confirmation.orderNumber}</strong>
              </p>
              <p>
                <span>Table No</span>
                <strong>
                  {confirmation.tableNumber != null
                    ? confirmation.tableNumber
                    : "Takeaway"}
                </strong>
              </p>
              <p>
                <span>Est. Time</span>
                <strong>15 – 20 min</strong>
              </p>
            </div>
            <button
              type="button"
              className="dm-btn dm-btn--primary dm-btn--pill"
              onClick={goHome}
            >
              <Home size={18} strokeWidth={1.75} aria-hidden="true" />
              Back to Home
            </button>
          </section>
        ) : null}

        {phase === "rewards" ? (
          <section className="dm-screen dm-rewards" aria-label="Rewards">
            <button
              type="button"
              className="dm-icon-btn dm-rewards-close"
              aria-label="Close"
              onClick={() => setPhase("home")}
            >
              <X size={22} strokeWidth={1.75} />
            </button>
            <div className="dm-rewards-deco" aria-hidden="true" />
            <BrandMark />
            <div className="dm-rewards-gift" aria-hidden="true">
              <Gift size={48} strokeWidth={1.4} />
            </div>
            <h1>AMOONS Rewards</h1>
            <p>Join our rewards program and get exclusive benefits!</p>
            {error ? <p className="dm-banner dm-banner--error">{error}</p> : null}
            {customer ? (
              <div className="dm-points-card">
                <strong>{customer.points ?? 0} points</strong>
                <span>{customer.phone}</span>
              </div>
            ) : null}
            <label className="dm-phone-field">
              <span className="dm-phone-prefix" aria-hidden="true">
                🇵🇰 +92
              </span>
              <input
                value={rewardsPhone}
                onChange={(event) =>
                  setRewardsPhone(event.target.value.replace(/\D/g, "").slice(0, 10))
                }
                placeholder="Enter Contact Number"
                inputMode="tel"
                maxLength={10}
              />
            </label>
            <label className="dm-field-soft">
              <span className="dm-sr">Name</span>
              <input
                value={rewardsName}
                onChange={(event) => setRewardsName(event.target.value)}
                placeholder="Your name (optional)"
              />
            </label>
            <button
              type="button"
              className="dm-btn dm-btn--primary dm-btn--pill dm-btn--block"
              disabled={submitting}
              onClick={registerRewards}
            >
              {submitting ? "Joining…" : (
                <>
                  Join Now <ChevronRight size={18} aria-hidden="true" />
                </>
              )}
            </button>
            <div className="dm-perks">
              <div>
                <Star size={20} strokeWidth={1.6} />
                <span>Earn Points</span>
              </div>
              <div>
                <Gift size={20} strokeWidth={1.6} />
                <span>Get Rewards</span>
              </div>
              <div>
                <Store size={20} strokeWidth={1.6} />
                <span>Exclusive Offers</span>
              </div>
            </div>
          </section>
        ) : null}

        {phase === "more" ? (
          <section className="dm-screen dm-more" aria-label="More">
            <header className="dm-topbar">
              <span className="dm-topbar-spacer" />
              <BrandMark compact />
              <span className="dm-topbar-spacer" />
            </header>
            <h1 className="dm-screen-title dm-screen-title--left">More</h1>
            <div className="dm-more-list">
              <button
                type="button"
                className="dm-more-row"
                disabled={serviceBusy === "call_waiter"}
                onClick={() => sendServiceRequest("call_waiter")}
              >
                <Phone size={18} strokeWidth={1.75} />
                <span>Call Waiter</span>
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="dm-more-row"
                disabled={serviceBusy === "request_bill"}
                onClick={() => sendServiceRequest("request_bill")}
              >
                <Receipt size={18} strokeWidth={1.75} />
                <span>Request Bill</span>
                <ChevronRight size={16} />
              </button>
              <div className="dm-more-about">
                <strong>About AMOONS</strong>
                <p>
                  Crafted drinks, warm hospitality, and effortless ordering from
                  your table. Table {pathTable}.
                </p>
                <p>
                  {catalogue?.business?.tagline ||
                    "Good Coffee. Good Mood. Est. 2024."}
                </p>
              </div>
            </div>
          </section>
        ) : null}

        {showNav ? (
          <BottomNav phase={phase} cartCount={cartCount} onNavigate={onNav} />
        ) : null}
      </div>
    </div>
  );
}
