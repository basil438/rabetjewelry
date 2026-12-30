import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-ai.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// Reuse your existing rabet-jewelry Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyCcVt5b4ynabq9V4LtofnZhkjNW90tfBsQ",
  authDomain: "rabet-jewelry.firebaseapp.com",
  databaseURL: "https://rabet-jewelry-default-rtdb.firebaseio.com",
  projectId: "rabet-jewelry",
  storageBucket: "rabet-jewelry.firebasestorage.app",
  messagingSenderId: "397884522585",
  appId: "1:397884522585:web:89120dce170d2efa057148",
  measurementId: "G-19M2CSZM7N"
};

const SELLER_WHATSAPP_NUMBER = "254119871223";
const SELLER_DISPLAY_PHONE = "+254 119 871 223";
const DEFAULT_WA_MESSAGE = "Hello Rabet Jewelry I need your assistance";
const LOCAL_ORDERS_KEY = "rabet_concierge_orders";
const ORDER_ID_REGEX = /\b((?:RBJ|TRK)-[A-Z0-9-]+)\b/i;

const PAGE_LINKS = [
  { key: "catalog", label: "Shop Catalog", href: "catalog.html" },
  { key: "cart", label: "Open Cart", href: "cart.html" },
  { key: "track", label: "Track Order", href: "track.html" },
  { key: "orders", label: "Orders & Activity", href: "orders.html" },
  { key: "profile", label: "Customer Profile", href: "profile.html" },
  { key: "admin", label: "Admin Dashboard", href: "admin.html" }
];

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

const isLocalhost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
if (isLocalhost) {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}

// Protect Firebase AI Logic with Fraud Defense (reCAPTCHA Enterprise)
initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider("6LcAv1AuAAAAAHS5p3CCq5gv3Mj27byoZ2Ml2ynz"),
  isTokenAutoRefreshEnabled: true
});

const ai = getAI(app, { backend: new GoogleAIBackend() });

const model = getGenerativeModel(ai, {
  model: "gemini-3.5-flash-lite",
  systemInstruction: `You are the Rabet Jewelry AI Concierge.
Be warm, concise, and helpful. Help shoppers compare pieces, explain sizing and care,
guide them to checkout or order tracking, and recommend WhatsApp for custom orders.
When sharing the seller's WhatsApp contact, ALWAYS use ${SELLER_DISPLAY_PHONE} and the link:
https://wa.me/${SELLER_WHATSAPP_NUMBER}?text=${encodeURIComponent(DEFAULT_WA_MESSAGE)}
Never use or invent placeholder numbers like 254700000000.
Never invent prices, discounts, or stock counts that are not in the catalog summary.
Do NOT claim an order is recorded or that a payment prompt was sent unless the user actually
submitted an order through the concierge order flow.`
});

function generateTrackingCode() {
  return "TRK-" + Math.random().toString(36).substring(2, 8).toUpperCase();
}

