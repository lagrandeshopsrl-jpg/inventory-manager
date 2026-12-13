'use strict';

/* Legge un documento del fornitore (PDF, foto, testo da Excel/CSV) e restituisce
   una proposta di import: fornitore, numero/data documento e righe prodotto.
   Usa Claude se e impostata ANTHROPIC_API_KEY, altrimenti OpenAI (OPENAI_API_KEY).
   AI_PROVIDER=anthropic|openai forza la scelta. */

const core = require('../lib/inventory-server');

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    supplier: { type: 'string', description: 'Ragione sociale o nome del fornitore come scritto nell\'intestazione' },
    documentType: { type: 'string', description: 'Fattura, DDT, ordine, preventivo, listino...' },
    documentNumber: { type: 'string', description: 'Numero del documento, vuoto se assente' },
    documentDate: { type: 'string', description: 'Data del documento in formato AAAA-MM-GG, vuota se assente' },
    note: { type: 'string', description: 'Avvisi utili in italiano: righe illeggibili, sconti, dubbi. Vuoto se nulla' },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          barcode: { type: 'string', description: 'EAN/barcode del prodotto, solo cifre. Vuoto se assente' },
          name: { type: 'string', description: 'Descrizione del prodotto' },
          quantity: { type: 'number', description: 'Numero di PEZZI ordinati (cartoni x pezzi per cartone)' },
          buyPrice: { type: 'number', description: 'Prezzo unitario di acquisto per pezzo, netto dopo gli sconti, IVA esclusa. 0 se assente' },
          sellPrice: { type: 'number', description: 'Prezzo di vendita al pubblico solo se scritto nel documento, altrimenti 0' },
          category: { type: 'string', description: 'Categoria breve in italiano se evidente (es. Casa, Bagno, Cucina, Pulizia, Cancelleria, Elettronica), altrimenti vuota' }
        },
        required: ['barcode', 'name', 'quantity', 'buyPrice', 'sellPrice', 'category']
      }
    }
  },
  required: ['supplier', 'documentType', 'documentNumber', 'documentDate', 'note', 'rows']
};

function instructions(){
  const rules = core.rulesSummaryForPrompt();
  return [
    'Sei l\'assistente di un negozio di casalinghi a Sorrento (La Grande Shop).',
    'Leggi il documento del fornitore e restituisci TUTTE le righe prodotto, senza saltarne nessuna e senza inventare dati.',
    'Regole:',
    '- barcode: solo il codice EAN/barcode (8-14 cifre). Non usare il codice articolo interno del fornitore come barcode; se manca il barcode lascialo vuoto.',
    '- quantity: pezzi totali. Se il documento indica cartoni/confezioni e pezzi per cartone, moltiplica.',
    '- buyPrice: prezzo unitario per pezzo netto dopo gli sconti di riga, IVA esclusa. Se il prezzo e per cartone, dividilo per i pezzi.',
    '- Righe di totale, trasporto, IVA, imballo o sconti generali non sono prodotti: escludile.',
    '- Se il documento e scritto in cinese o in altre lingue, lascia il nome prodotto come scritto e aggiungi la traduzione italiana tra parentesi se breve.',
    rules
  ].filter(Boolean).join('\n');
}

function userContent(body){
  const kind = core.text(body.kind);
  const fileName = core.text(body.fileName) || 'documento';
  if(kind === 'text'){
    return { kind, text: `File: ${fileName}\n\n${String(body.text || '').slice(0, 250000)}` };
  }
  if(kind === 'pdf') return { kind, data: String(body.data || ''), mimeType: 'application/pdf', fileName };
  if(kind === 'image') return { kind, data: String(body.data || ''), mimeType: core.text(body.mimeType) || 'image/jpeg', fileName };
  throw Object.assign(new Error('Tipo di documento non supportato'), { status: 400 });
}

