const sendTelegram = async (message) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    throw new Error("Telegram configuration missing");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: message
        }),
        signal: controller.signal
      }
    );

    const result = await response.json();

    if (!response.ok || !result.ok) {
      throw new Error("Telegram delivery failed");
    }

    return true;
  } finally {
    clearTimeout(timeout);
  }
};

export const handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

  try {
    const data = JSON.parse(event.body || "{}");

    let message;

    if (data.type === "visitor") {
      message =
        "🌐 NEW WEBSITE VISITOR\n\n" +
        "Website: Ab Edit\n" +
        "Page: " + String(data.page || "/").slice(0, 150) + "\n" +
        "Time: " + new Date().toISOString();
    } else if (data.type === "email") {
      const email = String(data.email || "").trim();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: "Invalid email" })
        };
      }

      message =
        "📧 NEW EMAIL SUBMISSION\n\n" +
        "Email: " + email.slice(0, 254) + "\n" +
        "Website: Ab Edit\n" +
        "Time: " + new Date().toISOString();
    } else {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid event type" })
      };
    }

    await sendTelegram(message);

    return {
      statusCode: 200,
      body: JSON.stringify({ success: true })
    };

  } catch (error) {
    console.error("Telegram notification error:", error.message);

    return {
      statusCode: 500,
      body: JSON.stringify({
        success: false,
        error: "Notification could not be sent"
      })
    };
  }
};
