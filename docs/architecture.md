# Fog Mode — System Architecture

```mermaid
flowchart LR
    U["Passenger Browser"] --> FE["Frontend (AWS Amplify)"]
    FE -->|"HTTPS Request"| APIGW["API Gateway (HTTP API)"]
    APIGW --> L["AWS Lambda (fogModeHandler + riskEngine.js)"]
    EB["EventBridge Scheduler (Periodic Checks)"] -->|"Scheduled Trigger"| L
    L -->|"Read / Write Trips"| DDB[("DynamoDB (FogModeTrips)")]
    L -->|"Publish Risk Alerts"| SNS["Amazon SNS (FogModeAlerts)"]
    SNS -->|"SMS / Email Alert"| U
```

## Component Breakdown

| Component | AWS Service | Responsibility |
| --- | --- | --- |
| **Frontend** | AWS Amplify | Hosts the responsive web UI where passengers pick a winter fog corridor, set their transfer buffer preset (`solo`, `standard`, or `family`), inspect slack/confidence status, and view backup trains. |
| **API Layer** | Amazon API Gateway (HTTP API) | Exposes low-latency REST endpoints for trip creation, on-demand risk checks, and route lookups, routing requests to Lambda. |
| **Compute & Core Logic** | AWS Lambda (`fogModeHandler` + `riskEngine.js`) | Runs the serverless connection-risk engine (`calculateRisk`), applies the 15-minute stale-data safety penalty when telemetry is older than 30 minutes, selects the next backup service, and coordinates persistence and alerting. |
| **Periodic Monitoring** | Amazon EventBridge Scheduler | Invokes the Lambda handler on a recurring interval to re-evaluate active monitored trips even when the passenger is not actively refreshing the app. |
| **Data Store** | Amazon DynamoDB (`FogModeTrips`) | Persists active trip records, chosen transfer buffers, latest delay inputs, last-updated timestamps, and last-notified risk status to avoid duplicate alerts. |
| **Notifications** | Amazon SNS (`FogModeAlerts`) | Fans out proactive alerts (SMS / email / subscribed endpoints) when a trip transitions to `AT_RISK` or `MISSED`, or when stale telemetry reduces confidence to `LOW`. |

## Request & Monitoring Flows

1. **On-Demand Check (User-Initiated):** A passenger selects a corridor (for example, `Delhi → Patna Jn → Howrah`) in the Amplify web app. API Gateway HTTP API forwards the payload to AWS Lambda, which executes `calculateRisk`, persists or updates the trip in `FogModeTrips`, and returns `{ slackMins, status, confidence, freshnessNote, message, nextService, allBackups }`.
2. **Proactive Background Check (EventBridge-Initiated):** EventBridge Scheduler triggers the same Lambda function periodically. It scans or queries active trips in `FogModeTrips`, re-runs `riskEngine.js` with the latest delay and data age (`lastUpdatedMinsAgo`), and publishes an alert to `FogModeAlerts` via SNS if the connection status worsens to `AT_RISK` or `MISSED`.
