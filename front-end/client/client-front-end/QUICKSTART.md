# Quick Start Guide

## Prerequisites
- Node.js (v14 or higher)
- npm

## Setup Steps

1. **Install all dependencies:**
   ```bash
   npm run install-all
   ```
   This installs dependencies for root, server, and client.

2. **Start the application:**
   ```bash
   npm run dev
   ```
   This starts both the backend server (port 5001) and frontend (port 3000).

## First Login

1. Open your browser to `http://localhost:3000`
2. Login with the default super admin credentials:
   - **Email**: admin@marvella.com
   - **Password**: admin123

## Testing the System

### As Super Admin:
1. Create users (Admin, Operations, Housekeeping)
2. View all properties and manage their status
3. Access all system features

### As Admin:
1. Review pending property submissions
2. Schedule inspections and assign to Operations team
3. Approve or reject properties after inspection
4. View analytics

### As Operations:
1. View scheduled inspections
2. Complete inspections with findings
3. Handle check-in and check-out processes
4. Track inventory

### As Property Owner:
1. Register at `/register` with role "Property Owner"
2. Add new properties with details and features
3. Track property onboarding status
4. View property performance and revenue

### As Client:
1. Register at `/register` with role "Client"
2. Browse available properties
3. Book properties
4. View booking history

### As Housekeeping:
1. View cleaning tasks (created automatically after checkout)
2. Mark tasks as completed
3. Upload photos (placeholder in prototype)

## Workflow Example

1. **Property Owner** registers and adds a property
2. **Admin** reviews and schedules an inspection
3. **Operations** completes the inspection
4. **Admin** approves the property
5. **Client** books the property
6. **Operations** handles check-in
7. **Operations** handles check-out
8. **Housekeeping** receives task and completes cleaning
9. Property is ready for next booking

## Notes

- Email notifications are logged to console in development mode
- File uploads are configured but may need additional setup for production
- The system uses JSON files for data storage (prototype)
- All data persists in `server/data/` directory

