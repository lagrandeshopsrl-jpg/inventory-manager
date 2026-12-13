'use strict';

/* Connettore Claude (MCP, Streamable HTTP senza stato) per Inventory Manager.
   - Legge prodotti, giacenze e vendite dal file Dropbox dell'app.
   - Non modifica mai il catalogo direttamente: prepara gli import in
     /inventory_manager_inbox; l'app li mostra e li confermi tu.
   Variabili Vercel richieste: MCP_SECRET, INVENTORY_DROPBOX_APP_KEY, INVENTORY_DROPBOX_REFRESH_TOKEN.
   Accesso: intestazione "Authorization: Bearer <MCP_SECRET>" oppure ?key=<MCP_SECRET>. */

const core = require('../lib/inventory-server');

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'inventory-manager', title: 'Inventory Manager - La Grande Shop', version: '96.0.0' };

const INSTRUCTIONS = [
  'Connettore del gestionale Inventory Manager del negozio La Grande Shop (Sorrento).',
  'Usa cerca_prodotti, dettaglio_prodotto, scorte_basse, vendite e riepilogo_inventario per rispondere su catalogo, giacenze e vendite.',
  'Per caricare un documento o ordine di un fornitore: leggi tu il documento, poi chiama prepara_import con le righe (barcode, nome, quantita in pezzi, prezzo di acquisto netto).',
  'prepara_import non modifica il catalogo: crea un import in attesa che l\'utente conferma nell\'app (Prodotti, banner "Import preparato da Claude").',
  'Regole del negozio applicate dall\'app: quantita ordinate sommate alla giacenza, prezzi di vendita con lucchetto mai modificati, prezzo di vendita automatico dal prezzo di acquisto se non indicato.',
  'Rispondi sempre in italiano.'
].join('\n');

const TOOLS = [
  {
    name: 'cerca_prodotti',
    title: 'Cerca prodotti',
    description: 'Cerca nel catalogo per barcode, nome, fornitore o categoria. Restituisce giacenza e prezzi.',
    inputSchema: {
      type: 'object',
      properties: {
        testo: { type: 'string', description: 'Barcode o parole da cercare (es. "doccia", "Wisdom", "8001234567890")' },
        limite: { type: 'integer', minimum: 1, maximum: 100, default: 20 }
      },
      required: ['testo']
    },
    annotations: { readOnlyHint: true }
  },
  {
    name: 'dettaglio_prodotto',
    title: 'Dettaglio prodotto',
    description: 'Tutti i dati di un prodotto dal barcode, con le vendite degli ultimi 90 giorni.',
    inputSchema: {
      type: 'object',
      properties: { barcode: { type: 'string' } },
      required: ['barcode']
    },
    annotations: { readOnlyHint: true }
  },
  {
    name: 'scorte_basse',
    title: 'Prodotti da riordinare',
    description: 'Prodotti con giacenza pari o inferiore alla soglia, opzionalmente di un solo fornitore. Ordinati dai piu venduti negli ultimi 30 giorni.',
    inputSchema: {
      type: 'object',
      properties: {
        soglia: { type: 'number', default: 2 },
        fornitore: { type: 'string' },
        limite: { type: 'integer', minimum: 1, maximum: 200, default: 50 }
      }
    },
    annotations: { readOnlyHint: true }
  },
  {
    name: 'vendite',
    title: 'Vendite',
    description: 'Vendite in un periodo, raggruppate per prodotto, fornitore o giorno, con pezzi e incasso. Date nel formato AAAA-MM-GG (predefinito: ultimi 7 giorni).',
    inputSchema: {
      type: 'object',
      properties: {
        dal: { type: 'string' },
        al: { type: 'string' },
        per: { type: 'string', enum: ['prodotti', 'fornitori', 'giorni'], default: 'prodotti' },
        limite: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
      }
    },
    annotations: { readOnlyHint: true }
  },
  {
    name: 'riepilogo_inventario',
    title: 'Riepilogo inventario',
    description: 'Numero di prodotti, pezzi in magazzino, valore a costo e a prezzo di vendita, fornitori principali e data dell\'ultimo aggiornamento.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true }
  },
  {
    name: 'prepara_import',
    title: 'Prepara import da documento fornitore',
    description: 'Crea un import in attesa con le righe di un documento o ordine del fornitore. NON modifica il catalogo: l\'utente lo controlla e lo conferma nell\'app. Restituisce un\'anteprima (prodotti nuovi, esistenti, prezzi bloccati, documento gia importato).',
    inputSchema: {
      type: 'object',
      properties: {
        fornitore: { type: 'string', description: 'Nome del fornitore come nell\'intestazione del documento' },
        numero_documento: { type: 'string' },
        data_documento: { type: 'string', description: 'AAAA-MM-GG' },
        righe: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              barcode: { type: 'string' },
              nome: { type: 'string' },
              quantita: { type: 'number', description: 'Pezzi ordinati' },
              prezzo_acquisto: { type: 'number', description: 'Prezzo unitario netto dopo sconti, IVA esclusa' },
              prezzo_vendita: { type: 'number', description: 'Solo se indicato o richiesto; altrimenti lo calcola l\'app' },
              categoria: { type: 'string' }
            },
            required: ['barcode', 'quantita']
          }
        },
        note: { type: 'string' }
      },
      required: ['fornitore', 'righe']
    },
    annotations: { readOnlyHint: false, destructiveHint: false }
  },
  {
    name: 'import_in_attesa',
    title: 'Import in attesa',
    description: 'Elenco degli import preparati e non ancora confermati nell\'app.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true }
  }
];

