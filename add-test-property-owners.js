/**
 * Script to add 2 test property owners
 * Run with: node add-test-property-owners.js
 * 
 * Make sure your server is running before executing this script
 */

// Node 18+ has built-in fetch and FormData
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// API base URL - adjust if your server runs on a different port
const API_BASE_URL = process.env.API_URL || 'http://localhost:3030';
const API_ENDPOINT = `${API_BASE_URL}/api/property-owner/register`;

// Test property owners data
const testOwners = [
  {
    fullName: 'Ahmed Mohamed',
    email: 'ahmed.mohamed@test.com',
    phone: '+201234567890',
    password: 'Test123456!'
  },
  {
    fullName: 'Sara Ali',
    email: 'sara.ali@test.com',
    phone: '+201987654321',
    password: 'Test123456!'
  }
];

// Create a dummy PDF file for testing (if needed)
const createDummyPdf = () => {
  // Simple PDF content (minimal valid PDF)
  const pdfContent = Buffer.from(
    '%PDF-1.4\n' +
    '1 0 obj\n' +
    '<< /Type /Catalog /Pages 2 0 R >>\n' +
    'endobj\n' +
    '2 0 obj\n' +
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>\n' +
    'endobj\n' +
    '3 0 obj\n' +
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>\n' +
    'endobj\n' +
    '4 0 obj\n' +
    '<< /Length 44 >>\n' +
    'stream\n' +
    'BT\n' +
    '/F1 12 Tf\n' +
    '100 700 Td\n' +
    '(Test Document) Tj\n' +
    'ET\n' +
    'endstream\n' +
    'endobj\n' +
    'xref\n' +
    '0 5\n' +
    '0000000000 65535 f\n' +
    '0000000009 00000 n\n' +
    '0000000058 00000 n\n' +
    '0000000115 00000 n\n' +
    '0000000306 00000 n\n' +
    'trailer\n' +
    '<< /Size 5 /Root 1 0 R >>\n' +
    'startxref\n' +
    '390\n' +
    '%%EOF'
  );
  return pdfContent;
};

const registerPropertyOwner = async (ownerData) => {
  try {
    const formData = new FormData();
    
    // Add text fields
    formData.append('fullName', ownerData.fullName);
    formData.append('email', ownerData.email);
    formData.append('phone', ownerData.phone);
    formData.append('password', ownerData.password);
    
    // Create and add a dummy PDF document
    const pdfBuffer = createDummyPdf();
    const blob = new Blob([pdfBuffer], { type: 'application/pdf' });
    formData.append('officialDocuments', blob, 'test-document.pdf');
    
    console.log(`\n📝 Registering property owner: ${ownerData.fullName} (${ownerData.email})...`);
    
    const response = await fetch(API_ENDPOINT, {
      method: 'POST',
      body: formData
    });
    
    const contentType = response.headers.get('content-type');
    let responseData;
    
    if (contentType && contentType.includes('application/json')) {
      responseData = await response.json();
    } else {
      const text = await response.text();
      console.error(`   Server returned non-JSON response (${response.status}):`, text.substring(0, 200));
      throw new Error(`Server returned HTML instead of JSON. Is the server running? Status: ${response.status}`);
    }
    
    if (response.ok) {
      console.log(`✅ Successfully registered: ${ownerData.fullName}`);
      console.log(`   Owner ID: ${responseData.ownerId}`);
      console.log(`   Message: ${responseData.message}`);
      return { success: true, data: responseData };
    } else {
      throw new Error(responseData.message || `HTTP ${response.status}`);
    }
  } catch (error) {
    if (error.response) {
      console.error(`❌ Error registering ${ownerData.fullName}:`, error.response.data.message || error.response.data);
      console.error(`   Status: ${error.response.status}`);
    } else if (error.request) {
      console.error(`❌ No response from server. Is the server running at ${API_BASE_URL}?`);
    } else {
      console.error(`❌ Error:`, error.message);
    }
    return { success: false, error: error.message || 'Unknown error' };
  }
};

const main = async () => {
  console.log('🚀 Starting to add test property owners...');
  console.log(`📍 API Endpoint: ${API_ENDPOINT}\n`);
  
  const results = [];
  
  for (const owner of testOwners) {
    const result = await registerPropertyOwner(owner);
    results.push({ owner: owner.fullName, ...result });
    
    // Wait a bit between registrations to avoid rate limiting
    if (testOwners.indexOf(owner) < testOwners.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  
  console.log('\n📊 Summary:');
  console.log('─'.repeat(50));
  results.forEach((result, index) => {
    if (result.success) {
      console.log(`✅ ${index + 1}. ${result.owner} - Registered successfully`);
    } else {
      console.log(`❌ ${index + 1}. ${result.owner} - Failed: ${result.error}`);
    }
  });
  console.log('─'.repeat(50));
  
  const successCount = results.filter(r => r.success).length;
  console.log(`\n✨ Completed: ${successCount}/${testOwners.length} property owners registered`);
};

// Run the script
main().catch(error => {
  console.error('💥 Fatal error:', error);
  process.exit(1);
});
