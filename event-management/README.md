# Tickety

Tickety is an Indian event booking and management platform with dedicated Customer, Organizer, Staff, and Admin workspaces, Razorpay UPI/card checkout, GST PDF invoices, signed QR passes, and real-time Socket.IO updates.

The complete setup guide, test commands, security review, and production deployment instructions live in [event-management/README.md](event-management/README.md).

## Quick Start

1. Install dependencies in `event-management/server` and `event-management/client` (and `event-management` for Playwright).
2. Copy `event-management/.env.example` to `event-management/server/.env` and set `MONGO_URI` and a 32+ character `JWT_SECRET`.
3. Optionally seed demo accounts & events: `cd event-management/server && npm run seed`.
4. Start the API (`cd event-management/server && npm run dev`) and Vite client (`cd event-management/client && npm run dev`).
