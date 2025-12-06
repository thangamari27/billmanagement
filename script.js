// Initialize jsPDF only after the library is loaded
let jsPDF;

// Check if jsPDF is available
if (window.jspdf) {
    jsPDF = window.jspdf.jsPDF;
    console.log('jsPDF library loaded successfully');
} else {
    console.error('jsPDF library not found. Please check script loading order.');
    // You can show a user-friendly error message
    showNotification('PDF generation library not loaded. Please refresh the page.');
}

// Database setup
const DB_NAME = 'HandmadeHolicsPOS';
const DB_VERSION = 1;
const PRODUCTS_STORE = 'products';
const SALES_STORE = 'sales';

let db;
let products = [];
let sales = [];
let cart = [];
let currentProductId = null;
let currentAction = null;
let currentActionData = null;
let currentSale = null;

// DOM Elements
const posScreen = document.getElementById('pos-screen');
const productsScreen = document.getElementById('products-screen');
const reportsScreen = document.getElementById('reports-screen');
const settingsScreen = document.getElementById('settings-screen');
const productList = document.getElementById('product-list');
const productsTableBody = document.getElementById('products-table-body');
const navButtons = document.querySelectorAll('.nav-btn');
const productSearch = document.getElementById('product-search');
const categoryChips = document.querySelectorAll('.category-chip');
const todaySalesEl = document.getElementById('today-sales');
const totalRevenueEl = document.getElementById('total-revenue');
const customerPhone = document.getElementById('customer-phone');
const downloadMonthlyReportBtn = document.getElementById('download-monthly-report');
const cartSummary = document.getElementById('cart-summary');
const cartSummaryCount = document.getElementById('cart-summary-count');
const cartSummaryTotal = document.getElementById('cart-summary-total');
const viewCartBtn = document.getElementById('view-cart-btn');
const storageWarning = document.getElementById('storage-warning');
const storageWarningMessage = document.getElementById('storage-warning-message');

// Modal elements
const productModal = document.getElementById('product-modal');
const productModalTitle = document.getElementById('product-modal-title');
const productNameInput = document.getElementById('product-name');
const productCategoryInput = document.getElementById('product-category');
const productPriceInput = document.getElementById('product-price');
const productStockInput = document.getElementById('product-stock');
const cartModal = document.getElementById('cart-modal');
const cartItems = document.getElementById('cart-items');
const cartSubtotal = document.getElementById('cart-subtotal');
const proceedToPayBtn = document.getElementById('proceed-to-pay-btn');
const paymentModal = document.getElementById('payment-modal');
const paymentContent = document.getElementById('payment-content');
const paymentMethodTitle = document.getElementById('payment-method-title');
const receiptModal = document.getElementById('receipt-modal');
const confirmModal = document.getElementById('confirm-modal');
const confirmModalTitle = document.getElementById('confirm-modal-title');
const confirmModalMessage = document.getElementById('confirm-modal-message');

// Initialize the database
function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        
        request.onerror = (event) => {
            console.error('Database error:', event.target.error);
            reject('Failed to open database');
        };
        
        request.onsuccess = (event) => {
            db = event.target.result;
            checkStorageLimits();
            resolve();
        };
        
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            
            // Create products store if it doesn't exist
            if (!db.objectStoreNames.contains(PRODUCTS_STORE)) {
                const productsStore = db.createObjectStore(PRODUCTS_STORE, { 
                    keyPath: 'id',
                    autoIncrement: true 
                });
                productsStore.createIndex('category', 'category', { unique: false });
            }
            
            // Create sales store if it doesn't exist
            if (!db.objectStoreNames.contains(SALES_STORE)) {
                const salesStore = db.createObjectStore(SALES_STORE, { 
                    keyPath: 'id',
                    autoIncrement: true 
                });
                salesStore.createIndex('date', 'date', { unique: false });
            }
        };
    });
}

// Load products from IndexedDB
function loadProducts() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject('Database not initialized');
            return;
        }
        
        const transaction = db.transaction(PRODUCTS_STORE, 'readonly');
        const store = transaction.objectStore(PRODUCTS_STORE);
        const request = store.getAll();
        
        request.onerror = (event) => {
            reject('Failed to load products');
        };
        
        request.onsuccess = (event) => {
            products = event.target.result || [];
            
            // If no products in DB, load from manifest.json
            if (products.length === 0) {
                fetch('./data/manifest.json')
                    .then(response => response.json())
                    .then(data => {
                        products = data.products || [];
                        // Save to IndexedDB
                        return saveAllProducts(products);
                    })
                    .then(() => resolve())
                    .catch(error => {
                        console.error('Error loading manifest:', error);
                        resolve(); // Continue with empty products
                    });
            } else {
                resolve();
            }
        };
    });
}

// Save all products to IndexedDB
function saveAllProducts(productsToSave) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject('Database not initialized');
            return;
        }
        
        const transaction = db.transaction(PRODUCTS_STORE, 'readwrite');
        const store = transaction.objectStore(PRODUCTS_STORE);
        
        // Clear existing products
        const clearRequest = store.clear();
        
        clearRequest.onerror = (event) => {
            reject('Failed to clear products');
        };
        
        clearRequest.onsuccess = (event) => {
            // Add all new products
            const addRequests = productsToSave.map(product => {
                return new Promise((resolveAdd, rejectAdd) => {
                    const request = store.add(product);
                    
                    request.onerror = (event) => {
                        rejectAdd(`Failed to add product ${product.id}`);
                    };
                    
                    request.onsuccess = (event) => {
                        resolveAdd();
                    };
                });
            });
            
            Promise.all(addRequests)
                .then(() => resolve())
                .catch(error => reject(error));
        };
    });
}

// Load sales from localStorage
function loadSales() {
    try {
        const salesData = localStorage.getItem('sales');
        sales = salesData ? JSON.parse(salesData) : [];
    } catch (error) {
        console.error('Error loading sales:', error);
        sales = [];
    }
}

// Save sales to localStorage
function saveSales() {
    try {
        localStorage.setItem('sales', JSON.stringify(sales));
        checkStorageLimits();
    } catch (error) {
        console.error('Error saving sales:', error);
        showStorageWarning('Failed to save sales data. Storage may be full.');
    }
}

