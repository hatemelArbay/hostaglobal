#!/bin/bash

# Script to add 2 test property owners using curl
# Make sure your server is running before executing this script
# Usage: bash add-test-property-owners.sh

API_URL="http://localhost:3000"
ENDPOINT="${API_URL}/api/property-owner/register"

echo "🚀 Starting to add test property owners..."
echo "📍 API Endpoint: ${ENDPOINT}"
echo ""

# Create a minimal PDF file for testing
create_dummy_pdf() {
  echo '%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>
endobj
xref
0 4
0000000000 65535 f
0000000009 00000 n
0000000058 00000 n
0000000115 00000 n
trailer
<< /Size 4 /Root 1 0 R >>
startxref
180
%%EOF' > /tmp/test-document.pdf
}

create_dummy_pdf

# Property Owner 1: Ahmed Mohamed
echo "📝 Registering property owner: Ahmed Mohamed (ahmed.mohamed@test.com)..."
response1=$(curl -s -w "\n%{http_code}" -X POST "${ENDPOINT}" \
  -F "fullName=Ahmed Mohamed" \
  -F "email=ahmed.mohamed@test.com" \
  -F "phone=+201234567890" \
  -F "password=Test123456!" \
  -F "officialDocuments=@/tmp/test-document.pdf")

http_code1=$(echo "$response1" | tail -n1)
body1=$(echo "$response1" | sed '$d')

if [ "$http_code1" -eq 201 ] || [ "$http_code1" -eq 200 ]; then
  echo "✅ Successfully registered: Ahmed Mohamed"
  echo "$body1" | grep -o '"ownerId":"[^"]*"' | head -1
else
  echo "❌ Failed to register Ahmed Mohamed"
  echo "   HTTP Status: $http_code1"
  echo "   Response: $body1"
fi

echo ""

# Property Owner 2: Sara Ali
echo "📝 Registering property owner: Sara Ali (sara.ali@test.com)..."
response2=$(curl -s -w "\n%{http_code}" -X POST "${ENDPOINT}" \
  -F "fullName=Sara Ali" \
  -F "email=sara.ali@test.com" \
  -F "phone=+201987654321" \
  -F "password=Test123456!" \
  -F "officialDocuments=@/tmp/test-document.pdf")

http_code2=$(echo "$response2" | tail -n1)
body2=$(echo "$response2" | sed '$d')

if [ "$http_code2" -eq 201 ] || [ "$http_code2" -eq 200 ]; then
  echo "✅ Successfully registered: Sara Ali"
  echo "$body2" | grep -o '"ownerId":"[^"]*"' | head -1
else
  echo "❌ Failed to register Sara Ali"
  echo "   HTTP Status: $http_code2"
  echo "   Response: $body2"
fi

echo ""
echo "✨ Completed!"

# Cleanup
rm -f /tmp/test-document.pdf
