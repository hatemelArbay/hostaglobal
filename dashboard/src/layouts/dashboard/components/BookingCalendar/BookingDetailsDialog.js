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

import PropTypes from "prop-types";

// @mui material components
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import IconButton from "@mui/material/IconButton";
import Divider from "@mui/material/Divider";
import Chip from "@mui/material/Chip";
import Box from "@mui/material/Box";
import Icon from "@mui/material/Icon";

// Material Dashboard 2 React components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";
import MDButton from "components/MDButton";

// date-fns
import { format } from "date-fns";

// Status colors
import { statusColors, statusLabels } from "layouts/dashboard/data/bookingsData";

function BookingDetailsDialog({ open, onClose, booking }) {
  if (!booking) return null;

  const statusColor = statusColors[booking.status] || statusColors.confirmed;
  const statusLabel = statusLabels[booking.status] || statusLabels.confirmed;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: 2,
        },
      }}
    >
      <DialogTitle>
        <MDBox display="flex" justifyContent="space-between" alignItems="center">
          <MDTypography variant="h5" fontWeight="medium">
            Booking Details
          </MDTypography>
          <IconButton onClick={onClose} size="small">
            <Icon>close</Icon>
          </IconButton>
        </MDBox>
      </DialogTitle>

      <DialogContent dividers>
        <MDBox>
          {/* Booking ID */}
          <MDBox mb={2}>
            <MDTypography variant="caption" color="text" fontWeight="regular">
              Booking ID
            </MDTypography>
            <MDTypography variant="body1" fontWeight="medium">
              {booking.bookingId || "N/A"}
            </MDTypography>
          </MDBox>

          <Divider sx={{ my: 2 }} />

          {/* Guest Name */}
          <MDBox mb={2}>
            <MDTypography variant="caption" color="text" fontWeight="regular">
              Guest Name
            </MDTypography>
            <MDTypography variant="body1" fontWeight="medium">
              {booking.guestName || "N/A"}
            </MDTypography>
          </MDBox>

          <Divider sx={{ my: 2 }} />

          {/* Property */}
          <MDBox mb={2}>
            <MDTypography variant="caption" color="text" fontWeight="regular">
              Property
            </MDTypography>
            <MDTypography variant="body1" fontWeight="medium">
              {booking.propertyName || "N/A"}
            </MDTypography>
          </MDBox>

          <Divider sx={{ my: 2 }} />

          {/* Stay Dates */}
          <MDBox mb={2}>
            <MDTypography variant="caption" color="text" fontWeight="regular">
              Stay Dates
            </MDTypography>
            <MDBox display="flex" alignItems="center" gap={1} mt={0.5}>
              <Icon fontSize="small" sx={{ color: "text.secondary" }}>
                calendar_today
              </Icon>
              <MDTypography variant="body1" fontWeight="medium">
                {booking.startDate
                  ? `${format(new Date(booking.startDate), "MMM dd, yyyy")} - ${format(
                      new Date(booking.endDate),
                      "MMM dd, yyyy"
                    )}`
                  : "N/A"}
              </MDTypography>
            </MDBox>
          </MDBox>

          <Divider sx={{ my: 2 }} />

          {/* Payment Total */}
          <MDBox mb={2}>
            <MDTypography variant="caption" color="text" fontWeight="regular">
              Payment Total
            </MDTypography>
            <MDTypography variant="h6" fontWeight="medium" color="success">
              ${booking.paymentTotal ? booking.paymentTotal.toFixed(2) : "0.00"}
            </MDTypography>
          </MDBox>

          <Divider sx={{ my: 2 }} />

          {/* Status */}
          <MDBox mb={2}>
            <MDTypography variant="caption" color="text" fontWeight="regular">
              Status
            </MDTypography>
            <MDBox mt={0.5}>
              <Chip
                label={statusLabel}
                sx={{
                  backgroundColor: statusColor,
                  color: "white",
                  fontWeight: "medium",
                }}
              />
            </MDBox>
          </MDBox>

          <Divider sx={{ my: 2 }} />

          {/* Contact Information */}
          <MDBox>
            <MDTypography variant="caption" color="text" fontWeight="regular" mb={1}>
              Contact Information
            </MDTypography>
            <MDBox display="flex" flexDirection="column" gap={1}>
              {booking.contactEmail && (
                <MDBox display="flex" alignItems="center" gap={1}>
                  <Icon fontSize="small" sx={{ color: "text.secondary" }}>
                    email
                  </Icon>
                  <MDTypography variant="body2">{booking.contactEmail}</MDTypography>
                </MDBox>
              )}
              {booking.contactPhone && (
                <MDBox display="flex" alignItems="center" gap={1}>
                  <Icon fontSize="small" sx={{ color: "text.secondary" }}>
                    phone
                  </Icon>
                  <MDTypography variant="body2">{booking.contactPhone}</MDTypography>
                </MDBox>
              )}
            </MDBox>
          </MDBox>
        </MDBox>
      </DialogContent>

      <DialogActions sx={{ p: 2 }}>
        <MDButton variant="outlined" color="secondary" onClick={onClose}>
          Close
        </MDButton>
      </DialogActions>
    </Dialog>
  );
}

BookingDetailsDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  booking: PropTypes.shape({
    bookingId: PropTypes.string,
    guestName: PropTypes.string,
    propertyName: PropTypes.string,
    propertyId: PropTypes.string,
    startDate: PropTypes.oneOfType([PropTypes.string, PropTypes.instanceOf(Date)]),
    endDate: PropTypes.oneOfType([PropTypes.string, PropTypes.instanceOf(Date)]),
    paymentTotal: PropTypes.number,
    status: PropTypes.string,
    contactEmail: PropTypes.string,
    contactPhone: PropTypes.string,
  }),
};

export default BookingDetailsDialog;