async function extractWithClaude(content){
  const model = process.env.ANTHROPIC_EXTRACT_MODEL || 'claude-sonnet-5-5';
  const blocks = [];
  if(content.kind === 'pdf') blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: content.data } });
  if(content.kind === 'image') blocks.push({ type: 'image', source: { type: 'base64', media_type: content.mimeType, data: content.data } });
  blocks.push({ type: 'text', text: content.kind === 'text' ? content.text : `Documento: ${content.fileName}. Estrai le righe prodotto.` });

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model,
      max_tokens: 16000,
      system: instructions(),
      tools: [{ name: 'salva_documento', description: 'Salva i dati estratti dal documento del fornitore', input_schema: SCHEMA }],
      tool_choice: { type: 'tool', name: 'salva_documento' },
      messages: [{ role: 'user', content: blocks }]
    })
  });
  const data = await response.json().catch(() => null);
  if(!response.ok) throw Object.assign(new Error(data?.error?.message || 'Errore Claude'), { status: response.status });
  const tool = (data?.content || []).find(block => block.type === 'tool_use');
  if(!tool?.input) throw Object.assign(new Error('Risposta Claude non leggibile'), { status: 502 });
  if(data.stop_reason === 'max_tokens') tool.input.note = [tool.input.note, 'Documento molto lungo: alcune righe finali potrebbero mancare.'].filter(Boolean).join(' ');
  return { result: tool.input, provider: 'Claude', model };
}

async function extractWithOpenAI(content){
  const model = process.env.OPENAI_EXTRACT_MODEL || process.env.OPENAI_CATEGORIZER_MODEL || 'gpt-4.1-mini';
  const parts = [];
  if(content.kind === 'pdf') parts.push({ type: 'input_file', filename: content.fileName.endsWith('.pdf') ? content.fileName : content.fileName + '.pdf', file_data: 'data:application/pdf;base64,' + content.data });
  if(content.kind === 'image') parts.push({ type: 'input_image', image_url: `data:${content.mimeType};base64,${content.data}` });
  parts.push({ type: 'input_text', text: content.kind === 'text' ? content.text : `Documento: ${content.fileName}. Estrai le righe prodotto.` });

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      input: [
        { role: 'system', content: instructions() },
        { role: 'user', content: parts }
      ],
      text: { format: { type: 'json_schema', name: 'documento_fornitore', strict: true, schema: SCHEMA } },
      max_output_tokens: 16000
    })
  });
  const data = await response.json().catch(() => null);
  if(!response.ok) throw Object.assign(new Error(data?.error?.message || 'Errore OpenAI'), { status: response.status });
  let outputText = typeof data?.output_text === 'string' ? data.output_text : '';
  if(!outputText){
    for(const item of data?.output || []){
      for(const part of item?.content || []){
        if(typeof part?.text === 'string') outputText += part.text;
      }
    }
  }
  try{
    return { result: JSON.parse(outputText), provider: 'ChatGPT', model };
  }catch(error){
    throw Object.assign(new Error('Risposta ChatGPT non leggibile'), { status: 502 });
  }
}

function chooseProvider(){
  const forced = core.text(process.env.AI_PROVIDER).toLowerCase();
  if(forced === 'anthropic' && process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if(forced === 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  if(process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if(process.env.OPENAI_API_KEY) return 'openai';
  return '';
}

module.exports = async function handler(req, res){
  if(req.method !== 'POST'){
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Metodo non consentito' });
  }
  if(core.requestFromOtherSite(req)) return res.status(403).json({ error: 'Origine non consentita' });
  const appKey = process.env.INVENTORY_API_KEY;
  if(appKey && !core.sameSecret(req.headers['x-inventory-key'], appKey)){
    return res.status(403).json({ error: 'Chiave app non valida' });
  }
  const provider = chooseProvider();
  if(!provider) return res.status(500).json({ error: 'Nessuna chiave AI configurata su Vercel (ANTHROPIC_API_KEY o OPENAI_API_KEY)' });

  try{
    const content = userContent(req.body || {});
    if(content.kind !== 'text' && !content.data) return res.status(400).json({ error: 'Documento vuoto' });
    const extracted = provider === 'anthropic' ? await extractWithClaude(content) : await extractWithOpenAI(content);
    const proposal = core.normalizeProposal({ ...extracted.result, source: 'app-' + extracted.provider.toLowerCase() });
    return res.status(200).json({ proposal, provider: extracted.provider, model: extracted.model });
  }catch(error){
    return res.status(error.status && error.status < 600 ? error.status : 500).json({ error: error.message || 'Errore lettura documento' });
  }
};

module.exports.SCHEMA = SCHEMA;
module.exports._instructions = instructions;
