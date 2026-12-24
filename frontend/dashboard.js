const API_URL = "https://smart-xerox-shop.onrender.com";

const token = sessionStorage.getItem("adminToken");

if (!token) {
    window.location.href = "login.html";
}

let allFiles = [];

async function loadFiles() {
    const fileList = document.getElementById("fileList");
    fileList.textContent = "Loading documents...";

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

        if (!response.ok) {
            throw new Error(result.message || "Could not load files");
        }

        allFiles = result.files || [];
        displayFiles();

    } catch (error) {
        fileList.textContent = "Error: " + error.message;
    }
}

// Group files uploaded together
function displayFiles() {
    const fileList = document.getElementById("fileList");
    const searchInput = document.getElementById("customerSearch");

    const searchValue = searchInput.value.trim().toLowerCase();

    fileList.innerHTML = "";

    const filteredFiles = allFiles.filter(file =>
        (file.customerRegId || "").toLowerCase().includes(searchValue)
    );

    if (filteredFiles.length === 0) {
        fileList.textContent = searchValue
            ? "No files found for this Registration ID."
            : "No documents received yet.";
        return;
    }

    const groups = {};

    filteredFiles.forEach(file => {
        const groupKey = file.batchId || file.id;

        if (!groups[groupKey]) {
            groups[groupKey] = [];
        }

        groups[groupKey].push(file);
    });

    Object.values(groups).forEach(files => {
        const group = document.createElement("div");

        group.style.padding = "18px";
        group.style.margin = "15px 0";
        group.style.border = "1px solid #ccc";
        group.style.borderRadius = "12px";
        group.style.background = "#fff";

        const heading = document.createElement("h3");
        heading.textContent =
            "Registration ID: " +
            (files[0].customerRegId || "Not available");

        group.appendChild(heading);

        const count = document.createElement("p");
        count.textContent = files.length + " file(s) in this upload";
        group.appendChild(count);

        const uploaded = document.createElement("p");
        uploaded.textContent =
            "Uploaded: " +
            new Date(files[0].uploadedAt).toLocaleString();

        group.appendChild(uploaded);

        files.forEach(file => {
            const item = document.createElement("div");

            item.style.padding = "12px";
            item.style.margin = "10px 0";
            item.style.border = "1px solid #e0e0e0";
            item.style.borderRadius = "8px";

            const name = document.createElement("p");
            name.textContent = "📄 " + file.name;

            const timer = document.createElement("p");
            timer.className = "countdown";
            timer.dataset.expires = file.expiresAt;

            const download = document.createElement("button");
            download.textContent = "Download";
            download.className = "btn";
            download.onclick = () => downloadFile(file);

            const printButton = document.createElement("button");
            printButton.textContent = "Print";
            printButton.className = "btn";
            printButton.style.marginLeft = "8px";
            printButton.onclick = () => printFile(file);

            const deleteButton = document.createElement("button");
            deleteButton.textContent = "Delete";
            deleteButton.className = "btn";
            deleteButton.style.marginLeft = "8px";
            deleteButton.onclick = () => deleteFile(file.id);

            item.appendChild(name);
            item.appendChild(timer);
            item.appendChild(download);
            item.appendChild(printButton);
            item.appendChild(deleteButton);

            group.appendChild(item);
        });

        fileList.appendChild(group);
    });

    updateCountdowns();
}

// Search by Registration ID
document.getElementById("customerSearch").addEventListener(
    "input",
    displayFiles
);

// Remaining time
function updateCountdowns() {
    document.querySelectorAll(".countdown").forEach(timer => {
        const expiry = new Date(timer.dataset.expires).getTime();
        const remaining = expiry - Date.now();

        if (remaining <= 0) {
            timer.textContent =
                "Expired - Waiting for automatic deletion";
            return;
        }

        const hours = Math.floor(
            remaining / (1000 * 60 * 60)
        );

        const minutes = Math.floor(
            (remaining / (1000 * 60)) % 60
        );

        const seconds = Math.floor(
            (remaining / 1000) % 60
        );

        timer.textContent =
            `Time remaining: ${hours}h ${minutes}m ${seconds}s`;
    });
}

setInterval(updateCountdowns, 1000);

// Download file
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

        setTimeout(() => URL.revokeObjectURL(url), 1000);

    } catch (error) {
        alert(error.message);
    }
}

// Delete file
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

// Print file
async function printFile(file) {
    const extension = file.name.split(".").pop().toLowerCase();

    const printable = ["pdf", "jpg", "jpeg", "png"];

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
                    <script>
                        window.onload = function() {
                            setTimeout(() => window.print(), 1000);
                        };
                    <\/script>
                </body>
                </html>
            `);
        } else {
            printWindow.document.write(`
                <html>
                <body style="margin:0;text-align:center">
                    <img src="${url}"
                        style="max-width:100%;max-height:100vh">
                    <script>
                        window.onload = function() {
                            window.print();
                        };
                    <\/script>
                </body>
                </html>
            `);
        }

        printWindow.document.close();

    } catch (error) {
        printWindow.close();
        alert("Print error: " + error.message);
    }
}

// Logout
function logout() {
    sessionStorage.removeItem("adminToken");
    window.location.href = "login.html";
}

loadFiles();