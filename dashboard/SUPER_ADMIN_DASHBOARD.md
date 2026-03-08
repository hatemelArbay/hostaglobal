# Super Admin Dashboard - Implementation Guide

## Overview

The Super Admin Dashboard has been successfully integrated into the Material Dashboard 2 React template. This dashboard provides comprehensive management capabilities for the Host Global property management system.

## What Was Implemented

### 1. API Service Utility (`src/utils/api.js`)

- Centralized API communication service
- Handles authentication tokens automatically
- Provides methods for:
  - Authentication (login)
  - Super Admin operations (property owners, properties, users)
  - Admin operations (property management, inspector assignment)

### 2. Authentication Context (`src/context/authContext.js`)

- Manages user authentication state
- Handles login/logout functionality
- Stores user data and token in localStorage
- Provides user role information for route protection

### 3. Super Admin Dashboard Layout (`src/layouts/super-admin/index.js`)

- Main dashboard with statistics cards showing:
  - Total Properties
  - Pending Property Owners
  - Pending Properties
  - Total Users
  - Revenue (placeholder for future implementation)
  - Occupancy Rate (placeholder for future implementation)
- Three main management sections:
  - Property Owners Management
  - Properties Management
  - Users Management

### 4. Property Owners Management Component (`src/layouts/super-admin/components/PropertyOwnersTable/index.js`)

- View all property owners with status filters
- Approve pending property owners
- Reject pending property owners
- Suspend active property owners
- Reactivate suspended property owners
- Shows email verification status

### 5. Properties Management Component (`src/layouts/super-admin/components/PropertiesTable/index.js`)

- View all properties with status filters
- Filter by "Ready for Approval" (Inspection_Completed status)
- Approve properties after inspection
- Reject properties after inspection
- View property details
- Shows featured property status

### 6. Users Management Component (`src/layouts/super-admin/components/UsersTable/index.js`)

- View all system users
- Create new user accounts (Admin, Operations, Financial Team, etc.)
- Deactivate user accounts
- Shows user role, status, and email verification
- Auto-generates passwords for non-Client roles

### 7. Updated Routes (`src/routes.js`)

- Added Super Admin specific routes
- Implemented role-based route filtering
- `getRoutes(userRole)` function returns appropriate routes based on user role

### 8. Updated App.js

- Integrated authentication context
- Role-based route rendering
- Updated brand name to "Host Global"

### 9. Updated Sign-In Page

- Integrated with authentication context
- Handles login with email/password
- Redirects based on user role after successful login
- Shows error messages for failed login attempts

## Setup Instructions

### 1. Environment Variables

Create a `.env` file in the `dashboard` folder:

```env
REACT_APP_API_URL=http://localhost:3000/api
```

### 2. Install Dependencies

```bash
cd dashboard
npm install
```

### 3. Start Development Server

```bash
npm start
```

## API Endpoints Used

### Authentication

- `POST /api/auth/login` - User login

### Super Admin - Property Owners

- `GET /api/admin/property-owners/pending` - Get pending property owners
- `GET /api/admin/property-owners` - Get all property owners (with optional status filter)
- `GET /api/admin/property-owners/:id` - Get property owner by ID
- `PATCH /api/admin/property-owners/:id/approve` - Approve property owner
- `PATCH /api/admin/property-owners/:id/reject` - Reject property owner
- `PATCH /api/admin/property-owners/:id/suspend` - Suspend property owner

### Super Admin - Properties

- `GET /api/admin/properties` - Get all properties (with optional filters)
- `GET /api/admin/properties/status/:status` - Get properties by status
- `GET /api/admin/properties/ready-for-approval` - Get properties ready for approval
- `GET /api/admin/properties/:id` - Get property by ID
- `PATCH /api/admin/properties/:id/approve` - Approve property
- `PATCH /api/admin/properties/:id/reject` - Reject property

### Super Admin - Users

- `GET /api/admin/roles` - Get available roles
- `POST /api/admin/users` - Create user account
- `GET /api/admin/users` - Get all users (with optional filters)
- `GET /api/admin/users/:id` - Get user by ID
- `PATCH /api/admin/users/:id` - Update user account
- `PATCH /api/admin/users/:id/deactivate` - Deactivate user account

## Features

### Statistics Dashboard

- Real-time statistics cards showing key metrics
- Auto-refreshes when actions are performed

### Property Owners Management

- Complete CRUD operations for property owners
- Status-based filtering
- Action confirmation dialogs
- Email verification status display

### Properties Management

- View all properties with filtering options
- Quick access to properties ready for approval
- Approve/reject functionality with confirmation
- Status indicators with color coding

### Users Management

- Create user accounts for various roles
- Role selection dropdown (excludes Property Owner and Client)
- Auto-generated passwords sent via email
- User deactivation capability

## Role-Based Access

The dashboard automatically shows/hides routes based on user role:

- **Super_Admin**: Full access to Super Admin dashboard and all features
- **Other Roles**: Standard dashboard access (can be customized)

## Next Steps

1. **Revenue & Occupancy Calculations**: Implement actual revenue and occupancy rate calculations from booking data
2. **Charts & Analytics**: Add charts for revenue trends, occupancy rates, property performance
3. **Notifications**: Add real-time notifications for pending approvals
4. **Search & Filters**: Enhance search and filtering capabilities
5. **Export Functionality**: Add CSV/PDF export for reports
6. **Property Details View**: Create detailed property view page
7. **User Profile Management**: Add user profile editing capabilities

## Notes

- All API calls include automatic token authentication
- Error handling is implemented throughout
- Loading states are shown during API calls
- Confirmation dialogs prevent accidental actions
- The dashboard is responsive and works on mobile devices

## Troubleshooting

### API Connection Issues

- Verify `REACT_APP_API_URL` is set correctly
- Ensure backend server is running on the specified port
- Check CORS configuration on backend

### Authentication Issues

- Clear localStorage and try logging in again
- Verify token is being stored correctly
- Check backend authentication endpoint

### Route Issues

- Verify user role is correctly set in localStorage
- Check routes.js for correct route definitions
- Ensure AuthProvider is wrapping the App component
