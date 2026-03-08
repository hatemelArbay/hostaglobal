/**
 * Host Global - Property Rental Management System
 * Booking Calendar Wrapper Component
 */

import { useState, useEffect } from "react";

// Components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";
import BookingCalendar from "../BookingCalendar";

// API
import { propertyOwnerAPI } from "utils/api";

// Data
import generateSampleBookings from "layouts/dashboard/data/bookingsData";

function BookingCalendarWrapper({ propertyOwnerMode = false }) {
  const [bookings, setBookings] = useState([]);
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);

  // Load properties and bookings
  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);

        if (propertyOwnerMode) {
          // Fetch property owner's properties
          const propertiesResponse = await propertyOwnerAPI.getMyProperties();
          const ownerProperties = propertiesResponse.data || [];

          // Format properties for calendar
          const formattedProperties = ownerProperties.map((prop) => ({
            id: prop._id || prop.id,
            name: prop.title || prop.name || "Untitled Property",
          }));

          setProperties(formattedProperties);

          // TODO: Fetch actual bookings for property owner's properties
          // For now, filter sample bookings to only show bookings for owner's properties
          const propertyIds = formattedProperties.map((p) => p.id);
          const sampleBookings = generateSampleBookings();
          const filteredBookings = sampleBookings.filter((booking) =>
            propertyIds.includes(booking.propertyId)
          );

          setBookings(filteredBookings);
        } else {
          // For admin/staff: show all properties and bookings
          setProperties([
            { id: "1", name: "Luxury Beach Villa" },
            { id: "2", name: "Downtown Apartment" },
            { id: "3", name: "Mountain Cabin" },
            { id: "4", name: "City Loft" },
            { id: "5", name: "Country House" },
          ]);

          const sampleBookings = generateSampleBookings();
          setBookings(sampleBookings);
        }
      } catch (error) {
        console.error("Error loading calendar data:", error);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [propertyOwnerMode]);

  // Handle booking click
  const handleBookingClick = (event) => {
    console.log("Booking clicked:", event);
  };

  if (loading) {
    return (
      <MDBox p={3} textAlign="center">
        <MDTypography variant="body2" color="text">
          Loading calendar...
        </MDTypography>
      </MDBox>
    );
  }

  return (
    <BookingCalendar
      bookings={bookings}
      properties={properties}
      onBookingClick={handleBookingClick}
    />
  );
}

export default BookingCalendarWrapper;
