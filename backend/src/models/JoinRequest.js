// Approval wale room mein join karne ki request.

import mongoose from "mongoose";

const joinRequestSchema = new mongoose.Schema(
  {
    room: { type: mongoose.Schema.Types.ObjectId, ref: "Room", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    // pending = intezaar, accepted = admin ne accept kiya, rejected = admin ne mana kiya,
    // cancelled = user ne khud wapas le li
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected", "cancelled"],
      default: "pending",
    },

    role: { type: String, enum: ["editor", "viewer"] }, // accept hone par diya gaya role
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // kis admin ne faisla kiya
    resolvedAt: { type: Date },
  },
  { timestamps: true },
);

// Ek user ki ek room mein sirf EK pending request ho sakti hai
// (purani rejected ya cancelled requests ki ginti nahi hoti)
joinRequestSchema.index(
  { room: 1, user: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);

// Admin ki "pending requests" ki list jaldi nikalne ke liye
joinRequestSchema.index({ room: 1, status: 1, createdAt: -1 });

const JoinRequest = mongoose.model("JoinRequest", joinRequestSchema);

export default JoinRequest;
