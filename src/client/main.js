const loginTab = document.querySelector("#login-tab");
const registerTab = document.querySelector("#register-tab");
const loginForm = document.querySelector("#login-form");
const registerForm = document.querySelector("#register-form");
const toast = document.querySelector("#toast");
const authView = document.querySelector("#auth-view");
const successView = document.querySelector("#success-view");
const googleAccount = document.querySelector("#google-account");
const passwordField = document.querySelector("#password-field");
const signupEmailHint = document.querySelector("#signup-email-hint");
let googleSignup = false;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 4200);
}

function setBusy(form, busy) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = busy;
  button.classList.toggle("loading", busy);
}

async function request(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || "আবার চেষ্টা করুন।");
  return result;
}

function showUser(user, message) {
  authView.hidden = true;
  successView.hidden = false;
  document.querySelector("#welcome-title").textContent = `স্বাগতম, ${user.ownerName}`;
  document.querySelector("#welcome-detail").textContent = `${user.shopName} — ${message}`;
  document.querySelector("#success-user-id").textContent = user.userId;
}

function switchTab(isRegister) {
  loginForm.hidden = isRegister;
  registerForm.hidden = !isRegister;
  loginTab.classList.toggle("active", !isRegister);
  registerTab.classList.toggle("active", isRegister);
  loginTab.setAttribute("aria-selected", String(!isRegister));
  registerTab.setAttribute("aria-selected", String(isRegister));
  document.querySelector("#form-eyebrow").textContent = isRegister
    ? "শুরু হোক আজই"
    : "আবার স্বাগতম";
  document.querySelector("#form-title").innerHTML = isRegister
    ? "আপনার দোকান<br />নিবন্ধন করুন"
    : "আপনার অ্যাকাউন্টে<br />লগইন করুন";
  document.querySelector("#form-subtitle").textContent = isRegister
    ? "কয়েকটি তথ্য দিলেই আপনার অ্যাকাউন্ট তৈরি হবে।"
    : "আপনার ব্যবসা চালিয়ে যেতে তথ্য দিন।";
}

loginTab.addEventListener("click", () => switchTab(false));
registerTab.addEventListener("click", () => switchTab(true));

document.querySelectorAll("[data-toggle-password]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.togglePassword);
    input.type = input.type === "password" ? "text" : "password";
    button.textContent = input.type === "password" ? "দেখুন" : "লুকান";
  });
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(loginForm, true);
  const form = new FormData(loginForm);
  try {
    const result = await request("/api/auth/login", {
      userId: form.get("userId"),
      password: form.get("password")
    });
    showUser(result.user, result.message);
  } catch (error) {
    showToast(error.message || "লগইন করা যায়নি। আবার চেষ্টা করুন।");
  } finally {
    setBusy(loginForm, false);
  }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(registerForm, true);
  const form = new FormData(registerForm);
  const body = {
    shopName: form.get("shopName"),
    ownerName: form.get("ownerName"),
    phone: form.get("phone")
  };
  if (!googleSignup) body.password = form.get("password");
  try {
    const result = await request("/api/auth/register", body);
    showUser(result.user, result.message);
    window.history.replaceState({}, "", "/");
  } catch (error) {
    showToast(error.message || "নিবন্ধন করা যায়নি। আবার চেষ্টা করুন।");
  } finally {
    setBusy(registerForm, false);
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/auth/logout", {});
    window.location.reload();
  } catch (error) {
    showToast(error.message || "লগআউট করা যায়নি। আবার চেষ্টা করুন।");
  }
});

async function initialize() {
  const params = new URLSearchParams(window.location.search);
  try {
    const response = await fetch("/api/auth/google/enabled");
    if (!response.ok) throw new Error("Google sign-in status unavailable");
    const { enabled } = await response.json();
    document.querySelector("#google-oauth").hidden = !enabled;
  } catch {
    showToast("Google sign-in status could not be loaded.");
  }

  if (params.get("error") === "google") {
    showToast("Google দিয়ে লগইন করা যায়নি। আবার চেষ্টা করুন।");
    window.history.replaceState({}, "", "/");
  }
  if (params.get("google") === "success") {
    window.history.replaceState({}, "", "/");
  }
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (response.ok) {
      const { user } = await response.json();
      showUser(user, "আপনার অ্যাকাউন্টে প্রবেশ করেছেন।");
      return;
    }
    if (response.status !== 401) {
      showToast("সার্ভারে সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।");
    }
  } catch {
    showToast("সার্ভারের সাথে সংযোগ করা যাচ্ছে না।");
  }

  if (params.get("googleSignup") === "1") {
    try {
      const response = await fetch("/api/auth/google/pending", {
        credentials: "same-origin"
      });
      if (!response.ok) throw new Error("Google নিবন্ধনের সময় শেষ হয়েছে।");
      const { pending } = await response.json();
      googleSignup = true;
      switchTab(true);
      googleAccount.hidden = false;
      googleAccount.textContent = `Google অ্যাকাউন্ট: ${pending.email}`;
      passwordField.hidden = true;
      document.querySelector("#register-password").required = false;
      signupEmailHint.hidden = false;
      signupEmailHint.textContent = "Google দিয়ে যাচাইকৃত অ্যাকাউন্ট ব্যবহার করা হবে।";
      const ownerName = document.querySelector("#owner-name");
      if (!ownerName.value && pending.ownerName) ownerName.value = pending.ownerName;
      window.history.replaceState({}, "", "/");
    } catch (error) {
      showToast(error.message || "Google নিবন্ধনের সময় শেষ হয়েছে।");
    }
  }
}

initialize();
