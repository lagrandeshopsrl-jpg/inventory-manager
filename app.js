const STORAGE_PRODUCTS_KEY = 'products';
const STORAGE_PRODUCTS_PACKED_KEY = 'productsPackedV2';
const STORAGE_IMPORTS_KEY = 'importSessions';
const STORAGE_SALES_KEY = 'salesRecords';
const STORAGE_SALE_CART_KEY = 'saleCart';
const STORAGE_SALE_CART_ORDER_KEY = 'saleCartOrder';
const SALES_HIDE_BUY_PRICE_KEY = 'inventory_sales_hide_buy_price';
const LAST_MODIFIED_KEY = 'inventory_lastModified';
const DROPBOX_TOKEN_KEY = 'inventory_dropbox_token';
const DROPBOX_TOKEN_EXPIRES_KEY = 'inventory_dropbox_token_expires_at';
const DROPBOX_APP_KEY_KEY = 'inventory_dropbox_app_key';
const DROPBOX_REFRESH_TOKEN_KEY = 'inventory_dropbox_refresh_token';
const DROPBOX_PATH_KEY = 'inventory_dropbox_path';
const DROPBOX_BACKUP_FOLDER_KEY = 'inventory_dropbox_backup_folder';
const DROPBOX_LAST_SYNCED_SERVER_KEY = 'inventory_dropbox_last_synced_server_modified';
const DROPBOX_LAST_SYNCED_LOCAL_KEY = 'inventory_dropbox_last_synced_local_modified';
const DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY = 'inventory_dropbox_last_successful_sync_at';
const DROPBOX_LOCAL_DIRTY_KEY = 'inventory_dropbox_local_dirty';
const DROPBOX_LAST_SYNCED_REV_KEY = 'inventory_dropbox_last_synced_rev';
const DROPBOX_BASE_SNAPSHOT_KEY = 'inventory_dropbox_base_snapshot';
const DROPBOX_LAST_BACKUP_AT_KEY = 'inventory_dropbox_last_backup_at';
const DROPBOX_LAST_BACKUP_PRUNE_AT_KEY = 'inventory_dropbox_last_backup_prune_at';
const CATEGORIZER_API_KEY_KEY = 'inventory_categorizer_api_key';
const BARCODE_CAMERA_DEVICE_KEY = 'inventory_barcode_camera_device_id';
const SYNC_FIX_VERSION_KEY = 'inventory_sync_fix_version';
const DROPBOX_OAUTH_STATE_KEY = 'inventory_dropbox_oauth_state';
const DROPBOX_OAUTH_VERIFIER_KEY = 'inventory_dropbox_oauth_verifier';
const DROPBOX_OAUTH_REDIRECT_KEY = 'inventory_dropbox_oauth_redirect';
const DEFAULT_DROPBOX_PATH = '/inventory_manager_snapshot.json';
const DEFAULT_DROPBOX_BACKUP_FOLDER = '/inventory_manager_backups';
const DROPBOX_AUTO_SYNC_INTERVAL_MS = 60 * 60 * 1000;
const DROPBOX_INLINE_RETRIES = 3;
const DROPBOX_INLINE_MAX_WAIT_MS = 30000;
// Nuovi tentativi in background dopo un errore: 30 s, 1, 2, 5, 10 minuti (poi ogni 10).
const DROPBOX_BACKGROUND_RETRY_STEPS_MS = [30000, 60000, 120000, 300000, 600000];
// Le modifiche ravvicinate (es. piu import di seguito) diventano un solo upload.
const DROPBOX_PUSH_DEBOUNCE_MS = 5000;
const DROPBOX_PUSH_MAX_WAIT_MS = 30000;
// Il backup orario e una copia fatta da Dropbox, qualche minuto dopo l'upload.
const DROPBOX_BACKUP_DELAY_MS = 3 * 60 * 1000;
const DROPBOX_PRUNE_DELAY_MS = 2 * 60 * 1000;
// Backup: uno ogni ora al massimo; si tengono tutti quelli degli ultimi 2 giorni,
// uno al giorno per 60 giorni e uno al mese oltre. Gli ultimi 10 non vengono mai cancellati.
const DROPBOX_BACKUP_INTERVAL_MS = 60 * 60 * 1000;
const DROPBOX_BACKUP_KEEP_ALL_DAYS = 2;
const DROPBOX_BACKUP_KEEP_DAILY_DAYS = 60;
const DROPBOX_BACKUP_ALWAYS_KEEP = 10;
const IMPORT_HISTORY_RETENTION_DAYS = 30;
const IMPORT_HISTORY_MAX_SESSIONS = 100;
const IMPORT_HISTORY_MAX_BYTES = 1024 * 1024;
const itemsPerPage = 100;
const importSessionPageSize = 200;
const folderDetailPageSize = 100;
const chatGPTCategoryBatchSize = 80;
const chatGPTCategoryEndpoint = '/api/categorize-products';

let products = normalizeProductList(readProductsStorage());
let importSessions = normalizeImportSessions(readJson(STORAGE_IMPORTS_KEY, []));
let salesRecords = normalizeSalesRecords(readJson(STORAGE_SALES_KEY, []));
let saleCart = normalizeSaleCart(readJson(STORAGE_SALE_CART_KEY, {}));
let saleCartOrder = normalizeSaleCartOrder(readJson(STORAGE_SALE_CART_ORDER_KEY, []), saleCart);
let currentPage = 1;
let allSelected = false;
let editingIndex = null;
let editingBarcode = '';
let localChangeSeq = 0;
let currentView = 'products';
let openSupplierFolderName = '';
let openCategoryFolderName = '';
let cloudLoading = false;
let cloudStatusMessageText = '';
let dropboxAutoSyncTimer = 0;
let dropboxLastAutoSyncAt = 0;
let dropboxNetworkRetryTimer = 0;
let __barcodeLastValue = '';
let dropboxFolderPickerPath = '';
let dropboxFolderPickerLoading = false;
let dropboxFolderPickerReady = false;
let dropboxFolderPickerRequest = 0;
let dropboxConnectionState = 'unverified';
let importSessionPages = {};
let openImportSessionIds = new Set();
let currentSaleBarcode = '';
let saleCartAllSelected = false;
let salesStatsAllSelected = false;
let openSalesSupplierKey = '';
let productBarcodeIndexCache = null;
let saleScannerSearchTimer = 0;
let quickScanTimer = 0;
let barcodeCameraControls = null;
let barcodeCameraStream = null;
let barcodeCameraAnimation = 0;
let barcodeCameraDetector = null;
let barcodeCameraFound = false;
let barcodeCameraReader = null;
let buyPriceTrendPopover = null;
let autoSellPriceUpdating = false;
let folderDetailPages = {};

function readJson(key, fallback){
  try{
    const raw = inventoryStorage.getItem(key);
    if(!raw) return fallback;
    return JSON.parse(raw);
  }catch(e){
    console.error('Storage non leggibile:', key, e);
    return fallback;
  }
}

function textValue(value){
  if(value === undefined || value === null) return '';
  return String(value).trim();
}

function uniqueRecordId(prefix){
  return prefix + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
}

function wait(ms){
  return new Promise(resolve => setTimeout(resolve, ms));
}

function packStorageField(value){
  return textValue(value)
    .replace(/\\/g, '\\\\')
    .replace(/\t/g, '\\t')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
}

function unpackStorageLine(line){
  const fields = [];
  let value = '';
  for(let i = 0; i < String(line).length; i++){
    const ch = line[i];
    if(ch === '\t'){
      fields.push(value);
      value = '';
      continue;
    }
    if(ch === '\\' && i + 1 < line.length){
      const next = line[++i];
      if(next === 't') value += '\t';
      else if(next === 'n') value += '\n';
      else if(next === 'r') value += '\r';
      else value += next;
      continue;
    }
    value += ch;
  }
  fields.push(value);
  return fields;
}

function shortCategorySource(source){
  const normalized = normalizeCategorySource(source);
  if(normalized === 'chatgpt') return 'g';
  if(normalized === 'app') return 'a';
  if(normalized === 'manual') return 'm';
  return '';
}

function packProductsStorage(list){
  return normalizeProductList(list).map(product => [
    product.barcode,
    product.name,
    product.supplier,
    product.category,
    product.buyPrice,
    product.sellPrice,
    product.quantity,
    product.priceLocked ? '1' : '',
    product.buyPriceTrend,
    product.buyPricePrevious,
    product.buyPriceChange,
    product.buyPriceChangedAt,
    shortCategorySource(product.categorySource)
  ].map(packStorageField).join('\t')).join('\n');
}

function unpackProductsStorage(raw){
  const text = textValue(raw);
  if(!text) return [];
  return text.split('\n').filter(Boolean).map(line => {
    const cells = unpackStorageLine(line);
    return canonicalProduct({
      barcode: cells[0],
      name: cells[1],
      supplier: cells[2],
      category: cells[3],
      buyPrice: cells[4],
      sellPrice: cells[5],
      quantity: cells[6],
      priceLocked: cells[7] === '1',
      buyPriceTrend: cells[8],
      buyPricePrevious: cells[9],
      buyPriceChange: cells[10],
      buyPriceChangedAt: cells[11],
      categorySource: normalizeCategorySource(cells[12])
    });
  });
}

function readProductsStorage(){
  try{
    const packed = inventoryStorage.getItem(STORAGE_PRODUCTS_PACKED_KEY);
    if(packed) return unpackProductsStorage(packed);
  }catch(error){
    console.error('Storage prodotti compatto non leggibile', error);
  }
  return readJson(STORAGE_PRODUCTS_KEY, []);
}

function randomOAuthString(length = 64){
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => chars[byte % chars.length]).join('');
}

function base64UrlFromBytes(bytes){
  let binary = '';
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function sha256Base64Url(value){
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return base64UrlFromBytes(new Uint8Array(digest));
}

function getOAuthRedirectUri(){
  return window.location.href.split('#')[0].split('?')[0];
}

function updateDropboxRedirectHint(){
  const el = document.getElementById('dropboxRedirectUriText');
  if(!el) return;
  el.innerText = location.protocol === 'file:'
    ? 'Apri l\'app dal sito o da localhost'
    : getOAuthRedirectUri();
}

async function copyDropboxRedirectUri(){
  if(location.protocol === 'file:'){
    alert('Apri l\'app dal sito pubblicato o da localhost, poi copia l\'URI da questa riga.');
    return;
  }
  const uri = getOAuthRedirectUri();
  try{
    await navigator.clipboard.writeText(uri);
    setCloudStatus('☁ URI Dropbox copiato', 'ok');
  }catch(error){
    prompt('Copia questo URI nella console Dropbox:', uri);
  }
}

function valueOf(p, keys){
  for(const k of keys){
    if(p && p[k] !== undefined && p[k] !== null && p[k] !== '') return p[k];
  }
  return '';
}

function getBarcode(p){ return Array.isArray(p) ? textValue(p[0]) : textValue(valueOf(p, ['barcode','Barcode','codice','Codice','EAN','条码','b'])); }
function getName(p){ return Array.isArray(p) ? textValue(p[1]) : textValue(valueOf(p, ['name','prodotto','Prodotto','Nome','Product','商品','n'])); }
function getSupplier(p){ return Array.isArray(p) ? textValue(p[2]) : textValue(valueOf(p, ['supplier','fornitore','Fornitore','Supplier','Nome Fornitore','供应商','s'])); }
function getCategory(p){ return Array.isArray(p) ? textValue(p[3]) : textValue(valueOf(p, ['category','categoria','Categoria','Category','类别','c'])); }
function normalizeCategorySource(value){
  const text = textValue(value).toLowerCase().replace(/^cs:/, '');
  if(['g','chatgpt','openai','ai'].includes(text)) return 'chatgpt';
  if(['a','app','auto','automatico'].includes(text)) return 'app';
  if(['m','manual','manuale'].includes(text)) return 'manual';
  return '';
}
function getCategorySource(p){
  if(Array.isArray(p)){
    for(let i = 8; i < p.length; i++){
      const item = p[i];
      if(typeof item === 'string' && item.toLowerCase().startsWith('cs:')) return normalizeCategorySource(item);
      if(item && typeof item === 'object') return normalizeCategorySource(item.categorySource || item.categoriaFonte || item.sourceCategoria);
    }
    return '';
  }
  return normalizeCategorySource(valueOf(p, ['categorySource','categoriaFonte','sourceCategoria','origineCategoria','CategorySource']));
}
function categorySourceToken(source){
  const normalized = normalizeCategorySource(source);
  if(normalized === 'chatgpt') return 'cs:g';
  if(normalized === 'app') return 'cs:a';
  if(normalized === 'manual') return 'cs:m';
  return '';
}
function getBuy(p){ return Array.isArray(p) ? textValue(p[4]) : textValue(valueOf(p, ['buyPrice','buy_price','acquisto','Acquisto','Prezzo Acquisto','BuyPrice','进价','a'])); }
function getSell(p){ return Array.isArray(p) ? textValue(p[5]) : textValue(valueOf(p, ['sellPrice','sell_price','vendita','Vendita','Prezzo Vendita','SellPrice','售价','v'])); }
function getQuantity(p){ return Array.isArray(p) ? textValue(p[6]) : textValue(valueOf(p, ['quantity','quantita','quantità','Quantita','Quantità','qta','Qta','qty','Qty','stock','Stock','Giacenza','giacenza','数量','库存','q'])); }
function boolValue(value){
  if(value === true || value === 1) return true;
  const text = textValue(value).toLowerCase();
  return ['1','true','si','sì','yes','y','locked','bloccato','blocca'].includes(text);
}
function getPriceLocked(p){ return Array.isArray(p) ? boolValue(p[7]) : boolValue(valueOf(p, ['priceLocked','prezzoBloccato','Prezzo Bloccato','locked','Locked','lucchetto','Lucchetto'])); }
function normalizeBuyPriceTrend(value){
  const text = textValue(value).toLowerCase();
  if(['up','su','aumentato','aumento','increase','increased','↑','▲'].includes(text)) return 'up';
  if(['down','giu','giù','abbassato','diminuito','decrease','decreased','↓','▼'].includes(text)) return 'down';
  return '';
}
function getBuyPriceTrend(p){
  return Array.isArray(p)
    ? normalizeBuyPriceTrend(p[8])
    : normalizeBuyPriceTrend(valueOf(p, ['buyPriceTrend','buy_price_trend','trendAcquisto','andamentoAcquisto','variazioneAcquisto','prezzoAcquistoTrend']));
}
function getBuyPricePrevious(p){
  return Array.isArray(p) ? textValue(p[9]) : textValue(valueOf(p, ['buyPricePrevious','previousBuyPrice','prezzoAcquistoPrecedente','acquistoPrecedente']));
}
function getBuyPriceChange(p){
  const stored = Array.isArray(p) ? textValue(p[10]) : textValue(valueOf(p, ['buyPriceChange','buy_price_change','differenzaAcquisto','variazioneAcquistoValore']));
  if(stored) return stored;
  const previous = salePriceNumber(getBuyPricePrevious(p));
  const current = salePriceNumber(getBuy(p));
  if(!getBuyPriceTrend(p) || previous <= 0 || current <= 0) return '';
  const diff = current - previous;
  return Math.abs(diff) < 0.0001 ? '' : diff.toFixed(2);
}
function getBuyPriceChangedAt(p){
  return Array.isArray(p) ? textValue(p[11]) : textValue(valueOf(p, ['buyPriceChangedAt','prezzoAcquistoData','dataVariazioneAcquisto','dataAcquistoCambiato']));
}

function canonicalProduct(p){
  const barcode = getBarcode(p);
  const name = getName(p);
  const supplier = getSupplier(p);
  const category = getCategory(p);
  const categorySource = getCategorySource(p);
  const buyPrice = getBuy(p);
  const sellPrice = getSell(p);
  const quantity = getQuantity(p);
  const priceLocked = getPriceLocked(p);
  const buyPriceTrend = getBuyPriceTrend(p);
  const buyPricePrevious = getBuyPricePrevious(p);
  const buyPriceChange = getBuyPriceChange(p);
  const buyPriceChangedAt = getBuyPriceChangedAt(p);
  return {
    barcode,
    name,
    supplier,
    category,
    categorySource,
    buyPrice,
    sellPrice,
    quantity,
    priceLocked,
    buyPriceTrend,
    buyPricePrevious,
    buyPriceChange,
    buyPriceChangedAt
  };
}

function normalizeProductList(list){
  return Array.isArray(list) ? list.map(canonicalProduct).filter(p => p.barcode || p.name) : [];
}

function compactProduct(p){
  const product = canonicalProduct(p);
  const row = [
    product.barcode,
    product.name,
    product.supplier,
    product.category,
    product.buyPrice,
    product.sellPrice,
    product.quantity,
    product.priceLocked ? 1 : 0
  ];
  const trend = getBuyPriceTrend(product);
  const previous = textValue(product.buyPricePrevious);
  const change = textValue(product.buyPriceChange);
  const changedAt = textValue(product.buyPriceChangedAt);
  const sourceToken = categorySourceToken(product.categorySource);
  if(trend){
    row.push(trend);
    row.push(previous);
    row.push(change);
    row.push(changedAt);
  }
  if(sourceToken) row.push(sourceToken);
  return row;
}

function compactProductList(list){
  return normalizeProductList(list).map(compactProduct);
}

function importSessionProduct(p){
  const product = canonicalProduct(p);
  return {
    barcode: product.barcode,
    name: product.name,
    supplier: product.supplier,
    category: product.category,
    categorySource: product.categorySource,
    buyPrice: product.buyPrice,
    sellPrice: product.sellPrice,
    quantity: product.quantity,
    priceLocked: product.priceLocked,
    buyPriceTrend: product.buyPriceTrend,
    buyPricePrevious: product.buyPricePrevious,
    buyPriceChange: product.buyPriceChange,
    buyPriceChangedAt: product.buyPriceChangedAt
  };
}

function sessionBarcodes(session){
  const fromBarcodes = Array.isArray(session?.barcodes) ? session.barcodes : (Array.isArray(session?.b) ? session.b : []);
  const fromProducts = Array.isArray(session?.products) ? session.products.map(p => p?.barcode || getBarcode(p)) : [];
  return Array.from(new Set([...fromBarcodes, ...fromProducts].map(textValue).filter(Boolean)));
}

function productByBarcode(barcode){
  const code = String(barcode);
  return products.find(p => String(getBarcode(p)) === code);
}

function displayProductForSession(session, barcode){
  const stored = Array.isArray(session?.products)
    ? session.products.find(p => String(p.barcode || getBarcode(p)) === String(barcode))
    : null;
  return importSessionProduct(productByBarcode(barcode) || stored || { barcode });
}

function normalizeImportSessions(list){
  if(!Array.isArray(list)) return [];
  return list.map((session, index) => {
    const sessionProducts = Array.isArray(session?.products) ? session.products.map(importSessionProduct) : [];
    const barcodes = sessionBarcodes({ ...session, products: sessionProducts });
    return {
      id: textValue(session?.id || session?.i || session?.session_id || `imp_${Date.now()}_${index}`),
      fileName: textValue(session?.fileName || session?.f || session?.file_name || 'Importazione'),
      time: textValue(session?.time || session?.t || session?.created_at || new Date().toISOString()),
      count: Number(session?.count || session?.c || session?.total || barcodes.length || sessionProducts.length) || 0,
      barcodes,
      docKey: textValue(session?.docKey || session?.k),
      products: sessionProducts.length <= importSessionPageSize ? sessionProducts : []
    };
  }).filter(session => session.id);
}

function compactImportSessions(list){
  return normalizeImportSessions(list).map(session => ({
    i: session.id,
    f: session.fileName,
    t: session.time,
    c: session.count || sessionBarcodes(session).length,
    b: sessionBarcodes(session),
    ...(session.docKey ? { k: session.docKey } : {})
  }));
}

function limitImportHistory(list, now = Date.now()){
  const cutoff = now - IMPORT_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const recent = normalizeImportSessions(list)
    .filter(session => Number.isFinite(Date.parse(session.time)) && Date.parse(session.time) >= cutoff)
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const retained = [];
  let bytes = 4;
  for(const session of recent){
    if(retained.length >= IMPORT_HISTORY_MAX_SESSIONS) break;
    const entry = { i: session.id, f: session.fileName, t: session.time, c: session.count, b: session.barcodes, k: session.docKey };
    const entryBytes = (JSON.stringify(entry).length + (retained.length ? 1 : 0)) * 2;
    // Retain complete barcode lists so history actions cannot operate on partial imports.
    if(bytes + entryBytes > IMPORT_HISTORY_MAX_BYTES) continue;
    bytes += entryBytes;
    session.products = [];
    retained.push(session);
  }
  return retained;
}

function trimImportHistory(){
  const before = importSessions;
  importSessions = limitImportHistory(importSessions);
  const remainingIds = new Set(importSessions.map(session => String(session.id)));
  before.forEach(session => {
    if(!remainingIds.has(String(session.id))) cleanupImportSessionState(session.id);
  });
  return before.length - importSessions.length;
}

function normalizeSaleItems(items){
  if(!Array.isArray(items)) return [];
  const totals = new Map();
  items.forEach(item => {
    const barcode = Array.isArray(item) ? textValue(item[0]) : textValue(item?.barcode || item?.b);
    const qty = Math.max(0, Number(Array.isArray(item) ? item[1] : (item?.qty || item?.q || 0)) || 0);
    const rawPrice = Array.isArray(item) ? item[2] : (item?.price ?? item?.p);
    const price = rawPrice === undefined || rawPrice === null || rawPrice === '' ? NaN : Number(rawPrice);
    if(!barcode || qty <= 0) return;
    const existing = totals.get(barcode);
    if(existing){
      existing.qty += qty;
      if(!Number.isFinite(existing.price) && Number.isFinite(price)) existing.price = price;
    }else{
      totals.set(barcode, { barcode, qty, price });
    }
  });
  // Il prezzo di vendita resta quello del momento della vendita.
  return Array.from(totals.values()).map(item => Number.isFinite(item.price) && item.price >= 0
    ? { barcode: item.barcode, qty: item.qty, price: Math.round(item.price * 100) / 100 }
    : { barcode: item.barcode, qty: item.qty });
}

function currentSellPriceForSale(barcode){
  const product = productForBarcode(barcode);
  const price = product ? salePriceNumber(getSell(product)) : 0;
  return price > 0 ? Math.round(price * 100) / 100 : undefined;
}

function saleItemWithPrice(item){
  const price = currentSellPriceForSale(item.barcode);
  return price === undefined ? { barcode: item.barcode, qty: item.qty } : { barcode: item.barcode, qty: item.qty, price };
}

function saleItemUnitPrice(item){
  if(Number.isFinite(item?.price)) return item.price;
  const product = productForBarcode(item?.barcode);
  return product ? salePriceNumber(getSell(product)) : 0;
}

function normalizeSalesRecords(list){
  if(!Array.isArray(list)) return [];
  return list.map((record, index) => {
    const items = normalizeSaleItems(record?.items || record?.m || []);
    return {
      id: textValue(record?.id || record?.i || `sale_${Date.now()}_${index}`),
      time: textValue(record?.time || record?.t || new Date().toISOString()),
      items
    };
  }).filter(record => record.id && record.items.length);
}

function compactSalesRecords(list){
  return normalizeSalesRecords(list).map(record => ({
    i: record.id,
    t: record.time,
    m: record.items.map(item => Number.isFinite(item.price) ? [item.barcode, item.qty, item.price] : [item.barcode, item.qty])
  }));
}

function normalizeSaleCart(cart){
  const totals = {};
  if(Array.isArray(cart)){
    normalizeSaleItems(cart).forEach(item => totals[item.barcode] = item.qty);
  }else if(cart && typeof cart === 'object'){
    Object.entries(cart).forEach(([barcode, qty]) => {
      const cleanBarcode = textValue(barcode);
      const cleanQty = Math.max(0, Number(qty) || 0);
      if(cleanBarcode && cleanQty > 0) totals[cleanBarcode] = cleanQty;
    });
  }
  return totals;
}

function normalizeSaleCartOrder(order, cart){
  const known = new Set(Object.keys(normalizeSaleCart(cart)));
  const result = [];
  if(Array.isArray(order)){
    order.forEach(barcode => {
      const code = textValue(barcode);
      if(code && known.has(code) && !result.includes(code)) result.push(code);
    });
  }
  Object.keys(normalizeSaleCart(cart)).forEach(code => {
    if(code && !result.includes(code)) result.push(code);
  });
  return result;
}

function compactSaleCart(cart){
  return normalizeSaleCart(cart);
}

function escapeHTML(value){
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

function escapeAttr(value){
  return escapeHTML(value).replace(/`/g, '&#96;');
}

function setLocalModified(value = Date.now(), markDirty = true){
  inventoryStorage.setItem(LAST_MODIFIED_KEY, String(Number(value) || Date.now()));
  if(markDirty){
    localChangeSeq++;
    inventoryStorage.setItem(DROPBOX_LOCAL_DIRTY_KEY, '1');
  }
}

function getLocalModified(){
  return Number(inventoryStorage.getItem(LAST_MODIFIED_KEY) || '0') || 0;
}

function hasLocalUnsyncedChanges(){
  if(inventoryStorage.getItem(DROPBOX_LOCAL_DIRTY_KEY) === '1') return true;
  const lastLocalTime = getLastDropboxSyncedLocalModified();
  return lastLocalTime > 0 && getLocalModified() > lastLocalTime + 1500;
}

function clearLocalUnsyncedChanges(){
  inventoryStorage.removeItem(DROPBOX_LOCAL_DIRTY_KEY);
}

function getLastDropboxSyncedServerModified(){
  return Number(inventoryStorage.getItem(DROPBOX_LAST_SYNCED_SERVER_KEY) || '0') || 0;
}

function getLastDropboxSyncedLocalModified(){
  return Number(inventoryStorage.getItem(DROPBOX_LAST_SYNCED_LOCAL_KEY) || '0') || 0;
}

function parseDropboxTime(value){
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function isStorageQuotaError(error){
  return error?.name === 'QuotaExceededError'
    || error?.code === 22
    || String(error?.message || '').toLowerCase().includes('quota');
}

function safeSetStorage(key, value){
  inventoryStorage.setItem(key, value);
}

function showStorageFailure(){
  const notice = document.getElementById('storageFailure');
  if(notice) notice.classList.remove('hidden');
}

async function retryLocalSave(){
  persistAll(false);
  persistSaleCart();
  try{ await inventoryStorage.flush(); }catch(error){ showStorageFailure(); }
}

function exportRecoveryBackup(){
  const snapshot = { ...buildSnapshot(), saleCart: compactSaleCart(saleCart), saleCartOrder: [...saleCartOrder] };
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'inventory_backup_recupero_' + backupTimestamp(new Date()) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function persistProducts(touch = true){
  products = normalizeProductList(products);
  invalidateProductBarcodeIndex();
  const packedProducts = packProductsStorage(products);
  safeSetStorage(STORAGE_PRODUCTS_PACKED_KEY, packedProducts);
  if(touch) setLocalModified();
}

function persistImportSessions(touch = true){
  trimImportHistory();
  safeSetStorage(STORAGE_IMPORTS_KEY, JSON.stringify(compactImportSessions(importSessions)));
  if(touch) setLocalModified();
}

function persistSalesRecords(touch = true){
  salesRecords = normalizeSalesRecords(salesRecords);
  safeSetStorage(STORAGE_SALES_KEY, JSON.stringify(compactSalesRecords(salesRecords)));
  if(touch) setLocalModified();
}

function persistSaleCart(){
  saleCart = normalizeSaleCart(saleCart);
  saleCartOrder = normalizeSaleCartOrder(saleCartOrder, saleCart);
  safeSetStorage(STORAGE_SALE_CART_KEY, JSON.stringify(compactSaleCart(saleCart)));
  safeSetStorage(STORAGE_SALE_CART_ORDER_KEY, JSON.stringify(saleCartOrder));
}

function persistAll(touch = true){
  persistProducts(false);
  persistImportSessions(false);
  persistSalesRecords(false);
  if(touch) setLocalModified();
}

function ensureLocalModified(){
  if(!inventoryStorage.getItem(LAST_MODIFIED_KEY)) {
    inventoryStorage.setItem(LAST_MODIFIED_KEY, '0');
  }
}

function applySyncTimestampMigration(){
  if(inventoryStorage.getItem(SYNC_FIX_VERSION_KEY) === 'remote_time_v2') return;
  inventoryStorage.setItem(LAST_MODIFIED_KEY, '0');
  inventoryStorage.setItem(SYNC_FIX_VERSION_KEY, 'remote_time_v2');
}

function setCloudStatus(text, type = ''){
  cloudStatusMessageText = text;
  const el = document.getElementById('cloudStatus');
  const message = document.getElementById('cloudStatusMessage');
  if(el) el.className = 'cloud-status ' + type;
  if(message) message.textContent = text;
  updateLastDropboxSyncDisplay();
}

function getDropboxToken(){
  return textValue(inventoryStorage.getItem(DROPBOX_TOKEN_KEY));
}

function getDropboxAppKey(){
  return textValue(inventoryStorage.getItem(DROPBOX_APP_KEY_KEY));
}

function getDropboxRefreshToken(){
  return textValue(inventoryStorage.getItem(DROPBOX_REFRESH_TOKEN_KEY));
}

function canRefreshDropboxToken(){
  return Boolean(getDropboxAppKey() && getDropboxRefreshToken());
}

function hasDropboxCredentials(){
  return Boolean(getDropboxToken() || canRefreshDropboxToken());
}

function updateDropboxAccountStatus(){
  const configured = hasDropboxCredentials();
  const status = document.getElementById('dropboxAccountStatus');
  const verified = configured && dropboxConnectionState === 'verified';
  if(status){
    status.innerText = !configured ? 'Da configurare nelle impostazioni avanzate'
      : verified ? 'Connessione verificata in questa sessione'
      : dropboxConnectionState === 'auth-error' ? 'Collegamento da verificare nelle impostazioni avanzate'
      : dropboxConnectionState === 'network-error' ? 'Connessione non disponibile. Riprova la sincronizzazione.'
      : 'Credenziali salvate. Connessione da verificare.';
    status.classList.toggle('ok', verified);
  }
  const syncButton = document.getElementById('settingsSyncButton');
  if(syncButton){
    syncButton.disabled = !configured || cloudLoading;
    syncButton.innerText = cloudLoading ? 'Sincronizzazione in corso...' : 'Sincronizza ora';
  }
  updateLastDropboxSyncDisplay();
}

function updateLastDropboxSyncDisplay(){
  const element = document.getElementById('dropboxLastSyncTime');
  const badgeTime = document.getElementById('cloudLastSyncTime');
  const timestamp = Number(inventoryStorage.getItem(DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY));
  const date = new Date(timestamp);
  const known = timestamp > 0 && Number.isFinite(date.getTime());
  const formatted = known ? new Intl.DateTimeFormat('it-IT', {
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).format(date) : '';
  if(element){
    element.textContent = formatted || 'Nessuna sincronizzazione riuscita registrata su questo dispositivo.';
    element.dateTime = known ? date.toISOString() : '';
  }
  if(badgeTime){
    badgeTime.textContent = formatted || 'non ancora registrata su questo dispositivo';
    badgeTime.dateTime = known ? date.toISOString() : '';
  }
  if(!cloudStatusMessageText){
    const message = document.getElementById('cloudStatusMessage');
    if(message) message.textContent = (hasDropboxCredentials() ? '☁ Dropbox: ' : '☁ Locale: ') + products.length + ' prodotti sul dispositivo';
  }
}

async function recordDropboxSyncSuccess(){
  const previous = inventoryStorage.getItem(DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY);
  const timestamp = String(Date.now());
  inventoryStorage.setItem(DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY, timestamp);
  resetCloudRetry();
  try{
    await inventoryStorage.flush();
  }catch(error){
    if(inventoryStorage.getItem(DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY) === timestamp){
      if(previous === null) inventoryStorage.removeItem(DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY);
      else inventoryStorage.setItem(DROPBOX_LAST_SUCCESSFUL_SYNC_AT_KEY, previous);
    }
    throw error;
  }
  updateLastDropboxSyncDisplay();
}

function setDropboxConnectionState(state){
  dropboxConnectionState = state;
  updateDropboxAccountStatus();
}

function tokenNeedsRefresh(){
  const expiresAt = Number(inventoryStorage.getItem(DROPBOX_TOKEN_EXPIRES_KEY) || '0') || 0;
  return !getDropboxToken() || (expiresAt > 0 && Date.now() > expiresAt - 120000);
}

async function refreshDropboxAccessToken(){
  const appKey = getDropboxAppKey();
  const refreshToken = getDropboxRefreshToken();
  if(!appKey || !refreshToken) throw new Error('NO_DROPBOX_TOKEN');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: appKey
  });

  const response = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  if(response.status === 400 || response.status === 401) throw new Error('DROPBOX_REFRESH_AUTH');
  if(!response.ok) throw new Error('DROPBOX_REFRESH_' + response.status);

  const data = await response.json();
  if(!data.access_token) throw new Error('DROPBOX_REFRESH_BAD_RESPONSE');

  inventoryStorage.setItem(DROPBOX_TOKEN_KEY, data.access_token);
  if(data.expires_in){
    inventoryStorage.setItem(DROPBOX_TOKEN_EXPIRES_KEY, String(Date.now() + Number(data.expires_in) * 1000));
  }else{
    inventoryStorage.removeItem(DROPBOX_TOKEN_EXPIRES_KEY);
  }
  return data.access_token;
}

function setDropboxOAuthTokens(data){
  if(!data || !data.access_token) throw new Error('DROPBOX_REFRESH_BAD_RESPONSE');
  inventoryStorage.setItem(DROPBOX_TOKEN_KEY, data.access_token);
  if(data.refresh_token) inventoryStorage.setItem(DROPBOX_REFRESH_TOKEN_KEY, data.refresh_token);
  if(data.expires_in){
    inventoryStorage.setItem(DROPBOX_TOKEN_EXPIRES_KEY, String(Date.now() + Number(data.expires_in) * 1000));
  }else{
    inventoryStorage.removeItem(DROPBOX_TOKEN_EXPIRES_KEY);
  }
}

async function startDropboxOAuth(){
  if(!saveDropboxSettings({ silent: true })) return;
  const appKey = getDropboxAppKey();
  if(!appKey){
    setCloudStatus('☁ App Key Dropbox mancante', 'err');
    alert('Inserisci prima la App Key Dropbox.');
    return;
  }
  if(location.protocol === 'file:'){
    alert('Il collegamento diretto Dropbox non funziona da file locale. Apri l\'app da un indirizzo http/https, per esempio Vercel o localhost, e registra lo stesso URL come Redirect URI nella tua app Dropbox.');
    return;
  }

  const redirectUri = getOAuthRedirectUri();
  const state = randomOAuthString(32);
  const verifier = randomOAuthString(96);
  const challenge = await sha256Base64Url(verifier);
  inventoryStorage.setItem(DROPBOX_OAUTH_STATE_KEY, state);
  inventoryStorage.setItem(DROPBOX_OAUTH_VERIFIER_KEY, verifier);
  inventoryStorage.setItem(DROPBOX_OAUTH_REDIRECT_KEY, redirectUri);

  const params = new URLSearchParams({
    client_id: appKey,
    response_type: 'code',
    token_access_type: 'offline',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    redirect_uri: redirectUri,
    state,
    scope: 'files.metadata.read files.content.read files.content.write'
  });
  try{ await inventoryStorage.flush(); }catch(error){ showStorageFailure(); return; }
  window.location.href = 'https://www.dropbox.com/oauth2/authorize?' + params.toString();
}

async function finishDropboxOAuth(code){
  const appKey = getDropboxAppKey();
  const verifier = inventoryStorage.getItem(DROPBOX_OAUTH_VERIFIER_KEY) || '';
  const redirectUri = inventoryStorage.getItem(DROPBOX_OAUTH_REDIRECT_KEY) || getOAuthRedirectUri();
  if(!appKey || !verifier) throw new Error('DROPBOX_OAUTH_MISSING');

  const response = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: appKey,
      code_verifier: verifier,
      redirect_uri: redirectUri
    })
  });

  if(response.status === 400 || response.status === 401) throw new Error('DROPBOX_OAUTH_AUTH');
  if(!response.ok) throw new Error('DROPBOX_OAUTH_' + response.status);
  const data = await response.json();
  setDropboxOAuthTokens(data);
}

function clearOAuthParamsFromUrl(){
  try{ history.replaceState({}, document.title, getOAuthRedirectUri()); }catch(error){ /* ignorato */ }
}

async function handleDropboxOAuthRedirect(){
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  if(!code && !error) return;
  // Il codice vale una sola volta: si toglie subito dall'indirizzo.
  clearOAuthParamsFromUrl();

  showSettings();
  if(error){
    setCloudStatus('☁ Collegamento Dropbox annullato', 'err');
    alert('Collegamento Dropbox annullato.');
    return;
  }

  const expectedState = inventoryStorage.getItem(DROPBOX_OAUTH_STATE_KEY) || '';
  const state = params.get('state') || '';
  if(!expectedState || state !== expectedState){
    setCloudStatus('☁ Collegamento Dropbox non valido', 'err');
    alert('Collegamento Dropbox non valido. Riprova.');
    return;
  }

  try{
    setCloudStatus('☁ Collegamento Dropbox...', '');
    await finishDropboxOAuth(code);
    inventoryStorage.removeItem(DROPBOX_OAUTH_STATE_KEY);
    inventoryStorage.removeItem(DROPBOX_OAUTH_VERIFIER_KEY);
    inventoryStorage.removeItem(DROPBOX_OAUTH_REDIRECT_KEY);
    showSettings();
    setCloudStatus('☁ Dropbox collegato', 'ok');
  }catch(error){
    handleDropboxError(error, true);
  }
}

async function getValidDropboxToken(forceRefresh = false){
  if((forceRefresh || tokenNeedsRefresh()) && canRefreshDropboxToken()){
    return refreshDropboxAccessToken();
  }
  const token = getDropboxToken();
  if(token) return token;
  throw new Error('NO_DROPBOX_TOKEN');
}

function dropboxRetryAfterMs(response, bodyText){
  let seconds = Number(response.headers.get('Retry-After'));
  if(!Number.isFinite(seconds) || seconds <= 0){
    try{ seconds = Number(JSON.parse(bodyText || '{}')?.error?.retry_after); }catch(error){ seconds = NaN; }
  }
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

// Attesa crescente con un po' di casualita: circa 2, 4, 8 secondi.
function dropboxBackoffMs(attempt, minimumMs = 0){
  const base = Math.min(60000, 1500 * Math.pow(2, attempt));
  return Math.max(minimumMs, Math.round(base * (1 + Math.random() * 0.4)));
}

async function fetchDropboxWithToken(url, options, token){
  return fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: 'Bearer ' + token
    }
  });
}

async function dropboxFetch(url, options, retry = true){
  let token = await getValidDropboxToken(false);
  let canRetryAuth = retry;

  for(let attempt = 0; ; attempt++){
    let response;
    try{
      response = await fetchDropboxWithToken(url, options, token);
    }catch(error){
      if(options.signal?.aborted) throw error;
      if(attempt < DROPBOX_INLINE_RETRIES){
        setCloudStatus('☁ Dropbox non raggiungibile, riprovo...', '');
        await wait(dropboxBackoffMs(attempt));
        continue;
      }
      throw new Error('DROPBOX_NETWORK');
    }

    if(response.status === 401 && canRetryAuth && canRefreshDropboxToken()){
      token = await getValidDropboxToken(true);
      canRetryAuth = false;
      attempt--;
      continue;
    }

    if(response.status === 429){
      // Troppe richieste: si rispetta Retry-After e si aspetta sempre di piu.
      const text = await response.text().catch(() => '');
      const retryAfterMs = dropboxRetryAfterMs(response, text);
      const delay = dropboxBackoffMs(attempt, retryAfterMs);
      if(attempt < DROPBOX_INLINE_RETRIES && delay <= DROPBOX_INLINE_MAX_WAIT_MS){
        setCloudStatus('☁ Dropbox occupato, riprovo tra ' + Math.ceil(delay / 1000) + ' s', '');
        await wait(delay);
        continue;
      }
      const error = new Error('DROPBOX_RATE_LIMIT');
      error.retryAfterMs = Math.max(retryAfterMs, delay);
      throw error;
    }

    if([408, 500, 502, 503, 504].includes(response.status) && attempt < DROPBOX_INLINE_RETRIES){
      await wait(dropboxBackoffMs(attempt, dropboxRetryAfterMs(response, '')));
      continue;
    }

    return response;
  }
}

function getDropboxPath(){
  const path = textValue(inventoryStorage.getItem(DROPBOX_PATH_KEY)) || DEFAULT_DROPBOX_PATH;
  return path.startsWith('/') ? path : '/' + path;
}

function setDropboxPath(path){
  const cleanPath = textValue(path) || DEFAULT_DROPBOX_PATH;
  inventoryStorage.setItem(DROPBOX_PATH_KEY, cleanPath.startsWith('/') ? cleanPath : '/' + cleanPath);
}

function getDropboxBackupFolder(){
  const folder = textValue(inventoryStorage.getItem(DROPBOX_BACKUP_FOLDER_KEY)) || DEFAULT_DROPBOX_BACKUP_FOLDER;
  const cleanFolder = folder.startsWith('/') ? folder : '/' + folder;
  return cleanFolder.replace(/\/+$/g, '') || '/';
}

function setDropboxBackupFolder(folder){
  const cleanFolder = textValue(folder) || DEFAULT_DROPBOX_BACKUP_FOLDER;
  inventoryStorage.setItem(DROPBOX_BACKUP_FOLDER_KEY, cleanFolder.startsWith('/') ? cleanFolder : '/' + cleanFolder);
}

function normalizeDropboxFolderPath(path){
  const cleanPath = textValue(path);
  if(!cleanPath || cleanPath === '/') return '';
  return cleanPath.startsWith('/') ? cleanPath : '/' + cleanPath;
}

function displayDropboxFolderPath(path){
  return normalizeDropboxFolderPath(path) || '/';
}

function setFolderPickerCurrent(path){
  dropboxFolderPickerPath = normalizeDropboxFolderPath(path);
  const current = document.getElementById('dropboxFolderCurrent');
  if(current) current.innerText = 'Cartella aperta: ' + displayDropboxFolderPath(dropboxFolderPickerPath);
  const backButton = document.getElementById('dropboxFolderBackButton');
  if(backButton) backButton.disabled = dropboxFolderPickerLoading || !dropboxFolderPickerPath;
}

function setFolderPickerOptions(folders, placeholder){
  const list = document.getElementById('dropboxFolderList');
  if(!list) return;
  list.innerHTML = folders.length ? folders.map(folder => {
    const path = folder.path_display || folder.path_lower || '';
    return `<li><button type="button" data-dropbox-folder-path="${escapeAttr(path)}"><span>${escapeHTML(folder.name)}</span><span aria-hidden="true">&#8250;</span></button></li>`;
  }).join('') : `<li class="settings-folder-empty">${escapeHTML(placeholder || 'Nessuna sottocartella.')}</li>`;
}

function updateFolderPickerControls(){
  const configured = hasDropboxCredentials();
  const back = document.getElementById('dropboxFolderBackButton');
  const load = document.getElementById('dropboxFolderLoadButton');
  const use = document.getElementById('dropboxFolderUseButton');
  if(back) back.disabled = !configured || dropboxFolderPickerLoading || !dropboxFolderPickerPath;
  if(load) load.disabled = !configured || dropboxFolderPickerLoading;
  if(use) use.disabled = !configured || dropboxFolderPickerLoading || !dropboxFolderPickerReady;
  document.getElementById('dropboxFolderList')?.setAttribute('aria-busy', String(dropboxFolderPickerLoading));
}

function resetFolderPicker(path){
  dropboxFolderPickerRequest++;
  dropboxFolderPickerLoading = false;
  dropboxFolderPickerReady = false;
  setFolderPickerCurrent(path);
  setFolderPickerOptions([], 'Le sottocartelle compariranno qui.');
  updateFolderPickerControls();
}

function setFolderPickerStatus(text, type = ''){
  const status = document.getElementById('dropboxFolderPickerStatus');
  if(!status) return;
  status.className = 'folder-picker-status' + (type ? ' ' + type : '');
  status.innerText = text;
}

function backupTimestamp(date = new Date()){
  const pad = value => String(value).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  const second = pad(date.getSeconds());
  const millisecond = String(date.getMilliseconds()).padStart(3, '0');
  return `${year}-${month}-${day}_${hour}-${minute}-${second}-${millisecond}`;
}

function buildBackupPath(timestamp){
  return `${getDropboxBackupFolder().replace(/\/+$/g, '')}/inventory_backup_${timestamp}.json`;
}

function buildSnapshot(timestamp = Date.now(), meta = {}){
  pruneOldImportSessions(false);
  return {
    version: 96,
    lastModified: timestamp,
    backupCreatedAt: meta.backupCreatedAt || '',
    backupLabel: meta.backupLabel || '',
    backupPath: meta.backupPath || '',
    products: compactProductList(products),
    importSessions: compactImportSessions(importSessions),
    salesRecords: compactSalesRecords(salesRecords)
  };
}

function hasLocalInventoryData(){
  return products.length > 0 || salesRecords.length > 0;
}

function getLastDropboxRev(){
  return textValue(inventoryStorage.getItem(DROPBOX_LAST_SYNCED_REV_KEY));
}

/* ---------- Base comune per l'unione a 3 vie ---------- */

function canStoreDropboxBase(){
  return typeof inventoryStorage.usesIndexedDB === 'function' && inventoryStorage.usesIndexedDB();
}

function saveDropboxBase(snapshot){
  if(!canStoreDropboxBase()){
    inventoryStorage.removeItem(DROPBOX_BASE_SNAPSHOT_KEY);
    return;
  }
  inventoryStorage.setItem(DROPBOX_BASE_SNAPSHOT_KEY, JSON.stringify({
    rev: snapshot.rev || '',
    products: compactProductList(snapshot.products || []),
    importSessions: compactImportSessions(snapshot.importSessions || []),
    salesRecords: compactSalesRecords(snapshot.salesRecords || [])
  }));
}

function readDropboxBase(expectedRev){
  if(!expectedRev) return null;
  const base = readJson(DROPBOX_BASE_SNAPSHOT_KEY, null);
  if(!base || typeof base !== 'object' || base.rev !== expectedRev) return null;
  return {
    products: normalizeProductList(base.products),
    importSessions: normalizeImportSessions(base.importSessions),
    salesRecords: normalizeSalesRecords(base.salesRecords)
  };
}

/* Registra lo stato appena allineato con Dropbox.
   Le modifiche fatte durante l'upload restano "da sincronizzare". */
function recordDropboxSyncedState(snapshot, rev, serverTime, seqAtSnapshot){
  inventoryStorage.setItem(DROPBOX_LAST_SYNCED_REV_KEY, textValue(rev));
  inventoryStorage.setItem(DROPBOX_LAST_SYNCED_SERVER_KEY, String(Number(serverTime) || Date.now()));
  saveDropboxBase({ ...snapshot, rev: textValue(rev) });
  if(localChangeSeq === seqAtSnapshot){
    inventoryStorage.setItem(DROPBOX_LAST_SYNCED_LOCAL_KEY, String(getLocalModified()));
    clearLocalUnsyncedChanges();
  }
}

function applyRemoteSnapshot(remote){
  const remoteTime = Number(remote?.dropboxServerModified || remote?.lastModified || 0) || Date.now();
  products = normalizeProductList(remote.products);
  importSessions = normalizeImportSessions(remote.importSessions);
  salesRecords = sortSalesRecords(normalizeSalesRecords(remote.salesRecords || []));
  persistAll(false);
  setLocalModified(remoteTime, false);
  recordDropboxSyncedState(remote, remote.dropboxRev, remoteTime, localChangeSeq);
}

/* ---------- Unione dati locali + Dropbox ---------- */

const PRODUCT_MERGE_GROUPS = [
  ['name'],
  ['supplier'],
  ['category', 'categorySource'],
  ['buyPrice', 'buyPriceTrend', 'buyPricePrevious', 'buyPriceChange', 'buyPriceChangedAt'],
  ['sellPrice', 'priceLocked']
];

function productMergeKey(product){
  const barcode = getBarcode(product);
  return barcode ? 'b:' + barcode : 'n:' + getName(product).toLowerCase();
}

function productGroupValue(product, group){
  return JSON.stringify(group.map(field => product[field]));
}

function sameProductData(a, b){
  if(!a || !b) return false;
  return PRODUCT_MERGE_GROUPS.every(group => productGroupValue(a, group) === productGroupValue(b, group))
    && textValue(a.quantity) === textValue(b.quantity);
}

function mergeQuantity(base, local, remote){
  const b = textValue(base?.quantity);
  const l = textValue(local.quantity);
  const r = textValue(remote.quantity);
  if(l === b) return r;
  if(r === b) return l;
  // Entrambi i dispositivi hanno cambiato la giacenza: si sommano le due variazioni.
  const merged = stockQuantityNumber(l) + stockQuantityNumber(r) - stockQuantityNumber(b);
  return formatStockQuantity(merged);
}

function mergeProductFields(base, local, remote){
  const merged = { ...remote };
  PRODUCT_MERGE_GROUPS.forEach(group => {
    const localChanged = !base || productGroupValue(local, group) !== productGroupValue(base, group);
    const remoteChanged = base && productGroupValue(remote, group) !== productGroupValue(base, group);
    // In caso di modifica su entrambi i lati vince quella di questo dispositivo.
    const source = localChanged || !remoteChanged ? local : remote;
    group.forEach(field => { merged[field] = source[field]; });
  });
  merged.quantity = base ? mergeQuantity(base, local, remote) : local.quantity;
  return canonicalProduct(merged);
}

function localOnlySaleQuantities(localSales, remoteSales){
  const remoteIds = new Set(remoteSales.map(record => record.id));
  const totals = new Map();
  localSales.forEach(record => {
    if(remoteIds.has(record.id)) return;
    record.items.forEach(item => totals.set(item.barcode, (totals.get(item.barcode) || 0) + (Number(item.qty) || 0)));
  });
  return totals;
}

function mergeProductLists(baseList, localList, remoteList, localSales, remoteSales){
  const baseMap = baseList ? new Map(baseList.map(p => [productMergeKey(p), p])) : null;
  const localMap = new Map(localList.map(p => [productMergeKey(p), p]));
  const remoteMap = new Map(remoteList.map(p => [productMergeKey(p), p]));
  const keys = [];
  const seen = new Set();
  [...localList, ...remoteList].forEach(p => {
    const key = productMergeKey(p);
    if(!seen.has(key)){ seen.add(key); keys.push(key); }
  });
  const pendingSales = baseMap ? null : localOnlySaleQuantities(localSales, remoteSales);
  const result = [];

  keys.forEach(key => {
    const local = localMap.get(key);
    const remote = remoteMap.get(key);
    if(!baseMap){
      // Nessuna base comune (primo allineamento): nessuna cancellazione,
      // i dati Dropbox restano, e le vendite solo locali vengono scalate.
      if(local && remote){
        const merged = canonicalProduct({ ...remote });
        const sold = pendingSales.get(getBarcode(remote)) || 0;
        if(sold){
          const quantity = formatStockQuantity(stockQuantityNumber(remote.quantity) - sold);
          result.push(canonicalProduct({ ...merged, quantity, quantita: quantity, 'quantità': quantity }));
        }else{
          result.push(merged);
        }
      }else{
        result.push(local || remote);
      }
      return;
    }
    const base = baseMap.get(key);
    if(local && remote){
      result.push(mergeProductFields(base, local, remote));
    }else if(local){
      // Esiste solo qui: nuovo, oppure eliminato su Dropbox.
      if(!base || !sameProductData(local, base)) result.push(local);
    }else if(remote){
      // Esiste solo su Dropbox: nuovo, oppure eliminato qui.
      if(!base || !sameProductData(remote, base)) result.push(remote);
    }
  });
  return result;
}

function mergeRecordsById(baseList, localList, remoteList, normalize){
  const baseMap = baseList ? new Map(baseList.map(item => [item.id, JSON.stringify(item)])) : null;
  const localMap = new Map(localList.map(item => [item.id, item]));
  const remoteMap = new Map(remoteList.map(item => [item.id, item]));
  const ids = Array.from(new Set([...localMap.keys(), ...remoteMap.keys()]));
  const result = [];
  ids.forEach(id => {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);
    const base = baseMap ? baseMap.get(id) : undefined;
    if(local && remote){
      const localChanged = base !== undefined && JSON.stringify(local) !== base;
      result.push(localChanged ? local : remote);
    }else if(local){
      if(!baseMap || base === undefined || JSON.stringify(local) !== base) result.push(local);
    }else if(remote){
      if(!baseMap || base === undefined || JSON.stringify(remote) !== base) result.push(remote);
    }
  });
  return normalize(result);
}

