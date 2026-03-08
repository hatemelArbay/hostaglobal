# Test Users Credentials

This document contains the credentials for all test users in the Host Global system. These users are created for development and testing purposes.

## How to Seed Test Users

To create these test users in your database, run:

```bash
# From the root directory
npm run seed:test-users
```

Or run directly with Node:

```bash
node src/config/runSeedTestUsers.js
```

**Note:** Make sure your MongoDB connection is configured in `.env` and the database is running before executing the seed script.

---

## Test Users

### 1. Admin Manager
- **Email:** `admin@test.com`
- **Password:** `Admin123!`
- **Role:** Admin
- **Access:** Can view pending properties, assign inspectors, reject properties, view inspection results
- **Dashboard:** `/admin/properties`

---

### 2. Operations Inspector 1
- **Email:** `inspector1@test.com`
- **Password:** `Inspector123!`
- **Role:** Operations
- **Access:** Can view assigned inspections, submit inspection results
- **Dashboard:** `/operations/inspections` 

---

### 3. Operations Inspector 2
- **Email:** `inspector2@test.com`
- **Password:** `Inspector123!`
- **Role:** Operations
- **Access:** Can view assigned inspections, submit inspection results
- **Dashboard:** `/operations/inspections`

---

### 4. Financial Manager
- **Email:** `financial@test.com`
- **Password:** `Financial123!`
- **Role:** Financial Team
- **Access:** Financial operations, payouts, revenue management
- **Dashboard:** `/financial/finances`

---

### 5. Booking Agent
- **Email:** `booking@test.com`
- **Password:** `Booking123!`
- **Role:** Booking Agent
- **Access:** Manage bookings, reservations
- **Dashboard:** `/bookings`

---

### 6. Check-In Agent
- **Email:** `checkin@test.com`
- **Password:** `Checkin123!`
- **Role:** Check-In/Check-Out Agent
- **Access:** Handle guest check-in and check-out processes
- **Dashboard:** `/checkin-out`

---

### 7. Housekeeping Manager
- **Email:** `housekeeping@test.com`
- **Password:** `Housekeeping123!`
- **Role:** Housekeeping
- **Access:** Manage housekeeping tasks and schedules
- **Dashboard:** `/housekeeping`

---

### 8. Marketing Manager
- **Email:** `marketing@test.com`
- **Password:** `Marketing123!`
- **Role:** Marketing Team
- **Access:** Marketing campaigns, promotions, property listings
- **Dashboard:** `/marketing`

---

### 9. Test Client
- **Email:** `client@test.com`
- **Password:** `Client123!`
- **Role:** Client
- **Access:** Browse and book properties (requires email verification)
- **Dashboard:** `/dashboard`

---

## Notes

- All test users have **emailVerified: true** for easy testing (except Client which may require verification)
- All passwords follow the pattern: `[Role]123!`
- These users are created with `isActive: true`
- **Super Admin is NOT included** in this seed file (use existing Super Admin or create separately)

## Security Warning

⚠️ **These credentials are for development/testing only. Do NOT use these passwords in production!**

---

## Quick Reference Table

| Role | Email | Password | Dashboard Route |
|------|-------|----------|----------------|
| Admin | admin@test.com | Admin123! | /admin/properties |
| Operations | inspector1@test.com | Inspector123! | /operations/inspections |
| Operations | inspector2@test.com | Inspector123! | /operations/inspections |
| Financial Team | financial@test.com | Financial123! | /financial/finances |
| Booking Agent | booking@test.com | Booking123! | /bookings |
| Check-In/Check-Out Agent | checkin@test.com | Checkin123! | /checkin-out |
| Housekeeping | housekeeping@test.com | Housekeeping123! | /housekeeping |
| Marketing Team | marketing@test.com | Marketing123! | /marketing |
| Client | client@test.com | Client123! | /dashboard |

---

## Workflow Testing

### Testing the Inspection Workflow:

1. **Login as Property Owner** → Submit a property
2. **Login as Admin** (`admin@test.com`) → View pending properties at `/admin/properties`
3. **Admin assigns Inspector** → Select inspector (`inspector1@test.com` or `inspector2@test.com`), set date and location
4. **Login as Inspector** → View assigned inspections at `/operations/inspections`
5. **Inspector submits results** → Property status changes to "Inspection_Completed"
6. **Admin reviews results** → Can approve or reject the property

---

Last Updated: Generated automatically by seed script

