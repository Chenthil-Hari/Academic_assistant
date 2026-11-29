import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/middleware-utils";
import connectToDatabase from "@/lib/db/connection";
import { User } from "@/lib/db/models/User";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    const userDoc = await User.findById(user.userId).select(
      "-passwordHash -resetPasswordToken -resetPasswordExpires -telegramLinkToken -telegramLinkTokenExpires"
    );

    return NextResponse.json({
      success: true,
      user: userDoc,
    });
  } catch (error: any) {
    console.error("GET /api/settings error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    const body = await req.json();
    const {
      name,
      college,
      branch,
      semester,
      rollNumber,
      cgpa,
      sgpaHistory,
      targetAttendancePercentage,
      notificationPreferences,
      telegramChatId,
    } = body;

    await connectToDatabase();
    const userDoc = await User.findById(user.userId);
    if (!userDoc) {
      return NextResponse.json({ success: false, message: "User not found." }, { status: 404 });
    }

    if (name) userDoc.name = name.trim();
    if (college !== undefined) userDoc.college = college.trim();
    if (branch !== undefined) userDoc.branch = branch.trim();
    if (semester !== undefined) userDoc.semester = Number(semester);
    if (rollNumber !== undefined) userDoc.rollNumber = rollNumber.trim();
    if (cgpa !== undefined && cgpa !== "" && cgpa !== null) {
      userDoc.cgpa = Math.min(10, Math.max(0, Number(Number(cgpa).toFixed(2))));
    } else if (cgpa === "" || cgpa === null) {
      userDoc.cgpa = undefined;
    }
    if (Array.isArray(sgpaHistory)) {
      userDoc.sgpaHistory = sgpaHistory
        .filter((item: any) => item && item.semester >= 1 && item.sgpa !== "" && item.sgpa !== null && !isNaN(Number(item.sgpa)))
        .map((item: any) => ({
          semester: Math.min(12, Math.max(1, Number(item.semester))),
          sgpa: Math.min(10, Math.max(0, Number(Number(item.sgpa).toFixed(2)))),
        }))
        .sort((a: any, b: any) => a.semester - b.semester);
    }
    if (targetAttendancePercentage !== undefined) {
      userDoc.targetAttendancePercentage = Math.min(100, Math.max(1, Number(targetAttendancePercentage)));
    }
    if (notificationPreferences) {
      userDoc.notificationPreferences = {
        ...userDoc.notificationPreferences,
        ...notificationPreferences,
      };
    }
    if (telegramChatId !== undefined) {
      userDoc.telegramChatId = telegramChatId.trim();
    }

    await userDoc.save();

    return NextResponse.json({
      success: true,
      message: "Settings updated successfully.",
      user: userDoc,
    });
  } catch (error: any) {
    console.error("PUT /api/settings error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