function sortSalesRecords(list){
  return list.slice().sort((a, b) => String(b.time).localeCompare(String(a.time)));
}

function mergeWithRemoteSnapshot(remote){
  const base = readDropboxBase(getLastDropboxRev());
  const localProducts = normalizeProductList(products);
  const remoteProducts = normalizeProductList(remote.products);
  const localSales = normalizeSalesRecords(salesRecords);
  const remoteSales = normalizeSalesRecords(remote.salesRecords || []);

  products = mergeProductLists(base?.products || null, localProducts, remoteProducts, localSales, remoteSales);
  salesRecords = sortSalesRecords(mergeRecordsById(base?.salesRecords || null, localSales, remoteSales, normalizeSalesRecords));
  importSessions = mergeRecordsById(
    base?.importSessions || null,
    normalizeImportSessions(importSessions),
    normalizeImportSessions(remote.importSessions),
    normalizeImportSessions
  ).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  persistAll(true);
  return Boolean(base);
}

/* ---------- Chiamate Dropbox ---------- */

async function dropboxGetMetadata(path){
  const response = await dropboxFetch('https://api.dropboxapi.com/2/files/get_metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path })
  });
  if(response.status === 409) return null;
  if(response.status === 401) throw new Error('DROPBOX_AUTH');
  if(!response.ok) throw new Error('DROPBOX_DOWNLOAD_' + response.status);
  return response.json();
}

async function dropboxDownloadSnapshot(){
  const response = await dropboxFetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      'Dropbox-API-Arg': JSON.stringify({ path: getDropboxPath() })
    }
  });

  if(response.status === 409) return null;
  if(response.status === 401) throw new Error('DROPBOX_AUTH');
  if(!response.ok) throw new Error('DROPBOX_DOWNLOAD_' + response.status);

  const text = await readDropboxSnapshotText(response);
  let meta = {};
  try{
    meta = JSON.parse(response.headers.get('dropbox-api-result') || '{}');
  }catch(e){
    meta = {};
  }
  if(!text.trim()) return { products: [], importSessions: [], salesRecords: [], dropboxRev: textValue(meta.rev), dropboxServerModified: parseDropboxTime(meta.server_modified), emptyFile: true };

  let data;
  try{
    data = JSON.parse(text);
  }catch(e){
    throw new Error('DROPBOX_BAD_JSON');
  }

  const snapshotModified = Number(data.lastModified || 0) || 0;
  const serverModified = parseDropboxTime(meta.server_modified);
  data.lastModified = Math.max(snapshotModified, serverModified);
  data.dropboxServerModified = serverModified;
  data.dropboxRev = textValue(meta.rev);
  data.snapshotModified = snapshotModified;
  data.products = normalizeProductList(data.products);
  data.importSessions = normalizeImportSessions(data.importSessions);
  data.salesRecords = normalizeSalesRecords(data.salesRecords);
  return data;
}

async function dropboxListEntries(path = '', signal){
  const entries = [];
  let response = await dropboxFetch('https://api.dropboxapi.com/2/files/list_folder', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path: normalizeDropboxFolderPath(path),
      recursive: false,
      include_deleted: false,
      include_mounted_folders: true
    })
  });

  if(response.status === 401) throw new Error('DROPBOX_AUTH');
  if(!response.ok) throw new Error('DROPBOX_LIST_' + response.status);

  let data = await response.json();
  entries.push(...data.entries);

  while(data.has_more){
    response = await dropboxFetch('https://api.dropboxapi.com/2/files/list_folder/continue', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cursor: data.cursor })
    });
    if(response.status === 401) throw new Error('DROPBOX_AUTH');
    if(!response.ok) throw new Error('DROPBOX_LIST_' + response.status);
    data = await response.json();
    entries.push(...data.entries);
  }
  return entries;
}

async function dropboxListFolders(path = '', signal){
  const entries = await dropboxListEntries(path, signal);
  return entries
    .filter(entry => entry['.tag'] === 'folder')
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function canCompressSnapshot(){
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

async function gzipText(text){
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Blob([await new Response(stream).arrayBuffer()], { type: 'application/octet-stream' });
}

/* Il file Dropbox puo essere JSON normale (versioni precedenti) o JSON compresso gzip. */
async function readDropboxSnapshotText(response){
  const bytes = new Uint8Array(await response.arrayBuffer());
  if(bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b){
    if(typeof DecompressionStream !== 'function') throw new Error('DROPBOX_GZIP_UNSUPPORTED');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
}

/* mode: { '.tag': 'update', update: rev } | { '.tag': 'add' } */
async function dropboxUploadJson(path, data, mode, autorename = false){
  const response = await dropboxFetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({
        path,
        mode,
        autorename,
        mute: true,
        strict_conflict: true
      })
    },
    // JSON compatto e, se il browser lo consente, compresso gzip (molto piu leggero).
    body: canCompressSnapshot() ? await gzipText(JSON.stringify(data)) : JSON.stringify(data)
  });

  if(response.status === 401) throw new Error('DROPBOX_AUTH');
  if(response.status === 409){
    const text = await response.text().catch(() => '');
    if(text.includes('conflict')) throw new Error('DROPBOX_CONFLICT');
    throw new Error('DROPBOX_UPLOAD_409');
  }
  if(!response.ok) throw new Error('DROPBOX_UPLOAD_' + response.status);

  try{
    return await response.json();
  }catch(e){
    return {};
  }
}

/* Carica lo stato attuale senza mai sovrascrivere modifiche di altri dispositivi:
   Dropbox rifiuta l'upload se il file non e piu quello letto (rev). */
async function uploadCurrentState({ rev = '', create = false } = {}){
  const seq = localChangeSeq;
  const timestamp = Date.now();
  const snapshot = buildSnapshot(timestamp);
  const mode = create ? { '.tag': 'add' } : { '.tag': 'update', update: rev };
  const meta = await dropboxUploadJson(getDropboxPath(), snapshot, mode, false);
  const serverModified = parseDropboxTime(meta.server_modified) || timestamp;
  recordDropboxSyncedState(snapshot, meta.rev, serverModified, seq);
  await inventoryStorage.flush();
  scheduleDropboxBackup();
  return snapshot;
}

/* ---------- Backup: al massimo uno ogni ora, con pulizia automatica ---------- */

let dropboxBackupTimer = 0;
let dropboxPruneTimer = 0;

function cloudPushPending(){
  return Boolean(pushDebounceTimer || queuedCloudPush || cloudBusyCount > 0);
}

/* Il backup non parte subito dopo l'upload: si aspetta qualche minuto e si fa
   una copia lato Dropbox del file principale (nessun nuovo caricamento di dati). */
function scheduleDropboxBackup(delayMs = DROPBOX_BACKUP_DELAY_MS){
  if(dropboxBackupTimer || !hasDropboxCredentials()) return;
  const last = Number(inventoryStorage.getItem(DROPBOX_LAST_BACKUP_AT_KEY) || 0) || 0;
  const due = Math.max(delayMs, last + DROPBOX_BACKUP_INTERVAL_MS - Date.now());
  dropboxBackupTimer = setTimeout(() => {
    dropboxBackupTimer = 0;
    if(cloudPushPending() || hasLocalUnsyncedChanges()){
      // Upload in corso o in attesa: il backup si rimanda.
      scheduleDropboxBackup(DROPBOX_BACKUP_DELAY_MS);
      return;
    }
    runCloudTask(createDropboxBackupTask).catch(error => {
      console.error('Backup Dropbox non riuscito', error);
      scheduleDropboxBackup(Math.max(10 * 60 * 1000, error?.retryAfterMs || 0));
    });
  }, due);
}

async function createDropboxBackupTask(){
  const last = Number(inventoryStorage.getItem(DROPBOX_LAST_BACKUP_AT_KEY) || 0) || 0;
  if(Date.now() - last < DROPBOX_BACKUP_INTERVAL_MS) return false;
  const label = backupTimestamp(new Date());
  const response = await dropboxFetch('https://api.dropboxapi.com/2/files/copy_v2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from_path: getDropboxPath(), to_path: buildBackupPath(label), autorename: true })
  });
  if(response.status === 401) throw new Error('DROPBOX_AUTH');
  if(!response.ok) throw new Error('DROPBOX_BACKUP_' + response.status);
  inventoryStorage.setItem(DROPBOX_LAST_BACKUP_AT_KEY, String(Date.now()));
  await inventoryStorage.flush().catch(() => {});
  scheduleDropboxPrune();
  return true;
}

function scheduleDropboxPrune(){
  if(dropboxPruneTimer) return;
  dropboxPruneTimer = setTimeout(() => {
    dropboxPruneTimer = 0;
    if(cloudPushPending()){ scheduleDropboxPrune(); return; }
    runCloudTask(() => pruneOldDropboxBackups()).catch(error => console.error('Pulizia backup non riuscita', error));
  }, DROPBOX_PRUNE_DELAY_MS);
}

function backupDateFromName(name){
  const match = /^inventory_backup_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?(?: \(\d+\))?\.json$/.exec(String(name || ''));
  if(!match) return null;
  const [, y, mo, d, h, mi, s, ms] = match;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), Number(ms || 0));
  return Number.isFinite(date.getTime()) ? date : null;
}

function backupsToDelete(files, now = Date.now()){
  const dated = files
    .map(file => ({ file, date: backupDateFromName(file.name) }))
    .filter(item => item.date)
    .sort((a, b) => b.date - a.date);
  const keepDays = new Set();
  const keepMonths = new Set();
  const remove = [];
  dated.forEach((item, index) => {
    const age = now - item.date.getTime();
    const dayKey = dateInputValue(item.date);
    const monthKey = dayKey.slice(0, 7);
    let keep = index < DROPBOX_BACKUP_ALWAYS_KEEP || age <= DROPBOX_BACKUP_KEEP_ALL_DAYS * 86400000;
    if(!keep && age <= DROPBOX_BACKUP_KEEP_DAILY_DAYS * 86400000 && !keepDays.has(dayKey)) keep = true;
    if(!keep && !keepMonths.has(monthKey)) keep = true;
    if(keep){
      keepDays.add(dayKey);
      keepMonths.add(monthKey);
    }else{
      remove.push(item.file);
    }
  });
  return remove;
}

async function pruneOldDropboxBackups(force = false){
  const last = Number(inventoryStorage.getItem(DROPBOX_LAST_BACKUP_PRUNE_AT_KEY) || 0) || 0;
  if(!force && Date.now() - last < 24 * 60 * 60 * 1000) return 0;
  const entries = await dropboxListEntries(getDropboxBackupFolder());
  const files = entries.filter(entry => entry['.tag'] === 'file');
  const remove = backupsToDelete(files).slice(0, 900);
  if(remove.length){
    const response = await dropboxFetch('https://api.dropboxapi.com/2/files/delete_batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: remove.map(file => ({ path: file.path_lower || file.path_display })) })
    });
    if(!response.ok) throw new Error('DROPBOX_DELETE_' + response.status);
  }
  inventoryStorage.setItem(DROPBOX_LAST_BACKUP_PRUNE_AT_KEY, String(Date.now()));
  return remove.length;
}

/* ---------- Coda unica delle operazioni Dropbox ---------- */

let cloudTaskChain = Promise.resolve();
let cloudBusyCount = 0;
let queuedCloudPush = null;
let queuedCloudSync = null;

function runCloudTask(task){
  const wrapped = async () => {
    cloudBusyCount++;
    cloudLoading = true;
    updateDropboxAccountStatus();
    try{
      return await task();
    }finally{
      cloudBusyCount--;
      cloudLoading = cloudBusyCount > 0;
      updateDropboxAccountStatus();
    }
  };
  const run = cloudTaskChain.then(wrapped, wrapped);
  cloudTaskChain = run.catch(() => {});
  return run;
}

async function fullSyncTask(attempt = 0){
  const seqAtStart = localChangeSeq;
  const knownRev = getLastDropboxRev();

  // Controllo leggero: se Dropbox non e cambiato e qui non ci sono modifiche, niente download.
  if(knownRev && !hasLocalUnsyncedChanges()){
    const meta = await dropboxGetMetadata(getDropboxPath());
    if(meta && meta.rev === knownRev && localChangeSeq === seqAtStart){
      return { action: 'none' };
    }
  }

  const remote = await dropboxDownloadSnapshot();
  try{
    if(!remote){
      await uploadCurrentState({ create: true });
      return { action: 'created' };
    }
    const localDirty = hasLocalUnsyncedChanges() || localChangeSeq !== seqAtStart;
    const remoteChanged = !knownRev || remote.dropboxRev !== knownRev;

    if(!hasLocalInventoryData() && remote.products.length){
      applyRemoteSnapshot(remote);
      return { action: 'download', changed: true };
    }
    if(!localDirty){
      if(remoteChanged){
        applyRemoteSnapshot(remote);
        return { action: 'download', changed: true };
      }
      return { action: 'none' };
    }
    if(!remoteChanged){
      await uploadCurrentState({ rev: remote.dropboxRev });
      return { action: 'upload' };
    }
    if(remote.emptyFile){
      await uploadCurrentState({ rev: remote.dropboxRev });
      return { action: 'upload' };
    }
    const withBase = mergeWithRemoteSnapshot(remote);
    await uploadCurrentState({ rev: remote.dropboxRev });
    return { action: 'merge', changed: true, withBase };
  }catch(error){
    if(error?.message === 'DROPBOX_CONFLICT' && attempt < 2) return fullSyncTask(attempt + 1);
    throw error;
  }
}

