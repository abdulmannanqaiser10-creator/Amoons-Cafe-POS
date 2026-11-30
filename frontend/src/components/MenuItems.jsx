/**
 * Text-first till product cards. Availability comes from the API (`canSell`).
 */
function MenuItems({ items, addToCart, cart = [] }) {
  const quantityOf = (id) => {
    const line = cart.find((item) => item.id === id);
    return line ? line.quantity : 0;
  };

  return (
    <div className="pos-grid">
      {items.map((item) => {
        const quantity = quantityOf(item.id);
        const soldOut = item.canSell === false;

        return (
          <button
            key={item.id}
            type="button"
            className={`pos-card pos-card--text${soldOut ? " pos-card--off" : ""}`}
            onClick={() => !soldOut && addToCart(item)}
            disabled={soldOut}
            aria-label={
              soldOut
                ? `${item.name} is unavailable`
                : `Add ${item.name} to order`
            }
          >
            <span className="pos-card-body">
              <span className="pos-card-name">{item.name}</span>
              {item.description ? (
                <span className="pos-card-desc">{item.description}</span>
              ) : null}
              <span className="pos-card-price">
                Rs. {Number(item.price || 0).toFixed(2)}
              </span>
              {item.trackStock && !soldOut ? (
                <span className="pos-card-stock">{item.stock} left</span>
              ) : null}
            </span>

            <span
              className={`pos-card-badge${
                soldOut
                  ? " pos-card-badge--out"
                  : quantity > 0
                    ? " pos-card-badge--on"
                    : ""
              }`}
              aria-hidden="true"
            >
              {soldOut ? "Out" : quantity > 0 ? quantity : "+"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default MenuItems;
