
const API_URL = "https://smart-xerox-shop.onrender.com";
const token = sessionStorage.getItem("adminToken");

if (!token) {
    window.location.href = "login.html";
}

let allFiles = [];
let selectedFileIds = new Set();
let expiredHidden = new Set();

const PRINTABLE_TYPES = ["pdf", "jpg", "jpeg", "png", "webp"];
const IMAGE_TYPES = ["jpg", "jpeg", "png", "webp", "gif", "bmp"];

const $ = id => document.getElementById(id);

const BLUE = "#1769d2";
const DARK_BLUE = "#104a99";
const LIGHT_BLUE = "#eaf3ff";
const WHITE = "#ffffff";
const TEXT = "#172b4d";
const BORDER = "#d5e3f5";

function getExtension(name) {
    return (name || "").split(".").pop().toLowerCase();
}

function getExpiry(file) {
    return new Date(file.expiresAt).getTime();
}

function isExpired(file) {
    return !Number.isFinite(getExpiry(file)) ||
        getExpiry(file) <= Date.now();
}

function getDateKey(file) {
    const date = new Date(file.uploadedAt);

    if (isNaN(date.getTime())) return "Unknown Date";

    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function formatDate(dateValue) {
    const date = new Date(dateValue);

    return isNaN(date.getTime())
        ? "Date unavailable"
        : date.toLocaleString();
}

function authHeaders() {
    return {
        Authorization: `Bearer ${token}`
    };
}

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            ...authHeaders(),
            ...(options.headers || {})
        }
    });

    if (response.status === 401 || response.status === 403) {
        sessionStorage.removeItem("adminToken");
        window.location.href = "login.html";
        throw new Error("Session expired. Please login again.");
    }

    return response;
}

function styleDashboard() {
    document.body.style.background = "#f4f8ff";
    document.body.style.color = TEXT;
    document.body.style.fontFamily = "Arial, sans-serif";

    const fileList = $("fileList");

    if (fileList) {
        fileList.style.color = TEXT;
    }

    const search = $("customerSearch");

    if (search) {
        search.style.background = WHITE;
        search.style.color = TEXT;
        search.style.border = `1px solid ${BORDER}`;
        search.style.borderRadius = "8px";
        search.style.padding = "10px";
    }
}

function setupDashboardControls() {
    const fileList = $("fileList");

    if (!fileList) return;

    let toolbar = $("dashboardToolbar");

    if (!toolbar) {
        toolbar = document.createElement("div");
        toolbar.id = "dashboardToolbar";

        toolbar.style.cssText = `
            display:flex;
            flex-wrap:wrap;
            gap:10px;
            align-items:center;
            margin:15px 0;
            padding:12px;
            background:#ffffff;
            border:1px solid #d5e3f5;
            border-radius:10px;
        `;

        fileList.parentNode.insertBefore(toolbar, fileList);
    }

    function addButton(id, label, action) {
        let button = $(id);

        if (!button) {
            button = document.createElement("button");
            button.id = id;
            button.textContent = label;
            button.className = "btn";
            toolbar.appendChild(button);
        }

        button.onclick = action;
        styleButton(button);
    }

    addButton("refreshDashboard", "Refresh", loadFiles);

    addButton(
        "deleteSelected",
        "Delete Selected (0)",
        deleteSelectedFiles
    );

    let sort = $("fileSort");

    if (!sort) {
        sort = document.createElement("select");
        sort.id = "fileSort";

        [
            ["newest", "Newest First"],
            ["oldest", "Oldest First"],
            ["name", "File Name A-Z"]
        ].forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            sort.appendChild(option);
        });

        toolbar.appendChild(sort);
    }

    sort.style.cssText = `
        padding:9px;
        border:1px solid #d5e3f5;
        border-radius:7px;
        background:white;
        color:#172b4d;
    `;

    sort.onchange = displayFiles;

    const logoutButton = $("logoutButton");

    if (logoutButton) {
        logoutButton.onclick = logout;
        styleButton(logoutButton);
    }

    updateSelectedCount();
}

function styleButton(button) {
    button.style.cssText = `
        background:${BLUE};
        color:white;
        border:0;
        border-radius:7px;
        padding:9px 13px;
        margin:3px;
        cursor:pointer;
        font-weight:bold;
    `;
}

async function loadFiles() {
    const fileList = $("fileList");

    if (!fileList) return;

    fileList.textContent = "Loading documents...";

    try {
        const response = await apiRequest(`${API_URL}/api/files`);
        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Could not load files");
        }

        allFiles = (result.files || []).filter(file => {
            if (isExpired(file)) {
                expiredHidden.add(String(file.id));
                selectedFileIds.delete(String(file.id));
                return false;
            }

            return true;
        });

        displayFiles();

    } catch (error) {
        fileList.textContent = "Error: " + error.message;
    }
}

