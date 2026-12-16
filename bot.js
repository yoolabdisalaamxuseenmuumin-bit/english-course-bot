require("dotenv").config();

const express = require("express");
const app = express();
const db = require("./database");
const { handleLessonAdmin } = require("./lesson-admin");
app.use(express.static("public"));

const TOKEN = process.env.BOT_TOKEN;
const ADMIN = Number(process.env.ADMIN_ID);
const CHANNEL = process.env.CHANNEL_ID;

const API = `https://api.telegram.org/bot${TOKEN}`;
const adminStates = new Map();


async function telegram(method, data = {}) {
  try {
    const response = await fetch(`${API}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });

    const result = await response.json();

    if (!response.ok || !result.ok) {
      console.log("Telegram API error:", method, response.status, result.description);
    }

    return result;
  } catch (error) {
    console.log(
      "Telegram connection failed:",
      method,
      error.cause?.code || error.cause?.message || error.message
    );

    return {
      ok: false,
      description: error.cause?.code || error.message
    };
  }
}

async function send(chat, text, extra = {}) {
  return telegram("sendMessage", {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    ...extra
  });
}

function isAdmin(id) {
  return Number(id) === ADMIN;
}

function formatRemaining(until) {
  const seconds = Math.max(
    0,
    until - Math.floor(Date.now() / 1000)
  );

  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);

  return `${days} maalmood iyo ${hours} saacadood`;
}

async function createInvite() {
  return telegram("createChatInviteLink", {
    chat_id: CHANNEL,
    name: "Academy Student",
    creates_join_request: true,
    expire_date: Math.floor(Date.now() / 1000) + 86400
  });
}

async function sendStudentInvite(id, link) {
  return send(id,
    "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n\n" +
    "Hambalyo! Gelitaanka koorsada waa laguu oggolaaday.\n\n" +
    "Riix linkigan si aad ugu biirto Private Channel-ka:\n\n" +
    link +
    "\n\n⏳ Linkigu wuxuu shaqaynayaa 24 saacadood. " +
    "Markaad codsato gelitaanka, bot-ku si otomaatig ah ayuu kuu aqbalayaa."
  );
}

async function removeFromChannel(id) {
  const banned = await telegram("banChatMember", {
    chat_id: CHANNEL,
    user_id: id
  });

  if (banned.ok) {
    await telegram("unbanChatMember", {
      chat_id: CHANNEL,
      user_id: id,
      only_if_banned: true
    });
  } else {
    console.log("Ka saarista channel-ka way fashilantay:",
      banned.description);
  }

  return banned;
}

async function showAdminPanel(chat) {
  return send(chat,
    "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n" +
    "👨‍💻 ADMIN MANAGEMENT PANEL\n\n" +
    "Dooro hawsha aad rabto:",
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "🎁 Sii FREE 3 maalmood", callback_data: "adm_free" }
          ],
          [
            { text: "⏳ Kordhi muddada", callback_data: "adm_extend" },
            { text: "🚫 Ka jooji", callback_data: "adm_revoke" }
          ],
          [
            { text: "🔍 Hubi arday", callback_data: "adm_student" },
            { text: "👥 Liiska ardayda", callback_data: "adm_list" }
          ],
          [
            { text: "📊 Tirakoob", callback_data: "adm_stats" }
          ],
          [
            { text: "📚 MAAMULKA CASHARRADA", callback_data: "lesson_admin" }
          ]
        ]
      }
    }
  );
}

async function adminInput(chat, state, message) {
  adminStates.set(chat, state);
  return send(chat, message + "\n\n/cancel si aad uga noqoto.");
}

async function handleAdminMessage(msg) {
  const chat = msg.chat.id;
  const text = (msg.text || "").trim();

  if (text === "/admin") {
    return showAdminPanel(chat);
  }

  if (text === "/cancel") {
    adminStates.delete(chat);
    return send(chat, "Hawshii waa la joojiyey.");
  }

  if (text === "/students") {
    return showStudents(chat);
  }

  if (text === "/free") {
    return adminInput(chat, "free",
      "🎁 Geli Telegram ID-ga ardayga aad siinayso FREE 3 maalmood.");
  }

  if (text === "/extend") {
    return adminInput(chat, "extend",
      "⏳ Geli Telegram ID-ga iyo maalmaha aad ku kordhinayso.\nTusaale: 123456789 30");
  }

  if (text === "/revoke") {
    return adminInput(chat, "revoke",
      "🚫 Geli Telegram ID-ga ardayga aad ka joojinayso.");
  }

  if (text === "/student") {
    return adminInput(chat, "student",
      "🔍 Geli Telegram ID-ga ardayga aad rabto inaad hubiso.");
  }

  const state = adminStates.get(chat);
  if (!state || !text) return;

  adminStates.delete(chat);

  if (state === "free") {
    const id = Number(text);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return send(chat, "❌ Telegram ID sax ah geli.");
    }

    const invite = await createInvite();
    if (!invite.ok) {
      return send(chat, "❌ Link lama samayn: " + invite.description);
    }

    const until = db.setAccess(id, "", "", 3, "free");
    await sendStudentInvite(id, invite.result.invite_link);

    return send(chat,
      "✅ FREE waa la siiyey.\n" +
      "Arday: " + id +
      "\nMuddada: 3 maalmood\n" +
      "Dhammaadka: " +
      new Date(until * 1000).toLocaleString()
    );
  }

  if (state === "extend") {
    const parts = text.split(/\s+/);
    const id = Number(parts[0]);
    const days = Number(parts[1]);

    if (!Number.isSafeInteger(id) || id <= 0 ||
        !Number.isInteger(days) || days < 1 || days > 3650) {
      return send(chat,
        "❌ Xog khaldan. Tusaale ahaan geli:\n123456789 30");
    }

    const old = db.getStudent(id);
    const until = db.setAccess(
      id,
      old?.first_name || "",
      old?.username || "",
      days,
      old?.access_type || "paid"
    );

    const invite = await createInvite();

    if (invite.ok) {
      await sendStudentInvite(id, invite.result.invite_link);
    }

    return send(chat,
      "✅ Muddada waa la kordhiyey.\n" +
      "Arday: " + id +
      "\nMaalmaha lagu daray: " + days +
      "\nWaqtiga u harsan: " + formatRemaining(until)
    );
  }

  if (state === "revoke") {
    const id = Number(text);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return send(chat, "❌ Telegram ID sax ah geli.");
    }

    db.revokeAccess(id);
    const result = await removeFromChannel(id);

    return send(chat,
      "🚫 Gelitaanka ardayga waa la joojiyey.\n" +
      "ID: " + id +
      "\nChannel removal: " + (result.ok ? "Waa la fuliyey" : "Hubi rukhsadda bot-ka.")
    );
  }

  if (state === "student") {
    const id = Number(text);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return send(chat, "❌ Telegram ID sax ah geli.");
    }

    const student = db.getStudent(id);
    if (!student) {
      return send(chat, "Ardaygan xogtiisa database-ka lagama helin.");
    }

    return send(chat,
      "👤 <b>XOGTA ARDAYGA</b>\n\n" +
      "ID: " + student.telegram_id +
      "\nMagac: " + (student.first_name || "Ma jiro") +
      "\nUsername: @" + (student.username || "Ma jiro") +
      "\nXaalad: " + student.status +
      "\nNooca: " + (student.access_type || "Ma jiro") +
      "\nWaqtiga u harsan: " +
      formatRemaining(student.access_until) +
      "\nTaariikhda dhammaadka: " +
      new Date(student.access_until * 1000).toLocaleString()
    );
  }
}

async function showStudents(chat) {
  const students = db.getStudents().slice(0, 30);

  if (!students.length) {
    return send(chat, "Weli arday lama diiwaangelin.");
  }

  let message = "👥 <b>ARDAYDA ACADEMY</b>\n\n";

  for (const s of students) {
    message +=
      "ID: " + s.telegram_id +
      "\nXaalad: " + s.status +
      "\nNooc: " + (s.access_type || "Ma jiro") +
      "\nHarsan: " + formatRemaining(s.access_until) +
      "\n──────────────\n";
  }

  return send(chat, message);
}

async function showStats(chat) {
  const students = db.getStudents();
  const active = students.filter(s => db.hasAccess(s.telegram_id));
  const pending = db.db.prepare(
    "SELECT COUNT(*) AS total FROM payments WHERE status='pending'"
  ).get();

  const approved = db.db.prepare(
    "SELECT COUNT(*) AS total FROM payments WHERE status='approved'"
  ).get();

  return send(chat,
    "📊 <b>ACADEMY STATISTICS</b>\n\n" +
    "👥 Ardayda diiwaangashan: " + students.length +
    "\n✅ Xubnaha firfircoon: " + active.length +
    "\n⏳ Codsiyada sugaya: " + pending.total +
    "\n💰 Lacag-bixinnada la ansixiyey: " + approved.total
  );
}


const courseSections = {
  "0": "START HERE – Student Guide",
  "1": "01 Beginner English",
  "2": "02 Elementary English",
  "3": "03 Intermediate English",
  "4": "04 Upper-Intermediate English",
  "5": "05 Advanced English",
  "6": "06 Complete Grammar",
  "7": "07 Speaking & Listening",
  "8": "08 Exercises & Exams"
};

function escapeHTML(value) {
  return String(value || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[c]);
}

async function showCourseSections(chat) {
  const buttons = Object.entries(courseSections).map(([id, name]) => [{
    text: "📚 " + name,
    callback_data: "course_sec_" + id
  }]);

  return send(chat,
    "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n\n" +
    "Dooro qaybta aad rabto inaad barato:",
    { reply_markup: { inline_keyboard: buttons } }
  );
}

async function showSectionLessons(chat, sectionId) {
  const section = courseSections[sectionId];
  if (!section) return send(chat, "❌ Qaybtan lama helin.");

  const lessons = db.getLessons(section);

  if (!lessons.length) {
    return send(chat,
      "📚 " + escapeHTML(section) +
      "\n\nCasharro weli laguma darin qaybtan."
    );
  }

  const buttons = lessons.map(lesson => [{
    text: "▶️ Lesson " + lesson.lesson_number + " – " + lesson.title_en,
    callback_data: "course_lesson_" + lesson.id
  }]);

  buttons.push([{
    text: "⬅️ Qaybaha koorsada",
    callback_data: "course_back"
  }]);

  return send(chat,
    "📚 <b>" + escapeHTML(section) + "</b>\n\n" +
    "Dooro casharka aad rabto:",
    { reply_markup: { inline_keyboard: buttons } }
  );
}

async function sendCourseLesson(chat, lessonId) {
  const lesson = db.getAllLessons().find(
    item => Number(item.id) === Number(lessonId)
  );

  if (!lesson) return send(chat, "❌ Casharkan lama helin.");

  const video = await telegram("sendVideo", {
    chat_id: chat,
    video: lesson.video_file_id,
    caption: "🎓 Lesson " + lesson.lesson_number +
      "\n🇬🇧 " + lesson.title_en +
      "\n🇸🇴 " + lesson.title_so
  });

  if (!video.ok) {
    return send(chat, "❌ Video-ga lama soo diri karin. Fadlan maamulka la xiriir.");
  }

  await send(chat,
    "📖 <b>ENGLISH DESCRIPTION</b>\n\n" +
    escapeHTML(lesson.description_en) +
    "\n\n🇸🇴 <b>SHARAXAADDA SOMALI</b>\n\n" +
    escapeHTML(lesson.description_so)
  );

  let vocabulary = [];
  try {
    vocabulary = JSON.parse(lesson.vocabulary || "[]");
  } catch (error) {
    vocabulary = [];
  }

  if (vocabulary.length) {
    const words = vocabulary.map(item =>
      "🇬🇧 " + escapeHTML(item.en) +
      " = 🇸🇴 " + escapeHTML(item.so)
    ).join("\n");

    await send(chat,
      "📚 <b>IMPORTANT VOCABULARY</b>\n\n" + words
    );
  }

  return send(chat,
    "✅ Casharka " + lesson.lesson_number +
    " waa laguu soo diray.\n\n" +
    "Si aad cashar kale u doorato qor /courses."
  );
}

async function handle(update) {
  // JOIN REQUESTS
  if (update.chat_join_request) {
    const request = update.chat_join_request;
    const id = request.from.id;

    if (String(request.chat.id) !== String(CHANNEL)) return;

    if (db.hasAccess(id)) {
      const result = await telegram("approveChatJoinRequest", {
        chat_id: CHANNEL,
        user_id: id
      });

      if (result.ok) {
        await send(id,
          "🎉 Kusoo dhawoow English Somali Academy!\n" +
          "Gelitaanka koorsadaada waa la xaqiijiyey."
        );
      }
    } else {
      await telegram("declineChatJoinRequest", {
        chat_id: CHANNEL,
        user_id: id
      });

      await send(id,
        "❌ Weli ma haysatid oggolaansho koorso.\n" +
        "Fadlan la xiriir maamulka."
      );
    }
    return;
  }

  // MESSAGES
  if (update.message) {
    const msg = update.message;
    const chat = msg.chat.id;
    const user = msg.from;

    if (msg.text === "/start") {
      return send(chat,
        "🎓 <b>KU SOO DHAWOW ENGLISH SOMALI ACADEMY!</b>\n\n" +
        "Baro luuqadda Ingiriisiga adigoo Af-Soomaali laguugu sharxayo. " +
        "Waxaan kuu diyaarinay casharro kaa caawinaya inaad fahanto, " +
        "akhrido, qorto, kuna hadasho English si kalsooni leh. ❤️\n\n" +
        "📚 <b>MACLUUMAADKA KOORSADA</b>\n\n" +
        "💵 Qiimaha: $3 oo keliya\n" +
        "📅 Muddada: 30 maalmood\n" +
        "🎓 Helitaanka: Private Channel gaar ah.\n\n" +
        "💳 <b>HABKA LACAG-BIXINTA – EVC PLUS</b>\n\n" +
        "Hormuud EVC Plus:\n" +
        "📱 *712*616785024*3#\n\n" +
        "Magaca: ABDI FITAH ABDISLAM XUSEYN\n" +
        "Lacagta: $3\n\n" +
        "📩 <b>MARKAAD LACAGTA DIRTO</b>\n\n" +
        "1. Ka qaad Screenshot caddeynta lacagta.\n" +
        "2. Halkan noogu soo dir sawirka.\n" +
        "3. Maamulka ayaa hubinaya lacagta.\n" +
        "4. Marka la ansixiyo, waxaad helaysaa link gaar ah.\n\n" +
        "🌐 <a href=\"https://englishsomali.abasthan.app/\">Booqo website-keena</a>\n\n" +
        "❤️ English-kaaga maanta bilow!",
        {
          reply_markup: {
            inline_keyboard: [
              [{
                text: "🎓 FUR ACADEMY",
                web_app: {
                  url: "https://englishsomali.abasthan.app/"
                }
              }],
              [{
                text: "📩 Dir caddeynta lacagta",
                callback_data: "course"
              }]
            ]
          }
        }
      );
    }

    // STUDENT COURSES
    if (msg.text === "/courses") {
      if (!db.hasAccess(user.id) && !isAdmin(user.id)) {
        return send(chat, "❌ Koorsada waxaa geli kara ardayda xubinnimadoodu firfircoon tahay.");
      }
      return showCourseSections(chat);
    }

    // ADMIN
    if (isAdmin(user.id)) {
      const lessonHandled = await handleLessonAdmin(msg, db, send, adminStates);
      if (lessonHandled) return;
      return handleAdminMessage(msg);
    }

    // STUDENT STATUS
    if (msg.text === "/status") {
      const student = db.getStudent(user.id);

      if (!db.hasAccess(user.id)) {
        return send(chat,
          "❌ Xubinnimadaadu ma shaqaynayso.\n" +
          "Fadlan la xiriir maamulka."
        );
      }

      return send(chat,
        "✅ Xubinnimadaadu waa firfircoon tahay.\n" +
        "Waqtiga kuu harsan: " +
        formatRemaining(student.access_until)
      );
    }

    // NEW INVITE LINK
    if (msg.text === "/link") {
      if (!db.hasAccess(user.id)) {
        return send(chat, "❌ Ma lihid gelitaan firfircoon.");
      }

      const invite = await createInvite();
      if (!invite.ok) {
        return send(chat, "Link lama samayn. Fadlan maamulka la xiriir.");
      }

      return sendStudentInvite(user.id, invite.result.invite_link);
    }

    // PAYMENT PROOF
    if (msg.photo) {
      const pending = db.db.prepare(`
        SELECT id FROM payments
        WHERE telegram_id = ? AND status = 'pending'
      `).get(user.id);

      if (!pending) {
        db.savePayment(user.id, 3);
      }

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
        "📩 <b>CODSI LACAG-BIXIN CUSUB!</b>\n\n" +
        "👤 Magac: " + (user.first_name || "") +
        "\n🆔 Telegram ID: " + user.id +
        "\n📱 Username: @" + (user.username || "Ma jiro") +
        "\n💰 Qiimaha: $3\n\n" +
        "Hubi lacagta ka hor intaadan ansixin.",
        {
          reply_markup: {
            inline_keyboard: [[
              {
                text: "✅ Ansixi – 30 maalmood",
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

    if (data === "course") {
      return send(chat,
        "🎓 ENGLISH SOMALI ACADEMY\n\n" +
        "Qiimaha: $3\n" +
        "Muddada: 30 maalmood\n\n" +
        "💳 Hormuud EVC Plus\n" +
        "Lambarka: 616785024\n\n" +
        "Markaad lacagta bixiso, halkan noogu soo dir screenshot-ka caddeynta."
      );
    }

    // STUDENT COURSE BUTTONS
    if (data.startsWith("course_sec_") ||
        data.startsWith("course_lesson_") ||
        data === "course_back") {

      if (!db.hasAccess(q.from.id) && !isAdmin(q.from.id)) {
        return send(chat, "❌ Xubinnimadaadu ma shaqaynayso. Fadlan la xiriir maamulka.");
      }

      if (data === "course_back") {
        return showCourseSections(chat);
      }

      if (data.startsWith("course_sec_")) {
        return showSectionLessons(chat, data.replace("course_sec_", ""));
      }

      if (data.startsWith("course_lesson_")) {
        const lessonId = Number(data.replace("course_lesson_", ""));
        return sendCourseLesson(chat, lessonId);
      }
    }

    // ADMIN ONLY
    if (!isAdmin(q.from.id)) return;

    if (data === "lesson_admin") {
      return send(chat,
        "📚 MAAMULKA CASHARRADA\n\n" +
        "Si aad cashar cusub u geliso, qor:\n" +
        "/addlesson\n\n" +
        "Si aad uga noqoto, qor /cancel"
      );
    }

    if (data === "adm_free") {
      return adminInput(chat, "free",
        "🎁 Geli Telegram ID-ga ardayga FREE 3 maalmood la siinayo.");
    }

    if (data === "adm_extend") {
      return adminInput(chat, "extend",
        "⏳ Geli Telegram ID iyo maalmaha lagu kordhinayo.\nTusaale: 123456789 30");
    }

    if (data === "adm_revoke") {
      return adminInput(chat, "revoke",
        "🚫 Geli Telegram ID-ga ardayga gelitaanka laga joojinayo.");
    }

    if (data === "adm_student") {
      return adminInput(chat, "student",
        "🔍 Geli Telegram ID-ga ardayga.");
    }

    if (data === "adm_list") {
      return showStudents(chat);
    }

    if (data === "adm_stats") {
      return showStats(chat);
    }

    // APPROVE PAYMENT
    if (data.startsWith("approve_")) {
      const student = Number(data.split("_")[1]);

      const pending = db.db.prepare(`
        SELECT id FROM payments
        WHERE telegram_id = ? AND status = 'pending'
      `).get(student);

      if (!pending) {
        return send(chat, "⚠️ Codsigan hore ayaa loo maareeyey ama lama helin.");
      }

      const invite = await createInvite();
      if (!invite.ok) {
        return send(chat, "❌ Link lama samayn: " + invite.description);
      }

      db.setAccess(student, "", "", 30, "paid");
      db.approvePayment(student);

      await sendStudentInvite(student, invite.result.invite_link);

      return send(chat,
        "✅ Ardayga waa la ansixiyey.\n" +
        "ID: " + student +
        "\nMuddada: 30 maalmood."
      );
    }

    // REJECT PAYMENT
    if (data.startsWith("reject_")) {
      const student = Number(data.split("_")[1]);

      const pending = db.db.prepare(`
        SELECT id FROM payments
        WHERE telegram_id = ? AND status = 'pending'
      `).get(student);

      if (!pending) {
        return send(chat, "⚠️ Codsigan hore ayaa loo maareeyey ama lama helin.");
      }

      db.rejectPayment(student);

      await send(student,
        "Waan ka xunnahay. ❌\n\n" +
        "Caddeynta lacag-bixinta lama ansixin.\n" +
        "Fadlan maamulka la xiriir."
      );

      return send(chat,
        "❌ Codsiga waa la diiday.\nID: " + student
      );
    }
  }
}

// AUTOMATIC EXPIRATION AND REMINDERS
let checking = false;


async function membershipCheck() {
  if (checking) return;
  checking = true;

  try {
    const expired = db.getExpired();

    for (const student of expired) {
      const result = await removeFromChannel(student.telegram_id);

      if (!result.ok) {
        console.log(
          "Channel removal failed:",
          student.telegram_id,
          result.description
        );
        continue;
      }

      db.db.prepare(`
        UPDATE students
        SET status = 'expired', updated_at = ?
        WHERE telegram_id = ?
      `).run(Math.floor(Date.now() / 1000), student.telegram_id);

      await send(ADMIN,
        "⏰ Xubinnimada ardayga way dhammaatay.\n" +
        "ID: " + student.telegram_id +
        "\nChannel removal: Waa la fuliyey."
      );
    }

    const active = db.getStudents().filter(
      s => s.status === "active" && db.hasAccess(s.telegram_id)
    );

    const now = Math.floor(Date.now() / 1000);

    for (const student of active) {
      const remaining = student.access_until - now;

      let type = "";
      let message = "";

      if (remaining <= 3 * 3600) {
        type = "3_hours";
        message = "⚠️ Waxaa kuu harsan 3 saacadood oo keliya xubinnimadaada Academy.";
      } else if (remaining <= 86400) {
        type = "1_day";
        message = "⏳ Waxaa kuu harsan 1 maalin oo xubinnimadaada ah.";
      } else if (remaining <= 3 * 86400) {
        type = "3_days";
        message = "📅 Waxaa kuu harsan 3 maalmood oo xubinnimadaada ah.";
      }

      if (type) {
        const saved = db.markReminder(
          student.telegram_id,
          type,
          student.access_until
        );

        if (saved.changes > 0) {
          await send(student.telegram_id,
            message +
            "\n\nSi aad u sii wadato casharrada, fadlan cusboonaysii lacag-bixintaada."
          );
        }
      }
    }
  } catch (error) {
    console.log("Membership check error:", error.message);
  } finally {
    checking = false;
  }
}

async function start() {
  if (!TOKEN || !ADMIN || !CHANNEL) {
    console.log("ERROR: Hubi BOT_TOKEN, ADMIN_ID iyo CHANNEL_ID ee .env");
    return;
  }

  console.log("English Somali Academy Bot is running...");

  await membershipCheck();
  setInterval(membershipCheck, 60 * 1000);

  let offset = 0;

  while (true) {
    try {
      const result = await telegram("getUpdates", {
        offset,
        timeout: 30,
        allowed_updates: [
          "message",
          "callback_query",
          "chat_join_request"
        ]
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

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("Academy Website running on port " + PORT);
});

start();
