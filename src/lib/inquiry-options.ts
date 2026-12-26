export const BUSINESS_TYPES = [
  "Gym / Fitness Center",
  "Personal Training Studio",
  "Medical / Rehabilitation Center",
  "Beauty / Wellness Center",
  "Distributor / Importer",
  "Sports Science / Research Institution",
  "Orthotics / Footwear Business",
  "Other",
] as const;

export const INQUIRY_TYPES = [
  "Product Inquiry",
  "Request a Quote",
  "Book a Demo",
  "Distributor Partnership",
  "Technical & Integration Inquiry",
  "Other",
] as const;

export const PRODUCTS = ["Nexbody-X60", "OneScan", "F20", "Multiple / Not Sure"] as const;

// Fixed English labels for all 249 ISO 3166-1 regions. Both form and server
// use these exact values, independent of the browser's locale or ICU version.
export const COUNTRIES = [
  "Afghanistan", "Åland Islands", "Albania", "Algeria", "American Samoa", "Andorra", "Angola",
  "Anguilla", "Antarctica", "Antigua & Barbuda", "Argentina", "Armenia", "Aruba", "Australia",
  "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus",
  "Belgium", "Belize", "Benin", "Bermuda", "Bhutan", "Bolivia", "Bosnia & Herzegovina",
  "Botswana", "Bouvet Island", "Brazil", "British Indian Ocean Territory",
  "British Virgin Islands", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cambodia",
  "Cameroon", "Canada", "Cape Verde", "Caribbean Netherlands", "Cayman Islands",
  "Central African Republic", "Chad", "Chile", "China", "Christmas Island",
  "Cocos (Keeling) Islands", "Colombia", "Comoros", "Congo - Brazzaville", "Congo - Kinshasa",
  "Cook Islands", "Costa Rica", "Côte d’Ivoire", "Croatia", "Cuba", "Curaçao", "Cyprus",
  "Czechia", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt",
  "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia",
  "Falkland Islands (Islas Malvinas)", "Faroe Islands", "Fiji", "Finland", "France",
  "French Guiana", "French Polynesia", "French Southern Territories", "Gabon", "Gambia",
  "Georgia", "Germany", "Ghana", "Gibraltar", "Greece", "Greenland", "Grenada", "Guadeloupe",
  "Guam", "Guatemala", "Guernsey", "Guinea", "Guinea-Bissau", "Guyana", "Haiti",
  "Heard & McDonald Islands", "Honduras", "Hong Kong", "Hungary", "Iceland", "India",
  "Indonesia", "Iran", "Iraq", "Ireland", "Isle of Man", "Israel", "Italy", "Jamaica", "Japan",
  "Jersey", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kuwait", "Kyrgyzstan", "Laos",
  "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania",
  "Luxembourg", "Macao", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta",
  "Marshall Islands", "Martinique", "Mauritania", "Mauritius", "Mayotte", "Mexico",
  "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Montserrat", "Morocco",
  "Mozambique", "Myanmar (Burma)", "Namibia", "Nauru", "Nepal", "Netherlands", "New Caledonia",
  "New Zealand", "Nicaragua", "Niger", "Nigeria", "Niue", "Norfolk Island", "North Korea",
  "North Macedonia", "Northern Mariana Islands", "Norway", "Oman", "Pakistan", "Palau",
  "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines",
  "Pitcairn Islands", "Poland", "Portugal", "Puerto Rico", "Qatar", "Réunion", "Romania",
  "Russia", "Rwanda", "Samoa", "San Marino", "São Tomé & Príncipe", "Saudi Arabia", "Senegal",
  "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Sint Maarten", "Slovakia", "Slovenia",
  "Solomon Islands", "Somalia", "South Africa", "South Georgia & South Sandwich Islands",
  "South Korea", "South Sudan", "Spain", "Sri Lanka", "St. Barthélemy", "St. Helena",
  "St. Kitts & Nevis", "St. Lucia", "St. Martin", "St. Pierre & Miquelon",
  "St. Vincent & Grenadines", "Sudan", "Suriname", "Svalbard & Jan Mayen", "Sweden",
  "Switzerland", "Syria", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste",
  "Togo", "Tokelau", "Tonga", "Trinidad & Tobago", "Tunisia", "Turkey", "Turkmenistan",
  "Turks & Caicos Islands", "Tuvalu", "U.S. Outlying Islands", "U.S. Virgin Islands", "Uganda",
  "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay",
  "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Wallis & Futuna",
  "Western Sahara", "Yemen", "Zambia", "Zimbabwe", "Other",
] as const;

type Country = (typeof COUNTRIES)[number];
const aliases: Partial<Record<Country, string[]>> = {
  "United Kingdom": ["UK", "GB", "Britain", "England", "Scotland", "Wales", "Northern Ireland", "英国"],
  "United Arab Emirates": ["UAE", "AE", "Emirates", "الإمارات", "阿联酋"],
  "United States": ["US", "USA", "America", "美国"],
  "Saudi Arabia": ["KSA", "السعودية", "沙特"],
  Germany: ["DE", "Deutschland", "德国"],
  Italy: ["IT", "Italia", "意大利"],
  Turkey: ["TR", "Türkiye", "土耳其"],
  Spain: ["ES", "España", "西班牙"],
  Russia: ["Россия", "俄罗斯"],
  China: ["中国"],
  "South Korea": ["Republic of Korea"],
  "Côte d’Ivoire": ["Ivory Coast"],
  Czechia: ["Czech Republic"],
  Macao: ["Macau"],
};

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f.'’]/g, "").trim();
}

const searchTerms = new Map(COUNTRIES.map(country => [
  country, [country, ...(aliases[country] ?? [])].map(normalize),
]));

export function matchesCountry(country: Country, query: string) {
  const term = normalize(query);
  // "UK" should highlight United Kingdom, not Ukraine.
  if (term === "uk") return country === "United Kingdom";
  return searchTerms.get(country)?.some(value => value.includes(term)) ?? false;
}
