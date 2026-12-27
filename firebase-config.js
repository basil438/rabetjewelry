import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    getFirestore,
    collection,
    doc,
    getDoc,
    addDoc,
    getDocs,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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

export const ADMIN_EMAIL = "basilosieko@gmail.com";

export const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export function escapeHtml(value = "") {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

export function safeUrl(url = "") {
    const trimmed = String(url).trim();
    if (!trimmed) return "";

    if (
        trimmed.startsWith("https://") ||
        trimmed.startsWith("http://") ||
        trimmed.startsWith("/") ||
        trimmed.startsWith("./")
    ) {
        return trimmed;
    }

    // Allow base64 image data URLs stored by profile uploads
    if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
        return trimmed;
    }

    // Allow repo-relative asset paths (e.g. "images/bestfriendsnecklaces.jpeg")
    if (
        !trimmed.includes(":") &&
        !trimmed.startsWith("\\") &&
        !trimmed.startsWith("../")
    ) {
        return `./${trimmed}`;
    }

    return "";
}

export async function logStoreActivity(actionType, description, userEmail = "Guest") {
    try {
        await addDoc(collection(db, "activity_logs"), {
            actionType,
            description,
            userEmail,
            timestamp: serverTimestamp()
        });
    } catch (error) {
        console.error("Failed to write activity log:", error);
    }
}

export async function seedDefaultProductsIfEmpty() {
    const user = auth.currentUser;
    if (!user || user.email !== ADMIN_EMAIL) {
        return;
    }

    try {
        const snap = await getDocs(collection(db, "products"));
        if (snap.empty) {
            const defaults = [
                {
                    code: "JWL-101",
                    name: "18k Gold Plated Herringbone Chain",
                    title: "18k Gold Plated Herringbone Chain",
                    category: "Necklaces",
                    price: 4500,
                    priceKes: 4500,
                    active: true,
                    stock: 2,
                    image: "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&q=80"
                }
            ];

            for (const item of defaults) {
                await addDoc(collection(db, "products"), item);
            }
        }
    } catch (error) {
        console.warn("Could not seed default products:", error);
    }
}

function getInitials(label = "RJ") {
    const parts = String(label).trim().split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "RJ";
}

export async function renderSidebarUser(user = auth.currentUser) {
    const badge = document.getElementById("sidebar-user");
    if (!badge) return;

    if (!user) {
        badge.innerHTML = `
            <div class="sidebar-user-row">
                <span class="sidebar-avatar-fallback">RJ</span>
                <div class="sidebar-user-meta">
                    <span class="sidebar-user-name">Guest Visitor</span>
                    <a href="profile.html" class="sidebar-user-sub" style="color:#d4af37; text-decoration:none;">Sign In / Create Profile -&gt;</a>
                </div>
            </div>
        `;
        return;
    }

    let profile = {};
    let isAdmin = user.email === ADMIN_EMAIL;

    try {
        const tokenResult = await user.getIdTokenResult();
        if (tokenResult?.claims?.admin === true) {
            isAdmin = true;
        }
    } catch {
        // Keep email fallback if token refresh fails
    }

    try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (snap.exists()) {
            profile = snap.data();
            if (profile.role === "admin") isAdmin = true;
        }
    } catch (error) {
        console.warn("Could not load user profile for sidebar:", error);
    }

    const displayName = profile.fullName || user.displayName || user.email || "Member";
    const subText = profile.username ? `@${profile.username}` : (user.email || "");
    const rawPhoto = profile.photoURL || profile.photo || profile.avatar || user.photoURL || "";
    const photoURL = safeUrl(rawPhoto);
    const initials = getInitials(displayName);
    const roleTag = isAdmin ? ` <span class="badge">ADMIN</span>` : "";

    badge.innerHTML = `
        <div class="sidebar-user-row">
            ${
                photoURL
                    ? `<img src="${escapeHtml(photoURL)}" alt="${escapeHtml(displayName)}" class="sidebar-avatar" onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';">
                       <span class="sidebar-avatar-fallback" style="display:none;">${escapeHtml(initials)}</span>`
                    : `<span class="sidebar-avatar-fallback">${escapeHtml(initials)}</span>`
            }
            <div class="sidebar-user-meta">
                <span class="sidebar-user-name">${escapeHtml(displayName)}${roleTag}</span>
                <span class="sidebar-user-sub">${escapeHtml(subText)}</span>
            </div>
        </div>
    `;
}

onAuthStateChanged(auth, (user) => {
    renderSidebarUser(user);
});

window.addEventListener("rabet-profile-updated", () => {
    renderSidebarUser(auth.currentUser);
});