/* ---------- Funzioni di calcolo ---------- */

function money(value){
  return '€ ' + Number(value || 0).toFixed(2).replace('.', ',');
}

function productView(product){
  return {
    barcode: product.barcode,
    nome: product.name,
    fornitore: product.supplier,
    categoria: product.category,
    acquisto: product.buyPrice,
    vendita: product.sellPrice,
    prezzo_bloccato: product.priceLocked,
    giacenza: core.priceNumber(product.quantity)
  };
}

function parseDay(value, fallback){
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(core.text(value));
  if(!match) return fallback;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function salesInRange(inventory, from, to){
  const start = from.getTime();
  const end = to.getTime() + 24 * 60 * 60 * 1000;
  return inventory.sales.filter(sale => {
    const time = Date.parse(sale.time);
    return Number.isFinite(time) && time >= start && time < end;
  });
}

function itemRevenue(inventory, item){
  if(Number.isFinite(item.price) && item.price !== null) return item.price * item.qty;
  const product = inventory.byBarcode.get(item.barcode);
  return product ? core.priceNumber(product.sellPrice) * item.qty : 0;
}

function soldByBarcode(inventory, days){
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const totals = new Map();
  inventory.sales.forEach(sale => {
    if(Date.parse(sale.time) < since) return;
    sale.items.forEach(item => totals.set(item.barcode, (totals.get(item.barcode) || 0) + item.qty));
  });
  return totals;
}

async function callTool(name, args){
  args = args || {};
  if(name === 'import_in_attesa'){
    const entries = await core.listInbox();
    if(!entries.length) return { testo: 'Nessun import in attesa.', dati: [] };
    const list = [];
    for(const entry of entries.slice(0, 20)){
      const proposal = await core.readInboxProposal(entry.path_lower);
      list.push({
        file: entry.name,
        fornitore: proposal?.supplier || '',
        documento: proposal?.documentNumber || '',
        righe: proposal?.rows?.length || 0,
        creato: proposal?.createdAt || entry.server_modified
      });
    }
    return { testo: `${entries.length} import in attesa di conferma nell'app.`, dati: list };
  }

  const inventory = await core.loadInventory();

  if(name === 'cerca_prodotti'){
    const query = core.normalizeForMatch(args.testo);
    const limit = Math.min(100, Math.max(1, Number(args.limite) || 20));
    if(!query) return { testo: 'Scrivi cosa cercare.', dati: [] };
    const exact = inventory.byBarcode.get(core.text(args.testo));
    const words = query.split(' ').filter(Boolean);
    const matches = exact ? [exact] : inventory.products.filter(product => {
      const haystack = core.normalizeForMatch([product.barcode, product.name, product.supplier, product.category].join(' '));
      return words.every(word => haystack.includes(word));
    });
    return {
      testo: `${matches.length} prodotti trovati${matches.length > limit ? `, mostrati i primi ${limit}` : ''}.`,
      dati: matches.slice(0, limit).map(productView)
    };
  }

  if(name === 'dettaglio_prodotto'){
    const product = inventory.byBarcode.get(core.text(args.barcode));
    if(!product) return { testo: 'Nessun prodotto con barcode ' + core.text(args.barcode) + '.', dati: null };
    const since = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const sales = [];
    inventory.sales.forEach(sale => {
      if(Date.parse(sale.time) < since) return;
      sale.items.filter(item => item.barcode === product.barcode).forEach(item => sales.push({ data: sale.time.slice(0, 10), pezzi: item.qty }));
    });
    return {
      testo: `${product.name}: giacenza ${product.quantity || 0}, venduti ${sales.reduce((sum, sale) => sum + sale.pezzi, 0)} pezzi negli ultimi 90 giorni.`,
      dati: { ...productView(product), vendite_90_giorni: sales }
    };
  }

  if(name === 'scorte_basse'){
    const threshold = Number.isFinite(Number(args.soglia)) ? Number(args.soglia) : 2;
    const supplier = core.normalizeForMatch(args.fornitore);
    const limit = Math.min(200, Math.max(1, Number(args.limite) || 50));
    const sold = soldByBarcode(inventory, 30);
    const list = inventory.products
      .filter(product => core.priceNumber(product.quantity) <= threshold)
      .filter(product => !supplier || core.normalizeForMatch(product.supplier).includes(supplier))
      .map(product => ({ ...productView(product), venduti_30_giorni: sold.get(product.barcode) || 0 }))
      .sort((a, b) => b.venduti_30_giorni - a.venduti_30_giorni || a.giacenza - b.giacenza);
    return {
      testo: `${list.length} prodotti con giacenza ≤ ${threshold}${args.fornitore ? ' per ' + args.fornitore : ''}${list.length > limit ? `, mostrati i primi ${limit}` : ''}.`,
      dati: list.slice(0, limit)
    };
  }

  if(name === 'vendite'){
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const to = parseDay(args.al, today);
    const from = parseDay(args.dal, new Date(to.getTime() - 6 * 24 * 60 * 60 * 1000));
    const mode = ['prodotti', 'fornitori', 'giorni'].includes(args.per) ? args.per : 'prodotti';
    const limit = Math.min(200, Math.max(1, Number(args.limite) || 20));
    const groups = new Map();
    let pieces = 0;
    let revenue = 0;
    salesInRange(inventory, from, to).forEach(sale => {
      sale.items.forEach(item => {
        const product = inventory.byBarcode.get(item.barcode);
        const key = mode === 'giorni' ? sale.time.slice(0, 10)
          : mode === 'fornitori' ? (product?.supplier || 'Senza fornitore')
          : item.barcode;
        const value = itemRevenue(inventory, item);
        const group = groups.get(key) || { chiave: key, nome: mode === 'prodotti' ? (product?.name || 'Prodotto non trovato') : key, pezzi: 0, incasso: 0 };
        group.pezzi += item.qty;
        group.incasso += value;
        groups.set(key, group);
        pieces += item.qty;
        revenue += value;
      });
    });
    const rows = Array.from(groups.values())
      .sort((a, b) => mode === 'giorni' ? a.chiave.localeCompare(b.chiave) : b.pezzi - a.pezzi)
      .slice(0, limit)
      .map(group => ({ ...group, incasso: Math.round(group.incasso * 100) / 100 }));
    const range = `${from.toLocaleDateString('it-IT')} - ${to.toLocaleDateString('it-IT')}`;
    return { testo: `Vendite ${range}: ${pieces} pezzi, incasso ${money(revenue)}.`, dati: rows };
  }

  if(name === 'riepilogo_inventario'){
    let pieces = 0;
    let costValue = 0;
    let sellValue = 0;
    const suppliers = new Map();
    inventory.products.forEach(product => {
      const qty = Math.max(0, core.priceNumber(product.quantity));
      pieces += qty;
      costValue += qty * core.priceNumber(product.buyPrice);
      sellValue += qty * core.priceNumber(product.sellPrice);
      const supplier = product.supplier || 'Senza fornitore';
      suppliers.set(supplier, (suppliers.get(supplier) || 0) + 1);
    });
    const top = Array.from(suppliers.entries()).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([fornitore, prodotti]) => ({ fornitore, prodotti }));
    return {
      testo: `${inventory.products.length} prodotti, ${Math.round(pieces)} pezzi in magazzino. Valore a costo ${money(costValue)}, a prezzo di vendita ${money(sellValue)}. Dati aggiornati al ${new Date(inventory.serverModified).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}.`,
      dati: { prodotti: inventory.products.length, pezzi: Math.round(pieces), valore_costo: Math.round(costValue * 100) / 100, valore_vendita: Math.round(sellValue * 100) / 100, fornitori_principali: top }
    };
  }

  if(name === 'prepara_import'){
    const rows = Array.isArray(args.righe) ? args.righe : [];
    const proposal = core.normalizeProposal({
      supplier: args.fornitore,
      documentNumber: args.numero_documento,
      documentDate: args.data_documento,
      note: args.note,
      source: 'claude',
      rows: rows.map(row => ({
        barcode: row.barcode,
        name: row.nome,
        quantity: row.quantita,
        buyPrice: row.prezzo_acquisto,
        sellPrice: row.prezzo_vendita,
        category: row.categoria
      }))
    });
    if(!proposal.rows.length) return { testo: 'Nessuna riga valida da importare.', dati: null, errore: true };
    const key = core.documentKey(proposal.supplier, proposal.documentNumber, proposal.documentDate);
    const already = key ? inventory.sessions.find(session => session.docKey === key) : null;
    const pending = await core.listInbox();
    let pendingSame = null;
    if(key){
      for(const entry of pending.slice(0, 30)){
        const other = await core.readInboxProposal(entry.path_lower);
        if(other && core.documentKey(other.supplier, other.documentNumber, other.documentDate) === key){ pendingSame = entry.name; break; }
      }
    }
    if(pendingSame){
      return { testo: `Questo documento è già in attesa di conferma nell'app (${pendingSame}). Non ho creato un doppione.`, dati: null };
    }
    const preview = proposal.rows.map(row => {
      const current = inventory.byBarcode.get(row.barcode);
      return {
        barcode: row.barcode || '(manca)',
        nome: row.name || current?.name || '',
        stato: !row.barcode ? 'senza barcode: non importabile' : current ? 'esistente' : 'nuovo',
        giacenza_attuale: current ? core.priceNumber(current.quantity) : 0,
        ordinati: row.quantity,
        acquisto: row.buyPrice || current?.buyPrice || '',
        acquisto_precedente: current?.buyPrice || '',
        vendita: current?.priceLocked ? current.sellPrice + ' (bloccato)' : (row.sellPrice || 'automatico')
      };
    });
    proposal.createdAt = new Date().toISOString();
    const path = await core.writeInboxProposal(proposal);
    const newCount = preview.filter(row => row.stato === 'nuovo').length;
    const missing = preview.filter(row => row.barcode === '(manca)').length;
    const lines = [
      `Import preparato per ${proposal.supplier}${proposal.documentNumber ? ' doc. ' + proposal.documentNumber : ''}: ${proposal.rows.length} righe (${newCount} prodotti nuovi).`,
      already ? `ATTENZIONE: questo documento risulta già importato il ${new Date(already.time).toLocaleDateString('it-IT')}. Nell'app le quantità non verranno sommate, salvo scelta diversa.` : 'Le quantità verranno sommate alla giacenza.',
      missing ? `${missing} righe senza barcode non saranno importabili.` : '',
      'Per completare: apri Inventory Manager, premi Sincronizza dati e poi "Controlla e importa" nel banner in alto.'
    ].filter(Boolean);
    return { testo: lines.join('\n'), dati: { file: path, anteprima: preview } };
  }

  throw Object.assign(new Error('Strumento sconosciuto: ' + name), { code: -32602 });
}

