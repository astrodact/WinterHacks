const USE_MOCK = true; // Flip to false once AWS API Gateway URL is ready
const API_URL = "https://YOUR_API_GATEWAY_URL";

/**
 * Route catalog shared by the mock calculation engine and route metadata UI.
 * scheduledGapMins is calibrated so Delhi -> Patna Jn -> Howrah with
 * delayMins=35, bufferMins=20, and stale data (+15 penalty) yields slackMins = -10.
 */
const ROUTES = {
  "delhi-patna-howrah": {
    label: "Delhi → Patna Jn → Howrah",
    station: "Patna Jn",
    leg1: "12394 Sampoorna Kranti Exp",
    leg2: "12302 Howrah Rajdhani",
    scheduledGapMins: 60,
    backups: [
      { train: "12304 Poorva Express", departsInMins: 105, platform: "3" },
      { train: "12334 Vibhuti Express", departsInMins: 165, platform: "1" },
      { train: "13006 Amritsar Howrah Mail", departsInMins: 230, platform: "4" }
    ]
  },
  "lucknow-kanpur-kolkata": {
    label: "Lucknow → Kanpur Central → Kolkata",
    station: "Kanpur Central",
    leg1: "12420 Gomti Express",
    leg2: "12314 Sealdah Rajdhani",
    scheduledGapMins: 55,
    backups: [
      { train: "12302 Howrah Rajdhani", departsInMins: 85, platform: "2" },
      { train: "12308 Jodhpur Howrah SF", departsInMins: 140, platform: "5" },
      { train: "13152 Kolkata Express", departsInMins: 215, platform: "6" }
    ]
  },
  "delhi-prayagraj-varanasi": {
    label: "Delhi → Prayagraj → Varanasi",
    station: "Prayagraj Jn",
    leg1: "12418 Prayagraj Express",
    leg2: "22436 Vande Bharat Express",
    scheduledGapMins: 50,
    backups: [
      { train: "12562 Swatantrata Senani", departsInMins: 75, platform: "4" },
      { train: "15160 Sarnath Express", departsInMins: 130, platform: "2" },
      { train: "11061 Pawan Express", departsInMins: 195, platform: "7" }
    ]
  },
  "amritsar-delhi-agra": {
    label: "Amritsar → New Delhi → Agra",
    station: "New Delhi",
    leg1: "12014 Amritsar Shatabdi",
    leg2: "12002 Bhopal Shatabdi",
    scheduledGapMins: 65,
    backups: [
      { train: "12050 Gatimaan Express", departsInMins: 90, platform: "1" },
      { train: "12280 Taj Express", departsInMins: 145, platform: "5" },
      { train: "12618 Mangala Lakshadweep", departsInMins: 210, platform: "8" }
    ]
  }
};

const FRESHNESS_THRESHOLD_MINS = 15;
const STALE_SAFETY_PENALTY_MINS = 15;

// Application state
const state = {
  tripId: "trip-101",
  routeId: "delhi-patna-howrah",
  bufferMins: 20,
  email: "",
  delayMins: 15,
  lastUpdatedMinsAgo: 4,
  alertSent: false,
  lastResponse: null
};

