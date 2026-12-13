'use strict';

/* Funzioni server condivise da api/extract-document.js e api/mcp.js.
   Nessuna dipendenza esterna: solo Node 18+ (fetch, zlib, crypto). */

const zlib = require('zlib');
const crypto = require('crypto');

const DEFAULT_SNAPSHOT_PATH = '/inventory_manager_snapshot.json';
const DEFAULT_INBOX_FOLDER = '/inventory_manager_inbox';

/* ---------- Utilità ---------- */

function text(value){
  if(value === undefined || value === null) return '';
  return String(value).trim();
}

function priceNumber(value){
  const raw = text(value).replace(/[^\d,.-]/g, '');
  if(!raw) return 0;
  let normalized = raw;
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  if(comma >= 0 && dot >= 0){
    normalized = comma > dot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  }else if(comma >= 0){
    normalized = raw.replace(',', '.');
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function priceText(number){
  const value = Number(number);
  if(!Number.isFinite(value) || value <= 0) return '';
  return value.toFixed(2);
}

function quantityText(number){
  const value = Number(number || 0);
  if(!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3))).replace('.', ',');
}

function normalizeForMatch(value){
  return text(value).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9一-鿿]+/g, ' ').trim();
}

function sameSecret(a, b){
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}

function requestFromOtherSite(req){
  const origin = req.headers.origin;
  if(!origin) return false;
  try{
    return new URL(origin).host !== req.headers.host;
  }catch(error){
    return true;
  }
}

/* ---------- Regole fornitori (variabile Vercel SUPPLIER_RULES, JSON) ----------
   {
     "aliases": { "P.A.N. S.R.L": "Wisdom", "LE YI GO SRLS": "Linq" },
     "sellMultiplier": { "Wisdom": 2.2 },
     "notes": { "Wisdom": "Prezzo acquisto = prezzo scontato" }
   }
*/
function supplierRules(){
  try{
    const parsed = JSON.parse(process.env.SUPPLIER_RULES || '{}');
    return {
      aliases: parsed && typeof parsed.aliases === 'object' ? parsed.aliases : {},
      sellMultiplier: parsed && typeof parsed.sellMultiplier === 'object' ? parsed.sellMultiplier : {},
      notes: parsed && typeof parsed.notes === 'object' ? parsed.notes : {}
    };
  }catch(error){
    return { aliases: {}, sellMultiplier: {}, notes: {} };
  }
}

function resolveSupplierName(name, rules = supplierRules()){
  const raw = text(name);
  if(!raw) return '';
  const target = normalizeForMatch(raw);
  for(const [alias, shortName] of Object.entries(rules.aliases)){
    const key = normalizeForMatch(alias);
    if(!key) continue;
    if(target === key || target.includes(key) || key.includes(target)) return text(shortName);
  }
  for(const shortName of Object.values(rules.aliases)){
    if(normalizeForMatch(shortName) === target) return text(shortName);
  }
  return raw;
}

function sellMultiplierFor(supplier, rules = supplierRules()){
  const target = normalizeForMatch(supplier);
  for(const [name, multiplier] of Object.entries(rules.sellMultiplier)){
    if(normalizeForMatch(name) === target && Number(multiplier) > 0) return Number(multiplier);
  }
  return 0;
}

function rulesSummaryForPrompt(rules = supplierRules()){
  const lines = [];
  const aliases = Object.entries(rules.aliases);
  if(aliases.length){
    lines.push('Nomi fornitore da usare (intestazione del documento -> nome breve):');
    aliases.forEach(([alias, short]) => lines.push(`- ${alias} -> ${short}`));
  }
  Object.entries(rules.notes).forEach(([name, note]) => lines.push(`Regola ${name}: ${note}`));
  return lines.join('\n');
}

