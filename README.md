# Render Keepalive Cron Job

This project sends a request to your backend URL on a fixed schedule.
It is useful for reducing cold starts on free-tier services.

## 1) Install dependencies

```bash
npm install
```

## 2) Create env file

Copy `.env.example` to `.env` and edit values:

```env
TARGET_URL=https://your-app.onrender.com/health
CRON_SCHEDULE=*/10 * * * *
REQUEST_TIMEOUT_MS=10000
USER_AGENT=render-keepalive-cron/1.0
```

## 3) Run the cron job

```bash
npm start
```

## Schedule examples

- Every 5 minutes: `*/5 * * * *`
- Every 10 minutes: `*/10 * * * *`
- Every 15 minutes: `*/15 * * * *`
- Every hour: `0 * * * *`

## Notes

- Use a lightweight endpoint like `/health`.
- Render free tier may still sleep depending on platform policy changes.
- If you deploy this script separately, keep it running continuously.
