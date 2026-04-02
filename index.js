import express from "express";
import { fetchCampaignReport } from "./src/amazon_ad.js";
import * as dotenv from "dotenv";
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// ── GET /api/amazon-report ───────────────────────────────────
/**
 * Run and get Amazon Campaign report result.
 * Optional query parameter: targetACOS (default: 0.25)
 */
app.get("/api/amazon-report", async (req, res) => {
    try {
        const targetACOS = parseFloat(req.query.targetACOS) || 0.25;
        const reportDate = req.query.reportDate; // e.g. "20240320"

        console.log(`📡 API Request: Getting Amazon Report (targetACOS: ${targetACOS})...`);

        const report = await fetchCampaignReport({
            targetACOS,
            reportDate
        });

        res.status(200).json({
            success: true,
            message: "Report generated successfully",
            summary: report.summary,
            winners: report.winners,
            highACOS: report.highACOS,
            noSales: report.noSales
        });
    } catch (error) {
        console.error("❌ API Error:", error.message);
        res.status(500).json({
            success: false,
            message: "Failed to generate Amazon Ads report",
            error: error.message
        });
    }
});

// ── GET /health ─────────────────────────────────────────────
app.get("/health", (req, res) => {
    res.json({ status: "ok", message: "Amazon Ads Reporter API is live." });
});

app.listen(PORT, () => {
    console.log(`🚀 API Server running at http://localhost:${PORT}`);
    console.log(`👉 Test endpoint: http://localhost:${PORT}/api/amazon-report`);
});
