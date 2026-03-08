# API Request Samples - Host Global

This document contains sample request data for all APIs in the system.

---

## 1. PROPERTY OWNER REGISTRATION

### Endpoint
```
POST /api/property-owner/register
```

### Headers
```
Content-Type: multipart/form-data
```

### Body (form-data)
| Key | Type | Value |
|-----|------|-------|
| `fullName` | Text | `John Doe` |
| `email` | Text | `john.doe@example.com` |
| `phone` | Text | `+201234567890` |
| `password` | Text | `SecurePass123!` |
| `officialDocuments` | File | `[Select document file 1]` |
| `officialDocuments` | File | `[Select document file 2]` |

### Sample cURL
```bash
curl -X POST http://localhost:3000/api/property-owner/register \
  -F "fullName=John Doe" \
  -F "email=john.doe@example.com" \
  -F "phone=+201234567890" \
  -F "password=SecurePass123!" \
  -F "officialDocuments=@/path/to/document1.pdf" \
  -F "officialDocuments=@/path/to/document2.pdf"
```

---

## 2. PROPERTY OWNER LOGIN

### Endpoint
```
POST /api/property-owner/login
```

### Headers
```
Content-Type: application/json
```

### Body (JSON)
```json
{
  "email": "john.doe@example.com",
  "password": "SecurePass123!"
}
```

---

## 3. CREATE PROPERTY (Property Owner)

### Endpoint
```
POST /api/property/create
```

### Headers
```
Content-Type: multipart/form-data
Authorization: Bearer <property_owner_token>
```

### Body (form-data)
| Key | Type | Value |
|-----|------|-------|
| `title` | Text | `Beautiful 2BR Apartment in Downtown` |
| `description` | Text | `Spacious apartment with modern amenities...` |
| `propertyType` | Text | `apartment` |
| `rooms` | Text | `2` |
| `bathrooms` | Text | `1` |
| `size` | Text | `120` |
| `floors` | Text | `10` |
| `floorNumber` | Text | `5` |
| `price` | Text | `500` |
| `address` | Text | `123 Main Street, Downtown` |
| `city` | Text | `Cairo` |
| `country` | Text | `Egypt` |
| `googleMapLink` | Text | `https://maps.google.com/?q=123+Main+Street` |
| `featured` | Text | `true` |
| `amenities[]` | Text | `Wi-Fi` |
| `amenities[]` | Text | `Air Conditioner` |
| `amenities[]` | Text | `Parking` |
| `amenities[]` | Text | `Swimming Pool` |
| `images` | File | `[Select image 1]` |
| `images` | File | `[Select image 2]` |
| `videos` | File | `[Select video 1]` |
| `officialDocuments` | File | `[Select document]` |

### Alternative: Comma-separated amenities
| Key | Type | Value |
|-----|------|-------|
| `amenities` | Text | `Wi-Fi, Air Conditioner, Parking, Swimming Pool` |

### Alternative: JSON array for amenities
| Key | Type | Value |
|-----|------|-------|
| `amenities` | Text | `["Wi-Fi", "Air Conditioner", "Parking"]` |

---

## 4. SUPER ADMIN - CREATE USER ACCOUNT

### Endpoint
```
POST /api/admin/users
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <super_admin_token>
```

### Body (JSON) - For Admin/Operations/etc. (auto-generates password)
```json
{
  "fullName": "Admin User",
  "email": "admin@hostglobal.com",
  "roleName": "Admin"
}
```

### Body (JSON) - For Client (requires password)
```json
{
  "fullName": "Client Name",
  "email": "client@example.com",
  "password": "ClientPass123!",
  "roleName": "Client"
}
```

### Body (JSON) - With custom password (optional)
```json
{
  "fullName": "Operations Inspector",
  "email": "inspector@hostglobal.com",
  "password": "CustomPass123!",
  "roleName": "Operations",
  "isActive": true
}
```

### Available Roles:
- `Super_Admin`
- `Admin`
- `Operations`
- `Financial Team`
- `Booking Agent`
- `Check-In/Check-Out Agent`
- `Housekeeping`
- `Marketing Team`
- `Client`

---

## 5. SUPER ADMIN - GET ALL USERS

### Endpoint
```
GET /api/admin/users?roleName=Admin&isActive=true&page=1&limit=20
```

### Headers
```
Authorization: Bearer <super_admin_token>
```

