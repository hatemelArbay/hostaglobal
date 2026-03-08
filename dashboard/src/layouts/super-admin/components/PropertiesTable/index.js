/**
 * Properties Management Table
 * Super Admin can view and approve/reject properties
 */

import { useState, useEffect } from "react";
import PropTypes from "prop-types";

// @mui material components
import Card from "@mui/material/Card";
import Icon from "@mui/material/Icon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Chip from "@mui/material/Chip";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import TextField from "@mui/material/TextField";

// Material Dashboard 2 React components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";
import MDButton from "components/MDButton";

// Material Dashboard 2 React examples
import DataTable from "examples/Tables/DataTable";

// API
import { superAdminAPI } from "utils/api";

function PropertiesTable({ onUpdate }) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState(null);
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [actionDialog, setActionDialog] = useState({ open: false, action: null });
  const [rejectReason, setRejectReason] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  useEffect(() => {
    fetchProperties();
  }, [statusFilter]);

  const fetchProperties = async () => {
    try {
      setLoading(true);
      let response;
      if (statusFilter === "all") {
        response = await superAdminAPI.getAllProperties();
      } else if (statusFilter === "ready-for-approval") {
        response = await superAdminAPI.getPropertiesReadyForApproval();
      } else {
        response = await superAdminAPI.getPropertiesByStatus(statusFilter);
      }
      setData(response.data || []);
    } catch (error) {
      console.error("Error fetching properties:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (propertyId, action, reason = "") => {
    try {
      let response;
      switch (action) {
        case "approve":
          response = await superAdminAPI.approveProperty(propertyId);
          break;
        case "reject":
          if (!reason || reason.trim().length === 0) {
            alert("Rejection reason is required");
            return;
          }
          response = await superAdminAPI.rejectProperty(propertyId, reason);
          break;
        default:
          return;
      }

      if (response.success) {
        await fetchProperties();
        if (onUpdate) onUpdate();
        setActionDialog({ open: false, action: null });
        setRejectReason("");
      }
    } catch (error) {
      console.error(`Error ${action}ing property:`, error);
      alert(`Failed to ${action} property: ${error.message}`);
    }
  };

  const openMenu = ({ currentTarget }, property) => {
    setMenu(currentTarget);
    setSelectedProperty(property);
  };

  const closeMenu = () => {
    setMenu(null);
    setSelectedProperty(null);
  };

  const openActionDialog = (action) => {
    setActionDialog({ open: true, action });
    closeMenu();
  };

  const confirmAction = () => {
    if (selectedProperty && actionDialog.action) {
      if (actionDialog.action === "reject" && !rejectReason.trim()) {
        alert("Please provide a reason for rejection");
        return;
      }
      handleAction(selectedProperty._id, actionDialog.action, rejectReason);
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case "Approved":
        return "success";
      case "Pending":
        return "warning";
      case "Inspection":
        return "info";
      case "Inspection_Completed":
        return "primary";
      case "Rejected":
        return "error";
      default:
        return "info";
    }
  };

  const columns = [
    { Header: "Property ID", accessor: "shortId", width: "12%" },
    { Header: "Title", accessor: "title", width: "20%" },
    { Header: "Type", accessor: "propertyType", width: "10%" },
    { Header: "Location", accessor: "location", width: "18%" },
    {
      Header: "Status",
      accessor: "status",
      width: "15%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => <Chip label={value} color={getStatusColor(value)} size="small" />,
    },
    {
      Header: "Featured",
      accessor: "featured",
      width: "10%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => (
        <Chip label={value ? "Yes" : "No"} color={value ? "success" : "default"} size="small" />
      ),
    },
    {
      Header: "Actions",
      accessor: "actions",
      width: "10%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ row }) => {
        // eslint-disable-next-line react/prop-types
        const handleClick = (e) => openMenu(e, row.original);
        return (
          <Icon
            sx={{ cursor: "pointer", fontWeight: "bold" }}
            fontSize="small"
            onClick={handleClick}
          >
            more_vert
          </Icon>
        );
      },
    },
  ];

  const rows = data.map((property) => {
    // Extract multilingual fields
    const title =
      typeof property.title === "object"
        ? property.title?.en || property.title?.ar || "N/A"
        : property.title || "N/A";

    const city =
      typeof property.city === "object"
        ? property.city?.en || property.city?.ar || ""
        : property.city || "";

    const country =
      typeof property.country === "object"
        ? property.country?.en || property.country?.ar || ""
        : property.country || "";

    const address =
      typeof property.address === "object"
        ? property.address?.en || property.address?.ar || ""
        : property.address || "";

    const location = city && country ? `${city}, ${country}` : city || country || address || "N/A";

    return {
      shortId: property.shortId ? `ID: ${property.shortId}` : "N/A",
      title,
      propertyType: property.propertyType || "N/A",
      location,
      status: property.status,
      featured: property.featured || false,
      _id: property._id,
    };
  });

  const renderMenu = (
    <Menu
      id="property-menu"
      anchorEl={menu}
      anchorOrigin={{
        vertical: "top",
        horizontal: "left",
      }}
      transformOrigin={{
        vertical: "top",
        horizontal: "right",
      }}
      open={Boolean(menu)}
      onClose={closeMenu}
    >
      {selectedProperty?.status === "Inspection_Completed" && (
        <>
          <MenuItem onClick={() => openActionDialog("approve")}>Approve</MenuItem>
          <MenuItem onClick={() => openActionDialog("reject")}>Reject</MenuItem>
        </>
      )}
      <MenuItem
        onClick={() =>
          window.open(
            `/admin/properties/${selectedProperty?._id || selectedProperty?.id}`,
            "_blank"
          )
        }
      >
        View Details
      </MenuItem>
    </Menu>
  );

  return (
    <>
      <Card>
        <MDBox display="flex" justifyContent="space-between" alignItems="center" p={3}>
          <MDBox>
            <MDTypography variant="h6" gutterBottom>
              Properties Management
            </MDTypography>
            <MDBox display="flex" alignItems="center" lineHeight={0}>
              <Icon
                sx={{
                  fontWeight: "bold",
                  color: ({ palette: { info } }) => info.main,
                  mt: -0.5,
                }}
              >
                home
              </Icon>
              <MDTypography variant="button" fontWeight="regular" color="text">
                &nbsp;<strong>{data.length}</strong> properties
              </MDTypography>
            </MDBox>
          </MDBox>
          <MDBox display="flex" gap={1}>
            <MDButton
              variant={statusFilter === "all" ? "gradient" : "outlined"}
              color="info"
              size="small"
              onClick={() => setStatusFilter("all")}
            >
              All
            </MDButton>
            <MDButton
              variant={statusFilter === "ready-for-approval" ? "gradient" : "outlined"}
              color="primary"
              size="small"
              onClick={() => setStatusFilter("ready-for-approval")}
            >
              Ready for Approval
            </MDButton>
            <MDButton variant="gradient" color="info" size="small" onClick={fetchProperties}>
              <Icon>refresh</Icon>
            </MDButton>
          </MDBox>
        </MDBox>
        <MDBox>
          <DataTable
            table={{ columns, rows }}
            showTotalEntries={false}
            isSorted={false}
            noEndBorder
            entriesPerPage={{ defaultValue: 10, entries: [5, 10, 15, 20, 25] }}
            canSearch
          />
        </MDBox>
      </Card>

      {renderMenu}

      {/* Action Confirmation Dialog */}
      <Dialog
        open={actionDialog.open}
        onClose={() => {
          setActionDialog({ open: false, action: null });
          setRejectReason("");
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          Confirm{" "}
          {actionDialog.action
            ? actionDialog.action.charAt(0).toUpperCase() + actionDialog.action.slice(1)
            : ""}
        </DialogTitle>
        <DialogContent>
          <MDBox display="flex" flexDirection="column" gap={2} pt={1}>
            <MDTypography>
              Are you sure you want to {actionDialog.action} this property?
              {selectedProperty && (
                <>
                  <br />
                  <strong>
                    {typeof selectedProperty.title === "object"
                      ? selectedProperty.title?.en || selectedProperty.title?.ar || "N/A"
                      : selectedProperty.title || "N/A"}
                  </strong>
                </>
              )}
            </MDTypography>
            {actionDialog.action === "reject" && (
              <MDBox>
                <MDTypography variant="caption" color="text" mb={1} display="block">
                  Reason for rejection (required):
                </MDTypography>
                <TextField
                  multiline
                  rows={4}
                  fullWidth
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Please provide a reason for rejection..."
                  required
                />
              </MDBox>
            )}
          </MDBox>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setActionDialog({ open: false, action: null });
              setRejectReason("");
            }}
          >
            Cancel
          </Button>
          <Button onClick={confirmAction} color="primary" variant="contained">
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

PropertiesTable.propTypes = {
  onUpdate: PropTypes.func,
};

PropertiesTable.defaultProps = {
  onUpdate: null,
};

export default PropertiesTable;