function buildWhatsAppUrl(text = DEFAULT_WA_MESSAGE) {
  return `https://wa.me/${SELLER_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

function saveLocalOrder(order) {
  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || "[]");
    existing.unshift(order);
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(existing.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

function findLocalOrder(orderId) {
  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || "[]");
    return (
      existing.find(
        (o) =>
          String(o.orderId || "").toUpperCase() === orderId ||
          String(o.trackingCode || "").toUpperCase() === orderId
      ) || null
    );
  } catch {
    return null;
  }
}

function extractOrderId(prompt = "") {
  const match = String(prompt).match(ORDER_ID_REGEX);
  return match ? match[1].toUpperCase() : "";
}

async function lookupOrderById(rawOrderId) {
  const orderId = String(rawOrderId || "").trim().toUpperCase();
  if (!orderId) return null;

  let data = null;
  let firestoreBlocked = false;

  try {
    // 1. Direct doc lookup (used by pochiCheckout.js: doc(db, "orders", orderId))
    const directSnap = await getDoc(doc(db, "orders", orderId));
    if (directSnap.exists()) {
      data = { id: directSnap.id, ...directSnap.data() };
    } else {
      // 2. Fallback query for legacy trackingCode documents
      const q = query(
        collection(db, "orders"),
        where("trackingCode", "==", orderId),
        limit(1)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const d = snap.docs[0];
        data = { id: d.id, ...d.data() };
      }
    }
  } catch (err) {
    console.warn("Concierge Firestore order lookup error:", err);
    firestoreBlocked = true;
  }

  // 3. Fallback to localStorage orders saved on this device
  if (!data) {
    data = findLocalOrder(orderId);
  }

  if (!data) {
    return { notFound: true, firestoreBlocked, orderId };
  }

  // Owner check when signed in (admin claim can view any order)
  const currentUser = auth.currentUser;
  if (currentUser && data.userId && data.userId !== currentUser.uid) {
    const token = await currentUser.getIdTokenResult().catch(() => null);
    if (!token?.claims?.admin) {
      return { unauthorized: true, orderId };
    }
  }

  return { notFound: false, order: data, orderId };
}

function formatOrderTrackingReply(result) {
  if (result.unauthorized) {
    return {
      text: `Order ${result.orderId} belongs to another account. Please sign in to the account that placed it, or check with the seller on WhatsApp.`,
      actions: [
        { label: "Sign In", href: "profile.html" },
        {
          label: "Chat Seller (WhatsApp)",
          href: buildWhatsAppUrl(`Hi Rabet Jewelry, I need help checking order ${result.orderId}.`),
          external: true
        }
      ]
    };
  }

  if (result.notFound) {
    const reason = result.firestoreBlocked
      ? "I couldn't access order records right now (you may need to sign in first)."
      : `I couldn't find order ${result.orderId}. Double-check the ID and try again.`;
    return {
      text: reason,
      actions: [
        { label: "Open Track Page", href: `track.html?ref=${encodeURIComponent(result.orderId)}` },
        {
          label: "Ask Seller on WhatsApp",
          href: buildWhatsAppUrl(`Hi Rabet Jewelry, could you check order ${result.orderId}?`),
          external: true
        }
      ]
    };
  }

  const o = result.order;
  const code = o.orderId || o.trackingCode || result.orderId;
  const status = String(o.status || "pending");
  const isPaid = status.toLowerCase() === "paid";
  const total = Number(o.totalKes ?? o.totalAmount ?? o.total ?? 0);
  const itemsText =
    Array.isArray(o.items) && o.items.length
      ? o.items.map((i) => `${i.title || i.name || "Item"} x${Number(i.qty || 1)}`).join(", ")
      : "Jewelry order";

  const paymentLine = isPaid
    ? `Payment: Verified${o.mpesaCode ? ` (${o.mpesaCode})` : ""}`
    : `Payment: Awaiting M-Pesa Pochi verification${o.pochiPhone ? ` (${o.pochiPhone})` : ""}`;

  const text = [
    `Order ${code}`,
    `Status: ${status}`,
    `Items: ${itemsText}`,
    total ? `Total: KES ${total.toLocaleString("en-KE")}` : "Total: Confirm with seller",
    paymentLine
  ].join("\n");

  return {
    text,
    actions: [
      { label: "Full Timeline", href: `track.html?ref=${encodeURIComponent(code)}` },
      { label: "My Orders", href: "orders.html" },
      {
        label: "WhatsApp Support",
        href: buildWhatsAppUrl(`Hi Rabet Jewelry, checking on order ${code} (Status: ${status}).`),
        external: true
      }
    ]
  };
}

