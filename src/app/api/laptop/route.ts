import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/lib/auth/middleware-utils";
import connectToDatabase from "@/lib/db/connection";
import { JarvisSync, type IJarvisSync } from "@/lib/db/models/JarvisSync";
import { LaptopCommand } from "@/lib/db/models/LaptopCommand";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    const userObjectId = new mongoose.Types.ObjectId(user.userId);
    const syncDoc: any = await JarvisSync.findOne({ userId: userObjectId }).lean();
    const ls = syncDoc?.laptopStatus;
    const lastSeenMs = ls?.lastHeartbeat ? new Date(ls.lastHeartbeat).getTime() : 0;
    const connected = lastSeenMs > 0 && Date.now() - lastSeenMs < 25_000;

    return NextResponse.json(
      {
        success: true,
        connected,
        agentId: ls?.agentId || "",
        hostname: ls?.hostname || "",
        localIp: ls?.localIp || "",
        macAddress: ls?.macAddress || "",
        agentPort: ls?.agentPort || 7777,
        batteryPct: ls?.batteryPct ?? null,
        isCharging: Boolean(ls?.isCharging),
        ramUsedPct: ls?.ramUsedPct ?? 0,
        lastHeartbeat: ls?.lastHeartbeat || null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    const userObjectId = new mongoose.Types.ObjectId(user.userId);
    const body = await req.json();
    const action = String(body?.action || "");
    const agentId = String(body?.agentId || "");
    if (agentId && !/^[A-Za-z0-9_-]{16}$/.test(agentId)) {
      return NextResponse.json({ success: false, message: "Invalid agent identifier." }, { status: 400 });
    }

    if (action === "heartbeat") {
      await JarvisSync.findOneAndUpdate(
        { userId: userObjectId },
        {
          $set: {
            laptopStatus: {
              agentId,
              hostname: String(body.hostname || "Windows Laptop"),
              localIp: String(body.localIp || ""),
              macAddress: String(body.macAddress || ""),
              agentPort: Number(body.agentPort || 7777),
              batteryPct: body.batteryPct !== undefined ? body.batteryPct : null,
              isCharging: Boolean(body.isCharging),
              ramUsedPct: Number(body.ramUsedPct || 0),
              lastHeartbeat: new Date(),
            },
          },
        },
        { upsert: true, setDefaultsOnInsert: true }
      );

      // Claim each command once even if two heartbeats arrive together.
      const cutoff = new Date(Date.now() - 30000);
      const pending = [];
      for (let i = 0; i < 10; i++) {
        const command = await LaptopCommand.findOneAndUpdate(
          {
            userId: userObjectId,
            status: "pending",
            createdAt: { $gte: cutoff },
            agentId: { $in: [agentId, "", null] },
          },
          { $set: { status: "executed", result: "Dispatched to laptop agent" } },
          { sort: { createdAt: 1 } }
        ).lean();
        if (!command) break;
        pending.push(command);
      }

      return NextResponse.json({
        success: true,
        commands: pending.map((c: any) => ({
          id: String(c._id),
          command: c.command,
          target: c.target || "",
          value: c.value || "",
        })),
      });
    }

    if (action === "command") {
      const command = String(body?.command || "").trim();
      if (!command) {
        return NextResponse.json({ success: false, message: "Command required." }, { status: 400 });
      }
      const status = await JarvisSync.findOne({ userId: userObjectId }).select("laptopStatus").lean<Pick<IJarvisSync, "laptopStatus">>();
      const laptop = status?.laptopStatus;
      if (!laptop?.lastHeartbeat || Date.now() - new Date(laptop.lastHeartbeat).getTime() >= 25000 ||
          (agentId && laptop.agentId && agentId !== laptop.agentId)) {
        return NextResponse.json({ success: false, message: "Laptop offline or different agent." }, { status: 409 });
      }
      const doc = await LaptopCommand.create({
        agentId: laptop.agentId || "",
        userId: userObjectId,
        command,
        target: String(body?.target || ""),
        value: String(body?.value || ""),
        status: "pending",
      });
      return NextResponse.json({
        success: true,
        commandId: doc._id.toString(),
      });
    }

    return NextResponse.json({ success: false, message: "Unknown action." }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