// Cached DOM references
const dom = {
  modeIndicator: document.getElementById("mode-indicator"),
  modeLabel: document.getElementById("mode-label"),
  tripIdChip: document.getElementById("trip-id-chip"),
  tripForm: document.getElementById("trip-form"),
  routeSelect: document.getElementById("route-select"),
  routeLegsMeta: document.getElementById("route-legs-meta"),
  bufferButtons: Array.from(document.querySelectorAll(".buffer-btn")),
  emailInput: document.getElementById("email-input"),
  saveTripBtn: document.getElementById("save-trip-btn"),
  saveFeedback: document.getElementById("save-feedback"),
  delaySlider: document.getElementById("delay-slider"),
  delayReadout: document.getElementById("delay-readout"),
  staleToggle: document.getElementById("stale-toggle"),
  testAlertBtn: document.getElementById("test-alert-btn"),
  refreshTripBtn: document.getElementById("refresh-trip-btn"),
  alertBanner: document.getElementById("alert-banner"),
  alertBannerText: document.getElementById("alert-banner-text"),
  dismissAlertBtn: document.getElementById("dismiss-alert-btn"),
  riskCard: document.getElementById("risk-card"),
  riskHeading: document.getElementById("risk-heading"),
  statusBadge: document.getElementById("status-badge"),
  slackReadout: document.getElementById("slack-readout"),
  recommendationMsg: document.getElementById("recommendation-msg"),
  metaDelay: document.getElementById("meta-delay"),
  metaBuffer: document.getElementById("meta-buffer"),
  metaPenalty: document.getElementById("meta-penalty"),
  freshnessBar: document.getElementById("freshness-bar"),
  confidenceBadge: document.getElementById("confidence-badge"),
  freshnessNote: document.getElementById("freshness-note"),
  backupCard: document.getElementById("backup-card"),
  backupStateTag: document.getElementById("backup-state-tag"),
  nextServiceEyebrow: document.getElementById("next-service-eyebrow"),
  nextTrainName: document.getElementById("next-train-name"),
  nextTrainDeparts: document.getElementById("next-train-departs"),
  nextTrainPlatform: document.getElementById("next-train-platform"),
  backupList: document.getElementById("backup-list")
};

/**
 * Local mock computation mirroring the exact AWS Lambda risk formula and JSON shape.
 */
function computeMockTripState() {
  const route = ROUTES[state.routeId] || ROUTES["delhi-patna-howrah"];
  const isStale = state.lastUpdatedMinsAgo >= FRESHNESS_THRESHOLD_MINS;
  const freshnessPenalty = isStale ? STALE_SAFETY_PENALTY_MINS : 0;

  const slackMins =
    route.scheduledGapMins - state.delayMins - state.bufferMins - freshnessPenalty;

  let status = "SAFE";
  let message = "Connection on track. Standard transfer buffer intact.";

  if (slackMins < 0) {
    status = "MISSED";
    message = "Connection likely missed. Switch to a backup service.";
  } else if (slackMins <= 15) {
    status = "AT_RISK";
    message = "Tight transfer window. Head to platform directly or ready a backup.";
  }

  const confidence = isStale ? "LOW (Stale update)" : "HIGH";
  const freshnessNote = isStale
    ? `Last seen ${state.lastUpdatedMinsAgo} mins ago (+15 min safety buffer applied)`
    : `Last seen ${state.lastUpdatedMinsAgo} mins ago (Live telemetry fresh)`;

  return {
    tripId: state.tripId,
    routeId: state.routeId,
    station: route.station,
    delayMins: state.delayMins,
    bufferMins: state.bufferMins,
    lastUpdatedMinsAgo: state.lastUpdatedMinsAgo,
    slackMins,
    status,
    confidence,
    freshnessNote,
    message,
    alertSent: state.alertSent,
    nextService: route.backups[0],
    allBackups: route.backups
  };
}

/**
 * Formats slack time cleanly for the hero readout.
 */
function formatSlack(slackMins) {
  if (slackMins >= 0) {
    return `+${slackMins} mins left`;
  }
  return `${slackMins} mins`;
}

/**
 * Renders the API/mock response payload into all dashboard sections.
 */