// Check storage limits and show warning if approaching limit
function checkStorageLimits() {
    try {
        // Check localStorage (for sales)
        const localStorageUsed = JSON.stringify(localStorage).length;
        const localStorageLimit = 5 * 1024 * 1024; // 5MB typical limit
        
        // Check IndexedDB (for products)
        if (db) {
            navigator.storage.estimate().then(estimate => {
                const indexedDBUsed = estimate.usage;
                const indexedDBQuota = estimate.quota;
                
                // Show warning if either storage is > 90% full
                if (localStorageUsed > localStorageLimit * 0.9 || 
                    (indexedDBQuota && indexedDBUsed > indexedDBQuota * 0.9)) {
                    showStorageWarning('Storage is almost full. Please export your data.');
                } else {
                    hideStorageWarning();
                }
            }).catch(error => {
                console.error('Error checking storage estimate:', error);
            });
        }
    } catch (error) {
        console.error('Error checking storage limits:', error);
    }
}

function showStorageWarning(message) {
    storageWarningMessage.textContent = message;
    storageWarning.classList.remove('hidden');
}

function hideStorageWarning() {
    storageWarning.classList.add('hidden');
}

// Initialize the app
async function initApp() {
    try {
        await initDB();
        await loadProducts();
        loadSales();
        renderProducts();
        renderProductsTable();
        updateSalesSummary();
        setupEventListeners();
    } catch (error) {
        console.error('Initialization error:', error);
        showNotification('Failed to initialize app. Please refresh.');
    }
}

// Render products on POS screen
function renderProducts(filter = '', category = 'All') {
    productList.innerHTML = '';
    
    let filteredProducts = products;
    
    // Apply search filter
    if (filter) {
        filteredProducts = filteredProducts.filter(product => 
            product.name.toLowerCase().includes(filter.toLowerCase())
        );
    }
    
    // Apply category filter
    if (category !== 'All') {
        filteredProducts = filteredProducts.filter(product => 
            product.category === category
        );
    }
    
    // Check if no products found
    if (filteredProducts.length === 0) {
        const emptyState = document.createElement('div');
        emptyState.className = 'col-span-full flex flex-col items-center justify-center py-16 px-4';
        emptyState.innerHTML = `
            <div class="w-24 h-24 rounded-full bg-gray-100 flex items-center justify-center mb-6">
                <i class="fas fa-search text-gray-400 text-3xl"></i>
            </div>
            <h3 class="text-xl font-semibold text-gray-700 mb-2">No Products Found</h3>
            <p class="text-gray-500 text-center mb-6 max-w-md">
                ${filter ? `No products found for "${filter}"` : 'No products available in this category'}
            </p>
            ${filter ? `
                <button id="clear-search-btn" class="bg-primary text-white px-6 py-2 rounded-lg hover:bg-blue-600 transition">
                    Clear Search
                </button>
            ` : ''}
        `;
        productList.appendChild(emptyState);
        
        // Add event listener for clear search button
        if (filter) {
            setTimeout(() => {
                const clearSearchBtn = document.getElementById('clear-search-btn');
                if (clearSearchBtn) {
                    clearSearchBtn.addEventListener('click', () => {
                        productSearch.value = '';
                        renderProducts('');
                        showNotification('Search cleared');
                    });
                }
            }, 100);
        }
        
        updateCartSummary();
        return;
    }
    
    // Render products
    filteredProducts.forEach(product => {
        const productCard = document.createElement('div');
        productCard.className = 'product-card bg-white rounded-lg p-4 flex flex-col';
        
        const cartItem = cart.find(item => item.id === product.id);
        const quantity = cartItem ? cartItem.quantity : 0;
        
        productCard.innerHTML = `
            <h3 class="font-bold text-gray-800 truncate">${product.name}</h3>
            <p class="text-sm text-gray-500 mb-2">${product.category}</p>
            <div class="mt-2 text-xs text-gray-600 mb-4">
                <span class="inline-block px-2 py-1 rounded-full ${product.stock > 10 ? 'bg-green-100 text-green-800' : product.stock > 5 ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'}">
                    Stock: ${product.stock}
                </span>
            </div>
            <div class="flex justify-between items-center mt-auto">
                <span class="font-bold text-lg text-primary">₹${product.price}</span>
                ${quantity > 0 ? `
                    <div class="quantity-control">
                        <button class="quantity-btn decrease-qty" data-id="${product.id}">-</button>
                        <span class="quantity-display">${quantity}</span>
                        <button class="quantity-btn increase-qty" data-id="${product.id}">+</button>
                    </div>
                ` : `
                    <button class="add-to-cart bg-primary text-white px-3 py-1 rounded-lg text-sm hover:bg-blue-600 transition" 
                            data-id="${product.id}" data-name="${product.name}" data-price="${product.price}"
                            ${product.stock === 0 ? 'disabled style="opacity: 0.5; cursor: not-allowed;"' : ''}>
                        ${product.stock === 0 ? 'Out of Stock' : 'Add'}
                    </button>
                `}
            </div>
        `;
        productList.appendChild(productCard);
    });
    
    updateCartSummary();
}

