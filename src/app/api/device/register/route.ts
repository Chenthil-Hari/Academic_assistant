import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/middleware-utils";
import connectToDatabase from "@/lib/db/connection";
import { User } from "@/lib/db/models/User";
import mongoose from "mongoose";

export const dynamic = "force-dynamic";

// POST /api/device/register — save Android FCM token for the logged-in user
export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    const body = await req.json();
    const fcmToken = String(body?.fcmToken || "").trim();
    const deviceName = String(body?.deviceName || "Android Phone").trim();

    if (!fcmToken) {
      return NextResponse.json(
        { success: false, message: "fcmToken is required." },
        { status: 400 }
      );
    }

    await connectToDatabase();
    await User.findByIdAndUpdate(new mongoose.Types.ObjectId(user.userId), {
      $set: {
        androidFcmToken: fcmToken,
        androidDeviceName: deviceName,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Android device "${deviceName}" linked to J.A.R.V.I.S.`,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// DELETE /api/device/register — unlink Android device
export async function DELETE(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    await User.findByIdAndUpdate(new mongoose.Types.ObjectId(user.userId), {
      $set: { androidFcmToken: "", androidDeviceName: "" },
    });

    return NextResponse.json({ success: true, message: "Android device unlinked." });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
