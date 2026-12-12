
const express = require("express");
const path = require("path");
const http = require("http");
const { randomInt } = require("crypto");
const { Server } = require("socket.io");

const setupSnakeMultiplayer = require("./multiplayer/snake");
const setupUnoMultiplayer = require("./multiplayer/uno");
const setupTycoonMultiplayer = require("./multiplayer/tycoon");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
setupSnakeMultiplayer(io);
setupUnoMultiplayer(io);
setupTycoonMultiplayer(io);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

// Store multiplayer rooms
const rooms = new Map();

// Winning combinations
const winningConditions = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6]
];

// Generate a unique room code
function generateRoomCode() {

    let code;

    do {
        code = randomInt(0, 2176782336)
            .toString(36)
            .toUpperCase()
            .padStart(6, "0");
    } while (rooms.has(code));

    return code;
}

// Send game state to both players
function updateRoom(code) {

    const room = rooms.get(code);

    if (room) {
        io.to(code).emit("gameUpdate", {
            code: code,
            board: room.board,
            currentPlayer: room.currentPlayer,
            winner: room.winner,
            winningLine: room.winningLine,
            playerCount: Object.keys(room.players).length,
            scores: room.scores
        });
    }
}

// Close a room when a player leaves
function leaveRoom(socket) {

    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) return;

    io.to(code).emit("roomClosed", "A player left the room.");

    for (const id of Object.keys(room.players)) {
        const playerSocket = io.sockets.sockets.get(id);

        if (playerSocket) {
            playerSocket.leave(code);
            delete playerSocket.data.roomCode;
        }
    }

    rooms.delete(code);
}

// Socket.IO connection
io.on("connection", (socket) => {

    console.log("Player connected:", socket.id);

    // Create a room
    socket.on("createRoom", () => {

        if (socket.data.roomCode) return;

        const code = generateRoomCode();

        rooms.set(code, {
            board: Array(9).fill(""),
            currentPlayer: "X",
            winner: null,
            winningLine: [],
            players: {
                [socket.id]: "X"
            },
            scores: {
                X: 0,
                O: 0,
                draw: 0
            }
        });

        socket.join(code);
        socket.data.roomCode = code;

        socket.emit("roomCreated", {
            code: code,
            symbol: "X"
        });

        updateRoom(code);
    });

    // Join a room
    socket.on("joinRoom", (roomCode) => {

        if (socket.data.roomCode) return;

        if (typeof roomCode !== "string") return;

        const code = roomCode.trim().toUpperCase();
        const room = rooms.get(code);

        if (!room) {
            socket.emit("roomError", "Room not found!");
            return;
        }

        if (Object.keys(room.players).length >= 2) {
            socket.emit("roomError", "Room is full!");
            return;
        }

        room.players[socket.id] = "O";

        socket.join(code);
        socket.data.roomCode = code;

        socket.emit("roomJoined", {
            code: code,
            symbol: "O"
        });

        updateRoom(code);
    });

    // Handle player moves
    socket.on("makeMove", (index) => {

        const code = socket.data.roomCode;
        const room = rooms.get(code);

        if (!room || room.winner) return;

        if (Object.keys(room.players).length !== 2) return;

        if (!Number.isInteger(index) ||
            index < 0 || index > 8) return;

        const player = room.players[socket.id];

        if (player !== room.currentPlayer) return;

        if (room.board[index] !== "") return;

        room.board[index] = player;

        // Check winner
        for (const condition of winningConditions) {

            const [a, b, c] = condition;

            if (
                room.board[a] !== "" &&
                room.board[a] === room.board[b] &&
                room.board[a] === room.board[c]
            ) {
                room.winner = player;
                room.winningLine = condition;
                room.scores[player]++;

                updateRoom(code);
                return;
            }
        }

        // Check draw
        if (!room.board.includes("")) {

            room.winner = "draw";
            room.scores.draw++;

            updateRoom(code);
            return;
        }

        // Switch turns
        room.currentPlayer =
            room.currentPlayer === "X" ? "O" : "X";

        updateRoom(code);
    });

    // Restart the match
    socket.on("restartGame", () => {

        const code = socket.data.roomCode;
        const room = rooms.get(code);

        if (!room || !room.winner) return;

        room.board = Array(9).fill("");
        room.currentPlayer = "X";
        room.winner = null;
        room.winningLine = [];

        updateRoom(code);
    });

    // Leave room
    socket.on("leaveRoom", () => {
        leaveRoom(socket);
    });

    // Handle disconnection
    socket.on("disconnect", () => {

        leaveRoom(socket);

        console.log("Player disconnected:", socket.id);
    });

});

// Start server
server.listen(PORT, "0.0.0.0", () => {
    console.log(`NIGHTOWLS server running on port ${PORT}`);
    console.log("Socket.IO multiplayer is ready!");
});
