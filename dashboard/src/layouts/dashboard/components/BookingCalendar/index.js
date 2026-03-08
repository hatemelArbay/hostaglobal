/**
=========================================================
* Material Dashboard 2 React - v2.2.0
=========================================================

* Product Page: https://www.creative-tim.com/product/material-dashboard-react
* Copyright 2023 Creative Tim (https://www.creative-tim.com)

Coded by www.creative-tim.com

 =========================================================

* The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
*/

import { useState, useMemo } from "react";
import PropTypes from "prop-types";

// @mui material components
import Card from "@mui/material/Card";
import Icon from "@mui/material/Icon";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
import ButtonGroup from "@mui/material/ButtonGroup";
import Box from "@mui/material/Box";

// react-big-calendar
import { Calendar, momentLocalizer } from "react-big-calendar";
import moment from "moment";

// Material Dashboard 2 React components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";

// Booking components
import BookingDetailsDialog from "./BookingDetailsDialog";
import BookingFilters from "./BookingFilters";

// Styles
import "react-big-calendar/lib/css/react-big-calendar.css";

// moment.js localizer for react-big-calendar
const localizer = momentLocalizer(moment);

function BookingCalendar({ bookings = [], properties = [], onBookingClick }) {
  const [view, setView] = useState("month");
  const [date, setDate] = useState(new Date());
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [filters, setFilters] = useState({
    propertyId: "all",
    status: "all",
    dateRange: null,
  });

  // Filter bookings based on filters
  const filteredBookings = useMemo(() => {
    let filtered = [...bookings];

    if (filters.propertyId !== "all") {
      filtered = filtered.filter((booking) => booking.resource?.propertyId === filters.propertyId);
    }

    if (filters.status !== "all") {
      filtered = filtered.filter((booking) => booking.resource?.status === filters.status);
    }

    if (filters.dateRange) {
      const [startDate, endDate] = filters.dateRange;
      filtered = filtered.filter((booking) => {
        const bookingStart = new Date(booking.start);
        return bookingStart >= startDate && bookingStart <= endDate;
      });
    }

    return filtered;
  }, [bookings, filters]);

  // Event style getter for color coding
  const eventStyleGetter = (event) => {
    const status = event.resource?.status || "confirmed";
    const colors = {
      confirmed: "#2e7d32",
      pending: "#ed6c02",
      cancelled: "#d32f2f",
    };

    const style = {
      backgroundColor: colors[status] || colors.confirmed,
      borderRadius: "4px",
      opacity: status === "cancelled" ? 0.7 : 1,
      color: "white",
      border: "0px",
      display: "block",
      padding: "2px 4px",
    };

    return { style };
  };

  // Handle event click
  const handleSelectEvent = (event) => {
    setSelectedBooking(event.resource);
    setDialogOpen(true);
    if (onBookingClick) {
      onBookingClick(event);
    }
  };

  // Navigate to previous period
  const navigate = (action) => {
    const newDate = new Date(date);
    if (view === "month") {
      newDate.setMonth(action === "PREV" ? date.getMonth() - 1 : date.getMonth() + 1);
    } else if (view === "week") {
      newDate.setDate(action === "PREV" ? date.getDate() - 7 : date.getDate() + 7);
    } else if (view === "day") {
      newDate.setDate(action === "PREV" ? date.getDate() - 1 : date.getDate() + 1);
    }
    setDate(newDate);
  };

  // Handle view change
  const handleViewChange = (newView) => {
    setView(newView);
  };

  // Handle date change
  const handleNavigate = (newDate) => {
    setDate(newDate);
  };

  // Handle today button
  const handleToday = () => {
    setDate(new Date());
  };

  // Close dialog
  const handleCloseDialog = () => {
    setDialogOpen(false);
    setSelectedBooking(null);
  };

  // Format date for display
  const formatDate = (date) => {
    return moment(date).format("MMMM YYYY");
  };

  return (
    <Card>
      <MDBox p={3}>
        {/* Header with title and controls */}
        <MDBox display="flex" justifyContent="space-between" alignItems="center" mb={3}>
          <MDTypography variant="h5" fontWeight="medium">
            Booking Calendar
          </MDTypography>
          <MDBox display="flex" alignItems="center" gap={2}>
            {/* Navigation buttons */}
            <MDBox display="flex" alignItems="center" gap={1}>
              <IconButton size="small" onClick={() => navigate("PREV")}>
                <Icon>chevron_left</Icon>
              </IconButton>
              <Button size="small" onClick={handleToday}>
                Today
              </Button>
              <IconButton size="small" onClick={() => navigate("NEXT")}>
                <Icon>chevron_right</Icon>
              </IconButton>
            </MDBox>
            {/* View selector */}
            <ButtonGroup size="small" variant="outlined">
              <Button
                variant={view === "month" ? "contained" : "outlined"}
                onClick={() => handleViewChange("month")}
              >
                Month
              </Button>
              <Button
                variant={view === "week" ? "contained" : "outlined"}
                onClick={() => handleViewChange("week")}
              >
                Week
              </Button>
              <Button
                variant={view === "day" ? "contained" : "outlined"}
                onClick={() => handleViewChange("day")}
              >
                Day
              </Button>
            </ButtonGroup>
          </MDBox>
        </MDBox>

        {/* Current date display */}
        <MDBox mb={2}>
          <MDTypography variant="h6" fontWeight="regular">
            {formatDate(date)}
          </MDTypography>
        </MDBox>

        {/* Filters */}
        <MDBox mb={3}>
          <BookingFilters filters={filters} onFiltersChange={setFilters} properties={properties} />
        </MDBox>

        {/* Calendar */}
        <MDBox
          sx={{
            height: view === "month" ? "600px" : view === "week" ? "500px" : "400px",
            "& .rbc-calendar": {
              fontFamily: "inherit",
            },
            "& .rbc-header": {
              padding: "8px",
              fontWeight: 500,
              borderBottom: "1px solid #e0e0e0",
            },
            "& .rbc-today": {
              backgroundColor: "rgba(25, 118, 210, 0.1)",
            },
            "& .rbc-off-range-bg": {
              backgroundColor: "#f5f5f5",
            },
            "& .rbc-event": {
              padding: "2px 4px",
              borderRadius: "4px",
              fontSize: "0.875rem",
            },
            "& .rbc-event-label": {
              fontSize: "0.75rem",
            },
          }}
        >
          <Calendar
            localizer={localizer}
            events={filteredBookings}
            startAccessor="start"
            endAccessor="end"
            style={{ height: "100%" }}
            view={view}
            date={date}
            onView={handleViewChange}
            onNavigate={handleNavigate}
            onSelectEvent={handleSelectEvent}
            eventPropGetter={eventStyleGetter}
            popup
            showMultiDayTimes
          />
        </MDBox>

        {/* Status Legend */}
        <MDBox mt={3} display="flex" gap={3} alignItems="center">
          <MDTypography variant="button" fontWeight="medium">
            Status:
          </MDTypography>
          <MDBox display="flex" alignItems="center" gap={1}>
            <Box
              sx={{
                width: 16,
                height: 16,
                backgroundColor: "#2e7d32",
                borderRadius: "4px",
              }}
            />
            <MDTypography variant="caption">Confirmed</MDTypography>
          </MDBox>
          <MDBox display="flex" alignItems="center" gap={1}>
            <Box
              sx={{
                width: 16,
                height: 16,
                backgroundColor: "#ed6c02",
                borderRadius: "4px",
              }}
            />
            <MDTypography variant="caption">Pending</MDTypography>
          </MDBox>
          <MDBox display="flex" alignItems="center" gap={1}>
            <Box
              sx={{
                width: 16,
                height: 16,
                backgroundColor: "#d32f2f",
                borderRadius: "4px",
                opacity: 0.7,
              }}
            />
            <MDTypography variant="caption">Cancelled</MDTypography>
          </MDBox>
        </MDBox>
      </MDBox>

      {/* Booking Details Dialog */}
      {selectedBooking && (
        <BookingDetailsDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          booking={selectedBooking}
        />
      )}
    </Card>
  );
}

BookingCalendar.propTypes = {
  bookings: PropTypes.array,
  properties: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
    })
  ),
  onBookingClick: PropTypes.func,
};

export default BookingCalendar;
