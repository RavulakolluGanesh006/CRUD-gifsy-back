import express from "express";
import mysql from "mysql2/promise";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
dotenv.config();

// ======================
// App Init
// ======================
const app = express();
app.use(cors());
app.use(express.json());

// Fix __dirname in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ======================
// MySQL Setup
// ======================
const createConnection = async () => {
  return await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cruddb',
    port: process.env.DB_PORT || 3306,
  });
};

// Initialize database tables
const initDb = async () => {
  let connection;
  try {
    connection = await createConnection();

    // Students table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS students (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        class VARCHAR(255) NOT NULL,
        photo_url VARCHAR(500),
        video_url VARCHAR(500),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Books table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS books (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        author VARCHAR(255) NOT NULL,
        publication VARCHAR(255),
        year INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Library table
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS libraries (
        id INT AUTO_INCREMENT PRIMARY KEY,
        student_name VARCHAR(255) NOT NULL,
        book_name VARCHAR(255) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('✅ Database tables initialized');
  } catch (error) {
    console.error('❌ Database initialization error:', error);
  } finally {
    if (connection) await connection.end();
  }
};

initDb();

// ======================
// Upload Directory
// ======================
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

app.use("/uploads", express.static(UPLOAD_DIR));

// ======================
// Multer Setup
// ======================
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname));
  },
});

const upload = multer({ 
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  }
});

// ======================
// Routes
// ======================

// Get all students
// Get all students - return consistent field names
app.get("/api/students", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    const [rows] = await connection.execute('SELECT * FROM students ORDER BY created_at DESC');
    
    // Transform field names to match frontend expectations
    const transformedRows = rows.map(student => ({
      _id: student.id, // Convert id to _id
      name: student.name,
      class: student.class,
      photoURL: student.photo_url, // Convert photo_url to photoURL
      videoURL: student.video_url, // Convert video_url to videoURL
      createdAt: student.created_at
    }));
    
    res.json(transformedRows);
  } catch (error) {
    console.error("Get students error:", error);
    res.status(500).json({ error: "Failed to fetch students" });
  } finally {
    if (connection) await connection.end();
  }
});

// Create new student with files - return consistent field names
app.post(
  "/api/students/upload",
  upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "video", maxCount: 1 },
  ]),
  async (req, res) => {
    let connection;
    try {
      const { name, class: studentClass } = req.body;
      
      if (!name || !studentClass) {
        return res.status(400).json({ error: "Name & Class required" });
      }

      const photoURL = req.files?.photo?.[0] ? "/uploads/" + req.files.photo[0].filename : "";
      const videoURL = req.files?.video?.[0] ? "/uploads/" + req.files.video[0].filename : "";

      connection = await createConnection();
      const [result] = await connection.execute(
        'INSERT INTO students (name, class, photo_url, video_url) VALUES (?, ?, ?, ?)',
        [name, studentClass, photoURL, videoURL]
      );

      const [rows] = await connection.execute('SELECT * FROM students WHERE id = ?', [result.insertId]);
      
      // Transform the response
      const student = rows[0];
      const transformedStudent = {
        _id: student.id,
        name: student.name,
        class: student.class,
        photoURL: student.photo_url,
        videoURL: student.video_url,
        createdAt: student.created_at
      };
      
      return res.json({ message: "Student created", student: transformedStudent });
    } catch (err) {
      console.error("Upload error:", err);
      res.status(500).json({ error: "Failed to create student: " + err.message });
    } finally {
      if (connection) await connection.end();
    }
  }
);

// Update student with files - return consistent field names
app.put(
  "/api/students/upload/:id",
  upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "video", maxCount: 1 },
  ]),
  async (req, res) => {
    let connection;
    try {
      const { name, class: studentClass } = req.body;
      const { id } = req.params;
      
      if (!name || !studentClass) {
        return res.status(400).json({ error: "Name & Class required" });
      }

      connection = await createConnection();

      // Get existing student
      const [existingStudents] = await connection.execute('SELECT * FROM students WHERE id = ?', [id]);
      if (existingStudents.length === 0) {
        return res.status(404).json({ error: "Student not found" });
      }

      const student = existingStudents[0];
      let photoURL = student.photo_url;
      let videoURL = student.video_url;

      // Update photo if provided
      if (req.files?.photo?.[0]) {
        // Delete old photo if exists
        if (student.photo_url) {
          const oldPhotoPath = path.join(__dirname, student.photo_url);
          if (fs.existsSync(oldPhotoPath)) {
            fs.unlinkSync(oldPhotoPath);
          }
        }
        photoURL = "/uploads/" + req.files.photo[0].filename;
      }

      // Update video if provided
      if (req.files?.video?.[0]) {
        // Delete old video if exists
        if (student.video_url) {
          const oldVideoPath = path.join(__dirname, student.video_url);
          if (fs.existsSync(oldVideoPath)) {
            fs.unlinkSync(oldVideoPath);
          }
        }
        videoURL = "/uploads/" + req.files.video[0].filename;
      }

      await connection.execute(
        'UPDATE students SET name = ?, class = ?, photo_url = ?, video_url = ? WHERE id = ?',
        [name, studentClass, photoURL, videoURL, id]
      );

      const [updatedStudents] = await connection.execute('SELECT * FROM students WHERE id = ?', [id]);

      // Transform the response
      const updatedStudent = updatedStudents[0];
      const transformedStudent = {
        _id: updatedStudent.id,
        name: updatedStudent.name,
        class: updatedStudent.class,
        photoURL: updatedStudent.photo_url,
        videoURL: updatedStudent.video_url,
        createdAt: updatedStudent.created_at
      };

      return res.json({ message: "Student updated", student: transformedStudent });
    } catch (err) {
      console.error("Upload error:", err);
      res.status(500).json({ error: "Failed to update student: " + err.message });
    } finally {
      if (connection) await connection.end();
    }
  }
);