// Render products table in management screen
function renderProductsTable() {
    productsTableBody.innerHTML = '';
    
    // Pagination variables
    let currentPage = 1;
    const itemsPerPage = 10;
    const totalPages = Math.ceil(products.length / itemsPerPage);
    
    function renderPage(page) {
        currentPage = page;
        productsTableBody.innerHTML = '';
        
        const startIndex = (page - 1) * itemsPerPage;
        const endIndex = Math.min(startIndex + itemsPerPage, products.length);
        const pageProducts = products.slice(startIndex, endIndex);
        
        pageProducts.forEach(product => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td class="px-4 py-3 whitespace-nowrap">${product.name}</td>
                <td class="px-4 py-3 whitespace-nowrap">${product.category}</td>
                <td class="px-4 py-3 whitespace-nowrap">₹${product.price}</td>
                <td class="px-4 py-3 whitespace-nowrap ${product.stock < 5 ? 'bg-red-50 text-red-600' : 'bg-green-50'}">${product.stock}</td>
                <td class="px-4 py-3 whitespace-nowrap">
                    <button class="edit-product text-blue-500 mr-2" data-id="${product.id}">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="delete-product text-red-500" data-id="${product.id}">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            `;
            productsTableBody.appendChild(row);
        });
        
        updatePaginationControls();
    }
    
    function updatePaginationControls() {
        const existingPagination = document.getElementById('products-pagination');
        if (existingPagination) {
            existingPagination.remove();
        }
        
        if (totalPages <= 1) return;
        
        const paginationContainer = document.createElement('div');
        paginationContainer.id = 'products-pagination';
        paginationContainer.className = 'flex items-center justify-between px-4 py-3 border-t border-gray-200 sm:px-6';
        
        const prevButton = document.createElement('button');
        prevButton.innerHTML = `<i class="fas fa-chevron-left mr-1"></i> Previous`;
        prevButton.className = `relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md ${currentPage === 1 ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-white text-gray-700 hover:bg-gray-50'}`;
        prevButton.disabled = currentPage === 1;
        prevButton.addEventListener('click', () => {
            if (currentPage > 1) renderPage(currentPage - 1);
        });
        
        const nextButton = document.createElement('button');
        nextButton.innerHTML = `Next <i class="fas fa-chevron-right ml-1"></i>`;
        nextButton.className = `relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md ${currentPage === totalPages ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-white text-gray-700 hover:bg-gray-50'}`;
        nextButton.disabled = currentPage === totalPages;
        nextButton.addEventListener('click', () => {
            if (currentPage < totalPages) renderPage(currentPage + 1);
        });
        
        const pageInfo = document.createElement('div');
        pageInfo.className = 'hidden sm:flex-1 sm:flex sm:items-center sm:justify-between';
        pageInfo.innerHTML = `
            <div>
                <p class="text-sm text-gray-700">
                    Showing 
                    <span class="font-medium">${Math.min((currentPage - 1) * itemsPerPage + 1, products.length)}</span>
                    to 
                    <span class="font-medium">${Math.min(currentPage * itemsPerPage, products.length)}</span>
                    of 
                    <span class="font-medium">${products.length}</span>
                    products
                </p>
            </div>
            <div>
                <nav class="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                    ${generatePageNumbers()}
                </nav>
            </div>
        `;
        
        paginationContainer.appendChild(prevButton);
        paginationContainer.appendChild(pageInfo);
        paginationContainer.appendChild(nextButton);
        
        document.getElementById('products-table-container').appendChild(paginationContainer);
    }
    
    function generatePageNumbers() {
        let pageNumbersHTML = '';
        
        pageNumbersHTML += `
            <button class="relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium ${currentPage === 1 ? 'bg-primary text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}" 
                    onclick="renderPage(1)">
                1
            </button>
        `;
        
        if (currentPage > 3) {
            pageNumbersHTML += `
                <span class="relative inline-flex items-center px-4 py-2 border border-gray-300 bg-white text-sm font-medium text-gray-700">
                    ...
                </span>
            `;
        }
        
        for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
            if (i === 1 || i === totalPages) continue;
            pageNumbersHTML += `
                <button class="relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium ${currentPage === i ? 'bg-primary text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}" 
                        onclick="renderPage(${i})">
                    ${i}
                </button>
            `;
        }
        
        if (currentPage < totalPages - 2) {
            pageNumbersHTML += `
                <span class="relative inline-flex items-center px-4 py-2 border border-gray-300 bg-white text-sm font-medium text-gray-700">
                    ...
                </span>
            `;
        }
        
        if (totalPages > 1) {
            pageNumbersHTML += `
                <button class="relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium ${currentPage === totalPages ? 'bg-primary text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}" 
                        onclick="renderPage(${totalPages})">
                    ${totalPages}
                </button>
            `;
        }
        
        return pageNumbersHTML;
    }
    
    window.renderPage = renderPage;
    renderPage(1);
}

// Render cart items
function renderCart() {
    cartItems.innerHTML = '';
    
    if (cart.length === 0) {
        cartItems.innerHTML = '<p class="text-gray-500 text-center py-4">Your cart is empty</p>';
        cartSubtotal.textContent = '₹0';
        cartSummary.classList.add('hidden');
        return;
    }
    
    let subtotal = 0;
    
    cart.forEach(item => {
        const cartItem = document.createElement('div');
        cartItem.className = 'cart-item-divider pb-3 mb-3';
        cartItem.innerHTML = `
            <div class="flex justify-between items-center">
                <div class="flex-1 min-w-0">
                    <h4 class="font-medium">${item.name}</h4>
                    <p class="text-sm text-gray-500">₹${item.price}</p>
                </div>
                <div class="quantity-control">
                    <button class="quantity-btn decrease-qty" data-id="${item.id}">-</button>
                    <span class="quantity-display">${item.quantity}</span>
                    <button class="quantity-btn increase-qty" data-id="${item.id}">+</button>
                </div>
            </div>
        `;
        cartItems.appendChild(cartItem);
        
        subtotal += item.price * item.quantity;
    });
    
    cartSubtotal.textContent = `₹${subtotal}`;
    updateCartSummary();
}

// Update cart summary floating bar
function updateCartSummary() {
    const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    
    if (totalItems > 0) {
        cartSummaryCount.textContent = `${totalItems} ${totalItems === 1 ? 'item' : 'items'}`;
        cartSummaryTotal.textContent = `₹${subtotal}`;
        cartSummary.classList.remove('hidden');
    } else {
        cartSummary.classList.add('hidden');
    }
}

// Update sales summary
function updateSalesSummary() {
    const today = new Date().toISOString().split('T')[0];
    const todaySales = sales
        .filter(sale => sale.date === today)
        .reduce((sum, sale) => sum + sale.total, 0);
    
    const totalRevenue = sales.reduce((sum, sale) => sum + sale.total, 0);
    
    todaySalesEl.textContent = `₹${todaySales}`;
    totalRevenueEl.textContent = `₹${totalRevenue}`;
}

// Generate PDF receipt
function generateReceiptPDF(sale) {
    if (!jsPDF) {
        showNotification('PDF library not available. Cannot generate receipt.');
        return;
    }
    
    const doc = new jsPDF();
    
    // Store info
    doc.setFontSize(18);
    doc.text("Handmade Holics", 105, 15, { align: 'center' });
    doc.setFontSize(12);
    doc.text("Receipt", 105, 22, { align: 'center' });
    
    doc.setDrawColor(200, 200, 200);
    doc.line(20, 28, 190, 28);
    
    // Sale info
    doc.setFontSize(10);
    doc.text(`Receipt #: ${sale.id}`, 20, 35);
    doc.text(`Date: ${new Date(sale.timestamp).toLocaleString()}`, 20, 40);
    
    if (sale.customerPhone) {
        doc.text(`Customer: ${sale.customerPhone}`, 20, 45);
    }
    
    // Items table
    const items = sale.items.map(item => [
        item.name,
        `₹${item.price}`,
        item.quantity,
        `₹${item.price * item.quantity}`
    ]);
    
    doc.autoTable({
        startY: 50,
        head: [['Item', 'Price', 'Qty', 'Total']],
        body: items,
        theme: 'grid',
        headStyles: {
            fillColor: [23, 162, 184],
            textColor: 255
        },
        styles: {
            fontSize: 10
        }
    });
    
    // Total and payment details
    const finalY = doc.lastAutoTable.finalY + 10;
    doc.setFontSize(12);
    doc.text(`Subtotal: ₹${sale.total}`, 140, finalY);
    
    if (sale.paymentMethod === 'cash') {
        doc.text(`Payment Method: Cash`, 140, finalY + 5);
        if (sale.amountReceived && sale.change) {
            doc.text(`Amount Received: ₹${sale.amountReceived}`, 140, finalY + 10);
            doc.text(`Change: ₹${sale.change}`, 140, finalY + 15);
        }
    } else {
        doc.text(`Payment Method: Online`, 140, finalY + 5);
        if (sale.amountReceived && sale.change) {
            doc.text(`Amount Received: ₹${sale.amountReceived}`, 140, finalY + 10);
            doc.text(`Change: ₹${sale.change}`, 140, finalY + 15);
        }
        if (sale.paymentReference) {
            doc.text(`Transaction ID: ${sale.paymentReference}`, 20, finalY + 20);
        }
    }
    
    // Footer
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text("Thank you for your purchase!", 105, finalY + 25, { align: 'center' });
    doc.text("Handmade Holics - Unique Handcrafted Items", 105, finalY + 30, { align: 'center' });
    
    // Save the PDF
    doc.save(`receipt_${sale.id}.pdf`);
}

// Generate monthly report PDF
function generateMonthlyReportPDF() {
    if (!jsPDF) {
        showNotification('PDF library not available. Cannot generate report.');
        return;
    }
    
    const doc = new jsPDF();
    
    // Store info
    doc.setFontSize(18);
    doc.text("Handmade Holics", 105, 15, { align: 'center' });
    doc.setFontSize(12);
    doc.text("Monthly Sales Report", 105, 22, { align: 'center' });
    
    doc.setDrawColor(200, 200, 200);
    doc.line(20, 28, 190, 28);
    
    // Report info
    doc.setFontSize(10);
    const now = new Date();
    doc.text(`Report Date: ${now.toLocaleDateString()}`, 20, 35);
    
    // Summary
    const thisMonth = now.getMonth() + 1;
    const thisYear = now.getFullYear();
    
    const monthlySales = sales.filter(sale => {
        const saleDate = new Date(sale.timestamp);
        return saleDate.getMonth() + 1 === thisMonth && saleDate.getFullYear() === thisYear;
    });
    
    const monthlyTotal = monthlySales.reduce((sum, sale) => sum + sale.total, 0);
    const totalItemsSold = monthlySales.reduce((sum, sale) => 
        sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0);
    
    doc.setFontSize(12);
    doc.text("Monthly Summary", 20, 45);
    doc.setFontSize(10);
    doc.text(`Total Sales: ₹${monthlyTotal}`, 20, 55);
    doc.text(`Total Transactions: ${monthlySales.length}`, 20, 60);
    doc.text(`Total Items Sold: ${totalItemsSold}`, 20, 65);
    
    // Sales by day table
    const salesByDay = {};
    monthlySales.forEach(sale => {
        const date = sale.timestamp.split('T')[0];
        if (!salesByDay[date]) {
            salesByDay[date] = {
                date,
                total: 0,
                transactions: 0
            };
        }
        salesByDay[date].total += sale.total;
        salesByDay[date].transactions += 1;
    });
    
    const dailySales = Object.values(salesByDay).map(day => [
        day.date,
        `₹${day.total}`,
        day.transactions
    ]);
    
    doc.autoTable({
        startY: 75,
        head: [['Date', 'Total Sales', 'Transactions']],
        body: dailySales,
        theme: 'grid',
        headStyles: {
            fillColor: [23, 162, 184],
            textColor: 255
        },
        styles: {
            fontSize: 10
        }
    });
    
    // Top products
    const productSales = {};
    monthlySales.forEach(sale => {
        sale.items.forEach(item => {
            if (!productSales[item.name]) {
                productSales[item.name] = {
                    name: item.name,
                    quantity: 0,
                    revenue: 0
                };
            }
            productSales[item.name].quantity += item.quantity;
            productSales[item.name].revenue += item.price * item.quantity;
        });
    });
    
    const topProducts = Object.values(productSales)
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5)
        .map(product => [
            product.name,
            product.quantity,
            `₹${product.revenue}`
        ]);
    
    if (topProducts.length > 0) {
        doc.autoTable({
            startY: doc.lastAutoTable.finalY + 15,
            head: [['Top Products', 'Qty Sold', 'Revenue']],
            body: topProducts,
            theme: 'grid',
            headStyles: {
                fillColor: [23, 162, 184],
                textColor: 255
            },
            styles: {
                fontSize: 10
            }
        });
    }
    
    // Footer
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text("Generated by Handmade Holics POS System", 105, doc.lastAutoTable.finalY + 10, { align: 'center' });
    
    // Save the PDF
    doc.save(`monthly_report_${thisMonth}_${thisYear}.pdf`);
}

