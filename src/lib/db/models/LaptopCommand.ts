import mongoose, { Schema, Document } from "mongoose";

export interface ILaptopCommand extends Document {
  userId: mongoose.Types.ObjectId;
  agentId?: string;
  command: string;
  target?: string;
  value?: string;
  status: "pending" | "executed" | "failed";
  result?: string;
  createdAt: Date;
}

const LaptopCommandSchema = new Schema<ILaptopCommand>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    agentId: { type: String, default: "" },
    command: { type: String, required: true },
    target: { type: String, default: "" },
    value: { type: String, default: "" },
    status: { type: String, enum: ["pending", "executed", "failed"], default: "pending" },
    result: { type: String, default: "" },
  },
  { timestamps: true }
);

export const LaptopCommand =
  mongoose.models.LaptopCommand ||
  mongoose.model<ILaptopCommand>("LaptopCommand", LaptopCommandSchema);