function renderTrip(data) {
  state.lastResponse = data;

  if (data.tripId) {
    state.tripId = data.tripId;
    dom.tripIdChip.textContent = data.tripId;
  }

  const route = ROUTES[data.routeId] || ROUTES[state.routeId];
  dom.routeLegsMeta.textContent = route
    ? `Leg 1: ${route.leg1} • Leg 2: ${route.leg2} (${route.scheduledGapMins} min scheduled gap)`
    : "";

  // Live Risk Status Card
  const status = data.status || "SAFE";
  dom.riskCard.dataset.status = status;
  dom.riskHeading.textContent = data.station || (route ? route.station : "Interchange");

  dom.statusBadge.textContent = status;
  dom.statusBadge.className = "status-badge";
  if (status === "MISSED") {
    dom.statusBadge.classList.add("status-missed");
  } else if (status === "AT_RISK") {
    dom.statusBadge.classList.add("status-at-risk");
  } else {
    dom.statusBadge.classList.add("status-safe");
  }

  dom.slackReadout.textContent = formatSlack(Number(data.slackMins ?? 0));
  dom.recommendationMsg.textContent = data.message || "";

  const isStale =
    Number(data.lastUpdatedMinsAgo) >= FRESHNESS_THRESHOLD_MINS ||
    /low|stale/i.test(data.confidence || "");
  const appliedPenalty = isStale ? STALE_SAFETY_PENALTY_MINS : 0;

  dom.metaDelay.textContent = `${data.delayMins} mins`;
  dom.metaBuffer.textContent = `${data.bufferMins} mins`;
  dom.metaPenalty.textContent = appliedPenalty > 0 ? `+${appliedPenalty} mins` : "0 mins";

  dom.freshnessBar.classList.toggle("is-stale", isStale);
  dom.confidenceBadge.textContent = data.confidence || (isStale ? "LOW (Stale update)" : "HIGH");
  dom.confidenceBadge.className = `confidence-pill ${
    isStale ? "confidence-low" : "confidence-high"
  }`;
  dom.freshnessNote.textContent = data.freshnessNote || "";

  // Backup Train ("Next Viable Service") Card
  const shouldHighlightBackup = status === "AT_RISK" || status === "MISSED";
  dom.backupCard.classList.toggle("is-highlighted", shouldHighlightBackup);
  dom.backupStateTag.textContent = shouldHighlightBackup ? "RECOMMENDED" : "STANDBY";
  dom.nextServiceEyebrow.textContent =
    status === "MISSED"
      ? "Immediate Switch — Next Viable Leg 2"
      : status === "AT_RISK"
      ? "Prepared Backup — Next Viable Leg 2"
      : "Standby Leg 2 Alternative";

  const nextService = data.nextService || (route ? route.backups[0] : null);
  if (nextService) {
    dom.nextTrainName.textContent = nextService.train;
    dom.nextTrainDeparts.textContent = `Departs in ${nextService.departsInMins} mins`;
    dom.nextTrainPlatform.textContent = `Platform ${nextService.platform}`;
  }

  const allBackups = Array.isArray(data.allBackups)
    ? data.allBackups
    : route
    ? route.backups
    : [];

  const remainingBackups = nextService
    ? allBackups.filter((item) => item.train !== nextService.train)
    : allBackups;

  dom.backupList.innerHTML = "";
  const listToRender = remainingBackups.length > 0 ? remainingBackups : allBackups;
  listToRender.forEach((service) => {
    const li = document.createElement("li");
    li.className = "backup-row";

    const trainSpan = document.createElement("span");
    trainSpan.className = "backup-row-train";
    trainSpan.textContent = service.train;

    const metaSpan = document.createElement("span");
    metaSpan.className = "backup-row-meta";
    metaSpan.textContent = `In ${service.departsInMins} mins • PF ${service.platform}`;

    li.appendChild(trainSpan);
    li.appendChild(metaSpan);
    dom.backupList.appendChild(li);
  });

  if (data.alertSent) {
    showAlertBanner(
      `Risk alert active for ${data.station} (${status}, ${formatSlack(data.slackMins)}).`
    );
  }
}

/**
 * Displays the SNS alert status banner.
 */
function showAlertBanner(message) {
  dom.alertBannerText.textContent = message;
  dom.alertBanner.classList.remove("hidden");
}

