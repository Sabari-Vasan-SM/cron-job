const http = require("node:http");
const https = require("node:https");
const { URL } = require("node:url");
const cron = require("node-cron");

require("dotenv").config();

function toInt(value, fallback) {
    const num = Number.parseInt(value, 10);
    return Number.isFinite(num) ? num : fallback;
}

const config = {
    targetUrl: process.env.TARGET_URL,
    cronSchedule: process.env.CRON_SCHEDULE || "*/10 * * * *",
    cronTimezone: process.env.CRON_TIMEZONE || "UTC",
    requestTimeoutMs: toInt(process.env.REQUEST_TIMEOUT_MS, 10000),
    maxRetries: toInt(process.env.MAX_RETRIES, 2),
    retryDelayMs: toInt(process.env.RETRY_DELAY_MS, 2000),
    statsEveryRuns: toInt(process.env.STATS_EVERY_RUNS, 6),
    successStatusMin: toInt(process.env.SUCCESS_STATUS_MIN, 200),
    successStatusMax: toInt(process.env.SUCCESS_STATUS_MAX, 399),
    userAgent: process.env.USER_AGENT || "render-keepalive-cron/1.0"
};

const stats = {
    startedAt: new Date().toISOString(),
    totalRuns: 0,
    successRuns: 0,
    failedRuns: 0,
    totalAttempts: 0,
    lastDurationMs: null,
    lastStatusCode: null,
    lastErrorMessage: null,
    lastRunAt: null,
    lastSuccessAt: null
};

function log(level, message) {
    const timestamp = new Date().toISOString();
    const line = `[${timestamp}] [${level}] ${message}`;

    if (level === "ERROR") {
        console.error(line);
        return;
    }

    console.log(line);
}

function validateConfig() {
    if (!config.targetUrl) {
        throw new Error("Missing TARGET_URL in environment variables.");
    }

    if (!cron.validate(config.cronSchedule)) {
        throw new Error(`Invalid CRON_SCHEDULE: ${config.cronSchedule}`);
    }

    let parsed;
    try {
        parsed = new URL(config.targetUrl);
    } catch (error) {
        throw new Error(`Invalid TARGET_URL: ${error.message}`);
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
    }

    if (config.requestTimeoutMs <= 0) {
        throw new Error("REQUEST_TIMEOUT_MS must be greater than 0.");
    }

    if (config.maxRetries < 0) {
        throw new Error("MAX_RETRIES cannot be negative.");
    }

    if (config.retryDelayMs < 0) {
        throw new Error("RETRY_DELAY_MS cannot be negative.");
    }

    if (config.successStatusMin > config.successStatusMax) {
        throw new Error("SUCCESS_STATUS_MIN cannot be greater than SUCCESS_STATUS_MAX.");
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSuccessStatus(statusCode) {
    return statusCode >= config.successStatusMin && statusCode <= config.successStatusMax;
}

function pingOnce(urlString) {
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const url = new URL(urlString);
        const client = url.protocol === "https:" ? https : http;

        const req = client.request(
            {
                protocol: url.protocol,
                hostname: url.hostname,
                port: url.port || undefined,
                path: `${url.pathname}${url.search}`,
                method: "GET",
                timeout: config.requestTimeoutMs,
                headers: {
                    "User-Agent": config.userAgent,
                    "Cache-Control": "no-cache"
                }
            },
            (res) => {
                const statusCode = res.statusCode || 0;
                const durationMs = Date.now() - startedAt;

                res.resume();
                resolve({ statusCode, durationMs });
            }
        );

        req.on("timeout", () => {
            req.destroy(new Error(`Request timed out after ${config.requestTimeoutMs}ms`));
        });

        req.on("error", (error) => reject(error));
        req.end();
    });
}

