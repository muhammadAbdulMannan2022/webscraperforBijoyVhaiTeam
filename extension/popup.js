// Popup Controller: Logic for link gathering, crawling, and API Sync triggering
async function updateUI() {
    const res = await chrome.storage.local.get(['allProducts', 'crawlQueue', 'isCrawling', 'isGathering', 'apiToken']);
    const allProducts = res.allProducts || [];
    const crawlQueue = res.crawlQueue || [];
    const isCrawling = !!res.isCrawling;
    const isGathering = !!res.isGathering;

    const apiTokenInput = document.getElementById('apiToken');
    if (apiTokenInput && !apiTokenInput.value && res.apiToken) {
        apiTokenInput.value = res.apiToken;
    }

    const subcategoryInput = document.getElementById('subcategory');
    if (subcategoryInput && !subcategoryInput.value && res.subcategory) {
        subcategoryInput.value = res.subcategory;
    }

    const completed = allProducts.filter(p => p.status === 'Completed').length;
    document.getElementById('totalCount').innerText = allProducts.length;
    document.getElementById('queueCount').innerText = crawlQueue.length;
    document.getElementById('syncProgress').innerText = `Sync Progress: ${completed}/100 Completed`;
    
    // GATHER BTN STATE
    const gatherBtn = document.getElementById('gatherBtn');
    if (isGathering) {
        gatherBtn.innerText = "🛑 Stop Gathering";
        gatherBtn.classList.add('active');
    } else {
        gatherBtn.innerText = "Start Auto-Gathering";
        gatherBtn.classList.remove('active');
    }

    // CRAWL BTN STATE
    const crawlBtn = document.getElementById('crawlBtn');
    if (isCrawling) {
        crawlBtn.innerText = "🛑 Stop Scraping Specs";
        crawlBtn.classList.add('active');
    } else {
        crawlBtn.innerText = "🚀 Start Deep Scrape (" + crawlQueue.length + ")";
        crawlBtn.classList.remove('active');
    }

    const resultsDiv = document.getElementById('results');
    resultsDiv.innerHTML = "";
    allProducts.slice(-10).reverse().forEach(p => {
        const div = document.createElement('div');
        div.className = 'product';
        const tag = (p.status || 'Pending').toUpperCase();
        const tagClass = (p.status || 'Pending').toLowerCase();
        div.innerHTML = `<span>${p.name.substring(0, 45)}...</span><span class="status-tag ${tagClass}">${tag}</span>`;
        resultsDiv.appendChild(div);
    });
}

// TOGGLE GATHERING
document.getElementById('gatherBtn').addEventListener('click', async () => {
    let { isGathering = false } = await chrome.storage.local.get('isGathering');
    isGathering = !isGathering;
    await chrome.storage.local.set({ isGathering, isCrawling: false }); // Mutual exclusion
    
    if (isGathering) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        chrome.runtime.sendMessage({ action: "start_gathering" });
    }
    updateUI();
});

// TOGGLE DEEP SCRAPE
document.getElementById('crawlBtn').addEventListener('click', async () => {
    let { isCrawling = false } = await chrome.storage.local.get('isCrawling');
    isCrawling = !isCrawling;
    await chrome.storage.local.set({ isCrawling, isGathering: false }); // Mutual exclusion
    
    if (isCrawling) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        chrome.runtime.sendMessage({ action: "start_deep_scrape" });
    }
    updateUI();
});

// MANUAL SYNC
document.getElementById('syncBtn').addEventListener('click', () => {
    if (confirm("Push all completed products to backend now?")) {
        chrome.runtime.sendMessage({ action: "manual_sync" });
        alert("Syncing started in background. Check F12 for logs.");
    }
});

// DOWNLOAD DATA
document.getElementById('downloadBtn').addEventListener('click', async () => {
    const { allProducts = [] } = await chrome.storage.local.get('allProducts');
    const blob = new Blob([JSON.stringify(allProducts, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shi_export_${new Date().getTime()}.json`;
    a.click();
});

// CLEAR ALL
document.getElementById('clearBtn').addEventListener('click', async () => {
    if (confirm("Reset everything?")) {
        await chrome.storage.local.set({ allProducts: [], crawlQueue: [], isCrawling: false, isGathering: false });
        updateUI();
    }
});

// SAVE API TOKEN
document.getElementById('apiToken').addEventListener('input', (e) => {
    chrome.storage.local.set({ apiToken: e.target.value });
});

// SAVE SUBCATEGORY
document.getElementById('subcategory').addEventListener('input', (e) => {
    chrome.storage.local.set({ subcategory: e.target.value });
});

setInterval(updateUI, 1000);
updateUI();
