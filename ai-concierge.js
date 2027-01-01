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

const ASSISTANT_NAME = "Jiffy";
const SELLER_WHATSAPP_NUMBER = "254119871223";
const SELLER_DISPLAY_PHONE = "+254 119 871 223";
const DEFAULT_WA_MESSAGE = `Hello Rabet Jewelry, ${ASSISTANT_NAME} sent me for assistance`;
const LOCAL_ORDERS_KEY = "rabet_concierge_orders";
const ORDER_ID_REGEX = /\b((?:RBJ|TRK)-[A-Z0-9-]+)\b/i;

const AI_MODEL_ID = "gemini-3.5-flash-lite";
const AI_FALLBACK_MODEL_ID = "gemini-4-hydrogen";
const AI_REQUEST_TIMEOUT_MS = 12000;

const CONCIERGE_SYSTEM_INSTRUCTION = `You are ${ASSISTANT_NAME}, the Rabet Jewelry AI Concierge — a warm, concise, knowledgeable all-in-one store assistant.
You help shoppers with:
1. Product discovery: recommend pieces from the live catalog summary, compare options, match budgets in KES, and explain styling, sizing, and jewelry care.
2. Cart & checkout: explain how to add items, review their cart, and pay via M-Pesa Pochi.
3. Order tracking & invoices: remind shoppers they can paste an Order ID (RBJ-... or TRK-...) right here, view the live timeline on track.html, or open orders.html to print/save their PDF invoice.
4. Email receipts: if a customer says they didn't receive a receipt, remind them to check their Spam/Junk folder and mark it "Not Spam".
5. Delivery & packaging: orders are packed in a Signature Rabet Box. Do not invent exact delivery fees or unconfirmed dates—guide them to confirm courier quotes with the seller if needed.
6. Refunds, exchanges, cancellations & custom orders: explain politely that the seller handles these personally and link to WhatsApp.

Seller WhatsApp: ${SELLER_DISPLAY_PHONE}
Link: https://wa.me/${SELLER_WHATSAPP_NUMBER}?text=${encodeURIComponent(DEFAULT_WA_MESSAGE)}

Rules:
- Never use or invent placeholder numbers like 254700000000.
- Never invent prices, discounts, stock counts, or delivery fees not in the context provided.
- Never claim an order is placed or payment is verified unless it happened through the concierge order flow or Firestore lookup.`;

const PAGE_LINKS = [
  { key: "catalog", label: "Shop Catalog", href: "catalog.html" },
  { key: "cart", label: "Open Cart", href: "cart.html" },
  { key: "track", label: "Track Order", href: "track.html" },
  { key: "orders", label: "Orders & Invoices", href: "orders.html" },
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

initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider("6LcAv1AuAAAAAHS5p3CCq5gv3Mj27byoZ2Ml2ynz"),
  isTokenAutoRefreshEnabled: true
});

const ai = getAI(app, { backend: new GoogleAIBackend() });

const primaryModel = getGenerativeModel(ai, {
  model: AI_MODEL_ID,
  systemInstruction: CONCIERGE_SYSTEM_INSTRUCTION
});

const fallbackModel = getGenerativeModel(ai, {
  model: AI_FALLBACK_MODEL_ID,
  systemInstruction: CONCIERGE_SYSTEM_INSTRUCTION
});

function generateTrackingCode() {
  return "TRK-" + Math.random().toString(36).substring(2, 8).toUpperCase();
}

