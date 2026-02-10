// SHI Deep Scraper: Specialized for Search Overview and Product Detail Extraction
console.log("%c SHI Deep Scraper Active ", "background: #0067b1; color: #fff; font-weight: bold;");

/**
 * Scrapes Search Overview Page
 */
function scrapeOverview() {
    const findings = [];
    const rows = document.querySelectorAll('.srProduct');
    
    rows.forEach(row => {
        const inner = row.querySelector('.inner');
        const linkEl = row.querySelector('.srProdName a');
        
        const imgEl = row.querySelector('.productPhoto');
        
        findings.push({
            type: 'overview-link',
            name: inner?.getAttribute('data-prodname') || row.querySelector('.srProdName')?.innerText.trim(),
            shiPart: inner?.getAttribute('data-prodid') || row.querySelector('.srPart')?.innerText.replace('SHI Part #:', '').trim(),
            url: linkEl ? linkEl.href : null,
            imageUrl: imgEl ? imgEl.src : null,
            mfrPart: row.querySelector('.srMFR')?.innerText.replace('Mfr Part #:', '').trim(),
            price: inner?.getAttribute('data-price') || row.querySelector('.srPrice')?.innerText.trim(),
            status: 'Pending'
        });
    });
    return findings;
}

/**
 * Scrapes Product Detail Page (PDP)
 */
function scrapeProductDetails() {
    // 1. Get SHI Part Number from URL (most reliable fallback) or page elements
    let shiPart = document.querySelector('.shipart, [id*="shiPart"], .product-id, #shiPartNumber')?.innerText?.replace(/SHI Part #:|SHI Part #/gi, '').trim();
    
    if (!shiPart) {
        const urlParts = window.location.pathname.split('/');
        // Find the part which is exactly numbers (usually the second or third segment)
        shiPart = urlParts.find(p => /^\d+$/.test(p));
    }

    // 2. Extract Detailed Specs from the table
    const specTable = document.querySelector('table.productSpecs');
    const detailedSpecs = {};
    
    if (specTable) {
        let currentSection = "General";
        // Iterate through all rows (thead and tbody)
        const rows = specTable.querySelectorAll('tr');
        
        rows.forEach(row => {
            const header = row.querySelector('th');
            if (header) {
                currentSection = header.innerText.trim();
                if (!detailedSpecs[currentSection]) detailedSpecs[currentSection] = {};
            } else {
                const cells = row.querySelectorAll('td');
                if (cells.length === 2) {
                    const key = cells[0].innerText.trim();
                    const value = cells[1].innerText.trim();
                    detailedSpecs[currentSection][key] = value;
                }
            }
        });
    }

    // 3. Extract other details
    const name = document.querySelector('.productName, h1, .product-title')?.innerText?.trim();
    const price = document.querySelector('.price-value, price-range, .product-price')?.innerText?.trim();
    const mfrPart = document.querySelector('.mfrpart, [id*="mfrPart"], .mfr-part-number')?.innerText?.replace(/Mfr Part #:|Mfr Part #/gi, '').trim();
    const availability = document.querySelector('.stock-status, .btn-inStock, #availability')?.innerText?.trim();

    return {
        type: 'detailed-record',
        shiPart: shiPart,
        name: name,
        price: price,
        mfrPart: mfrPart,
        availability: availability,
        detailedSpecs: detailedSpecs,
        timestamp: new Date().toISOString()
    };
}

// Global Listener
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "scrape") {
        const isDetail = window.location.pathname.includes('/product/');
        const data = isDetail ? scrapeProductDetails() : scrapeOverview();
        sendResponse({ data: data, isDetail: isDetail });
    }
    return true;
});
