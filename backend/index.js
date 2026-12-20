/**
 * Fog Mode — AWS Lambda Handler (Node.js 20.x, ES Modules)
 *
 * Integrated with:
 *   - ./sampleData.js
 *       routes: Array<{ id, label, station, leg1Train, leg2Train, scheduledGapMins, backups }>
 *       bufferPresets: { solo: 10, standard: 20, family: 30 }
 *   - ./riskEngine.js
 *       calculateRisk({ scheduledGapMins, delayMins, bufferMins, lastUpdatedMinsAgo, backups })
 *         => { slackMins, status, confidence, freshnessNote, message, nextService, allBackups }
 */

import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { routes, bufferPresets } from "./sampleData.js";
import { calculateRisk } from "./riskEngine.js";

const REGION = process.env.AWS_REGION || "ap-south-1";
const TRIPS_TABLE = process.env.TRIPS_TABLE || "FogModeTrips";
const SNS_TOPIC_ARN = process.env.SNS_TOPIC_ARN || "";

const dynamoClient = new DynamoDBClient({ region: REGION });
const docClient = DynamoDBDocumentClient.from(dynamoClient, {
  marshallOptions: {
    removeUndefinedValues: true,
  },
});
const snsClient = new SNSClient({ region: REGION });

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Content-Type": "application/json",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALERT_STATUSES = new Set(["AT_RISK", "MISSED"]);

// Exported solely so teammate tooling can verify contract imports without unused-var lint warnings.
export { bufferPresets };

// ---------------------------------------------------------------------------
// HTTP & Parsing Helpers
// ---------------------------------------------------------------------------

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

function noContentResponse() {
  return {
    statusCode: 204,
    headers: CORS_HEADERS,
    body: "",
  };
}

function getHttpMethod(event) {
  const fromContext = event?.requestContext?.http?.method;
  if (typeof fromContext === "string" && fromContext.length > 0) {
    return fromContext.toUpperCase();
  }
  const routeKey = event?.routeKey;
  if (typeof routeKey === "string" && routeKey.includes(" ")) {
    return routeKey.split(" ")[0].toUpperCase();
  }
  return "";
}

function getRawPath(event) {
  let rawPath = event?.rawPath;
  if (typeof rawPath !== "string" || rawPath.length === 0) {
    const routeKey = event?.routeKey;
    if (typeof routeKey === "string" && routeKey.includes(" ")) {
      rawPath = routeKey.split(" ").slice(1).join(" ");
    } else {
      rawPath = "";
    }
  }
  if (rawPath.length > 1) {
    return rawPath.replace(/\/+$/, "");
  }
  return rawPath;
}

function parseJsonBody(event) {
  if (event?.body === undefined || event?.body === null || event.body === "") {
    return { error: "Request body is required." };
  }

  let rawBody;
  if (typeof event.body === "string") {
    rawBody = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf-8")
      : event.body;
  } else {
    return { error: "Request body must be a JSON string." };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { error: "Invalid JSON in request body." };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "Request body must be a JSON object." };
  }

  return { data: parsed };
}

function isNonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function extractTripId(event, path) {
  const fromParams = event?.pathParameters?.tripId;
  if (typeof fromParams === "string" && fromParams.trim().length > 0) {
    return fromParams.trim();
  }

  const match = path.match(/^\/trip\/([^/]+)$/);
  if (!match) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Domain & Response Formatting Helpers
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

// ---------------------------------------------------------------------------
// DynamoDB & SNS Helpers
// ---------------------------------------------------------------------------

async function getTripById(tripId) {
  const result = await docClient.send(
    new GetCommand({
      TableName: TRIPS_TABLE,
      Key: { tripId },
    })
  );
  return result.Item || null;
}

async function markAlertSent(tripId) {
  const now = new Date().toISOString();
  await docClient.send(
    new UpdateCommand({
      TableName: TRIPS_TABLE,
      Key: { tripId },
      UpdateExpression: "SET alertSent = :alertSent, updatedAt = :updatedAt",
      ExpressionAttributeValues: {
        ":alertSent": true,
        ":updatedAt": now,
      },
    })
  );
  return now;
}

async function publishAlertIfNeeded(trip, route, risk) {
  if (!ALERT_STATUSES.has(risk?.status) || trip.alertSent) {
    return false;
  }

  const station = String(risk?.station ?? route?.station ?? trip.station ?? trip.routeId);
  const nextServiceText = risk?.nextService
    ? `${risk.nextService.train} in ${risk.nextService.departsInMins} mins (Platform ${risk.nextService.platform})`
    : "No backup service currently available";

  const alertPayload = {
    tripId: trip.tripId,
    routeId: trip.routeId,
    station,
    status: risk.status,
    delayMins: Number(trip.delayMins ?? 0),
    bufferMins: Number(trip.bufferMins ?? 0),
    slackMins: Number(risk?.slackMins ?? 0),
    confidence: risk?.confidence,
    message: risk?.message ?? "",
    nextService: risk?.nextService ?? null,
    recipientEmail: trip.email,
    triggeredAt: new Date().toISOString(),
  };

  const subject = `[Fog Mode] ${risk.status}: ${station} (${trip.routeId})`.slice(0, 100);
  const messageLines = [
    `Fog Mode Alert — Status: ${risk.status}`,
    `Trip: ${trip.tripId}`,
    `Route: ${trip.routeId} (${station})`,
    `Delay: ${alertPayload.delayMins} mins | Buffer: ${alertPayload.bufferMins} mins | Slack: ${alertPayload.slackMins} mins`,
    `Confidence: ${alertPayload.confidence}`,
    `Summary: ${alertPayload.message}`,
    `Next Service: ${nextServiceText}`,
  ];

  if (SNS_TOPIC_ARN) {
    await snsClient.send(
      new PublishCommand({
        TopicArn: SNS_TOPIC_ARN,
        Subject: subject,
        Message: messageLines.join("\n"),
      })
    );
  } else {
    console.log(
      "[FogMode] SNS_TOPIC_ARN is not configured; logging alert payload instead:",
      JSON.stringify(alertPayload)
    );
  }

  await markAlertSent(trip.tripId);
  trip.alertSent = true;
  return true;
}

async function scanActiveTrips() {
  const trips = [];
  let exclusiveStartKey;

  do {
    const result = await docClient.send(
      new ScanCommand({
        TableName: TRIPS_TABLE,
        FilterExpression: "active = :active",
        ExpressionAttributeValues: {
          ":active": true,
        },
        ExclusiveStartKey: exclusiveStartKey,
      })
    );

    if (Array.isArray(result.Items)) {
      trips.push(...result.Items);
    }
    exclusiveStartKey = result.LastEvaluatedKey;
  } while (exclusiveStartKey);

  return trips;
}

// ---------------------------------------------------------------------------
// Route & Trigger Handlers
// ---------------------------------------------------------------------------

async function handleCreateTrip(event) {
  const { data, error } = parseJsonBody(event);
  if (error) {
    return jsonResponse(400, { error });
  }

  const routeId = typeof data.routeId === "string" ? data.routeId.trim() : "";
  const bufferMins = data.bufferMins;
  const email = typeof data.email === "string" ? data.email.trim() : "";

  if (!routeId) {
    return jsonResponse(400, { error: "routeId must be a non-empty string." });
  }
  if (!isNonNegativeNumber(bufferMins)) {
    return jsonResponse(400, { error: "bufferMins must be a non-negative finite number." });
  }
  if (!EMAIL_PATTERN.test(email)) {
    return jsonResponse(400, { error: "email must be a valid email address." });
  }

  const route = findRouteById(routeId);
  if (!route) {
    return jsonResponse(404, { error: `Route not found: ${routeId}` });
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

  await docClient.send(
    new PutCommand({
      TableName: TRIPS_TABLE,
      Item: trip,
    })
  );

  const risk = evaluateTripRisk(route, trip);
  return jsonResponse(201, formatTripResponse(trip, risk, route));
}

async function handleGetTrip(event, path) {
  const tripId = extractTripId(event, path);
  if (!tripId) {
    return jsonResponse(400, { error: "Valid tripId path parameter is required." });
  }

  const trip = await getTripById(tripId);
  if (!trip) {
    return jsonResponse(404, { error: `Trip not found: ${tripId}` });
  }

  const route = findRouteById(trip.routeId);
  if (!route) {
    return jsonResponse(404, { error: `Route not found for trip: ${trip.routeId}` });
  }

  const risk = evaluateTripRisk(route, trip);
  return jsonResponse(200, formatTripResponse(trip, risk, route));
}

async function handleSimulateDelay(event) {
  const { data, error } = parseJsonBody(event);
  if (error) {
    return jsonResponse(400, { error });
  }

  const tripId = typeof data.tripId === "string" ? data.tripId.trim() : "";
  const delayMins = data.delayMins;
  const lastUpdatedMinsAgo =
    data.lastUpdatedMinsAgo === undefined ? 0 : data.lastUpdatedMinsAgo;

  if (!tripId) {
    return jsonResponse(400, { error: "tripId must be a non-empty string." });
  }
  if (!isNonNegativeNumber(delayMins)) {
    return jsonResponse(400, { error: "delayMins must be a non-negative finite number." });
  }
  if (!isNonNegativeNumber(lastUpdatedMinsAgo)) {
    return jsonResponse(400, {
      error: "lastUpdatedMinsAgo must be a non-negative finite number.",
    });
  }

  const existingTrip = await getTripById(tripId);
  if (!existingTrip) {
    return jsonResponse(404, { error: `Trip not found: ${tripId}` });
  }

  const route = findRouteById(existingTrip.routeId);
  if (!route) {
    return jsonResponse(404, { error: `Route not found for trip: ${existingTrip.routeId}` });
  }

  const now = new Date().toISOString();
  const updateResult = await docClient.send(
    new UpdateCommand({
      TableName: TRIPS_TABLE,
      Key: { tripId },
      UpdateExpression:
        "SET delayMins = :delayMins, lastUpdatedMinsAgo = :lastUpdatedMinsAgo, updatedAt = :updatedAt",
      ConditionExpression: "attribute_exists(tripId)",
      ExpressionAttributeValues: {
        ":delayMins": delayMins,
        ":lastUpdatedMinsAgo": lastUpdatedMinsAgo,
        ":updatedAt": now,
      },
      ReturnValues: "ALL_NEW",
    })
  );

  const updatedTrip = updateResult.Attributes;
  const risk = evaluateTripRisk(route, updatedTrip);
  await publishAlertIfNeeded(updatedTrip, route, risk);

  return jsonResponse(200, formatTripResponse(updatedTrip, risk, route));
}

async function handleScheduledCheck() {
  const activeTrips = await scanActiveTrips();
  let alerted = 0;

  for (const trip of activeTrips) {
    try {
      const route = findRouteById(trip.routeId);
      if (!route) {
        console.warn(
          `[FogMode] Skipping trip ${trip.tripId}: route not found (${trip.routeId})`
        );
        continue;
      }

      const risk = evaluateTripRisk(route, trip);
      const didAlert = await publishAlertIfNeeded(trip, route, risk);
      if (didAlert) {
        alerted += 1;
      }
    } catch (err) {
      console.error(`[FogMode] Error processing trip ${trip?.tripId}:`, err);
    }
  }

  const summary = {
    scanned: activeTrips.length,
    alerted,
  };
  console.log("[FogMode] Scheduled check complete:", JSON.stringify(summary));
  return summary;
}

// ---------------------------------------------------------------------------
// Lambda Entry Point
// ---------------------------------------------------------------------------

export async function handler(event) {
  if (event?.source === "aws.events") {
    return handleScheduledCheck();
  }

  const method = getHttpMethod(event);
  const path = getRawPath(event);

  if (method === "OPTIONS") {
    return noContentResponse();
  }

  try {
    if (method === "POST" && path === "/trip") {
      return await handleCreateTrip(event);
    }

    if (method === "GET" && /^\/trip\/[^/]+$/.test(path)) {
      return await handleGetTrip(event, path);
    }

    if (method === "POST" && path === "/simulate-delay") {
      return await handleSimulateDelay(event);
    }

    return jsonResponse(404, {
      error: `Route not found: ${method || "UNKNOWN"} ${path || "/"}`,
    });
  } catch (err) {
    console.error("[FogMode] Unhandled error:", err);
    return jsonResponse(500, {
      error: "Internal server error.",
    });
  }
}
