require("dotenv").config();

const express = require("express");
const app = express();
const db = require("./database.pg");
const { handleLessonAdmin, beginLessonEdit } = require("./lesson-admin");
app.use(express.static("public"));

const TOKEN = process.env.BOT_TOKEN;
const ADMIN = Number(process.env.ADMIN_ID);
const CHANNEL = process.env.CHANNEL_ID;

const API = `https://api.telegram.org/bot${TOKEN}`;
const adminStates = new Map();
const examStates = new Map();
const quizAdminStates = new Map();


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

const COURSE_SECTIONS = [
  "START HERE – Student Guide",
  "01 Beginner English",
  "02 Elementary English",
  "03 Intermediate English",
  "04 Upper-Intermediate English",
  "05 Advanced English",
  "06 Complete Grammar",
  "07 Speaking & Listening",
  "08 Exercises & Exams",
  "SECTION 10 – COMPLETE ENGLISH READING COURSE"
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}

function channelPostUrl(messageId) {
  const channelId = String(CHANNEL).replace(/^-100/, "");
  return "https://t.me/c/" + channelId + "/" + messageId;
}

async function upsertChannelIndexMessage(key, text) {
  const oldId = await db.getChannelSetting(key);

  if (oldId) {
    const edited = await telegram("editMessageText", {
      chat_id: CHANNEL,
      message_id: Number(oldId),
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true
    });

    if (edited.ok || String(edited.description || "").includes("message is not modified")) {
      return Number(oldId);
    }
  }

  const created = await telegram("sendMessage", {
    chat_id: CHANNEL,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true
  });

  if (!created.ok) {
    throw new Error(created.description || "Index message lama samayn karin.");
  }

  await db.setChannelSetting(key, created.result.message_id);
  return created.result.message_id;
}

async function updateChannelCourseIndex() {
  const lessons = await db.getAllLessons();
  const sectionMessageIds = [];

  for (let i = 0; i < COURSE_SECTIONS.length; i++) {
    const section = COURSE_SECTIONS[i];

    const sectionLessons = lessons
      .filter(item =>
        item.section === section && item.channel_message_id
      )
      .sort((a, b) => Number(a.lesson_number) - Number(b.lesson_number));

    let message =
      "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n" +
      "━━━━━━━━━━━━━━━━━━\n" +
      "📚 <b>" + escapeHtml(section) + "</b>\n\n";

    if (!sectionLessons.length) {
      message += "📭 Casharrada qaybtan weli lama gelin.\n";
    } else {
      for (const lesson of sectionLessons) {
        const line =
          "🎬 <a href=\"" + channelPostUrl(lesson.channel_message_id) + "\">" +
          "Lesson " + escapeHtml(lesson.lesson_number) +
          " — " + escapeHtml(lesson.title_en) +
          "</a>\n" +
          "🇸🇴 " + escapeHtml(lesson.title_so) + "\n\n";

        if ((message + line).length > 3500) {
          message += "ℹ️ Casharro kale waxay ku jiraan Channel-ka iyo Course Bot-ka.\n";
          break;
        }

        message += line;
      }
    }

    message += "\n━━━━━━━━━━━━━━━━━━\n";
    message += "📌 Ku noqo Course Index-ka guud si aad u doorato qayb kale.";

    const id = await upsertChannelIndexMessage(
      "section_index_" + i,
      message
    );

    sectionMessageIds.push(id);
  }

  let main =
    "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "📚 <b>COURSE INDEX — TUSMADA KOORSADA</b>\n\n" +
    "Dooro qaybta aad rabto inaad barato:\n\n";

  for (let i = 0; i < COURSE_SECTIONS.length; i++) {
    main +=
      "📖 <a href=\"" + channelPostUrl(sectionMessageIds[i]) + "\">" +
      escapeHtml(COURSE_SECTIONS[i]) +
      "</a>\n";
  }

  main +=
    "\n━━━━━━━━━━━━━━━━━━\n" +
    "🎯 Casharrada iyo imtixaannada ka sii wad Course Bot-ka.\n" +
    "🌟 ENGLISH SOMALI ACADEMY";

  const mainId = await upsertChannelIndexMessage(
    "course_index_message_id",
    main
  );

  const pinned = await telegram("pinChatMessage", {
    chat_id: CHANNEL,
    message_id: mainId,
    disable_notification: true
  });

  if (!pinned.ok) {
    console.log("Course Index pin failed:", pinned.description);
  }
}