function hideAlertBanner() {
  state.alertSent = false;
  dom.alertBanner.classList.add("hidden");
}

/**
 * Helper for JSON fetch calls when USE_MOCK is false.
 */
async function apiRequest(path, options = {}) {
  const baseUrl = API_URL.replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    ...options
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`API ${response.status}: ${errorText || response.statusText}`);
  }

  return response.json();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function setEmailValidationError(message) {
  if (message) {
    dom.emailInput.classList.add("is-invalid");
    dom.emailInput.setAttribute("aria-invalid", "true");
    dom.saveFeedback.classList.add("is-error");
    dom.saveFeedback.textContent = message;
  } else {
    dom.emailInput.classList.remove("is-invalid");
    dom.emailInput.removeAttribute("aria-invalid");
    dom.saveFeedback.classList.remove("is-error");
  }
}

/**
 * POST /trip — Saves route, transfer buffer, and SNS email.
 */
async function saveTrip({ requireEmail = true } = {}) {
  state.routeId = dom.routeSelect.value;
  state.email = dom.emailInput.value.trim();

  if (requireEmail) {
    if (!state.email) {
      setEmailValidationError("Please enter an email address for SNS risk alerts.");
      dom.emailInput.focus();
      return;
    }
    if (!isValidEmail(state.email)) {
      setEmailValidationError("Please enter a valid email address (e.g., traveler@example.com).");
      dom.emailInput.focus();
      return;
    }
  }

  setEmailValidationError("");

  if (USE_MOCK) {
    const data = computeMockTripState();
    renderTrip(data);
    const target = state.email ? state.email : "demo subscriber";
    dom.saveFeedback.textContent = `Trip saved (${data.tripId}) — alerts linked to ${target}.`;
    return;
  }

  dom.saveTripBtn.disabled = true;
  dom.saveFeedback.textContent = "Saving trip to AWS...";

  try {
    const data = await apiRequest("/trip", {
      method: "POST",
      body: JSON.stringify({
        routeId: state.routeId,
        bufferMins: state.bufferMins,
        email: state.email
      })
    });
    renderTrip(data);
    dom.saveFeedback.textContent = `Trip saved to AWS (${data.tripId || state.tripId}).`;
  } catch (err) {
    dom.saveFeedback.textContent = `Failed to save trip: ${err.message}`;
  } finally {
    dom.saveTripBtn.disabled = false;
  }
}

/**
 * GET /trip/{tripId} — Fetches latest trip risk evaluation.
 */
async function fetchTripStatus() {
  if (USE_MOCK) {
    renderTrip(computeMockTripState());
    return;
  }

  dom.refreshTripBtn.disabled = true;
  try {
    const data = await apiRequest(`/trip/${encodeURIComponent(state.tripId)}`, {
      method: "GET"
    });
    renderTrip(data);
  } catch (err) {
    dom.saveFeedback.textContent = `Refresh failed: ${err.message}`;
  } finally {
    dom.refreshTripBtn.disabled = false;
  }
}

/**
 * POST /simulate-delay — Updates fog delay and data freshness on backend or mock.
 */
async function simulateDelay() {
  if (USE_MOCK) {
    renderTrip(computeMockTripState());
    return;
  }

  try {
    const data = await apiRequest("/simulate-delay", {
      method: "POST",
      body: JSON.stringify({
        tripId: state.tripId,
        delayMins: state.delayMins,
        lastUpdatedMinsAgo: state.lastUpdatedMinsAgo
      })
    });
    renderTrip(data);
  } catch (err) {
    dom.saveFeedback.textContent = `Simulation sync failed: ${err.message}`;
  }
}

/**
 * Triggers a test SNS risk alert banner (and syncs in live mode).
 */
