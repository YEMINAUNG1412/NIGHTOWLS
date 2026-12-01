
const cells = document.querySelectorAll(".cell");
const statusText = document.getElementById("status");
const restartBtn = document.getElementById("restartBtn");
const resetBtn = document.getElementById("resetBtn");

let board = Array(9).fill("");
let currentPlayer = "X";
let gameActive = true;

let scoreX = 0;
let scoreO = 0;
let scoreDraw = 0;

// All possible winning combinations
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

// Handle a player's move
function handleMove(event) {

    const cell = event.currentTarget;
    const index = Number(cell.dataset.index);

    if (board[index] !== "" || !gameActive) {
        return;
    }

    board[index] = currentPlayer;

    cell.textContent = currentPlayer;
    cell.classList.add(currentPlayer.toLowerCase());
    cell.disabled = true;

    checkResult();
}

// Check for a winner or draw
function checkResult() {

    for (const condition of winningConditions) {

        const [a, b, c] = condition;

        if (
            board[a] !== "" &&
            board[a] === board[b] &&
            board[a] === board[c]
        ) {
            statusText.textContent =
                `Player ${currentPlayer} wins! 🎉`;

            condition.forEach(index => {
                cells[index].classList.add("winner");
            });

            if (currentPlayer === "X") {
                scoreX++;
            } else {
                scoreO++;
            }

            gameActive = false;

            updateScores();
            disableBoard();
            return;
        }
    }

    // Check for a draw
    if (!board.includes("")) {

        statusText.textContent = "It's a draw!";
        scoreDraw++;
        gameActive = false;

        updateScores();
        disableBoard();
        return;
    }

    // Switch players
    currentPlayer = currentPlayer === "X" ? "O" : "X";

    statusText.textContent =
        `Player ${currentPlayer}'s turn`;
}

// Disable the game board
function disableBoard() {

    cells.forEach(cell => {
        cell.disabled = true;
    });
}

// Update the scoreboard
function updateScores() {

    document.getElementById("scoreX").textContent = scoreX;
    document.getElementById("scoreO").textContent = scoreO;
    document.getElementById("scoreDraw").textContent = scoreDraw;
}

// Start another match
function restartGame() {

    board = Array(9).fill("");
    currentPlayer = "X";
    gameActive = true;

    statusText.textContent = "Player X's turn";

    cells.forEach(cell => {

        cell.textContent = "";
        cell.classList.remove("x", "o", "winner");
        cell.disabled = false;

    });
}

// Reset all scores
function resetScores() {

    scoreX = 0;
    scoreO = 0;
    scoreDraw = 0;

    updateScores();
    restartGame();
}

// Event listeners
cells.forEach(cell => {
    cell.addEventListener("click", handleMove);
});

restartBtn.addEventListener("click", restartGame);
resetBtn.addEventListener("click", resetScores);