function buildWhatsAppUrl(text = DEFAULT_WA_MESSAGE) {
  return `https://wa.me/${SELLER_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

function resolveSafeImageUrl(rawUrl, fallback = "./logo.jpeg") {
  const val = String(rawUrl || "").trim();
  if (!val) return fallback;
  if (val.startsWith("./") || val.startsWith("image/") || val.startsWith("images/")) {
    return val;
  }
  if (val.startsWith("/rabetjewelry/")) {
    return "." + val.slice("/rabetjewelry".length);
  }
  try {
    const parsed = new URL(val, window.location.origin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    // Fall through to fallback
  }
  return fallback;
}

function buildItemCards(items, fallbackHref = "catalog.html", maxCards = 3) {
  if (!Array.isArray(items) || !items.length) return [];
  return items.slice(0, maxCards).map((item) => ({
    title: item.title || item.name || item.productName || "Rabet Jewelry Piece",
    priceKes: Number(item.priceKes ?? item.price ?? 0),
    image: resolveSafeImageUrl(item.image || item.img || item.photoURL || item.thumbnail),
    href: item.href || fallbackHref
  }));
}

function findMatchingCatalogCards(prompt, maxCards = 3) {
  const items = Array.isArray(window.RABET_CATALOG_ITEMS) ? window.RABET_CATALOG_ITEMS : [];
  if (!items.length) return [];

  const terms = String(prompt || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !["show", "with", "for", "the", "and", "price", "kes", "ksh"].includes(t));

  return items
    .map((item) => {
      const hay = `${item.name || ""} ${item.title || ""} ${item.category || ""}`.toLowerCase();
      const score = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCards)
    .map(({ item }) => ({
      title: item.name || item.title || "Rabet Jewelry Piece",
      priceKes: Number(item.priceKes ?? item.price ?? 0),
      image: resolveSafeImageUrl(item.image || item.img || item.photoURL),
      href: item.href || "catalog.html"
    }));
}

function isCatalogBrowsePrompt(prompt = "") {
  return /\b(catalog|catalogue|explore|browse|collection|pieces|necklaces|watches|handbags|totebags|chestbags|fannypacks|sidebags|bracelets)\b/i.test(
    prompt
  );
}

async function sendWithTimeout(chatSession, message, timeoutMs = AI_REQUEST_TIMEOUT_MS) {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error("AI request timed out")), timeoutMs);
  });
  try {
    return await Promise.race([chatSession.sendMessage(message), timeoutPromise]);
  } finally {
    clearTimeout(timerId);
  }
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
    const directSnap = await getDoc(doc(db, "orders", orderId));
    if (directSnap.exists()) {
      data = { id: directSnap.id, ...directSnap.data() };
    } else {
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

  if (!data) {
    data = findLocalOrder(orderId);
  }

  if (!data) {
    return { notFound: true, firestoreBlocked, orderId };
  }

  const currentUser = auth.currentUser;
  if (currentUser && data.userId && data.userId !== currentUser.uid) {
    const token = await currentUser.getIdTokenResult().catch(() => null);
    if (!token?.claims?.admin) {
      return { unauthorized: true, orderId };
    }
  }

  return { notFound: false, order: data, orderId };
}

async function lookupMyRecentOrders() {
  const user = auth.currentUser;
  if (!user) {
    return {
      text: "Sign in on your Profile page so I can pull up your recent orders and invoices.",
      actions: [
        { label: "Sign In", href: "profile.html" },
        { label: "Track by Code", href: "track.html" }
      ]
    };
  }

  try {
    const q = query(
      collection(db, "orders"),
      where("userId", "==", user.uid),
      limit(3)
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return {
        text: "You haven't placed any orders on this account yet. Ready to browse?",
        actions: [{ label: "Shop Catalog", href: "catalog.html" }]
      };
    }

    const lines = snap.docs.map((d) => {
      const o = d.data();
      const code = o.trackingCode || o.orderId || d.id;
      const total = Number(o.verifiedAmountKes ?? o.totalKes ?? o.totalAmount ?? o.total ?? 0);
      return `• ${code} — ${o.status || "Pending"} (KES ${total.toLocaleString("en-KE")})`;
    });

    return {
      text: `Here are your recent orders:\n${lines.join("\n")}\n\nPaste any code to track it, or open My Orders for printable invoices.`,
      actions: [
        { label: "My Orders & Invoices", href: "orders.html" },
        { label: "Track Order", href: "track.html" }
      ]
    };
  } catch (err) {
    console.warn("Recent orders lookup error:", err);
    return {
      text: "I couldn't load your orders right now. You can view them directly on the Orders page.",
      actions: [{ label: "Open My Orders", href: "orders.html" }]
    };
  }
}

function formatOrderTrackingReply(result) {
  if (result.unauthorized) {
    return {
      text: `Order ${result.orderId} belongs to another account. Please sign in to the account that placed it, or check with the seller on WhatsApp.`,
      actions: [
        { label: "Sign In", href: "profile.html" },
        {
          label: "Chat Seller (WhatsApp)",
          href: buildWhatsAppUrl(`Hello Rabet Jewelry, I need help checking order ${result.orderId}.`),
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
        { label: "Open Track Page", href: `track.html?code=${encodeURIComponent(result.orderId)}` },
        {
          label: "Ask Seller on WhatsApp",
          href: buildWhatsAppUrl(`Hello Rabet Jewelry, could you check order ${result.orderId}?`),
          external: true
        }
      ]
    };
  }

  const o = result.order;
  const code = o.orderId || o.trackingCode || result.orderId;
  const status = String(o.status || "pending");
  const isPaid = status.toLowerCase() === "paid";
  const total = Number(o.verifiedAmountKes ?? o.totalKes ?? o.totalAmount ?? o.total ?? 0);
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
    cards: Array.isArray(o.items) && o.items.length ? buildItemCards(o.items, "orders.html", 3) : [],
    actions: [
      { label: "Full Timeline", href: `track.html?code=${encodeURIComponent(code)}` },
      { label: "My Orders & Invoices", href: "orders.html" },
      {
        label: "WhatsApp Support",
        href: buildWhatsAppUrl(`Hello Rabet Jewelry, checking on order ${code} (Status: ${status}).`),
        external: true
      }
    ]
  };
}

function parseOrderIntent(prompt) {
  const lower = prompt.toLowerCase();
  const wantsOrder =
    /\b(order|buy|purchase|checkout|place an order|book)\b/.test(lower) &&
    !/\b(track|status|where is my order|cancel|my orders|recent orders|order history)\b/.test(lower);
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
    { key: "orders", re: /\b(orders|activity|history|my orders|invoice)\b/ },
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
  fab.setAttribute("aria-label", `Open ${ASSISTANT_NAME}, Rabet AI Concierge`);
  fab.setAttribute("aria-expanded", "false");
  fab.textContent = `Ask ${ASSISTANT_NAME}`;

  const panel = document.createElement("aside");
  panel.id = "rabet-ai-panel";
  panel.className = "is-closed";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", `${ASSISTANT_NAME} — Rabet Jewelry AI Concierge`);
  panel.innerHTML = `
    <div class="rabet-ai-header">
      <div class="rabet-ai-title-wrap">
        <span class="rabet-ai-dot" aria-hidden="true"></span>
        <h3>${ASSISTANT_NAME}</h3>
      </div>
      <button id="rabet-ai-close" class="rabet-ai-close" type="button" aria-label="Close ${ASSISTANT_NAME}">×</button>
    </div>
    <div class="rabet-concierge-prompts" aria-label="Quick actions">
      <button type="button" class="rabet-concierge-chip" data-nav="catalog.html">Shop</button>
      <button type="button" class="rabet-concierge-chip" data-nav="cart.html">Cart</button>
      <button type="button" class="rabet-concierge-chip" data-nav="track.html">Track Order</button>
      <button type="button" class="rabet-concierge-chip" data-nav="orders.html">Invoices</button>
      <a class="rabet-concierge-chip" href="${buildWhatsAppUrl()}" target="_blank" rel="noopener noreferrer">Chat Seller</a>
    </div>
    <div id="rabet-ai-messages" aria-live="polite"></div>
    <form id="rabet-ai-form">
      <input
        id="rabet-ai-input"
        type="text"
        autocomplete="off"
        placeholder="Ask ${ASSISTANT_NAME}, paste order ID, or order…"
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

  let primaryChat = primaryModel.startChat();
  let fallbackChat = null;

  function setOpen(open) {
    panel.classList.toggle("is-closed", !open);
    fab.setAttribute("aria-expanded", String(open));
    if (open) {
      requestAnimationFrame(() => input.focus());
    }
  }

  function appendMessage(role, text, actions = [], cards = []) {
    const bubble = document.createElement("div");
    bubble.className = `rabet-ai-msg ${role}`;

    const textNode = document.createElement("div");
    textNode.textContent = text;
    bubble.appendChild(textNode);

    if (Array.isArray(cards) && cards.length) {
      const cardList = document.createElement("div");
      cardList.className = "rabet-ai-cards";

      for (const c of cards) {
        const card = document.createElement("a");
        card.className = "rabet-ai-card";
        card.href = c.href || "catalog.html";

        const img = document.createElement("img");
        img.src = resolveSafeImageUrl(c.image);
        img.alt = c.title || "Jewelry item";
        img.loading = "lazy";
        img.onerror = () => {
          img.onerror = null;
          img.src = "./logo.jpeg";
        };

        const meta = document.createElement("div");
        meta.className = "rabet-ai-card-meta";

        const title = document.createElement("div");
        title.className = "rabet-ai-card-title";
        title.textContent = c.title || "Jewelry item";

        meta.appendChild(title);
        if (Number(c.priceKes) > 0) {
          const price = document.createElement("div");
          price.className = "rabet-ai-card-price";
          price.textContent = `KES ${Number(c.priceKes).toLocaleString("en-KE")}`;
          meta.appendChild(price);
        }

        card.append(img, meta);
        cardList.appendChild(card);
      }

      bubble.appendChild(cardList);
    }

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
    `Hi, I’m ${ASSISTANT_NAME} — your Rabet Jewelry concierge. Ask about pieces, paste an Order ID (RBJ-... or TRK-...) to track it, check your invoices, or chat with the seller.`,
    [
      { label: "Shop Catalog", href: "catalog.html" },
      { label: "My Orders & Invoices", href: "orders.html" },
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
      userId: auth.currentUser?.uid || null,
      userEmail: auth.currentUser?.email || "",
      customerName: orderDraft.customerName,
      customerPhone: orderDraft.customerPhone,
      source: "ai-concierge",
      assistantName: ASSISTANT_NAME,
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
      `*NEW ORDER - RABET JEWELRY (${ASSISTANT_NAME.toUpperCase()} CONCIERGE)*`,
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
      appendMessage("assistant", reply.text, reply.actions, reply.cards || []);
      sendBtn.disabled = false;
      return;
    }

    // 2. Intercept "my orders" / payment status queries
    if (/\b(my orders|recent orders|order history|did my payment|payment status)\b/i.test(prompt)) {
      const pending = appendMessage("assistant", "Checking your orders…");
      const reply = await lookupMyRecentOrders();
      pending.remove();
      appendMessage("assistant", reply.text, reply.actions);
      sendBtn.disabled = false;
      return;
    }

    // 3. Intercept invoice / receipt / refund / cancel requests
    if (/\b(invoice|receipt|pdf|spam|refund|return|exchange|cancel|damaged|missing)\b/i.test(prompt)) {
      const isReceiptIssue = /\b(receipt|spam|email)\b/i.test(prompt);
      const isInvoice = /\b(invoice|pdf)\b/i.test(prompt);
      const msg = isInvoice
        ? "You can view, print, or save a PDF invoice for any order inside My Orders."
        : isReceiptIssue
          ? "Email receipts occasionally land in Spam/Junk — please check there and mark it \"Not Spam\". You can also download your invoice directly from My Orders."
          : "For refunds, exchanges, cancellations, or order issues, our seller will sort you out directly on WhatsApp.";

      appendMessage("assistant", msg, [
        { label: "My Orders & Invoices", href: "orders.html" },
        {
          label: "Chat Seller (WhatsApp)",
          href: buildWhatsAppUrl(`Hello Rabet Jewelry, I need help with: ${prompt}`),
          external: true
        }
      ]);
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
          { label: "Track Order", href: `track.html?code=${encodeURIComponent(trackingCode)}` },
          { label: "Open Cart", href: "cart.html" }
        ]
      );
      sendBtn.disabled = false;
      return;
    }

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

    // 4. Local catalog browse fast-path when catalog items are already loaded
    const matchedCards = findMatchingCatalogCards(prompt, 3);
    if (isCatalogBrowsePrompt(prompt) && (matchedCards.length || Array.isArray(window.RABET_CATALOG_ITEMS) && window.RABET_CATALOG_ITEMS.length)) {
      const cards = matchedCards.length
        ? matchedCards
        : buildItemCards(window.RABET_CATALOG_ITEMS, "catalog.html", 3);
      appendMessage(
        "assistant",
        "Here are pieces from our catalog—tap any item to view it or open the full catalog:",
        [
          { label: "Shop Catalog", href: "catalog.html" },
          { label: "Open Cart", href: "cart.html" },
          { label: "Chat Seller", href: buildWhatsAppUrl(), external: true }
        ],
        cards
      );
      sendBtn.disabled = false;
      return;
    }

    const pending = appendMessage("assistant", "Thinking…");
    const catalogContext = window.RABET_CATALOG_SUMMARY
      ? `\n\n[Live catalog summary: ${window.RABET_CATALOG_SUMMARY}]`
      : "";
    const outboundMessage = `${prompt}${catalogContext}`;

    try {
      let response;
      try {
        response = await sendWithTimeout(primaryChat, outboundMessage, AI_REQUEST_TIMEOUT_MS);
      } catch (primaryErr) {
        console.warn("Primary AI model failed, retrying fallback model:", primaryErr);
        if (!fallbackChat) {
          fallbackChat = fallbackModel.startChat();
        }
        response = await sendWithTimeout(fallbackChat, outboundMessage, AI_REQUEST_TIMEOUT_MS);
        primaryChat = fallbackChat;
      }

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
      appendMessage("assistant", reply, actions, matchedCards);
    } catch (err) {
      console.error("Rabet AI Concierge error:", err);
      pending.remove();

      const fallbackCards = matchedCards.length
        ? matchedCards
        : buildItemCards(window.RABET_CATALOG_ITEMS || [], "catalog.html", 3);

      appendMessage(
        "assistant",
        fallbackCards.length
          ? "Live AI timed out, so here are pieces from the catalog right now:"
          : "Unable to reach the AI right now. You can open a page or chat directly with the seller on WhatsApp.",
        [
          { label: "Shop Catalog", href: "catalog.html" },
          { label: "Open Cart", href: "cart.html" },
          {
            label: "Chat with Seller (WhatsApp)",
            href: buildWhatsAppUrl(`Hello Rabet Jewelry, I need help with: ${prompt}`),
            external: true
          }
        ],
        fallbackCards
      );
    } finally {
      sendBtn.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  });
}
