// Rooms se jude API calls.

import api from "./axiosInstance.js";

export const createRoomRequest = (data) => api.post("/rooms", data);
export const getMyRoomsRequest = () => api.get("/rooms");

// Join: { roomId, code }
export const joinRoomRequest = (data) => api.post("/rooms/join", data);
export const getJoinStatusRequest = (roomId) =>
  api.get(`/rooms/${roomId}/join-status`);
export const cancelJoinRequestRequest = (roomId) =>
  api.delete(`/rooms/${roomId}/join-requests/me`);