// Also update other student routes similarly...
app.put("/api/students/:id", async (req, res) => {
  let connection;
  try {
    const { name, class: studentClass } = req.body;
    
    connection = await createConnection();
    
    await connection.execute(
      'UPDATE students SET name = ?, class = ? WHERE id = ?',
      [name, studentClass, req.params.id]
    );
    
    const [rows] = await connection.execute('SELECT * FROM students WHERE id = ?', [req.params.id]);
    
    if (rows.length === 0) {
      return res.status(404).json({ error: "Student not found" });
    }
    
    // Transform the response
    const student = rows[0];
    const transformedStudent = {
      _id: student.id,
      name: student.name,
      class: student.class,
      photoURL: student.photo_url,
      videoURL: student.video_url,
      createdAt: student.created_at
    };
    
    res.json(transformedStudent);
  } catch (error) {
    console.error("Update student error:", error);
    res.status(500).json({ error: "Failed to update student" });
  } finally {
    if (connection) await connection.end();
  }
});

// Delete student & files
app.delete("/api/students/:id", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    
    const [students] = await connection.execute('SELECT * FROM students WHERE id = ?', [req.params.id]);
    if (students.length === 0) {
      return res.status(404).json({ error: "Student not found" });
    }

    const student = students[0];

    // Delete associated files safely
    if (student.photo_url) {
      const photoPath = path.join(__dirname, student.photo_url);
      if (fs.existsSync(photoPath)) {
        fs.unlinkSync(photoPath);
      }
    }
    
    if (student.video_url) {
      const videoPath = path.join(__dirname, student.video_url);
      if (fs.existsSync(videoPath)) {
        fs.unlinkSync(videoPath);
      }
    }

    await connection.execute('DELETE FROM students WHERE id = ?', [req.params.id]);
    res.json({ message: "Student deleted" });
  } catch (error) {
    console.error("Delete error:", error);
    res.status(500).json({ error: "Failed to delete student" });
  } finally {
    if (connection) await connection.end();
  }
});

// ---- Book CRUD ----
// ---- Book CRUD ----
app.get("/api/books", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    const [rows] = await connection.execute('SELECT * FROM books ORDER BY created_at DESC');
    
    // Transform field names
    const transformedRows = rows.map(book => ({
      _id: book.id,
      name: book.name,
      author: book.author,
      publication: book.publication,
      year: book.year,
      createdAt: book.created_at
    }));
    
    res.json(transformedRows);
  } catch (error) {
    console.error("Get books error:", error);
    res.status(500).json({ error: "Failed to fetch books" });
  } finally {
    if (connection) await connection.end();
  }
});

// ---- Library CRUD ----
app.get("/api/libraries", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    const [rows] = await connection.execute('SELECT * FROM libraries ORDER BY created_at DESC');
    
    // Transform field names
    const transformedRows = rows.map(library => ({
      _id: library.id,
      studentName: library.student_name,
      bookName: library.book_name,
      startDate: library.start_date,
      endDate: library.end_date,
      createdAt: library.created_at
    }));
    
    res.json(transformedRows);
  } catch (error) {
    console.error("Get libraries error:", error);
    res.status(500).json({ error: "Failed to fetch libraries" });
  } finally {
    if (connection) await connection.end();
  }
});

// Apply similar transformations to POST, PUT responses for books and libraries...

