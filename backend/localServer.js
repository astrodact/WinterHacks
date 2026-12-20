/**
 * Fog Mode — Local Development & Test Server (no AWS credentials required)
 *
 * Uses Node's built-in `http` module, an in-memory Map in place of DynamoDB,
 * and console logs in place of AWS SNS while running the exact same
 * `./sampleData.js` and `./riskEngine.js` logic as `index.js`.
 *
 * Endpoints (http://localhost:3001):
 *   OPTIONS *                 -> 204 CORS preflight
 *   POST    /trip             -> 201 create trip
 *   GET     /trip/{tripId}    -> 200 fetch trip & recalculate risk
 *   POST    /simulate-delay   -> 200 update delay & log alert if AT_RISK/MISSED
 *   POST    /trigger-schedule -> 200 simulate EventBridge 5-minute scan
 */

import http from "node:http";
import { randomUUID } from "node:crypto";
import { routes, bufferPresets } from "./sampleData.js";
import { calculateRisk } from "./riskEngine.js";

const PORT = Number(process.env.PORT) || 3001;
const HOST = "localhost";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Content-Type": "application/json",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALERT_STATUSES = new Set(["AT_RISK", "MISSED"]);

// In-memory replacement for DynamoDB table "FogModeTrips"
const tripsStore = new Map();

// ---------------------------------------------------------------------------
// HTTP Helpers
// ---------------------------------------------------------------------------

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, CORS_HEADERS);
  res.end(JSON.stringify(body));
}

function sendNoContent(res) {
  res.writeHead(204, CORS_HEADERS);
  res.end();
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf-8");
      if (!rawBody) {
        resolve({ error: "Request body is required." });
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        resolve({ error: "Invalid JSON in request body." });
        return;
      }

      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        resolve({ error: "Request body must be a JSON object." });
        return;
      }

      resolve({ data: parsed });
    });
    req.on("error", () => {
      resolve({ error: "Failed to read request body." });
    });
  });
}

function isNonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// ---------------------------------------------------------------------------
// Domain & Response Formatting Helpers (identical contract to index.js)
// ---------------------------------------------------------------------------

function findRouteById(routeId) {
  return routes.find((route) => route.id === routeId) || null;
}

function evaluateTripRisk(route, trip) {
  return calculateRisk({
    scheduledGapMins: Number(route.scheduledGapMins),
    delayMins: Number(trip.delayMins ?? 0),
    bufferMins: Number(trip.bufferMins ?? 0),
    lastUpdatedMinsAgo: Number(trip.lastUpdatedMinsAgo ?? 0),
    backups: Array.isArray(route.backups) ? route.backups : [],
  });
}

function formatBackup(backup) {
  return {
    train: String(backup.train),
    departsInMins: Number(backup.departsInMins),
    platform: String(backup.platform),
  };
}

function formatTripResponse(trip, risk, route) {
  return {
    tripId: String(trip.tripId),
    routeId: String(trip.routeId),
    station: String(route?.station ?? trip.station ?? ""),
    delayMins: Number(trip.delayMins ?? 0),
    bufferMins: Number(trip.bufferMins ?? 0),
    lastUpdatedMinsAgo: Number(trip.lastUpdatedMinsAgo ?? 0),
    slackMins: Number(risk.slackMins),
    status: String(risk.status),
    confidence: String(risk.confidence),
    freshnessNote: String(risk.freshnessNote),
    message: String(risk.message),
    alertSent: Boolean(trip.alertSent),
    nextService: risk.nextService ? formatBackup(risk.nextService) : null,
    allBackups: Array.isArray(risk.allBackups) ? risk.allBackups.map(formatBackup) : [],
  };
}

function logAlertIfNeeded(trip, route, risk) {
  if (!ALERT_STATUSES.has(risk?.status) || trip.alertSent) {
    return false;
  }

  const station = String(route?.station ?? trip.station ?? trip.routeId);
  const alertPayload = {
    tripId: trip.tripId,
    routeId: trip.routeId,
    station,
    status: risk.status,
    delayMins: Number(trip.delayMins ?? 0),
    bufferMins: Number(trip.bufferMins ?? 0),
    slackMins: Number(risk.slackMins),
    confidence: String(risk.confidence),
    message: String(risk.message),
    nextService: risk.nextService ? formatBackup(risk.nextService) : null,
    recipientEmail: trip.email,
    triggeredAt: new Date().toISOString(),
  };

  console.log("[FogMode Local SNS Alert]", JSON.stringify(alertPayload, null, 2));

  trip.alertSent = true;
  trip.updatedAt = new Date().toISOString();
  tripsStore.set(trip.tripId, trip);
  return true;
}

// ---------------------------------------------------------------------------
// Route Handlers
// ---------------------------------------------------------------------------

