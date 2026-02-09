// SHI Background Engine: Manages sequential scraping and Backend API Sync
const BACKEND_URL = "https://backend-universal-tech.duckdns.org/api";
const DEFAULT_SUBCATEGORY = "42f46b2d-3ee9-4af6-82cb-7e57cdd2d3e8";

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "start_gathering") {
        executeGatherStep();
    } else if (request.action === "start_deep_scrape") {
        executeCrawlStep();
    } else if (request.action === "manual_sync") {
        console.log("%c Manual Sync Triggered ", "background: #8b5cf6; color: #fff;");
        syncAllCompletedToBackend();
    }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.active) {
        chrome.storage.local.get(['isGathering', 'isCrawling'], (res) => {
            if (res.isGathering) {
                setTimeout(() => executeGatherStep(tabId), 3000); 
            } else if (res.isCrawling) {
                setTimeout(() => executeCrawlStep(tabId), 3500); 
            }
        });
    }
});

/**
 * STEP 1: AUTO-GATHER LINKS
 */
async function executeGatherStep(targetTabId = null) {
    const { isGathering } = await chrome.storage.local.get('isGathering');
    if (!isGathering) return;

    let tabId = targetTabId;
    if (!tabId) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        tabId = tab.id;
    }

    chrome.tabs.sendMessage(tabId, { action: "scrape" }, async (response) => {
        if (chrome.runtime.lastError || !response || response.isDetail) {
             console.warn("Gathering error or wrong page type. Stopping.");
             await chrome.storage.local.set({ isGathering: false });
             return;
        }

        const { allProducts = [], crawlQueue = [] } = await chrome.storage.local.get(['allProducts', 'crawlQueue']);
        
        const newItems = response.data;
        const mergedProducts = [...allProducts];
        const mergedQueue = [...crawlQueue];

        newItems.forEach(item => {
            if (!mergedProducts.some(p => p.shiPart === item.shiPart)) {
                mergedProducts.push({ ...item, status: 'Pending' });
                mergedQueue.push(item.url);
            }
        });

        await chrome.storage.local.set({ allProducts: mergedProducts, crawlQueue: mergedQueue });

        const tab = await chrome.tabs.get(tabId);
        let url = new URL(tab.url);
        let pParam = url.searchParams.get('p') || "0,20";
        let [offset, limit] = pParam.split(',').map(Number);
        
        if (newItems.length > 0 && offset < 5000) { 
             let newOffset = offset + limit;
             url.searchParams.set('p', `${newOffset},${limit}`);
             chrome.tabs.update(tabId, { url: url.toString() });
        } else {
             await chrome.storage.local.set({ isGathering: false });
        }
    });
}

/**
 * STEP 2: DEEP SCRAPE (PRODUCT DETAIL PAGE)
 */
async function executeCrawlStep(targetTabId = null) {
    const { isCrawling, crawlQueue = [], allProducts = [] } = await chrome.storage.local.get(['isCrawling', 'crawlQueue', 'allProducts']);
    if (!isCrawling) return;

    let tabId = targetTabId;
    if (!tabId) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        tabId = tab.id;
    }

    chrome.tabs.sendMessage(tabId, { action: "scrape" }, async (response) => {
        if (response && response.isDetail) {
            const details = response.data;
            const updated = allProducts.map(p => 
                p.shiPart === details.shiPart ? { ...p, ...details, status: 'Completed' } : p
            );
            await chrome.storage.local.set({ allProducts: updated });

            const completedCount = updated.filter(p => p.status === 'Completed').length;
            console.log(`Deep Scrape Progress: ${completedCount}/100`);
            
            if (completedCount >= 100) {
                console.log("%c Goal Reached: 100 products completed. STOPPING and SYNCING... ", "background: #10b981; color: #fff;");
                await chrome.storage.local.set({ isCrawling: false });
                syncAllCompletedToBackend();
                return;
            }
        }

        const nextRes = await chrome.storage.local.get(['crawlQueue', 'isCrawling']);
        if (!nextRes.isCrawling) return;

        if (nextRes.crawlQueue && nextRes.crawlQueue.length > 0) {
            const nextUrl = nextRes.crawlQueue.shift();
            await chrome.storage.local.set({ crawlQueue: nextRes.crawlQueue });
            chrome.tabs.update(tabId, { url: nextUrl });
        } else {
            console.log("Queue empty. Stopping crawl.");
            await chrome.storage.local.set({ isCrawling: false });
        }
    });
}

/**
 * BACKEND SYNC LOGIC with VERBOSE LOGGING
 */