// Setup event listeners
function setupEventListeners() {
    navButtons.forEach(button => {
        button.addEventListener('click', () => {
            const screen = button.getAttribute('data-screen');
            
            navButtons.forEach(btn => {
                btn.classList.remove('active');
                btn.querySelector('i').classList.remove('text-primary');
                btn.querySelector('i').classList.add('text-gray-500');
                btn.querySelector('span').classList.remove('text-primary');
                btn.querySelector('span').classList.add('text-gray-500');
            });
            
            button.classList.add('active');
            button.querySelector('i').classList.remove('text-gray-500');
            button.querySelector('i').classList.add('text-primary');
            button.querySelector('span').classList.remove('text-gray-500');
            button.querySelector('span').classList.add('text-primary');
            
            posScreen.classList.add('hidden');
            productsScreen.classList.add('hidden');
            reportsScreen.classList.add('hidden');
            settingsScreen.classList.add('hidden');
            
            switch(screen) {
                case 'pos':
                    posScreen.classList.remove('hidden');
                    productSearch.focus();
                    break;
                case 'products':
                    productsScreen.classList.remove('hidden');
                    break;
                case 'reports':
                    reportsScreen.classList.remove('hidden');
                    break;
                case 'settings':
                    settingsScreen.classList.remove('hidden');
                    break;
            }
        });
    });
    
    document.addEventListener('click', (e) => {
        if (e.target.classList.contains('add-to-cart')) {
            const id = parseInt(e.target.getAttribute('data-id'));
            const name = e.target.getAttribute('data-name');
            const price = parseInt(e.target.getAttribute('data-price'));
            
            addToCart(id, name, price);
        }
        
        if (e.target.classList.contains('increase-qty') || 
            e.target.classList.contains('decrease-qty')) {
            
            const button = e.target;
            const id = parseInt(button.getAttribute('data-id'));
            const action = button.classList.contains('increase-qty') ? 'increase' : 'decrease';
            
            updateCartItem(id, action);
        }
        
        if (e.target.classList.contains('edit-product') || 
            e.target.parentElement.classList.contains('edit-product')) {
            const button = e.target.classList.contains('edit-product') ? e.target : e.target.parentElement;
            const id = parseInt(button.getAttribute('data-id'));
            editProduct(id);
        }
        
        if (e.target.classList.contains('delete-product') || 
            e.target.parentElement.classList.contains('delete-product')) {
            const button = e.target.classList.contains('delete-product') ? e.target : e.target.parentElement;
            const id = parseInt(button.getAttribute('data-id'));
            showConfirmModal(
                'Delete Product', 
                'Are you sure you want to delete this product? This action cannot be undone.',
                'deleteProduct',
                id
            );
        }
    });
    
    viewCartBtn.addEventListener('click', () => {
        cartModal.classList.remove('hidden');
        renderCart();
    });
    
    document.getElementById('close-cart-btn').addEventListener('click', () => {
        cartModal.classList.add('hidden');
    });
    
    cartModal.addEventListener('click', (e) => {
        if (e.target === cartModal) {
            cartModal.classList.add('hidden');
        }
    });
    
    proceedToPayBtn.addEventListener('click', () => {
        if (cart.length === 0) {
            showNotification('Cart is empty');
            return;
        }
        cartModal.classList.add('hidden');
        showPaymentOptions(); 
    });
    
    document.getElementById('cancel-payment-btn').addEventListener('click', () => {
        paymentModal.classList.add('hidden');
    });
    
    document.getElementById('close-payment-btn').addEventListener('click', () => {
        paymentModal.classList.add('hidden');
    });
    
    document.getElementById('confirm-payment-btn').addEventListener('click', () => {
        processPayment();
    });
    
    document.getElementById('close-receipt-btn').addEventListener('click', () => {
        receiptModal.classList.add('hidden');
    });
    
    document.getElementById('skip-receipt-btn').addEventListener('click', () => {
        receiptModal.classList.add('hidden');
        completeSale();
    });
    
    document.getElementById('download-receipt-btn').addEventListener('click', () => {
        generateReceiptPDF(currentSale);
        receiptModal.classList.add('hidden');
        completeSale();
    });
    
    productSearch.addEventListener('input', () => {
        const searchTerm = productSearch.value.trim();
        const category = getActiveCategory();
        
        if (searchTerm.length > 0) {
            const found = products.filter(product => 
                product.name.toLowerCase().includes(searchTerm.toLowerCase()) &&
                (category === 'All' || product.category === category)
            );
            
            if (found.length === 0) {
                showProductNotFound(`No products found for "${searchTerm}"`);
            } else {
                renderProducts(searchTerm, category);
            }
        } else {
            renderProducts('', category);
        }
    });
    
    categoryChips.forEach(chip => {
        chip.addEventListener('click', () => {
            categoryChips.forEach(c => {
                c.classList.remove('bg-primary', 'text-white');
                c.classList.add('bg-gray-200', 'text-gray-700');
            });
            
            chip.classList.remove('bg-gray-200', 'text-gray-700');
            chip.classList.add('bg-primary', 'text-white');
            
            renderProducts(productSearch.value, chip.getAttribute('data-category'));
        });
    });
    
    document.getElementById('add-product-btn').addEventListener('click', () => {
        showProductModal('add');
    });
    
    document.getElementById('cancel-product-btn').addEventListener('click', () => {
        productModal.classList.add('hidden');
    });
    
    document.getElementById('close-product-modal').addEventListener('click', () => {
        productModal.classList.add('hidden');
    });
    
    document.getElementById('save-product-btn').addEventListener('click', () => {
        saveProduct();
    });
    
    document.getElementById('cancel-confirm-btn').addEventListener('click', () => {
        confirmModal.classList.add('hidden');
    });
    
    document.getElementById('proceed-confirm-btn').addEventListener('click', () => {
        confirmModal.classList.add('hidden');
        if (currentAction === 'deleteProduct') {
            deleteProduct(currentActionData);
        } else if (currentAction === 'clearData') {
            clearAllData();
        }
    });
    
    document.getElementById('save-settings-btn').addEventListener('click', () => {
        showNotification('Settings saved successfully');
    });
    
    document.getElementById('export-data-btn').addEventListener('click', () => {
        exportData();
    });
    
    document.getElementById('import-data-btn').addEventListener('click', () => {
        importData();
    });
    
    document.getElementById('clear-data-btn').addEventListener('click', () => {
        showConfirmModal(
            'Clear All Data', 
            'Are you sure you want to clear all data? This will delete all products and sales records permanently.',
            'clearData'
        );
    });
    
    downloadMonthlyReportBtn.addEventListener('click', () => {
        generateMonthlyReportPDF();
    });
}

