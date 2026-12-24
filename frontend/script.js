const uploadForm = document.getElementById("uploadForm");
const documentInput = document.getElementById("documentInput");
const uploadStatus = document.getElementById("uploadStatus");
const customerRegIdInput = document.getElementById("customerRegId");

uploadForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const customerRegId = customerRegIdInput.value.trim();
    const files = Array.from(documentInput.files);

    if (!customerRegId) {
        uploadStatus.textContent = "Please enter your Registration ID.";
        customerRegIdInput.focus();
        return;
    }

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
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/csv",
        "application/csv",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "text/plain",
        "application/rtf",
        "text/rtf",
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        "image/bmp",
        "image/tiff",
        "image/heic",
        "image/heif"
    ];

    for (const file of files) {
        const extension = file.name.split(".").pop().toLowerCase();

        if (!allowedTypes.includes(file.type) &&
            !["pdf", "doc", "docx", "xls", "xlsx", "csv",
              "ppt", "pptx", "txt", "rtf", "jpg", "jpeg",
              "png", "webp", "gif", "bmp", "tif", "tiff",
              "heic", "heif"].includes(extension)) {
            uploadStatus.textContent =
                "Please select a supported document or photo format.";
            return;
        }

        if (file.size > 50 * 1024 * 1024) {
            uploadStatus.textContent =
                file.name + " is larger than 50 MB.";
            return;
        }
    }

    const formData = new FormData();

    formData.append("customerRegId", customerRegId);

    files.forEach(file => {
        formData.append("documents", file);
    });

    uploadStatus.textContent = "Uploading documents...";

    try {
        const response = await fetch(
            "https://smart-xerox-shop.onrender.com/api/upload",
            {
                method: "POST",
                body: formData
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Upload failed.");
        }

        uploadStatus.textContent =
            "Documents sent successfully! Registration ID: " +
            result.customerRegId +
            ". Please collect them at the shop.";

        uploadForm.reset();

    } catch (error) {
        console.error(error);

        uploadStatus.textContent =
            "Upload failed. Please try again. " + error.message;
    }
});