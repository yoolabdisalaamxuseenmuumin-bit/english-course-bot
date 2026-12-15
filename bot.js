
require("dotenv").config();
const http = require("http");

const TOKEN = process.env.BOT_TOKEN;
const ADMIN = Number(process.env.ADMIN_ID);
const CHANNEL = process.env.CHANNEL_ID;

const API = `https://api.telegram.org/bot${TOKEN}`;

async function telegram(method, data = {}) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  return response.json();
}

async function send(chat, text, extra = {}) {
  return telegram("sendMessage", {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    ...extra
  });
}

async function handle(update) {
  if (update.message) {
    const msg = update.message;
    const chat = msg.chat.id;
    const user = msg.from;

    // START
    if (msg.text === "/start") {
  return send(chat,
    "🎓 KU SOO DHAWOW ENGLISH SOMALI ACADEMY!\n\n" +
    "Baro luuqadda Ingiriisiga adigoo Af-Soomaali laguugu sharxayo. Waxaan kuu diyaarinay casharro kaa caawinaya inaad fahanto, akhrido, qorto, kuna hadasho English si kalsooni leh. ❤️\n\n" +
    "📚 MACLUUMAADKA KOORSADA\n\n" +
    "💵 Qiimaha: $3 oo keliya\n" +
    "📅 Muddada: 30 maalmood\n" +
    "🎓 Helitaanka: Channel gaar ah oo loogu talagalay ardayda.\n\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "💳 HABKA LACAG-BIXINTA – EVC PLUS\n\n" +
    "Waxaad lacagta ku bixin kartaa Hormuud EVC Plus.\n\n" +
    "1️⃣ Fur qaybta wicitaanka ee telefoonkaaga Hormuud.\n\n" +
    "2️⃣ Geli koodhkan lacag-dirista:\n\n" +
    "📱 *712*616785024*3#\n\n" +
    "3️⃣ Riix badhanka wicitaanka (Call).\n\n" +
    "4️⃣ Hubi macluumaadka lacag-dirista.\n\n" +
    "👤 Magaca qofka lacagta loo dirayo:\n" +
    "ABDI FITAH ABDISLAM XUSEYN\n\n" +
    "💵 Lacagta: $3\n\n" +
    "⚠️ Hubi lambarka, magaca iyo lacagta ka hor xaqiijinta.\n\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "📩 MARKAAD LACAGTA DIRTO\n\n" +
    "1. Ka qaad Screenshot caddeynta lacagta.\n" +
    "2. Halkan Telegram Bot-ka noogu soo dir sawirka.\n" +
    "3. Maamulka ayaa hubinaya lacag-bixintaada.\n" +
    "4. Marka lacagta la xaqiijiyo, waxaa laguu soo dirayaa link gaar ah oo aad kaga biirayso channel-ka koorsada.\n\n" +
    "🎉 DIYAAR U NOQO BILAABIDDA WAXBARASHADAADA!\n\n" +
    "❤️ Waad ku mahadsan tahay inaad dooratay ENGLISH SOMALI ACADEMY.\n\n" +
    "English-kaaga maanta bilow, mustaqbalkaagana dhis! 🎓\n\n" +
"🌐 Sidoo kale booqo website-keena English Somali Academy, kaas oo kuu fududaynaya inaad barato oo aad u fahanto luuqadda Ingiriisiga si dabiici ah, sida dadka afka Ingiriisiga ku dhashay. ❤️\n\n" +
"👇 <a href=\"https://englishsomali.abasthan.app/\">Booqo website-keena</a>",
    {
      reply_markup: {
        inline_keyboard: [[
          {
            text: "📩 Dir caddeynta lacagta",
            callback_data: "course"
          }
        ]]
      }
    }
  );
}

    // ADMIN KA HA QAABILIN CADDEYN
    if (chat === ADMIN) return;

    // SAWIRKA CADDEYNTA
    if (msg.photo) {
      await send(chat,
        "⏳ Caddeyntaada waa la helay!\n\n" +
        "Maamulka ayaa hubinaya lacag-bixintaada. Fadlan sug."
      );

      const copied = await telegram("copyMessage", {
        chat_id: ADMIN,
        from_chat_id: chat,
        message_id: msg.message_id
      });

      if (!copied.ok) {
        console.log("Photo error:", copied.description);
        return send(chat,
          "Waan ka xunnahay, sawirka lama gudbin. Fadlan mar kale isku day."
        );
      }

      return send(ADMIN,
        "📩 CODSI LACAG-BIXIN CUSUB!\n\n" +
        "👤 Magac: " + (user.first_name || "") +
        "\n🆔 Telegram ID: " + user.id +
        "\n📱 Username: @" + (user.username || "Ma jiro") +
        "\n💰 Qiimaha: $3\n\n" +
        "Hubi lacagta ka hor intaadan ansixin.",
        {
          reply_markup: {
            inline_keyboard: [[
              {
                text: "✅ Ansixi",
                callback_data: `approve_${user.id}`
              },
              {
                text: "❌ Diid",
                callback_data: `reject_${user.id}`
              }
            ]]
          }
        }
      );
    }

    return;
  }

  // BUTTONS
  if (update.callback_query) {
    const q = update.callback_query;
    const chat = q.message.chat.id;
    const data = q.data;

    await telegram("answerCallbackQuery", {
      callback_query_id: q.id
    });

    // COURSE
    if (data === "course") {
      return send(chat,
        "🎓 ENGLISH SOMALI ACADEMY\n\n" +
        "Qiimaha: $3\n" +
        "Muddada: 30 maalmood\n\n" +
        "💳 HABKA LACAG-BIXINTA\n" +
        "Hormuud\n" +
        "Lambarka: 616785024\n\n" +
        "Markaad lacagta bixiso:\n" +
        "1. Sawir ka qaad caddeynta lacagta.\n" +
        "2. Halkan noogu soo dir sawirka.\n" +
        "3. Maamulka ayaa hubinaya lacagta.\n" +
        "4. Marka la ansixiyo waxaad helaysaa linkiga koorsada.\n\n" +
        "Mahadsanid! ❤️"
      );
    }

    // ONLY ADMIN CAN APPROVE OR REJECT
    if (chat !== ADMIN) return;

    // APPROVE
    if (data.startsWith("approve_")) {
      const student = Number(data.split("_")[1]);

      const link = await telegram("createChatInviteLink", {
        chat_id: CHANNEL,
        member_limit: 1,
        expire_date: Math.floor(Date.now() / 1000) + 600
      });

      if (!link.ok) {
        return send(ADMIN,
          "❌ Link lama samayn: " + link.description
        );
      }

      await send(student,
        "Hambalyo! 🎉\n\n" +
        "Lacag-bixintaada waa la ansixiyey.\n\n" +
        "Halkan ka gal English Somali Academy:\n\n" +
        link.result.invite_link +
        "\n\nLink-gu wuxuu dhacayaa 10 daqiiqo gudahood."
      );

      return send(ADMIN,
        "✅ Ardayga waa la ansixiyey.\nID: " + student
      );
    }

    // REJECT
    if (data.startsWith("reject_")) {
      const student = Number(data.split("_")[1]);

      await send(student,
        "Waan ka xunnahay. ❌\n\n" +
        "Caddeynta lacag-bixinta lama ansixin.\n" +
        "Fadlan hubi lacagta oo maamulka la xiriir."
      );

      return send(ADMIN,
        "❌ Codsiga waa la diiday.\nID: " + student
      );
    }
  }
}

async function start() {
  if (!TOKEN || !ADMIN || !CHANNEL) {
    console.log("ERROR: Hubi BOT_TOKEN, ADMIN_ID iyo CHANNEL_ID ee .env");
    return;
  }

  console.log("English Somali Academy Bot is running...");

  let offset = 0;

  while (true) {
    try {
      const result = await telegram("getUpdates", {
        offset,
        timeout: 30,
        allowed_updates: ["message", "callback_query"]
      });

      if (!result.ok) {
        console.log("Telegram error:", result.description);
        await new Promise(resolve => setTimeout(resolve, 3000));
        continue;
      }

      for (const update of result.result) {
        offset = update.update_id + 1;

        try {
          await handle(update);
        } catch (error) {
          console.log("Update error:", error.message);
        }
      }
    } catch (error) {
      console.log("Connection error:", error.message);
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
}

const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("English Somali Academy Bot is running!");
}).listen(PORT, "0.0.0.0", () => {
  console.log("Server running on port " + PORT);
});
start()