// Get active category
function getActiveCategory() {
    const activeChip = Array.from(categoryChips).find(chip => 
        chip.classList.contains('bg-primary')
    );
    return activeChip ? activeChip.getAttribute('data-category') : 'All';
}

// Cart functions
function addToCart(id, name, price) {
    const existingItem = cart.find(item => item.id === id);
    
    if (existingItem) {
        existingItem.quantity += 1;
    } else {
        cart.push({
            id,
            name,
            price,
            quantity: 1
        });
    }
    
    renderProducts(productSearch.value, getActiveCategory());
    showNotification(`${name} added to cart`);
}

function updateCartItem(id, action) {
    const itemIndex = cart.findIndex(item => item.id === id);
    
    if (itemIndex !== -1) {
        switch(action) {
            case 'increase':
                cart[itemIndex].quantity += 1;
                break;
            case 'decrease':
                if (cart[itemIndex].quantity > 1) {
                    cart[itemIndex].quantity -= 1;
                } else {
                    cart.splice(itemIndex, 1);
                }
                break;
        }
        
        renderProducts(productSearch.value, getActiveCategory());
        renderCart();
    }
}

// Product management functions
function showProductModal(mode, productId = null) {
    currentProductId = productId;
    
    if (mode === 'add') {
        productModalTitle.textContent = 'Add New Product';
        productNameInput.value = '';
        productCategoryInput.value = 'Bowls';
        productPriceInput.value = '';
        productStockInput.value = '';
    } else {
        productModalTitle.textContent = 'Edit Product';
        const product = products.find(p => p.id === productId);
        if (product) {
            productNameInput.value = product.name;
            productCategoryInput.value = product.category;
            productPriceInput.value = product.price;
            productStockInput.value = product.stock;
        }
    }
    
    productModal.classList.remove('hidden');
}

