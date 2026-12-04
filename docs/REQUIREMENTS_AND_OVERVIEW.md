# PAYFLOW — Project Requirements & Prompt Specification

## Project Name
PAYFLOW — All-in-One Business Management Platform

## Tagline
"Every Payment. Every Order. Every Booking. Under Control."

## Technology Stack
- Frontend: HTML5, CSS3, Vanilla JavaScript (Modular)
- Backend: Node.js, Express.js
- Database: SQLite (`sql.js` pure WebAssembly SQLite)
- Libraries: Chart.js, PDFKit, bcryptjs, express-session

## Implemented Modules
1. Landing Page (`index.html`) — Hero, Dashboard Preview, Features, How It Works, Benefits, Pricing, FAQ, "Created by RAO RUDRA"
2. User Authentication (`login.html`, `register.html`, `/api/auth/*`) — Registration (8 business categories), bcrypt hashing, session management, 1-click Demo Login (`Owner`, `Manager`, `Staff`)
3. Main Dashboard (`dashboard.html`) — Top 6 KPIs, Revenue Chart, Pending Dues, Recent Transactions, Upcoming Bookings, Recent Orders, Date Filters
4. Payment Management (`payments.html`) — Full/partial payments, automatic status (`Paid`, `Pending`, `Partially Paid`, `Overdue`), CSV export, no sensitive card storage
5. Automated Payment Reminders (`reminders.html`) — 7/3/1 days before, on due date, after due date, custom; honest integration checks & local in-app simulation
6. Order Management (`orders.html`) — Itemized orders, taxes, discounts, 8-stage visual tracking timeline, CSV export
7. Booking & Appointment Management (`bookings.html`) — Monthly, Weekly, Daily, List views, rescheduling, server-side double-booking prevention (`HTTP 409`)
8. Customer Management (`customers.html`) — Searchable database, full customer profile modal with orders, payments, bookings, and outstanding balance
9. Invoices & Receipts (`invoices.html`) — Live preview, print view, PDF Invoice & PDF Receipt downloads (`pdfkit`)
10. Analytics & Reports (`analytics.html`) — 5 Chart.js visualizations + Outstanding Payments + Daily/Weekly/Monthly/Custom reports + CSV export
11. Notification Center — Unread badge, dropdown history, mark as read, mark all read
12. PAYFLOW AI Assistant — Floating drawer querying live authorized database records
13. Administration (`settings.html`) — Business profile, team RBAC (`Owner`, `Manager`, `Staff`), products/services catalog, audit logs
14. Deployment — Local Node server + Vercel Serverless (`vercel.json`, `api/index.js`) + GitHub (`Rudxdxi-2006/payflow`)