async function pingWithRetry() {
    const attemptsAllowed = config.maxRetries + 1;
    let lastError = null;

    for (let attempt = 1; attempt <= attemptsAllowed; attempt += 1) {
        stats.totalAttempts += 1;

        try {
            const result = await pingOnce(config.targetUrl);

            if (isSuccessStatus(result.statusCode)) {
                if (attempt > 1) {
                    log("INFO", `Recovered on retry attempt ${attempt}/${attemptsAllowed}.`);
                }

                return { ...result, attempt, attemptsAllowed };
            }

            lastError = new Error(
                `Unexpected status code ${result.statusCode} (expected ${config.successStatusMin}-${config.successStatusMax})`
            );

            if (attempt < attemptsAllowed) {
                log("WARN", `${lastError.message}. Retrying in ${config.retryDelayMs}ms...`);
                await sleep(config.retryDelayMs);
            }
        } catch (error) {
            lastError = error;

            if (attempt < attemptsAllowed) {
                log("WARN", `Attempt ${attempt}/${attemptsAllowed} failed: ${error.message}. Retrying in ${config.retryDelayMs}ms...`);
                await sleep(config.retryDelayMs);
            }
        }
    }

    throw lastError || new Error("Ping failed with an unknown error.");
}

function printStats() {
    const successRate = stats.totalRuns > 0
        ? ((stats.successRuns / stats.totalRuns) * 100).toFixed(2)
        : "0.00";

    log("INFO", "----- Runtime Stats -----");
    log("INFO", `Started At: ${stats.startedAt}`);
    log("INFO", `Total Runs: ${stats.totalRuns}`);
    log("INFO", `Success Runs: ${stats.successRuns}`);
    log("INFO", `Failed Runs: ${stats.failedRuns}`);
    log("INFO", `Total Attempts: ${stats.totalAttempts}`);
    log("INFO", `Success Rate: ${successRate}%`);
    log("INFO", `Last Status Code: ${stats.lastStatusCode ?? "N/A"}`);
    log("INFO", `Last Duration: ${stats.lastDurationMs ?? "N/A"}ms`);
    log("INFO", `Last Run At: ${stats.lastRunAt ?? "N/A"}`);
    log("INFO", `Last Success At: ${stats.lastSuccessAt ?? "N/A"}`);
    log("INFO", `Last Error: ${stats.lastErrorMessage ?? "N/A"}`);
    log("INFO", "-------------------------");
}

async function executePingJob() {
    stats.totalRuns += 1;
    stats.lastRunAt = new Date().toISOString();

    try {
        const result = await pingWithRetry();

        stats.successRuns += 1;
        stats.lastStatusCode = result.statusCode;
        stats.lastDurationMs = result.durationMs;
        stats.lastErrorMessage = null;
        stats.lastSuccessAt = new Date().toISOString();

        log(
            "INFO",
            `Ping successful: status=${result.statusCode}, duration=${result.durationMs}ms, attempt=${result.attempt}/${result.attemptsAllowed}`
        );
    } catch (error) {
        stats.failedRuns += 1;
        stats.lastErrorMessage = error.message;

        log("ERROR", `Ping failed after retries: ${error.message}`);
    }

    if (stats.totalRuns % config.statsEveryRuns === 0) {
        printStats();
    }
}

function setupSignalHandlers(task) {
    const shutdown = (signal) => {
        log("INFO", `Received ${signal}. Stopping cron task...`);
        task.stop();
        printStats();
        process.exit(0);
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
}

function setupErrorHandlers() {
    process.on("uncaughtException", (error) => {
        log("ERROR", `Uncaught exception: ${error.message}`);
    });

    process.on("unhandledRejection", (reason) => {
        const message = reason instanceof Error ? reason.message : String(reason);
        log("ERROR", `Unhandled rejection: ${message}`);
    });
}

function start() {
    try {
        validateConfig();
    } catch (error) {
        log("ERROR", error.message);
        process.exit(1);
    }

    setupErrorHandlers();

    log("INFO", "Starting keepalive cron job...");
    log("INFO", `Target URL: ${config.targetUrl}`);
    log("INFO", `Schedule: ${config.cronSchedule}`);
    log("INFO", `Timezone: ${config.cronTimezone}`);
    log("INFO", `Timeout: ${config.requestTimeoutMs}ms`);
    log("INFO", `Max Retries: ${config.maxRetries}`);

    executePingJob();

    const task = cron.schedule(
        config.cronSchedule,
        () => {
            executePingJob();
        },
        {
            timezone: config.cronTimezone
        }
    );

    setupSignalHandlers(task);
}

start();
