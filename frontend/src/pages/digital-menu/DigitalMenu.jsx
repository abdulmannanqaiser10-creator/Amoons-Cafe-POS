import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  ArrowLeft,
  Banknote,
  Bell,
  Check,
  ChevronRight,
  CreditCard,
  Crown,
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
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";

import {
  digitalMenuApi,
  digitalMenuBasePath,
  getCustomerToken,
  money,
  parseTableFromPath,
  setCustomerToken,
} from "../../api/digitalMenu";
import {
  ADDON_OPTIONS,
  PAYMENT_OPTIONS,
  SERVICE_COOLDOWN_MS,
  SIZE_OPTIONS,
  TAX_RATE,
  buildDisplayName,
  errorText,
  formatTableLabel,
  lineKey,
  loadCart,
  loadLastOrder,
  phoneLocalDigits,
  resolveFoodImage,
  roundMoney,
  saveCart,
  saveLastOrder,
} from "./dmUtils";
import "./DigitalMenu.css";

const DmContext = createContext(null);

function useDm() {
  const ctx = useContext(DmContext);
  if (!ctx) throw new Error("Digital Menu context missing");
  return ctx;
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

function LeafDecor() {
  return (
    <svg className="dm-leaf" viewBox="0 0 120 120" aria-hidden="true">
      <path
        d="M20 90c20-10 35-35 40-70 18 30 35 48 55 58-28 8-55 12-95 12z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M58 28c-4 22-10 40-22 58"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Shell / chrome                                                      */
/* ------------------------------------------------------------------ */

function DesktopHeader({ onOpenSearch }) {
  const { basePath, tableLabel, cartCount, sendServiceRequest, serviceBusy } =
    useDm();

  return (
    <header className="dm-desk-header">
      <div className="dm-desk-header-inner">
        <Link to={basePath} className="dm-desk-brand">
          <BrandMark compact />
          {tableLabel ? (
            <span className="dm-desk-sub">
              {tableLabel} · DIGITAL MENU
            </span>
          ) : (
            <span className="dm-desk-sub">DIGITAL MENU</span>
          )}
        </Link>

        <nav className="dm-desk-nav" aria-label="Primary">
          {[
            ["", "Home"],
            ["menu", "Menu"],
            ["cart", "Cart"],
            ["rewards", "Rewards"],
          ].map(([path, label]) => (
            <NavLink
              key={label}
              to={path ? `${basePath}/${path}` : basePath}
              end={!path}
              className={({ isActive }) =>
                `dm-desk-link${isActive ? " dm-desk-link--on" : ""}`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="dm-desk-actions">
          <button
            type="button"
            className="dm-round-icon"
            aria-label="Search menu"
            onClick={onOpenSearch}
          >
            <Search size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="dm-round-icon"
            aria-label="Call waiter"
            disabled={serviceBusy === "call_waiter"}
            onClick={() => sendServiceRequest("call_waiter")}
          >
            <Bell size={18} strokeWidth={1.75} />
          </button>
          <Link
            to={`${basePath}/cart`}
            className="dm-round-icon dm-round-icon--cart"
            aria-label={`Cart, ${cartCount} items`}
          >
            <ShoppingBag size={18} strokeWidth={1.75} />
            {cartCount > 0 ? <em>{cartCount}</em> : null}
          </Link>
        </div>
      </div>
    </header>
  );
}

function MobileTopBar({ onMore }) {
  const { basePath, cartCount } = useDm();
  return (
    <header className="dm-topbar">
      <Link
        to={`${basePath}/cart`}
        className="dm-icon-btn dm-icon-btn--cart"
        aria-label={`Cart, ${cartCount} items`}
      >
        <ShoppingBag size={20} strokeWidth={1.75} />
        {cartCount > 0 ? <em>{cartCount}</em> : null}
      </Link>
      <BrandMark />
      <button type="button" className="dm-icon-btn" aria-label="More" onClick={onMore}>
        <MenuIcon size={22} strokeWidth={1.75} />
      </button>
    </header>
  );
}

function BottomNav() {
  const { basePath, cartCount } = useDm();
  const items = [
    { to: basePath, end: true, label: "Home", icon: Home },
    { to: `${basePath}/menu`, label: "Menu", icon: MenuIcon, badge: cartCount },
    { to: `${basePath}/rewards`, label: "Rewards", icon: Gift },
    { to: `${basePath}/more`, label: "More", icon: MoreHorizontal },
  ];
  return (
    <nav className="dm-bottom-nav" aria-label="Primary">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.label}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `dm-nav-item${isActive ? " dm-nav-item--on" : ""}`
            }
          >
            <span className="dm-nav-icon-wrap">
              <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              {item.badge > 0 ? <em className="dm-nav-badge">{item.badge}</em> : null}
            </span>
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

function Shell({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { basePath, notice, cartToast, clearCartToast } = useDm();
  const hideBottom =
    /\/(product|cart|confirmed|rewards)/i.test(location.pathname) &&
    !/\/rewards$/i.test(location.pathname);

  const openSearch = () => navigate(`${basePath}/menu?focus=1`);

  return (
    <div className="dm-shell">
      <DesktopHeader onOpenSearch={openSearch} />
      <div className="dm-frame">
        <div className="dm-mobile-only">
          <MobileTopBar onMore={() => navigate(`${basePath}/more`)} />
        </div>
        {notice ? (
          <div className="dm-toast" role="status">
            {notice}
          </div>
        ) : null}
        {cartToast ? (
          <button
            type="button"
            className="dm-cart-toast"
            onClick={() => {
              clearCartToast();
              navigate(`${basePath}/cart`);
            }}
          >
            <span>
              {cartToast.qty} · Added to cart
            </span>
            <strong>
              View cart <ChevronRight size={16} aria-hidden="true" />
            </strong>
          </button>
        ) : null}
        <div className="dm-page">{children}</div>
        <div className={`dm-mobile-only${hideBottom ? " dm-hide" : ""}`}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pages                                                               */
/* ------------------------------------------------------------------ */

function HomePage() {
  const {
    basePath,
    tableNumber,
    tableLabel,
    products,
    rewardTiers,
    sendServiceRequest,
    serviceBusy,
    lastOrder,
  } = useDm();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const signature = products.find((p) => p.canSell !== false) || products[0];

  return (
    <section className="dm-screen dm-home" aria-label="Home">
      <div className="dm-home-desktop">
        <article className="dm-hero-card">
          <img src="/login-coffee.jpg" alt="" className="dm-hero-bg" />
          <div className="dm-hero-overlay" />
          <div className="dm-hero-content">
            <div className="dm-hero-chips">
              <span>DIGITAL MENU</span>
              {tableLabel ? <span>{tableLabel}</span> : <span>TAKEAWAY</span>}
            </div>
            <p className="dm-eyebrow">WELCOME TO</p>
            <h1>AMOONS</h1>
            <p className="dm-hero-tag">Good Coffee. Good Mood.</p>
            <div className="dm-hero-actions">
              <Link to={`${basePath}/menu`} className="dm-btn dm-btn--primary dm-btn--pill">
                Explore menu <ChevronRight size={18} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="dm-btn dm-btn--glass dm-btn--pill"
                onClick={() => navigate(`${basePath}/menu?focus=1`)}
              >
                Search items
              </button>
            </div>
          </div>
        </article>

        <div className="dm-home-side">
          {signature ? (
            <article className="dm-panel">
              <p className="dm-eyebrow">OUR SIGNATURE</p>
              <ProductArt
                name={signature.name}
                category={signature.category}
                imageUrl={signature.imageUrl}
                className="dm-signature-img"
              />
              <div className="dm-signature-row">
                <h2>{signature.name}</h2>
                <span className="dm-price-pill">{money(signature.price)}</span>
              </div>
              <Link
                to={`${basePath}/product/${signature.id}`}
                className="dm-text-link"
              >
                View dish <ChevronRight size={16} aria-hidden="true" />
              </Link>
            </article>
          ) : null}

          <article className="dm-panel">
            <div className="dm-panel-head">
              <p className="dm-eyebrow">AT YOUR TABLE</p>
              {tableLabel ? <span className="dm-table-badge">{tableLabel.replace("TABLE ", "Table ")}</span> : null}
            </div>
            <button
              type="button"
              className="dm-row-btn"
              disabled={!!serviceBusy}
              onClick={() => sendServiceRequest("call_waiter")}
            >
              <Bell size={18} /> Call waiter
            </button>
            <button
              type="button"
              className="dm-row-btn"
              disabled={!!serviceBusy}
              onClick={() => sendServiceRequest("request_bill")}
            >
              <Receipt size={18} /> Request bill
            </button>
          </article>

          <article className="dm-panel">
            <div className="dm-panel-head">
              <p className="dm-eyebrow">
                <Gift size={14} aria-hidden="true" /> Rewards
              </p>
              <Link to={`${basePath}/rewards`} className="dm-text-link">
                View all
              </Link>
            </div>
            <ul className="dm-reward-list">
              {(rewardTiers || []).map((tier) => (
                <li key={tier.points}>
                  <Star size={14} /> {tier.label} – {tier.points} pts
                </li>
              ))}
            </ul>
          </article>

          {lastOrder ? (
            <button
              type="button"
              className="dm-edit-order"
              onClick={() =>
                navigate(`${basePath}/confirmed`, { state: { order: lastOrder } })
              }
            >
              Edit {lastOrder.orderNumber}
            </button>
          ) : null}
        </div>
      </div>

      <div className="dm-home-mobile">
        <div className="dm-home-hero">
          <div className="dm-home-photo-wrap">
            <img src="/login-coffee.jpg" alt="" className="dm-home-photo" />
          </div>
          {tableNumber ? (
            <span className="dm-mobile-table-chip">Table {String(tableNumber).padStart(2, "0")}</span>
          ) : null}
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
          <Link
            to={`${basePath}/menu`}
            className="dm-btn dm-btn--primary dm-btn--pill"
          >
            Explore Menu <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </div>

        <label className="dm-search">
          <Search size={18} strokeWidth={1.75} aria-hidden="true" />
          <span className="dm-sr">Search items</span>
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              navigate(`${basePath}/menu?q=${encodeURIComponent(event.target.value)}`);
            }}
            placeholder="Search items..."
            inputMode="search"
          />
        </label>

        <div className="dm-quick-actions">
          <button
            type="button"
            className="dm-quick-pill"
            disabled={!!serviceBusy}
            onClick={() => sendServiceRequest("call_waiter")}
          >
            <Phone size={16} /> Call Waiter
          </button>
          <button
            type="button"
            className="dm-quick-pill"
            disabled={!!serviceBusy}
            onClick={() => sendServiceRequest("request_bill")}
          >
            <Receipt size={16} /> Request Bill
          </button>
        </div>
      </div>
    </section>
  );
}

function MenuPage() {
  const {
    basePath,
    products,
    categories,
    quickAdd,
    loading,
  } = useDm();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const [query, setQuery] = useState(params.get("q") || "");
  const [category, setCategory] = useState("All");
  const searchRef = useRef(null);

  useEffect(() => {
    if (new URLSearchParams(location.search).get("focus") === "1") {
      searchRef.current?.focus();
    }
  }, [location.search]);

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

  return (
    <section className="dm-screen dm-menu-page" aria-label="Menu">
      <div className="dm-menu-intro">
        <Link to={basePath} className="dm-back-link">
          <ArrowLeft size={16} /> Home
        </Link>
        <div className="dm-menu-intro-row">
          <div>
            <p className="dm-eyebrow">THE MENU</p>
            <h1>Crafted fresh.</h1>
            <p className="dm-muted">
              Search the full menu or browse by category. Every dish is prepared to order.
            </p>
          </div>
          <span className="dm-count-pill">{visible.length} dishes</span>
        </div>
      </div>

      <div className="dm-sticky-filters">
        <label className="dm-search dm-search--wide">
          <Search size={18} strokeWidth={1.75} aria-hidden="true" />
          <span className="dm-sr">Search for items</span>
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search items"
            inputMode="search"
          />
        </label>

        <div className="dm-chips" role="tablist" aria-label="Categories">
          {categories.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={category === name}
              className={`dm-chip${category === name ? " dm-chip--on" : ""}`}
              onClick={() => setCategory(name)}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="dm-filter-meta">
          <span>{visible.length} items</span>
          {category !== "All" ? (
            <button
              type="button"
              className="dm-text-link"
              onClick={() => setCategory("All")}
            >
              Show all categories
            </button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="dm-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="dm-card dm-skeleton" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="dm-empty">
          <p>No items found</p>
          <button type="button" className="dm-btn dm-btn--secondary" onClick={() => { setQuery(""); setCategory("All"); }}>
            Clear filters
          </button>
        </div>
      ) : (
        <div className="dm-grid">
          {visible.map((product) => (
            <article key={product.id} className="dm-card">
              <Link to={`${basePath}/product/${product.id}`} className="dm-card-link">
                <div className="dm-card-media">
                  <ProductArt
                    name={product.name}
                    category={product.category}
                    imageUrl={product.imageUrl}
                  />
                </div>
                <h3>{product.name}</h3>
                <p className="dm-card-price">{money(product.price)}</p>
              </Link>
              <button
                type="button"
                className="dm-add-btn"
                aria-label={`Add ${product.name}`}
                onClick={() => quickAdd(product)}
              >
                <span className="dm-add-btn-plus">
                  <Plus size={16} />
                </span>
                <span className="dm-add-btn-label">ADD</span>
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function ProductPage() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const {
    basePath,
    products,
    addDetailToCart,
  } = useDm();
  const product = products.find((p) => String(p.id) === String(productId));
  const [size, setSize] = useState("Regular");
  const [addons, setAddons] = useState([]);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);
  const [favorited, setFavorited] = useState(false);

  if (!product) {
    return <Navigate to={`${basePath}/menu`} replace />;
  }

  const sizeExtra = SIZE_OPTIONS.find((s) => s.id === size)?.extra || 0;
  const addonExtra = addons.reduce((sum, a) => sum + Number(a.price || 0), 0);
  const unit = roundMoney(Number(product.price) + sizeExtra + addonExtra);
  const total = roundMoney(unit * qty);

  const toggleAddon = (addon) => {
    setAddons((current) => {
      const exists = current.some((a) => a.id === addon.id);
      if (exists) return current.filter((a) => a.id !== addon.id);
      return [...current, addon];
    });
  };

  const onAdd = () => {
    addDetailToCart({
      product,
      size,
      addons,
      note,
      qty,
      unit,
      extraUnitPrice: sizeExtra + addonExtra,
    });
    navigate(`${basePath}/menu`);
  };

  return (
    <section className="dm-screen dm-product-page" aria-label="Product">
      <div className="dm-product-grid">
        <div className="dm-product-media-col">
          <button
            type="button"
            className="dm-glass-back"
            onClick={() => navigate(`${basePath}/menu`)}
          >
            <ArrowLeft size={16} /> Menu
          </button>
          <div className="dm-product-media">
            <ProductArt
              name={product.name}
              category={product.category}
              imageUrl={product.imageUrl}
            />
          </div>
        </div>

        <div className="dm-product-detail">
          <div className="dm-product-mobile-bar">
            <button type="button" className="dm-icon-btn" aria-label="Back" onClick={() => navigate(`${basePath}/menu`)}>
              <ArrowLeft size={20} />
            </button>
            <button
              type="button"
              className={`dm-icon-btn${favorited ? " dm-icon-btn--hot" : ""}`}
              aria-label="Favorite"
              onClick={() => setFavorited((v) => !v)}
            >
              <Heart size={20} fill={favorited ? "currentColor" : "none"} />
            </button>
          </div>

          <p className="dm-eyebrow">{product.category || "Menu"}</p>
          <h1>{product.name}</h1>
          <p className="dm-product-price">{money(unit)}</p>

          <h2 className="dm-section-label">Choose a size</h2>
          <div className="dm-size-row">
            {SIZE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`dm-chip${size === option.id ? " dm-chip--on" : ""}`}
                onClick={() => setSize(option.id)}
              >
                {option.label}
                {option.extra > 0 ? ` · +${money(option.extra)}` : ""}
              </button>
            ))}
          </div>

          <h2 className="dm-section-label">Add-ons</h2>
          <div className="dm-addon-list">
            {ADDON_OPTIONS.map((addon) => {
              const on = addons.some((a) => a.id === addon.id);
              return (
                <label key={addon.id} className={`dm-addon${on ? " dm-addon--on" : ""}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggleAddon(addon)}
                  />
                  <span>{addon.label}</span>
                  <strong>+{money(addon.price)}</strong>
                </label>
              );
            })}
          </div>

          <label className="dm-field">
            <span>Special instructions (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Less sugar, extra ice…"
              rows={3}
            />
          </label>

          <div className="dm-qty-row">
            <span>Quantity</span>
            <div className="dm-stepper">
              <button type="button" aria-label="Decrease" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
              <em>{qty}</em>
              <button type="button" aria-label="Increase" onClick={() => setQty((q) => q + 1)}>+</button>
            </div>
          </div>

          <button type="button" className="dm-btn dm-btn--primary dm-btn--wide" onClick={onAdd}>
            Add to Cart · {money(total)}
          </button>
        </div>
      </div>

      <div className="dm-product-sticky-bar">
        <div className="dm-stepper">
          <button type="button" aria-label="Decrease" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
          <em>{qty}</em>
          <button type="button" aria-label="Increase" onClick={() => setQty((q) => q + 1)}>+</button>
        </div>
        <button type="button" className="dm-btn dm-btn--primary" onClick={onAdd}>
          Add to Cart
        </button>
      </div>
    </section>
  );
}

function CartPage() {
  const {
    basePath,
    cart,
    cartCount,
    cartSubtotal,
    cartTax,
    cartTotal,
    updateQty,
    removeLine,
    clearCart,
    tableNumber,
    placeOrder,
    submitting,
    customer,
    setCustomer,
    toast,
  } = useDm();
  const checkoutRef = useRef(null);
  const [showCheckout, setShowCheckout] = useState(false);
  const [orderType, setOrderType] = useState(tableNumber ? "Dine-In" : "Takeaway");
  const [checkoutTable, setCheckoutTable] = useState(tableNumber || 1);
  const [paymentUi, setPaymentUi] = useState("Pay at Counter");
  const [fullName, setFullName] = useState(customer?.name || "");
  const [phone, setPhone] = useState(phoneLocalDigits(customer?.phone || ""));
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    setFullName(customer?.name || "");
    setPhone(phoneLocalDigits(customer?.phone || ""));
  }, [customer]);

  const tiers = customer?.rewardTiers || [];
  const selectedTier = tiers.find((t) => t.points === redeemPoints) || null;
  const discountAmount = selectedTier
    ? roundMoney((cartSubtotal * selectedTier.discountPercent) / 100)
    : 0;
  const afterDiscount = roundMoney(Math.max(0, cartSubtotal - discountAmount));
  const tax = roundMoney(afterDiscount * TAX_RATE);
  const payable = roundMoney(afterDiscount + tax);

  const lookupRewards = async () => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length !== 10) return;
    try {
      const result = await digitalMenuApi.register({
        name: fullName.trim() || "Guest",
        phone: `+92${digits}`,
      });
      setCustomer(result.customer);
      toast("Rewards loaded");
    } catch (problem) {
      setError(errorText(problem, "Could not load rewards."));
    }
  };

  const onPlace = async () => {
    setError("");
    if (orderType === "Dine-In" && !(checkoutTable >= 1)) {
      setError("Please select a table.");
      return;
    }
    if (!paymentUi) {
      setError("Select a payment method.");
      return;
    }
    try {
      await placeOrder({
        orderType,
        checkoutTable,
        paymentUi,
        customerName: fullName.trim() || customer?.name || "Guest",
        customerPhone: phone.replace(/\D/g, "").length === 10
          ? `+92${phone.replace(/\D/g, "")}`
          : customer?.phone,
        redeemPoints: selectedTier?.points || 0,
        amountPaid: payable,
      });
    } catch (problem) {
      setError(errorText(problem, "Could not place the order."));
    }
  };

  if (!cart.length) {
    return (
      <section className="dm-screen dm-empty-cart">
        <ShoppingBag size={40} strokeWidth={1.4} />
        <h1>Your cart is empty</h1>
        <p>Add something delicious from the menu.</p>
        <Link to={`${basePath}/menu`} className="dm-btn dm-btn--primary dm-btn--pill">
          Explore Menu
        </Link>
      </section>
    );
  }

  return (
    <section className="dm-screen dm-cart-page" aria-label="Cart">
      <div className={`dm-cart-layout${showCheckout ? " dm-cart-layout--checkout" : ""}`}>
        <div className="dm-cart-main">
          <Link to={`${basePath}/menu`} className="dm-back-link">
            <ArrowLeft size={16} /> Menu
          </Link>
          <p className="dm-eyebrow">YOUR SELECTION</p>
          <div className="dm-cart-title-row">
            <h1>Your cart</h1>
            <button type="button" className="dm-icon-btn" aria-label="Clear cart" onClick={clearCart}>
              <Trash2 size={18} />
            </button>
          </div>
          <p className="dm-muted">{cartCount} item{cartCount === 1 ? "" : "s"} ready for the kitchen.</p>

          <ul className="dm-cart-list">
            {cart.map((line) => (
              <li key={line.id} className="dm-cart-item">
                <ProductArt
                  name={line.name}
                  category={line.category}
                  imageUrl={line.imageUrl}
                  className="dm-cart-thumb"
                />
                <div className="dm-cart-item-body">
                  <h3>{line.name}</h3>
                  <p>{line.size}{line.addons?.length ? ` · ${line.addons.map((a) => a.label).join(", ")}` : ""}</p>
                  <div className="dm-stepper">
                    <button type="button" onClick={() => updateQty(line.id, -1)}>−</button>
                    <em>{line.quantity}</em>
                    <button type="button" onClick={() => updateQty(line.id, 1)}>+</button>
                  </div>
                </div>
                <div className="dm-cart-item-side">
                  <strong>{money(line.price * line.quantity)}</strong>
                  <button type="button" aria-label="Remove" onClick={() => removeLine(line.id)}>
                    <Trash2 size={16} color="#b42318" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div ref={checkoutRef} className={`dm-checkout-block${showCheckout ? " is-open" : ""}`}>
            <h2>Your details</h2>
            <div className="dm-form-grid">
              <label className="dm-field">
                <span>Full name (optional)</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" />
              </label>
              <label className="dm-field">
                <span>Phone number (optional)</span>
                <div className="dm-phone-row">
                  <span className="dm-phone-prefix">🇵🇰 +92</span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    onBlur={lookupRewards}
                    placeholder="300 1234567"
                    inputMode="numeric"
                  />
                </div>
              </label>
            </div>

            <h2>How are you dining?</h2>
            <div className="dm-dine-toggle">
              <button
                type="button"
                className={orderType === "Dine-In" ? "on" : ""}
                onClick={() => setOrderType("Dine-In")}
              >
                <UtensilsCrossed size={18} /> Dine-in
              </button>
              <button
                type="button"
                className={orderType === "Takeaway" ? "on" : ""}
                onClick={() => setOrderType("Takeaway")}
              >
                <ShoppingBag size={18} /> Takeaway
              </button>
            </div>

            {orderType === "Dine-In" ? (
              <label className="dm-field">
                <span>Table</span>
                <select
                  value={checkoutTable}
                  onChange={(e) => setCheckoutTable(Number(e.target.value))}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      Table {n}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <h2>Payment method</h2>
            <p className="dm-helper">
              This choice is sent with the order. Payment is taken at the café and is not charged in the app.
            </p>
            <div className="dm-pay-grid">
              {PAYMENT_OPTIONS.map((opt) => {
                const Icon =
                  opt.id === "Cash"
                    ? Banknote
                    : opt.id === "Card"
                      ? CreditCard
                      : opt.id === "Digital Payment"
                        ? Smartphone
                        : Wallet;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`dm-pay-card${paymentUi === opt.id ? " on" : ""}`}
                    onClick={() => setPaymentUi(opt.id)}
                  >
                    <Icon size={20} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <article className="dm-panel dm-rewards-panel">
              <h2>AMOONS Rewards</h2>
              {!customer ? (
                <p className="dm-muted">
                  Add your phone number above to check your points and apply rewards.
                </p>
              ) : (
                <>
                  <p>
                    You have <strong>{customer.points || 0}</strong> points.
                  </p>
                  <div className="dm-redeem-list">
                    <label className={`dm-addon${redeemPoints === 0 ? " dm-addon--on" : ""}`}>
                      <input
                        type="radio"
                        name="redeem"
                        checked={redeemPoints === 0}
                        onChange={() => setRedeemPoints(0)}
                      />
                      <span>No reward</span>
                    </label>
                    {tiers.map((tier) => {
                      const ok = (customer.points || 0) >= tier.points;
                      return (
                        <label
                          key={tier.points}
                          className={`dm-addon${redeemPoints === tier.points ? " dm-addon--on" : ""}${!ok ? " is-disabled" : ""}`}
                        >
                          <input
                            type="radio"
                            name="redeem"
                            disabled={!ok}
                            checked={redeemPoints === tier.points}
                            onChange={() => setRedeemPoints(tier.points)}
                          />
                          <span>
                            {tier.label} – {tier.points} pts
                          </span>
                          {!ok ? (
                            <em>Need {tier.points - (customer.points || 0)} more</em>
                          ) : (
                            <strong>Available</strong>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </article>

            {error ? <p className="dm-inline-error">{error}</p> : null}
          </div>
        </div>

        <aside className="dm-summary-card">
          <p className="dm-eyebrow">ORDER SUMMARY</p>
          <h2>Almost there</h2>
          {!showCheckout ? (
            <>
              <div className="dm-summary-row">
                <span>Subtotal</span>
                <span>{money(cartSubtotal)}</span>
              </div>
              <div className="dm-summary-row">
                <span>Tax (10%)</span>
                <span>{money(cartTax)}</span>
              </div>
              <div className="dm-summary-row dm-summary-row--total">
                <span>Total</span>
                <span>{money(cartTotal)}</span>
              </div>
              <button
                type="button"
                className="dm-btn dm-btn--primary dm-btn--wide"
                onClick={() => {
                  setShowCheckout(true);
                  window.setTimeout(
                    () => checkoutRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
                    50
                  );
                }}
              >
                Proceed to Checkout <ChevronRight size={18} />
              </button>
              <Link to={`${basePath}/menu`} className="dm-text-link center">
                Add more items
              </Link>
            </>
          ) : (
            <>
              <ul className="dm-summary-items">
                {cart.map((line) => (
                  <li key={line.id}>
                    <span>
                      {line.quantity}× {line.name}
                    </span>
                    <span>{money(line.price * line.quantity)}</span>
                  </li>
                ))}
              </ul>
              <div className="dm-summary-row">
                <span>Original amount</span>
                <span>{money(cartSubtotal)}</span>
              </div>
              <div className="dm-summary-row">
                <span>Tax (10%)</span>
                <span>{money(tax)}</span>
              </div>
              {discountAmount > 0 ? (
                <div className="dm-summary-row dm-summary-row--discount">
                  <span>Reward discount</span>
                  <span>−{money(discountAmount)}</span>
                </div>
              ) : null}
              <div className="dm-summary-row dm-summary-row--total">
                <span>Final payable amount</span>
                <span>{money(payable)}</span>
              </div>
              <button
                type="button"
                className="dm-btn dm-btn--primary dm-btn--wide"
                disabled={submitting || (orderType === "Dine-In" && !checkoutTable)}
                onClick={onPlace}
              >
                {submitting ? "Placing…" : `Place Order · ${money(payable)}`}
              </button>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}

function ConfirmedPage() {
  const { basePath, confirmation, setConfirmation } = useDm();
  const location = useLocation();
  const order = confirmation || location.state?.order || loadLastOrder();

  if (!order) {
    return <Navigate to={basePath} replace />;
  }

  return (
    <section className="dm-screen dm-confirmed" aria-label="Order confirmed">
      <LeafDecor />
      <div className="dm-check-circle" aria-hidden="true">
        <Check size={36} strokeWidth={2.5} color="#fff" />
      </div>
      <h1>Order is Confirmed</h1>
      <p>Your order has been sent to the AMOONS kitchen.</p>
      <article className="dm-panel dm-confirm-card">
        <div>
          <span>Order ID</span>
          <strong>{order.orderNumber || `#${order.orderId}`}</strong>
        </div>
        <div>
          <span>Table Number</span>
          <strong>{order.tableNumber ? String(order.tableNumber).padStart(2, "0") : "—"}</strong>
        </div>
        <div>
          <span>Estimated Preparation Time</span>
          <strong>15 – 25 minutes</strong>
        </div>
      </article>
      <article className="dm-panel">
        <Gift size={22} />
        <p>Enjoyed your order? Create your rewards account and get 10 bonus points!</p>
      </article>
      <Link
        to={`${basePath}/rewards`}
        className="dm-btn dm-btn--primary dm-btn--pill dm-btn--wide"
      >
        Create Account · Get 10 Points
      </Link>
      <Link
        to={basePath}
        className="dm-btn dm-btn--secondary dm-btn--pill dm-btn--wide"
        onClick={() => setConfirmation(null)}
      >
        <Home size={16} /> Back to Home Page
      </Link>
    </section>
  );
}

function RewardsPage() {
  const {
    basePath,
    customer,
    setCustomer,
    toast,
  } = useDm();
  const [phone, setPhone] = useState(phoneLocalDigits(customer?.phone || ""));
  const [name, setName] = useState(customer?.name || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const join = async () => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length !== 10) {
      setError("Enter a valid 10-digit mobile number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await digitalMenuApi.register({
        name: name.trim() || "Guest",
        phone: `+92${digits}`,
      });
      setCustomer(result.customer);
      toast(
        result.created
          ? `Account ready · +${result.signupBonus || 10} pts`
          : "Welcome back"
      );
    } catch (problem) {
      setError(errorText(problem, "Could not join rewards."));
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    setCustomerToken("");
    setCustomer(null);
    setPhone("");
  };

  if (customer) {
    const tiers = customer.rewardTiers || [];
    return (
      <section className="dm-screen dm-rewards-page" aria-label="My Rewards">
        <Link to={basePath} className="dm-back-link">
          <ArrowLeft size={16} /> Back
        </Link>
        <p className="dm-eyebrow">AMOONS REWARDS</p>
        <h1>My Rewards</h1>
        <p className="dm-muted">+92 {phoneLocalDigits(customer.phone)}</p>

        <article className="dm-panel dm-points-card">
          <p className="dm-eyebrow">TOTAL POINTS</p>
          <h2>{customer.points || 0} Points</h2>
          <p>Earn {customer.pointsPerOrder || 10} points on every accepted order</p>
          <Link to={`${basePath}/rewards/history`} className="dm-text-link">
            Points History <ChevronRight size={16} />
          </Link>
        </article>

        <h2 className="dm-section-label">Available Rewards</h2>
        <div className="dm-reward-cards">
          {tiers.map((tier) => {
            const need = Math.max(0, tier.points - (customer.points || 0));
            return (
              <article key={tier.points} className="dm-panel">
                <Crown size={18} />
                <h3>{tier.label}</h3>
                <p>{tier.points} Points</p>
                <strong>{need > 0 ? `You need ${need} more points` : "Available"}</strong>
              </article>
            );
          })}
        </div>

        <button type="button" className="dm-text-link" onClick={logout}>
          Use a different number
        </button>
      </section>
    );
  }

  return (
    <section className="dm-screen dm-rewards-page" aria-label="Join Rewards">
      <div className="dm-rewards-close">
        <Link to={basePath} className="dm-icon-btn" aria-label="Close">
          <X size={20} />
        </Link>
      </div>
      <LeafDecor />
      <BrandMark />
      <div className="dm-gift-hero" aria-hidden="true">
        <Gift size={48} strokeWidth={1.4} />
      </div>
      <p className="dm-eyebrow">AMOONS REWARDS</p>
      <h1>Join AMOONS Rewards</h1>
      <p className="dm-muted">
        Collect points on your orders and unlock drinks, desserts, and discounts. Your contact number is your rewards account — enter it anytime to restore your points.
      </p>

      <article className="dm-panel dm-bonus-banner">
        Enjoyed your order? Get 10 bonus points when you create your account.
      </article>

      <label className="dm-field">
        <span>Contact Number</span>
        <div className="dm-phone-row">
          <span className="dm-phone-prefix">🇵🇰 +92</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            placeholder="300 1234567"
            inputMode="numeric"
          />
        </div>
        <small className="dm-helper">
          Pakistan (+92) is available. Returning guests: enter the same number to load your existing points.
        </small>
      </label>

      <label className="dm-field">
        <span>Name (optional)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
      </label>

      {error ? <p className="dm-inline-error">{error}</p> : null}

      <button
        type="button"
        className="dm-btn dm-btn--primary dm-btn--pill dm-btn--wide"
        disabled={busy}
        onClick={join}
      >
        {busy ? "Please wait…" : "Create Account · Get 10 Points"}
        {!busy ? <ChevronRight size={18} /> : null}
      </button>

      <div className="dm-benefit-row">
        <div>
          <Star size={18} />
          <span>Earn Points</span>
        </div>
        <div>
          <Gift size={18} />
          <span>Get Rewards</span>
        </div>
        <div>
          <Crown size={18} />
          <span>Exclusive Offers</span>
        </div>
      </div>
    </section>
  );
}

function PointsHistoryPage() {
  const { basePath, customer } = useDm();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const data = await digitalMenuApi.pointsHistory();
        if (active) setEntries(data.entries || []);
      } catch (problem) {
        if (active) setError(errorText(problem, "Could not load history."));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!customer) {
    return <Navigate to={`${basePath}/rewards`} replace />;
  }

  return (
    <section className="dm-screen dm-history-page" aria-label="Points History">
      <div className="dm-history-actions">
        <Link to={`${basePath}/rewards`} className="dm-btn dm-btn--secondary dm-btn--pill">
          ← Back to My Rewards
        </Link>
        <Link to={basePath} className="dm-btn dm-btn--secondary dm-btn--pill">
          Back to Home
        </Link>
      </div>
      <h1>Points History</h1>
      {loading ? <p className="dm-muted">Loading…</p> : null}
      {error ? <p className="dm-inline-error">{error}</p> : null}
      {!loading && !entries.length ? (
        <div className="dm-empty">
          <p>No points activity yet.</p>
        </div>
      ) : (
        <ul className="dm-history-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <div>
                <strong>{entry.reason}</strong>
                <span>
                  {entry.createdAt
                    ? new Date(entry.createdAt).toLocaleString()
                    : ""}
                  {entry.orderNumber ? ` · ${entry.orderNumber}` : ""}
                </span>
                {entry.note ? <em>{entry.note}</em> : null}
              </div>
              <strong className={entry.points > 0 ? "pos" : "neg"}>
                {entry.points > 0 ? "+" : ""}
                {entry.points}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MorePage() {
  const {
    basePath,
    sendServiceRequest,
    serviceBusy,
    lastOrder,
  } = useDm();
  return (
    <section className="dm-screen dm-more-page" aria-label="More">
      <h1>More</h1>
      <button
        type="button"
        className="dm-row-btn"
        disabled={!!serviceBusy}
        onClick={() => sendServiceRequest("call_waiter")}
      >
        <Phone size={18} /> Call Waiter
      </button>
      <button
        type="button"
        className="dm-row-btn"
        disabled={!!serviceBusy}
        onClick={() => sendServiceRequest("request_bill")}
      >
        <Receipt size={18} /> Request Bill
      </button>
      <a className="dm-row-btn" href="tel:+923001234567">
        <Phone size={18} /> About / Contact
      </a>
      {lastOrder ? (
        <Link to={`${basePath}/confirmed`} state={{ order: lastOrder }} className="dm-row-btn">
          <Receipt size={18} /> Order {lastOrder.orderNumber}
        </Link>
      ) : (
        <div className="dm-row-btn is-static">
          <Receipt size={18} /> No recent order
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Provider + router                                                   */
/* ------------------------------------------------------------------ */

function DigitalMenuProvider({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const tableNumber = parseTableFromPath(location.pathname);
  const basePath = digitalMenuBasePath(location.pathname);
  const tableLabel = formatTableLabel(tableNumber);

  const [loading, setLoading] = useState(true);
  const [fatal, setFatal] = useState("");
  const [catalogue, setCatalogue] = useState(null);
  const [cart, setCart] = useState(() => loadCart(tableNumber));
  const [customer, setCustomer] = useState(null);
  const [notice, setNotice] = useState("");
  const [cartToast, setCartToast] = useState(null);
  const [serviceBusy, setServiceBusy] = useState("");
  const [serviceCooldownUntil, setServiceCooldownUntil] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [lastOrder, setLastOrder] = useState(() => loadLastOrder());
  const toastTimer = useRef(null);
  const cartToastTimer = useRef(null);

  useEffect(() => {
    setCart(loadCart(tableNumber));
  }, [tableNumber]);

  useEffect(() => {
    saveCart(tableNumber, cart);
  }, [cart, tableNumber]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setFatal("");
      try {
        const data = await digitalMenuApi.catalogue(tableNumber);
        if (!active) return;
        setCatalogue(data);
        if (getCustomerToken()) {
          try {
            const me = await digitalMenuApi.me();
            if (active && me?.customer) setCustomer(me.customer);
          } catch {
            /* guest ok */
          }
        }
      } catch (problem) {
        if (active) setFatal(errorText(problem, "Could not load the digital menu."));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [tableNumber]);

  const toast = useCallback((message) => {
    setNotice(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNotice(""), 2400);
  }, []);

  const showCartToast = useCallback((qty = 1) => {
    setCartToast({ qty });
    if (cartToastTimer.current) window.clearTimeout(cartToastTimer.current);
    cartToastTimer.current = window.setTimeout(() => setCartToast(null), 3500);
  }, []);

  const clearCartToast = useCallback(() => setCartToast(null), []);

  const products = catalogue?.products || [];
  const categories = useMemo(
    () => ["All", ...(catalogue?.categories || []).map((c) => c.name)],
    [catalogue]
  );
  const rewardTiers = catalogue?.rewardTiers || customer?.rewardTiers || [];

  const cartCount = cart.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  const cartSubtotal = cart.reduce(
    (sum, line) => sum + Number(line.quantity || 0) * Number(line.price || 0),
    0
  );
  const cartTax = roundMoney(cartSubtotal * TAX_RATE);
  const cartTotal = roundMoney(cartSubtotal + cartTax);

  const pushCartLine = useCallback((line) => {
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
  }, []);

  const quickAdd = useCallback(
    (product) => {
      const size = "Regular";
      const addons = [];
      const note = "";
      const id = lineKey(product.id, size, addons, note);
      pushCartLine({
        id,
        productId: product.id,
        name: product.name,
        price: Number(product.price) || 0,
        basePrice: Number(product.price) || 0,
        size,
        addons,
        note,
        quantity: 1,
        imageUrl: product.imageUrl,
        category: product.category,
        extraUnitPrice: 0,
        displayName: buildDisplayName(product.name, size, addons),
      });
      showCartToast(1);
      toast(`${product.name} added`);
    },
    [pushCartLine, showCartToast, toast]
  );

  const addDetailToCart = useCallback(
    ({ product, size, addons, note, qty, unit, extraUnitPrice }) => {
      const id = lineKey(product.id, size, addons, note);
      pushCartLine({
        id,
        productId: product.id,
        name: product.name,
        price: unit,
        basePrice: Number(product.price) || 0,
        size,
        addons,
        note: String(note || "").trim(),
        quantity: qty,
        imageUrl: product.imageUrl,
        category: product.category,
        extraUnitPrice,
        displayName: buildDisplayName(product.name, size, addons),
      });
      showCartToast(qty);
      toast("Added to cart");
    },
    [pushCartLine, showCartToast, toast]
  );

  const updateQty = useCallback((id, delta) => {
    setCart((current) =>
      current
        .map((line) =>
          line.id === id
            ? { ...line, quantity: Math.max(0, line.quantity + delta) }
            : line
        )
        .filter((line) => line.quantity > 0)
    );
  }, []);

  const removeLine = useCallback((id) => {
    setCart((current) => current.filter((line) => line.id !== id));
  }, []);

  const clearCart = useCallback(() => {
    if (!cart.length) return;
    if (window.confirm("Clear your cart?")) setCart([]);
  }, [cart.length]);

  const sendServiceRequest = useCallback(
    async (type) => {
      if (!tableNumber) {
        toast("Open a table QR link to call staff.");
        return;
      }
      if (Date.now() < serviceCooldownUntil) {
        toast("Request sent");
        return;
      }
      setServiceBusy(type);
      try {
        const result = await digitalMenuApi.serviceRequest({
          tableNumber,
          type,
        });
        setServiceCooldownUntil(Date.now() + SERVICE_COOLDOWN_MS);
        toast(
          result?.message ||
            (type === "call_waiter" ? "Waiter called" : "Bill requested")
        );
      } catch (problem) {
        toast(errorText(problem, "Could not send request."));
      } finally {
        setServiceBusy("");
      }
    },
    [serviceCooldownUntil, tableNumber, toast]
  );

  const placeOrder = useCallback(
    async ({
      orderType,
      checkoutTable,
      paymentUi,
      customerName,
      customerPhone,
      redeemPoints,
      amountPaid,
    }) => {
      if (!cart.length || submitting) return;
      setSubmitting(true);
      try {
        const pay =
          PAYMENT_OPTIONS.find((p) => p.id === paymentUi) || PAYMENT_OPTIONS[0];
        const clientOrderKey = `dm-${tableNumber || "x"}-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}`;
        const result = await digitalMenuApi.placeOrder({
          tableNumber:
            orderType === "Dine-In"
              ? checkoutTable
              : tableNumber || checkoutTable || 1,
          customerName,
          customerPhone,
          paymentMethod: pay.api,
          orderType: orderType === "Takeaway" ? "Takeaway" : "Dine-In",
          redeemPoints: redeemPoints || 0,
          amountPaid,
          clientOrderKey,
          items: cart.map((line) => ({
            productId: line.productId,
            name: line.name,
            quantity: line.quantity,
            displayName: line.displayName || line.name,
            extraUnitPrice: Number(line.extraUnitPrice) || 0,
          })),
        });
        const order = result.order;
        setConfirmation(order);
        saveLastOrder(order);
        setLastOrder(loadLastOrder());
        setCart([]);
        saveCart(tableNumber, []);
        if (getCustomerToken()) {
          try {
            const me = await digitalMenuApi.me();
            if (me?.customer) setCustomer(me.customer);
          } catch {
            /* ignore */
          }
        }
        navigate(`${basePath}/confirmed`, { state: { order } });
        return order;
      } catch (problem) {
        throw problem;
      } finally {
        setSubmitting(false);
      }
    },
    [basePath, cart, navigate, submitting, tableNumber]
  );

  const value = {
    basePath,
    tableNumber,
    tableLabel,
    loading,
    catalogue,
    products,
    categories,
    rewardTiers,
    cart,
    cartCount,
    cartSubtotal,
    cartTax,
    cartTotal,
    customer,
    setCustomer,
    notice,
    toast,
    cartToast,
    clearCartToast,
    serviceBusy,
    sendServiceRequest,
    quickAdd,
    addDetailToCart,
    updateQty,
    removeLine,
    clearCart,
    placeOrder,
    submitting,
    confirmation,
    setConfirmation,
    lastOrder,
  };

  if (loading) {
    return (
      <div className="dm-shell">
        <div className="dm-frame dm-frame--center">
          <div className="dm-loader">Loading AMOONS menu…</div>
        </div>
      </div>
    );
  }

  if (fatal) {
    return (
      <div className="dm-shell">
        <div className="dm-frame dm-frame--center">
          <div className="dm-error-card">
            <h1>Menu unavailable</h1>
            <p>{fatal}</p>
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

  return <DmContext.Provider value={value}>{children}</DmContext.Provider>;
}

export default function DigitalMenu() {
  return (
    <DigitalMenuProvider>
      <Shell>
        <Routes>
          <Route index element={<HomePage />} />
          <Route path="menu" element={<MenuPage />} />
          <Route path="product/:productId" element={<ProductPage />} />
          <Route path="cart" element={<CartPage />} />
          <Route path="confirmed" element={<ConfirmedPage />} />
          <Route path="rewards" element={<RewardsPage />} />
          <Route path="rewards/history" element={<PointsHistoryPage />} />
          <Route path="more" element={<MorePage />} />
          <Route path="*" element={<Navigate to="" replace />} />
        </Routes>
      </Shell>
    </DigitalMenuProvider>
  );
}
