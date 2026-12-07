const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const path = require("path");
const databaseReady = require("./database");

const app = express();
const PORT = process.env.PORT || 3000;
const leaveTypes = ["Casual", "Sick", "Earned"];
const leaveStatus = ["Pending", "Approved", "Rejected"];
let database;

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    name: "leave.sid",
    secret: process.env.SESSION_SECRET || "development-session-secret-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 8 * 60 * 60 * 1000
    }
  })
);
app.get("/employee.html", (req, res) => {
  if (!req.session.user) return res.redirect("/");
  if (req.session.user.role !== "employee") return res.redirect("/admin.html");
  res.sendFile(path.join(__dirname, "public", "employee.html"));
});

app.get("/admin.html", (req, res) => {
  if (!req.session.user) return res.redirect("/");
  if (req.session.user.role !== "admin") return res.redirect("/employee.html");
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.use(express.static(path.join(__dirname, "public")));

function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: "Please log in to continue." });
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ error: "Please log in to continue." });
    }
    if (req.session.user.role !== role) {
      return res.status(403).json({ error: "You do not have permission to access this page." });
    }
    next();
  };
}

function validateLeaveInput(input) {
  if (!input || typeof input !== "object") {
    return "Provide the leave request details.";
  }
  const { leaveType, startDate, endDate, reason } = input;
  if (!leaveTypes.includes(leaveType)) {
    return "Choose a valid leave type.";
  }
  const isValidDate = (date) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    return "Enter valid start and end dates.";
  }
  if (startDate > endDate) {
    return "The end date must be on or after the start date.";
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
    return "Enter a reason of 1 to 500 characters.";
  }
  return null;
}

function numberOfDays(startDate, endDate) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.floor((end - start) / 86400000) + 1;
}

function balanceColumn(leaveType) {
  return `${leaveType.toLowerCase()}_leave`;
}

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return res.status(400).json({ error: "Enter your username and password." });
  }

  const user = database
    .prepare("SELECT id, name, username, password, role FROM users WHERE username = ?")
    .get(username.trim());
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: "Incorrect username or password." });
  }

  req.session.regenerate((error) => {
    if (error) {
      return res.status(500).json({ error: "Could not start your session." });
    }
    req.session.user = {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role
    };
    return res.json({ user: req.session.user });
  });
});

app.post("/api/logout", requireLogin, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("leave.sid");
    res.json({ message: "You have been logged out." });
  });
});

app.get("/api/me", requireLogin, (req, res) => {
  res.json({ user: req.session.user });
});

app.get("/api/employee/requests", requireRole("employee"), (req, res) => {
  const requests = database
    .prepare(
      `SELECT id, leave_type AS leaveType, start_date AS startDate, end_date AS endDate,
              reason, status, created_at AS createdAt
       FROM leave_requests WHERE employee_id = ? ORDER BY created_at DESC, id DESC`
    )
    .all(req.session.user.id);
  res.json({ requests });
});

app.get("/api/employee/dashboard", requireRole("employee"), (req, res) => {
  const employeeId = req.session.user.id;
  const balance = database
    .prepare(
      `SELECT casual_leave AS casual, sick_leave AS sick, earned_leave AS earned
       FROM leave_balance WHERE employee_id = ?`
    )
    .get(employeeId);
  const counts = database
    .prepare(
      `SELECT status, COUNT(*) AS count FROM leave_requests
       WHERE employee_id = ? GROUP BY status`
    )
    .all(employeeId);
  const monthly = database
    .prepare(
      `SELECT substr(start_date, 1, 7) AS month, status, COUNT(*) AS count,
              SUM(CASE WHEN status = 'Approved'
                  THEN CAST(julianday(end_date) - julianday(start_date) AS INTEGER) + 1
                  ELSE 0 END) AS approvedDays
       FROM leave_requests WHERE employee_id = ?
       GROUP BY month, status ORDER BY month`
    )
    .all(employeeId);
  const stats = { Pending: 0, Approved: 0, Rejected: 0 };
  for (const row of counts) stats[row.status] = row.count;

  res.json({
    balance,
    totalBalance: 37,
    availableBalance: balance.casual + balance.sick + balance.earned,
    stats,
    monthly
  });
});

