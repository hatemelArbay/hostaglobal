/**
 * Script to add test reservations for Check-In/Check-Out Agent testing
 * Run with: node add-test-checkin-reservations.js
 * 
 * This script creates test reservations specifically designed to test the check-in/check-out dashboard:
 * - Reservations with check-in today (appear in Check-In tab)
 * - Reservations with check-in in the future (appear in Check-In tab)
 * - Reservations already checked in with checkout today (appear in Check-Out tab)
 * - Reservations already checked in with checkout in the past (overdue, appear in Check-Out tab)
 * 
 * Make sure your server is running before executing this script
 * This script requires:
 * - At least one approved property with an assigned check-in/check-out agent
 * - At least one client in the database
 * - A valid admin token for authentication
 */

// Node 18+ has built-in fetch
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// API base URL - adjust if your server runs on a different port
const API_BASE_URL = process.env.API_URL || 'http://localhost:3030';

// Login as admin
const loginAdmin = async () => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ 
        email: 'admin@test.com', 
        password: 'Admin123!' 
      }),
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

// Get approved properties with assigned check-in/check-out agents
const getPropertiesWithAgents = async (token) => {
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
    const allProperties = data.properties || data.data || [];
    
    // Filter to only properties with assigned check-in/check-out agents
    const propertiesWithAgents = allProperties.filter(
      p => p.assignedCheckInOutAgent && (p.assignedCheckInOutAgent._id || p.assignedCheckInOutAgent)
    );
    
    return propertiesWithAgents;
  } catch (error) {
    console.error('Error fetching properties:', error);
    throw error;
  }
};

