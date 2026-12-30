// Trakex User Account / Profile controller
// - Basic profile details (without city or currency) in public.user_accounts (RLS: own row only).
// - Encrypted UPI ID via my-account Edge Function (AES-256-GCM + user_id AAD).
// - Saved Cards (bank name + card nickname only) in public.user_cards (RLS: own rows only).
import {
  getClient,
  getPasswordChecks,
  updateAccountPassword,
  validatePassword,
  verifyCurrentPassword
} from "./auth.js?v=15";
import {
  createUserCard,
  deleteMyAccount,
  deleteUpi,
  deleteUserCard,
  fetchDecryptedUpi,
  fetchUserCards,
  saveEncryptedUpi,
  updateUserCard
} from "./accounts.js?v=16";
import { renderIndianBankOptionsHtml } from "./indian-banks.js?v=14";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setNotice(el, message, type = "info") {
  if (!message) {
    el.textContent = "";
    el.className = "notice";
    return;
  }
  el.textContent = message;
  el.className = `notice is-visible notice--${type}`;
}

export function createAccountController({ onBackHome, onSignOut, onProfileUpdated, onAccountDeleted }) {
  const notice = document.getElementById("account-notice");
  const avatar = document.getElementById("account-avatar");
  const usernameEl = document.getElementById("account-username");
  const handleEl = document.getElementById("account-handle");
  const emailEl = document.getElementById("account-email");
  const sinceEl = document.getElementById("account-since");

  // Profile form (no city or currency)
  const form = document.getElementById("form-account");
  const inputFullName = document.getElementById("acc-full-name");
  const inputPhone = document.getElementById("acc-phone");
  const inputDob = document.getElementById("acc-dob");
  const inputBio = document.getElementById("acc-bio");
  const btnSave = document.getElementById("btn-save-account");

  // Security buttons & 2-step Change Password + Delete Account modals
  const btnOpenChangePw = document.getElementById("btn-open-change-password");
  const btnOpenDeleteAcc = document.getElementById("btn-open-delete-account");

  const modalChangePw = document.getElementById("modal-change-password");
  const changePwError = document.getElementById("change-pw-error");
  const formVerifyPw = document.getElementById("form-verify-current-pw");
  const inputCurrentPw = document.getElementById("acc-current-password");
  const btnVerifyPw = document.getElementById("btn-verify-current-pw");
  const formNewPw = document.getElementById("form-new-pw");
  const inputNewPw = document.getElementById("acc-new-password");
  const inputConfirmPw = document.getElementById("acc-confirm-password");
  const btnChangePw = document.getElementById("btn-change-password");
  const accPwRuleEls = document.querySelectorAll("[data-acc-pw-rule]");

  const modalDeleteAcc = document.getElementById("modal-delete-account");
  const formDeleteAcc = document.getElementById("form-delete-account");
  const deleteAccError = document.getElementById("delete-account-error");
  const inputDeleteAccPw = document.getElementById("delete-account-password");
  const btnConfirmDeleteAcc = document.getElementById("btn-confirm-delete-account");

  // Encrypted UPI ID controls
  const upiDisplayBox = document.getElementById("upi-display-box");
  const upiValueText = document.getElementById("upi-value-text");
  const btnToggleUpi = document.getElementById("btn-toggle-upi");
  const btnEditUpi = document.getElementById("btn-edit-upi");
  const btnDeleteUpi = document.getElementById("btn-delete-upi");
  const formUpi = document.getElementById("form-upi");
  const inputUpiId = document.getElementById("input-upi-id");
  const btnCancelUpi = document.getElementById("btn-cancel-upi");
  const btnSaveUpi = document.getElementById("btn-save-upi");

  // Cards controls
  const cardsCountEl = document.getElementById("cards-count");
  const cardsListEl = document.getElementById("cards-list");
  const btnAddCard = document.getElementById("btn-add-card");

  const modalCard = document.getElementById("modal-card");
  const modalCardTitle = document.getElementById("modal-card-title");
  const formCard = document.getElementById("form-card");
  const cardModalError = document.getElementById("card-modal-error");
  const cardBankSelect = document.getElementById("card-bank");
  const cardNameInput = document.getElementById("card-name");
  const btnDeleteCard = document.getElementById("btn-delete-card");
  const btnSaveCard = document.getElementById("btn-save-card");

  let activeUserId = null;
  let activeUsername = "";
  let activeEmail = "";
  let verifiedCurrentPw = "";
  let upiState = { hasUpi: false, upiId: null, upiMasked: null };
  let showFullUpi = false;
  let pendingUpiDeleteConfirm = false;
  let userCards = [];
  let editingCardId = null;
  let pendingCardDeleteConfirm = false;

  document.getElementById("btn-account-back").addEventListener("click", () => onBackHome?.());
  document.getElementById("btn-account-signout").addEventListener("click", () => onSignOut?.());

  function updateHeroIdentity(fullName, username, email) {
    const cleanFull = String(fullName || "").trim();
    const cleanUser = String(username || email?.split("@")[0] || "User").trim();
    const primary = cleanFull || cleanUser;
    avatar.textContent = primary.charAt(0).toUpperCase() || "U";
    usernameEl.textContent = primary;
    if (cleanFull) {
      handleEl.textContent = `@${cleanUser}`;
      handleEl.hidden = false;
    } else {
      handleEl.textContent = "";
      handleEl.hidden = true;
    }
    emailEl.textContent = email || "";
  }

  function updateAccPasswordChecklist() {
    const checks = getPasswordChecks(inputNewPw.value);
    accPwRuleEls.forEach((el) => {
      const key = el.dataset.accPwRule;
      el.classList.toggle("is-ok", Boolean(checks[key]));
    });
  }

  function renderUpiState({ editing = false } = {}) {
    pendingUpiDeleteConfirm = false;
    btnDeleteUpi.textContent = "Remove";

    if (upiState.hasUpi && !editing) {
      upiDisplayBox.hidden = false;
      formUpi.hidden = true;
      btnCancelUpi.hidden = false;
      upiValueText.textContent = showFullUpi
        ? upiState.upiId || upiState.upiMasked || "••••"
        : upiState.upiMasked || "••••";
      btnToggleUpi.textContent = showFullUpi ? "Hide" : "Show";
      btnToggleUpi.setAttribute("aria-pressed", String(showFullUpi));
    } else {
      upiDisplayBox.hidden = true;
      formUpi.hidden = false;
      btnCancelUpi.hidden = !upiState.hasUpi;
      inputUpiId.value = editing && upiState.upiId ? upiState.upiId : "";
    }
  }

  function renderCardsList() {
    cardsCountEl.textContent = userCards.length > 0 ? `(${userCards.length})` : "";
    if (userCards.length === 0) {
      cardsListEl.innerHTML = `<div class="cards-empty">No cards added yet. Tap <strong>+ Add Card</strong> to save your bank &amp; card nickname.</div>`;
      return;
    }

    cardsListEl.innerHTML = userCards
      .map(
        (c) => `
        <div class="card-item" data-card-id="${escapeHtml(c.id)}">
          <div class="card-item__info">
            <p class="card-item__name">${escapeHtml(c.card_name)}</p>
            <p class="card-item__bank">${escapeHtml(c.bank_name)}</p>
          </div>
          <div class="card-item__actions">
            <button type="button" class="btn-xs" data-edit-card="${escapeHtml(c.id)}">Edit</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  function openCardModal(cardToEdit = null) {
    setNotice(cardModalError, "");
    pendingCardDeleteConfirm = false;
    btnDeleteCard.textContent = "Delete";

    if (cardToEdit) {
      editingCardId = cardToEdit.id;
      modalCardTitle.textContent = "Edit Card";
      btnSaveCard.textContent = "Update Card";
      btnDeleteCard.hidden = false;
      cardBankSelect.innerHTML = renderIndianBankOptionsHtml(cardToEdit.bank_name);
      cardNameInput.value = cardToEdit.card_name;
    } else {
      editingCardId = null;
      modalCardTitle.textContent = "Add Card";
      btnSaveCard.textContent = "Save Card";
      btnDeleteCard.hidden = true;
      cardBankSelect.innerHTML = renderIndianBankOptionsHtml("");
      cardNameInput.value = "";
    }

    modalCard.hidden = false;
    cardBankSelect.focus();
  }

  function closeCardModal() {
    modalCard.hidden = true;
    editingCardId = null;
    pendingCardDeleteConfirm = false;
    btnDeleteCard.textContent = "Delete";
  }

  async function load(user) {
    setNotice(notice, "");
    if (!user?.id) return;
    activeUserId = user.id;

    const profileTask = (async () => {
      const client = await getClient();
      if (!client) throw new Error("Unable to connect to Supabase.");

      const { data, error } = await client
        .from("user_accounts")
        .select("id, username, email, full_name, phone, date_of_birth, bio, created_at")
        .eq("id", user.id)
        .single();

      if (error) throw error;

      const uname = data.username || user.email?.split("@")[0] || "User";
      activeUsername = uname;
      activeEmail = data.email || user.email || "";
      updateHeroIdentity(data.full_name, uname, activeEmail);
      sinceEl.textContent = data.created_at
        ? `Member since ${new Date(data.created_at).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`
        : "";

      inputFullName.value = data.full_name || "";
      inputPhone.value = data.phone || "";
      inputDob.value = data.date_of_birth || "";
      inputBio.value = data.bio || "";
      onProfileUpdated?.({
        username: uname,
        fullName: (data.full_name || "").trim(),
        email: activeEmail
      });
    })();

    const [profileRes, upiRes, cardsRes] = await Promise.allSettled([
      profileTask,
      fetchDecryptedUpi(),
      fetchUserCards()
    ]);

    const errors = [];

    if (profileRes.status === "rejected") {
      errors.push(profileRes.reason?.message || "Could not load profile details.");
    }

    if (upiRes.status === "fulfilled") {
      const res = upiRes.value || {};
      upiState = {
        hasUpi: Boolean(res.hasUpi),
        upiId: res.upiId || null,
        upiMasked: res.upiMasked || null
      };
      showFullUpi = false;
      renderUpiState({ editing: false });
    } else {
      errors.push(`UPI ID: ${upiRes.reason?.message || "Could not load encrypted UPI ID."}`);
      renderUpiState({ editing: false });
    }

    if (cardsRes.status === "fulfilled") {
      userCards = cardsRes.value || [];
      renderCardsList();
    } else {
      errors.push(`Cards: ${cardsRes.reason?.message || "Could not load cards."}`);
      cardsListEl.innerHTML = `<div class="cards-empty">Couldn't load cards. Run <code>supabase/04_my_accounts_upi_and_cards.sql</code> in Supabase SQL Editor.</div>`;
    }

    if (errors.length > 0) {
      setNotice(notice, errors.join(" "), "error");
    }
  }

  function reset() {
    activeUserId = null;
    activeUsername = "";
    activeEmail = "";
    verifiedCurrentPw = "";
    upiState = { hasUpi: false, upiId: null, upiMasked: null };
    showFullUpi = false;
    pendingUpiDeleteConfirm = false;
    userCards = [];
    editingCardId = null;
    pendingCardDeleteConfirm = false;
    renderUpiState({ editing: false });
    cardsListEl.innerHTML = "";
    cardsCountEl.textContent = "";
    formVerifyPw.reset();
    formNewPw.reset();
    formDeleteAcc.reset();
    modalChangePw.hidden = true;
    modalDeleteAcc.hidden = true;
    updateAccPasswordChecklist();
    setNotice(changePwError, "");
    setNotice(deleteAccError, "");
    setNotice(notice, "");
  }

  // Save profile (without city or currency)
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeUserId) return;
    setNotice(notice, "");

    const payload = {
      full_name: inputFullName.value.trim() || null,
      phone: inputPhone.value.trim() || null,
      date_of_birth: inputDob.value || null,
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
      updateHeroIdentity(payload.full_name, activeUsername, activeEmail);
      onProfileUpdated?.({
        username: activeUsername,
        fullName: payload.full_name || "",
        email: activeEmail
      });
      setNotice(notice, "Profile details saved!", "success");
    } catch (err) {
      setNotice(notice, err?.message || "Could not save profile.", "error");
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = "Save Profile";
    }
  });

  // Encrypted UPI ID events
  btnToggleUpi.addEventListener("click", () => {
    showFullUpi = !showFullUpi;
    upiValueText.textContent = showFullUpi
      ? upiState.upiId || upiState.upiMasked || "••••"
      : upiState.upiMasked || "••••";
    btnToggleUpi.textContent = showFullUpi ? "Hide" : "Show";
    btnToggleUpi.setAttribute("aria-pressed", String(showFullUpi));
  });

  btnEditUpi.addEventListener("click", () => {
    setNotice(notice, "");
    renderUpiState({ editing: true });
    inputUpiId.focus();
  });

  btnCancelUpi.addEventListener("click", () => {
    setNotice(notice, "");
    renderUpiState({ editing: false });
  });

  formUpi.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(notice, "");
    const value = inputUpiId.value.trim();
    if (!value) {
      setNotice(notice, "Please enter a UPI ID.", "error");
      inputUpiId.focus();
      return;
    }

    btnSaveUpi.disabled = true;
    btnSaveUpi.textContent = "Encrypting...";
    try {
      const saved = await saveEncryptedUpi(value);
      upiState = {
        hasUpi: true,
        upiId: saved.upiId,
        upiMasked: saved.upiMasked
      };
      showFullUpi = false;
      renderUpiState({ editing: false });
      setNotice(notice, "UPI ID encrypted (AES-256-GCM) and saved securely.", "success");
    } catch (err) {
      setNotice(notice, err?.message || "Could not save UPI ID.", "error");
    } finally {
      btnSaveUpi.disabled = false;
      btnSaveUpi.textContent = "Save encrypted";
    }
  });

  btnDeleteUpi.addEventListener("click", async () => {
    if (!pendingUpiDeleteConfirm) {
      pendingUpiDeleteConfirm = true;
      btnDeleteUpi.textContent = "Confirm?";
      return;
    }
    btnDeleteUpi.disabled = true;
    btnDeleteUpi.textContent = "Removing...";
    setNotice(notice, "");
    try {
      await deleteUpi();
      upiState = { hasUpi: false, upiId: null, upiMasked: null };
      showFullUpi = false;
      renderUpiState({ editing: false });
      setNotice(notice, "Encrypted UPI ID removed.", "success");
    } catch (err) {
      setNotice(notice, err?.message || "Could not remove UPI ID.", "error");
      pendingUpiDeleteConfirm = false;
      btnDeleteUpi.textContent = "Remove";
    } finally {
      btnDeleteUpi.disabled = false;
    }
  });

  // Cards events
  btnAddCard.addEventListener("click", () => openCardModal(null));

  cardsListEl.addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-card]");
    if (!editBtn) return;
    const card = userCards.find((c) => c.id === editBtn.dataset.editCard);
    if (card) openCardModal(card);
  });

  formCard.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(cardModalError, "");
    const bank_name = cardBankSelect.value.trim();
    const card_name = cardNameInput.value.trim();

    if (!bank_name) {
      setNotice(cardModalError, "Please select a bank from the list.", "error");
      cardBankSelect.focus();
      return;
    }
    if (!card_name) {
      setNotice(cardModalError, "Please enter a card name.", "error");
      cardNameInput.focus();
      return;
    }

    btnSaveCard.disabled = true;
    const prevLabel = editingCardId ? "Update Card" : "Save Card";
    btnSaveCard.textContent = "Saving...";
    try {
      if (editingCardId) {
        const updated = await updateUserCard(editingCardId, { bank_name, card_name });
        userCards = userCards.map((c) => (c.id === updated.id ? updated : c));
        setNotice(notice, "Card updated.", "success");
      } else {
        const created = await createUserCard({ bank_name, card_name });
        userCards = [created, ...userCards];
        setNotice(notice, `Saved "${created.card_name}".`, "success");
      }
      renderCardsList();
      closeCardModal();
    } catch (err) {
      setNotice(cardModalError, err?.message || "Could not save card.", "error");
    } finally {
      btnSaveCard.disabled = false;
      btnSaveCard.textContent = prevLabel;
    }
  });

  btnDeleteCard.addEventListener("click", async () => {
    if (!editingCardId) return;
    if (!pendingCardDeleteConfirm) {
      pendingCardDeleteConfirm = true;
      btnDeleteCard.textContent = "Confirm?";
      return;
    }
    btnDeleteCard.disabled = true;
    btnDeleteCard.textContent = "Deleting...";
    try {
      await deleteUserCard(editingCardId);
      userCards = userCards.filter((c) => c.id !== editingCardId);
      renderCardsList();
      closeCardModal();
      setNotice(notice, "Card deleted.", "success");
    } catch (err) {
      setNotice(cardModalError, err?.message || "Could not delete card.", "error");
      pendingCardDeleteConfirm = false;
      btnDeleteCard.textContent = "Delete";
    } finally {
      btnDeleteCard.disabled = false;
    }
  });

  // 2-Step Change Password modal (Step 1: verify current -> Step 2: new & confirm)
  function openChangePasswordModal() {
    verifiedCurrentPw = "";
    formVerifyPw.reset();
    formNewPw.reset();
    formVerifyPw.hidden = false;
    formNewPw.hidden = true;
    updateAccPasswordChecklist();
    setNotice(changePwError, "");
    modalChangePw.hidden = false;
    inputCurrentPw.focus();
  }

  btnOpenChangePw.addEventListener("click", openChangePasswordModal);

  formVerifyPw.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(changePwError, "");

    const currentPassword = inputCurrentPw.value;
    if (!currentPassword) {
      setNotice(changePwError, "Please enter your current password.", "error");
      inputCurrentPw.focus();
      return;
    }

    btnVerifyPw.disabled = true;
    btnVerifyPw.textContent = "Checking...";
    try {
      await verifyCurrentPassword({ email: activeEmail, currentPassword });
      verifiedCurrentPw = currentPassword;
      inputCurrentPw.value = "";
      formVerifyPw.hidden = true;
      formNewPw.hidden = false;
      updateAccPasswordChecklist();
      inputNewPw.focus();
    } catch (err) {
      setNotice(changePwError, err?.message || "Current password is incorrect.", "error");
    } finally {
      btnVerifyPw.disabled = false;
      btnVerifyPw.textContent = "Continue";
    }
  });

  inputNewPw.addEventListener("input", updateAccPasswordChecklist);

  formNewPw.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(changePwError, "");

    const newPassword = inputNewPw.value;
    const confirmPassword = inputConfirmPw.value;

    const pwErr = validatePassword(newPassword);
    if (pwErr) {
      setNotice(changePwError, pwErr, "error");
      inputNewPw.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      setNotice(changePwError, "New passwords do not match.", "error");
      inputConfirmPw.focus();
      return;
    }
    if (verifiedCurrentPw && verifiedCurrentPw === newPassword) {
      setNotice(changePwError, "New password must be different from your current password.", "error");
      inputNewPw.focus();
      return;
    }

    btnChangePw.disabled = true;
    btnChangePw.textContent = "Updating...";
    try {
      await updateAccountPassword({ newPassword, currentPassword: verifiedCurrentPw });
      verifiedCurrentPw = "";
      formNewPw.reset();
      updateAccPasswordChecklist();
      modalChangePw.hidden = true;
      setNotice(notice, "Password updated successfully!", "success");
    } catch (err) {
      setNotice(changePwError, err?.message || "Could not update password.", "error");
    } finally {
      btnChangePw.disabled = false;
      btnChangePw.textContent = "Update Password";
    }
  });

  // Delete Own Account modal (verifies password on server and cascades all data)
  btnOpenDeleteAcc.addEventListener("click", () => {
    formDeleteAcc.reset();
    setNotice(deleteAccError, "");
    modalDeleteAcc.hidden = false;
    inputDeleteAccPw.focus();
  });

  formDeleteAcc.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(deleteAccError, "");

    const currentPassword = inputDeleteAccPw.value;
    if (!currentPassword) {
      setNotice(deleteAccError, "Please enter your current password to confirm.", "error");
      inputDeleteAccPw.focus();
      return;
    }

    btnConfirmDeleteAcc.disabled = true;
    btnConfirmDeleteAcc.textContent = "Deleting...";
    try {
      await deleteMyAccount(currentPassword);
      formDeleteAcc.reset();
      modalDeleteAcc.hidden = true;
      onAccountDeleted?.();
    } catch (err) {
      setNotice(deleteAccError, err?.message || "Could not delete account.", "error");
    } finally {
      btnConfirmDeleteAcc.disabled = false;
      btnConfirmDeleteAcc.textContent = "Permanently Delete";
    }
  });

  return { load, reset };
}
