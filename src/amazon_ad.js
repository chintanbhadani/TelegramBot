// =============================================================
//  Amazon Ads API — Fetch Campaign Reports
//  Node.js | ES Modules
// =============================================================
//  npm install node-fetch dotenv
//
//  Covers:
//    Step 1 — POST  /v2/{type}/{recordType}/report  → request
//    Step 2 — GET   /v2/reports/{reportId}          → poll
//    Step 3 — GET   {location}                      → download gz
//    Step 4 — parse + analyze for ACOS, waste, wins
// =============================================================

import fetch from "node-fetch";
import zlib from "zlib";
import { promisify } from "util";
import * as dotenv from "dotenv";
dotenv.config();

const gunzip = promisify(zlib.gunzip);

// ── Config ────────────────────────────────────────────────────
const CLIENT_ID = process.env.AMAZON_CLIENT_ID;
const CLIENT_SECRET = process.env.AMAZON_CLIENT_SECRET;
const REFRESH_TOKEN = process.env.AMAZON_REFRESH_TOKEN;
const PROFILE_ID = process.env.AMAZON_PROFILE_ID;
const ADS_BASE = "https://advertising.amazon.com";
const TOKEN_URL = "https://api.amazon.com/auth/o2/token";


// ── Auth ──────────────────────────────────────────────────────

async function getAccessToken() {
    const res = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            grant_type: "refresh_token",
            refresh_token: REFRESH_TOKEN,
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
        }),
    });
    if (!res.ok) throw new Error(`Auth failed: ${await res.text()}`);
    return (await res.json()).access_token;
}

function makeHeaders(token) {
    return {
        "Authorization": `Bearer ${token}`,
        "Amazon-Advertising-API-ClientId": CLIENT_ID,
        "Amazon-Advertising-API-Scope": PROFILE_ID,
        "Content-Type": "application/json",
    };
}


// ── Step 1: Request report ────────────────────────────────────
//
//  recordType:   "campaigns" | "adGroups" | "keywords"
//                "searchTerms" | "targets" | "productAds"
//
//  campaignType: "sponsoredProducts" | "sponsoredBrands" | "sponsoredDisplay"

async function requestReport(token, {
    recordType = "keywords",
    campaignType = "sponsoredProducts",
    reportDate,          // "YYYYMMDD" — defaults to yesterday
    metrics,
} = {}) {

    // Default metrics for keyword-level report
    const defaultMetrics = [
        "campaignName", "campaignId",
        "adGroupName", "adGroupId",
        "keywordId", "keywordText", "matchType",
        "impressions", "clicks", "cost",
        "attributedSales14d", "attributedConversions14d",
        "acos14d", "roas14d",
    ].join(",");

    // Default: yesterday
    if (!reportDate) {
        const d = new Date(Date.now() - 864e5);
        reportDate = d.toISOString().slice(0, 10).replace(/-/g, "");
    }

    const body = {
        reportDate,
        metrics: metrics || defaultMetrics,
    };

    const url = `${ADS_BASE}/v2/${campaignType}/${recordType}/report`;
    const res = await fetch(url, {
        method: "POST",
        headers: makeHeaders(token),
        body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`requestReport (${res.status}): ${await res.text()}`);

    const data = await res.json();
    console.log(`✅ Report requested → ID: ${data.reportId}`);
    return data.reportId;
}


// ── Step 2: Poll for completion ───────────────────────────────
//
//  status: IN_PROGRESS → keep polling | SUCCESS → download | FAILURE → error

async function pollReport(token, reportId, {
    maxWaitMs = 120_000,
    intervalMs = 5_000,
} = {}) {

    const deadline = Date.now() + maxWaitMs;

    while (Date.now() < deadline) {
        const res = await fetch(
            `${ADS_BASE}/v2/reports/${reportId}`,
            { headers: makeHeaders(token) }
        );
        if (!res.ok) throw new Error(`pollReport: ${await res.text()}`);

        const data = await res.json();
        console.log(`  Polling... [${data.status}]`);

        if (data.status === "SUCCESS") return data.location;
        if (data.status === "FAILURE") throw new Error(`Report failed: ${JSON.stringify(data)}`);

        await new Promise(r => setTimeout(r, intervalMs));
    }

    throw new Error(`Report timed out after ${maxWaitMs / 1000}s`);
}


// ── Step 3: Download + decompress ────────────────────────────
//
//  Amazon sends a .gz file → decompress → parse JSON

async function downloadReport(location) {
    const res = await fetch(location);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);

    const buffer = await res.buffer();
    const text = (await gunzip(buffer)).toString("utf-8");

    try {
        return JSON.parse(text);
    } catch {
        return text.split("\n").filter(Boolean).map(l => JSON.parse(l));
    }
}