/* ---------- Protocollo MCP (JSON-RPC su HTTP) ---------- */

function toolResult(result){
  const textBody = result.dati === undefined || result.dati === null
    ? result.testo
    : result.testo + '\n\n' + JSON.stringify(result.dati, null, 1);
  return {
    content: [{ type: 'text', text: textBody }],
    ...(result.dati !== undefined && result.dati !== null && !Array.isArray(result.dati) ? { structuredContent: result.dati } : {}),
    ...(result.errore ? { isError: true } : {})
  };
}

function friendlyError(error){
  const code = String(error?.message || '');
  if(code === 'DROPBOX_NOT_CONFIGURED') return 'Il connettore non è collegato a Dropbox: mancano INVENTORY_DROPBOX_APP_KEY e INVENTORY_DROPBOX_REFRESH_TOKEN su Vercel (pulsante "Copia dati Dropbox per il connettore Claude" nell\'app).';
  if(code.startsWith('DROPBOX_REFRESH_')) return 'Dropbox ha rifiutato il token del connettore: aggiorna INVENTORY_DROPBOX_REFRESH_TOKEN su Vercel.';
  if(code === 'SNAPSHOT_NOT_FOUND') return 'File dati di Inventory Manager non trovato su Dropbox.';
  return 'Errore: ' + (code || 'sconosciuto');
}

