import { SUPABASE_URL, SUPABASE_ANON_KEY, CALENDAR_ADMIN_EMAIL } from "./supabase-config.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
let supabase = null;
const DEFAULT_THEME = { accent: "#d59572", background: "midnight" };

let session = null;
let isAdmin = false;
let settings = { id: 1, title: "Osm dní. Osm překvapení.", subtitle: "", theme: DEFAULT_THEME };
let entries = [];
let attempts = [];
let authMode = "login";
let selectedEntryId = null;
let isNewEntry = false;
let deferredInstallPrompt = null;
let toastTimer;

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function safeWebURL(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function safeYouTubeEmbed(value) {
  try {
    const url = new URL(value);
    let id = "";
    if (url.hostname === "youtu.be") id = url.pathname.slice(1);
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      id = url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.split("/").filter(Boolean).at(-1);
    }
    return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : "";
  } catch {
    return "";
  }
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function setAuthMessage(message, isError = false) {
  const node = $("#authMessage");
  node.textContent = message;
  node.classList.toggle("error", isError);
}

function localDate() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" }).format(new Date());
}

function formatDate(value, options = { day: "numeric", month: "long" }) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? "Bez data" : new Intl.DateTimeFormat("cs-CZ", options).format(date);
}

function isUnlocked(entry) {
  return isAdmin || entry.event_date <= localDate();
}

function userAttempt(entryId, kind) {
  return attempts.find(attempt => attempt.entry_id === entryId && attempt.kind === kind);
}

