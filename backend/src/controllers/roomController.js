// backend/src/controllers/roomController.js
// Room banana, rooms ki list, aur room mein join karna.

import bcrypt from "bcryptjs";
import Room from "../models/Room.js";
import JoinRequest from "../models/JoinRequest.js";
import { generateRoomId, generateRoomCode } from "../utils/generateCodes.js";

const SALT_ROUNDS = 10;
const MAX_ROOMS_PER_USER = 20; // ek user kitne rooms bana sakta hai (proposed limit)
export const MAX_MEMBERS_PER_ROOM = 50; // ek room mein kitne members (proposed limit)
const JOIN_MODES = ["open", "approval"];
const DEFAULT_ROLES = ["editor", "viewer"];

const ROOM_ID_PATTERN = /^[A-Z0-9]{8}$/;
const CODE_PATTERN = /^[A-Z0-9]{6}$/;

// Join mein kuch bhi galat ho, jawab hamesha yahi. Isse pata nahi chalta ki ID galat thi ya code.
const INVALID_JOIN = "Invalid Room ID or code.";

// Room na milne par bhi bcrypt chalate hain, taaki jawab ka time same rahe
const DUMMY_HASH = bcrypt.hashSync("dummy-code-for-timing", SALT_ROUNDS);

// Room ka data jo bahar bhejna surakshit hai (codeHash kabhi nahi)
function formatRoom(room, role) {
  return {
    roomId: room.roomId,
    name: room.name,
    joinMode: room.joinMode,
    defaultRole: room.defaultRole,
    role, // is user ka role is room mein
    memberCount: room.members.length,
    createdAt: room.createdAt,
  };
}

// Room ke members mein is user ko dhoondta hai
function findMember(room, userId) {
  return room.members.find((member) => member.user.equals(userId));
}

// Room banane ka data check karta hai
function validateCreateRoom({ name, joinMode, defaultRole }) {
  const errors = {};

  if (typeof name !== "string" || name.trim().length < 3) {
    errors.name = "Room name must be at least 3 characters.";
  } else if (name.trim().length > 50) {
    errors.name = "Room name can be at most 50 characters.";
  }

  if (!JOIN_MODES.includes(joinMode)) {
    errors.joinMode = "Choose open or approval.";
  }

  if (!DEFAULT_ROLES.includes(defaultRole)) {
    errors.defaultRole = "Choose editor or viewer.";
  }

  return errors;
}

