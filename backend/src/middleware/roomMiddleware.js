// Room se jude routes ke liye do guard:
//   loadRoom     : room dhoondta hai aur check karta hai ki user uska member hai
//   requireAdmin : check karta hai ki user room ka admin hai

import Room from "../models/Room.js";

// Ye middleware protect ke BAAD lagta hai, isliye req.user maujood hota hai.
export async function loadRoom(req, res, next) {
  try {
    const roomId = String(req.params.roomId || "").toUpperCase();
    const room = await Room.findOne({ roomId });
    const member = room
      ? room.members.find((m) => m.user.equals(req.user._id))
      : null;

    // Room na ho, ya user member na ho: jawab ek hi. Bahar wale ko pata nahi chalta ki ye room hai ya nahi.
    if (!room || !member) {
      return res.status(404).json({ message: "Room not found." });
    }

    // Aage ke functions ke liye room aur is user ka member record rakh do
    req.room = room;
    req.member = member;
    next();
  } catch (error) {
    console.error("Load room error:", error.message);
    return res.status(500).json({ message: "Something went wrong." });
  }
}

// Ye loadRoom ke BAAD lagta hai, isliye req.member maujood hota hai.
export function requireAdmin(req, res, next) {
  if (req.member.role !== "admin") {
    return res
      .status(403)
      .json({ message: "Only the room admin can do this." });
  }
  next();
}
