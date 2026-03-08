# Booking Calendar Integration Guide

This document explains how the Booking Calendar has been integrated into the Property Owner Dashboard and how to connect it with your API.

## Overview

The Booking Calendar component has been successfully integrated into the dashboard. It provides:

- **Month/Week/Day views** - Switch between different calendar views
- **Color-coded bookings** - Bookings are color-coded by status (Confirmed, Pending, Cancelled)
- **Booking details dialog** - Click on any booking to see full details
- **Filters** - Filter by property, status, and date range
- **Navigation controls** - Navigate between months/weeks, jump to today
- **Responsive design** - Matches the Material Dashboard UI style

## Components Created

### 1. BookingCalendar Component

**Location:** `src/layouts/dashboard/components/BookingCalendar/index.js`

Main calendar component that displays bookings in a calendar format.

**Props:**

- `bookings` (array) - Array of booking objects
- `properties` (array) - Array of property objects for filtering
- `onBookingClick` (function, optional) - Callback when a booking is clicked

**Booking Object Structure:**

```javascript
{
  id: "booking-1",
  title: "Property Name - Guest Name",
  start: Date, // Start date of booking
  end: Date,   // End date of booking
  resource: {
    id: "booking-1",
    bookingId: "BK-1001",
    guestName: "John Smith",
    propertyId: "1",
    propertyName: "Luxury Beach Villa",
    status: "confirmed", // "confirmed", "pending", or "cancelled"
    paymentTotal: 1250.00,
    startDate: Date,
    endDate: Date,
    contactEmail: "john.smith@example.com",
    contactPhone: "+1-555-1234"
  }
}
```

### 2. BookingDetailsDialog Component

**Location:** `src/layouts/dashboard/components/BookingCalendar/BookingDetailsDialog.js`

Modal dialog that displays detailed information about a selected booking.

### 3. BookingFilters Component

**Location:** `src/layouts/dashboard/components/BookingCalendar/BookingFilters.js`

Filter controls for property, status, and date range.

### 4. BookingCalendarWrapper Component

**Location:** `src/layouts/dashboard/components/BookingCalendarWrapper/index.js`

Wrapper component that manages booking data and properties. This is where you should integrate your API calls.

### 5. Booking Data Structure

**Location:** `src/layouts/dashboard/data/bookingsData.js`

Contains sample booking data generator and status configuration.

## Integration with API

To integrate with your backend API, modify the `BookingCalendarWrapper` component:

### Step 1: Update the useEffect hook to fetch bookings

```javascript
useEffect(() => {
  // Fetch bookings from your API
  const fetchBookings = async () => {
    try {
      const response = await fetch("/api/bookings");
      const data = await response.json();

      // Transform API response to calendar format
      const formattedBookings = data.map((booking) => ({
        id: booking.id,
        title: `${booking.property.name} - ${booking.guestName}`,
        start: new Date(booking.startDate),
        end: new Date(booking.endDate),
        resource: {
          id: booking.id,
          bookingId: booking.bookingId,
          guestName: booking.guestName,
          propertyId: booking.property.id,
          propertyName: booking.property.name,
          status: booking.status,
          paymentTotal: booking.paymentTotal,
          startDate: new Date(booking.startDate),
          endDate: new Date(booking.endDate),
          contactEmail: booking.contactEmail,
          contactPhone: booking.contactPhone,
        },
      }));

      setBookings(formattedBookings);
    } catch (error) {
      console.error("Error fetching bookings:", error);
      // Handle error (show notification, etc.)
    }
  };

  fetchBookings();

  // Optionally set up polling or real-time updates
  // const interval = setInterval(fetchBookings, 60000); // Refresh every minute
  // return () => clearInterval(interval);
}, []);
```

### Step 2: Fetch properties from API

```javascript
useEffect(() => {
  // Fetch properties from your API
  const fetchProperties = async () => {
    try {
      const response = await fetch("/api/properties");
      const data = await response.json();

      // Transform API response
      const formattedProperties = data.map((property) => ({
        id: property.id,
        name: property.name,
      }));

      setProperties(formattedProperties);
    } catch (error) {
      console.error("Error fetching properties:", error);
    }
  };

  fetchProperties();
}, []);
```

### Step 3: Handle booking updates

If you want to handle booking updates (e.g., status changes), you can add a handler:

```javascript
const handleBookingUpdate = async (bookingId, updates) => {
  try {
    const response = await fetch(`/api/bookings/${bookingId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(updates),
    });

    if (response.ok) {
      // Refresh bookings
      fetchBookings();
    }
  } catch (error) {
    console.error("Error updating booking:", error);
  }
};
```

## Customization

### Changing Status Colors

Edit `src/layouts/dashboard/data/bookingsData.js`:

```javascript
export const statusColors = {
  confirmed: "#2e7d32", // Green
  pending: "#ed6c02", // Orange
  cancelled: "#d32f2f", // Red
};
```

### Adding Custom Actions

You can add custom actions to the booking details dialog by modifying `BookingDetailsDialog.js`:

```javascript
// Add action buttons in the DialogActions section
<MDButton variant="contained" color="primary" onClick={handleConfirmBooking}>
  Confirm Booking
</MDButton>
<MDButton variant="outlined" color="error" onClick={handleCancelBooking}>
  Cancel Booking
</MDButton>
```

### Styling the Calendar

The calendar uses Material-UI theme. To customize styles, modify the `sx` prop in the `MDBox` wrapper around the Calendar component in `BookingCalendar/index.js`.

## Dependencies

The following packages were installed:

- `react-big-calendar` - Calendar component library
- `moment` - Date manipulation library (used by react-big-calendar)
- `date-fns` - Date formatting utilities (used for display formatting)

## Usage Example

The BookingCalendar is already integrated into the dashboard at:

- **Route:** `/dashboard`
- **Location:** Below the statistics cards and charts

To use it in a different location, import and use the component:

```javascript
import BookingCalendarWrapper from "layouts/dashboard/components/BookingCalendarWrapper";

function MyComponent() {
  return (
    <div>
      <BookingCalendarWrapper />
    </div>
  );
}
```

## Notes

- The calendar uses `react-big-calendar` which requires `moment.js` for date handling
- Bookings are displayed with color-coding based on status
- Click on any booking event to see details in a modal dialog
- Filters work in real-time as you change them
- The calendar is responsive and adapts to different screen sizes

## Troubleshooting

### Calendar not displaying

- Ensure `react-big-calendar` CSS is imported (already done in `BookingCalendar/index.js`)
- Check browser console for errors
- Verify bookings data format matches expected structure

### Events not showing

- Ensure bookings array is properly formatted
- Check that `start` and `end` dates are valid Date objects
- Verify bookings are within the visible date range

### Filters not working

- Check that property IDs match between bookings and properties array
- Ensure status values match exactly (case-sensitive)
- Verify date range filters use valid Date objects

## API Response Format

Your API should return bookings in this format:

```json
{
  "bookings": [
    {
      "id": "1",
      "bookingId": "BK-1001",
      "guestName": "John Smith",
      "property": {
        "id": "1",
        "name": "Luxury Beach Villa"
      },
      "startDate": "2024-01-15T00:00:00Z",
      "endDate": "2024-01-20T00:00:00Z",
      "status": "confirmed",
      "paymentTotal": 1250.0,
      "contactEmail": "john.smith@example.com",
      "contactPhone": "+1-555-1234"
    }
  ]
}
```

And properties in this format:

```json
{
  "properties": [
    {
      "id": "1",
      "name": "Luxury Beach Villa"
    }
  ]
}
```
