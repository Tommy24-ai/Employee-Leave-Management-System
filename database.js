const path = require("path");
const fs = require("fs");
const initializeSqlite = require("sql.js");
const bcrypt = require("bcryptjs");

const databasePath = path.join(__dirname, "leave_management.db");

class LocalDatabase {
  constructor(sqliteDatabase) {
    this.sqliteDatabase = sqliteDatabase;
    this.transactionDepth = 0;
  }

  save() {
    fs.writeFileSync(databasePath, Buffer.from(this.sqliteDatabase.export()));
  }

  exec(sql) {
    this.sqliteDatabase.run(sql);
    if (this.transactionDepth === 0) this.save();
  }

  prepare(sql) {
    const execute = (parameters, returnRows) => {
      const statement = this.sqliteDatabase.prepare(sql);
      try {
        statement.bind(parameters);
        if (returnRows) {
          const rows = [];
          while (statement.step()) rows.push(statement.getAsObject());
          return rows;
        }
        while (statement.step()) {
          // Consume result rows for statements that return data.
        }
        const changes = this.sqliteDatabase.getRowsModified();
        const lastInsertRowid = this.sqliteDatabase.exec("SELECT last_insert_rowid() AS id")[0]
          ?.values[0][0];
        return {
          changes,
          lastInsertRowid
        };
      } finally {
        statement.free();
      }
    };

    return {
      get: (...parameters) => execute(parameters, true)[0],
      all: (...parameters) => execute(parameters, true),
      run: (...parameters) => {
        const result = execute(parameters, false);
        if (this.transactionDepth === 0) this.save();
        return result;
      }
    };
  }

  transaction(callback) {
    return (...args) => {
      this.sqliteDatabase.run("BEGIN");
      this.transactionDepth += 1;
      try {
        const result = callback(...args);
        this.sqliteDatabase.run("COMMIT");
        this.transactionDepth -= 1;
        this.save();
        return result;
      } catch (error) {
        this.sqliteDatabase.run("ROLLBACK");
        this.transactionDepth -= 1;
        throw error;
      }
    };
  }
}

const ready = initializeSqlite().then((SQL) => {
  const sqliteDatabase = fs.existsSync(databasePath)
    ? new SQL.Database(fs.readFileSync(databasePath))
    : new SQL.Database();
  const database = new LocalDatabase(sqliteDatabase);
  sqliteDatabase.run("PRAGMA foreign_keys = ON");

  database.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('employee', 'admin'))
  );

  CREATE TABLE IF NOT EXISTS leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES users(id),
    leave_type TEXT NOT NULL CHECK (leave_type IN ('Casual', 'Sick', 'Earned')),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending'
      CHECK (status IN ('Pending', 'Approved', 'Rejected')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS leave_balance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    casual_leave INTEGER NOT NULL DEFAULT 12,
    sick_leave INTEGER NOT NULL DEFAULT 10,
    earned_leave INTEGER NOT NULL DEFAULT 15
  );
`);

  // Create predictable demo accounts only when the database has no users yet.
  const userCount = database.prepare("SELECT COUNT(*) AS count FROM users").get().count;
  if (userCount === 0) {
    const addUser = database.prepare(
      "INSERT INTO users (name, username, password, role) VALUES (?, ?, ?, ?)"
    );
    const addBalance = database.prepare(
      "INSERT INTO leave_balance (employee_id) VALUES (?)"
    );
    const seedDemoUsers = database.transaction(() => {
      addUser.run("System Administrator", "admin", bcrypt.hashSync("admin123", 10), "admin");
      const employees = [
        ["Alex Morgan", "employee1", "employee123"],
        ["Jamie Lee", "employee2", "employee123"]
      ];

      for (const [name, username, password] of employees) {
        const result = addUser.run(name, username, bcrypt.hashSync(password, 10), "employee");
        addBalance.run(result.lastInsertRowid);
      }
    });
    seedDemoUsers();
  }

  return database;
});

module.exports = ready;