async function handleMessage(message){
  const { id, method, params } = message || {};
  const isNotification = id === undefined || id === null;
  const reply = result => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });

  if(!message || message.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Richiesta non valida');
  if(isNotification) return null;

  switch(method){
    case 'initialize': {
      const requested = params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const tool = TOOLS.find(item => item.name === params?.name);
      if(!tool) return fail(-32602, 'Strumento sconosciuto: ' + params?.name);
      try{
        return reply(toolResult(await callTool(tool.name, params?.arguments)));
      }catch(error){
        return reply({ content: [{ type: 'text', text: friendlyError(error) }], isError: true });
      }
    }
    case 'resources/list':
      return reply({ resources: [] });
    case 'prompts/list':
      return reply({ prompts: [] });
    default:
      return fail(-32601, 'Metodo non supportato: ' + method);
  }
}

function authorized(req){
  const secret = process.env.MCP_SECRET;
  if(!secret) return false;
  const header = String(req.headers.authorization || '');
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const fromQuery = req.query && typeof req.query.key === 'string' ? req.query.key : '';
  return core.sameSecret(bearer, secret) || core.sameSecret(fromQuery, secret);
}

module.exports = async function handler(req, res){
  res.setHeader('Cache-Control', 'no-store');
  if(!process.env.MCP_SECRET){
    return res.status(503).json({ error: 'Connettore non configurato: manca MCP_SECRET su Vercel.' });
  }
  if(!authorized(req)){
    res.setHeader('WWW-Authenticate', 'Bearer realm="inventory-manager"');
    return res.status(401).json({ error: 'Non autorizzato' });
  }
  if(req.method === 'GET' || req.method === 'DELETE'){
    // Server senza stato: niente flusso SSE separato.
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Usa POST' });
  }
  if(req.method !== 'POST') return res.status(405).json({ error: 'Metodo non consentito' });

  let body = req.body;
  if(typeof body === 'string'){
    try{ body = JSON.parse(body); }catch(error){ return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON non valido' } }); }
  }
  const messages = Array.isArray(body) ? body : [body];
  const replies = (await Promise.all(messages.map(handleMessage))).filter(Boolean);
  if(!replies.length) return res.status(202).end();
  res.setHeader('Content-Type', 'application/json');
  return res.status(200).send(JSON.stringify(Array.isArray(body) ? replies : replies[0]));
};

module.exports._handleMessage = handleMessage;
module.exports._callTool = callTool;