async function pushLocalChangesTask(){
  const rev = getLastDropboxRev();
  if(!rev) return fullSyncTask();
  if(!hasLocalUnsyncedChanges()) return { action: 'none' };
  try{
    await uploadCurrentState({ rev });
    return { action: 'upload' };
  }catch(error){
    // Un altro dispositivo ha aggiornato Dropbox: si scarica, si unisce e si ricarica.
    if(error?.message === 'DROPBOX_CONFLICT') return fullSyncTask();
    throw error;
  }
}

/* Piu richieste ravvicinate (vendite, import di seguito) diventano un solo upload:
   si aspettano 5 secondi di calma, al massimo 30 secondi dalla prima richiesta. */
let pushDebounceTimer = 0;
let pushDebounceStartedAt = 0;
let pushDebounceWaiters = [];

function requestCloudPush(options = {}){
  if(options.immediate) return enqueueCloudPush();
  return new Promise((resolve, reject) => {
    pushDebounceWaiters.push({ resolve, reject });
    const now = Date.now();
    if(!pushDebounceStartedAt) pushDebounceStartedAt = now;
    clearTimeout(pushDebounceTimer);
    const delay = Math.max(0, Math.min(DROPBOX_PUSH_DEBOUNCE_MS, pushDebounceStartedAt + DROPBOX_PUSH_MAX_WAIT_MS - now));
    pushDebounceTimer = setTimeout(firePendingCloudPush, delay);
  });
}

function firePendingCloudPush(){
  const waiters = pushDebounceWaiters;
  pushDebounceWaiters = [];
  pushDebounceStartedAt = 0;
  pushDebounceTimer = 0;
  enqueueCloudPush().then(
    result => waiters.forEach(waiter => waiter.resolve(result)),
    error => waiters.forEach(waiter => waiter.reject(error))
  );
}

function enqueueCloudPush(){
  if(queuedCloudPush) return queuedCloudPush;
  const promise = runCloudTask(async () => {
    if(queuedCloudPush === promise) queuedCloudPush = null;
    return pushLocalChangesTask();
  });
  queuedCloudPush = promise;
  return promise;
}

function requestCloudSync(){
  if(queuedCloudSync) return queuedCloudSync;
  const promise = runCloudTask(async () => {
    if(queuedCloudSync === promise) queuedCloudSync = null;
    return fullSyncTask();
  });
  queuedCloudSync = promise;
  return promise;
}

function refreshViewAfterRemoteChange(){
  invalidateProductBarcodeIndex();
  if(currentView === 'sales'){
    renderSaleCart();
    const product = productForBarcode(currentSaleBarcode);
    if(product) renderSaleCurrentProduct(product, currentSaleBarcode);
    return;
  }
  if(currentView === 'quickScan') return;
  renderCurrentView();
}

function dropboxErrorMessage(error){
  const code = String(error?.message || '');
  if(error?.name === 'QuotaExceededError') return 'Memoria del browser piena';
  if(code === 'NO_DROPBOX_TOKEN') return 'Token Dropbox mancante';
  if(code === 'DROPBOX_AUTH') return 'Token Dropbox non valido';
  if(code === 'DROPBOX_REFRESH_AUTH') return 'Refresh token Dropbox non valido';
  if(code === 'DROPBOX_REFRESH_BAD_RESPONSE') return 'Risposta Dropbox non valida';
  if(code.startsWith('DROPBOX_REFRESH_')) return 'Errore rinnovo token Dropbox';
  if(code === 'DROPBOX_NETWORK') return 'Dropbox non raggiungibile';
  if(code === 'DROPBOX_RATE_LIMIT' || code.endsWith('_429')) return 'Dropbox occupato (troppe richieste)';
  if(code === 'DROPBOX_GZIP_UNSUPPORTED') return 'Browser troppo vecchio per leggere il file Dropbox';
  if(code === 'DROPBOX_OAUTH_AUTH') return 'Collegamento Dropbox non autorizzato';
  if(code === 'DROPBOX_OAUTH_MISSING') return 'Dati collegamento Dropbox mancanti';
  if(code.startsWith('DROPBOX_OAUTH_')) return 'Errore collegamento Dropbox';
  if(code === 'DROPBOX_BAD_JSON') return 'File Dropbox non leggibile';
  if(code === 'DROPBOX_CONFLICT') return 'Dropbox modificato da un altro dispositivo';
  if(code.startsWith('DROPBOX_UPLOAD_')) return 'Errore upload Dropbox';
  if(code.startsWith('DROPBOX_DOWNLOAD_')) return 'Errore download Dropbox';
  if(code.startsWith('DROPBOX_LIST_')) return 'Errore lettura cartelle Dropbox';
  if(code.includes('Failed to fetch') || code.includes('NetworkError')) return 'Dropbox non raggiungibile';
  return 'Errore Dropbox';
}

function dropboxErrorAdvice(error){
  const code = String(error?.message || '');
  if(location.protocol === 'file:') return 'Stai usando l\'app come file locale: per Dropbox usa il sito online o localhost.';
  if(code === 'NO_DROPBOX_TOKEN') return 'Collega Dropbox dalle Impostazioni.';
  if(code === 'DROPBOX_AUTH') return 'Ricollega Dropbox: il token non e piu valido.';
  if(code === 'DROPBOX_REFRESH_AUTH') return 'Ricollega Dropbox: il rinnovo automatico non e piu valido.';
  if(code === 'DROPBOX_NETWORK') return 'Riprovo automaticamente tra poco. Se internet e attivo, non serve chiudere e riaprire.';
  if(code === 'DROPBOX_GZIP_UNSUPPORTED') return 'Aggiorna iOS/Safari o il browser di questo dispositivo.';
  if(isRetryableCloudError(error)) return 'I dati sono salvati sul dispositivo. Riprovo automaticamente, non serve premere Sincronizza dati.';
  if(error?.name === 'QuotaExceededError') return 'Riduci la cronologia importazioni o svuota dati vecchi.';
  return 'I dati restano salvati sul dispositivo; riprova Sincronizza dati.';
}

function dropboxAlertMessage(error){
  return dropboxErrorMessage(error) + '. ' + dropboxErrorAdvice(error);
}

function isDropboxNetworkError(error){
  const code = String(error?.message || '');
  return code === 'DROPBOX_NETWORK'
    || code.includes('Failed to fetch')
    || code.includes('NetworkError');
}

let cloudRetryAttempt = 0;

function isRetryableCloudError(error){
  const code = String(error?.message || '');
  return isDropboxNetworkError(error)
    || code === 'DROPBOX_RATE_LIMIT'
    || code === 'DROPBOX_CONFLICT'
    || /^DROPBOX_(UPLOAD|DOWNLOAD|LIST|BACKUP)_(408|429|5\d\d)$/.test(code);
}

function resetCloudRetry(){
  clearTimeout(dropboxNetworkRetryTimer);
  dropboxNetworkRetryTimer = 0;
  cloudRetryAttempt = 0;
}

/* Dopo un errore temporaneo l'app riprova da sola, con attese sempre piu lunghe. */
function scheduleCloudRetry(error){
  if(!hasDropboxCredentials() || !isRetryableCloudError(error)) return 0;
  if(dropboxNetworkRetryTimer) return -1;
  const steps = DROPBOX_BACKGROUND_RETRY_STEPS_MS;
  const base = steps[Math.min(cloudRetryAttempt, steps.length - 1)];
  const delay = Math.max(base, Number(error?.retryAfterMs) || 0);
  cloudRetryAttempt++;
  dropboxNetworkRetryTimer = setTimeout(async () => {
    dropboxNetworkRetryTimer = 0;
    if(typeof navigator !== 'undefined' && navigator.onLine === false){
      cloudRetryAttempt = Math.max(0, cloudRetryAttempt - 1);
      scheduleCloudRetry(error);
      return;
    }
    setCloudStatus('☁ Riprovo Dropbox automaticamente...', '');
    if(hasLocalUnsyncedChanges()){
      await saveCloudAfterChange('Modifiche salvate', { silentDropboxError: true, immediate: true });
    }else{
      await syncNow({ silentMissingToken: true, autoRecovery: true });
    }
  }, delay);
  return delay;
}

function handleDropboxError(error, showAlert = true){
  const message = dropboxErrorMessage(error);
  if(['DROPBOX_AUTH', 'DROPBOX_REFRESH_AUTH', 'NO_DROPBOX_TOKEN'].includes(error?.message)) setDropboxConnectionState('auth-error');
  else if(isDropboxNetworkError(error)) setDropboxConnectionState('network-error');
  console.error(error);
  const retryIn = scheduleCloudRetry(error);
  if(retryIn){
    const text = retryIn > 0
      ? 'nuovo tentativo automatico tra ' + (retryIn >= 60000 ? Math.round(retryIn / 60000) + ' min' : Math.ceil(retryIn / 1000) + ' s')
      : 'nuovo tentativo automatico in programma';
    // Errore temporaneo: l'app riprova da sola, senza interrompere il lavoro con un avviso.
    setCloudStatus('☁ ' + message + ': ' + text, 'err');
    return;
  }
  setCloudStatus('☁ ' + message, 'err');
  if(showAlert) alert(dropboxAlertMessage(error));
}

function cloudResultMessage(result, fallback){
  if(result?.action === 'merge') return '☁ Dati uniti con l\'altro dispositivo: ' + products.length + ' prodotti';
  if(result?.action === 'download') return '☁ Aggiornato da Dropbox: ' + products.length + ' prodotti';
  if(result?.action === 'created') return '☁ File Dropbox creato: ' + products.length + ' prodotti';
  return fallback;
}

async function saveCloudAfterChange(label, options = {}){
  let localSaved = true;
  try{ await inventoryStorage.flush(); }catch(error){ localSaved = false; }
  if(!hasDropboxCredentials()){
    setCloudStatus(localSaved ? '☁ ' + label + ' locale' : 'Salvataggio locale da riprovare', localSaved ? 'ok' : 'err');
    return { synced: false, skipped: true, localSaved, message: localSaved ? 'Dropbox non collegato' : 'Salvataggio sul dispositivo non riuscito' };
  }
  try{
    setCloudStatus(options.immediate ? '☁ Salvo su Dropbox...' : '☁ Salvo su Dropbox tra pochi secondi...', '');
    const result = await requestCloudPush({ immediate: Boolean(options.immediate) });
    await recordDropboxSyncSuccess();
    setDropboxConnectionState('verified');
    setCloudStatus(cloudResultMessage(result, '☁ ' + label + ' su Dropbox'), 'ok');
    if(result?.changed) refreshViewAfterRemoteChange();
    return { synced: true, localSaved };
  }catch(error){
    handleDropboxError(error, false);
    if(!options.silentDropboxError){
      alert((localSaved ? label + ' salvato sul dispositivo.' : 'Salvataggio sul dispositivo da riprovare. Esporta un backup prima di chiudere.') + '\nDropbox non aggiornato: ' + dropboxAlertMessage(error));
    }
    return { synced: false, localSaved, error, message: dropboxAlertMessage(error) };
  }
}

async function syncNow(options = {}){
  if(!hasDropboxCredentials()){
    setCloudStatus('☁ Token Dropbox mancante', 'err');
    if(!options.silentMissingToken){
      showSettings();
      alert('Collega Dropbox dalle Impostazioni avanzate.');
    }
    return;
  }

  setCloudStatus('☁ Sincronizzo Dropbox...', '');
  try{
    try{ await inventoryStorage.flush(); }catch(error){ showStorageFailure(); }
    const result = await requestCloudSync();
    await inventoryStorage.flush();
    await recordDropboxSyncSuccess();
    setDropboxConnectionState('verified');
    setCloudStatus(cloudResultMessage(result, result?.action === 'upload'
      ? '☁ Caricato su Dropbox: ' + products.length + ' prodotti'
      : '☁ Dropbox gia aggiornato: ' + products.length + ' prodotti'), 'ok');
    if(result?.changed) refreshViewAfterRemoteChange();
    checkDropboxInbox();
  }catch(error){
    handleDropboxError(error, !options.silentMissingToken);
  }
}

async function syncDropboxAutomatically(){
  if(!hasDropboxCredentials() || cloudLoading) return;
  dropboxLastAutoSyncAt = Date.now();
  await syncNow({ silentMissingToken: true, autoSync: true });
}

function startDropboxAutoSync(){
  if(dropboxAutoSyncTimer) clearInterval(dropboxAutoSyncTimer);
  dropboxAutoSyncTimer = setInterval(syncDropboxAutomatically, DROPBOX_AUTO_SYNC_INTERVAL_MS);
}

document.addEventListener('visibilitychange', () => {
  if(document.hidden) return;
  if(!storageReady) return;
  pruneOldImportSessions(false);
  if(inventoryStorage.hasPending()) inventoryStorage.flush().catch(showStorageFailure);
  if(Date.now() - dropboxLastAutoSyncAt >= DROPBOX_AUTO_SYNC_INTERVAL_MS){
    syncDropboxAutomatically();
  }
});

window.addEventListener('online', () => {
  resetCloudRetry();
  syncDropboxAutomatically();
});

function setActive(view){
  document.getElementById('menuProducts')?.classList.toggle('active', view === 'products');
  document.getElementById('menuSuppliers')?.classList.toggle('active', view === 'suppliers');
  document.getElementById('menuSales')?.classList.toggle('active', view === 'sales');
  document.getElementById('menuQuickScan')?.classList.toggle('active', view === 'quickScan');
  document.getElementById('menuTopSales')?.classList.toggle('active', view === 'topSales');
  document.getElementById('menuHistory')?.classList.toggle('active', view === 'history');
  document.getElementById('menuCategories')?.classList.toggle('active', view === 'categories');
  document.getElementById('menuSettings')?.classList.toggle('active', view === 'settings');
}

function setPageVisibility(view){
  document.body.classList.toggle('view-sales', view === 'sales');
  document.body.classList.toggle('view-settings', view === 'settings');
  const pages = {
    products: 'productsPage',
    suppliers: 'suppliersPage',
    sales: 'salesPage',
    quickScan: 'quickScanPage',
    topSales: 'topSalesPage',
    history: 'historyPage',
    categories: 'categoriesPage',
    settings: 'settingsPage'
  };
  Object.entries(pages).forEach(([key, id]) => {
    document.getElementById(id)?.classList.toggle('hidden', key !== view);
  });
  updateLastDropboxSyncDisplay();
}

function setTitle(title, subtitle){
  document.getElementById('pageTitle').innerText = title;
  document.getElementById('pageSubtitle').innerText = subtitle;
}

function showQuickScan(){
  currentView = 'quickScan';
  setActive('quickScan');
  setPageVisibility('quickScan');
  setTitle('Scanner', 'Scansiona per modificare o registrare prodotto');
  const search = document.getElementById('search');
  if(search) search.placeholder = 'SCANSIONA BARCODE PER MODIFICA';
  setQuickScanStatus('Pronto per scansionare.');
  clearMainScannerInput();
  setTimeout(focusMainScannerForNextScan, 80);
}

function showProducts(){
  currentView = 'products';
  setActive('products');
  setPageVisibility('products');
  setTitle('Gestione Prodotti', 'Gestionale Magazzino / 库存管理');
  const search = document.getElementById('search');
  if(search) search.placeholder = 'SCANSIONA / CERCA BARCODE QUI';
  renderProducts();
}

function showSuppliers(){
  currentView = 'suppliers';
  openSupplierFolderName = '';
  setActive('suppliers');
  setPageVisibility('suppliers');
  setTitle('Fornitori', 'Cartelle fornitori / 供应商文件夹');
  renderSupplierFolders();
}

function showSales(){
  currentView = 'sales';
  setActive('sales');
  setPageVisibility('sales');
  setTitle('Vendite', 'Scansiona prodotti e conferma la vendita');
  const search = document.getElementById('search');
  if(search) search.placeholder = 'SCANSIONA BARCODE PER VENDITA';
  updateSaleBuyPriceToggle();
  renderSaleCart();
  renderSaleSearchResults();
  if(currentSaleBarcode && productForBarcode(currentSaleBarcode)){
    renderSaleCurrentProduct(productForBarcode(currentSaleBarcode), currentSaleBarcode);
  }else{
    clearSaleCurrentProduct();
  }
  prepareScannerForSalesEntry();
}

function showTopSales(){
  currentView = 'topSales';
  setActive('topSales');
  setPageVisibility('topSales');
  setTitle('Più venduti', 'Classifica prodotti e fornitori venduti');
  const search = document.getElementById('search');
  if(search) search.placeholder = 'SCANSIONA / CERCA BARCODE QUI';
  setupSalesDefaultDates();
  renderSalesManualOptions();
  renderSalesStats();
}

function showHistory(){
  currentView = 'history';
  setActive('history');
  setPageVisibility('history');
  setTitle('Cronologia importazioni', 'Importazioni suddivise per file / 导入记录');
  renderImportSessions();
}

function showCategories(){
  currentView = 'categories';
  openCategoryFolderName = '';
  setActive('categories');
  setPageVisibility('categories');
  setTitle('Categorie', 'Prodotti per categoria / 产品类别');
  renderCategoryFolders();
}

function showSettings(){
  currentView = 'settings';
  setActive('settings');
  setPageVisibility('settings');
  setTitle('Impostazioni', 'Dropbox / 云端设置');
  const appKeyInput = document.getElementById('dropboxAppKey');
  const refreshInput = document.getElementById('dropboxRefreshToken');
  const tokenInput = document.getElementById('dropboxToken');
  const pathInput = document.getElementById('dropboxPath');
  const backupFolderInput = document.getElementById('dropboxBackupFolder');
  if(appKeyInput) appKeyInput.value = getDropboxAppKey();
  if(refreshInput) refreshInput.value = getDropboxRefreshToken();
  if(tokenInput) tokenInput.value = getDropboxToken();
  if(pathInput) pathInput.value = getDropboxPath();
  if(backupFolderInput) backupFolderInput.value = getDropboxBackupFolder();
  const categorizerInput = document.getElementById('categorizerApiKey');
  if(categorizerInput) categorizerInput.value = textValue(inventoryStorage.getItem(CATEGORIZER_API_KEY_KEY));
  updateDropboxAccountStatus();
  updateDropboxRedirectHint();
  resetFolderPicker(getDropboxBackupFolder());
  setFolderPickerStatus(
    hasDropboxCredentials()
      ? 'Apri le impostazioni avanzate per scegliere la cartella backup.'
      : 'Configura il collegamento Dropbox nelle impostazioni avanzate.'
  );
  if(document.getElementById('dropboxAdvanced')?.open) loadDropboxFolderPicker();
}

function renderCurrentView(){
  if(currentView === 'suppliers'){
    if(openSupplierFolderName && groupProductsBy(supplierNameOf)[openSupplierFolderName]){
      openSupplierFolder(openSupplierFolderName);
    }else{
      renderSupplierFolders();
    }
  }
  else if(currentView === 'sales') showSales();
  else if(currentView === 'quickScan') showQuickScan();
  else if(currentView === 'topSales') showTopSales();
  else if(currentView === 'history') renderImportSessions();
  else if(currentView === 'categories'){
    if(openCategoryFolderName && groupProductsBy(categoryNameOf)[openCategoryFolderName]){
      openCategoryFolder(openCategoryFolderName);
    }else{
      renderCategoryFolders();
    }
  }
  else if(currentView === 'settings') showSettings();
  else renderProducts();
}

function productMatchesSearch(p, search){
  return [getBarcode(p), getName(p), getSupplier(p), getCategory(p), getQuantity(p)]
    .some(value => String(value).toLowerCase().includes(search));
}

function invalidateProductBarcodeIndex(){
  productBarcodeIndexCache = null;
}

function productBarcodeIndex(){
  if(productBarcodeIndexCache) return productBarcodeIndexCache;
  const map = new Map();
  products.forEach((product, index) => {
    const code = getBarcode(product);
    if(code && !map.has(code)) map.set(code, index);
  });
  productBarcodeIndexCache = map;
  return map;
}

function productIndexByBarcode(barcode){
  const code = String(barcode || '');
  if(!code) return -1;
  const map = productBarcodeIndex();
  return map.has(code) ? map.get(code) : -1;
}

function productForBarcode(barcode){
  const index = productIndexByBarcode(barcode);
  return index >= 0 ? products[index] : null;
}

function setSaleStatus(text, type = ''){
  const el = document.getElementById('saleStatus');
  if(!el) return;
  el.className = 'sale-status' + (type ? ' ' + type : '');
  el.innerText = text;
}

function clearSaleAddedStatusIfCartEmpty(){
  const el = document.getElementById('saleStatus');
  if(!el || saleCartTotal()) return;
  const currentText = textValue(el.innerText);
  if(currentText.startsWith('Aggiunto al carrello:')){
    setSaleStatus('Carrello vendita vuoto.');
  }
}

function clearSaleCurrentProduct(){
  const box = document.getElementById('saleCurrentProduct');
  currentSaleBarcode = '';
  if(!box) return;
  box.innerHTML = '';
  box.classList.add('hidden');
}

function clearMainScannerInput(expectedValue = null){
  const search = document.getElementById('search');
  clearSaleScannerSearchTimer();
  if(!search) return;
  const expected = expectedValue === null ? null : textValue(expectedValue);
  if(expected !== null && textValue(search.value) !== expected) return;
  search.value = '';
  __barcodeLastValue = '';
}

function focusMainScannerForNextScan(){
  const search = document.getElementById('search');
  if(!search || !['products', 'sales', 'quickScan'].includes(currentView) || __modalOpen()) return;
  search.focus({ preventScroll: true });
}

function prepareScannerForNextSaleScan(){
  clearMainScannerInput();
  clearSaleSearchResults(true);
  focusMainScannerForNextScan();
  setTimeout(focusMainScannerForNextScan, 80);
  setTimeout(focusMainScannerForNextScan, 250);
}

function prepareScannerForSalesEntry(){
  clearMainScannerInput();
  focusMainScannerForNextScan();
  setTimeout(focusMainScannerForNextScan, 80);
  setTimeout(focusMainScannerForNextScan, 250);
}

function hideSalesBuyPrice(){
  return inventoryStorage.getItem(SALES_HIDE_BUY_PRICE_KEY) === '1';
}

function setSalesBuyPriceHidden(hidden){
  inventoryStorage.setItem(SALES_HIDE_BUY_PRICE_KEY, hidden ? '1' : '0');
}

function updateSaleBuyPriceToggle(){
  const button = document.getElementById('saleBuyPriceToggle');
  const hidden = hideSalesBuyPrice();
  document.body.classList.toggle('sales-buy-hidden', hidden);
  if(!button) return;
  button.innerText = hidden ? 'Mostra acquisto' : 'Nascondi acquisto';
  button.classList.toggle('active', hidden);
  button.setAttribute('aria-pressed', hidden ? 'true' : 'false');
}

function toggleSaleBuyPriceVisibility(){
  setSalesBuyPriceHidden(!hideSalesBuyPrice());
  updateSaleBuyPriceToggle();
  renderSaleCart();
  renderSaleSearchResults();
  const product = productForBarcode(currentSaleBarcode);
  if(product) renderSaleCurrentProduct(product, currentSaleBarcode);
}

function renderUnregisteredSaleProduct(barcode){
  const code = textValue(barcode);
  const box = document.getElementById('saleSearchResults');
  clearSaleCurrentProduct();
  setSaleStatus('Prodotto non registrato.', 'err');
  if(!box) return;
  box.innerHTML = `
    <div class="sale-unregistered-box">
      <div>
        <strong>Prodotto non registrato</strong>
        <span>${escapeHTML(code || 'Barcode non trovato')}</span>
      </div>
      <button type="button" data-register-sale-barcode="${escapeAttr(code)}">Registra prodotto</button>
    </div>`;
  clearMainScannerInput(code);
}