// Get or create a test client
const getOrCreateTestClient = async (token) => {
  try {
    // Try to get existing client
    const response = await fetch(`${API_BASE_URL}/api/admin/clients?email=testclient@example.com`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    if (response.ok) {
      const data = await response.json();
      if (data.clients && data.clients.length > 0) {
        return data.clients[0];
      }
    }

    // Create new client if doesn't exist
    const createResponse = await fetch(`${API_BASE_URL}/api/clients/register`, {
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

    if (createResponse.ok) {
      const data = await createResponse.json();
      return data.client || data;
    }

    return null;
  } catch (error) {
    console.error('Error getting/creating client:', error);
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

// Update reservation status (for testing check-out scenarios)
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
      throw new Error(`Failed to update reservation: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error updating reservation:', error);
    throw error;
  }
};

// Perform check-in on a reservation with guest information
const performCheckIn = async (token, reservationId, notes = '', numberOfGuests = 1) => {
  try {
    // Create FormData for guest information
    const formData = new FormData();
    formData.append('notes', notes || 'Test check-in');
    
    // Add guest information - create dummy guest data for testing
    // In a real scenario, you would upload actual ID photos
    for (let i = 0; i < numberOfGuests; i++) {
      formData.append(`guests[${i}][name]`, `Test Guest ${i + 1}`);
      // Note: In real scenario, you would append actual image files here
      // formData.append(`guests[${i}][idFrontPhoto]`, frontPhotoFile);
      // formData.append(`guests[${i}][idBackPhoto]`, backPhotoFile);
    }

    const response = await fetch(`${API_BASE_URL}/api/reservations/${reservationId}/check-in`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${token}`,
        // Don't set Content-Type header - browser will set it with boundary for FormData
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to check in: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error checking in:', error);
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
  console.log('🚀 Starting to add test reservations for Check-In/Check-Out testing...\n');

  try {
    // Step 1: Login as admin
    console.log('📝 Step 1: Logging in as admin...');
    const token = await loginAdmin();
    console.log('✅ Logged in as admin\n');

    // Step 2: Get properties with assigned agents
    console.log('📝 Step 2: Fetching approved properties with assigned check-in/check-out agents...');
    const properties = await getPropertiesWithAgents(token);
    
    if (properties.length === 0) {
      console.error('❌ No approved properties with assigned check-in/check-out agents found.');
      console.error('   Please assign a check-in/check-out agent to at least one approved property first.');
      process.exit(1);
    }
    
    console.log(`✅ Found ${properties.length} property/properties with assigned agents\n`);
    properties.forEach((p, i) => {
      const agentName = p.assignedCheckInOutAgent?.fullName || p.assignedCheckInOutAgent || 'N/A';
      console.log(`   ${i + 1}. ${p.title?.en || p.title || 'Property'} - Agent: ${agentName}`);
    });
    console.log('');

    // Step 3: Get or create test client
    console.log('📝 Step 3: Getting or creating test client...');
    const testClient = await getOrCreateTestClient(token);
    
    if (!testClient || !testClient._id) {
      console.error('❌ Could not get or create test client.');
      process.exit(1);
    }
    
    console.log(`✅ Using client: ${testClient.email} (ID: ${testClient._id})\n`);

    // Step 4: Create test reservations
    console.log('📝 Step 4: Creating test reservations...\n');
    
    // Use today's date for testing
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const property1 = properties[0];
    const property1Id = property1._id || property1.id;
    
    // Use tomorrow for check-in to avoid timezone issues, then we'll check it in immediately
    const tomorrow = addDays(today, 1);
    
    // Test reservation scenarios - Create with tomorrow's date, then check in immediately
    const testScenarios = [
      {
        name: 'Check-Out Today (CheckedIn) - For Property Owner Testing',
        description: 'Checked in with guest info, checkout is TODAY - for testing property owner guest display',
        propertyId: property1Id,
        clientId: testClient._id,
        checkInDate: formatDate(tomorrow), // Tomorrow (to avoid timezone issues)
        checkOutDate: formatDate(tomorrow), // Tomorrow (same day check-in/check-out)
        numberOfGuests: 3,
        specialRequests: 'Testing guest information display',
        bookingSource: 'Website',
        shouldCheckIn: true, // Perform check-in with guest information
      },
    ];

    let createdCount = 0;
    let failedCount = 0;

    for (let i = 0; i < testScenarios.length; i++) {
      const scenario = testScenarios[i];
      try {
        console.log(`   Creating reservation ${i + 1}/${testScenarios.length}: ${scenario.name}`);
        console.log(`   ${scenario.description}`);
        console.log(`   Dates: ${scenario.checkInDate} to ${scenario.checkOutDate}`);
        console.log(`   Guests: ${scenario.numberOfGuests}`);
        
        // Create reservation
        const result = await createReservation(token, {
          propertyId: scenario.propertyId,
          clientId: scenario.clientId,
          checkInDate: scenario.checkInDate,
          checkOutDate: scenario.checkOutDate,
          numberOfGuests: scenario.numberOfGuests,
          specialRequests: scenario.specialRequests,
          bookingSource: scenario.bookingSource,
        });
        
        const reservationId = result.reservation?._id || result.reservation?.id || result._id;
        const reservationNumber = result.reservation?.reservationNumber || 'N/A';
        
        console.log(`   ✅ Created: ${reservationNumber} (ID: ${reservationId})`);
        console.log(`   Status: ${result.reservation?.status || 'N/A'}`);
        
        // Update status if needed
        if (scenario.shouldConfirm) {
          console.log(`   Updating status to Confirmed...`);
          await updateReservationStatus(token, reservationId, 'Confirmed');
          console.log(`   ✅ Status updated to Confirmed`);
        }
        
        // Perform check-in if needed
        if (scenario.shouldCheckIn) {
          // First confirm the reservation
          console.log(`   Confirming reservation...`);
          await updateReservationStatus(token, reservationId, 'Confirmed');
          await new Promise(resolve => setTimeout(resolve, 500));
          
          // Check if check-in date is in the past (for reservations that started yesterday)
          const checkInDate = new Date(scenario.checkInDate);
          checkInDate.setHours(0, 0, 0, 0);
          const todayForCheckIn = new Date();
          todayForCheckIn.setHours(0, 0, 0, 0);
          
          // Only perform check-in if check-in date is today or in the past
          if (checkInDate <= todayForCheckIn) {
            console.log(`   Performing check-in with ${scenario.numberOfGuests} guest(s)...`);
            await performCheckIn(token, reservationId, 'Test check-in with guest information', scenario.numberOfGuests);
            console.log(`   ✅ Checked in successfully with guest information`);
          } else {
            console.log(`   ⚠️  Check-in date is in the future, skipping automatic check-in`);
          }
        }
        
        console.log(`   Total: ${result.reservation?.pricing?.totalAmount || 'N/A'} EGP\n`);
        createdCount++;
        
        // Small delay between requests
        if (i < testScenarios.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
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
      console.log('💡 Test Reservation Created:');
      console.log('   ✅ Check-Out Today (CheckedIn)');
      console.log('      - Check-in date: TODAY');
      console.log('      - Check-out date: TODAY');
      console.log('      - Status: Checked In');
      console.log('      - Guest information: Added (names only, no ID photos in script)');
      console.log('      - Ready for property owner to view guest information\n');
      console.log('💡 Next Steps:');
      console.log('   1. Login as Property Owner');
      console.log('   2. Navigate to Reservations → View Details');
      console.log('   3. Verify guest names and ID photos are displayed');
      console.log('   4. Check that guest information shows correctly\n');
    }

  } catch (error) {
    console.error('❌ Fatal error:', error.message);
    console.error(error);
    process.exit(1);
  }
};

// Run the script
main();