function editProduct(id) {
    showProductModal('edit', id);
}

function saveProduct() {
    const name = productNameInput.value.trim();
    const category = productCategoryInput.value;
    const price = parseFloat(productPriceInput.value) || 0;
    const stock = parseInt(productStockInput.value) || 0;
    
    if (!name) {
        showNotification('Please enter a product name');
        return;
    }
    
    if (currentProductId) {
        // Update existing product
        const index = products.findIndex(p => p.id === currentProductId);
        if (index !== -1) {
            products[index] = {
                ...products[index],
                name,
                category,
                price,
                stock
            };
            
            // Update in IndexedDB
            updateProductInDB(products[index])
                .then(() => {
                    showNotification('Product updated successfully');
                    renderProductsTable();
                    renderProducts(productSearch.value, getActiveCategory());
                    productModal.classList.add('hidden');
                })
                .catch(error => {
                    console.error('Error updating product:', error);
                    showNotification('Failed to update product');
                });
        }
    } else {
        // Add new product
        const newProduct = {
            name,
            category,
            price,
            stock
        };
        
        addProductToDB(newProduct)
            .then(id => {
                newProduct.id = id;
                products.push(newProduct);
                showNotification('Product added successfully');
                renderProductsTable();
                renderProducts(productSearch.value, getActiveCategory());
                productModal.classList.add('hidden');
            })
            .catch(error => {
                console.error('Error adding product:', error);
                showNotification('Failed to add product');
            });
    }
}

function deleteProduct(id) {
    deleteProductFromDB(id)
        .then(() => {
            products = products.filter(product => product.id !== id);
            renderProductsTable();
            renderProducts(productSearch.value, getActiveCategory());
            showNotification('Product deleted successfully');
        })
        .catch(error => {
            console.error('Error deleting product:', error);
            showNotification('Failed to delete product');
        });
}

// IndexedDB operations
function addProductToDB(product) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject('Database not initialized');
            return;
        }
        
        const transaction = db.transaction(PRODUCTS_STORE, 'readwrite');
        const store = transaction.objectStore(PRODUCTS_STORE);
        const request = store.add(product);
        
        request.onerror = (event) => {
            reject('Failed to add product');
        };
        
        request.onsuccess = (event) => {
            resolve(event.target.result);
        };
    });
}

function updateProductInDB(product) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject('Database not initialized');
            return;
        }
        
        const transaction = db.transaction(PRODUCTS_STORE, 'readwrite');
        const store = transaction.objectStore(PRODUCTS_STORE);
        const request = store.put(product);
        
        request.onerror = (event) => {
            reject('Failed to update product');
        };
        
        request.onsuccess = (event) => {
            resolve();
        };
    });
}

function deleteProductFromDB(id) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject('Database not initialized');
            return;
        }
        
        const transaction = db.transaction(PRODUCTS_STORE, 'readwrite');
        const store = transaction.objectStore(PRODUCTS_STORE);
        const request = store.delete(id);
        
        request.onerror = (event) => {
            reject('Failed to delete product');
        };
        
        request.onsuccess = (event) => {
            resolve();
        };
    });
}

