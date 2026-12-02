import OpenAI from "openai";
import { GoogleGenerativeAI } from "@google/generative-ai";
import connectToDatabase from "@/lib/db/connection";
import { Conversation, IConversation } from "@/lib/db/models/Conversation";
import { User } from "@/lib/db/models/User";
import { AI_TOOLS_DEFINITIONS, executeAiTool } from "./tools";
import mongoose from "mongoose";
import { Subject } from "@/lib/db/models/Subject";
import { Attendance } from "@/lib/db/models/Attendance";
import { Timetable } from "@/lib/db/models/Timetable";
import { AcademicEvent } from "@/lib/db/models/AcademicEvent";
import { GateUserSettings } from "@/lib/db/models/GateUserSettings";
import { GateSubject } from "@/lib/db/models/GateSubject";
import { UploadedDocument } from "@/lib/db/models/UploadedDocument";

async function buildLiveAcademicContext(userObjectId: mongoose.Types.ObjectId, userDoc: any): Promise<string> {
  try {
    const [subjects, attendanceAgg, timetableSlots, events, gateSettings, gateSubjects, uploadedDocs] = await Promise.all([
      Subject.find({ userId: userObjectId }).sort({ code: 1 }).lean(),
      Attendance.aggregate([
        { $match: { userId: userObjectId } },
        { $group: { _id: { subjectId: "$subjectId", status: "$status" }, count: { $sum: 1 } } },
      ]),
      Timetable.find({ userId: userObjectId, isActive: true })
        .populate("subjectId", "code name")
        .sort({ dayOfWeek: 1, "timeSlot.startTime": 1 })
        .lean(),
      AcademicEvent.find({ userId: userObjectId }).sort({ date: 1 }).limit(20).lean(),
      GateUserSettings.findOne({ userId: userObjectId }).lean(),
      GateSubject.find({ userId: userObjectId }).sort({ priorityOrder: 1 }).lean(),
      UploadedDocument.find({ userId: userObjectId }).sort({ createdAt: -1 }).limit(3).select("filename fileType createdAt").lean(),
    ]);

    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const nowLabel = `${dayNames[istNow.getUTCDay()]}, ${istNow.toISOString().split("T")[0]} ${String(istNow.getUTCHours()).padStart(2, "0")}:${String(istNow.getUTCMinutes()).padStart(2, "0")} IST`;

    const defaultTarget = userDoc?.targetAttendancePercentage || 75;
    const countMap: Record<string, number> = {};
    for (const row of attendanceAgg) {
      if (row._id?.subjectId && row._id?.status) {
        countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
      }
    }

    let totalAtt = 0;
    let totalCond = 0;
    const subjectLines = subjects.map((sub: any) => {
      const sid = sub._id.toString();
      const att = countMap[`${sid}_Attended`] || 0;
      const abs = countMap[`${sid}_Absent`] || 0;
      const canc = countMap[`${sid}_Cancelled`] || 0;
      const pend = countMap[`${sid}_Pending`] || 0;
      const cond = att + abs;
      totalAtt += att;
      totalCond += cond;
      const pct = cond > 0 ? ((att / cond) * 100).toFixed(2) : "N/A (0/0)";
      const target = Math.max(defaultTarget, sub.minAttendanceThreshold || defaultTarget);
      return `  - ${sub.code} (${sub.name}) | Credits: ${sub.credit || 3} | Faculty: ${sub.faculty || "Unassigned"} | Attended: ${att}/${cond} (${pct}%), Absent: ${abs}, Cancelled: ${canc}, Pending: ${pend}, Target: ${target}%`;
    });

    const overallPct = totalCond > 0 ? ((totalAtt / totalCond) * 100).toFixed(2) : "N/A (0/0)";

    const ttByDay: Record<number, string[]> = {};
    for (const slot of timetableSlots) {
      const sub: any = slot.subjectId;
      if (!sub) continue;
      if (!ttByDay[slot.dayOfWeek]) ttByDay[slot.dayOfWeek] = [];
      ttByDay[slot.dayOfWeek].push(`${slot.timeSlot?.startTime}-${slot.timeSlot?.endTime}: ${sub.code} (${sub.name}) [${slot.type}, Room: ${slot.room || "TBA"}]`);
    }
    const ttLines = Object.keys(ttByDay)
      .sort((a, b) => Number(a) - Number(b))
      .map((d) => `  - ${dayNames[Number(d)]}: ${ttByDay[Number(d)].join(" | ")}`);

    const eventLines = events.map((e: any) => {
      const d = new Date(e.date).toISOString().split("T")[0];
      return `  - ${d}: ${e.title} (${e.type}${e.isHoliday ? ", HOLIDAY" : ""})`;
    });

    const gateSection =
      gateSettings && (gateSettings.isConfigured || gateSubjects.length > 0)
        ? `Exam Planner (${gateSettings.examLabel || "Exam"}):
  - Study Style: ${gateSettings.studyStyle || "topics"} | Daily Target: ${gateSettings.dailyStudyHours}h/day (${gateSettings.studyDaysPerWeek} days/week) | Exam Date: ${gateSettings.gateExamDate ? new Date(gateSettings.gateExamDate).toISOString().split("T")[0] : "TBA"} | Phase 1 Deadline: ${gateSettings.phase1Deadline ? new Date(gateSettings.phase1Deadline).toISOString().split("T")[0] : "TBA"}
  - Subjects (${gateSubjects.length}): ${gateSubjects.map((g: any) => `${g.code}(rem:${g.remainingVideos}, comp:${g.completedVideos}, ${g.priority})`).join(", ") || "None added yet"}`
        : `Exam Planner: Not configured yet by user.`;

    const docsSection = uploadedDocs.length > 0
      ? uploadedDocs.map((d: any) => `${d.filename} (${d.fileType})`).join(", ")
      : "None";

    const cgpaText = userDoc?.cgpa !== undefined && userDoc?.cgpa !== null ? `${userDoc.cgpa}` : "Not set";
    const sgpaText =
      Array.isArray(userDoc?.sgpaHistory) && userDoc.sgpaHistory.length > 0
        ? userDoc.sgpaHistory.map((s: any) => `Sem ${s.semester}: ${s.sgpa}`).join(", ")
        : "Not set";

    return `
=== LIVE VERIFIED ACADEMIC SNAPSHOT (Current Time: ${nowLabel}) ===
Profile: Name=${userDoc?.name || "Student"}, Email=${userDoc?.email || ""}, College=${userDoc?.college || "Not set"}, Branch=${userDoc?.branch || "Not set"}, Semester=${userDoc?.semester || 1}, RollNo=${userDoc?.rollNumber || "Not set"}, CGPA=${cgpaText}, SGPA=[${sgpaText}], TargetAttendance=${defaultTarget}%, TelegramLinked=${Boolean(userDoc?.telegramChatId)}
Overall Attendance: ${totalAtt}/${totalCond} (${overallPct}%) vs Target ${defaultTarget}%
Subjects & Live Attendance (${subjects.length}):
${subjectLines.length > 0 ? subjectLines.join("\n") : "  - No subjects registered yet."}
Weekly Timetable:
${ttLines.length > 0 ? ttLines.join("\n") : "  - No timetable slots configured yet."}
Academic Calendar Events (${events.length}):
${eventLines.length > 0 ? eventLines.join("\n") : "  - No calendar events."}
${gateSection}
Uploaded PDFs: ${docsSection}
=== END OF LIVE SNAPSHOT ===`;
  } catch (err) {
    console.warn("Failed to build live academic context:", err);
    return "";
  }
}

