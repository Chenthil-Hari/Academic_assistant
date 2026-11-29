import { NextRequest, NextResponse } from "next/server";
import connectToDatabase from "@/lib/db/connection";
import { User } from "@/lib/db/models/User";
import { Subject } from "@/lib/db/models/Subject";
import { Attendance } from "@/lib/db/models/Attendance";
import { AcademicEvent } from "@/lib/db/models/AcademicEvent";
import { GateUserSettings } from "@/lib/db/models/GateUserSettings";
import { GateSubject } from "@/lib/db/models/GateSubject";
import { calculateSubjectMetrics, calculateOverallMetrics } from "@/lib/attendance/calculations";
import { sendTelegramAlert, TelegramReplyMarkup } from "@/lib/notifications/telegram";
import { getUserFromRequest } from "@/lib/auth/jwt";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handleWeeklyDigest(req);
}

export async function POST(req: NextRequest) {
  return handleWeeklyDigest(req);
}

async function handleWeeklyDigest(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET || "academic_ai_cron_secret_auth_token_99";
    const isCronAuthorized = authHeader === `Bearer ${cronSecret}`;
    const currentUser = getUserFromRequest(req);

    if (!isCronAuthorized && !currentUser) {
      return NextResponse.json(
        { success: false, message: "Unauthorized cron or user request." },
        { status: 401 }
      );
    }

    await connectToDatabase();

    const query =
      currentUser && !isCronAuthorized
        ? { _id: currentUser.userId }
        : {
            status: "approved",
            telegramChatId: { $exists: true, $ne: "" },
            "notificationPreferences.telegram": true,
          };

    const users = await User.find(query).lean();
    const results = [];

    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://hari07.tech";

    for (const u of users) {
      const chatId = u.telegramChatId;
      if (!chatId) {
        results.push({ userId: u._id, status: "skipped_no_chat_id" });
        continue;
      }

      const defaultTarget = u.targetAttendancePercentage || 75;

      const [subjects, attendanceAgg, weekRecords, upcomingEvents, gateSettings, gateSubjects] = await Promise.all([
        Subject.find({ userId: u._id }).sort({ code: 1 }).lean(),
        Attendance.aggregate([
          { $match: { userId: u._id } },
          { $group: { _id: { subjectId: "$subjectId", status: "$status" }, count: { $sum: 1 } } },
        ]),
        Attendance.find({
          userId: u._id,
          date: { $gte: sevenDaysAgo, $lte: now },
        })
          .select("status")
          .lean(),
        AcademicEvent.find({
          userId: u._id,
          date: { $gte: now, $lte: sevenDaysAhead },
        })
          .sort({ date: 1 })
          .limit(8)
          .lean(),
        GateUserSettings.findOne({ userId: u._id }).lean(),
        GateSubject.find({ userId: u._id }).select("remainingVideos completedVideos").lean(),
      ]);

      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      const subjectMetrics = subjects.map((sub: any) => {
        const sid = sub._id.toString();
        const target = Math.max(defaultTarget, sub.minAttendanceThreshold || defaultTarget);
        return calculateSubjectMetrics({
          subjectId: sid,
          subjectCode: sub.code,
          subjectName: sub.name,
          color: sub.color,
          attended: countMap[`${sid}_Attended`] || 0,
          absent: countMap[`${sid}_Absent`] || 0,
          cancelled: countMap[`${sid}_Cancelled`] || 0,
          pending: countMap[`${sid}_Pending`] || 0,
          targetPercentage: target,
        });
      });

      const overall = calculateOverallMetrics(subjectMetrics, defaultTarget);

      // Weekly stats
      const weekAttended = weekRecords.filter((r: any) => r.status === "Attended").length;
      const weekAbsent = weekRecords.filter((r: any) => r.status === "Absent").length;
      const weekConducted = weekAttended + weekAbsent;
      const weekPct = weekConducted > 0 ? ((weekAttended / weekConducted) * 100).toFixed(1) : "N/A";

      // Subjects below target or within 3% of target
      const atRisk = subjectMetrics.filter(
        (m) => m.conducted > 0 && m.percentage < m.targetPercentage + 3
      );

      const riskLines =
        atRisk.length > 0
          ? atRisk
              .map((m) => {
                const icon = m.percentage < m.targetPercentage ? "🔴" : "🟡";
                const action =
                  m.classesNeededForTarget > 0
                    ? `Must attend ${m.classesNeededForTarget}`
                    : `Can miss ${m.maxClassesCanMiss}`;
                return `${icon} *${m.subjectCode}*: **${m.percentage}%** (${m.attended}/${m.conducted}) — _${action}_`;
              })
              .join("\n")
          : "✅ All active subjects are comfortably above your target!";

      const eventLines =
        upcomingEvents.length > 0
          ? upcomingEvents
              .map((ev: any) => {
                const d = new Date(ev.date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
                const tag = ev.isHoliday ? "🎉 Holiday" : ev.type;
                return `• *${d}*: ${ev.title} (${tag})`;
              })
              .join("\n")
          : "• No exams, assignments, or holidays in the next 7 days.";

      let plannerLine = "";
      if (gateSettings && (gateSettings.isConfigured || gateSubjects.length > 0)) {
        const remUnits = gateSubjects.reduce((s: number, g: any) => s + (g.remainingVideos || 0), 0);
        const compUnits = gateSubjects.reduce((s: number, g: any) => s + (g.completedVideos || 0), 0);
        plannerLine = `\n\n🎯 *${gateSettings.examLabel || "Exam"} Planner:*\n• Completed: **${compUnits}** | Remaining: **${remUnits}**`;
      }

      const msg =
        `📊 *Weekly Sunday Digest*\n━━━━━━━━━━━━━━━━━━━━\n` +
        `Hello *${u.name || "Student"}*! Here is your weekly wrap-up:\n\n` +
        `📈 *This Week:* ${weekAttended}/${weekConducted} attended (${weekPct === "N/A" ? "No classes" : `${weekPct}%`})\n` +
        `🎓 *Overall Attendance:* **${overall.overallPercentage}%** (${overall.totalAttended}/${overall.totalConducted}) vs *${defaultTarget}% target*\n\n` +
        `⚠️ *Subjects Near / Below ${defaultTarget}% Cutoff:*\n${riskLines}\n\n` +
        `📅 *Coming Up Next Week:*\n${eventLines}` +
        `${plannerLine}\n\n` +
        `_Use /att for full subject breakdown or /bunk for bunk margins._`;

      const replyMarkup: TelegramReplyMarkup = {
        inline_keyboard: [
          [
            { text: "📊 Open Attendance", url: `${appUrl}/attendance` },
            { text: "📅 View Calendar", url: `${appUrl}/calendar` },
          ],
        ],
      };

      const delivered = await sendTelegramAlert(chatId, msg, replyMarkup);
      results.push({ userId: u._id, email: u.email, delivered });
    }

    return NextResponse.json({
      success: true,
      processedCount: results.length,
      results,
    });
  } catch (error: any) {
    console.error("Weekly digest cron error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