### Query Parameters
- `roleName`: Filter by role (optional)
- `isActive`: `true` or `false` (optional)
- `emailVerified`: `true` or `false` (optional)
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 20)

---

## 6. SUPER ADMIN - GET AVAILABLE ROLES

### Endpoint
```
GET /api/admin/roles
```

### Headers
```
Authorization: Bearer <super_admin_token>
```

---

## 7. ADMIN - ASSIGN INSPECTOR TO PROPERTY

### Endpoint
```
PATCH /api/admin/properties/:propertyId/assign-inspector
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <admin_token>
```

### Body (JSON)
```json
{
  "inspectorId": "507f1f77bcf86cd799439011",
  "inspectionDate": "2024-01-15T10:00:00Z"
}
```

### Date Format
- ISO 8601 format: `YYYY-MM-DDTHH:mm:ssZ`
- Example: `2024-01-15T10:00:00Z` (UTC)
- Example: `2024-01-15T12:00:00+02:00` (with timezone)

---

## 8. ADMIN - GET PENDING PROPERTIES

### Endpoint
```
GET /api/admin/properties/pending
```

### Headers
```
Authorization: Bearer <admin_token>
```

---

## 9. ADMIN - GET AVAILABLE INSPECTORS

### Endpoint
```
GET /api/admin/inspectors
```

### Headers
```
Authorization: Bearer <admin_token>
```

---

## 10. INSPECTOR (OPERATIONS) - GET ASSIGNED INSPECTIONS

### Endpoint
```
GET /api/operations/inspections?status=Inspection
```

### Headers
```
Authorization: Bearer <operations_token>
```

### Query Parameters
- `status`: Filter by status (optional)

---

## 11. INSPECTOR - SUBMIT INSPECTION RESULTS

### Endpoint
```
POST /api/operations/inspections/:propertyId/submit
```

### Headers
```
Content-Type: multipart/form-data
Authorization: Bearer <operations_token>
```

### Body (form-data)
| Key | Type | Value |
|-----|------|-------|
| `amenitiesVerified` | Text | `Wi-Fi, Air Conditioner, Kettle, Parking` |
| `missingAmenities` | Text | `Gym` |
| `additionalNotes` | Text | `Property is in excellent condition. All listed amenities are present and working.` |
| `photos` | File | `[Select inspection photo 1]` |
| `photos` | File | `[Select inspection photo 2]` |

### Alternative: JSON array format
| Key | Type | Value |
|-----|------|-------|
| `amenitiesVerified` | Text | `["Wi-Fi", "Air Conditioner", "Kettle"]` |
| `missingAmenities` | Text | `["Gym"]` |

---

## 12. SUPER ADMIN - GET PROPERTIES READY FOR APPROVAL

### Endpoint
```
GET /api/admin/properties/ready-for-approval?page=1&limit=10
```

### Headers
```
Authorization: Bearer <super_admin_token>
```

---

## 13. SUPER ADMIN - GET ALL PROPERTIES (with filters)

### Endpoint
```
GET /api/admin/properties?status=Inspection_Completed&city=Cairo&featured=true&page=1&limit=20
```

### Headers
```
Authorization: Bearer <super_admin_token>
```

### Query Parameters
- `status`: `Pending|Inspection|Inspection_Completed|Approved|Rejected`
- `propertyType`: `villa|apartment|vacation home|studio|townhome|house`
- `city`: City name (case-insensitive search)
- `country`: Country name (case-insensitive search)
- `ownerId`: Property owner ID
- `inspectorId`: Assigned inspector ID
- `featured`: `true` or `false`
- `minPrice`: Minimum price
- `maxPrice`: Maximum price
- `page`: Page number
- `limit`: Items per page
- `sortBy`: Field to sort by (default: `createdAt`)
- `sortOrder`: `asc` or `desc` (default: `desc`)

---

## 14. SUPER ADMIN - APPROVE PROPERTY

### Endpoint
```
PATCH /api/admin/properties/:propertyId/approve
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <super_admin_token>
```

### Body (JSON) - Optional notes
```json
{
  "notes": "Property approved after thorough inspection. All amenities verified."
}
```

### Or empty body
```json
{}
```

---

## 15. SUPER ADMIN - REJECT PROPERTY

### Endpoint
```
PATCH /api/admin/properties/:propertyId/reject
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <super_admin_token>
```