function parseOrderIntent(prompt) {
  const lower = prompt.toLowerCase();
  const wantsOrder =
    /\b(order|buy|purchase|checkout|place an order|book)\b/.test(lower) &&
    !/\b(track|status|where is my order|cancel)\b/.test(lower);
  if (!wantsOrder) return null;

  const phoneMatch = prompt.match(/(?:\+?254|0)[17]\d{8}/);
  const phone = phoneMatch ? phoneMatch[0].replace(/\D/g, "") : "";

  const nameMatch = prompt.match(/(?:name\s*(?:is|:)\s*)([a-zA-Z]+(?:\s+[a-zA-Z]+){0,2})/i);
  const customerName = nameMatch ? nameMatch[1].trim() : "Concierge Shopper";

  const catalogLines = String(window.RABET_CATALOG_SUMMARY || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);

  let matchedItem = null;
  for (const entry of catalogLines) {
    const [rawName, rawPrice] = entry.split(":");
    const cleanName = (rawName || "").trim();
    if (cleanName && lower.includes(cleanName.toLowerCase())) {
      const price = Number(String(rawPrice || "").replace(/[^\d.]/g, "")) || 0;
      matchedItem = { name: cleanName, price, qty: 1 };
      break;
    }
  }

  if (!matchedItem) {
    const qtyMatch = prompt.match(/\b(\d+)\s*(?:x|pcs|pieces|items)?\b/);
    matchedItem = {
      name: "Concierge Jewelry Request",
      price: 0,
      qty: qtyMatch ? Math.min(Number(qtyMatch[1]) || 1, 20) : 1
    };
  }

  return {
    customerName,
    customerPhone: phone || "Not provided",
    item: matchedItem,
    rawPrompt: prompt
  };
}

function detectNavigationTargets(prompt) {
  const lower = prompt.toLowerCase();
  const targets = [];

  const matchers = [
    { key: "cart", re: /\b(cart|bag|basket|checkout)\b/ },
    { key: "catalog", re: /\b(shop|catalog|store|products|jewelry|collection|browse)\b/ },
    { key: "track", re: /\b(track|tracking|where is my order|status)\b/ },
    { key: "orders", re: /\b(orders|activity|history|my orders)\b/ },
    { key: "profile", re: /\b(profile|account|login|sign in)\b/ },
    { key: "admin", re: /\b(admin|dashboard|inventory)\b/ }
  ];

  for (const m of matchers) {
    if (m.re.test(lower)) {
      const page = PAGE_LINKS.find((p) => p.key === m.key);
      if (page) targets.push(page);
    }
  }
  return targets;
}

