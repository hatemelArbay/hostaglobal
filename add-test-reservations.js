/**
 * Script to add test reservations
 * Run with: node add-test-reservations.js
 * 
 * Make sure your server is running before executing this script
 * This script requires:
 * - At least one approved property in the database
 * - At least one client in the database
 * - A valid admin or client token for authentication
 */

// Node 18+ has built-in fetch and FormData
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// API base URL - adjust if your server runs on a different port
const API_BASE_URL = process.env.API_URL || 'http://localhost:3030';

// First, we need to login as a client to get a token
const loginClient = async (email, password) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/clients/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Login failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data.token;
  } catch (error) {
    console.error('Error logging in:', error);
    throw error;
  }
};

// Get all approved properties
const getApprovedProperties = async (token) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/admin/properties?status=Approved`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch properties: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data.properties || data.data || [];
  } catch (error) {
    console.error('Error fetching properties:', error);
    throw error;
  }
};

// Create a test client if it doesn't exist
const createTestClient = async () => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/clients/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'testclient@example.com',
        password: 'TestClient123!',
        phone: '+201234567890',
        dateOfBirth: '1990-01-01',
        gender: 'Male'
      }),
    });

    if (response.ok) {
      const data = await response.json();
      return data.client || data;
    } else {
      const errorData = await response.json();
      // If client already exists, that's fine
      if (errorData.message && errorData.message.includes('already exists')) {
        return null; // Client exists, we'll use it
      }
      throw new Error(errorData.message || 'Failed to create client');
    }
  } catch (error) {
    // If client exists, that's fine
    if (error.message && error.message.includes('already exists')) {
      return null;
    }
    throw error;
  }
};

// Get client by email using admin token
const getClientByEmail = async (adminToken, email) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/admin/clients?email=${encodeURIComponent(email)}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (data.clients && data.clients.length > 0) {
      return data.clients[0];
    }
    return null;
  } catch (error) {
    console.error('Error fetching client:', error);
    return null;
  }
};

// Verify client email using admin token
const verifyClientEmailById = async (adminToken, clientId) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/admin/clients/${clientId}/verify-email`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to verify email: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error verifying client email:', error);
    throw error;
  }
};

// Get or create a test client
const getOrCreateTestClient = async (adminToken) => {
  try {
    const clientEmail = 'testclient@example.com';
    
    // First, try to get the client by email using admin token
    console.log('   Looking up test client...');
    let client = await getClientByEmail(adminToken, clientEmail);
    
    if (client) {
      console.log(`   Found existing client: ${clientEmail}`);
      
      // If client exists but email is not verified, verify it
      if (!client.emailVerified) {
        console.log('   Verifying client email...');
        try {
          await verifyClientEmailById(adminToken, client._id || client.id);
          console.log('   ✅ Client email verified');
        } catch (verifyError) {
          console.log(`   ⚠️  Could not verify email: ${verifyError.message}`);
        }
      }
      
      return { id: client._id || client.id, email: client.email };
    }
    
    // Client doesn't exist, create it
    console.log('   Creating test client...');
    const newClient = await createTestClient();
    if (newClient && (newClient._id || newClient.id)) {
      // Verify the newly created client
      try {
        await verifyClientEmailById(adminToken, newClient._id || newClient.id);
        console.log('   ✅ Client created and email verified');
      } catch (verifyError) {
        console.log(`   ⚠️  Client created but could not verify email: ${verifyError.message}`);
      }
      return { id: newClient._id || newClient.id, email: newClient.email };
    } else {
      // Client might have been created, try to get it again
      client = await getClientByEmail(adminToken, clientEmail);
      if (client) {
        return { id: client._id || client.id, email: client.email };
      }
      return null;
    }
  } catch (error) {
    console.error('   Could not create/get test client:', error.message);
    return null;
  }
};