async function syncAllCompletedToBackend() {
    const { allProducts = [] } = await chrome.storage.local.get('allProducts');
    const completed = allProducts.filter(p => p.status === 'Completed').slice(0, 100);

    if (completed.length === 0) {
        console.warn("No 'Completed' products found to sync.");
        return;
    }

    console.log(`%c [SYNC START] Attempting to sync ${completed.length} products... `, "background: #0ea5e9; color: #fff;");
    
    let successCount = 0;
    let failCount = 0;

    for (const prod of completed) {
        try {
            console.log(`Syncing Product ${successCount + failCount + 1}/${completed.length}: ${prod.name} (${prod.shiPart})`);
            await syncProduct(prod);
            prod.status = 'Synced';
            successCount++;
        } catch (err) {
            failCount++;
            prod.status = 'Failed';
            console.error(`%c [SYNC ERROR] Product ${prod.shiPart} failed: `, "color: #ef4444; font-weight: bold;", err.message);
        }
    }

    // Update storage with Synced/Failed statuses
    await chrome.storage.local.set({ allProducts });

    console.log(`%c [SYNC FINISHED] Result: ${successCount} Success, ${failCount} Failed `, 
                successCount > 0 ? "background: #10b981; color: #fff;" : "background: #ef4444; color: #fff;");

    if (failCount === 0 && successCount > 0) {
        console.log("%c [CLEANUP] All syncs succeeded. Clearing storage. ", "color: #10b981;");
        await chrome.storage.local.set({ allProducts: [], crawlQueue: [] }); 
        notifyUser("Sync Success", `All ${successCount} products pushed. Storage cleared.`);
    } else {
        console.warn(`%c [CLEANUP SKIPPED] ${failCount} errors occurred. Data preserved for review in Local Storage. `, "color: #f59e0b; font-weight: bold;");
        notifyUser("Sync Partial/Failed", `${successCount} synced, ${failCount} failed. Data preserved.`);
    }
}

async function syncProduct(p) {
    const  apiToken  = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0b2tlbl90eXBlIjoiYWNjZXNzIiwiZXhwIjoxNzcxMjQ0MTA1LCJpYXQiOjE3NzA2MzkzMDUsImp0aSI6ImMwYzgxOTI5MmE4NDQxZDBiOGM1M2NlNmY1NzViMmVhIiwidXNlcl9pZCI6ImFmYzA3NGJhLWNjMzMtNDYzNi1hYTdlLWVjMTU0M2JkMDFmOCJ9.iNo_UhBbr5CMJO_XDD35W-paV0JTqtxLRJniPWSTAKo"
    const headers = { 'Content-Type': 'application/json' };
    if (apiToken) {
        headers['Authorization'] = `Bearer ${apiToken}`;
    }

    const genInfo = p.detailedSpecs?.["General Information"] || {};
    const mainSpecs = p.detailedSpecs?.["Main Specifications"] || {};

    // 1. Create Product
    const productPayload = {
        subcategory: DEFAULT_SUBCATEGORY,
        name: p.name,
        series: mainSpecs["Header / Brand"] || "Generic",
        msrp: cleanPrice(p.price),
        price: cleanPrice(p.price),
        stock: parseInt(p.stock?.replace(/,/g, '') || "0"),
        is_in_stock: p.availability?.toLowerCase().includes('in stock') || true,
        mfr_part: p.mfrPart || "N/A",
        shi_part: p.shiPart,
        unspsc: genInfo["UNSPSC"] || "Unknown",
        manufacturer: genInfo["Manufacturer"] || "Unknown",
        description: genInfo["Description"] || p.name,
        is_active: true,
        is_featured: false,
        display_order: 1
    };

    console.log("  -> POST /products/", productPayload);
    const prodRes = await fetch(`${BACKEND_URL}/products/`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(productPayload)
    });
    
    if (!prodRes.ok) {
        const errText = await prodRes.text();
        if (prodRes.status === 401) {
            throw new Error(`Authentication Required (401). Please set your API Token in the extension settings.`);
        }
        throw new Error(`HTTP ${prodRes.status}: ${errText}`);
    }

    const prodData = await prodRes.json();
    if (!prodData.success) throw new Error(`API Error: ${prodData.message}`);

    const productId = prodData.data.id;
    console.log(`  -> Product Created (ID: ${productId})`);

    // 2. Clear out single description logic and loop through sections
    let sectionOrder = 1;
    for (const sectionName in p.detailedSpecs) {
        console.log(`  -> Creating Section: ${sectionName}`);
        
        const descRes = await fetch(`${BACKEND_URL}/products-descriptions/`, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                product: productId,
                title: sectionName,
                subtitle: "",
                is_active: true,
                display_order: sectionOrder++
            })
        });

        if (!descRes.ok) {
            console.error(`Failed to create description section: ${sectionName}`);
            continue; 
        }

        const descData = await descRes.json();
        const descId = descData.data.id;

        // 3. Push Rows for THIS section
        const sectionRows = p.detailedSpecs[sectionName];
        let rowOrder = 1;
        for (const key in sectionRows) {
            await fetch(`${BACKEND_URL}/products-description-rows/`, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({
                    description: descId,
                    key: key,
                    value: sectionRows[key],
                    display_order: rowOrder++
                })
            });
        }
    }
}

function cleanPrice(pStr) {
    if (!pStr) return "0.00";
    if (typeof pStr === "number") return pStr.toFixed(2);
    return pStr.replace(/[^0-9.]/g, '') || "0.00";
}

function notifyUser(title, msg) {
    if (typeof chrome !== 'undefined' && chrome.notifications) {
        chrome.notifications.create({
            type: 'basic',
            iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', // Transparent 1x1 pixel
            title: title,
            message: msg
        });
    }
}
