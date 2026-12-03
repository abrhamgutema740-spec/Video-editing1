import { getStore } from "@netlify/blobs";

const store = getStore("ab-edit-website-data");
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function telegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("Telegram secrets are not configured");
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(12000)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error("Telegram API rejected the message");
}

function isValidEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

async function saveEvent(prefix, value) {
  const key = `${prefix}/${Date.now()}-${crypto.randomUUID()}`;
  await store.setJSON(key, { ...value, createdAt: new Date().toISOString() });
  return key;
}

async function getCount(prefix) {
  const { blobs } = await store.list({ prefix: `${prefix}/` });
  return blobs.length;
}

async function handleWebsiteEvent(data) {
  if (data.type === "visitor") {
    const page = typeof data.page === "string" ? data.page.slice(0, 160) : "/";
    await saveEvent("visits", { page });
    try {
      await telegram(`🌐 NEW WEBSITE VISIT\nWebsite: Ab Edit\nPage: ${page}\nTime: ${new Date().toISOString()}`);
    } catch (error) {
      console.error("Visitor Telegram notification failed:", error.message);
    }
    return json({ success: true });
  }

  if (data.type === "email") {
    const email = typeof data.email === "string" ? data.email.trim() : "";
    if (!isValidEmail(email)) return json({ success: false, error: "Invalid email" }, 400);
    await saveEvent("emails", { email });
    try {
      await telegram(`📧 NEW EMAIL SUBMISSION\nWebsite: Ab Edit\nEmail: ${email}\nTime: ${new Date().toISOString()}`);
    } catch (error) {
      console.error("Email Telegram notification failed:", error.message);
    }
    return json({ success: true });
  }
  return json({ success: false, error: "Unknown event" }, 400);
}

async function handleBotUpdate(update, req) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const suppliedSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!expectedSecret || suppliedSecret !== expectedSecret) return json({ ok: false }, 401);

  const message = update?.message;
  if (!message?.text || !message?.chat?.id) return json({ ok: true });
  const adminChatId = process.env.TELEGRAM_CHAT_ID;
  if (String(message.chat.id) !== String(adminChatId)) return json({ ok: true });

  const command = message.text.trim().split(/\s+/)[0].split("@")[0].toLowerCase();
  if (command === "/start" || command === "/help") {
    await telegram("🤖 AB EDIT WEBSITE MANAGER\n\n/stats — View website visits and email totals\n/emails — View the latest 10 submitted email addresses\n/help — Show commands");
  } else if (command === "/stats") {
    const [visits, emails] = await Promise.all([getCount("visits"), getCount("emails")]);
    await telegram(`📊 AB EDIT WEBSITE STATS\n\n🌐 Anonymous visits: ${visits}\n📧 Email submissions: ${emails}`);
  } else if (command === "/emails") {
    const { blobs } = await store.list({ prefix: "emails/" });
    const latest = blobs.sort((a, b) => b.key.localeCompare(a.key)).slice(0, 10);
    if (!latest.length) {
      await telegram("📭 No email submissions yet.");
    } else {
      const records = await Promise.all(latest.map(item => store.get(item.key, { type: "json" })));
      const lines = records.filter(Boolean).map((item, index) => `${index + 1}. ${item.email} — ${item.createdAt || "date unavailable"}`);
      await telegram(`📧 LATEST EMAIL SUBMISSIONS\n\n${lines.join("\n")}`);
    }
  } else {
    await telegram("Unknown command. Send /help to see available commands.");
  }
  return json({ ok: true });
}

export default async (req) => {
  if (req.method === "GET") return new Response("Ab Edit Telegram integration is online.", { status: 200 });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const data = await req.json();
    // Telegram webhook requests contain an update_id; website events contain a type.
    if (data && Number.isInteger(data.update_id)) return await handleBotUpdate(data, req);

    // Browser calls are same-origin. Reject cross-origin submissions.
    const origin = req.headers.get("origin");
    if (origin) {
      const originHost = new URL(origin).host;
      const requestHost = req.headers.get("host");
      if (requestHost && originHost !== requestHost) return json({ error: "Origin not allowed" }, 403);
    }
    return await handleWebsiteEvent(data || {});
  } catch (error) {
    console.error("Ab Edit Telegram function error:", error.message);
    return json({ success: false, error: "Request could not be processed" }, 500);
  }
};