// Payment functions
function showPaymentModal(method) {
    paymentModal.classList.remove('hidden');
    paymentContent.innerHTML = '';
    
    const subtotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    
    if (method === 'cash') {
        paymentMethodTitle.textContent = 'Cash Payment';
        
        paymentContent.innerHTML = `
            <div class="mb-4">
                <div class="bg-gray-50 p-3 rounded-lg mb-3">
                    <p class="text-center text-lg font-bold">Total Amount: ₹${subtotal}</p>
                </div>
                
                <label class="block text-sm font-medium text-gray-700 mb-1">Amount Received (₹)</label>
                <input type="number" id="amount-received" 
                    class="w-full p-3 border border-gray-300 rounded-lg text-lg" 
                    min="${subtotal}" 
                    value="${subtotal}" 
                    step="1"
                    autofocus>
            </div>
            <div class="bg-gray-100 p-3 rounded-lg">
                <p class="text-sm text-gray-600">Total: <span class="font-bold">₹${subtotal}</span></p>
                <p class="text-sm text-gray-600 mt-2">Change: <span id="change-amount" class="font-bold">₹0</span></p>
            </div>
            <div class="mt-3 p-2 bg-yellow-50 border border-yellow-200 rounded text-sm text-yellow-700">
                <i class="fas fa-exclamation-circle mr-1"></i> Enter the amount received from customer
            </div>
        `;
        
        const amountReceivedInput = document.getElementById('amount-received');
        
        function calculateChange() {
            const received = parseFloat(amountReceivedInput.value) || 0;
            const change = received - subtotal;
            document.getElementById('change-amount').textContent = 
                `₹${change >= 0 ? change.toFixed(2) : '0'}`;
            
            if (received < subtotal) {
                amountReceivedInput.classList.remove('border-green-500');
                amountReceivedInput.classList.add('border-red-500');
            } else {
                amountReceivedInput.classList.remove('border-red-500');
                amountReceivedInput.classList.add('border-green-500');
            }
        }
        
        amountReceivedInput.addEventListener('input', calculateChange);
        amountReceivedInput.addEventListener('change', calculateChange);
        
        setTimeout(calculateChange, 100);
        
    } else {
        // UPI Payment with amount received field
        paymentMethodTitle.textContent = 'Online Payment (UPI)';
        
        paymentContent.innerHTML = `
            <div class="mb-4">
                <div class="bg-gray-50 p-3 rounded-lg mb-4">
                    <p class="text-center text-lg font-bold">Total Amount: ₹${subtotal}</p>
                </div>
                
                <div class="mb-4">
                    <label class="block text-sm font-medium text-gray-700 mb-1">Amount Received via UPI (₹)</label>
                    <input type="number" id="upi-amount-received" 
                        class="w-full p-3 border border-gray-300 rounded-lg text-lg" 
                        min="${subtotal}" 
                        value="${subtotal}" 
                        step="1"
                        autofocus>
                </div>
                
                <p class="text-sm text-gray-600 mb-3">Scan the QR code or click the button below to pay:</p>
                
                <div class="flex justify-center mb-4">
                    <div class="border-2 border-gray-300 p-2 rounded-lg">
                        <img src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=upi://pay?pa=handmadeholics@upi&am=${subtotal}&tn=HandmadeHolics" 
                            alt="UPI QR Code" 
                            class="w-48 h-48">
                    </div>
                </div>
                
                <div class="text-center mb-4">
                    <p class="text-sm text-gray-600">UPI ID: <span class="font-bold">handmadeholics@upi</span></p>
                </div>
                
                <button class="w-full bg-green-600 text-white py-3 rounded-lg mb-4 flex items-center justify-center" id="open-upi-btn">
                    <i class="fas fa-external-link-alt mr-2"></i> Open UPI App
                </button>
                
                <div class="mt-4">
                    <label class="block text-sm font-medium text-gray-700 mb-1">Transaction ID / Reference Number</label>
                    <input type="text" id="payment-ref" 
                        class="w-full p-3 border border-gray-300 rounded-lg" 
                        placeholder="Enter transaction reference"
                        required
                        autocomplete="off">
                    <p class="text-xs text-gray-500 mt-1">Enter the UPI transaction reference number</p>
                </div>
                
                <div class="mt-4 bg-gray-100 p-3 rounded-lg">
                    <p class="text-sm text-gray-600">Total Due: <span class="font-bold">₹${subtotal}</span></p>
                    <p class="text-sm text-gray-600 mt-2">Change/Due: <span id="upi-change-amount" class="font-bold">₹0</span></p>
                    <p id="upi-payment-status" class="text-xs mt-2"></p>
                </div>
            </div>
        `;
        
        const upiAmountInput = document.getElementById('upi-amount-received');
        
        function calculateUPIChange() {
            const received = parseFloat(upiAmountInput.value) || 0;
            const change = received - subtotal;
            const changeElement = document.getElementById('upi-change-amount');
            const statusElement = document.getElementById('upi-payment-status');
            
            // if (change === 0) {
            //     changeElement.textContent = '₹0 (Exact amount)';
            //     changeElement.className = 'font-bold text-green-600';
            //     statusElement.textContent = 'Payment amount matches total. Ready to proceed.';
            //     statusElement.className = 'text-green-600';
            // } else if (change > 0) {
            //     changeElement.textContent = `₹${change.toFixed(2)} (Change to give)`;
            //     changeElement.className = 'font-bold text-blue-600';
            //     statusElement.textContent = 'Customer paid extra. Change needs to be given.';
            //     statusElement.className = 'text-blue-600';
            // } else {
            //     changeElement.textContent = `₹${Math.abs(change).toFixed(2)} (Amount due)`;
            //     changeElement.className = 'font-bold text-red-600';
            //     statusElement.textContent = 'Insufficient payment. Customer needs to pay more.';
            //     statusElement.className = 'text-red-600';
            // }
            
            // Update QR code amount
            if (received > 0 && received !== subtotal) {
                const qrImg = paymentContent.querySelector('img');
                if (qrImg) {
                    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=upi://pay?pa=handmadeholics@upi&am=${received}&tn=HandmadeHolics`;
                }
            }
        }
        
        upiAmountInput.addEventListener('input', calculateUPIChange);
        upiAmountInput.addEventListener('change', calculateUPIChange);
        
        document.getElementById('open-upi-btn').addEventListener('click', () => {
            showNotification('Opening UPI app...');
            document.getElementById('payment-ref').focus();
        });
        
        setTimeout(calculateUPIChange, 100);
    }
}

function processPayment() {
    const method = paymentMethodTitle.textContent.includes('Cash') ? 'cash' : 'online';
    const subtotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    let amountReceived = 0;
    let change = 0;
    
    if (method === 'cash') {
        const amountReceivedInput = document.getElementById('amount-received');
        if (!amountReceivedInput) {
            showNotification('Payment amount not found');
            return;
        }
        
        amountReceived = parseFloat(amountReceivedInput.value) || 0;
        change = amountReceived - subtotal;
        
        // Validate cash payment
        // if (amountReceived < subtotal) {
        //     showNotification(`Insufficient payment! Received ₹${amountReceived}, required ₹${subtotal}. Need ₹${(subtotal - amountReceived).toFixed(2)} more.`);
        //     return;
        // }
        
    } else {
        // UPI payment
        const upiAmountInput = document.getElementById('upi-amount-received');
        const paymentRefInput = document.getElementById('payment-ref');
        
        if (!upiAmountInput || !paymentRefInput) {
            showNotification('Payment details not found');
            return;
        }
        
        amountReceived = parseFloat(upiAmountInput.value) || 0;
        const paymentRef = paymentRefInput.value.trim();
        change = amountReceived - subtotal;
        
        // Validate UPI payment
        // if (!paymentRef) {
        //     showNotification('Please enter transaction reference');
        //     return;
        // }
        
        // if (amountReceived < subtotal) {
        //     showNotification(`Insufficient UPI payment! Received ₹${amountReceived}, required ₹${subtotal}. Need ₹${(subtotal - amountReceived).toFixed(2)} more.`);
        //     return;
        // }
    }
    
    // Record the sale
    const today = new Date().toISOString().split('T')[0];
    currentSale = {
        id: sales.length > 0 ? Math.max(...sales.map(s => s.id)) + 1 : 1,
        date: today,
        items: cart.map(item => ({
            productId: item.id,
            name: item.name,
            price: item.price,
            quantity: item.quantity
        })),
        total: subtotal,
        paymentMethod: method,
        amountReceived: amountReceived,
        change: change > 0 ? change : 0,
        customerPhone: customerPhone ? customerPhone.value : '',
        timestamp: new Date().toISOString()
    };
    
    // Add transaction reference for UPI payments
    if (method === 'online') {
        const paymentRefInput = document.getElementById('payment-ref');
        currentSale.paymentReference = paymentRefInput.value.trim();
    }
    
    sales.push(currentSale);
    saveSales();
    
    // Update stock in IndexedDB
    const updatePromises = cart.map(item => {
        const product = products.find(p => p.id === item.id);
        if (product) {
            product.stock -= item.quantity;
            if (product.stock < 0) product.stock = 0;
            return updateProductInDB(product);
        }
        return Promise.resolve();
    });
    
    Promise.all(updatePromises)
        .then(() => {
            // Close payment modal
            paymentModal.classList.add('hidden');
            
            // Show success message
            if (change > 0) {
                showNotification(`Payment successful! ₹${change.toFixed(2)} change to be given.`);
            } else if (change === 0) {
                showNotification('Payment successful! Exact amount received.');
            }
            
            // Show receipt options
            receiptModal.classList.remove('hidden');
            
            // Update products display
            renderProducts(productSearch.value, getActiveCategory());
            renderProductsTable();
        })
        .catch(error => {
            console.error('Error updating product stock:', error);
            showNotification('Error processing payment');
        });
}

