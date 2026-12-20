# Fog Mode — Demo Video Script (2:45)

**Target length:** 2 minutes 45 seconds (~370 spoken words at a calm, clear pace)
**Format:** Screen recording + voiceover (optional webcam corner)

---

## 0:00–0:25 | Problem Hook (25s)

- **Visual:** Opening title card (`Fog Mode — Never Miss a Winter Transfer`) fading into a quick visual of a foggy North Indian railway station board showing delayed trains, then the core formula on screen: `slackMins = scheduledGapMins - delayMins - bufferMins - freshnessPenalty`.
- **Narration:**
  > "Every winter, dense fog across North India turns simple train transfers into a guessing game. You know your train is late — what you don't know is whether your connection is actually safe, especially when live updates freeze for forty-five minutes or you're traveling with family. That's why we built **Fog Mode**: a serverless transfer-risk monitor built on AWS."

---

## 0:25–1:40 | Live App + Fog Delay & Stale Data Demo (75s)

- **Visual:**
  1. *(0:25–0:45)* Open the Fog Mode app hosted on AWS Amplify. Select **Delhi → Patna Jn → Howrah** (`12310 Rajdhani Express` → `12304 Poorva Express`, **75-minute** scheduled gap at Patna Jn). Keep buffer on **Standard (20m)**, set delay to **20m**, and freshness to **5m ago**. Highlight the green **SAFE** badge (`35m` slack, `HIGH` confidence).
  2. *(0:45–1:10)* Increase delay to **25m** with fresh data (`5m ago`) → still **SAFE** (`30m` slack). Now drag **"Last Updated"** to **45 minutes ago**. Watch the badge flip immediately from **SAFE → AT_RISK** (`15m` slack, `LOW` confidence) with the stale-data freshness note (`-15m` safety penalty) and backup train **12394 Sampoorna Kranti** (Platform 4, departs in 55m) surfacing at the top.
  3. *(1:10–1:40)* Switch buffer preset to **Family (30m)** and bump delay to **70m** → **MISSED** (`-15m` slack) with the full list of backups (`12394 Sampoorna Kranti`, `13006 Amritsar-Howrah Mail`, `12334 Vibhuti Express`).
- **Narration:**
  > "Here's the live app. I'm taking the **Delhi to Patna to Howrah** corridor — a seventy-five-minute transfer at Patna Junction between the Rajdhani and Poorva Express. With a standard twenty-minute buffer, a twenty-minute delay, and fresh five-minute-old data, Fog Mode marks the connection **Safe** with thirty-five minutes of slack and **High** confidence.
  >
  > Now watch the hard part of winter fog: **stale data**. Keep the delay at twenty-five minutes — fresh data still says **Safe**, thirty minutes of slack. But if tracking hasn't updated in forty-five minutes, Fog Mode automatically applies a **fifteen-minute freshness penalty**. Confidence drops to **Low**, status flips to **At Risk** at fifteen minutes of slack, and our next backup — **Sampoorna Kranti on Platform 4** — jumps right to the top.
  >
  > Switch to a **Family** thirty-minute buffer or push the delay to seventy minutes, and it switches straight to **Missed** with every onward backup ranked by departure time and platform."

---

## 1:40–2:30 | AWS Console Proof (50s)

- **Visual:** Quick, smooth tab cuts across the AWS Console showing real deployed resources:
  1. *(1:40–1:55)* **AWS Lambda** (`fogModeHandler` + `riskEngine.js`) — show code tab briefly and a recent CloudWatch test/execution log.
  2. *(1:55–2:08)* **DynamoDB** (`FogModeTrips`) — show stored trip items with buffer, delay, timestamp, and risk status.
  3. *(2:08–2:20)* **EventBridge Scheduler** — show the active periodic schedule targeting `fogModeHandler`.
  4. *(2:20–2:30)* **Amazon SNS** (`FogModeAlerts`) — show the topic, active subscription, and a sample received `AT_RISK` alert notification.
- **Narration:**
  > "Under the hood, everything runs serverless on AWS. Requests flow from **Amplify** through **API Gateway HTTP API** into our **Lambda** function running `riskEngine.js`. Active trips are saved in **DynamoDB** under `FogModeTrips` — you can see our buffer, delay, last-updated age, and computed status persisted right here.
  >
  > Even when a passenger locks their phone, **EventBridge Scheduler** triggers Lambda on a periodic schedule to re-evaluate active connections. Whenever a trip slips to **At Risk** or **Missed**, Lambda publishes directly to our **Amazon SNS** topic, `FogModeAlerts`, delivering an immediate alert with the backup train ready to go."

---

## 2:30–2:45 | Wrap-Up (15s)

- **Visual:** Return to the clean **architecture diagram** (`docs/architecture.md`) or terminal showing the 4 passing tests from `node backend/test.js`, then end card with GitHub repo link and team name.
- **Narration:**
  > "Simple math, honest confidence scoring, and proactive serverless alerts — so passengers aren't blindsided when fog stalls the network. That's **Fog Mode**. Thanks for watching!"

---

## Pre-Recording Checklist

- [ ] Browser zoomed to 110–125% for crisp readability.
- [ ] AWS Console tabs pre-opened in order: Lambda → DynamoDB (`FogModeTrips`) → EventBridge Scheduler → SNS (`FogModeAlerts`).
- [ ] Sample email/SMS alert notification ready to flash cleanly (no personal phone numbers or AWS account IDs visible).
- [ ] Terminal window ready with `node backend/test.js` output as a closing shot if desired.
