export interface QuoteQuestion {
  id: string;
  text: string;
  type: 'choice' | 'text';
  options?: string[];
}

export interface QuoteFlow {
  flow_id: string;
  name: string;
  questions: QuoteQuestion[];
}

export interface QuoteResult {
  product_name: string;
  currency: 'ETB';
  answers: Record<string, string>;
  premium_monthly: number;
  premium_annual: number;
  breakdown: Record<string, string | number>;
  disclaimer: string;
}

export const FLOWS: Record<string, QuoteFlow> = {
  motor: {
    flow_id: 'motor',
    name: 'Motor Insurance',
    questions: [
      {
        id: 'coverage_type',
        text: 'What type of coverage do you need?',
        type: 'choice',
        options: ['Comprehensive', 'Third Party'],
      },
      {
        id: 'vehicle_age',
        text: 'How old is your vehicle?',
        type: 'choice',
        options: ['Less than 3 years', '3-7 years', 'More than 7 years'],
      },
      {
        id: 'vehicle_value',
        text: 'What is the approximate value of your vehicle (ETB)?',
        type: 'choice',
        options: ['Under 500,000', '500,000 - 1,500,000', 'Over 1,500,000'],
      },
      {
        id: 'usage',
        text: 'How do you use your vehicle?',
        type: 'choice',
        options: ['Private', 'Commercial'],
      },
    ],
  },
  life: {
    flow_id: 'life',
    name: 'Life Insurance',
    questions: [
      {
        id: 'age_group',
        text: 'What is your age group?',
        type: 'choice',
        options: ['18-30', '31-45', '46-60', 'Over 60'],
      },
      {
        id: 'sum_assured',
        text: 'How much coverage do you need (ETB)?',
        type: 'choice',
        options: ['100,000 - 500,000', '500,000 - 2,000,000', 'Over 2,000,000'],
      },
      {
        id: 'term',
        text: 'For how many years do you want coverage?',
        type: 'choice',
        options: ['5 years', '10 years', '15 years', '20 years'],
      },
      {
        id: 'smoker',
        text: 'Do you smoke?',
        type: 'choice',
        options: ['Yes', 'No'],
      },
    ],
  },
  health: {
    flow_id: 'health',
    name: 'Health Insurance',
    questions: [
      {
        id: 'age_group',
        text: 'What is your age group?',
        type: 'choice',
        options: ['18-30', '31-45', '46-60', 'Over 60'],
      },
      {
        id: 'family_size',
        text: 'How many people will be covered?',
        type: 'choice',
        options: [
          '1 (Individual)',
          '2 (Couple)',
          '3-4 (Family)',
          '5+ (Extended Family)',
        ],
      },
      {
        id: 'coverage_level',
        text: 'What coverage level do you prefer?',
        type: 'choice',
        options: ['Basic', 'Standard', 'Premium'],
      },
    ],
  },
  property: {
    flow_id: 'property',
    name: 'Property Insurance',
    questions: [
      {
        id: 'property_type',
        text: 'What type of property are you insuring?',
        type: 'choice',
        options: ['House', 'Apartment', 'Office', 'Warehouse'],
      },
      {
        id: 'property_value',
        text: 'What is the estimated value of your property (ETB)?',
        type: 'choice',
        options: ['Under 2,000,000', '2,000,000 - 5,000,000', 'Over 5,000,000'],
      },
      {
        id: 'location',
        text: 'Where is the property located?',
        type: 'choice',
        options: ['Addis Ababa', 'Other major city', 'Rural area'],
      },
    ],
  },
  travel: {
    flow_id: 'travel',
    name: 'Travel Insurance',
    questions: [
      {
        id: 'destination',
        text: 'Where are you traveling?',
        type: 'choice',
        options: ['Domestic (Ethiopia)', 'Africa', 'International'],
      },
      {
        id: 'duration',
        text: 'How long is your trip?',
        type: 'choice',
        options: ['1-7 days', '8-30 days', 'Over 30 days'],
      },
      {
        id: 'travelers',
        text: 'How many travelers?',
        type: 'choice',
        options: ['1', '2', '3-4', '5+'],
      },
    ],
  },
};