async function sendStudentInvite(id, link) {
  return send(id,
    "🎓 <b>ENGLISH SOMALI ACADEMY</b>\\n" +
    "━━━━━━━━━━━━━━━━━━\\n\\n" +
    "🎉 <b>HAMBALYO! SOO DHAWOW!</b>\\n\\n" +
    "Lacag-bixintaada waa la ansixiyey, xubinnimadaaduna waa firfircoon tahay.\\n\\n" +
    "📋 <b>XUBINNIMADAADA</b>\\n" +
    "📅 Muddada: <b>30 maalmood</b>\\n" +
    "🔐 Gelitaanka: Private Channel\\n\\n" +
    "🔗 <b>LINK-GA CHANNEL-KA</b>\\n" +
    link + "\\n\\n" +
    "━━━━━━━━━━━━━━━━━━\\n" +
    "📚 <b>WAXBARASHADAADA HALKAN AYAY KA BILAABANAYSAA!</b>\\n\\n" +
    "Riix badhanka hoose si aad u aragto dhammaan qaybaha koorsadaada.\\n" +
    "Guul ayaan kuu rajaynaynaa! 🌟",
    {
      reply_markup: {
        inline_keyboard: [
          [{
            text: "📚 BILOW KOORSADA",
            callback_data: "course_start"
          }]
        ]
      }
    }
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
            { text: "💳 Codsiyada Lacag-bixinta", callback_data: "adm_payments" }
          ],
          [
            { text: "📊 Tirakoob", callback_data: "adm_stats" }
          ],
          [
            { text: "🎓 Gudbi Arday Imtixaan", callback_data: "adm_exam_pass" }
          ],
          [
            { text: "📝 MAAMULKA IMTIXAANNADA", callback_data: "adm_quiz" }
          ],
          [
            { text: "📊 NATIIJOOYINKA IMTIXAANNADA", callback_data: "adm_exam_results" }
          ],
          [
            { text: "🔐 MAAMULKA FURITAANKA QAYBAHA", callback_data: "adm_section_access" }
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

async function handleQuizAdminMessage(chat, text) {
  const state = quizAdminStates.get(chat);

  if (!state) return;

  if (state.step === "question") {
    state.question = text;
    state.step = "option_a";
    return send(chat, "🅰️ Geli jawaabta A:");
  }

  if (state.step === "option_a") {
    state.options = [text];
    state.step = "option_b";
    return send(chat, "🅱️ Geli jawaabta B:");
  }

  if (state.step === "option_b") {
    state.options.push(text);
    state.step = "option_c";
    return send(chat, "©️ Geli jawaabta C:");
  }

  if (state.step === "option_c") {
    state.options.push(text);
    state.step = "option_d";
    return send(chat, "🅳 Geli jawaabta D:");
  }

  if (state.step === "option_d") {
    state.options.push(text);
    state.step = "correct";
    return send(chat,
      "✅ Geli xarafka jawaabta saxda ah: A, B, C ama D.");
  }    if (state.type === "reading") {
      const questions = await db.getReadingExamQuestions([state.lessonId]);

      if (questions.length >= 20) {
        quizAdminStates.delete(chat);
        return send(chat, "❌ Casharkan wuxuu hore u leeyahay 20 su'aalood.");
      }

      await db.addReadingExamQuestion(
        state.lessonId,
        state.question,
        ...state.options,
        answerIndex
      );

      quizAdminStates.delete(chat);

      const total = (
        await db.getReadingExamQuestions([state.lessonId])
      ).length;

      return send(chat,
        "✅ <b>SU'AASHA READING WAA LA KAYDIYAY!</b>\n\n" +
        "Casharka: " + escapeHTML(state.lessonTitle) +
        "\nSu'aalaha hadda jira: " + total + "/20"
      );
    }
const questions = await db.getExamQuestions(state.section);
  if (state.step === "correct") {
    const answer = text.toUpperCase();
    const answerIndex = ["A", "B", "C", "D"].indexOf(answer);

    if (answerIndex === -1) {
      return send(chat, "❌ Geli A, B, C ama D.");
    }

    const questions = await db.getExamQuestions(state.section);

    if (questions.length >= 20) {
      quizAdminStates.delete(chat);
      return send(chat, "❌ Qaybtan waxay hore u leedahay 20 su'aalood.");
    }

    await db.addExamQuestion(
      state.section,
      state.question,
      ...state.options,
      answerIndex
    );

    quizAdminStates.delete(chat);

    const total = (await db.getExamQuestions(state.section)).length;

    return send(chat,
      "✅ <b>SU'AASHA WAA LA KAYDIYAY!</b>\n\n" +
      "Qaybta: " + escapeHTML(state.section) +
      "\nSu'aalaha hadda jira: " + total + "/20"
    );
  }
}

async function handleAdminMessage(msg) {
  const chat = msg.chat.id;
  const text = (msg.text || "").trim();

  const quizState = quizAdminStates.get(chat);
  if (quizState && text && !text.startsWith("/")) {
    return handleQuizAdminMessage(chat, text);
  }

  if (text === "/admin") {
    return showAdminPanel(chat);
  }

  if (text === "/cancel") {
    adminStates.delete(chat);
    quizAdminStates.delete(chat);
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

  if (state === "section_access_students") {
    const ids = [...new Set(text.split(/[ ,\n]+/)
      .map(value => Number(value.trim()))
      .filter(id => Number.isSafeInteger(id) && id > 0))];

    if (!ids.length || ids.length !== text.split(/[ ,\n]+/)
        .filter(value => value.trim()).length) {
      return send(chat, "❌ ID-yada si sax ah u geli. Tusaale: 123456789, 987654321");
    }

    const studentRecords = await Promise.all(ids.map(id => db.getStudent(id)));
    const validStudents = ids.filter((id, index) => studentRecords[index]);

    if (validStudents.length !== ids.length) {
      const missing = ids.filter((id, index) => !studentRecords[index]);
      return send(chat,
        "❌ Ardaydan database-ka lagama helin: " + missing.join(", ") +
        "\nFadlan sax ID-yada oo mar kale isku day.");
    }

    adminStates.set(chat, {
      type: "section_access_section",
      studentIds: validStudents
    });

    const buttons = Object.entries(courseSections).map(([id, name]) => [{
      text: name,
      callback_data: "adm_sa_section_" + id
    }]);

    buttons.push([{ text: "⬅️ Admin Panel", callback_data: "adm_panel" }]);

    return send(chat,
      "✅ Ardayda waa la helay: " + validStudents.length +
      "\nID-yada: " + validStudents.join(", ") +
      "\n\nDooro qaybta aad rabto inaad maamusho:",
      { reply_markup: { inline_keyboard: buttons } }
    );
  }

  if (state === "exam_pass_student") {
    const id = Number(text);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return send(chat, "❌ Telegram ID sax ah geli.");
    }

    const student = await db.getStudent(id);
    if (!student) {
      return send(chat, "❌ Ardaygan database-ka lagama helin.");
    }

    const buttons = Object.entries(courseSections).map(([sectionId, name]) => [{
      text: "🎓 " + name,
      callback_data: "adm_exam_approve_" + id + "_" + sectionId
    }]);

    return send(chat,
      "🎓 <b>GUDDINTA ARDAYGA</b>\n\n" +
      "Arday ID: " + id +
      "\nMagac: " + escapeHTML(student.first_name || "Ma jiro") +
      "\n\nDooro qaybta aad u oggolaanayso inuu gudbo:",
      { reply_markup: { inline_keyboard: buttons } }
    );
  }

  if (state === "free") {
    const id = Number(text);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return send(chat, "❌ Telegram ID sax ah geli.");
    }

    const invite = await createInvite();
    if (!invite.ok) {
      return send(chat, "❌ Link lama samayn: " + invite.description);
    }

    const until = await db.setAccess(id, "", "", 3, "free");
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

    const old = await db.getStudent(id);
    const until = await db.setAccess(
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

    await db.revokeAccess(id);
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

    const student = await db.getStudent(id);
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
  const students = (await db.getStudents()).slice(0, 30);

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
  const students = await db.getStudents();
  const accessResults = await Promise.all(
    students.map(s => db.hasAccess(s.telegram_id))
  );

  const active = accessResults.filter(Boolean).length;
  const pending = await db.countPayments("pending");
  const approved = await db.countPayments("approved");

  return send(chat,
    "📊 <b>ACADEMY STATISTICS</b>\n\n" +
    "👥 Ardayda diiwaangashan: " + students.length +
    "\n✅ Xubnaha firfircoon: " + active +
    "\n⏳ Codsiyada sugaya: " + pending +
    "\n💰 Lacag-bixinnada la ansixiyey: " + approved
  );
}

const studentPreviewAdmins = new Set();

function getPreviewStudentId(adminId) {
  return -Math.abs(Number(adminId));
}

function previewCallback(data, previewStudentId = null) {
  return previewStudentId == null ? data : "preview_" + data;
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
  "8": "08 Exercises & Exams",
  "9": "SECTION 10 – COMPLETE ENGLISH READING COURSE"
};

function escapeHTML(value) {
  return String(value || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[c]);
}

async function canAccessSection(studentId, sectionId) {
  const id = Number(sectionId);

  if (!Number.isInteger(id) || id < 0 || id > 9) return false;

  const manualAccess = await db.getStudentSectionAccess(
    studentId, String(id)
  );

  if (manualAccess) {
    return Number(manualAccess.is_open) === 1;
  }

  if (id === 0) return true;

  const previousSection = courseSections[String(id - 1)];
  if (!previousSection) return false;

  const lessons = await db.getLessons(previousSection);
  if (!lessons.length) return false;

  const completionResults = await Promise.all(
    lessons.map(lesson =>
      db.isLessonCompleted(studentId, lesson.id)
    )
  );

  if (!completionResults.every(Boolean)) return false;

  const passed = await db.hasPassedSectionExam(
    studentId, previousSection
  );

  if (passed) return true;

  return await db.hasAdminExamApproval(studentId, previousSection);
}

async function isSectionCompleted(studentId, section) {
  const lessons = await db.getLessons(section);
  if (!lessons.length) return false;

  const completionResults = await Promise.all(
    lessons.map(lesson =>
      db.isLessonCompleted(studentId, lesson.id)
    )
  );

  if (!completionResults.every(Boolean)) return false;

  const passed = await db.hasPassedSectionExam(studentId, section);
  if (passed) return true;

  return await db.hasAdminExamApproval(studentId, section);
}

async function showCourseSections(chat, studentPreview = false, previewStudentId = null) {
  const studentId = previewStudentId == null ? Number(chat) : Number(previewStudentId);
  const entries = Object.entries(courseSections);
  const buttons = [];
  const completedMap = new Map();
  const accessMap = new Map();

  const descriptions = {
    "0": "Hagaha ardayga iyo sida koorsada loo isticmaalo.",
    "1": "Barashada English-ka heerka bilowga.",
    "2": "Kordhi erayada iyo xirfadahaaga English-ka.",
    "3": "Horumari fahamka iyo hadalka English-ka.",
    "4": "Gaadh heer sare oo English ah.",
    "5": "Xirfadaha English-ka heerka sare.",
    "6": "Baro naxwaha English-ka oo dhammaystiran.",
    "7": "Ku tababar hadalka iyo dhegeysiga.",
    "8": "Layliyo iyo imtixaannada koorsada.",
    "9": "Koorso dhammaystiran oo lagu horumarinayo akhriska English-ka."
  };

  const adminView = isAdmin(Number(chat)) && !studentPreview;

  for (const [id, name] of entries) {
    if (adminView) {
      buttons.push([{
        text: "📚 " + name,
        callback_data: previewCallback("course_sec_" + id, previewStudentId)
      }]);
      continue;
    }

    const manualAccess = await db.getStudentSectionAccess(studentId, id);
    const completed = await isSectionCompleted(studentId, name);
    const accessible = await canAccessSection(studentId, id);

    completedMap.set(id, completed);
    accessMap.set(id, accessible);

    let icon;
    let status;

    if (manualAccess) {
      if (Number(manualAccess.is_open) === 1) {
        icon = "🔓";
        status = "Maamulku wuu furay";
      } else {
        icon = "🔒";
        status = "Maamulku wuu xiray";
      }
    } else if (completed) {
      icon = "✅";
      status = "Waa la dhammaystiray";
    } else if (accessible) {
      icon = "🟢";
      status = "Hadda waad bilaabi kartaa";
    } else {
      icon = "🔒";
      status = "Weli way xiran tahay";
    }

    buttons.push([{
      text: icon + " " + name,
      callback_data: previewCallback("course_sec_" + id, previewStudentId)
    }]);
  }

  if (adminView) {
    return send(chat,
      "🔐 <b>ADMIN DASHBOARD</b>\n" +
      "━━━━━━━━━━━━━━━━━━\n\n" +
      "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n" +
      "Maamul qaybaha iyo casharrada koorsada.",
      { reply_markup: { inline_keyboard: buttons } }
    );
  }

  const completedSections =
    [...completedMap.values()].filter(Boolean).length;
  const totalSections = entries.length;
  const progress = Math.round(
    (completedSections / totalSections) * 100
  );

  const filled = Math.floor(progress / 10);
  const progressBar =
    "🟦".repeat(filled) + "⬜".repeat(10 - filled);

  const currentSection = entries.find(([id]) =>
    !completedMap.get(id) && accessMap.get(id)
  );

  let sectionDetails = "";

  for (const [id, name] of entries) {
    const manualAccess = await db.getStudentSectionAccess(studentId, id);
    const completed = completedMap.get(id);
    const accessible = accessMap.get(id);

    let icon;
    let status;

    if (manualAccess) {
      icon = Number(manualAccess.is_open) === 1 ? "🔓" : "🔒";
      status = Number(manualAccess.is_open) === 1
        ? "Maamulku wuu furay"
        : "Maamulku wuu xiray";
    } else if (completed) {
      icon = "✅";
      status = "Waa la dhammaystiray";
    } else if (accessible) {
      icon = "🟢";
      status = "Hadda waad bilaabi kartaa";
    } else {
      icon = "🔒";
      status = "Weli way xiran tahay";
    }

    sectionDetails +=
      icon + " <b>" + escapeHTML(name) + "</b>\n" +
      "<i>" + escapeHTML(descriptions[id] || "") + "</i>\n" +
      "<i>" + status + "</i>\n\n";
  }

  const dashboard =
    "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "🌟 <b>KU SOO DHAWOOW KOORSADAADA!</b>\n" +
    "Safarkaaga barashada English-ka halkan ayuu ka bilaabmaa.\n\n" +
    "📊 <b>HORUMARKAAGA</b>\n" +
    "🏆 Qaybaha la dhammaystiray: " +
    completedSections + " / " + totalSections + "\n" +
    progressBar + " " + progress + "%\n\n" +
    (currentSection
      ? "📍 <b>QAYBTAADA HADDAN</b>\n" +
        escapeHTML(currentSection[1]) + "\n\n"
      : "🎉 <b>HAMBALYO! DHAMMAAN QAYBAHA WAAD DHAMMAYSAY.</b>\n\n") +
    "━━━━━━━━━━━━━━━━━━\n" +
    "📚 <b>DHAMMAAN QAYBAHA KOORSADA</b>\n\n" +
    sectionDetails +
    "👇 <b>Taabo qaybta aad rabto.</b>\n" +
    "Qaybaha 🔒 xiran waxay furmayaan marka aad dhammaystirto qaybta kaa horraysa.";

  return send(chat, dashboard, {
    reply_markup: { inline_keyboard: buttons }
  });
}

async function showSectionLessons(chat, sectionId, previewStudentId = null) {
  const section = courseSections[sectionId];
  if (!section) return send(chat, "❌ Qaybtan lama helin.");

  const studentId = previewStudentId == null ? Number(chat) : Number(previewStudentId);

  if (!isAdmin(studentId) && !(await canAccessSection(studentId, sectionId))) {
    return send(chat,
      "🔒 <b>QAYBTAN WELI MA GAARIN</b>\n\n" +
      "Weli ma aadan gaarin qaybtan. Fadlan marka hore dhammee casharrada iyo imtixaanka qaybta kaa horraysa. Markaas qaybta xigta ayaa kuu furmaysa.\n\n" +
      "📚 Guul ayaan kuu rajaynaynaa!"
    );
  }

  const lessons = await db.getLessons(section);

  if (!lessons.length) {
    return send(chat,
      "📚 " + escapeHTML(section) +
      "\n\nCasharro weli laguma darin qaybtan."
    );
  }

  const completionResults = await Promise.all(
    lessons.map(lesson => db.isLessonCompleted(studentId, lesson.id))
  );

  const completedMap = new Map(
    lessons.map((lesson, index) => [
      Number(lesson.id),
      completionResults[index]
    ])
  );

  const completedCount = completionResults.filter(Boolean).length;
  const remainingCount = lessons.length - completedCount;
  const examStatus = await getSectionExamStatus(studentId, section);

  const buttons = lessons.map(lesson => {
    const completed = completedMap.get(Number(lesson.id));

    return [{
      text: (completed ? "✅ " : "▶️ ") +
        "Lesson " + lesson.lesson_number + " – " + lesson.title_en,
      callback_data: "course_lesson_" + lesson.id
    }];
  });

  if (isAdmin(studentId) || examStatus.ready) {
    buttons.push([{
      text: "📝 QAAD IMTIXAANKA",
      callback_data: "exam_start_" + sectionId
    }]);
  }

  buttons.push([{
    text: "⬅️ Qaybaha koorsada",
    callback_data: "course_back"
  }]);

  return send(chat,
    "🎓 <b>" + escapeHTML(section) + "</b>\n\n" +
    "📊 <b>HORUMARKAAGA</b>\n" +
    "✅ Casharrada la dhammaystay: " + completedCount + "/" + lessons.length + "\n" +
    "📚 Casharrada kuu harsan: " + remainingCount + "\n\n" +
    (examStatus.ready
      ? "🎉 Waxaad diyaar u tahay imtixaanka qaybtaan!"
      : "📖 Sii wad casharrada si aad imtixaanka u furato.") +
    "\n\nDooro casharka aad rabto:",
    { reply_markup: { inline_keyboard: buttons } }
  );
}

async function sendCourseLesson(chat, lessonId, previewStudentId = null) {
  const allLessons = await db.getAllLessons();
  const lesson = allLessons.find(
    item => Number(item.id) === Number(lessonId)
  );

  if (!lesson) return send(chat, "❌ Casharkan lama helin.");

  const studentId = previewStudentId == null ? Number(chat) : Number(previewStudentId);

  if (!isAdmin(studentId)) {
    const sectionEntry = Object.entries(courseSections)
      .find(([id, name]) => name === lesson.section);

    if (
      !sectionEntry ||
      !(await canAccessSection(studentId, sectionEntry[0]))
    ) {
      return send(chat, "🔒 Qaybtan weli kuu ma furna.");
    }

    const sectionLessons = await db.getLessons(lesson.section);

    const earlierLessons = sectionLessons.filter(
      item => Number(item.lesson_number) < Number(lesson.lesson_number)
    );

    const completionResults = await Promise.all(
      earlierLessons.map(item =>
        db.isLessonCompleted(studentId, item.id)
      )
    );

    const unfinishedIndex = completionResults.findIndex(
      completed => !completed
    );

    if (unfinishedIndex !== -1) {
      const unfinished = earlierLessons[unfinishedIndex];

      return send(chat,
        "🔒 <b>Casharrada waa inaad u raacdaa kala horreyntooda.</b>\n\n" +
        "Marka hore dhammee Lesson " + unfinished.lesson_number + "."
      );
    }
  }

  if (lesson.lesson_type === "text") {
    if (!lesson.content_text) {
      return send(chat, "❌ Qoraalka casharkan lama helin.");
    }

    await send(chat,
      "🎓 <b>LESSON " + lesson.lesson_number + "</b>\n" +
      "🇬🇧 " + escapeHTML(lesson.title_en) + "\n" +
      "🇸🇴 " + escapeHTML(lesson.title_so) + "\n\n" +
      escapeHTML(lesson.content_text)
    );
  } else {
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
  }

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
    "Markaad dhammayso casharka riix badhanka hoose.",
    {
      reply_markup: {
        inline_keyboard: [
          [{
            text: "✅ CASHARKAAN WAA DHAMMAAD",
            callback_data: "complete_lesson_" + lesson.id
          }],
          [{
            text: "⬅️ KU NOQO CASHARRADA QAYBTAN",
            callback_data: "course_section_back_" +
              Object.keys(courseSections).find(
                id => courseSections[id] === lesson.section
              )
          }],
          [{
            text: "🎓 KU NOQO QAYBAHA KOORSADA",
            callback_data: "course_back"
          }]
        ]
      }
    }
  );
}

async function getSectionExamStatus(studentId, section) {
  const lessons = await db.getLessons(section);

  if (!lessons.length) {
    return { ready: false, remaining: 0 };
  }

  const completionResults = await Promise.all(
    lessons.map(lesson =>
      db.isLessonCompleted(studentId, lesson.id)
    )
  );

  const remaining = completionResults.filter(
    completed => !completed
  ).length;

  return {
    ready: remaining === 0,
    remaining
  };
}

async function handle(update) {
  // JOIN REQUESTS
  if (update.chat_join_request) {
    const request = update.chat_join_request;
    const id = request.from.id;

    if (String(request.chat.id) !== String(CHANNEL)) return;

    if (await db.hasAccess(id)) {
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

    // ADMIN STUDENT PREVIEW
    if (msg.text === "/studentpreview" && isAdmin(user.id)) {
      studentPreviewAdmins.add(Number(user.id));
      return showCourseSections(chat, true, getPreviewStudentId(user.id));
    }

    if (msg.text === "/stoppreview" && isAdmin(user.id)) {
      studentPreviewAdmins.delete(Number(user.id));
      return send(chat,
        "✅ Student Preview waa la joojiyey. Waxaad ku soo noqotay maamulka."
      );
    }

    // STUDENT COURSES
    if (msg.text === "/courses") {
      if (!(await db.hasAccess(user.id)) && !isAdmin(user.id)) {
        return send(chat, "❌ Koorsada waxaa geli kara ardayda xubinnimadoodu firfircoon tahay.");
      }
      return studentPreviewAdmins.has(Number(user.id))
        ? showCourseSections(chat, true, getPreviewStudentId(user.id))
        : showCourseSections(chat);
    }

    // ADMIN
    if (isAdmin(user.id)) {
      const lessonHandled = await handleLessonAdmin(
  msg, db, send, adminStates,
  async (lesson) => {
    if (!CHANNEL) throw new Error("CHANNEL_ID lama dejin.");

    const caption =
      "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n\n" +
      "📚 <b>" + lesson.section + "</b>\n" +
      "🎬 <b>Lesson " + lesson.lesson_number + "</b>\n" +
      "🇬🇧 " + lesson.title_en + "\n" +
      "🇸🇴 " + lesson.title_so + "\n\n" +
      "#EnglishSomaliAcademy";

    const result = lesson.lesson_type === "text"
      ? await telegram("sendMessage", {
          chat_id: CHANNEL,
          text:
            "🎓 ENGLISH SOMALI ACADEMY\n\n" +
            "📚 " + lesson.section + "\n" +
            "📖 Lesson " + lesson.lesson_number + "\n" +
            "🇬🇧 " + lesson.title_en + "\n" +
            "🇸🇴 " + lesson.title_so + "\n\n" +
            (lesson.content_text || "") +
            "\n\n#EnglishSomaliAcademy"
        })
      : await telegram("sendVideo", {
          chat_id: CHANNEL,
          video: lesson.video_file_id,
          caption,
          parse_mode: "HTML"
        });

    if (!result.ok) {
      throw new Error(result.description || "Channel video publish failed");
    }

    try {
      await db.saveLessonChannelMessage(
        lesson.section,
        lesson.lesson_number,
        result.result.message_id
      );

      await updateChannelCourseIndex();
    } catch (indexError) {
      console.log("Course Index update failed:", indexError.message);
    }

    return result;
  },
  async (lesson) => {
    if (!CHANNEL) throw new Error("CHANNEL_ID lama dejin.");
    if (!lesson.channel_message_id) {
      throw new Error("Casharkan ma laha fariin hore oo Channel-ka ah.");
    }

    const isText = lesson.lesson_type === "text";

    const message = isText
      ? await telegram("editMessageText", {
          chat_id: CHANNEL,
          message_id: Number(lesson.channel_message_id),
          text:
            "🎓 ENGLISH SOMALI ACADEMY\n\n" +
            "📚 " + lesson.section + "\n" +
            "📖 Lesson " + lesson.lesson_number + "\n" +
            "🇬🇧 " + lesson.title_en + "\n" +
            "🇸🇴 " + lesson.title_so + "\n\n" +
            (lesson.content_text || "") +
            "\n\n#EnglishSomaliAcademy"
        })
      : await telegram("editMessageCaption", {
          chat_id: CHANNEL,
          message_id: Number(lesson.channel_message_id),
          caption:
            "🎓 <b>ENGLISH SOMALI ACADEMY</b>\n\n" +
            "📚 <b>" + lesson.section + "</b>\n" +
            "🎬 <b>Lesson " + lesson.lesson_number + "</b>\n" +
            "🇬🇧 " + lesson.title_en + "\n" +
            "🇸🇴 " + lesson.title_so + "\n\n" +
            "#EnglishSomaliAcademy",
          parse_mode: "HTML"
        });

    if (!message.ok &&
        !String(message.description || "").includes("message is not modified")) {
      throw new Error(message.description || "Channel update failed.");
    }

    await updateChannelCourseIndex();
    return message;
  }
);
      if (lessonHandled) return;
      return handleAdminMessage(msg);
    }

    // STUDENT STATUS
    if (msg.text === "/status") {
      const student = await db.getStudent(user.id);

      if (!(await db.hasAccess(user.id))) {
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
      if (!(await db.hasAccess(user.id))) {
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
      const pending = await db.hasPendingPayment(user.id);

      if (!pending) {
        await db.savePayment(user.id, 3);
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
    const rawData = q.data;
    const isPreviewCallback = rawData.startsWith("preview_");
    const previewActive =
      isPreviewCallback && studentPreviewAdmins.has(Number(q.from.id));

    if (isPreviewCallback && !previewActive) {
      await telegram("answerCallbackQuery", {
        callback_query_id: q.id,
        text: "Preview-ga waa la joojiyey. Dib u bilow /studentpreview.",
        show_alert: true
      });
      return;
    }

    const data = isPreviewCallback ? rawData.slice(8) : rawData;
    const previewId = previewActive ? getPreviewStudentId(q.from.id) : null;
    const effectiveStudentId = previewActive
      ? previewId
      : Number(q.from.id);

    await telegram("answerCallbackQuery", {
      callback_query_id: q.id
    });
if (data === "course_start") {
  if (!(await db.hasAccess(q.from.id)) && !isAdmin(q.from.id)) {
    return send(chat, "❌ Xubinnimadaadu ma shaqaynayso.");
  }

  return previewActive
    ? showCourseSections(chat, true, previewId)
    : showCourseSections(chat);
}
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
// COMPLETE STUDENT LESSON
if (data.startsWith("complete_lesson_")) {
  const studentId = effectiveStudentId;
  const lessonId = Number(data.replace("complete_lesson_", ""));

  if (!previewActive && !(await db.hasAccess(studentId)) && !isAdmin(studentId)) {
    return send(chat, "❌ Xubinnimadaadu ma shaqaynayso.");
  }

  const allLessons = await db.getAllLessons();
  const lesson = allLessons.find(
    item => Number(item.id) === lessonId
  );

  if (!lesson) {
    return send(chat, "❌ Casharkan lama helin.");
  }

  if (!isAdmin(studentId)) {
    const sectionEntry = Object.entries(courseSections)
      .find(([id, name]) => name === lesson.section);

    if (!sectionEntry || !(await canAccessSection(studentId, sectionEntry[0]))) {
      return send(chat, "🔒 Qaybtan weli kuu ma furna.");
    }

    const earlierLessons = (await db.getLessons(lesson.section))
      .filter(item => Number(item.lesson_number) < Number(lesson.lesson_number));

    const earlierResults = await Promise.all(
      earlierLessons.map(item => db.isLessonCompleted(studentId, item.id))
    );
    const unfinishedIndex = earlierResults.findIndex(completed => !completed);
    const unfinished = unfinishedIndex >= 0
      ? earlierLessons[unfinishedIndex]
      : null;

    if (unfinished) {
      return send(chat,
        "🔒 Marka hore dhammee Lesson " + unfinished.lesson_number + "."
      );
    }
  }

  await db.completeLesson(studentId, lessonId);

  const status = await getSectionExamStatus(studentId, lesson.section);

  const sectionId = Object.keys(courseSections)
    .find(id => courseSections[id] === lesson.section);

  const backButtons = [
    [{
      text: "⬅️ KU NOQO CASHARRADA QAYBTAN",
      callback_data: "course_section_back_" + sectionId
    }],
    [{
      text: "🎓 KU NOQO QAYBAHA KOORSADA",
      callback_data: "course_back"
    }]
  ];

  if (status.ready) {
    return send(chat,
      "🎉 <b>HAMBALYO!</b>\n\n" +
      "✅ Dhammaan casharrada qaybtan waad dhammaysay.\n\n" +
      "📝 Hadda waxaad geli kartaa imtixaanka qaybta:\n" +
      escapeHTML(lesson.section),
      {
        reply_markup: {
          inline_keyboard: [
            [{
              text: "📝 QAAD IMTIXAANKA",
              callback_data: "exam_start_" + sectionId
            }],
            ...backButtons
          ]
        }
      }
    );
  }

  return send(chat,
    "🎉 <b>HAMBALYO!</b>\n\n" +
    "Waxaad dhammaysay Lesson " + lesson.lesson_number + ".\n\n" +
    "✅ Horumarkaaga waa la kaydiyey.\n" +
    "📚 Casharrada harsan: " + status.remaining,
    {
      reply_markup: {
        inline_keyboard: backButtons
      }
    }
  );
}

    // STUDENT COURSE BUTTONS
    if (data.startsWith("course_sec_") ||
        data.startsWith("course_lesson_") ||
        data.startsWith("course_section_back_") ||
        data === "course_back") {

      if (!(await db.hasAccess(q.from.id)) && !isAdmin(q.from.id)) {
        return send(chat, "❌ Xubinnimadaadu ma shaqaynayso. Fadlan la xiriir maamulka.");
      }

      if (data === "course_back") {
        return showCourseSections(chat, previewActive, previewId);
      }

      if (data.startsWith("course_section_back_")) {
        const sectionId = data.replace("course_section_back_", "");
        return showSectionLessons(chat, sectionId, previewId);
      }

      if (data.startsWith("course_sec_")) {
        return showSectionLessons(chat, data.replace("course_sec_", ""), previewId);
      }

      if (data.startsWith("course_lesson_")) {
        const lessonId = Number(data.replace("course_lesson_", ""));
        return sendCourseLesson(chat, lessonId, previewId);
      }
    }

    if (data === "adm_section_access") {
      if (!isAdmin(q.from.id)) return;

      return adminInput(chat, "section_access_students",
        "🔐 <b>MAAMULKA FURITAANKA QAYBAHA</b>\n\n" +
        "Geli Telegram ID-ga hal ama dhowr arday.\n" +
        "Haddii ay badan yihiin, comma ku kala saar.\n\n" +
        "Tusaale: 123456789, 987654321");
    }

    if (data.startsWith("adm_sa_action_")) {
      if (!isAdmin(q.from.id)) return;

      const selected = adminStates.get(chat);
      if (!selected || selected.type !== "section_access_section" ||
          !selected.sectionId || !Array.isArray(selected.studentIds)) {
        return send(chat, "❌ Hawshii way dhacday. Dib uga bilow Admin Panel.");
      }

      const action = data.replace("adm_sa_action_", "");

      if (!["open", "lock", "auto"].includes(action)) {
        return send(chat, "❌ Doorasho khaldan.");
      }

      for (const studentId of selected.studentIds) {
        if (action === "auto") {
          await db.clearStudentSectionAccess(studentId, selected.sectionId);
        } else {
          await db.setStudentSectionAccess(
            studentId,
            selected.sectionId,
            action === "open",
            q.from.id
          );
        }
      }

      adminStates.delete(chat);

      const status = action === "open" ? "🔓 WAA LA FURAY" :
        action === "lock" ? "🔒 WAA LA QUFULAY" :
        "🔄 AUTOMATIC AYA LAGU CELIYAY";

      return send(chat,
        "✅ <b>Hawsha waa la dhammeeyey!</b>\n\n" +
        "Qaybta: " + escapeHTML(courseSections[selected.sectionId]) +
        "\nXaaladda: " + status +
        "\nArdayda la beddelay: " + selected.studentIds.length +
        "\nID-yada: " + selected.studentIds.join(", ")
      );
    }

    if (data.startsWith("adm_sa_section_")) {
      if (!isAdmin(q.from.id)) return;

      const sectionId = data.replace("adm_sa_section_", "");
      if (!Object.prototype.hasOwnProperty.call(courseSections, sectionId)) {
        return send(chat, "❌ Qaybtan lama helin.");
      }

      const selected = adminStates.get(chat);
      if (!selected || selected.type !== "section_access_section") {
        return send(chat, "❌ Xogtii ardayda way dhacday. Dib uga bilow Admin Panel.");
      }

      selected.sectionId = sectionId;
      adminStates.set(chat, selected);

      return send(chat,
        "📚 Qaybta: " + escapeHTML(courseSections[sectionId]) +
        "\n👥 Ardayda: " + selected.studentIds.length +
        "\n\nDooro xaaladda aad rabto:",
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔓 FUR QAYBTA", callback_data: "adm_sa_action_open" }],
              [{ text: "🔒 QUFUL QAYBTA", callback_data: "adm_sa_action_lock" }],
              [{ text: "🔄 AUTOMATIC", callback_data: "adm_sa_action_auto" }],
              [{ text: "⬅️ Admin Panel", callback_data: "adm_panel" }]
            ]
          }
        }
      );
    }

    if (data === "adm_exam_pass") {
      if (!isAdmin(q.from.id)) return;
      return adminInput(chat, "exam_pass_student",
        "🎓 GUDDINTA IMTIXAANKA\n\nGeli Telegram ID-ga ardayga aad rabto inaad gudbiso.");
    }

    if (data === "adm_quiz") {
      if (!isAdmin(q.from.id)) return;

      const buttons = Object.entries(courseSections).map(([id, name]) => [{
        text: "📝 " + name,
        callback_data: "adm_quiz_section_" + id
      }]);

      buttons.push([
        { text: "⬅️ Admin Panel", callback_data: "adm_panel" }
      ]);

      return send(chat,
        "📝 <b>MAAMULKA IMTIXAANNADA</b>\n\nDooro qaybta aad rabto inaad maamusho:",
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data === "adm_exam_results") {
      if (!isAdmin(q.from.id)) return;

      const results = await db.getAllSectionExamResults();

      if (!results.length) {
        return send(chat,
          "📊 <b>NATIIJOOYINKA IMTIXAANNADA</b>\\n\\n" +
          "Weli arday ma gelin imtixaan."
        );
      }

      const lines = results.map((r, i) => {
        const name = escapeHTML(r.first_name || "Arday");
        const username = r.username
          ? " (@" + escapeHTML(r.username) + ")"
          : "";
        const status = Number(r.passed) === 1
          ? "✅ Gudbay"
          : "❌ Dhacay";
        const timestamp = Number(r.completed_at);
        const date = timestamp
          ? new Date(timestamp < 1000000000000
              ? timestamp * 1000 : timestamp
            ).toLocaleString("en-GB", { timeZone: "Africa/Mogadishu" })
          : "—";

        return (i + 1) + ". 👤 <b>" + name + "</b>" + username +
          "\\n🆔 ID: <code>" + r.telegram_id + "</code>" +
          "\\n📚 Qaybta: " + escapeHTML(r.section) +
          "\\n🎯 Dhibcaha: <b>" + r.score + "/100</b>" +
          "\\n📌 Natiijada: " + status +
          "\\n📅 Taariikhda: " + date;
      });

      let message = "📊 <b>NATIIJOOYINKA IMTIXAANNADA</b>\\n\\n";
      for (const line of lines) {
        if ((message + line + "\\n\\n").length > 3500) {
          await send(chat, message);
          message = "";
        }
        message += line + "\\n\\n";
      }

      if (message) await send(chat, message);
      return;
    }

    if (data === "adm_panel") {
      if (!isAdmin(q.from.id)) return;
      return showAdminPanel(chat);
    }

    // STUDENT EXAM: START
    if (data.startsWith("exam_start_")) {
      const studentId = q.from.id;
      const sectionId = data.replace("exam_start_", "");
      const section = courseSections[sectionId];

      if (!section) return send(chat, "❌ Qaybtan lama helin.");

      if (!(await db.hasAccess(studentId)) && !isAdmin(studentId)) {
        return send(chat, "❌ Xubinnimadaadu ma shaqaynayso.");
      }

      if (!isAdmin(studentId) && !(await canAccessSection(studentId, sectionId))) {
        return send(chat, "🔒 Weli ma aadan furin qaybtan.");
      }

      if (!isAdmin(studentId)) {
        const status = await getSectionExamStatus(studentId, section);

        if (!status.ready) {
          return send(chat,
            "❌ Weli ma dhamaystirin dhammaan casharrada qaybtan.\n" +
            "Casharrada kuu haray: " + status.remaining
          );
        }
      }

      const questions = await db.getExamQuestions(section);

      if (questions.length !== 20) {
        return send(chat,
          "❌ Imtixaankan weli diyaar ma aha.\n" +
          "Waxaa ku jira " + questions.length + "/20 su'aalood.\n" +
          "Fadlan la xiriir maamulka."
        );
      }

      await db.startExam(studentId, section);

      const question = questions[0];
      const options = [
        question.option_a,
        question.option_b,
        question.option_c,
        question.option_d
      ];

      const keyboard = options.map((option, i) => [{
        text: String.fromCharCode(65 + i) + ". " + option,
        callback_data: "exam_answer_0_" + i
      }]);

      return send(chat,
        "📝 <b>IMTIXAANKA: " + escapeHTML(section) + "</b>\n\n" +
        "Su'aasha 1/20\n\n" + escapeHTML(question.question) +
        "\n\nDhibcaha guud: 100\nSu'aal kasta: 5 dhibcood",
        { reply_markup: { inline_keyboard: keyboard } }
      );
    }

    // STUDENT EXAM: ANSWERS
    if (data.startsWith("exam_answer_")) {
      const match = data.match(/^exam_answer_(\d+)_(\d)$/);

      if (!match) return;

      const studentId = q.from.id;
      const questionIndex = Number(match[1]);
      const choice = Number(match[2]);
      const session = await db.getExamSession(studentId);

      if (!session) {
        return send(chat, "❌ Ma lihid imtixaan socda. Dib u bilow imtixaanka.");
      }

      if (session.question_index !== questionIndex) {
        return send(chat, "⚠️ Jawaabtan hore ayaa loo qabtay ama waqtigeedii wuu dhammaaday.");
      }

      if (choice < 0 || choice > 3) return;

      const questions = await db.getExamQuestions(session.section);

      if (questions.length !== 20 || questionIndex >= 20) {
        await db.endExam(studentId);
        return send(chat, "❌ Imtixaanka lama sii wadi karo. Fadlan la xiriir maamulka.");
      }

      const question = questions[questionIndex];
      const correct = Number(question.correct_answer) === choice;
      const score = session.score + (correct ? 5 : 0);
      const nextIndex = questionIndex + 1;

      if (nextIndex === 20) {
        if (!isAdmin(studentId)) {
          await db.saveSectionExam(studentId, session.section, score);
        }
        await db.endExam(studentId);

        const sectionId = Object.keys(courseSections).find(
          id => courseSections[id] === session.section
        );

        if (score > 50) {
          return send(chat,
            "🎉 <b>WAAD GUDBTAY!</b>\n\n" +
            "Qaybta: " + escapeHTML(session.section) + "\n" +
            "Dhibcahaaga: <b>" + score + "/100</b>\n\n" +
            "Waxaad xaq u leedahay qaybta xigta.",
            { reply_markup: { inline_keyboard: [[
              { text: "📚 Eeg qaybaha koorsada", callback_data: previewCallback("course_back", previewId) }
            ]] } }
          );
        }

        return send(chat,
          "❌ <b>IMTIXAANKA WAAD KU DHACDAY</b>\n\n" +
          "Qaybta: " + escapeHTML(session.section) + "\n" +
          "Dhibcahaaga: <b>" + score + "/100</b>\n\n" +
          "Waxaad u baahan tahay ugu yaraan 51 dhibcood. Waad ku celin kartaa imtixaanka.",
          { reply_markup: { inline_keyboard: [[
            { text: "🔄 Mar kale isku day", callback_data: previewCallback("exam_start_" + sectionId, previewId) }
          ]] } }
        );
      }

      await db.updateExamSession(studentId, nextIndex, score);

      const nextQuestion = questions[nextIndex];
      const options = [
        nextQuestion.option_a,
        nextQuestion.option_b,
        nextQuestion.option_c,
        nextQuestion.option_d
      ];

      const keyboard = options.map((option, i) => [{
        text: String.fromCharCode(65 + i) + ". " + option,
        callback_data: previewCallback("exam_answer_" + nextIndex + "_" + i, previewId)
      }]);

      return send(chat,
        (correct ? "✅ Jawaabtaadu waa sax!\n\n" : "❌ Jawaabtaadu waa khalad.\n\n") +
        "📝 <b>Su'aasha " + (nextIndex + 1) + "/20</b>\n\n" +
        escapeHTML(nextQuestion.question),
        { reply_markup: { inline_keyboard: keyboard } }
      );
    }

    // ADMIN ONLY
    if (!isAdmin(q.from.id)) return;
    if (data.startsWith("adm_reading_lesson_")) {
      if (!isAdmin(q.from.id)) return;

      const lessonId = Number(data.replace("adm_reading_lesson_", ""));
      const lessons = await db.getLessons(courseSections["9"]);
      const lesson = lessons.find(l => Number(l.id) === lessonId);

      if (!lesson) return send(chat, "❌ Casharkan lama helin.");

      const questions = await db.getReadingExamQuestions([lessonId]);
      const buttons = [];

      if (questions.length < 20) {
        buttons.push([{
          text: "➕ Ku dar Su'aal",
          callback_data: "adm_reading_add_" + lessonId
        }]);
      }

      questions.forEach((question, index) => {
        buttons.push([{
          text: "❌ Tirtir Su'aasha " + (index + 1),
          callback_data: "adm_reading_delete_" + lessonId + "_" + question.id
        }]);
      });

      buttons.push([{
        text: "⬅️ Dib ugu noqo Casharrada",
        callback_data: "adm_quiz_section_9"
      }]);

      return send(chat,
        "📖 <b>MAAMULKA READING</b>\n\n" +
        "Casharka: " + escapeHTML(lesson.title_en) +
        "\nSu'aalaha: " + questions.length + "/20",
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data.startsWith("adm_reading_add_")) {
      if (!isAdmin(q.from.id)) return;

      const lessonId = Number(data.replace("adm_reading_add_", ""));
      const lessons = await db.getLessons(courseSections["9"]);
      const lesson = lessons.find(l => Number(l.id) === lessonId);

      if (!lesson) return send(chat, "❌ Casharkan lama helin.");

      const questions = await db.getReadingExamQuestions([lessonId]);

      if (questions.length >= 20) {
        return send(chat, "❌ Casharkan wuxuu hore u leeyahay 20 su'aalood.");
      }

      quizAdminStates.set(chat, {
        type: "reading",
        lessonId,
        lessonTitle: lesson.title_en,
        section: courseSections["9"],
        step: "question",
        question: "",
        options: []
      });

      return send(chat, "✍️ Geli su'aasha Reading-ka:");
    }

    if (data.startsWith("adm_reading_delete_")) {
      if (!isAdmin(q.from.id)) return;

      const match = data.match(/^adm_reading_delete_(\\d+)_(\\d+)$/);
      if (!match) return;

      const lessonId = Number(match[1]);
      const questionId = Number(match[2]);

      const lessons = await db.getLessons(courseSections["9"]);
      if (!lessons.some(l => Number(l.id) === lessonId)) {
        return send(chat, "❌ Casharkan lama helin.");
      }

      const questions = await db.getReadingExamQuestions([lessonId]);
      if (!questions.some(item => Number(item.id) === questionId)) {
        return send(chat, "❌ Su'aashan lama helin.");
      }

      await db.deleteReadingExamQuestion(questionId);

      const lesson = lessons.find(l => Number(l.id) === lessonId);
      const updated = await db.getReadingExamQuestions([lessonId]);
      const buttons = [];

      if (updated.length < 20) {
        buttons.push([{
          text: "➕ Ku dar Su'aal",
          callback_data: "adm_reading_add_" + lessonId
        }]);
      }

      updated.forEach((item, index) => {
        buttons.push([{
          text: "❌ Tirtir Su'aasha " + (index + 1),
          callback_data: "adm_reading_delete_" + lessonId + "_" + item.id
        }]);
      });

      buttons.push([{
        text: "⬅️ Dib ugu noqo Casharrada",
        callback_data: "adm_quiz_section_9"
      }]);

      return send(chat,
        "✅ Su'aasha waa la tirtiray.\n\n" +
        "Casharka: " + escapeHTML(lesson.title_en) +
        "\nSu'aalaha: " + updated.length + "/20",
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data.startsWith("adm_quiz_add_")) {
      const sectionId = data.replace("adm_quiz_add_", "");
      const section = courseSections[sectionId];

      if (!section) return send(chat, "❌ Qaybtan lama helin.");

      const questions = await db.getExamQuestions(section);

      if (questions.length >= 20) {
        return send(chat, "❌ Qaybtan waxay hore u leedahay 20 su'aalood.");
      }

      quizAdminStates.set(chat, {
        section,
        step: "question",
        question: "",
        options: []
      });

      return send(chat,
        "➕ <b>KU DAR SU'AAL CUSUB</b>\n\n" +
        "Qaybta: " + escapeHTML(section) +
        "\nSu'aalaha hadda jira: " + questions.length + "/20" +
        "\n\nGeli su'aasha koowaad.\n/cancel si aad uga noqoto."
      );
    }

    if (data.startsWith("adm_quiz_section_")) {
      const sectionId = data.replace("adm_quiz_section_", "");

      if (sectionId === "9") {
        const lessons = await db.getLessons(courseSections["9"]);

        if (!lessons.length) {
          return send(chat, "❌ Weli casharro Reading ah lama gelin.");
        }

        const buttons = lessons.map(lesson => [{
          text: "📖 " + lesson.title_en,
          callback_data: "adm_reading_lesson_" + lesson.id
        }]);

        buttons.push([{
          text: "⬅️ Dib ugu noqo qaybaha",
          callback_data: "adm_quiz"
        }]);

        return send(chat,
          "📖 <b>MAAMULKA READING COURSE</b>\n\nDooro casharka aad rabto inaad maamusho:",
          { reply_markup: { inline_keyboard: buttons } }
        );
      }  const section = courseSections[sectionId];

      if (!section) return send(chat, "❌ Qaybtan lama helin.");

      const questions = await db.getExamQuestions(section);
      const buttons = [];

      if (questions.length < 20) {
        buttons.push([{
          text: "➕ KU DAR SU'AAL",
          callback_data: "adm_quiz_add_" + sectionId
        }]);
      }

      questions.forEach((question, index) => {
        buttons.push([{
          text: "🗑️ Tirtir Q" + (index + 1) + " (ID: " + question.id + ")",
          callback_data: "adm_quiz_delete_" + sectionId + "_" + question.id
        }]);
      });

      buttons.push([
        { text: "⬅️ Dib ugu noqo qaybaha", callback_data: "adm_quiz" }
      ]);

      const questionList = questions.map((question, index) =>
        (index + 1) + ". " + escapeHTML(question.question)
      ).join("\n\n");

      return send(chat,
        "📝 <b>" + section + "</b>\n\n" +
        "Su'aalaha la geliyey: <b>" + questions.length + "/20</b>\n\n" +
        (questions.length ? "<b>Liiska su'aalaha:</b>\n\n" + questionList : "Weli su'aalo laguma darin."),
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data.startsWith("adm_quiz_delete_")) {
      const match = data.match(/^adm_quiz_delete_(\d)_(\d+)$/);
      if (!match) return send(chat, "❌ Aqoonsiga su'aasha ma saxna.");

      const sectionId = match[1];
      const questionId = Number(match[2]);
      const section = courseSections[sectionId];

      if (!section) return send(chat, "❌ Qaybtan lama helin.");

      await db.deleteExamQuestion(questionId);

      const questions = await db.getExamQuestions(section);
      const buttons = [];

      if (questions.length < 20) {
        buttons.push([{
          text: "➕ KU DAR SU'AAL",
          callback_data: "adm_quiz_add_" + sectionId
        }]);
      }

      questions.forEach((question, index) => {
        buttons.push([{
          text: "🗑️ Tirtir Q" + (index + 1) + " (ID: " + question.id + ")",
          callback_data: "adm_quiz_delete_" + sectionId + "_" + question.id
        }]);
      });

      buttons.push([
        { text: "⬅️ Dib ugu noqo qaybaha", callback_data: "adm_quiz" }
      ]);

      return send(chat,
        "✅ Su'aasha waa la tirtiray.\n\n" +
        "<b>" + section + "</b>\n" +
        "Su'aalaha hadda jira: <b>" + questions.length + "/20</b>",
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data === "lesson_admin") {
      if (!isAdmin(q.from.id)) return;

      const buttons = COURSE_SECTIONS.map((section, index) => [{
        text: "📚 " + section,
        callback_data: "lesson_manage_section_" + index
      }]);

      buttons.push([{
        text: "➕ Ku dar cashar cusub",
        callback_data: "lesson_manage_add"
      }]);

      return send(chat,
        "📚 <b>MAAMULKA CASHARRADA</b>\n\n" +
        "Dooro qaybta aad rabto inaad maamusho:",
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data === "lesson_manage_add") {
      if (!isAdmin(q.from.id)) return;
      return send(chat,
        "➕ <b>KU DAR CASHAR CUSUB</b>\n\n" +
        "Qor /addlesson si aad cashar cusub u geliso."
      );
    }

    if (data.startsWith("lesson_manage_section_")) {
      if (!isAdmin(q.from.id)) return;

      const index = Number(data.replace("lesson_manage_section_", ""));
      if (!Number.isInteger(index) || !COURSE_SECTIONS[index]) {
        return send(chat, "❌ Qaybta lama helin.");
      }

      const section = COURSE_SECTIONS[index];
      const lessons = await db.getLessons(section);

      const buttons = lessons.map(lesson => [{
        text: "📖 Lesson " + lesson.lesson_number +
          " — " + lesson.title_en,
        callback_data: "lesson_manage_item_" + lesson.id
      }]);

      buttons.push([{
        text: "⬅️ Dib ugu noqo qaybaha",
        callback_data: "lesson_admin"
      }]);

      if (!lessons.length) {
        return send(chat,
          "📚 <b>" + escapeHTML(section) + "</b>\n\n" +
          "Casharro weli kuma jiraan qaybtan.",
          { reply_markup: { inline_keyboard: buttons } }
        );
      }

      return send(chat,
        "📚 <b>" + escapeHTML(section) + "</b>\n\n" +
        "Tirada casharrada: <b>" + lessons.length + "</b>\n" +
        "Dooro casharka aad rabto:",
        { reply_markup: { inline_keyboard: buttons } }
      );
    }

    if (data.startsWith("lesson_manage_item_")) {
      if (!isAdmin(q.from.id)) return;

      const lessonId = Number(data.replace("lesson_manage_item_", ""));
      const lessons = await db.getAllLessons();
      const lesson = lessons.find(item => Number(item.id) === lessonId);

      if (!lesson) {
        return send(chat, "❌ Casharkan lama helin.");
      }

      const sectionIndex = COURSE_SECTIONS.indexOf(lesson.section);

      return send(chat,
        "📖 <b>FAAHFAAHINTA CASHARKA</b>\n\n" +
        "📚 Qaybta: " + escapeHTML(lesson.section) +
        "\n🎓 Lambarka: Lesson " + lesson.lesson_number +
        "\n📝 Nooca: " + (lesson.lesson_type === "text" ? "QORAAL" : "VIDEO") +
        "\n🇬🇧 English: " + escapeHTML(lesson.title_en) +
        "\n🇸🇴 Somali: " + escapeHTML(lesson.title_so),
        {
          reply_markup: {
            inline_keyboard: [[{
              text: "✏️ Wax ka beddel casharka",
              callback_data: "lesson_manage_edit_" + lesson.id
            }], [{
              text: "⬅️ Dib ugu noqo casharrada",
              callback_data: "lesson_manage_section_" + sectionIndex
            }], [{
              text: "📚 Maamulka qaybaha",
              callback_data: "lesson_admin"
            }]]
          }
        }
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

    if (data === "adm_payments") {
      if (!isAdmin(q.from.id)) return;

      const payments = await db.getPendingPayments();

      if (!payments.length) {
        return send(chat, "✅ Ma jiraan codsiyo lacag-bixin oo sugaya.");
      }

      let message = "💳 <b>CODSIYADA LACAG-BIXINTA SUGAYA</b>\n\n";
      const keyboard = [];

      for (const payment of payments) {
        message +=
          "👤 " + (payment.first_name || "Arday") +
          "\n🆔 ID: " + payment.telegram_id +
          "\n💰 Lacag: $" + payment.amount +
          "\n📅 Waqtiga: " + payment.created_at +
          "\n━━━━━━━━━━━━━━\n";

        keyboard.push([
          {
            text: "✅ Ansixi " + payment.telegram_id,
            callback_data: "approve_" + payment.telegram_id
          },
          {
            text: "❌ Diid " + payment.telegram_id,
            callback_data: "reject_" + payment.telegram_id
          }
        ]);
      }

      return send(chat, message, {
        reply_markup: { inline_keyboard: keyboard }
      });
    }

    if (data === "adm_list") {
      if (!isAdmin(q.from.id)) return;
      return showStudents(chat);
    }

    if (data === "adm_stats") {
      if (!isAdmin(q.from.id)) return;
      return showStats(chat);
    }

    // ADMIN APPROVE SECTION EXAM
    if (data.startsWith("adm_exam_approve_")) {
      const match = data.match(/^adm_exam_approve_(\d+)_(\d)$/);

      if (!match) {
        return send(chat, "❌ Xogta qaybta sax ma aha.");
      }

      const studentId = Number(match[1]);
      const sectionId = match[2];
      const section = courseSections[sectionId];

      if (!section || !(await db.getStudent(studentId))) {
        return send(chat, "❌ Ardayga ama qaybta lama helin.");
      }

      await db.adminApproveExam(studentId, section, q.from.id);

      await send(studentId,
        "🎓 <b>OGGOLAANSHO MAAMUL</b>\n\n" +
        "Maamulka ayaa kuu oggolaaday inaad gudubto:\n" +
        escapeHTML(section) +
        "\n\nWaxaad sii wadan kartaa qaybta xigta."
      );

      return send(chat,
        "✅ Ardayga waa la gudbiyey.\n\n" +
        "Telegram ID: " + studentId +
        "\nQaybta: " + escapeHTML(section) +
        "\nOggolaanshaha Admin-ka waa la kaydiyey."
      );
    }

    // APPROVE PAYMENT
    if (data.startsWith("approve_")) {
      if (!isAdmin(q.from.id)) return;
      const student = Number(data.split("_")[1]);

      const pending = await db.hasPendingPayment(student);

      if (!pending) {
        return send(chat, "⚠️ Codsigan hore ayaa loo maareeyey ama lama helin.");
      }

      const invite = await createInvite();
      if (!invite.ok) {
        return send(chat, "❌ Link lama samayn: " + invite.description);
      }

      await db.setAccess(student, "", "", 30, "paid");
      await db.approvePayment(student);

      await sendStudentInvite(student, invite.result.invite_link);

      return send(chat,
        "✅ Ardayga waa la ansixiyey.\n" +
        "ID: " + student +
        "\nMuddada: 30 maalmood."
      );
    }

    // REJECT PAYMENT
    if (data.startsWith("reject_")) {
      if (!isAdmin(q.from.id)) return;
      const student = Number(data.split("_")[1]);

      const pending = await db.hasPendingPayment(student);

      if (!pending) {
        return send(chat, "⚠️ Codsigan hore ayaa loo maareeyey ama lama helin.");
      }

      await db.rejectPayment(student);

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
    const expired = await db.getExpired();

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

      await db.expireStudent(student.telegram_id);

      await send(ADMIN,
        "⏰ Xubinnimada ardayga way dhammaatay.\n" +
        "ID: " + student.telegram_id +
        "\nChannel removal: Waa la fuliyey."
      );
    }

    const allStudents = await db.getStudents();
    const accessResults = await Promise.all(
      allStudents.map(s => db.hasAccess(s.telegram_id))
    );
    const active = allStudents.filter(
      (s, index) => s.status === "active" && accessResults[index]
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
        const saved = await db.markReminder(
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
    console.error("Membership check error:", error);
    console.error("Error details:", error.code, error.stack);
  } finally {
    checking = false;
  }
}

async function start() {
  if (!TOKEN || !ADMIN || !CHANNEL) {
    console.log("ERROR: Hubi BOT_TOKEN, ADMIN_ID iyo CHANNEL_ID ee .env");
    return;
  }

  await db.initDatabase();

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
