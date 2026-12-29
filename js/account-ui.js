// Trakex User Account / Profile controller
// Saves optional basic details directly into public.user_accounts (RLS: own row only).
import { getClient } from "./auth.js?v=13";

function setNotice(el, message, type = "info") {
  if (!message) {
    el.textContent = "";
    el.className = "notice";
    return;
  }
  el.textContent = message;
  el.className = `notice is-visible notice--${type}`;
}

export function createAccountController({ onBackHome, onSignOut }) {
  const notice = document.getElementById("account-notice");
  const avatar = document.getElementById("account-avatar");
  const usernameEl = document.getElementById("account-username");
  const emailEl = document.getElementById("account-email");
  const sinceEl = document.getElementById("account-since");

  const form = document.getElementById("form-account");
  const inputFullName = document.getElementById("acc-full-name");
  const inputPhone = document.getElementById("acc-phone");
  const inputCity = document.getElementById("acc-city");
  const inputDob = document.getElementById("acc-dob");
  const inputCurrency = document.getElementById("acc-currency");
  const inputBio = document.getElementById("acc-bio");
  const btnSave = document.getElementById("btn-save-account");

  let activeUserId = null;

  document.getElementById("btn-account-back").addEventListener("click", () => onBackHome?.());
  document.getElementById("btn-account-signout").addEventListener("click", () => onSignOut?.());

  async function load(user) {
    setNotice(notice, "");
    if (!user?.id) return;
    activeUserId = user.id;

    try {
      const client = await getClient();
      if (!client) throw new Error("Unable to connect to Supabase.");

      const { data, error } = await client
        .from("user_accounts")
        .select("id, username, email, full_name, phone, city, date_of_birth, bio, preferred_currency, created_at")
        .eq("id", user.id)
        .single();

      if (error) throw error;

      const uname = data.username || user.email?.split("@")[0] || "User";
      avatar.textContent = uname.charAt(0).toUpperCase();
      usernameEl.textContent = uname;
      emailEl.textContent = data.email || user.email || "";
      sinceEl.textContent = data.created_at
        ? `Member since ${new Date(data.created_at).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`
        : "";

      inputFullName.value = data.full_name || "";
      inputPhone.value = data.phone || "";
      inputCity.value = data.city || "";
      inputDob.value = data.date_of_birth || "";
      inputCurrency.value = data.preferred_currency || "INR";
      inputBio.value = data.bio || "";
    } catch (err) {
      setNotice(notice, err?.message || "Could not load account details.", "error");
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeUserId) return;
    setNotice(notice, "");

    const payload = {
      full_name: inputFullName.value.trim() || null,
      phone: inputPhone.value.trim() || null,
      city: inputCity.value.trim() || null,
      date_of_birth: inputDob.value || null,
      preferred_currency: inputCurrency.value || "INR",
      bio: inputBio.value.trim() || null
    };

    btnSave.disabled = true;
    btnSave.textContent = "Saving...";
    try {
      const client = await getClient();
      if (!client) throw new Error("Unable to connect to Supabase.");

      const { error } = await client
        .from("user_accounts")
        .update(payload)
        .eq("id", activeUserId);

      if (error) throw error;
      setNotice(notice, "Profile details saved!", "success");
    } catch (err) {
      setNotice(notice, err?.message || "Could not save profile.", "error");
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = "Save Profile";
    }
  });

  return { load };
}
