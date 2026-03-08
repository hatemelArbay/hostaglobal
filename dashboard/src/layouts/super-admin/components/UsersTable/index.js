/**
 * Users Management Table
 * Super Admin can create, view, update, and deactivate user accounts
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
import Select from "@mui/material/Select";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";

// Material Dashboard 2 React components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";
import MDButton from "components/MDButton";

// Material Dashboard 2 React examples
import DataTable from "examples/Tables/DataTable";

// API
import { superAdminAPI } from "utils/api";

function UsersTable({ onUpdate }) {
  const [data, setData] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [actionDialog, setActionDialog] = useState({ open: false, action: null });
  const [createDialog, setCreateDialog] = useState(false);
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    password: "",
    role: "",
  });

  useEffect(() => {
    fetchUsers();
    fetchRoles();
  }, []);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const response = await superAdminAPI.getAllUsers();
      setData(response.data || []);
    } catch (error) {
      console.error("Error fetching users:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchRoles = async () => {
    try {
      const response = await superAdminAPI.getAvailableRoles();
      setRoles(response.data || []);
    } catch (error) {
      console.error("Error fetching roles:", error);
    }
  };

  const handleCreateUser = async () => {
    try {
      // Find role name from role ID
      const selectedRole = roles.find((r) => r._id === formData.role);
      if (!selectedRole) {
        alert("Please select a role");
        return;
      }

      const userData = {
        fullName: formData.fullName,
        email: formData.email,
        roleName: selectedRole.name,
        ...(formData.password && { password: formData.password }),
      };

      const response = await superAdminAPI.createUserAccount(userData);
      if (response.success) {
        await fetchUsers();
        if (onUpdate) onUpdate();
        setCreateDialog(false);
        setFormData({ fullName: "", email: "", password: "", role: "" });
        alert("User created successfully! Credentials have been sent via email.");
      }
    } catch (error) {
      console.error("Error creating user:", error);
      alert(`Failed to create user: ${error.message}`);
    }
  };

  const handleDeactivate = async (userId) => {
    try {
      const response = await superAdminAPI.deactivateUserAccount(userId);
      if (response.success) {
        await fetchUsers();
        if (onUpdate) onUpdate();
        setActionDialog({ open: false, action: null });
      }
    } catch (error) {
      console.error("Error deactivating user:", error);
      alert(`Failed to deactivate user: ${error.message}`);
    }
  };

  const openMenu = ({ currentTarget }, user) => {
    setMenu(currentTarget);
    setSelectedUser(user);
  };

  const closeMenu = () => {
    setMenu(null);
    setSelectedUser(null);
  };

  const openActionDialog = (action) => {
    setActionDialog({ open: true, action });
    closeMenu();
  };

  const confirmAction = () => {
    if (selectedUser && actionDialog.action === "deactivate") {
      handleDeactivate(selectedUser._id);
    }
  };

  const columns = [
    { Header: "Name", accessor: "fullName", width: "25%" },
    { Header: "Email", accessor: "email", width: "25%" },
    {
      Header: "Role",
      accessor: "role",
      width: "20%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => <Chip label={value || "N/A"} color="info" size="small" />,
    },
    {
      Header: "Status",
      accessor: "isActive",
      width: "15%",
      // eslint-disable-next-line react/prop-types
      Cell: ({ value }) => (
        <Chip
          label={value ? "Active" : "Inactive"}
          color={value ? "success" : "error"}
          size="small"
        />
      ),
    },
    {
      Header: "Email Verified",
      accessor: "emailVerified",
      width: "15%",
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

  const rows = data.map((user) => ({
    fullName: user.fullName,
    email: user.email,
    role: user.role?.name || "N/A",
    isActive: user.isActive !== false,
    emailVerified: user.emailVerified || false,
    _id: user._id,
  }));

  const renderMenu = (
    <Menu
      id="user-menu"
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
      {selectedUser?.isActive && (
        <MenuItem onClick={() => openActionDialog("deactivate")}>Deactivate</MenuItem>
      )}
    </Menu>
  );

  return (
    <>
      <Card>
        <MDBox display="flex" justifyContent="space-between" alignItems="center" p={3}>
          <MDBox>
            <MDTypography variant="h6" gutterBottom>
              Users Management
            </MDTypography>
            <MDBox display="flex" alignItems="center" lineHeight={0}>
              <Icon
                sx={{
                  fontWeight: "bold",
                  color: ({ palette: { info } }) => info.main,
                  mt: -0.5,
                }}
              >
                people
              </Icon>
              <MDTypography variant="button" fontWeight="regular" color="text">
                &nbsp;<strong>{data.length}</strong> users
              </MDTypography>
            </MDBox>
          </MDBox>
          <MDBox display="flex" gap={1}>
            <MDButton
              variant="gradient"
              color="success"
              size="small"
              onClick={() => setCreateDialog(true)}
            >
              <Icon>add</Icon>&nbsp;Create User
            </MDButton>
            <MDButton variant="gradient" color="info" size="small" onClick={fetchUsers}>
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

      {/* Create User Dialog */}
      <Dialog open={createDialog} onClose={() => setCreateDialog(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Create New User</DialogTitle>
        <DialogContent>
          <MDBox display="flex" flexDirection="column" gap={2} pt={2}>
            <TextField
              label="Full Name"
              fullWidth
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
            />
            <TextField
              label="Email"
              type="email"
              fullWidth
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            />
            <FormControl fullWidth>
              <InputLabel>Role</InputLabel>
              <Select
                value={formData.role}
                label="Role"
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
              >
                {roles
                  .filter((role) => role.name !== "Property Owner" && role.name !== "Client")
                  .map((role) => (
                    <MenuItem key={role._id} value={role._id}>
                      {role.name}
                    </MenuItem>
                  ))}
              </Select>
            </FormControl>
            <MDTypography variant="caption" color="text">
              Note: Password will be auto-generated and sent via email (except for Client role)
            </MDTypography>
          </MDBox>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateDialog(false)}>Cancel</Button>
          <Button onClick={handleCreateUser} color="primary" variant="contained">
            Create
          </Button>
        </DialogActions>
      </Dialog>

      {/* Deactivate Confirmation Dialog */}
      <Dialog
        open={actionDialog.open}
        onClose={() => setActionDialog({ open: false, action: null })}
      >
        <DialogTitle>Confirm Deactivation</DialogTitle>
        <DialogContent>
          <MDTypography>
            Are you sure you want to deactivate this user?
            {selectedUser && (
              <>
                <br />
                <strong>{selectedUser.fullName}</strong> ({selectedUser.email})
              </>
            )}
          </MDTypography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setActionDialog({ open: false, action: null })}>Cancel</Button>
          <Button onClick={confirmAction} color="error" variant="contained">
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

UsersTable.propTypes = {
  onUpdate: PropTypes.func,
};

UsersTable.defaultProps = {
  onUpdate: null,
};

export default UsersTable;