function getVisibleFiles() {
    const searchValue = ($("customerSearch")?.value || "")
        .trim()
        .toLowerCase();

    const sortValue = $("fileSort")?.value || "newest";

    let files = allFiles.filter(file =>
        !isExpired(file) &&
        !expiredHidden.has(String(file.id)) &&
        (file.customerRegId || "").toLowerCase().includes(searchValue)
    );

    if (sortValue === "oldest") {
        files.sort((a, b) =>
            new Date(a.uploadedAt) - new Date(b.uploadedAt)
        );
    } else if (sortValue === "name") {
        files.sort((a, b) =>
            (a.name || "").localeCompare(b.name || "")
        );
    } else {
        files.sort((a, b) =>
            new Date(b.uploadedAt) - new Date(a.uploadedAt)
        );
    }

    return files;
}

function displayFiles() {
    const fileList = $("fileList");

    if (!fileList) return;

    fileList.innerHTML = "";

    const files = getVisibleFiles();

    if (files.length === 0) {
        fileList.textContent = "No documents found.";
        return;
    }

    const groups = new Map();

    files.forEach(file => {
        const regId = file.customerRegId || "Not available";
        const key = `${getDateKey(file)}__${regId}`;

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key).push(file);
    });

    groups.forEach(groupFiles => {
        const group = document.createElement("section");

        group.style.cssText = `
            background:#ffffff;
            color:#172b4d;
            border:1px solid #c8dcf7;
            border-left:5px solid ${BLUE};
            border-radius:12px;
            padding:18px;
            margin:16px 0;
            box-shadow:0 2px 8px rgba(20,70,130,0.07);
        `;

        const firstFile = groupFiles[0];

        const heading = document.createElement("h3");
        heading.textContent =
            `Registration ID: ${firstFile.customerRegId || "Not available"}`;

        heading.style.color = DARK_BLUE;
        group.appendChild(heading);

        const date = document.createElement("p");
        date.textContent = `Date: ${getDateKey(firstFile)}`;
        group.appendChild(date);

        const count = document.createElement("p");
        count.textContent = `${groupFiles.length} file(s)`;
        group.appendChild(count);

        const actions = document.createElement("div");

        actions.style.cssText =
            "display:flex;gap:8px;flex-wrap:wrap;";

        const downloadAll = makeButton("Download All", () =>
            downloadAllFiles(groupFiles)
        );

        const printAll = makeButton("Print All", () =>
            printAllFiles(groupFiles)
        );

        const selectAll = makeButton("Select All", () => {
            groupFiles.forEach(file =>
                selectedFileIds.add(String(file.id))
            );

            displayFiles();
        });

        const deselectAll = makeButton("Deselect Group", () => {
            groupFiles.forEach(file =>
                selectedFileIds.delete(String(file.id))
            );

            displayFiles();
        });

        actions.append(
            downloadAll,
            printAll,
            selectAll,
            deselectAll
        );

        group.appendChild(actions);

        groupFiles.forEach(file => {
            const item = document.createElement("div");

            item.style.cssText = `
                background:#f4f8ff;
                border:1px solid #d5e3f5;
                border-radius:9px;
                padding:12px;
                margin-top:12px;
            `;

            const selectionRow = document.createElement("label");

            selectionRow.style.cssText =
                "display:flex;gap:8px;align-items:center;margin-bottom:8px;";

            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked =
                selectedFileIds.has(String(file.id));

            checkbox.onchange = () => {
                if (checkbox.checked) {
                    selectedFileIds.add(String(file.id));
                } else {
                    selectedFileIds.delete(String(file.id));
                }

                updateSelectedCount();
            };

            const name = document.createElement("span");
            name.textContent = file.name || "Unnamed file";
            name.style.fontWeight = "bold";
            name.style.color = DARK_BLUE;

            selectionRow.append(checkbox, name);
            item.appendChild(selectionRow);

            const uploaded = document.createElement("p");
            uploaded.textContent =
                "Uploaded: " + formatDate(file.uploadedAt);

            item.appendChild(uploaded);

            const timer = document.createElement("p");
            timer.className = "countdown";
            timer.dataset.expires = file.expiresAt;
            item.appendChild(timer);

            const buttons = document.createElement("div");

            buttons.style.cssText =
                "display:flex;gap:8px;flex-wrap:wrap;";

            buttons.append(
                makeButton("Download", () => downloadFile(file)),
                makeButton("Open / View", event => viewFile(file, event)),
                makeButton("Print", () => printFile(file)),
                makeButton("Delete", () => deleteFile(file.id))
            );

            item.appendChild(buttons);
            group.appendChild(item);
        });

        fileList.appendChild(group);
    });

    updateCountdowns();
    updateSelectedCount();
}