// ── Step 4: Analyze rows ─────────────────────────────────────

function analyzeReport(rows, { targetACOS = 0.25, minClicks = 10 } = {}) {
    const highACOS = [];
    const noSales = [];
    const winners = [];
    let totalSpend = 0, totalSales = 0;

    for (const row of rows) {
        const spend = parseFloat(row.cost) || 0;
        const sales = parseFloat(row.attributedSales14d) || 0;
        const clicks = parseInt(row.clicks) || 0;
        const acos = sales > 0 ? spend / sales : null;

        totalSpend += spend;
        totalSales += sales;

        if (clicks < minClicks) continue;

        const kw = {
            keyword: row.keywordText,
            matchType: row.matchType,
            campaign: row.campaignName,
            clicks,
            spend: `$${spend.toFixed(2)}`,
            sales: `$${sales.toFixed(2)}`,
            acos: acos != null ? `${(acos * 100).toFixed(1)}%` : "—",
            conversions: row.attributedConversions14d || 0,
        };

        if (!acos || sales === 0) {
            noSales.push(kw);
        } else if (acos > targetACOS) {
            highACOS.push({ ...kw, action: `lower bid ~${Math.round((1 - targetACOS / acos) * 100)}%` });
        } else if (acos < targetACOS / 2) {
            winners.push({ ...kw, action: `raise bid +${Math.round((targetACOS / acos - 1) * 20)}%` });
        }
    }

    return {
        summary: {
            totalRows: rows.length,
            totalSpend: `$${totalSpend.toFixed(2)}`,
            totalSales: `$${totalSales.toFixed(2)}`,
            overallACOS: totalSales > 0 ? `${((totalSpend / totalSales) * 100).toFixed(1)}%` : "—",
            highACOS: highACOS.length,
            noSales: noSales.length,
            winners: winners.length,
        },
        highACOS,
        noSales,
        winners,
        raw: rows,
    };
}


// ── Full pipeline ─────────────────────────────────────────────

export async function fetchCampaignReport({
    recordType = "keywords",
    campaignType = "sponsoredProducts",
    targetACOS = 0.25,
    reportDate,
} = {}) {

    console.log("\n" + "=".repeat(50));
    console.log("  Amazon Ads — Fetching Report");
    console.log("=".repeat(50));

    const token = await getAccessToken();
    const reportId = await requestReport(token, { recordType, campaignType, reportDate });

    console.log("Waiting for report...");
    const location = await pollReport(token, reportId);

    console.log("Downloading...");
    const rows = await downloadReport(location);
    console.log(`Downloaded ${rows.length} rows\n`);

    const result = analyzeReport(rows, { targetACOS });

    console.log("── Summary ──────────────────────────────────");
    console.table(result.summary);

    if (result.highACOS.length) {
        console.log("\n── High ACOS keywords (lower bid / pause) ───");
        console.table(result.highACOS.sort((a, b) => parseFloat(b.spend) - parseFloat(a.spend)).slice(0, 10));
    }

    if (result.noSales.length) {
        console.log("\n── Zero sales keywords (add as negatives) ───");
        console.table(result.noSales.sort((a, b) => parseFloat(b.spend) - parseFloat(a.spend)).slice(0, 10));
    }

    if (result.winners.length) {
        console.log("\n── Winners (raise bids) ──────────────────────");
        console.table(result.winners.slice(0, 10));
    }

    return result;
}


// ── Run as script ─────────────────────────────────────────────

import { fileURLToPath } from "url";
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    fetchCampaignReport({ targetACOS: 0.25 })
        .then(() => process.exit(0))
        .catch(e => { console.error("Error:", e.message); process.exit(1); });
}