app.post("/api/books", async (req, res) => {
  let connection;
  try {
    const { name, author, publication, year } = req.body;
    
    if (!name || !author) {
      return res.status(400).json({ error: "Name and Author are required" });
    }

    connection = await createConnection();
    const [result] = await connection.execute(
      'INSERT INTO books (name, author, publication, year) VALUES (?, ?, ?, ?)',
      [name, author, publication, year || null]
    );

    const [rows] = await connection.execute('SELECT * FROM books WHERE id = ?', [result.insertId]);
    
    res.json(rows[0]);
  } catch (error) {
    console.error("Create book error:", error);
    res.status(500).json({ error: "Failed to create book" });
  } finally {
    if (connection) await connection.end();
  }
});

app.put("/api/books/:id", async (req, res) => {
  let connection;
  try {
    const { name, author, publication, year } = req.body;
    
    if (!name || !author) {
      return res.status(400).json({ error: "Name and Author are required" });
    }

    connection = await createConnection();
    
    await connection.execute(
      'UPDATE books SET name = ?, author = ?, publication = ?, year = ? WHERE id = ?',
      [name, author, publication, year || null, req.params.id]
    );
    
    const [rows] = await connection.execute('SELECT * FROM books WHERE id = ?', [req.params.id]);
    
    if (rows.length === 0) {
      return res.status(404).json({ error: "Book not found" });
    }
    
    res.json(rows[0]);
  } catch (error) {
    console.error("Update book error:", error);
    res.status(500).json({ error: "Failed to update book" });
  } finally {
    if (connection) await connection.end();
  }
});

app.delete("/api/books/:id", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    
    const [result] = await connection.execute('DELETE FROM books WHERE id = ?', [req.params.id]);
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Book not found" });
    }
    
    res.json({ message: "Book deleted" });
  } catch (error) {
    console.error("Delete book error:", error);
    res.status(500).json({ error: "Failed to delete book" });
  } finally {
    if (connection) await connection.end();
  }
});

// ---- Library CRUD ----
app.get("/api/libraries", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    const [rows] = await connection.execute('SELECT * FROM libraries ORDER BY created_at DESC');
    
    // Transform field names
    const transformedRows = rows.map(library => ({
      _id: library.id,
      studentName: library.student_name,
      bookName: library.book_name,
      startDate: library.start_date,
      endDate: library.end_date,
      createdAt: library.created_at
    }));
    
    res.json(transformedRows);
  } catch (error) {
    console.error("Get libraries error:", error);
    res.status(500).json({ error: "Failed to fetch libraries" });
  } finally {
    if (connection) await connection.end();
  }
});

app.post("/api/libraries", async (req, res) => {
  let connection;
  try {
    const { studentName, bookName, startDate, endDate } = req.body;
    
    if (!studentName || !bookName || !startDate || !endDate) {
      return res.status(400).json({ error: "All fields are required" });
    }

    connection = await createConnection();
    const [result] = await connection.execute(
      'INSERT INTO libraries (student_name, book_name, start_date, end_date) VALUES (?, ?, ?, ?)',
      [studentName, bookName, new Date(startDate), new Date(endDate)]
    );

    const [rows] = await connection.execute('SELECT * FROM libraries WHERE id = ?', [result.insertId]);
    
    res.json(rows[0]);
  } catch (error) {
    console.error("Create library error:", error);
    res.status(500).json({ error: "Failed to create library record" });
  } finally {
    if (connection) await connection.end();
  }
});

app.put("/api/libraries/:id", async (req, res) => {
  let connection;
  try {
    const { studentName, bookName, startDate, endDate } = req.body;
    
    if (!studentName || !bookName || !startDate || !endDate) {
      return res.status(400).json({ error: "All fields are required" });
    }

    connection = await createConnection();
    
    await connection.execute(
      'UPDATE libraries SET student_name = ?, book_name = ?, start_date = ?, end_date = ? WHERE id = ?',
      [studentName, bookName, new Date(startDate), new Date(endDate), req.params.id]
    );
    
    const [rows] = await connection.execute('SELECT * FROM libraries WHERE id = ?', [req.params.id]);
    
    if (rows.length === 0) {
      return res.status(404).json({ error: "Library record not found" });
    }
    
    res.json(rows[0]);
  } catch (error) {
    console.error("Update library error:", error);
    res.status(500).json({ error: "Failed to update library record" });
  } finally {
    if (connection) await connection.end();
  }
});

app.delete("/api/libraries/:id", async (req, res) => {
  let connection;
  try {
    connection = await createConnection();
    
    const [result] = await connection.execute('DELETE FROM libraries WHERE id = ?', [req.params.id]);
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Library record not found" });
    }
    
    res.json({ message: "Library record deleted" });
  } catch (error) {
    console.error("Delete library error:", error);
    res.status(500).json({ error: "Failed to delete library record" });
  } finally {
    if (connection) await connection.end();
  }
});

// Root route
app.get("/", (req, res) => res.send("📘 CRUD API with MySQL and local file uploads is running..."));

// ======================
// Start Server
// ======================
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));