function makeButton(label, action) {
    const button = document.createElement("button");

    button.textContent = label;
    button.className = "btn";

    styleButton(button);

    button.onclick = event => action(event);

    return button;
}

function updateSelectedCount() {
    const button = $("deleteSelected");

    if (button) {
        button.textContent =
            `Delete Selected (${selectedFileIds.size})`;
    }
}

if ($("customerSearch")) {
    $("customerSearch").addEventListener("input", displayFiles);
}

function updateCountdowns() {
    let expiryFound = false;

    document.querySelectorAll(".countdown").forEach(timer => {
        const remaining =
            new Date(timer.dataset.expires).getTime() - Date.now();

        if (remaining <= 0) {
            timer.textContent = "Expired";
            expiryFound = true;
            return;
        }

        const hours = Math.floor(remaining / 3600000);
        const minutes = Math.floor((remaining % 3600000) / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);

        timer.textContent =
            `Time remaining: ${hours}h ${minutes}m ${seconds}s`;

        timer.style.color = BLUE;
        timer.style.fontWeight = "bold";
    });

    if (expiryFound) {
        allFiles.forEach(file => {
            if (isExpired(file)) {
                expiredHidden.add(String(file.id));
                selectedFileIds.delete(String(file.id));
            }
        });

        displayFiles();
    }
}

setInterval(updateCountdowns, 1000);

async function downloadFile(file) {
    try {
        await downloadFileForBulk(file);
    } catch (error) {
        alert(error.message);
    }
}

