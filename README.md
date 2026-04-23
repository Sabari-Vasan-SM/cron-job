# Render Keepalive Cron Job

This project sends a request to your backend URL on a fixed schedule.
It is useful for reducing cold starts on free-tier services.

## Features

- Cron-based keepalive pings
- Retry support for transient failures
- Configurable success status range
- Runtime stats and success-rate logging
- Graceful shutdown on SIGINT/SIGTERM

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
CRON_TIMEZONE=UTC
MAX_RETRIES=2
RETRY_DELAY_MS=2000
STATS_EVERY_RUNS=6
SUCCESS_STATUS_MIN=200
SUCCESS_STATUS_MAX=399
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
