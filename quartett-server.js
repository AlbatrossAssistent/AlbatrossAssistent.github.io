"use strict";
const crypto = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");
const rules = require("./public/quartett-engine");
const deck = require("./public/quartett.json");

// A room is one host, one single-use invitation and at most one guest.
// Deck order and the unrevealed draw stay here for the lifetime of the match.
module.exports = function quartettServer() {
  const server = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const waiting = new Map();
  function send(ws, data) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  }
  function close(room, message) {
    if (!room || room.closed) return;
    room.closed = true;
    clearTimeout(room.timer);
    waiting.delete(room.id);
    for (const ws of room.seats) {
      send(ws, { type: "end", message });
      ws.close();
    }
  }
  function touch(room) {
    clearTimeout(room.timer);
    room.timer = setTimeout(() => close(room, "The table expired after 15 minutes without a move."), 900000);
    room.timer.unref();
  }
  function broadcast(room) {
    touch(room);
    room.seats.forEach((ws, i) => send(ws, { type: "state", game: rules.view(room.game, i) }));
  }
  server.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => (ws.isAlive = true));
    let room, seat;
    const hello = setTimeout(() => ws.close(), 15000);
    hello.unref();
    function reject(message) {
      send(ws, { type: "end", message });
      ws.close();
    }
    ws.on("error", () => ws.terminate());
    if (server.clients.size > 512) return reject("All tables are busy. Try again later.");
    ws.on("close", () => {
      clearTimeout(hello);
      close(room, "Your opponent left the table.");
    });
    ws.on("message", (raw) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return reject("Invalid request.");
      }
      if (!m || typeof m !== "object") return reject("Invalid request.");
      if (!room) {
        clearTimeout(hello);
        if (m.deck !== deck.id) return reject("Deck version changed. Reload the game.");
        if (m.type === "create" && rules.limits.includes(m.limit)) {
          room = { id: crypto.randomBytes(18).toString("base64url"), seats: [ws], limit: m.limit };
          seat = 0;
          waiting.set(room.id, room);
          touch(room);
          send(ws, { type: "invite", id: room.id });
        } else if (m.type === "join" && waiting.has(m.id)) {
          room = waiting.get(m.id);
          waiting.delete(m.id);
          seat = 1;
          room.seats.push(ws);
          room.game = rules.create(deck, room.limit, (n) => crypto.randomInt(n));
          broadcast(room);
        } else reject("This invitation is invalid, expired or already used.");
        return;
      }
      if (room.closed || !room.game || room.game.round !== m.round) return;
      const g = room.game;
      if (m.type === "pick" && rules.play(deck, g, seat, m.key)) broadcast(room);
      if (m.type === "next" && rules.next(g, seat)) broadcast(room);
      if (m.type === "again" && g.winner !== null && !g.ready[seat]) {
        g.ready[seat] = true;
        if (g.ready.every(Boolean)) room.game = rules.create(deck, room.limit, (n) => crypto.randomInt(n));
        broadcast(room);
      }
    });
  });
  return server;
};
