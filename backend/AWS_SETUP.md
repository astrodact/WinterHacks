# Fog Mode — AWS Setup Checklist (`ap-south-1` / Mumbai)

Ensure your teammate has placed `sampleData.js` and `riskEngine.js` inside `./backend/` before packaging and deploying to Lambda.

> **Region:** Make sure **Asia Pacific (Mumbai) `ap-south-1`** is selected in the top-right AWS Console bar for every step below.

---

## 1. DynamoDB Table (`FogModeTrips`)

1. Open **DynamoDB** → **Tables** → **Create table**.
2. **Table name:** `FogModeTrips`
3. **Partition key:** `tripId` (Type: `String`)
4. **Sort key:** *(leave blank)*
5. **Table settings:** Customize settings → **Capacity mode:** `On-demand`
6. Click **Create table** and wait until status is **Active**.

---

## 2. SNS Topic (`FogModeAlerts`) & Email Subscription

1. Open **Amazon SNS** → **Topics** → **Create topic**.
2. **Type:** `Standard`
3. **Name:** `FogModeAlerts`
4. Click **Create topic** and copy the **Topic ARN** (format: `arn:aws:sns:ap-south-1:<ACCOUNT_ID>:FogModeAlerts`).
5. Click **Create subscription**:
   - **Protocol:** `Email`
   - **Endpoint:** `<your-email@example.com>`
6. Click **Create subscription**, then open your inbox and click **Confirm subscription** in the email from AWS Notifications.

---

## 3. IAM Execution Role for Lambda

1. Open **IAM** → **Roles** → **Create role**.
2. **Trusted entity type:** `AWS service` → **Use case:** `Lambda` → **Next**.
3. Attach the managed policy:
   - `AWSLambdaBasicExecutionRole`
4. Name the role `fogModeLambdaRole` and click **Create role**.
5. Open `fogModeLambdaRole` → **Add permissions** → **Create inline policy** → **JSON** tab. Paste the following (replace `<ACCOUNT_ID>` with your 12-digit AWS account ID):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "FogModeDynamoDBAccess",
      "Effect": "Allow",
      "Action": [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:Scan"
      ],
      "Resource": "arn:aws:dynamodb:ap-south-1:<ACCOUNT_ID>:table/FogModeTrips"
    },
    {
      "Sid": "FogModeSNSPublish",
      "Effect": "Allow",
      "Action": "sns:Publish",
      "Resource": "arn:aws:sns:ap-south-1:<ACCOUNT_ID>:FogModeAlerts"
    }
  ]
}
```

6. Name the policy `FogModeLeastPrivilegePolicy` and click **Create policy**.

---

## 4. Lambda Function (`fogModeHandler`)

### A. Package the deployment zip

From inside `./backend/` (after `sampleData.js` and `riskEngine.js` are added and `npm install` has run):

- **macOS / Linux / Git Bash:**
  ```bash
  npm run zip
  ```
- **Windows PowerShell (`tar` creates Linux-compatible forward slashes in `.zip`):**
  ```powershell
  tar -a -c -f function.zip index.js sampleData.js riskEngine.js package.json node_modules
  ```

### B. Create & configure the function

1. Open **AWS Lambda** → **Functions** → **Create function**.
2. Choose **Author from scratch**:
   - **Function name:** `fogModeHandler`
   - **Runtime:** `Node.js 20.x`
   - **Architecture:** `x86_64`
   - **Permissions:** Use an existing role → `fogModeLambdaRole`
3. Click **Create function**.
4. In **Code** → **Upload from** → **.zip file** → upload `function.zip` → **Save**.
5. Verify **Runtime settings** → **Handler:** `index.handler`.
6. Open **Configuration** → **Environment variables** → **Edit** and add:
   - `TRIPS_TABLE` = `FogModeTrips`
   - `SNS_TOPIC_ARN` = `arn:aws:sns:ap-south-1:<ACCOUNT_ID>:FogModeAlerts`
7. *(Optional)* Increase **Configuration** → **General configuration** → **Timeout** to `10` seconds.

> Note: If `SNS_TOPIC_ARN` is omitted, the handler will log alert payloads to CloudWatch Logs instead of failing.

---

## 5. API Gateway HTTP API

1. Open **API Gateway** → **Create API** → **HTTP API** → **Build**.
2. **Integrations:** Add integration → **Lambda** → select `fogModeHandler` (Payload format version `2.0`).
3. **API name:** `FogModeAPI` → **Next**.
4. **Configure routes** (all pointing to `fogModeHandler`):
   - `POST` `/trip`
   - `GET` `/trip/{tripId}`
   - `POST` `/simulate-delay`
   - `OPTIONS` `/{proxy+}`
5. **Stages:** Keep `$default` with **Auto-deploy** enabled → **Next** → **Create**.
6. Open **CORS** in the left sidebar → **Configure**:
   - **Access-Control-Allow-Origin:** `*`
   - **Access-Control-Allow-Headers:** `Content-Type`
   - **Access-Control-Allow-Methods:** `GET`, `POST`, `OPTIONS`
   - Click **Save**.
7. Copy the **Invoke URL** from the API details page (e.g. `https://<api-id>.execute-api.ap-south-1.amazonaws.com`).

---

## 6. EventBridge 5-Minute Schedule

1. Open **Amazon EventBridge** → **Rules** → **Create rule** *(standard EventBridge Rule, so the event includes `"source": "aws.events"`)*.
2. **Name:** `FogModeRiskCheckRule`
3. **Rule type:** `Schedule` → select **Continue to create rule** (classic EventBridge Rule, which emits `"source": "aws.events"`).
4. **Schedule pattern:** `rate(5 minutes)`
5. **Target:** **AWS service** → **Lambda function** → `fogModeHandler`.
6. Click through and **Create rule**.
7. Confirm in Lambda → **Configuration** → **Triggers** that `FogModeRiskCheckRule` appears and has permission to invoke `fogModeHandler`.

> Note: If you use **EventBridge Scheduler** instead of a classic Rule, configure a custom JSON payload containing `{"source": "aws.events"}` so it matches the handler's `event.source === "aws.events"` check.

---

## 7. Smoke Tests (`curl`)

Replace `<INVOKE_URL>` with your API Gateway Invoke URL and `<ROUTE_ID>` with a valid `routeId` from `sampleData.js`.

### 1. Create a trip (`POST /trip`)

```bash
curl -i -X POST "<INVOKE_URL>/trip" \
  -H "Content-Type: application/json" \
  -d '{
    "routeId": "<ROUTE_ID>",
    "bufferMins": 20,
    "email": "commuter@example.com"
  }'
```

Copy the returned `tripId` for the next two calls.

### 2. Fetch the trip (`GET /trip/{tripId}`)

```bash
curl -i "<INVOKE_URL>/trip/<TRIP_ID>"
```

### 3. Simulate a delay (`POST /simulate-delay`)

```bash
curl -i -X POST "<INVOKE_URL>/simulate-delay" \
  -H "Content-Type: application/json" \
  -d '{
    "tripId": "<TRIP_ID>",
    "delayMins": 25,
    "lastUpdatedMinsAgo": 12
  }'
```

Expected: `200 OK` with updated `status` (`AT_RISK` or `MISSED`), `alertSent: true`, and either an SNS email notification or a logged alert payload in CloudWatch Logs.