async function downloadFileForBulk(file) {
    const response = await apiRequest(
        `${API_URL}/api/download/${encodeURIComponent(file.id)}`
    );

    if (!response.ok) {
        throw new Error("Download failed");
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = file.name || "document";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function downloadAllFiles(files) {
    if (!confirm(`Download all ${files.length} files?`)) return;

    const failed = [];

    for (const file of files) {
        try {
            await downloadFileForBulk(file);
            await new Promise(resolve => setTimeout(resolve, 700));
        } catch {
            failed.push(file.name);
        }
    }

    alert(failed.length
        ? "Could not download:\n" + failed.join("\n")
        : "All files downloaded successfully!");
}

async function deleteFile(id) {
    if (!confirm("Are you sure you want to delete this document?")) {
        return;
    }

    try {
        const response = await apiRequest(
            `${API_URL}/api/files/${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Delete failed");
        }

        selectedFileIds.delete(String(id));

        alert("Document deleted successfully!");

        await loadFiles();

    } catch (error) {
        alert(error.message);
    }
}

async function deleteSelectedFiles() {
    const ids = [...selectedFileIds];

    if (ids.length === 0) {
        alert("Please select at least one file.");
        return;
    }

    if (!confirm(
        `Delete ${ids.length} selected file(s)? This cannot be undone.`
    )) {
        return;
    }

    const failed = [];

    for (const id of ids) {
        try {
            const response = await apiRequest(
                `${API_URL}/api/files/${encodeURIComponent(id)}`,
                { method: "DELETE" }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.message || "Delete failed");
            }

            selectedFileIds.delete(String(id));

        } catch (error) {
            failed.push(id);
        }
    }

    await loadFiles();

    if (failed.length) {
        alert(
            `${failed.length} file(s) could not be deleted. Please retry.`
        );
    } else {
        alert("Selected files deleted successfully!");
    }
}

async function printFile(file) {
    const extension = getExtension(file.name);

    if (!PRINTABLE_TYPES.includes(extension)) {
        alert("This file type is not supported for direct printing.");
        return;
    }

    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        alert("Please allow pop-ups to print.");
        return;
    }

    try {
        const response = await apiRequest(
            `${API_URL}/api/download/${encodeURIComponent(file.id)}`
        );

        if (!response.ok) {
            throw new Error("Unable to load file");
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);

        if (extension === "pdf") {
            printWindow.document.write(`
                <html><body style="margin:0">
                <iframe id="printFrame" src="${url}"
                    style="width:100%;height:100vh;border:0"></iframe>
                <script>
                    const frame = document.getElementById("printFrame");
                    frame.onload = () => setTimeout(() => {
                        frame.contentWindow.print();
                    }, 700);
                <\/script>
                </body></html>
            `);
        } else {
            printWindow.document.write(`
                <html><body style="margin:0;text-align:center">
                <img id="printImage" src="${url}"
                    style="max-width:100%;max-height:98vh">
                <script>
                    const img = document.getElementById("printImage");
                    img.onload = () => window.print();
                <\/script>
                </body></html>
            `);
        }

        printWindow.document.close();

    } catch (error) {
        printWindow.close();
        alert("Print error: " + error.message);
    }
}

async function printAllFiles(files) {
    const selected = [];

    for (const file of files) {
        const extension = getExtension(file.name);

        if (!PRINTABLE_TYPES.includes(extension)) {
            alert(`Skipped: ${file.name}\nUnsupported file type.`);
            continue;
        }

        if (confirm(
            `Print this file?\n\n${file.name}\nType: ${extension.toUpperCase()}`
        )) {
            selected.push(file);
        }
    }

    if (!selected.length) {
        alert("No files selected for printing.");
        return;
    }

    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        alert("Please allow pop-ups to print.");
        return;
    }

    printWindow.document.write(`
        <html>
        <head>
            <title>Print Documents</title>
            <style>
                body { margin:0; font-family:Arial; }
                .print-page {
                    min-height:95vh;
                    page-break-after:always;
                    break-after:page;
                    text-align:center;
                }
                img {
                    max-width:100%;
                    max-height:90vh;
                    object-fit:contain;
                }
                iframe {
                    width:100%;
                    height:95vh;
                    border:0;
                }
                @media print {
                    .print-page { page-break-after:always; }
                }
            </style>
        </head>
        <body>
            <h2 id="status">Preparing documents...</h2>
            <div id="printContent"></div>
        </body>
        </html>
    `);

    printWindow.document.close();

    const content =
        printWindow.document.getElementById("printContent");

    const urls = [];
    const failed = [];
    const waits = [];

    for (const file of selected) {
        try {
            const response = await apiRequest(
                `${API_URL}/api/download/${encodeURIComponent(file.id)}`
            );

            if (!response.ok) {
                throw new Error("Download failed");
            }

            const blob = await response.blob();
            const url = URL.createObjectURL(blob);

            urls.push(url);

            const extension = getExtension(file.name);
            const page = printWindow.document.createElement("div");

            page.className = "print-page";

            const heading = printWindow.document.createElement("h3");
            heading.textContent = file.name;
            page.appendChild(heading);

            if (extension === "pdf") {
                const frame =
                    printWindow.document.createElement("iframe");

                frame.src = url;
                page.appendChild(frame);

                waits.push(new Promise(resolve => {
                    frame.onload = resolve;
                    frame.onerror = resolve;
                    setTimeout(resolve, 10000);
                }));

            } else {
                const img =
                    printWindow.document.createElement("img");

                img.src = url;
                page.appendChild(img);

                waits.push(new Promise(resolve => {
                    img.onload = resolve;
                    img.onerror = resolve;
                    setTimeout(resolve, 10000);
                }));
            }

            content.appendChild(page);

        } catch {
            failed.push(file.name);
        }
    }

    await Promise.all(waits);

    if (failed.length) {
        alert("Could not load:\n" + failed.join("\n"));
    }

    if (!content.children.length) {
        printWindow.close();
        alert("No files could be prepared for printing.");
        return;
    }

    printWindow.document.getElementById("status").textContent =
        "Print Preview";

    printWindow.focus();
    printWindow.print();

    printWindow.onafterprint = () => {
        urls.forEach(url => URL.revokeObjectURL(url));
    };
}

async function viewFile(file, event) {
    const item = event.currentTarget.closest("div");

    const oldPreview = item.querySelector(".file-preview");

    if (oldPreview) {
        oldPreview.remove();
    }

    const preview = document.createElement("div");

    preview.className = "file-preview";

    preview.style.cssText = `
        margin-top:12px;
        padding:10px;
        background:#eaf3ff;
        border:1px solid #c8dcf7;
        border-radius:8px;
        color:#172b4d;
    `;

    preview.textContent = "Loading preview...";
    item.appendChild(preview);

    let fileUrl;

    try {
        const response = await apiRequest(
            `${API_URL}/api/download/${encodeURIComponent(file.id)}`
        );

        if (!response.ok) {
            throw new Error("Unable to load file");
        }

        const blob = await response.blob();
        fileUrl = URL.createObjectURL(blob);

        preview.innerHTML = "";

        const extension = getExtension(file.name);

        if (extension === "pdf") {
            const pdf = document.createElement("iframe");

            pdf.src = fileUrl;
            pdf.style.cssText =
                "width:100%;height:300px;border:0;";

            preview.appendChild(pdf);

        } else if (IMAGE_TYPES.includes(extension)) {
            const image = document.createElement("img");

            image.src = fileUrl;
            image.style.cssText =
                "max-width:100%;max-height:250px;object-fit:contain;";

            preview.appendChild(image);

        } else {
            preview.textContent =
                "Preview is not available for this file type.";
        }

        const closeButton = makeButton("Close Preview", () => {
            if (fileUrl) {
                URL.revokeObjectURL(fileUrl);
            }

            preview.remove();
        });

        preview.appendChild(closeButton);

    } catch (error) {
        preview.textContent =
            "Unable to load preview: " + error.message;
    }
}

function logout() {
    sessionStorage.removeItem("adminToken");
    window.location.href = "login.html";
}

styleDashboard();
setupDashboardControls();
loadFiles();
