import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-ai.js";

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

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);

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
Never invent prices, discounts, or stock counts that are not in the catalog summary.`
});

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
    <div id="rabet-ai-messages" aria-live="polite"></div>
    <form id="rabet-ai-form">
      <input
        id="rabet-ai-input"
        type="text"
        autocomplete="off"
        placeholder="Ask about jewelry, sizing, or order tracking…"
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

  function appendMessage(role, text) {
    const bubble = document.createElement("div");
    bubble.className = `rabet-ai-msg ${role}`;
    bubble.textContent = text;
    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  appendMessage(
    "assistant",
    "Welcome to Rabet Jewelry. Looking for a gift, sizing guidance, or help tracking an order?"
  );

  fab.addEventListener("click", () => {
    setOpen(panel.classList.contains("is-closed"));
  });

  closeBtn.addEventListener("click", () => setOpen(false));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.classList.contains("is-closed")) {
      setOpen(false);
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const prompt = input.value.trim();
    if (!prompt) return;

    input.value = "";
    sendBtn.disabled = true;
    appendMessage("user", prompt);
    const pending = appendMessage("assistant", "Thinking…");

    try {
      const catalogContext = window.RABET_CATALOG_SUMMARY
        ? `\n\n[Live catalog summary: ${window.RABET_CATALOG_SUMMARY}]`
        : "";
      const response = await chat.sendMessage(`${prompt}${catalogContext}`);
      const reply = response.response.text()?.trim();
      pending.textContent = reply || "I didn't catch that—could you rephrase your question?";
    } catch (err) {
      console.error("Rabet AI Concierge error:", err);
      pending.textContent =
        "Unable to reach the concierge right now. Please try again or message us on WhatsApp.";
    } finally {
      sendBtn.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  });
}