app.post("/api/employee/requests", requireRole("employee"), (req, res) => {
  const validationError = validateLeaveInput(req.body);
  if (validationError) return res.status(400).json({ error: validationError });

  const { leaveType, startDate, endDate, reason } = req.body;
  const result = database
    .prepare(
      `INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(req.session.user.id, leaveType, startDate, endDate, reason.trim());
  res.status(201).json({ id: result.lastInsertRowid, message: "Leave request submitted." });
});

app.put("/api/employee/requests/:id", requireRole("employee"), (req, res) => {
  const validationError = validateLeaveInput(req.body);
  if (validationError) return res.status(400).json({ error: validationError });

  const { leaveType, startDate, endDate, reason } = req.body;
  const result = database
    .prepare(
      `UPDATE leave_requests
       SET leave_type = ?, start_date = ?, end_date = ?, reason = ?
       WHERE id = ? AND employee_id = ? AND status = 'Pending'`
    )
    .run(leaveType, startDate, endDate, reason.trim(), req.params.id, req.session.user.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: "Pending request not found or it cannot be edited." });
  }
  res.json({ message: "Leave request updated." });
});

app.delete("/api/employee/requests/:id", requireRole("employee"), (req, res) => {
  const result = database
    .prepare(
      `DELETE FROM leave_requests
       WHERE id = ? AND employee_id = ? AND status = 'Pending'`
    )
    .run(req.params.id, req.session.user.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: "Pending request not found or it cannot be cancelled." });
  }
  res.json({ message: "Leave request cancelled." });
});

app.get("/api/admin/dashboard", requireRole("admin"), (req, res) => {
  const { search = "", leaveType = "", status = "", dateFrom = "", dateTo = "" } = req.query;
  const conditions = [];
  const values = [];

  if (search) {
    conditions.push("u.name LIKE ?");
    values.push(`%${String(search).slice(0, 100)}%`);
  }
  if (leaveType && leaveTypes.includes(leaveType)) {
    conditions.push("lr.leave_type = ?");
    values.push(leaveType);
  }
  if (status && leaveStatus.includes(status)) {
    conditions.push("lr.status = ?");
    values.push(status);
  }
  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    conditions.push("lr.start_date >= ?");
    values.push(dateFrom);
  }
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    conditions.push("lr.start_date <= ?");
    values.push(dateTo);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const requests = database
    .prepare(
      `SELECT lr.id, u.name AS employeeName, u.username,
              lr.leave_type AS leaveType, lr.start_date AS startDate,
              lr.end_date AS endDate, lr.reason, lr.status,
              lr.created_at AS createdAt
       FROM leave_requests lr JOIN users u ON u.id = lr.employee_id
       ${whereClause} ORDER BY lr.created_at DESC, lr.id DESC`
    )
    .all(...values);
  const employees = database
    .prepare(
      `SELECT u.id, u.name, u.username,
              lb.casual_leave AS casual, lb.sick_leave AS sick,
              lb.earned_leave AS earned,
              lb.casual_leave + lb.sick_leave + lb.earned_leave AS available
       FROM users u JOIN leave_balance lb ON lb.employee_id = u.id
       WHERE u.role = 'employee' ORDER BY u.name`
    )
    .all();

  res.json({ requests, employees });
});

app.patch("/api/admin/requests/:id", requireRole("admin"), (req, res) => {
  const { status } = req.body;
  if (!["Approved", "Rejected"].includes(status)) {
    return res.status(400).json({ error: "Choose Approved or Rejected." });
  }

  const updateRequest = database.transaction(() => {
    const request = database
      .prepare(
        `SELECT id, employee_id AS employeeId, leave_type AS leaveType,
                start_date AS startDate, end_date AS endDate, status
         FROM leave_requests WHERE id = ?`
      )
      .get(req.params.id);
    if (!request || request.status !== "Pending") {
      return { error: "Pending request not found or it has already been processed." };
    }

    if (status === "Approved") {
      const days = numberOfDays(request.startDate, request.endDate);
      const column = balanceColumn(request.leaveType);
      const currentBalance = database
        .prepare(`SELECT ${column} AS available FROM leave_balance WHERE employee_id = ?`)
        .get(request.employeeId);
      if (!currentBalance || currentBalance.available < days) {
        return { error: "The employee does not have enough leave balance." };
      }

      database
        .prepare(`UPDATE leave_balance SET ${column} = ${column} - ? WHERE employee_id = ?`)
        .run(days, request.employeeId);
    }

    const result = database
      .prepare(
        "UPDATE leave_requests SET status = ? WHERE id = ? AND status = 'Pending'"
      )
      .run(status, request.id);
    if (result.changes !== 1) {
      throw new Error("The request was updated by another action. Refresh and try again.");
    }
    return { message: `Leave request ${status.toLowerCase()}.` };
  });

  const result = updateRequest();
  if (result.error) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "An unexpected server error occurred." });
});

databaseReady
  .then((initializedDatabase) => {
    database = initializedDatabase;
    app.listen(PORT, () => {
      console.log(`Employee Leave Management System running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Could not initialize the SQLite database:", error);
    process.exitCode = 1;
  });