function renderSaleCurrentProduct(product, barcode){
  const box = document.getElementById('saleCurrentProduct');
  if(!box || !product) return;
  const code = textValue(barcode || getBarcode(product));
  const supplier = getSupplier(product) || '-';
  const buyPrice = buyPriceDisplayHTML(product);
  const cartQty = Number(saleCart[code] || 0);
  const showBuyPrice = !hideSalesBuyPrice();
  currentSaleBarcode = code;
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="sale-current-label">Ultimo prodotto scansionato</div>
    <div class="sale-current-main">
      <div>
        <div class="sale-current-name">${escapeHTML(getName(product) || 'Prodotto senza nome')}</div>
        <div class="sale-current-barcode">${escapeHTML(code)}</div>
        <div class="sale-current-supplier">Fornitore: <strong>${escapeHTML(supplier)}</strong></div>
      </div>
      <div class="sale-current-prices">
        ${showBuyPrice ? `<div><span>Acquisto</span><strong>${buyPrice}</strong></div>` : ''}
        <div class="sale-current-sell-price"><span>Vendita</span><strong>${sellPriceDisplayHTML(product)}</strong></div>
        <div><span>Nel carrello</span><strong>${cartQty}</strong></div>
        <button class="edit-btn sale-current-edit" data-sale-edit-barcode="${escapeAttr(code)}">Modifica</button>
      </div>
    </div>`;
}

function saleCartTotal(){
  return Object.values(saleCart).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
}

function salePriceNumber(value){
  const raw = textValue(value).replace(/[^\d,.-]/g, '');
  if(!raw) return 0;
  let normalized = raw;
  const commaIndex = raw.lastIndexOf(',');
  const dotIndex = raw.lastIndexOf('.');
  if(commaIndex >= 0 && dotIndex >= 0){
    normalized = commaIndex > dotIndex
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw.replace(/,/g, '');
  }else if(commaIndex >= 0){
    normalized = raw.replace(',', '.');
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function autoSellPriceNumberFromBuy(buyValue){
  const buy = salePriceNumber(buyValue);
  if(!Number.isFinite(buy) || buy <= 0) return '';
  const rules = [
    [0.40, 1.20],
    [0.60, 1.50],
    [0.70, 1.60],
    [0.80, 1.80],
    [1.20, 2.50],
    [1.70, 3.80],
    [2.20, 4.50],
    [2.50, 5.50],
    [2.80, 6.50],
    [3.20, 6.80],
    [3.50, 7.50],
    [4.00, 8.50],
    [4.50, 9.50]
  ];
  for(const [limit, sell] of rules){
    if(buy <= limit) return sell;
  }
  return (buy * 2) + 1;
}

function roundAutoSellPriceDecimal(price){
  const number = Number(price);
  if(!Number.isFinite(number)) return '';
  const cents = Math.round(number * 100);
  const remainder = cents % 10;
  const roundedCents = cents - remainder + (remainder >= 4 ? 10 : 0);
  return roundedCents / 100;
}

function autoSellPriceTextFromBuy(buyValue){
  const price = autoSellPriceNumberFromBuy(buyValue);
  if(price === '') return '';
  const roundedPrice = roundAutoSellPriceDecimal(price);
  const fixed = Number(roundedPrice).toFixed(2);
  return fixed.endsWith('.00') ? String(Math.round(Number(price))) : fixed;
}

function updateSellPriceFromBuy(prefix){
  const buyInput = document.getElementById(prefix + 'Buy');
  const sellInput = document.getElementById(prefix + 'Sell');
  const lockInput = document.getElementById(prefix + 'PriceLocked');
  if(!buyInput || !sellInput) return;
  if(lockInput && lockInput.checked) return;
  autoSellPriceUpdating = true;
  try{
    sellInput.value = autoSellPriceTextFromBuy(buyInput.value);
  }finally{
    autoSellPriceUpdating = false;
  }
}

function lockSellPriceAfterManualEdit(prefix){
  if(autoSellPriceUpdating) return;
  const sellInput = document.getElementById(prefix + 'Sell');
  const lockInput = document.getElementById(prefix + 'PriceLocked');
  if(!sellInput || !lockInput) return;
  if(textValue(sellInput.value)) lockInput.checked = true;
}

function installAutoSellPriceFromBuy(){
  ['new', 'edit'].forEach(prefix => {
    const buyInput = document.getElementById(prefix + 'Buy');
    if(buyInput && buyInput.dataset.autoSellPrice !== '1'){
      buyInput.dataset.autoSellPrice = '1';
      buyInput.addEventListener('input', () => updateSellPriceFromBuy(prefix));
    }

    const sellInput = document.getElementById(prefix + 'Sell');
    if(sellInput && sellInput.dataset.manualPriceLock !== '1'){
      sellInput.dataset.manualPriceLock = '1';
      sellInput.addEventListener('input', () => lockSellPriceAfterManualEdit(prefix));
      sellInput.addEventListener('change', () => lockSellPriceAfterManualEdit(prefix));
    }

    const lockInput = document.getElementById(prefix + 'PriceLocked');
    if(lockInput && lockInput.dataset.autoSellPrice !== '1'){
      lockInput.dataset.autoSellPrice = '1';
      lockInput.addEventListener('change', () => {
        if(!lockInput.checked) updateSellPriceFromBuy(prefix);
      });
    }
  });
}

function formatPriceDisplay(value, fallback = '-'){
  const raw = textValue(value);
  if(!raw) return fallback;
  const numericPart = raw.replace(/[^\d,.-]/g, '');
  if(!numericPart || numericPart === '-' || numericPart === ',' || numericPart === '.') return raw;
  const number = salePriceNumber(raw);
  if(!Number.isFinite(number)) return raw;
  return number.toFixed(2);
}

function sellPriceDisplayHTML(product, fallback = '-'){
  if(!product) return escapeHTML(fallback);
  const price = formatPriceDisplay(getSell(product), fallback);
  const lock = getPriceLocked(product) ? ' <span class="price-lock-icon" title="Prezzo vendita bloccato">🔒</span>' : '';
  return `${escapeHTML(price)}${lock}`;
}

function buyPriceDisplayHTML(product, fallback = '-'){
  if(!product) return escapeHTML(fallback);
  const price = formatPriceDisplay(getBuy(product), fallback);
  const trend = getBuyPriceTrend(product);
  if(!trend) return escapeHTML(price);
  const label = trend === 'up' ? 'Prezzo acquisto aumentato' : 'Prezzo acquisto abbassato';
  const arrow = trend === 'up' ? '▲' : '▼';
  const previous = formatPriceDisplay(getBuyPricePrevious(product), '');
  const change = formatSignedPriceChange(getBuyPriceChange(product));
  const changedAt = formatDate(getBuyPriceChangedAt(product));
  const detailTitle = change ? `${label}: ${change}${changedAt ? ' - ' + changedAt : ''}` : `${label}: clicca per dettagli`;
  return `<span class="buy-price-with-trend">${escapeHTML(price)}<button type="button" class="buy-price-trend ${trend}" data-buy-price-trend="${escapeAttr(trend)}" data-buy-previous="${escapeAttr(previous)}" data-buy-current="${escapeAttr(price)}" data-buy-change="${escapeAttr(change)}" data-buy-date="${escapeAttr(changedAt)}" title="${escapeAttr(detailTitle)}" aria-label="${escapeAttr(detailTitle)}">${arrow}</button></span>`;
}

function buyPriceChangeData(oldProduct, newProduct, changedAt = new Date().toISOString()){
  const oldBuy = salePriceNumber(getBuy(oldProduct));
  const newBuy = salePriceNumber(getBuy(newProduct));
  if(!Number.isFinite(oldBuy) || !Number.isFinite(newBuy) || oldBuy <= 0 || newBuy <= 0){
    return emptyBuyPriceChangeData();
  }
  const diff = newBuy - oldBuy;
  if(Math.abs(diff) < 0.0001) return emptyBuyPriceChangeData();
  return {
    buyPriceTrend: diff > 0 ? 'up' : 'down',
    buyPricePrevious: oldBuy.toFixed(2),
    buyPriceChange: diff.toFixed(2),
    buyPriceChangedAt: changedAt
  };
}

function emptyBuyPriceChangeData(){
  return { buyPriceTrend: '', buyPricePrevious: '', buyPriceChange: '', buyPriceChangedAt: '' };
}

function formatSignedPriceChange(value){
  const raw = textValue(value);
  if(!raw) return '';
  const number = salePriceNumber(raw);
  if(!Number.isFinite(number) || Math.abs(number) < 0.0001) return '';
  return `${number > 0 ? '+' : '-'}${Math.abs(number).toFixed(2)}`;
}

function preserveBuyPriceTrendIfSame(oldProduct, newProduct){
  const oldTrend = getBuyPriceTrend(oldProduct);
  if(!oldTrend) return '';
  const oldBuy = salePriceNumber(getBuy(oldProduct));
  const newBuy = salePriceNumber(getBuy(newProduct));
  if(!Number.isFinite(oldBuy) || !Number.isFinite(newBuy)) return '';
  return Math.abs(newBuy - oldBuy) < 0.0001 ? oldTrend : '';
}

function preserveBuyPriceChangeDataIfSame(oldProduct, newProduct){
  if(!getBuyPriceTrend(oldProduct)) return emptyBuyPriceChangeData();
  const oldBuy = salePriceNumber(getBuy(oldProduct));
  const newBuy = salePriceNumber(getBuy(newProduct));
  if(!Number.isFinite(oldBuy) || !Number.isFinite(newBuy)) return emptyBuyPriceChangeData();
  if(Math.abs(newBuy - oldBuy) >= 0.0001) return emptyBuyPriceChangeData();
  return {
    buyPriceTrend: getBuyPriceTrend(oldProduct),
    buyPricePrevious: getBuyPricePrevious(oldProduct),
    buyPriceChange: getBuyPriceChange(oldProduct),
    buyPriceChangedAt: getBuyPriceChangedAt(oldProduct)
  };
}

function showBuyPriceTrendDetails(button){
  if(!button) return;
  closeBuyPriceTrendDetails();
  const trend = button.dataset.buyPriceTrend;
  const previous = textValue(button.dataset.buyPrevious);
  const current = textValue(button.dataset.buyCurrent);
  const change = textValue(button.dataset.buyChange);
  const date = textValue(button.dataset.buyDate);
  const direction = trend === 'down' ? 'abbassato' : 'aumentato';
  const directionClass = trend === 'down' ? 'down' : 'up';
  const box = document.createElement('div');
  box.className = `buy-price-popover ${directionClass}`;
  box.innerHTML = previous && current && change
    ? `<div class="buy-price-popover-title">Prezzo acquisto ${escapeHTML(direction)}</div>
       <div class="buy-price-popover-grid">
         <span>Prima</span><strong>${escapeHTML(previous)}</strong>
         <span>Ora</span><strong>${escapeHTML(current)}</strong>
         <span>Differenza</span><strong>${escapeHTML(change)}</strong>
         <span>Data</span><strong>${escapeHTML(date || 'Dalla prossima importazione')}</strong>
       </div>`
    : `<div class="buy-price-popover-title">Dettaglio non disponibile</div>
       <div class="buy-price-popover-note">Sara disponibile dal prossimo import fatto con questa versione.</div>`;
  document.body.appendChild(box);
  buyPriceTrendPopover = box;
  button.setAttribute('aria-expanded', 'true');
  const buttonRect = button.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();
  let left = buttonRect.right + 8;
  let leftOfButton = false;
  if(left + boxRect.width > window.innerWidth - 8){
    left = buttonRect.left - boxRect.width - 8;
    leftOfButton = true;
  }
  if(left < 8) left = 8;
  let top = buttonRect.top + (buttonRect.height / 2) - (boxRect.height / 2);
  if(top + boxRect.height > window.innerHeight - 8) top = window.innerHeight - boxRect.height - 8;
  if(top < 8) top = 8;
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.classList.toggle('left-of-button', leftOfButton);
  box.dataset.ownerTrendButton = '1';
}

function closeBuyPriceTrendDetails(){
  if(!buyPriceTrendPopover) return;
  document.querySelectorAll('[data-buy-price-trend][aria-expanded="true"]').forEach(button => button.setAttribute('aria-expanded', 'false'));
  buyPriceTrendPopover.remove();
  buyPriceTrendPopover = null;
}

function showBuyPriceTrendDetailsAlertFallback(button){
  if(!button) return;
  const trend = button.dataset.buyPriceTrend;
  const previous = textValue(button.dataset.buyPrevious);
  const current = textValue(button.dataset.buyCurrent);
  const change = textValue(button.dataset.buyChange);
  const date = textValue(button.dataset.buyDate);
  const direction = trend === 'down' ? 'abbassato' : 'aumentato';
  if(!previous || !current || !change){
    alert('Dettaglio non disponibile per questa freccia. Sara disponibile dal prossimo import fatto con questa versione.');
    return;
  }
  alert(`Prezzo acquisto ${direction}\nPrima: ${previous}\nOra: ${current}\nDifferenza: ${change}${date ? '\nData: ' + date : ''}`);
}

function saleMoney(value){
  return '€ ' + Number(value || 0).toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function stockQuantityNumber(value){
  const raw = textValue(value).replace(/[^\d,.-]/g, '');
  if(!raw) return 0;
  let normalized = raw;
  const commaIndex = raw.lastIndexOf(',');
  const dotIndex = raw.lastIndexOf('.');
  if(commaIndex >= 0 && dotIndex >= 0){
    normalized = commaIndex > dotIndex
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw.replace(/,/g, '');
  }else if(commaIndex >= 0){
    normalized = raw.replace(',', '.');
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function formatStockQuantity(value){
  const number = Number(value || 0);
  if(!Number.isFinite(number)) return '0';
  return Number.isInteger(number)
    ? String(number)
    : String(Number(number.toFixed(3))).replace('.', ',');
}

function adjustProductQuantitiesForSaleItems(items, direction){
  let changed = 0;
  (items || []).forEach(item => {
    const barcode = textValue(item.barcode);
    const qty = Number(item.qty) || 0;
    if(!barcode || qty <= 0) return;
    const index = productIndexByBarcode(barcode);
    if(index < 0) return;
    const current = stockQuantityNumber(getQuantity(products[index]));
    const next = current + (Number(direction) * qty);
    const quantity = formatStockQuantity(next);
    products[index] = canonicalProduct({
      ...products[index],
      quantity,
      quantita: quantity,
      'quantità': quantity
    });
    changed += qty;
  });
  return changed;
}

function updateSaleBottomTotal(total = 0){
  const amount = document.getElementById('saleBottomTotalAmount');
  if(amount) amount.innerText = saleMoney(total);
}

function saleCartSellTotal(items){
  return items.reduce((sum, item) => {
    const sellPrice = item.product ? salePriceNumber(getSell(item.product)) : 0;
    return sum + (sellPrice * item.qty);
  }, 0);
}

function saleProductSortMode(){
  return document.querySelector('.sale-order-btn.active')?.dataset.saleOrderMode || 'last-first';
}

function setSaleProductSortMode(mode){
  const nextMode = mode === 'first-last' ? 'first-last' : 'last-first';
  document.querySelectorAll('.sale-order-btn').forEach(btn => {
    const active = btn.dataset.saleOrderMode === nextMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  renderSaleCart();
}

function touchSaleCartOrder(barcode){
  const code = textValue(barcode);
  if(!code) return;
  saleCartOrder = [code, ...saleCartOrder.filter(item => item !== code)];
}

function orderedSaleCartRows(rows){
  saleCartOrder = normalizeSaleCartOrder(saleCartOrder, saleCart);
  const rowByBarcode = new Map(rows.map(row => [row.barcode, row]));
  const ordered = saleCartOrder
    .map(barcode => rowByBarcode.get(barcode))
    .filter(Boolean);
  return saleProductSortMode() === 'first-last' ? [...ordered].reverse() : ordered;
}

function addProductIndexToSaleCart(index, qty = 1){
  if(index < 0 || index >= products.length) return false;
  return addBarcodeToSaleCart(getBarcode(products[index]), qty);
}

function editSaleProductByBarcode(barcode){
  const code = textValue(barcode);
  const index = productIndexByBarcode(code);
  if(index < 0){
    setSaleStatus('Prodotto non trovato per modifica: ' + code, 'err');
    return;
  }
  openEditModal(index);
}

function addBarcodeToSaleCart(barcode, qty = 1){
  const code = textValue(barcode);
  if(!code) return false;
  const product = productForBarcode(code);
  if(!product){
    renderUnregisteredSaleProduct(code);
    return false;
  }
  saleCart[code] = Math.max(0, Number(saleCart[code] || 0) + Number(qty || 1));
  touchSaleCartOrder(code);
  persistSaleCart();
  renderSaleCart();
  renderSalesStats();
  renderSaleCurrentProduct(product, code);
  setSaleStatus('Aggiunto al carrello: ' + (getName(product) || code), 'ok');
  return true;
}

function prepareSalesAfterProductSave(product){
  if(currentView !== 'sales' || !product) return;
  const code = getBarcode(product);
  clearMainScannerInput();
  clearSaleSearchResults(true);
  if(code){
    currentSaleBarcode = code;
    renderSaleCurrentProduct(product, code);
  }
  setSaleStatus('Prodotto salvato. Scansiona per aggiungerlo al carrello.', 'ok');
  setTimeout(() => {
    const search = document.getElementById('search');
    if(search) search.focus({ preventScroll: true });
  }, 80);
}

function changeSaleCartQty(barcode, delta){
  const code = textValue(barcode);
  if(!code || !saleCart[code]) return;
  saleCart[code] = Math.max(0, Number(saleCart[code] || 0) + delta);
  if(saleCart[code] <= 0){
    delete saleCart[code];
    saleCartOrder = saleCartOrder.filter(item => item !== code);
  }
  persistSaleCart();
  renderSaleCart();
  const product = productForBarcode(code);
  if(product && saleCart[code]) renderSaleCurrentProduct(product, code);
  else clearSaleCurrentProduct();
}

function removeSaleCartItem(barcode){
  const code = textValue(barcode);
  if(!code) return;
  delete saleCart[code];
  saleCartOrder = saleCartOrder.filter(item => item !== code);
  persistSaleCart();
  renderSaleCart();
  clearSaleCurrentProduct();
}

function selectedSaleCartBarcodes(){
  return Array.from(new Set(Array.from(document.querySelectorAll('.sale-cart-checkbox:checked'))
    .map(cb => cb.dataset.barcode)
    .filter(Boolean)));
}

function updateSaleCartSelectionUI(){
  const btn = document.getElementById('toggleSaleCartSelectBtn');
  if(btn) btn.innerText = saleCartAllSelected ? 'Deseleziona carrello' : 'Seleziona carrello';
}

function toggleSaleCartSelection(){
  saleCartAllSelected = !saleCartAllSelected;
  document.querySelectorAll('.sale-cart-checkbox').forEach(cb => cb.checked = saleCartAllSelected);
  updateSaleCartSelectionUI();
}

function deleteSelectedSaleCartItems(){
  const selected = selectedSaleCartBarcodes();
  if(!selected.length){
    setSaleStatus('Seleziona almeno un prodotto da eliminare.', 'err');
    return;
  }
  selected.forEach(barcode => delete saleCart[barcode]);
  saleCartOrder = saleCartOrder.filter(barcode => !selected.includes(barcode));
  saleCartAllSelected = false;
  persistSaleCart();
  renderSaleCart();
  clearSaleCurrentProduct();
  setSaleStatus('Prodotti selezionati eliminati dal carrello.', 'ok');
}

function clearSaleCart(){
  if(!saleCartTotal()){
    setSaleStatus('Carrello gia vuoto.');
    prepareScannerForNextSaleScan();
    return;
  }
  saleCartAllSelected = false;
  saleCart = {};
  saleCartOrder = [];
  persistSaleCart();
  renderSaleCart();
  clearSaleCurrentProduct();
  prepareScannerForNextSaleScan();
  setSaleStatus('Carrello svuotato.', 'ok');
}

async function confirmSaleCart(){
  const items = Object.entries(saleCart)
    .map(([barcode, qty]) => ({ barcode, qty: Number(qty) || 0 }))
    .filter(item => item.barcode && item.qty > 0)
    .map(saleItemWithPrice);
  if(!items.length){
    setSaleStatus('Aggiungi almeno un prodotto prima di confermare.', 'err');
    prepareScannerForNextSaleScan();
    return;
  }

  const total = items.reduce((sum, item) => sum + item.qty, 0);

  salesRecords.unshift({
    id: uniqueRecordId('sale_'),
    time: new Date().toISOString(),
    items
  });
  adjustProductQuantitiesForSaleItems(items, -1);
  saleCartAllSelected = false;
  saleCart = {};
  saleCartOrder = [];
  persistProducts(false);
  persistSalesRecords(true);
  persistSaleCart();
  renderSaleCart();
  clearSaleCurrentProduct();
  prepareScannerForNextSaleScan();
  renderSalesStats();
  const cloudResult = await saveCloudAfterChange('Vendita salvata', { silentDropboxError: true });
  const saleMessage = cloudResult.synced ? 'Vendita confermata e sincronizzata.'
    : cloudResult.localSaved ? 'Vendita confermata sul dispositivo.'
    : 'Vendita in attesa di salvataggio. Esporta un backup prima di chiudere.';
  setSaleStatus(saleMessage, cloudResult.synced ? 'ok' : cloudResult.localSaved ? '' : 'err');
  prepareScannerForNextSaleScan();
}

function saleSearchMatches(query){
  const search = String(query || '').toLowerCase();
  if(!search) return [];
  const matches = [];
  products.forEach((product, index) => {
    if(productMatchesSearch(product, search)) matches.push({ product, index });
  });
  return matches.slice(0, 25);
}

function saleBarcodePrefixMatches(code){
  const cleanCode = textValue(code).toLowerCase();
  if(cleanCode.length < 8) return [];
  const matches = [];
  products.forEach((product, index) => {
    const barcode = getBarcode(product).toLowerCase();
    if(barcode && barcode !== cleanCode && barcode.startsWith(cleanCode)){
      matches.push({ product, index });
    }
  });
  return matches.slice(0, 25);
}

function processSaleScannerLookup(code){
  const value = textValue(code);
  if(!value) return;

  const exactIndex = productIndexByBarcode(value);
  if(exactIndex >= 0){
    addProductIndexToSaleCart(exactIndex);
    clearSaleSearchResults(true);
    clearMainScannerInput(value);
    return;
  }

  const prefixMatches = saleBarcodePrefixMatches(value);
  if(prefixMatches.length === 1){
    addProductIndexToSaleCart(prefixMatches[0].index);
    clearSaleSearchResults(true);
    clearMainScannerInput(value);
    return;
  }

  clearSaleCurrentProduct();
  if(prefixMatches.length > 1){
    setSaleStatus(`Trovati ${prefixMatches.length} prodotti con questo barcode. Scegli quale aggiungere.`, 'err');
  }else{
    setSaleStatus('Prodotto non registrato o barcode non completo.', 'err');
  }
  renderSaleSearchResults(value);
  clearMainScannerInput(value);
}

function renderSaleSearchResults(query = null){
  const box = document.getElementById('saleSearchResults');
  if(!box) return;
  const inputValue = document.getElementById('saleProductSearch')?.value || '';
  const search = query === null ? inputValue : query;
  const matches = saleSearchMatches(search);
  if(!String(search || '').trim()){
    box.innerHTML = '';
    return;
  }
  if(!matches.length){
    renderUnregisteredSaleProduct(search);
    return;
  }
  const showBuyPrice = !hideSalesBuyPrice();
  box.innerHTML = `<div class="table-card"><table><thead><tr><th>Barcode</th><th>Prodotto</th><th>Fornitore</th>${showBuyPrice ? '<th>Acquisto</th>' : ''}<th class="sell-price-header">Vendita</th><th>Azioni</th></tr></thead><tbody>
    ${matches.map(item => {
      const p = item.product;
      const barcode = getBarcode(p);
      return `<tr>
        <td>${escapeHTML(barcode)}</td>
        <td>${escapeHTML(getName(p))}</td>
        <td>${escapeHTML(getSupplier(p) || '-')}</td>
        ${showBuyPrice ? `<td>${buyPriceDisplayHTML(p)}</td>` : ''}
        <td class="sell-price-cell">${sellPriceDisplayHTML(p)}</td>
        <td><div class="action-buttons">
          <button class="edit-btn" data-sale-add-index="${item.index}" data-barcode="${escapeAttr(barcode)}">Aggiungi</button>
          <button class="edit-btn" data-sale-edit-barcode="${escapeAttr(barcode)}">Modifica</button>
        </div></td>
      </tr>`;
    }).join('')}
  </tbody></table></div>`;
}

function clearSaleSearchResults(clearInput = false){
  const box = document.getElementById('saleSearchResults');
  if(box) box.innerHTML = '';
  if(clearInput){
    const input = document.getElementById('saleProductSearch');
    if(input) input.value = '';
  }
}

function addFirstSaleSearchResult(){
  const query = document.getElementById('saleProductSearch')?.value || '';
  const first = saleSearchMatches(query)[0];
  if(!first){
    setSaleStatus('Cerca un prodotto prima di aggiungere.', 'err');
    return;
  }
  addProductIndexToSaleCart(first.index);
}

function renderSaleCart(){
  const count = document.getElementById('saleCartCount');
  if(count) count.innerText = saleCartTotal() + ' pezzi';
  updateSaleCartSelectionUI();
  const box = document.getElementById('saleCartBox');
  if(!box) return;
  const items = orderedSaleCartRows(Object.entries(saleCart)
    .filter(([, qty]) => Number(qty) > 0)
    .map(([barcode, qty]) => ({ barcode, qty: Number(qty), product: productForBarcode(barcode) })));
  const totalSell = saleCartSellTotal(items);
  const showBuyPrice = !hideSalesBuyPrice();
  updateSaleBottomTotal(totalSell);
  if(!items.length){
    saleCartAllSelected = false;
    updateSaleCartSelectionUI();
    clearSaleCurrentProduct();
    clearSaleAddedStatusIfCartEmpty();
    box.innerHTML = '<div class="empty-row">Carrello vendita vuoto</div>';
    return;
  }
  const desktopRows = items.map(item => {
    const supplier = item.product ? (getSupplier(item.product) || '-') : '-';
    return `<tr>
      <td><input type="checkbox" class="sale-cart-checkbox" data-barcode="${escapeAttr(item.barcode)}" ${saleCartAllSelected ? 'checked' : ''}></td>
      <td>${escapeHTML(item.barcode)}</td>
      <td>${escapeHTML(item.product ? getName(item.product) : 'Prodotto non trovato')}</td>
      <td>${escapeHTML(supplier)}</td>
      ${showBuyPrice ? `<td>${buyPriceDisplayHTML(item.product)}</td>` : ''}
      <td>${sellPriceDisplayHTML(item.product)}</td>
      <td>${item.qty}</td>
      <td><div class="action-buttons">
        <button class="edit-btn sale-square-action" data-sale-cart-action="minus" data-barcode="${escapeAttr(item.barcode)}">-</button>
        <button class="edit-btn sale-square-action" data-sale-cart-action="plus" data-barcode="${escapeAttr(item.barcode)}">+</button>
        <button class="edit-btn" data-sale-edit-barcode="${escapeAttr(item.barcode)}">Modifica</button>
        <button class="delete-btn" data-sale-cart-action="remove" data-barcode="${escapeAttr(item.barcode)}">Rimuovi</button>
      </div></td>
    </tr>`;
  }).join('');
  const mobileCards = items.map(item => {
    const supplier = item.product ? (getSupplier(item.product) || '-') : '-';
    const productName = item.product ? getName(item.product) : 'Prodotto non trovato';
    return `<div class="sale-cart-mobile-card">
      <div class="sale-mobile-card-top">
        <label class="sale-mobile-select"><input type="checkbox" class="sale-cart-checkbox" data-barcode="${escapeAttr(item.barcode)}" ${saleCartAllSelected ? 'checked' : ''}> Seleziona</label>
        <strong>${escapeHTML(item.qty)} pz</strong>
      </div>
      <div class="sale-mobile-name">${escapeHTML(productName)}</div>
      <div class="sale-mobile-grid">
        <span>Barcode</span><strong>${escapeHTML(item.barcode)}</strong>
        <span>Fornitore</span><strong>${escapeHTML(supplier)}</strong>
        ${showBuyPrice ? `<span>Acquisto</span><strong>${buyPriceDisplayHTML(item.product)}</strong>` : ''}
        <span>Vendita</span><strong class="sale-mobile-sell">${sellPriceDisplayHTML(item.product)}</strong>
        <span>Qta</span><strong>${item.qty}</strong>
      </div>
      <div class="sale-mobile-actions">
        <button class="edit-btn sale-square-action" data-sale-cart-action="minus" data-barcode="${escapeAttr(item.barcode)}">-</button>
        <button class="edit-btn sale-square-action" data-sale-cart-action="plus" data-barcode="${escapeAttr(item.barcode)}">+</button>
        <button class="edit-btn" data-sale-edit-barcode="${escapeAttr(item.barcode)}">Modifica</button>
        <button class="delete-btn" data-sale-cart-action="remove" data-barcode="${escapeAttr(item.barcode)}">Rimuovi</button>
      </div>
    </div>`;
  }).join('');
  box.innerHTML = `<div class="table-card sale-cart-desktop-table"><table><thead><tr><th></th><th>Barcode</th><th>Prodotto</th><th>Fornitore</th>${showBuyPrice ? '<th>Acquisto</th>' : ''}<th>Vendita</th><th>Qta</th><th>Azioni</th></tr></thead><tbody>
    ${desktopRows}
  </tbody></table></div>
  <div class="sale-cart-mobile-list">${mobileCards}</div>`;
}

function dateInputValue(date){
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function startOfDay(date){
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function endOfDay(date){
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

function setupSalesDefaultDates(){
  const from = document.getElementById('salesDateFrom');
  const to = document.getElementById('salesDateTo');
  const quick = document.getElementById('salesQuickRange');
  if(from && to && quick && !from.value && !to.value){
    quick.value = 'today';
    applySalesQuickRange(false);
  }
}

function applySalesQuickRange(render = true){
  const quick = document.getElementById('salesQuickRange');
  const from = document.getElementById('salesDateFrom');
  const to = document.getElementById('salesDateTo');
  if(!quick || !from || !to) return;
  const now = new Date();
  let start = null;
  let end = now;
  if(quick.value === 'today'){
    start = startOfDay(now);
  }else if(quick.value === 'yesterday'){
    const yesterday = startOfDay(new Date(now));
    yesterday.setDate(yesterday.getDate() - 1);
    start = yesterday;
    end = endOfDay(yesterday);
  }else if(quick.value === 'week'){
    start = startOfDay(new Date(now));
    const mondayOffset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - mondayOffset);
  }else if(quick.value === 'month'){
    start = new Date(now.getFullYear(), now.getMonth(), 1);
  }else if(quick.value === 'year'){
    start = new Date(now.getFullYear(), 0, 1);
  }else if(quick.value === 'all'){
    from.value = '';
    to.value = '';
    if(render) renderSalesStats();
    return;
  }else{
    if(render) renderSalesStats();
    return;
  }
  from.value = dateInputValue(start);
  to.value = dateInputValue(end);
  if(render) renderSalesStats();
}

function setSalesCustomRange(){
  const quick = document.getElementById('salesQuickRange');
  if(quick) quick.value = 'custom';
  renderSalesStats();
}

function setSalesStatsStatus(text, type = ''){
  const el = document.getElementById('salesStatsActionStatus');
  if(!el) return;
  el.className = 'sale-status' + (type ? ' ' + type : '');
  el.classList.toggle('hidden', !text);
  el.innerText = text || '';
}

function renderSalesManualOptions(){
  const preview = document.getElementById('salesManualPreview');
  if(!preview) return;
  const query = textValue(document.getElementById('salesManualProduct')?.value);
  if(!query){
    preview.innerHTML = '';
    preview.classList.add('hidden');
    return;
  }
  const exactIndex = productIndexByBarcode(query);
  const exact = exactIndex >= 0 ? { product: products[exactIndex], index: exactIndex } : null;
  const matches = saleSearchMatches(query);
  const visibleMatches = exact
    ? [exact, ...matches.filter(item => getBarcode(item.product) !== getBarcode(exact.product)).slice(0, 4)]
    : matches.slice(0, 5);
  if(!visibleMatches.length){
    preview.innerHTML = '<div class="sale-status err">Nessun prodotto trovato per questo barcode.</div>';
    preview.classList.remove('hidden');
    return;
  }
  preview.innerHTML = visibleMatches.map(item => {
    const product = item.product;
    const barcode = getBarcode(product);
    const name = getName(product) || 'Prodotto senza nome';
    const supplier = getSupplier(product) || '-';
    const sell = sellPriceDisplayHTML(product);
    const selected = String(barcode) === String(query);
    return `<div class="sales-manual-result ${selected ? 'selected' : ''}">
      <button type="button" class="sales-manual-product-pick" data-sales-manual-pick="${escapeAttr(barcode)}">
        <strong>${escapeHTML(name)}</strong>
        <span>${escapeHTML(barcode)} · ${escapeHTML(supplier)}</span>
      </button>
      <div class="sales-manual-qty-stepper">
        <button type="button" data-sales-manual-qty-action="minus" data-barcode="${escapeAttr(barcode)}">-</button>
        <input class="sales-manual-row-qty" data-sales-manual-row-qty="${escapeAttr(barcode)}" type="text" value="1" inputmode="numeric" pattern="[0-9]*">
        <button type="button" data-sales-manual-qty-action="plus" data-barcode="${escapeAttr(barcode)}">+</button>
      </div>
      <button type="button" class="sales-manual-row-add" data-sales-manual-add-barcode="${escapeAttr(barcode)}">Aggiungi</button>
      <em>${sell}</em>
    </div>`;
  }).join('');
  preview.classList.remove('hidden');
}

function selectedSalesManualProduct(){
  const query = textValue(document.getElementById('salesManualProduct')?.value);
  if(!query) return null;
  const exactIndex = productIndexByBarcode(query);
  if(exactIndex >= 0) return { product: products[exactIndex], index: exactIndex };
  const first = saleSearchMatches(query)[0];
  return first || null;
}

function salesManualRowQty(barcode){
  const input = Array.from(document.querySelectorAll('[data-sales-manual-row-qty]'))
    .find(el => String(el.dataset.salesManualRowQty) === String(barcode));
  return input ? input.value : '1';
}

function changeSalesManualQty(barcode, delta){
  const input = Array.from(document.querySelectorAll('[data-sales-manual-row-qty]'))
    .find(el => String(el.dataset.salesManualRowQty) === String(barcode));
  if(!input) return;
  const current = Math.max(1, Math.round(Number(String(input.value || '1').replace(',', '.'))) || 1);
  input.value = String(Math.max(1, current + Number(delta || 0)));
}

async function addManualSalesStat(barcodeValue = '', qtyValue = null){
  const code = textValue(barcodeValue);
  const selected = code
    ? { product: productForBarcode(code), index: productIndexByBarcode(code) }
    : selectedSalesManualProduct();
  if(!selected || !selected.product){
    setSalesStatsStatus('Cerca o seleziona un prodotto da aggiungere.', 'err');
    return;
  }
  const qty = Math.round(Number(String(qtyValue ?? '1').replace(',', '.')));
  if(!Number.isFinite(qty) || qty <= 0){
    setSalesStatsStatus('Quantità non valida.', 'err');
    return;
  }

  const selectedBarcode = getBarcode(selected.product);
  const item = saleItemWithPrice({ barcode: selectedBarcode, qty });
  salesRecords.unshift({
    id: uniqueRecordId('sale_manual_'),
    time: salesAdjustmentTime(salesDateRange()),
    items: [item]
  });
  adjustProductQuantitiesForSaleItems([item], -1);
  salesStatsAllSelected = false;
  persistProducts(false);
  persistSalesRecords(true);

  const productInput = document.getElementById('salesManualProduct');
  if(productInput) productInput.value = '';
  renderSalesManualOptions();
  renderSalesStats();
  setSalesStatsStatus('Aggiunta vendita: ' + (getName(selected.product) || selectedBarcode) + ' x ' + qty + '.', 'ok');
  await saveCloudAfterChange('Vendita aggiunta', { silentDropboxError: true });
}

function salesStatsCheckboxes(){
  return Array.from(document.querySelectorAll('.sales-stat-checkbox'));
}

function updateSalesStatsSelectButton(){
  const btn = document.getElementById('toggleSalesStatsSelectBtn');
  if(btn) btn.innerText = salesStatsAllSelected ? 'Deseleziona lista' : 'Seleziona lista';
}

function toggleSalesSupplierProducts(supplier){
  const key = textValue(supplier);
  if(!key) return;
  openSalesSupplierKey = openSalesSupplierKey === key ? '' : key;
  renderSalesStats();
}

function toggleSalesStatsSelection(){
  salesStatsAllSelected = !salesStatsAllSelected;
  salesStatsCheckboxes().forEach(cb => cb.checked = salesStatsAllSelected);
  updateSalesStatsSelectButton();
}

function selectedSalesStatsTargets(){
  return salesStatsCheckboxes()
    .filter(cb => cb.checked)
    .map(cb => ({ type: cb.dataset.statType, key: cb.dataset.statKey }))
    .filter(item => item.type && item.key);
}

function saleItemMatchesStatsTarget(item, target){
  if(target.type === 'product') return String(item.barcode) === String(target.key);
  if(target.type === 'supplier'){
    const p = productForBarcode(item.barcode);
    const supplier = p ? supplierNameOf(p) : 'Senza fornitore';
    return String(supplier) === String(target.key);
  }
  return false;
}

async function deleteSelectedSalesStats(){
  const selected = selectedSalesStatsTargets();
  if(!selected.length){
    setSalesStatsStatus('Seleziona almeno una riga da eliminare.', 'err');
    return;
  }
  if(!confirm('Eliminare le righe selezionate dalla classifica nel periodo scelto? Le quantità dei prodotti verranno rimesse indietro.')) return;

  const range = salesDateRange();
  const targets = new Set(selected.map(item => item.type + '::' + item.key));
  let removedPieces = 0;
  const removedItems = [];
  salesRecords = salesRecords.map(record => {
    if(!saleRecordInRange(record, range)) return record;
    const keptItems = record.items.filter(item => {
      const shouldRemove = selected.some(target => saleItemMatchesStatsTarget(item, target));
      if(shouldRemove){
        const qty = Number(item.qty) || 0;
        removedPieces += qty;
        removedItems.push({ barcode: item.barcode, qty });
      }
      return !shouldRemove;
    });
    return { ...record, items: keptItems };
  }).filter(record => record.items.length);

  salesStatsAllSelected = false;
  adjustProductQuantitiesForSaleItems(removedItems, 1);
  persistProducts(false);
  persistSalesRecords(true);
  renderSalesStats();
  setSalesStatsStatus('Eliminate ' + targets.size + ' righe dalla classifica (' + removedPieces + ' pezzi).', 'ok');
  await saveCloudAfterChange('Classifica aggiornata', { silentDropboxError: true });
}

function salesStatsTargetQuantity(target, range){
  return salesRecords.reduce((sum, record) => {
    if(!saleRecordInRange(record, range)) return sum;
    return sum + record.items.reduce((itemSum, item) => {
      return itemSum + (saleItemMatchesStatsTarget(item, target) ? (Number(item.qty) || 0) : 0);
    }, 0);
  }, 0);
}

function salesAdjustmentTime(range){
  const now = new Date();
  if(range.from && now < range.from) return range.from.toISOString();
  if(range.to && now > range.to) return range.to.toISOString();
  return now.toISOString();
}

function reduceSalesStatsQuantity(target, range, amount){
  let remaining = amount;
  const removedItems = [];
  salesRecords = salesRecords.map(record => {
    if(!saleRecordInRange(record, range) || remaining <= 0) return record;
    const items = [];
    record.items.forEach(item => {
      if(remaining > 0 && saleItemMatchesStatsTarget(item, target)){
        const qty = Number(item.qty) || 0;
        const removeQty = Math.min(qty, remaining);
        remaining -= removeQty;
        if(removeQty > 0) removedItems.push({ barcode: item.barcode, qty: removeQty });
        const keptQty = qty - removeQty;
        if(keptQty > 0) items.push({ ...item, qty: keptQty });
      }else{
        items.push(item);
      }
    });
    return { ...record, items };
  }).filter(record => record.items.length);
  return removedItems;
}

async function editSalesStatsQuantity(type, key, addBarcode = ''){
  const target = { type: textValue(type), key: textValue(key) };
  if(!target.type || !target.key) return;
  const range = salesDateRange();
  const currentQty = salesStatsTargetQuantity(target, range);
  const answer = prompt('Nuova quantità venduta:', String(currentQty));
  if(answer === null) return;
  const newQty = Math.round(Number(String(answer).replace(',', '.')));
  if(!Number.isFinite(newQty) || newQty < 0){
    setSalesStatsStatus('Quantità non valida.', 'err');
    return;
  }
  if(newQty === currentQty){
    setSalesStatsStatus('Quantità già uguale: ' + currentQty + '.', 'ok');
    return;
  }

  if(newQty < currentQty){
    const restoredItems = reduceSalesStatsQuantity(target, range, currentQty - newQty);
    adjustProductQuantitiesForSaleItems(restoredItems, 1);
  }else{
    const barcode = target.type === 'product' ? target.key : textValue(addBarcode);
    if(!barcode){
      setSalesStatsStatus('Non trovo un prodotto su cui aggiungere quantità.', 'err');
      return;
    }
    const addedItems = [saleItemWithPrice({ barcode, qty: newQty - currentQty })];
    salesRecords.unshift({
      id: uniqueRecordId('sale_adjust_'),
      time: salesAdjustmentTime(range),
      items: addedItems
    });
    adjustProductQuantitiesForSaleItems(addedItems, -1);
  }

  salesStatsAllSelected = false;
  persistProducts(false);
  persistSalesRecords(true);
  renderSalesStats();
  setSalesStatsStatus('Quantità aggiornata da ' + currentQty + ' a ' + newQty + '.', 'ok');
  await saveCloudAfterChange('Quantità venduta aggiornata', { silentDropboxError: true });
}

function salesDateRange(){
  const fromValue = document.getElementById('salesDateFrom')?.value || '';
  const toValue = document.getElementById('salesDateTo')?.value || '';
  return {
    from: fromValue ? startOfDay(new Date(fromValue + 'T00:00:00')) : null,
    to: toValue ? endOfDay(new Date(toValue + 'T00:00:00')) : null
  };
}

function saleRecordInRange(record, range){
  const time = new Date(record.time);
  if(Number.isNaN(time.getTime())) return false;
  if(range.from && time < range.from) return false;
  if(range.to && time > range.to) return false;
  return true;
}

function salesRecordsSellTotal(records){
  return (records || []).reduce((sum, record) => {
    return sum + (record.items || []).reduce((itemSum, item) => itemSum + saleItemSellTotal(item), 0);
  }, 0);
}

function saleItemSellTotal(item){
  return saleItemUnitPrice(item) * (Number(item?.qty) || 0);
}

function renderSalesStats(){
  const box = document.getElementById('salesStatsBox');
  if(!box) return;
  updateSalesStatsSelectButton();
  const view = document.getElementById('salesStatsView')?.value || 'products';
  if(view !== 'suppliers') openSalesSupplierKey = '';
  const range = salesDateRange();
  const filtered = salesRecords.filter(record => saleRecordInRange(record, range));
  const totalPieces = filtered.reduce((sum, record) => sum + record.items.reduce((itemSum, item) => itemSum + item.qty, 0), 0);
  const totalSales = salesRecordsSellTotal(filtered);
  const count = document.getElementById('salesStatsCount');
  if(count) count.innerText = totalPieces + ' pezzi';
  const total = document.getElementById('salesStatsTotal');
  if(total) total.innerText = 'Totale vendita ' + saleMoney(totalSales);

  if(!filtered.length){
    salesStatsAllSelected = false;
    updateSalesStatsSelectButton();
    box.innerHTML = '<div class="empty-row">Nessuna vendita nel periodo selezionato</div>';
    return;
  }

  if(view === 'suppliers') renderSupplierSalesStats(box, filtered);
  else renderProductSalesStats(box, filtered);
}

function renderProductSalesStats(box, records){
  const totals = {};
  records.forEach(record => {
    record.items.forEach(item => {
      if(!totals[item.barcode]) totals[item.barcode] = { qty: 0, last: '' };
      totals[item.barcode].qty += item.qty;
      if(!totals[item.barcode].last || record.time > totals[item.barcode].last) totals[item.barcode].last = record.time;
    });
  });
  const rows = Object.entries(totals).sort((a, b) => b[1].qty - a[1].qty);
  box.innerHTML = `<div class="table-card sales-products-table"><table><thead><tr><th></th><th>#</th><th>Prodotto</th><th>Barcode</th><th>Fornitore</th><th>Categoria</th><th>Acquisto</th><th class="sell-price-header">Vendita</th><th>Qta</th><th>Ultima vendita</th><th>Azioni</th></tr></thead><tbody>
    ${rows.map(([barcode, data], index) => {
      const p = productForBarcode(barcode);
      return `<tr>
        <td><input type="checkbox" class="sales-stat-checkbox" data-stat-type="product" data-stat-key="${escapeAttr(barcode)}" ${salesStatsAllSelected ? 'checked' : ''}></td>
        <td>${index + 1}</td>
        <td>${escapeHTML(p ? getName(p) : 'Prodotto non trovato')}</td>
        <td>${escapeHTML(barcode)}</td>
        <td>${escapeHTML(p ? (getSupplier(p) || '-') : '-')}</td>
        <td>${escapeHTML(p ? (getCategory(p) || '-') : '-')}</td>
        <td>${buyPriceDisplayHTML(p)}</td>
        <td class="sell-price-cell">${sellPriceDisplayHTML(p)}</td>
        <td><strong>${data.qty}</strong></td>
        <td>${escapeHTML(formatDate(data.last))}</td>
        <td><button class="edit-btn" data-sales-qty-type="product" data-sales-qty-key="${escapeAttr(barcode)}" data-sales-qty-add-barcode="${escapeAttr(barcode)}">Modifica</button></td>
      </tr>`;
    }).join('')}
  </tbody></table></div>`;
}

function renderSupplierSalesStats(box, records){
  const totals = {};
  records.forEach(record => {
    record.items.forEach(item => {
      const p = productForBarcode(item.barcode);
      const supplier = p ? supplierNameOf(p) : 'Senza fornitore';
      if(!totals[supplier]) totals[supplier] = { qty: 0, totalSales: 0, products: {}, productTotals: {}, productLast: {}, last: '' };
      totals[supplier].qty += item.qty;
      totals[supplier].totalSales += saleItemSellTotal(item);
      totals[supplier].productTotals[item.barcode] = (totals[supplier].productTotals[item.barcode] || 0) + saleItemSellTotal(item);
      totals[supplier].products[item.barcode] = (totals[supplier].products[item.barcode] || 0) + item.qty;
      if(!totals[supplier].productLast[item.barcode] || record.time > totals[supplier].productLast[item.barcode]){
        totals[supplier].productLast[item.barcode] = record.time;
      }
      if(!totals[supplier].last || record.time > totals[supplier].last) totals[supplier].last = record.time;
    });
  });
  const rows = Object.entries(totals).sort((a, b) => b[1].qty - a[1].qty);
  box.innerHTML = `<div class="table-card sales-suppliers-table"><table><thead><tr><th></th><th>#</th><th>Fornitore</th><th>Pezzi venduti</th><th>Totale vendita</th><th>Prodotti diversi</th><th>Prodotto migliore</th><th>Acquisto</th><th class="sell-price-header">Vendita</th><th>Ultima vendita</th><th>Azioni</th></tr></thead><tbody>
    ${rows.map(([supplier, data], index) => {
      const top = Object.entries(data.products).sort((a, b) => b[1] - a[1])[0];
      const p = top ? productForBarcode(top[0]) : null;
      const topName = top ? `${p ? getName(p) : top[0]} (${top[1]})` : '-';
      const isOpen = openSalesSupplierKey === supplier;
      return `<tr>
        <td><input type="checkbox" class="sales-stat-checkbox" data-stat-type="supplier" data-stat-key="${escapeAttr(supplier)}" ${salesStatsAllSelected ? 'checked' : ''}></td>
        <td>${index + 1}</td>
        <td><button class="supplier-sales-name" data-sales-supplier-details="${escapeAttr(supplier)}">${escapeHTML(supplier)} <span>${isOpen ? '▲' : '▼'}</span></button></td>
        <td><strong>${data.qty}</strong></td>
        <td class="sales-total-cell">${escapeHTML(saleMoney(data.totalSales))}</td>
        <td>${Object.keys(data.products).length}</td>
        <td>${escapeHTML(topName)}</td>
        <td>${buyPriceDisplayHTML(p)}</td>
        <td class="sell-price-cell">${sellPriceDisplayHTML(p)}</td>
        <td>${escapeHTML(formatDate(data.last))}</td>
        <td><span class="supplier-sales-open-note">Apri fornitore</span></td>
      </tr>${isOpen ? renderSupplierSalesProductDetail(supplier, data) : ''}`;
    }).join('')}
  </tbody></table></div>`;
}

function renderSupplierSalesProductDetail(supplier, data){
  const productsRows = Object.entries(data.products).sort((a, b) => b[1] - a[1]);
  if(!productsRows.length) return '';
  return `<tr class="supplier-sales-detail-row">
    <td colspan="11">
      <div class="supplier-sales-detail">
        <div class="supplier-sales-detail-title">Prodotti venduti di ${escapeHTML(supplier)}: ${productsRows.length}</div>
        <div class="table-card supplier-sales-products">
          <table>
            <thead><tr><th>#</th><th>Prodotto</th><th>Barcode</th><th>Acquisto</th><th class="sell-price-header">Vendita</th><th>Qta venduta</th><th>Totale vendita</th><th>Ultima vendita</th><th>Azioni</th></tr></thead>
            <tbody>
              ${productsRows.map(([barcode, qty], index) => {
                const p = productForBarcode(barcode);
                return `<tr>
                  <td>${index + 1}</td>
                  <td>${escapeHTML(p ? getName(p) : 'Prodotto non trovato')}</td>
                  <td>${escapeHTML(barcode)}</td>
                  <td>${buyPriceDisplayHTML(p)}</td>
                  <td class="sell-price-cell">${sellPriceDisplayHTML(p)}</td>
                  <td><strong>${qty}</strong></td>
                  <td class="sales-total-cell">${escapeHTML(saleMoney(data.productTotals[barcode] || 0))}</td>
                  <td>${escapeHTML(formatDate(data.productLast[barcode] || data.last))}</td>
                  <td><button class="edit-btn" data-sales-qty-type="product" data-sales-qty-key="${escapeAttr(barcode)}" data-sales-qty-add-barcode="${escapeAttr(barcode)}">Modifica</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </td>
  </tr>`;
}

function clearSaleScannerSearchTimer(){
  if(saleScannerSearchTimer){
    clearTimeout(saleScannerSearchTimer);
    saleScannerSearchTimer = 0;
  }
}

function clearQuickScanTimer(){
  if(quickScanTimer){
    clearTimeout(quickScanTimer);
    quickScanTimer = 0;
  }
}

function setQuickScanStatus(text, type = ''){
  const el = document.getElementById('quickScanStatus');
  if(!el) return;
  el.className = 'quick-scan-status' + (type ? ' ' + type : '');
  el.innerText = text;
}

function processQuickScanBarcode(value){
  const code = textValue(value).replace(/\s/g, '');
  if(!code) return;
  clearQuickScanTimer();
  const search = document.getElementById('search');
  if(search){
    search.value = '';
    __barcodeLastValue = '';
  }
  if(__modalOpen()) return;
  const index = productIndexByBarcode(code);
  if(index >= 0){
    setQuickScanStatus('Prodotto trovato. Apro modifica: ' + code, 'ok');
    openEditModal(index);
  }else{
    setQuickScanStatus('Prodotto non registrato. Apro nuovo prodotto: ' + code, 'err');
    openNewProductModal(code);
  }
}

function scheduleQuickScan(value){
  clearQuickScanTimer();
  const snapshot = textValue(value).replace(/\s/g, '');
  if(!snapshot){
    setQuickScanStatus('Pronto per scansionare.');
    return;
  }
  setQuickScanStatus('Barcode letto, controllo prodotto...');
  quickScanTimer = setTimeout(() => {
    quickScanTimer = 0;
    const search = document.getElementById('search');
    if(currentView !== 'quickScan' || textValue(search?.value).replace(/\s/g, '') !== snapshot) return;
    processQuickScanBarcode(snapshot);
  }, 360);
}

function scheduleSaleScannerSearch(value){
  clearSaleScannerSearchTimer();
  const snapshot = textValue(value);
  saleScannerSearchTimer = setTimeout(() => {
    saleScannerSearchTimer = 0;
    const search = document.getElementById('search');
    if(currentView !== 'sales' || textValue(search?.value) !== snapshot) return;
    processSaleScannerLookup(snapshot);
  }, 180);
}

function handleScannerInput(){
  const search = document.getElementById('search');
  if(currentView === 'quickScan'){
    scheduleQuickScan(search?.value || '');
    return;
  }
  if(currentView === 'sales'){
    const value = textValue(search?.value);
    if(!value){
      clearSaleScannerSearchTimer();
      renderSaleSearchResults();
      return;
    }
    scheduleSaleScannerSearch(value);
    return;
  }
  if(currentView === 'products'){
    currentPage = 1;
    renderProducts();
  }
}

function getProductLockFilter(){
  return document.getElementById('productLockFilter')?.value || 'all';
}

function getSupplierLockFilter(){
  return document.getElementById('supplierLockFilter')?.value || 'all';
}

function productMatchesLockFilter(product, filter){
  if(filter === 'locked') return getPriceLocked(product);
  if(filter === 'unlocked') return !getPriceLocked(product);
  return true;
}

function setProductLockFilter(){
  currentPage = 1;
  renderProducts();
}

function setSupplierLockFilter(){
  if(openSupplierFolderName){
    openSupplierFolder(openSupplierFolderName);
    return;
  }
  renderSupplierFolders();
}

function renderProducts(){
  const search = (document.getElementById('search')?.value || '').toLowerCase();
  const lockFilter = getProductLockFilter();
  const table = document.getElementById('productTable');
  if(!table) return;

  const matches = [];
  products.forEach((p, idx) => {
    if(productMatchesSearch(p, search) && productMatchesLockFilter(p, lockFilter)) matches.push(idx);
  });

  const totalPages = Math.max(1, Math.ceil(matches.length / itemsPerPage));
  if(currentPage > totalPages) currentPage = totalPages;
  if(currentPage < 1) currentPage = 1;

  const visibleIndexes = matches.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  if(!visibleIndexes.length){
    table.innerHTML = '<tr><td colspan="9" class="empty-row">Nessun prodotto trovato</td></tr>';
  }else{
    table.innerHTML = visibleIndexes.map(realIndex => {
      const p = products[realIndex];
      return `<tr>
        <td><input type="checkbox" class="product-checkbox" data-index="${realIndex}" data-barcode="${escapeAttr(getBarcode(p))}" ${allSelected ? 'checked' : ''}></td>
        <td>${escapeHTML(getBarcode(p))}</td>
        <td>${escapeHTML(getName(p))}</td>
        <td>${escapeHTML(getSupplier(p) || '-')}</td>
        <td>${buyPriceDisplayHTML(p)}</td>
        <td class="sell-price-cell">${sellPriceDisplayHTML(p)}</td>
        <td>${escapeHTML(getCategory(p) || '-')}</td>
        <td>${escapeHTML(formatStockQuantity(stockQuantityNumber(getQuantity(p))))}</td>
        <td><div class="action-buttons"><button class="edit-btn" data-product-edit="${realIndex}" data-barcode="${escapeAttr(getBarcode(p))}" aria-label="Modifica">✎</button><button class="delete-btn" data-product-delete="${realIndex}" data-barcode="${escapeAttr(getBarcode(p))}" aria-label="Elimina">🗑</button></div></td>
      </tr>`;
    }).join('');
  }

  document.getElementById('pageInfo').innerText = `Pagina ${currentPage} di ${totalPages}`;
  setTimeout(__installBarcodeInputLogic, 0);
  setTimeout(__focusBarcodeIfAllowed, 50);
}

function supplierNameOf(p){
  return getSupplier(p) || 'Senza fornitore';
}

function categoryNameOf(p){
  return getCategory(p) || 'Senza categoria';
}

function groupProductsBy(getGroupName){
  const groups = {};
  products.forEach((p, index) => {
    const name = getGroupName(p);
    if(!groups[name]) groups[name] = [];
    groups[name].push({ product: p, index });
  });
  return groups;
}

function filteredGroupsByLock(groups, filter){
  if(filter === 'all') return groups;
  return Object.fromEntries(Object.entries(groups)
    .map(([name, items]) => [name, items.filter(item => productMatchesLockFilter(item.product, filter))])
    .filter(([, items]) => items.length));
}

function groupedProductCount(groups){
  return Object.values(groups).reduce((sum, items) => sum + items.length, 0);
}

function renderFolderCards(containerId, groups, kind, emptyText){
  const container = document.getElementById(containerId);
  if(!container) return;
  const searchId = kind === 'supplier' ? 'supplierSearch' : 'categorySearch';
  const search = (document.getElementById(searchId)?.value || '').toLowerCase();
  const names = Object.keys(groups).filter(n => n.toLowerCase().includes(search)).sort((a,b) => a.localeCompare(b));
  if(!names.length){
    container.innerHTML = `<p>${escapeHTML(emptyText)}</p>`;
    return;
  }
  const dataName = kind === 'supplier' ? 'data-supplier-folder' : 'data-category-folder';
  if(kind === 'supplier'){
    container.innerHTML = names.map(name => `<div class="folder-card supplier-folder-card" ${dataName}="${escapeAttr(name)}">
      <label class="supplier-folder-select" title="Seleziona fornitore" aria-label="Seleziona fornitore" onclick="event.stopPropagation()">
        <input type="checkbox" class="supplier-folder-checkbox" data-supplier-name="${escapeAttr(name)}" onchange="updateSupplierFolderSelectionUI()">
      </label>
      <div class="folder-icon">📁</div>
      <div class="folder-name">${escapeHTML(name)}</div>
      <div class="folder-count">${groups[name].length} prodotti</div>
      <div class="folder-card-actions">
        <div class="folder-open-hint">Clicca per aprire</div>
        <div class="folder-card-buttons">
          <button type="button" class="folder-export-btn" data-supplier-rename="${escapeAttr(name)}">Rinomina</button>
          <button type="button" class="folder-export-btn" data-supplier-export="${escapeAttr(name)}">Esporta</button>
        </div>
      </div>
    </div>`).join('');
    updateSupplierFolderSelectionUI();
    return;
  }
  container.innerHTML = names.map(name => `<button class="folder-card" ${dataName}="${escapeAttr(name)}">
    <div class="folder-icon">${kind === 'supplier' ? '📁' : '▤'}</div>
    <div class="folder-name">${escapeHTML(name)}</div>
    <div class="folder-count">${groups[name].length} prodotti</div>
  </button>`).join('');
}

function renderSupplierFolders(){
  openSupplierFolderName = '';
  const groups = filteredGroupsByLock(groupProductsBy(supplierNameOf), getSupplierLockFilter());
  document.getElementById('supplierStats').innerHTML = `<div class="stat-box">Fornitori totali: ${Object.keys(groups).length}</div><div class="stat-box">Prodotti totali: ${groupedProductCount(groups)}</div>`;
  document.getElementById('supplierDetail').classList.add('hidden');
  document.getElementById('supplierFolders').classList.remove('hidden');
  renderFolderCards('supplierFolders', groups, 'supplier', 'Nessun fornitore trovato.');
}

function supplierFolderCheckboxes(){
  return Array.from(document.querySelectorAll('.supplier-folder-checkbox'));
}

function updateSupplierFolderSelectionUI(){
  supplierFolderCheckboxes().forEach(cb => {
    cb.closest('.supplier-folder-card')?.classList.toggle('selected', cb.checked);
  });
}

function selectVisibleSupplierFolders(){
  supplierFolderCheckboxes().forEach(cb => cb.checked = true);
  updateSupplierFolderSelectionUI();
}

function deselectSupplierFolders(){
  supplierFolderCheckboxes().forEach(cb => cb.checked = false);
  updateSupplierFolderSelectionUI();
}

function selectedSupplierFolderNames(){
  return supplierFolderCheckboxes()
    .filter(cb => cb.checked)
    .map(cb => cb.dataset.supplierName || '')
    .filter(Boolean);
}

async function deleteSelectedSupplierFolders(){
  const selected = selectedSupplierFolderNames();
  if(!selected.length){
    alert('Seleziona almeno un fornitore da eliminare.');
    return;
  }
  const selectedSet = new Set(selected.map(String));
  const indexes = [];
  products.forEach((product, index) => {
    if(selectedSet.has(supplierNameOf(product))) indexes.push(index);
  });
  if(!indexes.length){
    alert('Nessun prodotto trovato per i fornitori selezionati.');
    renderSupplierFolders();
    return;
  }
  const supplierList = selected.slice(0, 6).join(', ') + (selected.length > 6 ? '...' : '');
  if(!confirm(`Eliminare ${selected.length} fornitori selezionati e ${indexes.length} prodotti collegati?\n\nFornitori: ${supplierList}\n\nQuesta operazione elimina i prodotti dalla lista. Procedere?`)) return;
  indexes.sort((a,b) => b - a).forEach(index => products.splice(index, 1));
  openSupplierFolderName = '';
  persistProducts(true);
  await saveCloudAfterChange('Fornitori eliminati');
  renderSupplierFolders();
}

function excelRowsForProducts(list){
  return list.map(p => ({
    Barcode: getBarcode(p),
    Prodotto: getName(p),
    Fornitore: getSupplier(p),
    Acquisto: formatPriceDisplay(getBuy(p), ''),
    Vendita: formatPriceDisplay(getSell(p), ''),
    Categoria: getCategory(p),
    Quantità: getQuantity(p),
    'Prezzo Bloccato': getPriceLocked(p) ? 'SI' : ''
  }));
}

function safeFileNamePart(value){
  return String(value || 'fornitore')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'fornitore';
}

function exportProductListExcel(list, fileName, emptyMessage){
  if(!window.XLSX){
    alert('Libreria Excel non disponibile');
    return;
  }
  if(!list.length){
    alert(emptyMessage || 'Nessun prodotto da esportare');
    return;
  }
  const ws = XLSX.utils.json_to_sheet(excelRowsForProducts(list));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Prodotti');
  XLSX.writeFile(wb, fileName);
}

function productsForSupplierNames(names){
  const selectedSet = new Set(names.map(String));
  return products.filter(product => selectedSet.has(supplierNameOf(product)));
}

function exportSupplierExcel(name){
  const supplierName = String(name || '');
  const list = productsForSupplierNames([supplierName]);
  exportProductListExcel(
    list,
    `fornitore_${safeFileNamePart(supplierName)}.xlsx`,
    'Nessun prodotto trovato per questo fornitore.'
  );
}

function exportSelectedSupplierFolders(){
  const selected = selectedSupplierFolderNames();
  if(!selected.length){
    alert('Seleziona almeno un fornitore da esportare.');
    return;
  }
  const list = productsForSupplierNames(selected);
  const fileName = selected.length === 1
    ? `fornitore_${safeFileNamePart(selected[0])}.xlsx`
    : `fornitori_selezionati_${selected.length}.xlsx`;
  exportProductListExcel(list, fileName, 'Nessun prodotto trovato per i fornitori selezionati.');
}

async function renameSupplierFolder(oldName){
  const previousName = String(oldName || '');
  const defaultValue = previousName === 'Senza fornitore' ? '' : previousName;
  const nextNameRaw = prompt('Nuovo nome fornitore:', defaultValue);
  if(nextNameRaw === null) return;
  const nextName = textValue(nextNameRaw);
  if(!nextName){
    alert('Inserisci un nome fornitore valido.');
    return;
  }
  if(nextName === previousName) return;

  const matchingIndexes = [];
  products.forEach((product, index) => {
    if(supplierNameOf(product) === previousName) matchingIndexes.push(index);
  });
  if(!matchingIndexes.length){
    alert('Nessun prodotto trovato per questo fornitore.');
    renderSupplierFolders();
    return;
  }

  const matchingSet = new Set(matchingIndexes);
  const alreadyExists = products.some((product, index) =>
    !matchingSet.has(index) && supplierNameOf(product) === nextName
  );
  const mergeText = alreadyExists
    ? `\n\nEsiste già un fornitore chiamato "${nextName}": i prodotti verranno uniti sotto lo stesso nome.`
    : '';
  if(!confirm(`Rinominare "${previousName}" in "${nextName}"?\n\nProdotti collegati aggiornati: ${matchingIndexes.length}${mergeText}`)) return;

  matchingIndexes.forEach(index => {
    const current = canonicalProduct(products[index]);
    products[index] = canonicalProduct({
      ...current,
      supplier: nextName,
      fornitore: nextName
    });
  });

  openSupplierFolderName = nextName;
  const searchInput = document.getElementById('supplierSearch');
  if(searchInput && textValue(searchInput.value)) searchInput.value = nextName;
  persistProducts(true);
  updateSupplierOptions();
  await saveCloudAfterChange('Fornitore rinominato');
  openSupplierFolder(nextName);
}

function renderCategoryFolders(){
  openCategoryFolderName = '';
  const groups = groupProductsBy(categoryNameOf);
  document.getElementById('categoryStats').innerHTML = `<div class="stat-box">Categorie totali: ${Object.keys(groups).length}</div><div class="stat-box">Prodotti totali: ${products.length}</div>`;
  document.getElementById('categoryDetail').classList.add('hidden');
  document.getElementById('categoryFolders').classList.remove('hidden');
  renderFolderCards('categoryFolders', groups, 'category', 'Nessuna categoria trovata.');
}

function productRowsForDetail(items, mode){
  const checkboxClass = mode === 'supplier' ? 'supplier-product-checkbox' : 'category-product-checkbox';
  return items.map(item => {
    const p = item.product;
    return `<tr>
      <td><input type="checkbox" class="${checkboxClass}" data-index="${item.index}" data-barcode="${escapeAttr(getBarcode(p))}"></td>
      <td>${escapeHTML(getBarcode(p))}</td>
      <td>${escapeHTML(getName(p))}</td>
      <td>${escapeHTML(getSupplier(p) || '-')}</td>
      <td>${buyPriceDisplayHTML(p)}</td>
      <td class="sell-price-cell">${sellPriceDisplayHTML(p)}</td>
      <td>${escapeHTML(getCategory(p) || '-')}</td>
      <td>${escapeHTML(formatStockQuantity(stockQuantityNumber(getQuantity(p))))}</td>
      <td><div class="action-buttons"><button class="edit-btn" data-product-edit="${item.index}" data-barcode="${escapeAttr(getBarcode(p))}">Modifica</button><button class="delete-btn" data-product-delete="${item.index}" data-barcode="${escapeAttr(getBarcode(p))}">Elimina</button></div></td>
    </tr>`;
  }).join('');
}

function folderDetailPageKey(mode, name){
  return `${mode}:${String(name || '')}`;
}

function folderDetailPageControls(mode, name, page, totalPages, totalItems){
  if(totalItems <= folderDetailPageSize) return '';
  const from = ((page - 1) * folderDetailPageSize) + 1;
  const to = Math.min(totalItems, page * folderDetailPageSize);
  return `<div class="folder-detail-pagination">
    <button type="button" data-folder-detail-page="${page - 1}" data-folder-detail-mode="${escapeAttr(mode)}" data-folder-detail-name="${escapeAttr(name)}" ${page <= 1 ? 'disabled' : ''}>‹ Precedente</button>
    <span>${from}-${to} di ${totalItems} prodotti · Pagina ${page} di ${totalPages}</span>
    <button type="button" data-folder-detail-page="${page + 1}" data-folder-detail-mode="${escapeAttr(mode)}" data-folder-detail-name="${escapeAttr(name)}" ${page >= totalPages ? 'disabled' : ''}>Successiva ›</button>
  </div>`;
}

function renderDetail(name, items, options){
  const pageKey = folderDetailPageKey(options.mode, name);
  const totalPages = Math.max(1, Math.ceil(items.length / folderDetailPageSize));
  let page = Number(folderDetailPages[pageKey] || 1);
  if(page < 1) page = 1;
  if(page > totalPages) page = totalPages;
  folderDetailPages[pageKey] = page;
  const visibleItems = items.slice((page - 1) * folderDetailPageSize, page * folderDetailPageSize);
  const rows = productRowsForDetail(visibleItems, options.mode);
  const pagination = folderDetailPageControls(options.mode, name, page, totalPages, items.length);
  const selectText = items.length > folderDetailPageSize ? 'Seleziona pagina' : 'Seleziona tutti';
  const deselectText = items.length > folderDetailPageSize ? 'Deseleziona pagina' : 'Deseleziona';
  const detail = document.getElementById(options.detailId);
  document.getElementById(options.folderId).classList.add('hidden');
  detail.classList.remove('hidden');
  detail.innerHTML = `<div class="supplier-detail-header">
      <div class="folder-detail-titlebar">
        <button class="back-folder folder-back-arrow" onclick="${options.backFn}()" aria-label="Torna alle cartelle">‹</button>
        <h2>${escapeHTML(options.icon + ' ' + name)}</h2>
      </div>
      <div class="supplier-detail-actions">
        ${options.mode === 'supplier' ? `<button type="button" data-supplier-rename="${escapeAttr(name)}">Rinomina fornitore</button>` : ''}
        ${options.mode === 'supplier' ? `<button type="button" data-supplier-export="${escapeAttr(name)}">Esporta fornitore</button>` : ''}
        <button onclick="${options.selectAllFn}()">${selectText}</button>
        <button onclick="${options.deselectAllFn}()">${deselectText}</button>
        <button class="danger" onclick="${options.deleteSelectedFn}()">Elimina selezionati</button>
      </div>
    </div>
    ${pagination}
    <div class="table-card"><table><thead><tr><th></th><th>Barcode</th><th>Prodotto</th><th>Fornitore</th><th>Acquisto</th><th class="sell-price-header">Vendita</th><th>Categoria</th><th>Quantità</th><th>Azioni</th></tr></thead><tbody>${rows || '<tr><td colspan="9" class="empty-row">Nessun prodotto trovato</td></tr>'}</tbody></table></div>
    ${pagination}`;
}

function openSupplierFolder(name){
  openSupplierFolderName = String(name);
  const items = (groupProductsBy(supplierNameOf)[String(name)] || [])
    .filter(item => productMatchesLockFilter(item.product, getSupplierLockFilter()));
  renderDetail(String(name), items, {
    mode: 'supplier',
    icon: '📁',
    detailId: 'supplierDetail',
    folderId: 'supplierFolders',
    selectAllFn: 'selectAllSupplierProducts',
    deselectAllFn: 'deselectAllSupplierProducts',
    deleteSelectedFn: 'deleteSelectedSupplierProducts',
    backFn: 'closeSupplierFolder'
  });
}

function openCategoryFolder(name){
  openCategoryFolderName = String(name);
  const items = groupProductsBy(categoryNameOf)[String(name)] || [];
  renderDetail(String(name), items, {
    mode: 'category',
    icon: '▤',
    detailId: 'categoryDetail',
    folderId: 'categoryFolders',
    selectAllFn: 'selectAllCategoryProducts',
    deselectAllFn: 'deselectAllCategoryProducts',
    deleteSelectedFn: 'deleteSelectedCategoryProducts',
    backFn: 'closeCategoryFolder'
  });
}

function closeSupplierFolder(){
  openSupplierFolderName = '';
  renderSupplierFolders();
}

function closeCategoryFolder(){
  openCategoryFolderName = '';
  renderCategoryFolders();
}

function selectAllSupplierProducts(){ document.querySelectorAll('.supplier-product-checkbox').forEach(cb => cb.checked = true); }
function deselectAllSupplierProducts(){ document.querySelectorAll('.supplier-product-checkbox').forEach(cb => cb.checked = false); }
function selectAllCategoryProducts(){ document.querySelectorAll('.category-product-checkbox').forEach(cb => cb.checked = true); }
function deselectAllCategoryProducts(){ document.querySelectorAll('.category-product-checkbox').forEach(cb => cb.checked = false); }

function resolveProductIndex(index, barcode){
  const code = textValue(barcode);
  if(code) return productIndexByBarcode(code);
  const number = Number(index);
  return Number.isInteger(number) && number >= 0 && number < products.length && !getBarcode(products[number]) ? number : -1;
}

function selectedIndexes(selector){
  return Array.from(new Set(Array.from(document.querySelectorAll(selector))
    .filter(cb => cb.checked)
    .map(cb => resolveProductIndex(cb.dataset.index, cb.dataset.barcode))
    .filter(index => index >= 0)));
}

async function deleteIndexes(indexes, label){
  if(!indexes.length){
    alert('Nessun prodotto selezionato');
    return;
  }
  if(!confirm('Eliminare i prodotti selezionati?')) return;
  indexes.sort((a,b) => b - a).forEach(index => products.splice(index, 1));
  persistProducts(true);
  await saveCloudAfterChange(label);
  renderCurrentView();
}

async function deleteSelectedSupplierProducts(){
  await deleteIndexes(selectedIndexes('.supplier-product-checkbox'), 'Eliminati');
}

async function deleteSelectedCategoryProducts(){
  await deleteIndexes(selectedIndexes('.category-product-checkbox'), 'Eliminati');
}

function renderImportSessions(){
  pruneOldImportSessions(false);
  const search = (document.getElementById('historySearch')?.value || '').toLowerCase();
  const box = document.getElementById('importSessionsList');
  const sessions = importSessions.filter(s => String(s.fileName || '').toLowerCase().includes(search));
  const visibleSessionIds = new Set(sessions.map(session => String(session.id)));

  if(!sessions.length){
    box.innerHTML = '<div class="import-session"><div class="import-session-header"><div><div class="import-session-title">Nessuna importazione salvata</div><div class="import-session-meta">Le prossime importazioni compariranno qui.</div></div></div></div>';
    return;
  }

  box.innerHTML = sessions.map(session => {
    const barcodes = sessionBarcodes(session);
    const sessionCount = session.count || barcodes.length;
    return `<div class="import-session">
    <div class="import-session-header">
      <div>
        <div class="import-session-title">📁 ${escapeHTML(session.fileName || 'Importazione')}</div>
        <div class="import-session-meta">${escapeHTML(formatDate(session.time))} · ${sessionCount} prodotti</div>
      </div>
      <div class="import-session-actions">
        <button class="session-open" data-history-action="toggle" data-session-id="${escapeAttr(session.id)}">Apri / Chiudi</button>
      </div>
      <div class="history-cache-tools">
        <span>Solo cronologia</span>
        <button class="history-cache-delete" data-history-action="delete-history" data-session-id="${escapeAttr(session.id)}">Elimina da cronologia</button>
      </div>
    </div>
    <div class="import-session-body" data-session-id="${escapeAttr(session.id)}" style="${openImportSessionIds.has(String(session.id)) ? 'display:block' : ''}">
      <div class="import-session-page-info">Apri questa importazione per vedere i prodotti a pagine.</div>
    </div>
  </div>`;
  }).join('');
  openImportSessionIds.forEach(id => {
    if(visibleSessionIds.has(String(id))) renderImportSessionBody(id);
  });
}

function importSessionPageFor(id){
  return Math.max(1, Number(importSessionPages[id] || 1) || 1);
}

function renderImportSessionBody(id){
  const session = importSessions.find(s => s.id === String(id));
  const body = importBodyFor(id);
  if(!session || !body) return;

  const barcodes = sessionBarcodes(session);
  const total = barcodes.length;
  const totalPages = Math.max(1, Math.ceil(total / importSessionPageSize));
  const page = Math.min(importSessionPageFor(id), totalPages);
  importSessionPages[id] = page;
  const start = (page - 1) * importSessionPageSize;
  const visibleBarcodes = barcodes.slice(start, start + importSessionPageSize);
  const from = total ? start + 1 : 0;
  const to = start + visibleBarcodes.length;

  body.innerHTML = `
      <div class="import-selected-actions">
        <button data-history-action="select-all" data-session-id="${escapeAttr(session.id)}">Seleziona pagina</button>
        <button data-history-action="deselect-all" data-session-id="${escapeAttr(session.id)}">Deseleziona pagina</button>
        <button class="danger" data-history-action="delete-selected" data-session-id="${escapeAttr(session.id)}">Elimina selezionati</button>
        <button data-history-action="prev-page" data-session-id="${escapeAttr(session.id)}" ${page <= 1 ? 'disabled' : ''}>Precedenti</button>
        <button data-history-action="next-page" data-session-id="${escapeAttr(session.id)}" ${page >= totalPages ? 'disabled' : ''}>Successivi</button>
      </div>
      <div class="import-session-page-info">Prodotti ${from}-${to} di ${total} · Pagina ${page} di ${totalPages}</div>
      <table class="import-products-table"><thead><tr><th></th><th>Barcode</th><th>Prodotto</th><th>Fornitore</th><th>Acquisto</th><th class="sell-price-header">Vendita</th><th>Categoria</th><th>Quantità</th><th>Azioni</th></tr></thead><tbody>
        ${visibleBarcodes.map(barcode => {
          const p = displayProductForSession(session, barcode);
          const productIndex = productIndexByBarcode(p.barcode);
          return `<tr>
          <td><input type="checkbox" class="import-product-checkbox" data-session-id="${escapeAttr(session.id)}" data-barcode="${escapeAttr(p.barcode)}"></td>
          <td>${escapeHTML(p.barcode || '')}</td>
          <td>${escapeHTML(p.name || '')}</td>
          <td>${escapeHTML(p.supplier || '')}</td>
          <td>${buyPriceDisplayHTML(p, '')}</td>
          <td class="sell-price-cell">${sellPriceDisplayHTML(p, '')}</td>
          <td>${escapeHTML(p.category || '')}</td>
          <td>${escapeHTML(p.quantity || '')}</td>
          <td><button class="edit-btn" data-history-edit-barcode="${escapeAttr(p.barcode)}" data-session-id="${escapeAttr(session.id)}" ${productIndex < 0 ? 'disabled' : ''}>Modifica</button></td>
        </tr>`;
        }).join('')}
      </tbody></table>`;
  body.dataset.loaded = '1';
}

function formatDate(value){
  const date = new Date(value);
  if(Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('it-IT');
}

function importBodyFor(id){
  return Array.from(document.querySelectorAll('.import-session-body')).find(el => el.dataset.sessionId === String(id));
}

function importCheckboxesFor(id){
  return Array.from(document.querySelectorAll('.import-product-checkbox')).filter(cb => cb.dataset.sessionId === String(id));
}

function toggleImportSession(id){
  const body = importBodyFor(id);
  if(!body) return;
  const opening = body.style.display !== 'block';
  body.style.display = opening ? 'block' : 'none';
  if(opening) openImportSessionIds.add(String(id));
  else openImportSessionIds.delete(String(id));
  if(opening && body.dataset.loaded !== '1') renderImportSessionBody(id);
}

function changeImportSessionPage(id, direction){
  const session = importSessions.find(s => s.id === String(id));
  if(!session) return;
  const totalPages = Math.max(1, Math.ceil(sessionBarcodes(session).length / importSessionPageSize));
  importSessionPages[id] = Math.min(totalPages, Math.max(1, importSessionPageFor(id) + direction));
  renderImportSessionBody(id);
}

function selectImportProducts(id){
  importCheckboxesFor(id).forEach(cb => cb.checked = true);
}

function deselectImportProducts(id){
  importCheckboxesFor(id).forEach(cb => cb.checked = false);
}

function editHistoryProduct(sessionId, barcode){
  const code = textValue(barcode);
  const index = productIndexByBarcode(code);
  if(index < 0){
    alert('Questo prodotto non è più presente nella lista prodotti.');
    return;
  }
  if(sessionId) openImportSessionIds.add(String(sessionId));
  openEditModal(index);
}

function deleteProductsByBarcodes(barcodes){
  const set = new Set(barcodes.map(String));
  products = products.filter(p => !set.has(String(getBarcode(p))));
  persistProducts(false);
}

function cleanupImportSessionState(id){
  delete importSessionPages[id];
  openImportSessionIds.delete(String(id));
}

function pruneOldImportSessions(touch = true){
  const removed = trimImportHistory();
  if(removed) persistImportSessions(touch);
  return removed;
}

async function deleteImportSessionFromHistory(id){
  const session = importSessions.find(s => s.id === String(id));
  if(!session) return;
  if(!confirm('Eliminare questa voce dalla cronologia? I prodotti importati restano salvati.')) return;
  importSessions = importSessions.filter(s => s.id !== String(id));
  cleanupImportSessionState(id);
  persistImportSessions(true);
  await saveCloudAfterChange('Cronologia aggiornata');
  renderImportSessions();
}

async function deleteSelectedImportProducts(id){
  const selected = importCheckboxesFor(id).filter(cb => cb.checked).map(cb => cb.dataset.barcode);
  if(!selected.length){
    alert('Nessun prodotto selezionato');
    return;
  }
  if(!confirm('Eliminare i prodotti selezionati?')) return;

  deleteProductsByBarcodes(selected);
  const session = importSessions.find(s => s.id === String(id));
  if(session){
    const set = new Set(selected.map(String));
    session.barcodes = sessionBarcodes(session).filter(barcode => !set.has(String(barcode)));
    session.products = session.products.filter(p => !set.has(String(p.barcode)));
    session.count = session.barcodes.length;
    if(!session.barcodes.length){
      importSessions = importSessions.filter(s => s.id !== String(id));
      cleanupImportSessionState(id);
    }
  }
  persistAll(true);
  await saveCloudAfterChange('Prodotti eliminati');
  renderImportSessions();
}

async function clearImportSessions(){
  if(!confirm('Svuotare tutta la cronologia importazioni? I prodotti restano salvati.')) return;
  importSessions = [];
  openImportSessionIds.clear();
  persistAll(true);
  await saveCloudAfterChange('Cronologia svuotata');
  renderImportSessions();
}

function freeBrowserMemory(){
  if(!confirm('Liberare memoria? Verrà svuotata solo la cronologia importazioni. I prodotti restano salvati.')) return;
  importSessions = [];
  importSessionPages = {};
  openImportSessionIds.clear();
  inventoryStorage.removeItem(STORAGE_IMPORTS_KEY);
  persistProducts(true);
  setCloudStatus('☁ Memoria liberata', 'ok');
  if(currentView === 'history') renderImportSessions();
  alert('Memoria liberata. I prodotti sono rimasti salvati; la cronologia importazioni è stata svuotata.');
}

async function bulkUpdateAutoSellPrices(){
  if(!confirm('Aggiornare il prezzo vendita di tutti i prodotti senza lucchetto? I prodotti con lucchetto non verranno modificati.')) return;
  let updated = 0;
  let locked = 0;
  let skipped = 0;

  products = products.map(product => {
    const current = canonicalProduct(product);
    if(getPriceLocked(current)){
      locked++;
      return current;
    }
    const nextSell = autoSellPriceTextFromBuy(getBuy(current));
    if(!nextSell){
      skipped++;
      return current;
    }
    if(textValue(getSell(current)) === textValue(nextSell)){
      return current;
    }
    updated++;
    return canonicalProduct({
      ...current,
      sellPrice: nextSell,
      vendita: nextSell
    });
  });

  persistProducts(true);
  renderCurrentView();
  const cloudResult = await saveCloudAfterChange('Prezzi vendita aggiornati', { silentDropboxError: true });
  const syncText = cloudResult.synced ? 'Dropbox aggiornato.' : 'Salvato sul dispositivo.';
  alert(`Prezzi vendita aggiornati: ${updated}\nProtetti con lucchetto: ${locked}\nSenza prezzo acquisto valido: ${skipped}\n${syncText}`);
}

function normalizeCategoryText(value){
  return textValue(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function productNeedsAutoCategory(product){
  const category = normalizeCategoryText(getCategory(product));
  return !category || category === 'SENZA CATEGORIA';
}

function productNeedsChatGPTCategory(product){
  const category = normalizeCategoryText(getCategory(product));
  return !category || category === 'SENZA CATEGORIA' || category === 'DA CONTROLLARE';
}

function priorityCategoryRules(){
  return [
    {
      category: 'Bagno',
      keywords: ['SOFFIONE','SOFFIONE DOCCIA','DOCCIA','DOCCETTA','DOCCETTA DOCCIA','TUBO DOCCIA','TENDA DOCCIA','RUBINETTO','FILTRO RUBINETTO','FILTRO PER RUBINETTO','COPRIWATER','COPRI WATER','SEDILE WC','SEDILE WATER']
    }
  ];
}

function priorityCategoryForProduct(product){
  const haystack = normalizeCategoryText([
    getName(product),
    getSupplier(product),
    getBarcode(product)
  ].join(' '));
  if(!haystack) return '';
  const match = priorityCategoryRules().find(rule => rule.keywords.some(keyword => haystack.includes(keyword)));
  return match ? match.category : '';
}

function productNeedsPriorityCategoryRepair(product){
  const priorityCategory = priorityCategoryForProduct(product);
  const currentCategory = normalizeCategoryText(getCategory(product));
  if(!priorityCategory || !currentCategory) return false;
  if(currentCategory === 'SENZA CATEGORIA' || currentCategory === 'DA CONTROLLARE') return false;
  return currentCategory === 'BELLEZZA' && currentCategory !== normalizeCategoryText(priorityCategory);
}

function productNeedsAppCategoryReview(product){
  const category = normalizeCategoryText(getCategory(product));
  if(!category || category === 'SENZA CATEGORIA' || category === 'DA CONTROLLARE') return false;
  const source = getCategorySource(product);
  if(source === 'chatgpt' || source === 'manual') return false;
  if(source === 'app') return true;
  const guessed = guessProductCategory(product);
  return guessed !== 'Da controllare' && category === normalizeCategoryText(guessed);
}

function autoCategoryRules(){
  return [
    {
      category: 'Giardinaggio',
      keywords: ['GIARDINO','GIARDINAGGIO','PISTOLA ACQUA GIARDINO','PISTOLA IRRIGAZIONE','LANCIA IRRIGAZIONE','IRRIGAZIONE','TUBO GIARDINO','ANNAFFIATOIO','RACCORDO GIARDINO']
    },
    {
      category: 'Giocattoli',
      keywords: ['GIOCATTOLO','GIOCHI','PALLONE','SUPER SANTOS','BOLLE DI SAPONE','BAMBOLA','PUZZLE','PISTOLA','MACCHINA GIOCATTOLO','TOYS']
    },
    {
      category: 'Cancelleria',
      keywords: ['PENNA','PENNE','MATITA','MATITE','EVIDENZIATORE','MARCATORE','MARCATORI','POSCA','TRATTO','QUADERNO','QUADERNI','RISMA','CARTA','CARTONCINO','FOGLI','BLOCCO','DORSINO','RILEGAFOLI','GONIOMETRO','SQUADRA','RIGHELLO','TEMPERA','COLLA','SCOTCH','NASTRO ADESIVO','ETICHETTA','ETICHETTE','PENNARELLO','PENNARELLI','CORRETTORE','CUCITRICE','FERMAGLI']
    },
    {
      category: 'Elettronica',
      keywords: ['CARICATORE','CAVO','USB','TYPE C','TYPE-C','AURICOLARE','AURICOLARI','WIRELESS','ADATTATORE','ADAPTOR','SPINA','MULTIFUNZIONE','TERMOMETRO','LUCE','LAMPADA','LED','BATTERIA','PILE']
    },
    {
      category: 'Pulizia',
      keywords: ['DETERSIVO','DETERGENTE','SGRASSANTE','SAPONE LIQUIDO','SAPONE MANI','SPUGNA','PANNI','PANNO','SCOPA','MOCIO','CANDEGGINA','ANTIALGHE','WC','DISINFETTANTE']
    },
    {
      category: 'Bagno',
      keywords: ['SOFFIONE','SOFFIONE DOCCIA','DOCCIA','DOCCETTA','TUBO DOCCIA','TENDA DOCCIA','RUBINETTO','FILTRO RUBINETTO','FILTRO PER RUBINETTO','COPRIWATER','COPRI WATER','SEDILE WC','SEDILE WATER','PORTASAPONE','PORTA SAPONE','SCOPINO WC','TAPPETO BAGNO','BAGNO']
    },
    {
      category: 'Casa',
      keywords: ['SECCHIELLO','SECCHELLO','CONTENITORE','BARATTOLO','CESTINO','CENTRINI','TOVAGLIA','PIATTO','PIATTI','BICCHIERE','BICCHIERI','POSATE','TUBO DI SCARICO','SUPPORTO DA PARETE','GANCIO','MOLLETTE','APPENDINO','VASSOIO']
    },
    {
      category: 'Bellezza',
      keywords: ['CREMA','SOLARE','SHAMPOO','BAGNOSCHIUMA','PROFUMO','PETTINE','SPAZZOLA','GEL','TRUCCO','COSMETICO']
    },
    {
      category: 'Ferramenta',
      keywords: ['VITE','VITI','CACCIAVITE','CHIAVE INGLESE','MARTELLO','PINZA','NASTRO ISOLANTE','SILICONE','COLLA A CALDO','FASCETTA','FASCETTE']
    },
    {
      category: 'Feste',
      keywords: ['FESTA','NATALE','HALLOWEEN','CARNEVALE','PALLONCINI','CANDELINE','ADDOBBO','DECORAZIONE']
    }
  ];
}

function guessProductCategory(product){
  const haystack = normalizeCategoryText([
    getName(product),
    getSupplier(product),
    getBarcode(product)
  ].join(' '));
  if(!haystack) return 'Da controllare';
  const priorityCategory = priorityCategoryForProduct(product);
  if(priorityCategory) return priorityCategory;
  const rules = autoCategoryRules();
  const match = rules.find(rule => rule.keywords.some(keyword => haystack.includes(keyword)));
  return match ? match.category : 'Da controllare';
}

async function autoCategorizeMissingProducts(){
  const updates = [];
  const counts = {};

  products.forEach((product, index) => {
    if(!productNeedsAutoCategory(product)) return;
    const category = guessProductCategory(product);
    updates.push({ index, category });
    counts[category] = (counts[category] || 0) + 1;
  });

  if(!updates.length){
    alert('Nessun prodotto senza categoria da aggiornare.');
    return;
  }

  const summary = Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([category, count]) => `${category}: ${count}`)
    .join('\n');
  if(!confirm(`Categorizzare automaticamente ${updates.length} prodotti senza categoria?\n\n${summary}\n\nI prodotti già categorizzati non verranno modificati.`)) return;

  updates.forEach(({ index, category }) => {
    const current = canonicalProduct(products[index]);
    products[index] = canonicalProduct({
      ...current,
      category,
      categoria: category,
      categorySource: 'app',
      categoriaFonte: 'app'
    });
  });

  openCategoryFolderName = '';
  persistProducts(true);
  renderCurrentView();
  const cloudResult = await saveCloudAfterChange('Categorie aggiornate', { silentDropboxError: true });
  const syncText = cloudResult.synced ? 'Dropbox aggiornato.' : 'Salvato sul dispositivo.';
  alert(`Categorie aggiornate: ${updates.length}\n${syncText}`);
}

function chatGPTCategoryList(){
  const existing = categoryOptions();
  const automatic = autoCategoryRules().map(rule => rule.category);
  return Array.from(new Set([...existing, ...automatic, 'Da controllare'].map(textValue).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b));
}

function chatGPTProductPayload(index){
  const product = products[index];
  return {
    barcode: getBarcode(product),
    name: getName(product),
    supplier: getSupplier(product)
  };
}

function normalizeSuggestedCategory(value){
  const category = textValue(value);
  if(!category) return 'Da controllare';
  return category.length > 40 ? category.slice(0, 40).trim() : category;
}

async function requestChatGPTCategories(batch, categories){
  const apiKey = textValue(inventoryStorage.getItem(CATEGORIZER_API_KEY_KEY));
  const response = await fetch(chatGPTCategoryEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-Inventory-Key': apiKey } : {}) },
    body: JSON.stringify({ products: batch, categories })
  });
  let data = null;
  try{
    data = await response.json();
  }catch(error){
    data = null;
  }
  if(!response.ok){
    const error = new Error(data?.error || 'ChatGPT non disponibile');
    error.status = response.status;
    throw error;
  }
  if(!Array.isArray(data?.items)){
    throw new Error('Risposta ChatGPT non valida');
  }
  return data.items;
}

function chatGPTSetupErrorMessage(error){
  const status = Number(error?.status || 0);
  if([404, 405, 501].includes(status)){
    return 'Funzione ChatGPT non trovata sul sito. Carica anche la cartella api con il file api/categorize-products.js, poi fai Redeploy su Vercel.';
  }
  if(status === 403 && /app/i.test(String(error?.message || ''))){
    return 'Chiave app ChatGPT mancante o errata. Inseriscila in Impostazioni > ChatGPT categorie (la stessa di INVENTORY_API_KEY su Vercel).';
  }
  if(status === 401 || status === 403){
    return 'Chiave OpenAI non valida o senza permesso. Controlla la chiave salvata su Vercel e fai Redeploy.';
  }
  if(status === 429){
    return 'OpenAI ha bloccato temporaneamente la richiesta per limite credito o troppe richieste. Controlla credito e limiti OpenAI.';
  }
  if(status >= 500){
    return 'ChatGPT non è configurato sul server. Controlla che la chiave OpenAI sia salvata su Vercel e fai Redeploy.';
  }
  return 'ChatGPT non è raggiungibile. Controlla di usare il sito Vercel aggiornato, con cartella api caricata e Redeploy completato.';
}

async function categorizeWithChatGPT(){
  if(location.protocol === 'file:'){
    alert('ChatGPT funziona dal sito pubblicato o da localhost con server API, non aprendo il file diretto.');
    return;
  }
  const candidateIndexes = [];
  const repairIndexes = [];
  products.forEach((product, index) => {
    if(productNeedsChatGPTCategory(product)){
      candidateIndexes.push(index);
    }else if(productNeedsPriorityCategoryRepair(product)){
      repairIndexes.push(index);
    }
  });
  if(!candidateIndexes.length && !repairIndexes.length){
    alert('Nessun prodotto senza categoria, Da controllare o correzione sicura da aggiornare.');
    return;
  }

  const batches = Math.ceil(candidateIndexes.length / chatGPTCategoryBatchSize);
  const chatGPTText = candidateIndexes.length
    ? `ChatGPT categorizza ${candidateIndexes.length} prodotti in ${batches} blocchi da massimo ${chatGPTCategoryBatchSize}.`
    : 'Non ci sono prodotti da inviare a ChatGPT.';
  const repairText = repairIndexes.length
    ? `\nCorrezioni sicure locali: ${repairIndexes.length} prodotti tipo doccetta/doccia/rubinetto da Bellezza a Bagno.`
    : '';
  if(!confirm(`${chatGPTText}${repairText}\n\nVengono inviati solo barcode, nome prodotto e fornitore. I prezzi non vengono inviati.`)) return;

  const categories = chatGPTCategoryList();
  let updated = 0;
  let repaired = 0;
  let processed = 0;
  let failedBatches = 0;

  repairIndexes.forEach(index => {
    const category = priorityCategoryForProduct(products[index]);
    if(!category) return;
    const current = canonicalProduct(products[index]);
    products[index] = canonicalProduct({
      ...current,
      category,
      categoria: category,
      categorySource: 'chatgpt',
      categoriaFonte: 'chatgpt'
    });
    updated++;
    repaired++;
  });
  if(repaired) persistProducts(false);

  for(let start = 0; start < candidateIndexes.length; start += chatGPTCategoryBatchSize){
    const indexes = candidateIndexes.slice(start, start + chatGPTCategoryBatchSize);
    const batch = indexes.map(chatGPTProductPayload);
    const batchNumber = Math.floor(start / chatGPTCategoryBatchSize) + 1;
    setCloudStatus(`☁ ChatGPT categorie ${processed}/${candidateIndexes.length}`, '');

    try{
      const suggestions = await requestChatGPTCategories(batch, categories);
      const byBarcode = new Map(suggestions.map(item => [textValue(item.barcode), normalizeSuggestedCategory(item.category)]));
      indexes.forEach(index => {
        const barcode = getBarcode(products[index]);
        const category = priorityCategoryForProduct(products[index]) || byBarcode.get(barcode) || 'Da controllare';
        const current = canonicalProduct(products[index]);
        products[index] = canonicalProduct({
          ...current,
          category,
          categoria: category,
          categorySource: 'chatgpt',
          categoriaFonte: 'chatgpt'
        });
        updated++;
      });
      processed += indexes.length;
      persistProducts(false);
    }catch(error){
      console.error('Errore categorizzazione ChatGPT blocco', batchNumber, error);
      if(updated === 0 && processed === 0){
        setCloudStatus('☁ ChatGPT non configurato', 'err');
        alert(chatGPTSetupErrorMessage(error));
        return;
      }
      failedBatches++;
      processed += indexes.length;
    }

    if(batchNumber % 5 === 0) renderCurrentView();
    await new Promise(resolve => setTimeout(resolve, 60));
  }

  persistProducts(true);
  renderCurrentView();
  const cloudResult = await saveCloudAfterChange('Categorie ChatGPT aggiornate', { silentDropboxError: true });
  const syncText = cloudResult.synced ? 'Dropbox aggiornato.' : 'Salvato sul dispositivo.';
  const failText = failedBatches ? `\nBlocchi con errore: ${failedBatches}. Quei prodotti sono in Da controllare.` : '';
  const repairResultText = repaired ? `\nCorrezioni bagno: ${repaired}` : '';
  alert(`Categorie aggiornate: ${updated}${repairResultText}\n${syncText}${failText}`);
}

async function recategorizeAppCategoriesWithChatGPT(){
  if(location.protocol === 'file:'){
    alert('ChatGPT funziona dal sito pubblicato o da localhost con server API, non aprendo il file diretto.');
    return;
  }

  const candidateIndexes = [];
  products.forEach((product, index) => {
    if(productNeedsAppCategoryReview(product)) candidateIndexes.push(index);
  });

  if(!candidateIndexes.length){
    alert('Nessuna categoria fatta dall’app da ricontrollare. Quelle già fatte da ChatGPT o manuali vengono saltate.');
    return;
  }

  const batches = Math.ceil(candidateIndexes.length / chatGPTCategoryBatchSize);
  if(!confirm(`Far ricontrollare a ChatGPT ${candidateIndexes.length} prodotti categorizzati dall’app?\n\nLe categorie già fatte da ChatGPT o manuali vengono saltate.\nL'app lavora in ${batches} blocchi da massimo ${chatGPTCategoryBatchSize} prodotti per evitare memoria piena.`)) return;

  const categories = chatGPTCategoryList();
  let updated = 0;
  let processed = 0;
  let failedBatches = 0;

  for(let start = 0; start < candidateIndexes.length; start += chatGPTCategoryBatchSize){
    const indexes = candidateIndexes.slice(start, start + chatGPTCategoryBatchSize);
    const batch = indexes.map(chatGPTProductPayload);
    const batchNumber = Math.floor(start / chatGPTCategoryBatchSize) + 1;
    setCloudStatus(`☁ ChatGPT controllo app ${processed}/${candidateIndexes.length}`, '');

    try{
      const suggestions = await requestChatGPTCategories(batch, categories);
      const byBarcode = new Map(suggestions.map(item => [textValue(item.barcode), normalizeSuggestedCategory(item.category)]));
      indexes.forEach(index => {
        const barcode = getBarcode(products[index]);
        const category = priorityCategoryForProduct(products[index]) || byBarcode.get(barcode) || getCategory(products[index]) || 'Da controllare';
        const current = canonicalProduct(products[index]);
        products[index] = canonicalProduct({
          ...current,
          category,
          categoria: category,
          categorySource: 'chatgpt',
          categoriaFonte: 'chatgpt'
        });
        updated++;
      });
      processed += indexes.length;
      persistProducts(false);
    }catch(error){
      console.error('Errore ricontrollo categorie app blocco', batchNumber, error);
      if(updated === 0 && processed === 0){
        setCloudStatus('☁ ChatGPT non configurato', 'err');
        alert(chatGPTSetupErrorMessage(error));
        return;
      }
      failedBatches++;
      processed += indexes.length;
    }

    if(batchNumber % 5 === 0) renderCurrentView();
    await new Promise(resolve => setTimeout(resolve, 60));
  }

  persistProducts(true);
  renderCurrentView();
  const cloudResult = await saveCloudAfterChange('Categorie app ricontrollate con ChatGPT', { silentDropboxError: true });
  const syncText = cloudResult.synced ? 'Dropbox aggiornato.' : 'Salvato sul dispositivo.';
  const failText = failedBatches ? `\nBlocchi con errore: ${failedBatches}.` : '';
  alert(`Categorie app ricontrollate con ChatGPT: ${updated}\n${syncText}${failText}`);
}

function supplierOptions(){
  return Array.from(new Set(products.map(p => getSupplier(p)).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b));
}

function updateSupplierOptions(){
  const list = document.getElementById('supplierOptions');
  if(!list) return;
  const options = supplierOptions().map(name => `<option value="${escapeAttr(name)}"></option>`);
  list.innerHTML = options.join('');
}

function categoryOptions(){
  return Array.from(new Set(products
    .map(p => getCategory(p))
    .map(textValue)
    .filter(Boolean)
    .filter(name => normalizeCategoryText(name) !== 'SENZA CATEGORIA')))
    .sort((a, b) => a.localeCompare(b));
}

function updateCategoryOptions(){
  const list = document.getElementById('categoryOptions');
  if(!list) return;
  const options = categoryOptions().map(name => `<option value="${escapeAttr(name)}"></option>`);
  list.innerHTML = options.join('');
}

function updateProductFormOptions(){
  updateSupplierOptions();
  updateCategoryOptions();
}

function openEditModal(index){
  if(index < 0 || index >= products.length) return;
  updateProductFormOptions();
  editingIndex = index;
  const p = products[index];
  editingBarcode = getBarcode(p);
  document.getElementById('editBarcode').value = getBarcode(p);
  document.getElementById('editName').value = getName(p);
  document.getElementById('editSupplier').value = getSupplier(p);
  document.getElementById('editCategory').value = getCategory(p);
  document.getElementById('editQuantity').value = getQuantity(p);
  document.getElementById('editBuy').value = getBuy(p);
  document.getElementById('editSell').value = getSell(p);
  const editLock = document.getElementById('editPriceLocked');
  if(editLock) editLock.checked = getPriceLocked(p);
  document.getElementById('editModal').style.display = 'flex';
}

function closeEditModal(){
  document.getElementById('editModal').style.display = 'none';
  editingIndex = null;
  editingBarcode = '';
}

function productFromForm(prefix){
  return canonicalProduct({
    barcode: document.getElementById(prefix + 'Barcode').value,
    name: document.getElementById(prefix + 'Name').value,
    supplier: document.getElementById(prefix + 'Supplier').value,
    category: document.getElementById(prefix + 'Category').value,
    quantity: document.getElementById(prefix + 'Quantity')?.value || '',
    buyPrice: document.getElementById(prefix + 'Buy').value,
    sellPrice: document.getElementById(prefix + 'Sell').value,
    priceLocked: Boolean(document.getElementById(prefix + 'PriceLocked')?.checked)
  });
}

function validateProduct(product, ignoreIndex = -1){
  if(!product.barcode || !product.name){
    alert('Inserisci barcode e nome prodotto');
    return false;
  }
  const duplicateIndex = products.findIndex((p, index) => index !== ignoreIndex && String(getBarcode(p)) === String(product.barcode));
  if(duplicateIndex >= 0){
    alert('Barcode già presente');
    return false;
  }
  return true;
}

async function saveEditProduct(){
  if(editingIndex === null) return;
  // Dopo una sincronizzazione la posizione nella lista puo cambiare: si usa il barcode.
  if(editingBarcode){
    const currentIndex = productIndexByBarcode(editingBarcode);
    if(currentIndex < 0){
      alert('Questo prodotto non e piu presente (aggiornato da un altro dispositivo). Chiudi e riapri il prodotto.');
      return;
    }
    editingIndex = currentIndex;
  }
  const previousProduct = canonicalProduct(products[editingIndex]);
  const oldBarcode = getBarcode(previousProduct);
  const formProduct = productFromForm('edit');
  const preservedBuyChange = preserveBuyPriceChangeDataIfSame(previousProduct, formProduct);
  const categoryChanged = normalizeCategoryText(getCategory(previousProduct)) !== normalizeCategoryText(getCategory(formProduct));
  const categorySource = categoryChanged
    ? (getCategory(formProduct) ? 'manual' : '')
    : getCategorySource(previousProduct);
  const product = canonicalProduct({
    ...formProduct,
    categorySource,
    categoriaFonte: categorySource,
    ...preservedBuyChange,
    andamentoAcquisto: preservedBuyChange.buyPriceTrend,
    acquistoPrecedente: preservedBuyChange.buyPricePrevious,
    variazioneAcquistoValore: preservedBuyChange.buyPriceChange,
    dataVariazioneAcquisto: preservedBuyChange.buyPriceChangedAt
  });
  if(!validateProduct(product, editingIndex)) return;
  products[editingIndex] = product;
  if(oldBarcode && oldBarcode !== product.barcode && saleCart[oldBarcode]){
    saleCart[product.barcode] = Number(saleCart[product.barcode] || 0) + Number(saleCart[oldBarcode] || 0);
    delete saleCart[oldBarcode];
    saleCartOrder = saleCartOrder
      .map(barcode => barcode === oldBarcode ? product.barcode : barcode)
      .filter((barcode, index, list) => barcode && list.indexOf(barcode) === index);
    currentSaleBarcode = product.barcode;
    persistSaleCart();
  }else if(currentSaleBarcode === oldBarcode){
    currentSaleBarcode = product.barcode;
  }
  persistProducts(true);
  closeEditModal();
  await saveCloudAfterChange('Salvato');
  renderCurrentView();
}

function openNewProductModal(prefillBarcode = ''){
  updateProductFormOptions();
  ['newBarcode','newName','newSupplier','newCategory','newQuantity','newBuy','newSell'].forEach(id => document.getElementById(id).value = '');
  const newLock = document.getElementById('newPriceLocked');
  if(newLock) newLock.checked = false;
  const barcode = textValue(prefillBarcode);
  if(barcode) document.getElementById('newBarcode').value = barcode;
  document.getElementById('newProductModal').style.display = 'flex';
  setTimeout(() => document.getElementById(barcode ? 'newName' : 'newBarcode').focus(), 100);
}

function openNewProductFromSaleBarcode(barcode){
  const code = textValue(barcode);
  openNewProductModal(code);
}

function closeNewProductModal(){
  document.getElementById('newProductModal').style.display = 'none';
}

async function saveNewProduct(){
  const formProduct = productFromForm('new');
  const newCategorySource = getCategory(formProduct) ? 'manual' : '';
  const product = canonicalProduct({
    ...formProduct,
    categorySource: newCategorySource,
    categoriaFonte: newCategorySource
  });
  if(!product.barcode || !product.name){
    alert('Inserisci barcode e nome prodotto');
    return;
  }

  const existing = products.findIndex(p => String(getBarcode(p)) === String(product.barcode));
  if(existing >= 0){
    const previousProduct = canonicalProduct(products[existing]);
    const preservedBuyChange = preserveBuyPriceChangeDataIfSame(previousProduct, product);
    const categoryChanged = normalizeCategoryText(getCategory(previousProduct)) !== normalizeCategoryText(getCategory(product));
    const categorySource = categoryChanged
      ? (getCategory(product) ? 'manual' : '')
      : getCategorySource(previousProduct);
    products[existing] = canonicalProduct({
      ...product,
      categorySource,
      categoriaFonte: categorySource,
      ...preservedBuyChange,
      andamentoAcquisto: preservedBuyChange.buyPriceTrend,
      acquistoPrecedente: preservedBuyChange.buyPricePrevious,
      variazioneAcquistoValore: preservedBuyChange.buyPriceChange,
      dataVariazioneAcquisto: preservedBuyChange.buyPriceChangedAt
    });
  }
  else products.unshift(product);

  const wasSalesView = currentView === 'sales';
  persistProducts(true);
  closeNewProductModal();
  currentPage = 1;
  if(wasSalesView) prepareSalesAfterProductSave(product);
  await saveCloudAfterChange('Salvato');
  renderCurrentView();
  if(wasSalesView) prepareSalesAfterProductSave(product);
}

async function deleteProduct(index){
  if(index < 0 || index >= products.length) return;
  if(!confirm('Eliminare prodotto?')) return;
  products.splice(index, 1);
  persistProducts(true);
  await saveCloudAfterChange('Eliminato');
  renderCurrentView();
}

function toggleSelectProducts(){
  allSelected = !allSelected;
  document.querySelectorAll('.product-checkbox').forEach(cb => cb.checked = allSelected);
  document.getElementById('toggleSelectBtn').innerText = allSelected ? 'Deseleziona prodotti' : 'Seleziona prodotti';
}

async function deleteSelectedProducts(){
  await deleteIndexes(selectedIndexes('.product-checkbox'), 'Eliminati');
  allSelected = false;
  document.getElementById('toggleSelectBtn').innerText = 'Seleziona prodotti';
}

function nextPage(){
  currentPage++;
  renderProducts();
}

function prevPage(){
  if(currentPage > 1) currentPage--;
  renderProducts();
}

function exportExcel(){
  exportProductListExcel(products, 'prodotti.xlsx', 'Nessun prodotto da esportare');
}

function normalizeKey(key){
  return String(key || '').trim().toLowerCase().replace(/\s+/g, '');
}

function getValue(row, keys){
  const map = {};
  Object.keys(row).forEach(k => map[normalizeKey(k)] = row[k]);
  for(const k of keys){
    const v = map[normalizeKey(k)];
    if(v !== undefined) return v;
  }
  return '';
}

function supplierNameFromFileName(fileName){
  return textValue(fileName)
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function importSellFromBuyIfMissing(buyValue, sellValue){
  const sellText = textValue(sellValue);
  if(sellText) return sellText;
  return autoSellPriceTextFromBuy(buyValue);
}

function confirmImportSuppliers(productsToImport){
  const suppliers = Array.from(new Set((productsToImport || [])
    .map(product => getSupplier(product))
    .filter(Boolean)));
  if(suppliers.length <= 1) return true;
  const preview = suppliers.slice(0, 8).join(', ');
  const more = suppliers.length > 8 ? ` e altri ${suppliers.length - 8}` : '';
  return confirm(
    `Questo file contiene ${suppliers.length} fornitori diversi:\n${preview}${more}\n\nVuoi continuare con l'importazione?`
  );
}

async function importExcel(event){
  const file = event.target.files[0];
  if(!file) return;
  if(!window.XLSX){
    alert('Libreria Excel non disponibile');
    event.target.value = '';
    return;
  }

  const before = new Set(products.map(p => String(getBarcode(p))));
  const reader = new FileReader();
  const fileName = file.name.toLowerCase();
  const supplierFromFileName = supplierNameFromFileName(file.name);

  reader.onload = async function(e){
    try{
      const wb = fileName.endsWith('.csv')
        ? XLSX.read(e.target.result, { type: 'string' })
        : XLSX.read(new Uint8Array(e.target.result), { type: 'array', raw: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
      let imported = 0;
      let updated = 0;
      let buyIncreased = 0;
      let buyDecreased = 0;
      let historyNote = '';
      const importProducts = [];

      for(const row of rows){
        const importBuyPrice = getValue(row, ['Acquisto','Prezzo Acquisto','BuyPrice','进价']);
        const importSellPrice = getValue(row, ['Vendita','Prezzo Vendita','SellPrice','售价']);
        const importPriceLocked = getValue(row, ['Prezzo Bloccato','Bloccato','Lock','Locked','Lucchetto']);
        const importSupplier = textValue(getValue(row, ['Fornitore','Supplier','Nome Fornitore','供应商'])) || supplierFromFileName;
        const product = canonicalProduct({
          barcode: getValue(row, ['Barcode','Codice','EAN','条码']),
          name: getValue(row, ['Prodotto','Nome','Product','商品']),
          supplier: importSupplier,
          category: getValue(row, ['Categoria','Category','类别']),
          quantity: getValue(row, ['Quantità','Quantita','Qta','Qty','Quantity','Giacenza','Stock','数量','库存']),
          buyPrice: importBuyPrice,
          sellPrice: importSellFromBuyIfMissing(importBuyPrice, importSellPrice),
          priceLocked: boolValue(importPriceLocked)
        });
        if(!product.barcode) continue;
        importProducts.push(product);
      }

      if(!confirmImportSuppliers(importProducts)){
        event.target.value = '';
        setCloudStatus('☁ Import annullato', 'err');
        return;
      }

      const importChangedAt = new Date().toISOString();
      for(const product of importProducts){
        const existing = products.findIndex(p => String(getBarcode(p)) === String(product.barcode));
        if(existing >= 0){
          const currentProduct = canonicalProduct(products[existing]);
          const buyChange = buyPriceChangeData(currentProduct, product, importChangedAt);
          if(buyChange.buyPriceTrend === 'up') buyIncreased++;
          if(buyChange.buyPriceTrend === 'down') buyDecreased++;
          const importedProduct = canonicalProduct({
            ...product,
            ...buyChange,
            andamentoAcquisto: buyChange.buyPriceTrend,
            acquistoPrecedente: buyChange.buyPricePrevious,
            variazioneAcquistoValore: buyChange.buyPriceChange,
            dataVariazioneAcquisto: buyChange.buyPriceChangedAt
          });
          products[existing] = getPriceLocked(currentProduct)
            ? canonicalProduct({
                ...importedProduct,
                sellPrice: getSell(currentProduct),
                vendita: getSell(currentProduct),
                priceLocked: true,
                prezzoBloccato: true
              })
            : importedProduct;
          updated++;
        }else{
          products.push(canonicalProduct({
            ...product,
            buyPriceTrend: '',
            buyPricePrevious: '',
            buyPriceChange: '',
            buyPriceChangedAt: '',
            andamentoAcquisto: '',
            acquistoPrecedente: '',
            variazioneAcquistoValore: '',
            dataVariazioneAcquisto: ''
          }));
          imported++;
        }
      }

      persistProducts(true);
      const importedNow = products.filter(p => {
        const b = String(getBarcode(p));
        return b && !before.has(b);
      });

      if(importedNow.length){
        const importSessionId = uniqueRecordId('imp_');
        importSessions.unshift({
          id: importSessionId,
          fileName: file.name,
          time: new Date().toISOString(),
          count: importedNow.length,
          barcodes: importedNow.map(p => p.barcode)
        });
        persistImportSessions(true);
        if(!importSessions.some(session => session.id === importSessionId)){
          historyNote = '\nLa lista di questa importazione supera lo spazio riservato alla cronologia. Tutti i prodotti sono stati aggiunti al catalogo.';
        }
      }

      currentPage = 1;
      renderProducts();
      event.target.value = '';
      const cloudResult = await saveCloudAfterChange('Import salvato', { silentDropboxError: true });
      const syncMessage = cloudResult.synced
        ? 'Dropbox aggiornato.'
        : cloudResult.localSaved
          ? 'Salvato sul dispositivo. Dropbox non aggiornato: ' + (cloudResult.message || 'riprova Sincronizza dati.')
          : 'Salvataggio non riuscito: esporta un backup prima di chiudere.';
      alert(`Import completato!\nNuovi: ${imported}\nAggiornati: ${updated}\nAcquisto aumentato: ${buyIncreased}\nAcquisto abbassato: ${buyDecreased}\n${syncMessage}${historyNote}`);
    }catch(err){
      console.error(err);
      if(isStorageQuotaError(err)){
        setCloudStatus('☁ Memoria del browser piena', 'err');
        showStorageFailure();
        alert('Salvataggio non riuscito. I dati aperti possono essere esportati dal pulsante Esporta backup prima di chiudere.');
      }else{
        setCloudStatus('☁ Errore import', 'err');
        alert('Errore importazione');
      }
    }
  };

  if(fileName.endsWith('.csv')) reader.readAsText(file, 'UTF-8');
  else reader.readAsArrayBuffer(file);
}

function saveDropboxSettings(options = {}){
  const appKey = textValue(document.getElementById('dropboxAppKey')?.value);
  const refreshToken = textValue(document.getElementById('dropboxRefreshToken')?.value);
  const token = textValue(document.getElementById('dropboxToken')?.value);
  const path = textValue(document.getElementById('dropboxPath')?.value);
  const backupFolder = textValue(document.getElementById('dropboxBackupFolder')?.value);
  const removesCredentials = [
    [DROPBOX_APP_KEY_KEY, appKey],
    [DROPBOX_REFRESH_TOKEN_KEY, refreshToken],
    [DROPBOX_TOKEN_KEY, token]
  ].some(([key, value]) => inventoryStorage.getItem(key) && !value);
  if(removesCredentials && !confirm('Salvare queste impostazioni rimuove una o piu credenziali Dropbox da questo dispositivo. La sincronizzazione potrebbe interrompersi e richiedere un nuovo collegamento.\n\nProdotti, quantita, vendite, carrello e cronologia restano salvati. Continuare?')) return false;
  const credentialsChanged = getDropboxAppKey() !== appKey || getDropboxRefreshToken() !== refreshToken || getDropboxToken() !== token;
  if(appKey) inventoryStorage.setItem(DROPBOX_APP_KEY_KEY, appKey);
  else inventoryStorage.removeItem(DROPBOX_APP_KEY_KEY);
  if(refreshToken) inventoryStorage.setItem(DROPBOX_REFRESH_TOKEN_KEY, refreshToken);
  else inventoryStorage.removeItem(DROPBOX_REFRESH_TOKEN_KEY);
  if(token) inventoryStorage.setItem(DROPBOX_TOKEN_KEY, token);
  else inventoryStorage.removeItem(DROPBOX_TOKEN_KEY);
  inventoryStorage.removeItem(DROPBOX_TOKEN_EXPIRES_KEY);
  setDropboxPath(path);
  setDropboxBackupFolder(backupFolder);
  if(credentialsChanged) dropboxConnectionState = 'unverified';
  resetFolderPicker(getDropboxBackupFolder());
  if(!options.silent){
    setCloudStatus(hasDropboxCredentials() ? '☁ Dropbox salvato' : '☁ Token Dropbox rimosso', hasDropboxCredentials() ? 'ok' : 'err');
    setFolderPickerStatus(
      hasDropboxCredentials()
        ? 'Impostazioni salvate. Premi Aggiorna cartelle per esplorare i backup.'
        : 'Configura il collegamento con Collega account.',
      hasDropboxCredentials() ? 'ok' : 'err'
    );
  }
  updateDropboxAccountStatus();
  return true;
}

async function loadDropboxFolderPicker(path = dropboxFolderPickerPath){
  const request = ++dropboxFolderPickerRequest;
  const cleanPath = normalizeDropboxFolderPath(path);
  dropboxFolderPickerLoading = true;
  dropboxFolderPickerReady = false;
  setFolderPickerCurrent(cleanPath);
  setFolderPickerOptions([], 'Caricamento sottocartelle...');
  updateFolderPickerControls();
  if(!hasDropboxCredentials()){
    dropboxFolderPickerLoading = false;
    setFolderPickerOptions([], 'Collegamento Dropbox da configurare.');
    setFolderPickerStatus('Configura Dropbox con Collega account, poi aggiorna le cartelle.', 'err');
    updateFolderPickerControls();
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try{
    setFolderPickerStatus('Caricamento sottocartelle Dropbox...');
    const deadline = new Promise((resolve, reject) => controller.signal.addEventListener('abort', () => reject(new Error('DROPBOX_FOLDER_TIMEOUT')), { once: true }));
    const folders = await Promise.race([dropboxListFolders(cleanPath, controller.signal), deadline]);
    if(request !== dropboxFolderPickerRequest) return;
    dropboxFolderPickerReady = true;
    setFolderPickerOptions(folders, 'Nessuna sottocartella in questa posizione.');
    setFolderPickerStatus(
      folders.length
        ? `${folders.length} sottocartelle disponibili.`
        : 'Non ci sono sottocartelle. I file di backup non sono elencati; puoi usare la cartella aperta.',
      'ok'
    );
    setDropboxConnectionState('verified');
  }catch(error){
    if(request !== dropboxFolderPickerRequest) return;
    setFolderPickerOptions([], 'Elenco non disponibile.');
    let message = controller.signal.aborted ? 'Dropbox impiega troppo tempo a rispondere. Premi Aggiorna cartelle per riprovare.'
      : error?.message === 'DROPBOX_LIST_409' ? 'Cartella non trovata o non accessibile. Usa la freccia per tornare al livello superiore.'
      : error?.message === 'DROPBOX_LIST_403' ? 'Dropbox non consente di leggere queste cartelle. Controlla i permessi del collegamento.'
      : ['DROPBOX_AUTH', 'DROPBOX_REFRESH_AUTH', 'NO_DROPBOX_TOKEN'].includes(error?.message) ? 'Collegamento Dropbox non valido o scaduto. Usa Collega account.'
      : isDropboxNetworkError(error) ? 'Dropbox non raggiungibile. Controlla la connessione e premi Aggiorna cartelle.'
      : 'Impossibile caricare le sottocartelle. Premi Aggiorna cartelle per riprovare.';
    if(location.protocol === 'file:') message += ' Per Dropbox apri il sito HTTPS o localhost.';
    setFolderPickerStatus(message, 'err');
    handleDropboxError(error, false);
  }finally{
    clearTimeout(timeout);
    if(request === dropboxFolderPickerRequest){
      dropboxFolderPickerLoading = false;
      updateFolderPickerControls();
    }
  }
}

async function openSelectedDropboxFolder(path){
  if(dropboxFolderPickerLoading || !path) return;
  await loadDropboxFolderPicker(path);
}

async function useSelectedDropboxFolder(){
  if(dropboxFolderPickerLoading || !dropboxFolderPickerReady || !hasDropboxCredentials()) return;
  const folder = displayDropboxFolderPath(dropboxFolderPickerPath);
  const input = document.getElementById('dropboxBackupFolder');
  if(input) input.value = folder;
  setDropboxBackupFolder(folder);
  try{ await inventoryStorage.flush(); }catch(error){ showStorageFailure(); return; }
  setFolderPickerStatus('Cartella backup salvata: ' + folder, 'ok');
  setCloudStatus('☁ Cartella backup selezionata', 'ok');
}

async function goUpDropboxFolder(){
  if(dropboxFolderPickerLoading || !hasDropboxCredentials()) return;
  const current = normalizeDropboxFolderPath(dropboxFolderPickerPath);
  if(!current) return;
  const parent = current.split('/').slice(0, -1).join('/');
  await loadDropboxFolderPicker(parent);
}

function clearDropboxToken(){
  if(!confirm('Scollegare Dropbox da questo dispositivo?\n\nLa sincronizzazione si interrompe finche non ricolleghi l\'account. Prodotti, quantita, vendite, carrello e cronologia restano salvati.')) return false;
  inventoryStorage.removeItem(DROPBOX_TOKEN_KEY);
  inventoryStorage.removeItem(DROPBOX_TOKEN_EXPIRES_KEY);
  inventoryStorage.removeItem(DROPBOX_APP_KEY_KEY);
  inventoryStorage.removeItem(DROPBOX_REFRESH_TOKEN_KEY);
  const appKeyInput = document.getElementById('dropboxAppKey');
  const refreshInput = document.getElementById('dropboxRefreshToken');
  const tokenInput = document.getElementById('dropboxToken');
  if(appKeyInput) appKeyInput.value = '';
  if(refreshInput) refreshInput.value = '';
  if(tokenInput) tokenInput.value = '';
  setDropboxConnectionState('unverified');
  resetFolderPicker(getDropboxBackupFolder());
  setFolderPickerStatus('Dropbox scollegato. Collega account Dropbox per scegliere le cartelle.', 'err');
  setCloudStatus('☁ Token Dropbox rimosso', 'err');
  return true;
}

function saveCategorizerKey(){
  const input = document.getElementById('categorizerApiKey');
  const value = textValue(input?.value);
  if(value) inventoryStorage.setItem(CATEGORIZER_API_KEY_KEY, value);
  else inventoryStorage.removeItem(CATEGORIZER_API_KEY_KEY);
  inventoryStorage.flush().catch(showStorageFailure);
  const status = document.getElementById('categorizerKeyStatus');
  if(status) status.textContent = value ? 'Chiave salvata su questo dispositivo.' : 'Nessuna chiave salvata.';
}

function logoutUser(){
  if(!clearDropboxToken()) return;
  showSettings();
}

function clearSearchField(event){
  const s = document.getElementById('search');
  if(!s) return;
  const eventType = event && event.type ? event.type : '';
  if(eventType === 'focus') return;
  if(!eventType && document.activeElement === s) return;
  if(s.value){
    s.value = '';
    currentPage = 1;
    handleScannerInput();
  }
  __barcodeLastValue = '';
}

function setBarcodeCameraStatus(text, type = ''){
  const el = document.getElementById('barcodeCameraStatus');
  if(!el) return;
  el.className = 'barcode-camera-status' + (type ? ' ' + type : '');
  el.innerText = text;
}

async function barcodeDetectorFormats(){
  const preferred = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'codabar', 'itf', 'qr_code'];
  if(window.BarcodeDetector && typeof BarcodeDetector.getSupportedFormats === 'function'){
    try{
      const supported = await BarcodeDetector.getSupportedFormats();
      const selected = preferred.filter(format => supported.includes(format));
      return selected.length ? selected : supported;
    }catch(error){
      return preferred;
    }
  }
  return preferred;
}

function barcodeCameraConstraints(deviceId = ''){
  const video = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30, max: 30 },
    advanced: [{ zoom: 1 }]
  };
  if(deviceId) video.deviceId = { exact: deviceId };
  else video.facingMode = { ideal: 'environment' };
  return { video, audio: false };
}

function stopMediaStream(stream){
  if(stream && typeof stream.getTracks === 'function'){
    stream.getTracks().forEach(track => track.stop());
  }
}

function barcodeCameraDeviceScore(device){
  const label = String(device?.label || '').toLowerCase();
  if(!label) return 0;
  let score = 0;
  if(/back|rear|environment|posteriore|trasera|arriere|arrière|后|背面/.test(label)) score += 100;
  if(/main|1x|principale/.test(label)) score += 55;
  if(/wide angle|wide-angle|wide/.test(label)) score += 35;
  if(label === 'back camera' || label === 'rear camera') score += 80;
  if(/front|user|face|selfie|facetime|desk|continuity/.test(label)) score -= 200;
  if(/ultra|ultrawide|ultra-wide|0\\.5|0,5/.test(label)) score -= 90;
  if(/tele|telephoto|zoom/.test(label)) score -= 60;
  if(/triple|dual/.test(label)) score -= 15;
  return score;
}

async function preferredBarcodeCameraDeviceId(){
  if(!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') return '';
  try{
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter(device => device.kind === 'videoinput' && device.deviceId);
    if(!cameras.length || !cameras.some(device => device.label)) return '';
    const saved = textValue(inventoryStorage.getItem(BARCODE_CAMERA_DEVICE_KEY));
    if(saved && cameras.some(device => device.deviceId === saved)) return saved;
    return cameras
      .map((device, index) => ({ device, index, score: barcodeCameraDeviceScore(device) }))
      .sort((a, b) => (b.score - a.score) || (a.index - b.index))[0]?.device?.deviceId || '';
  }catch(error){
    return '';
  }
}

function streamVideoDeviceId(stream){
  const track = stream?.getVideoTracks?.()[0];
  if(!track || typeof track.getSettings !== 'function') return '';
  return textValue(track.getSettings().deviceId);
}

async function openPreferredBarcodeCameraStream(){
  const base = barcodeCameraConstraints();
  const savedDeviceId = textValue(inventoryStorage.getItem(BARCODE_CAMERA_DEVICE_KEY));
  if(savedDeviceId){
    try{
      const savedStream = await navigator.mediaDevices.getUserMedia(barcodeCameraConstraints(savedDeviceId));
      await stabilizeBarcodeCameraStream(savedStream);
      return savedStream;
    }catch(error){
      inventoryStorage.removeItem(BARCODE_CAMERA_DEVICE_KEY);
    }
  }
  let stream = await navigator.mediaDevices.getUserMedia(base);
  const preferredDeviceId = await preferredBarcodeCameraDeviceId();
  const currentDeviceId = streamVideoDeviceId(stream);
  if(preferredDeviceId && preferredDeviceId !== currentDeviceId){
    stopMediaStream(stream);
    stream = await navigator.mediaDevices.getUserMedia(barcodeCameraConstraints(preferredDeviceId));
    inventoryStorage.setItem(BARCODE_CAMERA_DEVICE_KEY, preferredDeviceId);
  }else if(preferredDeviceId){
    inventoryStorage.setItem(BARCODE_CAMERA_DEVICE_KEY, preferredDeviceId);
  }
  await stabilizeBarcodeCameraStream(stream);
  return stream;
}

async function stabilizeBarcodeCameraStream(stream){
  const track = stream?.getVideoTracks?.()[0];
  if(!track || typeof track.getCapabilities !== 'function' || typeof track.applyConstraints !== 'function') return;
  try{
    const capabilities = track.getCapabilities();
    if(capabilities && capabilities.zoom){
      const min = Number(capabilities.zoom.min);
      const max = Number(capabilities.zoom.max);
      const mainZoom = Number.isFinite(min) && Number.isFinite(max) && min <= 1 && max >= 1 ? 1 : min;
      if(Number.isFinite(mainZoom)){
        await track.applyConstraints({ advanced: [{ zoom: mainZoom }] });
      }
    }
  }catch(error){
    // Safari non espone sempre il controllo zoom: in quel caso usiamo solo la camera scelta.
  }
}

function applyBarcodeFromCamera(code){
  const value = textValue(code).replace(/\s/g, '');
  if(!value){
    setBarcodeCameraStatus('Barcode non leggibile. Riprova.', 'err');
    return;
  }
  if(currentView === 'quickScan'){
    const search = document.getElementById('search');
    if(search){
      search.value = '';
      __barcodeLastValue = '';
    }
    setBarcodeCameraStatus('Barcode letto: ' + value, 'ok');
    setTimeout(() => {
      stopBarcodeCameraScanner();
      processQuickScanBarcode(value);
    }, 180);
    return;
  }
  const search = document.getElementById('search');
  if(search){
    search.value = value;
    __barcodeLastValue = value;
    currentPage = 1;
    handleScannerInput();
  }
  setBarcodeCameraStatus('Barcode letto: ' + value, 'ok');
  setTimeout(() => stopBarcodeCameraScanner(), 450);
}

function scanBarcodeCameraFrame(){
  const video = document.getElementById('barcodeCameraVideo');
  if(barcodeCameraFound || !barcodeCameraDetector || !video) return;
  if(video.readyState < 2){
    barcodeCameraAnimation = requestAnimationFrame(scanBarcodeCameraFrame);
    return;
  }
  barcodeCameraDetector.detect(video).then(codes => {
    if(codes && codes.length && !barcodeCameraFound){
      barcodeCameraFound = true;
      applyBarcodeFromCamera(codes[0].rawValue || '');
      return;
    }
    barcodeCameraAnimation = requestAnimationFrame(scanBarcodeCameraFrame);
  }).catch(() => {
    barcodeCameraAnimation = requestAnimationFrame(scanBarcodeCameraFrame);
  });
}

async function startBarcodeCameraScanner(){
  const modal = document.getElementById('barcodeCameraModal');
  const video = document.getElementById('barcodeCameraVideo');
  if(!modal || !video) return;
  barcodeCameraFound = false;
  modal.style.display = 'flex';
  setBarcodeCameraStatus('Apro fotocamera...');

  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    setBarcodeCameraStatus('Fotocamera non disponibile. Apri l’app da Safari/Chrome aggiornato e da sito HTTPS.', 'err');
    return;
  }

  try{
    barcodeCameraStream = await openPreferredBarcodeCameraStream();
    video.srcObject = barcodeCameraStream;
    await video.play();

    if(window.ZXingBrowser && ZXingBrowser.BrowserMultiFormatReader){
      barcodeCameraReader = new ZXingBrowser.BrowserMultiFormatReader();
      const onBarcodeRead = result => {
        if(result && !barcodeCameraFound){
          barcodeCameraFound = true;
          const code = typeof result.getText === 'function' ? result.getText() : String(result.text || result);
          applyBarcodeFromCamera(code);
        }
      };
      if(typeof barcodeCameraReader.decodeFromStream === 'function'){
        barcodeCameraControls = await barcodeCameraReader.decodeFromStream(barcodeCameraStream, video, onBarcodeRead);
      }else if(typeof barcodeCameraReader.decodeFromVideoElement === 'function'){
        barcodeCameraControls = await barcodeCameraReader.decodeFromVideoElement(video, onBarcodeRead);
      }else{
        const fallbackDeviceId = streamVideoDeviceId(barcodeCameraStream);
        stopMediaStream(barcodeCameraStream);
        barcodeCameraStream = null;
        video.srcObject = null;
        barcodeCameraControls = await barcodeCameraReader.decodeFromConstraints(barcodeCameraConstraints(fallbackDeviceId), video, onBarcodeRead);
      }
      setBarcodeCameraStatus('Fotocamera posteriore principale. Inquadra il barcode nel riquadro verde.');
      return;
    }

    if(!window.BarcodeDetector){
      stopMediaStream(barcodeCameraStream);
      barcodeCameraStream = null;
      video.srcObject = null;
      setBarcodeCameraStatus('Lettore barcode non caricato. Controlla connessione internet e ricarica la pagina.', 'err');
      return;
    }

    barcodeCameraDetector = new BarcodeDetector({ formats: await barcodeDetectorFormats() });
    setBarcodeCameraStatus('Fotocamera posteriore principale. Inquadra il barcode nel riquadro verde.');
    scanBarcodeCameraFrame();
  }catch(error){
    console.error('Errore fotocamera barcode:', error);
    setBarcodeCameraStatus('Non riesco ad aprire la fotocamera. Controlla il permesso fotocamera del browser.', 'err');
  }
}

function stopBarcodeCameraScanner(){
  barcodeCameraFound = true;
  if(barcodeCameraAnimation){
    cancelAnimationFrame(barcodeCameraAnimation);
    barcodeCameraAnimation = 0;
  }
  if(barcodeCameraControls && typeof barcodeCameraControls.stop === 'function'){
    barcodeCameraControls.stop();
  }
  barcodeCameraControls = null;
  barcodeCameraReader = null;
  const video = document.getElementById('barcodeCameraVideo');
  const stream = barcodeCameraStream || (video && video.srcObject);
  if(stream && typeof stream.getTracks === 'function'){
    stream.getTracks().forEach(track => track.stop());
  }
  barcodeCameraStream = null;
  barcodeCameraDetector = null;
  if(video){
    video.pause();
    video.srcObject = null;
  }
  const modal = document.getElementById('barcodeCameraModal');
  if(modal) modal.style.display = 'none';
}

function __modalOpen(){
  const editModal = document.getElementById('editModal');
  const newModal = document.getElementById('newProductModal');
  const cameraModal = document.getElementById('barcodeCameraModal');
  const importModal = document.getElementById('importPreviewModal');
  return (importModal && importModal.style.display === 'flex') ||
         (editModal && editModal.style.display === 'flex') ||
         (newModal && newModal.style.display === 'flex') ||
         (cameraModal && cameraModal.style.display === 'flex');
}

function __hasSelection(){
  try{
    return window.getSelection && window.getSelection().toString().length > 0;
  }catch(e){
    return false;
  }
}

function __barcodeOnlyDigits(str){
  return /^\d+$/.test(String(str || ''));
}

function __focusBarcodeIfAllowed(){
  const s = document.getElementById('search');
  const activePage = currentView === 'sales'
    ? document.getElementById('salesPage')
    : currentView === 'quickScan'
      ? document.getElementById('quickScanPage')
      : document.getElementById('productsPage');
  if(!s || !activePage || !['products', 'sales', 'quickScan'].includes(currentView) || activePage.classList.contains('hidden') || __modalOpen() || __hasSelection()) return;

  const ae = document.activeElement;
  const userTypingElsewhere =
    ae && ae !== s && (
      ae.tagName === 'INPUT' ||
      ae.tagName === 'TEXTAREA' ||
      ae.tagName === 'SELECT' ||
      ae.tagName === 'BUTTON' ||
      ae.isContentEditable
    );

  if(userTypingElsewhere) return;
  if(document.activeElement !== s) s.focus({ preventScroll: true });
}

function __installBarcodeInputLogic(){
  const s = document.getElementById('search');
  if(!s || s.dataset.barcodeLogic === '1') return;
  s.dataset.barcodeLogic = '1';
  __barcodeLastValue = s.value || '';

  s.addEventListener('input', function(){
    __barcodeLastValue = s.value || '';
  }, true);

  s.addEventListener('focus', function(){
    __barcodeLastValue = s.value || '';
  });

  s.addEventListener('touchstart', clearSearchField, true);
  s.addEventListener('pointerdown', clearSearchField, true);
}

function installClearSearchOnScan(){
  const s = document.getElementById('search');
  if(!s || s.dataset.clearScan === '1') return;
  s.dataset.clearScan = '1';

  let lastKey = 0;
  s.addEventListener('keydown', function(e){
    const now = Date.now();
    const isChar = e && typeof e.key === 'string' && e.key.length === 1;
    if(!isChar){
      lastKey = now;
      return;
    }
    // Svuota solo se il testo precedente era un barcode completo (scanner), non una ricerca scritta a mano.
    if(s.value && now - lastKey > 1200 && /^\d{6,}$/.test(textValue(s.value))){
      s.value = '';
      currentPage = 1;
      handleScannerInput();
    }
    lastKey = now;
  }, true);
}

document.addEventListener('keydown', function(e){
  const s = document.getElementById('search');
  if(!s || __modalOpen()) return;

  const ae = document.activeElement;
  const inOtherInput = ae && ae !== s && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);
  if(inOtherInput) return;

  if(e.key && e.key.length === 1 && __barcodeOnlyDigits(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey){
    if(document.activeElement !== s && ['products', 'sales', 'quickScan'].includes(currentView)){
      e.preventDefault();
      s.value = '';
      s.focus({ preventScroll: true });
      s.value = e.key;
      __barcodeLastValue = s.value;
      currentPage = 1;
      handleScannerInput();
    }
  }
}, true);

document.addEventListener('click', function(event){
  const folderLink = event.target.closest('[data-dropbox-folder-path]');
  if(folderLink){
    openSelectedDropboxFolder(folderLink.dataset.dropboxFolderPath);
    return;
  }
  const buyTrend = event.target.closest('[data-buy-price-trend]');
  if(buyTrend){
    showBuyPriceTrendDetails(buyTrend);
    event.stopPropagation();
    return;
  }
  if(event.target.closest('.buy-price-popover')){
    event.stopPropagation();
    return;
  }
  closeBuyPriceTrendDetails();

  const manualQtyAction = event.target.closest('[data-sales-manual-qty-action]');
  if(manualQtyAction){
    const direction = manualQtyAction.dataset.salesManualQtyAction === 'plus' ? 1 : -1;
    changeSalesManualQty(manualQtyAction.dataset.barcode, direction);
    return;
  }

  const manualAdd = event.target.closest('[data-sales-manual-add-barcode]');
  if(manualAdd){
    const barcode = manualAdd.dataset.salesManualAddBarcode || '';
    addManualSalesStat(barcode, salesManualRowQty(barcode));
    return;
  }

  const manualPick = event.target.closest('[data-sales-manual-pick]');
  if(manualPick){
    const input = document.getElementById('salesManualProduct');
    if(input) input.value = manualPick.dataset.salesManualPick || '';
    renderSalesManualOptions();
    return;
  }

  const supplierDetails = event.target.closest('[data-sales-supplier-details]');
  if(supplierDetails){
    toggleSalesSupplierProducts(supplierDetails.dataset.salesSupplierDetails);
    return;
  }

  const salesQtyEdit = event.target.closest('[data-sales-qty-type]');
  if(salesQtyEdit){
    editSalesStatsQuantity(
      salesQtyEdit.dataset.salesQtyType,
      salesQtyEdit.dataset.salesQtyKey,
      salesQtyEdit.dataset.salesQtyAddBarcode
    );
    return;
  }

  const saleEdit = event.target.closest('[data-sale-edit-barcode]');
  if(saleEdit){
    editSaleProductByBarcode(saleEdit.dataset.saleEditBarcode);
    return;
  }

  const saleAdd = event.target.closest('[data-sale-add-index]');
  if(saleAdd){
    if(saleAdd.dataset.barcode) addBarcodeToSaleCart(saleAdd.dataset.barcode);
    else addProductIndexToSaleCart(Number(saleAdd.dataset.saleAddIndex));
    return;
  }

  const productEdit = event.target.closest('[data-product-edit]');
  if(productEdit){
    const index = resolveProductIndex(productEdit.dataset.productEdit, productEdit.dataset.barcode);
    if(index >= 0) openEditModal(index);
    return;
  }

  const productDelete = event.target.closest('[data-product-delete]');
  if(productDelete){
    const index = resolveProductIndex(productDelete.dataset.productDelete, productDelete.dataset.barcode);
    if(index >= 0) deleteProduct(index);
    return;
  }

  const saleOrder = event.target.closest('[data-sale-order-mode]');
  if(saleOrder){
    setSaleProductSortMode(saleOrder.dataset.saleOrderMode);
    return;
  }

  const saleRegister = event.target.closest('[data-register-sale-barcode]');
  if(saleRegister){
    openNewProductFromSaleBarcode(saleRegister.dataset.registerSaleBarcode);
    return;
  }

  const saleCartCheckbox = event.target.closest('.sale-cart-checkbox');
  if(saleCartCheckbox){
    const boxes = Array.from(document.querySelectorAll('.sale-cart-checkbox'));
    saleCartAllSelected = boxes.length > 0 && boxes.every(cb => cb.checked);
    updateSaleCartSelectionUI();
    return;
  }

  const saleAction = event.target.closest('[data-sale-cart-action]');
  if(saleAction){
    const barcode = saleAction.dataset.barcode;
    const action = saleAction.dataset.saleCartAction;
    if(action === 'plus') changeSaleCartQty(barcode, 1);
    else if(action === 'minus') changeSaleCartQty(barcode, -1);
    else if(action === 'remove') removeSaleCartItem(barcode);
    return;
  }

  const supplierExport = event.target.closest('[data-supplier-export]');
  if(supplierExport){
    exportSupplierExcel(supplierExport.dataset.supplierExport);
    return;
  }

  const supplierRename = event.target.closest('[data-supplier-rename]');
  if(supplierRename){
    renameSupplierFolder(supplierRename.dataset.supplierRename);
    return;
  }

  const supplierSelect = event.target.closest('.supplier-folder-select');
  if(supplierSelect){
    updateSupplierFolderSelectionUI();
    return;
  }

  const supplierFolder = event.target.closest('[data-supplier-folder]');
  if(supplierFolder){
    const name = supplierFolder.dataset.supplierFolder;
    folderDetailPages[folderDetailPageKey('supplier', name)] = 1;
    openSupplierFolder(name);
    return;
  }

  const categoryFolder = event.target.closest('[data-category-folder]');
  if(categoryFolder){
    const name = categoryFolder.dataset.categoryFolder;
    folderDetailPages[folderDetailPageKey('category', name)] = 1;
    openCategoryFolder(name);
    return;
  }

  const folderPage = event.target.closest('[data-folder-detail-page]');
  if(folderPage){
    const mode = folderPage.dataset.folderDetailMode || '';
    const name = folderPage.dataset.folderDetailName || '';
    const page = Number(folderPage.dataset.folderDetailPage || 1);
    if(!Number.isFinite(page) || page < 1) return;
    folderDetailPages[folderDetailPageKey(mode, name)] = page;
    if(mode === 'supplier') openSupplierFolder(name);
    if(mode === 'category') openCategoryFolder(name);
    return;
  }

  const historyAction = event.target.closest('[data-history-action]');
  if(historyAction){
    const id = historyAction.dataset.sessionId;
    const action = historyAction.dataset.historyAction;
    if(action === 'toggle') toggleImportSession(id);
    else if(action === 'delete-history') deleteImportSessionFromHistory(id);
    else if(action === 'select-all') selectImportProducts(id);
    else if(action === 'deselect-all') deselectImportProducts(id);
    else if(action === 'delete-selected') deleteSelectedImportProducts(id);
    else if(action === 'prev-page') changeImportSessionPage(id, -1);
    else if(action === 'next-page') changeImportSessionPage(id, 1);
  }

  const historyEdit = event.target.closest('[data-history-edit-barcode]');
  if(historyEdit){
    editHistoryProduct(historyEdit.dataset.sessionId, historyEdit.dataset.historyEditBarcode);
    return;
  }
});

let storageReady = false;

inventoryStorage.configure({
  onError: showStorageFailure,
  onSaved: () => document.getElementById('storageFailure')?.classList.add('hidden'),
  onQuota: () => {
    importSessions = [];
    importSessionPages = {};
    openImportSessionIds.clear();
    if(currentView === 'history') renderImportSessions();
  }
});

window.addEventListener('beforeunload', event => {
  if(!inventoryStorage.hasPending()) return;
  event.preventDefault();
  event.returnValue = '';
});

window.onload = async function(){
  try{
    await inventoryStorage.initialize();
  }catch(error){
    document.getElementById('storageFailureText').textContent = 'Archivio locale non leggibile. Riapri questa pagina prima di lavorare.';
    document.querySelectorAll('#storageFailure button').forEach(button => button.disabled = true);
    showStorageFailure();
    return;
  }
  products = normalizeProductList(readProductsStorage());
  importSessions = limitImportHistory(readJson(STORAGE_IMPORTS_KEY, []));
  salesRecords = normalizeSalesRecords(readJson(STORAGE_SALES_KEY, []));
  saleCart = normalizeSaleCart(readJson(STORAGE_SALE_CART_KEY, {}));
  saleCartOrder = normalizeSaleCartOrder(readJson(STORAGE_SALE_CART_ORDER_KEY, []), saleCart);
  ensureLocalModified();
  applySyncTimestampMigration();
  persistAll(false);
  persistSaleCart();
  try{ await inventoryStorage.flush(); }catch(error){ showStorageFailure(); }
  storageReady = true;
  document.getElementById('appRoot').inert = false;
  if(!inventoryStorage.getItem(DROPBOX_PATH_KEY)) setDropboxPath(DEFAULT_DROPBOX_PATH);
  showSales();
  installAutoSellPriceFromBuy();
  __installBarcodeInputLogic();
  installClearSearchOnScan();
  setInterval(__focusBarcodeIfAllowed, 1200);
  startDropboxAutoSync();
  setInterval(() => pruneOldImportSessions(false), 60 * 60 * 1000);
  await handleDropboxOAuthRedirect();
  setTimeout(() => {
    dropboxLastAutoSyncAt = Date.now();
    syncNow({ silentMissingToken: true });
  }, 200);
};

/* =====================================================================
   v96 - Import da documento con AI e import preparati da Claude
   ---------------------------------------------------------------------
   Una "proposta di import" ha questa forma (uguale per app e Claude):
   { supplier, documentNumber, documentDate, rows: [{ barcode, name,
     quantity, buyPrice, sellPrice, category }], note, source }
   L'anteprima applica le regole del negozio:
   - quantita ordinata SOMMATA alla giacenza (salvo documento gia importato)
   - prezzo di vendita con lucchetto mai modificato
   - vendita mancante calcolata dalle regole automatiche dal prezzo di acquisto
   - campi vuoti nel documento non cancellano i dati gia presenti
   ===================================================================== */

const DOCUMENT_IMPORT_ENDPOINT = '/api/extract-document';
const DROPBOX_INBOX_FOLDER = '/inventory_manager_inbox';
const DOCUMENT_IMAGE_MAX_SIDE = 2200;
const DOCUMENT_MAX_UPLOAD_BYTES = 3.2 * 1024 * 1024;

let importPreview = null;   // { proposal, rows, addQuantities, inboxEntry, duplicateSession }
let inboxEntries = [];
let inboxCheckRunning = false;

function normalizeDocKeyPart(value){
  return textValue(value).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9一-鿿]+/g, ' ').trim();
}

function proposalDocumentKey(proposal){
  const supplier = normalizeDocKeyPart(proposal?.supplier);
  const number = normalizeDocKeyPart(proposal?.documentNumber);
  if(!supplier || !number) return '';
  return supplier + '|' + number + '|' + textValue(proposal?.documentDate).replace(/[^\d]/g, '');
}

function importSessionForDocument(proposal){
  const key = proposalDocumentKey(proposal);
  if(!key) return null;
  return importSessions.find(session => session.docKey === key) || null;
}

function proposalLabel(proposal){
  const parts = [textValue(proposal?.supplier) || 'Fornitore'];
  if(textValue(proposal?.documentNumber)) parts.push('doc. ' + textValue(proposal.documentNumber));
  if(textValue(proposal?.documentDate)) parts.push('del ' + formatProposalDate(proposal.documentDate));
  return parts.join(' ');
}

function formatProposalDate(value){
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(textValue(value));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : textValue(value);
}

/* Calcola, per ogni riga, cosa succedera al prodotto con le regole del negozio. */
function computeImportPreviewRows(proposal, addQuantities){
  const supplier = textValue(proposal?.supplier);
  return (proposal?.rows || []).map((row, index) => {
    const barcode = textValue(row.barcode).replace(/\s+/g, '');
    const existing = barcode ? productForBarcode(barcode) : null;
    const ordered = Math.max(0, Number(String(row.quantity ?? '').replace(',', '.')) || 0);
    const currentQty = existing ? stockQuantityNumber(getQuantity(existing)) : 0;
    const locked = existing ? getPriceLocked(existing) : false;
    const buyPrice = textValue(row.buyPrice) || (existing ? getBuy(existing) : '');
    let sellPrice;
    let sellSource;
    if(locked){
      sellPrice = getSell(existing);
      sellSource = 'locked';
    }else if(salePriceNumber(row.sellPrice) > 0){
      sellPrice = textValue(row.sellPrice);
      sellSource = 'document';
    }else{
      sellPrice = autoSellPriceTextFromBuy(buyPrice) || (existing ? getSell(existing) : '');
      sellSource = 'auto';
    }
    const newQty = addQuantities ? currentQty + ordered : (existing ? currentQty : ordered);
    return {
      index,
      include: Boolean(barcode),
      barcode,
      name: textValue(row.name) || (existing ? getName(existing) : ''),
      supplier: supplier || (existing ? getSupplier(existing) : ''),
      category: textValue(row.category) || (existing ? getCategory(existing) : ''),
      ordered,
      exists: Boolean(existing),
      currentQty,
      newQty,
      currentBuy: existing ? getBuy(existing) : '',
      buyPrice,
      currentSell: existing ? getSell(existing) : '',
      sellPrice,
      sellSource,
      locked
    };
  });
}

function openImportPreview(proposal, options = {}){
  const duplicateSession = importSessionForDocument(proposal);
  const addQuantities = !duplicateSession;
  importPreview = {
    proposal,
    addQuantities,
    duplicateSession,
    inboxEntry: options.inboxEntry || null,
    provider: options.provider || '',
    rows: computeImportPreviewRows(proposal, addQuantities)
  };
  renderImportPreview();
  document.getElementById('importPreviewModal').style.display = 'flex';
}

function closeImportPreview(){
  document.getElementById('importPreviewModal').style.display = 'none';
  importPreview = null;
}

function importPreviewTotals(){
  const rows = importPreview ? importPreview.rows.filter(row => row.include && row.barcode) : [];
  return {
    rows: rows.length,
    pieces: rows.reduce((sum, row) => sum + row.ordered, 0),
    newProducts: rows.filter(row => !row.exists).length,
    cost: rows.reduce((sum, row) => sum + salePriceNumber(row.buyPrice) * row.ordered, 0)
  };
}

function renderImportPreview(){
  const box = document.getElementById('importPreviewContent');
  if(!box || !importPreview) return;
  const { proposal, duplicateSession } = importPreview;
  const totals = importPreviewTotals();
  const missingBarcode = importPreview.rows.filter(row => !row.barcode).length;
  const fromClaude = importPreview.inboxEntry ? '<div class="import-preview-source">Preparato da Claude</div>' : '';
  const provider = importPreview.provider ? `<div class="import-preview-source">Letto con ${escapeHTML(importPreview.provider)}</div>` : '';
  const warnings = [];
  if(duplicateSession){
    warnings.push(`Questo documento risulta già importato il ${escapeHTML(new Date(duplicateSession.time).toLocaleString('it-IT'))}: le quantità <b>non</b> vengono sommate. Attiva l'opzione qui sotto solo se è davvero un nuovo arrivo.`);
  }
  if(missingBarcode) warnings.push(`${missingBarcode} righe senza barcode non verranno importate: aggiungi il barcode a mano se lo conosci.`);
  if(textValue(proposal.note)) warnings.push(escapeHTML(proposal.note));

  const rowsHtml = importPreview.rows.map(row => {
    const buyChanged = row.exists && salePriceNumber(row.currentBuy) > 0 && Math.abs(salePriceNumber(row.currentBuy) - salePriceNumber(row.buyPrice)) > 0.0001;
    const buyHint = buyChanged ? `<small class="${salePriceNumber(row.buyPrice) > salePriceNumber(row.currentBuy) ? 'price-up' : 'price-down'}">prima ${escapeHTML(row.currentBuy)}</small>` : '';
    const sellHint = row.locked
      ? '<small>🔒 bloccato</small>'
      : row.sellSource === 'document' ? '<small>dal documento</small>' : '<small>automatico</small>';
    return `
      <tr class="${row.include ? '' : 'import-row-off'}">
        <td class="import-col-check"><input type="checkbox" data-preview-include="${row.index}" ${row.include ? 'checked' : ''} ${row.barcode ? '' : 'disabled'}></td>
        <td data-label="Barcode"><input class="import-cell barcode-cell" data-preview-field="barcode" data-preview-index="${row.index}" value="${escapeAttr(row.barcode)}" inputmode="numeric" placeholder="barcode"></td>
        <td data-label="Prodotto" class="import-col-name"><input class="import-cell name-cell" data-preview-field="name" data-preview-index="${row.index}" value="${escapeAttr(row.name)}">
          <small>${row.exists ? 'Già in catalogo' : '<b>Nuovo</b>'}${row.category ? ' · ' + escapeHTML(row.category) : ''}</small></td>
        <td data-label="Ordinati"><input class="import-cell qty-cell" data-preview-field="ordered" data-preview-index="${row.index}" value="${escapeAttr(formatStockQuantity(row.ordered))}" inputmode="decimal"></td>
        <td data-label="Giacenza" class="import-stock">${escapeHTML(formatStockQuantity(row.currentQty))} → <b>${escapeHTML(formatStockQuantity(row.newQty))}</b></td>
        <td data-label="Acquisto"><input class="import-cell price-cell" data-preview-field="buyPrice" data-preview-index="${row.index}" value="${escapeAttr(row.buyPrice)}" inputmode="decimal">${buyHint}</td>
        <td data-label="Vendita"><input class="import-cell price-cell sell" data-preview-field="sellPrice" data-preview-index="${row.index}" value="${escapeAttr(row.sellPrice)}" inputmode="decimal" ${row.locked ? 'disabled' : ''}>${sellHint}</td>
      </tr>`;
  }).join('');

  box.innerHTML = `
    ${fromClaude}${provider}
    <div class="import-preview-fields">
      <label>Fornitore<input id="importPreviewSupplier" value="${escapeAttr(proposal.supplier)}"></label>
      <label>Documento<input id="importPreviewNumber" value="${escapeAttr(proposal.documentNumber)}" placeholder="numero"></label>
      <label>Data<input id="importPreviewDate" value="${escapeAttr(proposal.documentDate)}" placeholder="AAAA-MM-GG"></label>
    </div>
    <label class="import-add-qty"><input type="checkbox" id="importPreviewAddQty" ${importPreview.addQuantities ? 'checked' : ''}> Aggiungi le quantità ordinate alla giacenza</label>
    ${warnings.map(text => `<div class="import-preview-warning">${text}</div>`).join('')}
    <div class="import-preview-summary">${totals.rows} prodotti · ${escapeHTML(formatStockQuantity(totals.pieces))} pezzi · ${totals.newProducts} nuovi · costo € ${escapeHTML(totals.cost.toFixed(2).replace('.', ','))}</div>
    <div class="import-preview-table">
      <table>
        <thead><tr><th></th><th>Barcode</th><th>Prodotto</th><th>Ordinati</th><th>Giacenza</th><th>Acquisto</th><th>Vendita</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
}

function updateImportPreviewFromInputs(){
  if(!importPreview) return;
  const proposal = importPreview.proposal;
  proposal.supplier = textValue(document.getElementById('importPreviewSupplier')?.value);
  proposal.documentNumber = textValue(document.getElementById('importPreviewNumber')?.value);
  proposal.documentDate = textValue(document.getElementById('importPreviewDate')?.value);
  importPreview.addQuantities = Boolean(document.getElementById('importPreviewAddQty')?.checked);
  document.querySelectorAll('[data-preview-field]').forEach(input => {
    const row = proposal.rows[Number(input.dataset.previewIndex)];
    if(!row) return;
    const field = input.dataset.previewField;
    if(field === 'ordered') row.quantity = stockQuantityNumber(input.value);
    else row[field] = textValue(input.value);
    if(field === 'sellPrice') row.sellPriceEdited = true;
  });
  const included = new Map();
  document.querySelectorAll('[data-preview-include]').forEach(box => included.set(Number(box.dataset.previewInclude), box.checked));
  const previousRows = importPreview.rows;
  importPreview.rows = computeImportPreviewRows(proposal, importPreview.addQuantities).map(row => {
    const previous = previousRows[row.index];
    let include = false;
    if(row.barcode){
      // Una riga che ha appena ricevuto il barcode viene inclusa; le altre mantengono la scelta fatta.
      include = !previous?.barcode ? true : (included.has(row.index) ? included.get(row.index) : true);
    }
    return { ...row, include };
  });
}

/* Applica la proposta al catalogo. Restituisce il riepilogo. */
function applyImportProposal(proposal, previewRows, addQuantities, label){
  const changedAt = new Date().toISOString();
  const before = new Set(products.map(p => String(getBarcode(p))));
  const stats = { imported: 0, updated: 0, buyIncreased: 0, buyDecreased: 0, lockedKept: 0, pieces: 0 };
  previewRows.filter(row => row.include && row.barcode).forEach(row => {
    const index = productIndexByBarcode(row.barcode);
    const newQty = formatStockQuantity(addQuantities
      ? (index >= 0 ? stockQuantityNumber(getQuantity(products[index])) : 0) + row.ordered
      : (index >= 0 ? stockQuantityNumber(getQuantity(products[index])) : row.ordered));
    stats.pieces += row.ordered;
    if(index >= 0){
      const current = canonicalProduct(products[index]);
      const incoming = { buyPrice: row.buyPrice || current.buyPrice };
      const buyChange = buyPriceChangeData(current, incoming, changedAt);
      if(buyChange.buyPriceTrend === 'up') stats.buyIncreased++;
      if(buyChange.buyPriceTrend === 'down') stats.buyDecreased++;
      const locked = getPriceLocked(current);
      if(locked) stats.lockedKept++;
      products[index] = canonicalProduct({
        ...current,
        name: row.name || current.name,
        supplier: row.supplier || current.supplier,
        category: row.category || current.category,
        buyPrice: row.buyPrice || current.buyPrice,
        sellPrice: locked ? current.sellPrice : (row.sellPrice || current.sellPrice),
        priceLocked: locked,
        quantity: newQty,
        ...(buyChange.buyPriceTrend ? buyChange : {})
      });
      stats.updated++;
    }else{
      products.push(canonicalProduct({
        barcode: row.barcode,
        name: row.name,
        supplier: row.supplier,
        category: row.category,
        buyPrice: row.buyPrice,
        sellPrice: row.sellPrice,
        quantity: newQty,
        priceLocked: false
      }));
      stats.imported++;
    }
  });
  invalidateProductBarcodeIndex();
  persistProducts(true);

  const newBarcodes = products.map(p => String(getBarcode(p))).filter(code => code && !before.has(code));
  importSessions.unshift({
    id: uniqueRecordId('imp_'),
    fileName: label,
    time: changedAt,
    count: newBarcodes.length,
    barcodes: newBarcodes,
    docKey: proposalDocumentKey(proposal)
  });
  persistImportSessions(true);
  return stats;
}

async function confirmImportPreview(){
  if(!importPreview) return;
  updateImportPreviewFromInputs();
  const { proposal, rows, addQuantities, inboxEntry } = importPreview;
  const selected = rows.filter(row => row.include && row.barcode);
  if(!selected.length){
    alert('Nessun prodotto con barcode selezionato.');
    return;
  }
  const duplicates = new Set();
  const seen = new Set();
  selected.forEach(row => { if(seen.has(row.barcode)) duplicates.add(row.barcode); seen.add(row.barcode); });
  if(duplicates.size){
    alert('Lo stesso barcode compare più volte: ' + Array.from(duplicates).slice(0, 5).join(', ') + '. Correggi o togli le righe doppie.');
    return;
  }
  if(!confirm(`Importare ${selected.length} prodotti da ${proposalLabel(proposal)}?` + (addQuantities ? '\nLe quantità ordinate verranno sommate alla giacenza.' : '\nLe quantità NON verranno sommate.'))) return;

  const button = document.getElementById('importPreviewConfirm');
  if(button) button.disabled = true;
  try{
    const stats = applyImportProposal(proposal, rows, addQuantities, proposalLabel(proposal));
    closeImportPreview();
    currentPage = 1;
    renderCurrentView();
    if(inboxEntry) moveInboxEntry(inboxEntry, 'importati').catch(error => console.error('Spostamento import Claude non riuscito', error));
    const cloudResult = await saveCloudAfterChange('Import salvato', { silentDropboxError: true });
    const syncMessage = cloudResult.synced
      ? 'Dropbox aggiornato.'
      : cloudResult.localSaved ? 'Salvato sul dispositivo. Dropbox verrà aggiornato appena possibile.' : 'Salvataggio non riuscito: esporta un backup prima di chiudere.';
    alert(`Import completato!\nNuovi: ${stats.imported}\nAggiornati: ${stats.updated}\nPezzi ${addQuantities ? 'aggiunti' : 'non sommati'}: ${formatStockQuantity(stats.pieces)}\nAcquisto aumentato: ${stats.buyIncreased}\nAcquisto abbassato: ${stats.buyDecreased}\nPrezzi bloccati non toccati: ${stats.lockedKept}\n${syncMessage}`);
  }catch(error){
    console.error(error);
    alert('Errore durante l\'importazione: ' + (error.message || error));
  }finally{
    if(button) button.disabled = false;
  }
}

async function discardImportPreview(){
  if(!importPreview) return;
  const entry = importPreview.inboxEntry;
  if(entry){
    if(!confirm('Scartare questo import preparato da Claude? Il file viene spostato nella cartella "scartati" su Dropbox.')) return;
    moveInboxEntry(entry, 'scartati').catch(error => console.error(error));
    inboxEntries = inboxEntries.filter(item => item.path_lower !== entry.path_lower);
    renderInboxBanner();
  }
  closeImportPreview();
}

/* ---------- Lettura del documento ---------- */

function readFileAsArrayBuffer(file){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('File non leggibile'));
    reader.readAsArrayBuffer(file);
  });
}

function arrayBufferToBase64(buffer){
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for(let i = 0; i < bytes.length; i += 0x8000){
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function imageFileToJpegBase64(file){
  let bitmap;
  try{
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  }catch(error){
    bitmap = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Immagine non leggibile'));
      image.src = URL.createObjectURL(file);
    });
  }
  const scale = Math.min(1, DOCUMENT_IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.85;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while(dataUrl.length * 0.75 > DOCUMENT_MAX_UPLOAD_BYTES && quality > 0.4){
    quality -= 0.15;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return dataUrl.split(',')[1];
}

async function documentRequestBody(file){
  const name = file.name || 'documento';
  const lower = name.toLowerCase();
  if((file.type || '').startsWith('image/') || /\.(jpe?g|png|heic|heif|webp)$/i.test(lower)){
    return { kind: 'image', mimeType: 'image/jpeg', fileName: name, data: await imageFileToJpegBase64(file) };
  }
  if(file.type === 'application/pdf' || lower.endsWith('.pdf')){
    if(file.size > DOCUMENT_MAX_UPLOAD_BYTES) throw new Error('PDF troppo grande (massimo circa 3 MB). Invia una foto delle pagine o un PDF più leggero.');
    return { kind: 'pdf', mimeType: 'application/pdf', fileName: name, data: arrayBufferToBase64(await readFileAsArrayBuffer(file)) };
  }
  if(/\.(xlsx|xlsm|xls|ods|csv)$/i.test(lower)){
    if(!window.XLSX) throw new Error('Libreria Excel non disponibile');
    const buffer = await readFileAsArrayBuffer(file);
    const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array', raw: false });
    const text = workbook.SheetNames.slice(0, 3).map(sheetName => {
      const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName], { blankrows: false });
      return `--- Foglio: ${sheetName} ---\n${csv}`;
    }).join('\n\n');
    return { kind: 'text', fileName: name, text };
  }
  throw new Error('Formato non supportato. Usa PDF, foto o Excel.');
}

async function importDocumentWithAI(event){
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = '';
  if(!file) return;
  setCloudStatus('📄 Leggo il documento con l\'AI...', '');
  showDocumentImportProgress(true, file.name);
  try{
    const body = await documentRequestBody(file);
    const apiKey = textValue(inventoryStorage.getItem(CATEGORIZER_API_KEY_KEY));
    const response = await fetch(DOCUMENT_IMPORT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-Inventory-Key': apiKey } : {}) },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => null);
    if(!response.ok) throw new Error(data?.error || ('Errore ' + response.status));
    const proposal = data?.proposal;
    if(!proposal?.rows?.length) throw new Error('Nessun prodotto trovato nel documento.');
    setCloudStatus('📄 Documento letto: ' + proposal.rows.length + ' righe', 'ok');
    openImportPreview(proposal, { provider: data.provider });
  }catch(error){
    console.error(error);
    setCloudStatus('📄 Lettura documento non riuscita', 'err');
    alert('Non sono riuscito a leggere il documento.\n' + (error.message || error));
  }finally{
    showDocumentImportProgress(false);
  }
}

function showDocumentImportProgress(show, fileName = ''){
  const box = document.getElementById('documentImportProgress');
  if(!box) return;
  box.classList.toggle('hidden', !show);
  if(show) box.querySelector('span').textContent = 'Leggo "' + fileName + '" con l\'AI... può richiedere fino a un minuto.';
}

/* ---------- Import preparati da Claude (cartella Dropbox) ---------- */

async function checkDropboxInbox(){
  if(inboxCheckRunning || !hasDropboxCredentials()) return;
  inboxCheckRunning = true;
  try{
    const entries = await dropboxListEntries(DROPBOX_INBOX_FOLDER);
    inboxEntries = entries
      .filter(entry => entry['.tag'] === 'file' && /\.json$/i.test(entry.name))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }catch(error){
    // Cartella non ancora creata (409) o rete assente: nessun import in attesa da mostrare.
    if(!String(error?.message || '').includes('409')) console.warn('Controllo import da Claude non riuscito', error);
    inboxEntries = [];
  }finally{
    inboxCheckRunning = false;
    renderInboxBanner();
  }
}

function renderInboxBanner(){
  const banner = document.getElementById('importInboxBanner');
  if(!banner) return;
  if(!inboxEntries.length){
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  banner.querySelector('span').textContent = inboxEntries.length === 1
    ? '📥 1 import preparato da Claude in attesa di conferma'
    : `📥 ${inboxEntries.length} import preparati da Claude in attesa di conferma`;
}

async function openNextInboxProposal(){
  const entry = inboxEntries[0];
  if(!entry) return;
  try{
    const response = await dropboxFetch('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: { 'Dropbox-API-Arg': JSON.stringify({ path: entry.path_lower || entry.path_display }) }
    });
    if(!response.ok) throw new Error('DROPBOX_DOWNLOAD_' + response.status);
    const proposal = JSON.parse(await response.text());
    if(!Array.isArray(proposal?.rows)) throw new Error('File di import non valido');
    openImportPreview(proposal, { inboxEntry: entry });
  }catch(error){
    console.error(error);
    alert('Non riesco ad aprire l\'import preparato da Claude: ' + dropboxErrorMessage(error));
  }
}

async function moveInboxEntry(entry, subfolder){
  const from = entry.path_display || entry.path_lower;
  const to = `${DROPBOX_INBOX_FOLDER}/${subfolder}/${entry.name}`;
  const response = await dropboxFetch('https://api.dropboxapi.com/2/files/move_v2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from_path: from, to_path: to, autorename: true })
  });
  if(!response.ok && response.status !== 409) throw new Error('DROPBOX_MOVE_' + response.status);
  inboxEntries = inboxEntries.filter(item => item.path_lower !== entry.path_lower);
  renderInboxBanner();
}

document.addEventListener('change', function(event){
  if(!importPreview) return;
  if(event.target.closest('#importPreviewModal')){
    updateImportPreviewFromInputs();
    renderImportPreview();
  }
});

/* Copia i due valori da incollare nelle variabili Vercel per il connettore Claude. */
async function copyConnectorDropboxSettings(){
  const appKey = getDropboxAppKey();
  const refreshToken = getDropboxRefreshToken();
  if(!appKey || !refreshToken){
    alert('Prima collega Dropbox con "Collega account": serve il rinnovo automatico (refresh token).');
    return;
  }
  const text = `INVENTORY_DROPBOX_APP_KEY=${appKey}\nINVENTORY_DROPBOX_REFRESH_TOKEN=${refreshToken}`;
  try{
    await navigator.clipboard.writeText(text);
    alert('Copiato. Su Vercel apri il progetto → Settings → Environment Variables, incolla nel campo "Key" (crea le due variabili insieme) e salva, poi fai Redeploy.\nNon incollare questo testo in chat o in altri posti: dà accesso al tuo Dropbox.');
  }catch(error){
    prompt('Copia questo testo e incollalo nelle variabili Vercel:', text);
  }
}

// v97d: diagnostica schermo (solo con ?diag nell'indirizzo)
(function(){
  if(!/[?&]diag/.test(location.search)) return;
  function show(){
    var p=document.createElement('div');
    p.style.cssText='position:fixed;left:0;top:0;width:0;height:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);visibility:hidden';
    document.body.appendChild(p);
    var cs=getComputedStyle(p), vv=window.visualViewport||{};
    var meta=(document.querySelector('meta[name=viewport]')||{}).content;
    var standalone=(navigator.standalone===true)||matchMedia('(display-mode: standalone)').matches;
    var box=document.createElement('div');
    box.style.cssText='position:fixed;z-index:99999;left:10px;top:120px;background:#fff;color:#000;border:3px solid red;padding:10px;font:14px/1.4 -apple-system,sans-serif;max-width:260px';
    box.innerHTML='<b>DIAGNOSI SCHERMO</b><br>finestra: '+innerWidth+' x '+innerHeight+'<br>schermo: '+screen.width+' x '+screen.height+'<br>visibile: '+Math.round(vv.width||0)+' x '+Math.round(vv.height||0)+'<br>densità: '+devicePixelRatio+'<br>bordi sicuri (su/dx/giù/sx): '+cs.paddingTop+' / '+cs.paddingRight+' / '+cs.paddingBottom+' / '+cs.paddingLeft+'<br>app dalla Home: '+(standalone?'sì':'no')+'<br>orientamento: '+((screen.orientation||{}).type||orientation)+'<br>viewport: '+meta+'<br>versione: 97d';
    document.body.appendChild(box);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',show); else show();
})();
