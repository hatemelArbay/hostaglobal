/**
 * Host Global - Property Rental Management System
 * Authentication Footer Component
 */

import PropTypes from "prop-types";
import Container from "@mui/material/Container";
import Icon from "@mui/material/Icon";
import MDBox from "components/MDBox";
import MDTypography from "components/MDTypography";
import typography from "assets/theme/base/typography";
import { contactConfig } from "config/contact";

function Footer({ light }) {
  const { size } = typography;
  const { supportEmail, supportPhone } = contactConfig;
  const textColor = light ? "#ffffff" : "text";
  const linkOpacity = light ? 0.95 : 1;

  return (
    <MDBox
      width="100%"
      py={4}
      sx={light ? { color: "#ffffff" } : {}}
    >
      <Container>
        <MDBox
          width="100%"
          display="flex"
          flexDirection={{ xs: "column", lg: "row" }}
          justifyContent="space-between"
          alignItems="center"
          px={1.5}
          gap={2}
          flexWrap="wrap"
          color={textColor}
          fontSize={size.sm}
        >
          <MDBox
            display="flex"
            justifyContent="center"
            alignItems="center"
            flexWrap="wrap"
            color={textColor}
            fontSize={size.sm}
            sx={light ? { color: "#ffffff" } : {}}
          >
            &copy; {new Date().getFullYear()} Hosta Global. All rights reserved.
          </MDBox>
          <MDBox
            display="flex"
            flexDirection={{ xs: "column", sm: "row" }}
            alignItems="center"
            gap={1.5}
            flexWrap="wrap"
            justifyContent="center"
          >
            <MDTypography
              component="a"
              href={`mailto:${supportEmail}`}
              variant="button"
              fontWeight="regular"
              fontSize={size.sm}
              sx={{
                color: textColor,
                opacity: linkOpacity,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 0.5,
                "&:hover": { textDecoration: "underline" },
              }}
            >
              <Icon sx={{ fontSize: "1rem", color: "inherit" }}>email</Icon>
              {supportEmail}
            </MDTypography>
            <MDTypography
              component="a"
              href={`tel:${supportPhone.replace(/\s/g, "")}`}
              variant="button"
              fontWeight="regular"
              fontSize={size.sm}
              sx={{
                color: textColor,
                opacity: linkOpacity,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 0.5,
                "&:hover": { textDecoration: "underline" },
              }}
            >
              <Icon sx={{ fontSize: "1rem", color: "inherit" }}>phone</Icon>
              {supportPhone}
            </MDTypography>
          </MDBox>
        </MDBox>
      </Container>
    </MDBox>
  );
}

// Setting default props for the Footer
Footer.defaultProps = {
  light: false,
};

// Typechecking props for the Footer
Footer.propTypes = {
  light: PropTypes.bool,
};

export default Footer;
