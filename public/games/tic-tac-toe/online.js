
// Connect to Socket.IO server
const socket = io();

// Lobby elements
const lobby = document.getElementById("lobby");
const onlineGame = document.getElementById("onlineGame");

const createRoomBtn = document.getElementById("createRoomBtn");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const roomInput = document.getElementById("roomInput");
const roomMessage = document.getElementById("roomMessage");

// Game elements
const roomCode = document.getElementById("roomCode");
const playerSymbol = document.getElementById("playerSymbol");
const copyCodeBtn = document.getElementById("copyCodeBtn");
const statusText = document.getElementById("status");

const cells = document.querySelectorAll(".cell");
const restartBtn = document.getElementById("restartBtn");
const leaveRoomBtn = document.getElementById("leaveRoomBtn");

// Player information
let currentRoom = null;
let mySymbol = null;
let gameState = null;

// Disable lobby buttons until connected
createRoomBtn.disabled = true;
joinRoomBtn.disabled = true;

// Server connection
socket.on("connect", () => {

    createRoomBtn.disabled = false;
    joinRoomBtn.disabled = false;

    roomMessage.textContent = "";

});

// Create a private room
createRoomBtn.addEventListener("click", () => {

    if (!socket.connected || currentRoom) return;

    roomMessage.textContent = "";
    socket.emit("createRoom");

});

// Join an existing room
joinRoomBtn.addEventListener("click", () => {

    if (!socket.connected || currentRoom) return;

    const code = roomInput.value.trim().toUpperCase();

    if (!/^[A-Z0-9]{6}$/.test(code)) {
        roomMessage.textContent =
            "Please enter a valid 6-character room code.";
        return;
    }

    roomMessage.textContent = "";
    socket.emit("joinRoom", code);

});

// Allow Enter key to join a room
roomInput.addEventListener("keydown", event => {

    if (event.key === "Enter") {
        joinRoomBtn.click();
    }

});

// Room successfully created
socket.on("roomCreated", data => {
    enterGame(data);
});

// Room successfully joined
socket.on("roomJoined", data => {
    enterGame(data);
});

// Enter online game
function enterGame(data) {

    currentRoom = data.code;
    mySymbol = data.symbol;
    gameState = null;

    lobby.hidden = true;
    onlineGame.hidden = false;

    roomCode.textContent = currentRoom;
    playerSymbol.textContent = `You are Player ${mySymbol}`;

    copyCodeBtn.textContent = "Copy Room Code";
    statusText.textContent = "Waiting for opponent...";

    cells.forEach(cell => {
        cell.textContent = "";
        cell.classList.remove("x", "o", "winner");
        cell.disabled = true;
    });

    restartBtn.disabled = true;

}

// Display room errors
socket.on("roomError", message => {

    roomMessage.textContent = message;

});

// Copy room code
copyCodeBtn.addEventListener("click", async () => {

    if (!currentRoom) return;

    try {
        await navigator.clipboard.writeText(currentRoom);
        copyCodeBtn.textContent = "Copied!";
    } catch (error) {
        alert(`Your room code is: ${currentRoom}`);
    }

});

// Send player moves to server
cells.forEach(cell => {

    cell.addEventListener("click", () => {

        if (!socket.connected || !gameState) return;

        const index = Number(cell.dataset.index);

        if (
            gameState.playerCount !== 2 ||
            gameState.winner ||
            gameState.currentPlayer !== mySymbol ||
            gameState.board[index] !== ""
        ) {
            return;
        }

        socket.emit("makeMove", index);

    });

});

// Receive game updates from server
socket.on("gameUpdate", data => {

    if (data.code !== currentRoom) return;

    gameState = data;

    // Update game board
    cells.forEach((cell, index) => {

        cell.textContent = data.board[index];

        cell.classList.remove("x", "o", "winner");

        if (data.board[index] === "X") {
            cell.classList.add("x");
        }

        if (data.board[index] === "O") {
            cell.classList.add("o");
        }

        if (data.winningLine.includes(index)) {
            cell.classList.add("winner");
        }

        // Prevent invalid moves
        cell.disabled =
            data.board[index] !== "" ||
            data.playerCount !== 2 ||
            data.currentPlayer !== mySymbol ||
            data.winner !== null;

    });

    // Update scoreboard
    document.getElementById("scoreX").textContent =
        data.scores.X;

    document.getElementById("scoreO").textContent =
        data.scores.O;

    document.getElementById("scoreDraw").textContent =
        data.scores.draw;

    // Update game status
    if (data.playerCount < 2) {

        statusText.textContent =
            "Waiting for opponent...";

    } else if (data.winner === "draw") {

        statusText.textContent = "It's a draw!";

    } else if (data.winner === mySymbol) {

        statusText.textContent = "You win! 🎉";

    } else if (data.winner) {

        statusText.textContent = "You lose!";

    } else if (data.currentPlayer === mySymbol) {

        statusText.textContent = "Your turn!";

    } else {

        statusText.textContent = "Opponent's turn...";

    }

    // Enable rematch only after game ends
    restartBtn.disabled =
        !data.winner || data.playerCount !== 2;

});

// Restart the match
restartBtn.addEventListener("click", () => {

    if (socket.connected && currentRoom && gameState?.winner) {
        socket.emit("restartGame");
    }

});

// Leave the room
leaveRoomBtn.addEventListener("click", () => {

    if (socket.connected && currentRoom) {
        socket.emit("leaveRoom");
    }

});

// Return to lobby
function returnToLobby(message) {

    currentRoom = null;
    mySymbol = null;
    gameState = null;

    onlineGame.hidden = true;
    lobby.hidden = false;

    roomInput.value = "";
    roomMessage.textContent = message;

}

// Room closed by server
socket.on("roomClosed", message => {

    returnToLobby(message);

});

// Handle disconnection
socket.on("disconnect", () => {

    returnToLobby("Disconnected from the server.");

    createRoomBtn.disabled = true;
    joinRoomBtn.disabled = true;

});

// Handle connection errors
socket.on("connect_error", () => {

    roomMessage.textContent =
        "Unable to connect to the server.";

    createRoomBtn.disabled = true;
    joinRoomBtn.disabled = true;

});
