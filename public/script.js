
const searchInput = document.getElementById("searchInput");
const gameCards = document.querySelectorAll(".game-card");
const categoryButtons = document.querySelectorAll(
    ".sidebar button[data-category]"
);
const exploreBtn = document.getElementById("exploreBtn");
const gamesSection = document.getElementById("games");
const noResults = document.getElementById("noResults");

let currentCategory = "all";

// Filter Games
function filterGames() {

    const searchText = searchInput.value.toLowerCase().trim();
    let visibleCount = 0;

    gameCards.forEach(card => {

        const gameName = card.querySelector("h3")
            .textContent.toLowerCase();

        const categories = card.dataset.category.split(" ");

        const matchesSearch =
            gameName.includes(searchText);

        const matchesCategory =
            currentCategory === "all" ||
            categories.includes(currentCategory);

        if (matchesSearch && matchesCategory) {
            card.style.display = "";
            visibleCount++;
        } else {
            card.style.display = "none";
        }

    });

    noResults.style.display =
        visibleCount === 0 ? "block" : "none";
}

// Search Bar
searchInput.addEventListener("input", filterGames);

// Sidebar Categories
categoryButtons.forEach(button => {

    button.addEventListener("click", () => {

        categoryButtons.forEach(btn => {
            btn.classList.remove("active");
        });

        button.classList.add("active");

        currentCategory = button.dataset.category;

        filterGames();

    });

});

// Explore Games
exploreBtn.addEventListener("click", () => {

    gamesSection.scrollIntoView({
        behavior: "smooth"
    });

});

console.log("NIGHTOWLS loaded successfully!");
// Open Games
gameCards.forEach(card => {

    card.addEventListener("click", () => {

        const gameURL = card.dataset.url;

        if (gameURL) {
            window.location.href = gameURL;
        } else {
            alert("This game is coming soon!");
        }

    });

});

