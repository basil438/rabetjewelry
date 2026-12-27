import { PAYMENT_CONFIG } from "../config/payment.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatKes(amount) {
  return `KES ${Number(amount || 0).toLocaleString("en-KE")}`;
}

function buildInvoiceBodyHtml(order, { showClose = true } = {}) {
  const isPaid = String(order?.status || "").toLowerCase() === "paid";
  const docTitle = isPaid ? "OFFICIAL INVOICE / RECEIPT" : "PROFORMA INVOICE";
  const items = Array.isArray(order?.items) ? order.items : [];
  const holdHours = Number(order?.holdHours ?? PAYMENT_CONFIG.holdHours ?? 24);
  const orderRef = order?.orderId || order?.trackingCode || "ORDER";

  const rowsHtml = items
    .map((item) => {
      const qty = Math.max(1, Number(item.qty || 1));
      const unit = Number(item.priceKes ?? item.price ?? 0);
      const variantHtml = item.variant
        ? ` <small>(${escapeHtml(item.variant)})</small>`
        : "";
      return `
        <tr>
          <td>${escapeHtml(item.title || item.name || "Jewelry Item")}${variantHtml}</td>
          <td class="num">${qty}</td>
          <td class="num">${escapeHtml(formatKes(unit))}</td>
          <td class="num">${escapeHtml(formatKes(qty * unit))}</td>
        </tr>
      `;
    })
    .join("");

  const paymentMeta = isPaid
    ? `<p><strong>M-Pesa Code:</strong> ${escapeHtml(order.mpesaCode || "Verified")}</p>
       <p><strong>Verified Amount:</strong> ${escapeHtml(formatKes(order.verifiedAmountKes ?? order.totalKes))}</p>`
    : `<p><strong>Pay via M-Pesa Pochi la Biashara:</strong> ${escapeHtml(order.pochiPhone || PAYMENT_CONFIG.pochiPhone)}</p>
       <p><strong>Hold Window:</strong> ${holdHours} hours (attach M-Pesa confirmation in WhatsApp)</p>`;

  return `
    <div class="rj-inv-head">
      <div>
        <div class="rj-inv-brand">RABET JEWELRY</div>
        <div>${escapeHtml(docTitle)}</div>
      </div>
      <div style="text-align:right;">
        <span class="rj-inv-badge ${isPaid ? "is-paid" : "is-pending"}">${escapeHtml(String(order?.status || "pending").toUpperCase())}</span>
        <div style="margin-top:6px;font-size:13px;"><strong>Order:</strong> ${escapeHtml(orderRef)}</div>
      </div>
    </div>

    <div class="rj-inv-meta">
      <p><strong>Customer:</strong> ${escapeHtml(order?.userEmail || order?.userId || "Customer")}</p>
      ${paymentMeta}
      ${order?.customerNote ? `<p><strong>Note:</strong> ${escapeHtml(order.customerNote)}</p>` : ""}
    </div>

    <table class="rj-inv-table">
      <thead>
        <tr><th>Item</th><th class="num">Qty</th><th class="num">Unit</th><th class="num">Line Total</th></tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="rj-inv-totals">
      <div><span>Subtotal</span><span>${escapeHtml(formatKes(order?.subtotalKes))}</span></div>
      <div><span>Delivery</span><span>${escapeHtml(formatKes(order?.deliveryFeeKes || 0))}</span></div>
      <div class="grand"><span>Total</span><span>${escapeHtml(formatKes(order?.totalKes))}</span></div>
    </div>

    <div class="rj-inv-actions no-print">
      <button type="button" data-inv-print style="padding:10px 18px;font-weight:700;cursor:pointer;">Print / Save PDF</button>
      ${showClose ? `<button type="button" data-inv-close style="padding:10px 18px;cursor:pointer;">Close</button>` : ""}
    </div>
  `;
}

