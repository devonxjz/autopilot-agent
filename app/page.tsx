"use client";

import { useMemo, useState } from "react";

const products = [
  { id: "beans", name: "Vietnamese Robusta Beans", price: 180_000, quantity: 1 },
  { id: "filter", name: "Phin Filter Set", price: 90_000, quantity: 1 },
];

const couponCode = "SAVE10";
const discountRate = 0.1;

function formatVnd(amount: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function Home() {
  const [couponInput, setCouponInput] = useState("");
  const [couponApplied, setCouponApplied] = useState(false);
  const [confirmationTotal, setConfirmationTotal] = useState<number | null>(null);

  const subtotal = useMemo(
    () =>
      products.reduce(
        (total, product) => total + product.price * product.quantity,
        0,
      ),
    [],
  );
  const discount = couponApplied ? Math.round(subtotal * discountRate) : 0;
  const total = subtotal - discount;

  function applyCoupon() {
    setCouponApplied(couponInput.trim().toUpperCase() === couponCode);
    setConfirmationTotal(null);
  }

  function checkout() {
    // Intentional test fixture: recreate the known regression where checkout
    // confirms the subtotal and drops the previously applied coupon discount.
    setConfirmationTotal(subtotal);
  }

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-10 text-slate-100">
      <section className="mx-auto flex max-w-4xl flex-col gap-8 rounded-3xl border border-slate-800 bg-slate-900 p-8 shadow-2xl">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">
            Reference Shop
          </p>
          <h1 className="text-4xl font-bold tracking-tight">
            Checkout release fixture
          </h1>
          <p className="max-w-2xl text-slate-300">
            Deterministic cart used by Autopilot Agent to verify that a coupon
            applied before checkout is preserved in the final order total.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-[1fr_22rem]">
          <section
            aria-labelledby="cart-heading"
            className="rounded-2xl border border-slate-800 bg-slate-950/60 p-6"
          >
            <h2 id="cart-heading" className="text-2xl font-semibold">
              Cart
            </h2>
            <ul className="mt-5 space-y-4">
              {products.map((product) => (
                <li
                  key={product.id}
                  className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4 last:border-0"
                >
                  <div>
                    <p className="font-medium">{product.name}</p>
                    <p className="text-sm text-slate-400">
                      Qty {product.quantity}
                    </p>
                  </div>
                  <p>{formatVnd(product.price * product.quantity)}</p>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="summary-heading"
            className="rounded-2xl border border-slate-800 bg-slate-950/60 p-6"
          >
            <h2 id="summary-heading" className="text-2xl font-semibold">
              Order summary
            </h2>

            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex justify-between">
                <dt>Subtotal</dt>
                <dd data-testid="subtotal">{formatVnd(subtotal)}</dd>
              </div>
              <div className="flex justify-between text-emerald-300">
                <dt>Coupon discount</dt>
                <dd data-testid="discount">-{formatVnd(discount)}</dd>
              </div>
              <div className="flex justify-between border-t border-slate-800 pt-3 text-lg font-semibold">
                <dt>Total</dt>
                <dd data-testid="cart-total">{formatVnd(total)}</dd>
              </div>
            </dl>

            <div className="mt-6 flex gap-2">
              <label className="sr-only" htmlFor="coupon">
                Coupon code
              </label>
              <input
                id="coupon"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-cyan-300"
                value={couponInput}
                onChange={(event) => setCouponInput(event.target.value)}
                placeholder="Coupon code"
              />
              <button
                className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950"
                type="button"
                onClick={applyCoupon}
              >
                Apply
              </button>
            </div>
            <p
              className="mt-2 min-h-5 text-sm text-emerald-300"
              data-testid="coupon-status"
            >
              {couponApplied ? "Coupon SAVE10 applied" : ""}
            </p>

            <button
              className="mt-4 w-full rounded-xl bg-emerald-400 px-4 py-3 font-semibold text-slate-950"
              type="button"
              onClick={checkout}
            >
              Checkout
            </button>

            {confirmationTotal !== null ? (
              <div
                className="mt-5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4"
                role="status"
              >
                <p className="text-sm text-emerald-200">Order confirmed</p>
                <p className="text-xl font-semibold" data-testid="order-total">
                  {formatVnd(confirmationTotal)}
                </p>
              </div>
            ) : null}
          </section>
        </div>
      </section>
    </main>
  );
}