async function handleCreateTrip(req, res) {
  const { data, error } = await readJsonBody(req);
  if (error) {
    sendJson(res, 400, { error });
    return;
  }

  const routeId = typeof data.routeId === "string" ? data.routeId.trim() : "";
  const bufferMins = data.bufferMins;
  const email = typeof data.email === "string" ? data.email.trim() : "";

  if (!routeId) {
    sendJson(res, 400, { error: "routeId must be a non-empty string." });
    return;
  }
  if (!isNonNegativeNumber(bufferMins)) {
    sendJson(res, 400, { error: "bufferMins must be a non-negative finite number." });
    return;
  }
  if (!EMAIL_PATTERN.test(email)) {
    sendJson(res, 400, { error: "email must be a valid email address." });
    return;
  }

  const route = findRouteById(routeId);
  if (!route) {
    sendJson(res, 404, { error: `Route not found: ${routeId}` });
    return;
  }

  const now = new Date().toISOString();
  const trip = {
    tripId: randomUUID(),
    routeId,
    station: String(route.station ?? ""),
    bufferMins,
    email,
    delayMins: 0,
    lastUpdatedMinsAgo: 0,
    alertSent: false,
    active: true,
    createdAt: now,
    updatedAt: now,
  };

  tripsStore.set(trip.tripId, trip);
  const risk = evaluateTripRisk(route, trip);
  sendJson(res, 201, formatTripResponse(trip, risk, route));
}

function handleGetTrip(res, encodedTripId) {
  let tripId;
  try {
    tripId = decodeURIComponent(encodedTripId).trim();
  } catch {
    sendJson(res, 400, { error: "Valid tripId path parameter is required." });
    return;
  }

  if (!tripId) {
    sendJson(res, 400, { error: "Valid tripId path parameter is required." });
    return;
  }

  const trip = tripsStore.get(tripId);
  if (!trip) {
    sendJson(res, 404, { error: `Trip not found: ${tripId}` });
    return;
  }

  const route = findRouteById(trip.routeId);
  if (!route) {
    sendJson(res, 404, { error: `Route not found for trip: ${trip.routeId}` });
    return;
  }

  const risk = evaluateTripRisk(route, trip);
  sendJson(res, 200, formatTripResponse(trip, risk, route));
}

async function handleSimulateDelay(req, res) {
  const { data, error } = await readJsonBody(req);
  if (error) {
    sendJson(res, 400, { error });
    return;
  }

  const tripId = typeof data.tripId === "string" ? data.tripId.trim() : "";
  const delayMins = data.delayMins;
  const lastUpdatedMinsAgo =
    data.lastUpdatedMinsAgo === undefined ? 0 : data.lastUpdatedMinsAgo;

  if (!tripId) {
    sendJson(res, 400, { error: "tripId must be a non-empty string." });
    return;
  }
  if (!isNonNegativeNumber(delayMins)) {
    sendJson(res, 400, { error: "delayMins must be a non-negative finite number." });
    return;
  }
  if (!isNonNegativeNumber(lastUpdatedMinsAgo)) {
    sendJson(res, 400, {
      error: "lastUpdatedMinsAgo must be a non-negative finite number.",
    });
    return;
  }

  const existingTrip = tripsStore.get(tripId);
  if (!existingTrip) {
    sendJson(res, 404, { error: `Trip not found: ${tripId}` });
    return;
  }

  const route = findRouteById(existingTrip.routeId);
  if (!route) {
    sendJson(res, 404, { error: `Route not found for trip: ${existingTrip.routeId}` });
    return;
  }

  const updatedTrip = {
    ...existingTrip,
    delayMins,
    lastUpdatedMinsAgo,
    updatedAt: new Date().toISOString(),
  };
  tripsStore.set(tripId, updatedTrip);

  const risk = evaluateTripRisk(route, updatedTrip);
  logAlertIfNeeded(updatedTrip, route, risk);

  sendJson(res, 200, formatTripResponse(updatedTrip, risk, route));
}

function handleTriggerSchedule(res) {
  const activeTrips = [...tripsStore.values()].filter((trip) => trip.active === true);
  let alerted = 0;

  for (const trip of activeTrips) {
    const route = findRouteById(trip.routeId);
    if (!route) {
      console.warn(
        `[FogMode Local] Skipping trip ${trip.tripId}: route not found (${trip.routeId})`
      );
      continue;
    }

    const risk = evaluateTripRisk(route, trip);
    if (logAlertIfNeeded(trip, route, risk)) {
      alerted += 1;
    }
  }

  const summary = {
    scanned: activeTrips.length,
    alerted,
  };
  console.log("[FogMode Local] Scheduled check complete:", JSON.stringify(summary));
  sendJson(res, 200, summary);
}

// ---------------------------------------------------------------------------
// Server Setup
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const method = (req.method || "").toUpperCase();
  const url = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const rawPath = url.pathname;
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;

  if (method === "OPTIONS") {
    sendNoContent(res);
    return;
  }

  try {
    if (method === "POST" && path === "/trip") {
      await handleCreateTrip(req, res);
      return;
    }

    const getTripMatch = path.match(/^\/trip\/([^/]+)$/);
    if (method === "GET" && getTripMatch) {
      handleGetTrip(res, getTripMatch[1]);
      return;
    }

    if (method === "POST" && path === "/simulate-delay") {
      await handleSimulateDelay(req, res);
      return;
    }

    if (method === "POST" && path === "/trigger-schedule") {
      handleTriggerSchedule(res);
      return;
    }

    sendJson(res, 404, {
      error: `Route not found: ${method || "UNKNOWN"} ${path || "/"}`,
    });
  } catch (err) {
    console.error("[FogMode Local] Unhandled error:", err);
    sendJson(res, 500, { error: "Internal server error." });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Fog Mode local server running at http://${HOST}:${PORT}`);
  console.log(`Loaded ${routes.length} routes: ${routes.map((r) => r.id).join(", ")}`);
  console.log(`Buffer presets: ${JSON.stringify(bufferPresets)}`);
  console.log("Endpoints: POST /trip | GET /trip/:tripId | POST /simulate-delay | POST /trigger-schedule");
});