function parseValueRange(valueStr: string): number {
  const parts = valueStr.replace(/,/g, '').replace(/ETB/gi, '').trim();
  if (parts.includes(' - ')) {
    const [low, high] = parts.split(' - ');
    return (parseFloat(low) + parseFloat(high)) / 2;
  }
  if (/^under\s+/i.test(parts)) {
    return parseFloat(parts.replace(/^under\s+/i, '')) * 0.7;
  }
  if (/^over\s+/i.test(parts)) {
    return parseFloat(parts.replace(/^over\s+/i, '')) * 1.3;
  }
  const numericOnly = parts.replace(/[^\d.]/g, '');
  const parsed = parseFloat(numericOnly);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatEtb(val: number): string {
  return `ETB ${Math.round(val).toLocaleString('en-US')}`;
}

function calculateMotorPremium(answers: Record<string, string>) {
  const coverage = answers.coverage_type || 'Comprehensive';
  const vehicleAge = answers.vehicle_age || '3-7 years';
  const vehicleValueStr = answers.vehicle_value || '500,000 - 1,500,000';
  const usage = answers.usage || 'Private';

  const baseRate = coverage === 'Comprehensive' ? 0.03 : 0.015;
  const vehicleValue = parseValueRange(vehicleValueStr);
  const ageFactors: Record<string, number> = {
    'Less than 3 years': 1.1,
    '3-7 years': 1.0,
    'More than 7 years': 0.9,
  };
  const ageFactor = ageFactors[vehicleAge] ?? 1.0;
  const usageFactor = usage === 'Commercial' ? 1.3 : 1.0;

  const annualPremium = Math.max(vehicleValue * baseRate * ageFactor * usageFactor, 3000);
  const monthlyPremium = annualPremium / 12;

  return {
    base_rate: `${(baseRate * 100).toFixed(1)}%`,
    vehicle_value: formatEtb(vehicleValue),
    age_factor: ageFactor,
    usage_factor: usageFactor,
    annual_premium: round2(annualPremium),
    monthly_premium: round2(monthlyPremium),
  };
}

function calculateLifePremium(answers: Record<string, string>) {
  const ageGroup = answers.age_group || '31-45';
  const sumAssuredStr = answers.sum_assured || '500,000 - 2,000,000';
  const term = answers.term || '10 years';
  const smoker = answers.smoker || 'No';

  const sumAssured = parseValueRange(sumAssuredStr);
  const ageFactors: Record<string, number> = {
    '18-30': 0.8,
    '31-45': 1.0,
    '46-60': 1.4,
    'Over 60': 2.0,
  };
  const ageFactor = ageFactors[ageGroup] ?? 1.0;
  const termYears = parseInt(term.replace(' years', ''), 10) || 10;
  const smokerFactor = smoker === 'Yes' ? 1.5 : 1.0;

  const baseRatePer1000 = 2.5;
  const annualPremium = Math.max(
    (sumAssured / 1000) * baseRatePer1000 * ageFactor * smokerFactor,
    2000
  );
  const monthlyPremium = annualPremium / 12;

  return {
    sum_assured: formatEtb(sumAssured),
    term_years: termYears,
    age_factor: ageFactor,
    smoker_factor: smokerFactor,
    annual_premium: round2(annualPremium),
    monthly_premium: round2(monthlyPremium),
  };
}

function calculateHealthPremium(answers: Record<string, string>) {
  const ageGroup = answers.age_group || '31-45';
  const familySizeStr = answers.family_size || '1 (Individual)';
  const coverageLevel = answers.coverage_level || 'Standard';

  let familyCount = 6;
  if (familySizeStr.includes('1')) familyCount = 1;
  else if (familySizeStr.includes('2')) familyCount = 2;
  else if (familySizeStr.includes('3-4')) familyCount = 3.5;

  const coverageMultipliers: Record<string, number> = {
    Basic: 0.7,
    Standard: 1.0,
    Premium: 1.5,
  };
  const coverageMult = coverageMultipliers[coverageLevel] ?? 1.0;

  const ageFactors: Record<string, number> = {
    '18-30': 0.8,
    '31-45': 1.0,
    '46-60': 1.3,
    'Over 60': 1.8,
  };
  const ageFactor = ageFactors[ageGroup] ?? 1.0;

  const basePerPerson = 8000;
  const annualPremium = Math.max(
    basePerPerson * familyCount * coverageMult * ageFactor,
    5000
  );
  const monthlyPremium = annualPremium / 12;

  return {
    family_count: Math.trunc(familyCount),
    coverage_level: coverageLevel,
    age_factor: ageFactor,
    annual_premium: round2(annualPremium),
    monthly_premium: round2(monthlyPremium),
  };
}

function calculatePropertyPremium(answers: Record<string, string>) {
  const propertyType = answers.property_type || 'House';
  const propertyValueStr = answers.property_value || '2,000,000 - 5,000,000';
  const location = answers.location || 'Addis Ababa';

  const propertyValue = parseValueRange(propertyValueStr);
  const typeFactors: Record<string, number> = {
    House: 1.0,
    Apartment: 0.9,
    Office: 1.1,
    Warehouse: 1.3,
  };
  const typeFactor = typeFactors[propertyType] ?? 1.0;

  const locationFactors: Record<string, number> = {
    'Addis Ababa': 1.0,
    'Other major city': 0.95,
    'Rural area': 0.85,
  };
  const locationFactor = locationFactors[location] ?? 1.0;

  const baseRate = 0.002;
  const annualPremium = Math.max(
    propertyValue * baseRate * typeFactor * locationFactor,
    2500
  );
  const monthlyPremium = annualPremium / 12;

  return {
    property_value: formatEtb(propertyValue),
    property_type: propertyType,
    location,
    annual_premium: round2(annualPremium),
    monthly_premium: round2(monthlyPremium),
  };
}

function calculateTravelPremium(answers: Record<string, string>) {
  const destination = answers.destination || 'International';
  const durationStr = answers.duration || '8-30 days';
  const travelersStr = answers.travelers || '1';

  let durationDays = 45;
  if (durationStr.includes('1-7')) durationDays = 4;
  else if (durationStr.includes('8-30')) durationDays = 19;

  let travelerCount = 6;
  if (travelersStr === '1') travelerCount = 1;
  else if (travelersStr === '2') travelerCount = 2;
  else if (travelersStr.includes('3-4')) travelerCount = 3.5;

  const destinationFactors: Record<string, number> = {
    'Domestic (Ethiopia)': 0.5,
    Africa: 1.0,
    International: 1.5,
  };
  const destFactor = destinationFactors[destination] ?? 1.0;

  const basePerDay = 150;
  const totalPremium = Math.max(
    basePerDay * durationDays * travelerCount * destFactor,
    500
  );

  return {
    destination,
    duration_days: durationDays,
    traveler_count: Math.trunc(travelerCount),
    total_premium: round2(totalPremium),
  };
}

export function calculateQuote(
  flowId: string,
  answers: Record<string, string>
): QuoteResult {
  const flow = FLOWS[flowId];
  if (!flow) {
    throw new Error(`Unknown flow: ${flowId}`);
  }

  let breakdown: Record<string, string | number>;
  let annual: number;
  let monthly: number;

  if (flowId === 'motor') {
    breakdown = calculateMotorPremium(answers);
    annual = breakdown.annual_premium as number;
    monthly = breakdown.monthly_premium as number;
  } else if (flowId === 'life') {
    breakdown = calculateLifePremium(answers);
    annual = breakdown.annual_premium as number;
    monthly = breakdown.monthly_premium as number;
  } else if (flowId === 'health') {
    breakdown = calculateHealthPremium(answers);
    annual = breakdown.annual_premium as number;
    monthly = breakdown.monthly_premium as number;
  } else if (flowId === 'property') {
    breakdown = calculatePropertyPremium(answers);
    annual = breakdown.annual_premium as number;
    monthly = breakdown.monthly_premium as number;
  } else if (flowId === 'travel') {
    breakdown = calculateTravelPremium(answers);
    annual = breakdown.total_premium as number;
    monthly = breakdown.total_premium as number;
  } else {
    throw new Error(`Unsupported flow: ${flowId}`);
  }

  return {
    product_name: flow.name,
    currency: 'ETB',
    answers,
    premium_monthly: monthly,
    premium_annual: annual,
    breakdown,
    disclaimer:
      'Indicative estimate in ETB. Final premium is subject to underwriting inspection, policy terms, and statutory charges.',
  };
}