if (!document.getElementById("rabet-ai-fab")) {
  const fab = document.createElement("button");
  fab.id = "rabet-ai-fab";
  fab.type = "button";
  fab.setAttribute("aria-label", "Open Rabet AI Concierge");
  fab.setAttribute("aria-expanded", "false");
  fab.textContent = "Ask AI";

  const panel = document.createElement("aside");
  panel.id = "rabet-ai-panel";
  panel.className = "is-closed";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Rabet Jewelry AI Concierge");
  panel.innerHTML = `
    <div class="rabet-ai-header">
      <div class="rabet-ai-title-wrap">
        <span class="rabet-ai-dot" aria-hidden="true"></span>
        <h3>Rabet Concierge</h3>
      </div>
      <button id="rabet-ai-close" class="rabet-ai-close" type="button" aria-label="Close concierge">×</button>
    </div>
    <div class="rabet-concierge-prompts" aria-label="Quick actions">
      <button type="button" class="rabet-concierge-chip" data-nav="catalog.html">Shop</button>
      <button type="button" class="rabet-concierge-chip" data-nav="cart.html">Cart</button>
      <button type="button" class="rabet-concierge-chip" data-nav="track.html">Track Order</button>
      <a class="rabet-concierge-chip" href="${buildWhatsAppUrl()}" target="_blank" rel="noopener noreferrer">Chat Seller</a>
    </div>
    <div id="rabet-ai-messages" aria-live="polite"></div>
    <form id="rabet-ai-form">
      <input
        id="rabet-ai-input"
        type="text"
        autocomplete="off"
        placeholder="Ask, paste order ID, or order…"
        required
      />
      <button class="rabet-ai-send" type="submit">Send</button>
    </form>
  `;

  document.body.append(fab, panel);

  const closeBtn = panel.querySelector("#rabet-ai-close");
  const messagesEl = panel.querySelector("#rabet-ai-messages");
  const form = panel.querySelector("#rabet-ai-form");
  const input = panel.querySelector("#rabet-ai-input");
  const sendBtn = panel.querySelector(".rabet-ai-send");

  const chat = model.startChat();

  function setOpen(open) {
    panel.classList.toggle("is-closed", !open);
    fab.setAttribute("aria-expanded", String(open));
    if (open) {
      requestAnimationFrame(() => input.focus());
    }
  }

  function appendMessage(role, text, actions = []) {
    const bubble = document.createElement("div");
    bubble.className = `rabet-ai-msg ${role}`;

    const textNode = document.createElement("div");
    textNode.textContent = text;
    bubble.appendChild(textNode);

    if (Array.isArray(actions) && actions.length) {
      const actionRow = document.createElement("div");
      actionRow.style.display = "flex";
      actionRow.style.flexWrap = "wrap";
      actionRow.style.gap = "6px";
      actionRow.style.marginTop = "8px";

      for (const act of actions) {
        if (act.href) {
          const link = document.createElement("a");
          link.href = act.href;
          link.textContent = act.label;
          link.className = "rabet-concierge-chip";
          link.style.textDecoration = "none";
          if (act.external) {
            link.target = "_blank";
            link.rel = "noopener noreferrer";
          }
          actionRow.appendChild(link);
        } else if (typeof act.onClick === "function") {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = act.label;
          btn.className = "rabet-concierge-chip";
          btn.addEventListener("click", act.onClick);
          actionRow.appendChild(btn);
        }
      }
      bubble.appendChild(actionRow);
    }

    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  appendMessage(
    "assistant",
    "Welcome to Rabet Jewelry. Ask about pieces, paste an Order ID (RBJ-... or TRK-...) to track it, or jump to a page.",
    [
      { label: "Shop Catalog", href: "catalog.html" },
      { label: "Cart", href: "cart.html" },
      { label: "Chat Seller", href: buildWhatsAppUrl(), external: true }
    ]
  );

  panel.querySelectorAll(".rabet-concierge-chip[data-nav]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const target = chip.getAttribute("data-nav");
      if (target) window.location.href = target;
    });
  });

  fab.addEventListener("click", () => {
    setOpen(panel.classList.contains("is-closed"));
  });

  closeBtn.addEventListener("click", () => setOpen(false));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.classList.contains("is-closed")) {
      setOpen(false);
    }
  });

  async function createConciergeOrder(orderDraft) {
    const trackingCode = generateTrackingCode();
    const totalAmount = Number(orderDraft.item.price || 0) * Number(orderDraft.item.qty || 1);
    const orderDoc = {
      trackingCode,
      customerName: orderDraft.customerName,
      customerPhone: orderDraft.customerPhone,
      source: "ai-concierge",
      items: [
        {
          id: "concierge-request",
          code: "AI-REQ",
          name: orderDraft.item.name,
          price: Number(orderDraft.item.price || 0),
          qty: Number(orderDraft.item.qty || 1)
        }
      ],
      totalAmount,
      status: "Pending",
      createdAt: serverTimestamp()
    };

    let savedToFirestore = false;
    try {
      await addDoc(collection(db, "orders"), orderDoc);
      savedToFirestore = true;
    } catch (err) {
      console.error("Concierge Firestore order error:", err);
    }

    saveLocalOrder({
      ...orderDoc,
      createdAt: new Date().toISOString(),
      savedToFirestore
    });

    const waMessage = [
      "*NEW ORDER - RABET JEWELRY (AI CONCIERGE)*",
      `*Ref:* ${trackingCode}`,
      `*Customer:* ${orderDraft.customerName}`,
      `*Phone:* ${orderDraft.customerPhone}`,
      `*Item:* ${orderDraft.item.name} x${orderDraft.item.qty}`,
      totalAmount ? `*Total:* KSh ${totalAmount.toLocaleString()}` : "*Total:* Confirm with seller",
      `*Note:* ${orderDraft.rawPrompt}`
    ].join("\n");

    const waUrl = buildWhatsAppUrl(waMessage);

    try {
      window.open(waUrl, "_blank", "noopener,noreferrer");
    } catch {
      // Fallback button is rendered below
    }

    return { trackingCode, waUrl, savedToFirestore };
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const prompt = input.value.trim();
    if (!prompt) return;

    input.value = "";
    sendBtn.disabled = true;
    appendMessage("user", prompt);

    // 1. Intercept pasted Order IDs (RBJ-... or TRK-...) and track immediately
    const pastedOrderId = extractOrderId(prompt);
    if (pastedOrderId) {
      const pending = appendMessage("assistant", `Looking up order ${pastedOrderId}…`);
      const result = await lookupOrderById(pastedOrderId);
      const reply = formatOrderTrackingReply(result);
      pending.remove();
      appendMessage("assistant", reply.text, reply.actions);
      sendBtn.disabled = false;
      return;
    }

    const navTargets = detectNavigationTargets(prompt);
    const wantsSellerChat = /\b(chat with seller|talk to seller|whatsapp|human|agent|support)\b/i.test(prompt);
    const orderDraft = parseOrderIntent(prompt);

    if (orderDraft) {
      const pending = appendMessage("assistant", "Recording your order and preparing WhatsApp…");
      const { trackingCode, waUrl, savedToFirestore } = await createConciergeOrder(orderDraft);
      const syncNote = savedToFirestore
        ? "Saved to Firestore (visible in Admin Dashboard)."
        : "Saved locally on this device (Firestore write was blocked by rules/network; share on WhatsApp so Admin receives it).";

      pending.remove();
      appendMessage(
        "assistant",
        `Order recorded with tracking code ${trackingCode}. ${syncNote} Tap below to open WhatsApp or track your order.`,
        [
          { label: "Send Order on WhatsApp", href: waUrl, external: true },
          { label: "Track Order", href: `track.html?ref=${encodeURIComponent(trackingCode)}` },
          { label: "Open Cart", href: "cart.html" }
        ]
      );
      sendBtn.disabled = false;
      return;
    }

    // Direct navigation when the user explicitly asks to open/go to a page
    if (/\b(open|go to|take me to|show me)\b/i.test(prompt) && navTargets.length === 1) {
      const target = navTargets[0];
      appendMessage("assistant", `Opening ${target.label}…`, [
        { label: target.label, href: target.href },
        { label: "Chat Seller", href: buildWhatsAppUrl(), external: true }
      ]);
      window.location.href = target.href;
      sendBtn.disabled = false;
      return;
    }

    const pending = appendMessage("assistant", "Thinking…");

    try {
      const catalogContext = window.RABET_CATALOG_SUMMARY
        ? `\n\n[Live catalog summary: ${window.RABET_CATALOG_SUMMARY}]`
        : "";
      const response = await chat.sendMessage(`${prompt}${catalogContext}`);
      const reply = response.response.text()?.trim() || "How can I help you today?";

      const actions = navTargets.map((t) => ({ label: t.label, href: t.href }));
      if (wantsSellerChat || actions.length === 0) {
        actions.push({
          label: "Chat with Seller (WhatsApp)",
          href: buildWhatsAppUrl(),
          external: true
        });
      }

      pending.remove();
      appendMessage("assistant", reply, actions);
    } catch (err) {
      console.error("Rabet AI Concierge error:", err);
      pending.remove();
      appendMessage(
        "assistant",
        "Unable to reach the AI right now. You can open a page or chat directly with the seller on WhatsApp.",
        [
          { label: "Shop Catalog", href: "catalog.html" },
          { label: "Open Cart", href: "cart.html" },
          {
            label: "Chat with Seller (WhatsApp)",
            href: buildWhatsAppUrl(),
            external: true
          }
        ]
      );
    } finally {
      sendBtn.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  });
}
