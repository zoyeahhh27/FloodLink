const { Server } = require("socket.io");
const { authenticateToken, lookupSession } = require("./middleware/auth");
let io;

function initSocket(server, allowedOrigins) {
  io = new Server(server, {
    cors: { origin: allowedOrigins, methods: ["GET", "POST"] },
    allowRequest: (req, callback) => callback(null, !req.headers.origin || allowedOrigins.includes(req.headers.origin)),
    maxHttpBufferSize: 8192,
  });
  io.use(async (socket, next) => {
    try {
      const auth = await authenticateToken(socket.handshake.auth?.token);
      if (!auth || auth.user.role !== "responder") return next(new Error("Unauthorized responder session"));
      socket.data.sessionId = auth.session._id;
      socket.data.expiresAt = auth.session.expiresAt.getTime();
      next();
    } catch {
      next(new Error("Authorization unavailable"));
    }
  });
  io.on("connection", socket => {
    socket.join("responders");
    socket.join("session:" + socket.data.sessionId);
    const timer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiresAt - Date.now()));
    socket.on("disconnect", () => clearTimeout(timer));
    // This socket is receive-only. All state changes use guarded REST APIs.
    socket.use((_packet, next) => next(new Error("Client events disabled")));
    socket.on("error", () => socket.disconnect(true));
  });
  return io;
}

function disconnectSession(id) {
  io?.in("session:" + id).disconnectSockets(true);
}

// Revalidate each recipient before disclosing emergency data, including after account revocation.
// Notification failures must not change the successful database write into a failed SOS.
async function notifyResponders(event, payload) {
  if (!io) return;
  try {
    const sockets = await io.in("responders").fetchSockets();
    await Promise.all(sockets.map(async socket => {
      try {
        const auth = await lookupSession(socket.data.sessionId);
        if (auth?.user.role === "responder") socket.emit(event, payload);
        else socket.disconnect(true);
      } catch {
        socket.disconnect(true);
      }
    }));
  } catch {
    console.error("Responder notification unavailable; REST resync required.");
  }
}

module.exports = { initSocket, disconnectSession, notifyResponders };
