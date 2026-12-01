// backend/src/routes/roomRoutes.js
// /api/rooms/... ke URLs. Saare routes ke liye login zaroori hai.

import { Router } from "express";
import {
  createRoom,
  getMyRooms,
  joinRoom,
  getJoinStatus,
  cancelJoinRequest,
} from "../controllers/roomController.js";
import {
  getRoom,
  listJoinRequests,
  resolveJoinRequest,
  changeMemberRole,
  removeMember,
} from "../controllers/roomMemberController.js";
import { protect } from "../middleware/authMiddleware.js";
import { loadRoom, requireAdmin } from "../middleware/roomMiddleware.js";

const router = Router();

// Is file ke saare routes protect ke peeche
router.use(protect);

// Rooms banana, list, aur join (koi bhi logged-in user)
router.post("/", createRoom);
router.get("/", getMyRooms);
router.post("/join", joinRoom);

// Join ki apni request: member hona zaroori nahi
router.get("/:roomId/join-status", getJoinStatus);
router.delete("/:roomId/join-requests/me", cancelJoinRequest);

// Neeche ke routes: pehle loadRoom (member hona zaroori)
router.get("/:roomId", loadRoom, getRoom);

// Sirf admin ke liye: loadRoom ke baad requireAdmin
router.get("/:roomId/join-requests", loadRoom, requireAdmin, listJoinRequests);
router.patch(
  "/:roomId/join-requests/:requestId",
  loadRoom,
  requireAdmin,
  resolveJoinRequest,
);
router.patch(
  "/:roomId/members/:userId",
  loadRoom,
  requireAdmin,
  changeMemberRole,
);

// Admin kisi ko hataye, ya member khud chhode
router.delete("/:roomId/members/:userId", loadRoom, removeMember);

export default router;