export function buildInvoiceHtml(order) {
  const isPaid = String(order?.status || "").toLowerCase() === "paid";
  const docTitle = isPaid ? "OFFICIAL INVOICE / RECEIPT" : "PROFORMA INVOICE";
  const orderRef = order?.orderId || order?.trackingCode || "ORDER";
  const bodyHtml = buildInvoiceBodyHtml(order, { showClose: false }).replace(
    "data-inv-print",
    'onclick="window.print()"'
  );

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)} — ${escapeHtml(orderRef)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 32px; color: #141418; }
    .rj-inv-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #141418; padding-bottom: 16px; }
    .rj-inv-brand { font-size: 24px; font-weight: 700; letter-spacing: 0.14em; }
    .rj-inv-badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fef3c7; color: #92400e; }
    .rj-inv-badge.is-paid { background: #dcfce7; color: #166534; }
    .rj-inv-table { width: 100%; border-collapse: collapse; margin-top: 24px; }
    .rj-inv-table th, .rj-inv-table td { padding: 10px 8px; border-bottom: 1px solid #e5e7eb; text-align: left; }
    .rj-inv-table th { font-size: 12px; text-transform: uppercase; color: #52525b; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .rj-inv-totals { margin-top: 18px; margin-left: auto; width: 300px; }
    .rj-inv-totals div { display: flex; justify-content: space-between; padding: 6px 0; }
    .rj-inv-totals .grand { font-weight: 700; font-size: 16px; border-top: 2px solid #141418; padding-top: 10px; }
    .rj-inv-meta { margin-top: 22px; padding: 14px; background: #f8fafc; border-radius: 10px; font-size: 13px; }
    .rj-inv-actions { margin-top: 24px; display: flex; gap: 10px; }
    @media print { .no-print { display: none; } body { margin: 12px; } }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

function ensureOverlayStyles() {
  if (document.getElementById("rj-invoice-overlay-style")) return;
  const style = document.createElement("style");
  style.id = "rj-invoice-overlay-style";
  style.textContent = `
    #rj-invoice-backdrop {
      position: fixed; inset: 0; z-index: 99999;
      background: rgba(0, 0, 0, 0.72);
      display: flex; align-items: center; justify-content: center;
      padding: 16px; overflow: auto;
    }
    #rj-invoice-sheet {
      background: #ffffff; color: #141418;
      width: min(760px, 100%); max-height: 92vh; overflow: auto;
      border-radius: 12px; padding: 28px;
      font-family: system-ui, -apple-system, sans-serif;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
    }
    #rj-invoice-sheet .rj-inv-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #141418; padding-bottom: 16px; }
    #rj-invoice-sheet .rj-inv-brand { font-size: 24px; font-weight: 700; letter-spacing: 0.14em; }
    #rj-invoice-sheet .rj-inv-badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fef3c7; color: #92400e; }
    #rj-invoice-sheet .rj-inv-badge.is-paid { background: #dcfce7; color: #166534; }
    #rj-invoice-sheet .rj-inv-table { width: 100%; border-collapse: collapse; margin-top: 24px; }
    #rj-invoice-sheet .rj-inv-table th, #rj-invoice-sheet .rj-inv-table td { padding: 10px 8px; border-bottom: 1px solid #e5e7eb; text-align: left; }
    #rj-invoice-sheet .rj-inv-table th { font-size: 12px; text-transform: uppercase; color: #52525b; }
    #rj-invoice-sheet .num { text-align: right; font-variant-numeric: tabular-nums; }
    #rj-invoice-sheet .rj-inv-totals { margin-top: 18px; margin-left: auto; width: 300px; }
    #rj-invoice-sheet .rj-inv-totals div { display: flex; justify-content: space-between; padding: 6px 0; }
    #rj-invoice-sheet .rj-inv-totals .grand { font-weight: 700; font-size: 16px; border-top: 2px solid #141418; padding-top: 10px; }
    #rj-invoice-sheet .rj-inv-meta { margin-top: 22px; padding: 14px; background: #f8fafc; border-radius: 10px; font-size: 13px; }
    #rj-invoice-sheet .rj-inv-actions { margin-top: 24px; display: flex; gap: 10px; }
    @media print {
      body > *:not(#rj-invoice-backdrop) { display: none !important; }
      #rj-invoice-backdrop { position: static; background: none; padding: 0; display: block; }
      #rj-invoice-sheet { max-height: none; box-shadow: none; padding: 0; width: 100%; }
      .no-print { display: none !important; }
    }
  `;
  document.head.appendChild(style);
}

export function openPrintableInvoice(order, { autoPrint = false } = {}) {
  if (!order || typeof order !== "object") {
    console.warn("Missing order details for invoice.");
    return;
  }

  ensureOverlayStyles();
  document.getElementById("rj-invoice-backdrop")?.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "rj-invoice-backdrop";
  backdrop.innerHTML = `<div id="rj-invoice-sheet" role="dialog" aria-modal="true" aria-label="Invoice">${buildInvoiceBodyHtml(order, { showClose: true })}</div>`;

  const onKeyDown = (e) => {
    if (e.key === "Escape") closeOverlay();
  };

  function closeOverlay() {
    document.removeEventListener("keydown", onKeyDown);
    backdrop.remove();
  }

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeOverlay();
  });
  backdrop.querySelector("[data-inv-close]")?.addEventListener("click", closeOverlay);
  backdrop.querySelector("[data-inv-print]")?.addEventListener("click", () => {
    try {
      window.print();
    } catch {
      downloadInvoiceHtml(order);
    }
  });

  document.addEventListener("keydown", onKeyDown);
  document.body.appendChild(backdrop);

  if (autoPrint) {
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          window.print();
        } catch {
          // Keep the overlay visible so the user can click Print / Save PDF
        }
      }, 150);
    });
  }
}

export function downloadInvoicePdf(order) {
  openPrintableInvoice(order, { autoPrint: true });
}

export function downloadInvoiceHtml(order) {
  const safeId = String(order?.orderId || order?.trackingCode || "order").replace(/[^a-zA-Z0-9_-]/g, "");
  const blob = new Blob([buildInvoiceHtml(order)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `invoice-${safeId}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
