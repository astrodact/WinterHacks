# Fog Mode

**Two-leg winter train connection risk tracker** for Indian Railways fog delays.

Fog Mode helps travelers evaluate whether a delayed Leg 1 train will still make a connecting Leg 2 departure—factoring in personal transfer speed, stale/patchy telemetry penalties, and immediate backup train options.

---

## Project Structure

```text
WinHack/
├── README.md
└── frontend/
    ├── index.html   # Single-screen dashboard markup
    ├── style.css    # Monochrome theme & risk-badge styling
    └── app.js       # Risk formula, mock mode, and AWS API integration
```

---

## Features

- **Trip Configuration**
  - Select from 4 winter fog corridors:
    - `delhi-patna-howrah` — Delhi → Patna Jn → Howrah (60 min scheduled gap)
    - `lucknow-kanpur-kolkata` — Lucknow → Kanpur Central → Kolkata (55 min scheduled gap)
    - `delhi-prayagraj-varanasi` — Delhi → Prayagraj → Varanasi (50 min scheduled gap)
    - `amritsar-delhi-agra` — Amritsar → New Delhi → Agra (65 min scheduled gap)
  - Choose a transfer buffer: **Solo (`10 min`)**, **Standard (`20 min`)**, or **Family / Seniors (`30 min`)**.
  - Enter an email address for SNS risk alerts and save the trip.
- **Live Risk Status**
  - Displays current status badge (`SAFE`, `AT_RISK`, or `MISSED`), transfer slack time (`+25 mins left` / `-10 mins`), breakdown metrics, and a one-line recommendation.
  - **Data Freshness & Confidence**: Tracks update age (`HIGH` vs `LOW (Stale update)`). Telemetry `>= 15 mins` old automatically applies a `+15 min` safety penalty.
- **Next Viable Service (Backup Card)**
  - Automatically highlights the next viable Leg 2 backup train (train name, departure countdown, platform number) whenever status is `AT_RISK` or `MISSED`, with additional backups listed below.
- **Demo Simulation Controls**
  - **Simulate Fog Delay** slider (`0`–`90` mins) with live slack recalculation.
  - **Simulate Patchy / Stale Data** toggle switching update age between `4` mins and `45` mins.
  - **Send Test Alert** button to trigger the SNS alert banner and **Refresh Status** button.

---

## Risk Calculation Formula

```text
freshnessPenalty = (lastUpdatedMinsAgo >= 15) ? 15 : 0
slackMins        = scheduledGapMins - delayMins - bufferMins - freshnessPenalty
```

| Status | Condition |
| --- | --- |
| `SAFE` | `slackMins > 15` |
| `AT_RISK` | `0 <= slackMins <= 15` |
| `MISSED` | `slackMins < 0` |

---

## Running Locally

The frontend uses zero-build vanilla HTML, CSS, and JavaScript.

- Open `frontend/index.html` directly in a browser, **or**
- Serve the `frontend/` directory with any static file server:
  ```bash
  npx serve frontend
  ```

By default, `frontend/app.js` runs in `MOCK MODE` (`USE_MOCK = true`), computing risk locally with the exact JSON shape expected from the backend.

---

## Connecting to AWS Backend (`LIVE AWS` Mode)

1. Open `frontend/app.js` and update lines 1–2:
   ```js
   const USE_MOCK = false;
   const API_URL = "https://YOUR_API_GATEWAY_URL";
   ```
2. The header badge switches from `MOCK MODE` to `LIVE AWS`, and the frontend calls:
   - `POST ${API_URL}/trip` with `{ routeId, bufferMins, email }`
   - `GET ${API_URL}/trip/{tripId}`
   - `POST ${API_URL}/simulate-delay` with `{ tripId, delayMins, lastUpdatedMinsAgo }`

### Sample Response Shape

```json
{
  "tripId": "trip-101",
  "routeId": "delhi-patna-howrah",
  "station": "Patna Jn",
  "delayMins": 35,
  "bufferMins": 20,
  "lastUpdatedMinsAgo": 45,
  "slackMins": -10,
  "status": "MISSED",
  "confidence": "LOW (Stale update)",
  "freshnessNote": "Last seen 45 mins ago (+15 min safety buffer applied)",
  "message": "Connection likely missed. Switch to a backup service.",
  "alertSent": false,
  "nextService": { "train": "12304 Poorva Express", "departsInMins": 105, "platform": "3" },
  "allBackups": []
}
```

---

## Deploying to AWS Amplify

Because `frontend/` has no build step or package dependencies, you can deploy it directly to **AWS Amplify Hosting**:
- Connect your repository or drag-and-drop/zip the `frontend/` directory in the Amplify console with the app root set to `frontend/`.
