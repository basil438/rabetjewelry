import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { PAYMENT_CONFIG } from "../config/payment.js";

function buildOrderId() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `RBJ-${Date.now().toString(36).toUpperCase()}-${hex}`;
}

export async function createHardenedPochiOrder({
  db,
  auth,
  cartItems,
  deliveryFeeKes = 0,
  customerNote = ""
}) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Please sign in before placing an order.");
  }
  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    throw new Error("Your cart is empty.");
  }
  if (cartItems.length > PAYMENT_CONFIG.maxItems) {
    throw new Error(`Maximum ${PAYMENT_CONFIG.maxItems} items per order.`);
  }

  const verifiedItems = [];
  for (const raw of cartItems) {
    const qty = Math.floor(Number(raw.qty || 0));
    if (!raw.id || !Number.isFinite(qty) || qty < 1 || qty > PAYMENT_CONFIG.maxQtyPerItem) {
      throw new Error("Invalid item quantity.");
    }

    const prodSnap = await getDoc(doc(db, "products", String(raw.id)));
    if (!prodSnap.exists()) {
      throw new Error(`Product not found: ${raw.title || raw.id}`);
    }

    const prod = prodSnap.data();
    if (prod.active === false) {
      throw new Error(`${prod.title || prod.name || "Item"} is currently unavailable.`);
    }

    const rawPrice = prod.priceKes ?? prod.price;
    const priceKes = Number(rawPrice);
    if (rawPrice === undefined || rawPrice === null || !Number.isFinite(priceKes) || priceKes <= 0) {
      throw new Error(`Invalid catalog price for ${prod.title || prod.name || prodSnap.id}.`);
    }

    verifiedItems.push({
      id: prodSnap.id,
      title: String(prod.title || prod.name || raw.title || "Jewelry Item"),
      priceKes,
      qty,
      variant: raw.variant ? String(raw.variant).slice(0, 60) : ""
    });
  }

  const safeDeliveryFee = Math.max(0, Math.floor(Number(deliveryFeeKes || 0)));
  const subtotalKes = verifiedItems.reduce((sum, i) => sum + i.priceKes * i.qty, 0);
  const totalKes = subtotalKes + safeDeliveryFee;
  const orderId = buildOrderId();
  const safeNote = String(customerNote || "").trim().slice(0, 300);

  const orderData = {
    orderId,
    userId: user.uid,
    userEmail: user.email || "",
    items: verifiedItems,
    subtotalKes,
    deliveryFeeKes: safeDeliveryFee,
    totalKes,
    currency: PAYMENT_CONFIG.currency,
    paymentMethod: "mpesa_pochi_la_biashara",
    pochiPhone: PAYMENT_CONFIG.pochiPhone,
    mpesaCode: "",
    verifiedAmountKes: null,
    status: "pending",
    customerNote: safeNote,
    createdAt: serverTimestamp()
  };

  await setDoc(doc(collection(db, "orders"), orderId), orderData);

  const lines = verifiedItems.map(
    (i) =>
      `- ${i.qty}x ${i.title}${i.variant ? ` [${i.variant}]` : ""}: KES ${(
        i.priceKes * i.qty
      ).toLocaleString()}`
  );
  if (safeDeliveryFee > 0) {
    lines.push(`- Delivery: KES ${safeDeliveryFee.toLocaleString()}`);
  }

  const text = [
    "Rabet Jewelry Order Verification",
    `Order ID: ${orderId}`,
    ...lines,
    `Total Due: KES ${totalKes.toLocaleString()}`,
    `Pay via M-Pesa Pochi la Biashara: ${PAYMENT_CONFIG.pochiPhone}`,
    safeNote ? `Note: ${safeNote}` : null,
    "Next: I will paste my M-Pesa confirmation code here."
  ]
    .filter(Boolean)
    .join("\n");

  const waUrl = `https://wa.me/${PAYMENT_CONFIG.whatsappSeller}?text=${encodeURIComponent(text)}`;
  return { orderId, totalKes, waUrl, orderData };
}
