const API_URL = "https://smart-xerox-shop.onrender.com";

const token = sessionStorage.getItem("adminToken");

if (!token) {
    window.location.href = "login.html";
}

async function loadFiles() {
    const fileList = document.getElementById("fileList");
    fileList.innerHTML = "Loading documents...";

    try {
        const response = await fetch(`${API_URL}/api/files`, {
            headers: {
                "Authorization": `Bearer ${token}`
            }
        });

        if (response.status === 401 || response.status === 403) {
            sessionStorage.removeItem("adminToken");
            window.location.href = "login.html";
            return;
        }

        const result = await response.json();
        const files = result.files || [];

        if (files.length === 0) {
            fileList.innerHTML = "<p>No documents received yet.</p>";
            return;
        }

        fileList.innerHTML = "";

        files.forEach(file => {
            const item = document.createElement("div");
            item.style.padding = "15px";
            item.style.margin = "10px 0";
            item.style.border = "1px solid #ccc";
            item.style.borderRadius = "8px";

            const name = document.createElement("p");
            name.textContent = file.name;

            const uploaded = document.createElement("p");
            uploaded.textContent =
                "Uploaded: " + new Date(file.uploadedAt).toLocaleString();

            const timer = document.createElement("p");
            timer.dataset.expires = file.expiresAt;
            timer.className = "countdown";

            const download = document.createElement("button");
            download.textContent = "Download";
            download.className = "btn";
            download.onclick = () => downloadFile(file);

            const printButton = document.createElement("button");
            printButton.textContent = "Print";
            printButton.className = "btn";
            printButton.style.marginLeft = "10px";
            printButton.onclick = () => printFile(file);

            const deleteButton = document.createElement("button");
            deleteButton.textContent = "Delete";
            deleteButton.className = "btn";
            deleteButton.style.marginLeft = "10px";
            deleteButton.onclick = () => deleteFile(file.id);

            item.appendChild(name);
            item.appendChild(uploaded);
            item.appendChild(timer);
            item.appendChild(download);
            item.appendChild(printButton);
            item.appendChild(deleteButton);

            fileList.appendChild(item);
        });

        updateCountdowns();

    } catch (error) {
        fileList.textContent = "Error: " + error.message;
    }
}

// Update remaining time every second
function updateCountdowns() {
    document.querySelectorAll(".countdown").forEach(timer => {
        const expiry = new Date(timer.dataset.expires).getTime();
        const remaining = expiry - Date.now();

        if (remaining <= 0) {
            timer.textContent = "Expired - Waiting for automatic deletion";
            return;
        }

        const hours = Math.floor(remaining / (1000 * 60 * 60));
        const minutes = Math.floor((remaining / (1000 * 60)) % 60);
        const seconds = Math.floor((remaining / 1000) % 60);

        timer.textContent =
            `Time remaining: ${hours}h ${minutes}m ${seconds}s`;
    });
}

setInterval(updateCountdowns, 1000);

// Download
async function downloadFile(file) {
    try {
        const response = await fetch(
            `${API_URL}${file.downloadUrl}`,
            {
                headers: {
                    "Authorization": `Bearer ${token}`
                }
            }
        );

        if (!response.ok) {
            throw new Error("Download failed");
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.href = url;
        link.download = file.name;
        link.click();

        URL.revokeObjectURL(url);

    } catch (error) {
        alert(error.message);
    }
}

// Delete
async function deleteFile(id) {
    if (!confirm("Are you sure you want to delete this document?")) {
        return;
    }

    try {
        const response = await fetch(
            `${API_URL}/api/files/${encodeURIComponent(id)}`,
            {
                method: "DELETE",
                headers: {
                    "Authorization": `Bearer ${token}`
                }
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Delete failed");
        }

        alert("Document deleted successfully!");
        loadFiles();

    } catch (error) {
        alert(error.message);
    }
}

// Logout
function logout() {
    sessionStorage.removeItem("adminToken");
    window.location.href = "login.html";
}

loadFiles();
async function printFile(file) {
    const extension = file.name.split(".").pop().toLowerCase();

    const printable = [
        "pdf", "jpg", "jpeg", "png"
    ];

    if (!printable.includes(extension)) {
        alert("This file needs PDF conversion before printing.");
        return;
    }

    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        alert("Please allow pop-ups to print.");
        return;
    }

    try {
        const response = await fetch(
            `${API_URL}/api/download/${encodeURIComponent(file.id)}`,
            {
                headers: {
                    "Authorization": `Bearer ${token}`
                }
            }
        );

        if (!response.ok) {
            throw new Error("Unable to load file");
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);

        if (extension === "pdf") {
            printWindow.document.write(`
                <html>
                <body style="margin:0">
                    <iframe id="printFrame"
                        src="${url}"
                        style="width:100%;height:100vh;border:0">
                    </iframe>
                </body>
                </html>
            `);

            printWindow.document.close();

            printWindow.onload = () => {
                setTimeout(() => {
                    printWindow.print();
                }, 1000);
            };
        } else {
            printWindow.document.write(`
                <html>
                <body style="margin:0;text-align:center">
                    <img id="printImage" src="${url}"
                        style="max-width:100%;max-height:100vh">
                    <script>
                        window.onload = function() {
                            window.print();
                        };
                    <\/script>
                </body>
                </html>
            `);

            printWindow.document.close();
        }

    } catch (error) {
        printWindow.close();
        alert("Print error: " + error.message);
    }
}
