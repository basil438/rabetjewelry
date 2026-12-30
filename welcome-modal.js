(() => {
  const STORAGE_KEY = "rabet_welcome_seen_v1";
  const SELLER_WHATSAPP = "254119871223";
  const WA_MESSAGE = "Hello Rabet Jewelry I need your assistance";
  const WA_URL = `https://wa.me/${SELLER_WHATSAPP}?text=${encodeURIComponent(WA_MESSAGE)}`;

  // Skip on admin page or if the visitor has already seen it
  const isAdminPage = /admin\.html$/i.test(window.location.pathname);
  if (isAdminPage || localStorage.getItem(STORAGE_KEY) === "1") {
    return;
  }

  function injectWelcomeModal() {
    if (document.getElementById("rabet-welcome-modal")) return;

    const dialog = document.createElement("dialog");
    dialog.id = "rabet-welcome-modal";
    dialog.className = "rabet-welcome-dialog";
    dialog.setAttribute("aria-labelledby", "welcome-heading-title");

    dialog.innerHTML = `
      <div class="welcome-confetti-layer" aria-hidden="true">
        <span class="confetti-emoji" style="left: 8%; animation-delay: 0s;">🎉</span>
        <span class="confetti-emoji" style="left: 24%; animation-delay: 0.7s;">✨</span>
        <span class="confetti-emoji" style="left: 48%; animation-delay: 1.4s;">🥳</span>
        <span class="confetti-emoji" style="left: 72%; animation-delay: 0.4s;">💎</span>
        <span class="confetti-emoji" style="left: 88%; animation-delay: 1.1s;">🎊</span>
      </div>

      <div class="welcome-inner">
        <button type="button" class="welcome-close-btn" id="welcome-close-btn" aria-label="Close welcome message">&times;</button>

        <span class="welcome-pill-badge">First Visit • Celebration</span>

        <div class="welcome-avatar-stage" aria-hidden="true">
          <span class="dancing-avatar">💃</span>
        </div>

        <h2 id="welcome-heading-title" class="welcome-heading">
          <span class="welcome-script">Welcome to</span>
          <span class="welcome-brand-title">Rabet Jewelry</span>
        </h2>

        <p class="welcome-message">
          Thank you for choosing to shop with us! We truly <strong>value you</strong> and
          <span class="highlight-script">celebrate you</span> ✨. Feel free to explore our
          products — for any inquiries, click the button below to <strong>chat with the seller</strong>.
        </p>

        <div class="welcome-actions">
          <a href="catalog.html" class="welcome-btn welcome-btn-primary" id="welcome-explore-btn">Explore Products</a>
          <a href="${WA_URL}" target="_blank" rel="noopener noreferrer" class="welcome-btn welcome-btn-seller" id="welcome-chat-btn">Chat with Seller</a>
        </div>

        <p class="welcome-dismiss-note">Tap anywhere outside or × to continue shopping</p>
      </div>
    `;

    document.body.appendChild(dialog);

    const markSeenAndClose = () => {
      localStorage.setItem(STORAGE_KEY, "1");
      if (dialog.open) dialog.close();
    };

    dialog.querySelector("#welcome-close-btn")?.addEventListener("click", markSeenAndClose);
    dialog.querySelector("#welcome-explore-btn")?.addEventListener("click", () => {
      localStorage.setItem(STORAGE_KEY, "1");
    });
    dialog.querySelector("#welcome-chat-btn")?.addEventListener("click", () => {
      localStorage.setItem(STORAGE_KEY, "1");
    });

    // Close on backdrop click
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) markSeenAndClose();
    });

    // Also mark seen when dismissed via Escape
    dialog.addEventListener("cancel", () => {
      localStorage.setItem(STORAGE_KEY, "1");
    });

    setTimeout(() => {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    }, 650);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectWelcomeModal);
  } else {
    injectWelcomeModal();
  }
})();