async function handleTestAlert() {
  const recipient = dom.emailInput.value.trim() || "traveler@fogmode.demo";
  const current = state.lastResponse || computeMockTripState();
  const nextTrain = current.nextService ? current.nextService.train : "Backup service";
  const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  if (USE_MOCK) {
    state.alertSent = true;
    renderTrip(computeMockTripState());
    showAlertBanner(
      `Test SNS alert dispatched to ${recipient} at ${timestamp} — ${current.station} status: ${current.status} (${formatSlack(current.slackMins)}). Next backup: ${nextTrain}.`
    );
    return;
  }

  dom.testAlertBtn.disabled = true;
  try {
    const data = await apiRequest("/simulate-delay", {
      method: "POST",
      body: JSON.stringify({
        tripId: state.tripId,
        delayMins: state.delayMins,
        lastUpdatedMinsAgo: state.lastUpdatedMinsAgo
      })
    });
    renderTrip(data);
    showAlertBanner(
      data.alertSent
        ? `Live AWS SNS alert sent to ${recipient} at ${timestamp} — ${data.station}: ${data.status}.`
        : `Live check complete at ${timestamp} (${data.status}). Test alert banner triggered for ${recipient}.`
    );
  } catch (err) {
    showAlertBanner(`Alert dispatch error: ${err.message}`);
  } finally {
    dom.testAlertBtn.disabled = false;
  }
}

/**
 * Syncs header mode badge and event listeners on startup.
 */
function init() {
  dom.modeLabel.textContent = USE_MOCK ? "MOCK MODE" : "LIVE AWS";
  dom.modeIndicator.classList.toggle("is-live", !USE_MOCK);

  dom.delaySlider.value = String(state.delayMins);
  dom.delayReadout.textContent = `${state.delayMins} mins`;
  dom.staleToggle.checked = state.lastUpdatedMinsAgo >= FRESHNESS_THRESHOLD_MINS;

  // Route selector
  dom.routeSelect.addEventListener("change", () => {
    state.routeId = dom.routeSelect.value;
    if (USE_MOCK) {
      renderTrip(computeMockTripState());
    } else {
      saveTrip({ requireEmail: false });
    }
  });

  // Transfer buffer buttons
  dom.bufferButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.bufferMins = Number(btn.dataset.buffer);
      dom.bufferButtons.forEach((other) => {
        const isSelected = other === btn;
        other.classList.toggle("active", isSelected);
        other.setAttribute("aria-pressed", String(isSelected));
      });

      if (USE_MOCK) {
        renderTrip(computeMockTripState());
      } else {
        saveTrip({ requireEmail: false });
      }
    });
  });

  dom.emailInput.addEventListener("input", () => {
    if (dom.emailInput.classList.contains("is-invalid")) {
      setEmailValidationError("");
      dom.saveFeedback.textContent = "";
    }
  });

  // Save trip form submit
  dom.tripForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveTrip({ requireEmail: true });
  });

  // Fog delay slider: immediate readout + live mock update, synced on release for AWS
  dom.delaySlider.addEventListener("input", () => {
    state.delayMins = Number(dom.delaySlider.value);
    dom.delayReadout.textContent = `${state.delayMins} mins`;
    if (USE_MOCK) {
      renderTrip(computeMockTripState());
    }
  });

  dom.delaySlider.addEventListener("change", () => {
    if (!USE_MOCK) {
      simulateDelay();
    }
  });

  // Stale / patchy data toggle (4 mins vs 45 mins)
  dom.staleToggle.addEventListener("change", () => {
    state.lastUpdatedMinsAgo = dom.staleToggle.checked ? 45 : 4;
    simulateDelay();
  });

  // Test alert and manual refresh buttons
  dom.testAlertBtn.addEventListener("click", handleTestAlert);
  dom.refreshTripBtn.addEventListener("click", fetchTripStatus);
  dom.dismissAlertBtn.addEventListener("click", hideAlertBanner);

  // Initial render
  if (USE_MOCK) {
    renderTrip(computeMockTripState());
  } else {
    fetchTripStatus();
  }
}

init();
