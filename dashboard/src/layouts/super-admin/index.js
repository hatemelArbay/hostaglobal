/**
 * Super Admin Dashboard
 * Main dashboard for Super Admin role
 */

import { useState, useEffect } from "react";

// @mui material components
import Grid from "@mui/material/Grid";

// Material Dashboard 2 React components
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";

// Material Dashboard 2 React example components
import DashboardLayout from "examples/LayoutContainers/DashboardLayout";
import DashboardNavbar from "examples/Navbars/DashboardNavbar";
import Footer from "examples/Footer";
import ComplexStatisticsCard from "examples/Cards/StatisticsCards/ComplexStatisticsCard";

// Chart components
import DefaultDoughnutChart from "examples/Charts/DoughnutCharts/DefaultDoughnutChart";
import VerticalBarChart from "examples/Charts/BarCharts/VerticalBarChart";
import PieChart from "examples/Charts/PieChart";
import ReportsLineChart from "examples/Charts/LineCharts/ReportsLineChart";

// Super Admin components
import PropertyOwnersTable from "./components/PropertyOwnersTable";
import PropertiesTable from "./components/PropertiesTable";
import UsersTable from "./components/UsersTable";

// API
import { superAdminAPI } from "utils/api";

function SuperAdminDashboard() {
  // Helper function to calculate percentage
  const calculatePercentage = (part, total) => {
    if (total > 0) {
      return Math.round((part / total) * 100);
    }
    return 0;
  };

  const [stats, setStats] = useState({
    // Properties Analytics
    totalProperties: 0,
    approvedProperties: 0,
    pendingProperties: 0,
    inspectionProperties: 0,
    inspectionCompletedProperties: 0,
    rejectedProperties: 0,
    featuredProperties: 0,
    propertiesReadyForApproval: 0,
    averagePropertyPrice: 0,
    totalPropertyValue: 0,
    propertiesByType: {},
    propertiesByCity: {},
    propertiesByCountry: {},

    // Property Owners Analytics
    totalPropertyOwners: 0,
    activePropertyOwners: 0,
    pendingPropertyOwners: 0,
    suspendedPropertyOwners: 0,
    rejectedPropertyOwners: 0,
    emailVerifiedOwners: 0,
    emailUnverifiedOwners: 0,

    // Users Analytics
    totalUsers: 0,
    activeUsers: 0,
    inactiveUsers: 0,
    emailVerifiedUsers: 0,
    emailUnverifiedUsers: 0,
    usersByRole: {},

    // Operational Analytics
    totalInspectors: 0,
    propertiesWithInspector: 0,
    propertiesWithoutInspector: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboardStats();
  }, []);

  const fetchDashboardStats = async () => {
    try {
      setLoading(true);

      // Fetch all data in parallel
      const [properties, propertyOwners, users, propertiesReady] = await Promise.all([
        superAdminAPI.getAllProperties(),
        superAdminAPI.getAllPropertyOwners(),
        superAdminAPI.getAllUsers(),
        superAdminAPI.getPropertiesReadyForApproval(),
      ]);

      // Extract data arrays (handle both response formats)
      const propertiesList = properties.data || properties.properties || [];
      const ownersList = propertyOwners.data || propertyOwners.owners || [];
      const usersList = users.data || users.users || [];
      const readyPropertiesList = propertiesReady.data || propertiesReady.properties || [];

      // ===== PROPERTIES ANALYTICS =====
      const totalProperties = propertiesList.length;
      const approvedProperties = propertiesList.filter((p) => p.status === "Approved").length;
      const pendingProperties = propertiesList.filter((p) => p.status === "Pending").length;
      const inspectionProperties = propertiesList.filter((p) => p.status === "Inspection").length;
      const inspectionCompletedProperties = propertiesList.filter(
        (p) => p.status === "Inspection_Completed"
      ).length;
      const rejectedProperties = propertiesList.filter((p) => p.status === "Rejected").length;
      const featuredProperties = propertiesList.filter((p) => p.featured === true).length;
      const propertiesReadyForApproval = readyPropertiesList.length;

      // Calculate average price and total value
      const propertiesWithPrice = propertiesList.filter((p) => p.price && p.price > 0);
      const totalPropertyValue = propertiesWithPrice.reduce((sum, p) => sum + (p.price || 0), 0);
      const averagePropertyPrice =
        propertiesWithPrice.length > 0 ? totalPropertyValue / propertiesWithPrice.length : 0;

      // Properties by type
      const propertiesByType = {};
      propertiesList.forEach((p) => {
        const type = p.propertyType || "Unknown";
        propertiesByType[type] = (propertiesByType[type] || 0) + 1;
      });

      // Properties by city
      const propertiesByCity = {};
      propertiesList.forEach((p) => {
        const city = p.city || "Unknown";
        propertiesByCity[city] = (propertiesByCity[city] || 0) + 1;
      });

      // Properties by country
      const propertiesByCountry = {};
      propertiesList.forEach((p) => {
        const country = p.country || "Unknown";
        propertiesByCountry[country] = (propertiesByCountry[country] || 0) + 1;
      });

      // Properties with/without inspector
      const propertiesWithInspector = propertiesList.filter((p) => p.assignedInspector).length;
      const propertiesWithoutInspector = propertiesList.length - propertiesWithInspector;

      // Time-based analytics - Last 7 days
      const getLast7Days = () => {
        const days = [];
        for (let i = 6; i >= 0; i--) {
          const date = new Date();
          date.setDate(date.getDate() - i);
          days.push(date.toLocaleDateString("en-US", { month: "short", day: "numeric" }));
        }
        return days;
      };

      const last7Days = getLast7Days();
      const propertiesByDate = {};
      const ownersByDate = {};
      const usersByDate = {};

      propertiesList.forEach((p) => {
        if (p.createdAt) {
          const date = new Date(p.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          });
          if (last7Days.includes(date)) {
            propertiesByDate[date] = (propertiesByDate[date] || 0) + 1;
          }
        }
      });

      ownersList.forEach((o) => {
        if (o.createdAt) {
          const date = new Date(o.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          });
          if (last7Days.includes(date)) {
            ownersByDate[date] = (ownersByDate[date] || 0) + 1;
          }
        }
      });

      usersList.forEach((u) => {
        if (u.createdAt) {
          const date = new Date(u.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          });
          if (last7Days.includes(date)) {
            usersByDate[date] = (usersByDate[date] || 0) + 1;
          }
        }
      });

      // ===== PROPERTY OWNERS ANALYTICS =====
      const totalPropertyOwners = ownersList.length;
      const activePropertyOwners = ownersList.filter((po) => po.status === "Active").length;
      const pendingPropertyOwners = ownersList.filter((po) => po.status === "Pending").length;
      const suspendedPropertyOwners = ownersList.filter((po) => po.status === "Suspended").length;
      const rejectedPropertyOwners = ownersList.filter((po) => po.status === "Rejected").length;
      const emailVerifiedOwners = ownersList.filter((po) => po.emailVerified === true).length;
      const emailUnverifiedOwners = ownersList.length - emailVerifiedOwners;

      // ===== USERS ANALYTICS =====
      const totalUsers = usersList.length;
      const activeUsers = usersList.filter((u) => u.isActive !== false).length;
      const inactiveUsers = usersList.length - activeUsers;
      const emailVerifiedUsers = usersList.filter((u) => u.emailVerified === true).length;
      const emailUnverifiedUsers = usersList.length - emailVerifiedUsers;

      // Users by role
      const usersByRole = {};
      usersList.forEach((u) => {
        const roleName = u.role?.name || "Unknown";
        usersByRole[roleName] = (usersByRole[roleName] || 0) + 1;
      });

      // ===== OPERATIONAL ANALYTICS =====
      // Get inspectors (Operations role users)
      const inspectors = usersList.filter((u) => u.role?.name === "Operations");
      const totalInspectors = inspectors.length;

      setStats({
        // Properties
        totalProperties,
        approvedProperties,
        pendingProperties,
        inspectionProperties,
        inspectionCompletedProperties,
        rejectedProperties,
        featuredProperties,
        propertiesReadyForApproval,
        averagePropertyPrice: Math.round(averagePropertyPrice),
        totalPropertyValue,
        propertiesByType,
        propertiesByCity,
        propertiesByCountry,
        propertiesWithInspector,
        propertiesWithoutInspector,
        propertiesByDate,
        ownersByDate,
        usersByDate,

        // Property Owners
        totalPropertyOwners,
        activePropertyOwners,
        pendingPropertyOwners,
        suspendedPropertyOwners,
        rejectedPropertyOwners,
        emailVerifiedOwners,
        emailUnverifiedOwners,

        // Users
        totalUsers,
        activeUsers,
        inactiveUsers,
        emailVerifiedUsers,
        emailUnverifiedUsers,
        usersByRole,

        // Operational
        totalInspectors,
        propertiesWithInspector,
        propertiesWithoutInspector,
      });
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
      // Set default stats on error to prevent crashes
      setStats({
        totalProperties: 0,
        approvedProperties: 0,
        pendingProperties: 0,
        inspectionProperties: 0,
        inspectionCompletedProperties: 0,
        rejectedProperties: 0,
        featuredProperties: 0,
        propertiesReadyForApproval: 0,
        averagePropertyPrice: 0,
        totalPropertyValue: 0,
        propertiesByType: {},
        propertiesByCity: {},
        propertiesByCountry: {},
        propertiesByDate: {},
        ownersByDate: {},
        usersByDate: {},
        totalPropertyOwners: 0,
        activePropertyOwners: 0,
        pendingPropertyOwners: 0,
        suspendedPropertyOwners: 0,
        rejectedPropertyOwners: 0,
        emailVerifiedOwners: 0,
        emailUnverifiedOwners: 0,
        totalUsers: 0,
        activeUsers: 0,
        inactiveUsers: 0,
        emailVerifiedUsers: 0,
        emailUnverifiedUsers: 0,
        usersByRole: {},
        totalInspectors: 0,
        propertiesWithInspector: 0,
        propertiesWithoutInspector: 0,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <DashboardLayout>
      <DashboardNavbar />
      <MDBox py={3}>
        {loading && (
          <MDBox display="flex" justifyContent="center" alignItems="center" minHeight="200px">
            <MDTypography variant="h6" color="text">
              Loading dashboard statistics...
            </MDTypography>
          </MDBox>
        )}
        {!loading && (
          <>
            {/* Primary Statistics - Overview */}
            <Grid container spacing={3}>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="dark"
                    icon="home"
                    title="Total Properties"
                    count={stats.totalProperties}
                    percentage={{
                      color: "success",
                      amount: "",
                      label: "All properties",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="people"
                    title="Total Users"
                    count={stats.totalUsers}
                    percentage={{
                      color: "success",
                      amount: "",
                      label: "All system users",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="info"
                    icon="business"
                    title="Property Owners"
                    count={stats.totalPropertyOwners}
                    percentage={{
                      color: "info",
                      amount: "",
                      label: "Total owners",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="warning"
                    icon="pending"
                    title="Ready for Approval"
                    count={stats.propertiesReadyForApproval}
                    percentage={{
                      color: "warning",
                      amount: "",
                      label: "Inspection completed",
                    }}
                  />
                </MDBox>
              </Grid>
            </Grid>

            {/* Property Status Analytics */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12}>
                <MDTypography variant="h6" fontWeight="medium" mb={2}>
                  Property Status Overview
                </MDTypography>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="check_circle"
                    title="Approved"
                    count={stats.approvedProperties}
                    percentage={{
                      color: "success",
                      amount: `${calculatePercentage(
                        stats.approvedProperties,
                        stats.totalProperties
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="warning"
                    icon="pending_actions"
                    title="Pending"
                    count={stats.pendingProperties}
                    percentage={{
                      color: "warning",
                      amount: `${calculatePercentage(
                        stats.pendingProperties,
                        stats.totalProperties
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="info"
                    icon="search"
                    title="Under Inspection"
                    count={stats.inspectionProperties + stats.inspectionCompletedProperties}
                    percentage={{
                      color: "info",
                      amount: `${calculatePercentage(
                        stats.inspectionProperties + stats.inspectionCompletedProperties,
                        stats.totalProperties
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="error"
                    icon="cancel"
                    title="Rejected"
                    count={stats.rejectedProperties}
                    percentage={{
                      color: "error",
                      amount: `${calculatePercentage(
                        stats.rejectedProperties,
                        stats.totalProperties
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
            </Grid>

            {/* Property Owners Analytics */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12}>
                <MDTypography variant="h6" fontWeight="medium" mb={2}>
                  Property Owners Analytics
                </MDTypography>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="verified_user"
                    title="Active Owners"
                    count={stats.activePropertyOwners}
                    percentage={{
                      color: "success",
                      amount: `${calculatePercentage(
                        stats.activePropertyOwners,
                        stats.totalPropertyOwners
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="warning"
                    icon="pending"
                    title="Pending Owners"
                    count={stats.pendingPropertyOwners}
                    percentage={{
                      color: "warning",
                      amount: `${calculatePercentage(
                        stats.pendingPropertyOwners,
                        stats.totalPropertyOwners
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="error"
                    icon="block"
                    title="Suspended"
                    count={stats.suspendedPropertyOwners}
                    percentage={{
                      color: "error",
                      amount: `${calculatePercentage(
                        stats.suspendedPropertyOwners,
                        stats.totalPropertyOwners
                      )}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="mark_email_read"
                    title="Email Verified"
                    count={stats.emailVerifiedOwners}
                    percentage={{
                      color: "success",
                      amount: `${calculatePercentage(
                        stats.emailVerifiedOwners,
                        stats.totalPropertyOwners
                      )}%`,
                      label: "verified",
                    }}
                  />
                </MDBox>
              </Grid>
            </Grid>

            {/* Users Analytics */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12}>
                <MDTypography variant="h6" fontWeight="medium" mb={2}>
                  Users Analytics
                </MDTypography>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="person"
                    title="Active Users"
                    count={stats.activeUsers}
                    percentage={{
                      color: "success",
                      amount: `${calculatePercentage(stats.activeUsers, stats.totalUsers)}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="error"
                    icon="person_off"
                    title="Inactive Users"
                    count={stats.inactiveUsers}
                    percentage={{
                      color: "error",
                      amount: `${calculatePercentage(stats.inactiveUsers, stats.totalUsers)}%`,
                      label: "of total",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="info"
                    icon="engineering"
                    title="Inspectors"
                    count={stats.totalInspectors}
                    percentage={{
                      color: "info",
                      amount: "",
                      label: "Operations team",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="mark_email_read"
                    title="Email Verified"
                    count={stats.emailVerifiedUsers}
                    percentage={{
                      color: "success",
                      amount: `${calculatePercentage(stats.emailVerifiedUsers, stats.totalUsers)}%`,
                      label: "verified",
                    }}
                  />
                </MDBox>
              </Grid>
            </Grid>

            {/* Property Financial & Operational Analytics */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12}>
                <MDTypography variant="h6" fontWeight="medium" mb={2}>
                  Financial & Operational Analytics
                </MDTypography>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="success"
                    icon="star"
                    title="Featured Properties"
                    count={stats.featuredProperties}
                    percentage={{
                      color: "success",
                      amount: `${calculatePercentage(
                        stats.featuredProperties,
                        stats.totalProperties
                      )}%`,
                      label: "featured",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="info"
                    icon="attach_money"
                    title="Avg Property Price"
                    count={`$${stats.averagePropertyPrice.toLocaleString()}`}
                    percentage={{
                      color: "info",
                      amount: "",
                      label: "Average listing price",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="primary"
                    icon="assignment_ind"
                    title="With Inspector"
                    count={stats.propertiesWithInspector}
                    percentage={{
                      color: "primary",
                      amount: `${calculatePercentage(
                        stats.propertiesWithInspector,
                        stats.totalProperties
                      )}%`,
                      label: "assigned",
                    }}
                  />
                </MDBox>
              </Grid>
              <Grid item xs={12} md={6} lg={3}>
                <MDBox mb={1.5}>
                  <ComplexStatisticsCard
                    color="warning"
                    icon="assignment_late"
                    title="Without Inspector"
                    count={stats.propertiesWithoutInspector}
                    percentage={{
                      color: "warning",
                      amount: `${calculatePercentage(
                        stats.propertiesWithoutInspector,
                        stats.totalProperties
                      )}%`,
                      label: "unassigned",
                    }}
                  />
                </MDBox>
              </Grid>
            </Grid>

            {/* Property Distribution Analytics */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12}>
                <MDTypography variant="h6" fontWeight="medium" mb={2}>
                  Property Distribution
                </MDTypography>
              </Grid>
              {Object.keys(stats.propertiesByType).length > 0 && (
                <>
                  {Object.entries(stats.propertiesByType)
                    .slice(0, 4)
                    .map(([type, count]) => (
                      <Grid item xs={12} md={6} lg={3} key={type}>
                        <MDBox mb={1.5}>
                          <ComplexStatisticsCard
                            color="info"
                            icon="category"
                            title={type.charAt(0).toUpperCase() + type.slice(1)}
                            count={count}
                            percentage={{
                              color: "info",
                              amount: `${calculatePercentage(count, stats.totalProperties)}%`,
                              label: "of total",
                            }}
                          />
                        </MDBox>
                      </Grid>
                    ))}
                </>
              )}
            </Grid>

            {/* Top Cities Analytics */}
            {Object.keys(stats.propertiesByCity).length > 0 && (
              <Grid container spacing={3} mt={2}>
                <Grid item xs={12}>
                  <MDTypography variant="h6" fontWeight="medium" mb={2}>
                    Properties by City (Top 4)
                  </MDTypography>
                </Grid>
                {Object.entries(stats.propertiesByCity)
                  .sort(([, a], [, b]) => b - a)
                  .slice(0, 4)
                  .map(([city, count]) => (
                    <Grid item xs={12} md={6} lg={3} key={city}>
                      <MDBox mb={1.5}>
                        <ComplexStatisticsCard
                          color="primary"
                          icon="location_city"
                          title={city}
                          count={count}
                          percentage={{
                            color: "primary",
                            amount: `${calculatePercentage(count, stats.totalProperties)}%`,
                            label: "of total",
                          }}
                        />
                      </MDBox>
                    </Grid>
                  ))}
              </Grid>
            )}

            {/* User Roles Breakdown */}
            {Object.keys(stats.usersByRole).length > 0 && (
              <Grid container spacing={3} mt={2}>
                <Grid item xs={12}>
                  <MDTypography variant="h6" fontWeight="medium" mb={2}>
                    Users by Role
                  </MDTypography>
                </Grid>
                {Object.entries(stats.usersByRole)
                  .slice(0, 4)
                  .map(([role, count]) => (
                    <Grid item xs={12} md={6} lg={3} key={role}>
                      <MDBox mb={1.5}>
                        <ComplexStatisticsCard
                          color="secondary"
                          icon="badge"
                          title={role}
                          count={count}
                          percentage={{
                            color: "secondary",
                            amount: `${calculatePercentage(count, stats.totalUsers)}%`,
                            label: "of total",
                          }}
                        />
                      </MDBox>
                    </Grid>
                  ))}
              </Grid>
            )}

            {/* ========== COMPREHENSIVE ANALYTICS CHARTS ========== */}
            <MDBox mt={4}>
              <MDTypography variant="h5" fontWeight="bold" mb={3}>
                📊 Deep Analytics & Insights
              </MDTypography>
            </MDBox>

            {/* Property Status Distribution Chart */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12} md={6} lg={4}>
                <DefaultDoughnutChart
                  icon={{ color: "info", component: "pie_chart" }}
                  title="Property Status Distribution"
                  description="Breakdown of all properties by status"
                  height="300px"
                  chart={{
                    labels: [
                      "Approved",
                      "Pending",
                      "Inspection",
                      "Inspection Completed",
                      "Rejected",
                    ],
                    datasets: {
                      label: "Properties",
                      backgroundColors: ["#4CAF50", "#FF9800", "#2196F3", "#9C27B0", "#F44336"],
                      data: [
                        stats.approvedProperties,
                        stats.pendingProperties,
                        stats.inspectionProperties,
                        stats.inspectionCompletedProperties,
                        stats.rejectedProperties,
                      ],
                    },
                    cutout: "60%",
                  }}
                />
              </Grid>

              {/* Property Owner Status Distribution */}
              <Grid item xs={12} md={6} lg={4}>
                <PieChart
                  icon={{ color: "success", component: "people" }}
                  title="Property Owner Status"
                  description="Distribution of property owners by status"
                  height="300px"
                  chart={{
                    labels: ["Active", "Pending", "Suspended", "Rejected"],
                    datasets: {
                      label: "Owners",
                      backgroundColors: ["#4CAF50", "#FF9800", "#F44336", "#9E9E9E"],
                      data: [
                        stats.activePropertyOwners,
                        stats.pendingPropertyOwners,
                        stats.suspendedPropertyOwners,
                        stats.rejectedPropertyOwners,
                      ],
                    },
                  }}
                />
              </Grid>

              {/* User Role Distribution */}
              {Object.keys(stats.usersByRole).length > 0 && (
                <Grid item xs={12} md={6} lg={4}>
                  <DefaultDoughnutChart
                    icon={{ color: "dark", component: "badge" }}
                    title="User Role Distribution"
                    description="Breakdown of users by their roles"
                    height="300px"
                    chart={{
                      labels: Object.keys(stats.usersByRole),
                      datasets: {
                        label: "Users",
                        backgroundColors: [
                          "#2196F3",
                          "#4CAF50",
                          "#FF9800",
                          "#9C27B0",
                          "#F44336",
                          "#00BCD4",
                        ],
                        data: Object.values(stats.usersByRole),
                      },
                      cutout: "60%",
                    }}
                  />
                </Grid>
              )}
            </Grid>

            {/* Property Type Distribution Bar Chart */}
            {Object.keys(stats.propertiesByType).length > 0 && (
              <Grid container spacing={3} mt={2}>
                <Grid item xs={12} lg={8}>
                  <VerticalBarChart
                    icon={{ color: "info", component: "category" }}
                    title="Properties by Type"
                    description="Distribution of properties across different types"
                    height="350px"
                    chart={{
                      labels: Object.keys(stats.propertiesByType),
                      datasets: [
                        {
                          label: "Properties",
                          color: "info",
                          data: Object.values(stats.propertiesByType),
                        },
                      ],
                    }}
                  />
                </Grid>

                {/* Top Cities Bar Chart */}
                {Object.keys(stats.propertiesByCity).length > 0 && (
                  <Grid item xs={12} lg={4}>
                    <VerticalBarChart
                      icon={{ color: "primary", component: "location_city" }}
                      title="Top Cities"
                      description="Properties distribution by city (Top 5)"
                      height="350px"
                      chart={{
                        labels: Object.entries(stats.propertiesByCity)
                          .sort(([, a], [, b]) => b - a)
                          .slice(0, 5)
                          .map(([city]) => city),
                        datasets: [
                          {
                            label: "Properties",
                            color: "primary",
                            data: Object.entries(stats.propertiesByCity)
                              .sort(([, a], [, b]) => b - a)
                              .slice(0, 5)
                              .map(([, count]) => count),
                          },
                        ],
                      }}
                    />
                  </Grid>
                )}
              </Grid>
            )}

            {/* Properties by Country & Email Verification Analytics */}
            <Grid container spacing={3} mt={2}>
              {Object.keys(stats.propertiesByCountry).length > 0 && (
                <Grid item xs={12} lg={6}>
                  <VerticalBarChart
                    icon={{ color: "success", component: "public" }}
                    title="Properties by Country"
                    description="Geographic distribution of properties"
                    height="300px"
                    chart={{
                      labels: Object.entries(stats.propertiesByCountry)
                        .sort(([, a], [, b]) => b - a)
                        .slice(0, 6)
                        .map(([country]) => country),
                      datasets: [
                        {
                          label: "Properties",
                          color: "success",
                          data: Object.entries(stats.propertiesByCountry)
                            .sort(([, a], [, b]) => b - a)
                            .slice(0, 6)
                            .map(([, count]) => count),
                        },
                      ],
                    }}
                  />
                </Grid>
              )}

              {/* Email Verification Status */}
              <Grid item xs={12} lg={6}>
                <DefaultDoughnutChart
                  icon={{ color: "warning", component: "mark_email_read" }}
                  title="Email Verification Status"
                  description="Property owners email verification breakdown"
                  height="300px"
                  chart={{
                    labels: ["Verified", "Unverified"],
                    datasets: {
                      label: "Owners",
                      backgroundColors: ["#4CAF50", "#FF9800"],
                      data: [stats.emailVerifiedOwners, stats.emailUnverifiedOwners],
                    },
                    cutout: "70%",
                  }}
                />
              </Grid>
            </Grid>

            {/* Inspector Assignment & User Status Analytics */}
            <Grid container spacing={3} mt={2}>
              {/* Inspector Assignment */}
              <Grid item xs={12} lg={6}>
                <PieChart
                  icon={{ color: "info", component: "assignment_ind" }}
                  title="Inspector Assignment"
                  description="Properties with and without assigned inspectors"
                  height="300px"
                  chart={{
                    labels: ["Assigned", "Unassigned"],
                    datasets: {
                      label: "Properties",
                      backgroundColors: ["#2196F3", "#FF9800"],
                      data: [stats.propertiesWithInspector, stats.propertiesWithoutInspector],
                    },
                  }}
                />
              </Grid>

              {/* User Status Distribution */}
              <Grid item xs={12} lg={6}>
                <DefaultDoughnutChart
                  icon={{ color: "dark", component: "person" }}
                  title="User Status Distribution"
                  description="Active vs Inactive users in the system"
                  height="300px"
                  chart={{
                    labels: ["Active", "Inactive"],
                    datasets: {
                      label: "Users",
                      backgroundColors: ["#4CAF50", "#9E9E9E"],
                      data: [stats.activeUsers, stats.inactiveUsers],
                    },
                    cutout: "70%",
                  }}
                />
              </Grid>
            </Grid>

            {/* Financial Analytics - Property Value Distribution */}
            {stats.totalPropertyValue > 0 && (
              <Grid container spacing={3} mt={2}>
                <Grid item xs={12}>
                  <MDTypography variant="h6" fontWeight="medium" mb={2}>
                    💰 Financial Analytics
                  </MDTypography>
                </Grid>
                <Grid item xs={12} md={4}>
                  <MDBox
                    p={3}
                    borderRadius="lg"
                    bgColor="success"
                    variant="gradient"
                    sx={{ height: "100%" }}
                  >
                    <MDTypography variant="h4" color="white" fontWeight="bold">
                      ${stats.totalPropertyValue.toLocaleString()}
                    </MDTypography>
                    <MDTypography variant="body2" color="white" opacity={0.8}>
                      Total Property Value
                    </MDTypography>
                  </MDBox>
                </Grid>
                <Grid item xs={12} md={4}>
                  <MDBox
                    p={3}
                    borderRadius="lg"
                    bgColor="info"
                    variant="gradient"
                    sx={{ height: "100%" }}
                  >
                    <MDTypography variant="h4" color="white" fontWeight="bold">
                      ${stats.averagePropertyPrice.toLocaleString()}
                    </MDTypography>
                    <MDTypography variant="body2" color="white" opacity={0.8}>
                      Average Property Price
                    </MDTypography>
                  </MDBox>
                </Grid>
                <Grid item xs={12} md={4}>
                  <MDBox
                    p={3}
                    borderRadius="lg"
                    bgColor="warning"
                    variant="gradient"
                    sx={{ height: "100%" }}
                  >
                    <MDTypography variant="h4" color="white" fontWeight="bold">
                      {stats.featuredProperties}
                    </MDTypography>
                    <MDTypography variant="body2" color="white" opacity={0.8}>
                      Featured Properties
                    </MDTypography>
                  </MDBox>
                </Grid>
              </Grid>
            )}

            {/* Time-Based Trends - Last 7 Days */}
            {(Object.keys(stats.propertiesByDate).length > 0 ||
              Object.keys(stats.ownersByDate).length > 0 ||
              Object.keys(stats.usersByDate).length > 0) && (
              <Grid container spacing={3} mt={2}>
                <Grid item xs={12}>
                  <MDTypography variant="h6" fontWeight="medium" mb={2}>
                    📈 Growth Trends (Last 7 Days)
                  </MDTypography>
                </Grid>
                <Grid item xs={12}>
                  <ReportsLineChart
                    color="info"
                    title="Registration & Creation Trends"
                    description="Daily registrations and property listings over the last week"
                    date="Last 7 days"
                    chart={{
                      labels: (() => {
                        const days = [];
                        for (let i = 6; i >= 0; i--) {
                          const date = new Date();
                          date.setDate(date.getDate() - i);
                          days.push(
                            date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
                          );
                        }
                        return days;
                      })(),
                      datasets: {
                        label: "Properties",
                        color: "info",
                        data: (() => {
                          const days = [];
                          for (let i = 6; i >= 0; i--) {
                            const date = new Date();
                            date.setDate(date.getDate() - i);
                            const dateStr = date.toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            });
                            days.push(stats.propertiesByDate[dateStr] || 0);
                          }
                          return days;
                        })(),
                      },
                    }}
                  />
                </Grid>
              </Grid>
            )}

            {/* Additional Deep Analytics Section */}
            <Grid container spacing={3} mt={2}>
              <Grid item xs={12}>
                <MDTypography variant="h6" fontWeight="medium" mb={2}>
                  🔍 Additional Insights
                </MDTypography>
              </Grid>

              {/* Approval Rate */}
              <Grid item xs={12} md={4}>
                <MDBox
                  p={3}
                  borderRadius="lg"
                  bgColor="white"
                  boxShadow="lg"
                  sx={{ height: "100%" }}
                >
                  <MDTypography variant="h5" fontWeight="bold" color="success">
                    {calculatePercentage(stats.approvedProperties, stats.totalProperties)}%
                  </MDTypography>
                  <MDTypography variant="body2" color="text">
                    Property Approval Rate
                  </MDTypography>
                  <MDTypography variant="caption" color="text" opacity={0.7}>
                    {stats.approvedProperties} of {stats.totalProperties} properties approved
                  </MDTypography>
                </MDBox>
              </Grid>

              {/* Inspection Completion Rate */}
              <Grid item xs={12} md={4}>
                <MDBox
                  p={3}
                  borderRadius="lg"
                  bgColor="white"
                  boxShadow="lg"
                  sx={{ height: "100%" }}
                >
                  <MDTypography variant="h5" fontWeight="bold" color="info">
                    {calculatePercentage(
                      stats.inspectionCompletedProperties,
                      stats.inspectionProperties + stats.inspectionCompletedProperties || 1
                    )}
                    %
                  </MDTypography>
                  <MDTypography variant="body2" color="text">
                    Inspection Completion Rate
                  </MDTypography>
                  <MDTypography variant="caption" color="text" opacity={0.7}>
                    {stats.inspectionCompletedProperties} inspections completed
                  </MDTypography>
                </MDBox>
              </Grid>

              {/* Email Verification Rate */}
              <Grid item xs={12} md={4}>
                <MDBox
                  p={3}
                  borderRadius="lg"
                  bgColor="white"
                  boxShadow="lg"
                  sx={{ height: "100%" }}
                >
                  <MDTypography variant="h5" fontWeight="bold" color="warning">
                    {calculatePercentage(stats.emailVerifiedOwners, stats.totalPropertyOwners)}%
                  </MDTypography>
                  <MDTypography variant="body2" color="text">
                    Owner Email Verification Rate
                  </MDTypography>
                  <MDTypography variant="caption" color="text" opacity={0.7}>
                    {stats.emailVerifiedOwners} of {stats.totalPropertyOwners} owners verified
                  </MDTypography>
                </MDBox>
              </Grid>
            </Grid>

            {/* Property Owners Management */}
            <MDBox mt={4.5}>
              <Grid container spacing={3}>
                <Grid item xs={12}>
                  <PropertyOwnersTable onUpdate={fetchDashboardStats} />
                </Grid>
              </Grid>
            </MDBox>

            {/* Properties Management */}
            <MDBox mt={4.5}>
              <Grid container spacing={3}>
                <Grid item xs={12}>
                  <PropertiesTable onUpdate={fetchDashboardStats} />
                </Grid>
              </Grid>
            </MDBox>

            {/* Users Management */}
            <MDBox mt={4.5}>
              <Grid container spacing={3}>
                <Grid item xs={12}>
                  <UsersTable onUpdate={fetchDashboardStats} />
                </Grid>
              </Grid>
            </MDBox>
          </>
        )}
      </MDBox>
      <Footer />
    </DashboardLayout>
  );
}

export default SuperAdminDashboard;