### Body (JSON) - Required reason
```json
{
  "reason": "Property does not meet minimum standards. Missing required amenities: Gym, Parking. Property condition needs improvement."
}
```

---

## 16. SUPER ADMIN - APPROVE PROPERTY OWNER

### Endpoint
```
PATCH /api/admin/property-owners/:ownerId/approve
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <super_admin_token>
```

### Body (JSON) - Optional notes
```json
{
  "notes": "All documents verified. Account approved."
}
```

---

## 17. SUPER ADMIN - REJECT PROPERTY OWNER

### Endpoint
```
PATCH /api/admin/property-owners/:ownerId/reject
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <super_admin_token>
```

### Body (JSON) - Required reason
```json
{
  "reason": "Incomplete documentation. Missing official property ownership documents."
}
```

---

## 18. GET ALL PROPERTIES (Public)

### Endpoint
```
GET /api/property?status=Approved&city=Cairo&minPrice=100&maxPrice=1000&page=1&limit=10
```

### Headers
```
(No authentication required)
```

### Query Parameters
- `status`: Only `Approved` properties shown to public
- `featured`: `true` or `false`
- `propertyType`: `villa|apartment|vacation home|studio|townhome|house`
- `city`: City name
- `country`: Country name
- `minPrice`: Minimum price
- `maxPrice`: Maximum price
- `minRooms`: Minimum rooms
- `maxRooms`: Maximum rooms
- `page`: Page number
- `limit`: Items per page
- `sortBy`: Field to sort by
- `sortOrder`: `asc` or `desc`

---

## 19. GET FEATURED PROPERTIES (Public)

### Endpoint
```
GET /api/property/featured?limit=10
```

### Headers
```
(No authentication required)
```

---

## 20. PROPERTY OWNER - GET MY PROPERTIES

### Endpoint
```
GET /api/property/owner/my-properties?status=Pending
```

### Headers
```
Authorization: Bearer <property_owner_token>
```

### Query Parameters
- `status`: Filter by status (optional)

---

## 21. SUPER ADMIN - UPDATE USER ACCOUNT

### Endpoint
```
PATCH /api/admin/users/:userId
```

### Headers
```
Content-Type: application/json
Authorization: Bearer <super_admin_token>
```

### Body (JSON) - All fields optional
```json
{
  "fullName": "Updated Name",
  "email": "newemail@hostglobal.com",
  "password": "NewPassword123!",
  "roleName": "Operations",
  "isActive": false,
  "emailVerified": true
}
```

---

## 22. SUPER ADMIN - DEACTIVATE USER

### Endpoint
```
PATCH /api/admin/users/:userId/deactivate
```

### Headers
```
Authorization: Bearer <super_admin_token>
```

### Body
```
(No body required)
```

---

## 23. CLIENT REGISTRATION

### Endpoint
```
POST /api/auth/register
```

### Headers
```
Content-Type: application/json
```

### Body (JSON)
```json
{
  "fullName": "Client Name",
  "email": "client@example.com",
  "password": "ClientPass123!"
}
```

---

## 24. USER LOGIN (Admin, Operations, etc.)

### Endpoint
```
POST /api/auth/login
```

### Headers
```
Content-Type: application/json
```

### Body (JSON)
```json
{
  "email": "admin@hostglobal.com",
  "password": "Admin@123"
}
```

---

## Property Type Values

Valid property types:
- `villa`
- `apartment`
- `vacation home`
- `studio`
- `townhome`
- `house`

---

## Status Values

### Property Status:
- `Pending`
- `Inspection`
- `Inspection_Completed`
- `Approved`
- `Rejected`

### Property Owner Status:
- `Pending`
- `Active`
- `Suspended`
- `Rejected`

---

## Notes

1. **File Uploads**: Use `multipart/form-data` for endpoints that accept files
2. **Authentication**: Most endpoints require `Authorization: Bearer <token>` header
3. **Date Format**: Use ISO 8601 format for dates: `YYYY-MM-DDTHH:mm:ssZ`
4. **Amenities**: Can be sent as:
   - Multiple fields: `amenities[]=value1&amenities[]=value2`
   - Comma-separated: `amenities=value1,value2,value3`
   - JSON array string: `amenities=["value1","value2"]`
5. **Password**: 
   - For Client: Required
   - For other roles: Optional (auto-generated if not provided)

