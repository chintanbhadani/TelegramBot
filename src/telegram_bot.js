// =============================================================
//  TELEGRAM ALERT BOT — Node.js
// =============================================================
//  SETUP:
//    npm install node-fetch dotenv
//    cp .env.example .env  → fill in your credentials
//
//  RUN:
//    node telegram_bot.js --test
//    node telegram_bot.js --get-id
// =============================================================

import fetch from "node-fetch";
import { fetchCampaignReport } from "./amazon_ad.js";
import * as dotenv from "dotenv";
dotenv.config();

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

// ── Core send function ────────────────────────────────────────

/**
 * Send any message to your Telegram chat.
 * @param {string} text       - Message text (supports HTML tags)
 * @param {string} parseMode  - "HTML" | "Markdown" | ""
 * @returns {Promise<boolean>}
 */
export async function sendMessage(text, parseMode = "HTML") {
    if (!BOT_TOKEN || !CHAT_ID) {
        console.error("❌ TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set in .env");
        return false;
    }

    try {
        const res = await fetch(
            `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chat_id: CHAT_ID,
                    text,
                    parse_mode: parseMode,
                }),
            }
        );

        if (!res.ok) {
            const err = await res.json();
            console.error("❌ Telegram API error:", err.description);
            return false;
        }

        return true;
    } catch (err) {
        console.error("❌ Telegram send failed:", err.message);
        return false;
    }
}

// ── Convenience helpers ───────────────────────────────────────

/** 🚨 Red alert — for urgent problems */
export async function sendAlert(title, body) {
    return sendMessage(`🚨 <b>${title}</b>\n\n${body}`);
}

/** ✅ Success — for good news */
export async function sendSuccess(title, body) {
    return sendMessage(`✅ <b>${title}</b>\n\n${body}`);
}

/** ℹ️ Info — for regular updates */
export async function sendInfo(title, body) {
    return sendMessage(`ℹ️ <b>${title}</b>\n\n${body}`);
}

/** ⚠️ Warning — for non-critical issues */
export async function sendWarning(title, body) {
    return sendMessage(`⚠️ <b>${title}</b>\n\n${body}`);
}

// ── Get your Chat ID ──────────────────────────────────────────

async function getMyChatId() {
    if (!BOT_TOKEN) {
        console.error("❌ Set TELEGRAM_BOT_TOKEN in .env first");
        return;
    }

    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates`);
    const data = await res.json();

    if (!data.result?.length) {
        console.log("No messages found.");
        console.log("→ Open Telegram, send your bot any message, then run again.");
        return;
    }

    console.log("\nFound chats:\n");
    for (const update of data.result) {
        const chat = update.message?.chat;
        if (chat) {
            const name = [chat.first_name, chat.last_name].filter(Boolean).join(" ");
            console.log(`  Chat ID : ${chat.id}`);
            console.log(`  Name    : ${name || chat.title || "—"}`);
            console.log("");
        }
    }
    console.log("→ Copy your Chat ID into .env as TELEGRAM_CHAT_ID=...\n");
}

// ── Long Polling Listener ─────────────────────────────────────

/**
 * Continuously poll for new messages and respond to them.
 */
async function startPolling() {
    if (!BOT_TOKEN) {
        console.error("❌ Set TELEGRAM_BOT_TOKEN in .env first");
        return;
    }

    console.log("🚀 Bot is listening for commands... (Press Ctrl+C to stop)");
    let offset = 0;

    while (true) {
        try {
            const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?offset=${offset}&timeout=30`);
            const data = await res.json();

            if (data.ok && data.result.length) {
                for (const update of data.result) {
                    offset = update.update_id + 1; // Mark this update as seen

                    if (update.message) {
                        await handleMessage(update.message);
                    }
                }
            }
        } catch (err) {
            console.error("❌ Polling error:", err.message);
            // Wait a bit before retrying on error
            await new Promise(r => setTimeout(r, 5000));
        }
    }
}

/**
 * Handle incoming messages and send responses.
 * @param {object} message - The message object from Telegram
 */
async function handleMessage(message) {
    const text = message.text?.toLowerCase() || "";
    const chatId = message.chat.id;
    const userName = message.from.first_name || "there";

    console.log(`📩 Received: "${text}" from ${userName} (Chat ID: ${chatId})`);

    // Only respond to messages from our authorized CHAT_ID (optional but recommended for private bots)
    // if (chatId.toString() !== CHAT_ID) return;

    let response = "";

    if (text.startsWith("/start")) {
        response = `👋 Hello ${userName}! I am your personal alert bot. Send me a command like /help to see what I can do.`;
    } else if (text.startsWith("/help")) {
        response = "📖 <b>Available Commands:</b>\n\n" +
            "/status - Check bot status\n" +
            "/time - Get current server time\n" +
            "/amazonreport - Get Amazon Ads Report 📊\n" +
            "/joke - Get a random joke 😂\n" +
            "/fact - Get a fun fact 💡\n" +
            "/roll - Roll a 6-sided die 🎲\n" +
            "/coinflip - Flip a coin 🪙\n" +
            "/id - Get your chat ID\n" +
            "Or just send me any text and I'll echo it back!";
    } else if (text.startsWith("/status")) {
        response = "✅ I am up and running perfectly!";
    } else if (text.startsWith("/time")) {
        response = `🕒 The current server time is: <b>${new Date().toLocaleString()}</b>`;
    } else if (text.startsWith("/amazonreport")) {
        try {
            console.log("📊 Fetching Amazon Ads Report for Telegram request...");

            // Send a quick "processing" message
            await sendMessage("📊 <i>Analyzing Amazon Ads performance... please wait.</i>");

            const result = await fetchCampaignReport({ targetACOS: 0.25 });

            const s = result.summary;
            response = `📊 <b>Amazon Ads Report Summary</b>\n\n` +
                `• Total Spend: <b>${s.totalSpend}</b>\n` +
                `• Total Sales: <b>${s.totalSales}</b>\n` +
                `• Overall ACOS: <b>${s.overallACOS}</b>\n\n` +
                `✅ <b>Winners:</b> ${s.winners} (raise bids)\n` +
                `⚠️ <b>High ACOS:</b> ${s.highACOS} (lower bids)\n` +
                `❌ <b>Zero Sales:</b> ${s.noSales} (negatives recommended)`;

        } catch (err) {
            console.error("❌ Amazon Report Error:", err.message);
            response = `❌ <b>Failed to fetch Amazon report:</b>\n<i>${err.message}</i>\n\nEnsure your Amazon credentials are set correctly in .env!`;
        }
    } else if (text.startsWith("/joke")) {
        const jokes = [
            "Why don't scientists trust atoms? Because they make up everything!",
            "I told my wife she was drawing her eyebrows too high. She looked surprised.",
            "What do you call a fake noodle? An impasta!",
            "Why did the scarecrow win an award? Because he was outstanding in his field!",
            "I'm on a seafood diet. I see food and I eat it."
        ];
        response = `🤣 ${jokes[Math.floor(Math.random() * jokes.length)]}`;
    } else if (text.startsWith("/fact")) {
        const facts = [
            "A group of flamingos is called a 'flamboyance'.",
            "Bananas are berries, but strawberries aren't.",
            "Octopuses have three hearts.",
            "Honey never spoils. Archaeologists found edible honey in ancient Egyptian tombs!",
            "Wombat poop is cube-shaped."
        ];
        response = `💡 <b>Fun Fact:</b> ${facts[Math.floor(Math.random() * facts.length)]}`;
    } else if (text.startsWith("/roll")) {
        const roll = Math.floor(Math.random() * 6) + 1;
        response = `🎲 You rolled a <b>${roll}</b>!`;
    } else if (text.startsWith("/coinflip")) {
        const result = Math.random() < 0.5 ? "Heads" : "Tails";
        response = `🪙 It's <b>${result}</b>!`;
    } else if (text.startsWith("/id")) {
        response = `🆔 Your Chat ID is: <code>${chatId}</code>`;
    } else {
        // Default echo response for any other query
        response = `📝 You said: "<i>${text}</i>"\n\nI received your query and I'm ready to help!`;
    }

    // Send the response
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            chat_id: chatId,
            text: response,
            parse_mode: "HTML",
        }),
    });
}

// ── Test ──────────────────────────────────────────────────────

async function test() {
    console.log("Sending test message...");
    const ok = await sendAlert(
        "🤖 <b>Telegram Bot Connected!</b>\n\n" +
        "Your JS alert bot is working.\n" +
        "<code>telegram_bot.js</code> is ready to use."
    );
    // const ok = await sendMessage(
    //     "🤖 <b>Telegram Bot Connected!</b>\n\n" +
    //     "Your JS alert bot is working.\n" +
    //     "<code>telegram_bot.js</code> is ready to use."
    // );
    console.log(ok ? "✅ Check your Telegram!" : "❌ Failed. Check your .env");
}

// ── CLI entry point ───────────────────────────────────────────

const arg = process.argv[2];

if (arg === "--get-id") await getMyChatId();
else if (arg === "--test") await test();
else if (arg === "--listen") await startPolling();
else {
    console.log("Usage:");
    console.log("  node src/telegram_bot.js --get-id   → find your Chat ID");
    console.log("  node src/telegram_bot.js --test      → send a test message");
    console.log("  node src/telegram_bot.js --listen    → start listening for commands");
}