/* Righe proposte -> righe pulite, con prezzo di vendita calcolato se il fornitore ha un moltiplicatore. */
function normalizeProposal(input, rules = supplierRules()){
  const supplier = resolveSupplierName(input?.supplier, rules);
  const multiplier = sellMultiplierFor(supplier, rules);
  const seen = new Map();
  (Array.isArray(input?.rows) ? input.rows : []).forEach(row => {
    const barcode = text(row?.barcode).replace(/\s+/g, '');
    const name = text(row?.name);
    const quantity = Math.max(0, Number(String(row?.quantity ?? '').replace(',', '.')) || 0);
    const buy = priceNumber(row?.buyPrice);
    let sell = priceNumber(row?.sellPrice);
    if(!sell && multiplier && buy) sell = Math.round(buy * multiplier * 100) / 100;
    const key = barcode || 'nome:' + normalizeForMatch(name);
    if(!barcode && !name) return;
    const existing = seen.get(key);
    if(existing){
      // Stesso articolo su piu righe del documento: si sommano le quantita.
      existing.quantity += quantity;
      return;
    }
    seen.set(key, {
      barcode,
      name,
      quantity,
      buyPrice: priceText(buy),
      sellPrice: priceText(sell),
      category: text(row?.category)
    });
  });
  return {
    type: 'inventory-import-proposal',
    version: 1,
    supplier,
    documentNumber: text(input?.documentNumber),
    documentDate: text(input?.documentDate),
    documentType: text(input?.documentType),
    source: text(input?.source) || 'ai',
    note: text(input?.note),
    sellMultiplier: multiplier || undefined,
    rows: Array.from(seen.values()).map(row => ({ ...row, quantity: Number(row.quantity.toFixed(3)) }))
  };
}

function documentKey(supplier, number, date){
  const parts = [supplier, number].map(normalizeForMatch);
  if(!parts[0] || !parts[1]) return '';
  return parts.join('|') + '|' + text(date).replace(/[^\d]/g, '');
}

/* ---------- Dropbox lato server ---------- */

let cachedToken = { value: '', expiresAt: 0 };

async function dropboxAccessToken(){
  if(cachedToken.value && Date.now() < cachedToken.expiresAt - 60000) return cachedToken.value;
  // Le variabili INVENTORY_* vengono dal pulsante dell'app (collegamento PKCE, senza segreto).
  const ownKeys = Boolean(process.env.INVENTORY_DROPBOX_APP_KEY && process.env.INVENTORY_DROPBOX_REFRESH_TOKEN);
  const appKey = ownKeys ? process.env.INVENTORY_DROPBOX_APP_KEY : process.env.DROPBOX_APP_KEY;
  const refreshToken = ownKeys ? process.env.INVENTORY_DROPBOX_REFRESH_TOKEN : process.env.DROPBOX_REFRESH_TOKEN;
  if(!appKey || !refreshToken) throw new Error('DROPBOX_NOT_CONFIGURED');
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: appKey });
  if(!ownKeys && process.env.DROPBOX_APP_SECRET) body.set('client_secret', process.env.DROPBOX_APP_SECRET);
  const response = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await response.json().catch(() => null);
  if(!response.ok || !data?.access_token) throw new Error('DROPBOX_REFRESH_' + response.status);
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return cachedToken.value;
}

async function dropboxCall(url, options = {}, attempt = 0){
  const token = await dropboxAccessToken();
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: 'Bearer ' + token }
  });
  if(response.status === 401 && attempt === 0){
    cachedToken = { value: '', expiresAt: 0 };
    return dropboxCall(url, options, 1);
  }
  if(response.status === 429 && attempt < 3){
    let seconds = Number(response.headers.get('Retry-After')) || 0;
    if(!seconds){
      const body = await response.clone().json().catch(() => null);
      seconds = Number(body?.error?.retry_after) || 0;
    }
    await new Promise(resolve => setTimeout(resolve, Math.max(seconds * 1000, 1500 * Math.pow(2, attempt))));
    return dropboxCall(url, options, attempt + 1);
  }
  return response;
}

function snapshotPath(){
  return text(process.env.DROPBOX_SNAPSHOT_PATH) || DEFAULT_SNAPSHOT_PATH;
}

function inboxFolder(){
  return (text(process.env.DROPBOX_INBOX_FOLDER) || DEFAULT_INBOX_FOLDER).replace(/\/+$/, '');
}

function decodeSnapshotBytes(buffer){
  const bytes = Buffer.from(buffer);
  const raw = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes) : bytes;
  return JSON.parse(raw.toString('utf8') || '{}');
}

function productFromRow(row){
  if(!Array.isArray(row)){
    return {
      barcode: text(row?.barcode),
      name: text(row?.name),
      supplier: text(row?.supplier),
      category: text(row?.category),
      buyPrice: text(row?.buyPrice),
      sellPrice: text(row?.sellPrice),
      quantity: text(row?.quantity),
      priceLocked: Boolean(row?.priceLocked)
    };
  }
  return {
    barcode: text(row[0]),
    name: text(row[1]),
    supplier: text(row[2]),
    category: text(row[3]),
    buyPrice: text(row[4]),
    sellPrice: text(row[5]),
    quantity: text(row[6]),
    priceLocked: row[7] === 1 || row[7] === true || row[7] === '1'
  };
}