function applyTheme() {
  const theme = { ...DEFAULT_THEME, ...(settings.theme || {}) };
  document.documentElement.style.setProperty("--accent", /^#[\da-f]{6}$/i.test(theme.accent) ? theme.accent : DEFAULT_THEME.accent);
  document.body.dataset.background = ["midnight", "evergreen", "berry"].includes(theme.background) ? theme.background : "midnight";
}

function render() {
  document.title = settings.title || "Vánoční kalendář 2026";
  $("#pageTitle").innerHTML = `${escapeHTML(settings.title).replace(/\.\s+/, ".<br>")}`;
  $("#pageSubtitle").textContent = settings.subtitle;
  applyTheme();
  renderCalendar();
  renderChallenges();
  const score = attempts.reduce((total, attempt) => total + Number(attempt.points || 0), 0);
  $("#scoreValue").textContent = String(score);
  $("#scoreSummary").textContent = `${score} ${score === 1 ? "bod" : score >= 2 && score <= 4 ? "body" : "bodů"}`;
  const openCount = entries.filter(isUnlocked).length;
  $("#openCount").textContent = `${openCount} z ${entries.length} okének otevřeno`;
  $("#editButton").hidden = !isAdmin;
}

function renderCalendar() {
  const grid = $("#calendarGrid");
  if (!entries.length) {
    grid.innerHTML = '<p class="empty-list">Kalendář zatím nemá žádná okénka.</p>';
    return;
  }
  grid.innerHTML = entries.map((entry, index) => {
    const opened = isUnlocked(entry);
    const day = formatDate(entry.event_date, { day: "2-digit" });
    const month = formatDate(entry.event_date, { month: "short" }).replace(".", "");
    return `<button class="door-card ${opened ? "unlocked" : "locked"}" type="button" data-open-entry="${escapeHTML(entry.id)}" aria-label="${opened ? "Otevřít" : "Zamčeno do"} ${escapeHTML(formatDate(entry.event_date))}">
      <span class="door-top"><span class="door-number">${escapeHTML(day)}</span><span>${escapeHTML(month)}</span></span>
      <span class="door-bottom"><span class="door-title">${escapeHTML(entry.title || `Okénko ${index + 1}`)}</span><span class="door-open-icon" aria-hidden="true">${opened ? "↗" : "⌑"}</span></span>
    </button>`;
  }).join("");
}

function renderChallenges() {
  const activities = entries.flatMap(entry => {
    const content = entry.content || {};
    const items = [];
    if (content.question && Array.isArray(content.options) && content.options.length > 1) {
      items.push({ entry, kind: "quiz", label: content.question, points: content.quizPoints || 10, icon: "✧" });
    }
    if (content.task) {
      items.push({ entry, kind: "task", label: content.task, points: content.taskPoints || 5, icon: "✓" });
    }
    return items;
  });
  $("#challengeCount").textContent = `${activities.length} ${activities.length === 1 ? "AKTIVITA" : "AKTIVITY"}`;
  $("#challengeList").innerHTML = activities.length ? activities.map(item => {
    const result = userAttempt(item.entry.id, item.kind);
    const unlocked = isUnlocked(item.entry);
    return `<div class="challenge-row">
      <button class="challenge-row-main" type="button" data-open-entry="${escapeHTML(item.entry.id)}" aria-label="Otevřít aktivitu">
        <span class="challenge-kind" aria-hidden="true">${item.icon}</span>
        <span><span class="challenge-name">${escapeHTML(item.label)}</span><br><span class="challenge-date">${escapeHTML(formatDate(item.entry.event_date))}${result ? " · splněno" : ""}</span></span>
      </button>
      <span class="challenge-points">${result ? `+${result.points}` : unlocked ? `${item.points} b` : "zamčeno"}</span>
    </div>`;
  }).join("") : '<p class="empty-list">Aktivity se objeví po přidání kvízů nebo úkolů.</p>';
}

function showDialog(dialog) {
  if (!dialog.open) dialog.showModal();
}

function openEntry(entryId) {
  const entry = entries.find(item => item.id === entryId);
  if (!entry) return;
  const dialog = $("#doorDialog");
  if (!isUnlocked(entry)) {
    $("#doorContent").innerHTML = `<div class="door-content"><span class="door-date">${escapeHTML(formatDate(entry.event_date).toLocaleUpperCase("cs-CZ"))}</span><h2>Ještě chvilku…</h2><p>Tohle okénko se otevře ${escapeHTML(formatDate(entry.event_date))}. Těšíme se!</p></div>`;
    showDialog(dialog);
    return;
  }

  const content = entry.content || {};
  const imageURL = safeWebURL(content.imageUrl);
  const linkURL = safeWebURL(content.linkUrl);
  const videoURL = safeYouTubeEmbed(content.videoUrl);
  const options = Array.isArray(content.options) ? content.options : [];
  const quizAttempt = userAttempt(entry.id, "quiz");
  const taskAttempt = userAttempt(entry.id, "task");
  const quizMarkup = content.question && options.length > 1 ? `
    <form class="quiz-box" id="quizForm" data-entry-id="${escapeHTML(entry.id)}">
      <h3>${escapeHTML(content.question)}</h3>
      ${options.map((option, index) => `<label class="quiz-option"><input type="radio" name="answer" value="${index}" ${quizAttempt ? "disabled" : ""} required><span>${escapeHTML(option)}</span></label>`).join("")}
      <button class="button button-primary" type="submit" ${quizAttempt ? "disabled" : ""}>${quizAttempt ? "Odpověď odeslána" : "Odeslat odpověď"}</button>
      <p class="quiz-result" id="quizResult">${quizAttempt ? (quizAttempt.is_correct ? `Správně! Získáváš ${quizAttempt.points} bodů.` : "Tentokrát to nevyšlo. Děkujeme za účast!") : ""}</p>
    </form>` : "";
  const taskMarkup = content.task ? `<div class="task-box"><strong>Dnešní výzva</strong><p>${escapeHTML(content.task)}</p><button class="button button-outline task-action" data-complete-task="${escapeHTML(entry.id)}" type="button" ${taskAttempt ? "disabled" : ""}>${taskAttempt ? `Splněno · +${taskAttempt.points} bodů` : `Splnit výzvu · ${Number(content.taskPoints || 5)} bodů`}</button></div>` : "";

  $("#doorContent").innerHTML = `<article class="door-content">
    <span class="door-date">${escapeHTML(formatDate(entry.event_date).toLocaleUpperCase("cs-CZ"))}</span>
    <h2>${escapeHTML(entry.title)}</h2>
    ${content.body ? `<p>${escapeHTML(content.body)}</p>` : ""}
    ${imageURL ? `<img class="door-image" src="${escapeHTML(imageURL)}" alt="" loading="lazy">` : ""}
    ${videoURL ? `<iframe class="door-video" src="${escapeHTML(videoURL)}" title="Video: ${escapeHTML(entry.title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>` : ""}
    ${content.videoUrl && !videoURL && safeWebURL(content.videoUrl) ? `<a class="door-link" href="${escapeHTML(safeWebURL(content.videoUrl))}" target="_blank" rel="noopener noreferrer">Přehrát video ↗</a>` : ""}
    ${linkURL ? `<a class="door-link" href="${escapeHTML(linkURL)}" target="_blank" rel="noopener noreferrer">${escapeHTML(content.linkLabel || "Otevřít odkaz")} ↗</a>` : ""}
    ${content.surprise ? `<div class="surprise-box"><strong>Malé překvapení</strong><p>${escapeHTML(content.surprise)}</p></div>` : ""}
    ${taskMarkup}${quizMarkup}
  </article>`;
  showDialog(dialog);
}

function showApp() {
  $("#authGate").hidden = true;
  $("#appShell").hidden = false;
  $("#userEmail").textContent = session.user.email;
  $("#userEmail").hidden = false;
  $("#signOutButton").hidden = false;
}

function showAuth() {
  $("#authGate").hidden = false;
  $("#appShell").hidden = true;
  $("#userEmail").hidden = true;
  $("#signOutButton").hidden = true;
  $("#setupMessage").hidden = configured;
  $("#authForm").hidden = !configured;
  $$(".auth-tab").forEach(tab => { tab.disabled = !configured; });
}

async function loadCalendar() {
  isAdmin = Boolean(CALENDAR_ADMIN_EMAIL) && session.user.email?.toLowerCase() === CALENDAR_ADMIN_EMAIL.toLowerCase();
  const [{ data: settingsRow, error: settingsError }, { data: entryRows, error: entriesError }, { data: attemptRows, error: attemptsError }] = await Promise.all([
    supabase.from("calendar_settings").select("id,title,subtitle,theme").eq("id", 1).maybeSingle(),
    supabase.from("calendar_entries").select("id,position,event_date,title,content").order("position"),
    supabase.from("quiz_attempts").select("entry_id,kind,is_correct,points").eq("user_id", session.user.id)
  ]);
  if (settingsError || entriesError || attemptsError) {
    const error = settingsError || entriesError || attemptsError;
    showToast(`Nepodařilo se načíst kalendář: ${error.message}`);
    return;
  }
  if (settingsRow) settings = settingsRow;
  entries = entryRows || [];
  attempts = attemptRows || [];
  if (isAdmin) {
    const { data: keys, error: keysError } = await supabase.from("calendar_quiz_keys").select("entry_id,correct_index");
    if (keysError) {
      showToast(`Nepodařilo se načíst nastavení kvízů: ${keysError.message}`);
      return;
    }
    const keyByEntry = new Map((keys || []).map(key => [key.entry_id, key.correct_index]));
    entries.forEach(entry => { entry.quizKey = keyByEntry.get(entry.id) ?? 0; });
  }
  showApp();
  render();
}

async function persistAttempt(entryId, kind, submittedAnswer = null) {
  const { data, error } = await supabase.from("quiz_attempts").insert({
    user_id: session.user.id,
    entry_id: entryId,
    kind,
    submitted_answer: kind === "quiz" ? Number(submittedAnswer) : null
  }).select("entry_id,kind,is_correct,points").single();
  if (error) {
    showToast(`Výsledek se nepodařilo uložit: ${error.message}`);
    return null;
  }
  const index = attempts.findIndex(attempt => attempt.entry_id === entryId && attempt.kind === kind);
  if (index >= 0) attempts[index] = data;
  else attempts.push(data);
  render();
  return data;
}

function populateSettingsForm() {
  const form = $("#settingsForm");
  form.elements.title.value = settings.title || "";
  form.elements.subtitle.value = settings.subtitle || "";
  form.elements.accent.value = settings.theme?.accent || DEFAULT_THEME.accent;
  form.elements.background.value = settings.theme?.background || DEFAULT_THEME.background;
}

function renderEditorEntries() {
  const list = $("#editorEntries");
  list.innerHTML = entries.map(entry => `<button class="editor-entry ${entry.id === selectedEntryId ? "selected" : ""}" type="button" data-select-entry="${escapeHTML(entry.id)}"><span>${escapeHTML(formatDate(entry.event_date))}</span><span>${escapeHTML(entry.title)}</span></button>`).join("");
}

function populateEntryForm(entry) {
  const form = $("#entryForm");
  const content = entry?.content || {};
  $("#entryPlaceholder").hidden = Boolean(entry);
  $("#entryFields").hidden = !entry;
  if (!entry) return;
  form.elements.date.value = entry.event_date || "";
  form.elements.title.value = entry.title || "";
  form.elements.body.value = content.body || "";
  form.elements.imageUrl.value = content.imageUrl || "";
  form.elements.videoUrl.value = content.videoUrl || "";
  form.elements.linkUrl.value = content.linkUrl || "";
  form.elements.linkLabel.value = content.linkLabel || "";
  form.elements.surprise.value = content.surprise || "";
  form.elements.task.value = content.task || "";
  form.elements.taskPoints.value = content.taskPoints ?? 5;
  form.elements.question.value = content.question || "";
  form.elements.options.value = Array.isArray(content.options) ? content.options.join("\n") : "";
  form.elements.correctIndex.value = Number(entry.quizKey ?? 0) + 1;
  form.elements.quizPoints.value = content.quizPoints ?? 10;
  $("#deleteEntryButton").hidden = isNewEntry;
}

function contentFromForm(form) {
  const options = form.elements.options.value.split("\n").map(value => value.trim()).filter(Boolean);
  const content = {
    body: form.elements.body.value.trim(),
    imageUrl: safeWebURL(form.elements.imageUrl.value.trim()),
    videoUrl: safeWebURL(form.elements.videoUrl.value.trim()),
    linkUrl: safeWebURL(form.elements.linkUrl.value.trim()),
    linkLabel: form.elements.linkLabel.value.trim(),
    surprise: form.elements.surprise.value.trim(),
    task: form.elements.task.value.trim(),
    taskPoints: Math.min(100, Math.max(0, Number(form.elements.taskPoints.value) || 0)),
    question: form.elements.question.value.trim(),
    options,
    quizPoints: Math.min(100, Math.max(0, Number(form.elements.quizPoints.value) || 0))
  };
  if (!content.question || options.length < 2) {
    delete content.question;
    delete content.options;
    delete content.correctIndex;
    delete content.quizPoints;
  }
  for (const [key, value] of Object.entries(content)) {
    if (value === "" || value === null || value === undefined) delete content[key];
  }
  return content;
}

async function saveSettings(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const next = {
    title: form.elements.title.value.trim(),
    subtitle: form.elements.subtitle.value.trim(),
    theme: { accent: form.elements.accent.value, background: form.elements.background.value },
    updated_at: new Date().toISOString()
  };
  const status = $("#settingsStatus");
  status.textContent = "Ukládám…";
  const { data, error } = await supabase.from("calendar_settings").update(next).eq("id", 1).select("id,title,subtitle,theme").single();
  if (error) {
    status.textContent = "";
    showToast(`Vzhled se nepodařilo uložit: ${error.message}`);
    return;
  }
  settings = data;
  render();
  status.textContent = "Uloženo";
}

async function saveEntry(event) {
  event.preventDefault();
  if (!isAdmin) return;
  const form = event.currentTarget;
  const current = entries.find(entry => entry.id === selectedEntryId);
  const maxPosition = Math.max(0, ...entries.map(entry => Number(entry.position) || 0));
  const payload = {
    id: selectedEntryId,
    position: current?.position ?? maxPosition + 1,
    event_date: form.elements.date.value,
    title: form.elements.title.value.trim(),
    content: contentFromForm(form),
    updated_at: new Date().toISOString()
  };
  $("#entryStatus").textContent = "Ukládám…";
  const query = isNewEntry
    ? supabase.from("calendar_entries").insert(payload)
    : supabase.from("calendar_entries").update(payload).eq("id", selectedEntryId);
  const { error } = await query;
  if (error) {
    $("#entryStatus").textContent = "";
    showToast(`Okénko se nepodařilo uložit: ${error.message}`);
    return;
  }
  const hasQuiz = Boolean(payload.content.question && payload.content.options?.length > 1);
  const quizKeyQuery = hasQuiz
    ? supabase.from("calendar_quiz_keys").upsert({
      entry_id: payload.id,
      correct_index: Math.max(0, Math.min(payload.content.options.length - 1, Number(form.elements.correctIndex.value) - 1))
    }, { onConflict: "entry_id" })
    : supabase.from("calendar_quiz_keys").delete().eq("entry_id", payload.id);
  const { error: quizKeyError } = await quizKeyQuery;
  if (isNewEntry) entries.push(payload);
  else entries = entries.map(entry => entry.id === selectedEntryId ? payload : entry);
  if (hasQuiz && !quizKeyError) payload.quizKey = Math.max(0, Math.min(payload.content.options.length - 1, Number(form.elements.correctIndex.value) - 1));
  isNewEntry = false;
  $("#entryStatus").textContent = quizKeyError ? "Okénko uloženo" : "Uloženo";
  render();
  renderEditorEntries();
  populateEntryForm(payload);
  if (quizKeyError) showToast(`Okénko bylo uloženo, ale odpověď kvízu ne: ${quizKeyError.message}`);
}

function addEntry() {
  const lastDate = entries.map(entry => entry.event_date).sort().at(-1) || "2026-12-23";
  const nextDate = new Date(`${lastDate}T12:00:00`);
  nextDate.setDate(nextDate.getDate() + 1);
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "UTC" }).format(nextDate);
  selectedEntryId = `cell-${crypto.randomUUID()}`;
  isNewEntry = true;
  const entry = { id: selectedEntryId, event_date: date, title: "Nové okénko", content: {} };
  renderEditorEntries();
  populateEntryForm(entry);
}

async function deleteEntry() {
  const entry = entries.find(item => item.id === selectedEntryId);
  if (!entry || !window.confirm(`Opravdu smazat okénko „${entry.title}“?`)) return;
  const { error } = await supabase.from("calendar_entries").delete().eq("id", entry.id);
  if (error) {
    showToast(`Okénko se nepodařilo smazat: ${error.message}`);
    return;
  }
  entries = entries.filter(item => item.id !== entry.id);
  selectedEntryId = entries[0]?.id || null;
  isNewEntry = false;
  render();
  renderEditorEntries();
  populateEntryForm(entries[0]);
}

function openEditor() {
  populateSettingsForm();
  selectedEntryId = entries[0]?.id || null;
  isNewEntry = false;
  renderEditorEntries();
  populateEntryForm(entries[0]);
  showDialog($("#editorDialog"));
}

async function handleAuth(event) {
  event.preventDefault();
  if (!configured) return;
  const email = $("#authEmail").value.trim();
  const password = $("#authPassword").value;
  const submit = $("#authSubmit");
  submit.disabled = true;
  submit.textContent = authMode === "signup" ? "Vytvářím účet…" : "Přihlašuji…";
  setAuthMessage("");
  try {
    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.href.split("#")[0] }
      });
      if (error) throw error;
      if (!data.session) setAuthMessage("Účet je vytvořený. Potvrď e-mail přes odkaz, který jsme ti poslali.");
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    setAuthMessage(error.message || "Přihlášení se nezdařilo.", true);
  } finally {
    submit.disabled = false;
    submit.innerHTML = authMode === "signup" ? 'Vytvořit účet <span aria-hidden="true">→</span>' : 'Přihlásit se <span aria-hidden="true">→</span>';
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const login = mode === "login";
  $("#loginTab").classList.toggle("active", login);
  $("#signupTab").classList.toggle("active", !login);
  $("#loginTab").setAttribute("aria-selected", String(login));
  $("#signupTab").setAttribute("aria-selected", String(!login));
  $("#authPassword").autocomplete = login ? "current-password" : "new-password";
  $("#authSubmit").innerHTML = login ? 'Přihlásit se <span aria-hidden="true">→</span>' : 'Vytvořit účet <span aria-hidden="true">→</span>';
  setAuthMessage("");
}

$("#authForm").addEventListener("submit", handleAuth);
$("#loginTab").addEventListener("click", () => setAuthMode("login"));
$("#signupTab").addEventListener("click", () => setAuthMode("signup"));
$("#signOutButton").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) showToast(`Odhlášení se nezdařilo: ${error.message}`);
});
$("#editButton").addEventListener("click", openEditor);
$("#settingsForm").addEventListener("submit", saveSettings);
$("#entryForm").addEventListener("submit", saveEntry);
$("#addEntryButton").addEventListener("click", addEntry);
$("#deleteEntryButton").addEventListener("click", deleteEntry);

document.addEventListener("click", event => {
  const closeId = event.target.closest("[data-close]")?.dataset.close;
  if (closeId) $(`#${closeId}`).close();
  const entryId = event.target.closest("[data-open-entry]")?.dataset.openEntry;
  if (entryId) openEntry(entryId);
  const selectedId = event.target.closest("[data-select-entry]")?.dataset.selectEntry;
  if (selectedId) {
    selectedEntryId = selectedId;
    isNewEntry = false;
    renderEditorEntries();
    populateEntryForm(entries.find(entry => entry.id === selectedId));
    $("#entryStatus").textContent = "";
  }
});

