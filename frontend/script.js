const uploadForm = document.getElementById("uploadForm");
const documentInput = document.getElementById("documentInput");
const uploadStatus = document.getElementById("uploadStatus");

uploadForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const files = Array.from(documentInput.files);

    if (files.length === 0) {
        uploadStatus.textContent = "Please select your documents.";
        return;
    }

    if (files.length > 10) {
        uploadStatus.textContent = "You can upload up to 10 files only.";
        return;
    }

    const allowedTypes = [
        "application/pdf",
        "image/jpeg",
        "image/png"
    ];

    for (const file of files) {
        if (!allowedTypes.includes(file.type)) {
            uploadStatus.textContent = "Only PDF, JPG and PNG files are allowed.";
            return;
        }

        if (file.size > 15 * 1024 * 1024) {
            uploadStatus.textContent = file.name + " is larger than 15 MB.";
            return;
        }
    }

    const formData = new FormData();

    files.forEach(file => {
        formData.append("documents", file);
    });

    uploadStatus.textContent = "Uploading documents...";

    try {
        const response = await fetch("https://smart-xerox-shop.onrender.com/api/upload", {
            method: "POST",
            body: formData
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Upload failed.");
        }

        uploadStatus.textContent =
            "Documents sent successfully! Please collect them at the shop.";

        uploadForm.reset();

    } catch (error) {
        console.error(error);
        uploadStatus.textContent =
            "Upload failed. Please try again. " + error.message;
    }
});