// POST /api/rooms
export async function createRoom(req, res) {
  try {
    const { name, joinMode, defaultRole } = req.body || {};

    // 1. Data check
    const errors = validateCreateRoom({ name, joinMode, defaultRole });
    if (Object.keys(errors).length > 0) {
      return res
        .status(400)
        .json({ message: "Please correct the errors.", errors });
    }

    // 2. Ek user ke rooms ki had
    const created = await Room.countDocuments({ admin: req.user._id });
    if (created >= MAX_ROOMS_PER_USER) {
      return res.status(403).json({
        message: `You can create at most ${MAX_ROOMS_PER_USER} rooms.`,
      });
    }

    // 3. Code banao aur uska hash (asli code sirf ek baar user ko dikhega)
    const code = generateRoomCode();
    const codeHash = await bcrypt.hash(code, SALT_ROUNDS);

    // 4. Room save karo. Room ID kisi aur room se mil jaye (bahut kam), to naya ID banakar dobara try
    let room = null;
    for (let attempt = 0; attempt < 5 && !room; attempt++) {
      try {
        room = await Room.create({
          roomId: generateRoomId(),
          codeHash,
          name: name.trim(),
          joinMode,
          defaultRole,
          admin: req.user._id,
          members: [{ user: req.user._id, role: "admin" }], // banane wala pehla member aur admin
        });
      } catch (error) {
        if (error.code !== 11000) throw error; // sirf "ID repeat" par dobara, baaki galti upar bhejo
      }
    }

    if (!room) {
      return res
        .status(500)
        .json({ message: "Could not create the room. Please try again." });
    }

    // 5. Jawab: code yahin sirf ek baar jata hai. Baad mein ise dobara dekha nahi ja sakta.
    return res.status(201).json({
      message: "Room created.",
      room: formatRoom(room, "admin"),
      code,
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({ message: "Please correct the errors." });
    }
    console.error("Create room error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// GET /api/rooms
export async function getMyRooms(req, res) {
  try {
    const rooms = await Room.find({ "members.user": req.user._id }).sort({
      updatedAt: -1,
    });

    const list = rooms.map((room) => {
      const me = findMember(room, req.user._id);
      return formatRoom(room, me ? me.role : "viewer");
    });

    return res.status(200).json({ rooms: list });
  } catch (error) {
    console.error("Get rooms error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// POST /api/rooms/join
// Body: { roomId, code }
// Open room: seedha member. Approval room: admin ko request jaati hai.
export async function joinRoom(req, res) {
  try {
    const { roomId, code } = req.body || {};

    // 1. Dono text hone chahiye. Bade letters aur trim karke format check
    if (typeof roomId !== "string" || typeof code !== "string") {
      return res.status(400).json({ message: INVALID_JOIN });
    }
    const cleanId = roomId.trim().toUpperCase();
    const cleanCode = code.trim().toUpperCase();

    if (!ROOM_ID_PATTERN.test(cleanId) || !CODE_PATTERN.test(cleanCode)) {
      return res.status(400).json({ message: INVALID_JOIN });
    }

    // 2. Room dhoondo aur code match karo (room na ho to dummy hash se, taaki time same rahe)
    const room = await Room.findOne({ roomId: cleanId }).select("+codeHash");
    const isMatch = await bcrypt.compare(
      cleanCode,
      room ? room.codeHash : DUMMY_HASH,
    );

    if (!room || !isMatch) {
      return res.status(400).json({ message: INVALID_JOIN });
    }

    // 3. Pehle se member hai to bas wahi bata do
    const existing = findMember(room, req.user._id);
    if (existing) {
      return res.status(200).json({
        status: "joined",
        message: "You are already a member of this room.",
        room: formatRoom(room, existing.role),
      });
    }

    // 4. Room bhara hua to nahi
    if (room.members.length >= MAX_MEMBERS_PER_ROOM) {
      return res.status(403).json({ message: "This room is full." });
    }

    // 5a. Open room: seedha member banao, default role ke saath.
    // "$ne" ka matlab: sirf tab jodo jab ye user pehle se na ho (do request ek saath aayein to bhi ek hi baar judega)
    if (room.joinMode === "open") {
      await Room.updateOne(
        { _id: room._id, "members.user": { $ne: req.user._id } },
        { $push: { members: { user: req.user._id, role: room.defaultRole } } },
      );

      const updated = await Room.findById(room._id);
      const me = findMember(updated, req.user._id);
      return res.status(200).json({
        status: "joined",
        message: "You joined the room.",
        room: formatRoom(updated, me ? me.role : room.defaultRole),
      });
    }

    // 5b. Approval room: request banao. Pehle se pending ho to dobara nahi banti.
    try {
      await JoinRequest.create({ room: room._id, user: req.user._id });
    } catch (error) {
      if (error.code !== 11000) throw error; // 11000 = pehle se pending request hai, wahi theek hai
    }

    return res.status(202).json({
      status: "pending",
      message: "Request sent. Wait for the admin to accept.",
      room: { roomId: room.roomId, name: room.name },
    });
  } catch (error) {
    console.error("Join room error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// GET /api/rooms/:roomId/join-status
// Jawab: { status: "member" | "pending" | "rejected" | "none" }
export async function getJoinStatus(req, res) {
  try {
    const roomId = String(req.params.roomId || "").toUpperCase();
    const room = await Room.findOne({ roomId }).select("members");

    if (!room) return res.status(200).json({ status: "none" });
    if (findMember(room, req.user._id))
      return res.status(200).json({ status: "member" });

    // Is room ke liye is user ki sabse nayi request
    const latest = await JoinRequest.findOne({
      room: room._id,
      user: req.user._id,
    }).sort({ createdAt: -1 });

    if (latest && latest.status === "pending")
      return res.status(200).json({ status: "pending" });
    if (latest && latest.status === "rejected")
      return res.status(200).json({ status: "rejected" });
    return res.status(200).json({ status: "none" });
  } catch (error) {
    console.error("Join status error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}

// DELETE /api/rooms/:roomId/join-requests/me
// Apni pending request wapas lena
export async function cancelJoinRequest(req, res) {
  try {
    const roomId = String(req.params.roomId || "").toUpperCase();
    const room = await Room.findOne({ roomId }).select("_id");

    const cancelled = room
      ? await JoinRequest.findOneAndUpdate(
          { room: room._id, user: req.user._id, status: "pending" },
          { status: "cancelled", resolvedAt: new Date() },
        )
      : null;

    if (!cancelled) {
      return res.status(404).json({ message: "No pending request found." });
    }

    return res.status(200).json({ message: "Request cancelled." });
  } catch (error) {
    console.error("Cancel request error:", error.message);
    return res
      .status(500)
      .json({ message: "Something went wrong. Please try again." });
  }
}