function saleFromRecord(record){
  const items = Array.isArray(record?.m) ? record.m : Array.isArray(record?.items) ? record.items : [];
  return {
    id: text(record?.i || record?.id),
    time: text(record?.t || record?.time),
    items: items.map(item => Array.isArray(item)
      ? { barcode: text(item[0]), qty: Number(item[1]) || 0, price: item[2] === undefined ? null : Number(item[2]) }
      : { barcode: text(item?.barcode || item?.b), qty: Number(item?.qty || item?.q) || 0, price: item?.price === undefined ? null : Number(item.price) })
  };
}

function sessionFromRecord(session){
  return {
    id: text(session?.i || session?.id),
    fileName: text(session?.f || session?.fileName),
    time: text(session?.t || session?.time),
    docKey: text(session?.k || session?.docKey)
  };
}

let cachedSnapshot = null;

/* Legge il file dati di Inventory Manager (JSON o JSON gzip), con cache per revisione. */
async function loadInventory(){
  const metaResponse = await dropboxCall('https://api.dropboxapi.com/2/files/get_metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: snapshotPath() })
  });
  if(metaResponse.status === 409) throw new Error('SNAPSHOT_NOT_FOUND');
  if(!metaResponse.ok) throw new Error('DROPBOX_' + metaResponse.status);
  const meta = await metaResponse.json();
  if(cachedSnapshot && cachedSnapshot.rev === meta.rev) return cachedSnapshot;

  const response = await dropboxCall('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: { 'Dropbox-API-Arg': JSON.stringify({ path: snapshotPath() }) }
  });
  if(!response.ok) throw new Error('DROPBOX_DOWNLOAD_' + response.status);
  const data = decodeSnapshotBytes(await response.arrayBuffer());
  const products = (Array.isArray(data.products) ? data.products : []).map(productFromRow).filter(p => p.barcode || p.name);
  const byBarcode = new Map();
  products.forEach(product => { if(product.barcode) byBarcode.set(product.barcode, product); });
  cachedSnapshot = {
    rev: meta.rev,
    serverModified: meta.server_modified,
    products,
    byBarcode,
    sales: (Array.isArray(data.salesRecords) ? data.salesRecords : []).map(saleFromRecord),
    sessions: (Array.isArray(data.importSessions) ? data.importSessions : []).map(sessionFromRecord)
  };
  return cachedSnapshot;
}

async function listInbox(){
  const response = await dropboxCall('https://api.dropboxapi.com/2/files/list_folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: inboxFolder(), recursive: false })
  });
  if(response.status === 409) return [];
  if(!response.ok) throw new Error('DROPBOX_LIST_' + response.status);
  const data = await response.json();
  return (data.entries || []).filter(entry => entry['.tag'] === 'file' && /\.json$/i.test(entry.name));
}

async function readInboxProposal(path){
  const response = await dropboxCall('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: { 'Dropbox-API-Arg': JSON.stringify({ path }) }
  });
  if(!response.ok) return null;
  try{ return JSON.parse(Buffer.from(await response.arrayBuffer()).toString('utf8')); }catch(error){ return null; }
}

function safeFilePart(value){
  return text(value).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9一-鿿-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'fornitore';
}

async function writeInboxProposal(proposal){
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const path = `${inboxFolder()}/${stamp}_${safeFilePart(proposal.supplier)}.json`;
  const response = await dropboxCall('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({ path, mode: 'add', autorename: true, mute: true })
    },
    body: JSON.stringify(proposal)
  });
  if(!response.ok) throw new Error('DROPBOX_UPLOAD_' + response.status);
  const meta = await response.json().catch(() => ({}));
  return meta.path_display || path;
}

module.exports = {
  text,
  priceNumber,
  priceText,
  quantityText,
  normalizeForMatch,
  sameSecret,
  requestFromOtherSite,
  supplierRules,
  resolveSupplierName,
  sellMultiplierFor,
  rulesSummaryForPrompt,
  normalizeProposal,
  documentKey,
  loadInventory,
  listInbox,
  readInboxProposal,
  writeInboxProposal,
  decodeSnapshotBytes,
  productFromRow,
  inboxFolder,
  _resetCaches(){ cachedSnapshot = null; cachedToken = { value: '', expiresAt: 0 }; }
};
