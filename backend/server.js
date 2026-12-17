const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 5000;

if (
    !process.env.ADMIN_USERNAME ||
    !process.env.ADMIN_PASSWORD_HASH ||
    !process.env.JWT_SECRET
) {
    throw new Error("Admin security settings missing in .env");
}

app.use(cors());
app.use(express.json());

const uploadDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });
// Automatically delete files older than 24 hours
function deleteExpiredFiles() {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;

    const files = fs.readdirSync(uploadDir);

    for (const name of files) {
        const filePath = path.join(uploadDir, name);

        if (!fs.statSync(filePath).isFile()) continue;

        const uploadedTime = fs.statSync(filePath).mtimeMs;

        if (now - uploadedTime >= oneDay) {
            fs.unlinkSync(filePath);
            console.log("Auto deleted:", name);
        }
    }
}

// Check every minute
deleteExpiredFiles();
setInterval(deleteExpiredFiles, 60 * 1000);

// Multer storage
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, crypto.randomUUID() + ext);
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: 50 * 1024 * 1024,
        files: 10
    },
    fileFilter: (req, file, cb) => {
        const allowed = [
            // PDF
            "application/pdf",

            // Word
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",

            // Excel
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "text/csv",
            "application/csv",

            // PowerPoint
            "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",

            // Text
            "text/plain",
            "application/rtf",

            // Photos
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
            "image/bmp",
            "image/tiff",
            "image/heic",
            "image/heif"
        ];

        if (allowed.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error("This file format is not supported"));
        }
    }
});

// Authentication middleware
function verifyAdmin(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "Please login first"
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (decoded.role !== "admin") {
            return res.sendStatus(403);
        }

        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired login. Please login again."
        });
    }
}

// Home
app.get("/", (req, res) => {
    res.send("Smart Xerox Shop Backend is Running!");
});

// Test
app.get("/api/test", (req, res) => {
    res.json({
        success: true,
        message: "Smart Xerox Backend Connected Successfully!"
    });
});

// Admin login
app.post("/api/login", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (
            typeof username !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Username and password required"
            });
        }

        const validUsername =
            username === process.env.ADMIN_USERNAME;

        const validPassword = await bcrypt.compare(
            password,
            process.env.ADMIN_PASSWORD_HASH
        );

        if (!validUsername || !validPassword) {
            return res.status(401).json({
                success: false,
                message: "Incorrect username or password"
            });
        }

        const token = jwt.sign(
            { role: "admin" },
            process.env.JWT_SECRET,
            { expiresIn: "2h" }
        );

        res.json({
            success: true,
            message: "Login successful",
            token
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Login error"
        });
    }
});

// Customer upload - no login required
app.post("/api/upload", upload.array("documents", 10), (req, res) => {
    if (!req.files || req.files.length === 0) {
        return res.status(400).json({
            success: false,
            message: "Please select files"
        });
    }

    res.json({
        success: true,
        message: "Documents uploaded successfully!",
        files: req.files.map(file => ({
            name: file.originalname,
            id: file.filename
        }))
    });
});

// Admin: View uploaded files
app.get("/api/files", verifyAdmin, (req, res) => {
    const files = fs.readdirSync(uploadDir)
        .filter(name =>
            fs.statSync(path.join(uploadDir, name)).isFile()
        )
        .map(name => {
    const filePath = path.join(uploadDir, name);
    const uploadedAt = fs.statSync(filePath).mtimeMs;
    const expiresAt = uploadedAt + (24 * 60 * 60 * 1000);

    return {
        id: name,
        name: name,
        uploadedAt: new Date(uploadedAt).toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        downloadUrl: `/api/download/${encodeURIComponent(name)}`
    };
});

    res.json({ success: true, files });
});

// Admin: Download file
app.get("/api/download/:id", verifyAdmin, (req, res) => {
    const id = req.params.id;

    if (path.basename(id) !== id) {
        return res.sendStatus(400);
    }

    const filePath = path.join(uploadDir, id);

    if (!fs.existsSync(filePath)) {
        return res.status(404).send("File not found");
    }

    res.download(filePath);
});

// Admin: Delete file
app.delete("/api/files/:id", verifyAdmin, (req, res) => {
    const id = req.params.id;

    if (path.basename(id) !== id) {
        return res.sendStatus(400);
    }

    const filePath = path.join(uploadDir, id);

    if (!fs.existsSync(filePath)) {
        return res.status(404).json({
            success: false,
            message: "File not found"
        });
    }

    fs.unlinkSync(filePath);

    res.json({
        success: true,
        message: "File deleted successfully"
    });
});

// Error handling
app.use((err, req, res, next) => {
    res.status(400).json({
        success: false,
        message: err.message
    });
});

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});