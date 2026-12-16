const loginForm = document.getElementById("loginForm");
const loginStatus = document.getElementById("loginStatus");

loginForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const username = document.getElementById("username").value;
    const password = document.getElementById("password").value;

    loginStatus.textContent = "Logging in...";

    try {
        const response = await fetch("https://smart-xerox-shop.onrender.com/api/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ username, password })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message);
        }

        sessionStorage.setItem("adminToken", result.token);

        window.location.href = "dashboard.html";

    } catch(error) {
        loginStatus.textContent = error.message;
    }
});