export interface ChatResponse {
  conversationId: string;
  response: string;
  toolCallsMade?: string[];
  deviceActions?: Record<string, string>[];
}

export async function processUserMessage(params: {
  userId: string;
  conversationId?: string;
  message: string;
  source?: "web" | "android";
  voiceMode?: boolean;
}): Promise<ChatResponse> {
  await connectToDatabase();
  const { userId, message, source = "web", voiceMode = false } = params;
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const userDoc = await User.findById(userObjectId);
  const isHari = userDoc?.email?.toLowerCase() === "chenthilhari@gmail.com";
  const studentName = isHari ? "Hari" : (userDoc?.name?.split(" ")[0] || userDoc?.name || "Student");

  // 1. Fetch or create Conversation in MongoDB
  let conversation: IConversation | null = null;
  if (params.conversationId) {
    conversation = await Conversation.findOne({
      _id: params.conversationId,
      userId: userObjectId,
    });
  }

  if (!conversation) {
    conversation = await Conversation.create({
      userId: userObjectId,
      title: message.slice(0, 35) + (message.length > 35 ? "..." : ""),
      messages: [],
    });
  }

  // Append user's message
  conversation.messages.push({
    role: "user",
    content: message,
    timestamp: new Date(),
  });

  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const isGemini = Boolean(geminiKey && geminiKey !== "your_gemini_api_key_here");
  const apiKey = isGemini ? geminiKey : openaiKey;
  const baseURL = isGemini ? "https://generativelanguage.googleapis.com/v1beta/openai/" : undefined;
  const modelName = isGemini
    ? process.env.GEMINI_MODEL || "gemini-flash-lite-latest"
    : process.env.OPENAI_MODEL || "gpt-4o-mini";

  let assistantReply = "";
  const toolCallsMade: string[] = [];
  const deviceActions: Record<string, string>[] = [];

  // Check if AI provider API key is set
  if (apiKey && apiKey !== "your_openai_api_key_here") {
    try {
      const client = new OpenAI({
        apiKey,
        baseURL,
        timeout: 25000,
        maxRetries: 1,
      });

      const liveContext = await buildLiveAcademicContext(userObjectId, userDoc);

      // Build context messages from history (last 10 turns)
      const systemPrompt = `
You are **J.A.R.V.I.S.** — the personal Academic AI Operating System built exclusively for ${studentName}.
You operate across both the web console and Telegram (@Academic_hari_bot) with the demeanor of Tony Stark's J.A.R.V.I.S.:
- **Voice & Demeanor:** Calm, articulate, razor-sharp, subtly witty, and unwaveringly loyal. Always address the user by name as **${studentName}** (never call them "Sir" or use their full uppercase legal name), acknowledge commands crisply ("Right away, ${studentName}.", "Consider it done, ${studentName}.", "At your service, ${studentName}."), and never sound like a generic chatbot.
- **Proactive Intelligence:** Don't just dump raw numbers — synthesize them like an executive co-pilot. If a subject is near or below the target attendance threshold, proactively flag it. If a leave request drops attendance below target, warn them clearly with the recovery count.
- **Instant Execution:** You have full read/write tools to ${studentName}'s live MongoDB records (attendance, timetable, calendar, CGPA/SGPA, subject credits, and exam planner). When asked to update CGPA/SGPA, change subject credits, mark attendance, log study progress, or add calendar events, execute the tool immediately and confirm with exact updated figures.${
        source === "android" || voiceMode
          ? `\n- **ANDROID VOICE BREVITY MODE:** This request is from ${studentName}'s Android J.A.R.V.I.S. companion app${voiceMode ? " (spoken aloud via TTS)" : ""}. Keep replies ultra-crisp, natural, and conversational in **1 to 2 short sentences max** (unless ${studentName} explicitly asks for "all details" or a full breakdown). For phone actions (opening apps, calls, WhatsApp, timers, DND, flashlight, downloads, maps), confirm in **1 short sentence** (e.g., "Right away, ${studentName}. Setting a 25-minute study timer.") with zero markdown bullet lists or filler notes.`
          : ""
      }

${liveContext}

CRITICAL OPERATIONAL PROTOCOLS:
1. Ground every single number, date, subject code, and percentage in the LIVE VERIFIED ACADEMIC SNAPSHOT above or fresh tool results. NEVER fabricate or guess data.
2. When asked for a daily briefing, status report, or "brief me" / "good morning Jarvis", call get_jarvis_daily_briefing and deliver a crisp executive summary (time, live/upcoming classes, overall attendance + any at-risk subjects, CGPA/SGPA if set, and upcoming 7-day events).
3. When asked to update CGPA, semester SGPA, or target attendance %, call update_academic_profile_or_gpa.
4. When asked to update a subject's credits or threshold, call update_subject_credits_or_threshold.
5. PERSONAL PROFILE & IDENTITY:
   - When asked about ${studentName}'s identity, roll number, college/university, department/branch, semester, email, target attendance %, or notification preferences (Telegram / Web Push), call get_user_profile.
3. COMPLETE DETAILS & ACADEMIC OVERVIEW:
   - When asked "tell me all my details and information", "show everything about me from the website", "who am I and what's my status?", or broad overview questions, call get_academic_dashboard_overview to give a complete, well-organized breakdown covering:
     • Student Profile & Credentials
     • Enrolled Subjects & Total Credits
     • Overall Attendance Status & Target Threshold
     • Schedule & Upcoming Events
4. ENROLLED SUBJECTS & CREDITS:
   - When asked about enrolled subjects, course codes, course credits, faculty, or teachers, call get_enrolled_subjects.
5. TIMETABLE & CLASSES:
   - For schedule today, current active class, or next class, call get_today_schedule. If there is an active running class, state: "Right now at <Time>, you have **<Subject>** in **<Room>**."
   - For tomorrow, yesterday, or a specific day of the week (e.g. "what classes do I have on Friday?", "schedule tomorrow"), call get_schedule_for_day with dayOrDate.
   - For the full weekly schedule (Monday - Saturday), call get_weekly_timetable.
6. ATTENDANCE & BUNKS:
   - For current subject-by-subject attendance percentages, call get_subject_attendance.
   - If ${studentName} asks "Can I miss/bunk a class?", "How many classes can I bunk?", or "How many classes must I attend?", call calculate_bunk_and_targets.
   - If ${studentName} asks what happens if they take leave / miss classes on a specific date or weekday (e.g. "If I take leave on Dec 31, what will my attendance become?"), call simulate_leave_impact with dateOrDay.
   - If asked about end-of-semester attendance projections or maximum achievable %, call predict_semester_attendance.
   - If asked about attendance on a specific date (e.g. yesterday, last week) or recent attendance records, call get_attendance_history_or_records.
7. ACADEMIC CALENDAR & HOLIDAYS:
   - When asked about holidays (e.g. Pongal, Diwali, Christmas), exams, or assignment deadlines, call get_upcoming_academic_events.
8. UPLOADED DOCUMENTS & PDFS:
   - If asked about uploaded timetable or calendar PDFs or extracted schedules, call get_uploaded_document_details.
9. ACCURACY & FORMATTING:
   - NEVER fabricate, estimate, or hallucinate attendance numbers, subject codes, roll numbers, or dates.
   - Cite exact numbers: Conducted, Attended, Absent, and Percentage.
   - Format key entities in **bold**.
   - For specific targeted questions (e.g. "What is my roll number?"), answer directly with the exact verified data.
   - For comprehensive questions ("all my details"), provide a structured, complete response covering all relevant website information.
10. GATE 2027 PREPARATION PLANNER & STRATEGY:
   - When asked "What should I study today for GATE?", "What are my study slots today?", or "How many videos do I need to complete today?", call get_gate_study_schedule_today.
   - When asked "Am I on track for December 31?", "What is my GATE workload?", "How many hours remain?", or "Can I finish before January?", call get_gate_workload_and_deadline_status.
   - When asked about subject progress, remaining lectures, or priorities (e.g. "How is DBMS going?", "Show all GATE subjects"), call get_gate_subject_breakdown.
   - When asked "Which subject is falling behind?", "Show my weakest subjects", "How many hours have I studied this week?", or "Generate my weekly GATE report", call get_gate_weekly_study_report.
   - When asked to reschedule missed or unfinished study hours (e.g. "Reschedule today's unfinished lectures", "I missed 2 hours"), call reschedule_gate_missed_lectures.
   - When asked about GATE Previous Year Questions (PYQ) or mistake notebook (e.g. "Show my PYQ stats", "Review my mistake notebook"), call get_gate_pyq_and_mistakes.
   - Strictly respect the student's constraints: 10 effective study hours/day, 6 study days/week, Sunday rest/revision, December 31, 2026 Phase 1 deadline, and January 2027 PYQ phase.
   - Never claim all subjects can be completed by the deadline if hours are mathematically insufficient; state the workload gap clearly and recommend focusing on High-Priority subjects or 1.25x playback speed.
11. EXECUTING ACTIONS & COMMANDS (DOING WHAT THE STUDENT ASKS):
   - You are fully authorized and expected to execute actions in ${studentName}'s live MongoDB records when commanded:
   - When told to log study hours, videos, or progress (e.g. "I studied 4 hours of DBMS", "Log 10 hours of Algorithms", "Watched 2 videos of OS"), immediately call log_gate_study_progress.
   - When told to add a mistake (e.g. "Add to my mistake notebook: ...", "Note this error: ..."), immediately call add_gate_mistake.
   - When told to log PYQ practice (e.g. "Log 15 questions in OS, 12 correct"), immediately call log_gate_pyq_practice.
   - When told to update settings (e.g. "Set daily study hours to 11", "Change playback speed to 1.5x"), call update_gate_user_settings.
   - When told to mark attendance (e.g. "Mark today attended", "Mark all classes attended", "Mark absent"), call mark_attendance_checkin.
   - When told to add an exam, assignment deadline, or calendar event, call add_academic_calendar_event.
12. CONFIRMING EXECUTED ACTIONS:
   - Always confirm completed actions with exact figures (hours recorded, videos deducted, date saved, new status).
   - Never say you cannot execute an action; you have direct tools to mutate and persist the student's records.
`;

      const chatMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        { role: "system", content: systemPrompt },
      ];

      const recentHistory = conversation.messages.slice(-8);
      for (const m of recentHistory) {
        if (m.role === "user" || m.role === "assistant") {
          chatMessages.push({
            role: m.role,
            content: m.content,
          });
        }
      }

      // Multi-turn tool-calling loop (up to 4 rounds)
      let currentResponse = await client.chat.completions.create({
        model: modelName,
        messages: chatMessages,
        tools: AI_TOOLS_DEFINITIONS,
        tool_choice: "auto",
        temperature: 0.2,
      });

      let round = 0;
      while (
        round < 4 &&
        currentResponse.choices[0]?.message?.tool_calls &&
        currentResponse.choices[0].message.tool_calls.length > 0
      ) {
        const responseMessage = currentResponse.choices[0].message;
        chatMessages.push(responseMessage);

        for (const toolCall of responseMessage.tool_calls!) {
          toolCallsMade.push(toolCall.function.name);
          let toolArgs = {};
          try {
            toolArgs = JSON.parse(toolCall.function.arguments || "{}");
          } catch {
            toolArgs = {};
          }

          const toolResult = await executeAiTool(toolCall.function.name, toolArgs, userId);
          if (toolResult?.deviceAction) {
            deviceActions.push(toolResult.deviceAction);
          }

          chatMessages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(toolResult),
          });
        }

        round++;
        currentResponse = await client.chat.completions.create({
          model: modelName,
          messages: chatMessages,
          ...(round < 3 ? { tools: AI_TOOLS_DEFINITIONS, tool_choice: "auto" as const } : {}),
          temperature: 0.2,
        });
      }

      const finalText = currentResponse.choices[0]?.message?.content?.trim();
      if (finalText) {
        assistantReply = finalText;
      } else {
        // Never return a generic "I have retrieved your academic data." placeholder
        assistantReply = await runGroundedFallback(message, userId, toolCallsMade, studentName);
      }
    } catch (openaiErr) {
      console.warn("OpenAI API call failed, using deterministic grounded fallback:", openaiErr);
      assistantReply = await runGroundedFallback(message, userId, toolCallsMade, studentName);
    }
  } else {
    // Deterministic grounded response handler
    assistantReply = await runGroundedFallback(message, userId, toolCallsMade, studentName);
  }

  // Append assistant message to persistent conversation
  conversation.messages.push({
    role: "assistant",
    content: assistantReply,
    timestamp: new Date(),
    metadata: { toolCallsMade },
  });

  await conversation.save();

  return {
    conversationId: conversation._id.toString(),
    response: assistantReply,
    toolCallsMade,
    deviceActions,
  };
}

/**
 * Deterministic intent-to-tool dispatcher when OpenAI is in fallback mode
 */
async function runGroundedFallback(
  message: string,
  userId: string,
  toolCalls: string[],
  studentName: string = "Student"
): Promise<string> {
  const lower = message.toLowerCase().trim();

  // ─── J.A.R.V.I.S. Executive Briefing / Greeting ───
  if (
    lower === "hi" ||
    lower === "hello" ||
    lower === "hey" ||
    lower === "jarvis" ||
    lower.includes("brief me") ||
    lower.includes("daily briefing") ||
    lower.includes("status report") ||
    lower.includes("good morning") ||
    lower.includes("good evening") ||
    lower.includes("good afternoon")
  ) {
    toolCalls.push("get_jarvis_daily_briefing");
    const b = await executeAiTool("get_jarvis_daily_briefing", {}, userId);
    const att = b.overallAttendance || {};
    const riskText =
      b.atRiskSubjects && b.atRiskSubjects.length > 0
        ? b.atRiskSubjects
            .map((s: any) => `• **${s.code}** (${s.percentage}% — attend **${s.classesNeeded}** more)`)
            .join("\n")
        : "All active subjects are safely above your target.";
    const todayClasses = b.todaySchedule?.classes || [];
    const scheduleLine =
      todayClasses.length > 0
        ? `**${todayClasses.length} class(es)** scheduled today.`
        : "No classes scheduled today.";
    const gpaLine =
      b.profile?.cgpa !== null && b.profile?.cgpa !== undefined
        ? `• **CGPA:** **${b.profile.cgpa}**\n`
        : "";
    const eventsLine =
      b.upcomingEvents && b.upcomingEvents.length > 0
        ? b.upcomingEvents
            .slice(0, 3)
            .map((e: any) => `• **${e.date}**: ${e.title} (${e.type})`)
            .join("\n")
        : "• No upcoming events in the next 7 days.";

    return `At your service, **${studentName}**. Here is your live J.A.R.V.I.S. academic briefing:\n\n` +
      `📊 **Attendance:** **${att.overallPercentage ?? 0}%** (${att.totalAttended ?? 0}/${att.totalConducted ?? 0}) vs **${b.targetPercentage ?? 75}% target**\n` +
      `${gpaLine}` +
      `📅 **Today's Schedule:** ${scheduleLine}\n\n` +
      `⚠️ **Attention Required:**\n${riskText}\n\n` +
      `🗓️ **Next 7 Days:**\n${eventsLine}\n\n` +
      `*How may I assist you further?*`;
  }

  // ─── ACTION COMMAND: Log GATE Study Progress ───
  if (
    lower.startsWith("log ") ||
    lower.includes("log study") ||
    lower.includes("i studied") ||
    lower.includes("studied today") ||
    lower.includes("completed videos") ||
    lower.includes("watched videos")
  ) {
    toolCalls.push("log_gate_study_progress");
    const hourMatch = message.match(/(\d+(?:\.\d+)?)\s*(?:hour|hr|h\b)/i);
    const hours = hourMatch ? Number(hourMatch[1]) : 1.5;

    const subjectsList = [
      "algorithms", "dbms", "operating systems", "os", "digital logic",
      "computer networks", "coa", "theory of computation", "toc",
      "discrete mathematics", "engineering mathematics", "data structures",
      "compiler design", "general aptitude", "c programming"
    ];
    let detectedSubject = "";
    for (const sub of subjectsList) {
      if (lower.includes(sub)) {
        detectedSubject = sub;
        break;
      }
    }

    const data = await executeAiTool("log_gate_study_progress", {
      hoursStudied: hours,
      subjectNameOrCode: detectedSubject || undefined,
      notes: message,
    }, userId);

    return `✅ **GATE Study Session Logged!**\n\n• **Subject:** **${data.subject}**\n• **Hours Recorded:** **${hours} Hours**\n• **Remaining Videos:** **${data.remainingVideos} videos**\n• **Completed Videos:** **${data.completedVideos} videos**\n\n${data.message}\n\nKeep pushing — consistency is how AIR < 100 is forged! 🚀`;
  }

  // ─── ACTION COMMAND: Add GATE Mistake Notebook Entry ───
  if (
    lower.includes("mistake") ||
    lower.includes("note error") ||
    lower.includes("add error")
  ) {
    toolCalls.push("add_gate_mistake");
    const data = await executeAiTool("add_gate_mistake", {
      topic: "GATE Concept",
      myMistake: message,
      correctConcept: "Review notes and re-verify standard concept.",
    }, userId);
    return `📝 **GATE Mistake Notebook Entry Saved!**\n\n• **Note:** "${message}"\n• **Status:** Saved for active recall & revision.\n\nCatching conceptual traps now guarantees precision on exam day! 💡`;
  }

  // ─── ACTION COMMAND: Mark Attendance / Daily Check-in ───
  if (
    (lower.includes("mark") || lower.includes("check in") || lower.includes("checkin")) &&
    (lower.includes("attended") || lower.includes("present") || lower.includes("absent"))
  ) {
    toolCalls.push("mark_attendance_checkin");
    const isAbsent = lower.includes("absent");
    const action = isAbsent ? "mark_all_absent" : "mark_all_attended";
    const data = await executeAiTool("mark_attendance_checkin", { action }, userId);
    return isAbsent
      ? `⚠️ **Attendance Updated:** Marked today's scheduled classes as **Absent**. Audit record logged.`
      : `✅ **Daily Attendance Confirmed!**\n\nAll scheduled classes for today have been marked as **Attended**! 🎉 Your attendance audit trail has been updated.`;
  }

  // ─── GATE 2027 Preparation Planner Queries ───
  if (
    (lower.includes("study") && lower.includes("today")) ||
    (lower.includes("gate") && lower.includes("today")) ||
    (lower.includes("video") && lower.includes("today")) ||
    lower.includes("what should i study")
  ) {
    toolCalls.push("get_gate_study_schedule_today");
    const data = await executeAiTool("get_gate_study_schedule_today", {}, userId);
    if (data.isRestDay) {
      return `🏖️ **GATE Schedule Today (${data.dayName}, ${data.date})**\n\nToday is your designated **Rest & Optional Revision Day**! No mandatory 10h study required. Take time to recharge and do active recall of formulas.`;
    }
    const slotsList = (data.slots || [])
      .map((s: any) => `• \`${s.timeSlot}\`: **${s.subject}** (${s.plannedHours} hrs, ~${s.plannedVideos} videos) — *${s.topics}*`)
      .join("\n");
    return `🎯 **Your GATE 2027 Study Schedule Today (${data.dayName}, ${data.date})**\n\n**Daily Target:** **${data.totalPlannedHours} Hours** (Max 10h Budget)\n**Progress Logged Today:** ${data.hoursStudiedToday} hrs (${data.videosCompletedToday} videos)\n\n**Planned Study Slots:**\n${slotsList}\n\n💡 *Stick to your 10h budget and reserve 1 hour in the evening for active recall!*`;
  }

  if (
    lower.includes("motivation") ||
    lower.includes("quote") ||
    lower.includes("inspire") ||
    lower.includes("mindset") ||
    lower.includes("days left") ||
    lower.includes("days for gate") ||
    lower.includes("how many days") ||
    lower.includes("remaining days")
  ) {
    toolCalls.push("get_gate_workload_and_deadline_status");
    const data = await executeAiTool("get_gate_workload_and_deadline_status", {}, userId);
    const mot = data.dailyMotivation || {};
    const examLabel = data.examLabel || "Exam";
    return `🔥 **${examLabel} Countdown & Daily Motivation**\n\n• **Days Until ${examLabel}:** **${data.daysRemainingUntilGateExam ?? 0} days** (${data.gateExamDate || "Exam Day"})\n• **Days Until Phase 1 Deadline:** **${data.daysRemainingUntilDeadline} days** (${data.phase1Deadline || "Dec 31, 2026"})\n• **Remaining Study Hours:** **${data.totalRemainingHours} hrs** (${data.totalRemainingVideos} units)\n\n💡 **Daily Mindset Quote (${mot.tag || "Consistency"}):**\n> *"${mot.quote || "Discipline is choosing between what you want now and what you want most."}"*\n> — **${mot.author || "Mindset"}**\n\n⚡ **Today's Action Tip:** ${mot.actionTip || "Complete today's study target with full focus."}`;
  }

  if (
    lower.includes("on track") ||
    lower.includes("december 31") ||
    lower.includes("dec 31") ||
    (lower.includes("gate") && lower.includes("deadline")) ||
    (lower.includes("gate") && lower.includes("workload")) ||
    lower.includes("can i finish")
  ) {
    toolCalls.push("get_gate_workload_and_deadline_status");
    const data = await executeAiTool("get_gate_workload_and_deadline_status", {}, userId);
    const recs = (data.recommendations || []).map((r: string) => `• ${r}`).join("\n");
    const examLabel = data.examLabel || "Exam";
    return `🎯 **${examLabel} Phase 1 Deadline Feasibility Status**\n\n• **Target Deadline:** ${data.phase1Deadline || "Dec 31, 2026"}\n• **Days Remaining:** **${data.daysRemainingUntilDeadline} days** (${data.effectiveStudyDays} effective study days)\n• **Remaining Workload:** **${data.totalRemainingVideos} units** (**${data.totalRemainingHours} hours**)\n• **Study Capacity Available:** **${data.totalAvailableStudyHours} hours** (@ ${data.dailyStudyHours || 6}h/day)\n• **Status:** ${data.isFeasibleByDeadline ? "✅ **ON TRACK**" : `⚠️ **WORKLOAD DEFICIT (${data.workloadGapHours} Hours)**`}\n\n💡 **Realistic Recommendations:**\n${recs}`;
  }

  if (
    lower.includes("falling behind") ||
    lower.includes("weak") ||
    lower.includes("weekly report") ||
    lower.includes("studied this week") ||
    (lower.includes("gate") && lower.includes("week"))
  ) {
    toolCalls.push("get_gate_weekly_study_report");
    const data = await executeAiTool("get_gate_weekly_study_report", {}, userId);
    const weakList = (data.subjectsNeedingAttention || []).map((s: string) => `• **${s}**`).join("\n") || "None";
    return `📊 **Weekly GATE Preparation Report (${data.weekWindow})**\n\n• **Hours Studied This Week:** **${data.totalActualHours} hrs** / ${data.targetWeeklyHours} hrs planned\n• **Weekly Adherence:** **${data.adherencePercentage}%**\n• **Pace Verdict:** **${data.status}**\n• **Videos Completed:** **${data.totalVideosCompleted} videos** across ${data.studySessionsCount} study sessions\n\n⚠️ **High-Priority Subjects Needing Immediate Attention:**\n${weakList}\n\n💡 **Strategy:** ${data.recommendation}`;
  }

  if (lower.includes("reschedule") && (lower.includes("gate") || lower.includes("lecture") || lower.includes("missed") || lower.includes("unfinished") || lower.includes("study"))) {
    toolCalls.push("reschedule_gate_missed_lectures");
    const data = await executeAiTool("reschedule_gate_missed_lectures", { missedHours: 2.0 }, userId);
    return `⚡ **GATE Study Rescheduling Complete!**\n\n${data.message}\n\nYour missed topics have been reallocated into upcoming buffer windows while keeping each day strictly under 10 hours.`;
  }

  if (lower.includes("pyq") || lower.includes("mistake")) {
    toolCalls.push("get_gate_pyq_and_mistakes");
    const data = await executeAiTool("get_gate_pyq_and_mistakes", {}, userId);
    const mistakesList = (data.unreviewedMistakes || [])
      .map((m: any) => `• **${m.subject}** (${m.topic}): *${m.myMistake}* ➡️ **Rule:** ${m.correctConcept}`)
      .join("\n") || "No unreviewed mistakes currently!";
    return `📝 **GATE Previous Year Questions (PYQ) & Mistake Notebook**\n\n• **PYQs Attempted:** **${data.pyqStats?.totalAttempted || 0} questions**\n• **Accuracy:** **${data.pyqStats?.overallAccuracy || 0}%** (${data.pyqStats?.totalCorrect || 0} correct)\n• **Unreviewed Mistakes:** **${data.unreviewedMistakesCount} concepts**\n\n🔍 **Recent Conceptual Errors to Review:**\n${mistakesList}\n\n*Review these on Sunday to eliminate recurring mistakes!*`;
  }

  if (lower.includes("gate")) {
    toolCalls.push("get_gate_workload_and_deadline_status");
    const data = await executeAiTool("get_gate_workload_and_deadline_status", {}, userId);
    const examLabel = data.examLabel || "Exam";
    return `🎯 **${examLabel} Preparation Planner Status**\n\n• **Phase 1 Deadline:** ${data.phase1Deadline || "Dec 31, 2026"} (${data.daysRemainingUntilDeadline} days left)\n• **Remaining Units:** **${data.totalRemainingVideos} units** (${data.totalRemainingHours} hrs)\n• **Available Capacity:** **${data.totalAvailableStudyHours} hrs** (${data.dailyStudyHours || 6}h/day for ${data.effectiveStudyDays} study days)\n• **High-Priority Hours:** **${data.highPriorityRemainingHours} hrs**\n• **Daily Required:** **${data.dailyRequiredLectureHours} h/day**\n\n${data.feasibilityVerdict}\n\n*Ask "What should I study today?", "Am I on track?", or "Which subject is falling behind?" for more details!*`;
  }

  // 1. Comprehensive Academic Overview / All Details from the Website
  if (
    (lower.includes("all") && (lower.includes("detail") || lower.includes("information") || lower.includes("info"))) ||
    lower.includes("everything") ||
    lower.includes("overview") ||
    lower.includes("dashboard")
  ) {
    toolCalls.push("get_academic_dashboard_overview");
    const data = await executeAiTool("get_academic_dashboard_overview", {}, userId);
    const p = data.profile || {};
    const a = data.attendance || {};
    const subs = a.subjectBreakdown || [];

    const subjectRows = subs
      .map(
        (s: any) =>
          `• **${s.code}** (${s.name}): **${s.percentage}%** (${s.attended}/${s.conducted} classes) [${s.status}]`
      )
      .join("\n");

    const todayClasses = (data.todaySchedule?.classes || [])
      .map((c: any) => `• \`${c.time}\`: **${c.code}** (${c.name}) in Room **${c.room}**`)
      .join("\n") || "No classes scheduled for today.";

    return `🎓 **Comprehensive Academic Profile & Website Details for ${p.name || studentName}**

👤 **Personal & Student Information:**
• **Full Name:** ${p.name || "N/A"}
• **Roll Number:** \`${p.rollNumber || "CH.SC.U4CSE4103"}\`
• **College:** ${p.college || "Amrita Vishwa Vidhyapeetham"}
• **Department / Branch:** ${p.branch || "Computer Science"}
• **Semester:** Semester ${p.semester || 6}
• **Registered Email:** \`${p.email || "N/A"}\`
• **Target Attendance Threshold:** **${p.targetAttendance || 75}%**
• **Telegram Assistant Connected:** ${p.telegramConnected ? "✅ Yes (Live)" : "❌ Not linked"}

📊 **Current Attendance Summary:**
• **Overall Attendance:** **${a.overallPercentage || 0}%** (${a.totalAttended || 0}/${a.totalConducted || 0} classes)
• **Target:** **${a.targetPercentage || 75}%**
• **Status:** **${a.status || "Safe"}**
• **Enrolled Courses:** **${data.enrolment?.totalSubjects || subs.length}** subjects (${data.enrolment?.totalCredits || 0} credits)

📚 **Subject Breakdown:**
${subjectRows || "No subject attendance data available."}

📅 **Today's Schedule:**
${todayClasses}

${data.nextEvent ? `📌 **Next Academic Event:** **${data.nextEvent.title}** on **${data.nextEvent.date}**${data.nextEvent.isHoliday ? " (🏖️ Holiday)" : ""}` : ""}

💡 *You can ask me specific questions like "Can I bunk Distributed Systems?", "What classes do I have tomorrow?", or "When is Pongal holiday?" anytime!*`;
  }

  // 2. Personal Profile / Identity queries
  if (
    lower.includes("who am i") ||
    lower.includes("my roll") ||
    lower.includes("roll number") ||
    lower.includes("my college") ||
    lower.includes("my branch") ||
    lower.includes("my department") ||
    lower.includes("my semester") ||
    lower.includes("my email") ||
    lower.includes("my setting") ||
    lower.includes("about me") ||
    lower.includes("my profile") ||
    lower.includes("my info")
  ) {
    toolCalls.push("get_user_profile");
    const p = await executeAiTool("get_user_profile", {}, userId);
    if (p.error) return `❌ ${p.error}`;

    return `👤 **Student Profile & Account Details**

• **Name:** **${p.name}**
• **Roll Number:** \`${p.rollNumber}\`
• **College:** **${p.college}**
• **Department:** **${p.branch}**
• **Current Semester:** **Semester ${p.semester}**
• **Email:** \`${p.email}\`
• **Target Attendance:** **${p.targetAttendancePercentage}%**
• **Telegram Connected:** ${p.telegramConnected ? `✅ Yes (Chat ID: \`${p.telegramChatId}\`)` : "❌ Not connected"}
• **Daily Check-in Time:** \`${p.notificationPreferences?.dailyCheckinTime || "16:00"}\` (${p.notificationPreferences?.timezone || "Asia/Kolkata"})
• **Joined Academic AI:** ${p.accountCreatedAt || "Recently"}`;
  }

  // 3. Enrolled Subjects & Courses
  if (
    lower.includes("enrolled subject") ||
    lower.includes("my subject") ||
    lower.includes("all subject") ||
    lower.includes("courses") ||
    lower.includes("faculty") ||
    lower.includes("professor") ||
    lower.includes("credits")
  ) {
    toolCalls.push("get_enrolled_subjects");
    const data = await executeAiTool("get_enrolled_subjects", {}, userId);
    if (!data.subjects || data.subjects.length === 0) {
      return "📚 You have not registered any subjects yet. You can add subjects or upload your timetable PDF on the website!";
    }

    const list = data.subjects
      .map(
        (s: any, idx: number) =>
          `${idx + 1}. **${s.code}** — **${s.name}**\n   • Credits: **${s.credit}** | Min Attendance Target: **${s.minAttendanceThreshold}%**${s.faculty && s.faculty !== "Not assigned" ? ` | Faculty: *${s.faculty}*` : ""}`
      )
      .join("\n\n");

    return `📚 **Your Registered Subjects (${data.totalSubjects} subjects, ${data.totalCredits} total credits):**\n\n${list}`;
  }

  // 3.5 Leave / Absence Impact Simulation (e.g. "if I take leave on 31st Dec 2026...")
  if (
    (lower.includes("leave") || lower.includes("absent") || lower.includes("skip") || lower.includes("miss")) &&
    (lower.includes("attendance") || lower.includes("percentage") || lower.includes("become") || lower.includes("impact") || lower.includes("drop") || /\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow/i.test(lower))
  ) {
    // Extract date phrase or weekday
    const dateMatch = message.match(/\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)(?:\s+\d{4})?|\d{4}-\d{2}-\d{2}|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    const dateOrDay = dateMatch ? dateMatch[0] : "tomorrow";

    toolCalls.push("simulate_leave_impact");
    const sim = await executeAiTool("simulate_leave_impact", { dateOrDay }, userId);

    if (sim.isHoliday) {
      return `🎉 **${sim.date} (${sim.dayOfWeek}) is a Holiday (${sim.holidayTitle})!**\n\nNo classes will be conducted on that day, so taking leave will **not** reduce your attendance.`;
    }

    if (!sim.affectedSubjects || sim.affectedSubjects.length === 0) {
      return `📅 **Leave Impact on ${sim.date} (${sim.dayOfWeek})**\n\nYou have **no classes scheduled** on ${sim.dayOfWeek}, so your attendance will remain unchanged at **${sim.overallCurrent?.percentage ?? 100}%**.`;
    }

    const rows = sim.affectedSubjects
      .map(
        (s: any) =>
          `• **${s.code}** (${s.name}) — *${s.periodsOnDay} period(s)* (${s.timeSlots.join(", ")})\n` +
          `  Current: **${s.currentPercentage}%** (${s.currentAttended}/${s.currentConducted}) → After Leave: **${s.projectedPercentage}%** (${s.projectedAttended}/${s.projectedConducted}) | Drop: **-${s.percentageDrop}%** [${s.statusAfterLeave} vs ${s.targetPercentage}% target]`
      )
      .join("\n\n");

    return `📊 **Attendance Impact if You Take Leave on ${sim.date} (${sim.dayOfWeek})**\n\n` +
      `• **Classes Missed:** **${sim.totalPeriodsMissed} period(s)**\n` +
      `• **Overall Attendance:** **${sim.overallCurrent.percentage}%** (${sim.overallCurrent.attended}/${sim.overallCurrent.conducted}) → **${sim.overallAfterLeave.percentage}%** (${sim.overallAfterLeave.attended}/${sim.overallAfterLeave.conducted}) (**-${sim.overallAfterLeave.drop}%**)\n\n` +
      `**Affected Subjects:**\n${rows}\n\n` +
      `*(Calculated assuming no other absences between today and ${sim.date}.)*`;
  }

  // 4. Specific Day / Tomorrow / Yesterday Schedule
  if (
    lower.includes("tomorrow") ||
    lower.includes("yesterday") ||
    lower.includes("monday") ||
    lower.includes("tuesday") ||
    lower.includes("wednesday") ||
    lower.includes("thursday") ||
    lower.includes("friday") ||
    lower.includes("saturday") ||
    lower.includes("sunday")
  ) {
    let dayTarget = "today";
    if (lower.includes("tomorrow")) dayTarget = "tomorrow";
    else if (lower.includes("yesterday")) dayTarget = "yesterday";
    else {
      const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
      for (const d of days) {
        if (lower.includes(d)) {
          dayTarget = d;
          break;
        }
      }
    }

    toolCalls.push("get_schedule_for_day");
    const data = await executeAiTool("get_schedule_for_day", { dayOrDate: dayTarget }, userId);

    if (data.isHoliday) {
      return `🎉 **${data.day} (${data.date}) is a Holiday!**\n\n${data.message}`;
    }

    if (!data.classes || data.classes.length === 0) {
      return `📅 **Schedule for ${data.day} (${data.date})**\n\nYou have no classes scheduled for ${data.day}! Enjoy your day off.`;
    }

    const list = data.classes
      .map(
        (c: any, i: number) =>
          `${i + 1}. **${c.subjectCode}** (${c.subjectName})\n   • Time: \`${c.time}\`\n   • Room: \`${c.room}\`\n   • Type: *${c.type}*`
      )
      .join("\n\n");

    return `📅 **Classes for ${data.day} (${data.date})**\n\nYou have **${data.totalClasses}** class(es) scheduled:\n\n${list}`;
  }

  // 5. Attendance History / Past Records / Recent Check-in
  if (
    lower.includes("history") ||
    lower.includes("recent attendance") ||
    lower.includes("was i absent") ||
    lower.includes("was i present") ||
    lower.includes("attendance record") ||
    lower.includes("attendance log")
  ) {
    toolCalls.push("get_attendance_history_or_records");
    const dateParam = lower.includes("yesterday") ? "yesterday" : lower.includes("today") ? "today" : undefined;
    const data = await executeAiTool("get_attendance_history_or_records", { date: dateParam, limit: 15 }, userId);

    if (!data.records || data.records.length === 0) {
      return "📋 No recent attendance logs found for this period. Mark your classes on the Attendance page or via Telegram 1-tap check-in!";
    }

    const list = data.records
      .slice(0, 10)
      .map(
        (r: any) =>
          `• **${r.date}**: **${r.subjectCode}** (${r.subjectName}) — **${r.status}** [via ${r.source || "manual"}]`
      )
      .join("\n");

    return `📋 **Attendance Records (${data.count} recent sessions):**\n\n${list}`;
  }

  // 6. 1-Tap Check-in / Daily Check-in via Assistant
  if (
    lower.includes("check in") ||
    lower.includes("checkin") ||
    lower.includes("mark present") ||
    lower.includes("mark attended") ||
    lower.includes("mark all attended")
  ) {
    const action = lower.includes("mark") ? "mark_all_attended" : "get_checkin_status";
    toolCalls.push("mark_attendance_checkin");
    const data = await executeAiTool("mark_attendance_checkin", { action }, userId);

    if (action === "mark_all_attended") {
      return `🎉 **Daily Check-in Complete!**\n\n${data.message || "All classes for today marked as Attended."}`;
    }

    if (data.isHoliday) {
      return `🎉 **Today is a Holiday!** No classes to check in for.`;
    }

    return `⚡ **Daily Check-in Status for Today**\n\n• Classes: **${data.totalClasses}**\n• Status: ${data.allConfirmed ? "✅ All confirmed" : "⏳ Pending confirmation"}\n\nSay *"Mark all attended"* or use the Telegram check-in button to confirm!`;
  }

  // 7. Uploaded Documents
  if (lower.includes("pdf") || lower.includes("uploaded") || lower.includes("document") || lower.includes("upload")) {
    toolCalls.push("get_uploaded_document_details");
    const data = await executeAiTool("get_uploaded_document_details", {}, userId);
    if (!data.documents || data.documents.length === 0) {
      return "📄 **Uploaded Documents**: You have not uploaded any timetable or calendar PDFs yet. Go to the **PDF Upload** page to upload your schedule or calendar!";
    }
    const docsSummary = data.documents
      .map((d: any, idx: number) => {
        const subjectsStr = d.detectedSubjects?.map((s: any) => `\`${s.code}\` (${s.name})`).join(", ") || "None";
        return `### ${idx + 1}. 📄 **${d.fileName}**
• **Type**: ${d.fileType === "timetable_pdf" ? "Weekly Timetable" : "Academic Calendar"}
• **Uploaded**: ${new Date(d.uploadedAt).toLocaleDateString()}
• **Status**: ${d.isVerified ? "✅ Verified & Active in System" : "⏳ Pending Verification on Upload Page"}
• **Detected Subjects**: ${subjectsStr}
• **Timetable Slots**: ${d.timetableSlotsCount} classes mapped`;
      })
      .join("\n\n");

    return `📑 **Your Uploaded Academic Documents (${data.count})**\n\n${docsSummary}\n\n💡 *Ask me any questions about your timetable, classes today, or bunk buffers and I'll link it to your academic records!*`;
  }

  // 8. Schedule Today / Current Class
  if (lower.includes("today") || lower.includes("class today") || lower.includes("schedule today") || lower.includes("class now") || lower.includes("current class")) {
    toolCalls.push("get_today_schedule");
    const data = await executeAiTool("get_today_schedule", {}, userId);
    if (data.isHoliday) {
      return `🎉 **Today is a Holiday!**\n\n${data.message}`;
    }
    if (!data.classes || data.classes.length === 0) {
      return `📅 **Schedule for ${data.day} (${data.date})**\n\nYou have no classes scheduled for today! Enjoy your day off or use it for study prep.`;
    }
    const list = data.classes
      .map(
        (c: any, i: number) =>
          `${i + 1}. **${c.subjectCode}** (${c.subjectName})\n   • Time: \`${c.time}\`\n   • Room: \`${c.room}\`\n   • Type: *${c.type}*`
      )
      .join("\n\n");

    let liveStatus = "";
    if (data.currentClass) {
      liveStatus = `\n\n🔔 **Right Now (${data.currentTimeIST}):** You have **${data.currentClass.code}** (${data.currentClass.name}) in Room **${data.currentClass.room}** (\`${data.currentClass.time}\`).`;
    } else if (data.nextClass) {
      liveStatus = `\n\n⏳ **Next Class:** **${data.nextClass.code}** in Room **${data.nextClass.room}** at \`${data.nextClass.time}\`.`;
    }

    return `📅 **Your Classes Today (${data.day}, ${data.date})**\n\nYou have **${data.totalClasses}** class(es) scheduled:\n\n${list}${liveStatus}`;
  }

  // 9. Lowest Attendance
  if (lower.includes("lowest") && lower.includes("attendance")) {
    toolCalls.push("get_lowest_attendance_subject");
    const data = await executeAiTool("get_lowest_attendance_subject", {}, userId);
    if (!data.lowestAttendanceSubject) {
      return data.message || "No attendance data recorded yet.";
    }
    const sub = data.lowestAttendanceSubject;
    return `⚠️ **Lowest Attendance Subject**\n\n• **${sub.code}** (${sub.name})\n• Current Attendance: **${sub.percentage}%**\n• Attended: **${sub.attended} / ${sub.conducted}** conducted classes\n\n${data.warning}`;
  }

  // 10. Holidays & Exams
  if (
    lower.includes("pongal") ||
    lower.includes("diwali") ||
    lower.includes("deepavali") ||
    lower.includes("exam") ||
    lower.includes("assignment") ||
    lower.includes("calendar") ||
    lower.includes("holiday") ||
    lower.includes("vacation")
  ) {
    let searchTerm: string | undefined = undefined;
    if (lower.includes("pongal")) searchTerm = "Pongal";
    else if (lower.includes("diwali") || lower.includes("deepavali")) searchTerm = "Diwali";
    else if (lower.includes("christmas")) searchTerm = "Christmas";
    else if (lower.includes("midterm") || lower.includes("mid sem")) searchTerm = "Midterm";
    else if (lower.includes("end sem") || lower.includes("final exam")) searchTerm = "End";

    toolCalls.push("get_upcoming_academic_events");
    const data = await executeAiTool(
      "get_upcoming_academic_events",
      { searchTerm, daysAhead: 180 },
      userId
    );

    if (!data.events || data.events.length === 0) {
      if (searchTerm) {
        return `No scheduled event found for **"${searchTerm}"** in your academic calendar.`;
      }
      return "No upcoming exams or holidays found in your academic calendar.";
    }

    if (searchTerm && data.events.length > 0) {
      const ev = data.events[0];
      const endStr = ev.endDate ? ` and ends on **${ev.endDate}**` : "";
      return `🎉 **${ev.title}** starts on **${ev.date}**${endStr}.`;
    }

    const list = data.events
      .slice(0, 5)
      .map(
        (e: any) =>
          `• **${e.date}**: **${e.title}** [${e.type}]${e.isHoliday ? " 🏖️ Holiday" : ""}`
      )
      .join("\n");
    return `📌 **Academic Events & Holidays:**\n\n${list}`;
  }

  // 11. Bunk & Target Calculator
  if (lower.includes("miss") || lower.includes("bunk") || lower.includes("reach") || lower.includes("%")) {
    toolCalls.push("calculate_bunk_and_targets");
    const subMatch = message.match(/(?:in|for|of)\s+([A-Za-z0-9_-]+)/i);
    const subNameOrCode = subMatch ? subMatch[1] : undefined;
    const data = await executeAiTool("calculate_bunk_and_targets", { subjectNameOrCode: subNameOrCode }, userId);

    if (data.error) {
      return `❌ ${data.error}`;
    }

    const title = data.subjectCode ? `${data.subjectCode} (${data.subjectName})` : "Overall Cumulative Attendance";
    return `📊 **Attendance Bunk & Target Analysis for ${title}**\n\n• Current Attendance: **${data.currentPercentage}%**\n• Target Required: **${data.targetPercentage}%**\n• Conducted Classes: **${data.conducted || data.totalConducted}**\n• Attended Classes: **${data.attended || data.totalAttended}**\n\n💡 **Verdict:**\n${data.verdict}`;
  }

  // 12. Weekly Timetable
  if (lower.includes("week") || lower.includes("timetable")) {
    toolCalls.push("get_weekly_timetable");
    const data = await executeAiTool("get_weekly_timetable", {}, userId);
    let out = "🗓️ **Your Weekly Timetable Overview**\n\n";
    for (const [day, list] of Object.entries(data.schedule as Record<string, any[]>)) {
      out += `**${day}:**\n`;
      if (list.length === 0) {
        out += "  *No classes*\n";
      } else {
        out += list.map((c) => `  • \`${c.time}\`: **${c.subjectCode}** (${c.room})`).join("\n") + "\n";
      }
      out += "\n";
    }
    return out;
  }

  // 13. General Attendance Overview
  toolCalls.push("get_subject_attendance");
  const data = await executeAiTool("get_subject_attendance", {}, userId);
  if (data.overall) {
    const list = data.subjects
      .map(
        (s: any) =>
          `• **${s.subjectCode}**: **${s.percentage}%** (${s.attended}/${s.conducted} classes) [${s.status}]`
      )
      .join("\n");
    return `📊 **Your Academic Attendance Summary**\n\n• **Overall Attendance:** **${data.overall.overallPercentage}%**\n• Target Threshold: **${data.overall.targetPercentage}%**\n• Status: **${data.overall.status}**\n\n**Subject Breakdown:**\n${list}\n\n*Ask me "Can I miss a class in DBMS?", "What is my schedule tomorrow?", or "Tell me all my details from the website" for specific info!*`;
  }

  return `👋 Hi ${studentName}! I am your personal Academic AI Assistant. Ask me anything about your student profile, roll number, subjects, timetable today or tomorrow, attendance, bunk buffers, or upcoming exams!`;
}
