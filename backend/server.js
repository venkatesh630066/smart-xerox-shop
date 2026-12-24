const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY
);

const BUCKET = "customer-files";
const app = express();
const PORT = process.env.PORT || 5000;


if (
    !process.env.ADMIN_USERNAME ||
    !process.env.ADMIN_PASSWORD_HASH ||
    !process.env.JWT_SECRET ||
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SECRET_KEY
) {
    throw new Error("Required environment settings missing in .env");
}

app.use(cors());
app.use(express.json());

// Allowed file formats
const allowed = [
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
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/tiff",
    "image/heic",
    "image/heif"
];

// Store uploads temporarily in memory
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 50 * 1024 * 1024,
        files: 10
    },
    fileFilter: (req, file, cb) => {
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

// Delete expired cloud files
async function deleteExpiredFiles() {
    try {
        const now = new Date().toISOString();

        const { data: expired, error } = await supabase
            .from("customer_files")
            .select("id, file_path")
            .lte("expires_at", now);

        if (error) throw error;
        if (!expired || expired.length === 0) return;

        const paths = expired.map(file => file.file_path);

        const { error: storageError } = await supabase
            .storage
            .from(BUCKET)
            .remove(paths);

        if (storageError) throw storageError;

        const ids = expired.map(file => file.id);

        const { error: dbError } = await supabase
            .from("customer_files")
            .delete()
            .in("id", ids);

        if (dbError) throw dbError;

        console.log("Expired cloud files deleted:", ids.length);

    } catch (error) {
        console.error("Cloud cleanup error:", error.message);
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

// Customer upload to Supabase
app.post("/api/upload", upload.array("documents", 10), async (req, res) => {
    const uploadedPaths = [];
    const savedIds = [];

    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Please select files"
            });
        }

        // Get customer Registration ID
        const customerRegId = (req.body.customerRegId || "").trim();

        if (!customerRegId) {
            return res.status(400).json({
                success: false,
                message: "Please enter your Registration ID"
            });
        }

        if (customerRegId.length > 50) {
            return res.status(400).json({
                success: false,
                message: "Registration ID is too long"
            });
        }

        await deleteExpiredFiles();

        const savedFiles = [];

        // Same batch ID for all files in this upload
        const batchId = crypto.randomUUID();

        // 2 hours storage duration
        const TWO_HOURS = 2 * 60 * 60 * 1000;

        for (const file of req.files) {
            const ext = path.extname(file.originalname).toLowerCase();
            const filePath = crypto.randomUUID() + ext;

            const { error: storageError } = await supabase
                .storage
                .from(BUCKET)
                .upload(filePath, file.buffer, {
                    contentType: file.mimetype,
                    upsert: false
                });

            if (storageError) throw storageError;

            uploadedPaths.push(filePath);

            const uploadedAt = new Date();
            const expiresAt = new Date(
                uploadedAt.getTime() + TWO_HOURS
            );

            const { data, error: dbError } = await supabase
                .from("customer_files")
                .insert({
                    file_name: file.originalname,
                    file_path: filePath,
                    uploaded_at: uploadedAt.toISOString(),
                    expires_at: expiresAt.toISOString(),
                    batch_id: batchId,
                    customer_reg_id: customerRegId
                })
                .select()
                .single();

            if (dbError) throw dbError;

            savedIds.push(data.id);

            savedFiles.push({
                id: data.id,
                name: data.file_name
            });
        }

        res.json({
            success: true,
            message: "Documents uploaded successfully!",
            batchId: batchId,
            customerRegId: customerRegId,
            files: savedFiles
        });

    } catch (error) {
        // Remove uploaded files if upload process fails
        if (uploadedPaths.length > 0) {
            await supabase.storage
                .from(BUCKET)
                .remove(uploadedPaths);
        }

        // Remove any metadata rows already inserted
        if (savedIds.length > 0) {
            await supabase
                .from("customer_files")
                .delete()
                .in("id", savedIds);
        }

        console.error("Upload error:", error.message);

        res.status(500).json({
            success: false,
            message: "Upload failed: " + error.message
        });
    }
});

// Admin: View uploaded cloud files
app.get("/api/files", verifyAdmin, async (req, res) => {
    try {
        await deleteExpiredFiles();

        const { data, error } = await supabase
            .from("customer_files")
            .select("*")
            .order("uploaded_at", { ascending: false });

        if (error) throw error;

        const files = data.map(file => ({
            id: file.id,
            name: file.file_name,
            uploadedAt: file.uploaded_at,
            expiresAt: file.expires_at,
            batchId: file.batch_id,
            customerRegId: file.customer_reg_id,
            downloadUrl: `/api/download/${encodeURIComponent(file.id)}`
        }));

        res.json({
            success: true,
            files: files
        });

    } catch (error) {
        console.error("Load files error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not load files"
        });
    }
});

// Admin: Download cloud file
app.get("/api/download/:id", verifyAdmin, async (req, res) => {
    try {
        const { data: file, error: dbError } = await supabase
            .from("customer_files")
            .select("*")
            .eq("id", req.params.id)
            .single();

        if (dbError || !file) {
            return res.status(404).json({
                success: false,
                message: "File not found"
            });
        }

        const { data, error } = await supabase.storage
            .from(BUCKET)
            .download(file.file_path);

        if (error) throw error;

        const buffer = Buffer.from(await data.arrayBuffer());

        const safeName = file.file_name.replace(/["\r\n\\]/g, "_");

        res.setHeader(
            "Content-Type",
            data.type || "application/octet-stream"
        );

        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${safeName}"`
        );

        res.send(buffer);

    } catch (error) {
        console.error("Download error:", error.message);

        res.status(500).json({
            success: false,
            message: "Could not download file"
        });
    }
});

// Admin: Delete cloud file
app.delete("/api/files/:id", verifyAdmin, async (req, res) => {
    try {
        const { data: file, error: dbError } = await supabase
            .from("customer_files")
            .select("*")
            .eq("id", req.params.id)
            .single();

        if (dbError || !file) {
            return res.status(404).json({
                success: false,
                message: "File not found"
            });
        }

        const { error: storageError } = await supabase
            .storage
            .from(BUCKET)
            .remove([file.file_path]);

        if (storageError) throw storageError;

        const { error } = await supabase
            .from("customer_files")
            .delete()
            .eq("id", file.id);

        if (error) throw error;

        res.json({
            success: true,
            message: "File deleted successfully"
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Delete failed"
        });
    }
});

// Error handling
app.use((err, req, res, next) => {
    res.status(400).json({
        success: false,
        message: err.message
    });
});

// Start server
app.listen(PORT, async () => {
    console.log(`Server running at http://localhost:${PORT}`);

    const { data, error } = await supabase.storage.listBuckets();

    if (error) {
        console.error("Supabase connection failed:", error.message);
    } else {
        console.log("Supabase connected successfully!");
        console.log("Buckets:", data.map(bucket => bucket.name));
    }

    await deleteExpiredFiles();

    // Periodic cleanup while server is running
    setInterval(deleteExpiredFiles, 5 * 60 * 1000);
});