function completeSale() {
    showNotification('Payment processed successfully');
    
    cart = [];
    renderProducts(productSearch.value, getActiveCategory());
    
    if (customerPhone) {
        customerPhone.value = '';
    }
    
    updateSalesSummary();
    navButtons[0].click();
}

function showPaymentOptions() {
    if (cart.length === 0) {
        showNotification('Cart is empty');
        return;
    }
    
    paymentContent.innerHTML = '';
    paymentMethodTitle.textContent = 'Select Payment Method';
    
    const subtotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    
    paymentContent.innerHTML = `
        <div class="space-y-3">
            <div class="bg-gray-50 p-4 rounded-lg mb-4">
                <p class="text-center text-lg font-bold">Total Amount: ₹${subtotal}</p>
            </div>
            
            <button class="w-full bg-blue-600 text-white py-3 rounded-lg flex items-center justify-center" id="cash-payment-btn">
                <i class="fas fa-money-bill-wave mr-2"></i> Cash Payment
            </button>
            
            <button class="w-full bg-green-600 text-white py-3 rounded-lg flex items-center justify-center" id="online-payment-btn">
                <i class="fas fa-qrcode mr-2"></i> Online Payment (UPI)
            </button>
        </div>
    `;
    
    paymentModal.classList.remove('hidden');
    
    setTimeout(() => {
        document.getElementById('cash-payment-btn').addEventListener('click', () => {
            showPaymentModal('cash');
        });
        
        document.getElementById('online-payment-btn').addEventListener('click', () => {
            showPaymentModal('online');
        });
    }, 100);
}

// Data management functions
function exportData() {
    const data = {
        products,
        sales,
        version: "1.0.0",
        exportedAt: new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `handmade-holics-export-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    
    showNotification('Data exported successfully');
}

function importData() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    
    input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target.result);
                
                if (!data.products || !data.sales) {
                    throw new Error('Invalid data format');
                }
                
                showConfirmModal(
                    'Import Data', 
                    `This will import ${data.products.length} products and ${data.sales.length} sales records. Existing data will be replaced. Continue?`,
                    'confirmImport',
                    data
                );
            } catch (error) {
                console.error('Error importing data:', error);
                showNotification('Failed to import data. Invalid file format.');
            }
        };
        reader.onerror = () => {
            showNotification('Error reading file');
        };
        reader.readAsText(file);
    };
    
    input.click();
}

function clearAllData() {
    // Clear products from IndexedDB
    const transaction = db.transaction([PRODUCTS_STORE, SALES_STORE], 'readwrite');
    const productsStore = transaction.objectStore(PRODUCTS_STORE);
    const salesStore = transaction.objectStore(SALES_STORE);
    
    productsStore.clear();
    salesStore.clear();
    
    transaction.oncomplete = () => {
        // Clear local data
        products = [];
        sales = [];
        cart = [];
        
        // Clear localStorage
        localStorage.removeItem('sales');
        
        // Reload from manifest
        loadProducts()
            .then(() => {
                renderProducts();
                renderProductsTable();
                updateSalesSummary();
                showNotification('All data cleared successfully');
            })
            .catch(error => {
                console.error('Error reloading products:', error);
                showNotification('Data cleared but error reloading products');
            });
    };
    
    transaction.onerror = () => {
        showNotification('Failed to clear data');
    };
}

function confirmImport(data) {
    // Save products to IndexedDB
    saveAllProducts(data.products)
        .then(() => {
            // Update local products
            products = data.products;
            
            // Update sales
            sales = data.sales;
            saveSales();
            
            // Update UI
            renderProducts();
            renderProductsTable();
            updateSalesSummary();
            
            showNotification('Data imported successfully');
        })
        .catch(error => {
            console.error('Error importing data:', error);
            showNotification('Failed to import data');
        });
}

// Confirmation modal
function showConfirmModal(title, message, action, data) {
    confirmModalTitle.textContent = title;
    confirmModalMessage.textContent = message;
    currentAction = action;
    currentActionData = data;
    confirmModal.classList.remove('hidden');
}

// Helper functions
function showNotification(message) {
    const notification = document.createElement('div');
    notification.className = 'fixed top-4 right-4 bg-green-500 text-white px-4 py-2 rounded-lg shadow-lg z-50 animate-fade-in-out';
    notification.textContent = message;
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.classList.add('opacity-0', 'transition-opacity', 'duration-300');
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

function showProductNotFound(message = 'Product not found') {
    productList.innerHTML = '';
    
    const notFoundDiv = document.createElement('div');
    notFoundDiv.className = 'col-span-full flex flex-col items-center justify-center py-12';
    notFoundDiv.innerHTML = `
        <div class="w-20 h-20 rounded-full bg-gray-100 flex items-center justify-center mb-4">
            <i class="fas fa-search text-gray-400 text-2xl"></i>
        </div>
        <h3 class="text-lg font-medium text-gray-700 mb-2">${message}</h3>
        <p class="text-gray-500 text-center mb-4">
            Try adjusting your search or filter to find what you're looking for.
        </p>
        <div class="flex space-x-3">
            <button id="clear-filters-btn" class="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition">
                Clear Filters
            </button>
            <button id="show-all-btn" class="bg-primary text-white px-4 py-2 rounded-lg hover:bg-blue-600 transition">
                Show All Products
            </button>
        </div>
    `;
    
    productList.appendChild(notFoundDiv);
    
    setTimeout(() => {
        const clearFiltersBtn = document.getElementById('clear-filters-btn');
        const showAllBtn = document.getElementById('show-all-btn');
        
        if (clearFiltersBtn) {
            clearFiltersBtn.addEventListener('click', () => {
                productSearch.value = '';
                categoryChips.forEach(chip => {
                    if (chip.getAttribute('data-category') === 'All') {
                        chip.click();
                    }
                });
                renderProducts('');
                showNotification('Filters cleared');
            });
        }
        
        if (showAllBtn) {
            showAllBtn.addEventListener('click', () => {
                productSearch.value = '';
                categoryChips.forEach(chip => {
                    if (chip.getAttribute('data-category') === 'All') {
                        chip.click();
                    }
                });
                renderProducts('');
                showNotification('Showing all products');
            });
        }
    }, 100);
}

// Initialize the app
document.addEventListener('DOMContentLoaded', initApp);