document.addEventListener("submit", async event => {
  if (event.target.id !== "quizForm") return;
  event.preventDefault();
  const entry = entries.find(item => item.id === event.target.dataset.entryId);
  if (!entry || userAttempt(entry.id, "quiz")) return;
  const answer = new FormData(event.target).get("answer");
  if (answer === null) return;
  const saved = await persistAttempt(entry.id, "quiz", Number(answer));
  if (!saved) return;
  $("#quizResult").textContent = saved.is_correct ? `Správně! Získáváš ${saved.points} bodů.` : "Tentokrát to nevyšlo. Děkujeme za účast!";
  $$("#quizForm input").forEach(input => { input.disabled = true; });
  $("#quizForm button").disabled = true;
});

document.addEventListener("click", async event => {
  const taskButton = event.target.closest("[data-complete-task]");
  if (!taskButton) return;
  const entry = entries.find(item => item.id === taskButton.dataset.completeTask);
  if (!entry || userAttempt(entry.id, "task")) return;
  const saved = await persistAttempt(entry.id, "task");
  if (!saved) return;
  const current = $("#doorContent [data-complete-task]");
  if (current) {
    current.disabled = true;
    current.textContent = `Splněno · +${saved.points} bodů`;
  }
});

$("#installButton").addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $("#installInstructions").textContent = ios
    ? "V Safari klepni na Sdílet (ikona se šipkou nahoru) a vyber „Přidat na plochu“. Aplikace se pak otevře vlastní ikonou bez běžných ovládacích prvků prohlížeče."
    : "V nabídce prohlížeče vyber „Nainstalovat aplikaci“ nebo „Přidat na plochu“. Na podporovaných telefonech Android se instalace nabídne přímo.";
  showDialog($("#installDialog"));
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
});

window.addEventListener("appinstalled", () => showToast("Aplikace je nainstalovaná. Najdeš ji mezi svými aplikacemi."));

if (configured) {
  showAuth();
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    supabase.auth.onAuthStateChange((_event, nextSession) => {
      session = nextSession;
      if (!session) {
        showAuth();
        return;
      }
      queueMicrotask(() => loadCalendar());
    });
    const { data, error } = await supabase.auth.getSession();
    if (error) setAuthMessage(error.message, true);
    else {
      session = data.session;
      if (session) loadCalendar();
    }
  } catch (error) {
    setAuthMessage(`Nepodařilo se připojit k přihlašovací službě: ${error.message}`, true);
  }
} else {
  showAuth();
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(error => console.error("Service worker registration failed:", error));
}
