
const drafts = new Map();

const sections = {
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

async function beginLessonEdit(chat, lesson, states, send) {
  drafts.set(chat, { ...lesson });
  states.set(chat, "lesson_edit_title_en");

  return send(chat,
    "✏️ <b>WAX KA BEDDEL CASHARKA</b>\n\n" +
    "Casharka: Lesson " + lesson.lesson_number +
    "\n\nGeli cinwaanka cusub ee English."
  );
}

async function handleLessonAdmin(msg, db, send, states, publishLesson, updatePublishedLesson) {
  const chat = msg.chat.id;
  const text = (msg.text || "").trim();
  const state = states.get(chat);

  if (text === "/addlesson") {
    drafts.delete(chat);
    states.set(chat, "lesson_section");

    let menu = "🎓 ENGLISH SOMALI ACADEMY\n";
    menu += "📚 DOORO QAYBTA CASHARKA\n\n";

    for (const [number, name] of Object.entries(sections)) {
      menu += number + " - " + name + "\n";
    }

    return send(chat, menu + "\nGeli lambarka qaybta.");
  }

  if (!state || !state.startsWith("lesson_")) {
    return false;
  }

  if (text === "/cancel") {
    drafts.delete(chat);
    states.delete(chat);
    await send(chat, "Hawsha casharka waa la joojiyey.");
    return true;
  }

  const draft = drafts.get(chat) || {};

  if (state === "lesson_edit_title_en") {
    if (!text) {
      await send(chat, "❌ Geli cinwaan English ah.");
      return true;
    }
    draft.title_en = text;
    drafts.set(chat, draft);
    states.set(chat, "lesson_edit_title_so");
    await send(chat, "Geli cinwaanka cusub ee Somali.");
    return true;
  }

  if (state === "lesson_edit_title_so") {
    if (!text) {
      await send(chat, "❌ Geli cinwaan Somali ah.");
      return true;
    }
    draft.title_so = text;
    drafts.set(chat, draft);

    if (draft.lesson_type === "text") {
      states.set(chat, "lesson_edit_content");
      await send(chat, "Hadda geli qoraalka cusub ee casharka oo dhan.");
      return true;
    }

    try {
      const updated = await db.updateLesson(draft.id, draft);
      if (updated && typeof updatePublishedLesson === "function") {
        await updatePublishedLesson(updated);
      }
      drafts.delete(chat);
      states.delete(chat);

      if (!updated) {
        await send(chat, "❌ Casharka lama helin.");
        return true;
      }

      await send(chat,
        "✅ <b>CASHARKA WAA LA CUSBOONAYSIYAY</b>\n\n" +
        "🇬🇧 " + updated.title_en +
        "\n🇸🇴 " + updated.title_so +
        "\n\nHorumarka ardayda waa la ilaaliyey."
      );
    } catch (error) {
      console.error("LESSON UPDATE ERROR:", error);
      await send(chat, "❌ Casharka lama cusboonaysiin. Eeg server logs.");
    }
    return true;
  }

  if (state === "lesson_edit_content") {
    if (!text) {
      await send(chat, "❌ Qoraalka casharku ma bannaanaan karo.");
      return true;
    }

    draft.content_text = text;

    try {
      const updated = await db.updateLesson(draft.id, draft);
      if (updated && typeof updatePublishedLesson === "function") {
        await updatePublishedLesson(updated);
      }
      drafts.delete(chat);
      states.delete(chat);

      if (!updated) {
        await send(chat, "❌ Casharka lama helin.");
        return true;
      }

      await send(chat,
        "✅ <b>CASHARKA WAA LA CUSBOONAYSIYAY</b>\n\n" +
        "🇬🇧 " + updated.title_en +
        "\n🇸🇴 " + updated.title_so +
        "\n\nQoraalka casharka waa la beddelay. Horumarka ardaydana waa la ilaaliyey."
      );
    } catch (error) {
      console.error("LESSON UPDATE ERROR:", error);
      await send(chat, "❌ Casharka lama cusboonaysiin. Eeg server logs.");
    }
    return true;
  }

  if (state === "lesson_section") {
    if (!sections[text]) {
      await send(chat, "❌ Geli lambar u dhexeeya 0 iyo 9.");
      return true;
    }

    draft.section = sections[text];
    drafts.set(chat, draft);
    states.set(chat, "lesson_type");

    await send(chat,
      "✅ Qaybta: " + draft.section +
      "\n\nDooro nooca casharka:" +
      "\n\nVIDEO - Cashar muuqaal ah" +
      "\nQORAAL - Cashar qoraal ah"
    );
    return true;
  }

  if (state === "lesson_type") {
    const type = text.toUpperCase();

    if (type !== "VIDEO" && type !== "QORAAL") {
      await send(chat, "❌ Qor VIDEO ama QORAAL.");
      return true;
    }

    draft.lesson_type = type === "QORAAL" ? "text" : "video";
    drafts.set(chat, draft);

    if (type === "VIDEO") {
      states.set(chat, "lesson_video");
      await send(chat, "Hadda ii soo dir VIDEO-ga casharka.");
    } else {
      states.set(chat, "lesson_title_en");
      await send(chat, "Geli cinwaanka English.");
    }
    return true;
  }

  if (state === "lesson_video") {
    if (!msg.video) {
      await send(chat, "❌ Fadlan video ahaan ii soo dir casharka.");
      return true;
    }

    draft.video_file_id = msg.video.file_id;
    drafts.set(chat, draft);
    states.set(chat, "lesson_title_en");

    await send(chat, "✅ Video-ga waa la helay.\n\nGeli cinwaanka English.");
    return true;
  }

  if (state === "lesson_text_content") {
    if (!text) {
      await send(chat, "❌ Fadlan qoraalka casharka soo dir.");
      return true;
    }

    draft.content_text = text;
    draft.description_en = "";
    draft.description_so = "";
    draft.vocabulary = [];
    drafts.set(chat, draft);
    states.set(chat, "lesson_vocabulary");

    return handleLessonAdmin(
      { ...msg, text: "DONE" }, db, send, states, publishLesson
    );
  }

  const steps = {
    lesson_title_en: {
      field: "title_en",
      next: "lesson_title_so",
      prompt: "Geli cinwaanka Somali."
    },
    lesson_title_so: {
      field: "title_so",
      next: draft.lesson_type === "text"
        ? "lesson_text_content"
        : "lesson_description_en",
      prompt: draft.lesson_type === "text"
        ? "Hadda ii soo dir QORAALKA casharka oo dhan."
        : "Geli sharaxaadda English."
    },
    lesson_description_en: {
      field: "description_en",
      next: "lesson_description_so",
      prompt: "Geli sharaxaadda Somali."
    },
    lesson_description_so: {
      field: "description_so",
      next: "lesson_vocabulary",
      prompt: "Geli erayada muhiimka ah.\nTusaale:\nImprove = Horumarin\nUnderstand = Fahmid\n\nHal eray saf kasta geli. Marka aad dhamayso qor: DONE"
    }
  };

  if (steps[state]) {
    if (!text) {
      await send(chat, "❌ Fadlan qoraal geli.");
      return true;
    }

    const step = steps[state];
    draft[step.field] = text;
    drafts.set(chat, draft);
    states.set(chat, step.next);

    await send(chat, step.prompt);
    return true;
  }

  if (state === "lesson_vocabulary") {
    if (text.toUpperCase() !== "DONE") {
      if (!draft.vocabulary_lines) {
        draft.vocabulary_lines = [];
      }

      draft.vocabulary_lines.push(text);
      drafts.set(chat, draft);

      await send(chat, "✅ Waa lagu daray. Sii wad ama qor DONE.");
      return true;
    }

    draft.vocabulary = (draft.vocabulary_lines || [])
      .map(line => {
        const parts = line.split("=");
        return {
          en: (parts[0] || "").trim(),
          so: (parts.slice(1).join("=") || "").trim()
        };
      })
      .filter(item => item.en && item.so);

    delete draft.vocabulary_lines;

    try {
      const lesson = await db.addLesson(draft);

      drafts.delete(chat);
      states.delete(chat);

      let publishMessage = "";
      if (typeof publishLesson === "function") {
        try {
          await publishLesson({ ...draft, ...lesson });
          publishMessage = "\n\n📢 Casharka sidoo kale waa lagu daabacay Channel-ka.";
        } catch (publishError) {
          console.error("CHANNEL PUBLISH ERROR:", publishError);
          publishMessage = "\n\n⚠️ Casharka waa la kaydiyey, laakiin Channel-ka laguma daabicin. Hubi CHANNEL_ID iyo rukhsadda bot-ka.";
        }
      } else {
        publishMessage = "\n\n⚠️ Channel publishing wali lama xirin.";
      }

      await send(chat,
        "🎉 CASHARKA SI GUUL LEH AYAA LOO KAYDIYAY!\n\n" +
        "📚 Qaybta: " + lesson.section +
        "\n🎓 Casharka: Lesson " + lesson.lesson_number +
        "\n🇬🇧 English: " + lesson.title_en +
        "\n🇸🇴 Somali: " + lesson.title_so +
        "\n📖 Erayada muhiimka ah: " + draft.vocabulary.length +
        publishMessage
      );
        } catch (error) {
      console.error("LESSON SAVE FULL ERROR:", error);
      console.error("LESSON SAVE STACK:", error.stack);
      await send(chat, "❌ Casharka lama kaydin. Admin-ka ha eego logs-ka server-ka.");
    }

    return true;
  }

  return true;
}

module.exports = { handleLessonAdmin, beginLessonEdit };
