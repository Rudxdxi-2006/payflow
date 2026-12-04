# PAYFLOW — All-in-One Business Management Platform

> **Every Payment. Every Order. Every Booking. Under Control.**

PAYFLOW is a full-stack business management SaaS platform built with **HTML5, CSS3, Vanilla JavaScript, Node.js, Express.js, and SQLite**.

---

## Features
- **Landing Page & Auth**: Business registration (8 business categories), bcrypt password hashing, session management, and 1-click Demo Login (`Owner`, `Manager`, `Staff`).
- **Centralized Dashboard**: Top 6 KPIs, Revenue Overview Chart (Chart.js), Pending Dues, Recent Transactions, Upcoming Bookings, Recent Orders, and Date Range Filters.
- **Payment Management**: Full & partial payment recording, automatic status calculation (`Paid`, `Pending`, `Partially Paid`, `Overdue`), CSV export, no sensitive card storage.
- **Automated Reminders**: Schedule reminders (`7 days before`, `3 days before`, `1 day before`, `on due date`, `after due date`, `custom`), honest integration status checks, and local in-app simulation.
- **Order Management**: Itemized orders with taxes & discounts, 8-stage visual tracking timeline, status filtering, and CSV export.
- **Booking & Appointment Management**: Monthly, Weekly, Daily, and List views, rescheduling, and **server-side double-booking conflict prevention**.
- **Customer Database**: Searchable profiles with total purchases, payments, outstanding balance, order history, and booking history.
- **Invoices & Receipts**: Live preview, print view, and real PDF downloads (`pdfkit`) for both invoices and payment receipts.
- **Analytics & Reports**: Monthly revenue, Paid vs Pending vs Overdue, Order Status Distribution, Booking Trends, Customer Growth, and Outstanding Payments.
- **Notification Center**: Unread count badge, mark as read, and mark all read.
- **PAYFLOW AI Assistant**: Database-backed natural language assistant for pending dues, overdue customers, weekly bookings, monthly revenue, and processing orders.
- **Role-Based Administration**: `Owner`, `Manager`, and `Staff` permissions, business profile, catalog management, and audit logs.

---

## Setup Guide

### 1. Extract the Project
```bash
unzip PAYFLOW_COMPLETE_PROJECT.zip -d payflow
cd payflow
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
```bash
cp .env.example .env
```
Edit `.env` to set `PORT` and `SESSION_SECRET`. External keys (`SMTP_*`, `TWILIO_*`, `WHATSAPP_*`, `STRIPE_*`, `OPENAI_API_KEY`) are optional; PAYFLOW runs completely locally without them.

### 4. Seed Demo Data (Optional — also auto-seeded on first server start)
```bash
npm run seed
```

### 5. Start the Backend Server
```bash
npm start
```

### 6. Open in Browser
Visit `http://localhost:3000`

### Demo Credentials
- **Owner:** `demo@payflow.app` / `PayflowDemo123!`
- **Manager:** `manager@payflow.app` / `PayflowDemo123!`
- **Staff:** `staff@payflow.app` / `PayflowDemo123!`

---

## Running Automated Workflow Tests
```bash
npm test
```
