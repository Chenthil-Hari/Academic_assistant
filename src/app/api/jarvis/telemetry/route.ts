import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/lib/auth/middleware-utils";
import connectToDatabase from "@/lib/db/connection";
import { Timetable } from "@/lib/db/models/Timetable";
import { Attendance } from "@/lib/db/models/Attendance";

export const dynamic = "force-dynamic";

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((x) => Number(x));
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    const userObjectId = new mongoose.Types.ObjectId(user.userId);

    // Current IST time
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const nowIst = new Date(Date.now() + istOffsetMs);
    const dayOfWeek = nowIst.getUTCDay(); // 0=Sun..6=Sat
    const nowMins = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();

    const [todaySlots, attAgg] = await Promise.all([
      Timetable.find({ userId: userObjectId, isActive: true, dayOfWeek })
        .populate("subjectId", "code name")
        .sort({ "timeSlot.startTime": 1 })
        .lean(),
      Attendance.aggregate([
        { $match: { userId: userObjectId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    let attended = 0;
    let absent = 0;
    for (const row of attAgg) {
      if (row._id === "Attended") attended += row.count;
      if (row._id === "Absent") absent += row.count;
    }
    const conducted = attended + absent;
    const overallPct = conducted > 0 ? Number(((attended / conducted) * 100).toFixed(1)) : 100;

    let liveSlot: any = null;
    let nextSlot: any = null;
    let nextMinsAway = 0;

    for (const slot of todaySlots as any[]) {
      const startStr = slot?.timeSlot?.startTime || "";
      const endStr = slot?.timeSlot?.endTime || "";
      const startM = toMinutes(startStr);
      const endM = toMinutes(endStr);
      if (startM < 0 || endM < 0) continue;

      if (nowMins >= startM && nowMins < endM) {
        liveSlot = slot;
        break;
      }
      if (nowMins < startM && !nextSlot) {
        nextSlot = slot;
        nextMinsAway = startM - nowMins;
      }
    }

    let statusLine = `STANDBY • ${overallPct}% ATT`;
    if (liveSlot) {
      const subName = liveSlot.subjectId?.name || liveSlot.subjectId?.code || "Class";
      const room = liveSlot.room ? ` (${liveSlot.room})` : "";
      statusLine = `LIVE NOW: ${subName}${room} • ${overallPct}% ATT`;
    } else if (nextSlot) {
      const subName = nextSlot.subjectId?.name || nextSlot.subjectId?.code || "Class";
      const timeLabel =
        nextMinsAway >= 60
          ? `${Math.floor(nextMinsAway / 60)}h ${nextMinsAway % 60}m`
          : `${nextMinsAway}m`;
      statusLine = `NEXT: ${subName} in ${timeLabel} • ${overallPct}% ATT`;
    } else if (todaySlots.length > 0) {
      statusLine = `CLASSES COMPLETE • ${overallPct}% ATT`;
    }

    return NextResponse.json(
      {
        success: true,
        statusLine,
        overallPct,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("GET /api/jarvis/telemetry error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
