/**
 * Property Owners Management Table
 * Super Admin can approve, reject, or suspend property owners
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

function PropertyOwnersTable({ onUpdate }) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState(null);
  const [selectedOwner, setSelectedOwner] = useState(null);
  const [actionDialog, setActionDialog] = useState({ open: false, action: null });
  const [rejectReason, setRejectReason] = useState("");

  useEffect(() => {
    fetchPropertyOwners();
  }, []);

  const fetchPropertyOwners = async () => {
    try {
      setLoading(true);
      const response = await superAdminAPI.getAllPropertyOwners();
      setData(response.data || []);
    } catch (error) {
      console.error("Error fetching property owners:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (ownerId, action, reason = "") => {
    try {
      let response;
      switch (action) {
        case "approve":
          response = await superAdminAPI.approvePropertyOwner(ownerId);
          break;
        case "reject":
          if (!reason || reason.trim().length === 0) {
            alert("Rejection reason is required");
            return;
          }
          response = await superAdminAPI.rejectPropertyOwner(ownerId, reason);
          break;
        case "suspend":
          response = await superAdminAPI.suspendPropertyOwner(ownerId, reason);
          break;
        default:
          return;
      }

      if (response.success) {
        await fetchPropertyOwners();
        if (onUpdate) onUpdate();
        setActionDialog({ open: false, action: null });
        setRejectReason("");
      }
    } catch (error) {
      console.error(`Error ${action}ing property owner:`, error);
      alert(`Failed to ${action} property owner: ${error.message}`);
    }
  };

  const openMenu = ({ currentTarget }, owner) => {
    setMenu(currentTarget);
    setSelectedOwner(owner);
  };

  const closeMenu = () => {
    setMenu(null);
    setSelectedOwner(null);
  };

  const openActionDialog = (action) => {
    setActionDialog({ open: true, action });
    closeMenu();
  };

  const confirmAction = () => {
    if (selectedOwner && actionDialog.action) {
      if (actionDialog.action === "reject" && !rejectReason.trim()) {
        alert("Please provide a reason for rejection");
        return;
      }
      handleAction(selectedOwner._id, actionDialog.action, rejectReason);
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case "Active":
        return "success";
      case "Pending":
        return "warning";
      case "Rejected":
        return "error";
      case "Suspended":
        return "error";
      default:
        return "info";
    }
  };

  const columns = [
    { Header: "Name", accessor: "fullName", width: "15%" },
    { Header: "Email", accessor: "email", width: "20%" },
    { Header: "Phone", accessor: "phone", width: "12%" },
    {
      Header: "Type",
      accessor: "type",
      width: "10%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => (
        <Chip
          label={value || "Standard"}
          color={value === "VIP" ? "warning" : "default"}
          size="small"
          sx={{ fontWeight: "bold" }}
        />
      ),
    },
    {
      Header: "Status",
      accessor: "status",
      width: "10%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => <Chip label={value} color={getStatusColor(value)} size="small" />,
    },
    {
      Header: "Email Verified",
      accessor: "emailVerified",
      width: "10%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => (
        <Chip
          label={value ? "Verified" : "Not Verified"}
          color={value ? "success" : "warning"}
          size="small"
        />
      ),
    },
    {
      Header: "Notes",
      accessor: "notes",
      width: "13%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => (
        <MDTypography
          variant="caption"
          color="text"
          sx={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: "150px",
            display: "block",
          }}
          title={value || ""}
        >
          {value ? (value.length > 30 ? `${value.substring(0, 30)}...` : value) : "-"}
        </MDTypography>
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

  const rows = data.map((owner) => ({
    fullName: owner.fullName,
    email: owner.email,
    phone: owner.phone || "N/A",
    type: owner.type || "Standard",
    status: owner.status,
    emailVerified: owner.emailVerified || false,
    notes: owner.notes || "",
    _id: owner._id,
  }));

  const renderMenu = (
    <Menu
      id="property-owner-menu"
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
      {selectedOwner?.status === "Pending" && (
        <>
          <MenuItem onClick={() => openActionDialog("approve")}>Approve</MenuItem>
          <MenuItem onClick={() => openActionDialog("reject")}>Reject</MenuItem>
        </>
      )}
      {selectedOwner?.status === "Active" && (
        <MenuItem onClick={() => openActionDialog("suspend")}>Suspend</MenuItem>
      )}
      {selectedOwner?.status === "Suspended" && (
        <MenuItem onClick={() => openActionDialog("approve")}>Reactivate</MenuItem>
      )}
    </Menu>
  );

  return (
    <>
      <Card>
        <MDBox display="flex" justifyContent="space-between" alignItems="center" p={3}>
          <MDBox>
            <MDTypography variant="h6" gutterBottom>
              Property Owners Management
            </MDTypography>
            <MDBox display="flex" alignItems="center" lineHeight={0}>
              <Icon
                sx={{
                  fontWeight: "bold",
                  color: ({ palette: { info } }) => info.main,
                  mt: -0.5,
                }}
              >
                business
              </Icon>
              <MDTypography variant="button" fontWeight="regular" color="text">
                &nbsp;<strong>{data.length}</strong> property owners
              </MDTypography>
            </MDBox>
          </MDBox>
          <MDButton variant="gradient" color="info" size="small" onClick={fetchPropertyOwners}>
            <Icon>refresh</Icon>&nbsp;Refresh
          </MDButton>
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
              Are you sure you want to {actionDialog.action} this property owner?
              {selectedOwner && (
                <>
                  <br />
                  <strong>{selectedOwner.fullName}</strong> ({selectedOwner.email})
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

PropertyOwnersTable.propTypes = {
  onUpdate: PropTypes.func,
};

PropertyOwnersTable.defaultProps = {
  onUpdate: null,
};

export default PropertyOwnersTable;
