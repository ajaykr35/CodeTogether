// Room ki details, join requests, aur members ka management.
// Sab functions loadRoom ke baad chalte hain, isliye req.room aur req.member tayyar hote hain.

import mongoose from "mongoose";
import Room from "../models/Room.js";
import JoinRequest from "../models/JoinRequest.js";
import { MAX_MEMBERS_PER_ROOM } from "./roomController.js";

// Admin sirf ye do role de sakta hai. "admin" role kisi ko nahi diya ja sakta.
const ASSIGNABLE_ROLES = ["editor", "viewer"];

// GET /api/rooms/:roomId
// Room ki details aur members (sirf naam aur role, email nahi)
export async function getRoom(req, res) {
  try {
    const room = await Room.findById(req.room._id).populate(
      "members.user",
      "name",
    );

    const members = room.members
      .filter((member) => member.user) // jis user ka account hat gaya ho use chhod do
      .map((member) => ({
        userId: member.user._id,
        name: member.user.name,
        role: member.role,
        joinedAt: member.joinedAt,
      }));

    return res.status(200).json({
      room: {
        roomId: room.roomId,
        name: room.name,
        joinMode: room.joinMode,
        defaultRole: room.defaultRole,
        role: req.member.role, // is user ka role
        memberCount: members.length,
        createdAt: room.createdAt,
      },
      members,
    });
  } catch (error) {
    console.error("Get room error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// GET /api/rooms/:roomId/join-requests   (sirf admin)
export async function listJoinRequests(req, res) {
  try {
    const requests = await JoinRequest.find({
      room: req.room._id,
      status: "pending",
    })
      .sort({ createdAt: 1 })
      .populate("user", "name email");

    return res.status(200).json({
      requests: requests
        .filter((request) => request.user)
        .map((request) => ({
          id: request._id,
          userId: request.user._id,
          name: request.user.name,
          email: request.user.email,
          requestedAt: request.createdAt,
        })),
    });
  } catch (error) {
    console.error("List requests error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// PATCH /api/rooms/:roomId/join-requests/:requestId   (sirf admin)
// Body: { action: "accept" | "reject", role?: "editor" | "viewer" }
export async function resolveJoinRequest(req, res) {
  try {
    const { requestId } = req.params;
    const { action, role } = req.body || {};

    if (!mongoose.isValidObjectId(requestId)) {
      return res.status(404).json({ message: "Request not found." });
    }
    if (action !== "accept" && action !== "reject") {
      return res.status(400).json({ message: "Choose accept or reject." });
    }

    // Request ko "pending se resolved" mein badalna ek hi kadam mein hota hai.
    // Do admin ek saath dabayein to bhi sirf pehla kaamyab hota hai.
    const pendingFilter = {
      _id: requestId,
      room: req.room._id,
      status: "pending",
    };

    // Reject
    if (action === "reject") {
      const rejected = await JoinRequest.findOneAndUpdate(pendingFilter, {
        status: "rejected",
        resolvedBy: req.user._id,
        resolvedAt: new Date(),
      });

      if (!rejected) {
        return res
          .status(404)
          .json({ message: "This request is no longer pending." });
      }
      return res.status(200).json({ message: "Request rejected." });
    }

    // Accept: role na diya ho to room ka default role
    const finalRole = role === undefined ? req.room.defaultRole : role;
    if (!ASSIGNABLE_ROLES.includes(finalRole)) {
      return res
        .status(400)
        .json({ message: "Role must be editor or viewer." });
    }
    if (req.room.members.length >= MAX_MEMBERS_PER_ROOM) {
      return res.status(403).json({ message: "This room is full." });
    }

    const accepted = await JoinRequest.findOneAndUpdate(pendingFilter, {
      status: "accepted",
      role: finalRole,
      resolvedBy: req.user._id,
      resolvedAt: new Date(),
    });

    if (!accepted) {
      return res
        .status(404)
        .json({ message: "This request is no longer pending." });
    }

    // User ko member banao (sirf tab jab wo pehle se member na ho)
    await Room.updateOne(
      { _id: req.room._id, "members.user": { $ne: accepted.user } },
      { $push: { members: { user: accepted.user, role: finalRole } } },
    );

    return res.status(200).json({ message: "Request accepted." });
  } catch (error) {
    console.error("Resolve request error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// PATCH /api/rooms/:roomId/members/:userId   (sirf admin)
// Body: { role: "editor" | "viewer" }
export async function changeMemberRole(req, res) {
  try {
    const { userId } = req.params;
    const { role } = req.body || {};

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ message: "Member not found." });
    }
    if (!ASSIGNABLE_ROLES.includes(role)) {
      return res
        .status(400)
        .json({ message: "Role must be editor or viewer." });
    }

    const target = req.room.members.find((member) =>
      member.user.equals(userId),
    );
    if (!target) {
      return res.status(404).json({ message: "Member not found." });
    }
    if (target.role === "admin") {
      return res
        .status(400)
        .json({ message: "The admin's role cannot be changed." });
    }

    // "members.$.role": jis member se match hua, uska role badlo
    await Room.updateOne(
      { _id: req.room._id, "members.user": userId },
      { $set: { "members.$.role": role } },
    );

    return res.status(200).json({ message: "Role updated." });
  } catch (error) {
    console.error("Change role error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// DELETE /api/rooms/:roomId/members/:userId
// Admin kisi ko hata sakta hai. Koi member khud (apni userId se) room chhod sakta hai.
export async function removeMember(req, res) {
  try {
    const { userId } = req.params;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(404).json({ message: "Member not found." });
    }

    const target = req.room.members.find((member) =>
      member.user.equals(userId),
    );
    if (!target) {
      return res.status(404).json({ message: "Member not found." });
    }
    if (target.role === "admin") {
      return res
        .status(400)
        .json({ message: "The admin cannot be removed or leave the room." });
    }

    const isSelf = target.user.equals(req.user._id);
    if (!isSelf && req.member.role !== "admin") {
      return res
        .status(403)
        .json({ message: "Only the room admin can remove members." });
    }

    await Room.updateOne(
      { _id: req.room._id },
      { $pull: { members: { user: userId } } },
    );

    return res
      .status(200)
      .json({ message: isSelf ? "You left the room." : "Member removed." });
  } catch (error) {
    console.error("Remove member error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}
