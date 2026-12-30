// Grouped list of RBI-scheduled and major banks in India for the Cards bank dropdown.

export const INDIAN_BANK_GROUPS = [
  {
    group: "Public Sector Banks",
    banks: [
      "Bank of Baroda",
      "Bank of India",
      "Bank of Maharashtra",
      "Canara Bank",
      "Central Bank of India",
      "Indian Bank",
      "Indian Overseas Bank",
      "Punjab & Sind Bank",
      "Punjab National Bank",
      "State Bank of India",
      "UCO Bank",
      "Union Bank of India"
    ]
  },
  {
    group: "Private Sector Banks",
    banks: [
      "Axis Bank",
      "Bandhan Bank",
      "City Union Bank",
      "CSB Bank",
      "DCB Bank",
      "Dhanlaxmi Bank",
      "Federal Bank",
      "HDFC Bank",
      "ICICI Bank",
      "IDBI Bank",
      "IDFC FIRST Bank",
      "IndusInd Bank",
      "Jammu & Kashmir Bank",
      "Karnataka Bank",
      "Karur Vysya Bank",
      "Kotak Mahindra Bank",
      "Nainital Bank",
      "RBL Bank",
      "South Indian Bank",
      "Tamilnad Mercantile Bank",
      "YES Bank"
    ]
  },
  {
    group: "Small Finance Banks",
    banks: [
      "AU Small Finance Bank",
      "Capital Small Finance Bank",
      "Equitas Small Finance Bank",
      "ESAF Small Finance Bank",
      "Jana Small Finance Bank",
      "North East Small Finance Bank",
      "Shivalik Small Finance Bank",
      "Suryoday Small Finance Bank",
      "Ujjivan Small Finance Bank",
      "Unity Small Finance Bank",
      "Utkarsh Small Finance Bank"
    ]
  },
  {
    group: "Payments Banks",
    banks: [
      "Airtel Payments Bank",
      "Fino Payments Bank",
      "India Post Payments Bank",
      "Jio Payments Bank",
      "NSDL Payments Bank",
      "Paytm Payments Bank"
    ]
  },
  {
    group: "Foreign Banks in India",
    banks: [
      "AB Bank",
      "American Express Banking Corp.",
      "Australia and New Zealand Banking Group (ANZ)",
      "Bank of America",
      "Bank of Bahrain and Kuwait",
      "Bank of Ceylon",
      "Bank of China",
      "Bank of Nova Scotia",
      "Barclays Bank",
      "BNP Paribas",
      "Citibank",
      "Credit Agricole Corporate and Investment Bank",
      "CTBC Bank",
      "DBS Bank India",
      "Deutsche Bank",
      "Doha Bank",
      "Emirates NBD Bank",
      "First Abu Dhabi Bank",
      "FirstRand Bank",
      "HSBC Bank",
      "Industrial and Commercial Bank of China (ICBC)",
      "Industrial Bank of Korea",
      "JPMorgan Chase Bank",
      "KB Kookmin Bank",
      "KEB Hana Bank",
      "Krung Thai Bank",
      "Mashreq Bank",
      "Mizuho Bank",
      "MUFG Bank",
      "NatWest Markets",
      "PT Bank Maybank Indonesia",
      "Qatar National Bank",
      "Sberbank",
      "Shinhan Bank",
      "Societe Generale",
      "Sonali Bank",
      "Standard Chartered Bank",
      "Sumitomo Mitsui Banking Corporation (SMBC)",
      "United Overseas Bank (UOB)",
      "Woori Bank"
    ]
  },
  {
    group: "Major Co-operative Banks",
    banks: [
      "Abhyudaya Co-operative Bank",
      "Apna Sahakari Bank",
      "Bharat Co-operative Bank",
      "Cosmos Co-operative Bank",
      "Greater Bombay Co-operative Bank",
      "Janata Sahakari Bank",
      "Kalupur Commercial Co-operative Bank",
      "Mehsana Urban Co-operative Bank",
      "NKGSB Co-operative Bank",
      "Saraswat Co-operative Bank",
      "SVC Co-operative Bank",
      "TJSB Sahakari Bank"
    ]
  },
  {
    group: "Major Regional Rural Banks (RRBs)",
    banks: [
      "Andhra Pradesh Grameena Vikas Bank",
      "Andhra Pragathi Grameena Bank",
      "Aryavart Bank",
      "Baroda Gujarat Gramin Bank",
      "Baroda Rajasthan Kshetriya Gramin Bank",
      "Baroda UP Bank",
      "Chaitanya Godavari Grameena Bank",
      "Chhattisgarh Rajya Gramin Bank",
      "Dakshin Bihar Gramin Bank",
      "Karnataka Gramin Bank",
      "Karnataka Vikas Grameena Bank",
      "Kerala Gramin Bank",
      "Madhya Pradesh Gramin Bank",
      "Maharashtra Gramin Bank",
      "Odisha Gramya Bank",
      "Prathama UP Gramin Bank",
      "Punjab Gramin Bank",
      "Rajasthan Marudhara Gramin Bank",
      "Saptagiri Grameena Bank",
      "Saurashtra Gramin Bank",
      "Tamil Nadu Grama Bank",
      "Telangana Grameena Bank",
      "Uttar Bihar Gramin Bank",
      "Uttarakhand Gramin Bank",
      "Vidharbha Konkan Gramin Bank"
    ]
  },
  {
    group: "Other",
    banks: ["Other Bank"]
  }
];

function escapeAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderIndianBankOptionsHtml(selectedBank = "") {
  const placeholder = `<option value="" ${selectedBank ? "" : "selected"} disabled>Select a bank in India</option>`;
  const groups = INDIAN_BANK_GROUPS.map(({ group, banks }) => {
    const opts = banks
      .map(
        (bank) =>
          `<option value="${escapeAttr(bank)}" ${bank === selectedBank ? "selected" : ""}>${escapeAttr(bank)}</option>`
      )
      .join("");
    return `<optgroup label="${escapeAttr(group)}">${opts}</optgroup>`;
  }).join("");
  return placeholder + groups;
}