// Create a reservation
const createReservation = async (token, reservationData) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/reservations`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(reservationData),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to create reservation: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error creating reservation:', error);
    throw error;
  }
};

// Update reservation status
const updateReservationStatus = async (token, reservationId, status) => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/reservations/${reservationId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to update reservation status: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error updating reservation status:', error);
    throw error;
  }
};

// Helper function to add days to a date
const addDays = (date, days) => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

// Format date to ISO string (YYYY-MM-DD)
const formatDate = (date) => {
  return date.toISOString().split('T')[0];
};

// Main function
const main = async () => {
  console.log('🚀 Starting to add test reservations...\n');

  try {
    // Step 1: Login as admin (to create reservations on behalf of clients)
    console.log('📝 Step 1: Logging in as admin...');
    let token;
    
    // Try admin login first (admins can create reservations on behalf of clients)
    try {
      const adminResponse = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          email: 'admin@test.com', 
          password: 'Admin123!' 
        }),
      });
      
      if (adminResponse.ok) {
        const adminData = await adminResponse.json();
        token = adminData.token;
        console.log('✅ Logged in as admin\n');
      } else {
        throw new Error('Admin login failed');
      }
    } catch (error) {
      console.log('⚠️  Could not login as admin, trying test client...');
      // Try to login as a test client
      try {
        token = await loginClient('client@test.com', 'Client123!');
        console.log('✅ Logged in as test client\n');
      } catch (clientError) {
        console.error('❌ Could not login. Please ensure:');
        console.error('   1. Server is running on', API_BASE_URL);
        console.error('   2. An admin exists with email: admin@test.com, password: Admin123!');
        console.error('   3. Or a test client exists with email: client@test.com, password: Client123!');
        process.exit(1);
      }
    }

    // Step 2: Get approved properties
    console.log('📝 Step 2: Fetching approved properties...');
    const properties = await getApprovedProperties(token);
    
    if (properties.length === 0) {
      console.error('❌ No approved properties found. Please approve at least one property first.');
      process.exit(1);
    }
    
    console.log(`✅ Found ${properties.length} approved property/properties\n`);

    // Step 3: Get or create a test client (needed if logged in as admin)
    console.log('📝 Step 3: Getting or creating test client...');
    let testClient = null;
    
    // Get or create test client using admin token
    testClient = await getOrCreateTestClient(token);
    
    if (!testClient) {
      console.log('⚠️  Could not get or create test client.');
      console.log('   If you are logged in as a client, reservations will use your account.');
      console.log('   If you are logged in as admin, you need a clientId to create reservations.\n');
    } else if (testClient.needsLookup) {
      console.log(`⚠️  Test client exists but ID lookup needed.`);
      console.log(`   Email: ${testClient.email}`);
      console.log(`   Note: If logged in as admin, you may need to provide clientId manually.\n`);
      // For now, we'll try without clientId - if admin, it will fail and we'll know
      testClient = null;
    } else {
      console.log(`✅ Using client: ${testClient.email} (ID: ${testClient.id})\n`);
    }

    // Step 4: Create test reservations
    console.log('📝 Step 4: Creating comprehensive test reservations...\n');
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Get property IDs
    const property1Id = properties[0]._id || properties[0].id;
    const property2Id = properties.length > 1 ? (properties[1]._id || properties[1].id) : property1Id;
    const property3Id = properties.length > 2 ? (properties[2]._id || properties[2].id) : property1Id;
    
    // Test reservations with different statuses, dates, and scenarios
    // This creates reservations spanning the last 12 months for trend charts
    const testReservations = [
      // Past reservations (for historical data and charts)
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -330)), // ~11 months ago
        checkOutDate: formatDate(addDays(today, -325)),
        numberOfGuests: 2,
        specialRequests: 'Historical booking 1',
        bookingSource: 'Website',
        status: 'CheckedOut' // Will be updated after creation
      },
      {
        propertyId: property2Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -300)), // ~10 months ago
        checkOutDate: formatDate(addDays(today, -295)),
        numberOfGuests: 3,
        bookingSource: 'Phone',
        status: 'CheckedOut'
      },
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -270)), // ~9 months ago
        checkOutDate: formatDate(addDays(today, -265)),
        numberOfGuests: 4,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      {
        propertyId: property3Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -240)), // ~8 months ago
        checkOutDate: formatDate(addDays(today, -235)),
        numberOfGuests: 2,
        bookingSource: 'Walk-in',
        status: 'CheckedOut'
      },
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -210)), // ~7 months ago
        checkOutDate: formatDate(addDays(today, -205)),
        numberOfGuests: 1,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      {
        propertyId: property2Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -180)), // ~6 months ago
        checkOutDate: formatDate(addDays(today, -175)),
        numberOfGuests: 5,
        bookingSource: 'Phone',
        status: 'CheckedOut'
      },
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -150)), // ~5 months ago
        checkOutDate: formatDate(addDays(today, -145)),
        numberOfGuests: 2,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      {
        propertyId: property3Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -120)), // ~4 months ago
        checkOutDate: formatDate(addDays(today, -115)),
        numberOfGuests: 3,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -90)), // ~3 months ago
        checkOutDate: formatDate(addDays(today, -85)),
        numberOfGuests: 4,
        bookingSource: 'Phone',
        status: 'CheckedOut'
      },
      {
        propertyId: property2Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -60)), // ~2 months ago
        checkOutDate: formatDate(addDays(today, -55)),
        numberOfGuests: 2,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -30)), // ~1 month ago
        checkOutDate: formatDate(addDays(today, -25)),
        numberOfGuests: 3,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      // Recent past (checked out)
      {
        propertyId: property3Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -10)), // 10 days ago
        checkOutDate: formatDate(addDays(today, -5)), // 5 days ago
        numberOfGuests: 2,
        bookingSource: 'Website',
        status: 'CheckedOut'
      },
      // Current/Active reservations
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, -3)), // 3 days ago (checked in)
        checkOutDate: formatDate(addDays(today, 2)), // 2 days from now
        numberOfGuests: 4,
        specialRequests: 'Late check-in requested',
        bookingSource: 'Website',
        status: 'CheckedIn'
      },
      {
        propertyId: property2Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(today), // Today
        checkOutDate: formatDate(addDays(today, 3)), // 3 days from now
        numberOfGuests: 2,
        bookingSource: 'Phone',
        status: 'Confirmed'
      },
      // Upcoming reservations
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, 7)), // 7 days from now
        checkOutDate: formatDate(addDays(today, 10)),
        numberOfGuests: 2,
        specialRequests: 'Need extra towels',
        bookingSource: 'Website',
        status: 'Confirmed'
      },
      {
        propertyId: property3Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, 15)), // 15 days from now
        checkOutDate: formatDate(addDays(today, 18)),
        numberOfGuests: 4,
        specialRequests: 'Anniversary celebration',
        bookingSource: 'Website',
        status: 'Confirmed'
      },
      {
        propertyId: property2Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, 30)), // 30 days from now
        checkOutDate: formatDate(addDays(today, 35)),
        numberOfGuests: 3,
        bookingSource: 'Phone',
        status: 'Confirmed'
      },
      {
        propertyId: property1Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, 45)), // 45 days from now
        checkOutDate: formatDate(addDays(today, 50)),
        numberOfGuests: 1,
        bookingSource: 'Walk-in',
        status: 'Confirmed'
      },
      // Cancelled reservation
      {
        propertyId: property2Id,
        clientId: testClient ? testClient.id : undefined,
        checkInDate: formatDate(addDays(today, 60)), // 60 days from now
        checkOutDate: formatDate(addDays(today, 65)),
        numberOfGuests: 2,
        bookingSource: 'Website',
        status: 'Cancelled'
      }
    ];
    
    // If we have a test client with an ID, add it to all reservations
    // If we don't have a client ID but are logged in as client, the API will use req.user.id
    if (testClient && testClient.id && testClient.id !== 'existing') {
      testReservations.forEach(res => {
        res.clientId = testClient.id;
      });
    } else {
      // Remove clientId from reservations - will use logged-in user's ID if client, or fail if admin
      testReservations.forEach(res => {
        delete res.clientId;
      });
    }

    let createdCount = 0;
    let failedCount = 0;

    for (let i = 0; i < testReservations.length; i++) {
      const reservation = testReservations[i];
      try {
        const targetStatus = reservation.status;
        console.log(`   Creating reservation ${i + 1}/${testReservations.length}...`);
        console.log(`   Property: ${reservation.propertyId}`);
        console.log(`   Dates: ${reservation.checkInDate} to ${reservation.checkOutDate}`);
        console.log(`   Guests: ${reservation.numberOfGuests}`);
        if (reservation.clientId) {
          console.log(`   Client: ${reservation.clientId}`);
        }
        if (targetStatus) {
          console.log(`   Target Status: ${targetStatus}`);
        }
        
        // Remove undefined clientId and status if not set (status will be set after creation)
        const reservationData = { ...reservation };
        delete reservationData.status; // Remove status - will be set after creation
        if (!reservationData.clientId) {
          delete reservationData.clientId;
        }
        
        const result = await createReservation(token, reservationData);
        const reservationId = result.reservation?._id || result.reservation?.id || result._id;
        
        console.log(`   ✅ Created: ${result.reservation?.reservationNumber || 'N/A'}`);
        console.log(`   Initial Status: ${result.reservation?.status || 'N/A'}`);
        
        // Update status if needed
        if (targetStatus && targetStatus !== result.reservation?.status) {
          try {
            console.log(`   Updating status to ${targetStatus}...`);
            await updateReservationStatus(token, reservationId, targetStatus);
            console.log(`   ✅ Status updated to ${targetStatus}`);
          } catch (statusError) {
            console.log(`   ⚠️  Could not update status: ${statusError.message}`);
          }
        }
        
        console.log(`   Total: ${result.reservation?.pricing?.totalAmount || 'N/A'} EGP\n`);
        createdCount++;
        
        // Small delay between requests
        if (i < testReservations.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      } catch (error) {
        console.error(`   ❌ Failed: ${error.message}\n`);
        failedCount++;
      }
    }

    console.log('📊 Summary:');
    console.log(`   Created: ${createdCount} reservations`);
    console.log(`   Failed: ${failedCount} reservations`);
    console.log('\n✅ Test reservations seeding completed!\n');
    
    if (createdCount > 0) {
      console.log('💡 You can now:');
      console.log('   - View reservations at: /api/reservations');
      console.log('   - Check availability at: /api/reservations/available-dates?propertyId=<propertyId>');
      console.log('   - Update payment status as admin');
      console.log('   - Perform check-in/check-out as Check-In/Check-Out Agent\n');
    }

  } catch (error) {
    console.error('❌ Fatal error:', error.message);
    process.exit(1);
  }
};

// Run the script
main();
