# Marvella Property Management System (MPMS)

A comprehensive property management system built with Node.js/Express backend and React frontend.

## Features

- **Multi-role System**: Super Admin, Admin, Operations, Property Owner, Client, and Housekeeping
- **Property Onboarding**: Complete workflow from submission to approval
- **Check-in/Check-out**: Inventory tracking with automatic notifications
- **Housekeeping Management**: Task assignment and completion tracking
- **Analytics Dashboards**: Role-specific analytics and reporting
- **Email Notifications**: Automated notifications for key events

## Project Structure

```
demo/
├── server/          # Express.js backend
│   ├── routes/      # API routes
│   ├── middleware/  # Authentication & authorization
│   ├── config/      # Database configuration
│   ├── utils/       # Utility functions
│   └── data/        # JSON database files
└── client/          # React frontend
    ├── src/
    │   ├── pages/   # Dashboard pages
    │   ├── components/
    │   └── context/ # Auth context
```

## Installation

1. Install root dependencies:
```bash
npm install
```

2. Install all dependencies (root, server, and client):
```bash
npm run install-all
```

## Running the Application

### Development Mode (Both Server and Client)
```bash
npm run dev
```

### Run Server Only
```bash
npm run server
```

### Run Client Only
```bash
npm run client
```

The server will run on `http://localhost:5001`
The client will run on `http://localhost:3000`

## Default Users

On first server start, a default super admin user is automatically created:

- **Email**: admin@marvella.com
- **Password**: admin123
- **Role**: super_admin

You can use this account to:
- Create other admin users
- Manage all properties
- Access all system features

The system supports the following roles:

- **super_admin**: Full system access
- **admin**: Property approval and management
- **operations**: Property inspections and check-in/out
- **property_owner**: Property listing and management (register via /register)
- **client**: Property booking (register via /register)
- **housekeeping**: Cleaning task management (created by admin)

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login
- `GET /api/auth/me` - Get current user

### Properties
- `GET /api/properties` - Get all properties (filtered by role)
- `GET /api/properties/:id` - Get property by ID
- `POST /api/properties` - Create property (Property Owner)
- `PUT /api/properties/:id` - Update property
- `PATCH /api/properties/:id/status` - Update status (Admin)

### Inspections
- `GET /api/inspections` - Get inspections
- `POST /api/inspections` - Schedule inspection (Admin)
- `POST /api/inspections/:id/complete` - Complete inspection (Operations)
- `POST /api/inspections/:id/review` - Review inspection (Admin)

### Bookings
- `GET /api/bookings` - Get bookings
- `POST /api/bookings` - Create booking (Client)
- `POST /api/bookings/:id/checkin` - Check in (Operations)
- `POST /api/bookings/:id/checkout` - Check out (Operations)

### Housekeeping
- `GET /api/housekeeping` - Get tasks
- `POST /api/housekeeping/:id/complete` - Complete task

### Analytics
- `GET /api/analytics/admin` - Admin analytics
- `GET /api/analytics/owner` - Property owner analytics

## Database

The prototype uses JSON files for data storage located in `server/data/`:
- `users.json`
- `properties.json`
- `bookings.json`
- `inspections.json`
- `housekeeping.json`
- `inventory.json`

## Email Notifications

Email notifications are configured but will log to console in development mode. To enable actual email sending, configure SMTP settings in `server/.env`:

```
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=your-email@gmail.com
EMAIL_PASS=your-app-password
```

## Notes

- This is a prototype implementation
- File uploads are configured but may need additional setup for production
- Email notifications work in development mode (console logging)
- The system uses JWT for authentication
- Role-based access control is implemented throughout

## License

ISC

# client-front-end
