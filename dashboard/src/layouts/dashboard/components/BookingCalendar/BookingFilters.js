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
import Grid from "@mui/material/Grid";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Icon from "@mui/material/Icon";

// Material Dashboard 2 React components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";

// Status labels
import { statusLabels } from "layouts/dashboard/data/bookingsData";

function BookingFilters({ filters, onFiltersChange, properties = [] }) {
  const handlePropertyChange = (event) => {
    onFiltersChange({
      ...filters,
      propertyId: event.target.value,
    });
  };

  const handleStatusChange = (event) => {
    onFiltersChange({
      ...filters,
      status: event.target.value,
    });
  };

  const handleDateRangeChange = (type) => (event) => {
    const newDate = event.target.value ? new Date(event.target.value) : null;
    const dateRange = filters.dateRange || [null, null];
    const newDateRange = [...dateRange];

    if (type === "start") {
      newDateRange[0] = newDate;
    } else {
      newDateRange[1] = newDate;
    }

    onFiltersChange({
      ...filters,
      dateRange: newDateRange[0] || newDateRange[1] ? newDateRange : null,
    });
  };

  const clearFilters = () => {
    onFiltersChange({
      propertyId: "all",
      status: "all",
      dateRange: null,
    });
  };

  const formatDateForInput = (date) => {
    if (!date) return "";
    const d = new Date(date);
    return d.toISOString().split("T")[0];
  };

  return (
    <MDBox>
      <MDBox display="flex" justifyContent="space-between" alignItems="center" mb={2}>
        <MDTypography variant="h6" fontWeight="medium">
          Filters
        </MDTypography>
        <IconButton size="small" onClick={clearFilters} title="Clear filters">
          <Icon>clear</Icon>
        </IconButton>
      </MDBox>

      <Grid container spacing={2}>
        {/* Property Filter */}
        <Grid item xs={12} sm={6} md={3}>
          <FormControl fullWidth size="small">
            <InputLabel id="property-filter-label">Property</InputLabel>
            <Select
              labelId="property-filter-label"
              id="property-filter"
              value={filters.propertyId || "all"}
              label="Property"
              onChange={handlePropertyChange}
            >
              <MenuItem value="all">All Properties</MenuItem>
              {properties.map((property) => (
                <MenuItem key={property.id} value={property.id}>
                  {property.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Grid>

        {/* Status Filter */}
        <Grid item xs={12} sm={6} md={3}>
          <FormControl fullWidth size="small">
            <InputLabel id="status-filter-label">Status</InputLabel>
            <Select
              labelId="status-filter-label"
              id="status-filter"
              value={filters.status || "all"}
              label="Status"
              onChange={handleStatusChange}
            >
              <MenuItem value="all">All Statuses</MenuItem>
              {Object.entries(statusLabels).map(([key, label]) => (
                <MenuItem key={key} value={key}>
                  {label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Grid>

        {/* Start Date Filter */}
        <Grid item xs={12} sm={6} md={3}>
          <TextField
            fullWidth
            size="small"
            label="Start Date"
            type="date"
            value={formatDateForInput(filters.dateRange?.[0])}
            onChange={handleDateRangeChange("start")}
            InputLabelProps={{
              shrink: true,
            }}
          />
        </Grid>

        {/* End Date Filter */}
        <Grid item xs={12} sm={6} md={3}>
          <TextField
            fullWidth
            size="small"
            label="End Date"
            type="date"
            value={formatDateForInput(filters.dateRange?.[1])}
            onChange={handleDateRangeChange("end")}
            InputLabelProps={{
              shrink: true,
            }}
          />
        </Grid>
      </Grid>
    </MDBox>
  );
}

BookingFilters.propTypes = {
  filters: PropTypes.shape({
    propertyId: PropTypes.string,
    status: PropTypes.string,
    dateRange: PropTypes.array,
  }).isRequired,
  onFiltersChange: PropTypes.func.isRequired,
  properties: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
    })
  ),
};

export default BookingFilters;
