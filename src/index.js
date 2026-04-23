const http = require("node:http");
const https = require("node:https");
const { URL } = require("node:url");
const cron = require("node-cron");
require("dotenv").config();

const targetUrl = process.env.TARGET_URL;
const cronSchedule = process.env.CRON_SCHEDULE || "*/10 * * * *";
const requestTimeoutMs = Number(process.env.REQUEST_TIMEOUT_MS || 10000);
const userAgent = process.env.USER_AGENT || "render-keepalive-cron/1.0";

if (!targetUrl) {
    console.error("Missing TARGET_URL in environment variables.");
    process.exit(1);
}

if (!cron.validate(cronSchedule)) {
    console.error(`Invalid CRON_SCHEDULE: ${cronSchedule}`);
    process.exit(1);
}

function ping(urlString) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlString);
        const client = url.protocol === "https:" ? https : http;

        const req = client.request(
            {
                protocol: url.protocol,
                hostname: url.hostname,
                port: url.port || undefined,
                path: `${url.pathname}${url.search}`,
                method: "GET",
                timeout: requestTimeoutMs,
                headers: {
                    "User-Agent": userAgent
                }
            },
            (res) => {
                const statusCode = res.statusCode || 0;
                res.resume();
                resolve(statusCode);
            }
        );

        req.on("timeout", () => {
            req.destroy(new Error(`Request timed out after ${requestTimeoutMs}ms`));
        });

        req.on("error", (err) => reject(err));
        req.end();
    });
}

async function executePing() {
    const now = new Date().toISOString();

    try {
        const statusCode = await ping(targetUrl);
        console.log(`[${now}] Ping sent to ${targetUrl} -> status ${statusCode}`);
    } catch (error) {
        console.error(`[${now}] Ping failed for ${targetUrl}: ${error.message}`);
    }
}

console.log("Starting keepalive cron job...");
console.log(`Target URL: ${targetUrl}`);
console.log(`Schedule: ${cronSchedule}`);

executePing();

cron.schedule(cronSchedule, executePing);
