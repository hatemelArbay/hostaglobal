/**
 * Seed script for property criteria
 * Mix of quantifiable (blankets, spoons, etc.) and non-quantifiable (WiFi, Pool, etc.)
 */

import Criteria from "../models/Criteria.js";

const CRITERIA_DATA = [
  // ========== QUANTIFIABLE - Bedroom & Linens ==========
  {
    name: { en: "Blanket", ar: "بطانية" },
    category: { en: "Bedroom", ar: "غرفة النوم" },
    quantifiable: true,
    propertyOwnerPrice: 150,
    clientPrice: 250,
  },
  {
    name: { en: "Pillow", ar: "وسادة" },
    category: { en: "Bedroom", ar: "غرفة النوم" },
    quantifiable: true,
    propertyOwnerPrice: 80,
    clientPrice: 120,
  },
  {
    name: { en: "Bedsheet Set", ar: "طقم ملاءات" },
    category: { en: "Bedroom", ar: "غرفة النوم" },
    quantifiable: true,
    propertyOwnerPrice: 200,
    clientPrice: 350,
  },
  {
    name: { en: "Bath Towel", ar: "منشفة حمام" },
    category: { en: "Bathroom", ar: "الحمام" },
    quantifiable: true,
    propertyOwnerPrice: 60,
    clientPrice: 100,
  },
  {
    name: { en: "Hand Towel", ar: "منشفة يد" },
    category: { en: "Bathroom", ar: "الحمام" },
    quantifiable: true,
    propertyOwnerPrice: 30,
    clientPrice: 50,
  },

  // ========== QUANTIFIABLE - Kitchen ==========
  {
    name: { en: "Plate", ar: "طبق" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 25,
    clientPrice: 40,
  },
  {
    name: { en: "Cup/Glass", ar: "كوب/كأس" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 20,
    clientPrice: 35,
  },
  {
    name: { en: "Spoon", ar: "ملعقة" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 15,
    clientPrice: 25,
  },
  {
    name: { en: "Fork", ar: "شوكة" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 15,
    clientPrice: 25,
  },
  {
    name: { en: "Knife", ar: "سكين" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 25,
    clientPrice: 45,
  },
  {
    name: { en: "Cutting Board", ar: "لوح تقطيع" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 100,
    clientPrice: 180,
  },
  {
    name: { en: "Frying Pan", ar: "مقلاة" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 120,
    clientPrice: 200,
  },
  {
    name: { en: "Pot", ar: "وعاء طبخ" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: true,
    propertyOwnerPrice: 150,
    clientPrice: 250,
  },

  // ========== QUANTIFIABLE - Living & Furniture ==========
  {
    name: { en: "Dining Chair", ar: "كرسي طعام" },
    category: { en: "Living Room", ar: "غرفة المعيشة" },
    quantifiable: true,
    propertyOwnerPrice: 300,
    clientPrice: 500,
  },
  {
    name: { en: "Cushion", ar: "وسادة جلوس" },
    category: { en: "Living Room", ar: "غرفة المعيشة" },
    quantifiable: true,
    propertyOwnerPrice: 80,
    clientPrice: 130,
  },
  {
    name: { en: "Hanger", ar: "علاقة ملابس" },
    category: { en: "Closet", ar: "خزانة الملابس" },
    quantifiable: true,
    propertyOwnerPrice: 20,
    clientPrice: 35,
  },

  // ========== NON-QUANTIFIABLE - Tech & Connectivity ==========
  {
    name: { en: "WiFi / Internet", ar: "واي فاي / إنترنت" },
    category: { en: "Connectivity", ar: "الاتصال" },
    quantifiable: false,
    propertyOwnerPrice: null,
    clientPrice: null,
  },
  {
    name: { en: "Smart TV", ar: "تلفزيون ذكي" },
    category: { en: "Electronics", ar: "الإلكترونيات" },
    quantifiable: false,
    propertyOwnerPrice: 2000,
    clientPrice: 3500,
  },
  {
    name: { en: "Cable/Satellite", ar: "قنوات تلفزيونية" },
    category: { en: "Electronics", ar: "الإلكترونيات" },
    quantifiable: false,
    propertyOwnerPrice: 500,
    clientPrice: 800,
  },
  {
    name: { en: "Air Conditioner", ar: "تكييف هواء" },
    category: { en: "Climate", ar: "المناخ" },
    quantifiable: false,
    propertyOwnerPrice: 1500,
    clientPrice: 2500,
  },
  {
    name: { en: "Heater", ar: "سخان" },
    category: { en: "Climate", ar: "المناخ" },
    quantifiable: false,
    propertyOwnerPrice: 800,
    clientPrice: 1200,
  },

  // ========== NON-QUANTIFIABLE - Kitchen Appliances ==========
  {
    name: { en: "Refrigerator", ar: "ثلاجة" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: false,
    propertyOwnerPrice: 3000,
    clientPrice: 5000,
  },
  {
    name: { en: "Microwave", ar: "مايكروويف" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: false,
    propertyOwnerPrice: 600,
    clientPrice: 1000,
  },
  {
    name: { en: "Washing Machine", ar: "غسالة ملابس" },
    category: { en: "Laundry", ar: "غسيل الملابس" },
    quantifiable: false,
    propertyOwnerPrice: 2500,
    clientPrice: 4000,
  },
  {
    name: { en: "Dishwasher", ar: "غسالة أطباق" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: false,
    propertyOwnerPrice: 2000,
    clientPrice: 3500,
  },
  {
    name: { en: "Coffee Machine", ar: "ماكينة قهوة" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: false,
    propertyOwnerPrice: 800,
    clientPrice: 1300,
  },
  {
    name: { en: "Toaster", ar: "محمصة" },
    category: { en: "Kitchen", ar: "المطبخ" },
    quantifiable: false,
    propertyOwnerPrice: 200,
    clientPrice: 350,
  },

  // ========== NON-QUANTIFIABLE - Amenities ==========
  {
    name: { en: "Swimming Pool", ar: "مسبح" },
    category: { en: "Amenities", ar: "المرافق" },
    quantifiable: false,
    propertyOwnerPrice: null,
    clientPrice: null,
  },
  {
    name: { en: "Parking Space", ar: "مكان وقوف سيارات" },
    category: { en: "Amenities", ar: "المرافق" },
    quantifiable: false,
    propertyOwnerPrice: null,
    clientPrice: null,
  },
  {
    name: { en: "Gym / Fitness", ar: "صالة رياضية" },
    category: { en: "Amenities", ar: "المرافق" },
    quantifiable: false,
    propertyOwnerPrice: null,
    clientPrice: null,
  },
  {
    name: { en: "BBQ / Grill", ar: "شواية باربكيو" },
    category: { en: "Amenities", ar: "المرافق" },
    quantifiable: false,
    propertyOwnerPrice: 600,
    clientPrice: 1000,
  },
  {
    name: { en: "Balcony / Terrace", ar: "شرفة / تراس" },
    category: { en: "Amenities", ar: "المرافق" },
    quantifiable: false,
    propertyOwnerPrice: null,
    clientPrice: null,
  },
  {
    name: { en: "Garden", ar: "حديقة" },
    category: { en: "Amenities", ar: "المرافق" },
    quantifiable: false,
    propertyOwnerPrice: null,
    clientPrice: null,
  },

  // ========== NON-QUANTIFIABLE - Bathroom & Personal ==========
  {
    name: { en: "Hair Dryer", ar: "مجفف شعر" },
    category: { en: "Bathroom", ar: "الحمام" },
    quantifiable: false,
    propertyOwnerPrice: 250,
    clientPrice: 400,
  },
  {
    name: { en: "Iron & Ironing Board", ar: "مكواة وطاولة كي" },
    category: { en: "Laundry", ar: "غسيل الملابس" },
    quantifiable: false,
    propertyOwnerPrice: 300,
    clientPrice: 500,
  },
  {
    name: { en: "Safe", ar: "خزنة" },
    category: { en: "Safety", ar: "الأمان" },
    quantifiable: false,
    propertyOwnerPrice: 1000,
    clientPrice: 1800,
  },
  {
    name: { en: "Fire Extinguisher", ar: "طفاية حريق" },
    category: { en: "Safety", ar: "الأمان" },
    quantifiable: false,
    propertyOwnerPrice: 200,
    clientPrice: 350,
  },
  {
    name: { en: "First Aid Kit", ar: "صندوق إسعافات أولية" },
    category: { en: "Safety", ar: "الأمان" },
    quantifiable: false,
    propertyOwnerPrice: 150,
    clientPrice: 250,
  },
];

export const seedCriteria = async () => {
  const existingCount = await Criteria.countDocuments();
  if (existingCount > 0) {
    console.log(`⚠️  Found ${existingCount} existing criteria. Deleting all before seeding...`);
    await Criteria.deleteMany({});
  }

  const inserted = await Criteria.insertMany(CRITERIA_DATA);
  const quantifiable = inserted.filter((c) => c.quantifiable).length;
  const nonQuantifiable = inserted.length - quantifiable;

  console.log(`✅ Inserted ${inserted.length} criteria`);
  console.log(`   - Quantifiable: ${quantifiable} (blankets, spoons, towels, etc.)`);
  console.log(`   - Non-quantifiable: ${nonQuantifiable} (WiFi, Pool, TV, etc.)`);
  console.log("\n📋 Categories: Bedroom, Kitchen, Bathroom, Living Room, Electronics, Amenities, Safety, Laundry, Climate, Connectivity");
};
