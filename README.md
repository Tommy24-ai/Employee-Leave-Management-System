# Employee Leave Management System

A small, local web application for employees to request leave and for an administrator to review those requests. It uses HTML, CSS, browser JavaScript, Node.js, Express, SQLite, sessions, and bcrypt-compatible password hashing.

## 1. Start the application

Install [Node.js](https://nodejs.org/) 18 or newer. Open a terminal in this project folder and run:

```bash
npm start
```

On the first run, this command installs the packages listed in `package.json`, creates `leave_management.db`, creates the database tables, adds the demonstration accounts, and starts the web server. The same command starts the application on later runs.

Open [http://localhost:3000](http://localhost:3000) in your browser. Stop the server with `Ctrl+C` in the terminal.

The first run needs an internet connection to download npm packages. The leave-history chart also loads Chart.js from a CDN, so the chart needs an internet connection.

## 2. Demonstration accounts

Use these accounts on the sign-in page:

| Role | Username | Password |
| --- | --- | --- |
| Admin | `admin` | `admin123` |
| Employee | `employee1` | `employee123` |
| Employee | `employee2` | `employee123` |

These are demonstration credentials for local testing, not production credentials. Passwords are stored as bcrypt hashes in the database, not as plain text.

## 3. Project files

```text
employee-leave-management/
├── server.js                 Express server, routes, validation, and permissions
├── database.js               SQLite setup, tables, demo data, and file persistence
├── package.json              Project metadata, dependencies, and start command
├── package-lock.json         Exact installed dependency versions
├── leave_management.db       Local SQLite database (created automatically)
└── public/
    ├── index.html            Sign-in page
    ├── employee.html         Employee dashboard
    ├── admin.html            Admin dashboard
    ├── style.css             Layout, colors, and responsive styling
    └── script.js             Browser interactions and API requests
```

### What each technology does

- **HTML** describes the sign-in form, dashboards, tables, and leave-request form.
- **CSS** styles those elements and rearranges the layout for smaller screens.
- **Browser JavaScript** sends requests to the server, updates the page, and draws the chart.
- **Node.js** runs the application on your computer.
- **Express** serves the pages and handles API routes such as login and leave requests.
- **SQLite** stores users, leave requests, and balances in the local database file.
- **Sessions** remember the signed-in user between browser requests using a cookie.
- **bcryptjs** hashes and checks passwords with the bcrypt password-hashing algorithm.
- **Chart.js** draws the employee’s monthly request chart.

## 4. How sign-in and permissions work

1. The browser sends the username and password to `POST /api/login`.
2. The server looks up the user by username and checks the entered password against its bcrypt hash.
3. If the password is correct, Express creates a session and sends a session cookie to the browser.
4. The browser sends that cookie on later requests. The server uses the session to identify the user.
5. Role-checking middleware permits employees to use employee routes and admins to use admin routes. An employee cannot access another employee’s requests or admin APIs.
6. Logging out destroys the session and clears its cookie.

The session cookie is HTTP-only, so browser JavaScript cannot read it. Sessions use Express’s default in-memory store, which is suitable for a local demonstration; sessions are cleared when the server restarts. This setup is not intended as a production deployment.

## 5. Database concepts

`database.js` initializes SQLite automatically. If the database file does not exist, it creates it. If the file already exists, the application opens it and keeps its data.

### Tables

- **`users`** stores each person’s name, unique username, password hash, and role (`employee` or `admin`).
- **`leave_requests`** stores the employee who applied, leave type, dates, reason, status, and creation time. A new request starts as `Pending`.
- **`leave_balance`** stores each employee’s remaining Casual, Sick, and Earned leave days. Demo employees start with 12 Casual, 10 Sick, and 15 Earned days (37 days total).

The foreign keys connect requests and balances to users. SQL placeholders (`?`) are used for user-provided values so values are passed separately from SQL instructions.

The database is local to this project. Back up `leave_management.db` if you want to preserve its data. To start over, stop the server and remove that specific file; the next `npm start` creates a fresh database and demo accounts.

## 6. Employee features

After signing in as an employee, the dashboard shows:

- Total annual allowance and currently available leave.
- Counts of pending, approved, and rejected requests.
- A request form and a table of that employee’s own requests.
- A monthly chart grouped by the request’s **start month**, with request status and approved leave days taken.

To try leave-request CRUD:

1. **Create:** choose a leave type, dates, and reason, then submit. The server checks the leave type, date format, date order, and reason length.
2. **Read:** view requests in the “Leave requests” table. The server only returns requests belonging to the signed-in employee.
3. **Update:** choose **Edit** beside a pending request, change its details, and save. Approved and rejected requests cannot be edited.
4. **Delete/cancel:** choose **Cancel** beside a pending request and confirm. Approved and rejected requests cannot be cancelled.

The chart counts calendar days inclusively: a request from Monday to Wednesday is three days. Weekends are included in this simple mini-project.

## 7. Admin features

Sign in as the admin to see all employee requests and employee leave balances.

- Search by employee name.
- Combine leave type, status, and start-date range filters.
- Choose **Reset filters** to show all requests again.
- Approve or reject a pending request. A processed request no longer has decision buttons.
- Review remaining Casual, Sick, Earned, and total balances for employees.

When approving, the server calculates the inclusive number of days and checks the matching leave-type balance. The status update and balance deduction happen in one database transaction. A request can only change from `Pending` once, preventing repeated approvals from deducting leave more than once. Rejecting changes the status but does not reduce a balance.

The date filter uses each request’s start date; it does not search for requests whose date range overlaps the selected filter range.

## 8. Main API routes

These routes are called by the browser code in `public/script.js`:

| Method and route | Purpose | Access |
| --- | --- | --- |
| `POST /api/login` | Check credentials and create a session | Everyone |
| `POST /api/logout` | End the current session | Signed-in user |
| `GET /api/me` | Return the current signed-in user | Signed-in user |
| `GET /api/employee/dashboard` | Return balances, counts, and monthly chart data | Employee |
| `GET /api/employee/requests` | List the signed-in employee’s requests | Employee |
| `POST /api/employee/requests` | Create a leave request | Employee |
| `PUT /api/employee/requests/:id` | Edit a pending request belonging to that employee | Employee |
| `DELETE /api/employee/requests/:id` | Cancel a pending request belonging to that employee | Employee |
| `GET /api/admin/dashboard` | Get filtered requests and employee balances | Admin |
| `PATCH /api/admin/requests/:id` | Approve or reject a pending request | Admin |

## 9. Configuration and practical notes

- The default address is port `3000`. Set the `PORT` environment variable to use another port.
- For any deployment beyond local demonstration, set a private `SESSION_SECRET`, use HTTPS, replace the demo accounts, and configure a persistent session store.
- The database file contains personal information and should not be shared publicly.
