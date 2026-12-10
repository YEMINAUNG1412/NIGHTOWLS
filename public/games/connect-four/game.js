
const ROWS = 6;
const COLS = 7;

const boardElement = document.getElementById("board");
const statusText = document.getElementById("status");

const restartBtn = document.getElementById("restartBtn");
const resetBtn = document.getElementById("resetBtn");

let board = [];
let currentPlayer = "red";
let gameActive = true;
let animating = false;
let animationTimer;

let scoreRed = 0;
let scoreYellow = 0;
let scoreDraw = 0;

// Create an empty board
function createBoard() {

    board = Array.from(
        { length: ROWS },
        () => Array(COLS).fill("")
    );

    boardElement.innerHTML = "";

    for (let row = 0; row < ROWS; row++) {

        for (let col = 0; col < COLS; col++) {

            const cell = document.createElement("button");

            cell.classList.add("cell");
            cell.dataset.row = row;
            cell.dataset.col = col;

            cell.setAttribute(
                "aria-label",
                `Drop disc in column ${col + 1}`
            );

            cell.addEventListener("click", () => {
                dropDisc(col);
            });

            boardElement.appendChild(cell);
        }
    }
}

// Drop a disc into a column
function dropDisc(col) {

    if (!gameActive || animating) return;

    // Search from bottom to top
    for (let row = ROWS - 1; row >= 0; row--) {

        if (board[row][col] === "") {

            board[row][col] = currentPlayer;

            const cell = getCell(row, col);
            const disc = document.createElement("div");

            disc.classList.add("disc", currentPlayer, "drop");

            const gap = parseFloat(
                getComputedStyle(boardElement).rowGap
            ) || 0;

            const distance =
                row * (cell.offsetHeight + gap);

            disc.style.setProperty(
                "--drop-distance",
                `-${distance}px`
            );

            cell.appendChild(disc);

            animating = true;

            animationTimer = setTimeout(() => {

                disc.classList.remove("drop");
                animating = false;

                checkResult(row, col);

            }, 300);

            return;
        }
    }
}

// Find a specific HTML cell
function getCell(row, col) {

    return boardElement.children[row * COLS + col];
}

// Check winning directions
function checkWinner(row, col) {

    const directions = [
        [0, 1],     // Horizontal
        [1, 0],     // Vertical
        [1, 1],     // Diagonal
        [1, -1]     // Opposite diagonal
    ];

    for (const [dr, dc] of directions) {

        const connected = [[row, col]];

        // Check both sides of the placed disc
        for (const sign of [1, -1]) {

            let r = row + dr * sign;
            let c = col + dc * sign;

            while (
                r >= 0 && r < ROWS &&
                c >= 0 && c < COLS &&
                board[r][c] === currentPlayer
            ) {

                connected.push([r, c]);

                r += dr * sign;
                c += dc * sign;
            }
        }

        if (connected.length >= 4) {
            return connected;
        }
    }

    return null;
}

// Check match result
function checkResult(row, col) {

    const winningCells = checkWinner(row, col);

    if (winningCells) {

        gameActive = false;

        winningCells.forEach(([r, c]) => {
            getCell(r, c).classList.add("winner");
        });

        if (currentPlayer === "red") {

            scoreRed++;
            statusText.textContent = "Red Player Wins! 🎉";

        } else {

            scoreYellow++;
            statusText.textContent = "Yellow Player Wins! 🎉";

        }

        updateScores();
        disableBoard();

        return;
    }

    // Check for draw
    if (board.every(row => row.every(cell => cell !== ""))) {

        gameActive = false;
        scoreDraw++;

        statusText.textContent = "It's a draw!";
        statusText.style.color = "#ffffff";

        updateScores();
        disableBoard();

        return;
    }

    // Switch player
    currentPlayer =
        currentPlayer === "red" ? "yellow" : "red";

    updateStatus();
}

// Update player turn
function updateStatus() {

    if (currentPlayer === "red") {

        statusText.textContent = "Red Player's turn";
        statusText.style.color = "#ef4444";

    } else {

        statusText.textContent = "Yellow Player's turn";
        statusText.style.color = "#facc15";

    }
}

// Disable all cells
function disableBoard() {

    Array.from(boardElement.children).forEach(cell => {
        cell.disabled = true;
    });
}

// Update scores
function updateScores() {

    document.getElementById("scoreRed").textContent =
        scoreRed;

    document.getElementById("scoreYellow").textContent =
        scoreYellow;

    document.getElementById("scoreDraw").textContent =
        scoreDraw;
}

// Restart game
function restartGame() {

    clearTimeout(animationTimer);

    currentPlayer = "red";
    gameActive = true;
    animating = false;

    createBoard();
    updateStatus();
}

// Reset all scores
function resetScores() {

    scoreRed = 0;
    scoreYellow = 0;
    scoreDraw = 0;

    updateScores();
    restartGame();
}

// Button events
restartBtn.addEventListener("click", restartGame);
resetBtn.addEventListener("click", resetScores);

// Initialize game
createBoard();
updateStatus();
